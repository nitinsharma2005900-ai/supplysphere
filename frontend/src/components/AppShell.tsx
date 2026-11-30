'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Bell,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  DollarSign,
  Factory,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PackageCheck,
  Search,
  Settings,
  ShoppingCart,
  Sun,
  Truck,
  X,
} from 'lucide-react';
import { ROLE_LABELS, UserRole, useAuth } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { useTheme } from './Providers';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Executive Overview',
    icon: LayoutDashboard,
    roles: [
      'executive',
      'procurement_officer',
      'warehouse_operator',
      'production_planner',
      'quality_inspector',
      'finance_officer',
    ],
  },
  {
    href: '/procurement',
    label: 'Procurement',
    icon: ShoppingCart,
    roles: ['procurement_officer', 'executive', 'finance_officer'],
  },
  {
    href: '/supplier',
    label: 'Supplier Portal',
    icon: PackageCheck,
    roles: ['supplier', 'executive'],
  },
  {
    href: '/warehouse',
    label: 'Warehouse & Ledger',
    icon: Boxes,
    roles: ['warehouse_operator', 'production_planner', 'procurement_officer', 'executive'],
  },
  {
    href: '/planning',
    label: 'MRP & Production',
    icon: Factory,
    roles: ['production_planner', 'warehouse_operator', 'executive'],
  },
  {
    href: '/quality',
    label: 'Quality Assurance',
    icon: ClipboardCheck,
    roles: ['quality_inspector', 'production_planner', 'executive'],
  },
  {
    href: '/dispatch',
    label: 'Dispatch & Shipping',
    icon: Truck,
    roles: ['warehouse_operator', 'procurement_officer', 'executive'],
  },
  {
    href: '/finance',
    label: 'Finance & Invoices',
    icon: DollarSign,
    roles: ['finance_officer', 'procurement_officer', 'executive'],
  },
  {
    href: '/incidents',
    label: 'Incident Recovery',
    icon: AlertTriangle,
    roles: ['executive', 'production_planner', 'warehouse_operator', 'procurement_officer'],
  },
  {
    href: '/settings',
    label: 'Profile & Help',
    icon: Settings,
    roles: [
      'procurement_officer',
      'supplier',
      'warehouse_operator',
      'production_planner',
      'quality_inspector',
      'finance_officer',
      'executive',
    ],
  },
];

export function AppShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const { user, loading, logout } = useAuth();
  const { dark, toggle } = useTheme();
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  const { data: notifications = [], refetch: refetchNotifs } = useQuery<
    Array<{ id: string; title: string; message: string; severity: string; is_read: boolean; link?: string }>
  >({
    queryKey: ['notifications'],
    queryFn: () => apiFetch('/dashboard/notifications'),
    enabled: !!user,
  });

  const { data: searchResults } = useQuery<{
    items: Array<{ id: string; sku: string; name: string }>;
    purchaseOrders: Array<{ id: string; po_number: string; status: string }>;
    workOrders: Array<{ id: string; wo_number: string; status: string }>;
    batches: Array<{ id: string; batch_number: string; quality_status: string }>;
  }>({
    queryKey: ['global-search', searchQuery],
    queryFn: () => apiFetch(`/dashboard/search?q=${encodeURIComponent(searchQuery)}`),
    enabled: !!user && searchQuery.trim().length >= 2,
  });

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-charcoal-950 text-ivory-100">
        <div className="flex items-center gap-3">
          <Activity className="w-6 h-6 text-emerald-500 animate-spin" />
          <span className="text-sm tracking-wide">Loading SupplySphere Workspace...</span>
        </div>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markRead = async (id: string) => {
    await apiFetch(`/dashboard/notifications/${id}/read`, { method: 'PATCH' });
    refetchNotifs();
  };

  return (
    <div className="min-h-screen flex bg-ivory-100 dark:bg-charcoal-950 text-charcoal-900 dark:text-ivory-100">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-68 flex flex-col border-r border-ivory-300/70 dark:border-charcoal-800 bg-charcoal-900 text-ivory-100 transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-charcoal-800">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-500 to-teal-700 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-900/30">
              S
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">SupplySphere</div>
              <div className="text-[10px] uppercase tracking-widest text-emerald-400">
                Manufacturing ERP
              </div>
            </div>
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-ivory-300 hover:text-white"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-charcoal-800/80 bg-charcoal-950/40">
          <div className="text-xs text-ivory-300/70">Signed in as</div>
          <div className="text-sm font-semibold text-white truncate">{user.fullName}</div>
          <div className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-[11px] text-emerald-400 font-medium">
            {ROLE_LABELS[user.role]}
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600/90 to-teal-700/90 text-white shadow-md shadow-emerald-950/40'
                    : 'text-ivory-300 hover:bg-charcoal-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-charcoal-800">
          <button
            onClick={async () => {
              await logout();
              router.push('/login');
            }}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl text-sm font-medium text-ivory-300 hover:bg-rose-500/15 hover:text-rose-400 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 lg:px-8 border-b border-ivory-300/70 dark:border-charcoal-800 bg-white/80 dark:bg-charcoal-900/80 backdrop-blur-md flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg hover:bg-ivory-200 dark:hover:bg-charcoal-800"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="truncate">
              <div className="text-xs text-teal-600 dark:text-emerald-400 font-medium">
                SupplySphere / {title}
              </div>
              <h1 className="text-base lg:text-lg font-bold truncate">{title}</h1>
            </div>
          </div>

          {/* Global Search */}
          <div className="relative hidden md:block w-72 lg:w-96">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-charcoal-700/60 dark:text-ivory-300/60" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search SKU, PO#, WO#, Batch#..."
              className="w-full pl-9 pr-3 py-1.5 text-sm rounded-xl border border-ivory-300 dark:border-charcoal-700 bg-ivory-50 dark:bg-charcoal-800 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
            />
            {searchQuery.trim().length >= 2 && searchResults && (
              <div className="absolute left-0 right-0 mt-2 rounded-xl border border-ivory-300 dark:border-charcoal-700 bg-white dark:bg-charcoal-900 shadow-xl p-3 z-50 text-xs space-y-2 max-h-72 overflow-y-auto">
                {searchResults.items.map((it) => (
                  <Link
                    key={it.id}
                    href="/warehouse"
                    onClick={() => setSearchQuery('')}
                    className="block p-1.5 rounded-lg hover:bg-ivory-100 dark:hover:bg-charcoal-800"
                  >
                    <span className="font-mono font-semibold text-emerald-500">{it.sku}</span> — {it.name}
                  </Link>
                ))}
                {searchResults.purchaseOrders.map((po) => (
                  <Link
                    key={po.id}
                    href="/procurement"
                    onClick={() => setSearchQuery('')}
                    className="block p-1.5 rounded-lg hover:bg-ivory-100 dark:hover:bg-charcoal-800"
                  >
                    <span className="font-mono font-semibold text-teal-500">{po.po_number}</span> ({po.status})
                  </Link>
                ))}
                {searchResults.workOrders.map((wo) => (
                  <Link
                    key={wo.id}
                    href="/planning"
                    onClick={() => setSearchQuery('')}
                    className="block p-1.5 rounded-lg hover:bg-ivory-100 dark:hover:bg-charcoal-800"
                  >
                    <span className="font-mono font-semibold text-amber-500">{wo.wo_number}</span> ({wo.status})
                  </Link>
                ))}
                {searchResults.batches.map((b) => (
                  <Link
                    key={b.id}
                    href="/quality"
                    onClick={() => setSearchQuery('')}
                    className="block p-1.5 rounded-lg hover:bg-ivory-100 dark:hover:bg-charcoal-800"
                  >
                    <span className="font-mono font-semibold text-emerald-400">{b.batch_number}</span> ({b.quality_status})
                  </Link>
                ))}
                {searchResults.items.length +
                  searchResults.purchaseOrders.length +
                  searchResults.workOrders.length +
                  searchResults.batches.length ===
                  0 && <div className="text-ivory-300/60">No matching records found.</div>}
              </div>
            )}
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-2">
            <button
              onClick={toggle}
              className="p-2 rounded-xl border border-ivory-300 dark:border-charcoal-700 hover:bg-ivory-200 dark:hover:bg-charcoal-800 transition-colors"
              aria-label="Toggle theme"
            >
              {dark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-charcoal-800" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                className="p-2 rounded-xl border border-ivory-300 dark:border-charcoal-700 hover:bg-ivory-200 dark:hover:bg-charcoal-800 transition-colors relative"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-amber-500 text-charcoal-950 text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-ivory-300 dark:border-charcoal-700 bg-white dark:bg-charcoal-900 shadow-2xl p-3 z-50">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-ivory-300/60 dark:border-charcoal-800">
                    <span className="text-xs font-semibold uppercase tracking-wider">Notifications</span>
                    <button onClick={() => setNotifOpen(false)} className="text-xs text-emerald-500">
                      Close
                    </button>
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {notifications.length === 0 && (
                      <p className="text-xs text-charcoal-700/70 dark:text-ivory-300/60 py-4 text-center">
                        No notifications
                      </p>
                    )}
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`p-2.5 rounded-xl border text-xs ${
                          n.is_read
                            ? 'border-transparent opacity-60'
                            : 'border-emerald-500/20 bg-emerald-500/5'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold">{n.title}</span>
                          {!n.is_read && (
                            <button
                              onClick={() => markRead(n.id)}
                              title="Mark as read"
                              className="text-emerald-500 hover:text-emerald-400"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <p className="mt-1 text-[11px] opacity-80">{n.message}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto">
          {subtitle && (
            <p className="text-sm text-charcoal-700 dark:text-ivory-300/80 mb-6">{subtitle}</p>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
