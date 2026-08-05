-- وُصلة — AI Dispatch Support Migration
-- يدعم محرك التوزيع الذكي: claim_due_offers مع SKIP LOCKED + حقول التوزيع

-- ============================================================
-- 1. Add dispatch support columns to rides
-- ============================================================
ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS ai_strategy TEXT DEFAULT 'batched';
ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS ai_reasoning TEXT;
ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS fraud_risk_level TEXT;
ALTER TABLE public.rides ADD COLUMN IF NOT EXISTS fraud_risk_score FLOAT;

ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS acceptance_rate FLOAT NOT NULL DEFAULT 1.0;
ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS total_trips INT NOT NULL DEFAULT 0;

-- ============================================================
-- 2. claim_due_offers — atomic batch claim with SKIP LOCKED
--    Safe to run from multiple concurrent sweep workers.
-- ============================================================
CREATE OR REPLACE FUNCTION public.claim_due_offers(_limit INT DEFAULT 200)
RETURNS TABLE(
    offer_id UUID,
    ride_id UUID,
    driver_id UUID,
    wave INT,
    distance_km FLOAT,
    eta_minutes FLOAT
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    RETURN QUERY
    WITH selected AS (
        SELECT o.id, o.ride_id, o.driver_id, o.wave, o.distance_km, o.eta_minutes
        FROM ride_offers o
        WHERE o.status = 'pending'
          AND o.expires_at > NOW()
          AND o.sent_at <= NOW()  -- scheduled delivery time reached
        ORDER BY o.sent_at ASC
        LIMIT _limit
        FOR UPDATE SKIP LOCKED
    )
    UPDATE ride_offers o
    SET status = 'sent', sent_at = NOW()
    FROM selected s
    WHERE o.id = s.id
    RETURNING o.id, o.ride_id, o.driver_id, o.wave, o.distance_km, o.eta_minutes;
END;
$$;

-- ============================================================
-- 3. Driver availability trigger (derived, not manual)
--    availability = online & no active ride → available
-- ============================================================
CREATE OR REPLACE FUNCTION public.sync_driver_availability()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status = 'online' AND NEW.active_ride_id IS NULL THEN
        NEW.availability := 'available';
    ELSIF NEW.status = 'online' AND NEW.active_ride_id IS NOT NULL THEN
        NEW.availability := 'busy';
    ELSE
        NEW.availability := 'inactive';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_driver_availability ON public.drivers;
CREATE TRIGGER trg_driver_availability
    BEFORE INSERT OR UPDATE OF status, active_ride_id ON public.drivers
    FOR EACH ROW EXECUTE FUNCTION public.sync_driver_availability();

-- ============================================================
-- 4. Ride status history trigger (audit)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.request_status_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ride_id UUID NOT NULL REFERENCES public.rides(id) ON DELETE CASCADE,
    from_status TEXT,
    to_status TEXT NOT NULL,
    actor TEXT,
    reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_status_history_ride ON public.request_status_history(ride_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.log_job_status_change()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status IS DISTINCT FROM NEW.status THEN
        INSERT INTO public.request_status_history (ride_id, from_status, to_status, actor)
        VALUES (NEW.id, OLD.status, NEW.status, NEW.cancelled_by);
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_job_status_change ON public.rides;
CREATE TRIGGER trg_job_status_change
    AFTER UPDATE OF status ON public.rides
    FOR EACH ROW EXECUTE FUNCTION public.log_job_status_change();

-- ============================================================
-- 5. Fraud alerts table
-- ============================================================
CREATE TABLE IF NOT EXISTS public.fraud_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    indicator TEXT NOT NULL,
    entity_id UUID NOT NULL,
    entity_type TEXT NOT NULL,
    confidence_score FLOAT NOT NULL DEFAULT 0,
    risk_level TEXT NOT NULL DEFAULT 'low',
    evidence JSONB,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_by TEXT,
    reviewed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_fraud_alerts_status ON public.fraud_alerts(status);
CREATE INDEX IF NOT EXISTS idx_fraud_alerts_entity ON public.fraud_alerts(entity_id, entity_type);

-- RLS
ALTER TABLE public.fraud_alerts ENABLE ROW LEVEL SECURITY;
CREATE POLICY fraud_alerts_admin ON public.fraud_alerts
    FOR ALL USING (true);  -- protected by admin role in app layer

-- ============================================================
-- 6. Grant permissions
-- ============================================================
GRANT EXECUTE ON FUNCTION public.claim_due_offers(INT) TO service_role;
GRANT EXECUTE ON FUNCTION public.sync_driver_availability() TO service_role;
GRANT EXECUTE ON FUNCTION public.log_job_status_change() TO service_role;