'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, CheckCircle2, FileDown, Send, Truck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError, downloadWithAuth } from '@/lib/api';

export default function DispatchPage() {
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [batchId, setBatchId] = useState('');
  const [customerName, setCustomerName] = useState('Vertex Robotics Inc.');
  const [destination, setDestination] = useState('740 Automation Way, Detroit, MI 48201');
  const [qty, setQty] = useState(5);

  // Shipping Sandbox quote
  const [quoteWeight, setQuoteWeight] = useState(120);
  const [quoteRes, setQuoteRes] = useState<{ estimatedCostUsd: number; transitDays: number; provider: string } | null>(
    null
  );

  const { data: dispatches = [] } = useQuery<
    Array<{
      id: string;
      dispatch_number: string;
      customer_name: string;
      tracking_number: string;
      carrier: string;
      status: string;
      warehouse_code: string;
    }>
  >({ queryKey: ['dispatches'], queryFn: () => apiFetch('/dispatch') });

  const { data: batches = [] } = useQuery<
    Array<{ id: string; batch_number: string; sku: string; warehouse_id: string; quantity_produced: number; quality_status: string }>
  >({ queryKey: ['batches'], queryFn: () => apiFetch('/production/batches') });

  const createDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const chosen = batches.find((b) => b.id === batchId) || batches[0];
    if (!chosen) return;
    try {
      const res = await apiFetch<{ dispatch_number: string; tracking_number: string }>('/dispatch', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: chosen.warehouse_id,
          customerName,
          destinationAddress: destination,
          lines: [{ batchId: chosen.id, quantity: Number(qty) }],
        }),
      });
      setFeedback({
        type: 'ok',
        msg: `Dispatched ${res.dispatch_number} (Tracking: ${res.tracking_number})`,
      });
      qc.invalidateQueries({ queryKey: ['dispatches'] });
      qc.invalidateQueries({ queryKey: ['balances'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Dispatch failed' });
    }
  };

  const getRateQuote = async () => {
    const res = await apiFetch<{ estimatedCostUsd: number; transitDays: number; provider: string }>(
      '/integrations/shipping-sandbox/quote',
      {
        method: 'POST',
        body: JSON.stringify({ destinationZip: '48201', weightKg: Number(quoteWeight), serviceLevel: 'freight' }),
      }
    );
    setQuoteRes(res);
  };

  return (
    <AppShell
      title="Finished Goods Dispatch & Shipping Sandbox"
      subtitle="Ship released production batches, enforce quality-hold blocking, generate manifests, and quote freight rates."
    >
      {feedback && (
        <div
          className={`mb-4 p-3 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
              : 'bg-rose-500/15 border-rose-500/30 text-rose-400'
          }`}
        >
          {feedback.msg}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        <FadeInCard className="lg:col-span-7 p-5 overflow-x-auto">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <Truck className="w-4 h-4 text-emerald-500" /> Dispatch Shipments
          </h2>
          {dispatches.length === 0 ? (
            <p className="text-xs opacity-70 py-6 text-center">No dispatches created yet. Use the form to ship a released batch.</p>
          ) : (
            <table className="w-full text-xs text-left">
              <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
                <tr>
                  <th className="py-2 pr-3">Dispatch #</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Tracking</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Manifest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
                {dispatches.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 pr-3 font-mono font-bold text-emerald-500">{d.dispatch_number}</td>
                    <td className="py-3 pr-3">{d.customer_name}</td>
                    <td className="py-3 pr-3 font-mono">{d.tracking_number}</td>
                    <td className="py-3 pr-3">
                      <StatusBadge status={d.status} />
                    </td>
                    <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                      {d.status === 'shipped' && (
                        <button
                          onClick={async () => {
                            await apiFetch(`/dispatch/${d.id}/deliver`, { method: 'PATCH' });
                            setFeedback({ type: 'ok', msg: `Marked ${d.dispatch_number} as delivered.` });
                            qc.invalidateQueries({ queryKey: ['dispatches'] });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 inline-flex items-center gap-1"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Deliver
                        </button>
                      )}
                      <button
                        onClick={() => downloadWithAuth(`/dispatch/${d.id}/pdf`, `${d.dispatch_number}.pdf`)}
                        className="px-2.5 py-1 rounded-lg border border-charcoal-700 hover:bg-charcoal-800 inline-flex items-center gap-1"
                      >
                        <FileDown className="w-3 h-3" /> PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </FadeInCard>

        <div className="lg:col-span-5 space-y-5">
          <FadeInCard className="p-5">
            <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Send className="w-4 h-4 text-teal-500" /> Create Dispatch Shipment
            </h2>
            <form onSubmit={createDispatch} className="space-y-3 text-xs">
              <div>
                <label className="block mb-1 opacity-75">Production Batch (Quality-held batches are blocked)</label>
                <select
                  value={batchId || batches[0]?.id || ''}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.batch_number} ({b.sku}) — [{b.quality_status}]
                    </option>
                  ))}
                </select>
              </div>
              <input
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="Customer Name"
                className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
              />
              <input
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Destination Address"
                className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
              />
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(Number(e.target.value))}
                placeholder="Quantity"
                className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
              />
              <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">
                Ship & Generate Tracking
              </button>
            </form>
          </FadeInCard>

          <FadeInCard className="p-5">
            <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
              <Calculator className="w-4 h-4 text-amber-500" /> Shipping Sandbox Rate Quote
            </h2>
            <div className="flex gap-2 text-xs">
              <input
                type="number"
                value={quoteWeight}
                onChange={(e) => setQuoteWeight(Number(e.target.value))}
                className="w-28 px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-charcoal-700"
              />
              <button onClick={getRateQuote} className="px-4 py-2 rounded-xl bg-amber-600 text-white font-semibold">
                Quote Freight (kg)
              </button>
            </div>
            {quoteRes && (
              <div className="mt-3 p-3 rounded-xl bg-charcoal-950/60 border border-charcoal-800 text-xs">
                <div className="font-semibold text-emerald-400">{quoteRes.provider}</div>
                <div>
                  Estimated Freight: <strong>${quoteRes.estimatedCostUsd}</strong> • Transit: {quoteRes.transitDays} days
                </div>
              </div>
            )}
          </FadeInCard>
        </div>
      </div>
    </AppShell>
  );
}
