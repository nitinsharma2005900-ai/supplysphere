'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ClipboardCheck, ShieldAlert, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FadeInCard, StatusBadge } from '@/components/MotionPrimitives';
import { apiFetch, ApiError } from '@/lib/api';

export default function QualityPage() {
  const qc = useQueryClient();
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [defectsMap, setDefectsMap] = useState<Record<string, number>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});

  const { data: inspections = [] } = useQuery<
    Array<{
      id: string;
      inspection_number: string;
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

  return (
    <AppShell
      title="Quality Assurance & Batch Release"
      subtitle="Evaluate production batches against QA checklists, place quality holds, and authorize finished goods release."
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
        <FadeInCard className="lg:col-span-8 p-5">
          <h2 className="text-sm font-semibold mb-4 flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-emerald-500" /> Batch Inspection Queue
          </h2>
          <div className="space-y-3">
            {inspections.map((qa) => (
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
                  <StatusBadge status={qa.status} />
                </div>

                {qa.defect_notes && <p className="opacity-75">Notes: {qa.defect_notes}</p>}

                {qa.status === 'pending' && (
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

                {['passed', 'held'].includes(qa.status) && (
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
    </AppShell>
  );
}
