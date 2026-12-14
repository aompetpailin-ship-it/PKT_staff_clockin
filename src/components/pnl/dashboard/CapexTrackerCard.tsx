'use client';

import React, { useState } from 'react';
import { HardHat, Receipt, Users } from 'lucide-react';
import type { CapexSummary } from '@/lib/pnl/calculations';
import { baht, cn, pct } from '../format';
import { CapexLedgerModal } from './CapexLedgerModal';

interface CapexTrackerCardProps {
  branchId: string;
  branchName: string;
  summary: CapexSummary;
}

const BUCKET_ACCENTS: Record<string, string> = {
  kitchen: 'text-emerald-600 dark:text-emerald-400',
  structure: 'text-amber-600 dark:text-amber-400',
  deposit: 'text-purple-600 dark:text-purple-400',
  other: 'text-sky-600 dark:text-sky-400',
};

export function CapexTrackerCard({
  branchId,
  branchName,
  summary,
}: CapexTrackerCardProps) {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <section className="rounded-3xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-white to-indigo-50/60 p-5 shadow-sm dark:border-blue-500/30 dark:from-blue-950/50 dark:via-slate-900 dark:to-indigo-950/40">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blue-200/60 pb-4 dark:border-blue-500/20">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-600/15 text-blue-600 dark:bg-blue-500/25 dark:text-blue-300">
              <HardHat className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  บัญชีเงินลงทุนเปิดร้าน &amp; ค่าก่อสร้าง ({branchName})
                </h2>
                <span className="rounded-lg bg-blue-600/15 px-2 py-0.5 text-[11px] font-bold text-blue-700 dark:bg-blue-500/25 dark:text-blue-300">
                  แยกจาก P&amp;L ดำเนินงาน
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                รวม {summary.itemCount} รายการ
                {summary.dateRange.start && summary.dateRange.end
                  ? ` (${summary.dateRange.start} ถึง ${summary.dateRange.end})`
                  : ''}{' '}
                • แบ่งเงินลงขันตามสัดส่วนหุ้นจริงของแต่ละท่าน
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700"
          >
            <Receipt className="h-4 w-4" />
            <span>ดูรายการค่าก่อสร้าง ({summary.itemCount} รายการ)</span>
          </button>
        </div>

        {/* Total + 4 Mutually Exclusive Category Buckets */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-2xl border border-blue-200 bg-white/90 p-3.5 dark:border-blue-500/30 dark:bg-slate-800/70">
            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              เงินลงทุนรวม (Total Capex)
            </div>
            <div className="mt-1 text-xl font-extrabold text-blue-600 dark:text-blue-400">
              {baht(summary.totalCapex)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {summary.shareholderContributions.length} ผู้ถือหุ้นร่วมลงทุน
            </div>
          </div>

          {summary.buckets.map((bucket) => (
            <div
              key={bucket.subCategory}
              className="rounded-2xl border border-slate-200/80 bg-white/80 p-3.5 dark:border-slate-700/80 dark:bg-slate-800/50"
            >
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                {bucket.label}
              </div>
              <div
                className={cn(
                  'mt-1 text-lg font-extrabold',
                  BUCKET_ACCENTS[bucket.subCategory] || 'text-slate-900 dark:text-white'
                )}
              >
                {baht(bucket.amount)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {bucket.count} รายการ • {pct(bucket.sharePct)}
              </div>
            </div>
          ))}
        </div>

        {/* Proportional Shareholder Capex Contributions */}
        {summary.shareholderContributions.length > 0 && (
          <div className="mt-4 rounded-2xl border border-slate-200/70 bg-white/80 p-3.5 dark:border-slate-700/70 dark:bg-slate-800/50">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
              <Users className="h-4 w-4 text-blue-500" />
              <span>ส่วนแบ่งเงินลงขันตามสัดส่วนหุ้นจริง (Proportional Capex Split)</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {summary.shareholderContributions.map((sh) => (
                <div
                  key={sh.userId}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900/70"
                >
                  <span className="font-bold text-slate-800 dark:text-slate-100">
                    {sh.displayName}
                  </span>
                  <span className="rounded-md bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                    {sh.sharePercent}%
                  </span>
                  <span className="font-extrabold text-slate-900 dark:text-white">
                    {baht(sh.contributionAmount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Payback Progress Bar */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/70 bg-white/80 px-4 py-3 dark:border-slate-700/70 dark:bg-slate-800/50">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              ความคืบหน้าการคืนทุนสะสม:
            </span>
            <span
              className={cn(
                'font-extrabold',
                summary.cumulativeOperatingProfit >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              )}
            >
              กำไรดำเนินงานสะสม {baht(summary.cumulativeOperatingProfit)}
            </span>
            {summary.remainingToPayback > 0 && (
              <span className="text-slate-500 dark:text-slate-400">
                (คงเหลือ {baht(summary.remainingToPayback)})
              </span>
            )}
          </div>

          <div className="flex min-w-[220px] max-w-sm flex-1 items-center gap-3">
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-500 transition-all"
                style={{ width: `${Math.min(100, Math.max(0, summary.paybackPct))}%` }}
              />
            </div>
            <span className="text-xs font-extrabold text-blue-600 dark:text-blue-400">
              {pct(summary.paybackPct)}
            </span>
          </div>
        </div>
      </section>

      <CapexLedgerModal
        branchId={branchId}
        branchName={branchName}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
      />
    </>
  );
}
