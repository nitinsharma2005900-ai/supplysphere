'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { HelpCircle, ShieldCheck, User } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { FadeInCard } from '@/components/MotionPrimitives';
import { ROLE_LABELS, useAuth } from '@/lib/auth-context';
import { getApiBase } from '@/lib/api';

export default function SettingsPage() {
  const { user } = useAuth();
  const healthUrl = getApiBase().replace('/api/v1', '/health');

  const { data: apiHealth } = useQuery({
    queryKey: ['api-health'],
    queryFn: async () => {
      const r = await fetch(healthUrl);
      return r.json();
    },
  });

  return (
    <AppShell
      title="User Profile, RBAC & Help Center"
      subtitle="Inspect your authorized role, approval limit, API health, and platform documentation."
    >
      <div className="grid lg:grid-cols-12 gap-6">
        <FadeInCard className="lg:col-span-6 p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <User className="w-4 h-4 text-emerald-500" /> Authenticated Profile
          </h2>
          <div className="p-3 rounded-xl bg-charcoal-950/40 border border-charcoal-800 space-y-1.5">
            <div>Name: <strong>{user?.fullName}</strong></div>
            <div>Email: <strong className="font-mono">{user?.email}</strong></div>
            <div>Role: <strong className="text-emerald-400">{user ? ROLE_LABELS[user.role] : ''}</strong></div>
            <div>Financial Approval Limit: <strong className="text-amber-400">${user?.approvalLimit.toLocaleString()}</strong></div>
          </div>
        </FadeInCard>

        <FadeInCard className="lg:col-span-6 p-5 space-y-3 text-xs">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-teal-500" /> Service Health & API Docs
          </h2>
          <div className="p-3 rounded-xl bg-charcoal-950/40 border border-charcoal-800 space-y-2">
            <div>Express API: <strong className="text-emerald-400">{apiHealth?.status || 'checking...'}</strong></div>
            <div>
              Swagger / OpenAPI:{' '}
              <a
                href={getApiBase().replace('/api/v1', '/api/docs')}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-400 underline"
              >
                Open Interactive Swagger UI
              </a>
            </div>
          </div>
        </FadeInCard>

        <FadeInCard className="lg:col-span-12 p-5 text-xs space-y-2">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-amber-500" /> SupplySphere Quick Help Center
          </h2>
          <p className="opacity-80">
            <strong>1. End-to-End Flow:</strong> Create & approve a PO in Procurement → Accept in Supplier Portal → Post Idempotent Receipt in Warehouse → Reserve, Release & Complete Work Order in MRP & Production → Inspect & Release Batch in Quality Assurance → Dispatch in Dispatch & Shipping → Verify & Pay Invoice in Finance.
          </p>
          <p className="opacity-80">
            <strong>2. Concurrency & Safety:</strong> All stock reservations use PostgreSQL row-level locks (`FOR UPDATE`) and `CHECK` constraints to prevent negative stock and over-allocation. Quality-held batches are blocked from dispatch server-side.
          </p>
        </FadeInCard>
      </div>
    </AppShell>
  );
}
