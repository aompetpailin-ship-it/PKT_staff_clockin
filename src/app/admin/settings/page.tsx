'use client';

import React, { useCallback, useEffect, useState } from 'react';
import LineQuotaWidget from '@/components/admin/LineQuotaWidget';
import StoreHolidaysWidget from '@/components/admin/StoreHolidaysWidget';

const ALL_DAILY_CHANNELS = [
  { code: 'storefront', label: 'หน้าร้าน' },
  { code: 'lineman', label: 'LineMan' },
  { code: 'grab', label: 'Grab' },
  { code: 'shopee', label: 'Shopee' },
  { code: 'dotdash', label: 'Dotdash' },
] as const;

interface ShareholderUser {
  id: string;
  username: string;
  displayName: string;
  role: string;
}

export default function AdminSettingsPage() {
  const [branches, setBranches] = useState<any[]>([]);
  const [allShareholderUsers, setAllShareholderUsers] = useState<ShareholderUser[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');
  const [branchForm, setBranchForm] = useState<any | null>(null);
  const [shareEdits, setShareEdits] = useState<Record<string, string>>({});
  const [savingBranch, setSavingBranch] = useState(false);
  const [grabbingGps, setGrabbingGps] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Audit Log state
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [auditActionFilter, setAuditActionFilter] = useState('');

  const populateBranchEditor = useCallback(
    (branch: any, knownUsers: ShareholderUser[]) => {
      setSelectedBranchId(branch.id);
      setBranchForm({
        id: branch.id,
        name: branch.name,
        code: branch.code,
        slug: branch.slug || '',
        displayNameTh: branch.displayNameTh || '',
        status: branch.status || 'ACTIVE',
        latitude: String(branch.latitude ?? ''),
        longitude: String(branch.longitude ?? ''),
        allowedRadiusMeters: String(branch.allowedRadiusMeters ?? 100),
        shiftStartTime: branch.shiftStartTime || '09:00',
        eveningShiftStartTime: branch.eveningShiftStartTime || '',
        eveningShiftCutoffHour:
          branch.eveningShiftCutoffHour !== null && branch.eveningShiftCutoffHour !== undefined
            ? String(branch.eveningShiftCutoffHour)
            : '',
        minStaffWeekday: String(branch.minStaffWeekday ?? 3),
        minStaffWeekend: String(branch.minStaffWeekend ?? 4),
        salesChannels: Array.isArray(branch.salesChannels)
          ? branch.salesChannels
          : ALL_DAILY_CHANNELS.map((c) => c.code),
        reportGroup: branch.reportGroup || 'ADMIN_ONLY',
        lineGroupId: branch.lineGroupId || '',
      });

      const pctMap: Record<string, string> = {};
      for (const u of knownUsers) {
        pctMap[u.id] = '0';
      }
      for (const sh of branch.shareholders || []) {
        pctMap[sh.userId] = String(sh.sharePercent);
      }
      setShareEdits(pctMap);
    },
    []
  );

  const loadBranches = useCallback(async () => {
    const res = await fetch('/api/branches?includeConfig=1', { cache: 'no-store' });
    const json = await res.json();
    if (json.success && Array.isArray(json.branches)) {
      setBranches(json.branches);

      // Collect all unique AppUsers across branches for the shareholder editor
      const userMap = new Map<string, ShareholderUser>();
      for (const b of json.branches) {
        for (const sh of b.shareholders || []) {
          if (sh.user && !userMap.has(sh.user.id)) {
            userMap.set(sh.user.id, sh.user);
          }
        }
      }
      const users = Array.from(userMap.values()).sort((a, b) =>
        a.username.localeCompare(b.username)
      );
      setAllShareholderUsers(users);

      const target =
        json.branches.find((b: any) => b.id === selectedBranchId) || json.branches[0];
      if (target) {
        populateBranchEditor(target, users);
      }
    }
  }, [selectedBranchId, populateBranchEditor]);

  const loadAuditLogs = useCallback(async (page: number, actionFilter: string) => {
    const qs = new URLSearchParams({ page: String(page), limit: '25' });
    if (actionFilter.trim()) qs.set('action', actionFilter.trim());
    const res = await fetch(`/api/audit-logs?${qs.toString()}`, { cache: 'no-store' });
    const json = await res.json();
    if (json.success) {
      setAuditLogs(json.logs || []);
      setAuditTotalPages(json.pagination?.totalPages || 1);
    }
  }, []);

  useEffect(() => {
    loadBranches();
  }, [loadBranches]);

  useEffect(() => {
    loadAuditLogs(auditPage, auditActionFilter);
  }, [auditPage, auditActionFilter, loadAuditLogs]);

  const shareTotal =
    Math.round(
      Object.values(shareEdits).reduce((sum, raw) => {
        const n = parseFloat(raw);
        return sum + (Number.isFinite(n) ? n : 0);
      }, 0) * 100
    ) / 100;

  const isShareSumValid =
    allShareholderUsers.length === 0 || Math.abs(shareTotal - 100) < 0.001;

  const handleToggleChannel = (code: string) => {
    if (!branchForm) return;
    const current: string[] = branchForm.salesChannels || [];
    const next = current.includes(code)
      ? current.filter((c) => c !== code)
      : [...current, code];
    setBranchForm({ ...branchForm, salesChannels: next });
  };

  const handleGrabGps = () => {
    if (!navigator.geolocation || !branchForm) return;
    setGrabbingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBranchForm((p: any) => ({
          ...p,
          latitude: String(pos.coords.latitude),
          longitude: String(pos.coords.longitude),
        }));
        setGrabbingGps(false);
      },
      () => {
        alert('ไม่สามารถดึงพิกัด GPS ได้');
        setGrabbingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchForm) return;
    setFeedback(null);

    if (!isShareSumValid) {
      setFeedback({
        type: 'error',
        text: `สัดส่วนผู้ถือหุ้นรวมต้องเท่ากับ 100.00% (ปัจจุบันรวมได้ ${shareTotal.toFixed(2)}%)`,
      });
      return;
    }

    setSavingBranch(true);
    try {
      const shareholders = allShareholderUsers
        .map((u) => ({
          userId: u.id,
          sharePercent: Math.round((parseFloat(shareEdits[u.id] || '0') || 0) * 100) / 100,
        }))
        .filter((s) => s.sharePercent > 0);

      const res = await fetch('/api/branches', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: branchForm.id,
          name: branchForm.name,
          displayNameTh: branchForm.displayNameTh || null,
          status: branchForm.status,
          latitude: parseFloat(branchForm.latitude),
          longitude: parseFloat(branchForm.longitude),
          allowedRadiusMeters: parseFloat(branchForm.allowedRadiusMeters),
          shiftStartTime: branchForm.shiftStartTime,
          eveningShiftStartTime: branchForm.eveningShiftStartTime || null,
          eveningShiftCutoffHour:
            branchForm.eveningShiftCutoffHour !== ''
              ? parseInt(branchForm.eveningShiftCutoffHour, 10)
              : null,
          minStaffWeekday: parseInt(branchForm.minStaffWeekday, 10),
          minStaffWeekend: parseInt(branchForm.minStaffWeekend, 10),
          salesChannels: branchForm.salesChannels,
          reportGroup: branchForm.reportGroup,
          lineGroupId: branchForm.lineGroupId || null,
          ...(allShareholderUsers.length > 0 ? { shareholders } : {}),
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถบันทึกการตั้งค่าสาขาได้' });
        return;
      }

      setFeedback({
        type: 'success',
        text: `บันทึกการตั้งค่าสาขา ${branchForm.code} (${branchForm.displayNameTh || branchForm.name}) เรียบร้อยแล้ว`,
      });
      await loadBranches();
      await loadAuditLogs(1, auditActionFilter);
    } finally {
      setSavingBranch(false);
    }
  };

  return (
    <div className="space-y-5">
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

      {/* Branch Config & Shareholder Editor */}
      <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-extrabold text-sm md:text-base text-stone-900">
              🏪 ตั้งค่าสาขา (DB-Driven Config) &amp; สัดส่วนผู้ถือหุ้น
            </h3>
            <p className="text-xs text-stone-500">
              จัดการ GPS, กะงาน, ช่องทางขาย, กลุ่มรายงาน LINE และสัดส่วนหุ้นส่วน (บังคับรวม 100.00%)
            </p>
          </div>
          <div className="flex gap-1.5 flex-wrap">
            {branches.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => populateBranchEditor(b, allShareholderUsers)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition ${
                  selectedBranchId === b.id
                    ? 'bg-[#F97316] text-white'
                    : 'bg-[#FAF5EF] text-stone-700 hover:bg-[#EFE8E2]'
                }`}
              >
                {b.code} {b.displayNameTh || b.name}
              </button>
            ))}
          </div>
        </div>

        {branchForm && (
          <form onSubmit={handleSaveBranch} className="space-y-5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block font-bold text-stone-700 mb-1">ชื่อแสดงภาษาไทย</label>
                <input
                  type="text"
                  value={branchForm.displayNameTh}
                  onChange={(e) => setBranchForm({ ...branchForm, displayNameTh: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">สถานะสาขา</label>
                <select
                  value={branchForm.status}
                  onChange={(e) => setBranchForm({ ...branchForm, status: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  <option value="ACTIVE">ACTIVE (เปิดปกติ)</option>
                  <option value="OPENING">OPENING (กำลังเปิด)</option>
                  <option value="INACTIVE">INACTIVE (ปิดใช้งาน)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">กลุ่มรายงาน LINE</label>
                <select
                  value={branchForm.reportGroup}
                  onChange={(e) => setBranchForm({ ...branchForm, reportGroup: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  <option value="ADMIN_ONLY">ADMIN_ONLY (Card 1)</option>
                  <option value="PARTNER_GROUP">PARTNER_GROUP (Card 2)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">LINE Group ID (ถ้ามี)</label>
                <input
                  type="text"
                  placeholder="Cxxxxxxxx..."
                  value={branchForm.lineGroupId}
                  onChange={(e) => setBranchForm({ ...branchForm, lineGroupId: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-mono"
                />
              </div>

              {/* GPS & Radius */}
              <div>
                <label className="block font-bold text-stone-700 mb-1">Latitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={branchForm.latitude}
                  onChange={(e) => setBranchForm({ ...branchForm, latitude: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">Longitude</label>
                <input
                  type="number"
                  step="any"
                  required
                  value={branchForm.longitude}
                  onChange={(e) => setBranchForm({ ...branchForm, longitude: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">รัศมี Geofence (เมตร)</label>
                <input
                  type="number"
                  min={5}
                  max={5000}
                  required
                  value={branchForm.allowedRadiusMeters}
                  onChange={(e) =>
                    setBranchForm({ ...branchForm, allowedRadiusMeters: e.target.value })
                  }
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-mono font-bold"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={handleGrabGps}
                  disabled={grabbingGps}
                  className="w-full p-2.5 bg-[#2D2A26] hover:bg-[#1E1C1A] text-white font-bold rounded-xl cursor-pointer"
                >
                  {grabbingGps ? 'กำลังดึงพิกัด...' : '📍 ใช้พิกัด GPS ปัจจุบัน'}
                </button>
              </div>

              {/* Shifts & Min Staff */}
              <div>
                <label className="block font-bold text-stone-700 mb-1">เวลาเริ่มกะเช้า</label>
                <input
                  type="time"
                  value={branchForm.shiftStartTime}
                  onChange={(e) => setBranchForm({ ...branchForm, shiftStartTime: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">กะเย็น (ถ้ามี เช่น B4)</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="time"
                    value={branchForm.eveningShiftStartTime}
                    onChange={(e) =>
                      setBranchForm({ ...branchForm, eveningShiftStartTime: e.target.value })
                    }
                    className="p-2 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                  />
                  <input
                    type="number"
                    min={0}
                    max={23}
                    placeholder="ตัดรอบ ชม."
                    value={branchForm.eveningShiftCutoffHour}
                    onChange={(e) =>
                      setBranchForm({ ...branchForm, eveningShiftCutoffHour: e.target.value })
                    }
                    className="p-2 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">พนักงานขั้นต่ำ (จ.-ศ.)</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={branchForm.minStaffWeekday}
                  onChange={(e) => setBranchForm({ ...branchForm, minStaffWeekday: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-stone-700 mb-1">พนักงานขั้นต่ำ (ส.-อา.)</label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={branchForm.minStaffWeekend}
                  onChange={(e) => setBranchForm({ ...branchForm, minStaffWeekend: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
            </div>

            {/* Sales Channels */}
            <div className="space-y-1.5">
              <label className="block font-bold text-stone-700">ช่องทางยอดขายรายวัน (คิดโบนัส)</label>
              <div className="flex flex-wrap gap-2">
                {ALL_DAILY_CHANNELS.map((ch) => {
                  const active = (branchForm.salesChannels || []).includes(ch.code);
                  return (
                    <button
                      type="button"
                      key={ch.code}
                      onClick={() => handleToggleChannel(ch.code)}
                      className={`px-3 py-1.5 rounded-xl font-bold border cursor-pointer transition ${
                        active
                          ? 'bg-orange-50 border-orange-300 text-[#EA580C]'
                          : 'bg-stone-50 border-stone-200 text-stone-400'
                      }`}
                    >
                      {active ? '✓ ' : '+ '}
                      {ch.label} ({ch.code})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* BranchShareholder Editor (strict 100.00% validation) */}
            {allShareholderUsers.length > 0 && (
              <div className="bg-[#FCFAF7] border border-[#EBE4D8] rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-extrabold text-stone-900">
                    🤝 สัดส่วนผู้ถือหุ้นสาขา {branchForm.code} ({branchForm.displayNameTh || branchForm.name})
                  </h4>
                  <span
                    className={`px-2.5 py-1 rounded-full font-black text-xs ${
                      isShareSumValid
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-red-100 text-red-700'
                    }`}
                  >
                    รวม: {shareTotal.toFixed(2)}% / 100.00%
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                  {allShareholderUsers.map((u) => (
                    <div key={u.id} className="bg-white border border-[#E5DDD4] rounded-xl p-2.5">
                      <label className="block font-extrabold text-stone-800 truncate">
                        {u.username}
                      </label>
                      <span className="block text-[10px] text-stone-400 mb-1 truncate">
                        {u.displayName}
                      </span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          max={100}
                          value={shareEdits[u.id] ?? '0'}
                          onChange={(e) =>
                            setShareEdits((p) => ({ ...p, [u.id]: e.target.value }))
                          }
                          className="w-full p-1.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-lg font-mono font-bold text-right"
                        />
                        <span className="font-bold text-stone-500">%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingBranch || !isShareSumValid}
                className="px-5 py-2.5 rounded-2xl bg-[#F97316] hover:bg-[#EA580C] text-white font-extrabold transition disabled:opacity-40 cursor-pointer"
              >
                {savingBranch ? 'กำลังบันทึก...' : '💾 บันทึกการตั้งค่าสาขา'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Live LINE Quota Monitor */}
      <StoreHolidaysWidget branches={branches} />

      <LineQuotaWidget />

      {/* Paginated Audit Log Viewer */}
      <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm md:text-base text-stone-900">
              📜 ประวัติการเปลี่ยนแปลงระบบ (Audit Log)
            </h3>
            <p className="text-xs text-stone-500">
              บันทึกการล็อก/ปลดล็อกงวด, แก้ไขยอดขาย, แก้ไขเวลาเข้างาน และการตั้งค่าสาขา
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <select
              value={auditActionFilter}
              onChange={(e) => {
                setAuditActionFilter(e.target.value);
                setAuditPage(1);
              }}
              className="p-2 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
            >
              <option value="">ทุก Action</option>
              <option value="PAYROLL_PERIOD_LOCK">PAYROLL_PERIOD_LOCK</option>
              <option value="PAYROLL_PERIOD_UNLOCK">PAYROLL_PERIOD_UNLOCK</option>
              <option value="BONUS_RECALC_SKIPPED_LOCKED">BONUS_RECALC_SKIPPED_LOCKED</option>
              <option value="DAILY_SALES_UPDATE">DAILY_SALES_UPDATE</option>
              <option value="ATTENDANCE_MANUAL_CREATE">ATTENDANCE_MANUAL_CREATE</option>
              <option value="ATTENDANCE_UPDATE">ATTENDANCE_UPDATE</option>
              <option value="BRANCH_UPDATE">BRANCH_UPDATE</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                <th className="p-2.5">เวลา (ICT)</th>
                <th className="p-2.5">ผู้ดำเนินการ</th>
                <th className="p-2.5">Action</th>
                <th className="p-2.5">Entity / วันที่</th>
                <th className="p-2.5">รายละเอียด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EBE2]">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-stone-400">
                    ยังไม่มีรายการ Audit Log
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#FCFAF7]">
                    <td className="p-2.5 font-mono whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('th-TH', {
                        timeZone: 'Asia/Bangkok',
                      })}
                    </td>
                    <td className="p-2.5 font-bold">{log.actorName}</td>
                    <td className="p-2.5">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-stone-100 text-stone-800">
                        {log.action}
                      </span>
                    </td>
                    <td className="p-2.5 font-mono text-[11px]">
                      {log.entityType} {log.dateStr ? `(${log.dateStr})` : ''}
                    </td>
                    <td className="p-2.5 font-mono text-[10px] text-stone-600 max-w-sm truncate">
                      {log.afterJson ? JSON.stringify(log.afterJson) : '-'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-xs pt-2">
          <button
            type="button"
            disabled={auditPage <= 1}
            onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1.5 rounded-xl bg-stone-100 font-bold disabled:opacity-40 cursor-pointer"
          >
            ← หน้าก่อนหน้า
          </button>
          <span className="font-bold text-stone-600">
            หน้า {auditPage} / {auditTotalPages}
          </span>
          <button
            type="button"
            disabled={auditPage >= auditTotalPages}
            onClick={() => setAuditPage((p) => Math.min(auditTotalPages, p + 1))}
            className="px-3 py-1.5 rounded-xl bg-stone-100 font-bold disabled:opacity-40 cursor-pointer"
          >
            หน้าถัดไป →
          </button>
        </div>
      </div>
    </div>
  );
}
