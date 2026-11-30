'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle, CreditCard, DollarSign, Eye, FileDown, Lock, X } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '@/components/AppShell';
import { AnimatedCounter, FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError, downloadWithAuth } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface InvoiceRow {
  id: string;
  invoice_number: string;
  po_number: string;
  supplier_name: string;
  supplier_code?: string;
  amount: number;
  status: string;
  due_date: string;
  transaction_ref?: string;
  notes?: string;
}

export default function FinancePage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedInvoice, setSelectedInvoice] = useState<InvoiceRow | null>(null);

  const canManagePayments = user?.role === 'finance_officer' || user?.role === 'executive';

  const { data: invoices = [] } = useQuery<InvoiceRow[]>({
    queryKey: ['finance-invoices'],
    queryFn: () => apiFetch('/finance/invoices'),
  });

  const { data: summary } = useQuery<{
    spendBySupplier: Array<{ name: string; spend: number }>;
    recentPayments: Array<{
      id: string;
      transaction_ref: string;
      invoice_number: string;
      supplier_name: string;
      amount: number;
      processed_at?: string;
    }>;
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

  const totalInvoiced = invoices.reduce((s, i) => s + Number(i.amount), 0);
  const paidAmount = invoices.filter((i) => i.status === 'paid').reduce((s, i) => s + Number(i.amount), 0);
  const pendingAmount = invoices
    .filter((i) => ['submitted', 'verified'].includes(i.status))
    .reduce((s, i) => s + Number(i.amount), 0);

  const filteredInvoices =
    statusFilter === 'all' ? invoices : invoices.filter((i) => i.status === statusFilter);

  return (
    <AppShell
      title="Finance Reconciliation & Simulated Settlements"
      subtitle="Verify supplier invoices, enforce approval limits, download payment receipts, and inspect spend analytics."
    >
      {!canManagePayments && (
        <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-400 flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            Read-only financial view: Only authorized <strong>Finance Officers</strong> or{' '}
            <strong>Executives</strong> can verify invoices or process simulated ACH payments.
          </span>
        </div>
      )}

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

      {/* KPI Row */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <FadeInCard className="p-4">
          <div className="text-xs opacity-70">Total Invoiced</div>
          <div className="text-2xl font-bold mt-1">
            <AnimatedCounter value={totalInvoiced} prefix="$" />
          </div>
          <div className="text-[11px] text-teal-500 mt-1">{invoices.length} invoice(s)</div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.05}>
          <div className="text-xs opacity-70">Settled / Paid</div>
          <div className="text-2xl font-bold mt-1 text-emerald-500">
            <AnimatedCounter value={paidAmount} prefix="$" />
          </div>
          <div className="text-[11px] opacity-70 mt-1">Simulated ACH ledger</div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.1}>
          <div className="text-xs opacity-70">Pending Settlement</div>
          <div className="text-2xl font-bold mt-1 text-amber-500">
            <AnimatedCounter value={pendingAmount} prefix="$" />
          </div>
          <div className="text-[11px] opacity-70 mt-1">Awaiting verify / pay</div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.15}>
          <div className="text-xs opacity-70">Your Approval Limit</div>
          <div className="text-2xl font-bold mt-1">
            <AnimatedCounter value={user?.approvalLimit || 0} prefix="$" />
          </div>
          <div className="text-[11px] text-emerald-500 mt-1">
            {canManagePayments ? 'Payment authority active' : 'View-only access'}
          </div>
        </FadeInCard>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 mb-6">
        <FadeInCard className="lg:col-span-7 p-5 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-emerald-500" /> Supplier Invoices
            </h2>
            <div className="flex gap-1.5 text-[11px]">
              {(['all', 'submitted', 'verified', 'paid'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-lg capitalize ${
                    statusFilter === st
                      ? 'bg-emerald-600 text-white'
                      : 'border border-ivory-300 dark:border-charcoal-700'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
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
              {filteredInvoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="py-3 pr-3 font-mono font-bold text-emerald-500">{inv.invoice_number}</td>
                  <td className="py-3 pr-3">
                    {inv.supplier_name} <span className="opacity-60">({inv.po_number})</span>
                  </td>
                  <td className="py-3 pr-3 font-semibold">${Number(inv.amount).toLocaleString()}</td>
                  <td className="py-3 pr-3">
                    <StatusBadge status={inv.status} />
                  </td>
                  <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      onClick={() => setSelectedInvoice(inv)}
                      className="px-2 py-1 rounded-lg border border-ivory-300 dark:border-charcoal-700 hover:bg-ivory-200 dark:hover:bg-charcoal-800 inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" /> Details
                    </button>
                    <button
                      onClick={() =>
                        downloadWithAuth(`/finance/invoices/${inv.id}/receipt-pdf`, `${inv.invoice_number}-receipt.pdf`)
                      }
                      className="px-2 py-1 rounded-lg border border-ivory-300 dark:border-charcoal-700 hover:bg-ivory-200 dark:hover:bg-charcoal-800 inline-flex items-center gap-1"
                    >
                      <FileDown className="w-3 h-3" /> Receipt
                    </button>
                    {canManagePayments && inv.status === 'submitted' && (
                      <button
                        onClick={() => act(`/finance/invoices/${inv.id}/verify`, `Verified ${inv.invoice_number}`)}
                        className="px-2.5 py-1 rounded-lg bg-teal-600 text-white hover:bg-teal-500 inline-flex items-center gap-1"
                      >
                        <CheckCircle className="w-3 h-3" /> Verify
                      </button>
                    )}
                    {canManagePayments && inv.status === 'verified' && (
                      <button
                        onClick={() =>
                          act(`/finance/invoices/${inv.id}/pay`, `Paid ${inv.invoice_number} via simulated ACH`)
                        }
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

      {/* Invoice Detail Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl border border-charcoal-700 bg-white dark:bg-charcoal-900 p-6 space-y-3 text-xs shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-mono text-emerald-500">{selectedInvoice.invoice_number}</h3>
              <button onClick={() => setSelectedInvoice(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 opacity-85">
              <div>Supplier: <strong>{selectedInvoice.supplier_name}</strong></div>
              <div>Linked PO: <strong className="font-mono">{selectedInvoice.po_number}</strong></div>
              <div>Amount: <strong>${Number(selectedInvoice.amount).toLocaleString()}</strong></div>
              <div>Due Date: <strong>{String(selectedInvoice.due_date).slice(0, 10)}</strong></div>
              <div>Status: <StatusBadge status={selectedInvoice.status} /></div>
              {selectedInvoice.transaction_ref && (
                <div>Transaction Ref: <strong className="font-mono text-teal-400">{selectedInvoice.transaction_ref}</strong></div>
              )}
              {selectedInvoice.notes && <div>Notes: {selectedInvoice.notes}</div>}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
