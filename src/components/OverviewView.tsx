import { ArrowRight, ArrowUpRight, Database, Layers, Server, ShieldCheck } from 'lucide-react';
import {
  InventoryItem,
  OrderItem,
  PaymentItem,
  TraceSpanItem,
  WorkspaceTab,
  formatMoney,
  formatRelativeTime,
} from '../types';

interface OverviewViewProps {
  inventory: InventoryItem[];
  orders: OrderItem[];
  payments: PaymentItem[];
  traces: TraceSpanItem[];
  blueprintCount: number;
  completedRunbookCount: number;
  totalRunbookSteps: number;
  onNavigate: (tab: WorkspaceTab) => void;
  onInspectBlueprint: (filePath: string) => void;
}

const SERVICE_TOPOLOGY = [
  {
    id: 'catalog-java',
    name: 'Catalog Service',
    runtime: 'Java 21 · Spring Boot 3.4',
    port: ':8081',
    schema: 'catalog.products',
    role: 'Authoritative SKU pricing & warehouse metadata',
    file: 'services/catalog-java/src/main/java/com/meridian/catalog/CatalogApplication.java',
  },
  {
    id: 'inventory-python',
    name: 'Inventory Service',
    runtime: 'Python 3.12 · FastAPI + asyncpg',
    port: ':8082',
    schema: 'inventory.stock',
    role: 'Atomic FOR UPDATE stock reservation & release',
    file: 'services/inventory-python/app/main.py',
  },
  {
    id: 'orders-node',
    name: 'Orders Orchestrator',
    runtime: 'Node.js 22 · TypeScript + Express',
    port: ':8083',
    schema: 'orders.orders',
    role: 'Distributed Saga coordinator & compensating rollback',
    file: 'services/orders-node/src/index.ts',
  },
  {
    id: 'payments-go',
    name: 'Payments Ledger',
    runtime: 'Go 1.23 · net/http + pgx/v5',
    port: ':8084',
    schema: 'payments.transactions',
    role: 'Idempotent double-entry capture & refund ledger',
    file: 'services/payments-go/main.go',
  },
];

export function OverviewView({
  inventory,
  orders,
  payments,
  traces,
  blueprintCount,
  completedRunbookCount,
  totalRunbookSteps,
  onNavigate,
  onInspectBlueprint,
}: OverviewViewProps) {
  const totalAvailableUnits = inventory.reduce((sum, item) => sum + item.availableQty, 0);
  const lowStockCount = inventory.filter((item) => item.health !== 'NOMINAL').length;
  const confirmedOrders = orders.filter((o) => o.status === 'CONFIRMED');
  const settledCents = payments.reduce(
    (sum, tx) => (tx.entryType === 'CAPTURE' ? sum + tx.amountCents : sum - tx.amountCents),
    0,
  );
  const runbookPct = totalRunbookSteps > 0 ? Math.round((completedRunbookCount / totalRunbookSteps) * 100) : 0;

  return (
    <div className="space-y-8">
      {/* KPI Strip — flat single-elevation strip separated by hairline dividers */}
      <section aria-label="Platform operational metrics" className="bg-white border border-slate-200 rounded-lg">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Catalog SKUs (Java)</p>
            <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{inventory.length}</p>
            <p className="mt-1 text-xs text-slate-500">
              {lowStockCount > 0 ? `${lowStockCount} below reorder point` : 'All stock levels nominal'}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Available Stock (Python)</p>
            <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
              {totalAvailableUnits.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">Row-locked inventory units</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Confirmed Orders (Node)</p>
            <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{confirmedOrders.length}</p>
            <p className="mt-1 text-xs text-slate-500">{orders.length} total saga transactions</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Net Settled Ledger (Go)</p>
            <p className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">{formatMoney(settledCents)}</p>
            <p className="mt-1 text-xs text-slate-500">
              Prod checklist: {completedRunbookCount}/{totalRunbookSteps} ({runbookPct}%)
            </p>
          </div>
        </div>
      </section>

      {/* Polyglot Architecture Topology — unified flat surface with clean hairline partitions */}
      <section aria-labelledby="topology-heading" className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-6 border-b border-slate-200">
          <div>
            <h2 id="topology-heading" className="text-lg font-semibold text-slate-900">
              Polyglot Microservices Architecture
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Traffic enters via AWS ALB (TLS 1.3 + WAFv2) and unprivileged Nginx Gateway before routing to four isolated runtimes backed by Kubernetes-native PostgreSQL 16.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('blueprints')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            Browse all {blueprintCount} source files
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {/* Edge Ingress Tier */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-6 py-3.5 bg-slate-50/70 border-b border-slate-200">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <ShieldCheck className="w-4 h-4 text-blue-700 mt-0.5 sm:mt-0 shrink-0" />
            <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2.5 min-w-0">
              <span className="text-sm font-semibold text-slate-900 whitespace-nowrap">Edge Ingress Tier</span>
              <span className="text-xs text-slate-500">AWS ALB (443 TLS 1.3) · WAFv2 · Unprivileged Nginx (:8080)</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium pl-6 sm:pl-0">
            <button
              type="button"
              onClick={() => onInspectBlueprint('infra/nginx/nginx.conf')}
              className="text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              nginx.conf
            </button>
            <button
              type="button"
              onClick={() => onInspectBlueprint('infra/terraform/alb_ecs_storage.tf')}
              className="text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              Terraform ALB
            </button>
            <button
              type="button"
              onClick={() => onInspectBlueprint('infra/k8s/security-and-ingress.yaml')}
              className="text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              K8s Ingress
            </button>
          </div>
        </div>

        {/* 4 Polyglot Microservices Grid — hairline divided columns, zero nested boxes */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-slate-200">
          {SERVICE_TOPOLOGY.map((svc) => (
            <div
              key={svc.id}
              className="flex flex-col justify-between p-5 hover:bg-slate-50/60 transition-colors"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">{svc.name}</h3>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">{svc.port}</span>
                </div>
                <p className="mt-1 text-xs font-medium text-blue-700">{svc.runtime}</p>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">{svc.role}</p>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-slate-500 whitespace-nowrap">{svc.schema}</span>
                <button
                  type="button"
                  onClick={() => onInspectBlueprint(svc.file)}
                  aria-label={`Inspect ${svc.name} source code`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-blue-700 whitespace-nowrap shrink-0"
                >
                  Code
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Data Persistence Tier */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 px-6 py-3.5 bg-slate-50/70 border-t border-slate-200">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <Database className="w-4 h-4 text-slate-700 mt-0.5 sm:mt-0 shrink-0" />
            <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-2.5 min-w-0">
              <span className="text-sm font-semibold text-slate-900 whitespace-nowrap">Data Persistence Tier</span>
              <span className="text-xs text-slate-500">
                Kubernetes-Native PostgreSQL 16 (CloudNativePG 3-Node HA &amp; StatefulSet · Encrypted gp3 PVCs · S3 WAL Backups)
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs font-medium pl-6 sm:pl-0">
            <button
              type="button"
              onClick={() => onInspectBlueprint('infra/k8s/postgres-cnpg-cluster.yaml')}
              className="text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              CNPG HA Cluster
            </button>
            <button
              type="button"
              onClick={() => onInspectBlueprint('infra/k8s/postgres-statefulset.yaml')}
              className="text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              K8s StatefulSet
            </button>
            <button
              type="button"
              onClick={() => onInspectBlueprint('db/scripts/k8s-pg-backup-restore.sh')}
              className="text-blue-700 hover:underline whitespace-nowrap shrink-0"
            >
              Backup &amp; Restore
            </button>
          </div>
        </div>
      </section>

      {/* Two-Column Operational View: Recent Orders + Live Distributed Trace Spans */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Recent Order Sagas</h2>
              <p className="text-xs text-slate-500">Live ACID transactions across Catalog, Inventory, and Payments</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              View all orders
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Order ID</th>
                  <th className="py-2.5 px-4">SKU &amp; Customer</th>
                  <th className="py-2.5 px-4 text-right">Qty</th>
                  <th className="py-2.5 px-4 text-right">Total</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {orders.slice(0, 6).map((order) => (
                  <tr key={order.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-slate-900 whitespace-nowrap">
                      {order.id}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 text-xs">{order.sku}</div>
                      <div className="text-xs text-slate-500 truncate max-w-[200px]">{order.customerEmail}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {order.quantity}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                      {formatMoney(order.totalCents)}
                    </td>
                    <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          order.status === 'CONFIRMED'
                            ? 'text-emerald-700'
                            : order.status === 'REFUNDED'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }
                      >
                        {order.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-sm text-slate-500">
                      No orders placed yet. Click &ldquo;New Order&rdquo; to trigger a 4-service distributed saga.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Distributed Request Trace</h2>
              <p className="text-xs text-slate-500">Recent service-to-service hops recorded in SQLite WAL</p>
            </div>
            <Server className="w-4 h-4 text-slate-400 shrink-0" />
          </div>
          <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto">
            {traces.slice(0, 12).map((span) => (
              <div key={span.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-slate-900 font-medium">
                    <span className="font-mono text-blue-700">{span.service}</span>
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="truncate text-slate-700">{span.operation}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono text-slate-500">
                    {span.requestId} · HTTP {span.statusCode} · {formatRelativeTime(span.createdAt)}
                  </div>
                </div>
                <span className="font-mono text-slate-600 tabular-nums whitespace-nowrap shrink-0">
                  {span.durationMs} ms
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Quick Launch Strip for Hosting & DevSecOps Runbook */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Layers className="w-5 h-5 text-blue-700 mt-0.5 shrink-0" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Ready to deploy this polyglot stack with Kubernetes-native PostgreSQL, ECS/ALB, and DevSecOps?
            </h3>
            <p className="mt-0.5 text-xs text-slate-600">
              Follow the 6-phase production runbook covering Docker Compose, Kubernetes HA PostgreSQL (CloudNativePG &amp; StatefulSet), DevSecOps CI/CD, Terraform IaC, ECS/ALB/Nginx, and Restricted EKS.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('guide')}
          className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          Open Production Guide
        </button>
      </section>
    </div>
  );
}
