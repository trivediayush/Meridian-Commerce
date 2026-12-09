import { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { OrderItem, PaymentItem, TraceSpanItem, formatMoney, formatRelativeTime } from '../types';

interface OrdersPaymentsViewProps {
  orders: OrderItem[];
  payments: PaymentItem[];
  traces: TraceSpanItem[];
  onRefundOrder: (orderId: string) => Promise<void>;
}

export function OrdersPaymentsView({
  orders,
  payments,
  traces,
  onRefundOrder,
}: OrdersPaymentsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'CONFIRMED' | 'REFUNDED'>('ALL');
  const [refundingId, setRefundingId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filteredOrders = useMemo(() => {
    if (statusFilter === 'ALL') return orders;
    return orders.filter((o) => o.status === statusFilter);
  }, [orders, statusFilter]);

  const activeTraceOrderId = selectedOrderId ?? orders[0]?.id ?? null;
  const activeSpans = useMemo(() => {
    if (!activeTraceOrderId) return traces.slice(0, 6);
    const matching = traces.filter((t) => t.orderId === activeTraceOrderId);
    return matching.length > 0 ? matching : traces.slice(0, 6);
  }, [traces, activeTraceOrderId]);

  async function handleRefund(orderId: string) {
    setActionError(null);
    setRefundingId(orderId);
    try {
      await onRefundOrder(orderId);
      setSelectedOrderId(orderId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Refund failed');
    } finally {
      setRefundingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Orders Saga &amp; Payments Ledger</h2>
          <p className="mt-1 text-sm text-slate-600">
            Node.js Saga Orchestrator (:8083) coordinating Go idempotent double-entry settlements (:8084) with compensating refunds.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(['ALL', 'CONFIRMED', 'REFUNDED'] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                statusFilter === status
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {status === 'ALL' ? 'All Orders' : status === 'CONFIRMED' ? 'Confirmed' : 'Refunded'}
            </button>
          ))}
        </div>
      </div>

      {actionError && (
        <div role="alert" className="px-4 py-2.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md">
          {actionError}
        </div>
      )}

      {/* Orders Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">Distributed Orders ({filteredOrders.length})</h3>
          <span className="text-xs text-slate-500">Click an order row to inspect its 4-service trace</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Order ID</th>
                <th className="py-2.5 px-4">Customer &amp; Item</th>
                <th className="py-2.5 px-4 text-right">Qty</th>
                <th className="py-2.5 px-4 text-right">Total</th>
                <th className="py-2.5 px-4">Payment TX</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Compensating Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredOrders.map((order) => {
                const isSelected = activeTraceOrderId === order.id;
                return (
                  <tr
                    key={order.id}
                    onClick={() => setSelectedOrderId(order.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {order.id}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 text-xs">
                        {order.sku} · {order.productName}
                      </div>
                      <div className="text-xs text-slate-500">
                        {order.customerEmail} · {formatRelativeTime(order.createdAt)}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {order.quantity}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatMoney(order.totalCents)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {order.paymentTxId}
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
                    <td
                      className="py-3 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {order.status === 'CONFIRMED' ? (
                        <button
                          type="button"
                          disabled={refundingId === order.id}
                          onClick={() => handleRefund(order.id)}
                          aria-label={`Cancel and refund ${order.id}`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 rounded-md transition-colors"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          {refundingId === order.id ? 'Refunding...' : 'Cancel & Refund'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Compensated</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-sm text-slate-500">
                    No orders match this status filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bottom Split: Go Double-Entry Payments Ledger + Selected Order Trace Waterfall */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Go Payments Double-Entry Ledger ({payments.length})
            </h3>
            <p className="text-xs text-slate-500">
              Immutable append-only CAPTURES and REFUNDS guarded by unique idempotency keys
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Transaction ID</th>
                  <th className="py-2.5 px-4">Order ID</th>
                  <th className="py-2.5 px-4">Entry</th>
                  <th className="py-2.5 px-4">Method</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {payments.map((tx) => (
                  <tr key={tx.txId} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-900 whitespace-nowrap">{tx.txId}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">{tx.orderId}</td>
                    <td className="py-2.5 px-4 font-medium whitespace-nowrap">
                      <span className={tx.entryType === 'CAPTURE' ? 'text-emerald-700' : 'text-amber-700'}>
                        {tx.entryType}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 whitespace-nowrap">{tx.paymentMethod}</td>
                    <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                      {tx.entryType === 'REFUND' ? `-${formatMoney(tx.amountCents)}` : formatMoney(tx.amountCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200">
            <h3 className="text-sm font-semibold text-slate-900">
              Saga Trace Waterfall {activeTraceOrderId ? `· ${activeTraceOrderId}` : ''}
            </h3>
            <p className="text-xs text-slate-500">Hop-by-hop X-Request-ID execution across runtimes</p>
          </div>
          <div className="divide-y divide-slate-100">
            {activeSpans.map((span) => (
              <div key={span.id} className="px-4 py-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-blue-700">{span.service}</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    HTTP {span.statusCode} · {span.durationMs} ms
                  </span>
                </div>
                <p className="mt-1 font-mono text-slate-700 break-all">{span.operation}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
