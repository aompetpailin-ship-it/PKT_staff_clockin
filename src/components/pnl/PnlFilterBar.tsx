'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  MapPin,
  Moon,
  Printer,
  Sun,
} from 'lucide-react';
import { usePnlContext } from './PnlContext';
import { cn, formatMonthLabel } from './format';

export function PnlFilterBar() {
  const pathname = usePathname();
  const {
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
  } = usePnlContext();

  const isDashboard = pathname === '/pnl';
  const isIntelligence = pathname === '/pnl/intelligence';

  const currentIdx = months.indexOf(selectedMonth);
  const canStepPrev = currentIdx !== -1 && currentIdx < months.length - 1;
  const canStepNext = currentIdx > 0;

  const printHref = `/pnl/print?branch=${encodeURIComponent(selectedBranch)}&month=${encodeURIComponent(selectedMonth)}`;

  return (
    <div className="flex flex-wrap items-end gap-2.5 rounded-2xl border border-slate-200/80 bg-white/90 p-3 shadow-sm backdrop-blur dark:border-slate-700/80 dark:bg-slate-800/80">
      {/* Branch selector */}
      <div className="flex flex-col gap-1 min-w-[165px] flex-1 sm:flex-initial">
        <label
          htmlFor="pnl-filter-branch"
          className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          <MapPin className="h-3.5 w-3.5 text-amber-500" />
          สาขา
        </label>
        <select
          id="pnl-filter-branch"
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
          className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
        >
          {branches.length > 1 && (
            <option value="all">ทุกสาขาที่มีสิทธิ์ ({branches.length} สาขา)</option>
          )}
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      {/* Month selector + stepper (hidden on Intelligence which has its own 6m/12m/all lookback) */}
      {!isIntelligence && (
        <div className="flex flex-col gap-1 min-w-[205px] flex-1 sm:flex-initial">
          <label
            htmlFor="pnl-filter-month"
            className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400"
          >
            <Calendar className="h-3.5 w-3.5 text-indigo-500" />
            ประจำเดือน
          </label>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => stepMonth(-1)}
              disabled={!canStepPrev}
              title="เดือนก่อนหน้า"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <select
              id="pnl-filter-month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="h-9 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-sm font-medium text-slate-800 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100"
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => stepMonth(1)}
              disabled={!canStepNext}
              title="เดือนถัดไป"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="flex flex-wrap items-center gap-2 ml-auto">
        {isDashboard && branches.length > 1 && (
          <button
            type="button"
            onClick={toggleBranchMatrix}
            className={cn(
              'inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition',
              showBranchMatrix
                ? 'border-indigo-500/40 bg-indigo-50 text-indigo-700 dark:border-indigo-400/40 dark:bg-indigo-500/20 dark:text-indigo-200'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-700'
            )}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>Matrix สาขา</span>
          </button>
        )}

        <Link
          href={printHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Printer className="h-3.5 w-3.5 text-rose-500" />
          <span>พิมพ์ PDF</span>
        </Link>

        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'สลับเป็นธีมสว่าง' : 'สลับเป็นธีมมืด'}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden md:inline">Light</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5 text-indigo-500" />
              <span className="hidden md:inline">Dark</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
