'use client';

import React from 'react';
import { Activity, ArrowRightCircle, LayoutGrid, Store } from 'lucide-react';
import type { BranchMatrixItem, GrowthMetrics } from '@/lib/pnl/calculations';
import { baht, cn, pct, signedPct } from '../format';

interface BranchMatrixGridProps {
  items: BranchMatrixItem[];
  onSelectBranch: (branchId: string) => void;
}

export function BranchMatrixGrid({
  items,
  onSelectBranch,
}: BranchMatrixGridProps) {
  if (items.length === 0) return null;

  const totalChainRevenue = items.reduce((s, i) => s + i.revenue, 0);

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
            <LayoutGrid className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              ตารางเปรียบเทียบผลประกอบการรายสาขา (Branch Performance Matrix)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              เปรียบเทียบยอดขาย ต้นทุน กำไรสุทธิ และส่วนแบ่งรายได้แต่ละสาขาแบบ Real-time
            </p>
          </div>
        </div>
        <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
          {items.length} สาขา • รวม {baht(totalChainRevenue)}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {items.map((item) => {
          const isOpening = item.status.toUpperCase() === 'OPENING';
          const marginColor =
            item.netMargin >= 20
              ? 'text-emerald-600 dark:text-emerald-400'
              : item.netMargin >= 10
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-rose-600 dark:text-rose-400';

          return (
            <div
              key={item.branchId}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 transition hover:border-indigo-300 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-indigo-500/50"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-extrabold text-slate-900 dark:text-white">
                    <Store className="h-4 w-4 text-indigo-500" />
                    <span className="truncate text-sm">{item.branchName}</span>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold',
                      isOpening
                        ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                        : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                    )}
                  >
                    {isOpening ? 'สาขาใหม่' : 'เปิดบริการ'}
                  </span>
                </div>

                <div className="mt-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">ยอดขายรวม</span>
                    <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                      {baht(item.revenue)}
                    </span>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>ส่วนแบ่งรายได้</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {pct(item.revenueSharePct)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-purple-500"
                        style={{
                          width: `${Math.min(100, Math.max(0, item.revenueSharePct))}%`,
                        }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-slate-500 dark:text-slate-400">รายจ่ายดำเนินงาน</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      {baht(item.operatingExpense)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">กำไรสุทธิ</span>
                    <span className={cn('font-extrabold', marginColor)}>
                      {baht(item.netProfit)} ({pct(item.netMargin)})
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">ช่องทางเด่น</span>
                    <span className="font-bold text-indigo-600 dark:text-indigo-400">
                      {item.topChannelName}
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onSelectBranch(item.branchId)}
                className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-white py-2 text-xs font-bold text-indigo-600 transition hover:bg-indigo-600 hover:text-white dark:border-indigo-500/30 dark:bg-slate-900 dark:text-indigo-300 dark:hover:bg-indigo-600 dark:hover:text-white"
              >
                <ArrowRightCircle className="h-3.5 w-3.5" />
                <span>เจาะลึกเฉพาะสาขานี้</span>
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function GrowthComparisonBar({ growth }: { growth: GrowthMetrics }) {
  const valueClass = (v: number | null) =>
    v === null
      ? 'text-slate-400'
      : v > 0
        ? 'text-emerald-600 dark:text-emerald-400'
        : v < 0
          ? 'text-rose-600 dark:text-rose-400'
          : 'text-slate-500';

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
        <Activity className="h-4 w-4 text-indigo-500" />
        <span>การวิเคราะห์การเติบโตและเปรียบเทียบข้อมูลย้อนหลัง (MoM / YoY / 12 เดือน)</span>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {/* MoM */}
        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
            เทียบกับเดือนที่แล้ว (MoM)
          </div>
          <div className="mt-2 flex items-center justify-between gap-4 text-sm">
            <div>
              <span className="text-xs text-slate-500">ยอดขาย: </span>
              <span className={cn('font-extrabold', valueClass(growth.momRevenuePct))}>
                {growth.momRevenuePct === null ? 'ไม่มีข้อมูล' : signedPct(growth.momRevenuePct)}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500">กำไรสุทธิ: </span>
              <span className={cn('font-extrabold', valueClass(growth.momProfitPct))}>
                {growth.momProfitPct === null ? 'ไม่มีข้อมูล' : signedPct(growth.momProfitPct)}
              </span>
            </div>
          </div>
        </div>

        {/* YoY */}
        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
            เทียบกับช่วงเดียวกันปีที่แล้ว (YoY)
          </div>
          <div className="mt-2 flex items-center justify-between gap-4 text-sm">
            <div>
              <span className="text-xs text-slate-500">ยอดขาย: </span>
              <span className={cn('font-extrabold', valueClass(growth.yoyRevenuePct))}>
                {growth.yoyRevenuePct === null ? 'ไม่มีข้อมูล' : signedPct(growth.yoyRevenuePct)}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500">กำไรสุทธิ: </span>
              <span className={cn('font-extrabold', valueClass(growth.yoyProfitPct))}>
                {growth.yoyProfitPct === null ? 'ไม่มีข้อมูล' : signedPct(growth.yoyProfitPct)}
              </span>
            </div>
          </div>
        </div>

        {/* Trailing 12m */}
        <div className="rounded-2xl border border-amber-200/70 bg-amber-50/60 p-3.5 dark:border-amber-500/25 dark:bg-amber-500/10">
          <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
            ข้อมูลรวมย้อนหลัง 12 เดือนล่าสุด
          </div>
          <div className="mt-2 flex items-center justify-between gap-4 text-sm">
            <div>
              <span className="text-xs text-slate-500 dark:text-slate-400">รายได้สะสม: </span>
              <span className="font-extrabold text-amber-700 dark:text-amber-300">
                {baht(growth.cumulativeRevenue12m)}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 dark:text-slate-400">กำไรสะสม: </span>
              <span className="font-extrabold text-amber-700 dark:text-amber-300">
                {baht(growth.cumulativeProfit12m)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
