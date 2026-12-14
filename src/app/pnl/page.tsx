'use client';

import React from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { usePnlContext } from '@/components/pnl/PnlContext';
import { useApi } from '@/components/pnl/api';
import type { DashboardApiData } from '@/components/pnl/types';
import { CapexTrackerCard } from '@/components/pnl/dashboard/CapexTrackerCard';
import { SmartInsightsBanner } from '@/components/pnl/dashboard/SmartInsightsBanner';
import { KpiHeroGrid } from '@/components/pnl/dashboard/KpiHeroGrid';
import { ShareholderSplitCard } from '@/components/pnl/dashboard/ShareholderSplitCard';
import {
  BranchMatrixGrid,
  GrowthComparisonBar,
} from '@/components/pnl/dashboard/BranchMatrixGrid';
import { PnlChartsGrid } from '@/components/pnl/dashboard/PnlChartsGrid';
import { ExpenseBreakdownTable } from '@/components/pnl/dashboard/ExpenseBreakdownTable';

export default function PnlDashboardPage() {
  const {
    user,
    selectedBranch,
    selectedMonth,
    showBranchMatrix,
    theme,
    setSelectedBranch,
  } = usePnlContext();

  const apiUrl = user
    ? `/api/pnl/dashboard?branch=${encodeURIComponent(selectedBranch)}&month=${encodeURIComponent(selectedMonth)}`
    : null;

  const { data, loading, error, refetch } = useApi<DashboardApiData>(apiUrl);

  if (loading && !data) {
    return (
      <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 rounded-3xl border border-slate-200 bg-white/80 p-10 dark:border-slate-800 dark:bg-slate-900">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
          กำลังคำนวณสรุปงบกำไรขาดทุน P&amp;L...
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
          <RefreshCw className="h-3.5 w-3.5" /> ลองใหม่อีกครั้ง
        </button>
      </div>
    );
  }

  if (!data) return null;

  const branchLabel =
    data.selectedBranch?.name ??
    `ทุกสาขาที่มีสิทธิ์ (${data.branches.length} สาขา)`;

  return (
    <div className="space-y-5">
      {/* Subtle in-flight loading bar when switching month/branch */}
      {loading && (
        <div className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          กำลังอัปเดตข้อมูล...
        </div>
      )}

      {/* 1.0 Generalized Capex Section (shows for any selected branch with Capex rows) */}
      {data.capexSummary && data.selectedBranch && (
        <CapexTrackerCard
          branchId={data.selectedBranch.id}
          branchName={data.selectedBranch.name}
          summary={data.capexSummary}
        />
      )}

      {/* 1.1 Smart Financial Insights Banner */}
      <SmartInsightsBanner data={data} />

      {/* 1.2 Top 4 Hero KPI Cards */}
      <KpiHeroGrid data={data} />

      {/* 1.3 Restored Multi-Shareholder Profit Split Table */}
      <ShareholderSplitCard
        rows={data.shareholderSplit}
        branchLabel={branchLabel}
        currentUserId={data.user.id}
      />

      {/* 1.4 Multi-Branch Comparative Performance Matrix */}
      {showBranchMatrix && data.branchMatrix.length > 1 && (
        <BranchMatrixGrid
          items={data.branchMatrix}
          onSelectBranch={setSelectedBranch}
        />
      )}

      {/* 1.5 Growth Comparison Bar (MoM / YoY / Trailing 12m) */}
      <GrowthComparisonBar growth={data.growth} />

      {/* 1.6 Recharts Grid (Sales Channels Donut, Expense Donut, Actual vs Budget Bar) */}
      <PnlChartsGrid
        channels={data.channels}
        expenseBreakdown={data.expenseBreakdown}
        totalRevenue={data.financials.revenue}
        isDark={theme === 'dark'}
      />

      {/* 1.7 Expense Breakdown Table */}
      <ExpenseBreakdownTable items={data.expenseBreakdown} />
    </div>
  );
}
