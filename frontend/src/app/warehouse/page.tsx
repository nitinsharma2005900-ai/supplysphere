'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { Boxes, Download, Lock, PackagePlus, QrCode, RefreshCw, Search, Upload } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AnimatedCounter, FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError, downloadWithAuth } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export default function WarehousePage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'balances' | 'receipts' | 'ledger' | 'scanner'>('balances');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [balSearch, setBalSearch] = useState('');
  const [whFilter, setWhFilter] = useState('all');
  const [ledgerFilter, setLedgerFilter] = useState('');

  const canPostReceipt = ['warehouse_operator', 'procurement_officer', 'executive'].includes(user?.role || '');
  const canAdjustStock = ['warehouse_operator', 'executive'].includes(user?.role || '');

  // Goods Receipt form
  const [selectedPoId, setSelectedPoId] = useState('');
  const [receiptQty, setReceiptQty] = useState(50);
  const [idempKey, setIdempKey] = useState(() => `GR-${Date.now()}`);

  // Stock Adjustment form
  const [adjItemId, setAdjItemId] = useState('');
  const [adjDelta, setAdjDelta] = useState(10);
  const [adjReason, setAdjReason] = useState('Cycle count reconciliation');

  // Scanner
  const [scanCode, setScanCode] = useState('SS-8901001');
  const [scanResult, setScanResult] = useState<{ kind: string; record: Record<string, unknown> } | null>(null);

  // CSV Import
  const [csvText, setCsvText] = useState(
    'sku,name,item_type,unit_code,standard_cost,reorder_point\nRM-TIT-01,Titanium Grade 5 Bar,raw_material,KG,68.50,100'
  );

  const { data: balances = [] } = useQuery<
    Array<{
      id: string;
      item_id: string;
      sku: string;
      item_name: string;
      warehouse_id: string;
      warehouse_code: string;
      bin_id: string;
      bin_code: string;
      unit_code: string;
      quantity_on_hand: number;
      quantity_reserved: number;
      quantity_available: number;
    }>
  >({ queryKey: ['balances'], queryFn: () => apiFetch('/inventory/balances') });

  const { data: whData } = useQuery<{
    warehouses: Array<{ id: string; code: string; name: string; capacity_units: number; used_units: number }>;
    bins: Array<{ id: string; warehouse_id: string; code: string }>;
  }>({ queryKey: ['warehouses'], queryFn: () => apiFetch('/inventory/warehouses') });

  const { data: ledger = [] } = useQuery<
    Array<{
      id: string;
      ledger_number: string;
      sku: string;
      movement_type: string;
      quantity_delta: number;
      balance_after: number;
      unit_code: string;
      reason: string;
      performed_by_name: string;
      created_at: string;
    }>
  >({
    queryKey: ['ledger', ledgerFilter],
    queryFn: () => apiFetch(`/inventory/ledger?limit=40${ledgerFilter ? `&movementType=${ledgerFilter}` : ''}`),
  });

  const { data: pos = [] } = useQuery<
    Array<{
      id: string;
      po_number: string;
      warehouse_id: string;
      status: string;
      lines: Array<{ id: string; sku: string; item_name: string; quantity: number; received_quantity: number }>;
    }>
  >({ queryKey: ['pos-for-gr'], queryFn: () => apiFetch('/procurement/purchase-orders') });

  const { data: receipts = [] } = useQuery<
    Array<{ id: string; gr_number: string; po_number: string; warehouse_code: string; received_by_name: string; received_at: string }>
  >({ queryKey: ['receipts'], queryFn: () => apiFetch('/inventory/receipts') });

  const receivablePos = pos.filter((p) => ['approved', 'sent', 'accepted', 'partially_received'].includes(p.status));

  const totalOnHand = balances.reduce((s, b) => s + Number(b.quantity_on_hand), 0);
  const totalReserved = balances.reduce((s, b) => s + Number(b.quantity_reserved), 0);
  const totalAvailable = balances.reduce((s, b) => s + Number(b.quantity_available), 0);

  const filteredBalances = balances.filter((b) => {
    const matchWh = whFilter === 'all' || b.warehouse_code === whFilter;
    const matchSearch =
      !balSearch.trim() ||
      b.sku.toLowerCase().includes(balSearch.toLowerCase()) ||
      b.item_name.toLowerCase().includes(balSearch.toLowerCase());
    return matchWh && matchSearch;
  });

  const postGoodsReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const po = receivablePos.find((p) => p.id === selectedPoId) || receivablePos[0];
    if (!po || !po.lines?.[0]) {
      setFeedback({ type: 'err', msg: 'No receivable PO line selected' });
      return;
    }
    const bin = whData?.bins.find((b) => b.warehouse_id === po.warehouse_id) || whData?.bins[0];
    if (!bin) return;

    try {
      const res = await apiFetch<{ gr_number: string; deduplicated: boolean }>('/inventory/receipts', {
        method: 'POST',
        body: JSON.stringify({
          poId: po.id,
          warehouseId: po.warehouse_id,
          idempotencyKey: idempKey,
          notes: 'Posted via Warehouse Portal',
          lines: [{ poLineId: po.lines[0].id, binId: bin.id, quantityReceived: Number(receiptQty) }],
        }),
      });
      setFeedback({
        type: 'ok',
        msg: res.deduplicated
          ? `Idempotent replay prevented duplicate receipt (${res.gr_number})`
          : `Goods receipt ${res.gr_number} posted & stock ledger updated!`,
      });
      setIdempKey(`GR-${Date.now()}`);
      qc.invalidateQueries({ queryKey: ['balances'] });
      qc.invalidateQueries({ queryKey: ['ledger'] });
      qc.invalidateQueries({ queryKey: ['receipts'] });
      qc.invalidateQueries({ queryKey: ['pos-for-gr'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Receipt failed' });
    }
  };

  const postAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const bal = balances.find((b) => b.item_id === adjItemId) || balances[0];
    if (!bal) return;
    try {
      const items = await apiFetch<Array<{ id: string; base_unit_id: string }>>('/inventory/items');
      const item = items.find((i) => i.id === bal.item_id);
      if (!item) return;
      await apiFetch('/inventory/adjustments', {
        method: 'POST',
        body: JSON.stringify({
          itemId: bal.item_id,
          warehouseId: bal.warehouse_id,
          binId: bal.bin_id,
          quantityDelta: Number(adjDelta),
          unitId: item.base_unit_id,
          reason: adjReason,
        }),
      });
      setFeedback({ type: 'ok', msg: `Auditable adjustment (${adjDelta}) recorded on ${bal.sku}.` });
      qc.invalidateQueries({ queryKey: ['balances'] });
      qc.invalidateQueries({ queryKey: ['ledger'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Adjustment failed' });
    }
  };

  const handleScan = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await apiFetch<{ kind: string; record: Record<string, unknown> }>(
        `/inventory/scan/${encodeURIComponent(scanCode)}`
      );
      setScanResult(res);
    } catch (err) {
      setScanResult(null);
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Scan not found' });
    }
  };

  const handleCsvImport = async () => {
    setFeedback(null);
    try {
      const res = await apiFetch<{ importedCount: number }>('/integrations/import/items-csv', {
        method: 'POST',
        body: JSON.stringify({ csvText }),
      });
      setFeedback({ type: 'ok', msg: `Validated & imported ${res.importedCount} item(s) from CSV.` });
      qc.invalidateQueries({ queryKey: ['items'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'CSV import failed' });
    }
  };

  return (
    <AppShell
      title="Warehouse, Goods Receipt & Stock Ledger"
      subtitle="Bin-level inventory balances, idempotent goods receipts, auditable adjustments, QR scanning, and CSV tools."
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

      {/* Summary KPI Row */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
        <FadeInCard className="p-4">
          <div className="text-xs opacity-70">Tracked Bin Positions</div>
          <div className="text-2xl font-bold mt-1">
            <AnimatedCounter value={balances.length} />
          </div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.05}>
          <div className="text-xs opacity-70">Total On-Hand</div>
          <div className="text-2xl font-bold mt-1 text-emerald-500">
            <AnimatedCounter value={totalOnHand} />
          </div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.1}>
          <div className="text-xs opacity-70">Reserved for WOs</div>
          <div className="text-2xl font-bold mt-1 text-amber-500">
            <AnimatedCounter value={totalReserved} />
          </div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.15}>
          <div className="text-xs opacity-70">Available Stock</div>
          <div className="text-2xl font-bold mt-1 text-teal-500">
            <AnimatedCounter value={totalAvailable} />
          </div>
        </FadeInCard>
      </div>

      {/* Warehouse Utilization Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {(whData?.warehouses || []).map((w) => {
          const pct = Math.min(100, Math.round((Number(w.used_units) / Number(w.capacity_units)) * 100));
          return (
            <FadeInCard key={w.id} className="p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-mono font-bold text-emerald-500">{w.code}</span>
                <span className="opacity-70">{pct}% full</span>
              </div>
              <div className="text-sm font-semibold mt-1 truncate">{w.name}</div>
              <div className="w-full h-2 rounded-full bg-ivory-200 dark:bg-charcoal-800 mt-3 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-emerald-500 to-teal-500" style={{ width: `${pct}%` }} />
              </div>
            </FadeInCard>
          );
        })}
      </div>

      {/* Tabs + CSV Export */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div className="flex flex-wrap gap-2">
          {(['balances', 'receipts', 'ledger', 'scanner'] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-xl text-xs font-semibold capitalize ${
                tab === t
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white dark:bg-charcoal-900 border border-ivory-300 dark:border-charcoal-700'
              }`}
            >
              {t === 'scanner' ? 'QR / Barcode & CSV' : t}
            </button>
          ))}
        </div>
        <button
          onClick={() => downloadWithAuth('/inventory/export.csv', 'supplysphere-inventory.csv')}
          className="px-3.5 py-2 rounded-xl border border-ivory-300 dark:border-charcoal-700 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-ivory-200 dark:hover:bg-charcoal-800"
        >
          <Download className="w-3.5 h-3.5 text-emerald-500" /> Export Inventory CSV
        </button>
      </div>

      {tab === 'balances' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <FadeInCard className={`${canAdjustStock ? 'lg:col-span-8' : 'lg:col-span-12'} p-5 overflow-x-auto`}>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Boxes className="w-4 h-4 text-emerald-500" /> Bin-Level Inventory Balances
              </h2>
              <div className="flex gap-2 text-xs">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50" />
                  <input
                    value={balSearch}
                    onChange={(e) => setBalSearch(e.target.value)}
                    placeholder="Filter SKU/item..."
                    className="pl-8 pr-2.5 py-1.5 rounded-lg bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  />
                </div>
                <select
                  value={whFilter}
                  onChange={(e) => setWhFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                >
                  <option value="all">All Warehouses</option>
                  {(whData?.warehouses || []).map((w) => (
                    <option key={w.id} value={w.code}>
                      {w.code}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <table className="w-full text-xs text-left">
              <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
                <tr>
                  <th className="py-2 pr-3">SKU</th>
                  <th className="py-2 pr-3">Item</th>
                  <th className="py-2 pr-3">WH / Bin</th>
                  <th className="py-2 pr-3">On Hand</th>
                  <th className="py-2 pr-3">Reserved</th>
                  <th className="py-2">Available</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
                {filteredBalances.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 pr-3 font-mono text-emerald-500 font-semibold">{b.sku}</td>
                    <td className="py-3 pr-3">{b.item_name}</td>
                    <td className="py-3 pr-3 font-mono">
                      {b.warehouse_code} / {b.bin_code}
                    </td>
                    <td className="py-3 pr-3 font-semibold">
                      {b.quantity_on_hand} {b.unit_code}
                    </td>
                    <td className="py-3 pr-3 text-amber-400">{b.quantity_reserved}</td>
                    <td className="py-3 font-bold text-teal-400">
                      {b.quantity_available} {b.unit_code}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </FadeInCard>

          {canAdjustStock && (
            <FadeInCard className="lg:col-span-4 p-5">
              <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-amber-500" /> Auditable Stock Adjustment
              </h2>
              <form onSubmit={postAdjustment} className="space-y-3 text-xs">
                <select
                  value={adjItemId || balances[0]?.item_id || ''}
                  onChange={(e) => setAdjItemId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                >
                  {balances.map((b) => (
                    <option key={b.id} value={b.item_id}>
                      {b.sku} ({b.warehouse_code}/{b.bin_code})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  value={adjDelta}
                  onChange={(e) => setAdjDelta(Number(e.target.value))}
                  placeholder="Delta (+/-)"
                  className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                />
                <input
                  type="text"
                  required
                  minLength={5}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="Audit reason (required)"
                  className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold">
                  Post Adjustment
                </button>
              </form>
            </FadeInCard>
          )}
        </div>
      )}

      {tab === 'receipts' && (
        <div className="grid lg:grid-cols-12 gap-6">
          {canPostReceipt ? (
            <FadeInCard className="lg:col-span-5 p-5">
              <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
                <PackagePlus className="w-4 h-4 text-emerald-500" /> Post Idempotent Goods Receipt
              </h2>
              <form onSubmit={postGoodsReceipt} className="space-y-3 text-xs">
                <div>
                  <label className="block mb-1 opacity-75">Open Purchase Order</label>
                  <select
                    value={selectedPoId || receivablePos[0]?.id || ''}
                    onChange={(e) => setSelectedPoId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  >
                    {receivablePos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.po_number} ({p.status}) — {p.lines?.[0]?.sku}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block mb-1 opacity-75">Quantity Received</label>
                  <input
                    type="number"
                    min={1}
                    value={receiptQty}
                    onChange={(e) => setReceiptQty(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  />
                </div>
                <div>
                  <label className="block mb-1 opacity-75">Idempotency Key</label>
                  <input
                    type="text"
                    value={idempKey}
                    onChange={(e) => setIdempKey(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl font-mono bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
                  />
                </div>
                <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">
                  Post Goods Receipt
                </button>
              </form>
            </FadeInCard>
          ) : (
            <FadeInCard className="lg:col-span-5 p-5 flex items-center gap-3 text-xs text-amber-400">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Goods receipt posting is restricted to Warehouse Operators & Procurement Officers.</span>
            </FadeInCard>
          )}

          <FadeInCard className="lg:col-span-7 p-5">
            <h2 className="text-sm font-semibold mb-4">Recent Goods Receipts</h2>
            <table className="w-full text-xs text-left">
              <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
                <tr>
                  <th className="py-2">GR #</th>
                  <th className="py-2">PO #</th>
                  <th className="py-2">WH</th>
                  <th className="py-2">Received By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
                {receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 font-mono text-emerald-500">{r.gr_number}</td>
                    <td className="py-3 font-mono">{r.po_number}</td>
                    <td className="py-3">{r.warehouse_code}</td>
                    <td className="py-3">{r.received_by_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </FadeInCard>
        </div>
      )}

      {tab === 'ledger' && (
        <FadeInCard className="p-5 overflow-x-auto">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold">Immutable Stock Ledger</h2>
            <select
              value={ledgerFilter}
              onChange={(e) => setLedgerFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg text-xs bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
            >
              <option value="">All Movement Types</option>
              {['RECEIPT', 'RESERVE', 'CONSUME', 'PRODUCTION_OUTPUT', 'ADJUSTMENT', 'DISPATCH'].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <table className="w-full text-xs text-left">
            <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
              <tr>
                <th className="py-2 pr-3">Ledger #</th>
                <th className="py-2 pr-3">SKU</th>
                <th className="py-2 pr-3">Movement</th>
                <th className="py-2 pr-3">Delta</th>
                <th className="py-2 pr-3">Balance After</th>
                <th className="py-2">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
              {ledger.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 pr-3 font-mono text-[11px] opacity-80">{l.ledger_number}</td>
                  <td className="py-2.5 pr-3 font-mono font-semibold text-emerald-500">{l.sku}</td>
                  <td className="py-2.5 pr-3">
                    <StatusBadge status={l.movement_type.toLowerCase()} />
                  </td>
                  <td className={`py-2.5 pr-3 font-bold ${Number(l.quantity_delta) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {Number(l.quantity_delta) >= 0 ? `+${l.quantity_delta}` : l.quantity_delta} {l.unit_code}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">{l.balance_after}</td>
                  <td className="py-2.5 opacity-80">{l.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </FadeInCard>
      )}

      {tab === 'scanner' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <FadeInCard className="lg:col-span-6 p-5 space-y-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <QrCode className="w-4 h-4 text-emerald-500" /> Barcode / QR Lookup & Label
            </h2>
            <form onSubmit={handleScan} className="flex gap-2 text-xs">
              <input
                value={scanCode}
                onChange={(e) => setScanCode(e.target.value)}
                placeholder="Scan or enter barcode / SKU / Batch# (e.g. SS-8901001)"
                className="flex-1 px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700 font-mono"
              />
              <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold">
                Scan
              </button>
            </form>
            <div className="flex items-center gap-5 p-4 rounded-xl bg-charcoal-950/60 border border-charcoal-800">
              <div className="p-2 bg-white rounded-xl">
                <QRCodeSVG value={scanCode || 'SS-8901001'} size={84} />
              </div>
              <div className="text-xs space-y-1">
                <div className="font-mono font-bold text-emerald-400">{scanCode}</div>
                {scanResult ? (
                  <pre className="text-[11px] opacity-80 whitespace-pre-wrap">
                    {JSON.stringify(scanResult.record, null, 2).slice(0, 260)}
                  </pre>
                ) : (
                  <p className="opacity-60">Click Scan to resolve SKU or Batch traceability from PostgreSQL.</p>
                )}
              </div>
            </div>
          </FadeInCard>

          {canPostReceipt && (
            <FadeInCard className="lg:col-span-6 p-5 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Upload className="w-4 h-4 text-teal-500" /> Validated CSV Item Import
              </h2>
              <textarea
                rows={5}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full p-3 rounded-xl font-mono text-xs bg-ivory-50 dark:bg-charcoal-950 border border-ivory-300 dark:border-charcoal-700"
              />
              <button
                onClick={handleCsvImport}
                className="px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold"
              >
                Validate & Import CSV
              </button>
            </FadeInCard>
          )}
        </div>
      )}
    </AppShell>
  );
}
