'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { getThaiDateStr } from '@/lib/dateUtils';
import { formatShiftProfileBadge } from '@/lib/shiftResolver';

export default function AdminEmployeesPage() {
  const [branches, setBranches] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [brokenAvatarIds, setBrokenAvatarIds] = useState<Record<string, boolean>>({});

  // Create form
  const [createForm, setCreateForm] = useState({
    fullName: '',
    nickname: '',
    phone: '',
    pinCode: '1234',
    role: 'STAFF',
    employmentType: 'FULL_TIME',
    homeBranchId: '',
    canRoam: true,
    hiredAt: getThaiDateStr(),
  });
  const [creating, setCreating] = useState(false);

  // Edit modal
  const [editing, setEditing] = useState<any | null>(null);
  const [editPin, setEditPin] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = useCallback(async (showInactive: boolean) => {
    setLoading(true);
    try {
      const [bRes, eRes] = await Promise.all([
        fetch('/api/branches', { cache: 'no-store' }),
        fetch(`/api/employees${showInactive ? '?includeInactive=1' : ''}`, { cache: 'no-store' }),
      ]);
      const [bJson, eJson] = await Promise.all([bRes.json(), eRes.json()]);
      if (bJson.success && Array.isArray(bJson.branches)) {
        setBranches(bJson.branches);
        if (bJson.branches.length > 0) {
          setCreateForm((p) => ({ ...p, homeBranchId: p.homeBranchId || bJson.branches[0].id }));
        }
      }
      if (eJson.success && Array.isArray(eJson.employees)) {
        setEmployees(eJson.employees);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData(includeInactive);
  }, [includeInactive, loadData]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setCreating(true);
    try {
      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createForm),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถเพิ่มพนักงานได้' });
        return;
      }
      setFeedback({ type: 'success', text: `เพิ่มพนักงาน "${createForm.fullName}" เรียบร้อยแล้ว` });
      setCreateForm((p) => ({
        ...p,
        fullName: '',
        nickname: '',
        phone: '',
        pinCode: '1234',
        hiredAt: getThaiDateStr(),
      }));
      await loadData(includeInactive);
    } finally {
      setCreating(false);
    }
  };

  const openEditModal = (emp: any) => {
    setEditing({
      ...emp,
      hiredAtDate: emp.hiredAt ? String(emp.hiredAt).slice(0, 10) : '',
    });
    setEditPin('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setFeedback(null);
    setSavingEdit(true);
    try {
      const payload: Record<string, unknown> = {
        id: editing.id,
        fullName: editing.fullName,
        nickname: editing.nickname || null,
        phone: editing.phone || null,
        role: editing.role,
        employmentType: editing.employmentType,
        homeBranchId: editing.homeBranchId,
        canRoam: Boolean(editing.canRoam),
        isActive: Boolean(editing.isActive),
        hiredAt: editing.hiredAtDate || null,
        shiftProfile: editing.shiftProfile || 'BRANCH_DEFAULT',
        customShiftStartTime: editing.customShiftStartTime?.trim() || null,
        customEveningStartTime: editing.customEveningStartTime?.trim() || null,
        morningPrepExemptLate: Boolean(editing.morningPrepExemptLate),
        excludeFromSalesBonus: Boolean(editing.excludeFromSalesBonus),
      };
      if (editPin.trim()) {
        payload.pinCode = editPin.trim();
      }
      if (editing.newAvatarDataUrl) {
        payload.avatarUrl = editing.newAvatarDataUrl;
      }

      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถแก้ไขข้อมูลพนักงานได้' });
        return;
      }
      const recalcNote =
        typeof json.recalculatedBonusDays === 'number' && json.recalculatedBonusDays > 0
          ? ` (คำนวณโบนัสยอดขายเดือนปัจจุบันใหม่ ${json.recalculatedBonusDays} วัน)`
          : '';
      setFeedback({
        type: 'success',
        text: `อัปเดตข้อมูล "${editing.fullName}" เรียบร้อยแล้ว${recalcNote}`,
      });
      setEditing(null);
      await loadData(includeInactive);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (emp: any) => {
    setFeedback(null);
    if (emp.isActive) {
      if (!confirm(`ต้องการปิดการใช้งาน (Archive) พนักงาน "${emp.fullName}" ใช่หรือไม่?\n(ประวัติลงเวลาและโบนัสเดิมจะไม่ถูกลบ)`)) {
        return;
      }
      const res = await fetch(`/api/employees?id=${encodeURIComponent(emp.id)}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถปิดการใช้งานได้' });
        return;
      }
      setFeedback({ type: 'success', text: json.message });
    } else {
      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: emp.id, isActive: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถเปิดใช้งานพนักงานใหม่ได้' });
        return;
      }
      setFeedback({ type: 'success', text: `เปิดใช้งาน "${emp.fullName}" อีกครั้งเรียบร้อยแล้ว` });
    }
    await loadData(includeInactive);
  };

  const handleResetDevice = async (emp: any) => {
    if (!confirm(`ปลดล็อกการผูกเครื่องมือถือของ ${emp.fullName} ใช่หรือไม่?`)) return;
    const res = await fetch('/api/employees', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: emp.id, resetDeviceBinding: true }),
    });
    const json = await res.json();
    if (res.ok && json.success) {
      setFeedback({ type: 'success', text: `ปลดล็อกเครื่องมือถือของ ${emp.fullName} เรียบร้อยแล้ว` });
      await loadData(includeInactive);
    }
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 320;
        let w = img.width;
        let h = img.height;
        if (w > h && w > maxDim) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else if (h >= w && h > maxDim) {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d')?.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        setEditing((p: any) => ({ ...p, newAvatarDataUrl: dataUrl }));
      };
      img.src = ev.target?.result as string;
    };
    reader.readAsDataURL(file);
  };

  const filtered = employees.filter((emp) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      emp.fullName?.toLowerCase().includes(q) ||
      emp.nickname?.toLowerCase().includes(q) ||
      emp.homeBranch?.displayNameTh?.toLowerCase().includes(q) ||
      emp.homeBranch?.name?.toLowerCase().includes(q)
    );
  });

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

      {/* Create Employee Form */}
      <form
        onSubmit={handleCreate}
        className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-3"
      >
        <h3 className="font-extrabold text-sm text-stone-900">
          ➕ เพิ่มพนักงานใหม่ (พร้อมระบุวันเริ่มงาน hiredAt สำหรับเกณฑ์เบี้ยขยัน)
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <input
            type="text"
            required
            placeholder="ชื่อ-นามสกุล *"
            value={createForm.fullName}
            onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
            className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          />
          <input
            type="text"
            placeholder="ชื่อเล่น"
            value={createForm.nickname}
            onChange={(e) => setCreateForm({ ...createForm, nickname: e.target.value })}
            className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          />
          <input
            type="text"
            placeholder="เบอร์โทร"
            value={createForm.phone}
            onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
            className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          />
          <input
            type="text"
            pattern="\d{4,6}"
            maxLength={6}
            placeholder="PIN 4-6 หลัก"
            value={createForm.pinCode}
            onChange={(e) => setCreateForm({ ...createForm, pinCode: e.target.value })}
            className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-mono font-bold"
          />

          <select
            value={createForm.homeBranchId}
            onChange={(e) => setCreateForm({ ...createForm, homeBranchId: e.target.value })}
            className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                สาขาหลัก: {b.code} {b.displayNameTh || b.name}
              </option>
            ))}
          </select>

          <select
            value={createForm.employmentType}
            onChange={(e) => setCreateForm({ ...createForm, employmentType: e.target.value })}
            className="p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          >
            <option value="FULL_TIME">💼 Full-Time</option>
            <option value="PART_TIME">⏳ Part-Time</option>
          </select>

          <div className="flex items-center gap-2">
            <label className="font-bold text-stone-600 whitespace-nowrap">เริ่มงาน:</label>
            <input
              type="date"
              value={createForm.hiredAt}
              onChange={(e) => setCreateForm({ ...createForm, hiredAt: e.target.value })}
              className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
            />
          </div>

          <button
            type="submit"
            disabled={creating}
            className="bg-[#F97316] hover:bg-[#EA580C] text-white font-extrabold rounded-xl px-4 py-2.5 cursor-pointer"
          >
            {creating ? 'กำลังบันทึก...' : '💾 เพิ่มพนักงาน'}
          </button>
        </div>
      </form>

      {/* Employee List */}
      <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-extrabold text-sm text-stone-900">
            👥 รายชื่อพนักงาน ({filtered.length} คน)
          </h3>
          <div className="flex items-center gap-3 flex-wrap text-xs">
            <input
              type="text"
              placeholder="🔎 ค้นหาชื่อ / สาขา..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="px-3 py-2 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
            />
            <label className="flex items-center gap-1.5 font-bold text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
              />
              <span>แสดงพนักงานที่ปิดใช้งาน (Archived)</span>
            </label>
          </div>
        </div>

        {loading ? (
          <p className="py-8 text-center text-xs text-stone-400">กำลังโหลดรายชื่อพนักงาน...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
                  <th className="p-2.5">พนักงาน</th>
                  <th className="p-2.5">สาขาหลัก</th>
                  <th className="p-2.5">ประเภท / ตำแหน่ง</th>
                  <th className="p-2.5">วันเริ่มงาน (hiredAt)</th>
                  <th className="p-2.5">สถานะ</th>
                  <th className="p-2.5 text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EBE2]">
                {filtered.map((emp) => (
                  <tr key={emp.id} className={emp.isActive ? '' : 'opacity-60 bg-stone-50'}>
                    <td className="p-2.5">
                      <div className="flex items-center gap-2.5">
                        {!brokenAvatarIds[emp.id] ? (
                          <img
                            src={`/api/employees/${emp.id}/avatar`}
                            alt={emp.fullName}
                            onError={() =>
                              setBrokenAvatarIds((prev) => ({ ...prev, [emp.id]: true }))
                            }
                            className="w-8 h-8 rounded-full object-cover border border-[#E5DDD4] flex-shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-[#F97316] text-white font-bold flex items-center justify-center flex-shrink-0">
                            {emp.nickname ? emp.nickname[0] : '👤'}
                          </div>
                        )}
                        <div>
                          <div className="font-extrabold text-stone-900">
                            {emp.fullName} ({emp.nickname || '-'})
                          </div>
                          <div className="text-[10px] text-stone-500">
                            {emp.phone || 'ไม่ระบุเบอร์'} {emp.boundDeviceId ? '• 📱 ผูกเครื่องแล้ว' : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-2.5 font-bold text-stone-700">
                      {emp.homeBranch?.code} {emp.homeBranch?.displayNameTh || emp.homeBranch?.name}
                    </td>
                    <td className="p-2.5">
                      <div className="flex flex-wrap gap-1">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-800">
                          {emp.employmentType}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-50 text-orange-800">
                          {emp.role}
                        </span>
                        {emp.excludeFromSalesBonus && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                            🚫 ไม่ร่วมโบนัสยอดขาย
                          </span>
                        )}
                        {(() => {
                          const b = formatShiftProfileBadge(emp);
                          return (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${b.colorClass}`}
                            >
                              {b.label}
                            </span>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="p-2.5 font-mono">
                      {emp.hiredAt ? String(emp.hiredAt).slice(0, 10) : '-'}
                    </td>
                    <td className="p-2.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          emp.isActive
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-stone-200 text-stone-600'
                        }`}
                      >
                        {emp.isActive ? 'ใช้งานอยู่' : 'ปิดใช้งาน'}
                      </span>
                    </td>
                    <td className="p-2.5 text-right whitespace-nowrap space-x-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(emp)}
                        className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 font-bold text-stone-700 cursor-pointer"
                      >
                        แก้ไข
                      </button>
                      {emp.boundDeviceId && (
                        <button
                          type="button"
                          onClick={() => handleResetDevice(emp)}
                          className="px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 font-bold text-sky-700 cursor-pointer"
                        >
                          ปลดเครื่อง
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleToggleActive(emp)}
                        className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                          emp.isActive
                            ? 'bg-red-50 hover:bg-red-100 text-red-700'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700'
                        }`}
                      >
                        {emp.isActive ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Employee Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-[#EBE4D8] rounded-3xl p-6 max-w-md w-full shadow-2xl space-y-3.5 text-xs max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-[#EBE4D8] pb-3">
              <h3 className="font-extrabold text-sm text-stone-900">
                ✏️ แก้ไขข้อมูลพนักงาน: {editing.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="text-stone-400 hover:text-stone-700 font-bold"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block font-bold mb-1">ชื่อ-นามสกุล</label>
                <input
                  type="text"
                  required
                  value={editing.fullName}
                  onChange={(e) => setEditing({ ...editing, fullName: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">ชื่อเล่น</label>
                <input
                  type="text"
                  value={editing.nickname || ''}
                  onChange={(e) => setEditing({ ...editing, nickname: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">เบอร์โทร</label>
                <input
                  type="text"
                  value={editing.phone || ''}
                  onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">วันเริ่มงาน (hiredAt)</label>
                <input
                  type="date"
                  value={editing.hiredAtDate || ''}
                  onChange={(e) => setEditing({ ...editing, hiredAtDate: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">เปลี่ยนรหัส PIN (เว้นว่างหากไม่เปลี่ยน)</label>
                <input
                  type="text"
                  pattern="\d{4,6}"
                  maxLength={6}
                  placeholder="4-6 หลัก"
                  value={editPin}
                  onChange={(e) => setEditPin(e.target.value)}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">สาขาหลัก</label>
                <select
                  value={editing.homeBranchId}
                  onChange={(e) => setEditing({ ...editing, homeBranchId: e.target.value })}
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
                <label className="block font-bold mb-1">ประเภทการจ้าง</label>
                <select
                  value={editing.employmentType}
                  onChange={(e) => setEditing({ ...editing, employmentType: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  <option value="FULL_TIME">FULL_TIME</option>
                  <option value="PART_TIME">PART_TIME</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">ตำแหน่ง</label>
                <select
                  value={editing.role}
                  onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                  className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                >
                  <option value="STAFF">STAFF</option>
                  <option value="MANAGER">MANAGER</option>
                  <option value="ADMIN">ADMIN</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editing.canRoam)}
                    onChange={(e) => setEditing({ ...editing, canRoam: e.target.checked })}
                  />
                  <span>เข้างานข้ามสาขาได้</span>
                </label>
              </div>
              <div className="col-span-2 bg-indigo-50/70 border border-indigo-200 rounded-2xl p-3">
                <label className="flex items-start gap-2 font-bold cursor-pointer text-indigo-950">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={Boolean(editing.excludeFromSalesBonus)}
                    onChange={(e) =>
                      setEditing({ ...editing, excludeFromSalesBonus: e.target.checked })
                    }
                  />
                  <span>
                    ไม่นับรวม / ไม่รับโบนัสยอดขาย
                    <span className="block text-[10px] font-medium text-indigo-700 mt-0.5">
                      ไม่นับเป็นจำนวนคนคิดเกณฑ์ยอดขาย (เปิดโอกาสให้พนักงานอื่นได้โบนัสแทน) ยังลงเวลาและคิดเบี้ยขยันตามตำแหน่งปกติ • เมื่อเปลี่ยนค่าจะคำนวณโบนัสเดือนปัจจุบันใหม่ให้อัตโนมัติ
                    </span>
                  </span>
                </label>
              </div>
              <div className="col-span-2 pt-2 border-t border-[#EBE4D8] space-y-2.5">
                <div className="font-extrabold text-stone-800">⏰ ตั้งค่ากะเข้างานประจำตัว</div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="col-span-2">
                    <label className="block font-bold mb-1">รูปแบบกะ (Shift Profile)</label>
                    <select
                      value={editing.shiftProfile || 'BRANCH_DEFAULT'}
                      onChange={(e) =>
                        setEditing({ ...editing, shiftProfile: e.target.value })
                      }
                      className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
                    >
                      <option value="BRANCH_DEFAULT">ตามเวลาสาขาปกติ (Default)</option>
                      <option value="MORNING">☀️ กะเช้าเฉพาะบุคคล (Morning)</option>
                      <option value="EVENING">🌙 กะเย็นเฉพาะบุคคล (เช่น 17:00 น.)</option>
                      <option value="SPLIT_SHIFT">🌗 แบ่ง 2 รอบต่อวัน (Split Shift เช้า + เย็น)</option>
                    </select>
                  </div>
                  {(editing.shiftProfile === 'MORNING' ||
                    editing.shiftProfile === 'EVENING' ||
                    editing.shiftProfile === 'SPLIT_SHIFT') && (
                    <div>
                      <label className="block font-bold mb-1">
                        {editing.shiftProfile === 'EVENING'
                          ? 'เวลาเริ่มกะเย็น (HH:MM)'
                          : editing.shiftProfile === 'SPLIT_SHIFT'
                          ? 'เวลารอบเช้า (HH:MM)'
                          : 'เวลาเริ่มกะเช้า (HH:MM)'}
                      </label>
                      <input
                        type="text"
                        placeholder={editing.shiftProfile === 'EVENING' ? '17:00' : '11:00'}
                        value={editing.customShiftStartTime || ''}
                        onChange={(e) =>
                          setEditing({ ...editing, customShiftStartTime: e.target.value })
                        }
                        className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-mono font-bold"
                      />
                    </div>
                  )}
                  {editing.shiftProfile === 'SPLIT_SHIFT' && (
                    <div>
                      <label className="block font-bold mb-1">เวลารอบเย็นหลัก (HH:MM)</label>
                      <input
                        type="text"
                        placeholder="18:00"
                        value={editing.customEveningStartTime || ''}
                        onChange={(e) =>
                          setEditing({ ...editing, customEveningStartTime: e.target.value })
                        }
                        className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-mono font-bold"
                      />
                    </div>
                  )}
                  {editing.shiftProfile === 'SPLIT_SHIFT' && (
                    <div className="col-span-2">
                      <label className="flex items-center gap-2 font-bold cursor-pointer text-purple-900">
                        <input
                          type="checkbox"
                          checked={Boolean(editing.morningPrepExemptLate)}
                          onChange={(e) =>
                            setEditing({
                              ...editing,
                              morningPrepExemptLate: e.target.checked,
                            })
                          }
                        />
                        <span>รอบเช้าเป็นช่วงเตรียมของ (ไม่นับสาย / ไม่ตัดเบี้ยขยัน / นับสายเฉพาะรอบเย็น)</span>
                      </label>
                    </div>
                  )}
                </div>
              </div>
              <div className="col-span-2">
                <label className="block font-bold mb-1">อัปโหลดรูปโปรไฟล์ใหม่ (ไม่บังคับ)</label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="w-full text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#EBE4D8]">
              <button
                type="button"
                onClick={() => setEditing(null)}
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
