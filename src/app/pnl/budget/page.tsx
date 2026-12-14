'use client';

import React from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { usePnlContext } from '@/components/pnl/PnlContext';
import { useApi } from '@/components/pnl/api';
import type { BudgetsApiData } from '@/components/pnl/types';
import { BudgetTargetEditor } from '@/components/pnl/budget/BudgetTargetEditor';
import { WhatIfSimulator } from '@/components/pnl/budget/WhatIfSimulator';

export default function PnlBudgetPage() {
  const { user, selectedBranch, selectedMonth } = usePnlContext();

  const apiUrl = user
    ? `/api/pnl/budgets?branch=${encodeURIComponent(selectedBranch)}&month=${encodeURIComponent(selectedMonth)}`
    : null;

  const { data, loading, error, refetch } = useApi<BudgetsApiData>(apiUrl);

  if (loading && !data) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 rounded-3xl border border-slate-200 bg-white/80 p-10 dark:border-slate-800 dark:bg-slate-900">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
          กำลังโหลดข้อมูลงบประมาณ...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-rose-200 bg-rose-50/70 p-8 text-center dark:border-rose-500/30 dark:bg-rose-500/10">
        <AlertCircle className="h-7 w-7 text-rose-500" />
        <p className="text-sm font-bold text-rose-700 dark:text-rose-300">{error}</p>
        <button
          type="button"
          onClick={refetch}
          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700"
        >
          <RefreshCw className="h-3.5 w-3.5" /> ลองใหม่
        </button>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      <BudgetTargetEditor data={data} onSaved={refetch} />
      <WhatIfSimulator
        referenceRevenue={data.referenceRevenue}
        originalProfit={data.originalProfit}
        actualsByCategory={data.actualsByCategory}
        resetKey={`${selectedBranch}_${selectedMonth}`}
      />
    </div>
  );
}
