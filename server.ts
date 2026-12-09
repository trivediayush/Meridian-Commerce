import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { MeridianStore } from './src/server/db';
import {
  createOrderSchema,
  createProductSchema,
  restockSchema,
  toggleRunbookSchema,
} from './src/server/domain';
import { listRepoBlueprints, readRepoBlueprint } from './src/server/repoExplorer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = __dirname;
const PORT = Number(process.env.PORT ?? 3000);
const DB_PATH = process.env.DATABASE_PATH ?? path.join(REPO_ROOT, 'data', 'meridian.db');

export function createApp(store: MeridianStore) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  // Defense-in-depth HTTP security headers (matching Nginx gateway policy)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // ALB / Kubernetes readiness & liveness endpoints
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'healthy',
      gateway: 'meridian-express-gateway',
      database: DB_PATH === ':memory:' ? 'sqlite-memory' : 'sqlite-wal (postgres-schema-compatible)',
      services: ['catalog-java', 'inventory-python', 'orders-node', 'payments-go'],
    });
  });

  // --------------------------------------------------------------------------
  // 1. CATALOG SERVICE ROUTES (Java 21 / Spring Boot contract)
  // --------------------------------------------------------------------------
  app.get('/api/catalog/products', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    res.json(store.listProducts(category));
  });

  app.post('/api/catalog/products', (req, res) => {
    const parsed = createProductSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation failed',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }
    try {
      const created = store.createProduct(parsed.data);
      return res.status(201).json(created);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create product';
      return res.status(409).json({ error: message });
    }
  });

  // --------------------------------------------------------------------------
  // 2. INVENTORY SERVICE ROUTES (Python 3.12 / FastAPI contract)
  // --------------------------------------------------------------------------
  app.get('/api/inventory', (_req, res) => {
    res.json(store.listInventory());
  });

  app.post('/api/inventory/restock', (req, res) => {
    const parsed = restockSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid restock payload',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }
    try {
      const updated = store.restockInventory(parsed.data.sku, parsed.data.delta);
      return res.json(updated);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Restock failed';
      return res.status(404).json({ error: message });
    }
  });

  // --------------------------------------------------------------------------
  // 3. ORDERS SAGA ORCHESTRATOR ROUTES (Node.js 22 / Express contract)
  // --------------------------------------------------------------------------
  app.get('/api/orders', (_req, res) => {
    res.json(store.listOrders());
  });

  app.post('/api/orders', (req, res) => {
    const parsed = createOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'Validation failed',
        fieldErrors: parsed.error.flatten().fieldErrors,
      });
    }
    try {
      const result = store.createOrderSaga(parsed.data);
      return res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Order saga failed';
      return res.status(409).json({ error: message });
    }
  });

  app.post('/api/orders/:id/refund', (req, res) => {
    const orderId = req.params.id?.trim();
    if (!orderId || orderId.length > 64) {
      return res.status(400).json({ error: 'Invalid order ID' });
    }
    try {
      const result = store.cancelAndRefundOrderSaga(orderId);
      return res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Refund saga failed';
      return res.status(409).json({ error: message });
    }
  });

  // --------------------------------------------------------------------------
  // 4. PAYMENTS LEDGER ROUTES (Go 1.23 / pgx contract)
  // --------------------------------------------------------------------------
  app.get('/api/payments', (_req, res) => {
    res.json(store.listPayments());
  });

  // Distributed Trace Spans across all 4 services + Nginx Gateway
  app.get('/api/traces', (_req, res) => {
    res.json(store.listTraces(60));
  });

  // Production DevSecOps Runbook Checklist Persistence
  app.get('/api/runbook/progress', (_req, res) => {
    res.json({ completedStepIds: store.getRunbookCompletedSteps() });
  });

  app.post('/api/runbook/progress', (req, res) => {
    const parsed = toggleRunbookSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid runbook step payload' });
    }
    const completedStepIds = store.setRunbookStep(parsed.data.stepId, parsed.data.completed);
    return res.json({ completedStepIds });
  });

  // --------------------------------------------------------------------------
  // 5. REAL POLYGLOT REPO & INFRA BLUEPRINT EXPLORER (Path-Confined)
  // --------------------------------------------------------------------------
  app.get('/api/repo/tree', (_req, res) => {
    res.json(listRepoBlueprints(REPO_ROOT));
  });

  app.get('/api/repo/file', (req, res) => {
    const filePath = typeof req.query.path === 'string' ? req.query.path : '';
    if (!filePath) {
      return res.status(400).json({ error: 'Query parameter "path" is required' });
    }
    try {
      const payload = readRepoBlueprint(REPO_ROOT, filePath);
      return res.json(payload);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'File not accessible';
      return res.status(404).json({ error: message });
    }
  });

  return app;
}

async function startServer() {
  const store = new MeridianStore(DB_PATH);
  const app = createApp(store);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(REPO_ROOT, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian Commerce Gateway running on http://0.0.0.0:${PORT}`);
  });
}

// Only start server when executed directly (not when imported by unit tests)
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start Meridian server:', err);
    process.exit(1);
  });
}
