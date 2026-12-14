'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { shouldAutoCloseStaleShift } from '@/lib/shiftResolver';
import { calculateDistanceMeters } from '@/lib/geofence';

interface Branch {
  id: string;
  name: string;
  displayNameTh?: string | null;
  code: string;
  slug?: string | null;
  latitude: number;
  longitude: number;
  allowedRadiusMeters: number;
  shiftStartTime: string;
}

interface StaffMember {
  id: string;
  fullName: string;
  nickname?: string | null;
  role: string;
  employmentType: string;
  homeBranchId: string;
  homeBranch?: {
    id: string;
    code: string;
    name: string;
    displayNameTh?: string | null;
  };
  canRoam: boolean;
}

interface TodayLog {
  id: string;
  dateStr: string;
  clockInAt: string;
  clockOutAt: string | null;
  status: string;
  lateMinutes: number;
  notes?: string | null;
  branch?: {
    id: string;
    code: string;
    name: string;
    displayNameTh?: string | null;
  };
}

export default function StaffClockInPage() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [employees, setEmployees] = useState<StaffMember[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [selectedBranchId, setSelectedBranchId] = useState<string>('');

  // Device Fingerprint ID
  const [deviceId, setDeviceId] = useState<string>('');

  // LINE LIFF State (activated automatically when NEXT_PUBLIC_LIFF_ID is configured)
  const [liffIdToken, setLiffIdToken] = useState<string | null>(null);
  const [liffProfileName, setLiffProfileName] = useState<string | null>(null);

  // PIN Verification State (required for Clock-In & Clock-Out unless verified via LINE LIFF)
  const [pinCodeInput, setPinCodeInput] = useState<string>('');

  // GPS State
  const [gpsLocation, setGpsLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [distanceMeters, setDistanceMeters] = useState<number | null>(null);
  const [isWithinGeofence, setIsWithinGeofence] = useState<boolean | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isGettingGps, setIsGettingGps] = useState<boolean>(false);
  const [showGpsGuideModal, setShowGpsGuideModal] = useState<boolean>(false);

  // Feedback & Loading
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [alertMsg, setAlertMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [todayLogs, setTodayLogs] = useState<TodayLog[]>([]);
  const [successModalData, setSuccessModalData] = useState<{
    type: 'CLOCK_IN' | 'CLOCK_OUT';
    attendance: any;
  } | null>(null);

  // Searchable Employee Selection Modal State
  const [isEmpModalOpen, setIsEmpModalOpen] = useState<boolean>(false);
  const [empSearchQuery, setEmpSearchQuery] = useState<string>('');
  const [empFilterType, setEmpFilterType] = useState<'ALL' | 'BRANCH' | 'FULL_TIME' | 'PART_TIME'>('ALL');
  const [brokenAvatarIds, setBrokenAvatarIds] = useState<Record<string, boolean>>({});

  // Initialize Device Fingerprint ID
  useEffect(() => {
    let devId = localStorage.getItem('pkt_device_id');
    if (!devId) {
      devId = 'DEV_' + Math.random().toString(36).substring(2, 11) + '_' + Date.now().toString(36);
      localStorage.setItem('pkt_device_id', devId);
    }
    setDeviceId(devId);
  }, []);

  // Initialize @line/liff if NEXT_PUBLIC_LIFF_ID is configured
  useEffect(() => {
    const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
    if (!liffId) return;

    let cancelled = false;
    (async () => {
      try {
        const liffModule = await import('@line/liff');
        const liff = liffModule.default;
        await liff.init({ liffId });
        if (cancelled) return;
        if (liff.isLoggedIn()) {
          const idToken = liff.getIDToken();
          if (idToken) setLiffIdToken(idToken);
          try {
            const profile = await liff.getProfile();
            if (!cancelled && profile?.displayName) {
              setLiffProfileName(profile.displayName);
            }
          } catch {
            // Optional profile fetch failure should never block clock-in
          }
        }
      } catch (err) {
        console.warn('[LIFF Init Skipped/Fallback to PIN]', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const fetchBranches = useCallback(async () => {
    try {
      const res = await fetch('/api/branches', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && Array.isArray(data.branches)) {
        setBranches(data.branches);
        if (data.branches.length > 0) {
          setSelectedBranchId((prev) => prev || data.branches[0].id);
        }
      }
    } catch (err) {
      console.error('[Fetch Branches Error]', err);
    }
  }, []);

  const fetchStaffDirectory = useCallback(async () => {
    try {
      const res = await fetch('/api/staff/directory', { cache: 'no-store' });
      const data = await res.json();
      if (data.success && Array.isArray(data.employees)) {
        setEmployees(data.employees);
        if (data.employees.length > 0) {
          const savedEmpId = localStorage.getItem('pkt_last_emp_id');
          const foundSaved = data.employees.find((e: StaffMember) => e.id === savedEmpId);
          setSelectedEmpId(foundSaved ? foundSaved.id : data.employees[0].id);
        }
      }
    } catch (err) {
      console.error('[Fetch Staff Directory Error]', err);
    }
  }, []);

  useEffect(() => {
    fetchBranches();
    fetchStaffDirectory();
  }, [fetchBranches, fetchStaffDirectory]);

  const fetchTodayLogs = useCallback(async (empId: string) => {
    try {
      const res = await fetch(
        `/api/staff/today-logs?employeeId=${encodeURIComponent(empId)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (data.success && Array.isArray(data.logs)) {
        setTodayLogs(data.logs);
      }
    } catch (err) {
      console.error('[Fetch Today Logs Error]', err);
    }
  }, []);

  useEffect(() => {
    if (selectedEmpId) {
      fetchTodayLogs(selectedEmpId);
    }
  }, [selectedEmpId, fetchTodayLogs]);

  const handleSelectEmployee = (empId: string) => {
    setSelectedEmpId(empId);
    localStorage.setItem('pkt_last_emp_id', empId);
    setIsEmpModalOpen(false);
  };

  const filteredEmployees = employees.filter((emp) => {
    const q = empSearchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      emp.fullName.toLowerCase().includes(q) ||
      (emp.nickname && emp.nickname.toLowerCase().includes(q)) ||
      emp.role.toLowerCase().includes(q);

    if (!matchesQuery) return false;
    if (empFilterType === 'BRANCH') return emp.homeBranchId === selectedBranchId;
    if (empFilterType === 'FULL_TIME') return emp.employmentType === 'FULL_TIME';
    if (empFilterType === 'PART_TIME') return emp.employmentType === 'PART_TIME';
    return true;
  });

  // Calculate Geofence distance whenever GPS or selected branch changes
  useEffect(() => {
    if (gpsLocation && selectedBranchId) {
      const branch = branches.find((b) => b.id === selectedBranchId);
      if (branch) {
        const dist = calculateDistanceMeters(
          gpsLocation.lat,
          gpsLocation.lng,
          branch.latitude,
          branch.longitude
        );
        setDistanceMeters(dist);
        setIsWithinGeofence(dist <= branch.allowedRadiusMeters);
      }
    }
  }, [gpsLocation, selectedBranchId, branches]);

  const getGpsLocation = () => {
    setIsGettingGps(true);
    setGpsError(null);

    if (!navigator.geolocation) {
      setGpsError('อุปกรณ์ของท่านไม่รองรับการดึงพิกัด GPS');
      setIsGettingGps(false);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setIsGettingGps(false);
      },
      (err) => {
        console.error(err);
        if (err.code === 1) {
          setGpsError('🚫 สิทธิ์ GPS ถูกบล็อก: กรุณาแตะแม่กุญแจ 🔒 ที่แถบลิงก์ด้านบนเพื่อเปลี่ยนเป็น "อนุญาต"');
          setShowGpsGuideModal(true);
        } else {
          setGpsError('ไม่สามารถดึงพิกัด GPS ได้ กรุณาเปิดใช้งาน GPS/Location บนโทรศัพท์');
        }
        setIsGettingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleClockIn = async () => {
    setAlertMsg(null);

    if (!selectedEmpId) {
      setAlertMsg({ type: 'error', text: 'กรุณาเลือกพนักงาน' });
      return;
    }
    if (!selectedBranchId) {
      setAlertMsg({ type: 'error', text: 'กรุณาเลือกสาขา' });
      return;
    }
    if (!gpsLocation) {
      setAlertMsg({ type: 'error', text: 'กรุณากดปุ่มดึงพิกัด GPS ปัจจุบันก่อนลงเวลา' });
      return;
    }
    if (!pinCodeInput.trim() && !liffIdToken) {
      setAlertMsg({ type: 'error', text: 'กรุณากรอกรหัส PIN ประจำตัวพนักงาน (4 - 6 หลัก)' });
      return;
    }

    setIsSubmitting(true);
    try {
      const useLiffOnly = Boolean(liffIdToken) && !pinCodeInput.trim();
      const res = await fetch('/api/attendance/clock-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: selectedEmpId,
          branchId: selectedBranchId,
          latitude: gpsLocation.lat,
          longitude: gpsLocation.lng,
          deviceId,
          verificationMethod: useLiffOnly ? 'LIFF_ID_TOKEN' : 'PIN_CODE',
          ...(pinCodeInput.trim() ? { pinCode: pinCodeInput.trim() } : {}),
          ...(liffIdToken ? { liffIdToken } : {}),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setAlertMsg({ type: 'success', text: data.message || 'บันทึกเวลาเข้างานเรียบร้อยแล้ว' });
        setPinCodeInput('');
        fetchTodayLogs(selectedEmpId);
        if (data.attendance) {
          setSuccessModalData({ type: 'CLOCK_IN', attendance: data.attendance });
        }
      } else {
        setAlertMsg({ type: 'error', text: data.error || 'ไม่สามารถลงเวลาเข้างานได้' });
      }
    } catch {
      setAlertMsg({ type: 'error', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClockOut = async () => {
    setAlertMsg(null);
    if (!selectedEmpId) {
      setAlertMsg({ type: 'error', text: 'กรุณาเลือกพนักงาน' });
      return;
    }
    if (!pinCodeInput.trim() && !liffIdToken) {
      setAlertMsg({
        type: 'error',
        text: 'กรุณากรอกรหัส PIN ประจำตัวพนักงาน (4 - 6 หลัก) ก่อนลงเวลาออกงาน',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/attendance/clock-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: selectedEmpId,
          ...(pinCodeInput.trim() ? { pinCode: pinCodeInput.trim() } : {}),
          ...(liffIdToken ? { liffIdToken } : {}),
        }),
      });

      const data = await res.json();
      if (data.success) {
        setAlertMsg({ type: 'success', text: data.message || 'บันทึกเวลาออกงานเรียบร้อยแล้ว' });
        setPinCodeInput('');
        fetchTodayLogs(selectedEmpId);
        if (data.attendance) {
          setSuccessModalData({ type: 'CLOCK_OUT', attendance: data.attendance });
        }
      } else {
        setAlertMsg({ type: 'error', text: data.error || 'ไม่สามารถลงเวลาออกงานได้' });
      }
    } catch {
      setAlertMsg({ type: 'error', text: 'เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedBranch = branches.find((b) => b.id === selectedBranchId);
  const selectedEmp = employees.find((e) => e.id === selectedEmpId);

  return (
    <div className="max-w-md mx-auto space-y-4 py-1">
      {/* Alert Banner */}
      {alertMsg && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-bold border transition-all shadow-xs ${
            alertMsg.type === 'success'
              ? 'bg-[#D8F3E5] text-[#14533C] border-[#B6E7CE]'
              : 'bg-[#FCDAD7] text-[#802227] border-[#F8B7B2]'
          }`}
        >
          {alertMsg.type === 'success' ? '✅ ' : '⚠️ '}
          {alertMsg.text}
        </div>
      )}

      {/* LIFF Active Status Pill */}
      {liffIdToken && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-3.5 py-2 text-[11px] font-bold text-emerald-800 flex items-center justify-between">
          <span>✅ เชื่อมต่อ LINE LIFF แล้ว{liffProfileName ? ` (${liffProfileName})` : ''}</span>
          <span className="text-[10px] bg-emerald-100 px-2 py-0.5 rounded-full">Verified</span>
        </div>
      )}

      {/* Management Portal Link Banner (No hardcoded passwords in client code) */}
      <div className="bg-[#FFF8F0] border border-[#F97316]/30 rounded-3xl p-3.5 shadow-xs flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-[#F97316]/10 border border-[#F97316]/25 flex items-center justify-center text-base flex-shrink-0">
            🔐
          </div>
          <div className="min-w-0">
            <h3 className="font-extrabold text-xs text-stone-900 truncate">
              สำหรับผู้จัดการ (Admin) &amp; หุ้นส่วน (Partner)
            </h3>
            <p className="text-[10px] text-stone-500 font-semibold truncate">
              เข้าสู่ระบบเพื่อบันทึกเวลาย้อนหลัง, ยอดขาย และดูรายงาน P&amp;L
            </p>
          </div>
        </div>
        <Link
          href="/login"
          className="bg-[#2D2A26] hover:bg-[#1E1C1A] text-white font-extrabold text-xs px-3.5 py-2 rounded-2xl shadow-xs transition flex-shrink-0 whitespace-nowrap"
        >
          เข้าสู่ระบบ →
        </Link>
      </div>

      {/* Warm Cream Main Card */}
      <div className="bg-[#FCFAF7] rounded-3xl p-5 shadow-xs border border-[#EBE4D8] space-y-4">
        {/* Employee Selection */}
        <div>
          <div className="flex justify-between items-center mb-1.5">
            <label className="block text-xs font-bold text-stone-800">
              👤 พนักงาน:
            </label>
            {selectedEmp && (
              <span
                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                  selectedEmp.employmentType === 'PART_TIME'
                    ? 'bg-[#FCE5CD] text-[#783E10] border border-[#F9D3AD]'
                    : 'bg-[#E3E0F8] text-[#342D69] border border-[#C9C4F3]'
                }`}
              >
                {selectedEmp.employmentType === 'PART_TIME' ? '⏳ Part-Time' : '💼 Full-Time'}
              </span>
            )}
          </div>

          <div className="bg-[#F5EFEA] border border-[#E5DDD4] rounded-2xl p-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-3 overflow-hidden">
              {selectedEmp && !brokenAvatarIds[selectedEmp.id] ? (
                <img
                  src={`/api/employees/${selectedEmp.id}/avatar`}
                  alt={selectedEmp.fullName}
                  onError={() =>
                    setBrokenAvatarIds((prev) => ({ ...prev, [selectedEmp.id]: true }))
                  }
                  className="w-10 h-10 rounded-full object-cover border border-[#E5DDD4] shadow-xs flex-shrink-0"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[#F97316] text-white font-bold text-base flex items-center justify-center flex-shrink-0 shadow-xs">
                  {selectedEmp?.nickname ? selectedEmp.nickname[0] : '👤'}
                </div>
              )}
              <div className="min-w-0">
                <p className="font-extrabold text-xs text-stone-900 truncate">
                  {selectedEmp
                    ? `${selectedEmp.fullName} (${selectedEmp.nickname || selectedEmp.role})`
                    : 'ยังไม่ได้เลือกพนักงาน'}
                </p>
                <p className="text-[10px] text-stone-500 font-bold flex items-center gap-1 pt-0.5">
                  <span>
                    🏬 {selectedEmp?.homeBranch?.displayNameTh || selectedEmp?.homeBranch?.name || 'ไม่มีสาขาหลัก'}
                  </span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setEmpSearchQuery('');
                setIsEmpModalOpen(true);
              }}
              className="bg-[#F97316] hover:bg-[#EA580C] text-white font-bold px-3.5 py-2 rounded-2xl text-xs shadow-xs flex items-center gap-1 flex-shrink-0 transition active:scale-95 cursor-pointer"
            >
              <span>🔍 เปลี่ยน</span>
            </button>
          </div>
        </div>

        {/* Branch Selection */}
        <div>
          <label className="block text-xs font-bold text-stone-800 mb-1.5">
            🏪 เลือกสาขาที่เข้างาน:
          </label>
          <select
            value={selectedBranchId}
            onChange={(e) => setSelectedBranchId(e.target.value)}
            className="w-full p-3 bg-[#F5EFEA] border border-[#E5DDD4] text-stone-900 font-bold rounded-2xl text-xs focus:ring-2 focus:ring-[#F97316] outline-none transition"
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.displayNameTh ? `${b.code} - ${b.displayNameTh}` : b.name} (เข้างาน {b.shiftStartTime} น.)
              </option>
            ))}
          </select>
        </div>

        {/* GPS Geofence Box */}
        <div className="bg-[#F5EFEA] p-3.5 rounded-2xl border border-[#E5DDD4] space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-stone-800 flex items-center gap-1">
              <span>📍 พิกัด GPS Geofence:</span>
            </span>
            <button
              type="button"
              onClick={getGpsLocation}
              disabled={isGettingGps}
              className="text-xs bg-[#2D2A26] hover:bg-[#1E1C1A] text-white font-bold px-3 py-1.5 rounded-2xl shadow-xs transition active:scale-95 disabled:opacity-50"
            >
              {isGettingGps ? 'กำลังเช็กพิกัด...' : '🔄 เช็กพิกัด GPS'}
            </button>
          </div>

          {gpsError && <p className="text-xs text-[#802227] font-bold">{gpsError}</p>}

          {gpsLocation && selectedBranch && (
            <div className="text-xs space-y-1.5">
              <p className="text-stone-500 font-mono text-[11px]">
                Lat: {gpsLocation.lat.toFixed(6)}, Lng: {gpsLocation.lng.toFixed(6)}
              </p>
              {distanceMeters !== null && (
                <div className="flex items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-full text-xs font-bold text-white shadow-xs ${
                      isWithinGeofence ? 'bg-[#10B981]' : 'bg-[#EF4444]'
                    }`}
                  >
                    {isWithinGeofence
                      ? `อยู่ในระยะสาขา (${distanceMeters} เมตร)`
                      : `อยู่นอกพื้นที่ (${distanceMeters} เมตร / เกณฑ์ <= ${selectedBranch.allowedRadiusMeters}m)`}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* PIN CODE ENTRY BOX */}
        <div className="space-y-2 pt-1 border-t border-[#EBE4D8]">
          <div className="p-3.5 bg-[#F5EFEA] border border-[#E5DDD4] rounded-2xl space-y-2">
            <label className="block text-xs font-bold text-stone-800">
              🔑 รหัส PIN ประจำตัวพนักงาน (ใช้ทั้งเข้างานและออกงาน):
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              placeholder={liffIdToken ? 'กรอก PIN (หรือใช้สิทธิ์ LINE LIFF)' : 'กรอกรหัส PIN 4-6 หลัก'}
              value={pinCodeInput}
              onChange={(e) => setPinCodeInput(e.target.value)}
              className="w-full p-3 bg-white border border-[#E5DDD4] text-stone-900 rounded-2xl font-mono text-center font-bold text-lg tracking-widest focus:ring-2 focus:ring-[#F97316] outline-none shadow-xs"
            />
            <p className="text-[11px] text-stone-500 text-center font-bold">
              🔐 ยืนยันตัวตนด้วย PIN {liffIdToken ? 'หรือ LINE LIFF' : ''} เพื่อป้องกันการลงเวลาแทนกัน
            </p>
          </div>
        </div>

        {/* Active Open Shift Banner (Prevents accidental 02:30 AM cross-midnight Clock-In) */}
        {(() => {
          const activeOpenShift = todayLogs.find(
            (l) => !l.clockOutAt && !shouldAutoCloseStaleShift(l.clockInAt)
          );
          if (!activeOpenShift) return null;
          const openTime = new Date(activeOpenShift.clockInAt).toLocaleTimeString('th-TH', {
            timeZone: 'Asia/Bangkok',
            hour: '2-digit',
            minute: '2-digit',
          });
          return (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">
              <div className="font-extrabold flex items-center gap-1.5">
                <span>🟢 กำลังปฏิบัติงานอยู่ (ยังไม่ได้ลงเวลาออกงาน)</span>
              </div>
              <p className="text-[11px] font-medium text-amber-900">
                เข้างานวันที่ <strong>{activeOpenShift.dateStr}</strong> เวลา <strong>{openTime} น.</strong> ที่{' '}
                <strong>{activeOpenShift.branch?.displayNameTh || activeOpenShift.branch?.name}</strong> — เมื่อเลิกงาน กรุณากดปุ่ม <strong>🔴 ลงเวลาออกงาน</strong> ด้านล่างเพื่อปิดกะครับ
              </p>
            </div>
          );
        })()}

        {/* Action Clock In / Clock Out Buttons */}
        {(() => {
          const hasActiveOpenShift = todayLogs.some(
            (l) => !l.clockOutAt && !shouldAutoCloseStaleShift(l.clockInAt)
          );
          return (
            <div className="grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={handleClockIn}
                disabled={isSubmitting || !isWithinGeofence || hasActiveOpenShift}
                className="w-full bg-[#10B981] hover:bg-[#059669] text-white font-bold py-3.5 px-4 rounded-2xl text-xs md:text-sm shadow-xs transition active:scale-95 disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isSubmitting ? 'กำลังบันทึก...' : hasActiveOpenShift ? '🟢 อยู่ในกะงานแล้ว' : '🟢 ลงเวลาเข้างาน'}
              </button>

              <button
                type="button"
                onClick={handleClockOut}
                disabled={isSubmitting}
                className={`w-full text-white font-bold py-3.5 px-4 rounded-2xl text-xs md:text-sm shadow-xs transition active:scale-95 disabled:opacity-40 flex items-center justify-center gap-1.5 cursor-pointer ${
                  hasActiveOpenShift
                    ? 'bg-[#DC2626] hover:bg-[#B91C1C] ring-2 ring-red-300'
                    : 'bg-[#2D2A26] hover:bg-[#1E1C1A]'
                }`}
              >
                {hasActiveOpenShift ? '🔴 ลงเวลาออกงาน (ปิดกะ)' : '🔴 ลงเวลาออกงาน'}
              </button>
            </div>
          );
        })()}
      </div>

      {/* Today Attendance Log Summary */}
      {selectedEmp && (
        <div className="bg-[#FCFAF7] rounded-3xl p-5 shadow-xs border border-[#EBE4D8] space-y-3">
          <h3 className="text-xs font-extrabold text-stone-800 flex items-center gap-1.5">
            <span>📋 ประวัติการเข้างานวันนี้ ({selectedEmp.fullName})</span>
          </h3>

          {todayLogs.length === 0 ? (
            <p className="text-xs text-stone-400 py-3 text-center">
              ยังไม่มีประวัติการเข้างานในวันนี้
            </p>
          ) : (
            <div className="space-y-2">
              {todayLogs.map((log) => (
                <div
                  key={log.id}
                  className="p-3 bg-[#F5EFEA] rounded-2xl border border-[#E5DDD4] text-xs space-y-1.5"
                >
                  <div className="flex justify-between items-center font-bold">
                    <span className="text-[#F97316] font-extrabold">
                      🏪 {log.branch?.displayNameTh || log.branch?.name}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white ${
                        log.status === 'ON_TIME'
                          ? 'bg-[#10B981]'
                          : log.status === 'ABSENT'
                          ? 'bg-red-600'
                          : 'bg-[#F59E0B]'
                      }`}
                    >
                      {log.status === 'ON_TIME'
                        ? 'ตรงเวลา'
                        : log.status === 'ABSENT'
                        ? `สายเกินเกณฑ์ (${log.lateMinutes} นาที)`
                        : `สาย ${log.lateMinutes} นาที`}
                    </span>
                  </div>
                  <div className="text-stone-600 flex justify-between font-mono text-[11px]">
                    <span>
                      เข้างาน:{' '}
                      {new Date(log.clockInAt).toLocaleTimeString('th-TH', {
                        timeZone: 'Asia/Bangkok',
                      })}
                    </span>
                    <span>
                      ออกงาน:{' '}
                      {log.clockOutAt
                        ? new Date(log.clockOutAt).toLocaleTimeString('th-TH', {
                            timeZone: 'Asia/Bangkok',
                          })
                        : 'ยังไม่ออกงาน'}
                    </span>
                  </div>
                  {log.notes && (
                    <p className="text-[10px] text-stone-600 italic bg-white p-1.5 rounded-xl border border-[#E5DDD4]">
                      📌 {log.notes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Searchable Employee Modal */}
      {isEmpModalOpen && (
        <div className="fixed inset-0 bg-stone-900/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-[#FCFAF7] rounded-3xl p-5 max-w-md w-full shadow-xl border border-[#EBE4D8] space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center border-b border-[#EBE4D8] pb-3">
              <div>
                <h3 className="font-extrabold text-base text-stone-900 flex items-center gap-1.5">
                  <span className="text-[#F97316]">🔍</span>
                  <span>เลือกพนักงาน</span>
                  <span className="text-xs bg-[#FCE5CD] text-[#783E10] font-bold px-2.5 py-0.5 rounded-full border border-[#F9D3AD]">
                    {employees.length} คน
                  </span>
                </h3>
                <p className="text-[11px] text-stone-500 font-bold">
                  พิมพ์ชื่อหรือแตะเลือกรายชื่อด้านล่าง
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsEmpModalOpen(false)}
                className="text-stone-400 hover:text-stone-600 font-bold text-lg px-2.5 py-1 rounded-2xl hover:bg-[#EFE8E2]"
              >
                ✕
              </button>
            </div>

            <div className="relative">
              <input
                type="text"
                placeholder="🔎 พิมพ์ชื่อเล่น หรือชื่อจริง..."
                value={empSearchQuery}
                onChange={(e) => setEmpSearchQuery(e.target.value)}
                autoFocus
                className="w-full p-3 pl-10 bg-[#F5EFEA] border border-[#E5DDD4] rounded-2xl text-xs font-bold text-stone-900 focus:ring-2 focus:ring-[#F97316] outline-none"
              />
              <span className="absolute left-3.5 top-3 text-[#F97316] text-sm">🔍</span>
            </div>

            <div className="flex gap-1.5 overflow-x-auto pb-1 text-[11px] font-bold">
              {(
                [
                  { id: 'ALL', label: `ทั้งหมด (${employees.length})` },
                  {
                    id: 'BRANCH',
                    label: `เฉพาะสาขานี้ (${employees.filter((e) => e.homeBranchId === selectedBranchId).length})`,
                  },
                  {
                    id: 'FULL_TIME',
                    label: `Full-Time (${employees.filter((e) => e.employmentType === 'FULL_TIME').length})`,
                  },
                  {
                    id: 'PART_TIME',
                    label: `Part-Time (${employees.filter((e) => e.employmentType === 'PART_TIME').length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setEmpFilterType(tab.id)}
                  className={`px-3 py-1.5 rounded-2xl whitespace-nowrap transition ${
                    empFilterType === tab.id
                      ? 'bg-[#2D2A26] text-white'
                      : 'bg-[#EFE8E2] text-stone-700 hover:bg-[#E5DDD4]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="overflow-y-auto space-y-2 pr-1 flex-1">
              {filteredEmployees.length === 0 ? (
                <p className="text-center py-8 text-stone-400 text-xs font-bold">
                  ไม่พบพนักงานตามคำค้นหา
                </p>
              ) : (
                filteredEmployees.map((emp) => {
                  const isSelected = emp.id === selectedEmpId;
                  return (
                    <button
                      type="button"
                      key={emp.id}
                      onClick={() => handleSelectEmployee(emp.id)}
                      className={`w-full text-left p-3 rounded-2xl border transition flex items-center justify-between gap-3 ${
                        isSelected
                          ? 'bg-[#FCE5CD] border-[#F9D3AD] ring-2 ring-[#F97316]'
                          : 'bg-[#F5EFEA] hover:bg-[#EFE8E2] border-[#E5DDD4]'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-extrabold text-xs text-stone-900 truncate">
                          {emp.fullName} ({emp.nickname || emp.role})
                        </p>
                        <p className="text-[10px] text-stone-500 font-bold">
                          🏬 {emp.homeBranch?.displayNameTh || emp.homeBranch?.name || '-'}
                        </p>
                      </div>
                      <span
                        className={`text-[9px] font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${
                          emp.employmentType === 'PART_TIME'
                            ? 'bg-[#FCE5CD] text-[#783E10]'
                            : 'bg-[#E3E0F8] text-[#342D69]'
                        }`}
                      >
                        {emp.employmentType === 'PART_TIME' ? 'Part-Time' : 'Full-Time'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* GPS Guide Modal */}
      {showGpsGuideModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FCFAF7] border border-[#EBE4D8] rounded-3xl p-5 max-w-sm w-full shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#EBE4D8] pb-3">
              <h3 className="font-extrabold text-stone-900 text-sm">
                📍 วิธีเปิดสิทธิ์พิกัด GPS
              </h3>
              <button
                type="button"
                onClick={() => setShowGpsGuideModal(false)}
                className="text-stone-400 hover:text-stone-700 font-bold text-sm"
              >
                ✕
              </button>
            </div>
            <div className="space-y-3 text-xs text-stone-700">
              <div className="bg-[#F5EFEA] p-3 rounded-2xl border border-[#E5DDD4]">
                <p className="font-bold text-stone-900 mb-1">📱 Android (Chrome)</p>
                <p>แตะแม่กุญแจ 🔒 ด้านบน → การตั้งค่าเว็บไซต์ → ตำแหน่งที่ตั้ง → อนุญาต แล้วรีเฟรช</p>
              </div>
              <div className="bg-[#F5EFEA] p-3 rounded-2xl border border-[#E5DDD4]">
                <p className="font-bold text-stone-900 mb-1">🍎 iPhone (Safari)</p>
                <p>แตะ aA / แม่กุญแจ → การตั้งค่าเว็บไซต์ → ตำแหน่ง → อนุญาต แล้วรีเฟรช</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowGpsGuideModal(false);
                window.location.reload();
              }}
              className="w-full py-3 bg-[#2D2A26] text-white font-bold text-xs rounded-2xl"
            >
              🔄 รีเฟรชหน้าเว็บแล้วลองใหม่
            </button>
          </div>
        </div>
      )}

      {/* Success Confirmation Modal */}
      {successModalData && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#FCFAF7] border border-[#EBE4D8] rounded-3xl p-6 max-w-sm w-full shadow-2xl space-y-4 text-center">
            <div className="w-16 h-16 bg-[#D8F3E5] text-[#14533C] rounded-full flex items-center justify-center text-3xl mx-auto border border-[#B6E7CE]">
              ✓
            </div>
            <div>
              <h3 className="font-black text-lg text-stone-900">
                {successModalData.type === 'CLOCK_IN'
                  ? '🎉 ลงเวลาเข้างานสำเร็จ!'
                  : '🔴 ลงเวลาออกงานสำเร็จ!'}
              </h3>
            </div>
            <div className="bg-[#F5EFEA] p-4 rounded-2xl border border-[#E5DDD4] space-y-2 text-left text-xs">
              <div className="flex justify-between">
                <span className="text-stone-500 font-bold">👤 พนักงาน:</span>
                <span className="font-extrabold text-stone-900">
                  {successModalData.attendance?.employee?.fullName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500 font-bold">🏪 สาขา:</span>
                <span className="font-extrabold text-[#F97316]">
                  {successModalData.attendance?.branch?.displayNameTh ||
                    successModalData.attendance?.branch?.name}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500 font-bold">⏰ เวลา:</span>
                <span className="font-extrabold text-stone-900 font-mono">
                  {new Date(
                    successModalData.type === 'CLOCK_IN'
                      ? successModalData.attendance?.clockInAt
                      : successModalData.attendance?.clockOutAt || new Date()
                  ).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok' })}{' '}
                  น.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSuccessModalData(null)}
              className="w-full py-3 bg-[#2D2A26] hover:bg-[#1E1C1A] text-white font-extrabold text-xs rounded-2xl"
            >
              ตกลง (รับทราบ)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
