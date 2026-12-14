'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Check,
  ExternalLink,
  Info,
  Loader2,
  Receipt,
  X,
} from 'lucide-react';
import {
  ALL_EXPENSE_CATEGORY_CODES,
  CAPEX_SUBCATEGORIES,
  CapexSubCategoryCode,
  EXPENSE_CATEGORIES,
  ExpenseCategoryCode,
} from '@/lib/pnl/constants';
import { getCurrentThaiDateStr } from '@/lib/pnl/calculations';
import { apiFetch } from '../api';
import type { PnlBranchOption, PnlTransactionItem } from '../types';

interface AddEditExpenseModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  branches: PnlBranchOption[];
  defaultBranchId: string;
  editItem?: PnlTransactionItem | null;
}

export function AddEditExpenseModal({
  open,
  onClose,
  onSaved,
  branches,
  defaultBranchId,
  editItem,
}: AddEditExpenseModalProps) {
  const isEdit = Boolean(editItem);

  const [branchId, setBranchId] = useState('');
  const [dateStr, setDateStr] = useState(getCurrentThaiDateStr());
  const [txType, setTxType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [category, setCategory] = useState<ExpenseCategoryCode>('raw_material');
  const [subCategory, setSubCategory] = useState<CapexSubCategoryCode | ''>('');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editItem) {
      setBranchId(editItem.branchId);
      setDateStr(editItem.dateStr);
      setTxType(editItem.type);
      setCategory((editItem.category as ExpenseCategoryCode) || 'raw_material');
      setSubCategory((editItem.subCategory as CapexSubCategoryCode) || '');
      setAmount(String(editItem.amount));
      setDescription(editItem.description || '');
    } else {
      const initialBranch =
        defaultBranchId !== 'all' && branches.some((b) => b.id === defaultBranchId)
          ? defaultBranchId
          : (branches[0]?.id ?? '');
      setBranchId(initialBranch);
      setDateStr(getCurrentThaiDateStr());
      setTxType('EXPENSE');
      setCategory('raw_material');
      setSubCategory('');
      setAmount('');
      setDescription('');
    }
  }, [open, editItem, defaultBranchId, branches]);

  if (!open) return null;

  const selectedBranchObj = branches.find((b) => b.id === branchId);
  const salesFormUrl = `/sales?branch=${encodeURIComponent(
    selectedBranchObj?.slug || ''
  )}&date=${encodeURIComponent(dateStr)}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const amtNum = parseFloat(amount);
    if (!Number.isFinite(amtNum) || amtNum <= 0) {
      setError('กรุณาระบุจำนวนเงินที่มากกว่า 0 บาท');
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const payload =
        txType === 'INCOME'
          ? {
              branchId,
              dateStr,
              type: 'INCOME',
              channelCode: 'oil_sales',
              amount: amtNum,
              description: description.trim() || undefined,
            }
          : {
              branchId,
              dateStr,
              type: 'EXPENSE',
              category,
              subCategory: category === 'capex' && subCategory ? subCategory : null,
              amount: amtNum,
              description: description.trim() || undefined,
            };

      if (isEdit && editItem) {
        await apiFetch(`/api/pnl/transactions/${encodeURIComponent(editItem.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/pnl/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกรายการได้');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300">
              <Receipt className="h-4 w-4" />
            </div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              {isEdit ? 'แก้ไขรายการธุรกรรม' : 'บันทึกรายจ่าย / ขายน้ำมัน'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {/* Unified Sales Entry guidance banner */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-blue-200/80 bg-blue-50/70 p-3 text-xs text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
            <div className="space-y-1">
              <p className="font-semibold">
                ยอดขายประจำวัน (หน้าร้าน / LINE MAN / Grab / Shopee / Dotdash) ต้องบันทึกที่หน้าลงยอดขายเพื่อซิงก์โบนัสและป้องกันรายการซ้ำ
              </p>
              <Link
                href={salesFormUrl}
                className="inline-flex items-center gap-1 font-extrabold text-blue-700 underline hover:text-blue-900 dark:text-blue-300"
              >
                <span>ไปที่หน้าลงยอดขายรายวัน (/sales)</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                สาขา
              </label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                required
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                วันที่ทำรายการ
              </label>
              <input
                type="date"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                required
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                ประเภทธุรกรรม
              </label>
              <select
                value={txType}
                disabled={isEdit}
                onChange={(e) => setTxType(e.target.value as 'EXPENSE' | 'INCOME')}
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="EXPENSE">รายจ่าย (Expense)</option>
                <option value="INCOME">รายรับพิเศษ: ขายน้ำมัน (oil_sales)</option>
              </select>
            </div>

            {txType === 'EXPENSE' ? (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  หมวดหมู่รายจ่าย
                </label>
                <select
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as ExpenseCategoryCode)
                  }
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {ALL_EXPENSE_CATEGORY_CODES.map((code) => (
                    <option key={code} value={code}>
                      {EXPENSE_CATEGORIES[code]}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                  ช่องทางรายรับพิเศษ
                </label>
                <input
                  type="text"
                  readOnly
                  value="ขายน้ำมัน (oil_sales)"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-100 px-3 text-sm font-semibold text-amber-700 dark:border-slate-700 dark:bg-slate-800 dark:text-amber-300"
                />
              </div>
            )}
          </div>

          {txType === 'EXPENSE' && category === 'capex' && (
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                หมวดย่อย Capex (ปล่อยว่างเพื่อให้ระบบจัดหมวดให้อัตโนมัติ)
              </label>
              <select
                value={subCategory}
                onChange={(e) =>
                  setSubCategory(e.target.value as CapexSubCategoryCode | '')
                }
                className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                <option value="">จัดหมวดอัตโนมัติจากรายละเอียด</option>
                {(Object.keys(CAPEX_SUBCATEGORIES) as CapexSubCategoryCode[]).map(
                  (sub) => (
                    <option key={sub} value={sub}>
                      {CAPEX_SUBCATEGORIES[sub]}
                    </option>
                  )
                )}
              </select>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
              จำนวนเงิน (บาท)
            </label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="เช่น 1500.00"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
              รายละเอียดเพิ่มเติม / หมายเหตุ
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="เช่น ซื้อวัตถุดิบ Makro, ค่าเช่าร้านประจำเดือน, ขายน้ำมันใช้แล้ว"
              className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>{isEdit ? 'บันทึกการแก้ไข' : 'บันทึกข้อมูล'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
