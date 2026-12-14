'use client';

import React from 'react';
import { Users } from 'lucide-react';
import type { ShareholderSplitRow } from '@/lib/pnl/calculations';
import { baht, cn } from '../format';

interface ShareholderSplitCardProps {
  rows: ShareholderSplitRow[];
  branchLabel: string;
  currentUserId: string;
}

export function ShareholderSplitCard({
  rows,
  branchLabel,
  currentUserId,
}: ShareholderSplitCardProps) {
  if (rows.length === 0) return null;

  const isSingleBranch = rows.every((r) => r.sharePercent !== null);

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
            <Users className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
              โครงสร้างผู้ถือหุ้นและส่วนแบ่งกำไรสุทธิ (Shareholder Profit Split)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              คำนวณปันผลประจำเดือนและกำไรสะสมตามสัดส่วนหุ้นจริง • {branchLabel}
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <th className="pb-2.5 font-bold">ผู้ถือหุ้น</th>
              <th className="pb-2.5 text-center font-bold">สัดส่วนหุ้น</th>
              <th className="pb-2.5 text-right font-bold">รายได้ตามสิทธิ์ (เดือนนี้)</th>
              <th className="pb-2.5 text-right font-bold">ปันผลกำไร (เดือนนี้)</th>
              <th className="pb-2.5 text-right font-bold">กำไรสะสมทั้งหมด</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((sh) => {
              const isMe = sh.userId === currentUserId;
              return (
                <tr
                  key={sh.userId}
                  className={cn(
                    'transition',
                    isMe
                      ? 'bg-amber-50/60 dark:bg-amber-500/10'
                      : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                  )}
                >
                  <td className="py-3 pr-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-purple-600 text-xs font-extrabold text-white">
                        {sh.displayName.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 font-bold text-slate-900 dark:text-white">
                          <span>{sh.displayName}</span>
                          {isMe && (
                            <span className="rounded-md bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-900 dark:bg-amber-500/30 dark:text-amber-200">
                              คุณ
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          @{sh.username} • {sh.branchesHeld.length} สาขา
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 text-center">
                    {isSingleBranch && sh.sharePercent !== null ? (
                      <span className="inline-block rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-extrabold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                        {sh.sharePercent}%
                      </span>
                    ) : (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        หลายสาขา
                      </span>
                    )}
                  </td>
                  <td className="py-3 text-right font-semibold text-slate-700 dark:text-slate-300">
                    {baht(sh.monthlyRevenueShare)}
                  </td>
                  <td
                    className={cn(
                      'py-3 text-right font-extrabold',
                      sh.monthlyDividend >= 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    )}
                  >
                    {baht(sh.monthlyDividend)}
                  </td>
                  <td
                    className={cn(
                      'py-3 text-right font-bold',
                      sh.cumulativeProfitShare >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    )}
                  >
                    {baht(sh.cumulativeProfitShare)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
