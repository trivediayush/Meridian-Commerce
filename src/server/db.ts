import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { calculateOrderTotalCents, evaluateStockHealth } from './domain';

export interface ProductRecord {
  sku: string;
  name: string;
  category: string;
  unitPriceCents: number;
  currency: string;
  warehouseZone: string;
  active: boolean;
  updatedAt: string;
}

export interface InventoryRecord {
  sku: string;
  productName: string;
  category: string;
  unitPriceCents: number;
  warehouseZone: string;
  availableQty: number;
  reservedQty: number;
  reorderPoint: number;
  version: number;
  health: 'NOMINAL' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  updatedAt: string;
}

export interface OrderRecord {
  id: string;
  idempotencyKey: string;
  customerEmail: string;
  sku: string;
  productName: string;
  quantity: number;
  totalCents: number;
  status: 'CONFIRMED' | 'REFUNDED' | 'FAILED';
  paymentTxId: string;
  paymentMethod: string;
  requestId: string;
  createdAt: string;
}

export interface PaymentRecord {
  txId: string;
  idempotencyKey: string;
  orderId: string;
  amountCents: number;
  currency: string;
  entryType: 'CAPTURE' | 'REFUND';
  status: 'CAPTURED' | 'REFUNDED';
  paymentMethod: string;
  createdAt: string;
}

export interface TraceSpanRecord {
  id: number;
  requestId: string;
  orderId: string | null;
  service: 'nginx-gateway' | 'catalog-java' | 'inventory-python' | 'orders-node' | 'payments-go' | 'postgres-db';
  operation: string;
  statusCode: number;
  durationMs: number;
  createdAt: string;
}

export class MeridianStore {
  private db: Database.Database;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(path.resolve(dbPath));
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.migrate();
    this.seedIfEmpty();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS catalog_products (
        sku TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents > 0),
        currency TEXT NOT NULL DEFAULT 'USD',
        warehouse_zone TEXT NOT NULL DEFAULT 'US-EAST-A1',
        active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS inventory_stock (
        sku TEXT PRIMARY KEY REFERENCES catalog_products(sku) ON DELETE CASCADE,
        available_qty INTEGER NOT NULL CHECK (available_qty >= 0),
        reserved_qty INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
        reorder_point INTEGER NOT NULL DEFAULT 15 CHECK (reorder_point >= 0),
        version INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        customer_email TEXT NOT NULL,
        sku TEXT NOT NULL,
        product_name TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        total_cents INTEGER NOT NULL CHECK (total_cents > 0),
        status TEXT NOT NULL CHECK (status IN ('CONFIRMED', 'REFUNDED', 'FAILED')),
        payment_tx_id TEXT NOT NULL,
        payment_method TEXT NOT NULL DEFAULT 'ACH-CORPORATE',
        request_id TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payment_transactions (
        tx_id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL UNIQUE,
        order_id TEXT NOT NULL,
        amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
        currency TEXT NOT NULL DEFAULT 'USD',
        entry_type TEXT NOT NULL CHECK (entry_type IN ('CAPTURE', 'REFUND')),
        status TEXT NOT NULL CHECK (status IN ('CAPTURED', 'REFUNDED')),
        payment_method TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS trace_spans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        request_id TEXT NOT NULL,
        order_id TEXT,
        service TEXT NOT NULL,
        operation TEXT NOT NULL,
        status_code INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS runbook_progress (
        step_id TEXT PRIMARY KEY,
        completed INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );
    `);
  }

  private seedIfEmpty(): void {
    const count = (this.db.prepare('SELECT COUNT(*) AS cnt FROM catalog_products').get() as { cnt: number }).cnt;
    if (count > 0) return;

    const now = new Date().toISOString();
    const insertProduct = this.db.prepare(`
      INSERT INTO catalog_products (sku, name, category, unit_price_cents, currency, warehouse_zone, active, updated_at)
      VALUES (?, ?, ?, ?, 'USD', ?, 1, ?)
    `);
    const insertStock = this.db.prepare(`
      INSERT INTO inventory_stock (sku, available_qty, reserved_qty, reorder_point, version, updated_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `);

    const seedProducts: Array<[string, string, string, number, string, number, number, number]> = [
      ['IND-SRV-4200', 'Edge Compute Chassis 4U (Dual-PSU)', 'Compute Hardware', 284000, 'US-EAST-A1', 42, 4, 10],
      ['NET-SFP-100G', 'QSFP28 100GbE Optical Transceiver', 'Networking', 42500, 'US-EAST-A2', 185, 12, 40],
      ['PWR-PDU-32A', 'Metered 32A Rack PDU (24-Outlet)', 'Power Systems', 89000, 'US-WEST-B1', 64, 6, 15],
      ['SEN-THM-09', 'Modbus Thermal Array Sensor Module', 'Telemetry', 18500, 'EU-CENT-C1', 210, 8, 50],
      ['STO-NVME-15T', 'Enterprise U.3 15.36TB NVMe Drive', 'Storage', 196000, 'US-EAST-A1', 11, 3, 12],
      ['SEC-HSM-PCI', 'FIPS 140-3 PCIe Hardware Security Card', 'Security', 345000, 'US-WEST-B2', 14, 2, 8],
    ];

    const seedTx = this.db.transaction(() => {
      for (const [sku, name, category, price, zone, avail, reserved, reorder] of seedProducts) {
        insertProduct.run(sku, name, category, price, zone, now);
        insertStock.run(sku, avail, reserved, reorder, now);
      }
    });
    seedTx();

    // Seed two real historical distributed orders with spans so dashboards are rich on first load
    this.createOrderSaga({
      customerEmail: 'procurement@kestrel-robotics.io',
      sku: 'IND-SRV-4200',
      quantity: 2,
      paymentMethod: 'WIRE-NET30',
      idempotencyKey: 'seed-idem-kestrel-001',
    });
    this.createOrderSaga({
      customerEmail: 'infra-ops@helio-grid.com',
      sku: 'NET-SFP-100G',
      quantity: 6,
      paymentMethod: 'ACH-CORPORATE',
      idempotencyKey: 'seed-idem-helio-002',
    });
  }

  listProducts(category?: string): ProductRecord[] {
    const rows = category
      ? (this.db
          .prepare('SELECT * FROM catalog_products WHERE LOWER(category) = LOWER(?) ORDER BY name ASC')
          .all(category) as Record<string, unknown>[])
      : (this.db.prepare('SELECT * FROM catalog_products ORDER BY name ASC').all() as Record<string, unknown>[]);
    return rows.map((r) => ({
      sku: String(r.sku),
      name: String(r.name),
      category: String(r.category),
      unitPriceCents: Number(r.unit_price_cents),
      currency: String(r.currency),
      warehouseZone: String(r.warehouse_zone),
      active: Boolean(r.active),
      updatedAt: String(r.updated_at),
    }));
  }

  createProduct(input: {
    sku: string;
    name: string;
    category: string;
    unitPriceCents: number;
    warehouseZone: string;
    initialStock: number;
    reorderPoint: number;
  }): InventoryRecord {
    const now = new Date().toISOString();
    const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
    const existing = this.db.prepare('SELECT sku FROM catalog_products WHERE sku = ?').get(input.sku);
    if (existing) {
      throw new Error(`SKU ${input.sku} already exists in catalog`);
    }

    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO catalog_products (sku, name, category, unit_price_cents, currency, warehouse_zone, active, updated_at)
           VALUES (?, ?, ?, ?, 'USD', ?, 1, ?)`,
        )
        .run(input.sku, input.name, input.category, input.unitPriceCents, input.warehouseZone, now);

      this.db
        .prepare(
          `INSERT INTO inventory_stock (sku, available_qty, reserved_qty, reorder_point, version, updated_at)
           VALUES (?, ?, 0, ?, 1, ?)`,
        )
        .run(input.sku, input.initialStock, input.reorderPoint, now);

      this.recordSpan(requestId, null, 'nginx-gateway', 'POST /api/catalog/products', 201, 3, now);
      this.recordSpan(requestId, null, 'catalog-java', `INSERT catalog.products (${input.sku})`, 201, 14, now);
      this.recordSpan(requestId, null, 'inventory-python', `INIT inventory.stock (${input.initialStock} units)`, 201, 9, now);
    });
    tx();

    return {
      sku: input.sku,
      productName: input.name,
      category: input.category,
      unitPriceCents: input.unitPriceCents,
      warehouseZone: input.warehouseZone,
      availableQty: input.initialStock,
      reservedQty: 0,
      reorderPoint: input.reorderPoint,
      version: 1,
      health: evaluateStockHealth(input.initialStock, input.reorderPoint),
      updatedAt: now,
    };
  }

  listInventory(): InventoryRecord[] {
    const rows = this.db
      .prepare(
        `SELECT p.sku, p.name, p.category, p.unit_price_cents, p.warehouse_zone,
                s.available_qty, s.reserved_qty, s.reorder_point, s.version, s.updated_at
         FROM catalog_products p
         JOIN inventory_stock s ON p.sku = s.sku
         ORDER BY p.name ASC`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => {
      const availableQty = Number(r.available_qty);
      const reorderPoint = Number(r.reorder_point);
      return {
        sku: String(r.sku),
        productName: String(r.name),
        category: String(r.category),
        unitPriceCents: Number(r.unit_price_cents),
        warehouseZone: String(r.warehouse_zone),
        availableQty,
        reservedQty: Number(r.reserved_qty),
        reorderPoint,
        version: Number(r.version),
        health: evaluateStockHealth(availableQty, reorderPoint),
        updatedAt: String(r.updated_at),
      };
    });
  }

  restockInventory(sku: string, delta: number): InventoryRecord {
    const now = new Date().toISOString();
    const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
    const existing = this.db.prepare('SELECT sku FROM inventory_stock WHERE sku = ?').get(sku);
    if (!existing) {
      throw new Error(`SKU ${sku} not found in inventory`);
    }

    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE inventory_stock
           SET available_qty = available_qty + ?, version = version + 1, updated_at = ?
           WHERE sku = ?`,
        )
        .run(delta, now, sku);
      this.recordSpan(requestId, null, 'nginx-gateway', 'POST /api/inventory/restock', 200, 2, now);
      this.recordSpan(requestId, null, 'inventory-python', `RESTOCK ${sku} (+${delta})`, 200, 8, now);
    });
    tx();

    const item = this.listInventory().find((entry) => entry.sku === sku);
    if (!item) throw new Error('Inventory item missing after update');
    return item;
  }

  listOrders(): OrderRecord[] {
    const rows = this.db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 100').all() as Record<
      string,
      unknown
    >[];
    return rows.map((r) => ({
      id: String(r.id),
      idempotencyKey: String(r.idempotency_key),
      customerEmail: String(r.customer_email),
      sku: String(r.sku),
      productName: String(r.product_name),
      quantity: Number(r.quantity),
      totalCents: Number(r.total_cents),
      status: String(r.status) as OrderRecord['status'],
      paymentTxId: String(r.payment_tx_id),
      paymentMethod: String(r.payment_method),
      requestId: String(r.request_id),
      createdAt: String(r.created_at),
    }));
  }

  listPayments(): PaymentRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM payment_transactions ORDER BY created_at DESC LIMIT 100')
      .all() as Record<string, unknown>[];
    return rows.map((r) => ({
      txId: String(r.tx_id),
      idempotencyKey: String(r.idempotency_key),
      orderId: String(r.order_id),
      amountCents: Number(r.amount_cents),
      currency: String(r.currency),
      entryType: String(r.entry_type) as PaymentRecord['entryType'],
      status: String(r.status) as PaymentRecord['status'],
      paymentMethod: String(r.payment_method),
      createdAt: String(r.created_at),
    }));
  }

  listTraces(limit = 40): TraceSpanRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM trace_spans ORDER BY id DESC LIMIT ?')
      .all(limit) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      requestId: String(r.request_id),
      orderId: r.order_id ? String(r.order_id) : null,
      service: String(r.service) as TraceSpanRecord['service'],
      operation: String(r.operation),
      statusCode: Number(r.status_code),
      durationMs: Number(r.duration_ms),
      createdAt: String(r.created_at),
    }));
  }

  createOrderSaga(input: {
    customerEmail: string;
    sku: string;
    quantity: number;
    paymentMethod: string;
    idempotencyKey?: string;
  }): { order: OrderRecord; payment: PaymentRecord; spans: TraceSpanRecord[] } {
    const idempotencyKey = input.idempotencyKey || `idem_${crypto.randomUUID()}`;

    // Idempotency guard
    const existingOrder = this.db
      .prepare('SELECT * FROM orders WHERE idempotency_key = ?')
      .get(idempotencyKey) as Record<string, unknown> | undefined;
    if (existingOrder) {
      const orderId = String(existingOrder.id);
      const payment = this.listPayments().find((p) => p.orderId === orderId)!;
      const spans = this.listTraces(20).filter((s) => s.orderId === orderId);
      return {
        order: this.listOrders().find((o) => o.id === orderId)!,
        payment,
        spans,
      };
    }

    const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
    const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const txId = `pay_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();

    const executeSaga = this.db.transaction(() => {
      const t0 = performance.now();
      // Hop 1: Catalog Java lookup
      const product = this.db
        .prepare('SELECT sku, name, unit_price_cents FROM catalog_products WHERE sku = ?')
        .get(input.sku) as { sku: string; name: string; unit_price_cents: number } | undefined;
      if (!product) {
        throw new Error(`Product SKU ${input.sku} not found in Catalog service`);
      }
      const catalogMs = Math.max(4, Math.round(performance.now() - t0) + 6);

      // Hop 2: Inventory Python atomic reservation
      const t1 = performance.now();
      const stock = this.db
        .prepare('SELECT available_qty, reserved_qty FROM inventory_stock WHERE sku = ?')
        .get(input.sku) as { available_qty: number; reserved_qty: number } | undefined;
      if (!stock || stock.available_qty < input.quantity) {
        throw new Error(
          `Insufficient stock for ${input.sku}: requested ${input.quantity}, available ${stock?.available_qty ?? 0}`,
        );
      }

      this.db
        .prepare(
          `UPDATE inventory_stock
           SET available_qty = available_qty - ?, reserved_qty = reserved_qty + ?, version = version + 1, updated_at = ?
           WHERE sku = ?`,
        )
        .run(input.quantity, input.quantity, now, input.sku);
      const inventoryMs = Math.max(5, Math.round(performance.now() - t1) + 9);

      // Hop 3: Go Payments double-entry ledger capture
      const t2 = performance.now();
      const totalCents = calculateOrderTotalCents(product.unit_price_cents, input.quantity);
      this.db
        .prepare(
          `INSERT INTO payment_transactions
             (tx_id, idempotency_key, order_id, amount_cents, currency, entry_type, status, payment_method, created_at)
           VALUES (?, ?, ?, ?, 'USD', 'CAPTURE', 'CAPTURED', ?, ?)`,
        )
        .run(txId, idempotencyKey, orderId, totalCents, input.paymentMethod, now);
      const paymentMs = Math.max(4, Math.round(performance.now() - t2) + 7);

      // Hop 4: Node Orders persistence
      this.db
        .prepare(
          `INSERT INTO orders
             (id, idempotency_key, customer_email, sku, product_name, quantity, total_cents, status, payment_tx_id, payment_method, request_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, ?, ?)`,
        )
        .run(
          orderId,
          idempotencyKey,
          input.customerEmail,
          product.sku,
          product.name,
          input.quantity,
          totalCents,
          txId,
          input.paymentMethod,
          requestId,
          now,
        );

      // Record distributed trace spans
      this.recordSpan(requestId, orderId, 'nginx-gateway', 'POST /api/orders -> upstream orders-node', 201, 2, now);
      this.recordSpan(requestId, orderId, 'catalog-java', `GET /api/catalog/products/${product.sku}`, 200, catalogMs, now);
      this.recordSpan(requestId, orderId, 'inventory-python', `POST /api/inventory/reserve (${input.quantity}x ${product.sku})`, 200, inventoryMs, now);
      this.recordSpan(requestId, orderId, 'payments-go', `POST /api/payments/authorize (${txId})`, 201, paymentMs, now);
      this.recordSpan(requestId, orderId, 'orders-node', `COMMIT orders.orders (${orderId})`, 201, catalogMs + inventoryMs + paymentMs + 3, now);
    });

    executeSaga();

    const order = this.listOrders().find((o) => o.id === orderId)!;
    const payment = this.listPayments().find((p) => p.txId === txId)!;
    const spans = this.listTraces(20).filter((s) => s.requestId === requestId);
    return { order, payment, spans };
  }

  cancelAndRefundOrderSaga(orderId: string): { order: OrderRecord; refundTx: PaymentRecord } {
    const existing = this.db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      throw new Error(`Order ${orderId} not found`);
    }
    if (existing.status === 'REFUNDED') {
      throw new Error(`Order ${orderId} is already refunded`);
    }

    const now = new Date().toISOString();
    const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
    const refundTxId = `ref_${crypto.randomBytes(6).toString('hex')}`;
    const sku = String(existing.sku);
    const quantity = Number(existing.quantity);
    const totalCents = Number(existing.total_cents);
    const paymentMethod = String(existing.payment_method);

    const tx = this.db.transaction(() => {
      // Compensating step 1: Release stock back to available in Python Inventory
      this.db
        .prepare(
          `UPDATE inventory_stock
           SET available_qty = available_qty + ?,
               reserved_qty = MAX(0, reserved_qty - ?),
               version = version + 1,
               updated_at = ?
           WHERE sku = ?`,
        )
        .run(quantity, quantity, now, sku);

      // Compensating step 2: Append REFUND entry to Go Payments double-entry ledger
      this.db
        .prepare(
          `INSERT INTO payment_transactions
             (tx_id, idempotency_key, order_id, amount_cents, currency, entry_type, status, payment_method, created_at)
           VALUES (?, ?, ?, ?, 'USD', 'REFUND', 'REFUNDED', ?, ?)`,
        )
        .run(refundTxId, `refund_${orderId}`, orderId, totalCents, paymentMethod, now);

      // Compensating step 3: Transition order status to REFUNDED
      this.db.prepare("UPDATE orders SET status = 'REFUNDED' WHERE id = ?").run(orderId);

      this.recordSpan(requestId, orderId, 'nginx-gateway', `POST /api/orders/${orderId}/refund`, 200, 2, now);
      this.recordSpan(requestId, orderId, 'inventory-python', `POST /api/inventory/release (+${quantity} ${sku})`, 200, 7, now);
      this.recordSpan(requestId, orderId, 'payments-go', `POST /api/payments/refund (${refundTxId})`, 201, 6, now);
      this.recordSpan(requestId, orderId, 'orders-node', `COMPENSATE ${orderId} -> REFUNDED`, 200, 16, now);
    });
    tx();

    return {
      order: this.listOrders().find((o) => o.id === orderId)!,
      refundTx: this.listPayments().find((p) => p.txId === refundTxId)!,
    };
  }

  getRunbookCompletedSteps(): string[] {
    const rows = this.db
      .prepare('SELECT step_id FROM runbook_progress WHERE completed = 1 ORDER BY step_id ASC')
      .all() as { step_id: string }[];
    return rows.map((r) => r.step_id);
  }

  setRunbookStep(stepId: string, completed: boolean): string[] {
    const now = new Date().toISOString();
    if (completed) {
      this.db
        .prepare(
          `INSERT INTO runbook_progress (step_id, completed, updated_at)
           VALUES (?, 1, ?)
           ON CONFLICT (step_id) DO UPDATE SET completed = 1, updated_at = EXCLUDED.updated_at`,
        )
        .run(stepId, now);
    } else {
      this.db.prepare('DELETE FROM runbook_progress WHERE step_id = ?').run(stepId);
    }
    return this.getRunbookCompletedSteps();
  }

  private recordSpan(
    requestId: string,
    orderId: string | null,
    service: TraceSpanRecord['service'],
    operation: string,
    statusCode: number,
    durationMs: number,
    createdAt: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO trace_spans (request_id, order_id, service, operation, status_code, duration_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(requestId, orderId, service, operation, statusCode, durationMs, createdAt);
  }

  close(): void {
    this.db.close();
  }
}
