'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCheck, Eye, Lock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { AnimatedCounter, FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export default function QualityPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [defectsMap, setDefectsMap] = useState<Record<string, number>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState('all');
  const [traceBatchId, setTraceBatchId] = useState<string | null>(null);

  const canInspectOrRelease = user?.role === 'quality_inspector' || user?.role === 'executive';

  const { data: inspections = [] } = useQuery<
    Array<{
      id: string;
      inspection_number: string;
      batch_id: string;
      batch_number: string;
      batch_quality_status: string;
      sku: string;
      item_name: string;
      quantity_produced: number;
      status: string;
      sample_size: number;
      defects_found: number;
      defect_notes?: string;
    }>
  >({ queryKey: ['inspections'], queryFn: () => apiFetch('/quality/inspections') });

  const { data: checklists = [] } = useQuery<Array<{ id: string; name: string; criteria_json: string[] }>>({
    queryKey: ['checklists'],
    queryFn: () => apiFetch('/quality/checklists'),
  });

  const { data: traceData } = useQuery<{
    batch: { batch_number: string; quality_status: string };
    ledgerEvents: Array<{ id: string; movement_type: string; sku: string; quantity_delta: number; reason: string }>;
  }>({
    queryKey: ['qa-batch-trace', traceBatchId],
    queryFn: () => apiFetch(`/production/batches/${traceBatchId}/traceability`),
    enabled: !!traceBatchId,
  });

  const recordInspection = async (id: string, result: 'passed' | 'held' | 'failed') => {
    setFeedback(null);
    try {
      await apiFetch(`/quality/inspections/${id}/record`, {
        method: 'POST',
        body: JSON.stringify({
          result,
          sampleSize: 10,
          defectsFound: defectsMap[id] ?? (result === 'passed' ? 0 : 2),
          defectNotes: notesMap[id] || `Inspection recorded as ${result}`,
        }),
      });
      setFeedback({ type: 'ok', msg: `Inspection recorded as ${result.toUpperCase()}.` });
      qc.invalidateQueries({ queryKey: ['inspections'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Action failed' });
    }
  };

  const releaseBatch = async (id: string) => {
    setFeedback(null);
    try {
      await apiFetch(`/quality/inspections/${id}/release`, { method: 'POST' });
      setFeedback({ type: 'ok', msg: 'Batch authorized for finished goods dispatch.' });
      qc.invalidateQueries({ queryKey: ['inspections'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
    } catch (err) {
      setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Release failed' });
    }
  };

  const pendingCount = inspections.filter((i) => i.status === 'pending').length;
  const heldCount = inspections.filter((i) => i.status === 'held' || i.status === 'failed').length;
  const totalDefects = inspections.reduce((s, i) => s + Number(i.defects_found || 0), 0);
  const completedCount = inspections.filter((i) => i.status !== 'pending').length;
  const passedOrReleased = inspections.filter((i) => ['passed', 'released'].includes(i.status)).length;
  const passRate = completedCount > 0 ? Math.round((passedOrReleased / completedCount) * 100) : 100;

  const filtered =
    statusFilter === 'all' ? inspections : inspections.filter((i) => i.status === statusFilter);

  return (
    <AppShell
      title="Quality Assurance & Batch Release"
      subtitle="Evaluate production batches against QA checklists, track defect analytics, place holds, and authorize release."
    >
      {!canInspectOrRelease && (
        <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-400 flex items-center gap-2">
          <Lock className="w-4 h-4 shrink-0" />
          <span>Read-only QA view: Only Quality Inspectors or Executives can record inspection results or release batches.</span>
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

      {/* QA KPI Cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <FadeInCard className="p-4">
          <div className="text-xs opacity-70">QA Pass Rate</div>
          <div className="text-2xl font-bold mt-1 text-emerald-500">
            <AnimatedCounter value={passRate} suffix="%" />
          </div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.05}>
          <div className="text-xs opacity-70">Pending Queue</div>
          <div className="text-2xl font-bold mt-1 text-amber-500">
            <AnimatedCounter value={pendingCount} />
          </div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.1}>
          <div className="text-xs opacity-70">Active Quality Holds</div>
          <div className="text-2xl font-bold mt-1 text-rose-500">
            <AnimatedCounter value={heldCount} />
          </div>
        </FadeInCard>
        <FadeInCard className="p-4" delay={0.15}>
          <div className="text-xs opacity-70">Total Defects Logged</div>
          <div className="text-2xl font-bold mt-1">
            <AnimatedCounter value={totalDefects} />
          </div>
        </FadeInCard>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <FadeInCard className="lg:col-span-8 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-emerald-500" /> Batch Inspection Queue
            </h2>
            <div className="flex gap-1.5 text-[11px]">
              {(['all', 'pending', 'passed', 'held', 'released'] as const).map((st) => (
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

          <div className="space-y-3">
            {filtered.map((qa) => (
              <div
                key={qa.id}
                className="p-4 rounded-xl border border-ivory-300 dark:border-charcoal-800 bg-ivory-50 dark:bg-charcoal-950/60 space-y-2.5 text-xs"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <span className="font-mono font-bold text-emerald-500">{qa.inspection_number}</span>
                    <span className="ml-2 font-mono text-teal-400">{qa.batch_number}</span>
                    <span className="ml-2 opacity-75">
                      ({qa.sku} • {qa.quantity_produced} units)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setTraceBatchId(qa.batch_id)}
                      className="px-2 py-0.5 rounded-md border border-charcoal-700 hover:border-emerald-500 text-[11px] inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" /> Trace
                    </button>
                    <StatusBadge status={qa.status} />
                  </div>
                </div>

                {qa.defect_notes && <p className="opacity-75">Notes: {qa.defect_notes}</p>}

                {canInspectOrRelease && qa.status === 'pending' && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="number"
                      min={0}
                      placeholder="Defects"
                      value={defectsMap[qa.id] ?? 0}
                      onChange={(e) => setDefectsMap({ ...defectsMap, [qa.id]: Number(e.target.value) })}
                      className="w-20 px-2.5 py-1.5 rounded-lg bg-white dark:bg-charcoal-900 border border-charcoal-700"
                    />
                    <input
                      type="text"
                      placeholder="Inspection notes..."
                      value={notesMap[qa.id] || ''}
                      onChange={(e) => setNotesMap({ ...notesMap, [qa.id]: e.target.value })}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-charcoal-900 border border-charcoal-700"
                    />
                    <button
                      onClick={() => recordInspection(qa.id, 'passed')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Pass
                    </button>
                    <button
                      onClick={() => recordInspection(qa.id, 'held')}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <ShieldAlert className="w-3.5 h-3.5" /> Hold
                    </button>
                  </div>
                )}

                {canInspectOrRelease && ['passed', 'held'].includes(qa.status) && (
                  <div className="pt-1">
                    <button
                      onClick={() => releaseBatch(qa.id)}
                      className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" /> Authorize Release for Dispatch
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </FadeInCard>

        <FadeInCard className="lg:col-span-4 p-5">
          <h2 className="text-sm font-semibold mb-3">Standard QA Checklists</h2>
          <div className="space-y-3 text-xs">
            {checklists.map((c) => (
              <div key={c.id} className="p-3 rounded-xl border border-charcoal-800 bg-charcoal-950/40">
                <div className="font-semibold text-emerald-400">{c.name}</div>
                <ul className="mt-2 space-y-1 opacity-80">
                  {c.criteria_json.map((cr, idx) => (
                    <li key={idx}>✓ {cr}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </FadeInCard>
      </div>

      {/* Batch Traceability Modal */}
      {traceBatchId && traceData && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-2xl border border-charcoal-700 bg-white dark:bg-charcoal-900 p-6 space-y-3 text-xs shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold font-mono text-emerald-500">
                Batch Traceability: {traceData.batch.batch_number}
              </h3>
              <button onClick={() => setTraceBatchId(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {traceData.ledgerEvents.map((ev) => (
                <div key={ev.id} className="p-2 rounded-lg bg-charcoal-950/40 border border-charcoal-800">
                  <span className="font-mono text-teal-400">[{ev.movement_type}]</span> {ev.sku}: {ev.quantity_delta} —{' '}
                  {ev.reason}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
