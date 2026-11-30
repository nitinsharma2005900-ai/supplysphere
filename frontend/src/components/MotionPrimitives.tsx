'use client';

import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';

export function AnimatedCounter({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
}) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    let raf: number;
    const duration = 650;
    const start = performance.now();
    const from = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(from + (value - from) * eased);
      if (progress < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return (
    <span>
      {prefix}
      {display.toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      })}
      {suffix}
    </span>
  );
}

export function FadeInCard({
  children,
  className = '',
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay }}
      className={`rounded-2xl border border-ivory-300/70 dark:border-charcoal-700 bg-white dark:bg-charcoal-900 shadow-sm hover:shadow-md transition-shadow ${className}`}
    >
      {children}
    </motion.div>
  );
}

const STATUS_STYLES: Record<string, string> = {
  approved: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  accepted: 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/30',
  released: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  passed: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  completed: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  paid: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  received: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  shipped: 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/30',
  resolved: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
  pending: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  pending_approval: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  pending_inspection: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  planned: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
  materials_reserved: 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/30',
  sent: 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/30',
  verified: 'bg-teal-500/15 text-teal-600 dark:text-teal-400 border-teal-500/30',
  held: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
  rejected: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
  failed: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
  open: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
};

export function StatusBadge({ status }: { status: string }) {
  const cls =
    STATUS_STYLES[status] ||
    'bg-charcoal-700/20 text-charcoal-700 dark:text-ivory-200 border-charcoal-700/30';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border capitalize ${cls}`}
    >
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function SkeletonCard() {
  return (
    <div className="rounded-2xl border border-ivory-300/60 dark:border-charcoal-700 bg-white dark:bg-charcoal-900 p-5 animate-pulse">
      <div className="h-3 w-24 bg-ivory-200 dark:bg-charcoal-700 rounded mb-3" />
      <div className="h-7 w-32 bg-ivory-200 dark:bg-charcoal-700 rounded mb-2" />
      <div className="h-3 w-40 bg-ivory-200 dark:bg-charcoal-700 rounded" />
    </div>
  );
}
