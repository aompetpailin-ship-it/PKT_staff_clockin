'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { getThaiDateStr } from '@/lib/dateUtils';

interface HolidayBranch {
  id: string;
  code: string;
  name: string;
  displayNameTh?: string | null;
}

interface StoreHolidayItem {
  id: string;
  dateStr: string;
  branchId: string | null;
  scopeKey: string;
  name: string;
  notes: string | null;
  createdBy: string | null;
  branch: HolidayBranch | null;
}

export default function StoreHolidaysWidget({ branches }: { branches: HolidayBranch[] }) {
  const [holidays, setHolidays] = useState<StoreHolidayItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [startDateStr, setStartDateStr] = useState(getThaiDateStr());
  const [endDateStr, setEndDateStr] = useState(getThaiDateStr());
  const [branchId, setBranchId] = useState('ALL');
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/holidays', { cache: 'no-store' });
      const json = await res.json();
      if (json.success && Array.isArray(json.holidays)) {
        setHolidays(json.holidays);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHolidays();
  }, [loadHolidays]);

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload =
        endDateStr && endDateStr > startDateStr
          ? {
              startDateStr,
              endDateStr,
              branchId: branchId === 'ALL' ? null : branchId,
              name: name.trim(),
              notes: notes.trim() || null,
            }
          : {
              dateStr: startDateStr,
              branchId: branchId === 'ALL' ? null : branchId,
              name: name.trim(),
              notes: notes.trim() || null,
            };

      const res = await fetch('/api/holidays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'ไม่สามารถบันทึกวันหยุดร้านได้' });
        return;
      }
      setFeedback({ type: 'success', text: json.message || 'บันทึกวันหยุดร้านเรียบร้อยแล้ว' });
      setName('');
      setNotes('');
      await loadHolidays();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (h: StoreHolidayItem) => {
    if (!confirm(`ลบวันหยุดร้าน "${h.name}" (${h.dateStr}) ใช่หรือไม่?`)) return;
    setFeedback(null);
    const res = await fetch(`/api/holidays?id=${encodeURIComponent(h.id)}`, {
      method: 'DELETE',
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      setFeedback({ type: 'error', text: json.error || 'ไม่สามารถลบวันหยุดร้านได้' });
      return;
    }
    setFeedback({ type: 'success', text: json.message });
    await loadHolidays();
  };

  return (
    <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-4">
      <div>
        <h3 className="font-extrabold text-sm md:text-base text-stone-900">
          📅 วันหยุดร้าน / ปิดร้านประจำปี (Store Holidays)
        </h3>
        <p className="text-xs text-stone-500">
          วันที่กำหนดปิดร้านจะไม่นับเป็นวันขาดงาน, ไม่หักค่าหยุด ส.-อา., ไม่ตัดสิทธิ์เบี้ยขยัน และไม่ส่งแจ้งเตือนขาดคนกะเช้าทาง LINE
        </p>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-2xl border text-xs font-bold ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleAddHoliday} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
        <div>
          <label className="block font-bold text-stone-600 mb-1">ตั้งแต่วันที่</label>
          <input
            type="date"
            required
            value={startDateStr}
            onChange={(e) => {
              setStartDateStr(e.target.value);
              if (endDateStr < e.target.value) setEndDateStr(e.target.value);
            }}
            className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          />
        </div>
        <div>
          <label className="block font-bold text-stone-600 mb-1">ถึงวันที่</label>
          <input
            type="date"
            required
            min={startDateStr}
            value={endDateStr}
            onChange={(e) => setEndDateStr(e.target.value)}
            className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          />
        </div>
        <div>
          <label className="block font-bold text-stone-600 mb-1">สาขาที่ปิด</label>
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          >
            <option value="ALL">🌐 ปิดพร้อมกันทุกสาขา</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                เฉพาะ {b.code} {b.displayNameTh || b.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block font-bold text-stone-600 mb-1">ชื่อวันหยุด *</label>
          <input
            type="text"
            required
            placeholder="เช่น วันหยุดปีใหม่"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-bold"
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 px-4 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white font-extrabold cursor-pointer disabled:opacity-50"
          >
            {saving ? 'กำลังบันทึก...' : '➕ เพิ่มวันหยุดร้าน'}
          </button>
        </div>
        <div className="sm:col-span-2 lg:col-span-5">
          <input
            type="text"
            placeholder="หมายเหตุเพิ่มเติม (ไม่บังคับ)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full p-2.5 bg-[#FAF5EF] border border-[#E5DDD4] rounded-xl font-medium"
          />
        </div>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-[#FAF5EF] border-b border-[#EBE4D8] text-stone-600 font-bold">
              <th className="p-2.5">วันที่</th>
              <th className="p-2.5">ขอบเขต</th>
              <th className="p-2.5">ชื่อวันหยุด</th>
              <th className="p-2.5">หมายเหตุ</th>
              <th className="p-2.5 text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F1EBE2]">
            {loading ? (
              <tr>
                <td colSpan={5} className="p-5 text-center text-stone-400">
                  กำลังโหลดรายการวันหยุดร้าน...
                </td>
              </tr>
            ) : holidays.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-5 text-center text-stone-400">
                  ยังไม่มีการกำหนดวันหยุดร้าน
                </td>
              </tr>
            ) : (
              holidays.map((h) => (
                <tr key={h.id} className="hover:bg-[#FCFAF7]">
                  <td className="p-2.5 font-mono font-bold whitespace-nowrap">{h.dateStr}</td>
                  <td className="p-2.5">
                    {h.branch ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-50 text-orange-800 border border-orange-200">
                        {h.branch.code} {h.branch.displayNameTh || h.branch.name}
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        🌐 ทุกสาขา
                      </span>
                    )}
                  </td>
                  <td className="p-2.5 font-extrabold text-stone-900">{h.name}</td>
                  <td className="p-2.5 text-stone-500">{h.notes || '-'}</td>
                  <td className="p-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => handleDelete(h)}
                      className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 font-bold cursor-pointer"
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
  );
}
