'use client';

import React, { useCallback, useEffect, useState } from 'react';

interface OaQuotaStatus {
  oaType: 'SALES_OA' | 'CLOCKIN_OA';
  monthYear: string;
  limit: number;
  localUsed: number;
  lineApiUsed: number | null;
  effectiveUsed: number;
  remaining: number;
  percentUsed: number;
  tier: 'OK' | 'WARN' | 'CRITICAL_ONLY' | 'HARD_STOP';
  tokenConfigured: boolean;
  pushCount: number;
  multicastCount: number;
  replyCount: number;
  blockedCount: number;
}

interface QuotaApiResponse {
  success: boolean;
  monthYear: string;
  salesOa: OaQuotaStatus;
  clockinOa: OaQuotaStatus;
  checkedAt: string;
}

const TIER_STYLES: Record<
  OaQuotaStatus['tier'],
  { label: string; badge: string; bar: string }
> = {
  OK: {
    label: 'ปกติ (OK)',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    bar: 'bg-emerald-500',
  },
  WARN: {
    label: 'เตือน >=80% (WARN)',
    badge: 'bg-amber-100 text-amber-900 border-amber-200',
    bar: 'bg-amber-500',
  },
  CRITICAL_ONLY: {
    label: 'ใกล้เต็ม >=93% (CRITICAL ONLY)',
    badge: 'bg-orange-100 text-orange-900 border-orange-300',
    bar: 'bg-orange-600',
  },
  HARD_STOP: {
    label: 'เต็มโควต้า (HARD STOP)',
    badge: 'bg-red-100 text-red-900 border-red-300',
    bar: 'bg-red-600',
  },
};

function OaQuotaCard({ title, subtitle, oa }: { title: string; subtitle: string; oa: OaQuotaStatus }) {
  const style = TIER_STYLES[oa.tier] || TIER_STYLES.OK;
  const barWidth = Math.min(100, Math.max(0, oa.percentUsed));

  return (
    <div className="bg-[#FCFAF7] border border-[#EBE4D8] rounded-2xl p-4 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h4 className="font-extrabold text-sm text-stone-900">{title}</h4>
          <p className="text-[11px] text-stone-500 font-semibold">{subtitle}</p>
        </div>
        <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-full border ${style.badge}`}>
          {style.label}
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between">
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-black text-stone-900">{oa.effectiveUsed}</span>
            <span className="text-xs font-bold text-stone-500">/ {oa.limit} ข้อความ</span>
          </div>
          <span className="text-xs font-extrabold text-stone-700">
            เหลือ {oa.remaining} ({oa.percentUsed.toFixed(1)}%)
          </span>
        </div>

        <div className="w-full h-3 bg-[#EFE8E2] rounded-full overflow-hidden relative">
          <div
            className={`h-full rounded-full transition-all duration-500 ${style.bar}`}
            style={{ width: `${barWidth}%` }}
          />
        </div>
        <div className="flex justify-between text-[10px] text-stone-400 font-semibold">
          <span>0</span>
          <span>240 (Warn)</span>
          <span>280 (Critical)</span>
          <span>{oa.limit}</span>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-2 text-center text-[10px]">
        <div className="bg-white border border-[#EBE4D8] rounded-xl p-1.5">
          <div className="text-stone-400 font-bold">Push</div>
          <div className="font-black text-stone-800 text-xs">{oa.pushCount}</div>
        </div>
        <div className="bg-white border border-[#EBE4D8] rounded-xl p-1.5">
          <div className="text-stone-400 font-bold">Multicast</div>
          <div className="font-black text-stone-800 text-xs">{oa.multicastCount}</div>
        </div>
        <div className="bg-white border border-[#EBE4D8] rounded-xl p-1.5">
          <div className="text-emerald-600 font-bold">Reply (ฟรี)</div>
          <div className="font-black text-emerald-700 text-xs">{oa.replyCount}</div>
        </div>
        <div className="bg-white border border-[#EBE4D8] rounded-xl p-1.5">
          <div className="text-red-500 font-bold">Blocked</div>
          <div className="font-black text-red-700 text-xs">{oa.blockedCount}</div>
        </div>
      </div>

      <div className="flex items-center justify-between text-[10px] text-stone-500 pt-1 border-t border-[#EBE4D8]">
        <span>
          Local Log: <strong>{oa.localUsed}</strong> | LINE API:{' '}
          <strong>{oa.lineApiUsed !== null ? oa.lineApiUsed : 'N/A'}</strong>
        </span>
        <span>
          {oa.tokenConfigured ? '🟢 Token พร้อมใช้งาน' : '⚪ ยังไม่ตั้งค่า Token'}
        </span>
      </div>
    </div>
  );
}

export default function LineQuotaWidget() {
  const [data, setData] = useState<QuotaApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadQuota = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/line/quota${forceRefresh ? '?refresh=1' : ''}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setData(json as QuotaApiResponse);
      } else {
        setError(json.error || 'ไม่สามารถโหลดโควต้า LINE ได้');
      }
    } catch {
      setError('ไม่สามารถเชื่อมต่อ API โควต้า LINE ได้');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadQuota(false);
  }, [loadQuota]);

  return (
    <div className="bg-white border border-[#EBE4D8] rounded-3xl p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-extrabold text-sm md:text-base text-stone-900 flex items-center gap-2">
            <span>📡 LINE Free Plan Quota Monitor (300 ข้อความ/เดือน/OA)</span>
          </h3>
          <p className="text-xs text-stone-500">
            รอบบิล LINE (JST): <strong>{data?.monthYear || '-'}</strong> • ตัดรอบวันที่ 1 เวลา 00:00 JST (22:00 น. ไทยสิ้นเดือน)
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadQuota(true)}
          disabled={refreshing}
          className="px-3.5 py-2 rounded-2xl bg-[#2D2A26] hover:bg-[#1E1C1A] text-white text-xs font-bold transition disabled:opacity-50 cursor-pointer"
        >
          {refreshing ? 'กำลังอัปเดต...' : '🔄 รีเฟรชจาก LINE API'}
        </button>
      </div>

      {loading ? (
        <div className="py-6 text-center text-xs font-bold text-stone-400">
          กำลังโหลดสถานะโควต้า LINE...
        </div>
      ) : error ? (
        <div className="p-3 bg-red-50 border border-red-200 rounded-2xl text-xs font-bold text-red-700">
          ⚠️ {error}
        </div>
      ) : data ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <OaQuotaCard
            title="💰 Sales OA (บอทรายงานยอดขาย)"
            subtitle="Daily 2 Cards, 10d/20d/Monthly, MoM, New High"
            oa={data.salesOa}
          />
          <OaQuotaCard
            title="⏰ Clock-in OA (แจ้งเตือนกะเช้า / ขาดงาน)"
            subtitle="Batched Morning Digest + Real-time Absent (>30m)"
            oa={data.clockinOa}
          />
        </div>
      ) : null}
    </div>
  );
}
