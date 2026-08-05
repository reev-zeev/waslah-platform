-- وُصلة — Recurring Billing Migration
-- دعم نظام الاشتراكات المتكرر والفوترة

-- ============================================================
-- Add subscription/invoice references to payment_records
-- ============================================================
ALTER TABLE public.payment_records
    ADD COLUMN IF NOT EXISTS subscription_id UUID,
    ADD COLUMN IF NOT EXISTS invoice_id UUID;

CREATE INDEX IF NOT EXISTS idx_payment_records_subscription ON payment_records(subscription_id);

-- ============================================================
-- saved_payment_methods — وسائل الدفع المحفوظة للدفع التلقائي
-- ============================================================
CREATE TABLE IF NOT EXISTS public.saved_payment_methods (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL,
    owner_type TEXT NOT NULL,
    gateway TEXT NOT NULL,              -- stripe | mada | stcpay
    gateway_customer_id TEXT,
    payment_method_id TEXT NOT NULL,    -- Stripe pm_xxx / gateway token
    last4 TEXT,
    brand TEXT,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_saved_method UNIQUE (owner_id, payment_method_id)
);

CREATE INDEX IF NOT EXISTS idx_saved_methods_owner ON saved_payment_methods(owner_id);
CREATE INDEX IF NOT EXISTS idx_saved_methods_default ON saved_payment_methods(owner_id) WHERE is_default = TRUE;

ALTER TABLE public.saved_payment_methods ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- billing_log — سجل جولات الفوترة التلقائية (audit)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.billing_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    due_count INT NOT NULL DEFAULT 0,
    renewed_count INT NOT NULL DEFAULT 0,
    charged_count INT NOT NULL DEFAULT 0,
    expired_count INT NOT NULL DEFAULT 0,
    details JSONB
);

ALTER TABLE public.billing_log ENABLE ROW LEVEL SECURITY;