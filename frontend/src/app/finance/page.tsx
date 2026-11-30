'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, CreditCard, DollarSign } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '@/components/AppShell';
import { FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError } from '@/lib/api';

export default function FinancePage() {
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const { data: invoices = [] } = useQuery<
    Array<{
      id: string;
      invoice_number: string;
      po_number: string;
      supplier_name: string;
      amount: number;
      status: string;
      due_date: string;
      transaction_ref?: string;
    }>
  >({ queryKey: ['finance-invoices'], queryFn: () => apiFetch('/finance/invoices') });

  const { data: summary } = useQuery<{
    spendBySupplier: Array<{ name: string; spend: number }>;
    recentPayments: Array<{ id: string; transaction_ref: string; invoice_number: string; supplier_name: string; amount: number }>;
  }>({ queryKey: ['finance-summary'], queryFn: () => apiFetch('/finance/summary') });

  const act = async (path: string, successMsg: string) => {
    setFeedback(null);
    try {
      await apiFetch(path, { method: 'POST' });
      setFeedback({ type: 'ok', msg: successMsg });
      qc.invalidateQueries({ queryKey: ['finance-invoices'] });
      qc.invalidateQueries({ queryKey: ['finance-summary'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Operation failed' });
    }
  };

  return (
    <AppShell
      title="Finance Reconciliation & Simulated Settlements"
      subtitle="Verify supplier invoices, enforce approval limits, and process simulated ACH supplier payments."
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

      <div className="grid lg:grid-cols-12 gap-6 mb-6">
        <FadeInCard className="lg:col-span-7 p-5 overflow-x-auto">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-emerald-500" /> Supplier Invoices
          </h2>
          <table className="w-full text-xs text-left">
            <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
              <tr>
                <th className="py-2 pr-3">Invoice #</th>
                <th className="py-2 pr-3">Supplier / PO</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 pr-3 font-mono font-bold text-emerald-500">{inv.invoice_number}</td>
                  <td className="py-3 pr-3">
                    {inv.supplier_name} <span className="opacity-60">({inv.po_number})</span>
                  </td>
                  <td className="py-3 pr-3 font-semibold">${Number(inv.amount).toLocaleString()}</td>
                  <td className="py-3 pr-3">
                    <StatusBadge status={inv.status} />
                  </td>
                  <td className="py-3 text-right space-x-1.5">
                    {inv.status === 'submitted' && (
                      <button
                        onClick={() => act(`/finance/invoices/${inv.id}/verify`, `Verified ${inv.invoice_number}`)}
                        className="px-2.5 py-1 rounded-lg bg-teal-600 text-white hover:bg-teal-500 inline-flex items-center gap-1"
                      >
                        <CheckCircle className="w-3 h-3" /> Verify
                      </button>
                    )}
                    {inv.status === 'verified' && (
                      <button
                        onClick={() => act(`/finance/invoices/${inv.id}/pay`, `Paid ${inv.invoice_number} via simulated ACH`)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 inline-flex items-center gap-1"
                      >
                        <CreditCard className="w-3 h-3" /> Pay (ACH)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </FadeInCard>

        <FadeInCard className="lg:col-span-5 p-5">
          <h2 className="text-sm font-semibold mb-3">Procurement Spend by Supplier</h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={summary?.spendBySupplier || []}>
                <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#9CA3AF' }} />
                <YAxis tick={{ fontSize: 10, fill: '#9CA3AF' }} />
                <Tooltip contentStyle={{ backgroundColor: '#13161A', border: '1px solid #272C35', borderRadius: '12px' }} />
                <Bar dataKey="spend" fill="#14B8A6" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </FadeInCard>
      </div>

      <FadeInCard className="p-5">
        <h2 className="text-sm font-semibold mb-3">Simulated Payment Transactions</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {(summary?.recentPayments || []).map((p) => (
            <div key={p.id} className="p-3 rounded-xl border border-charcoal-800 bg-charcoal-950/40">
              <div className="font-mono font-semibold text-emerald-400">{p.transaction_ref}</div>
              <div className="mt-1">
                {p.supplier_name} • {p.invoice_number}
              </div>
              <div className="mt-1 font-bold">${Number(p.amount).toLocaleString()}</div>
            </div>
          ))}
        </div>
      </FadeInCard>
    </AppShell>
  );
}
