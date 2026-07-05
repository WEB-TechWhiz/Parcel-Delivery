-- services/analytics-service/migrations/001_initial_schema.sql

-- Daily Summaries
CREATE TABLE IF NOT EXISTS daily_summary (
    summary_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    summary_date DATE UNIQUE NOT NULL,
    summary_type VARCHAR(20) NOT NULL DEFAULT 'DAILY',
    metrics JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- KPIs
CREATE TABLE IF NOT EXISTS kpi (
    kpi_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kpi_date DATE UNIQUE NOT NULL,
    kpis JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Driver Performance
CREATE TABLE IF NOT EXISTS driver_performance (
    performance_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    driver_id UUID NOT NULL REFERENCES driver(driver_id),
    date DATE NOT NULL,
    total_tasks INTEGER DEFAULT 0,
    completed_tasks INTEGER DEFAULT 0,
    failed_tasks INTEGER DEFAULT 0,
    successful_attempts INTEGER DEFAULT 0,
    failed_attempts INTEGER DEFAULT 0,
    avg_delivery_minutes NUMERIC(10, 2),
    cod_collected INTEGER DEFAULT 0,
    total_cod_amount NUMERIC(14, 2),
    completion_rate NUMERIC(5, 2),
    rating NUMERIC(3, 2),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(driver_id, date)
);

-- Warehouse Throughput
CREATE TABLE IF NOT EXISTS warehouse_throughput (
    throughput_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_id UUID NOT NULL REFERENCES warehouse(warehouse_id),
    date DATE NOT NULL,
    inbound_scans INTEGER DEFAULT 0,
    outbound_scans INTEGER DEFAULT 0,
    sort_scans INTEGER DEFAULT 0,
    parcels_in_warehouse INTEGER DEFAULT 0,
    trips_departed INTEGER DEFAULT 0,
    trips_arrived INTEGER DEFAULT 0,
    throughput_rate NUMERIC(5, 2),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(warehouse_id, date)
);

-- Reports
CREATE TABLE IF NOT EXISTS report (
    report_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_number VARCHAR(50) UNIQUE NOT NULL,
    type VARCHAR(30) NOT NULL,
    format VARCHAR(20) NOT NULL,
    start_date TIMESTAMPTZ NOT NULL,
    end_date TIMESTAMPTZ NOT NULL,
    file_name VARCHAR(255),
    content TEXT,
    file_size INTEGER,
    generated_by VARCHAR(100),
    generated_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Predictive Models
CREATE TABLE IF NOT EXISTS predictive_model (
    model_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_name VARCHAR(100) NOT NULL,
    model_type VARCHAR(50) NOT NULL,
    version VARCHAR(20),
    parameters JSONB,
    accuracy NUMERIC(5, 2),
    last_trained_at TIMESTAMPTZ,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Predictions
CREATE TABLE IF NOT EXISTS prediction (
    prediction_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    model_id UUID REFERENCES predictive_model(model_id),
    prediction_type VARCHAR(50) NOT NULL,
    entity_id UUID,
    predicted_value JSONB,
    confidence NUMERIC(5, 2),
    actual_value JSONB,
    predicted_at TIMESTAMPTZ DEFAULT NOW(),
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_daily_summary_date ON daily_summary(summary_date);
CREATE INDEX idx_kpi_date ON kpi(kpi_date);
CREATE INDEX idx_driver_performance_driver ON driver_performance(driver_id);
CREATE INDEX idx_driver_performance_date ON driver_performance(date);
CREATE INDEX idx_warehouse_throughput_warehouse ON warehouse_throughput(warehouse_id);
CREATE INDEX idx_warehouse_throughput_date ON warehouse_throughput(date);
CREATE INDEX idx_report_generated_at ON report(generated_at DESC);
CREATE INDEX idx_report_type ON report(type);
CREATE INDEX idx_prediction_type ON prediction(prediction_type);
CREATE INDEX idx_prediction_entity ON prediction(entity_id);

-- Triggers
CREATE OR REPLACE FUNCTION update_analytics_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_predictive_model_updated_at
BEFORE UPDATE ON predictive_model
FOR EACH ROW EXECUTE FUNCTION update_analytics_updated_at();