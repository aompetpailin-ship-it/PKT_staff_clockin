'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import LineQuotaWidget from '@/components/admin/LineQuotaWidget';
import { getThaiDateStr, getThaiMonthYearStr } from '@/lib/dateUtils';

interface TodaySalesItem {
  branch: {
    id: string;
    code: string;
    slug?: string | null;
    name: string;
    displayNameTh?: string | null;
  };
  hasRecord: boolean;
  totalSales: number;
  payoutsCount: number;
  isPeriodLocked: boolean;
}

interface AttendanceLog {
  id: string;
  branchId: string;
  status: string;
  clockInAt: string;
  clockOutAt: string | null;
  employee?: { fullName: string; nickname?: string | null; employmentType: string };
  branch?: { code: string; name: string; displayNameTh?: string | null };
}

export default function AdminOverviewPage() {
  const todayStr = getThaiDateStr();
  const currentMonth = getThaiMonthYearStr();

  const [todayLogs, setTodayLogs] = useState<AttendanceLog[]>([]);
  const [salesItems, setSalesItems] = useState<TodaySalesItem[]>([]);
  const [employeeCount, setEmployeeCount] = useState<number>(0);
  const [isMonthLocked, setIsMonthLocked] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    async function loadOverview() {
      setLoading(true);
      try {
        const [logsRes, salesRes, empRes, locksRes] = await Promise.all([
          fetch(`/api/attendance/logs?dateStr=${todayStr}`, { cache: 'no-store' }),
          fetch(`/api/sales/by-date?dateStr=${todayStr}`, { cache: 'no-store' }),
          fetch('/api/employees', { cache: 'no-store' }),
          fetch(`/api/payroll/locks?monthYear=${currentMonth}`, { cache: 'no-store' }),
        ]);

        if (!active) return;

        const [logsJson, salesJson, empJson, locksJson] = await Promise.all([
          logsRes.json().catch(() => ({})),
          salesRes.json().catch(() => ({})),
          empRes.json().catch(() => ({})),
          locksRes.json().catch(() => ({})),
        ]);

        if (logsJson.success && Array.isArray(logsJson.logs)) setTodayLogs(logsJson.logs);
        if (salesJson.success && Array.isArray(salesJson.items)) setSalesItems(salesJson.items);
        if (empJson.success && Array.isArray(empJson.employees)) setEmployeeCount(empJson.employees.length);
        if (locksJson.success && Array.isArray(locksJson.locks)) {
          setIsMonthLocked(locksJson.locks.some((l: any) => l.status === 'LOCKED'));
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadOverview();
    return () => {
      active = false;
    };
  }, [todayStr, currentMonth]);

  const totalSalesToday = salesItems.reduce((sum, item) => sum + (item.totalSales || 0), 0);
  const submittedBranchesCount = salesItems.filter((item) => item.hasRecord).length;
  const lateOrAbsentToday = todayLogs.filter(
    (l) => l.status === 'LATE' || l.status === 'ABSENT'
  ).length;

  return (
    <div className="space-y-5">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#EBE4D8] rounded-3xl p-4 shadow-xs">
          <p className="text-[11px] font-bold text-stone-500">⏰ ลงเวลาเข้างานวันนี้ ({todayStr})</p>
          <p className="text-2xl font-black text-stone-900 mt-1">
            {loading ? '...' : `${todayLogs.length} คน`}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">
            สาย/ขาดเกณฑ์: <strong className={lateOrAbsentToday > 0 ? 'text-red-600' : 'text-emerald-600'}>{lateOrAbsentToday} คน</strong>
          </p>
        </div>

        <div className="bg-white border border-[#EBE4D8] rounded-3xl p-4 shadow-xs">
          <p className="text-[11px] font-bold text-stone-500">💰 ยอดขายรวมวันนี้</p>
          <p className="text-2xl font-black text-[#EA580C] mt-1">
            {loading ? '...' : `฿${totalSalesToday.toLocaleString()}`}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">
            บันทึกแล้ว <strong>{submittedBranchesCount}/{salesItems.length || 4} สาขา</strong>
          </p>
        </div>

        <div className="bg-white border border-[#EBE4D8] rounded-3xl p-4 shadow-xs">
          <p className="text-[11px] font-bold text-stone-500">👥 พนักงานที่ใช้งานอยู่</p>
          <p className="text-2xl font-black text-stone-900 mt-1">
            {loading ? '...' : `${employeeCount} คน`}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">Active Staff ในระบบ</p>
        </div>

        <div className="bg-white border border-[#EBE4D8] rounded-3xl p-4 shadow-xs">
          <p className="text-[11px] font-bold text-stone-500">🔒 สถานะงวดเงินเดือน ({currentMonth})</p>
          <p className="text-xl font-black mt-1.5">
            {loading ? (
              '...'
            ) : isMonthLocked ? (
              <span className="text-red-600">🔒 ถูกล็อกแล้ว</span>
            ) : (
              <span className="text-emerald-600">🔓 เปิดใช้งาน</span>
            )}
          </p>
          <p className="text-[11px] text-stone-500 mt-1">จัดการล็อกได้ที่หน้าเงินเดือน</p>
        </div>
      </div>

      {/* Live LINE Quota Gauges (SALES_OA & CLOCKIN_OA) */}
      <LineQuotaWidget />

      {/* Today Branch Sales & Staffing Snapshot */}
      <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm md:text-base text-stone-900">
              🏪 สถานะรายสาขาวันนี้ ({todayStr})
            </h3>
            <p className="text-xs text-stone-500">
              แสดงยอดขายที่บันทึกแล้วและจำนวนพนักงานเข้างานวันนี้ต่อสาขา
            </p>
          </div>
          <Link
            href="/sales"
            className="px-3.5 py-2 rounded-2xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs font-extrabold transition"
          >
            ✍️ บันทึกยอดขายรายวัน →
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {salesItems.map((item) => {
            const branchStaff = todayLogs.filter((l) => l.branchId === item.branch.id);
            return (
              <div
                key={item.branch.id}
                className="bg-[#FCFAF7] border border-[#EBE4D8] rounded-2xl p-4 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-sm text-stone-900">
                    {item.branch.code} {item.branch.displayNameTh || item.branch.name}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      item.hasRecord
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {item.hasRecord ? 'ลงยอดแล้ว' : 'ยังไม่ลงยอด'}
                  </span>
                </div>
                <div className="text-lg font-black text-[#EA580C]">
                  ฿{item.totalSales.toLocaleString()}
                </div>
                <div className="text-[11px] text-stone-600 font-semibold flex justify-between">
                  <span>เข้างาน: {branchStaff.length} คน</span>
                  <span>ได้โบนัส: {item.payoutsCount} คน</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Action Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {[
          {
            href: '/sales',
            icon: '💰',
            title: 'ลงยอดขายรายวัน (Unified Form)',
            desc: 'บันทึกยอดขาย 5 ช่องทาง คำนวณโบนัส & อัปเดต P&L อัตโนมัติ',
          },
          {
            href: '/pnl',
            icon: '📈',
            title: 'ระบบบัญชี P&L & ส่วนแบ่งหุ้นส่วน',
            desc: 'ดู Dashboard, Budget, Transaction Ledger และ Executive Intelligence',
          },
          {
            href: '/admin/attendance',
            icon: '⏰',
            title: 'จัดการเวลาเข้างาน & ลางาน',
            desc: 'เพิ่ม/แก้ไขเวลาเข้างาน, บันทึกลางาน, ตารางกะ และเช็กกะเช้า',
          },
          {
            href: '/admin/payroll',
            icon: '💵',
            title: 'สรุปเงินเดือน โบนัส & ล็อกงวด',
            desc: 'ปรับ staffCountOverride, ล็อก/ปลดล็อกงวดเงินเดือน และส่งออก CSV',
          },
          {
            href: '/admin/employees',
            icon: '👥',
            title: 'จัดการข้อมูลพนักงาน',
            desc: 'กำหนดวันเริ่มงาน (hiredAt), รหัส PIN, ปลดล็อกเครื่อง และปิดใช้งานพนักงาน',
          },
          {
            href: '/admin/settings',
            icon: '⚙️',
            title: 'ตั้งค่าสาขา หุ้นส่วน & Audit Log',
            desc: 'แก้ไขพิกัด GPS, สัดส่วนผู้ถือหุ้น 100%, โควต้า LINE และประวัติการแก้ไข',
          },
        ].map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="bg-white hover:bg-[#FFF8F0] border border-[#EBE4D8] hover:border-[#F97316]/50 rounded-3xl p-4 shadow-xs transition group space-y-1.5"
          >
            <div className="flex items-center gap-2">
              <span className="text-xl">{card.icon}</span>
              <h4 className="font-extrabold text-sm text-stone-900 group-hover:text-[#EA580C]">
                {card.title}
              </h4>
            </div>
            <p className="text-xs text-stone-500">{card.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
