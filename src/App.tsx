import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Boxes,
  Code2,
  CreditCard,
  Menu,
  Plus,
  X,
} from 'lucide-react';
import {
  BlueprintMeta,
  InventoryItem,
  OrderItem,
  PaymentItem,
  TraceSpanItem,
  WorkspaceTab,
} from './types';
import { TOTAL_RUNBOOK_STEPS } from './data/runbook';
import { OverviewView } from './components/OverviewView';
import { CatalogInventoryView } from './components/CatalogInventoryView';
import { OrdersPaymentsView } from './components/OrdersPaymentsView';
import { BlueprintsView } from './components/BlueprintsView';
import { RunbookView } from './components/RunbookView';
import { OrderModal } from './components/OrderModal';

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  breadcrumb: string;
  icon: typeof Activity;
}> = [
  { id: 'overview', label: 'Overview', breadcrumb: 'Operations Overview', icon: Activity },
  { id: 'catalog', label: 'Catalog & Stock', breadcrumb: 'Catalog (Java) & Inventory (Python)', icon: Boxes },
  { id: 'orders', label: 'Orders & Payments', breadcrumb: 'Orders (Node) & Ledger (Go)', icon: CreditCard },
  { id: 'blueprints', label: 'Blueprints & Code', breadcrumb: 'Polyglot Code & Cloud IaC', icon: Code2 },
  { id: 'guide', label: 'Production Guide', breadcrumb: 'DevSecOps & Cloud Runbook', icon: BookOpen },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [selectedBlueprintPath, setSelectedBlueprintPath] = useState<string | null>(null);

  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [orders, setOrders] = useState<OrderItem[]>([]);
  const [payments, setPayments] = useState<PaymentItem[]>([]);
  const [traces, setTraces] = useState<TraceSpanItem[]>([]);
  const [blueprints, setBlueprints] = useState<BlueprintMeta[]>([]);
  const [completedStepIds, setCompletedStepIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const fetchAllData = useCallback(async () => {
    try {
      const [invRes, ordRes, payRes, trcRes, repoRes, runRes] = await Promise.all([
        fetch('/api/inventory'),
        fetch('/api/orders'),
        fetch('/api/payments'),
        fetch('/api/traces'),
        fetch('/api/repo/tree'),
        fetch('/api/runbook/progress'),
      ]);

      if (!invRes.ok || !ordRes.ok || !payRes.ok || !trcRes.ok || !repoRes.ok || !runRes.ok) {
        throw new Error('One or more backend API endpoints returned an error.');
      }

      const [invData, ordData, payData, trcData, repoData, runData] = await Promise.all([
        invRes.json(),
        ordRes.json(),
        payRes.json(),
        trcRes.json(),
        repoRes.json(),
        runRes.json(),
      ]);

      setInventory(invData);
      setOrders(ordData);
      setPayments(payData);
      setTraces(trcData);
      setBlueprints(repoData);
      setCompletedStepIds(runData.completedStepIds ?? []);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach Meridian API gateway.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAllData();
  }, [fetchAllData]);

  async function handleCreateProduct(payload: {
    sku: string;
    name: string;
    category: string;
    unitPriceCents: number;
    warehouseZone: string;
    initialStock: number;
    reorderPoint: number;
  }) {
    const res = await fetch('/api/catalog/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to register product.');
    }
    await fetchAllData();
  }

  async function handleRestock(sku: string, delta: number) {
    const res = await fetch('/api/inventory/restock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku, delta }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Failed to restock SKU.');
    }
    await fetchAllData();
  }

  async function handleSubmitOrder(payload: {
    customerEmail: string;
    sku: string;
    quantity: number;
    paymentMethod: 'ACH-CORPORATE' | 'WIRE-NET30' | 'CORP-CARD';
  }) {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Order saga failed.');
    }
    await fetchAllData();
  }

  async function handleRefundOrder(orderId: string) {
    const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/refund`, {
      method: 'POST',
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Compensating refund failed.');
    }
    await fetchAllData();
  }

  async function handleToggleRunbookStep(stepId: string, completed: boolean) {
    const res = await fetch('/api/runbook/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stepId, completed }),
    });
    if (res.ok) {
      const data = await res.json();
      setCompletedStepIds(data.completedStepIds ?? []);
    }
  }

  function handleInspectBlueprint(filePath: string) {
    setSelectedBlueprintPath(filePath);
    setActiveTab('blueprints');
    setMobileNavOpen(false);
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Left Sidebar Navigation (252px) */}
      <aside className="hidden md:flex md:flex-col md:w-[252px] md:fixed md:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="h-14 px-5 flex items-center border-b border-slate-200">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Meridian Commerce
          </button>
        </div>

        <nav aria-label="Primary workspace navigation" className="flex-1 p-3 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-700">Polyglot Stack</div>
          <div>Java · Python · Node · Go</div>
          <div>K8s Postgres 16 · ECS · EKS</div>
        </div>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileNavOpen(false)} />
          <div className="relative w-64 max-w-full bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200">
              <span className="text-base font-bold text-slate-900">Meridian Commerce</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = item.id === activeTab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-md ${
                      isActive ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 md:pl-[252px] flex flex-col min-w-0">
        {/* Clean SaaS Top Header Bar: Breadcrumb left, 1 primary CTA right */}
        <header className="sticky top-0 z-20 h-14 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">Meridian</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-semibold text-slate-900 truncate">{activeNav.breadcrumb}</h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOrderModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Order
          </button>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="h-24 bg-white border border-slate-200 rounded-lg animate-pulse" />
              <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
            </div>
          ) : loadError ? (
            <div
              role="alert"
              className="bg-white border border-red-200 rounded-lg p-6 flex items-center justify-between gap-4"
            >
              <div>
                <h2 className="text-base font-semibold text-red-900">API Gateway Connection Error</h2>
                <p className="mt-1 text-sm text-red-700">{loadError}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  void fetchAllData();
                }}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
              >
                Retry
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  inventory={inventory}
                  orders={orders}
                  payments={payments}
                  traces={traces}
                  blueprintCount={blueprints.length}
                  completedRunbookCount={completedStepIds.length}
                  totalRunbookSteps={TOTAL_RUNBOOK_STEPS}
                  onNavigate={setActiveTab}
                  onInspectBlueprint={handleInspectBlueprint}
                />
              )}
              {activeTab === 'catalog' && (
                <CatalogInventoryView
                  inventory={inventory}
                  onCreateProduct={handleCreateProduct}
                  onRestock={handleRestock}
                />
              )}
              {activeTab === 'orders' && (
                <OrdersPaymentsView
                  orders={orders}
                  payments={payments}
                  traces={traces}
                  onRefundOrder={handleRefundOrder}
                />
              )}
              {activeTab === 'blueprints' && (
                <BlueprintsView
                  blueprints={blueprints}
                  initialSelectedPath={selectedBlueprintPath}
                />
              )}
              {activeTab === 'guide' && (
                <RunbookView
                  completedStepIds={completedStepIds}
                  onToggleStep={handleToggleRunbookStep}
                  onInspectBlueprint={handleInspectBlueprint}
                />
              )}
            </>
          )}
        </main>
      </div>

      <OrderModal
        open={orderModalOpen}
        inventory={inventory}
        onClose={() => setOrderModalOpen(false)}
        onSubmitOrder={handleSubmitOrder}
      />
    </div>
  );
}
