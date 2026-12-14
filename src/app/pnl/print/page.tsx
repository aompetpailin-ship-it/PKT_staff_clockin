'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Loader2, Printer } from 'lucide-react';
import { TARGET_NET_MARGIN_PCT } from '@/lib/pnl/constants';
import { getCurrentThaiDateStr } from '@/lib/pnl/calculations';
import { apiFetch } from '@/components/pnl/api';
import {
  baht,
  formatMonthLabel,
  formatThaiDateTime,
  pct,
  signedBaht,
} from '@/components/pnl/format';
import type {
  DashboardApiData,
  PnlTransactionItem,
  TransactionsApiData,
} from '@/components/pnl/types';

export default function PnlPrintReportPage() {
  const searchParams = useSearchParams();
  const branchParam = searchParams.get('branch') || 'all';
  const monthParam =
    searchParams.get('month') || getCurrentThaiDateStr().slice(0, 7);

  const [dashboard, setDashboard] = useState<DashboardApiData | null>(null);
  const [transactions, setTransactions] = useState<PnlTransactionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [printedAt, setPrintedAt] = useState('');

  useEffect(() => {
    setPrintedAt(formatThaiDateTime(new Date()));
    let active = true;

    async function loadAll() {
      setLoading(true);
      setError(null);
      try {
        const dashUrl = `/api/pnl/dashboard?branch=${encodeURIComponent(
          branchParam
        )}&month=${encodeURIComponent(monthParam)}`;
        const dashData = await apiFetch<DashboardApiData>(dashUrl);

        // Fetch all pages of monthly transactions for complete ledger print
        const allTxs: PnlTransactionItem[] = [];
        let page = 1;
        let totalPages = 1;
        while (page <= totalPages && page <= 50) {
          const txUrl = `/api/pnl/transactions?branch=${encodeURIComponent(
            branchParam
          )}&month=${encodeURIComponent(monthParam)}&page=${page}&limit=100`;
          const txData = await apiFetch<TransactionsApiData>(txUrl);
          allTxs.push(...txData.items);
          totalPages = txData.pagination.totalPages;
          page++;
        }

        if (!active) return;
        setDashboard(dashData);
        setTransactions(allTxs);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดรายงานพิมพ์ได้');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadAll();
    return () => {
      active = false;
    };
  }, [branchParam, monthParam]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-10 text-slate-600">
        <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
        <p className="text-sm font-semibold">กำลังจัดเตรียมรายงาน P&amp;L สำหรับพิมพ์ PDF...</p>
      </div>
    );
  }

  if (error || !dashboard) {
    return (
      <div className="mx-auto max-w-xl p-10 text-center">
        <p className="text-sm font-bold text-rose-600">
          {error || 'ไม่พบข้อมูลรายงาน'}
        </p>
        <Link
          href="/pnl"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> กลับไปหน้าแดชบอร์ด
        </Link>
      </div>
    );
  }

  const branchName =
    dashboard.selectedBranch?.name ??
    `ทุกสาขาที่มีสิทธิ์ (${dashboard.branches.length} สาขา)`;
  const shareLabel =
    dashboard.userShare.percentage !== null
      ? `${dashboard.userShare.percentage}%`
      : 'รวมตามสิทธิ์';

  return (
    <div className="mx-auto max-w-[210mm] bg-white p-6 text-slate-900 print:max-w-none print:p-0">
      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 10mm; }
          body { background: #ffffff !important; padding: 0 !important; }
          header, footer, .no-print { display: none !important; }
        }
      `}</style>

      {/* Top Action Bar (Hidden when printing) */}
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
        <Link
          href="/pnl"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100"
        >
          <ArrowLeft className="h-4 w-4" />
          กลับหน้าแดชบอร์ด P&amp;L
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs font-extrabold text-white shadow-sm hover:bg-blue-700"
        >
          <Printer className="h-4 w-4" />
          สั่งพิมพ์เอกสาร / บันทึก PDF
        </button>
      </div>

      {/* Report Header */}
      <div className="flex items-center justify-between border-b-2 border-slate-900 pb-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900">ร้านผมขอทอด</h1>
          <p className="text-xs font-medium text-slate-600">
            รายงานสรุปผลประกอบการและงบกำไรขาดทุน (P&amp;L Statement)
          </p>
        </div>
        <span className="rounded bg-slate-900 px-3 py-1 text-xs font-extrabold text-white">
          P&amp;L REPORT
        </span>
      </div>

      {/* Meta Grid */}
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4">
        <div>
          <div className="text-[10px] font-bold uppercase text-slate-500">สาขาที่รายงาน</div>
          <div className="mt-0.5 font-bold text-slate-900">{branchName}</div>
        </div>
        <div>
          <div className="text-[10px] font-bold uppercase text-slate-500">ประจำเดือน</div>
          <div className="mt-0.5 font-bold text-slate-900">
            {formatMonthLabel(dashboard.monthYear)}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-bold uppercase text-slate-500">ผู้ออกรายงาน</div>
          <div className="mt-0.5 font-bold text-slate-900">
            {dashboard.user.displayName} ({dashboard.user.role})
          </div>
        </div>
        <div>
          <div className="text-[10px] font-bold uppercase text-slate-500">วันที่พิมพ์</div>
          <div className="mt-0.5 font-bold text-slate-900">{printedAt}</div>
        </div>
      </div>

      {/* Section 1: KPI Summary */}
      <h2 className="mt-5 border-b border-slate-300 pb-1 text-sm font-extrabold text-slate-900">
        ส่วนที่ 1: สรุปตัวเลขทางการเงินและส่วนแบ่งผู้ถือหุ้น (Executive Financial Summary)
      </h2>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 p-3">
          <div className="text-[11px] font-bold text-slate-500">รายรับรวม (Revenue)</div>
          <div className="mt-1 text-base font-extrabold">{baht(dashboard.financials.revenue)}</div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            ตามสิทธิ์ ({shareLabel}): {baht(dashboard.userShare.revenue)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 p-3">
          <div className="text-[11px] font-bold text-slate-500">รายจ่ายดำเนินงาน</div>
          <div className="mt-1 text-base font-extrabold">
            {baht(dashboard.financials.operatingExpense)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            ตามสิทธิ์ ({shareLabel}): {baht(dashboard.userShare.expense)}
          </div>
        </div>
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3">
          <div className="text-[11px] font-bold text-amber-800">กำไรสุทธิ (Net Profit)</div>
          <div className="mt-1 text-base font-extrabold text-amber-700">
            {baht(dashboard.financials.netProfit)}
          </div>
          <div className="mt-0.5 text-[11px] font-bold text-amber-800">
            ส่วนแบ่งของคุณ ({shareLabel}): {baht(dashboard.userShare.profit)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 p-3">
          <div className="text-[11px] font-bold text-slate-500">อัตรากำไรสุทธิ (Margin)</div>
          <div className="mt-1 text-base font-extrabold">
            {pct(dashboard.financials.netMargin)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            เป้าหมายขั้นต่ำ {TARGET_NET_MARGIN_PCT}%
          </div>
        </div>
      </div>

      {/* Section 2: Shareholder Split */}
      {dashboard.shareholderSplit.length > 0 && (
        <>
          <h2 className="mt-5 border-b border-slate-300 pb-1 text-sm font-extrabold text-slate-900">
            ส่วนที่ 2: ตารางปันผลผู้ถือหุ้น (Shareholder Profit Split)
          </h2>
          <table className="mt-2 w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-100">
                <th className="border border-slate-300 px-2 py-1.5 text-left">ผู้ถือหุ้น</th>
                <th className="border border-slate-300 px-2 py-1.5 text-center">สัดส่วน</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">ปันผลเดือนนี้</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">กำไรสะสมทั้งหมด</th>
              </tr>
            </thead>
            <tbody>
              {dashboard.shareholderSplit.map((sh) => (
                <tr key={sh.userId}>
                  <td className="border border-slate-200 px-2 py-1.5 font-semibold">
                    {sh.displayName} (@{sh.username})
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 text-center">
                    {sh.sharePercent !== null ? `${sh.sharePercent}%` : 'หลายสาขา'}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 text-right font-bold">
                    {baht(sh.monthlyDividend)}
                  </td>
                  <td className="border border-slate-200 px-2 py-1.5 text-right">
                    {baht(sh.cumulativeProfitShare)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {/* Section 3: Actual vs Budget (Revenue-weighted, matching Dashboard 100%, Capex excluded) */}
      <h2 className="mt-5 border-b border-slate-300 pb-1 text-sm font-extrabold text-slate-900">
        ส่วนที่ 3: ตารางวิเคราะห์ค่าใช้จ่ายจริงเทียบเป้างบประมาณ (Actual vs Budget)
      </h2>
      <table className="mt-2 w-full border-collapse text-xs">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 px-2 py-1.5 text-left">หมวดหมู่ค่าใช้จ่าย</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">จ่ายจริง</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">เป้าหมาย (%)</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">เป้าหมาย (บาท)</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">ส่วนต่าง</th>
            <th className="border border-slate-300 px-2 py-1.5 text-center">สถานะ</th>
          </tr>
        </thead>
        <tbody>
          {dashboard.expenseBreakdown.map((item) => (
            <tr key={item.category}>
              <td className="border border-slate-200 px-2 py-1.5 font-semibold">
                {item.categoryName}
              </td>
              <td className="border border-slate-200 px-2 py-1.5 text-right font-bold">
                {baht(item.actualVal)}
              </td>
              <td className="border border-slate-200 px-2 py-1.5 text-right">
                {pct(item.budgetPct)}
              </td>
              <td className="border border-slate-200 px-2 py-1.5 text-right text-slate-600">
                {baht(item.targetVal)}
              </td>
              <td
                className={`border border-slate-200 px-2 py-1.5 text-right font-bold ${
                  item.isOverBudget ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {signedBaht(item.variance)}
              </td>
              <td className="border border-slate-200 px-2 py-1.5 text-center font-bold">
                {item.isOverBudget ? 'เกินเป้า' : 'ปกติ'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Section 4: Monthly Transaction Ledger (Starts on new page when printed) */}
      <h2 className="mt-6 border-b border-slate-300 pb-1 text-sm font-extrabold text-slate-900 print:break-before-page">
        ส่วนที่ 4: บัญชีรายการธุรกรรมประจำเดือน ({transactions.length} รายการ)
      </h2>
      <table className="mt-2 w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 px-2 py-1.5 text-left">วันที่</th>
            <th className="border border-slate-300 px-2 py-1.5 text-left">สาขา</th>
            <th className="border border-slate-300 px-2 py-1.5 text-left">ประเภท</th>
            <th className="border border-slate-300 px-2 py-1.5 text-left">หมวดหมู่ / ช่องทาง</th>
            <th className="border border-slate-300 px-2 py-1.5 text-right">จำนวนเงิน</th>
            <th className="border border-slate-300 px-2 py-1.5 text-left">รายละเอียด</th>
          </tr>
        </thead>
        <tbody>
          {transactions.length === 0 ? (
            <tr>
              <td
                colSpan={6}
                className="border border-slate-200 py-6 text-center text-slate-500"
              >
                ไม่พบรายการธุรกรรมในรอบเดือนนี้
              </td>
            </tr>
          ) : (
            transactions.map((tx) => (
              <tr key={tx.id}>
                <td className="whitespace-nowrap border border-slate-200 px-2 py-1 font-mono">
                  {tx.dateStr}
                </td>
                <td className="whitespace-nowrap border border-slate-200 px-2 py-1">
                  {tx.branchName}
                </td>
                <td className="whitespace-nowrap border border-slate-200 px-2 py-1 font-bold">
                  {tx.type === 'INCOME' ? 'รายรับ' : 'รายจ่าย'}
                </td>
                <td className="whitespace-nowrap border border-slate-200 px-2 py-1">
                  {tx.categoryOrChannelLabel}
                </td>
                <td className="whitespace-nowrap border border-slate-200 px-2 py-1 text-right font-bold">
                  {tx.type === 'INCOME' ? '+' : '-'}
                  {baht(tx.amount, 2)}
                </td>
                <td className="border border-slate-200 px-2 py-1 text-slate-600">
                  {tx.description || '-'}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
