import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { InventoryItem, formatMoney } from '../types';

interface OrderModalProps {
  open: boolean;
  inventory: InventoryItem[];
  onClose: () => void;
  onSubmitOrder: (payload: {
    customerEmail: string;
    sku: string;
    quantity: number;
    paymentMethod: 'ACH-CORPORATE' | 'WIRE-NET30' | 'CORP-CARD';
  }) => Promise<void>;
}

export function OrderModal({ open, inventory, onClose, onSubmitOrder }: OrderModalProps) {
  const availableItems = inventory.filter((item) => item.availableQty > 0);
  const [sku, setSku] = useState(availableItems[0]?.sku ?? '');
  const [quantity, setQuantity] = useState('2');
  const [customerEmail, setCustomerEmail] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'ACH-CORPORATE' | 'WIRE-NET30' | 'CORP-CARD'>(
    'ACH-CORPORATE',
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && !sku && availableItems.length > 0) {
      setSku(availableItems[0].sku);
    }
  }, [open, sku, availableItems]);

  if (!open) return null;

  const selectedProduct = inventory.find((item) => item.sku === sku);
  const qtyNum = Number(quantity);
  const previewTotal =
    selectedProduct && Number.isInteger(qtyNum) && qtyNum > 0
      ? selectedProduct.unitPriceCents * qtyNum
      : 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!customerEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())) {
      setError('Enter a valid corporate buyer email address.');
      return;
    }
    if (!selectedProduct) {
      setError('Select an available hardware SKU.');
      return;
    }
    if (!Number.isInteger(qtyNum) || qtyNum < 1) {
      setError('Order quantity must be at least 1 unit.');
      return;
    }
    if (qtyNum > selectedProduct.availableQty) {
      setError(`Only ${selectedProduct.availableQty} units available in Python Inventory.`);
      return;
    }

    setSubmitting(true);
    try {
      await onSubmitOrder({
        customerEmail: customerEmail.trim(),
        sku: selectedProduct.sku,
        quantity: qtyNum,
        paymentMethod,
      });
      setCustomerEmail('');
      setQuantity('2');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Distributed order saga failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
    >
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 id="order-modal-title" className="text-base font-semibold text-slate-900">
              Execute Distributed Order Saga
            </h2>
            <p className="text-xs text-slate-500">
              Nginx → Node Orders → Java Catalog → Python Reserve → Go Ledger
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new order dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4">
          {error && (
            <div role="alert" className="px-3.5 py-2.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="order-sku" className="block text-xs font-medium text-slate-700 mb-1">
              Product SKU (Java Catalog)
            </label>
            <select
              id="order-sku"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {inventory.map((item) => (
                <option key={item.sku} value={item.sku} disabled={item.availableQty <= 0}>
                  {item.sku} — {item.productName} ({formatMoney(item.unitPriceCents)} · {item.availableQty} avail)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="order-qty" className="block text-xs font-medium text-slate-700 mb-1">
                Quantity
              </label>
              <input
                id="order-qty"
                type="number"
                min="1"
                max={selectedProduct?.availableQty ?? 500}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label htmlFor="order-payment" className="block text-xs font-medium text-slate-700 mb-1">
                Settlement Rail (Go Ledger)
              </label>
              <select
                id="order-payment"
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as 'ACH-CORPORATE' | 'WIRE-NET30' | 'CORP-CARD')
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="ACH-CORPORATE">ACH-CORPORATE</option>
                <option value="WIRE-NET30">WIRE-NET30</option>
                <option value="CORP-CARD">CORP-CARD</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="order-email" className="block text-xs font-medium text-slate-700 mb-1">
              Buyer Corporate Email
            </label>
            <input
              id="order-email"
              type="email"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              placeholder="ops@northstar-mfg.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-md flex items-center justify-between text-sm">
            <span className="text-slate-600">Authorized Capture Amount</span>
            <span className="font-mono font-bold text-slate-900 tabular-nums">
              {formatMoney(previewTotal)}
            </span>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-md transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-md transition-colors"
            >
              {submitting ? 'Executing Saga...' : 'Confirm Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
