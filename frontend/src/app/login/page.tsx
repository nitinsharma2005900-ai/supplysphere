'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { ArrowLeft, KeyRound, Lock, Mail, UserPlus } from 'lucide-react';
import { ROLE_HOME_ROUTE, useAuth } from '@/lib/auth-context';
import { apiFetch, ApiError } from '@/lib/api';

const DEMO_ACCOUNTS = [
  { label: 'Procurement Officer', email: 'procurement@supplysphere.io', badge: 'Limit $50k' },
  { label: 'Supplier Partner', email: 'supplier@supplysphere.io', badge: 'Apex Alloys' },
  { label: 'Warehouse Operator', email: 'warehouse@supplysphere.io', badge: 'WH-RAW/FG' },
  { label: 'Production Planner', email: 'planner@supplysphere.io', badge: 'MRP & BOM' },
  { label: 'Quality Inspector', email: 'quality@supplysphere.io', badge: 'QA Holds' },
  { label: 'Finance Officer', email: 'finance@supplysphere.io', badge: 'Limit $150k' },
  { label: 'Executive Ops', email: 'executive@supplysphere.io', badge: 'Full KPI' },
];

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('procurement@supplysphere.io');
  const [password, setPassword] = useState('Supply@2026');
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [category, setCategory] = useState('Raw Materials');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login(email, password);
      router.push(ROLE_HOME_ROUTE[user.role] || '/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegisterSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ code: string }>(
        '/auth/register-supplier',
        {
          method: 'POST',
          body: JSON.stringify({ companyName, contactName, email, password, category }),
        },
        false
      );
      setSuccessMsg(`Supplier ${res.code} registered! You can now sign in.`);
      setMode('login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-charcoal-950 text-ivory-100 flex flex-col justify-center py-10 px-4">
      <div className="max-w-4xl w-full mx-auto">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs text-ivory-300/80 hover:text-emerald-400 mb-6"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to SupplySphere Home
        </Link>

        <div className="grid md:grid-cols-12 gap-6">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="md:col-span-7 rounded-3xl border border-charcoal-800 bg-charcoal-900 p-7 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-6">
              <div>
                <h1 className="text-2xl font-bold text-white">
                  {mode === 'login' ? 'Sign In to SupplySphere' : 'Supplier Onboarding'}
                </h1>
                <p className="text-xs text-ivory-300/70 mt-1">
                  JWT + Refresh Token Authentication & Server-Enforced RBAC
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'login' ? 'register' : 'login');
                  setError('');
                }}
                className="text-xs px-3 py-1.5 rounded-lg border border-charcoal-700 hover:border-emerald-500/50 text-emerald-400 inline-flex items-center gap-1.5"
              >
                <UserPlus className="w-3.5 h-3.5" />
                {mode === 'login' ? 'Register Supplier' : 'Back to Login'}
              </button>
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300">
                {error}
              </div>
            )}
            {successMsg && (
              <div className="mb-4 p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-300">
                {successMsg}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-ivory-300 mb-1.5">Email Address</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ivory-300/50" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-charcoal-950 border border-charcoal-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/60"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ivory-300 mb-1.5">Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ivory-300/50" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-charcoal-950 border border-charcoal-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/60"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-sm shadow-lg transition-all disabled:opacity-50"
                >
                  {submitting ? 'Authenticating...' : 'Sign In & Open Workspace'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegisterSupplier} className="space-y-3.5">
                <input
                  type="text"
                  required
                  placeholder="Company Legal Name"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-charcoal-950 border border-charcoal-700 text-sm"
                />
                <input
                  type="text"
                  required
                  placeholder="Primary Contact Name"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-charcoal-950 border border-charcoal-700 text-sm"
                />
                <input
                  type="email"
                  required
                  placeholder="Contact Email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-charcoal-950 border border-charcoal-700 text-sm"
                />
                <input
                  type="password"
                  required
                  placeholder="Password (min 8 chars)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-charcoal-950 border border-charcoal-700 text-sm"
                />
                <input
                  type="text"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  placeholder="Category"
                  className="w-full px-3 py-2.5 rounded-xl bg-charcoal-950 border border-charcoal-700 text-sm"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm"
                >
                  {submitting ? 'Registering...' : 'Create Supplier Account'}
                </button>
              </form>
            )}
          </motion.div>

          {/* Quick Role Demo Selector */}
          <div className="md:col-span-5 rounded-3xl border border-charcoal-800 bg-charcoal-900/70 p-6">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-400 mb-3">
              <KeyRound className="w-4 h-4" /> Seeded Demo Accounts
            </div>
            <p className="text-xs text-ivory-300/70 mb-4">
              Click any role below to populate credentials (Password: <code className="text-emerald-400">Supply@2026</code>).
            </p>
            <div className="space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setEmail(acc.email);
                    setPassword('Supply@2026');
                  }}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all flex items-center justify-between ${
                    email === acc.email
                      ? 'border-emerald-500/60 bg-emerald-500/10'
                      : 'border-charcoal-800 bg-charcoal-950/60 hover:border-charcoal-700'
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold text-white">{acc.label}</div>
                    <div className="text-[11px] text-ivory-300/60 font-mono">{acc.email}</div>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-md bg-charcoal-800 text-emerald-400">
                    {acc.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
