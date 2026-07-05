-- services/finance-service/migrations/001_initial_schema.sql

-- COD Transactions
CREATE TABLE IF NOT EXISTS cod_transaction (
    cod_transaction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES "order"(order_id),
    delivery_task_id UUID REFERENCES delivery_task(delivery_task_id),
    driver_id UUID NOT NULL REFERENCES driver(driver_id),
    settlement_id UUID REFERENCES settlement(settlement_id),
    amount_expected NUMERIC(14, 2) NOT NULL,
    amount_collected NUMERIC(14, 2),
    currency CHAR(3) NOT NULL DEFAULT 'IDR',
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    collected_at TIMESTAMPTZ,
    remitted_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Settlements
CREATE TABLE IF NOT EXISTS settlement (
    settlement_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_number VARCHAR(50) UNIQUE NOT NULL,
    driver_id UUID NOT NULL REFERENCES driver(driver_id),
    period_start TIMESTAMPTZ NOT NULL,
    period_end TIMESTAMPTZ NOT NULL,
    gross_amount NUMERIC(14, 2) NOT NULL,
    fee_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    net_amount NUMERIC(14, 2) NOT NULL,
    fee_rate NUMERIC(5, 2) NOT NULL DEFAULT 10.00,
    currency CHAR(3) NOT NULL DEFAULT 'IDR',
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    processed_at TIMESTAMPTZ,
    settled_at TIMESTAMPTZ,
    payment_method VARCHAR(50),
    payment_reference VARCHAR(100),
    bank_reference VARCHAR(100),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Driver Payouts
CREATE TABLE IF NOT EXISTS driver_payout (
    payout_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    settlement_id UUID NOT NULL REFERENCES settlement(settlement_id),
    driver_id UUID NOT NULL REFERENCES driver(driver_id),
    amount NUMERIC(14, 2) NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'IDR',
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    transaction_reference VARCHAR(100),
    completed_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Invoices
CREATE TABLE IF NOT EXISTS invoice (
    invoice_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number VARCHAR(50) UNIQUE NOT NULL,
    customer_id UUID NOT NULL REFERENCES customer(customer_id),
    order_id UUID REFERENCES "order"(order_id),
    amount NUMERIC(14, 2) NOT NULL,
    tax_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(14, 2) NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'IDR',
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    invoice_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    due_date TIMESTAMPTZ,
    paid_at TIMESTAMPTZ,
    payment_reference VARCHAR(100),
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Driver Reconciliation
CREATE TABLE IF NOT EXISTS driver_reconciliation (
    reconciliation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID NOT NULL REFERENCES driver(driver_id),
    reconciliation_date DATE NOT NULL,
    total_expected NUMERIC(14, 2) NOT NULL,
    total_collected NUMERIC(14, 2) NOT NULL,
    discrepancy NUMERIC(14, 2) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    reconciled_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tax Records
CREATE TABLE IF NOT EXISTS tax_record (
    tax_record_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID REFERENCES invoice(invoice_id),
    tax_type VARCHAR(50) NOT NULL,
    tax_rate NUMERIC(5, 2) NOT NULL,
    taxable_amount NUMERIC(14, 2) NOT NULL,
    tax_amount NUMERIC(14, 2) NOT NULL,
    tax_period_start TIMESTAMPTZ,
    tax_period_end TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_cod_order ON cod_transaction(order_id);
CREATE INDEX idx_cod_driver ON cod_transaction(driver_id);
CREATE INDEX idx_cod_status ON cod_transaction(status);
CREATE INDEX idx_cod_collected_at ON cod_transaction(collected_at);
CREATE INDEX idx_cod_settlement ON cod_transaction(settlement_id);

CREATE INDEX idx_settlement_driver ON settlement(driver_id);
CREATE INDEX idx_settlement_status ON settlement(status);
CREATE INDEX idx_settlement_period ON settlement(period_start, period_end);
CREATE INDEX idx_settlement_created ON settlement(created_at DESC);

CREATE INDEX idx_payout_settlement ON driver_payout(settlement_id);
CREATE INDEX idx_payout_driver ON driver_payout(driver_id);
CREATE INDEX idx_payout_status ON driver_payout(status);

CREATE INDEX idx_invoice_customer ON invoice(customer_id);
CREATE INDEX idx_invoice_order ON invoice(order_id);
CREATE INDEX idx_invoice_status ON invoice(status);
CREATE INDEX idx_invoice_date ON invoice(invoice_date DESC);

CREATE INDEX idx_reconciliation_driver ON driver_reconciliation(driver_id);
CREATE INDEX idx_reconciliation_date ON driver_reconciliation(reconciliation_date);
CREATE INDEX idx_reconciliation_status ON driver_reconciliation(status);

-- Triggers
CREATE OR REPLACE FUNCTION update_finance_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_cod_updated_at
BEFORE UPDATE ON cod_transaction
FOR EACH ROW EXECUTE FUNCTION update_finance_updated_at();

CREATE TRIGGER trg_settlement_updated_at
BEFORE UPDATE ON settlement
FOR EACH ROW EXECUTE FUNCTION update_finance_updated_at();

CREATE TRIGGER trg_payout_updated_at
BEFORE UPDATE ON driver_payout
FOR EACH ROW EXECUTE FUNCTION update_finance_updated_at();

CREATE TRIGGER trg_invoice_updated_at
BEFORE UPDATE ON invoice
FOR EACH ROW EXECUTE FUNCTION update_finance_updated_at();