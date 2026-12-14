'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Lock,
  Save,
  Sliders,
} from 'lucide-react';
import {
  OPERATING_EXPENSE_CATEGORIES,
  OPERATING_EXPENSE_CATEGORY_CODES,
  OperatingExpenseCategoryCode,
  TARGET_NET_MARGIN_PCT,
} from '@/lib/pnl/constants';
import { roundMoney, roundPercent } from '@/lib/pnl/calculations';
import { apiFetch } from '../api';
import { baht, cn, formatMonthLabel, pct } from '../format';
import type { BudgetsApiData } from '../types';

interface BudgetTargetEditorProps {
  data: BudgetsApiData;
  onSaved: () => void;
}

export function BudgetTargetEditor({ data, onSaved }: BudgetTargetEditorProps) {
  const [draft, setDraft] = useState<Record<OperatingExpenseCategoryCode, number>>(
    data.categoryBudgets
  );
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setDraft(data.categoryBudgets);
    setFeedback(null);
  }, [data]);

  const isAllBranches = data.selectedBranchId === 'all';
  const canEdit = data.canEdit && !isAllBranches;

  const totalPct = roundPercent(
    OPERATING_EXPENSE_CATEGORY_CODES.reduce(
      (sum, cat) => sum + (Number(draft[cat]) || 0),
      0
    ),
    1
  );
  const expectedMargin = roundPercent(Math.max(0, 100 - totalPct), 1);

  const handleChange = (cat: OperatingExpenseCategoryCode, raw: number) => {
    const clamped = Math.min(100, Math.max(0, Number.isFinite(raw) ? raw : 0));
    setDraft((prev) => ({ ...prev, [cat]: clamped }));
    setFeedback(null);
  };

  const handleSave = async () => {
    if (!canEdit || !data.selectedBranch) return;
    setSaving(true);
    setFeedback(null);
    try {
      await apiFetch('/api/pnl/budgets', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: data.selectedBranch.id,
          monthYear: data.monthYear,
          categoryBudgets: draft,
        }),
      });
      setFeedback({
        type: 'success',
        text: `บันทึกเป้าหมายงบประมาณสาขา${data.selectedBranch.name} เดือน ${formatMonthLabel(data.monthYear)} สำเร็จ`,
      });
      onSaved();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'ไม่สามารถบันทึกงบประมาณได้',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col justify-between rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
              <Sliders className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 sm:text-base dark:text-white">
                กำหนดเป้าหมายงบประมาณ (% Budget Target)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ตั้งเพดานค่าใช้จ่ายดำเนินงานเทียบกับยอดขาย (ไม่รวม Capex)
              </p>
            </div>
          </div>

          {canEdit ? (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{saving ? 'กำลังบันทึก...' : 'บันทึกงบประมาณ'}</span>
            </button>
          ) : (
            !isAllBranches && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                <Lock className="h-3.5 w-3.5" />
                โหมดดูอย่างเดียว (Partner)
              </span>
            )
          )}
        </div>

        {feedback && (
          <div
            className={cn(
              'mt-3 flex items-center gap-2 rounded-2xl border px-3.5 py-2.5 text-xs font-semibold',
              feedback.type === 'success'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300'
            )}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {isAllBranches ? (
          <div className="my-10 flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-amber-300 bg-amber-50/50 p-8 text-center dark:border-amber-500/30 dark:bg-amber-500/10">
            <AlertCircle className="h-8 w-8 text-amber-500" />
            <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
              กรุณาเลือกสาขาที่เจาะจงด้านบน
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              เพื่อดูหรือปรับแต่งเป้าหมายงบประมาณรายสาขาประจำเดือน
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {OPERATING_EXPENSE_CATEGORY_CODES.map((cat) => {
              const budgetPct = Number(draft[cat]) || 0;
              const actualVal = data.actualsByCategory[cat] ?? 0;
              const targetVal = roundMoney(data.referenceRevenue * (budgetPct / 100));
              const variance = roundMoney(actualVal - targetVal);
              const isOver = variance > 0;

              return (
                <div
                  key={cat}
                  className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-800 sm:text-sm dark:text-slate-100">
                      {OPERATING_EXPENSE_CATEGORIES[cat]}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={0.5}
                        disabled={!canEdit}
                        value={budgetPct}
                        onChange={(e) => handleChange(cat, parseFloat(e.target.value))}
                        className="h-8 w-20 rounded-lg border border-slate-200 bg-white px-2 text-right text-sm font-bold text-indigo-600 outline-none focus:border-indigo-500 disabled:opacity-70 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-400"
                      />
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        % ของยอดขาย
                      </span>
                    </div>
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={0.5}
                    disabled={!canEdit}
                    value={Math.min(80, budgetPct)}
                    onChange={(e) => handleChange(cat, parseFloat(e.target.value))}
                    className="mt-2.5 h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-200 accent-indigo-600 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-slate-700"
                  />

                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400">
                      จ่ายจริงเดือนนี้:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {baht(actualVal)}
                      </strong>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      เป้างบคำนวณ:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {baht(targetVal)}
                      </strong>
                    </span>
                    <span
                      className={cn(
                        'font-bold',
                        isOver
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      )}
                    >
                      {isOver
                        ? `เกินงบ ${baht(variance)}`
                        : `เหลืองบ ${baht(Math.abs(variance))}`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Summary Footer Bar */}
      {!isAllBranches && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/80 bg-indigo-50/70 px-4 py-3 dark:border-indigo-500/30 dark:bg-indigo-500/10">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            งบประมาณรายจ่ายรวมตั้งเป้า:{' '}
            <span className="text-sm font-extrabold text-slate-900 dark:text-white">
              {pct(totalPct)}
            </span>
          </div>
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            อัตรากำไรสุทธิขั้นต่ำที่คาดหวัง:{' '}
            <span
              className={cn(
                'text-sm font-extrabold',
                expectedMargin < TARGET_NET_MARGIN_PCT
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-amber-600 dark:text-amber-400'
              )}
            >
              {pct(expectedMargin)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
