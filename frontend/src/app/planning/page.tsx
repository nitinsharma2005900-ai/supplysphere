'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cpu, Factory, Layers, Play, Plus, ShieldAlert } from 'lucide-react';
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AppShell } from '@/components/AppShell';
import { FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError, pythonFetch } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export default function PlanningPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const canScheduleOrRelease = user?.role === 'production_planner' || user?.role === 'executive';
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [mrpTargetQty, setMrpTargetQty] = useState(80);
  const [newWoQty, setNewWoQty] = useState(15);

  const { data: workOrders = [] } = useQuery<
    Array<{
      id: string;
      wo_number: string;
      finished_sku: string;
      finished_item_name: string;
      planned_quantity: number;
      produced_quantity: number;
      status: string;
      priority: string;
    }>
  >({ queryKey: ['work-orders'], queryFn: () => apiFetch('/production/work-orders') });

  const { data: boms = [] } = useQuery<
    Array<{
      id: string;
      code: string;
      finished_item_id: string;
      finished_sku: string;
      finished_item_name: string;
      active_version_id: string;
      version_number: number;
      lines: Array<{ id: string; component_sku: string; component_name: string; quantity_required: number; unit_code: string; scrap_factor_pct: number }>;
    }>
  >({ queryKey: ['boms'], queryFn: () => apiFetch('/production/boms') });

  const { data: batches = [] } = useQuery<
    Array<{ id: string; batch_number: string; sku: string; item_name: string; quantity_produced: number; quality_status: string; wo_number?: string }>
  >({ queryKey: ['batches'], queryFn: () => apiFetch('/production/batches') });

  const { data: whData } = useQuery<{ warehouses: Array<{ id: string; code: string }> }>({
    queryKey: ['warehouses'],
    queryFn: () => apiFetch('/inventory/warehouses'),
  });

  const { data: mrpPlan, refetch: runMrp } = useQuery<{
    feasible_without_procurement: boolean;
    required_production_days: number;
    capacity_utilization_pct: number;
    shortages: Array<{ sku: string; name: string; gross_requirement: number; available_stock: number; net_shortage: number; explanation: string; reorder_triggered: boolean }>;
    assumptions: string[];
  }>({
    queryKey: ['python-mrp', mrpTargetQty],
    queryFn: () =>
      pythonFetch('/api/v1/mrp/plan', {
        method: 'POST',
        body: JSON.stringify({
          finished_sku: 'FG-SRV-900',
          target_quantity: mrpTargetQty,
          bom_lines: [
            { sku: 'RM-STL-316', required_per_unit: 4.5, scrap_factor_pct: 2.0 },
            { sku: 'RM-COP-99', required_per_unit: 0.85, scrap_factor_pct: 1.5 },
            { sku: 'CMP-PCB-V4', required_per_unit: 1.0, scrap_factor_pct: 0.0 },
          ],
          inventory: [
            { sku: 'RM-STL-316', name: 'Stainless Steel 316L Sheet', on_hand: 1850, reserved: 0, on_order: 0, reorder_point: 500, safety_stock: 200, lead_time_days: 5, unit_cost: 14.5 },
            { sku: 'RM-COP-99', name: 'Electrolytic Copper Coil', on_hand: 420, reserved: 0, on_order: 500, reorder_point: 300, safety_stock: 120, lead_time_days: 6, unit_cost: 22.0 },
            { sku: 'CMP-PCB-V4', name: 'Industrial Controller PCB v4', on_hand: 65, reserved: 0, on_order: 0, reorder_point: 150, safety_stock: 60, lead_time_days: 8, unit_cost: 48.0 },
          ],
        }),
      }),
  });

  const { data: forecast } = useQuery<{
    forecasted_months: Array<{ month_offset: string; predicted_demand: number; lower_bound: number; upper_bound: number }>;
  }>({
    queryKey: ['python-forecast'],
    queryFn: () =>
      pythonFetch('/api/v1/mrp/forecast', {
        method: 'POST',
        body: JSON.stringify({ sku: 'FG-SRV-900', historical_monthly_demand: [42, 48, 55, 61, 68], forecast_months: 4 }),
      }),
  });

  const { data: traceData } = useQuery<{
    batch: { batch_number: string; quality_status: string };
    ledgerEvents: Array<{ id: string; movement_type: string; sku: string; quantity_delta: number; reason: string }>;
    inspections: Array<{ id: string; inspection_number: string; status: string }>;
  }>({
    queryKey: ['batch-trace', selectedBatchId],
    queryFn: () => apiFetch(`/production/batches/${selectedBatchId}/traceability`),
    enabled: !!selectedBatchId,
  });

  const woAction = async (id: string, action: 'reserve' | 'release' | 'complete') => {
    setFeedback(null);
    try {
      await apiFetch(`/production/work-orders/${id}/${action}`, { method: 'POST', body: JSON.stringify({}) });
      setFeedback({ type: 'ok', msg: `Work order ${action} succeeded.` });
      qc.invalidateQueries({ queryKey: ['work-orders'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
      qc.invalidateQueries({ queryKey: ['balances'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : `Failed to ${action} work order` });
    }
  };

  const createWorkOrder = async () => {
    setFeedback(null);
    const bom = boms[0];
    const wh = whData?.warehouses[0];
    if (!bom || !wh) return;
    try {
      await apiFetch('/production/work-orders', {
        method: 'POST',
        body: JSON.stringify({
          warehouseId: wh.id,
          finishedItemId: bom.finished_item_id,
          bomVersionId: bom.active_version_id,
          plannedQuantity: Number(newWoQty),
          priority: 'high',
        }),
      });
      setFeedback({ type: 'ok', msg: 'New Work Order scheduled.' });
      qc.invalidateQueries({ queryKey: ['work-orders'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Failed to create work order' });
    }
  };

  return (
    <AppShell
      title="Production Planning, BOMs & Python MRP"
      subtitle="Atomic material reservations, work order workflow engine, FastAPI MRP shortage simulation, and batch traceability."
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

      {/* Work Orders + Create */}
      <FadeInCard className="p-5 mb-6 overflow-x-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Factory className="w-4 h-4 text-emerald-500" /> Production Work Orders
          </h2>
          {canScheduleOrRelease && (
            <div className="flex items-center gap-2 text-xs">
              <input
                type="number"
                min={1}
                value={newWoQty}
                onChange={(e) => setNewWoQty(Number(e.target.value))}
                className="w-20 px-2.5 py-1.5 rounded-lg bg-ivory-50 dark:bg-charcoal-950 border border-charcoal-700"
              />
              <button
                onClick={createWorkOrder}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Schedule WO
              </button>
            </div>
          )}
        </div>

        <table className="w-full text-xs text-left">
          <thead className="border-b border-ivory-300 dark:border-charcoal-800 opacity-70">
            <tr>
              <th className="py-2 pr-3">WO #</th>
              <th className="py-2 pr-3">Finished Good</th>
              <th className="py-2 pr-3">Planned / Produced</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 text-right">Workflow Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ivory-200 dark:divide-charcoal-800">
            {workOrders.map((wo) => (
              <tr key={wo.id}>
                <td className="py-3 pr-3 font-mono font-bold text-emerald-500">{wo.wo_number}</td>
                <td className="py-3 pr-3">
                  <span className="font-mono text-xs opacity-75">{wo.finished_sku}</span> — {wo.finished_item_name}
                </td>
                <td className="py-3 pr-3">
                  {wo.planned_quantity} / {wo.produced_quantity}
                </td>
                <td className="py-3 pr-3">
                  <StatusBadge status={wo.status} />
                </td>
                <td className="py-3 text-right space-x-1.5">
                  {wo.status === 'planned' && (
                    <button
                      onClick={() => woAction(wo.id, 'reserve')}
                      className="px-2.5 py-1 rounded-lg bg-teal-600 text-white hover:bg-teal-500"
                    >
                      Reserve Materials
                    </button>
                  )}
                  {canScheduleOrRelease && wo.status === 'materials_reserved' && (
                    <button
                      onClick={() => woAction(wo.id, 'release')}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 text-white hover:bg-amber-500"
                    >
                      Release WO
                    </button>
                  )}
                  {wo.status === 'released' && (
                    <button
                      onClick={() => woAction(wo.id, 'complete')}
                      className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 inline-flex items-center gap-1"
                    >
                      <Play className="w-3 h-3" /> Complete & Output Batch
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </FadeInCard>

      {/* Python MRP + Demand Forecast */}
      <div className="grid lg:grid-cols-12 gap-6 mb-6">
        <FadeInCard className="lg:col-span-7 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Cpu className="w-4 h-4 text-teal-500" /> Python FastAPI MRP & Shortage Simulator
              </h2>
              <p className="text-xs opacity-70">Explains BOM gross requirements, scrap %, and reorder triggers</p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span>Target Qty:</span>
              <input
                type="number"
                min={1}
                value={mrpTargetQty}
                onChange={(e) => setMrpTargetQty(Number(e.target.value))}
                className="w-20 px-2 py-1 rounded-lg bg-ivory-50 dark:bg-charcoal-950 border border-charcoal-700"
              />
              <button onClick={() => runMrp()} className="px-3 py-1 rounded-lg bg-teal-600 text-white font-semibold">
                Run MRP
              </button>
            </div>
          </div>

          {mrpPlan && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-charcoal-950/50 border border-charcoal-800">
                  <div className="opacity-70">Feasible Now</div>
                  <div className={`font-bold text-sm ${mrpPlan.feasible_without_procurement ? 'text-emerald-400' : 'text-amber-400'}`}>
                    {mrpPlan.feasible_without_procurement ? 'YES' : 'SHORTAGE'}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-charcoal-950/50 border border-charcoal-800">
                  <div className="opacity-70">Prod Days</div>
                  <div className="font-bold text-sm">{mrpPlan.required_production_days}d</div>
                </div>
                <div className="p-3 rounded-xl bg-charcoal-950/50 border border-charcoal-800">
                  <div className="opacity-70">Capacity Util</div>
                  <div className="font-bold text-sm text-teal-400">{mrpPlan.capacity_utilization_pct}%</div>
                </div>
              </div>
              {mrpPlan.shortages.map((s) => (
                <div key={s.sku} className="p-3 rounded-xl border border-charcoal-800 bg-charcoal-950/40">
                  <div className="flex justify-between font-semibold">
                    <span className="font-mono text-emerald-400">{s.sku} — {s.name}</span>
                    {s.net_shortage > 0 ? (
                      <span className="text-rose-400 inline-flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5" /> Shortage: {s.net_shortage}
                      </span>
                    ) : (
                      <span className="text-emerald-400">Covered</span>
                    )}
                  </div>
                  <p className="opacity-75 mt-1">{s.explanation}</p>
                </div>
              ))}
            </div>
          )}
        </FadeInCard>

        <FadeInCard className="lg:col-span-5 p-5">
          <h2 className="text-sm font-semibold mb-1">Demand Forecast Baseline (OLS Trend)</h2>
          <p className="text-xs opacity-70 mb-3">4-month demand projection with +/- 10% safety band</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={forecast?.forecasted_months || []}>
                <XAxis dataKey="month_offset" tick={{ fontSize: 11, fill: '#9CA3AF' }} />
                <YAxis tick={{ fontSize: 11, fill: '#9CA3AF' }} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#13161A', border: '1px solid #272C35', borderRadius: '12px' }}
                />
                <Area type="monotone" dataKey="predicted_demand" stroke="#10B981" fill="#10B981" fillOpacity={0.25} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </FadeInCard>
      </div>

      {/* BOMs & Batch Traceability */}
      <div className="grid lg:grid-cols-12 gap-6">
        <FadeInCard className="lg:col-span-6 p-5">
          <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
            <Layers className="w-4 h-4 text-amber-500" /> Active Bills of Materials (BOM)
          </h2>
          <div className="space-y-3 text-xs">
            {boms.map((b) => (
              <div key={b.id} className="p-3 rounded-xl border border-charcoal-800 bg-charcoal-950/40">
                <div className="font-semibold">
                  <span className="font-mono text-emerald-400">{b.code}</span> (v{b.version_number}) — {b.finished_item_name}
                </div>
                <ul className="mt-2 space-y-1 opacity-80">
                  {b.lines.map((l) => (
                    <li key={l.id}>
                      • {l.component_sku}: {l.quantity_required} {l.unit_code} (Scrap: {l.scrap_factor_pct}%)
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </FadeInCard>

        <FadeInCard className="lg:col-span-6 p-5">
          <h2 className="text-sm font-semibold mb-3">Production Batches & Traceability Timeline</h2>
          <div className="space-y-2 text-xs mb-4">
            {batches.map((b) => (
              <div
                key={b.id}
                className="p-2.5 rounded-xl border border-charcoal-800 flex items-center justify-between"
              >
                <div>
                  <span className="font-mono font-semibold text-teal-400">{b.batch_number}</span> ({b.sku} × {b.quantity_produced})
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={b.quality_status} />
                  <button
                    onClick={() => setSelectedBatchId(b.id)}
                    className="px-2.5 py-1 rounded-lg border border-charcoal-700 hover:border-emerald-500 text-[11px]"
                  >
                    Trace
                  </button>
                </div>
              </div>
            ))}
          </div>
          {traceData && (
            <div className="p-3 rounded-xl bg-charcoal-950 border border-emerald-500/30 text-xs space-y-1.5">
              <div className="font-semibold text-emerald-400">
                Traceability: {traceData.batch.batch_number} ({traceData.batch.quality_status})
              </div>
              {traceData.ledgerEvents.map((ev) => (
                <div key={ev.id} className="opacity-80">
                  → [{ev.movement_type}] {ev.sku}: {ev.quantity_delta} ({ev.reason})
                </div>
              ))}
            </div>
          )}
        </FadeInCard>
      </div>
    </AppShell>
  );
}
