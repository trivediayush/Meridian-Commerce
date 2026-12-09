import crypto from 'node:crypto';
import express from 'express';
import { Pool } from 'pg';
import { z } from 'zod';

const PORT = Number(process.env.PORT ?? 8083);
const CATALOG_URL = process.env.CATALOG_SERVICE_URL ?? 'http://catalog-java:8081';
const INVENTORY_URL = process.env.INVENTORY_SERVICE_URL ?? 'http://inventory-python:8082';
const PAYMENTS_URL = process.env.PAYMENTS_SERVICE_URL ?? 'http://payments-go:8084';

const pool = new Pool({
  host: process.env.POSTGRES_HOST ?? 'postgres',
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  database: process.env.POSTGRES_DB ?? 'meridian',
  user: process.env.POSTGRES_USER ?? 'meridian_app',
  password: process.env.POSTGRES_PASSWORD,
  ssl: process.env.POSTGRES_SSLMODE === 'verify-full' ? { rejectUnauthorized: true } : false,
  max: 15,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

const createOrderSchema = z.object({
  customerEmail: z.string().email().max(255),
  sku: z.string().regex(/^[A-Z0-9-]{4,40}$/),
  quantity: z.number().int().min(1).max(1000),
  paymentMethod: z.enum(['ACH-CORPORATE', 'WIRE-NET30', 'CORP-CARD']).default('ACH-CORPORATE'),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

async function fetchJson<T>(url: string, init: RequestInit, timeoutMs = 4000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Upstream ${res.status}: ${body}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

const app = express();
app.use(express.json({ limit: '64kb' }));

app.get('/healthz', (_req, res) => res.json({ status: 'ok', service: 'orders-node' }));

app.get('/readyz', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'db_unavailable' });
  }
});

app.get('/api/orders', async (_req, res) => {
  const result = await pool.query(
    'SELECT * FROM orders.orders ORDER BY created_at DESC LIMIT 100',
  );
  res.json(result.rows);
});

// Distributed Order Saga: Catalog -> Inventory Reserve -> Payment Capture (with Compensating Rollback)
app.post('/api/orders', async (req, res) => {
  const parsed = createOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid order payload', details: parsed.error.flatten() });
  }

  const requestId = (req.headers['x-request-id'] as string) || `req_${crypto.randomUUID().slice(0, 12)}`;
  const idempotencyKey = parsed.data.idempotencyKey || `idem_${crypto.randomUUID()}`;
  const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

  // Step 0: Idempotency check
  const existing = await pool.query(
    'SELECT * FROM orders.orders WHERE idempotency_key = $1',
    [idempotencyKey],
  );
  if (existing.rows.length > 0) {
    return res.status(200).json(existing.rows[0]);
  }

  // Step 1: Fetch authoritative pricing from Java Catalog service
  const product = await fetchJson<{ sku: string; name: string; unitPriceCents: number }>(
    `${CATALOG_URL}/api/catalog/products/${encodeURIComponent(parsed.data.sku)}`,
    { headers: { 'X-Request-ID': requestId } },
  );
  const totalCents = product.unitPriceCents * parsed.data.quantity;

  // Step 2: Reserve stock in Python Inventory service
  await fetchJson(
    `${INVENTORY_URL}/api/inventory/reserve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId },
      body: JSON.stringify({ order_id: orderId, sku: product.sku, quantity: parsed.data.quantity }),
    },
  );

  // Step 3: Authorize & capture payment in Go Payments service (compensate stock on failure)
  let paymentTxId: string;
  try {
    const payment = await fetchJson<{ tx_id: string }>(
      `${PAYMENTS_URL}/api/payments/authorize`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId },
        body: JSON.stringify({
          order_id: orderId,
          idempotency_key: idempotencyKey,
          amount_cents: totalCents,
          payment_method: parsed.data.paymentMethod,
        }),
      },
    );
    paymentTxId = payment.tx_id;
  } catch (err) {
    // Compensating transaction: release reserved inventory
    await fetchJson(`${INVENTORY_URL}/api/inventory/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Request-ID': requestId },
      body: JSON.stringify({ order_id: orderId, sku: product.sku, quantity: parsed.data.quantity }),
    }).catch(() => undefined);
    return res.status(502).json({ error: 'Payment failed; inventory reservation rolled back', detail: String(err) });
  }

  // Step 4: Persist confirmed order
  const inserted = await pool.query(
    `INSERT INTO orders.orders
       (id, idempotency_key, customer_email, sku, product_name, quantity, total_cents, status, payment_tx_id, request_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'CONFIRMED',$8,$9)
     RETURNING *`,
    [
      orderId,
      idempotencyKey,
      parsed.data.customerEmail,
      product.sku,
      product.name,
      parsed.data.quantity,
      totalCents,
      paymentTxId,
      requestId,
    ],
  );
  return res.status(201).json(inserted.rows[0]);
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(JSON.stringify({ event: 'started', service: 'orders-node', port: PORT }));
});

process.on('SIGTERM', () => {
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
});
