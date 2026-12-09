import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  calculateOrderTotalCents,
  computeRunbookProgress,
  createOrderSchema,
  createProductSchema,
  evaluateStockHealth,
} from './domain';
import { MeridianStore } from './db';
import { isAllowedRepoPath, listRepoBlueprints, resolveSafeRepoPath } from './repoExplorer';

test('evaluateStockHealth classifies nominal, low stock, and out of stock accurately', () => {
  assert.equal(evaluateStockHealth(0, 10), 'OUT_OF_STOCK');
  assert.equal(evaluateStockHealth(10, 10), 'LOW_STOCK');
  assert.equal(evaluateStockHealth(5, 10), 'LOW_STOCK');
  assert.equal(evaluateStockHealth(11, 10), 'NOMINAL');
});

test('calculateOrderTotalCents computes exact integer totals and rejects invalid inputs', () => {
  assert.equal(calculateOrderTotalCents(284000, 3), 852000);
  assert.throws(() => calculateOrderTotalCents(0, 2));
  assert.throws(() => calculateOrderTotalCents(1000, 0));
});

test('createProductSchema and createOrderSchema enforce strict validation', () => {
  const validProduct = createProductSchema.safeParse({
    sku: 'gpu-h200-8u',
    name: 'Tensor Compute Node 8U',
    category: 'Compute Hardware',
    unitPriceCents: 950000,
    warehouseZone: 'US-EAST-A1',
    initialStock: 12,
    reorderPoint: 4,
  });
  assert.equal(validProduct.success, true);
  if (validProduct.success) {
    assert.equal(validProduct.data.sku, 'GPU-H200-8U');
  }

  const badOrder = createOrderSchema.safeParse({
    customerEmail: 'not-an-email',
    sku: 'IND-SRV-4200',
    quantity: 0,
  });
  assert.equal(badOrder.success, false);
});

test('computeRunbookProgress clamps and deduplicates step IDs', () => {
  const result = computeRunbookProgress(['p1-env', 'p1-env', 'p2-rds-migrate'], 12);
  assert.deepEqual(result, { completedCount: 2, totalSteps: 12, percent: 17 });
});

test('MeridianStore executes atomic Order Saga, idempotency deduplication, and Compensating Refund Saga', () => {
  const store = new MeridianStore(':memory:');
  try {
    const initialStock = store.listInventory().find((i) => i.sku === 'PWR-PDU-32A')!;
    const beforeAvail = initialStock.availableQty;
    const beforeReserved = initialStock.reservedQty;

    const saga = store.createOrderSaga({
      customerEmail: 'ops@northstar-mfg.com',
      sku: 'PWR-PDU-32A',
      quantity: 3,
      paymentMethod: 'ACH-CORPORATE',
      idempotencyKey: 'test-idem-key-001',
    });

    assert.equal(saga.order.status, 'CONFIRMED');
    assert.equal(saga.order.totalCents, initialStock.unitPriceCents * 3);
    assert.equal(saga.payment.entryType, 'CAPTURE');
    assert.equal(saga.spans.length, 5);

    const afterOrder = store.listInventory().find((i) => i.sku === 'PWR-PDU-32A')!;
    assert.equal(afterOrder.availableQty, beforeAvail - 3);
    assert.equal(afterOrder.reservedQty, beforeReserved + 3);

    // Replay same idempotency key -> must NOT double-decrement stock
    const replayed = store.createOrderSaga({
      customerEmail: 'ops@northstar-mfg.com',
      sku: 'PWR-PDU-32A',
      quantity: 3,
      paymentMethod: 'ACH-CORPORATE',
      idempotencyKey: 'test-idem-key-001',
    });
    assert.equal(replayed.order.id, saga.order.id);
    assert.equal(store.listInventory().find((i) => i.sku === 'PWR-PDU-32A')!.availableQty, beforeAvail - 3);

    // Execute compensating refund saga -> restores stock and appends REFUND ledger entry
    const refunded = store.cancelAndRefundOrderSaga(saga.order.id);
    assert.equal(refunded.order.status, 'REFUNDED');
    assert.equal(refunded.refundTx.entryType, 'REFUND');
    const afterRefund = store.listInventory().find((i) => i.sku === 'PWR-PDU-32A')!;
    assert.equal(afterRefund.availableQty, beforeAvail);
    assert.equal(afterRefund.reservedQty, beforeReserved);
  } finally {
    store.close();
  }
});

test('repoExplorer lists real polyglot blueprints including K8s PostgreSQL HA and blocks path traversal attempts', () => {
  const root = path.resolve(process.cwd());
  const files = listRepoBlueprints(root);
  assert.ok(files.length >= 24, `Expected at least 24 blueprint files, got ${files.length}`);
  assert.equal(isAllowedRepoPath('services/payments-go/main.go'), true);
  assert.equal(isAllowedRepoPath('infra/k8s/postgres-cnpg-cluster.yaml'), true);
  assert.equal(isAllowedRepoPath('infra/k8s/postgres-statefulset.yaml'), true);
  assert.equal(isAllowedRepoPath('db/scripts/k8s-pg-backup-restore.sh'), true);
  assert.equal(isAllowedRepoPath('infra/terraform/alb_ecs_storage.tf'), true);
  assert.equal(isAllowedRepoPath('db/scripts/migrate-to-rds.sh'), false);
  assert.equal(isAllowedRepoPath('../.env'), false);
  assert.equal(isAllowedRepoPath('server.ts'), false);
  assert.throws(() => resolveSafeRepoPath(root, '../../etc/passwd'));
});
