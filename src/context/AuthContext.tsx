import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setMemoryToken } from '../lib/api';
import { useI18n } from '../i18n';
import {
  getQueuedOps,
  OfflineQueuedOp,
  removeQueuedOp,
  updateQueuedOpStatus,
} from '../lib/offlineDb';
import { useOnlineStatus } from '../hooks/usePWAInstall';

export interface UserProfile {
  id: string;
  email: string;
  phone: string | null;
  fullName: string;
  preferredLanguage: string;
  country: string;
  avatarUrl?: string | null;
  emailVerified: boolean;
}

export interface BusinessRecord {
  id: string;
  name: string;
  category: string;
  description?: string | null;
  owner_name: string;
  phone?: string | null;
  email?: string | null;
  country: string;
  city?: string | null;
  address?: string | null;
  currency: string;
  currency_decimals: number;
  preferred_language: string;
  tax_rate: number;
  tax_inclusive: number;
  receipt_footer?: string | null;
  member_role: 'owner' | 'manager' | 'cashier' | 'inventory_manager' | 'accountant';
  assigned_branch_id?: string | null;
  plan_code?: string;
  plan_name?: string;
  subscription_status?: string;
}

export interface BranchRecord {
  id: string;
  business_id: string;
  name: string;
  code?: string | null;
  city?: string | null;
  address?: string | null;
  phone?: string | null;
  is_main: number;
}

interface AuthContextValue {
  user: UserProfile | null;
  authLoading: boolean;
  businesses: BusinessRecord[];
  activeBusiness: BusinessRecord | null;
  branches: BranchRecord[];
  activeBranchId: string;
  isOnline: boolean;
  queuedOps: OfflineQueuedOp[];
  isSyncing: boolean;
  setActiveBusinessId: (id: string) => void;
  setActiveBranchId: (id: string) => void;
  refreshSession: () => Promise<void>;
  refreshBusinesses: () => Promise<void>;
  refreshQueue: () => Promise<void>;
  syncOfflineQueue: () => Promise<void>;
  loginSuccess: (token: string, user: UserProfile) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { setLanguage } = useI18n();
  const isOnline = useOnlineStatus();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [businesses, setBusinesses] = useState<BusinessRecord[]>([]);
  const [activeBusinessId, setActiveBusinessIdState] = useState<string>(() => {
    try {
      return localStorage.getItem('dukaflow_active_biz') || '';
    } catch {
      return '';
    }
  });
  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string>('');
  const [queuedOps, setQueuedOps] = useState<OfflineQueuedOp[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);

  const activeBusiness = businesses.find((b) => b.id === activeBusinessId) || businesses[0] || null;

  const setActiveBusinessId = useCallback((id: string) => {
    setActiveBusinessIdState(id);
    try {
      localStorage.setItem('dukaflow_active_biz', id);
    } catch {
      // ignore
    }
  }, []);

  const refreshBusinesses = useCallback(async () => {
    try {
      const data = await apiFetch<{ businesses: BusinessRecord[] }>('/api/businesses');
      setBusinesses(data.businesses);
      if (data.businesses.length > 0) {
        const match = data.businesses.find((b) => b.id === activeBusinessId) || data.businesses[0];
        setActiveBusinessId(match.id);
      }
    } catch {
      setBusinesses([]);
    }
  }, [activeBusinessId, setActiveBusinessId]);

  const refreshSession = useCallback(async () => {
    setAuthLoading(true);
    try {
      const data = await apiFetch<{ user: UserProfile }>('/api/auth/me');
      setUser(data.user);
      if (data.user.preferredLanguage) {
        setLanguage(data.user.preferredLanguage);
      }
      await refreshBusinesses();
    } catch {
      setUser(null);
      setBusinesses([]);
    } finally {
      setAuthLoading(false);
    }
  }, [refreshBusinesses, setLanguage]);

  useEffect(() => {
    refreshSession();
  }, []);

  useEffect(() => {
    if (!activeBusiness) {
      setBranches([]);
      setActiveBranchId('');
      return;
    }
    apiFetch<{ branches: BranchRecord[] }>(`/api/businesses/${activeBusiness.id}/branches`)
      .then((res) => {
        setBranches(res.branches);
        const preferred =
          activeBusiness.assigned_branch_id ||
          res.branches.find((br) => br.is_main === 1)?.id ||
          res.branches[0]?.id ||
          '';
        setActiveBranchId(preferred);
      })
      .catch(() => {
        setBranches([]);
      });
  }, [activeBusiness?.id]);

  const refreshQueue = useCallback(async () => {
    if (!activeBusiness) {
      setQueuedOps([]);
      return;
    }
    const ops = await getQueuedOps(activeBusiness.id);
    setQueuedOps(ops);
  }, [activeBusiness?.id]);

  useEffect(() => {
    refreshQueue();
  }, [refreshQueue]);

  const syncOfflineQueue = useCallback(async () => {
    if (!activeBusiness || !isOnline || isSyncing) return;
    const ops = await getQueuedOps(activeBusiness.id);
    const pending = ops.filter((o) => o.status === 'queued');
    if (!pending.length) return;

    setIsSyncing(true);
    try {
      const res = await apiFetch<{
        results: Array<{ id: string; status: 'synced' | 'duplicate' | 'conflict' | 'error'; message?: string }>;
      }>(`/api/businesses/${activeBusiness.id}/sync`, {
        method: 'POST',
        body: JSON.stringify({ operations: pending }),
      });

      for (const r of res.results) {
        if (r.status === 'synced' || r.status === 'duplicate') {
          await removeQueuedOp(r.id);
        } else {
          await updateQueuedOpStatus(r.id, r.status, r.message);
        }
      }
      await refreshQueue();
    } catch {
      // Keep queued if network dropped mid-sync
    } finally {
      setIsSyncing(false);
    }
  }, [activeBusiness?.id, isOnline, isSyncing, refreshQueue]);

  useEffect(() => {
    if (isOnline && activeBusiness) {
      syncOfflineQueue();
    }
  }, [isOnline, activeBusiness?.id]);

  const loginSuccess = useCallback(
    async (token: string, nextUser: UserProfile) => {
      setMemoryToken(token);
      setUser(nextUser);
      if (nextUser.preferredLanguage) {
        setLanguage(nextUser.preferredLanguage);
      }
      await refreshBusinesses();
    },
    [refreshBusinesses, setLanguage]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setMemoryToken(null);
    setUser(null);
    setBusinesses([]);
    setBranches([]);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        businesses,
        activeBusiness,
        branches,
        activeBranchId,
        isOnline,
        queuedOps,
        isSyncing,
        setActiveBusinessId,
        setActiveBranchId,
        refreshSession,
        refreshBusinesses,
        refreshQueue,
        syncOfflineQueue,
        loginSuccess,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
