-- Identity, RBAC, PII controls, security audit, and private POD metadata.
-- Apply after logistics_db_schema.sql. This migration is safe to re-run.

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
    CREATE TYPE user_status AS ENUM ('INVITED', 'ACTIVE', 'LOCKED', 'DISABLED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE pod_asset_status AS ENUM ('PENDING_UPLOAD', 'AVAILABLE', 'REJECTED', 'DELETED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE pod_asset_kind AS ENUM ('DELIVERY_PHOTO', 'SIGNATURE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS app_user (
    user_id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email               CITEXT NOT NULL UNIQUE,
    password_hash       TEXT NOT NULL,
    display_name        VARCHAR(255) NOT NULL,
    status              user_status NOT NULL DEFAULT 'INVITED',
    customer_id         UUID REFERENCES customer(customer_id),
    driver_id           UUID REFERENCES driver(driver_id),
    failed_login_count  INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
    locked_until        TIMESTAMPTZ,
    token_version       INTEGER NOT NULL DEFAULT 0 CHECK (token_version >= 0),
    password_changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at       TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT app_user_single_subject CHECK (
        NOT (customer_id IS NOT NULL AND driver_id IS NOT NULL)
    )
);

CREATE TABLE IF NOT EXISTS role (
    role_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code         VARCHAR(80) NOT NULL UNIQUE,
    name         VARCHAR(120) NOT NULL,
    description  TEXT,
    is_system    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permission (
    permission_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code          VARCHAR(120) NOT NULL UNIQUE,
    description   TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_role (
    user_id     UUID NOT NULL REFERENCES app_user(user_id) ON DELETE CASCADE,
    role_id     UUID NOT NULL REFERENCES role(role_id) ON DELETE CASCADE,
    assigned_by UUID REFERENCES app_user(user_id),
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS role_permission (
    role_id       UUID NOT NULL REFERENCES role(role_id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permission(permission_id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

-- PII is encrypted in the application with AES-256-GCM. Keeping it outside the
-- order row makes accidental SELECT * exposure less likely. Ciphertext includes
-- its IV and authentication tag; phone_lookup_hash is an HMAC blind index.
CREATE TABLE IF NOT EXISTS order_pii (
    order_id                 UUID PRIMARY KEY REFERENCES "order"(order_id) ON DELETE CASCADE,
    recipient_name_cipher    TEXT NOT NULL,
    recipient_phone_cipher   TEXT NOT NULL,
    recipient_address_cipher TEXT NOT NULL,
    recipient_city_cipher    TEXT NOT NULL,
    recipient_postal_cipher  TEXT NOT NULL,
    phone_lookup_hash        CHAR(64),
    key_version              SMALLINT NOT NULL DEFAULT 1 CHECK (key_version > 0),
    migrated_at              TIMESTAMPTZ,
    created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pod_asset (
    pod_asset_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    delivery_task_id  UUID NOT NULL REFERENCES delivery_task(delivery_task_id),
    order_id          UUID NOT NULL REFERENCES "order"(order_id),
    kind              pod_asset_kind NOT NULL,
    status            pod_asset_status NOT NULL DEFAULT 'PENDING_UPLOAD',
    storage_bucket    VARCHAR(255) NOT NULL,
    storage_key       TEXT NOT NULL UNIQUE,
    content_type      VARCHAR(80) NOT NULL CHECK (
        content_type IN ('image/jpeg', 'image/png', 'image/webp')
    ),
    size_bytes        BIGINT NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
    sha256_hex        CHAR(64) NOT NULL CHECK (sha256_hex ~ '^[0-9a-f]{64}$'),
    created_by        UUID NOT NULL REFERENCES app_user(user_id),
    verified_at       TIMESTAMPTZ,
    rejected_reason   TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT pod_available_is_verified CHECK (
        status <> 'AVAILABLE' OR verified_at IS NOT NULL
    )
);

CREATE TABLE IF NOT EXISTS security_audit_event (
    audit_event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id  UUID REFERENCES app_user(user_id),
    action         VARCHAR(120) NOT NULL,
    resource_type  VARCHAR(80),
    resource_id    UUID,
    outcome        VARCHAR(20) NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILURE')),
    request_id     UUID,
    source_ip      INET,
    user_agent     TEXT,
    metadata       JSONB NOT NULL DEFAULT '{}',
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_app_user_customer ON app_user(customer_id) WHERE customer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_app_user_driver ON app_user(driver_id) WHERE driver_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_user_role_role ON user_role(role_id);
CREATE INDEX IF NOT EXISTS idx_role_permission_permission ON role_permission(permission_id);
CREATE INDEX IF NOT EXISTS idx_order_pii_phone_hash ON order_pii(phone_lookup_hash) WHERE phone_lookup_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pod_task ON pod_asset(delivery_task_id);
CREATE INDEX IF NOT EXISTS idx_pod_order ON pod_asset(order_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor_created ON security_audit_event(actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_resource ON security_audit_event(resource_type, resource_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_app_user_updated_at ON app_user;
CREATE TRIGGER trg_app_user_updated_at BEFORE UPDATE ON app_user
FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_order_pii_updated_at ON order_pii;
CREATE TRIGGER trg_order_pii_updated_at BEFORE UPDATE ON order_pii
FOR EACH ROW EXECUTE FUNCTION update_updated_at();
DROP TRIGGER IF EXISTS trg_pod_asset_updated_at ON pod_asset;
CREATE TRIGGER trg_pod_asset_updated_at BEFORE UPDATE ON pod_asset
FOR EACH ROW EXECUTE FUNCTION update_updated_at();

INSERT INTO role (code, name, description, is_system) VALUES
    ('ADMIN', 'Administrator', 'Full platform administration', TRUE),
    ('OPS_MANAGER', 'Operations Manager', 'Manages delivery operations', TRUE),
    ('DISPATCHER', 'Dispatcher', 'Assigns pickup and delivery work', TRUE),
    ('DRIVER', 'Driver', 'Performs assigned pickup and delivery work', TRUE),
    ('FINANCE', 'Finance', 'Manages COD and settlements', TRUE),
    ('SUPPORT', 'Support', 'Customer support with masked PII by default', TRUE),
    ('CUSTOMER', 'Customer', 'Reads own orders and proof of delivery', TRUE)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description;

INSERT INTO permission (code, description) VALUES
    ('users.manage', 'Create, disable, and assign roles to users'),
    ('roles.manage', 'Manage role-to-permission mappings'),
    ('orders.read', 'Read orders within the caller resource scope'),
    ('orders.pii.read', 'Reveal decrypted recipient PII and record access'),
    ('delivery.manage', 'Assign and manage delivery tasks'),
    ('pod.create', 'Upload POD for an authorized delivery task'),
    ('pod.read', 'Read POD for an authorized order or task'),
    ('pod.review', 'Review or reject POD assets'),
    ('finance.manage', 'Manage COD and settlements'),
    ('audit.read', 'Read security audit events')
ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description;

WITH grants(role_code, permission_code) AS (VALUES
    ('ADMIN', 'users.manage'), ('ADMIN', 'roles.manage'), ('ADMIN', 'orders.read'),
    ('ADMIN', 'orders.pii.read'), ('ADMIN', 'delivery.manage'), ('ADMIN', 'pod.create'),
    ('ADMIN', 'pod.read'), ('ADMIN', 'pod.review'), ('ADMIN', 'finance.manage'), ('ADMIN', 'audit.read'),
    ('OPS_MANAGER', 'orders.read'), ('OPS_MANAGER', 'orders.pii.read'),
    ('OPS_MANAGER', 'delivery.manage'), ('OPS_MANAGER', 'pod.read'), ('OPS_MANAGER', 'pod.review'),
    ('DISPATCHER', 'orders.read'), ('DISPATCHER', 'delivery.manage'), ('DISPATCHER', 'pod.read'),
    ('DRIVER', 'orders.read'), ('DRIVER', 'pod.create'), ('DRIVER', 'pod.read'),
    ('FINANCE', 'orders.read'), ('FINANCE', 'finance.manage'),
    ('SUPPORT', 'orders.read'),
    ('CUSTOMER', 'orders.read'), ('CUSTOMER', 'pod.read')
)
INSERT INTO role_permission(role_id, permission_id)
SELECT r.role_id, p.permission_id
FROM grants g JOIN role r ON r.code = g.role_code
JOIN permission p ON p.code = g.permission_code
ON CONFLICT DO NOTHING;

-- Safe default for SQL/reporting consumers: PII is masked and encrypted values
-- never appear in this view. Elevated PII access goes through the audited API.
CREATE OR REPLACE VIEW v_order_redacted WITH (security_barrier = true) AS
SELECT
    o.order_id, o.order_number, o.customer_id, o.warehouse_id,
    CASE WHEN length(o.recipient_name) <= 1 THEN '*' ELSE left(o.recipient_name, 1) || '***' END AS recipient_name,
    CASE WHEN length(o.recipient_phone) <= 4 THEN '****' ELSE repeat('*', length(o.recipient_phone) - 4) || right(o.recipient_phone, 4) END AS recipient_phone,
    '[REDACTED]'::TEXT AS recipient_address,
    o.recipient_city,
    CASE WHEN length(o.recipient_postal) <= 2 THEN '**' ELSE left(o.recipient_postal, 2) || repeat('*', length(o.recipient_postal) - 2) END AS recipient_postal,
    o.declared_value, o.shipping_fee, o.is_cod, o.cod_amount,
    o.status, o.priority, o.created_at, o.updated_at
FROM "order" o;

COMMENT ON TABLE order_pii IS 'AES-256-GCM encrypted order recipient PII; plaintext legacy order columns must be removed after backfill';
COMMENT ON TABLE pod_asset IS 'Metadata for POD objects in a private object-storage bucket; never stores public URLs';
COMMENT ON TABLE security_audit_event IS 'Append-only application security and PII access audit trail';
