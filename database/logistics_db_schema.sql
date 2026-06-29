-- ============================================================
--  LOGISTICS & COURIER MANAGEMENT SYSTEM
--  PostgreSQL Database Schema
--  Derived from ERD (Image 1) + Service Flow (Image 2)
-- ============================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- ENUMS
-- ============================================================

CREATE TYPE order_status AS ENUM (
    'PENDING', 'CONFIRMED', 'ALLOCATED', 'PICKUP_SCHEDULED',
    'PICKED_UP', 'IN_WAREHOUSE', 'IN_TRANSIT', 'OUT_FOR_DELIVERY',
    'DELIVERED', 'FAILED_DELIVERY', 'RETURNED', 'CANCELLED'
);

CREATE TYPE parcel_status AS ENUM (
    'CREATED', 'PICKED_UP', 'WAREHOUSE_INBOUND', 'SORTED',
    'IN_TRANSIT', 'WAREHOUSE_OUTBOUND', 'OUT_FOR_DELIVERY',
    'DELIVERED', 'RETURN_INITIATED', 'RETURNED', 'LOST', 'DAMAGED'
);

CREATE TYPE scan_event_type AS ENUM (
    'PICKUP_SCAN', 'INBOUND_SCAN', 'SORT_SCAN', 'OUTBOUND_SCAN',
    'DELIVERY_SCAN', 'RETURN_SCAN', 'EXCEPTION_SCAN', 'TRANSIT_SCAN'
);

CREATE TYPE tracking_event_type AS ENUM (
    'ORDER_CREATED', 'PICKUP_SCHEDULED', 'PICKED_UP',
    'ARRIVED_WAREHOUSE', 'SORTED', 'DISPATCHED', 'IN_TRANSIT',
    'ARRIVED_DESTINATION', 'OUT_FOR_DELIVERY', 'DELIVERY_ATTEMPTED',
    'DELIVERED', 'RETURN_INITIATED', 'RETURNED'
);

CREATE TYPE delivery_attempt_result AS ENUM (
    'SUCCESS', 'FAILED_NO_ONE_HOME', 'FAILED_WRONG_ADDRESS',
    'FAILED_REFUSED', 'FAILED_POSTPONED', 'FAILED_OTHER'
);

CREATE TYPE cod_status AS ENUM (
    'PENDING', 'COLLECTED', 'FAILED', 'REMITTED', 'RECONCILED'
);

CREATE TYPE settlement_status AS ENUM (
    'PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'DISPUTED'
);

CREATE TYPE trip_status AS ENUM (
    'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'
);

CREATE TYPE trip_leg_type AS ENUM (
    'PICKUP', 'LINEHAUL', 'LAST_MILE', 'RETURN'
);

CREATE TYPE vehicle_type AS ENUM (
    'MOTORCYCLE', 'CAR', 'VAN', 'TRUCK_SMALL', 'TRUCK_LARGE'
);

CREATE TYPE task_status AS ENUM (
    'ASSIGNED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'CANCELLED'
);

CREATE TYPE return_reason AS ENUM (
    'CUSTOMER_REFUSED', 'WRONG_ITEM', 'DAMAGED', 'NOT_DELIVERED',
    'ADDRESS_NOT_FOUND', 'CUSTOMER_ABSENT', 'OTHER'
);

CREATE TYPE warehouse_zone AS ENUM (
    'INBOUND', 'SORTING', 'STORAGE', 'OUTBOUND', 'RETURN'
);

CREATE TYPE notification_channel AS ENUM (
    'SMS', 'EMAIL', 'PUSH', 'WHATSAPP'
);

-- ============================================================
-- CORE MASTER TABLES
-- ============================================================

-- CUSTOMER
CREATE TABLE customer (
    customer_id     UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    customer_code   VARCHAR(30) UNIQUE NOT NULL,
    full_name       VARCHAR(255) NOT NULL,
    email           VARCHAR(255) UNIQUE,
    phone           VARCHAR(30) NOT NULL,
    alt_phone       VARCHAR(30),
    address_line1   TEXT NOT NULL,
    address_line2   TEXT,
    city            VARCHAR(100) NOT NULL,
    state           VARCHAR(100),
    postal_code     VARCHAR(20) NOT NULL,
    country         CHAR(2) NOT NULL DEFAULT 'ID',
    is_business     BOOLEAN NOT NULL DEFAULT FALSE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- WAREHOUSE
CREATE TABLE warehouse (
    warehouse_id    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    warehouse_code  VARCHAR(20) UNIQUE NOT NULL,
    name            VARCHAR(255) NOT NULL,
    type            VARCHAR(50) NOT NULL DEFAULT 'STANDARD',  -- HUB, SPOKE, LAST_MILE
    address_line1   TEXT NOT NULL,
    address_line2   TEXT,
    city            VARCHAR(100) NOT NULL,
    state           VARCHAR(100),
    postal_code     VARCHAR(20) NOT NULL,
    country         CHAR(2) NOT NULL DEFAULT 'ID',
    latitude        NUMERIC(10, 7),
    longitude       NUMERIC(10, 7),
    capacity_sqm    NUMERIC(10, 2),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- DRIVER
CREATE TABLE driver (
    driver_id       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    driver_code     VARCHAR(30) UNIQUE NOT NULL,
    full_name       VARCHAR(255) NOT NULL,
    email           VARCHAR(255),
    phone           VARCHAR(30) NOT NULL UNIQUE,
    license_number  VARCHAR(50) NOT NULL UNIQUE,
    license_expiry  DATE NOT NULL,
    is_available    BOOLEAN NOT NULL DEFAULT TRUE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    home_warehouse_id UUID REFERENCES warehouse(warehouse_id),
    rating          NUMERIC(3, 2) CHECK (rating BETWEEN 0 AND 5),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- VEHICLE
CREATE TABLE vehicle (
    vehicle_id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plate_number        VARCHAR(20) UNIQUE NOT NULL,
    vehicle_type        vehicle_type NOT NULL,
    brand               VARCHAR(100),
    model               VARCHAR(100),
    year                SMALLINT,
    max_weight_kg       NUMERIC(8, 2),
    max_volume_m3       NUMERIC(8, 3),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    assigned_warehouse_id UUID REFERENCES warehouse(warehouse_id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- INVENTORY & ORDER
-- ============================================================

-- INVENTORY (stock held at each warehouse)
CREATE TABLE inventory (
    inventory_id        UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    warehouse_id        UUID NOT NULL REFERENCES warehouse(warehouse_id),
    sku                 VARCHAR(100) NOT NULL,
    item_name           VARCHAR(255) NOT NULL,
    description         TEXT,
    quantity_available  INTEGER NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
    quantity_reserved   INTEGER NOT NULL DEFAULT 0 CHECK (quantity_reserved >= 0),
    unit_weight_kg      NUMERIC(8, 3),
    unit_volume_m3      NUMERIC(10, 6),
    zone                warehouse_zone DEFAULT 'STORAGE',
    last_audited_at     TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (warehouse_id, sku)
);

-- ORDER (placed by customer; held by warehouse + sourced from inventory)
CREATE TABLE "order" (
    order_id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_number        VARCHAR(50) UNIQUE NOT NULL,
    customer_id         UUID NOT NULL REFERENCES customer(customer_id),
    warehouse_id        UUID NOT NULL REFERENCES warehouse(warehouse_id),
    -- Recipient info (may differ from customer)
    recipient_name      VARCHAR(255) NOT NULL,
    recipient_phone     VARCHAR(30) NOT NULL,
    recipient_address   TEXT NOT NULL,
    recipient_city      VARCHAR(100) NOT NULL,
    recipient_postal    VARCHAR(20) NOT NULL,
    recipient_lat       NUMERIC(10, 7),
    recipient_lng       NUMERIC(10, 7),
    -- Financial
    declared_value      NUMERIC(14, 2) NOT NULL DEFAULT 0,
    shipping_fee        NUMERIC(14, 2) NOT NULL DEFAULT 0,
    is_cod              BOOLEAN NOT NULL DEFAULT FALSE,
    cod_amount          NUMERIC(14, 2),
    -- Status & Meta
    status              order_status NOT NULL DEFAULT 'PENDING',
    priority            SMALLINT NOT NULL DEFAULT 3 CHECK (priority BETWEEN 1 AND 5),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT cod_amount_required CHECK (
        (is_cod = FALSE) OR (is_cod = TRUE AND cod_amount IS NOT NULL)
    )
);

-- ORDER_ITEM (line items sourced from inventory)
CREATE TABLE order_item (
    order_item_id   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id        UUID NOT NULL REFERENCES "order"(order_id) ON DELETE CASCADE,
    inventory_id    UUID NOT NULL REFERENCES inventory(inventory_id),
    sku             VARCHAR(100) NOT NULL,
    item_name       VARCHAR(255) NOT NULL,
    quantity        INTEGER NOT NULL CHECK (quantity > 0),
    unit_price      NUMERIC(14, 2) NOT NULL,
    weight_kg       NUMERIC(8, 3),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- WAYBILL & PARCEL
-- ============================================================

-- WAYBILL (generated per order; the master shipping document)
CREATE TABLE waybill (
    waybill_id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    waybill_number      VARCHAR(50) UNIQUE NOT NULL,
    order_id            UUID NOT NULL UNIQUE REFERENCES "order"(order_id),
    origin_warehouse_id UUID NOT NULL REFERENCES warehouse(warehouse_id),
    dest_warehouse_id   UUID REFERENCES warehouse(warehouse_id),
    total_weight_kg     NUMERIC(10, 3),
    total_volume_m3     NUMERIC(10, 6),
    service_type        VARCHAR(50) NOT NULL DEFAULT 'REGULAR',  -- EXPRESS, SAME_DAY, etc.
    barcode             VARCHAR(100) UNIQUE NOT NULL,
    qr_code             TEXT,
    generated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- PARCEL (physical package; a waybill can have multiple parcels)
CREATE TABLE parcel (
    parcel_id       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    parcel_number   VARCHAR(60) UNIQUE NOT NULL,
    waybill_id      UUID NOT NULL REFERENCES waybill(waybill_id),
    sequence_no     SMALLINT NOT NULL DEFAULT 1,    -- e.g., 1 of 3
    total_pieces    SMALLINT NOT NULL DEFAULT 1,
    weight_kg       NUMERIC(8, 3),
    length_cm       NUMERIC(7, 2),
    width_cm        NUMERIC(7, 2),
    height_cm       NUMERIC(7, 2),
    status          parcel_status NOT NULL DEFAULT 'CREATED',
    current_warehouse_id UUID REFERENCES warehouse(warehouse_id),
    barcode         VARCHAR(100) UNIQUE NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- SCAN_EVENT (every physical scan of a parcel; triggered by parcel)
CREATE TABLE scan_event (
    scan_event_id   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    parcel_id       UUID NOT NULL REFERENCES parcel(parcel_id),
    event_type      scan_event_type NOT NULL,
    warehouse_id    UUID REFERENCES warehouse(warehouse_id),
    driver_id       UUID REFERENCES driver(driver_id),
    device_id       VARCHAR(100),
    latitude        NUMERIC(10, 7),
    longitude       NUMERIC(10, 7),
    notes           TEXT,
    scanned_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- TRACKING_EVENT (logical status events on the order; powered by scan events)
CREATE TABLE tracking_event (
    tracking_event_id   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id            UUID NOT NULL REFERENCES "order"(order_id),
    event_type          tracking_event_type NOT NULL,
    description         TEXT,
    warehouse_id        UUID REFERENCES warehouse(warehouse_id),
    scan_event_id       UUID REFERENCES scan_event(scan_event_id),
    occurred_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- PICKUP SCHEDULING
-- ============================================================

-- PICKUP_SCHEDULE (warehouse schedules a pickup for an order)
CREATE TABLE pickup_schedule (
    pickup_schedule_id  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id            UUID NOT NULL REFERENCES "order"(order_id),
    warehouse_id        UUID NOT NULL REFERENCES warehouse(warehouse_id),
    scheduled_date      DATE NOT NULL,
    time_window_start   TIME,
    time_window_end     TIME,
    status              task_status NOT NULL DEFAULT 'ASSIGNED',
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- SORTING_BATCH (warehouse groups parcels into a batch by destination zone)
CREATE TABLE sorting_batch (
    sorting_batch_id    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    batch_number        VARCHAR(50) UNIQUE NOT NULL,
    warehouse_id        UUID NOT NULL REFERENCES warehouse(warehouse_id),
    destination_zone    VARCHAR(100),
    pickup_schedule_id  UUID REFERENCES pickup_schedule(pickup_schedule_id),
    total_parcels       INTEGER NOT NULL DEFAULT 0,
    total_weight_kg     NUMERIC(10, 3),
    sorted_at           TIMESTAMPTZ,
    dispatched_at       TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- SORTING_BATCH_PARCEL (many-to-many: parcels in a sorting batch)
CREATE TABLE sorting_batch_parcel (
    sorting_batch_id    UUID NOT NULL REFERENCES sorting_batch(sorting_batch_id),
    parcel_id           UUID NOT NULL REFERENCES parcel(parcel_id),
    added_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (sorting_batch_id, parcel_id)
);

-- ============================================================
-- DELIVERY TASKS
-- ============================================================

-- PICKUP_TASK (driver assigned to pick up from customer)
CREATE TABLE pickup_task (
    pickup_task_id      UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    pickup_schedule_id  UUID NOT NULL REFERENCES pickup_schedule(pickup_schedule_id),
    driver_id           UUID NOT NULL REFERENCES driver(driver_id),
    vehicle_id          UUID REFERENCES vehicle(vehicle_id),
    status              task_status NOT NULL DEFAULT 'ASSIGNED',
    assigned_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    accepted_at         TIMESTAMPTZ,
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- DELIVERY_TASK (driver assigned to deliver to recipient)
CREATE TABLE delivery_task (
    delivery_task_id    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id            UUID NOT NULL REFERENCES "order"(order_id),
    driver_id           UUID NOT NULL REFERENCES driver(driver_id),
    vehicle_id          UUID REFERENCES vehicle(vehicle_id),
    warehouse_id        UUID NOT NULL REFERENCES warehouse(warehouse_id),
    route_sequence      INTEGER,
    status              task_status NOT NULL DEFAULT 'ASSIGNED',
    assigned_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    accepted_at         TIMESTAMPTZ,
    started_at          TIMESTAMPTZ,
    completed_at        TIMESTAMPTZ,
    pod_image_url       TEXT,           -- Proof of Delivery photo
    pod_signature_url   TEXT,
    pod_captured_at     TIMESTAMPTZ,
    recipient_name_pod  VARCHAR(255),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- DELIVERY_ATTEMPT (each attempt to deliver an order; order undergoes attempts)
CREATE TABLE delivery_attempt (
    attempt_id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id            UUID NOT NULL REFERENCES "order"(order_id),
    delivery_task_id    UUID REFERENCES delivery_task(delivery_task_id),
    attempt_number      SMALLINT NOT NULL DEFAULT 1,
    result              delivery_attempt_result NOT NULL,
    attempted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    latitude            NUMERIC(10, 7),
    longitude           NUMERIC(10, 7),
    failure_reason      TEXT,
    next_attempt_date   DATE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- TRIP & LINEHAUL (Transport Service)
-- ============================================================

-- TRIP (vehicle journey between warehouses)
CREATE TABLE trip (
    trip_id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    trip_number         VARCHAR(50) UNIQUE NOT NULL,
    vehicle_id          UUID NOT NULL REFERENCES vehicle(vehicle_id),
    driver_id           UUID NOT NULL REFERENCES driver(driver_id),
    origin_warehouse_id UUID NOT NULL REFERENCES warehouse(warehouse_id),
    dest_warehouse_id   UUID NOT NULL REFERENCES warehouse(warehouse_id),
    status              trip_status NOT NULL DEFAULT 'PLANNED',
    planned_departure   TIMESTAMPTZ,
    actual_departure    TIMESTAMPTZ,
    planned_arrival     TIMESTAMPTZ,
    actual_arrival      TIMESTAMPTZ,
    total_parcels       INTEGER NOT NULL DEFAULT 0,
    total_weight_kg     NUMERIC(10, 3),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- TRIP_LEG (each segment of a multi-stop trip; trip consists_of legs)
CREATE TABLE trip_leg (
    trip_leg_id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    trip_id             UUID NOT NULL REFERENCES trip(trip_id),
    leg_sequence        SMALLINT NOT NULL,
    leg_type            trip_leg_type NOT NULL,
    origin_warehouse_id UUID REFERENCES warehouse(warehouse_id),
    dest_warehouse_id   UUID REFERENCES warehouse(warehouse_id),
    departed_at         TIMESTAMPTZ,
    arrived_at          TIMESTAMPTZ,
    distance_km         NUMERIC(8, 2),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (trip_id, leg_sequence)
);

-- TRIP_PARCEL (parcels loaded onto a trip)
CREATE TABLE trip_parcel (
    trip_id     UUID NOT NULL REFERENCES trip(trip_id),
    parcel_id   UUID NOT NULL REFERENCES parcel(parcel_id),
    loaded_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    unloaded_at TIMESTAMPTZ,
    PRIMARY KEY (trip_id, parcel_id)
);

-- ============================================================
-- RETURNS
-- ============================================================

-- RETURN (initiated when order cannot be delivered)
CREATE TABLE return (
    return_id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    return_number       VARCHAR(50) UNIQUE NOT NULL,
    order_id            UUID NOT NULL REFERENCES "order"(order_id),
    reason              return_reason NOT NULL,
    initiated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    initiated_by        VARCHAR(100),   -- system, driver, customer, ops
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- RETURN_TRACKING (tracks the return journey; associated_with return)
CREATE TABLE return_tracking (
    return_tracking_id  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    return_id           UUID NOT NULL REFERENCES return(return_id),
    current_warehouse_id UUID REFERENCES warehouse(warehouse_id),
    status              parcel_status NOT NULL DEFAULT 'RETURN_INITIATED',
    event_description   TEXT,
    occurred_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- COD & FINANCE
-- ============================================================

-- COD_TRANSACTION (cash-on-delivery collection; has_if_cod on order)
CREATE TABLE cod_transaction (
    cod_transaction_id  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id            UUID NOT NULL REFERENCES "order"(order_id),
    delivery_task_id    UUID REFERENCES delivery_task(delivery_task_id),
    driver_id           UUID NOT NULL REFERENCES driver(driver_id),
    amount_expected     NUMERIC(14, 2) NOT NULL,
    amount_collected    NUMERIC(14, 2),
    currency            CHAR(3) NOT NULL DEFAULT 'IDR',
    status              cod_status NOT NULL DEFAULT 'PENDING',
    collected_at        TIMESTAMPTZ,
    remitted_at         TIMESTAMPTZ,
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- SETTLEMENT (COD reconciliation → financial settlement)
CREATE TABLE settlement (
    settlement_id       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    settlement_number   VARCHAR(50) UNIQUE NOT NULL,
    cod_transaction_id  UUID NOT NULL REFERENCES cod_transaction(cod_transaction_id),
    customer_id         UUID NOT NULL REFERENCES customer(customer_id),
    gross_amount        NUMERIC(14, 2) NOT NULL,
    fee_amount          NUMERIC(14, 2) NOT NULL DEFAULT 0,
    net_amount          NUMERIC(14, 2) NOT NULL,
    currency            CHAR(3) NOT NULL DEFAULT 'IDR',
    status              settlement_status NOT NULL DEFAULT 'PENDING',
    settled_at          TIMESTAMPTZ,
    bank_reference      VARCHAR(100),
    notes               TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- NOTIFICATIONS (from Image 2: Notification Service)
-- ============================================================

CREATE TABLE notification_log (
    notification_id     UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    order_id            UUID REFERENCES "order"(order_id),
    customer_id         UUID REFERENCES customer(customer_id),
    channel             notification_channel NOT NULL,
    recipient           VARCHAR(255) NOT NULL,   -- phone or email
    subject             VARCHAR(255),
    body                TEXT NOT NULL,
    tracking_event_id   UUID REFERENCES tracking_event(tracking_event_id),
    is_sent             BOOLEAN NOT NULL DEFAULT FALSE,
    sent_at             TIMESTAMPTZ,
    error_message       TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- EVENT STORE (from Image 2: Event Store / Push Events)
-- ============================================================

CREATE TABLE event_store (
    event_store_id  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    aggregate_type  VARCHAR(100) NOT NULL,   -- ORDER, PARCEL, DRIVER, etc.
    aggregate_id    UUID NOT NULL,
    event_type      VARCHAR(100) NOT NULL,
    payload         JSONB NOT NULL DEFAULT '{}',
    metadata        JSONB NOT NULL DEFAULT '{}',
    sequence_no     BIGSERIAL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- INDEXES
-- ============================================================

-- Customer
CREATE INDEX idx_customer_phone ON customer(phone);
CREATE INDEX idx_customer_email ON customer(email);

-- Order
CREATE INDEX idx_order_customer ON "order"(customer_id);
CREATE INDEX idx_order_warehouse ON "order"(warehouse_id);
CREATE INDEX idx_order_status ON "order"(status);
CREATE INDEX idx_order_created_at ON "order"(created_at DESC);
CREATE INDEX idx_order_number ON "order"(order_number);

-- Waybill
CREATE INDEX idx_waybill_order ON waybill(order_id);
CREATE INDEX idx_waybill_barcode ON waybill(barcode);

-- Parcel
CREATE INDEX idx_parcel_waybill ON parcel(waybill_id);
CREATE INDEX idx_parcel_barcode ON parcel(barcode);
CREATE INDEX idx_parcel_status ON parcel(status);
CREATE INDEX idx_parcel_warehouse ON parcel(current_warehouse_id);

-- Scan Event
CREATE INDEX idx_scan_event_parcel ON scan_event(parcel_id);
CREATE INDEX idx_scan_event_type ON scan_event(event_type);
CREATE INDEX idx_scan_event_scanned_at ON scan_event(scanned_at DESC);

-- Tracking Event
CREATE INDEX idx_tracking_event_order ON tracking_event(order_id);
CREATE INDEX idx_tracking_event_type ON tracking_event(event_type);
CREATE INDEX idx_tracking_event_occurred_at ON tracking_event(occurred_at DESC);

-- Pickup Schedule
CREATE INDEX idx_pickup_schedule_order ON pickup_schedule(order_id);
CREATE INDEX idx_pickup_schedule_date ON pickup_schedule(scheduled_date);
CREATE INDEX idx_pickup_schedule_warehouse ON pickup_schedule(warehouse_id);

-- Sorting Batch
CREATE INDEX idx_sorting_batch_warehouse ON sorting_batch(warehouse_id);

-- Delivery Task
CREATE INDEX idx_delivery_task_order ON delivery_task(order_id);
CREATE INDEX idx_delivery_task_driver ON delivery_task(driver_id);
CREATE INDEX idx_delivery_task_status ON delivery_task(status);

-- Delivery Attempt
CREATE INDEX idx_delivery_attempt_order ON delivery_attempt(order_id);

-- Trip
CREATE INDEX idx_trip_vehicle ON trip(vehicle_id);
CREATE INDEX idx_trip_driver ON trip(driver_id);
CREATE INDEX idx_trip_status ON trip(status);
CREATE INDEX idx_trip_origin ON trip(origin_warehouse_id);
CREATE INDEX idx_trip_dest ON trip(dest_warehouse_id);

-- COD
CREATE INDEX idx_cod_order ON cod_transaction(order_id);
CREATE INDEX idx_cod_driver ON cod_transaction(driver_id);
CREATE INDEX idx_cod_status ON cod_transaction(status);

-- Settlement
CREATE INDEX idx_settlement_cod ON settlement(cod_transaction_id);
CREATE INDEX idx_settlement_customer ON settlement(customer_id);
CREATE INDEX idx_settlement_status ON settlement(status);

-- Return
CREATE INDEX idx_return_order ON return(order_id);

-- Inventory
CREATE INDEX idx_inventory_warehouse ON inventory(warehouse_id);
CREATE INDEX idx_inventory_sku ON inventory(sku);

-- Event Store
CREATE INDEX idx_event_store_aggregate ON event_store(aggregate_type, aggregate_id);
CREATE INDEX idx_event_store_created_at ON event_store(created_at DESC);

-- Notification
CREATE INDEX idx_notification_order ON notification_log(order_id);
CREATE INDEX idx_notification_customer ON notification_log(customer_id);

-- ============================================================
-- UPDATED_AT TRIGGER FUNCTION
-- ============================================================

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply trigger to all tables with updated_at
DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'customer', 'warehouse', 'driver', 'vehicle',
        'inventory', '"order"', 'waybill', 'parcel',
        'pickup_schedule', 'sorting_batch', 'pickup_task',
        'delivery_task', 'trip', 'return', 'cod_transaction', 'settlement'
    ]
    LOOP
        EXECUTE format(
            'CREATE TRIGGER trg_%s_updated_at
             BEFORE UPDATE ON %s
             FOR EACH ROW EXECUTE FUNCTION update_updated_at()',
            regexp_replace(t, '[^a-z0-9]', '', 'g'), t
        );
    END LOOP;
END;
$$;

-- ============================================================
-- VIEWS
-- ============================================================

-- Order tracking summary (customer-facing)
CREATE VIEW v_order_tracking AS
SELECT
    o.order_number,
    o.status AS order_status,
    c.full_name AS customer_name,
    c.phone AS customer_phone,
    o.recipient_name,
    o.recipient_address,
    o.recipient_city,
    w.name AS origin_warehouse,
    o.is_cod,
    o.cod_amount,
    te.event_type AS latest_event,
    te.description AS latest_event_desc,
    te.occurred_at AS latest_event_time,
    o.created_at AS order_date
FROM "order" o
JOIN customer c ON o.customer_id = c.customer_id
JOIN warehouse w ON o.warehouse_id = w.warehouse_id
LEFT JOIN LATERAL (
    SELECT event_type, description, occurred_at
    FROM tracking_event
    WHERE order_id = o.order_id
    ORDER BY occurred_at DESC
    LIMIT 1
) te ON TRUE;

-- Driver daily task summary
CREATE VIEW v_driver_daily_tasks AS
SELECT
    d.driver_code,
    d.full_name AS driver_name,
    COUNT(DISTINCT dt.delivery_task_id) AS delivery_tasks,
    COUNT(DISTINCT pt.pickup_task_id) AS pickup_tasks,
    COUNT(DISTINCT da.attempt_id) FILTER (
        WHERE da.result = 'SUCCESS'
    ) AS successful_deliveries,
    COUNT(DISTINCT ct.cod_transaction_id) FILTER (
        WHERE ct.status = 'COLLECTED'
    ) AS cod_collected,
    SUM(ct.amount_collected) AS total_cod_amount
FROM driver d
LEFT JOIN delivery_task dt ON d.driver_id = dt.driver_id
    AND dt.assigned_at::DATE = CURRENT_DATE
LEFT JOIN pickup_task pt ON d.driver_id = pt.driver_id
    AND pt.assigned_at::DATE = CURRENT_DATE
LEFT JOIN delivery_attempt da ON dt.delivery_task_id = da.delivery_task_id
LEFT JOIN cod_transaction ct ON d.driver_id = ct.driver_id
    AND ct.collected_at::DATE = CURRENT_DATE
WHERE d.is_active = TRUE
GROUP BY d.driver_id, d.driver_code, d.full_name;

-- Warehouse throughput view
CREATE VIEW v_warehouse_throughput AS
SELECT
    w.warehouse_code,
    w.name AS warehouse_name,
    w.city,
    COUNT(DISTINCT se.scan_event_id) FILTER (
        WHERE se.event_type = 'INBOUND_SCAN'
        AND se.scanned_at >= NOW() - INTERVAL '24 hours'
    ) AS inbound_last_24h,
    COUNT(DISTINCT se.scan_event_id) FILTER (
        WHERE se.event_type = 'OUTBOUND_SCAN'
        AND se.scanned_at >= NOW() - INTERVAL '24 hours'
    ) AS outbound_last_24h,
    COUNT(DISTINCT p.parcel_id) FILTER (
        WHERE p.current_warehouse_id = w.warehouse_id
        AND p.status IN ('WAREHOUSE_INBOUND', 'SORTED')
    ) AS parcels_in_warehouse
FROM warehouse w
LEFT JOIN scan_event se ON w.warehouse_id = se.warehouse_id
LEFT JOIN parcel p ON w.warehouse_id = p.current_warehouse_id
WHERE w.is_active = TRUE
GROUP BY w.warehouse_id, w.warehouse_code, w.name, w.city;

-- ============================================================
-- SAMPLE SEQUENCE NUMBERS
-- ============================================================

CREATE SEQUENCE seq_order_number START 100001;
CREATE SEQUENCE seq_waybill_number START 200001;
CREATE SEQUENCE seq_parcel_number START 300001;
CREATE SEQUENCE seq_trip_number START 400001;
CREATE SEQUENCE seq_sorting_batch_number START 500001;
CREATE SEQUENCE seq_return_number START 600001;
CREATE SEQUENCE seq_settlement_number START 700001;

-- ============================================================
-- COMMENTS
-- ============================================================

COMMENT ON TABLE customer IS 'End customers who place orders';
COMMENT ON TABLE warehouse IS 'Physical warehouse/hub locations in the network';
COMMENT ON TABLE driver IS 'Field drivers for pickup and delivery';
COMMENT ON TABLE vehicle IS 'Fleet vehicles used for trips and delivery tasks';
COMMENT ON TABLE inventory IS 'Stock held at each warehouse per SKU';
COMMENT ON TABLE "order" IS 'Customer shipment orders; core business entity';
COMMENT ON TABLE waybill IS 'Shipping document generated per order; links order to physical parcels';
COMMENT ON TABLE parcel IS 'Physical package(s) representing a waybill';
COMMENT ON TABLE scan_event IS 'Every barcode scan of a parcel at any point in the network';
COMMENT ON TABLE tracking_event IS 'Logical tracking milestones surfaced to the customer';
COMMENT ON TABLE pickup_schedule IS 'Scheduled pickup window for an order from the customer';
COMMENT ON TABLE sorting_batch IS 'Grouped parcels sorted by destination zone in a warehouse';
COMMENT ON TABLE pickup_task IS 'Driver task to collect parcel from customer/merchant';
COMMENT ON TABLE delivery_task IS 'Driver task to deliver parcel to recipient; includes POD';
COMMENT ON TABLE delivery_attempt IS 'Each physical delivery attempt with outcome';
COMMENT ON TABLE trip IS 'Linehaul/transport vehicle journey between warehouses';
COMMENT ON TABLE trip_leg IS 'Individual segment of a multi-leg trip';
COMMENT ON TABLE return IS 'Return request when order cannot be completed';
COMMENT ON TABLE return_tracking IS 'Tracking events during the return journey';
COMMENT ON TABLE cod_transaction IS 'Cash-on-delivery collection record per order';
COMMENT ON TABLE settlement IS 'Financial settlement after COD reconciliation';
COMMENT ON TABLE notification_log IS 'SMS/Email/Push notifications sent to customers';
COMMENT ON TABLE event_store IS 'Append-only event log for event-driven architecture';
