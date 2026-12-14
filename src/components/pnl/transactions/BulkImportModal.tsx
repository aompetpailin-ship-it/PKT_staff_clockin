'use client';

import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  UploadCloud,
  X,
} from 'lucide-react';
import { generateImportTemplate } from '@/lib/pnl/csvParser';
import { EXPENSE_CATEGORIES, ExpenseCategoryCode, SALE_CHANNELS, SaleChannelCode } from '@/lib/pnl/constants';
import { apiFetch } from '../api';
import { baht, cn } from '../format';
import type { ImportCommitData, ImportDryRunData } from '../types';

interface BulkImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export function BulkImportModal({
  open,
  onClose,
  onImported,
}: BulkImportModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rawText, setRawText] = useState('');
  const [preview, setPreview] = useState<ImportDryRunData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  if (!open) return null;

  const handleClose = () => {
    setRawText('');
    setPreview(null);
    setError(null);
    onClose();
  };

  const downloadTemplate = (format: 'matrix' | 'ledger') => {
    const { filename, content } = generateImportTemplate(format);
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const runDryRunPreview = async (textToParse: string) => {
    if (!textToParse.trim()) {
      setError('กรุณาอัปโหลดไฟล์ CSV หรือวางข้อมูลจาก Excel / Google Sheets ก่อน');
      return;
    }
    setLoadingPreview(true);
    setError(null);
    try {
      const data = await apiFetch<ImportDryRunData>('/api/pnl/transactions/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText: textToParse, dryRun: true }),
      });
      setPreview(data);
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบข้อมูลได้');
    } finally {
      setLoadingPreview(false);
    }
  };

  const readFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result ?? '');
      setRawText(text);
      void runDryRunPreview(text);
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleConfirmImport = async () => {
    if (!rawText.trim() || !preview || preview.validCount === 0) return;
    setCommitting(true);
    setError(null);
    try {
      await apiFetch<ImportCommitData>('/api/pnl/transactions/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText, dryRun: false }),
      });
      onImported();
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถนำเข้าข้อมูลได้');
    } finally {
      setCommitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-sm"
      onClick={handleClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                นำเข้าข้อมูลรายจ่าย &amp; ขายน้ำมัน (Bulk CSV / Sheets)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                รองรับทั้งแบบรายวัน (Matrix) และแบบบัญชี (Ledger) • บล็อกช่องทางยอดขายรายวันอัตโนมัติ
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* Template download banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-blue-300 bg-blue-50/70 p-3.5 dark:border-blue-500/40 dark:bg-blue-500/10">
            <div className="text-xs">
              <div className="font-bold text-slate-800 dark:text-slate-100">
                ดาวน์โหลด Template สำหรับกรอกรายจ่าย &amp; ขายน้ำมัน
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                รองรับวันที่ YYYY-MM-DD, DD/MM/YYYY และ พ.ศ. (2569) รวมถึงคอมม่าในเครื่องหมายคำพูด
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => downloadTemplate('matrix')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5 text-emerald-500" />
                Template แบบ Matrix
              </button>
              <button
                type="button"
                onClick={() => downloadTemplate('ledger')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Download className="h-3.5 w-3.5 text-indigo-500" />
                Template แบบ Ledger
              </button>
            </div>
          </div>

          {/* Dropzone */}
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) readFile(f);
            }}
            className={cn(
              'flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed p-5 text-center transition',
              dragOver
                ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-500/15'
                : 'border-slate-200 bg-slate-50/70 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-800/40'
            )}
          >
            <UploadCloud className="h-7 w-7 text-indigo-500" />
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              คลิกเพื่อเลือกไฟล์ .csv หรือลากไฟล์มาวางที่นี่
            </p>
            <span className="text-[11px] text-slate-400">UTF-8 CSV / TSV</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.txt"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) readFile(f);
                e.target.value = '';
              }}
            />
          </div>

          {/* Paste Textarea */}
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
              หรือวางข้อความจาก Excel / Google Sheets โดยตรง
            </label>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                setPreview(null);
              }}
              placeholder={
                '2026-11-01, สาขาลาดพร้าว, รายจ่าย, RM, 5200, ซื้อไก่สดและแป้งทอด\n2026-11-01, สาขาเมืองทอง, รายรับ, ขายน้ำมัน, 2400, ขายน้ำมันทอดใช้แล้ว'
              }
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => void runDryRunPreview(rawText)}
              disabled={loadingPreview || !rawText.trim()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-500/30 dark:bg-indigo-500/15 dark:text-indigo-200"
            >
              {loadingPreview ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              <span>ตรวจสอบข้อมูลก่อนนำเข้า (Dry-Run Preview)</span>
            </button>

            {preview && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  รูปแบบ: {preview.format.toUpperCase()}
                </span>
                <span className="rounded-lg bg-emerald-100 px-2.5 py-1 font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                  ผ่าน {preview.validCount} รายการ
                </span>
                {preview.errorCount > 0 && (
                  <span className="rounded-lg bg-rose-100 px-2.5 py-1 font-bold text-rose-700 dark:bg-rose-500/20 dark:text-rose-300">
                    ผิดพลาด {preview.errorCount} แถว
                  </span>
                )}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Validation Errors List */}
          {preview && preview.errors.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 dark:border-amber-500/30 dark:bg-amber-500/10">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4" />
                <span>รายการที่ไม่ผ่านการตรวจสอบ (จะไม่ถูกนำเข้า)</span>
              </div>
              <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-amber-900 dark:text-amber-200">
                {preview.errors.map((e, idx) => (
                  <li key={idx}>
                    <strong>แถว {e.rowNumber}:</strong> {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Valid Rows Preview Table */}
          {preview && preview.previewRows.length > 0 && (
            <div className="max-h-56 overflow-auto rounded-2xl border border-slate-200 dark:border-slate-700">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="px-2.5 py-2 font-bold">#</th>
                    <th className="px-2.5 py-2 font-bold">วันที่</th>
                    <th className="px-2.5 py-2 font-bold">สาขา</th>
                    <th className="px-2.5 py-2 font-bold">ประเภท</th>
                    <th className="px-2.5 py-2 font-bold">หมวดหมู่ / ช่องทาง</th>
                    <th className="px-2.5 py-2 text-right font-bold">จำนวนเงิน</th>
                    <th className="px-2.5 py-2 font-bold">รายละเอียด</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {preview.previewRows.map((row, idx) => {
                    const catLabel =
                      row.type === 'INCOME'
                        ? SALE_CHANNELS[(row.channelCode || 'oil_sales') as SaleChannelCode] ||
                          row.channelCode
                        : EXPENSE_CATEGORIES[(row.category || 'others') as ExpenseCategoryCode] ||
                          row.category;
                    return (
                      <tr key={idx}>
                        <td className="px-2.5 py-1.5 text-slate-400">{idx + 1}</td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 font-mono">
                          {row.dateStr}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5">{row.branchName}</td>
                        <td className="px-2.5 py-1.5">
                          <span
                            className={cn(
                              'rounded px-1.5 py-0.5 text-[10px] font-bold',
                              row.type === 'INCOME'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                                : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                            )}
                          >
                            {row.type === 'INCOME' ? 'รายรับ' : 'รายจ่าย'}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 font-semibold">
                          {catLabel}
                        </td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-bold">
                          {baht(row.amount, 2)}
                        </td>
                        <td className="max-w-[180px] truncate px-2.5 py-1.5 text-slate-500">
                          {row.description}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <button
            type="button"
            onClick={handleClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={handleConfirmImport}
            disabled={committing || !preview || preview.validCount === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
          >
            {committing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            <span>
              ยืนยันนำเข้า {preview?.validCount ? `(${preview.validCount} รายการ)` : ''}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
