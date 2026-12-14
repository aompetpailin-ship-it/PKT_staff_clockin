'use client';

import React from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  DollarSign,
  Minus,
  Percent,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { TARGET_NET_MARGIN_PCT } from '@/lib/pnl/constants';
import { baht, cn, pct } from '../format';
import type { DashboardApiData } from '../types';

interface KpiHeroGridProps {
  data: DashboardApiData;
}

function TrendBadge({
  value,
  suffix = '%',
  invertGood = false,
}: {
  value: number | null;
  suffix?: string;
  invertGood?: boolean;
}) {
  if (value === null) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-slate-400">
        <Minus className="h-3.5 w-3.5" /> ไม่มีข้อมูลเดือนก่อน
      </span>
    );
  }
  const isPositive = value > 0;
  const isGood = invertGood ? value <= 0 : value >= 0;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-lg px-2 py-0.5 text-xs font-bold',
        value === 0
          ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
          : isGood
            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
            : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
      )}
    >
      {isPositive ? (
        <ArrowUpRight className="h-3.5 w-3.5" />
      ) : value < 0 ? (
        <ArrowDownRight className="h-3.5 w-3.5" />
      ) : (
        <Minus className="h-3.5 w-3.5" />
      )}
      {Math.abs(value).toFixed(1)}
      {suffix}
    </span>
  );
}

export function KpiHeroGrid({ data }: KpiHeroGridProps) {
  const { financials, growth, userShare } = data;

  // Exact percentage label: shows "(0%)" cleanly when 0%, never falls back to 100%!
  const shareLabelSuffix =
    userShare.percentage !== null ? ` (${userShare.percentage}%)` : ' (รวมทุกสาขา)';

  const marginBarWidth = Math.min(100, Math.max(0, financials.netMargin * 2));
  const marginBarColor =
    financials.netMargin >= TARGET_NET_MARGIN_PCT
      ? 'from-emerald-500 to-teal-400'
      : financials.netMargin >= 10
        ? 'from-amber-500 to-yellow-400'
        : 'from-rose-500 to-pink-500';

  return (
    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {/* 1. Revenue */}
      <div className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              รายรับรวม (Revenue)
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {baht(financials.revenue)}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendBadge value={growth.momRevenuePct} />
              <span className="text-[11px] text-slate-400">MoM</span>
            </div>
            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              เฉลี่ย {baht(growth.dailyAvgRevenue)} / วัน
            </span>
          </div>
        </div>
        <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          ส่วนแบ่งรายได้ของคุณ{shareLabelSuffix}:{' '}
          <span className="font-bold text-amber-600 dark:text-amber-400">
            {baht(userShare.revenue)}
          </span>
        </div>
      </div>

      {/* 2. Operating Expense */}
      <div className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              รายจ่ายดำเนินงาน (Expense)
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
              <TrendingDown className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {baht(financials.operatingExpense)}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendBadge value={growth.momExpensePct} invertGood />
              <span className="text-[11px] text-slate-400">MoM</span>
            </div>
            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {pct(financials.expenseRatio)} ของรายรับ
            </span>
          </div>
        </div>
        <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          ภาระรายจ่ายตามสิทธิ์{shareLabelSuffix}:{' '}
          <span className="font-bold text-amber-600 dark:text-amber-400">
            {baht(userShare.expense)}
          </span>
        </div>
      </div>

      {/* 3. Net Profit */}
      <div className="flex flex-col justify-between rounded-3xl border border-amber-300/80 bg-gradient-to-br from-amber-50/80 via-white to-orange-50/40 p-5 shadow-sm dark:border-amber-500/40 dark:from-amber-950/30 dark:via-slate-900 dark:to-slate-900">
        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
              กำไรสุทธิ (Net Profit)
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              <DollarSign className="h-4 w-4" />
            </div>
          </div>
          <div
            className={cn(
              'mt-2 text-2xl font-extrabold tracking-tight',
              financials.netProfit < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-amber-600 dark:text-amber-400'
            )}
          >
            {baht(financials.netProfit)}
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <TrendBadge value={growth.momProfitPct} />
              <span className="text-[11px] text-slate-400">MoM</span>
            </div>
            <span
              className={cn(
                'rounded-lg px-2 py-0.5 text-[11px] font-bold',
                financials.netProfit > 0
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                  : financials.netProfit === 0
                    ? 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                    : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
              )}
            >
              {financials.netProfit > 0
                ? 'กำไรแข็งแกร่ง'
                : financials.netProfit === 0
                  ? 'จุดคุ้มทุน'
                  : 'ขาดทุนสุทธิ'}
            </span>
          </div>
        </div>
        <div className="mt-4 border-t border-amber-200/70 pt-3 text-xs font-semibold text-slate-700 dark:border-amber-500/20 dark:text-slate-300">
          ส่วนแบ่งกำไรสุทธิของคุณ{shareLabelSuffix}:{' '}
          <span className="font-extrabold text-amber-600 dark:text-amber-400">
            {baht(userShare.profit)}
          </span>
        </div>
      </div>

      {/* 4. Net Margin Gauge */}
      <div className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              อัตรากำไรสุทธิ (Net Margin)
            </span>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <Percent className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {pct(financials.netMargin)}
          </div>
          {/* Margin gauge: 50% margin = 100% bar width; target marker at 20% (=40% position) */}
          <div className="mt-3">
            <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className={cn('h-full rounded-full bg-gradient-to-r transition-all', marginBarColor)}
                style={{ width: `${marginBarWidth}%` }}
              />
              <div
                title={`เป้าหมายขั้นต่ำ ${TARGET_NET_MARGIN_PCT}%`}
                className="absolute inset-y-0 w-0.5 bg-slate-900/70 dark:bg-white/80"
                style={{ left: `${TARGET_NET_MARGIN_PCT * 2}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px]">
              <span
                className={cn(
                  'font-semibold',
                  financials.netMargin >= TARGET_NET_MARGIN_PCT
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                )}
              >
                {financials.netMargin >= TARGET_NET_MARGIN_PCT
                  ? `สูงกว่าเป้า +${(financials.netMargin - TARGET_NET_MARGIN_PCT).toFixed(1)}%`
                  : `ต่ำกว่าเป้า -${(TARGET_NET_MARGIN_PCT - financials.netMargin).toFixed(1)}%`}
              </span>
              <TrendBadge value={growth.momMarginDeltaPp} suffix=" pp" />
            </div>
          </div>
        </div>
        <div className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          เป้าหมายขั้นต่ำ:{' '}
          <span className="font-bold text-indigo-600 dark:text-indigo-400">
            {TARGET_NET_MARGIN_PCT}%
          </span>
          {financials.capexTotal > 0 && (
            <span className="ml-2 text-[11px] text-blue-600 dark:text-blue-400">
              (ไม่รวม Capex {baht(financials.capexTotal)})
            </span>
          )}
        </div>
      </div>
    </section>
  );
}
