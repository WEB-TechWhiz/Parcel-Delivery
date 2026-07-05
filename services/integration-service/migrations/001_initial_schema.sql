-- services/integration-service/migrations/001_initial_schema.sql

-- Carriers
CREATE TABLE IF NOT EXISTS carrier (
    carrier_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    carrier_code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    logo_url VARCHAR(500),
    is_active BOOLEAN DEFAULT TRUE,
    is_enabled BOOLEAN DEFAULT TRUE,
    priority INTEGER DEFAULT 0,
    config JSONB DEFAULT '{}',
    credentials JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Shipments
CREATE TABLE IF NOT EXISTS shipment (
    shipment_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shipment_number VARCHAR(50) UNIQUE NOT NULL,
    order_id UUID REFERENCES "order"(order_id),
    carrier_id UUID REFERENCES carrier(carrier_id),
    carrier_code VARCHAR(50) NOT NULL,
    tracking_number VARCHAR(100),
    service_type VARCHAR(50) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    reference VARCHAR(100),
    sender JSONB,
    recipient JSONB,
    parcels JSONB,
    label_url VARCHAR(500),
    label_format VARCHAR(20),
    label_content TEXT,
    label_generated_at TIMESTAMPTZ,
    tracking_events JSONB DEFAULT '[]',
    estimated_delivery TIMESTAMPTZ,
    actual_delivery TIMESTAMPTZ,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Rates
CREATE TABLE IF NOT EXISTS rate (
    rate_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    carrier_id UUID REFERENCES carrier(carrier_id),
    carrier_code VARCHAR(50) NOT NULL,
    service_type VARCHAR(50) NOT NULL,
    service_name VARCHAR(255),
    base_amount NUMERIC(14, 2) NOT NULL,
    total_amount NUMERIC(14, 2) NOT NULL,
    currency CHAR(3) NOT NULL DEFAULT 'IDR',
    estimated_days INTEGER,
    guaranteed_delivery TIMESTAMPTZ,
    delivery_date TIMESTAMPTZ,
    is_guaranteed BOOLEAN DEFAULT FALSE,
    metadata JSONB DEFAULT '{}',
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Webhooks
CREATE TABLE IF NOT EXISTS webhook (
    webhook_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    carrier_id UUID REFERENCES carrier(carrier_id),
    carrier_code VARCHAR(50) NOT NULL,
    url VARCHAR(500) NOT NULL,
    events VARCHAR(50)[],
    is_active BOOLEAN DEFAULT TRUE,
    secret VARCHAR(255),
    last_triggered_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Webhook Logs
CREATE TABLE IF NOT EXISTS webhook_log (
    log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    webhook_id UUID REFERENCES webhook(webhook_id),
    carrier_code VARCHAR(50) NOT NULL,
    event_type VARCHAR(50),
    payload JSONB,
    response JSONB,
    status_code INTEGER,
    is_success BOOLEAN,
    error_message TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_shipment_order ON shipment(order_id);
CREATE INDEX idx_shipment_carrier ON shipment(carrier_id);
CREATE INDEX idx_shipment_tracking ON shipment(tracking_number);
CREATE INDEX idx_shipment_status ON shipment(status);
CREATE INDEX idx_shipment_created ON shipment(created_at DESC);

CREATE INDEX idx_rate_carrier ON rate(carrier_id);
CREATE INDEX idx_rate_service ON rate(service_type);
CREATE INDEX idx_rate_created ON rate(created_at DESC);

CREATE INDEX idx_carrier_code ON carrier(carrier_code);
CREATE INDEX idx_carrier_active ON carrier(is_active);

CREATE INDEX idx_webhook_carrier ON webhook(carrier_id);
CREATE INDEX idx_webhook_active ON webhook(is_active);

CREATE INDEX idx_webhook_log_carrier ON webhook_log(carrier_code);
CREATE INDEX idx_webhook_log_created ON webhook_log(created_at DESC);

-- Insert default carriers
INSERT INTO carrier (carrier_code, name, description, priority, is_active, is_enabled) VALUES
('DHL', 'DHL Express', 'International express shipping', 1, true, true),
('FEDEX', 'FedEx', 'Global shipping solutions', 2, true, true),
('UPS', 'UPS', 'United Parcel Service', 3, true, true),
('DELHIVERY', 'Delhivery', 'Indian logistics provider', 4, true, true),
('BLUE_DART', 'Blue Dart', 'Express parcel delivery', 5, true, true),
('XPRESSBEES', 'XpressBees', 'Technology-led logistics', 6, true, true);

-- Triggers
CREATE OR REPLACE FUNCTION update_integration_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_carrier_updated_at
BEFORE UPDATE ON carrier
FOR EACH ROW EXECUTE FUNCTION update_integration_updated_at();

CREATE TRIGGER trg_shipment_updated_at
BEFORE UPDATE ON shipment
FOR EACH ROW EXECUTE FUNCTION update_integration_updated_at();

CREATE TRIGGER trg_rate_updated_at
BEFORE UPDATE ON rate
FOR EACH ROW EXECUTE FUNCTION update_integration_updated_at();