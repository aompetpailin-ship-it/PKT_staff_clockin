'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  SALE_CHANNELS,
} from '@/lib/pnl/constants';
import { apiFetch, useApi, useDebouncedValue } from '../api';
import { usePnlContext } from '../PnlContext';
import { baht, cn, SOURCE_LABELS } from '../format';
import type { PnlTransactionItem, TransactionsApiData } from '../types';
import { AddEditExpenseModal } from './AddEditExpenseModal';
import { BulkImportModal } from './BulkImportModal';

export function TransactionLedger() {
  const { user, branches, selectedBranch, selectedMonth, refreshMonths } =
    usePnlContext();

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 300);
  const [typeFilter, setTypeFilter] = useState<'all' | 'INCOME' | 'EXPENSE'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<PnlTransactionItem | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const queryParams = useMemo(() => {
    const p = new URLSearchParams();
    p.set('branch', selectedBranch);
    p.set('month', selectedMonth);
    if (typeFilter !== 'all') p.set('type', typeFilter);
    if (categoryFilter !== 'all') p.set('category', categoryFilter);
    if (sourceFilter !== 'all') p.set('source', sourceFilter);
    if (debouncedSearch.trim()) p.set('q', debouncedSearch.trim());
    p.set('page', String(page));
    p.set('limit', String(limit));
    return p.toString();
  }, [
    selectedBranch,
    selectedMonth,
    typeFilter,
    categoryFilter,
    sourceFilter,
    debouncedSearch,
    page,
  ]);

  const exportUrl = useMemo(() => {
    const p = new URLSearchParams();
    p.set('branch', selectedBranch);
    p.set('month', selectedMonth);
    if (typeFilter !== 'all') p.set('type', typeFilter);
    if (categoryFilter !== 'all') p.set('category', categoryFilter);
    if (sourceFilter !== 'all') p.set('source', sourceFilter);
    if (debouncedSearch.trim()) p.set('q', debouncedSearch.trim());
    return `/api/pnl/transactions/export?${p.toString()}`;
  }, [
    selectedBranch,
    selectedMonth,
    typeFilter,
    categoryFilter,
    sourceFilter,
    debouncedSearch,
  ]);

  const apiUrl = user ? `/api/pnl/transactions?${queryParams}` : null;
  const { data, loading, error, refetch } = useApi<TransactionsApiData>(apiUrl);

  const isAdmin = user?.role === 'ADMIN';

  const handleSavedOrImported = () => {
    setActionMsg({ type: 'success', text: 'บันทึกและอัปเดตรายการธุรกรรมเรียบร้อยแล้ว' });
    refetch();
    void refreshMonths();
  };

  const handleDelete = async (item: PnlTransactionItem) => {
    if (!isAdmin) return;
    if (
      !window.confirm(
        `ยืนยันลบรายการ "${item.categoryOrChannelLabel}" (${baht(item.amount, 2)}) วันที่ ${item.dateStr} ใช่หรือไม่?`
      )
    ) {
      return;
    }

    setDeletingId(item.id);
    setActionMsg(null);
    try {
      await apiFetch(`/api/pnl/transactions/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      setActionMsg({ type: 'success', text: 'ลบรายการธุรกรรมเรียบร้อยแล้ว' });
      refetch();
    } catch (err) {
      setActionMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'ไม่สามารถลบรายการได้',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const items = data?.items ?? [];
  const pagination = data?.pagination;
  const summary = data?.summary;

  return (
    <div className="space-y-4">
      {/* Search, Filter & Action Toolbar */}
      <div className="flex flex-col gap-3 rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="ค้นหาคำอธิบาย, หมวดหมู่ (เช่น วัตถุดิบ, ค่าไฟ, ค่าแรง), ช่องทาง..."
              className="h-9 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as 'all' | 'INCOME' | 'EXPENSE');
              setCategoryFilter('all');
              setPage(1);
            }}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">ทุกประเภท</option>
            <option value="INCOME">รายรับ (Income)</option>
            <option value="EXPENSE">รายจ่าย (Expense)</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">ทุกหมวดหมู่ / ช่องทาง</option>
            {(typeFilter === 'all' || typeFilter === 'INCOME') && (
              <optgroup label="ช่องทางรายรับ (Income)">
                {Object.entries(SALE_CHANNELS).map(([k, label]) => (
                  <option key={k} value={`income_${k}`}>
                    {label}
                  </option>
                ))}
              </optgroup>
            )}
            {(typeFilter === 'all' || typeFilter === 'EXPENSE') && (
              <optgroup label="หมวดหมู่รายจ่าย (Expense)">
                {Object.entries(EXPENSE_CATEGORIES).map(([k, label]) => (
                  <option key={k} value={`expense_${k}`}>
                    {label}
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="all">ทุกแหล่งที่มา</option>
            <option value="DAILY_SALES">Sales Sync (ยอดขายรายวัน)</option>
            <option value="MANUAL">บันทึกเอง (Manual)</option>
            <option value="CSV_IMPORT">นำเข้า CSV</option>
            <option value="D1_MIGRATION">ข้อมูลเดิม (D1)</option>
            <option value="LEGACY_MONTHLY_AGG">ยอดรวมรายเดือนเดิม</option>
          </select>
        </div>

        {/* Action Buttons + Filtered Totals */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          {summary ? (
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-slate-500 dark:text-slate-400">
                รับรวม:{' '}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  +{baht(summary.totalIncome, 2)}
                </strong>
              </span>
              <span className="font-semibold text-slate-500 dark:text-slate-400">
                จ่ายดำเนินงาน:{' '}
                <strong className="text-rose-600 dark:text-rose-400">
                  -{baht(summary.totalOperatingExpense, 2)}
                </strong>
              </span>
              {summary.totalCapex > 0 && (
                <span className="font-semibold text-slate-500 dark:text-slate-400">
                  Capex:{' '}
                  <strong className="text-blue-600 dark:text-blue-400">
                    -{baht(summary.totalCapex, 2)}
                  </strong>
                </span>
              )}
            </div>
          ) : (
            <div />
          )}

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={exportUrl}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-3.5 w-3.5 text-emerald-500" />
              <span>Export CSV</span>
            </a>

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-indigo-500" />
                  <span>Import CSV</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditTarget(null);
                    setAddModalOpen(true);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700"
                >
                  <Plus className="h-4 w-4" />
                  <span>เพิ่มรายจ่าย / ขายน้ำมัน</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {actionMsg && (
        <div
          className={cn(
            'rounded-2xl border px-4 py-2.5 text-xs font-semibold',
            actionMsg.type === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
              : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300'
          )}
        >
          {actionMsg.text}
        </div>
      )}

      {/* Main Ledger Container */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900">
        {loading && !data ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
            กำลังโหลดรายการธุรกรรม...
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <AlertCircle className="h-6 w-6 text-rose-500" />
            <p className="text-sm font-bold text-rose-600 dark:text-rose-400">{error}</p>
            <button
              type="button"
              onClick={refetch}
              className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" /> โหลดใหม่
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">
            ไม่พบข้อมูลธุรกรรมตามเงื่อนไขที่เลือก
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="pb-2.5 font-bold">วันที่</th>
                    <th className="pb-2.5 font-bold">สาขา</th>
                    <th className="pb-2.5 font-bold">ประเภท / แหล่งที่มา</th>
                    <th className="pb-2.5 font-bold">หมวดหมู่ / ช่องทาง</th>
                    <th className="pb-2.5 text-right font-bold">จำนวนเงิน</th>
                    <th className="pb-2.5 pl-4 font-bold">รายละเอียด</th>
                    {isAdmin && <th className="pb-2.5 text-center font-bold">จัดการ</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map((tx) => {
                    const isIncome = tx.type === 'INCOME';
                    const isDailySales = tx.source === 'DAILY_SALES';
                    const salesEditUrl = `/sales?branch=${encodeURIComponent(
                      tx.branchSlug || tx.branchId
                    )}&date=${encodeURIComponent(tx.dateStr)}`;

                    return (
                      <tr
                        key={tx.id}
                        className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="whitespace-nowrap py-3 pr-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {tx.dateStr}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-3 font-medium text-slate-800 dark:text-slate-200">
                          {tx.branchName}
                        </td>
                        <td className="whitespace-nowrap py-3 pr-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[11px] font-bold',
                                isIncome
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                  : tx.category === 'capex'
                                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                                    : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                              )}
                            >
                              {isIncome ? 'รายรับ' : tx.category === 'capex' ? 'Capex' : 'รายจ่าย'}
                            </span>
                            {isDailySales ? (
                              <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                                Sales Sync
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">
                                {SOURCE_LABELS[tx.source] || tx.source}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="whitespace-nowrap py-3 pr-3 font-bold text-slate-800 dark:text-slate-100">
                          {tx.categoryOrChannelLabel}
                        </td>
                        <td
                          className={cn(
                            'whitespace-nowrap py-3 text-right font-extrabold',
                            isIncome
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          )}
                        >
                          {isIncome ? '+' : '-'}
                          {baht(tx.amount, 2)}
                        </td>
                        <td
                          className="max-w-[260px] truncate py-3 pl-4 text-xs text-slate-500 dark:text-slate-400"
                          title={tx.description}
                        >
                          {tx.description || '-'}
                        </td>
                        {isAdmin && (
                          <td className="whitespace-nowrap py-3 text-center">
                            {isDailySales ? (
                              <Link
                                href={salesEditUrl}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 transition hover:bg-indigo-600 hover:text-white dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-600 dark:hover:text-white"
                              >
                                <span>แก้ไขในหน้าลงยอดขาย</span>
                                <ExternalLink className="h-3 w-3" />
                              </Link>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  title="แก้ไขรายการ"
                                  onClick={() => {
                                    setEditTarget(tx);
                                    setAddModalOpen(true);
                                  }}
                                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-indigo-50 hover:text-indigo-600 dark:text-slate-400 dark:hover:bg-indigo-500/20 dark:hover:text-indigo-300"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="ลบรายการ"
                                  disabled={deletingId === tx.id}
                                  onClick={() => void handleDelete(tx)}
                                  className="rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
                                >
                                  {deletingId === tx.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="space-y-2.5 md:hidden">
              {items.map((tx) => {
                const isIncome = tx.type === 'INCOME';
                const isDailySales = tx.source === 'DAILY_SALES';
                const salesEditUrl = `/sales?branch=${encodeURIComponent(
                  tx.branchSlug || tx.branchId
                )}&date=${encodeURIComponent(tx.dateStr)}`;

                return (
                  <div
                    key={tx.id}
                    className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-bold',
                            isIncome
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                          )}
                        >
                          {isIncome ? 'รายรับ' : 'รายจ่าย'}
                        </span>
                        {isDailySales && (
                          <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                            Sales Sync
                          </span>
                        )}
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          {tx.branchName} • {tx.dateStr}
                        </span>
                      </div>
                      <span
                        className={cn(
                          'text-sm font-extrabold',
                          isIncome
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        )}
                      >
                        {isIncome ? '+' : '-'}
                        {baht(tx.amount, 2)}
                      </span>
                    </div>

                    <div className="mt-2 flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                          {tx.categoryOrChannelLabel}
                        </div>
                        {tx.description && (
                          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {tx.description}
                          </p>
                        )}
                      </div>

                      {isAdmin && (
                        <div className="shrink-0">
                          {isDailySales ? (
                            <Link
                              href={salesEditUrl}
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-bold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                            >
                              <span>แก้ในหน้าลงยอดขาย</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditTarget(tx);
                                  setAddModalOpen(true);
                                }}
                                className="rounded-lg bg-white p-1.5 text-slate-600 shadow-xs dark:bg-slate-800 dark:text-slate-300"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(tx)}
                                className="rounded-lg bg-white p-1.5 text-rose-600 shadow-xs dark:bg-slate-800 dark:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination */}
            {pagination && pagination.totalItems > 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 text-xs dark:border-slate-800">
                <span className="text-slate-500 dark:text-slate-400">
                  แสดง {(pagination.page - 1) * pagination.limit + 1} -{' '}
                  {Math.min(pagination.page * pagination.limit, pagination.totalItems)}{' '}
                  จากทั้งหมด{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {pagination.totalItems}
                  </strong>{' '}
                  รายการ
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={pagination.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    ก่อนหน้า
                  </button>
                  <span className="rounded-xl bg-indigo-50 px-3 py-1.5 font-extrabold text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300">
                    หน้า {pagination.page} / {pagination.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={pagination.page >= pagination.totalPages}
                    onClick={() =>
                      setPage((p) => Math.min(pagination.totalPages, p + 1))
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 font-bold text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    ถัดไป
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Admin Modals */}
      {isAdmin && (
        <>
          <AddEditExpenseModal
            open={addModalOpen}
            onClose={() => {
              setAddModalOpen(false);
              setEditTarget(null);
            }}
            onSaved={handleSavedOrImported}
            branches={branches}
            defaultBranchId={selectedBranch}
            editItem={editTarget}
          />
          <BulkImportModal
            open={importModalOpen}
            onClose={() => setImportModalOpen(false)}
            onImported={handleSavedOrImported}
          />
        </>
      )}
    </div>
  );
}
