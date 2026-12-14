'use client';

import React, { useState } from 'react';
import { HardHat, Receipt, Search, X, Loader2 } from 'lucide-react';
import { useApi, useDebouncedValue } from '../api';
import { baht, cleanCapexDescription } from '../format';
import { CAPEX_SUBCATEGORIES, CapexSubCategoryCode } from '@/lib/pnl/constants';
import type { CapexApiData } from '../types';

interface CapexLedgerModalProps {
  branchId: string;
  branchName: string;
  open: boolean;
  onClose: () => void;
}

export function CapexLedgerModal({
  branchId,
  branchName,
  open,
  onClose,
}: CapexLedgerModalProps) {
  const [search, setSearch] = useState('');
  const debouncedQ = useDebouncedValue(search, 250);

  const url = open
    ? `/api/pnl/capex?branch=${encodeURIComponent(branchId)}${
        debouncedQ ? `&q=${encodeURIComponent(debouncedQ)}` : ''
      }`
    : null;

  const { data, loading, error } = useApi<CapexApiData>(url);

  if (!open) return null;

  const items = data?.items ?? [];
  const filteredSum = items.reduce((sum, item) => sum + item.amount, 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-100 text-blue-600 dark:bg-blue-500/20 dark:text-blue-300">
              <HardHat className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                บัญชีค่าใช้จ่ายก่อสร้าง &amp; เปิดร้าน ({branchName})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {data?.summary.dateRange.start && data?.summary.dateRange.end
                  ? `ช่วงวันที่ ${data.summary.dateRange.start} ถึง ${data.summary.dateRange.end}`
                  : 'รายการเงินลงทุนเริ่มต้นทั้งหมด (Capex)'}{' '}
                • แยกออกจาก P&amp;L ดำเนินงานปกติ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-500 transition hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search & Filter Summary */}
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-5 py-3 dark:border-slate-800/80">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหารายการ เช่น ช่างต้อม, โฮมโปร, ฮู้ด, ตู้แช่, มัดจำ..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <span className="inline-flex items-center gap-1 rounded-xl bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
            <Receipt className="h-3.5 w-3.5" />
            {items.length} รายการ
          </span>
          <span className="rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
            รวม {baht(filteredSum, 2)}
          </span>
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-auto px-5 py-3">
          {loading && !data ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
              กำลังโหลดรายการ Capex...
            </div>
          ) : error ? (
            <div className="rounded-xl bg-rose-50 p-4 text-center text-sm text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
              {error}
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              ไม่พบรายการ Capex ที่ตรงกับคำค้นหา
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs sm:text-sm">
              <thead className="sticky top-0 bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <tr>
                  <th className="rounded-l-xl px-3 py-2.5 font-bold">วันที่</th>
                  <th className="px-3 py-2.5 font-bold">รายการ / คำอธิบาย</th>
                  <th className="px-3 py-2.5 font-bold">หมวดย่อย</th>
                  <th className="rounded-r-xl px-3 py-2.5 text-right font-bold">
                    จำนวนเงิน
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item) => {
                  const subKey = (item.subCategory || 'other') as CapexSubCategoryCode;
                  const subLabel = CAPEX_SUBCATEGORIES[subKey] || subKey;
                  return (
                    <tr
                      key={item.id}
                      className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                        {item.dateStr}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-800 dark:text-slate-100">
                        {cleanCapexDescription(item.description) || item.description}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span className="inline-block rounded-lg bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                          {subLabel}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold text-rose-600 dark:text-rose-400">
                        -{baht(item.amount, 2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-5 py-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>
            * สัดส่วนลงขันคำนวณตามเปอร์เซ็นต์หุ้นจริงของแต่ละผู้ถือหุ้นในฐานข้อมูล
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-1.5 font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
}
