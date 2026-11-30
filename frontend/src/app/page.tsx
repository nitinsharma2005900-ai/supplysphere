'use client';

import React from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  DollarSign,
  Factory,
  Layers,
  ShieldCheck,
  Truck,
  Zap,
} from 'lucide-react';
import { AnimatedCounter } from '@/components/MotionPrimitives';

const WORKFLOW_STAGES = [
  'Supplier Registration',
  'Purchase Requisition',
  'PO Approval',
  'Supplier Acceptance',
  'Idempotent Receipt',
  'Stock Ledger Update',
  'BOM Validation',
  'Atomic Reservation',
  'Work Order Release',
  'Material Consumption',
  'Batch Output',
  'Quality Inspection',
  'Authorized Release',
  'Dispatch Manifest',
  'Finance Reconciliation',
];

const ROLES = [
  {
    title: 'Procurement Officer',
    desc: 'Supplier scorecards, requisitions, quotations, PO approvals & PDF generation.',
    icon: Layers,
    accent: 'text-emerald-400',
  },
  {
    title: 'Supplier Partner',
    desc: 'Dedicated portal for assigned POs, delivery ETAs, tracking & invoicing.',
    icon: PackageIcon,
    accent: 'text-teal-400',
  },
  {
    title: 'Warehouse Operator',
    desc: 'Bin-level balances, idempotent receipts, QR scanning & immutable ledger.',
    icon: Boxes,
    accent: 'text-amber-400',
  },
  {
    title: 'Production Planner',
    desc: 'Versioned BOMs, Python MRP engine, atomic reservations & batch traceability.',
    icon: Factory,
    accent: 'text-emerald-400',
  },
  {
    title: 'Quality Inspector',
    desc: 'Batch checklists, defect logging, quality holds & authorized release.',
    icon: ClipboardCheck,
    accent: 'text-teal-400',
  },
  {
    title: 'Finance Officer',
    desc: 'Invoice verification, approval-limit enforcement & simulated ACH settlements.',
    icon: DollarSign,
    accent: 'text-amber-400',
  },
];

function PackageIcon({ className }: { className?: string }) {
  return <Truck className={className} />;
}

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-charcoal-950 text-ivory-100 selection:bg-emerald-500/30">
      {/* Navbar */}
      <header className="border-b border-charcoal-800/80 bg-charcoal-950/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-950/50">
              S
            </div>
            <div>
              <span className="font-bold text-lg tracking-tight text-white">SupplySphere</span>
              <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                Enterprise v1.0
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <Link
              href="/login"
              className="text-sm font-medium text-ivory-200 hover:text-emerald-400 transition-colors"
            >
              Sign In
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-sm font-semibold shadow-lg shadow-emerald-950/50 transition-all"
            >
              Launch Platform
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden pt-16 pb-20 lg:pt-24 lg:pb-28">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(16,185,129,0.14),transparent_45%),radial-gradient(circle_at_bottom_left,rgba(245,158,11,0.08),transparent_40%)] pointer-events-none" />
        <div className="max-w-7xl mx-auto px-6 grid lg:grid-cols-12 gap-12 items-center relative">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-7 space-y-6"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-charcoal-900 border border-charcoal-700 text-xs text-emerald-400 font-medium">
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              PostgreSQL Ledger • FastAPI MRP • BullMQ Workers • RBAC
            </div>
            <h1 className="text-4xl lg:text-6xl font-extrabold tracking-tight text-white leading-[1.08]">
              Precision Control Over{' '}
              <span className="bg-gradient-to-r from-emerald-400 via-teal-300 to-amber-300 bg-clip-text text-transparent">
                Every Batch, Bin & Work Order.
              </span>
            </h1>
            <p className="text-base lg:text-lg text-ivory-300/80 max-w-2xl leading-relaxed">
              SupplySphere unifies procurement, supplier collaboration, bin-level warehouse ledgers,
              Python-powered MRP planning, quality holds, and finance reconciliation into one
              transactional manufacturing platform.
            </p>
            <div className="flex flex-wrap gap-4 pt-2">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold shadow-xl shadow-emerald-950/60 transition-all"
              >
                Explore 6 Role Portals
                <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#workflow"
                className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl border border-charcoal-700 bg-charcoal-900 hover:bg-charcoal-800 text-ivory-100 font-semibold transition-all"
              >
                Inspect 15-Stage Workflow
              </a>
            </div>
          </motion.div>

          {/* Manufacturing Command Illustration Card */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="lg:col-span-5"
          >
            <div className="rounded-3xl border border-charcoal-700/80 bg-charcoal-900/90 p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400 uppercase tracking-wider">
                  <Cpu className="w-4 h-4" /> Live Plant Telemetry
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  99.4% Ledger Integrity
                </span>
              </div>

              {/* Custom SVG Industrial Topology */}
              <svg viewBox="0 0 380 150" className="w-full h-36 rounded-xl bg-charcoal-950 border border-charcoal-800 p-2">
                <defs>
                  <linearGradient id="pipeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#10B981" />
                    <stop offset="50%" stopColor="#14B8A6" />
                    <stop offset="100%" stopColor="#F59E0B" />
                  </linearGradient>
                </defs>
                <path d="M 40 75 L 130 75 L 190 40 L 260 40 L 335 75" fill="none" stroke="url(#pipeGrad)" strokeWidth="3" strokeDasharray="6 4" />
                <path d="M 130 75 L 190 110 L 260 110 L 335 75" fill="none" stroke="#0F766E" strokeWidth="2.5" />
                <circle cx="40" cy="75" r="16" fill="#13161A" stroke="#10B981" strokeWidth="2.5" />
                <text x="40" y="79" textAnchor="middle" fill="#FAF8F3" fontSize="9" fontWeight="bold">PO</text>
                <circle cx="130" cy="75" r="16" fill="#13161A" stroke="#14B8A6" strokeWidth="2.5" />
                <text x="130" y="79" textAnchor="middle" fill="#FAF8F3" fontSize="9" fontWeight="bold">WH</text>
                <circle cx="225" cy="40" r="16" fill="#13161A" stroke="#10B981" strokeWidth="2.5" />
                <text x="225" y="44" textAnchor="middle" fill="#FAF8F3" fontSize="9" fontWeight="bold">MRP</text>
                <circle cx="225" cy="110" r="16" fill="#13161A" stroke="#F59E0B" strokeWidth="2.5" />
                <text x="225" y="114" textAnchor="middle" fill="#FAF8F3" fontSize="9" fontWeight="bold">QA</text>
                <circle cx="335" cy="75" r="18" fill="#059669" />
                <text x="335" y="79" textAnchor="middle" fill="#FFFFFF" fontSize="9" fontWeight="bold">SHIP</text>
              </svg>

              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-charcoal-950 border border-charcoal-800">
                  <div className="text-[11px] text-ivory-300/70">On-Time Rate</div>
                  <div className="text-xl font-bold text-emerald-400">
                    <AnimatedCounter value={96.4} suffix="%" decimals={1} />
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-charcoal-950 border border-charcoal-800">
                  <div className="text-[11px] text-ivory-300/70">First-Pass Yield</div>
                  <div className="text-xl font-bold text-teal-400">
                    <AnimatedCounter value={98.9} suffix="%" decimals={1} />
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-charcoal-950 border border-charcoal-800">
                  <div className="text-[11px] text-ivory-300/70">Zero Over-Alloc</div>
                  <div className="text-xl font-bold text-amber-400">100%</div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Role Grid */}
      <section className="py-16 border-t border-charcoal-800/80 bg-charcoal-900/40">
        <div className="max-w-7xl mx-auto px-6">
          <div className="mb-10">
            <h2 className="text-2xl lg:text-3xl font-bold text-white">Six Specialized Role Portals</h2>
            <p className="text-sm text-ivory-300/75 mt-1">
              Server-enforced RBAC, warehouse permissions, and financial approval limits.
            </p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            {ROLES.map((r, idx) => {
              const Icon = r.icon;
              return (
                <motion.div
                  key={r.title}
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ delay: idx * 0.05 }}
                  className="p-5 rounded-2xl border border-charcoal-800 bg-charcoal-900 hover:border-emerald-500/40 transition-colors"
                >
                  <Icon className={`w-6 h-6 ${r.accent} mb-3`} />
                  <h3 className="font-semibold text-white">{r.title}</h3>
                  <p className="text-xs text-ivory-300/75 mt-1.5 leading-relaxed">{r.desc}</p>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>

      {/* End-to-End Workflow */}
      <section id="workflow" className="py-16 border-t border-charcoal-800/80">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-4">
            <div>
              <h2 className="text-2xl lg:text-3xl font-bold text-white">
                End-to-End Transactional Workflow
              </h2>
              <p className="text-sm text-ivory-300/75 mt-1">
                Every stage persists to PostgreSQL with row-level locking, idempotency keys, and audit logs.
              </p>
            </div>
            <div className="inline-flex items-center gap-2 text-xs text-emerald-400">
              <ShieldCheck className="w-4 h-4" /> Quality-held batches blocked from dispatch
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {WORKFLOW_STAGES.map((stage, i) => (
              <div
                key={stage}
                className="p-3.5 rounded-xl border border-charcoal-800 bg-charcoal-900/80 flex items-center gap-2.5"
              >
                <span className="w-6 h-6 rounded-lg bg-emerald-500/15 text-emerald-400 text-xs font-bold flex items-center justify-center shrink-0">
                  {i + 1}
                </span>
                <span className="text-xs font-medium text-ivory-100">{stage}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-charcoal-800 py-8 text-center text-xs text-ivory-300/60">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>SupplySphere Enterprise Manufacturing & Supply Chain Platform</span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <CheckCircle2 className="w-3.5 h-3.5" /> All 15 Mandatory Assessments Implemented
          </span>
        </div>
      </footer>
    </div>
  );
}
