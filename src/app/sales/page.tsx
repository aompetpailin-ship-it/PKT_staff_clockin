'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Loader2,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';

interface BranchSalesEntry {
  branchId: string;
  code: string;
  slug: string;
  name: string;
  nameTh: string;
  reportGroup: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  salesChannels: string[];
  exists: boolean;
  totalSales: number;
  staffCountOverride: number | null;
  channels: Record<string, number>;
  isLocked: boolean;
}

interface SubmitResponse {
  success: boolean;
  message: string;
  dateStr: string;
  displayDate: string;
  grandTotal: number;
  isUpdate: boolean;
  bonusSkippedDueToLock: boolean;
  newHighs: Array<{
    branchName: string;
    newTotal: number;
    prevMax: number;
    diff: number;
    pct: string;
  }>;
  lineDelivery: {
    adminResult: { ok: boolean; skipped?: boolean; blocked?: boolean; chargedCount: number; reason?: string } | null;
    groupResult: { ok: boolean; skipped?: boolean; blocked?: boolean; chargedCount: number; reason?: string } | null;
    includedPeriodicReport: string | null;
    newHighCount: number;
  };
  results: Array<{
    branchId: string;
    branchSlug: string;
    branchNameTh: string;
    totalSales: number;
    bonusSkippedDueToLock: boolean;
    bonusResult: {
      isQualified: boolean;
      bonusPerPerson: number;
      totalBonusPool: number;
      reason: string;
    } | null;
    payoutsCount: number;
    fullTimeStaffCount: number;
  }>;
}

const CHANNEL_META: Record<string, { label: string; icon: string; sub: string }> = {
  storefront: { label: 'หน้าร้าน', icon: '🏪', sub: 'ยอดขายหน้าร้าน' },
  lineman: { label: 'Lineman', icon: '🛵', sub: 'เดลิเวอรี' },
  grab: { label: 'Grab', icon: '🚗', sub: 'เดลิเวอรี' },
  shopee: { label: 'Shopee', icon: '🛒', sub: 'ShopeeFood' },
  dotdash: { label: 'Dotdash', icon: '⚡️', sub: 'เดลิเวอรี' },
};

const BRANCH_ICON: Record<string, string> = {
  ladprao: '🟠',
  thepharak: '🟢',
  muangthong: '🔵',
  pinklao: '🟣',
};

function getBangkokDateOffset(offsetDays: number): string {
  const now = new Date();
  const bkkNow = new Date(now.getTime() + offsetDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(bkkNow);
}

function getBangkokHour(): number {
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    hour12: false,
  }).format(new Date());
  const h = parseInt(hourStr, 10);
  return h === 24 ? 0 : h;
}

function formatBaht(val: number): string {
  return Number(val || 0).toLocaleString('th-TH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function SalesEntryContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [authChecked, setAuthChecked] = useState(false);
  const [userName, setUserName] = useState<string>('');

  const [dateStr, setDateStr] = useState<string>('');
  const [autoDateHint, setAutoDateHint] = useState<string>('');
  const [branches, setBranches] = useState<BranchSalesEntry[]>([]);
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const [activeTabIdx, setActiveTabIdx] = useState<number>(0);

  const [hasExistingData, setHasExistingData] = useState<boolean>(false);
  const [isMonthLocked, setIsMonthLocked] = useState<boolean>(false);
  const [sendToGroup, setSendToGroup] = useState<boolean>(true);
  const [sendToAdmin, setSendToAdmin] = useState<boolean>(false);

  const [loadingData, setLoadingData] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [reviewOpen, setReviewOpen] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitResult, setSubmitResult] = useState<SubmitResponse | null>(null);

  const todayBkk = useMemo(() => getBangkokDateOffset(0), []);
  const yesterdayBkk = useMemo(() => getBangkokDateOffset(-1), []);

  // 1. Verify Admin session
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (!res.ok) {
          router.replace('/login?next=/sales');
          return;
        }
        const data = await res.json();
        if (!data?.user) {
          router.replace('/login?next=/sales');
          return;
        }
        if (data.user.role !== 'ADMIN') {
          router.replace('/pnl');
          return;
        }
        if (active) {
          setUserName(data.user.displayName || data.user.username);
          setAuthChecked(true);
        }
      } catch {
        router.replace('/login?next=/sales');
      }
    })();
    return () => {
      active = false;
    };
  }, [router]);

  // 2. Initialize date (URL ?date= OR 00:00–14:59 ICT -> Yesterday for 02:00 AM store close)
  useEffect(() => {
    const queryDate = searchParams.get('date');
    if (queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate)) {
      setDateStr(queryDate);
      setAutoDateHint('กำลังแก้ไขยอดขายตามวันที่ที่เลือกจากระบบ P&L');
      return;
    }

    const bkkHour = getBangkokHour();
    if (bkkHour < 15) {
      setDateStr(getBangkokDateOffset(-1));
      setAutoDateHint('🌙 รอบปิดดึก (ก่อน 15:00 น.): เลือกเมื่อวานให้อัตโนมัติ');
    } else {
      setDateStr(getBangkokDateOffset(0));
      setAutoDateHint('☀️ รอบเย็น: เลือกวันนี้ให้อัตโนมัติ');
    }
  }, [searchParams]);

  // 3. Load branches & existing sales whenever dateStr changes
  const fetchSalesForDate = useCallback(
    async (targetDate: string) => {
      if (!targetDate) return;
      setLoadingData(true);
      setErrorMsg(null);
      setSubmitResult(null);

      try {
        const res = await fetch(
          `/api/sales/submit-batch?dateStr=${encodeURIComponent(targetDate)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'โหลดข้อมูลไม่สำเร็จ');
        }

        const loadedBranches: BranchSalesEntry[] = data.branches || [];
        setBranches(loadedBranches);
        setHasExistingData(Boolean(data.hasExistingData));
        setIsMonthLocked(Boolean(data.isMonthLocked));

        // Quota-saving default: ON for brand-new day, auto-OFF when editing an existing day!
        setSendToGroup(!data.hasExistingData);
        setSendToAdmin(false);

        const nextVals: Record<string, Record<string, string>> = {};
        for (const b of loadedBranches) {
          nextVals[b.branchId] = {};
          for (const ch of b.salesChannels) {
            const v = b.channels?.[ch] ?? 0;
            nextVals[b.branchId][ch] = v > 0 ? String(v) : '';
          }
        }
        setValues(nextVals);

        // If URL has ?branch=<slug|id>, focus that branch tab
        const queryBranch = searchParams.get('branch');
        if (queryBranch) {
          const idx = loadedBranches.findIndex(
            (b) =>
              b.slug.toLowerCase() === queryBranch.toLowerCase() ||
              b.branchId === queryBranch ||
              b.code.toLowerCase() === queryBranch.toLowerCase()
          );
          if (idx >= 0) setActiveTabIdx(idx);
        }
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการโหลดข้อมูล');
      } finally {
        setLoadingData(false);
      }
    },
    [searchParams]
  );

  useEffect(() => {
    if (authChecked && dateStr) {
      fetchSalesForDate(dateStr);
    }
  }, [authChecked, dateStr, fetchSalesForDate]);

  const parseInputNum = (raw: string | undefined): number => {
    if (!raw) return 0;
    const cleaned = raw.replace(/,/g, '').trim();
    if (!cleaned) return 0;
    const n = parseFloat(cleaned);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  };

  const branchSubtotals = useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of branches) {
      let sum = 0;
      const bVals = values[b.branchId] || {};
      for (const ch of b.salesChannels) {
        sum += parseInputNum(bVals[ch]);
      }
      map[b.branchId] = Math.round(sum * 100) / 100;
    }
    return map;
  }, [branches, values]);

  const grandTotal = useMemo(() => {
    return (
      Math.round(
        Object.values(branchSubtotals).reduce((acc, v) => acc + v, 0) * 100
      ) / 100
    );
  }, [branchSubtotals]);

  const handleChannelInput = (branchId: string, channel: string, raw: string) => {
    setValues((prev) => ({
      ...prev,
      [branchId]: {
        ...(prev[branchId] || {}),
        [channel]: raw,
      },
    }));
  };

  const handleQuickDate = (offset: number) => {
    const target = getBangkokDateOffset(offset);
    setDateStr(target);
    setAutoDateHint(offset === -1 ? 'กำลังลงยอดของเมื่อวาน' : 'กำลังลงยอดของวันนี้');
  };

  const handleSubmit = async () => {
    if (!dateStr || branches.length === 0) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const payload = {
        dateStr,
        sendToGroup,
        sendToAdmin,
        branches: branches.map((b) => {
          const bVals = values[b.branchId] || {};
          const channels: Record<string, number> = {};
          for (const ch of b.salesChannels) {
            channels[ch] = parseInputNum(bVals[ch]);
          }
          return {
            branchId: b.branchId,
            channels,
          };
        }),
      };

      const res = await fetch('/api/sales/submit-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'บันทึกยอดขายไม่สำเร็จ');
      }

      setSubmitResult(data);
      setHasExistingData(true);
      setSendToGroup(false); // Prevent accidental double-push on subsequent edits
      setReviewOpen(false);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึก');
    } finally {
      setSubmitting(false);
    }
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="flex items-center gap-3 text-slate-600 font-semibold">
          <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
          กำลังตรวจสอบสิทธิ์ผู้ใช้งาน...
        </div>
      </div>
    );
  }

  const activeBranch = branches[activeTabIdx] || null;

  return (
    <div className="min-h-screen bg-slate-100 py-4 px-3 sm:px-4 flex flex-col items-center">
      {/* Top Quick Navigation */}
      <div className="w-full max-w-lg mb-3 flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 shadow-sm"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
            Admin HR
          </Link>
          <Link
            href="/pnl"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 shadow-sm"
          >
            <BarChart3 className="w-3.5 h-3.5 text-emerald-600" />
            P&amp;L
          </Link>
        </div>
        <span className="text-slate-500 font-medium truncate">
          👤 {userName}
        </span>
      </div>

      {/* Main Mobile App Card */}
      <div className="w-full max-w-lg bg-white rounded-3xl shadow-xl border border-slate-200 overflow-hidden flex flex-col">
        {/* Header */}
        <div className="bg-gradient-to-br from-amber-500 via-orange-600 to-red-600 text-white p-5">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-extrabold flex items-center gap-2">
                <span>🍗</span> ผมขอทอด
              </h1>
              <p className="text-xs text-amber-100 font-medium mt-0.5">
                บันทึกยอดขายประจำวัน (เชื่อม Bonus + P&amp;L + LINE อัตโนมัติ)
              </p>
            </div>
            <span className="bg-black/25 border border-white/20 px-3 py-1 rounded-full text-xs font-bold">
              {branches.length || 4} สาขา
            </span>
          </div>

          {/* Date Selector Row */}
          <div className="mt-4 bg-black/20 border border-white/15 rounded-2xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="salesDateInput"
                className="text-xs text-amber-100 font-semibold flex items-center gap-1.5"
              >
                <Calendar className="w-4 h-4" />
                วันที่บันทึก:
              </label>
              <input
                id="salesDateInput"
                type="date"
                value={dateStr}
                onChange={(e) => {
                  setDateStr(e.target.value);
                  setAutoDateHint('เลือกวันที่ด้วยตนเอง');
                }}
                className="bg-white/20 border border-white/40 text-white font-bold text-sm rounded-xl px-3 py-1.5 outline-none focus:bg-white/30"
              />
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-amber-100/90 flex-1 truncate">
                {autoDateHint}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleQuickDate(-1)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                    dateStr === yesterdayBkk
                      ? 'bg-white text-orange-700 border-white'
                      : 'bg-white/15 text-white border-white/35 hover:bg-white/25'
                  }`}
                >
                  🌙 เมื่อวาน
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDate(0)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition ${
                    dateStr === todayBkk
                      ? 'bg-white text-orange-700 border-white'
                      : 'bg-white/15 text-white border-white/35 hover:bg-white/25'
                  }`}
                >
                  ☀️ วันนี้
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Status Banners */}
        {isMonthLocked && (
          <div className="mx-4 mt-4 p-3 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2.5">
            <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">เดือนนี้ปิดงวดเงินเดือนแล้ว (Payroll Locked)</p>
              <p className="text-amber-800 mt-0.5">
                คุณยังสามารถแก้ไขยอดขายเพื่ออัปเดต P&amp;L ได้ตามปกติ แต่ระบบจะไม่คำนวณโบนัสย้อนหลังทับงวดที่จ่ายไปแล้วค่ะ
              </p>
            </div>
          </div>
        )}

        {hasExistingData && !submitResult && (
          <div className="mx-4 mt-3 p-3 rounded-2xl bg-sky-50 border border-sky-200 text-sky-900 text-xs flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">พบยอดขายเดิมของวันที่นี้ (โหลดค่าเดิมมาให้แล้ว)</p>
              <p className="text-sky-700 mt-0.5">
                ระบบปิดสวิตช์ &ldquo;ส่งเข้ากลุ่ม LINE&rdquo; อัตโนมัติเพื่อประหยัดโควต้า (เปิดได้หากต้องการส่งซ้ำ)
              </p>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mx-4 mt-3 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
            ⚠️ {errorMsg}
          </div>
        )}

        {/* Branch Tabs */}
        <div className="grid grid-cols-4 gap-1.5 p-3 bg-slate-50 border-y border-slate-200 mt-3">
          {branches.map((b, idx) => {
            const isActive = idx === activeTabIdx;
            const sub = branchSubtotals[b.branchId] || 0;
            return (
              <button
                key={b.branchId}
                type="button"
                onClick={() => setActiveTabIdx(idx)}
                className={`flex flex-col items-center py-2 px-1 rounded-xl border text-xs font-bold transition ${
                  isActive
                    ? 'bg-amber-500 text-white border-amber-600 shadow-md shadow-amber-500/25'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span className="truncate max-w-full">📍 {b.nameTh}</span>
                <span
                  className={`text-[10px] mt-0.5 font-semibold ${
                    isActive ? 'text-amber-50' : 'text-slate-500'
                  }`}
                >
                  ฿{formatBaht(sub)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active Branch Channel Inputs */}
        <div className="p-4 flex-1">
          {loadingData ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 text-sm">
              <Loader2 className="w-6 h-6 animate-spin text-amber-500" />
              กำลังโหลดข้อมูลยอดขาย...
            </div>
          ) : activeBranch ? (
            <>
              <div className="flex items-center justify-between p-3.5 rounded-2xl bg-amber-50 border border-amber-200 mb-4">
                <div>
                  <h2 className="text-base font-extrabold text-amber-900 flex items-center gap-1.5">
                    <span>{BRANCH_ICON[activeBranch.slug] || '🍗'}</span>
                    สาขา {activeBranch.nameTh}
                  </h2>
                  <p className="text-[11px] text-amber-700 mt-0.5">
                    {activeBranch.salesChannels.length} ช่องทาง (
                    {activeBranch.salesChannels
                      .map((c) => CHANNEL_META[c]?.label || c)
                      .join(', ')}
                    )
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-amber-700 block font-semibold">
                    รวมสาขานี้
                  </span>
                  <span className="text-lg font-black text-amber-600">
                    ฿{formatBaht(branchSubtotals[activeBranch.branchId] || 0)}
                  </span>
                </div>
              </div>

              <div className="space-y-2.5">
                {activeBranch.salesChannels.map((ch) => {
                  const meta = CHANNEL_META[ch] || { label: ch, icon: '💰', sub: 'ยอดขาย' };
                  const val = values[activeBranch.branchId]?.[ch] ?? '';
                  return (
                    <div
                      key={ch}
                      className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 focus-within:border-amber-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-amber-500/15 transition"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="text-xl">{meta.icon}</span>
                        <div>
                          <div className="text-sm font-bold text-slate-800">{meta.label}</div>
                          <div className="text-[10px] text-slate-400">{meta.sub}</div>
                        </div>
                      </div>
                      <div className="relative w-36">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                          ฿
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="any"
                          min="0"
                          placeholder="0.00"
                          value={val}
                          onChange={(e) =>
                            handleChannelInput(activeBranch.branchId, ch, e.target.value)
                          }
                          className="w-full pl-7 pr-3 py-2 text-right font-extrabold text-slate-900 bg-white border border-slate-300 rounded-xl outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Prev / Next Branch Buttons */}
              <div className="flex items-center justify-between mt-4 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  disabled={activeTabIdx === 0}
                  onClick={() => setActiveTabIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-200"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  สาขาก่อนหน้า
                </button>
                {activeTabIdx < branches.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setActiveTabIdx((i) => Math.min(branches.length - 1, i + 1))}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-500 text-white shadow-sm hover:bg-amber-600"
                  >
                    สาขาถัดไป
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setReviewOpen(true)}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white shadow-sm hover:bg-emerald-700"
                  >
                    <ClipboardCheck className="w-3.5 h-3.5" />
                    ตรวจทานสรุป
                  </button>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* LINE Quota-Aware Push Toggles & Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 space-y-3">
          {/* LINE Toggles */}
          <div className="bg-white rounded-2xl border border-slate-200 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
              การส่งรายงานเข้า LINE (ประหยัดโควต้า 300 ข้อความ/เดือน)
            </div>
            <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
              <div>
                <span className="font-semibold text-slate-800">
                  ส่งรายงานเข้ากลุ่ม LINE (เมืองทอง &amp; ปิ่นเกล้า)
                </span>
                <span className="block text-[10px] text-slate-500">
                  รวมรายวัน + รอบ 10/20/สิ้นเดือน + New High ใน 1 Push (~6 ข้อความ)
                </span>
              </div>
              <input
                type="checkbox"
                checked={sendToGroup}
                onChange={(e) => setSendToGroup(e.target.checked)}
                className="w-4 h-4 accent-emerald-600 rounded"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer text-xs pt-1 border-t border-slate-100">
              <div>
                <span className="font-semibold text-slate-800">
                  ส่งสรุปเข้าแชทส่วนตัว Admin ด้วย
                </span>
                <span className="block text-[10px] text-slate-500">
                  ปิดไว้เป็นค่าเริ่มต้นเพราะดูสรุปบนหน้านี้ได้เลย (+1 ข้อความ)
                </span>
              </div>
              <input
                type="checkbox"
                checked={sendToAdmin}
                onChange={(e) => setSendToAdmin(e.target.checked)}
                className="w-4 h-4 accent-emerald-600 rounded"
              />
            </label>
          </div>

          {/* Grand Total Bar */}
          <div className="flex items-center justify-between bg-white px-4 py-3 rounded-2xl border border-slate-200">
            <span className="text-xs font-bold text-slate-600">
              💰 ยอดรวมทั้ง {branches.length || 4} สาขา:
            </span>
            <span className="text-xl font-black text-emerald-600">
              ฿{formatBaht(grandTotal)}
            </span>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              disabled={loadingData || branches.length === 0}
              className="py-3 px-4 rounded-2xl text-xs font-extrabold bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 disabled:opacity-50"
            >
              🔍 ตรวจทาน 4 สาขา
            </button>
            <button
              type="button"
              onClick={() => setReviewOpen(true)}
              disabled={loadingData || branches.length === 0}
              className="py-3 px-4 rounded-2xl text-xs font-extrabold bg-gradient-to-r from-emerald-500 to-emerald-600 text-white shadow-md shadow-emerald-600/25 hover:from-emerald-600 hover:to-emerald-700 disabled:opacity-50"
            >
              ✅ บันทึกยอดขาย
            </button>
          </div>
        </div>
      </div>

      {/* Post-Submit Result Card */}
      {submitResult && (
        <div className="w-full max-w-lg mt-4 bg-white rounded-3xl shadow-lg border border-emerald-200 p-5 space-y-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-extrabold text-emerald-900">
                {submitResult.message}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                📅 วันที่ {submitResult.displayDate} | 💰 ยอดรวม 4 สาขา:{' '}
                <strong className="text-emerald-700">
                  ฿{formatBaht(submitResult.grandTotal)}
                </strong>
              </p>
            </div>
          </div>

          {submitResult.newHighs && submitResult.newHighs.length > 0 && (
            <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 space-y-1">
              <div className="text-xs font-extrabold text-amber-800 flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-600" />
                NEW HIGH RECORD! ทุบสถิติยอดขายสูงสุดตลอดกาล
              </div>
              {submitResult.newHighs.map((nh) => (
                <div key={nh.branchName} className="text-xs text-amber-900 flex justify-between">
                  <span>🍗 สาขา{nh.branchName}</span>
                  <span className="font-bold">
                    ฿{formatBaht(nh.newTotal)} (+{nh.pct}%)
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Bonus Summary per branch */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
              สรุปโบนัสประจำวันรายสาขา
            </div>
            {submitResult.results.map((r) => (
              <div
                key={r.branchId}
                className="flex items-center justify-between text-xs bg-slate-50 rounded-xl px-3 py-2 border border-slate-100"
              >
                <span className="font-bold text-slate-700">
                  {r.branchNameTh} (฿{formatBaht(r.totalSales)})
                </span>
                {r.bonusSkippedDueToLock ? (
                  <span className="text-amber-700 font-semibold">🔒 งวดปิดแล้ว</span>
                ) : r.bonusResult?.isQualified ? (
                  <span className="text-emerald-700 font-bold">
                    +{formatBaht(r.bonusResult.bonusPerPerson)}฿/คน ({r.payoutsCount} คน)
                  </span>
                ) : (
                  <span className="text-slate-400">ยังไม่ถึงเกณฑ์ ({r.fullTimeStaffCount} คน)</span>
                )}
              </div>
            ))}
          </div>

          {/* LINE Delivery Status */}
          <div className="text-[11px] text-slate-600 pt-2 border-t border-slate-100 flex flex-wrap gap-2">
            <span>
              📣 กลุ่ม LINE:{' '}
              {submitResult.lineDelivery.groupResult
                ? submitResult.lineDelivery.groupResult.ok
                  ? `ส่งแล้ว (${submitResult.lineDelivery.groupResult.chargedCount} โควต้า)`
                  : submitResult.lineDelivery.groupResult.blocked
                  ? 'ถูกจำกัดโดยโควต้า 300/เดือน'
                  : 'ไม่ได้ส่ง'
                : 'ปิดไว้ (0 โควต้า)'}
            </span>
            {submitResult.lineDelivery.includedPeriodicReport && (
              <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold">
                + รวมรายงานรอบ ({submitResult.lineDelivery.includedPeriodicReport}) ใน Push เดียว
              </span>
            )}
          </div>
        </div>
      )}

      {/* Review Confirmation Modal */}
      {reviewOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="font-extrabold text-sm text-slate-800">
                📋 ตรวจทานยอดขายก่อนบันทึก
              </span>
              <button
                type="button"
                onClick={() => setReviewOpen(false)}
                className="p-1 rounded-lg hover:bg-slate-200 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs">
                <span className="text-amber-900 font-semibold">📅 ยอดขายประจำวันที่:</span>
                <span className="font-extrabold text-amber-950">{dateStr}</span>
              </div>

              {branches.map((b) => {
                const sub = branchSubtotals[b.branchId] || 0;
                const bVals = values[b.branchId] || {};
                return (
                  <div
                    key={b.branchId}
                    className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-xs"
                  >
                    <div className="flex items-center justify-between font-extrabold border-b border-slate-200 pb-1.5 mb-1.5">
                      <span>
                        {BRANCH_ICON[b.slug] || '🍗'} สาขา {b.nameTh}
                      </span>
                      <span className="text-amber-600">฿{formatBaht(sub)}</span>
                    </div>
                    {b.salesChannels.map((ch) => {
                      const amt = parseInputNum(bVals[ch]);
                      return (
                        <div
                          key={ch}
                          className="flex justify-between py-0.5 text-slate-600"
                        >
                          <span>• {CHANNEL_META[ch]?.label || ch}:</span>
                          <span className="font-bold text-slate-800">
                            {amt > 0 ? `${formatBaht(amt)} บาท` : '-'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              <div className="flex items-center justify-between px-3.5 py-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-extrabold">
                <span className="text-emerald-900">รวมทั้ง {branches.length} สาขา:</span>
                <span className="text-lg text-emerald-700">฿{formatBaht(grandTotal)}</span>
              </div>

              <div className="text-[11px] text-slate-600 bg-slate-50 rounded-xl p-2.5 border border-slate-200">
                📣 ส่งเข้ากลุ่ม LINE:{' '}
                <strong>{sendToGroup ? 'เปิด (ส่ง 1 Push รวม)' : 'ปิด (0 โควต้า)'}</strong> |
                ส่งแชท Admin: <strong>{sendToAdmin ? 'เปิด' : 'ปิด'}</strong>
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setReviewOpen(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
              >
                กลับไปแก้ไข
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSubmit}
                className="flex-1 py-2.5 rounded-xl text-xs font-extrabold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    กำลังบันทึก...
                  </>
                ) : (
                  'ยืนยันและบันทึกยอด'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SalesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
          <Loader2 className="w-6 h-6 animate-spin text-amber-600" />
        </div>
      }
    >
      <SalesEntryContent />
    </Suspense>
  );
}
