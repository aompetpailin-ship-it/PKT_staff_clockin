'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { apiFetch } from './api';
import { getCurrentThaiDateStr } from '@/lib/pnl/calculations';
import type { AuthSessionUser, MonthsApiData, PnlBranchOption } from './types';

export type PnlTheme = 'light' | 'dark';

interface PnlContextValue {
  user: AuthSessionUser | null;
  authLoading: boolean;
  branches: PnlBranchOption[];
  months: string[];
  selectedBranch: string; // 'all' or branch UUID
  selectedMonth: string; // 'YYYY-MM'
  showBranchMatrix: boolean;
  theme: PnlTheme;
  setSelectedBranch: (branchId: string) => void;
  setSelectedMonth: (monthYear: string) => void;
  stepMonth: (direction: -1 | 1) => void;
  toggleBranchMatrix: () => void;
  toggleTheme: () => void;
  refreshMonths: () => Promise<void>;
  logout: () => Promise<void>;
}

const PnlContext = createContext<PnlContextValue | null>(null);

interface BranchApiRow {
  id: string;
  code: string;
  slug?: string | null;
  name: string;
  displayNameTh?: string | null;
  status?: string;
}

export function PnlProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [user, setUser] = useState<AuthSessionUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [branches, setBranches] = useState<PnlBranchOption[]>([]);
  const [months, setMonths] = useState<string[]>(() => [
    getCurrentThaiDateStr().slice(0, 7),
  ]);
  const [selectedBranch, setSelectedBranchState] = useState<string>('all');
  const [selectedMonth, setSelectedMonthState] = useState<string>(() => {
    const qm = searchParams.get('month');
    if (qm && /^\d{4}-\d{2}$/.test(qm)) return qm;
    return getCurrentThaiDateStr().slice(0, 7);
  });
  const [showBranchMatrix, setShowBranchMatrix] = useState(true);
  const [theme, setTheme] = useState<PnlTheme>('light');

  // Restore theme preference safely client-side
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('pkt_pnl_theme');
      if (saved === 'dark' || saved === 'light') {
        setTheme(saved);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const refreshMonths = useCallback(async () => {
    try {
      const mData = await apiFetch<MonthsApiData>('/api/pnl/months');
      if (mData && Array.isArray(mData.months) && mData.months.length > 0) {
        setMonths(mData.months);
      }
    } catch {
      // Ignore non-fatal months refresh error
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      try {
        const meRes = await fetch('/api/auth/me', {
          cache: 'no-store',
          credentials: 'same-origin',
        });
        if (!active) return;

        if (!meRes.ok) {
          const next = encodeURIComponent(
            window.location.pathname + window.location.search
          );
          router.replace(`/login?next=${next}`);
          return;
        }

        const meJson = (await meRes.json()) as {
          authenticated?: boolean;
          user?: AuthSessionUser | null;
        };

        if (!meJson.authenticated || !meJson.user) {
          router.replace('/login?next=/pnl');
          return;
        }

        if (meJson.user.mustChangePassword) {
          router.replace('/login?next=/pnl');
          return;
        }

        const sessionUser = meJson.user;
        setUser(sessionUser);

        // Fetch months and branch metadata in parallel
        const [monthsData, branchesRes] = await Promise.all([
          apiFetch<MonthsApiData>('/api/pnl/months').catch(() => null),
          fetch('/api/branches', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
        ]);

        if (!active) return;

        if (monthsData?.months?.length) {
          setMonths(monthsData.months);
          const urlMonth = searchParams.get('month');
          if (!urlMonth || !/^\d{4}-\d{2}$/.test(urlMonth)) {
            setSelectedMonthState(monthsData.currentMonth || monthsData.months[0]);
          }
        }

        // Extract branches filtered strictly by permittedBranchIds
        const rawList: BranchApiRow[] = Array.isArray(branchesRes)
          ? branchesRes
          : Array.isArray(branchesRes?.branches)
            ? branchesRes.branches
            : Array.isArray(branchesRes?.data)
              ? branchesRes.data
              : [];

        const permittedSet = new Set(sessionUser.permittedBranchIds);
        const permittedBranches: PnlBranchOption[] = rawList
          .filter((b) => permittedSet.has(b.id))
          .map((b) => ({
            id: b.id,
            code: b.code,
            slug: b.slug || b.code.toLowerCase(),
            name: b.displayNameTh || b.name,
            status: b.status || 'ACTIVE',
          }));

        setBranches(permittedBranches);

        // Respect URL ?branch= if permitted, else default to 'all' (if >1) or first permitted
        const urlBranch = searchParams.get('branch');
        if (urlBranch && urlBranch !== 'all') {
          const matched = permittedBranches.find(
            (b) =>
              b.id === urlBranch ||
              b.slug.toLowerCase() === urlBranch.toLowerCase() ||
              b.code.toLowerCase() === urlBranch.toLowerCase()
          );
          if (matched) {
            setSelectedBranchState(matched.id);
          } else {
            setSelectedBranchState(
              permittedBranches.length > 1 ? 'all' : (permittedBranches[0]?.id ?? 'all')
            );
          }
        } else if (permittedBranches.length === 1) {
          setSelectedBranchState(permittedBranches[0].id);
        } else {
          setSelectedBranchState('all');
        }
      } catch (err) {
        console.error('[PnlProvider bootstrap error]', err);
      } finally {
        if (active) setAuthLoading(false);
      }
    }

    bootstrap();
    return () => {
      active = false;
    };
  }, [router, searchParams]);

  const setSelectedBranch = useCallback((branchId: string) => {
    setSelectedBranchState(branchId);
  }, []);

  const setSelectedMonth = useCallback((monthYear: string) => {
    setSelectedMonthState(monthYear);
  }, []);

  // months[] is sorted descending (index 0 = newest). direction: -1 = older month, +1 = newer month
  const stepMonth = useCallback(
    (direction: -1 | 1) => {
      const idx = months.indexOf(selectedMonth);
      if (idx === -1) return;
      const nextIdx = idx - direction;
      if (nextIdx >= 0 && nextIdx < months.length) {
        setSelectedMonthState(months[nextIdx]);
      }
    },
    [months, selectedMonth]
  );

  const toggleBranchMatrix = useCallback(() => {
    setShowBranchMatrix((prev) => !prev);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: PnlTheme = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem('pkt_pnl_theme', next);
      } catch {
        // Ignore storage error
      }
      return next;
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } finally {
      router.replace('/login');
    }
  }, [router]);

  const value = useMemo<PnlContextValue>(
    () => ({
      user,
      authLoading,
      branches,
      months,
      selectedBranch,
      selectedMonth,
      showBranchMatrix,
      theme,
      setSelectedBranch,
      setSelectedMonth,
      stepMonth,
      toggleBranchMatrix,
      toggleTheme,
      refreshMonths,
      logout,
    }),
    [
      user,
      authLoading,
      branches,
      months,
      selectedBranch,
      selectedMonth,
      showBranchMatrix,
      theme,
      setSelectedBranch,
      setSelectedMonth,
      stepMonth,
      toggleBranchMatrix,
      toggleTheme,
      refreshMonths,
      logout,
    ]
  );

  return <PnlContext.Provider value={value}>{children}</PnlContext.Provider>;
}

export function usePnlContext(): PnlContextValue {
  const ctx = useContext(PnlContext);
  if (!ctx) {
    throw new Error('usePnlContext must be used inside <PnlProvider>');
  }
  return ctx;
}
