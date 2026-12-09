export type WorkspaceTab = 'overview' | 'catalog' | 'orders' | 'blueprints' | 'guide';

export interface InventoryItem {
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

export interface OrderItem {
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

export interface PaymentItem {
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

export interface TraceSpanItem {
  id: number;
  requestId: string;
  orderId: string | null;
  service: 'nginx-gateway' | 'catalog-java' | 'inventory-python' | 'orders-node' | 'payments-go' | 'postgres-db';
  operation: string;
  statusCode: number;
  durationMs: number;
  createdAt: string;
}

export interface BlueprintMeta {
  path: string;
  category:
    | 'catalog-java'
    | 'inventory-python'
    | 'orders-node'
    | 'payments-go'
    | 'k8s-postgres'
    | 'nginx-docker'
    | 'terraform-aws'
    | 'kubernetes'
    | 'ecs-alb'
    | 'devsecops-cicd';
  language: string;
  sizeBytes: number;
  summary: string;
}

export interface RunbookStep {
  id: string;
  title: string;
  objective: string;
  commands: string;
  verification: string;
  productionStandard: string;
  relatedBlueprint?: string;
}

export interface RunbookPhase {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  stack: string;
  steps: RunbookStep[];
}

export function formatMoney(cents: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
