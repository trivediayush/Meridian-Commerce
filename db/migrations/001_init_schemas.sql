-- Meridian Commerce — Production PostgreSQL 16 Schema Migration
-- Design: Logical schema isolation per microservice (catalog, inventory, orders, payments)
-- Runs identically in local Docker Compose and Kubernetes-native PostgreSQL 16
-- (StatefulSet with encrypted gp3 PVCs or 3-node CloudNativePG HA cluster).

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. CATALOG SERVICE SCHEMA (Java / Spring Boot)
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS catalog;

CREATE TABLE IF NOT EXISTS catalog.products (
    sku             VARCHAR(40) PRIMARY KEY,
    name            VARCHAR(180) NOT NULL,
    category        VARCHAR(80)  NOT NULL,
    unit_price_cents INTEGER     NOT NULL CHECK (unit_price_cents > 0),
    currency        CHAR(3)      NOT NULL DEFAULT 'USD',
    warehouse_zone  VARCHAR(32)  NOT NULL DEFAULT 'US-EAST-A1',
    active          BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_catalog_products_category ON catalog.products (category);

-- ============================================================================
-- 2. INVENTORY SERVICE SCHEMA (Python / FastAPI)
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS inventory;

CREATE TABLE IF NOT EXISTS inventory.stock (
    sku             VARCHAR(40) PRIMARY KEY,
    available_qty   INTEGER     NOT NULL CHECK (available_qty >= 0),
    reserved_qty    INTEGER     NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
    reorder_point   INTEGER     NOT NULL DEFAULT 15 CHECK (reorder_point >= 0),
    version         BIGINT      NOT NULL DEFAULT 1,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory.reservations (
    reservation_id  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id        VARCHAR(64) NOT NULL,
    sku             VARCHAR(40) NOT NULL REFERENCES inventory.stock(sku),
    quantity        INTEGER     NOT NULL CHECK (quantity > 0),
    status          VARCHAR(24) NOT NULL CHECK (status IN ('RESERVED', 'COMMITTED', 'RELEASED')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_res_order ON inventory.reservations (order_id);

-- ============================================================================
-- 3. ORDERS SERVICE SCHEMA (Node.js / Express Saga Orchestrator)
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS orders;

CREATE TABLE IF NOT EXISTS orders.orders (
    id              VARCHAR(64)  PRIMARY KEY,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    customer_email  VARCHAR(255) NOT NULL,
    sku             VARCHAR(40)  NOT NULL,
    product_name    VARCHAR(180) NOT NULL,
    quantity        INTEGER      NOT NULL CHECK (quantity > 0),
    total_cents     INTEGER      NOT NULL CHECK (total_cents > 0),
    status          VARCHAR(32)  NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED')),
    payment_tx_id   VARCHAR(64),
    request_id      VARCHAR(64)  NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders.orders (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_status     ON orders.orders (status);

-- ============================================================================
-- 4. PAYMENTS SERVICE SCHEMA (Go / Double-Entry Ledger)
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS payments;

CREATE TABLE IF NOT EXISTS payments.transactions (
    tx_id           VARCHAR(64)  PRIMARY KEY,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    order_id        VARCHAR(64)  NOT NULL,
    amount_cents    INTEGER      NOT NULL CHECK (amount_cents > 0),
    currency        CHAR(3)      NOT NULL DEFAULT 'USD',
    entry_type      VARCHAR(24)  NOT NULL CHECK (entry_type IN ('CAPTURE', 'REFUND')),
    status          VARCHAR(24)  NOT NULL CHECK (status IN ('CAPTURED', 'REFUNDED', 'DECLINED')),
    payment_method  VARCHAR(48)  NOT NULL DEFAULT 'ACH-CORPORATE',
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments.transactions (order_id);

-- ============================================================================
-- SEED DATA (Idempotent)
-- ============================================================================
INSERT INTO catalog.products (sku, name, category, unit_price_cents, warehouse_zone) VALUES
    ('IND-SRV-4200', 'Edge Compute Chassis 4U (Dual-PSU)', 'Compute Hardware', 284000, 'US-EAST-A1'),
    ('NET-SFP-100G', 'QSFP28 100GbE Optical Transceiver',   'Networking',        42500, 'US-EAST-A2'),
    ('PWR-PDU-32A',  'Metered 32A Rack PDU (24-Outlet)',    'Power Systems',     89000, 'US-WEST-B1'),
    ('SEN-THM-09',   'Modbus Thermal Array Sensor Module',  'Telemetry',         18500, 'EU-CENT-C1'),
    ('STO-NVME-15T', 'Enterprise U.3 15.36TB NVMe Drive',   'Storage',          196000, 'US-EAST-A1'),
    ('SEC-HSM-PCI',  'FIPS 140-3 PCIe Hardware Security Card', 'Security',      345000, 'US-WEST-B2')
ON CONFLICT (sku) DO NOTHING;

INSERT INTO inventory.stock (sku, available_qty, reserved_qty, reorder_point) VALUES
    ('IND-SRV-4200', 42, 4, 10),
    ('NET-SFP-100G', 185, 12, 40),
    ('PWR-PDU-32A',  64, 6, 15),
    ('SEN-THM-09',   210, 8, 50),
    ('STO-NVME-15T', 28, 3, 12),
    ('SEC-HSM-PCI',  14, 2, 8)
ON CONFLICT (sku) DO NOTHING;

COMMIT;
