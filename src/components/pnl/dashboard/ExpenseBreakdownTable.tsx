'use client';

import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { ExpenseBreakdownItem } from '@/lib/pnl/calculations';
import { baht, cn, pct, signedBaht } from '../format';

interface ExpenseBreakdownTableProps {
  items: ExpenseBreakdownItem[];
}

export function ExpenseBreakdownTable({ items }: ExpenseBreakdownTableProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'over' | 'normal'>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === 'over' && !item.isOverBudget) return false;
      if (filter === 'normal' && item.isOverBudget) return false;
      if (q && !item.categoryName.toLowerCase().includes(q) && !item.category.includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, search, filter]);

  const overCount = items.filter((i) => i.isOverBudget).length;

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
            ตารางวิเคราะห์งบประมาณและรายจ่ายแยกหมวดหมู่
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            เปรียบเทียบค่าใช้จ่ายจริงเทียบกับเป้างบประมาณถ่วงน้ำหนักตามสัดส่วนยอดขาย
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาหมวดหมู่รายจ่าย..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {(
              [
                { key: 'all', label: `ทั้งหมด (${items.length})` },
                { key: 'over', label: `เกินงบ (${overCount})` },
                { key: 'normal', label: 'อยู่ในงบ' },
              ] as const
            ).map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setFilter(pill.key)}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-[11px] font-bold transition',
                  filter === pill.key
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                )}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <th className="pb-2.5 font-bold">หมวดหมู่ค่าใช้จ่าย</th>
              <th className="pb-2.5 text-right font-bold">จ่ายจริง (Actual)</th>
              <th className="pb-2.5 text-right font-bold">เป้างบ (%)</th>
              <th className="pb-2.5 text-right font-bold">เป้างบ (บาท)</th>
              <th className="pb-2.5 text-right font-bold">ส่วนต่าง</th>
              <th className="min-w-[140px] pb-2.5 pl-4 font-bold">การใช้งบ</th>
              <th className="pb-2.5 text-center font-bold">สถานะ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="py-8 text-center text-sm text-slate-400"
                >
                  ไม่พบหมวดหมู่ค่าใช้จ่ายที่ตรงกับเงื่อนไข
                </td>
              </tr>
            ) : (
              filtered.map((item) => (
                <tr
                  key={item.category}
                  className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                >
                  <td className="py-3 font-bold text-slate-800 dark:text-slate-100">
                    {item.categoryName}
                  </td>
                  <td className="py-3 text-right font-extrabold text-slate-900 dark:text-white">
                    {baht(item.actualVal)}
                  </td>
                  <td className="py-3 text-right text-slate-600 dark:text-slate-300">
                    {pct(item.budgetPct)}
                  </td>
                  <td className="py-3 text-right text-slate-500 dark:text-slate-400">
                    {baht(item.targetVal)}
                  </td>
                  <td
                    className={cn(
                      'py-3 text-right font-bold',
                      item.isOverBudget
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    )}
                  >
                    {signedBaht(item.variance)}
                  </td>
                  <td className="py-3 pl-4">
                    <div className="flex items-center gap-2">
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <div
                          className={cn(
                            'h-full rounded-full transition-all',
                            item.isOverBudget ? 'bg-rose-500' : 'bg-emerald-500'
                          )}
                          style={{ width: `${Math.min(100, item.usagePct)}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          'w-10 text-right text-xs font-bold',
                          item.isOverBudget
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        )}
                      >
                        {item.usagePct}%
                      </span>
                    </div>
                  </td>
                  <td className="py-3 text-center">
                    <span
                      className={cn(
                        'inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold',
                        item.isOverBudget
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                      )}
                    >
                      {item.isOverBudget ? 'เกินงบ' : 'อยู่ในงบ'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
