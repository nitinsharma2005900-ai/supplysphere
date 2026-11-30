'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, RefreshCw, Zap } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError } from '@/lib/api';

const INCIDENT_TYPES = [
  { value: 'stock_mismatch', label: 'Stock Mismatch (Ledger Variance)' },
  { value: 'failed_work_order', label: 'Failed Work Order (Spindle Fault)' },
  { value: 'incorrect_bom', label: 'Incorrect BOM Revision' },
  { value: 'supplier_delay', label: 'Supplier Shipment Delay' },
  { value: 'duplicate_receipt', label: 'Duplicate Goods Receipt Replay' },
  { value: 'production_queue_backlog', label: 'Production Queue Backlog / Dead-Letter' },
];

export default function IncidentsPage() {
  const qc = useQueryClient();
  const [selectedType, setSelectedType] = useState('stock_mismatch');
  const [recoveryMap, setRecoveryMap] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');

  const { data: incidents = [] } = useQuery<
    Array<{
      id: string;
      incident_code: string;
      incident_type: string;
      severity: string;
      title: string;
      description: string;
      root_cause?: string;
      recovery_action?: string;
      status: string;
    }>
  >({ queryKey: ['incidents'], queryFn: () => apiFetch('/incidents') });

  const { data: jobs = [] } = useQuery<
    Array<{ id: string; job_type: string; status: string; attempts: number; max_attempts: number; last_error?: string }>
  >({ queryKey: ['bg-jobs'], queryFn: () => apiFetch('/incidents/jobs') });

  const simulate = async () => {
    setFeedback('');
    try {
      const res = await apiFetch<{ incident_code: string }>('/incidents/simulate', {
        method: 'POST',
        body: JSON.stringify({ incidentType: selectedType }),
      });
      setFeedback(`Simulated incident ${res.incident_code}`);
      qc.invalidateQueries({ queryKey: ['incidents'] });
      qc.invalidateQueries({ queryKey: ['bg-jobs'] });
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Simulation failed');
    }
  };

  const recover = async (id: string) => {
    setFeedback('');
    try {
      await apiFetch(`/incidents/${id}/recover`, {
        method: 'POST',
        body: JSON.stringify({
          recoveryAction: recoveryMap[id] || 'Executed ledger reconciliation & verified batch integrity',
        }),
      });
      setFeedback('Incident marked resolved with documented recovery action.');
      qc.invalidateQueries({ queryKey: ['incidents'] });
    } catch (err) {
      setFeedback(err instanceof ApiError ? err.message : 'Recovery failed');
    }
  };

  const retryJob = async (id: string) => {
    await apiFetch(`/incidents/jobs/${id}/retry`, { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['bg-jobs'] });
  };

  return (
    <AppShell
      title="Incident Simulation & Controlled Recovery"
      subtitle="Assessment 15: Reproduce manufacturing failures, inspect root cause, recover dead-letter jobs, and log remediation."
    >
      {feedback && (
        <div className="mb-4 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-400">
          {feedback}
        </div>
      )}

      <FadeInCard className="p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500" /> Trigger Controlled Incident Simulation
            </h2>
            <p className="text-xs opacity-70">Safely injects a reproducible operational failure for investigation</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="px-3 py-2 rounded-xl bg-ivory-50 dark:bg-charcoal-950 border border-charcoal-700"
            >
              {INCIDENT_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
            <button onClick={simulate} className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-semibold">
              Simulate Incident
            </button>
          </div>
        </div>
      </FadeInCard>

      <div className="grid lg:grid-cols-12 gap-6">
        <FadeInCard className="lg:col-span-7 p-5">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-500" /> Active & Historical Incidents
          </h2>
          <div className="space-y-3 text-xs">
            {incidents.map((inc) => (
              <div key={inc.id} className="p-4 rounded-xl border border-charcoal-800 bg-charcoal-950/40 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-amber-400">{inc.incident_code}</span>
                  <StatusBadge status={inc.status} />
                </div>
                <div className="font-semibold text-sm">{inc.title}</div>
                <p className="opacity-75">{inc.description}</p>
                {inc.root_cause && (
                  <div className="text-[11px] text-teal-400">Root Cause: {inc.root_cause}</div>
                )}
                {inc.recovery_action && (
                  <div className="text-[11px] text-emerald-400">Recovery: {inc.recovery_action}</div>
                )}
                {inc.status !== 'resolved' && (
                  <div className="pt-2 flex gap-2">
                    <input
                      type="text"
                      placeholder="Document recovery action..."
                      value={recoveryMap[inc.id] || ''}
                      onChange={(e) => setRecoveryMap({ ...recoveryMap, [inc.id]: e.target.value })}
                      className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-charcoal-900 border border-charcoal-700"
                    />
                    <button
                      onClick={() => recover(inc.id)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Resolve
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </FadeInCard>

        <FadeInCard className="lg:col-span-5 p-5">
          <h2 className="text-sm font-semibold mb-4">Background Jobs & Dead-Letter Queue</h2>
          <div className="space-y-2.5 text-xs">
            {jobs.length === 0 ? (
              <p className="opacity-70">No background jobs queued yet.</p>
            ) : (
              jobs.map((j) => (
                <div key={j.id} className="p-3 rounded-xl border border-charcoal-800 flex items-center justify-between">
                  <div>
                    <div className="font-mono font-semibold text-teal-400">{j.job_type}</div>
                    <div className="opacity-70">
                      Attempts: {j.attempts}/{j.max_attempts} {j.last_error ? `• ${j.last_error}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={j.status} />
                    {['failed', 'dead_letter'].includes(j.status) && (
                      <button
                        onClick={() => retryJob(j.id)}
                        className="p-1.5 rounded-lg bg-emerald-600 text-white"
                        title="Controlled Retry"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </FadeInCard>
      </div>
    </AppShell>
  );
}
