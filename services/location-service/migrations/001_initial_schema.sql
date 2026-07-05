-- services/location-service/migrations/001_initial_schema.sql

-- Geocode cache
CREATE TABLE IF NOT EXISTS geocode_cache (
    geocode_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    address TEXT NOT NULL,
    cache_key VARCHAR(255) UNIQUE NOT NULL,
    latitude NUMERIC(10, 7) NOT NULL,
    longitude NUMERIC(11, 7) NOT NULL,
    formatted_address TEXT,
    components JSONB,
    confidence NUMERIC(5, 4),
    geocoder_used VARCHAR(50),
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Pincode information
CREATE TABLE IF NOT EXISTS pincode_info (
    pincode_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pincode VARCHAR(10) UNIQUE NOT NULL,
    city VARCHAR(100),
    state VARCHAR(100),
    country VARCHAR(50) DEFAULT 'Indonesia',
    latitude NUMERIC(10, 7),
    longitude NUMERIC(11, 7),
    is_serviceable BOOLEAN DEFAULT TRUE,
    delivery_days INTEGER DEFAULT 3,
    priority INTEGER DEFAULT 0,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Pincode serviceability by warehouse
CREATE TABLE IF NOT EXISTS pincode_serviceability (
    serviceability_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_id UUID NOT NULL REFERENCES warehouse(warehouse_id),
    pincode VARCHAR(10) NOT NULL,
    is_active BOOLEAN DEFAULT TRUE,
    delivery_days INTEGER,
    cut_off_time TIME,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(warehouse_id, pincode)
);

-- Warehouse zones (delivery areas)
CREATE TABLE IF NOT EXISTS warehouse_zone (
    zone_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    warehouse_id UUID NOT NULL REFERENCES warehouse(warehouse_id),
    zone_name VARCHAR(100) NOT NULL,
    zone_type VARCHAR(50) NOT NULL,
    boundary JSONB,
    pincodes TEXT[],
    delivery_days INTEGER DEFAULT 3,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Indexes
CREATE INDEX idx_geocode_cache_key ON geocode_cache(cache_key);
CREATE INDEX idx_geocode_expires ON geocode_cache(expires_at);

CREATE INDEX idx_pincode_code ON pincode_info(pincode);
CREATE INDEX idx_pincode_city ON pincode_info(city);
CREATE INDEX idx_pincode_state ON pincode_info(state);

CREATE INDEX idx_serviceability_warehouse ON pincode_serviceability(warehouse_id);
CREATE INDEX idx_serviceability_pincode ON pincode_serviceability(pincode);
CREATE INDEX idx_serviceability_active ON pincode_serviceability(is_active);

CREATE INDEX idx_zone_warehouse ON warehouse_zone(warehouse_id);
CREATE INDEX idx_zone_active ON warehouse_zone(is_active);

-- Triggers
CREATE OR REPLACE FUNCTION update_location_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_pincode_updated_at
BEFORE UPDATE ON pincode_info
FOR EACH ROW EXECUTE FUNCTION update_location_updated_at();

CREATE TRIGGER trg_serviceability_updated_at
BEFORE UPDATE ON pincode_serviceability
FOR EACH ROW EXECUTE FUNCTION update_location_updated_at();

CREATE TRIGGER trg_zone_updated_at
BEFORE UPDATE ON warehouse_zone
FOR EACH ROW EXECUTE FUNCTION update_location_updated_at();