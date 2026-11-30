'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, FileText, Truck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError } from '@/lib/api';

export default function SupplierPortalPage() {
  const qc = useQueryClient();
  const [etaMap, setEtaMap] = useState<Record<string, string>>({});
  const [trackingMap, setTrackingMap] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');

  const { data: pos = [] } = useQuery<
    Array<{
      id: string;
      po_number: string;
      status: string;
      total_amount: number;
      expected_delivery?: string;
      supplier_eta?: string;
      tracking_ref?: string;
      warehouse_name: string;
    }>
  >({
    queryKey: ['supplier-pos'],
    queryFn: () => apiFetch('/procurement/purchase-orders'),
  });

  const { data: invoices = [] } = useQuery<
    Array<{ id: string; invoice_number: string; po_number: string; amount: number; status: string; due_date: string }>
  >({
    queryKey: ['supplier-invoices'],
    queryFn: () => apiFetch('/finance/invoices'),
  });

  const acceptPo = async (id: string) => {
    setMsg('');
    try {
      await apiFetch(`/procurement/purchase-orders/${id}/supplier-accept`, {
        method: 'POST',
        body: JSON.stringify({
          supplierEta: etaMap[id] || new Date(Date.now() + 4 * 86400000).toISOString().slice(0, 10),
          trackingRef: trackingMap[id] || `ASN-${Date.now().toString().slice(-6)}`,
        }),
      });
      setMsg('Purchase order accepted and delivery schedule published.');
      qc.invalidateQueries({ queryKey: ['supplier-pos'] });
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Failed to accept PO');
    }
  };

  const submitInvoice = async (poId: string, amount: number) => {
    setMsg('');
    try {
      await apiFetch('/finance/invoices', {
        method: 'POST',
        body: JSON.stringify({
          poId,
          amount,
          dueDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
          notes: 'Submitted via Supplier Portal',
        }),
      });
      setMsg('Invoice submitted for Finance verification.');
      qc.invalidateQueries({ queryKey: ['supplier-invoices'] });
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Invoice submission failed');
    }
  };

  return (
    <AppShell
      title="Supplier Collaboration Portal"
      subtitle="View assigned purchase orders, confirm delivery schedules, publish tracking references, and submit invoices."
    >
      {msg && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-400">
          {msg}
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-6">
        <FadeInCard className="lg:col-span-7 p-5">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <Truck className="w-4 h-4 text-emerald-500" /> Assigned Purchase Orders
          </h2>
          <div className="space-y-3">
            {pos.map((po) => (
              <div
                key={po.id}
                className="p-4 rounded-xl border border-ivory-300 dark:border-charcoal-800 bg-ivory-50 dark:bg-charcoal-950/60 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-mono font-bold text-emerald-500 text-sm">{po.po_number}</span>
                    <span className="ml-2 opacity-75">→ {po.warehouse_name}</span>
                  </div>
                  <StatusBadge status={po.status} />
                </div>
                <div className="flex items-center justify-between opacity-80">
                  <span>Value: ${Number(po.total_amount).toLocaleString()}</span>
                  <span>
                    ETA: {po.supplier_eta ? String(po.supplier_eta).slice(0, 10) : 'Pending'}
                  </span>
                </div>

                {po.status === 'sent' && (
                  <div className="pt-2 flex flex-wrap gap-2">
                    <input
                      type="date"
                      value={etaMap[po.id] || ''}
                      onChange={(e) => setEtaMap({ ...etaMap, [po.id]: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-charcoal-900 border border-charcoal-700"
                    />
                    <input
                      type="text"
                      placeholder="Tracking / ASN Ref"
                      value={trackingMap[po.id] || ''}
                      onChange={(e) => setTrackingMap({ ...trackingMap, [po.id]: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-charcoal-900 border border-charcoal-700"
                    />
                    <button
                      onClick={() => acceptPo(po.id)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Accept & Confirm Schedule
                    </button>
                  </div>
                )}

                {['accepted', 'partially_received', 'received'].includes(po.status) && (
                  <div className="pt-1">
                    <button
                      onClick={() => submitInvoice(po.id, Number(po.total_amount))}
                      className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <FileText className="w-3.5 h-3.5" /> Submit Invoice (${Number(po.total_amount).toLocaleString()})
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </FadeInCard>

        <FadeInCard className="lg:col-span-5 p-5">
          <h2 className="text-sm font-semibold mb-4">Submitted Invoices & Settlements</h2>
          <div className="space-y-2.5 text-xs">
            {invoices.map((inv) => (
              <div
                key={inv.id}
                className="p-3 rounded-xl border border-ivory-300 dark:border-charcoal-800 flex items-center justify-between"
              >
                <div>
                  <div className="font-mono font-semibold text-teal-500">{inv.invoice_number}</div>
                  <div className="opacity-70">PO: {inv.po_number} • Due: {String(inv.due_date).slice(0, 10)}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold">${Number(inv.amount).toLocaleString()}</div>
                  <StatusBadge status={inv.status} />
                </div>
              </div>
            ))}
          </div>
        </FadeInCard>
      </div>
    </AppShell>
  );
}
