-- وُصلة — Payment & Wallets Migration
-- المحافظ، المعاملات المالية، الفواتير، التسويات

-- ============================================================
-- Enums
-- ============================================================
CREATE TYPE wallet_type AS ENUM ('driver', 'merchant', 'enterprise', 'platform');
CREATE TYPE transaction_type AS ENUM ('deposit', 'withdrawal', 'subscription', 'refund', 'commission', 'settlement', 'adjustment', 'coupon_credit');
CREATE TYPE transaction_status AS ENUM ('pending', 'processing', 'completed', 'failed', 'cancelled');
CREATE TYPE invoice_status AS ENUM ('draft', 'issued', 'paid', 'overdue', 'void');

-- ============================================================
-- Wallets
-- ============================================================
CREATE TABLE IF NOT EXISTS wallets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL,
    owner_type wallet_type NOT NULL,
    balance DOUBLE PRECISION NOT NULL DEFAULT 0,
    pending_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
    total_deposited DOUBLE PRECISION NOT NULL DEFAULT 0,
    total_withdrawn DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'SAR',
    frozen BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_wallet_owner UNIQUE (owner_id, owner_type)
);

CREATE INDEX IF NOT EXISTS idx_wallets_owner ON wallets(owner_id, owner_type);
CREATE INDEX IF NOT EXISTS idx_wallets_frozen ON wallets(frozen) WHERE frozen = TRUE;

ALTER TABLE wallets ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Transactions
-- ============================================================
CREATE TABLE IF NOT EXISTS transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    wallet_id UUID NOT NULL REFERENCES wallets(id),
    type transaction_type NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    currency TEXT NOT NULL DEFAULT 'SAR',
    status transaction_status NOT NULL DEFAULT 'pending',
    gateway TEXT,
    reference_id TEXT,
    invoice_id UUID,
    description TEXT,
    metadata JSONB,
    idempotency_key TEXT UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_transactions_wallet ON transactions(wallet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_idem ON transactions(idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Invoices (electronic, VAT-compliant)
-- ============================================================
CREATE TABLE IF NOT EXISTS invoices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number TEXT NOT NULL UNIQUE,
    payer_id UUID NOT NULL,
    payer_type TEXT NOT NULL,
    subscription_id UUID,
    items JSONB NOT NULL,
    subtotal DOUBLE PRECISION NOT NULL DEFAULT 0,
    vat_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    total DOUBLE PRECISION NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'SAR',
    status invoice_status NOT NULL DEFAULT 'issued',
    due_date TIMESTAMPTZ NOT NULL,
    paid_at TIMESTAMPTZ,
    payment_gateway TEXT,
    payment_reference TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_payer ON invoices(payer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
CREATE INDEX IF NOT EXISTS idx_invoices_number ON invoices(invoice_number) UNIQUE;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Settlements (تسويات السائقين)
-- ============================================================
CREATE TABLE IF NOT EXISTS settlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID NOT NULL,
    period_start TIMESTAMPTZ NOT NULL,
    period_end TIMESTAMPTZ NOT NULL,
    total_earnings DOUBLE PRECISION NOT NULL DEFAULT 0,
    total_fares DOUBLE PRECISION NOT NULL DEFAULT 0,
    commission_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    adjustment_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    net_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    payout_method TEXT,
    payout_reference TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_at TIMESTAMPTZ,
    CONSTRAINT uq_settlement_period UNIQUE (driver_id, period_start, period_end)
);

CREATE INDEX IF NOT EXISTS idx_settlements_driver ON settlements(driver_id, status);

ALTER TABLE settlements ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Coupons
-- ============================================================
CREATE TABLE IF NOT EXISTS coupons (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code TEXT NOT NULL UNIQUE,
    discount_type TEXT NOT NULL DEFAULT 'percent',  -- fixed | percent
    discount_value DOUBLE PRECISION NOT NULL,
    max_uses INT NOT NULL DEFAULT 100,
    used_count INT NOT NULL DEFAULT 0,
    max_uses_per_user INT NOT NULL DEFAULT 1,
    starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ends_at TIMESTAMPTZ NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    applicable_to JSONB NOT NULL DEFAULT '[]',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coupons_code ON coupons(code);
CREATE INDEX IF NOT EXISTS idx_coupons_active ON coupons(is_active);

ALTER TABLE coupons ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Payment records (idempotent payment tracking)
-- ============================================================
CREATE TABLE IF NOT EXISTS payment_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key TEXT UNIQUE NOT NULL,
    payer_id UUID NOT NULL,
    payer_type TEXT NOT NULL,
    purpose TEXT NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    currency TEXT NOT NULL DEFAULT 'SAR',
    gateway TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    description TEXT,
    subscription_id UUID,
    invoice_id UUID,
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_records_payer ON payment_records(payer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_records_status ON payment_records(status);

ALTER TABLE payment_records ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- RLS Policies (service_role has full access via JWT bypass)
-- ============================================================
-- Wallets: owner can read own
CREATE POLICY wallets_owner ON wallets
    FOR SELECT USING (owner_id IN (
        SELECT id FROM users WHERE telegram_id = current_setting('app.telegram_id')::bigint
    ));

-- Transactions: owner via wallet
CREATE POLICY transactions_owner ON transactions
    FOR SELECT USING (wallet_id IN (
        SELECT w.id FROM wallets w JOIN users u ON u.id = w.owner_id
        WHERE u.telegram_id = current_setting('app.telegram_id')::bigint
    ));

-- ============================================================
-- Functions
-- ============================================================

-- Atomic wallet credit with transaction log
CREATE OR REPLACE FUNCTION credit_wallet(
    _wallet_id UUID,
    _amount DOUBLE PRECISION,
    _type transaction_type,
    _idempotency_key TEXT DEFAULT NULL,
    _description TEXT DEFAULT NULL
) RETURNS TABLE(tx_id UUID, balance DOUBLE PRECISION)
LANGUAGE plpgsql SECURITY DEFINER
AS $$
BEGIN
    -- Idempotency guard
    IF _idempotency_key IS NOT NULL AND EXISTS (
        SELECT 1 FROM transactions WHERE idempotency_key = _idempotency_key
    ) THEN
        SELECT balance INTO balance FROM wallets WHERE id = _wallet_id;
        SELECT id INTO tx_id FROM transactions WHERE idempotency_key = _idempotency_key;
        RETURN;
    END IF;

    INSERT INTO transactions (wallet_id, type, amount, currency, status, idempotency_key, description)
    VALUES (_wallet_id, _type, _amount, 'SAR', 'completed', _idempotency_key, _description)
    RETURNING id INTO tx_id;

    UPDATE wallets SET
        balance = balance + _amount,
        total_deposited = total_deposited + _amount,
        updated_at = NOW()
    WHERE id = _wallet_id;

    SELECT balance INTO balance FROM wallets WHERE id = _wallet_id;
END;
$$;

-- Atomic wallet debit
CREATE OR REPLACE FUNCTION debit_wallet(
    _wallet_id UUID,
    _amount DOUBLE PRECISION,
    _type transaction_type,
    _idempotency_key TEXT,
    _description TEXT DEFAULT NULL
) RETURNS TABLE(tx UUID, balance DOUBLE PRECISION, ok BOOLEAN)
LANGUAGE plpgsql SECURITY DEFINER
AS $$
DECLARE
    _balance DOUBLE PRECISION;
BEGIN
    SELECT balance INTO _balance FROM wallets WHERE id = _wallet_id FOR UPDATE;

    IF _balance IS NULL THEN
        ok := FALSE; RETURN; -- wallet not found
    END IF;

    IF _balance < _amount THEN
        ok := FALSE; balance := _balance; RETURN;
    END IF;

    IF _idempotency_key IS NOT NULL AND EXISTS (
        SELECT 1 FROM transactions WHERE idempotency_key = _idempotency_key
    ) THEN
        SELECT balance INTO balance FROM wallets WHERE id = _wallet_id;
        SELECT id INTO tx FROM transactions WHERE idempotency_key = _idempotency_key;
        ok := TRUE; RETURN;
    END IF;

    INSERT INTO transactions (wallet_id, type, amount, currency, status, idempotency_key, description)
    VALUES (_wallet_id, _type, _amount, 'SAR', 'completed', _idempotency_key, _description)
    RETURNING id INTO tx;

    UPDATE wallets SET
        balance = balance - _amount,
        total_withdrawn = total_withdrawn + _amount,
        updated_at = NOW()
    WHERE id = _wallet_id;

    SELECT balance INTO balance FROM wallets WHERE id = _wallet_id;
    ok := TRUE;
END;
$$;

-- ============================================================
-- Grants
-- ============================================================
GRANT EXECUTE ON FUNCTION public.credit_wallet(UUID, DOUBLE PRECISION, transaction_type, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.debit_wallet(UUID, DOUBLE PRECISION, transaction_type, TEXT, TEXT) TO service_role;