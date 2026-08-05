-- وُصلة — Financial Repository Support Migration
-- إضافة RPC يدعم حاوية الخدمات المالية

-- ============================================================
-- increment_wallet_column — زيادة/إنقاص عمود محفظة بذرة
-- ============================================================
CREATE OR REPLACE FUNCTION public.increment_wallet_column(
    _wallet_id UUID,
    _column TEXT,
    _delta DOUBLE PRECISION
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
    allowed_cols TEXT[] := ARRAY['balance', 'pending_balance', 'total_deposited', 'total_withdrawn'];
BEGIN
    IF NOT _column = ANY(allowed_cols) THEN
        RAISE EXCEPTION 'Invalid wallet column: %', _column;
    END IF;

    EXECUTE format(
        'UPDATE wallets SET %I = %I + $1, updated_at = NOW() WHERE id = $2',
        _column, _column
    ) USING _delta, _wallet_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.increment_wallet_column(UUID, TEXT, DOUBLE PRECISION) TO service_role;

-- ============================================================
-- Ensure subscriptions table exists with billing fields
-- (idempotent — safe to run even if already created by core migration)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL,
    owner_type TEXT NOT NULL,
    plan TEXT NOT NULL,
    price_sar DOUBLE PRECISION NOT NULL,
    billing_cycle TEXT NOT NULL DEFAULT 'monthly',
    auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
    status TEXT NOT NULL DEFAULT 'active',
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at TIMESTAMPTZ NOT NULL,
    trial_ends_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_owner ON subscriptions(owner_id, owner_type);
CREATE INDEX IF NOT EXISTS idx_subscriptions_status ON subscriptions(status) WHERE status = 'active';

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;