'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { getThaiDateStr, getThaiMonthYearStr } from '@/lib/dateUtils';
import {
  evaluateSinglePartTimeLog,
  formatMinutesThai,
} from '@/lib/payroll/partTimeHours';

const DAYS_OF_WEEK = [
  { day: 0, label: 'อาทิตย์ (Sun)' },
  { day: 1, label: 'จันทร์ (Mon)' },
  { day: 2, label: 'อังคาร (Tue)' },
  { day: 3, label: 'พุธ (Wed)' },
  { day: 4, label: 'พฤหัสบดี (Thu)' },
  { day: 5, label: 'ศุกร์ (Fri)' },
  { day: 6, label: 'เสาร์ (Sat)' },
];

const LEAVE_TYPES: Record<string, string> = {
  SICK_LEAVE: '🤒 ลาป่วย',
  CASUAL_LEAVE: '📝 ลากิจ',
  ANNUAL_LEAVE: '🏖️ ลาพักร้อน',
  HALF_DAY_MORNING: '🌅 ลาครึ่งวัน (เช้า)',
  HALF_DAY_AFTERNOON: '🌇 ลาครึ่งวัน (บ่าย)',
  ABSENT: '❌ ขาดงาน',
  COMP_DAY_OFF: '🔄 วันหยุดชดเชย / สลับวันหยุด (ไม่หัก ส.-อา. / ไม่ตัดเบี้ยขยัน)',
};

export default function AdminAttendancePage() {
  const [monthYear, setMonthYear] = useState(getThaiMonthYearStr());
  const [subTab, setSubTab] = useState<'logs' | 'leaves' | 'schedules'>('logs');

  const [branches, setBranches] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [leaves, setLeaves] = useState<any[]>([]);
  const [schedules, setSchedules] = useState<any[]>([]);
  const [filterBranchId, setFilterBranchId] = useState('ALL');
  const [filterEmpId, setFilterEmpId] = useState('ALL');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'locked'; text: string } | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);

  // Manual Add Attendance Form
  const [addForm, setAddForm] = useState({
    employeeId: '',
    branchId: '',
    dateStr: getThaiDateStr(),
    clockInTime: '09:30',
    clockOutTime: '21:00',
    status: 'ON_TIME',
    shiftType: 'FULL_DAY',
    lateMinutes: 0,
    notes: '',
  });
  const [savingAdd, setSavingAdd] = useState(false);

  // Inline Edit Attendance Modal
  const [editingLog, setEditingLog] = useState<any | null>(null);
  const [editStatus, setEditStatus] = useState('ON_TIME');
  const [editShiftType, setEditShiftType] = useState('FULL_DAY');
  const [editBranchId, setEditBranchId] = useState('');
  const [editDateStr, setEditDateStr] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  // Leave Form
  const [leaveForm, setLeaveForm] = useState({
    employeeId: '',
    startDateStr: getThaiDateStr(),
    endDateStr: getThaiDateStr(),
    leaveType: 'SICK_LEAVE',
    reason: '',
  });
  const [savingLeave, setSavingLeave] = useState(false);

  // Schedule Form
  const [schedBranchId, setSchedBranchId] = useState('');
  const [schedDay, setSchedDay] = useState(1);
  const [schedStart, setSchedStart] = useState('09:00');
  const [schedEnd, setSchedEnd] = useState('21:00');
  const [savingSched, setSavingSched] = useState(false);

  const loadMasterData = useCallback(async () => {
    const [bRes, eRes, sRes] = await Promise.all([
      fetch('/api/branches', { cache: 'no-store' }),
      fetch('/api/employees', { cache: 'no-store' }),
      fetch('/api/schedules', { cache: 'no-store' }),
    ]);
    const [bJson, eJson, sJson] = await Promise.all([bRes.json(), eRes.json(), sRes.json()]);
    if (bJson.success && Array.isArray(bJson.branches)) {
      setBranches(bJson.branches);
      if (bJson.branches.length > 0) {
        setAddForm((p) => ({ ...p, branchId: p.branchId || bJson.branches[0].id }));
        setSchedBranchId((p) => p || bJson.branches[0].id);
      }
    }
    if (eJson.success && Array.isArray(eJson.employees)) {
      setEmployees(eJson.employees);
      if (eJson.employees.length > 0) {
        setAddForm((p) => ({ ...p, employeeId: p.employeeId || eJson.employees[0].id }));
        setLeaveForm((p) => ({ ...p, employeeId: p.employeeId || eJson.employees[0].id }));
      }
    }
    if (sJson.success && Array.isArray(sJson.schedules)) {
      setSchedules(sJson.schedules);
    }
  }, []);

  const loadMonthData = useCallback(async (targetMonth: string) => {
    const [logsRes, leavesRes] = await Promise.all([
      fetch(`/api/attendance/logs?monthYear=${encodeURIComponent(targetMonth)}`, { cache: 'no-store' }),
      fetch(`/api/leaves?monthYear=${encodeURIComponent(targetMonth)}`, { cache: 'no-store' }),
    ]);
    const [logsJson, leavesJson] = await Promise.all([logsRes.json(), leavesRes.json()]);
    if (logsJson.success && Array.isArray(logsJson.logs)) setLogs(logsJson.logs);
    if (leavesJson.success && Array.isArray(leavesJson.leaves)) setLeaves(leavesJson.leaves);
  }, []);

  useEffect(() => {
    loadMasterData();
  }, [loadMasterData]);

  useEffect(() => {
    loadMonthData(monthYear);
  }, [monthYear, loadMonthData]);

  const handleApiError = (status: number, json: any, fallback: string) => {
    if (status === 409 || json?.code === 'PAYROLL_LOCKED') {
      setFeedback({
        type: 'locked',
        text: `🔒 ${json?.error || 'งวดเงินเดือนนี้ถูกล็อกแล้ว กรุณาปลดล็อกที่หน้าเงินเดือนก่อนแก้ไข'}`,
      });
    } else {
      setFeedback({ type: 'error', text: json?.error || fallback });
    }
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingAdd(true);
    try {
      const res = await fetch('/api/attendance/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(addForm),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        handleApiError(res.status, json, 'ไม่สามารถเพิ่มรายการเข้างานได้');
        return;
      }
      setFeedback({ type: 'success', text: json.message || 'บันทึกเวลาเข้างานเรียบร้อยแล้ว' });
      setAddForm((p) => ({ ...p, notes: '' }));
      // Correctly refresh `logs` (fixes old `logData.attendanceLogs` bug!)
      await loadMonthData(monthYear);
    } catch {
      setFeedback({ type: 'error', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อ' });
    } finally {
      setSavingAdd(false);
    }
  };

  const openEditModal = (log: any) => {
    setEditingLog(log);
    setEditStatus(log.status || 'ON_TIME');
    setEditShiftType(log.shiftType || 'FULL_DAY');
    setEditBranchId(log.branchId);
    setEditDateStr(log.dateStr);
    setEditNotes(log.notes || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLog) return;
    setFeedback(null);
    setSavingEdit(true);
    try {
      const res = await fetch('/api/attendance/logs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          attendanceId: editingLog.id,
          branchId: editBranchId,
          dateStr: editDateStr,
          status: editStatus,
          shiftType: editShiftType,
          notes: editNotes,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        handleApiError(res.status, json, 'ไม่สามารถแก้ไขรายการเข้างานได้');
        return;
      }
      setFeedback({ type: 'success', text: json.message || 'แก้ไขเรียบร้อยแล้ว' });
      setEditingLog(null);
      await loadMonthData(monthYear);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteLog = async (id: string, empName: string, dateStr: string) => {
    if (!confirm(`ต้องการลบประวัติการเข้างานของ ${empName} (${dateStr}) ใช่หรือไม่?`)) return;
    setFeedback(null);
    const res = await fetch(`/api/attendance/logs?attendanceId=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      handleApiError(res.status, json, 'ไม่สามารถลบรายการได้');
      return;
    }
    setFeedback({ type: 'success', text: json.message || 'ลบรายการเรียบร้อยแล้ว' });
    await loadMonthData(monthYear);
  };

  const handleSaveLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingLeave(true);
    try {
      const res = await fetch('/api/leaves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(leaveForm),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        handleApiError(res.status, json, 'ไม่สามารถบันทึกการลางานได้');
        return;
      }
      setFeedback({ type: 'success', text: json.message || 'บันทึกการลางานเรียบร้อยแล้ว' });
      setLeaveForm((p) => ({ ...p, reason: '' }));
      await loadMonthData(monthYear);
    } finally {
      setSavingLeave(false);
    }
  };

  const handleDeleteLeave = async (id: string) => {
    if (!confirm('ต้องการลบรายการลางานนี้ใช่หรือไม่?')) return;
    setFeedback(null);
    const res = await fetch(`/api/leaves?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    const json = await res.json();
    if (!res.ok || !json.success) {
      handleApiError(res.status, json, 'ไม่สามารถลบรายการลางานได้');
      return;
    }
    setFeedback({ type: 'success', text: json.message || 'ลบรายการลางานเรียบร้อยแล้ว' });
    await loadMonthData(monthYear);
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingSched(true);
    try {
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: schedBranchId,
          dayOfWeek: schedDay,
          shiftStartTime: schedStart,
          shiftEndTime: schedEnd,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถบันทึกตารางกะได้' });
        return;
      }
      setFeedback({ type: 'success', text: 'บันทึกตารางเวลาสาขาเรียบร้อยแล้ว' });
      await loadMasterData();
    } finally {
      setSavingSched(false);
    }
  };

  const handleRunMorningAudit = async () => {
    setIsAuditing(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/attendance/audit-morning', { method: 'POST' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถตรวจสอบกะเช้าได้' });
        return;
      }
      const understaffed = (json.auditResults || []).filter((r: any) => r.isUnderstaffed).length;
      setFeedback({
        type: 'success',
        text: `ตรวจสอบกะเช้าเสร็จสิ้น (สาขาต่ำกว่าเกณฑ์: ${understaffed} สาขา • ส่ง LINE Digest ตามโควต้าเรียบร้อย)`,
      });
    } finally {
      setIsAuditing(false);
    }
  };

  const filteredLogs = logs.filter((l) => {
    if (filterBranchId !== 'ALL' && l.branchId !== filterBranchId) return false;
    if (filterEmpId !== 'ALL' && l.employeeId !== filterEmpId) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      {/* Header Controls */}
      <div className="bg-white border border-[#EBE4D8] rounded-3xl p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          {(
            [
              { id: 'logs', label: `⏰ ประวัติลงเวลา (${logs.length})` },
              { id: 'leaves', label: `📝 รายการลางาน (${leaves.length})` },
              { id: 'schedules', label: `🗓️ ตารางเวลาสาขา (${schedules.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-2 rounded-2xl text-xs font-extrabold transition cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#2D2A26] text-white'
                  : 'bg-[#FAF5EF] text-stone-700 hover:bg-[#EFE8E2]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            type="month"
            value={monthYear}
            onChange={(e) => setMonthYear(e.target.value)}
            className="px-3 py-2 rounded-2xl bg-[#FAF5EF] border border-[#E5DDD4] text-xs font-extrabold text-stone-800"
          />
          <button
            type="button"
            onClick={handleRunMorningAudit}
            disabled={isAuditing}
            className="px-3.5 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold transition disabled:opacity-50 cursor-pointer"
          >
            {isAuditing ? 'กำลังเช็ก...' : '🚨 เช็กกะเช้าตอนนี้'}
          </button>
        </div>
      </div>

      {/* Feedback Banner (incl. graceful HTTP 409 Payroll Lock alert) */}
      {feedback && (
        <div
          className={`p-4 rounded-2xl border text-xs font-bold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'locked'
              ? 'bg-amber-50 border-amber-300 text-amber-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* SUBTAB 1: ATTENDANCE LOGS */}
      {subTab === 'logs' && (
        <div className="space-y-5">
          {/* Manual Add Attendance Form */}
          <form
            onSubmit={handleManualAdd}
            className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-3"
          >
            <h3 className="font-extrabold text-sm text-stone-900">
              ➕ บันทึกเวลาเข้างานด้วยตนเอง (คำนวณโบนัสใหม่อัตโนมัติ)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <select
                value={addForm.employeeId}
                onChange={(e) => setAddForm({ ...addForm, employeeId: e.target.value })}
                required
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              >
                <option value="">-- เลือกพนักงาน --</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName} ({emp.nickname || emp.role})
                  </option>
                ))}
              </select>

              <select
                value={addForm.branchId}
                onChange={(e) => setAddForm({ ...addForm, branchId: e.target.value })}
                required
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} - {b.displayNameTh || b.name}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={addForm.dateStr}
                onChange={(e) => setAddForm({ ...addForm, dateStr: e.target.value })}
                required
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              />

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="time"
                  value={addForm.clockInTime}
                  onChange={(e) => setAddForm({ ...addForm, clockInTime: e.target.value })}
                  className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
                <input
                  type="time"
                  value={addForm.clockOutTime}
                  onChange={(e) => setAddForm({ ...addForm, clockOutTime: e.target.value })}
                  className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>

              <select
                value={addForm.status}
                onChange={(e) => setAddForm({ ...addForm, status: e.target.value })}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              >
                <option value="ON_TIME">🟢 ตรงเวลา (ON_TIME)</option>
                <option value="LATE">⚠️ มาสาย (LATE)</option>
                <option value="ABSENT">🛑 สายเกิน 30 นาที (ABSENT)</option>
                <option value="COVER_SHIFT">🔄 เข้ากะแทน (COVER_SHIFT)</option>
                <option value="HALF_DAY">🌓 ครึ่งวัน (HALF_DAY)</option>
              </select>

              <select
                value={addForm.shiftType}
                onChange={(e) => setAddForm({ ...addForm, shiftType: e.target.value })}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              >
                <option value="FULL_DAY">เต็มวัน (FULL_DAY)</option>
                <option value="HALF_DAY">ครึ่งวัน (HALF_DAY)</option>
                <option value="COVER_SHIFT">เข้ากะแทน +200฿ (COVER_SHIFT)</option>
                <option value="EMERGENCY_COVER">กะฉุกเฉิน +200฿ (EMERGENCY_COVER)</option>
                <option value="DAY_OFF_EVENING">🌙 กะเย็นวันหยุด B2 (16:00-16:15 • DAY_OFF_EVENING)</option>
              </select>

              <input
                type="text"
                placeholder="หมายเหตุ..."
                value={addForm.notes}
                onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-semibold"
              />

              <button
                type="submit"
                disabled={savingAdd}
                className="bg-[#F97316] hover:bg-[#EA580C] text-white font-extrabold rounded-xl px-4 py-2.5 transition disabled:opacity-50 cursor-pointer"
              >
                {savingAdd ? 'กำลังบันทึก...' : '💾 บันทึกเวลา'}
              </button>
            </div>
          </form>

          {/* Logs Filter & Table */}
          <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-extrabold text-sm text-stone-900">
                📋 ประวัติลงเวลาประจำเดือน {monthYear} ({filteredLogs.length} รายการ)
              </h3>
              <div className="flex gap-2 flex-wrap text-xs">
                <select
                  value={filterBranchId}
                  onChange={(e) => setFilterBranchId(e.target.value)}
                  className="p-2 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  <option value="ALL">ทุกสาขา</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} {b.displayNameTh || b.name}
                    </option>
                  ))}
                </select>
                <select
                  value={filterEmpId}
                  onChange={(e) => setFilterEmpId(e.target.value)}
                  className="p-2 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  <option value="ALL">พนักงานทุกคน</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.fullName}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                    <th className="p-2.5">วันที่</th>
                    <th className="p-2.5">พนักงาน</th>
                    <th className="p-2.5">สาขา</th>
                    <th className="p-2.5">เข้า / ออก</th>
                    <th className="p-2.5">สถานะ / กะ</th>
                    <th className="p-2.5">หมายเหตุ</th>
                    <th className="p-2.5 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1EBE2]">
                  {filteredLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-stone-400">
                        ไม่พบประวัติการเข้างานในเดือนนี้
                      </td>
                    </tr>
                  ) : (
                    filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#FCFAF7]">
                        <td className="p-2.5 font-mono font-bold">{log.dateStr}</td>
                        <td className="p-2.5 font-bold text-stone-900">
                          {log.employee?.fullName}{' '}
                          <span className="text-stone-400 font-normal">
                            ({log.employee?.nickname || '-'})
                          </span>
                        </td>
                        <td className="p-2.5 font-bold text-[#EA580C]">
                          {log.branch?.code} {log.branch?.displayNameTh || log.branch?.name}
                        </td>
                        <td className="p-2.5 font-mono">
                          <div>
                            {new Date(log.clockInAt).toLocaleTimeString('th-TH', {
                              timeZone: 'Asia/Bangkok',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}{' '}
                            -{' '}
                            {log.clockOutAt
                              ? new Date(log.clockOutAt).toLocaleTimeString('th-TH', {
                                  timeZone: 'Asia/Bangkok',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'ยังไม่ลงออก'}
                          </div>
                          {log.employee?.employmentType === 'PART_TIME' && (() => {
                            const ptEval = evaluateSinglePartTimeLog(log);
                            if (ptEval.issue) {
                              return (
                                <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-sans text-[10px] font-bold">
                                  ⚠️ {ptEval.issue === 'AUTO_CLOSED' ? 'ลืมลงออก (รอแก้)' : ptEval.issue === 'MISSING_CLOCK_OUT' ? 'ยังไม่ลงออก' : 'เวลา < 1 น.'}
                                </span>
                              );
                            }
                            return (
                              <div className="mt-1 flex flex-wrap gap-1 font-sans">
                                <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 text-[10px] font-bold border border-emerald-200">
                                  ปกติ {formatMinutesThai(ptEval.regularMinutes)}
                                </span>
                                {ptEval.otMinutes > 0 && (
                                  <span className="px-1.5 py-0.5 rounded bg-orange-100 text-orange-900 text-[10px] font-extrabold border border-orange-300">
                                    OT {formatMinutesThai(ptEval.otMinutes)}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="p-2.5">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-800 mr-1">
                            {log.status}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              log.shiftType === 'DAY_OFF_EVENING'
                                ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                : 'bg-orange-50 text-orange-800'
                            }`}
                          >
                            {log.shiftType === 'DAY_OFF_EVENING'
                              ? '🌙 กะเย็นวันหยุด B2'
                              : log.shiftType || 'FULL_DAY'}
                          </span>
                        </td>
                        <td className="p-2.5 text-stone-600 max-w-xs truncate">
                          {log.notes || '-'}
                        </td>
                        <td className="p-2.5 text-right whitespace-nowrap space-x-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(log)}
                            className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 font-bold text-stone-700 cursor-pointer"
                          >
                            แก้ไข
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteLog(log.id, log.employee?.fullName || '', log.dateStr)
                            }
                            className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 font-bold text-red-700 cursor-pointer"
                          >
                            ลบ
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: LEAVE RECORDS */}
      {subTab === 'leaves' && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveLeave}
            className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-3"
          >
            <h3 className="font-extrabold text-sm text-stone-900">
              📝 บันทึกรายการลางาน (สูงสุด 60 วัน/ครั้ง • อัปเดตโบนัสอัตโนมัติ)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <select
                value={leaveForm.employeeId}
                onChange={(e) => setLeaveForm({ ...leaveForm, employeeId: e.target.value })}
                required
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              >
                <option value="">-- เลือกพนักงาน --</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} ({e.nickname || '-'})
                  </option>
                ))}
              </select>

              <select
                value={leaveForm.leaveType}
                onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              >
                {Object.entries(LEAVE_TYPES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={leaveForm.startDateStr}
                  onChange={(e) => setLeaveForm({ ...leaveForm, startDateStr: e.target.value })}
                  required
                  className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
                <input
                  type="date"
                  value={leaveForm.endDateStr}
                  onChange={(e) => setLeaveForm({ ...leaveForm, endDateStr: e.target.value })}
                  required
                  className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>

              <input
                type="text"
                placeholder="เหตุผลการลา..."
                value={leaveForm.reason}
                onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl sm:col-span-2"
              />

              <button
                type="submit"
                disabled={savingLeave}
                className="bg-[#F97316] hover:bg-[#EA580C] text-white font-extrabold rounded-xl px-4 py-2.5 transition disabled:opacity-50 cursor-pointer"
              >
                {savingLeave ? 'กำลังบันทึก...' : '💾 บันทึกการลา'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                    <th className="p-2.5">วันที่</th>
                    <th className="p-2.5">พนักงาน</th>
                    <th className="p-2.5">ประเภทการลา</th>
                    <th className="p-2.5">เหตุผล</th>
                    <th className="p-2.5 text-right">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1EBE2]">
                  {leaves.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-stone-400">
                        ไม่มีรายการลางานในเดือนนี้
                      </td>
                    </tr>
                  ) : (
                    leaves.map((lv) => (
                      <tr key={lv.id}>
                        <td className="p-2.5 font-mono font-bold">{lv.dateStr}</td>
                        <td className="p-2.5 font-bold">{lv.employee?.fullName}</td>
                        <td className="p-2.5 font-bold">
                          {LEAVE_TYPES[lv.leaveType] || lv.leaveType}
                        </td>
                        <td className="p-2.5 text-stone-600">{lv.reason || '-'}</td>
                        <td className="p-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteLeave(lv.id)}
                            className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 font-bold text-red-700 cursor-pointer"
                          >
                            ลบ
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: SHIFT SCHEDULES */}
      {subTab === 'schedules' && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveSchedule}
            className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-3"
          >
            <h3 className="font-extrabold text-sm text-stone-900">
              🗓️ ตั้งเวลาเริ่มกะเฉพาะวัน (BranchSchedule Override)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 text-xs">
              <select
                value={schedBranchId}
                onChange={(e) => setSchedBranchId(e.target.value)}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} {b.displayNameTh || b.name}
                  </option>
                ))}
              </select>
              <select
                value={schedDay}
                onChange={(e) => setSchedDay(Number(e.target.value))}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              >
                {DAYS_OF_WEEK.map((d) => (
                  <option key={d.day} value={d.day}>
                    {d.label}
                  </option>
                ))}
              </select>
              <input
                type="time"
                value={schedStart}
                onChange={(e) => setSchedStart(e.target.value)}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              />
              <input
                type="time"
                value={schedEnd}
                onChange={(e) => setSchedEnd(e.target.value)}
                className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
              />
              <button
                type="submit"
                disabled={savingSched}
                className="bg-[#2D2A26] hover:bg-[#1E1C1A] text-white font-extrabold rounded-xl px-4 py-2.5 cursor-pointer"
              >
                {savingSched ? 'กำลังบันทึก...' : '💾 บันทึกตาราง'}
              </button>
            </div>
          </form>

          <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                  <th className="p-2.5">สาขา</th>
                  <th className="p-2.5">วันในสัปดาห์</th>
                  <th className="p-2.5">เวลาเริ่มกะ</th>
                  <th className="p-2.5">เวลาเลิกกะ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EBE2]">
                {schedules.map((s) => (
                  <tr key={s.id}>
                    <td className="p-2.5 font-bold">
                      {s.branch?.code} {s.branch?.displayNameTh || s.branch?.name}
                    </td>
                    <td className="p-2.5">
                      {DAYS_OF_WEEK.find((d) => d.day === s.dayOfWeek)?.label || s.dayOfWeek}
                    </td>
                    <td className="p-2.5 font-mono font-bold text-[#EA580C]">{s.shiftStartTime}</td>
                    <td className="p-2.5 font-mono">{s.shiftEndTime}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Edit Attendance Modal */}
      {editingLog && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-[#EBE4D8] rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[#EBE4D8] pb-3">
              <h3 className="font-extrabold text-sm text-stone-900">
                ✏️ แก้ไขรายการเข้างาน ({editingLog.employee?.fullName})
              </h3>
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="text-stone-400 hover:text-stone-700 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-stone-700 mb-1">สาขา</label>
                <select
                  value={editBranchId}
                  onChange={(e) => setEditBranchId(e.target.value)}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} {b.displayNameTh || b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">วันที่</label>
                <input
                  type="date"
                  value={editDateStr}
                  onChange={(e) => setEditDateStr(e.target.value)}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">สถานะ</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  <option value="ON_TIME">ON_TIME</option>
                  <option value="LATE">LATE</option>
                  <option value="ABSENT">ABSENT</option>
                  <option value="COVER_SHIFT">COVER_SHIFT</option>
                  <option value="HALF_DAY">HALF_DAY</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">ประเภทกะ</label>
                <select
                  value={editShiftType}
                  onChange={(e) => setEditShiftType(e.target.value)}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  <option value="FULL_DAY">FULL_DAY</option>
                  <option value="HALF_DAY">HALF_DAY</option>
                  <option value="COVER_SHIFT">COVER_SHIFT</option>
                  <option value="EMERGENCY_COVER">EMERGENCY_COVER</option>
                  <option value="DAY_OFF_EVENING">🌙 กะเย็นวันหยุด B2 (DAY_OFF_EVENING)</option>
                  <option value="EVENING_SHIFT">EVENING_SHIFT</option>
                  <option value="MORNING_PREP">MORNING_PREP</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-bold text-stone-700 mb-1">หมายเหตุ</label>
              <input
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#EBE4D8]">
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 font-bold text-stone-700"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 rounded-xl bg-[#F97316] text-white font-extrabold"
              >
                {savingEdit ? 'กำลังบันทึก...' : '💾 บันทึกการแก้ไข'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
