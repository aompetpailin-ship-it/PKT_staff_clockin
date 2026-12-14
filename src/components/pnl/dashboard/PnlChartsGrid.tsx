'use client';

import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, PieChart as PieIcon } from 'lucide-react';
import type {
  ChannelBreakdownItem,
  ExpenseBreakdownItem,
} from '@/lib/pnl/calculations';
import { baht, cn, compactBaht, pct } from '../format';

interface PnlChartsGridProps {
  channels: ChannelBreakdownItem[];
  expenseBreakdown: ExpenseBreakdownItem[];
  totalRevenue: number;
  isDark: boolean;
}

const CHANNEL_COLORS: Record<string, string> = {
  storefront: '#10b981',
  lineman: '#f43f5e',
  grab: '#f59e0b',
  shopee: '#3b82f6',
  dotdash: '#8b5cf6',
  oil_sales: '#eab308',
};

const EXPENSE_COLORS: Record<string, string> = {
  raw_material: '#f43f5e',
  salary: '#8b5cf6',
  rent: '#3b82f6',
  marketing: '#f59e0b',
  packaging: '#10b981',
  gp: '#f97316',
  fixed_cost: '#06b6d4',
  others: '#64748b',
  capex: '#2563eb',
};

export function PnlChartsGrid({
  channels,
  expenseBreakdown,
  totalRevenue,
  isDark,
}: PnlChartsGridProps) {
  const [selectedChannel, setSelectedChannel] = useState<string>('all');

  const activeChannels = channels.filter((c) => c.amount > 0);
  const activeChannelObj =
    selectedChannel !== 'all'
      ? channels.find((c) => c.channel === selectedChannel) ?? null
      : null;

  const nonZeroExpenses = expenseBreakdown.filter((e) => e.actualVal > 0);

  const barData = expenseBreakdown.map((e) => ({
    name: e.categoryName.split(' (')[0],
    fullName: e.categoryName,
    actual: e.actualVal,
    budget: e.targetVal,
  }));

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
    <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* 1. Sales Channels Donut + Interactive Chips */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <PieIcon className="h-4 w-4 text-emerald-500" />
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              สัดส่วนรายได้ตามช่องทางขาย (Sales Channels)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              คลิกเลือกช่องทางเพื่อดูสถิติและยอดเฉลี่ยรายวัน
            </p>
          </div>
        </div>

        {/* Channel filter chips */}
        <div className="mb-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedChannel('all')}
            className={cn(
              'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
              selectedChannel === 'all'
                ? 'border-indigo-500 bg-indigo-600 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            )}
          >
            <span>ทุกช่องทาง</span>
            <span className="opacity-80">({baht(totalRevenue)})</span>
          </button>

          {channels.map((ch) => (
            <button
              key={ch.channel}
              type="button"
              onClick={() =>
                setSelectedChannel(
                  selectedChannel === ch.channel ? 'all' : ch.channel
                )
              }
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                selectedChannel === ch.channel
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-200'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              )}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: CHANNEL_COLORS[ch.channel] || '#94a3b8' }}
              />
              <span>{ch.name}</span>
              <span className="opacity-70">({baht(ch.amount)})</span>
            </button>
          ))}
        </div>

        {/* Active channel stat strip */}
        {activeChannelObj && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200/70 bg-indigo-50/70 px-3.5 py-2 text-xs dark:border-indigo-500/30 dark:bg-indigo-500/10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-indigo-700 dark:text-indigo-300">
                {activeChannelObj.name}
              </span>
              <span className="text-slate-400">•</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                {baht(activeChannelObj.amount)}
              </span>
              <span className="text-slate-400">•</span>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {pct(activeChannelObj.sharePct)} ของรายรับ
              </span>
            </div>
            <span className="font-bold text-slate-600 dark:text-slate-300">
              เฉลี่ย {baht(activeChannelObj.dailyAverage)} / วัน
            </span>
          </div>
        )}

        <div className="h-[290px] w-full">
          {activeChannels.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              ยังไม่มีข้อมูลรายรับในเดือนนี้
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={activeChannels}
                  dataKey="amount"
                  nameKey="name"
                  cx="50%"
                  cy="48%"
                  innerRadius={68}
                  outerRadius={105}
                  paddingAngle={2}
                  onClick={(_, index) => {
                    const ch = activeChannels[index]?.channel;
                    if (ch) {
                      setSelectedChannel(selectedChannel === ch ? 'all' : ch);
                    }
                  }}
                >
                  {activeChannels.map((entry) => (
                    <Cell
                      key={entry.channel}
                      fill={CHANNEL_COLORS[entry.channel] || '#64748b'}
                      fillOpacity={
                        selectedChannel === 'all' || selectedChannel === entry.channel
                          ? 1
                          : 0.3
                      }
                      stroke={isDark ? '#0f172a' : '#ffffff'}
                      strokeWidth={2}
                      style={{ cursor: 'pointer' }}
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) => baht(Number(value ?? 0))}
                />
                <Legend
                  verticalAlign="bottom"
                  height={36}
                  wrapperStyle={{ fontSize: '12px' }}
                />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* 2. Expense Categories Donut */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <PieIcon className="h-4 w-4 text-rose-500" />
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              สัดส่วนค่าใช้จ่ายตามหมวดหมู่ (Expense Categories)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              รายจ่ายดำเนินงานแยกตามหมวดหมู่ต้นทุน (ไม่รวม Capex)
            </p>
          </div>
        </div>

        <div className="h-[340px] w-full">
          {nonZeroExpenses.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              ยังไม่มีข้อมูลรายจ่ายในเดือนนี้
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={nonZeroExpenses}
                  dataKey="actualVal"
                  nameKey="categoryName"
                  cx="50%"
                  cy="46%"
                  innerRadius={68}
                  outerRadius={105}
                  paddingAngle={2}
                >
                  {nonZeroExpenses.map((entry) => (
                    <Cell
                      key={entry.category}
                      fill={EXPENSE_COLORS[entry.category] || '#64748b'}
                      stroke={isDark ? '#0f172a' : '#ffffff'}
                      strokeWidth={2}
                    />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value) => baht(Number(value ?? 0))}
                />
                <Legend
                  verticalAlign="bottom"
                  height={48}
                  wrapperStyle={{ fontSize: '11px' }}
                />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* 3. Actual vs Budget Horizontal Bar (Full Width) */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm lg:col-span-2 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-3 flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-indigo-500" />
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              เปรียบเทียบค่าใช้จ่ายจริง vs เป้างบประมาณ (Actual vs Budget)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              จัดเรียงจากมากไปน้อยตามยอดจ่ายจริง เพื่อควบคุมต้นทุนแต่ละหมวด
            </p>
          </div>
        </div>

        <div className="h-[340px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={barData}
              layout="vertical"
              margin={{ top: 8, right: 24, left: 16, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
              <XAxis
                type="number"
                tick={{ fill: axisColor, fontSize: 11 }}
                tickFormatter={(v) => compactBaht(Number(v))}
              />
              <YAxis
                type="category"
                dataKey="name"
                width={95}
                tick={{ fill: axisColor, fontSize: 12, fontWeight: 600 }}
              />
              <Tooltip
                contentStyle={tooltipStyle}
                formatter={(value) => baht(Number(value ?? 0))}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar
                dataKey="actual"
                name="ค่าใช้จ่ายจริง (Actual)"
                fill="#6366f1"
                radius={[0, 6, 6, 0]}
                barSize={14}
              />
              <Bar
                dataKey="budget"
                name="เป้างบประมาณ (Budget)"
                fill={isDark ? '#475569' : '#cbd5e1'}
                radius={[0, 6, 6, 0]}
                barSize={14}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
