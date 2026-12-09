import React, { useMemo, useState } from 'react';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { InventoryItem, formatMoney } from '../types';

interface CatalogInventoryViewProps {
  inventory: InventoryItem[];
  onCreateProduct: (payload: {
    sku: string;
    name: string;
    category: string;
    unitPriceCents: number;
    warehouseZone: string;
    initialStock: number;
    reorderPoint: number;
  }) => Promise<void>;
  onRestock: (sku: string, delta: number) => Promise<void>;
}

const CATEGORIES = ['All', 'Compute Hardware', 'Networking', 'Power Systems', 'Telemetry', 'Storage', 'Security'];

export function CatalogInventoryView({
  inventory,
  onCreateProduct,
  onRestock,
}: CatalogInventoryViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [showAddForm, setShowAddForm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [restockingSku, setRestockingSku] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Add Product Form state
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Compute Hardware');
  const [priceUsd, setPriceUsd] = useState('');
  const [warehouseZone, setWarehouseZone] = useState('US-EAST-A1');
  const [initialStock, setInitialStock] = useState('25');
  const [reorderPoint, setReorderPoint] = useState('10');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventory.filter((item) => {
      const matchesCategory = categoryFilter === 'All' || item.category === categoryFilter;
      const matchesSearch =
        !q ||
        item.sku.toLowerCase().includes(q) ||
        item.productName.toLowerCase().includes(q) ||
        item.warehouseZone.toLowerCase().includes(q);
      return matchesCategory && matchesSearch;
    });
  }, [inventory, search, categoryFilter]);

  async function handleAddSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const parsedPrice = Number(priceUsd);
    const parsedStock = Number(initialStock);
    const parsedReorder = Number(reorderPoint);

    if (!sku.trim() || !/^[A-Za-z0-9-]{4,40}$/.test(sku.trim())) {
      setFormError('SKU must be 4-40 letters, digits, or hyphens (for example: NET-SW-48P).');
      return;
    }
    if (name.trim().length < 3) {
      setFormError('Product name must be at least 3 characters.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice < 1) {
      setFormError('Enter a valid unit price of at least $1.00.');
      return;
    }
    if (!Number.isInteger(parsedStock) || parsedStock < 0) {
      setFormError('Initial stock must be a non-negative integer.');
      return;
    }

    setSubmitting(true);
    try {
      await onCreateProduct({
        sku: sku.trim().toUpperCase(),
        name: name.trim(),
        category,
        unitPriceCents: Math.round(parsedPrice * 100),
        warehouseZone: warehouseZone.trim() || 'US-EAST-A1',
        initialStock: parsedStock,
        reorderPoint: Number.isInteger(parsedReorder) && parsedReorder >= 0 ? parsedReorder : 10,
      });
      setSku('');
      setName('');
      setPriceUsd('');
      setInitialStock('25');
      setReorderPoint('10');
      setShowAddForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create product.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRestock(targetSku: string, delta: number) {
    setRestockingSku(targetSku);
    try {
      await onRestock(targetSku, delta);
    } finally {
      setRestockingSku(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Catalog &amp; Warehouse Inventory</h2>
          <p className="mt-1 text-sm text-slate-600">
            Java Spring Boot Catalog (:8081) paired with Python FastAPI atomic stock reservations (:8082).
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setFormError(null);
            setShowAddForm((prev) => !prev);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {showAddForm ? 'Close Form' : 'Add Product'}
        </button>
      </div>

      {/* Inline Add Product Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          noValidate
          className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
        >
          <div className="pb-3 border-b border-slate-200">
            <h3 className="text-base font-semibold text-slate-900">Register New Hardware SKU</h3>
            <p className="text-xs text-slate-500">
              Persists atomically to catalog.products (Java) and initializes inventory.stock (Python).
            </p>
          </div>

          {formError && (
            <div role="alert" className="px-4 py-2.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="prod-sku" className="block text-xs font-medium text-slate-700 mb-1">
                SKU Code
              </label>
              <input
                id="prod-sku"
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="NET-SW-48P"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="prod-name" className="block text-xs font-medium text-slate-700 mb-1">
                Product Name
              </label>
              <input
                id="prod-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Managed 48-Port 25GbE Spine Switch"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label htmlFor="prod-category" className="block text-xs font-medium text-slate-700 mb-1">
                Category
              </label>
              <select
                id="prod-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {CATEGORIES.filter((c) => c !== 'All').map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="prod-price" className="block text-xs font-medium text-slate-700 mb-1">
                Unit Price (USD)
              </label>
              <input
                id="prod-price"
                type="number"
                min="1"
                step="0.01"
                value={priceUsd}
                onChange={(e) => setPriceUsd(e.target.value)}
                placeholder="1450.00"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label htmlFor="prod-zone" className="block text-xs font-medium text-slate-700 mb-1">
                Warehouse Zone
              </label>
              <input
                id="prod-zone"
                type="text"
                value={warehouseZone}
                onChange={(e) => setWarehouseZone(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label htmlFor="prod-stock" className="block text-xs font-medium text-slate-700 mb-1">
                Initial Available Stock
              </label>
              <input
                id="prod-stock"
                type="number"
                min="0"
                value={initialStock}
                onChange={(e) => setInitialStock(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label htmlFor="prod-reorder" className="block text-xs font-medium text-slate-700 mb-1">
                Reorder Threshold
              </label>
              <input
                id="prod-reorder"
                type="number"
                min="0"
                value={reorderPoint}
                onChange={(e) => setReorderPoint(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors"
            >
              {submitting ? 'Saving...' : 'Create Product'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative max-w-sm w-full">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <label htmlFor="catalog-search" className="sr-only">
            Search products by SKU, name, or warehouse zone
          </label>
          <input
            id="catalog-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by SKU, product name, or zone..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Data Grid */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">SKU</th>
                <th className="py-3 px-4">Product &amp; Category</th>
                <th className="py-3 px-4">Zone</th>
                <th className="py-3 px-4 text-right">Unit Price</th>
                <th className="py-3 px-4 text-right">Available</th>
                <th className="py-3 px-4 text-right">Reserved</th>
                <th className="py-3 px-4">Stock State</th>
                <th className="py-3 px-4 text-right">Warehouse Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((item) => (
                <tr key={item.sku} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                    {item.sku}
                  </td>
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900">{item.productName}</div>
                    <div className="text-xs text-slate-500">
                      {item.category} · Rev v{item.version}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                    {item.warehouseZone}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-900 tabular-nums whitespace-nowrap">
                    {formatMoney(item.unitPriceCents)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                    {item.availableQty}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {item.reservedQty}
                  </td>
                  <td className="py-3 px-4 text-xs font-medium whitespace-nowrap">
                    {item.health === 'NOMINAL' && <span className="text-emerald-700">Nominal</span>}
                    {item.health === 'LOW_STOCK' && (
                      <span className="text-amber-700">Low stock (≤{item.reorderPoint})</span>
                    )}
                    {item.health === 'OUT_OF_STOCK' && <span className="text-red-700">Out of stock</span>}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      disabled={restockingSku === item.sku}
                      onClick={() => handleRestock(item.sku, 10)}
                      aria-label={`Restock ${item.sku} by 10 units`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md transition-colors"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${restockingSku === item.sku ? 'animate-spin' : ''}`} />
                      Restock +10
                    </button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    No products match the active search or category filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
