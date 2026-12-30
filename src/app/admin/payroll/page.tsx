'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { getThaiMonthYearStr } from '@/lib/dateUtils';
import { formatMinutesThai } from '@/lib/payroll/partTimeHours';

export default function AdminPayrollPage() {
  const [monthYear, setMonthYear] = useState(getThaiMonthYearStr());
  const [branchId, setBranchId] = useState('ALL');
  const [branches, setBranches] = useState<any[]>([]);
  const [summary, setSummary] = useState<any | null>(null);
  const [salesRecords, setSalesRecords] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // staffCountOverride editing state per DailySales row
  const [overrideEdits, setOverrideEdits] = useState<Record<string, string>>({});
  const [savingOverrideId, setSavingOverrideId] = useState<string | null>(null);

  // Lock / Unlock modal state
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [unlockReason, setUnlockReason] = useState('');
  const [lockingAction, setLockingAction] = useState(false);
  const [sendingLineSummary, setSendingLineSummary] = useState(false);

  // Expanded Part-Time & Full-Time daily breakdown state
  const [expandedPtIds, setExpandedPtIds] = useState<Record<string, boolean>>({});
  const [expandedFtIds, setExpandedFtIds] = useState<Record<string, boolean>>({});

  const loadData = useCallback(async (targetMonth: string, targetBranch: string) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ monthYear: targetMonth });
      if (targetBranch !== 'ALL') qs.set('branchId', targetBranch);

      const [bRes, sumRes, salesRes] = await Promise.all([
        fetch('/api/branches', { cache: 'no-store' }),
        fetch(`/api/payroll/summary?${qs.toString()}`, { cache: 'no-store' }),
        fetch(`/api/sales?${qs.toString()}`, { cache: 'no-store' }),
      ]);

      const [bJson, sumJson, salesJson] = await Promise.all([
        bRes.json(),
        sumRes.json(),
        salesRes.json(),
      ]);

      if (bJson.success && Array.isArray(bJson.branches)) setBranches(bJson.branches);
      if (sumJson.success) setSummary(sumJson);
      if (salesJson.success && Array.isArray(salesJson.dailySales)) {
        setSalesRecords(salesJson.dailySales);
        const initialOverrides: Record<string, string> = {};
        for (const ds of salesJson.dailySales) {
          initialOverrides[ds.id] =
            ds.staffCountOverride !== null && ds.staffCountOverride !== undefined
              ? String(ds.staffCountOverride)
              : '';
        }
        setOverrideEdits(initialOverrides);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(monthYear, branchId);
  }, [monthYear, branchId, loadData]);

  const handleLockPeriod = async () => {
    if (
      !confirm(
        `ต้องการล็อกงวดเงินเดือน ${monthYear} ใช่หรือไม่?\n\nหลังล็อกแล้ว การแก้ไขยอดขายย้อนหลังจะไม่เปลี่ยนยอดโบนัสที่จ่ายไปแล้ว และระบบจะป้องกันการแก้ไขเวลาเข้างาน/การลาจนกว่าจะปลดล็อก`
      )
    ) {
      return;
    }

    setLockingAction(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/payroll/locks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthYear,
          branchId: branchId === 'ALL' ? null : branchId,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถล็อกงวดได้' });
        return;
      }
      setFeedback({ type: 'success', text: json.message || 'ล็อกงวดเงินเดือนเรียบร้อยแล้ว' });
      await loadData(monthYear, branchId);
    } finally {
      setLockingAction(false);
    }
  };

  const handleUnlockPeriod = async (e: React.FormEvent) => {
    e.preventDefault();
    if (unlockReason.trim().length < 3) {
      alert('กรุณาระบุเหตุผลการปลดล็อกอย่างน้อย 3 ตัวอักษร');
      return;
    }
    setLockingAction(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/payroll/locks', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          monthYear,
          branchId: branchId === 'ALL' ? null : branchId,
          unlockReason: unlockReason.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถปลดล็อกงวดได้' });
        return;
      }
      setShowUnlockModal(false);
      setUnlockReason('');
      setFeedback({ type: 'success', text: json.message || 'ปลดล็อกงวดเงินเดือนเรียบร้อยแล้ว' });
      await loadData(monthYear, branchId);
    } finally {
      setLockingAction(false);
    }
  };

  const handleSaveStaffOverride = async (ds: any) => {
    setSavingOverrideId(ds.id);
    setFeedback(null);
    try {
      const raw = (overrideEdits[ds.id] ?? '').trim();
      const staffCountOverride = raw === '' ? null : Number(raw);

      const channelsPayload =
        ds.channels && Object.keys(ds.channels).length > 0
          ? ds.channels
          : { storefront: ds.totalSales };

      const res = await fetch('/api/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: ds.branchId,
          dateStr: ds.dateStr,
          channels: channelsPayload,
          staffCountOverride,
          source: 'WEB_ADMIN',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          text: json.error || 'ไม่สามารถอัปเดต staffCountOverride ได้',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: `อัปเดตจำนวนพนักงานคิดโบนัส (${ds.dateStr} - ${ds.branch?.code}) เรียบร้อยแล้ว`,
      });
      await loadData(monthYear, branchId);
    } finally {
      setSavingOverrideId(null);
    }
  };

  const handleSendLineSummary = async () => {
    if (
      !confirm(
        `ต้องการส่งสรุปเข้างานและเงินพิเศษประจำเดือน ${monthYear} (Flex Card แยก 4 สาขา) เข้าแชทส่วนตัว Admin ทาง LINE ใช่หรือไม่?`
      )
    ) {
      return;
    }
    setSendingLineSummary(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/payroll/monthly-line-summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ monthYear, force: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          text: json.error || 'ไม่สามารถส่งสรุปเข้างานเข้า LINE ได้',
        });
        return;
      }
      setFeedback({
        type: 'success',
        text: json.message || `ส่งสรุปเข้างานเดือน ${monthYear} เข้า LINE เรียบร้อยแล้ว`,
      });
    } finally {
      setSendingLineSummary(false);
    }
  };

  const handleExportCsv = () => {
    if (!summary) return;
    const allRows = [...(summary.fullTimePayroll || []), ...(summary.partTimePayroll || [])];
    if (allRows.length === 0) return;

    const headers = [
      'ชื่อ-นามสกุล',
      'ชื่อเล่น',
      'สาขาประจำ',
      'ประเภทจ้างงาน',
      'จำนวนกะเข้างาน',
      'วันทำงานเต็มวัน (วัน)',
      'กะเย็นวันหยุด B2 (กะ)',
      'ชั่วโมงเรทปกติ (ชม.)',
      'ชั่วโมง OT (ชม.)',
      'ชั่วโมงทำงานรวม (ชม.)',
      'วันรอตรวจเวลาออก',
      'เบี้ยขยัน (บาท)',
      'โบนัสยอดขาย (บาท)',
      'ค่ากะฉุกเฉิน (บาท)',
      'ค่าวันทำเกิน/กะเย็น B2 (บาท)',
      'รวมเงินพิเศษ (บาท)',
      'หักหยุดเสาร์อาทิตย์ (บาท)',
      'ยอดจ่ายสุทธิ (บาท)',
    ];

    const escapeCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

    const rows = allRows.map((r: any) => [
      escapeCell(r.employee.fullName),
      escapeCell(r.employee.nickname || ''),
      escapeCell(r.employee.homeBranchName),
      escapeCell(r.employee.employmentType === 'PART_TIME' ? 'Part-Time' : 'Full-Time'),
      r.shiftsCount,
      r.fullDayShiftsCount ?? '',
      r.eveningCoverShiftsCount ?? '',
      r.partTimeHours ? r.partTimeHours.regularHours : '',
      r.partTimeHours ? r.partTimeHours.otHours : '',
      r.partTimeHours ? r.partTimeHours.totalHours : '',
      r.partTimeHours ? r.partTimeHours.pendingReviewDaysCount : '',
      r.diligenceAmount,
      r.bonusAmount,
      r.emergencyPay,
      r.extraWorkdayPay || 0,
      r.totalExtraPay,
      r.totalWeekendDeduction,
      r.totalNetPay,
    ]);

    const csv = '\uFEFF' + [headers.join(','), ...rows.map((r: any[]) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PKT_Payroll_Summary_${monthYear}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const fullTimeRows = summary?.fullTimePayroll || [];
  const partTimeRows = summary?.partTimePayroll || [];
  const totals = summary?.totals;

  return (
    <div className="space-y-5">
      {/* Toolbar & Period Lock Control */}
      <div className="bg-white border border-[#EBE4D8] rounded-3xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="month"
            value={monthYear}
            onChange={(e) => setMonthYear(e.target.value)}
            className="px-3 py-2 rounded-2xl bg-[#FAF5EF] border border-[#E5DDD4] text-xs font-extrabold"
          />
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="px-3 py-2 rounded-2xl bg-[#FAF5EF] border border-[#E5DDD4] text-xs font-extrabold"
          >
            <option value="ALL">🌐 ทุกสาขา</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} {b.displayNameTh || b.name}
              </option>
            ))}
          </select>

          {summary?.isLocked ? (
            <span className="px-3 py-1.5 rounded-full bg-red-100 text-red-800 border border-red-200 text-xs font-extrabold">
              🔒 ล็อกงวดแล้ว {summary.fromSnapshot ? '(Frozen Snapshot)' : ''}
            </span>
          ) : (
            <span className="px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold">
              🔓 งวดเปิด (Live)
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {summary?.isLocked ? (
            <button
              type="button"
              onClick={() => setShowUnlockModal(true)}
              disabled={lockingAction}
              className="px-3.5 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold cursor-pointer"
            >
              🔓 ปลดล็อกงวดเงินเดือน
            </button>
          ) : (
            <button
              type="button"
              onClick={handleLockPeriod}
              disabled={lockingAction}
              className="px-3.5 py-2 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-xs font-extrabold cursor-pointer"
            >
              🔒 ล็อกงวดจ่ายเงินเดือน
            </button>
          )}
          <button
            type="button"
            onClick={handleSendLineSummary}
            disabled={sendingLineSummary}
            className="px-3.5 py-2 rounded-2xl bg-[#06C755] hover:bg-[#05B34C] text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
          >
            {sendingLineSummary ? 'กำลังส่ง LINE...' : '📤 ส่งสรุปเข้า LINE'}
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-2xl bg-[#2D2A26] hover:bg-[#1E1C1A] text-white text-xs font-extrabold cursor-pointer"
          >
            📥 ส่งออก CSV (UTF-8)
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-bold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Totals Strip */}
      {totals && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
          <div className="bg-white border border-[#EBE4D8] rounded-2xl p-3.5">
            <p className="text-[11px] font-bold text-stone-500">โบนัสยอดขายรวม</p>
            <p className="text-lg font-black text-emerald-700">฿{totals.totalBonus.toLocaleString()}</p>
          </div>
          <div className="bg-white border border-[#EBE4D8] rounded-2xl p-3.5">
            <p className="text-[11px] font-bold text-stone-500">เบี้ยขยันรวม</p>
            <p className="text-lg font-black text-[#EA580C]">฿{totals.totalDiligence.toLocaleString()}</p>
          </div>
          <div className="bg-white border border-[#EBE4D8] rounded-2xl p-3.5">
            <p className="text-[11px] font-bold text-stone-500">ค่ากะฉุกเฉิน/แทน</p>
            <p className="text-lg font-black text-sky-700">฿{totals.totalEmergencyPay.toLocaleString()}</p>
          </div>
          <div className="bg-white border border-[#EBE4D8] rounded-2xl p-3.5">
            <p className="text-[11px] font-bold text-stone-500">ทำเกิน/กะเย็น B2</p>
            <p className="text-lg font-black text-indigo-700">
              ฿{(totals.totalExtraWorkdayPay || 0).toLocaleString()}
            </p>
          </div>
          <div className="bg-white border border-[#EBE4D8] rounded-2xl p-3.5">
            <p className="text-[11px] font-bold text-stone-500">หักหยุด ส.-อา.</p>
            <p className="text-lg font-black text-red-600">-฿{totals.totalWeekendDeduction.toLocaleString()}</p>
          </div>
          <div className="bg-[#2D2A26] text-white rounded-2xl p-3.5 col-span-2 md:col-span-1">
            <p className="text-[11px] font-bold text-stone-300">ยอดจ่ายพิเศษสุทธิ</p>
            <p className="text-lg font-black">฿{totals.grandTotalNet.toLocaleString()}</p>
          </div>
        </div>
      )}

      {/* Full-Time Payroll Table */}
      <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-3">
        <h3 className="font-extrabold text-sm text-stone-900">
          💵 สรุปยอดจ่ายเงินพิเศษพนักงานประจำ (Full-Time • {fullTimeRows.length} คน)
        </h3>
        {loading ? (
          <p className="py-8 text-center text-xs text-stone-400">กำลังโหลดข้อมูล...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                  <th className="p-2.5">พนักงาน</th>
                  <th className="p-2.5">สาขา</th>
                  <th className="p-2.5 text-center">กะงาน</th>
                  <th className="p-2.5 text-right">โบนัสยอดขาย</th>
                  <th className="p-2.5 text-right">เบี้ยขยัน</th>
                  <th className="p-2.5 text-right">กะฉุกเฉิน</th>
                  <th className="p-2.5 text-right">ทำเกิน/กะเย็น B2</th>
                  <th className="p-2.5 text-right">หัก ส.-อา.</th>
                  <th className="p-2.5 text-right">สุทธิ</th>
                  <th className="p-2.5 text-right">รายวัน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EBE2]">
                {fullTimeRows.map((row: any) => {
                  const isExpanded = Boolean(expandedFtIds[row.employee.id]);
                  const fullDays = row.fullDayShiftsCount ?? row.shiftsCount;
                  const eveCovers = row.eveningCoverShiftsCount ?? 0;
                  const attList = Array.isArray(row.attendanceDetails) ? row.attendanceDetails : [];
                  const dayOffList = Array.isArray(row.dayOffDetails) ? row.dayOffDetails : [];
                  return (
                    <React.Fragment key={row.employee.id}>
                      <tr className="hover:bg-[#FCFAF7]">
                        <td className="p-2.5">
                          <div className="font-extrabold text-stone-900 flex items-center gap-1.5 flex-wrap">
                            <span>
                              {row.employee.fullName} ({row.employee.nickname || '-'})
                            </span>
                            {row.employee.excludeFromSalesBonus && (
                              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                                ไม่ร่วมโบนัสยอดขาย
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-stone-500">{row.diligenceStatus}</div>
                        </td>
                        <td className="p-2.5 font-bold text-stone-700">{row.employee.homeBranchName}</td>
                        <td className="p-2.5 text-center font-mono font-bold">
                          <div>{row.shiftsCount}</div>
                          <div className="text-[10px] text-stone-500 font-sans font-semibold">
                            {eveCovers > 0
                              ? `${fullDays} เต็มวัน + ${eveCovers} กะเย็น`
                              : `${fullDays} วัน`}
                          </div>
                        </td>
                        <td className="p-2.5 text-right font-bold text-emerald-700">
                          {row.employee.excludeFromSalesBonus && row.bonusAmount === 0 ? (
                            <span className="text-stone-400 font-semibold text-[11px]">ยกเว้น</span>
                          ) : (
                            <>
                              +฿{row.bonusAmount.toLocaleString()}
                              <div className="text-[10px] text-stone-400">{row.bonusDaysCount} วัน</div>
                            </>
                          )}
                        </td>
                        <td className="p-2.5 text-right font-bold text-[#EA580C]">
                          +฿{row.diligenceAmount.toLocaleString()}
                        </td>
                        <td className="p-2.5 text-right font-bold text-sky-700">
                          +฿{row.emergencyPay.toLocaleString()}
                        </td>
                        <td className="p-2.5 text-right font-bold text-indigo-700">
                          {(row.extraWorkdayPay || 0) > 0 ? (
                            <>
                              +฿{(row.extraWorkdayPay || 0).toLocaleString()}
                              {Array.isArray(row.extraWorkdayDetails) &&
                                row.extraWorkdayDetails.length > 0 && (
                                  <div className="text-[10px] text-indigo-500 font-normal">
                                    {row.extraWorkdayDetails
                                      .map(
                                        (d: any) =>
                                          `${d.type === 'EVENING_7TH_DAY' ? 'กะเย็น' : '7วัน'} +${d.amount}`
                                      )
                                      .join(', ')}
                                  </div>
                                )}
                            </>
                          ) : (
                            <span className="text-stone-300 font-normal">0</span>
                          )}
                        </td>
                        <td className="p-2.5 text-right font-bold text-red-600">
                          {row.totalWeekendDeduction > 0
                            ? `-฿${row.totalWeekendDeduction.toLocaleString()}`
                            : '0'}
                        </td>
                        <td className="p-2.5 text-right font-black text-stone-900">
                          ฿{row.totalNetPay.toLocaleString()}
                        </td>
                        <td className="p-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedFtIds((prev) => ({
                                ...prev,
                                [row.employee.id]: !prev[row.employee.id],
                              }))
                            }
                            className="px-2 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                          >
                            {isExpanded ? 'ซ่อน ▲' : 'ดูรายวัน ▼'}
                          </button>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr>
                          <td colSpan={10} className="p-3 bg-[#FAF7F2] space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <div className="font-extrabold text-stone-800">
                                📅 รายละเอียดวันทำงานจริงของ {row.employee.fullName} ({row.employee.nickname || '-'}):
                                <span className="ml-2 text-emerald-700">เต็มวัน {fullDays} วัน</span>
                                {eveCovers > 0 && (
                                  <span className="ml-2 text-indigo-700">
                                    • กะเย็นวันหยุด B2 {eveCovers} กะ (+฿{(eveCovers * 250).toLocaleString()})
                                  </span>
                                )}
                                <span className="ml-2 text-stone-500">
                                  • วันหยุด/ลา {dayOffList.length} วัน
                                </span>
                              </div>
                            </div>

                            {attList.length > 0 && (
                              <div className="overflow-x-auto rounded-2xl border border-[#EBE4D8] bg-white">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead>
                                    <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                                      <th className="p-2">วันที่เข้างาน</th>
                                      <th className="p-2">สาขา</th>
                                      <th className="p-2">เวลาเข้า - ออก</th>
                                      <th className="p-2">ประเภทกะ</th>
                                      <th className="p-2">สถานะ</th>
                                      <th className="p-2">หมายเหตุ</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#F1EBE2]">
                                    {attList.map((att: any) => (
                                      <tr
                                        key={att.id}
                                        className={
                                          att.shiftType === 'DAY_OFF_EVENING'
                                            ? 'bg-indigo-50/50'
                                            : ''
                                        }
                                      >
                                        <td className="p-2 font-mono font-bold whitespace-nowrap">
                                          {att.dateStr}
                                        </td>
                                        <td className="p-2 font-bold text-stone-700">
                                          {att.branchLabel}
                                        </td>
                                        <td className="p-2 font-mono whitespace-nowrap">
                                          {att.clockInTime} - {att.clockOutTime || 'ยังไม่ลงออก'}
                                        </td>
                                        <td className="p-2">
                                          <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                              att.shiftType === 'DAY_OFF_EVENING'
                                                ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                                : 'bg-emerald-50 text-emerald-800'
                                            }`}
                                          >
                                            {att.shiftType === 'DAY_OFF_EVENING'
                                              ? '🌙 กะเย็นวันหยุด B2 (+250฿)'
                                              : att.shiftType === 'FULL_DAY'
                                              ? '☀️ เต็มวัน'
                                              : att.shiftType}
                                          </span>
                                        </td>
                                        <td className="p-2 font-bold">
                                          {att.status}
                                          {att.lateMinutes > 0 && (
                                            <span className="ml-1 text-[10px] text-stone-400">
                                              ({att.lateMinutes} น.)
                                            </span>
                                          )}
                                        </td>
                                        <td className="p-2 text-stone-500">{att.notes || '-'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {dayOffList.length > 0 && (
                              <div className="rounded-2xl border border-[#EBE4D8] bg-white p-2.5 text-[11px]">
                                <div className="font-bold text-stone-700 mb-1.5">
                                  🗓️ วันหยุด / ไม่ได้ลงเวลา ({dayOffList.length} วัน):
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {dayOffList.map((d: any) => (
                                    <span
                                      key={d.dateStr}
                                      className={`px-2 py-0.5 rounded-lg border text-[10px] font-semibold ${
                                        d.penaltyAmount > 0
                                          ? 'bg-red-50 border-red-200 text-red-700'
                                          : d.type === 'COMP_DAY_OFF'
                                          ? 'bg-sky-50 border-sky-200 text-sky-800'
                                          : d.type === 'STORE_HOLIDAY'
                                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                          : 'bg-stone-50 border-stone-200 text-stone-600'
                                      }`}
                                    >
                                      {d.dateStr} ({d.dayName}) — {d.reason}
                                      {d.penaltyAmount > 0 ? ` [-฿${d.penaltyAmount}]` : ''}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Part-Time Summary (Regular Hours + OT Hours Breakdown) */}
      {partTimeRows.length > 0 && (
        <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-extrabold text-sm text-stone-900">
                ⏳ สรุปชั่วโมงทำงานพนักงาน Part-Time ({partTimeRows.length} คน)
              </h3>
              <p className="text-[11px] text-stone-500">
                เกณฑ์เรทปกติไม่เกิน 8 ชม./วัน • ส่วนที่เกิน 8 ชม./วัน นับเป็นชั่วโมง OT (คิดตามนาทีจริง ไม่หักพักเบรก • วันปิดกะอัตโนมัติ/ยังไม่ลงออกแยกไว้รอตรวจสอบ)
              </p>
            </div>
            <Link
              href="/admin/attendance"
              className="px-3 py-1.5 rounded-xl bg-[#FAF5EF] hover:bg-[#F3ECE2] border border-[#E5DDD4] text-[11px] font-bold text-stone-700"
            >
              🕒 แก้ไขเวลาเข้า-ออกงาน
            </Link>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                  <th className="p-2.5">พนักงาน</th>
                  <th className="p-2.5">สาขา</th>
                  <th className="p-2.5 text-center">วันทำงาน</th>
                  <th className="p-2.5 text-right">ชั่วโมงเรทปกติ (≤8 ชม./วัน)</th>
                  <th className="p-2.5 text-right">ชั่วโมง OT (&gt;8 ชม./วัน)</th>
                  <th className="p-2.5 text-right">ชั่วโมงรวม</th>
                  <th className="p-2.5">สถานะเวลาออก</th>
                  <th className="p-2.5 text-right">รายละเอียด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EBE2]">
                {partTimeRows.map((row: any) => {
                  const pt = row.partTimeHours;
                  const isExpanded = Boolean(expandedPtIds[row.employee.id]);
                  return (
                    <React.Fragment key={row.employee.id}>
                      <tr className="hover:bg-[#FCFAF7]">
                        <td className="p-2.5 font-extrabold text-stone-900">
                          {row.employee.fullName} ({row.employee.nickname || '-'})
                        </td>
                        <td className="p-2.5 font-bold text-stone-700">
                          {row.employee.homeBranchName}
                        </td>
                        <td className="p-2.5 text-center font-mono font-bold">
                          {pt ? pt.validDaysCount : row.shiftsCount} วัน
                          <div className="text-[10px] text-stone-400 font-normal">
                            ({row.shiftsCount} กะ)
                          </div>
                        </td>
                        <td className="p-2.5 text-right font-extrabold text-emerald-700">
                          {pt ? formatMinutesThai(pt.regularMinutes) : '-'}
                          {pt && (
                            <div className="text-[10px] text-stone-500 font-mono">
                              {pt.regularHours.toFixed(2)} ชม.
                            </div>
                          )}
                        </td>
                        <td className="p-2.5 text-right font-extrabold text-[#EA580C]">
                          {pt ? (
                            pt.otMinutes > 0 ? (
                              <>
                                {formatMinutesThai(pt.otMinutes)}
                                <div className="text-[10px] text-orange-600 font-mono">
                                  {pt.otHours.toFixed(2)} ชม. ({pt.otDaysCount} วัน)
                                </div>
                              </>
                            ) : (
                              <span className="text-stone-400 font-normal">0 ชม.</span>
                            )
                          ) : (
                            '-'
                          )}
                        </td>
                        <td className="p-2.5 text-right font-black text-stone-900">
                          {pt ? formatMinutesThai(pt.totalMinutes) : '-'}
                          {pt && (
                            <div className="text-[10px] text-stone-500 font-mono">
                              {pt.totalHours.toFixed(2)} ชม.
                            </div>
                          )}
                        </td>
                        <td className="p-2.5">
                          {pt && pt.pendingReviewDaysCount > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                              ⚠️ รอตรวจเวลาออก {pt.pendingReviewDaysCount} วัน
                            </span>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              ✅ ครบถ้วน
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPtIds((prev) => ({
                                ...prev,
                                [row.employee.id]: !prev[row.employee.id],
                              }))
                            }
                            className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 font-bold cursor-pointer"
                          >
                            {isExpanded ? 'ซ่อนรายวัน ▲' : 'ดูรายวัน ▼'}
                          </button>
                        </td>
                      </tr>

                      {isExpanded && pt && (
                        <tr>
                          <td colSpan={8} className="p-3 bg-[#FAF7F2]">
                            {pt.dailyDetails.length === 0 ? (
                              <p className="text-center text-stone-400 py-3">
                                ไม่มีประวัติลงเวลาในเดือนนี้
                              </p>
                            ) : (
                              <div className="overflow-x-auto rounded-2xl border border-[#EBE4D8] bg-white">
                                <table className="w-full text-left text-[11px] border-collapse">
                                  <thead>
                                    <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                                      <th className="p-2">วันที่</th>
                                      <th className="p-2">สาขา</th>
                                      <th className="p-2">เวลาเข้า - ออก</th>
                                      <th className="p-2 text-right">เรทปกติ</th>
                                      <th className="p-2 text-right">OT</th>
                                      <th className="p-2 text-right">รวมวันนั้น</th>
                                      <th className="p-2">หมายเหตุ / สถานะ</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#F1EBE2]">
                                    {pt.dailyDetails.map((day: any) => (
                                      <tr
                                        key={day.dateStr}
                                        className={day.issue ? 'bg-amber-50/70' : ''}
                                      >
                                        <td className="p-2 font-mono font-bold whitespace-nowrap">
                                          {day.dateStr}
                                        </td>
                                        <td className="p-2 font-bold text-stone-700">
                                          {day.branchLabel}
                                        </td>
                                        <td className="p-2 font-mono whitespace-nowrap">
                                          {day.clockInTime} - {day.clockOutTime || 'ยังไม่ลงออก'}
                                        </td>
                                        <td className="p-2 text-right font-bold text-emerald-700">
                                          {day.totalMinutes > 0 ? (
                                            <>
                                              {formatMinutesThai(day.regularMinutes)}{' '}
                                              <span className="text-[10px] text-stone-400 font-mono">
                                                ({day.regularHours.toFixed(2)})
                                              </span>
                                            </>
                                          ) : (
                                            '-'
                                          )}
                                        </td>
                                        <td className="p-2 text-right font-bold text-[#EA580C]">
                                          {day.otMinutes > 0 ? (
                                            <>
                                              {formatMinutesThai(day.otMinutes)}{' '}
                                              <span className="text-[10px] text-orange-500 font-mono">
                                                ({day.otHours.toFixed(2)})
                                              </span>
                                            </>
                                          ) : (
                                            <span className="text-stone-300">-</span>
                                          )}
                                        </td>
                                        <td className="p-2 text-right font-black text-stone-900">
                                          {day.totalMinutes > 0 ? (
                                            <>
                                              {formatMinutesThai(day.totalMinutes)}{' '}
                                              <span className="text-[10px] text-stone-500 font-mono">
                                                ({day.totalHours.toFixed(2)})
                                              </span>
                                            </>
                                          ) : (
                                            '-'
                                          )}
                                        </td>
                                        <td className="p-2">
                                          {day.issue ? (
                                            <span className="text-amber-900 font-bold">
                                              ⚠️ {day.issueLabel}
                                            </span>
                                          ) : (
                                            <span className="text-stone-500">
                                              {day.notes || '-'}
                                            </span>
                                          )}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DailySales staffCountOverride Control Table */}
      <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-3">
        <div>
          <h3 className="font-extrabold text-sm text-stone-900">
            ⚙️ ปรับจำนวนพนักงานคิดโบนัส (staffCountOverride) รายวัน — {monthYear}
          </h3>
          <p className="text-xs text-stone-500">
            เว้นว่างเพื่อใช้จำนวนพนักงาน Full-Time ที่เข้างานจริง หรือระบุตัวเลขเพื่อกำหนดเกณฑ์โบนัสเฉพาะวัน (ต้องปลดล็อกงวดก่อนแก้ไข)
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                <th className="p-2.5">วันที่</th>
                <th className="p-2.5">สาขา</th>
                <th className="p-2.5 text-right">ยอดขาย (ไม่รวมน้ำมัน)</th>
                <th className="p-2.5">ผู้รับโบนัส</th>
                <th className="p-2.5">staffCountOverride</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EBE2]">
              {salesRecords.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-stone-400">
                    ไม่พบรายการยอดขายในเดือนนี้
                  </td>
                </tr>
              ) : (
                salesRecords.map((ds) => (
                  <tr key={ds.id} className="hover:bg-[#FCFAF7]">
                    <td className="p-2.5 font-mono font-bold">
                      {ds.dateStr}
                      {ds.bonusRecalcSkippedDueToLock && (
                        <span className="ml-1.5 text-[10px] bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded font-bold">
                          ข้าม Recalc (ล็อกงวด)
                        </span>
                      )}
                    </td>
                    <td className="p-2.5 font-bold text-[#EA580C]">
                      {ds.branch?.code} {ds.branch?.displayNameTh || ds.branch?.name}
                    </td>
                    <td className="p-2.5 text-right font-black">
                      ฿{Number(ds.totalSales).toLocaleString()}
                    </td>
                    <td className="p-2.5">
                      {ds.bonusPayouts?.length > 0 ? (
                        <span className="text-emerald-700 font-bold">
                          {ds.bonusPayouts.length} คน (+฿{ds.bonusPayouts[0]?.amount}/คน)
                        </span>
                      ) : (
                        <span className="text-stone-400">ไม่ผ่านเกณฑ์</span>
                      )}
                    </td>
                    <td className="p-2.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={20}
                          placeholder="Auto"
                          disabled={summary?.isLocked}
                          value={overrideEdits[ds.id] ?? ''}
                          onChange={(e) =>
                            setOverrideEdits((p) => ({ ...p, [ds.id]: e.target.value }))
                          }
                          className="w-20 p-1.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-lg text-center font-bold disabled:opacity-50"
                        />
                        <button
                          type="button"
                          disabled={summary?.isLocked || savingOverrideId === ds.id}
                          onClick={() => handleSaveStaffOverride(ds)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#2D2A26] hover:bg-[#1E1C1A] text-white font-bold disabled:opacity-40 cursor-pointer"
                        >
                          {savingOverrideId === ds.id ? '...' : 'บันทึก'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Unlock Modal (Requires unlockReason) */}
      {showUnlockModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleUnlockPeriod}
            className="bg-white border border-[#EBE4D8] rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 text-xs"
          >
            <h3 className="font-extrabold text-base text-stone-900">
              🔓 ปลดล็อกงวดเงินเดือน ({monthYear})
            </h3>
            <p className="text-stone-600">
              การปลดล็อกจะอนุญาตให้แก้ไขเวลาเข้างาน, ลางาน, และคำนวณโบนัสใหม่ เหตุผลการปลดล็อกจะถูกบันทึกใน AuditLog
            </p>
            <div>
              <label className="block font-bold text-stone-800 mb-1">
                เหตุผลการปลดล็อก (จำเป็น) *
              </label>
              <textarea
                rows={3}
                required
                minLength={3}
                placeholder="เช่น เพิ่มเวลาเข้างานย้อนหลังให้พนักงาน A วันที่ 12"
                value={unlockReason}
                onChange={(e) => setUnlockReason(e.target.value)}
                className="w-full p-3 bg-[#FAF5EF] border border-[#E5DDD4] rounded-2xl outline-none focus:ring-2 focus:ring-[#F97316]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowUnlockModal(false)}
                className="px-4 py-2 rounded-xl bg-stone-100 font-bold text-stone-700"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={lockingAction}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold"
              >
                {lockingAction ? 'กำลังปลดล็อก...' : 'ยืนยันปลดล็อก'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
