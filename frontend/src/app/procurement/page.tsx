'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle, Eye, FileDown, Plus, Search, Send, X } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '@/components/AppShell';
import { FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError, downloadWithAuth } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface PoRow {
  id: string;
  po_number: string;
  supplier_name: string;
  warehouse_code: string;
  status: string;
  total_amount: number;
  expected_delivery?: string;
  created_by_name?: string;
  approved_by_name?: string;
  supplier_accepted_at?: string;
  tracking_ref?: string;
  created_at?: string;
}

export default function ProcurementPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'pos' | 'suppliers' | 'requisitions' | 'quotes'>('pos');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [poSearch, setPoSearch] = useState('');
  const [poStatusFilter, setPoStatusFilter] = useState('all');
  const [selectedPo, setSelectedPo] = useState<PoRow | null>(null);

  const canCreateOrSend = user?.role === 'procurement_officer' || user?.role === 'executive';
  const canApprove = ['procurement_officer', 'finance_officer', 'executive'].includes(user?.role || '');

  // Create PO form state
  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [itemId, setItemId] = useState('');
  const [quantity, setQuantity] = useState(100);
  const [unitPrice, setUnitPrice] = useState(20);

  // Create Supplier form
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supCategory, setSupCategory] = useState('Raw Materials');

  const { data: pos = [] } = useQuery<PoRow[]>({
    queryKey: ['pos'],
    queryFn: () => apiFetch('/procurement/purchase-orders'),
  });

  const { data: suppliers = [] } = useQuery<
    Array<{
      id: string;
      code: string;
      name: string;
      category: string;
      rating: number;
      on_time_rate: number;
      defect_rate: number;
      status: string;
      total_orders: number;
    }>
  >({ queryKey: ['suppliers'], queryFn: () => apiFetch('/procurement/suppliers') });

  const { data: requisitions = [] } = useQuery<
    Array<{ id: string; req_number: string; priority: string; status: string; needed_by: string; requested_by_name: string }>
  >({ queryKey: ['requisitions'], queryFn: () => apiFetch('/procurement/requisitions') });

  const { data: quotes = [] } = useQuery<
    Array<{ id: string; quote_number: string; supplier_name: string; total_amount: number; lead_time_days: number; status: string }>
  >({ queryKey: ['quotes'], queryFn: () => apiFetch('/procurement/quotations') });

  const { data: items = [] } = useQuery<Array<{ id: string; sku: string; name: string; base_unit_id: string; standard_cost: number }>>({
    queryKey: ['items'],
    queryFn: () => apiFetch('/inventory/items'),
  });

  const { data: whData } = useQuery<{ warehouses: Array<{ id: string; code: string; name: string }> }>({
    queryKey: ['warehouses'],
    queryFn: () => apiFetch('/inventory/warehouses'),
  });

  const handleAction = async (fn: () => Promise<unknown>, successMsg: string) => {
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: 'ok', msg: successMsg });
      qc.invalidateQueries({ queryKey: ['pos'] });
      qc.invalidateQueries({ queryKey: ['suppliers'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Action failed' });
    }
  };

  const handleCreatePo = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenItem = items.find((i) => i.id === itemId) || items[0];
    const chosenSup = supplierId || suppliers[0]?.id;
    const chosenWh = warehouseId || whData?.warehouses[0]?.id;
    if (!chosenItem || !chosenSup || !chosenWh) return;

    await handleAction(
      () =>
        apiFetch('/procurement/purchase-orders', {
          method: 'POST',
          body: JSON.stringify({
            supplierId: chosenSup,
            warehouseId: chosenWh,
            lines: [
              {
                itemId: chosenItem.id,
                quantity: Number(quantity),
                unitId: chosenItem.base_unit_id,
                unitPrice: Number(unitPrice),
              },
            ],
          }),
        }),
      'Purchase order created successfully'
    );
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleAction(
      () =>
        apiFetch('/procurement/suppliers', {
          method: 'POST',
          body: JSON.stringify({
            name: supName,
            contactName: supContact,
            contactEmail: supEmail,
            category: supCategory,
          }),
        }),
      'Supplier registered'
    );
    setSupName('');
    setSupContact('');
    setSupEmail('');
  };

  const filteredPos = pos.filter((p) => {
    const matchSt = poStatusFilter === 'all' || p.status === poStatusFilter;
    const matchQ =
      !poSearch.trim() ||
      p.po_number.toLowerCase().includes(poSearch.toLowerCase()) ||
      p.supplier_name.toLowerCase().includes(poSearch.toLowerCase());
    return matchSt && matchQ;
  });

  return (
    <AppShell
      title="Procurement & Supplier Management"
      subtitle="Manage suppliers, compare performance, track PO approval timelines, and export PDFs."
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

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 mb-6">
        {(['pos', 'suppliers', 'requisitions', 'quotes'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold capitalize transition-all ${
              tab === t
                ? 'bg-emerald-600 text-white shadow-md'
                : 'bg-white dark:bg-charcoal-900 border border-ivory-300 dark:border-charcoal-700'
            }`}
          >
            {t === 'pos' ? 'Purchase Orders' : t}
          </button>
        ))}
      </div>

      {tab === 'pos' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <FadeInCard className={`${canCreateOrSend ? 'lg:col-span-8' : 'lg:col-span-12'} p-5 overflow-x-auto`}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-semibold">Purchase Orders</h2>
              <div className="flex gap-2 text-xs">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    value={poSearch}
                    onChange={(e) => setPoSearch(e.target.value)}
                    placeholder="Search PO# or supplier..."
                    className="pl-8 pr-2.5 py-1.5 rounded-lg bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  />
                </div>
                <select
                  value={poStatusFilter}
                  onChange={(e) => setPoStatusFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                >
                  <option value="all">All Statuses</option>
                  {['pending_approval', 'approved', 'sent', 'accepted', 'partially_received', 'received'].map((s) => (
                    <option key={s} value={s}>
                      {s.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <table className="w-full text-xs text-left">
              <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
                <tr>
                  <th className="py-2 pr-3">PO #</th>
                  <th className="py-2 pr-3">Supplier</th>
                  <th className="py-2 pr-3">WH</th>
                  <th className="py-2 pr-3">Total</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
                {filteredPos.map((po) => (
                  <tr key={po.id}>
                    <td className="py-3 pr-3 font-mono font-semibold text-emerald-500">{po.po_number}</td>
                    <td className="py-3 pr-3">{po.supplier_name}</td>
                    <td className="py-3 pr-3 font-mono">{po.warehouse_code}</td>
                    <td className="py-3 pr-3 font-semibold">${Number(po.total_amount).toLocaleString()}</td>
                    <td className="py-3 pr-3">
                      <StatusBadge status={po.status} />
                    </td>
                    <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        onClick={() => setSelectedPo(po)}
                        className="px-2 py-1 rounded-lg border border-ivory-300 dark:border-charcoal-700 hover:bg-ivory-200 dark:hover:bg-charcoal-800 inline-flex items-center gap-1"
                      >
                        <Eye className="w-3 h-3" /> Timeline
                      </button>
                      {canApprove && po.status === 'pending_approval' && (
                        <button
                          onClick={() =>
                            handleAction(
                              () => apiFetch(`/procurement/purchase-orders/${po.id}/approve`, { method: 'POST' }),
                              `Approved ${po.po_number}`
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 inline-flex items-center gap-1"
                        >
                          <CheckCircle className="w-3 h-3" /> Approve
                        </button>
                      )}
                      {canCreateOrSend && po.status === 'approved' && (
                        <button
                          onClick={() =>
                            handleAction(
                              () => apiFetch(`/procurement/purchase-orders/${po.id}/send`, { method: 'POST' }),
                              `Sent ${po.po_number} to supplier`
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-teal-600 text-white hover:bg-teal-500 inline-flex items-center gap-1"
                        >
                          <Send className="w-3 h-3" /> Send
                        </button>
                      )}
                      <button
                        onClick={() => downloadWithAuth(`/procurement/purchase-orders/${po.id}/pdf`, `${po.po_number}.pdf`)}
                        className="px-2.5 py-1 rounded-lg border border-ivory-300 dark:border-charcoal-700 hover:bg-ivory-200 dark:hover:bg-charcoal-800 inline-flex items-center gap-1"
                      >
                        <FileDown className="w-3 h-3" /> PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </FadeInCard>

          {canCreateOrSend && (
            <FadeInCard className="lg:col-span-4 p-5">
              <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
                <Plus className="w-4 h-4 text-emerald-500" /> Issue New Purchase Order
              </h2>
              <form onSubmit={handleCreatePo} className="space-y-3 text-xs">
                <div>
                  <label className="block mb-1 opacity-75">Supplier</label>
                  <select
                    value={supplierId || suppliers[0]?.id || ''}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block mb-1 opacity-75">Destination Warehouse</label>
                  <select
                    value={warehouseId || whData?.warehouses[0]?.id || ''}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  >
                    {(whData?.warehouses || []).map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block mb-1 opacity-75">Material / SKU</label>
                  <select
                    value={itemId || items[0]?.id || ''}
                    onChange={(e) => setItemId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  >
                    {items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.sku} — {i.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block mb-1 opacity-75">Quantity</label>
                    <input
                      type="number"
                      min={1}
                      value={quantity}
                      onChange={(e) => setQuantity(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                    />
                  </div>
                  <div>
                    <label className="block mb-1 opacity-75">Unit Price ($)</label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={unitPrice}
                      onChange={(e) => setUnitPrice(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                    />
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-charcoal-950/40 border border-charcoal-800 flex justify-between">
                  <span>Order Total:</span>
                  <span className="font-bold text-emerald-400">${(quantity * unitPrice).toLocaleString()}</span>
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                >
                  Create Purchase Order
                </button>
              </form>
            </FadeInCard>
          )}
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="space-y-6">
          <div className="grid lg:grid-cols-12 gap-6">
            <FadeInCard className={`${canCreateOrSend ? 'lg:col-span-8' : 'lg:col-span-12'} p-5 overflow-x-auto`}>
              <h2 className="text-sm font-semibold mb-4">Approved Suppliers & Scorecards</h2>
              <table className="w-full text-xs text-left">
                <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
                  <tr>
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Name</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">On-Time</th>
                    <th className="py-2 pr-3">Defect</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 pr-3 font-mono text-emerald-500">{s.code}</td>
                      <td className="py-3 pr-3 font-semibold">{s.name}</td>
                      <td className="py-3 pr-3">{s.category}</td>
                      <td className="py-3 pr-3 text-emerald-400">{s.on_time_rate}%</td>
                      <td className="py-3 pr-3 text-amber-400">{s.defect_rate}%</td>
                      <td className="py-3">
                        <StatusBadge status={s.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </FadeInCard>

            {canCreateOrSend && (
              <FadeInCard className="lg:col-span-4 p-5">
                <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-teal-500" /> Onboard New Supplier
                </h2>
                <form onSubmit={handleCreateSupplier} className="space-y-3 text-xs">
                  <input
                    required
                    placeholder="Supplier Company Name"
                    value={supName}
                    onChange={(e) => setSupName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  />
                  <input
                    required
                    placeholder="Contact Person"
                    value={supContact}
                    onChange={(e) => setSupContact(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Contact Email"
                    value={supEmail}
                    onChange={(e) => setSupEmail(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  />
                  <input
                    placeholder="Category"
                    value={supCategory}
                    onChange={(e) => setSupCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  />
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold">
                    Register Supplier
                  </button>
                </form>
              </FadeInCard>
            )}
          </div>

          <FadeInCard className="p-5">
            <h2 className="text-sm font-semibold mb-3">Supplier On-Time Delivery Comparison (%)</h2>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={suppliers}>
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#9CA3AF' }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#9CA3AF' }} />
                  <Tooltip contentStyle={{ backgroundColor: '#13161A', border: '1px solid #272C35', borderRadius: '12px' }} />
                  <Bar dataKey="on_time_rate" name="On-Time %" fill="#10B981" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </FadeInCard>
        </div>
      )}

      {tab === 'requisitions' && (
        <FadeInCard className="p-5">
          <h2 className="text-sm font-semibold mb-4">Purchase Requisitions</h2>
          <table className="w-full text-xs text-left">
            <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
              <tr>
                <th className="py-2">Req #</th>
                <th className="py-2">Requested By</th>
                <th className="py-2">Priority</th>
                <th className="py-2">Needed By</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
              {requisitions.map((r) => (
                <tr key={r.id}>
                  <td className="py-3 font-mono text-emerald-500">{r.req_number}</td>
                  <td className="py-3">{r.requested_by_name}</td>
                  <td className="py-3 uppercase">{r.priority}</td>
                  <td className="py-3">{String(r.needed_by).slice(0, 10)}</td>
                  <td className="py-3">
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </FadeInCard>
      )}

      {tab === 'quotes' && (
        <FadeInCard className="p-5">
          <h2 className="text-sm font-semibold mb-4">Supplier Quotations</h2>
          <table className="w-full text-xs text-left">
            <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
              <tr>
                <th className="py-2">Quote #</th>
                <th className="py-2">Supplier</th>
                <th className="py-2">Amount</th>
                <th className="py-2">Lead Time</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
              {quotes.map((q) => (
                <tr key={q.id}>
                  <td className="py-3 font-mono text-teal-500">{q.quote_number}</td>
                  <td className="py-3">{q.supplier_name}</td>
                  <td className="py-3 font-semibold">${Number(q.total_amount).toLocaleString()}</td>
                  <td className="py-3">{q.lead_time_days} days</td>
                  <td className="py-3">
                    <StatusBadge status={q.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </FadeInCard>
      )}

      {/* PO Approval & Order Tracking Timeline Modal */}
      {selectedPo && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-2xl border border-charcoal-700 bg-white dark:bg-charcoal-900 p-6 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-mono text-emerald-500">{selectedPo.po_number}</h3>
              <button onClick={() => setSelectedPo(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1 opacity-85">
              <div>Supplier: <strong>{selectedPo.supplier_name}</strong></div>
              <div>Total Amount: <strong>${Number(selectedPo.total_amount).toLocaleString()}</strong></div>
              <div>Current Status: <StatusBadge status={selectedPo.status} /></div>
            </div>
            <div className="border-l-2 border-emerald-500/40 pl-3 space-y-2.5">
              <div>
                <div className="font-semibold text-emerald-400">1. Created</div>
                <div className="opacity-70">By {selectedPo.created_by_name || 'Procurement'}</div>
              </div>
              <div>
                <div className={`font-semibold ${selectedPo.approved_by_name ? 'text-emerald-400' : 'opacity-50'}`}>
                  2. Approved
                </div>
                <div className="opacity-70">{selectedPo.approved_by_name ? `Signed off by ${selectedPo.approved_by_name}` : 'Pending approval'}</div>
              </div>
              <div>
                <div className={`font-semibold ${selectedPo.supplier_accepted_at ? 'text-emerald-400' : 'opacity-50'}`}>
                  3. Supplier Accepted
                </div>
                <div className="opacity-70">{selectedPo.tracking_ref ? `Tracking: ${selectedPo.tracking_ref}` : 'Awaiting supplier confirmation'}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
