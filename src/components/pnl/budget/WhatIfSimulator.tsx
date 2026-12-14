'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, Zap } from 'lucide-react';
import { calculateWhatIfSimulation } from '@/lib/pnl/calculations';
import type { OperatingExpenseCategoryCode } from '@/lib/pnl/constants';
import { baht, cn, pct } from '../format';

interface WhatIfSimulatorProps {
  referenceRevenue: number;
  originalProfit: number;
  actualsByCategory: Record<OperatingExpenseCategoryCode, number>;
  resetKey: string;
}

interface SimSliderConfig {
  key: OperatingExpenseCategoryCode;
  label: string;
  max: number;
  step: number;
  tip: string;
}

// 4 real operating expense reduction levers (replaces broken legacy `utilities` with real `fixed_cost`)
const SIM_SLIDERS: readonly SimSliderConfig[] = [
  {
    key: 'raw_material',
    label: 'ลดค่าวัตถุดิบ (RM)',
    max: 20,
    step: 0.5,
    tip: 'คุมสัดส่วนของเสีย (Yield) เจรจาราคาวัตถุดิบหลัก (ไก่สด/น้ำมันทอด/แป้ง)',
  },
  {
    key: 'packaging',
    label: 'ลดค่าบรรจุภัณฑ์ (Packaging)',
    max: 30,
    step: 1,
    tip: 'สั่งผลิตกล่อง/ถุงล็อตใหญ่หรือปรับสเปกกล่องให้คุ้มค่าต่อออเดอร์มากขึ้น',
  },
  {
    key: 'fixed_cost',
    label: 'ประหยัดต้นทุนคงที่ / ค่าน้ำไฟแก๊ส (Fixed Cost)',
    max: 15,
    step: 0.5,
    tip: 'ตั้งเวลาปิดเตาทอด/แอร์ช่วงนอกเวลาขาย ควบคุมการใช้แก๊สและน้ำมันรถส่งของ',
  },
  {
    key: 'marketing',
    label: 'ลดงบโฆษณาเดลิเวอรี (Marketing)',
    max: 25,
    step: 1,
    tip: 'โฟกัสแคมเปญที่ ROAS สูงและกระตุ้นลูกค้าซ้ำผ่านหน้าร้าน / LINE OA',
  },
];

export function WhatIfSimulator({
  referenceRevenue,
  originalProfit,
  actualsByCategory,
  resetKey,
}: WhatIfSimulatorProps) {
  const [reductions, setReductions] = useState<
    Partial<Record<OperatingExpenseCategoryCode, number>>
  >({});

  useEffect(() => {
    setReductions({});
  }, [resetKey]);

  const sim = useMemo(
    () =>
      calculateWhatIfSimulation({
        currentRevenue: referenceRevenue,
        currentProfit: originalProfit,
        categorySums: actualsByCategory,
        reductionsPct: reductions,
      }),
    [referenceRevenue, originalProfit, actualsByCategory, reductions]
  );

  const hasChanges = Object.values(reductions).some((v) => (v ?? 0) > 0);

  return (
    <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300">
            <Zap className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              ตัวจำลองความคุ้มค่า (What-If Profit Simulator)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              ทดลองลดต้นทุนแต่ละหมวดเพื่อคำนวณกำไรสุทธิที่เพิ่มขึ้นทันที
            </p>
          </div>
        </div>

        {hasChanges && (
          <button
            type="button"
            onClick={() => setReductions({})}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            รีเซ็ต
          </button>
        )}
      </div>

      {/* 4 Summary Metric Cards */}
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            ยอดขายอ้างอิง
          </div>
          <div className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
            {baht(sim.referenceRevenue)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            กำไรเดิม ({pct(sim.originalMargin)})
          </div>
          <div
            className={cn(
              'mt-1 text-lg font-extrabold',
              sim.originalProfit < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-900 dark:text-white'
            )}
          >
            {baht(sim.originalProfit)}
          </div>
        </div>

        <div className="rounded-2xl border border-amber-300/80 bg-amber-50/70 p-3 dark:border-amber-500/30 dark:bg-amber-500/10">
          <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">
            กำไรจำลองใหม่ ({pct(sim.simulatedMargin)})
          </div>
          <div className="mt-1 text-lg font-extrabold text-amber-600 dark:text-amber-400">
            {baht(sim.simulatedProfit)}
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
            กำไรเพิ่มขึ้นสุทธิ
          </div>
          <div className="mt-1 text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
            +{baht(sim.totalSavings)}
          </div>
        </div>
      </div>

      {/* 4 Reduction Sliders */}
      <div className="mt-5 space-y-4">
        <h3 className="text-xs font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          ทดลองปรับลดค่าใช้จ่าย (% จากยอดจ่ายจริงเดือนนี้)
        </h3>

        {SIM_SLIDERS.map((s) => {
          const val = reductions[s.key] ?? 0;
          const baseAmt = actualsByCategory[s.key] ?? 0;
          const savedAmt = sim.savingsByCategory[s.key] ?? 0;
          return (
            <div
              key={s.key}
              className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 sm:text-sm dark:text-slate-100">
                  {s.label}
                </span>
                <div className="flex items-center gap-2">
                  {savedAmt > 0 && (
                    <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                      +{baht(savedAmt)}
                    </span>
                  )}
                  <span className="min-w-[46px] text-right text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                    -{val.toFixed(s.step < 1 ? 1 : 0)}%
                  </span>
                </div>
              </div>

              <input
                type="range"
                min={0}
                max={s.max}
                step={s.step}
                value={val}
                onChange={(e) =>
                  setReductions((prev) => ({
                    ...prev,
                    [s.key]: parseFloat(e.target.value) || 0,
                  }))
                }
                className="mt-2.5 h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-emerald-500 dark:bg-slate-700"
              />

              <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>{s.tip}</span>
                <span className="shrink-0 font-semibold">
                  ฐาน {baht(baseAmt)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
