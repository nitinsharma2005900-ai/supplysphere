'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch } from './api';

export type UserRole =
  | 'procurement_officer'
  | 'supplier'
  | 'warehouse_operator'
  | 'production_planner'
  | 'quality_inspector'
  | 'finance_officer'
  | 'executive';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  plantId: string | null;
  supplierId: string | null;
  approvalLimit: number;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const ROLE_HOME_ROUTE: Record<UserRole, string> = {
  procurement_officer: '/procurement',
  supplier: '/supplier',
  warehouse_operator: '/warehouse',
  production_planner: '/planning',
  quality_inspector: '/quality',
  finance_officer: '/finance',
  executive: '/dashboard',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  procurement_officer: 'Procurement Officer',
  supplier: 'Supplier Partner',
  warehouse_operator: 'Warehouse Operator',
  production_planner: 'Production Planner',
  quality_inspector: 'Quality Inspector',
  finance_officer: 'Finance Officer',
  executive: 'Executive Operations',
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = async () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('ss_access_token') : null;
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<UserProfile>('/auth/me');
      setUser(me);
    } catch {
      localStorage.removeItem('ss_access_token');
      localStorage.removeItem('ss_refresh_token');
      setUser(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshUser();
  }, []);

  const login = async (email: string, password: string): Promise<UserProfile> => {
    const res = await apiFetch<{ accessToken: string; refreshToken: string; user: UserProfile }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
      false
    );
    localStorage.setItem('ss_access_token', res.accessToken);
    localStorage.setItem('ss_refresh_token', res.refreshToken);
    setUser(res.user);
    return res.user;
  };

  const logout = async () => {
    try {
      const refreshToken = localStorage.getItem('ss_refresh_token');
      await apiFetch('/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken }),
      });
    } catch {
      // ignore logout network errors
    } finally {
      localStorage.removeItem('ss_access_token');
      localStorage.removeItem('ss_refresh_token');
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
