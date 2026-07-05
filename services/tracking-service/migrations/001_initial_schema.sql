-- services/tracking-service/migrations/001_initial_schema.sql

-- Event codes table
CREATE TABLE IF NOT EXISTS event_codes (
    code VARCHAR(50) PRIMARY KEY,
    description VARCHAR(255) NOT NULL,
    is_customer_visible BOOLEAN DEFAULT TRUE,
    notification_template TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tracking events table
CREATE TABLE IF NOT EXISTS tracking_event (
    tracking_event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES "order"(order_id),
    event_type VARCHAR(50) NOT NULL REFERENCES event_codes(code),
    description TEXT,
    warehouse_id UUID REFERENCES warehouse(warehouse_id),
    scan_event_id UUID REFERENCES scan_event(scan_event_id),
    metadata JSONB DEFAULT '{}',
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Timeline table
CREATE TABLE IF NOT EXISTS timeline (
    timeline_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL UNIQUE REFERENCES "order"(order_id),
    events JSONB DEFAULT '[]',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- WebSocket sessions table
CREATE TABLE IF NOT EXISTS websocket_sessions (
    session_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    socket_id VARCHAR(255) NOT NULL,
    user_id UUID NOT NULL,
    connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    disconnected_at TIMESTAMPTZ,
    last_activity TIMESTAMPTZ DEFAULT NOW(),
    ip_address VARCHAR(45),
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Driver location history
CREATE TABLE IF NOT EXISTS driver_location (
    location_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID NOT NULL REFERENCES driver(driver_id),
    order_id UUID REFERENCES "order"(order_id),
    latitude NUMERIC(10, 7) NOT NULL,
    longitude NUMERIC(11, 7) NOT NULL,
    status VARCHAR(50) DEFAULT 'en_route',
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_tracking_event_order ON tracking_event(order_id);
CREATE INDEX idx_tracking_event_type ON tracking_event(event_type);
CREATE INDEX idx_tracking_event_occurred ON tracking_event(occurred_at DESC);
CREATE INDEX idx_tracking_event_order_type ON tracking_event(order_id, event_type);
CREATE INDEX idx_driver_location_order ON driver_location(order_id);
CREATE INDEX idx_driver_location_driver ON driver_location(driver_id);
CREATE INDEX idx_driver_location_updated ON driver_location(updated_at DESC);
CREATE INDEX idx_websocket_sessions_user ON websocket_sessions(user_id);
CREATE INDEX idx_websocket_sessions_socket ON websocket_sessions(socket_id);

-- Insert default event codes
INSERT INTO event_codes (code, description, is_customer_visible, notification_template) VALUES
('ORDER_CREATED', 'Order created', TRUE, 'Your order {order_number} has been confirmed.'),
('PICKUP_SCHEDULED', 'Pickup scheduled', TRUE, 'Pickup scheduled for your order {order_number} on {date} at {time}.'),
('PICKED_UP', 'Picked up', TRUE, 'Your package has been picked up for order {order_number}.'),
('ARRIVED_WAREHOUSE', 'Arrived at warehouse', TRUE, 'Your package has arrived at {warehouse} for order {order_number}.'),
('SORTED', 'Sorted at warehouse', TRUE, 'Your package has been sorted for order {order_number}.'),
('DISPATCHED', 'Dispatched from warehouse', TRUE, 'Your package has been dispatched for order {order_number}.'),
('IN_TRANSIT', 'In transit', TRUE, 'Your package is in transit for order {order_number}.'),
('ARRIVED_DESTINATION', 'Arrived at destination hub', TRUE, 'Your package has arrived at destination hub for order {order_number}.'),
('OUT_FOR_DELIVERY', 'Out for delivery', TRUE, 'Your package is out for delivery for order {order_number}.'),
('DELIVERY_ATTEMPTED', 'Delivery attempted', TRUE, 'Delivery attempted for order {order_number}. We will try again.'),
('DELIVERED', 'Delivered', TRUE, 'Your package has been delivered for order {order_number}.'),
('RETURN_INITIATED', 'Return initiated', TRUE, 'Return initiated for order {order_number}.'),
('RETURNED', 'Returned', FALSE, NULL),
('LOST', 'Lost in transit', FALSE, NULL),
('DAMAGED', 'Damaged', FALSE, NULL);

-- Trigger to update updated_at
CREATE OR REPLACE FUNCTION update_tracking_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_tracking_event_updated_at
BEFORE UPDATE ON tracking_event
FOR EACH ROW EXECUTE FUNCTION update_tracking_updated_at();

CREATE TRIGGER trg_timeline_updated_at
BEFORE UPDATE ON timeline
FOR EACH ROW EXECUTE FUNCTION update_tracking_updated_at();