-- services/notification-service/migrations/001_initial_schema.sql

-- Notification Templates
CREATE TABLE IF NOT EXISTS notification_template (
    template_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    template_code VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    event_type VARCHAR(50),
    subject VARCHAR(255),
    body TEXT NOT NULL,
    push_body TEXT,
    sms_template_id VARCHAR(100),
    email_template_id VARCHAR(100),
    channels VARCHAR(20)[] DEFAULT ARRAY['SMS', 'EMAIL'],
    priority INTEGER DEFAULT 0,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Notification Log
CREATE TABLE IF NOT EXISTS notification_log (
    notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID REFERENCES "order"(order_id),
    customer_id UUID REFERENCES customer(customer_id),
    channel VARCHAR(20) NOT NULL,
    recipient VARCHAR(255) NOT NULL,
    subject VARCHAR(255),
    body TEXT NOT NULL,
    template_id UUID REFERENCES notification_template(template_id),
    is_sent BOOLEAN DEFAULT FALSE,
    sent_at TIMESTAMPTZ,
    provider_message_id VARCHAR(100),
    error_message TEXT,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Notification Preferences
CREATE TABLE IF NOT EXISTS notification_preference (
    preference_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES customer(customer_id),
    channel VARCHAR(20) NOT NULL,
    enabled BOOLEAN DEFAULT TRUE,
    event_type VARCHAR(50),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(customer_id, channel, event_type)
);

-- Indexes
CREATE INDEX idx_notification_log_order ON notification_log(order_id);
CREATE INDEX idx_notification_log_customer ON notification_log(customer_id);
CREATE INDEX idx_notification_log_channel ON notification_log(channel);
CREATE INDEX idx_notification_log_sent ON notification_log(sent_at DESC);
CREATE INDEX idx_notification_log_is_sent ON notification_log(is_sent);

CREATE INDEX idx_notification_template_event ON notification_template(event_type);
CREATE INDEX idx_notification_template_code ON notification_template(template_code);

CREATE INDEX idx_notification_preference_customer ON notification_preference(customer_id);

-- Insert default templates
INSERT INTO notification_template (template_code, name, description, event_type, subject, body, push_body, channels, priority) VALUES
('ORDER_CONFIRMED', 'Order Confirmed', 'Order confirmation notification', 'ORDER_CREATED', 'Order {orderNumber} Confirmed!', 
 'Dear {name},<br><br>Your order #{orderNumber} has been confirmed. We will notify you when it ships.<br><br>Thank you for choosing us!',
 'Your order #{orderNumber} is confirmed!', ARRAY['SMS', 'EMAIL', 'PUSH'], 1),

('ORDER_PICKED_UP', 'Order Picked Up', 'Order picked up notification', 'PICKED_UP', 'Your order {orderNumber} is on the way!',
 'Dear {name},<br><br>Great news! Your order #{orderNumber} has been picked up and is now on its way to you.<br><br>Track your order: {trackingLink}',
 'Your order #{orderNumber} is on the way!', ARRAY['SMS', 'EMAIL', 'PUSH'], 2),

('OUT_FOR_DELIVERY', 'Out for Delivery', 'Out for delivery notification', 'OUT_FOR_DELIVERY', 'Your order {orderNumber} is out for delivery!',
 'Dear {name},<br><br>Your order #{orderNumber} is out for delivery today. Our driver will arrive shortly.<br><br>Track your delivery live: {trackingLink}',
 'Your order #{orderNumber} is out for delivery!', ARRAY['SMS', 'EMAIL', 'PUSH'], 3),

('DELIVERED', 'Delivered', 'Delivery confirmed notification', 'DELIVERED', 'Your order {orderNumber} has been delivered!',
 'Dear {name},<br><br>Your order #{orderNumber} has been successfully delivered. We hope you enjoy your purchase!<br><br>Thank you for choosing us!',
 'Your order #{orderNumber} has been delivered!', ARRAY['SMS', 'EMAIL', 'PUSH'], 4),

('DELIVERY_ATTEMPTED', 'Delivery Attempted', 'Delivery attempted notification', 'DELIVERY_ATTEMPTED', 'We missed you! Delivery attempt for {orderNumber}',
 'Dear {name},<br><br>We attempted to deliver your order #{orderNumber} but no one was home. We will try again tomorrow.<br><br>Please ensure someone is available at the delivery address.',
 'We missed you! Delivery attempt for {orderNumber}', ARRAY['SMS', 'EMAIL', 'PUSH'], 5),

('ORDER_DELAYED', 'Order Delayed', 'Order delayed notification', 'DELAYED', 'Update: Your order {orderNumber} is delayed',
 'Dear {name},<br><br>We regret to inform you that your order #{orderNumber} has been delayed. We apologize for the inconvenience.<br><br>Your new estimated delivery date is {newDate}.',
 'Your order {orderNumber} is delayed', ARRAY['SMS', 'EMAIL'], 6);

-- Triggers
CREATE OR REPLACE FUNCTION update_notification_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_notification_log_updated_at
BEFORE UPDATE ON notification_log
FOR EACH ROW EXECUTE FUNCTION update_notification_updated_at();

CREATE TRIGGER trg_notification_template_updated_at
BEFORE UPDATE ON notification_template
FOR EACH ROW EXECUTE FUNCTION update_notification_updated_at();

CREATE TRIGGER trg_notification_preference_updated_at
BEFORE UPDATE ON notification_preference
FOR EACH ROW EXECUTE FUNCTION update_notification_updated_at();