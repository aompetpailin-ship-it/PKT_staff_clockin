'use client';

import React from 'react';
import {
  AlertTriangle,
  Award,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { TARGET_NET_MARGIN_PCT } from '@/lib/pnl/constants';
import { baht, cn, formatMonthLabel, pct, signedPct } from '../format';
import type { DashboardApiData } from '../types';

interface SmartInsightsBannerProps {
  data: DashboardApiData;
}

export function SmartInsightsBanner({ data }: SmartInsightsBannerProps) {
  const { financials, growth, insights, monthYear } = data;

  const statusMeta =
    insights.overallStatus === 'strong'
      ? {
          text: 'สถานะภาพรวม: ทำกำไรได้ดีเยี่ยม',
          dot: 'bg-emerald-500',
          pill: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30',
        }
      : insights.overallStatus === 'watch'
        ? {
            text: 'สถานะภาพรวม: มีกำไรสุทธิ (เฝ้าระวังต้นทุน)',
            dot: 'bg-amber-500',
            pill: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30',
          }
        : {
            text: 'สถานะภาพรวม: ขาดทุนสุทธิ (เร่งแก้ไข)',
            dot: 'bg-rose-500',
            pill: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
          };

  const marginDesc =
    financials.netMargin >= 25
      ? `สูงกว่าเป้า ${TARGET_NET_MARGIN_PCT}% (+${(financials.netMargin - TARGET_NET_MARGIN_PCT).toFixed(1)}%) ดีเยี่ยม`
      : financials.netMargin >= TARGET_NET_MARGIN_PCT
        ? `บรรลุเป้าหมายขั้นต่ำ ${TARGET_NET_MARGIN_PCT}% อยู่ในเกณฑ์ดี`
        : financials.netMargin > 0
          ? `ต่ำกว่าเป้า ${TARGET_NET_MARGIN_PCT}% อีก ${(TARGET_NET_MARGIN_PCT - financials.netMargin).toFixed(1)}%`
          : 'ขาดทุนสุทธิ ต้องเร่งตรวจสอบต้นทุน';

  const topExp = insights.topExpense;
  const topExpDesc = topExp
    ? `จ่ายจริง ${baht(topExp.actualVal)} • ${
        topExp.variance > 0
          ? `เกินเป้า ${baht(topExp.variance)}`
          : `อยู่ในงบ (เหลือ ${baht(Math.abs(topExp.variance))})`
      }`
    : 'ยังไม่มีข้อมูลรายจ่าย';

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white shadow-sm">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              สรุปภาพรวมและวิเคราะห์สุขภาพทางการเงิน (Smart Financial Insights)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              วิเคราะห์ข้อมูลอัตโนมัติประจำเดือน {formatMonthLabel(monthYear)} (ฐาน {growth.daysInPeriod} วัน)
            </p>
          </div>
        </div>

        <div
          className={cn(
            'inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold',
            statusMeta.pill
          )}
        >
          <span className={cn('h-2 w-2 rounded-full', statusMeta.dot)} />
          <span>{statusMeta.text}</span>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* 1. Net Margin */}
        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              ความสามารถทำกำไร (Margin)
            </span>
            <Target className="h-4 w-4 text-indigo-500" />
          </div>
          <div
            className={cn(
              'mt-1.5 text-xl font-extrabold',
              financials.netMargin >= TARGET_NET_MARGIN_PCT
                ? 'text-emerald-600 dark:text-emerald-400'
                : financials.netMargin > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
            )}
          >
            {pct(financials.netMargin)}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {marginDesc}
          </p>
        </div>

        {/* 2. Revenue Momentum */}
        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              โมเมนตัมยอดขาย (Revenue)
            </span>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </div>
          <div
            className={cn(
              'mt-1.5 text-xl font-extrabold',
              growth.momRevenuePct === null
                ? 'text-slate-800 dark:text-slate-100'
                : growth.momRevenuePct >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
            )}
          >
            {growth.momRevenuePct !== null
              ? `${signedPct(growth.momRevenuePct)} MoM`
              : baht(financials.revenue)}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            เฉลี่ย {baht(growth.dailyAvgRevenue)} / วัน ({financials.incomeCount} รายการรับ)
          </p>
        </div>

        {/* 3. Top Performer */}
        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              สาขาเด่นประจำรอบ (Top Performer)
            </span>
            <Award className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-1.5 truncate text-lg font-extrabold text-slate-900 dark:text-white">
            {insights.topBranch?.branchName ?? '-'}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {insights.topBranch
              ? `ยอดขาย ${baht(insights.topBranch.revenue)} (กำไร ${pct(insights.topBranch.netMargin)})`
              : 'ไม่มีข้อมูลเปรียบเทียบ'}
          </p>
        </div>

        {/* 4. Cost Watch */}
        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              ต้นทุนที่ต้องเฝ้าระวัง (Cost Watch)
            </span>
            <AlertTriangle className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-1.5 truncate text-lg font-extrabold text-slate-900 dark:text-white">
            {topExp
              ? `${topExp.categoryName} (${pct(topExp.actualPctOfRevenue)})`
              : '-'}
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            {topExpDesc}
          </p>
        </div>
      </div>
    </section>
  );
}
