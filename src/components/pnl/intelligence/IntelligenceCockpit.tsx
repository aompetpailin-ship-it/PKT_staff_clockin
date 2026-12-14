'use client';

import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Award,
  Bike,
  CheckCircle2,
  Compass,
  Info,
  LineChart as LineChartIcon,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Store,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { HealthGrade, IntelligenceRange } from '@/lib/pnl/calculations';
import { useApi } from '../api';
import { usePnlContext } from '../PnlContext';
import { baht, cn, compactBaht, pct, signedPct } from '../format';
import type { IntelligenceApiData } from '../types';

function gradeBadgeClass(grade: HealthGrade): string {
  if (grade === 'A+' || grade === 'A') {
    return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300';
  }
  if (grade === 'B+' || grade === 'B') {
    return 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300';
  }
  return 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300';
}

export function IntelligenceCockpit() {
  const { user, selectedBranch, theme } = usePnlContext();
  const [range, setRange] = useState<IntelligenceRange>('6m');
  const [includeCapex, setIncludeCapex] = useState(false);

  const apiUrl = user
    ? `/api/pnl/intelligence?branch=${encodeURIComponent(
        selectedBranch
      )}&range=${range}&includeCapex=${includeCapex ? 'true' : 'false'}`
    : null;

  const { data, loading, error, refetch } = useApi<IntelligenceApiData>(apiUrl);

  const isDark = theme === 'dark';
  const axisColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? 'rgba(148,163,184,0.12)' : 'rgba(148,163,184,0.25)';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#e2e8f0',
    borderRadius: '12px',
    fontSize: '12px',
    color: isDark ? '#f8fafc' : '#0f172a',
  };

  return (
    <div className="space-y-5">
      {/* Strategic Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 text-white">
            <Compass className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-extrabold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
              Executive Cockpit
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              กรอบเวลาที่เลือก:{' '}
              <strong>
                {data?.selectedMonths.length ?? 0} เดือนที่มีข้อมูลจริง
              </strong>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Include Capex toggle (Default OFF so Capex never distorts operating P&L) */}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              checked={includeCapex}
              onChange={(e) => setIncludeCapex(e.target.checked)}
              className="h-4 w-4 rounded accent-indigo-600"
            />
            <span>รวม Capex ในกราฟ/เกรด</span>
          </label>

          {/* Lookback Range Selector */}
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { key: '6m', label: '6 เดือนล่าสุด' },
                { key: '12m', label: '12 เดือนล่าสุด' },
                { key: 'all', label: 'ทั้งหมด' },
              ] as const
            ).map((btn) => (
              <button
                key={btn.key}
                type="button"
                onClick={() => setRange(btn.key)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-bold transition',
                  range === btn.key
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                )}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && !data ? (
        <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3 rounded-3xl border border-slate-200 bg-white p-10 dark:border-slate-800 dark:bg-slate-900">
          <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
          <p className="text-sm font-semibold text-slate-500">
            กำลังประมวลผลข้อมูลเชิงกลยุทธ์ผู้บริหาร...
          </p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-rose-200 bg-rose-50/70 p-8 text-center dark:border-rose-500/30 dark:bg-rose-500/10">
          <AlertCircle className="h-7 w-7 text-rose-500" />
          <p className="text-sm font-bold text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={refetch}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" /> ลองใหม่
          </button>
        </div>
      ) : !data ? null : (
        <>
          {/* Top 4 Executive Metric Pills */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* 1. Health Score */}
            <div className="flex items-center gap-3.5 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  คะแนนสุขภาพธุรกิจ (Health Score)
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
                    {data.headline.avgHealthScore}/100
                  </span>
                  <span
                    className={cn(
                      'rounded-lg px-2 py-0.5 text-xs font-extrabold',
                      gradeBadgeClass(data.headline.avgGrade)
                    )}
                  >
                    เกรด {data.headline.avgGrade}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  ประเมินจากกำไร วินัยงบ จุดคุ้มทุน ช่องทาง
                </div>
              </div>
            </div>

            {/* 2. Safety Margin */}
            <div className="flex items-center gap-3.5 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
                <Activity className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  ระยะปลอดภัยขาดทุน (Safety Margin)
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span
                    className={cn(
                      'text-xl font-extrabold',
                      data.headline.overallSafetyMarginPct >= 0
                        ? 'text-indigo-600 dark:text-indigo-400'
                        : 'text-rose-600 dark:text-rose-400'
                    )}
                  >
                    {signedPct(data.headline.overallSafetyMarginPct)}
                  </span>
                  <span
                    className={cn(
                      'rounded-lg px-2 py-0.5 text-[11px] font-bold',
                      data.headline.overallSafetyMarginPct >= 0
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                        : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                    )}
                  >
                    {data.headline.overallSafetyMarginPct >= 0 ? 'ปลอดภัย' : 'เฝ้าระวัง'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  ยอดขายเฉลี่ยรายวันเทียบจุดคุ้มทุน
                </div>
              </div>
            </div>

            {/* 3. Dynamic Top Profitable Channel */}
            <div className="flex items-center gap-3.5 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300">
                <Store className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  ช่องทางทำกำไรสุทธิสูงสุด
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="truncate text-lg font-extrabold text-amber-600 dark:text-amber-400">
                    {data.headline.topProfitableChannel.name.split(' (')[0]}
                  </span>
                  <span className="shrink-0 rounded-lg bg-amber-50 px-2 py-0.5 text-xs font-extrabold text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
                    {pct(data.headline.topProfitableChannel.netTakeHomePct)}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  รับสุทธิประมาณ {baht(data.headline.topProfitableChannel.estimatedNetRevenue)}
                </div>
              </div>
            </div>

            {/* 4. YoY / MoM Revenue Growth */}
            <div className="flex items-center gap-3.5 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-purple-100 text-purple-600 dark:bg-purple-500/20 dark:text-purple-300">
                <TrendingUp className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  อัตราการเติบโตยอดขาย (
                  {data.headline.growthComparisonMode === 'yoy'
                    ? 'YoY'
                    : data.headline.growthComparisonMode === 'mom'
                      ? 'MoM'
                      : 'N/A'}
                  )
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-xl font-extrabold text-purple-600 dark:text-purple-400">
                    {data.headline.yoyGrowthPct !== null
                      ? signedPct(data.headline.yoyGrowthPct)
                      : 'ไม่มีข้อมูล'}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  {data.headline.growthComparisonMode === 'yoy'
                    ? 'เทียบเดือนเดียวกันปีก่อน'
                    : data.headline.growthComparisonMode === 'mom'
                      ? 'เทียบกับเดือนก่อนหน้า (ยังไม่มีข้อมูลปีก่อน)'
                      : 'ต้องการข้อมูลอย่างน้อย 2 เดือน'}
                </div>
              </div>
            </div>
          </div>

          {/* 4 Pillars 2x2 Grid */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Pillar 1: Multi-Month Area Trendline */}
            <div className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div>
                <div className="mb-3 flex items-center gap-2">
                  <LineChartIcon className="h-4 w-4 text-emerald-500" />
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      1. แนวโน้มรายรับ รายจ่าย และกำไรสุทธิข้ามเดือน
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {includeCapex
                        ? 'แสดงผลรวมเงินลงทุน Capex'
                        : 'แสดงเฉพาะผลดำเนินงานปกติ (ไม่รวม Capex)'}
                    </p>
                  </div>
                </div>

                <div className="h-[300px] w-full">
                  {data.trendline.points.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-sm text-slate-400">
                      ยังไม่มีข้อมูลข้ามเดือน
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={data.trendline.points}
                        margin={{ top: 10, right: 16, left: 4, bottom: 4 }}
                      >
                        <defs>
                          <linearGradient id="gradRev" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                          </linearGradient>
                          <linearGradient id="gradExp" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.25} />
                            <stop offset="95%" stopColor="#f43f5e" stopOpacity={0.02} />
                          </linearGradient>
                          <linearGradient id="gradProf" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: axisColor, fontSize: 11, fontWeight: 600 }}
                        />
                        <YAxis
                          tick={{ fill: axisColor, fontSize: 11 }}
                          tickFormatter={(v) => compactBaht(Number(v))}
                        />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          formatter={(value) => baht(Number(value ?? 0))}
                        />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Area
                          type="monotone"
                          dataKey="revenue"
                          name="ยอดขายรวม"
                          stroke="#10b981"
                          strokeWidth={2.5}
                          fill="url(#gradRev)"
                        />
                        <Area
                          type="monotone"
                          dataKey="expense"
                          name="ค่าใช้จ่ายรวม"
                          stroke="#f43f5e"
                          strokeWidth={2}
                          fill="url(#gradExp)"
                        />
                        <Area
                          type="monotone"
                          dataKey="netProfit"
                          name="กำไรสุทธิ"
                          stroke="#6366f1"
                          strokeWidth={2.5}
                          fill="url(#gradProf)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                <span>
                  ยอดขายสะสม:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    ฿{(data.trendline.totalRevenue / 1_000_000).toFixed(2)} ล้านบาท
                  </strong>
                </span>
                <span>
                  กำไรเฉลี่ย:{' '}
                  <strong className="text-indigo-600 dark:text-indigo-400">
                    {baht(data.trendline.avgMonthlyProfit)} / เดือน
                  </strong>
                </span>
                <span>
                  Margin เฉลี่ย:{' '}
                  <strong
                    className={
                      data.trendline.periodMarginPct >= 20
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }
                  >
                    {pct(data.trendline.periodMarginPct)}
                  </strong>
                </span>
              </div>
            </div>

            {/* Pillar 2: Channel True Profitability Waterfall */}
            <div className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div>
                <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bike className="h-4 w-4 text-amber-500" />
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                        2. วิเคราะห์กำไรแท้จริง: หน้าร้าน vs Delivery
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        ประมาณการรับสุทธิหลังหัก GP (Delivery 30% / Dotdash 25%) &amp; บรรจุภัณฑ์
                      </p>
                    </div>
                  </div>
                  <span className="rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                    GP บันทึกจริง: {baht(data.channelWaterfall.totalRecordedGpExpense)}
                  </span>
                </div>

                <div className="space-y-3.5">
                  {data.channelWaterfall.channels.length === 0 ? (
                    <p className="py-10 text-center text-sm text-slate-400">
                      ยังไม่มีข้อมูลช่องทางขาย
                    </p>
                  ) : (
                    data.channelWaterfall.channels.map((ch) => (
                      <div key={ch.channel} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-800 dark:text-slate-100">
                            {ch.name}
                          </span>
                          <span
                            className={cn(
                              'font-extrabold',
                              ch.netTakeHomePct >= 80
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            )}
                          >
                            รับสุทธิ {pct(ch.netTakeHomePct)} ({baht(ch.estimatedNetRevenue)})
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, ch.netTakeHomePct)}%`,
                              backgroundColor: ch.color,
                            }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>
                            ยอดขายรวม {baht(ch.grossRevenue)} (สัดส่วน {pct(ch.grossSharePct)})
                          </span>
                          <span>{ch.note}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2 rounded-2xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                <Info className="h-4 w-4 shrink-0 text-indigo-500" />
                <span>
                  ออเดอร์หน้าร้านรับเงินสุทธิสูงสุด (~97.5%) ขณะที่ Delivery ถูกหัก GP ประมาณ 30% + ค่าแพ็กเกจจิ้ง 3.5%
                </span>
              </div>
            </div>

            {/* Pillar 3: Active-Month Break-Even Cards */}
            <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="h-4 w-4 text-purple-500" />
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      3. จุดคุ้มทุนและเป้ายอดขายขั้นต่ำรายวัน (Break-Even)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      คำนวณตามจำนวนเดือนที่เปิดดำเนินการจริงของแต่ละสาขา (ไม่รวม Capex)
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {data.breakEven.branches.map((b) => (
                  <div
                    key={b.branchId}
                    className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                        {b.branchName}
                      </span>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 text-[11px] font-bold',
                          b.isProfitSafe
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        )}
                      >
                        {b.isProfitSafe ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5" />
                        )}
                        {b.isProfitSafe
                          ? `เกินเป้า ${signedPct(b.safetyMarginPct)}`
                          : 'ต่ำกว่าจุดคุ้มทุน'}
                      </span>
                    </div>

                    <div className="mt-2 text-lg font-extrabold text-slate-900 dark:text-white">
                      {baht(b.dailyBreakEven)}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        / วัน (จุดคุ้มทุน)
                      </span>
                    </div>

                    <div className="mt-2 space-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <div className="flex justify-between">
                        <span>ทำได้จริง:</span>
                        <strong className="text-emerald-600 dark:text-emerald-400">
                          {baht(b.actualDailyRevenue)} / วัน
                        </strong>
                      </div>
                      <div className="flex justify-between">
                        <span>ต้นทุนคงที่เฉลี่ย:</span>
                        <strong>{baht(b.monthlyFixedCost)} / ด.</strong>
                      </div>
                      <div className="flex justify-between">
                        <span>ฐานข้อมูลเปิดจริง:</span>
                        <strong>
                          {b.activeMonths} เดือน ({b.activeDays} วัน)
                        </strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Pillar 4: Real Budget-Aware 100-pt Scorecard */}
            <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="h-4 w-4 text-amber-500" />
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      4. ระบบจัดเกรดและประเมินประสิทธิภาพสาขา (Scorecard 100 คะแนน)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      กำไร 35 • วินัยคุมงบจริง 25 • จุดคุ้มทุน 20 • ยอดหน้าร้าน 20
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {data.scorecard.map((item) => (
                  <div
                    key={item.branchId}
                    className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-xs font-extrabold text-white">
                          #{item.rank}
                        </div>
                        <div>
                          <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                            {item.branchName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Margin {pct(item.netMarginPct)} • หน้าร้าน {pct(item.storefrontPct)} •{' '}
                            {item.overBudgetPct > 0
                              ? `เกินงบ +${item.overBudgetPct}%`
                              : 'อยู่ในงบ'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
                          {item.totalScore}/100
                        </span>
                        <span
                          className={cn(
                            'rounded-xl px-2.5 py-1 text-xs font-extrabold',
                            gradeBadgeClass(item.grade)
                          )}
                        >
                          {item.grade}
                        </span>
                      </div>
                    </div>

                    {/* 4-component score breakdown pills */}
                    <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] font-bold">
                      <span className="rounded-md bg-white px-2 py-0.5 text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700">
                        กำไร {item.profitScore}/35
                      </span>
                      <span className="rounded-md bg-white px-2 py-0.5 text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700">
                        วินัยงบ {item.budgetDisciplineScore}/25
                      </span>
                      <span className="rounded-md bg-white px-2 py-0.5 text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700">
                        คุ้มทุน {item.breakEvenScore}/20
                      </span>
                      <span className="rounded-md bg-white px-2 py-0.5 text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700">
                        หน้าร้าน {item.channelHealthScore}/20
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Strategic Action Points */}
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                  สรุปข้อเสนอแนะเชิงกลยุทธ์ผู้บริหาร (Strategic Action Points)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  สังเคราะห์อัตโนมัติจากข้อมูลการเงินจริงในฐานข้อมูล
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-4 dark:border-emerald-500/30 dark:bg-emerald-500/10">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>จุดแข็งเชิงกลยุทธ์ (Key Strengths)</span>
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-xs text-slate-700 dark:text-slate-200">
                  {data.advisory.strengths.map((s, idx) => (
                    <li key={idx}>{s}</li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4" />
                  <span>จุดที่ต้องสั่งการ &amp; ข้อเสนอแนะ (Actionable Recommendations)</span>
                </div>
                <ul className="list-disc space-y-1.5 pl-4 text-xs text-slate-700 dark:text-slate-200">
                  {data.advisory.opportunities.length > 0 ? (
                    data.advisory.opportunities.map((o, idx) => <li key={idx}>{o}</li>)
                  ) : (
                    <li>ผลประกอบการทุกมิติอยู่ในเกณฑ์ดีเยี่ยม รักษาวินัยการคุมต้นทุนต่อเนื่อง</li>
                  )}
                </ul>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
