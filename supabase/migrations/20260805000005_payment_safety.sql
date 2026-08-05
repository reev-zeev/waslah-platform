-- وُصلة — Payment Safety Migration
-- جداول الحماية: سجل Webhooks (replay/idempotency) + إعادة المحاولة + أقفال التحصيل

-- ============================================================
-- webhook_receipts — منع إعادة التشغيل والازدواج
-- ============================================================
CREATE TABLE IF NOT EXISTS public.webhook_receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id TEXT NOT NULL,
    gateway TEXT NOT NULL,
    event_type TEXT NOT NULL,
    payment_id TEXT NOT NULL,
    status TEXT NOT NULL,
    hash TEXT NOT NULL UNIQUE,          -- بصمة الحمولة — مفتاح منع الازدواج
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT uq_event UNIQUE (event_id)
);

CREATE INDEX IF NOT EXISTS idx_webhook_receipts_hash ON webhook_receipts(hash);
CREATE INDEX IF NOT EXISTS idx_webhook_receipts_gateway ON webhook_receipts(gateway, received_at);

ALTER TABLE public.webhook_receipts ENABLE ROW LEVEL SECURITY;

-- RPC ذرّي: أدخل السجل، وأعد is_duplicate إن كان موجوداً (مفتاح hash فريد)
CREATE OR REPLACE FUNCTION public.record_webhook_receipt(
    _event_id TEXT,
    _gateway TEXT,
    _event_type TEXT,
    _payment_id TEXT,
    _status TEXT,
    _hash TEXT
) RETURNS TABLE(is_duplicate BOOLEAN, id UUID)
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
    -- المحاولة الأولى: إدراج؛ إن تعارض في hash → مكرر
    BEGIN
        INSERT INTO public.webhook_receipts (event_id, gateway, event_type, payment_id, status, hash)
        VALUES (_event_id, _gateway, _event_type, _payment_id, _status, _hash)
        RETURNING id INTO id;
        is_duplicate := FALSE;
        RETURN NEXT;
    EXCEPTION WHEN unique_violation THEN
        SELECT w.id INTO id FROM public.webhook_receipts w WHERE w.hash = _hash OR w.event_id = _event_id LIMIT 1;
        is_duplicate := TRUE;
        RETURN NEXT;
    END;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_webhook_replayed(_hash TEXT)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM public.webhook_receipts WHERE hash = _hash);
$$;

CREATE OR REPLACE FUNCTION public.log_ignored_webhook(_reason TEXT, _event_id TEXT, _gateway TEXT)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    INSERT INTO public.audit_log (actor, action, subject_type, subject_id, details)
    VALUES ('webhook-guard', 'webhook.ignored', 'payment', _event_id, jsonb_build_object('reason', _reason, 'gateway', _gateway));
END;
$$;

-- ============================================================
-- charge_locks — منع التحصيل المزدوج
-- ============================================================
CREATE TABLE IF NOT EXISTS public.charge_locks (
    idempotency_key TEXT PRIMARY KEY,
    payment_record_id UUID,
    status TEXT NOT NULL DEFAULT 'claimed',   -- claimed | processing | settled | void
    locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.charge_locks ENABLE ROW LEVEL SECURITY;

-- RPC ذرّي: حاول الحصول على قفل؛ يرفض إذا كان حيّاً أو مستقراً
CREATE OR REPLACE FUNCTION public.acquire_charge_lock(
    _idempotency_key TEXT,
    _payment_record_id UUID,
    _ttl_seconds INT DEFAULT 300
) RETURNS TABLE(acquired BOOLEAN, existing_status TEXT, existing_record_id UUID)
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
    rec public.charge_locks%ROWTYPE;
BEGIN
    SELECT * INTO rec FROM public.charge_locks WHERE idempotency_key = _idempotency_key FOR UPDATE;

    IF rec.idempotency_key IS NOT NULL THEN
        -- قفل موجود
        IF rec.status IN ('settled', 'voided') THEN
            acquired := FALSE; existing_status := rec.status; existing_record_id := rec.payment_record_id;
            RETURN; -- مستقر نهائياً — لا تحصيل مزدوج
        END IF;
        IF rec.expires_at > NOW() THEN
            acquired := FALSE; existing_status := rec.status; existing_record_id := rec.payment_record_id;
            RETURN; -- قفل حي قيد التنفيذ
        END IF;
        -- قفل منتهٍ → استولِ عليه
        UPDATE public.charge_locks SET status = 'claimed', payment_record_id = _payment_record_id,
               locked_at = NOW(), expires_at = NOW() + make_interval(secs => _ttl_seconds), updated_at = NOW()
        WHERE idempotency_key = _idempotency_key;
        acquired := TRUE; existing_status := 'claimed'; existing_record_id := _payment_record_id;
        RETURN NEXT;
    END IF;

    -- قفل جديد
    INSERT INTO public.charge_locks (idempotency_key, payment_record_id, status, expires_at)
    VALUES (_idempotency_key, _payment_record_id, 'claimed', NOW() + make_interval(secs => _ttl_seconds));
    acquired := TRUE; existing_status := 'claimed'; existing_record_id := _payment_record_id;
    RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_charge_lock(_idempotency_key TEXT)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    DELETE FROM public.charge_locks WHERE idempotency_key = _idempotency_key;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_charge_settled(_idempotency_key TEXT, _payment_id TEXT)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
    UPDATE public.charge_locks
    SET status = 'settled', updated_at = NOW(), expires_at = NOW()  -- مستقر، يُنظف لاحقاً
    WHERE idempotency_key = _idempotency_key;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_charge_settled(_idempotency_key TEXT)
RETURNS BOOLEAN LANGUAGE sql SECURITY DEFINER STABLE AS $$
    SELECT status = 'settled' FROM public.charge_locks WHERE idempotency_key = _idempotency_key;
$$;

-- ============================================================
-- payment_attempts — سجل إعادة المحاولة
-- ============================================================
CREATE TABLE IF NOT EXISTS public.payment_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_record_id UUID NOT NULL,
    attempt_number INT NOT NULL,
    status TEXT NOT NULL,
    error_code TEXT,
    idempotency_key TEXT NOT NULL,
    next_retry_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    CONSTRAINT uq_attempt UNIQUE (payment_record_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_due ON payment_attempts(next_retry_at)
    WHERE next_retry_at IS NOT NULL AND completed_at IS NULL;

-- ربط بمفتاح أجنبي إلى payment_records للانضمام
ALTER TABLE public.payment_attempts
    ADD COLUMN IF NOT EXISTS gateway TEXT,
    ADD COLUMN IF NOT EXISTS amount DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS purpose TEXT;

ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Grants
-- ============================================================
GRANT EXECUTE ON FUNCTION public.record_webhook_receipt(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_webhook_replayed(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.log_ignored_webhook(TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.acquire_charge_lock(TEXT, UUID, INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.release_charge_lock(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_charge_settled(TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.is_charge_settled(TEXT) TO service_role;