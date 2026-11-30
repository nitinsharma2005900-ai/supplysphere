'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Boxes, ClipboardCheck, DollarSign, Factory, TrendingUp } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AnimatedCounter, FadeInCard, SkeletonCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, pythonFetch } from '@/lib/api';

export default function DashboardPage() {
  const { data: kpis, isLoading: loadingKpis } = useQuery<{
    procurement: { total_pos: number; open_pos: number; total_spend: number };
    production: { total_wos: number; active_wos: number; completed_wos: number };
    inventory: { total_sku: number; total_units: number; inventory_value: number };
    quality: { pending_qa: number; held_batches: number; released_batches: number };
    dispatch: { total_dispatches: number };
    lowStockAlerts: Array<{
      id: string;
      sku: string;
      name: string;
      available_qty: number;
      reorder_point: number;
      unit_code: string;
    }>;
  }>({
    queryKey: ['dashboard-kpis'],
    queryFn: () => apiFetch('/dashboard/kpis'),
  });

  const { data: analytics } = useQuery<{
    supplier_performance: Array<{ name: string; composite_score: number; on_time_rate: number; tier: string }>;
    inventory_aging: { buckets_usd: Record<string, number> };
    production_yield: { first_pass_yield_pct: number; schedule_adherence_pct: number };
    order_fulfillment: { on_time_fulfillment_pct: number };
    downtime: { total_downtime_minutes: number; by_line: Array<{ line_name: string; minutes: number }> };
  }>({
    queryKey: ['python-analytics-overview'],
    queryFn: () => pythonFetch('/api/v1/analytics/overview'),
  });

  const { data: auditLogs = [] } = useQuery<
    Array<{ id: string; action: string; entity_type: string; actor_name: string; actor_role: string; created_at: string }>
  >({
    queryKey: ['audit-logs'],
    queryFn: () => apiFetch('/dashboard/audit-logs?limit=8'),
  });

  const agingData = analytics
    ? [
        { name: '0-30d', value: analytics.inventory_aging.buckets_usd['0_30_days'] },
        { name: '31-60d', value: analytics.inventory_aging.buckets_usd['31_60_days'] },
        { name: '61-90d', value: analytics.inventory_aging.buckets_usd['61_90_days'] },
        { name: '90d+', value: analytics.inventory_aging.buckets_usd['90_plus_days'] },
      ]
    : [];

  const AGING_COLORS = ['#10B981', '#14B8A6', '#F59E0B', '#EF4444'];

  return (
    <AppShell
      title="Executive Operations Command"
      subtitle="Organization-wide supply chain KPIs, Python analytics telemetry, low-stock alerts, and audit trail."
    >
      {loadingKpis ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
          <SkeletonCard />
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <FadeInCard className="p-5">
            <div className="flex items-center justify-between text-xs text-charcoal-700/70 dark:text-ivory-300/70">
              <span>Procurement Spend</span>
              <DollarSign className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold mt-2">
              <AnimatedCounter value={kpis?.procurement.total_spend || 0} prefix="$" />
            </div>
            <div className="text-xs text-emerald-500 mt-1">
              {kpis?.procurement.open_pos} open / {kpis?.procurement.total_pos} total POs
            </div>
          </FadeInCard>

          <FadeInCard className="p-5" delay={0.05}>
            <div className="flex items-center justify-between text-xs text-charcoal-700/70 dark:text-ivory-300/70">
              <span>Inventory Valuation</span>
              <Boxes className="w-4 h-4 text-teal-500" />
            </div>
            <div className="text-2xl font-bold mt-2">
              <AnimatedCounter value={kpis?.inventory.inventory_value || 0} prefix="$" />
            </div>
            <div className="text-xs text-teal-500 mt-1">
              {kpis?.inventory.total_sku} SKUs • {kpis?.inventory.total_units.toLocaleString()} units
            </div>
          </FadeInCard>

          <FadeInCard className="p-5" delay={0.1}>
            <div className="flex items-center justify-between text-xs text-charcoal-700/70 dark:text-ivory-300/70">
              <span>First-Pass Yield</span>
              <Factory className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold mt-2">
              <AnimatedCounter
                value={analytics?.production_yield.first_pass_yield_pct || 98.9}
                suffix="%"
                decimals={1}
              />
            </div>
            <div className="text-xs text-amber-500 mt-1">
              {kpis?.production.active_wos} active • {kpis?.production.completed_wos} completed WOs
            </div>
          </FadeInCard>

          <FadeInCard className="p-5" delay={0.15}>
            <div className="flex items-center justify-between text-xs text-charcoal-700/70 dark:text-ivory-300/70">
              <span>Quality & Fulfillment</span>
              <ClipboardCheck className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl font-bold mt-2">
              <AnimatedCounter
                value={analytics?.order_fulfillment.on_time_fulfillment_pct || 92.8}
                suffix="%"
                decimals={1}
              />
            </div>
            <div className="text-xs text-ivory-300/70 mt-1">
              {kpis?.quality.pending_qa} pending QA • {kpis?.quality.held_batches} held batches
            </div>
          </FadeInCard>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid lg:grid-cols-12 gap-5 mb-6">
        <FadeInCard className="lg:col-span-7 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold">Supplier Composite Scorecards (FastAPI)</h2>
              <p className="text-xs opacity-70">Weighted 65% On-Time Delivery + 35% Quality</p>
            </div>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.supplier_performance || []}>
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#9CA3AF' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#9CA3AF' }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#13161A',
                    border: '1px solid #272C35',
                    borderRadius: '12px',
                    color: '#FAF8F3',
                  }}
                />
                <Bar dataKey="composite_score" name="Composite Score" fill="#10B981" radius={[8, 8, 0, 0]} />
                <Bar dataKey="on_time_rate" name="On-Time %" fill="#14B8A6" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </FadeInCard>

        <FadeInCard className="lg:col-span-5 p-5">
          <h2 className="text-sm font-semibold mb-1">Inventory Aging Value (USD)</h2>
          <p className="text-xs opacity-70 mb-3">Stock age distribution across buckets</p>
          <div className="h-60 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={agingData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={84} paddingAngle={3}>
                  {agingData.map((_, i) => (
                    <Cell key={i} fill={AGING_COLORS[i % AGING_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#13161A',
                    border: '1px solid #272C35',
                    borderRadius: '12px',
                    color: '#FAF8F3',
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </FadeInCard>
      </div>

      {/* Low Stock Alerts & Audit Feed */}
      <div className="grid lg:grid-cols-12 gap-5">
        <FadeInCard className="lg:col-span-6 p-5">
          <div className="flex items-center gap-2 mb-4">
            <AlertTriangle className="w-4 h-4 text-amber-500" />
            <h2 className="text-sm font-semibold">Reorder Point & Low-Stock Alerts</h2>
          </div>
          <div className="space-y-2.5">
            {(kpis?.lowStockAlerts || []).length === 0 ? (
              <p className="text-xs opacity-70">All SKUs are currently above reorder points.</p>
            ) : (
              kpis?.lowStockAlerts.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-semibold">
                      <span className="font-mono text-amber-400">{item.sku}</span> — {item.name}
                    </div>
                    <div className="opacity-75 mt-0.5">
                      Reorder point: {item.reorder_point} {item.unit_code}
                    </div>
                  </div>
                  <div className="text-right font-bold text-amber-400">
                    {item.available_qty} {item.unit_code}
                  </div>
                </div>
              ))
            )}
          </div>
        </FadeInCard>

        <FadeInCard className="lg:col-span-6 p-5">
          <h2 className="text-sm font-semibold mb-4">Recent Audit Trail</h2>
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="p-2.5 rounded-xl border border-ivory-300/60 dark:border-charcoal-800 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-semibold font-mono text-emerald-500">{log.action}</div>
                  <div className="opacity-70">
                    {log.actor_name || 'System'} ({log.actor_role || 'system'}) • {log.entity_type}
                  </div>
                </div>
                <StatusBadge status="completed" />
              </div>
            ))}
          </div>
        </FadeInCard>
      </div>
    </AppShell>
  );
}
