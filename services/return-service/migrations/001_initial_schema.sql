-- services/return-service/migrations/001_initial_schema.sql

-- Returns
CREATE TABLE IF NOT EXISTS return (
    return_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    return_number VARCHAR(50) UNIQUE NOT NULL,
    order_id UUID NOT NULL REFERENCES "order"(order_id),
    reason VARCHAR(100) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'INITIATED',
    initiated_by VARCHAR(100) NOT NULL,
    initiated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- RTO (Return to Origin)
CREATE TABLE IF NOT EXISTS rto (
    rto_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rto_number VARCHAR(50) UNIQUE NOT NULL,
    return_id UUID NOT NULL REFERENCES return(return_id),
    order_id UUID NOT NULL REFERENCES "order"(order_id),
    origin_warehouse_id UUID REFERENCES warehouse(warehouse_id),
    current_location UUID REFERENCES warehouse(warehouse_id),
    status VARCHAR(30) NOT NULL DEFAULT 'INITIATED',
    reason VARCHAR(100) NOT NULL,
    initiated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Return Tracking
CREATE TABLE IF NOT EXISTS return_tracking (
    return_tracking_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    return_id UUID NOT NULL REFERENCES return(return_id),
    current_warehouse_id UUID REFERENCES warehouse(warehouse_id),
    status VARCHAR(30) NOT NULL DEFAULT 'INITIATED',
    event_description TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Refunds
CREATE TABLE IF NOT EXISTS refund (
    refund_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    refund_number VARCHAR(50) UNIQUE NOT NULL,
    return_id UUID NOT NULL REFERENCES return(return_id),
    order_id UUID NOT NULL REFERENCES "order"(order_id),
    customer_id UUID NOT NULL REFERENCES customer(customer_id),
    amount NUMERIC(14, 2) NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'IDR',
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    method VARCHAR(50),
    transaction_reference VARCHAR(100),
    processed_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_return_order ON return(order_id);
CREATE INDEX idx_return_status ON return(status);
CREATE INDEX idx_return_initiated_at ON return(initiated_at DESC);

CREATE INDEX idx_rto_order ON rto(order_id);
CREATE INDEX idx_rto_return ON rto(return_id);
CREATE INDEX idx_rto_status ON rto(status);
CREATE INDEX idx_rto_origin ON rto(origin_warehouse_id);

CREATE INDEX idx_return_tracking_return ON return_tracking(return_id);
CREATE INDEX idx_return_tracking_warehouse ON return_tracking(current_warehouse_id);

CREATE INDEX idx_refund_return ON refund(return_id);
CREATE INDEX idx_refund_order ON refund(order_id);
CREATE INDEX idx_refund_customer ON refund(customer_id);
CREATE INDEX idx_refund_status ON refund(status);

-- Triggers
CREATE OR REPLACE FUNCTION update_return_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_return_updated_at
BEFORE UPDATE ON return
FOR EACH ROW EXECUTE FUNCTION update_return_updated_at();

CREATE TRIGGER trg_rto_updated_at
BEFORE UPDATE ON rto
FOR EACH ROW EXECUTE FUNCTION update_return_updated_at();

CREATE TRIGGER trg_refund_updated_at
BEFORE UPDATE ON refund
FOR EACH ROW EXECUTE FUNCTION update_return_updated_at();