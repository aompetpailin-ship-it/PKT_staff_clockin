import { prisma } from '@/lib/prisma';

export type LineOaType = 'SALES_OA' | 'CLOCKIN_OA';
export type LinePushPriority = 'OPTIONAL' | 'STANDARD' | 'CRITICAL';
export type QuotaTier = 'OK' | 'WARN' | 'CRITICAL_ONLY' | 'HARD_STOP';

export const DEFAULT_FREE_QUOTA_LIMIT = 300;
export const QUOTA_WARN_THRESHOLD = 240;
export const QUOTA_CRITICAL_ONLY_THRESHOLD = 280;
export const QUOTA_HARD_STOP_THRESHOLD = 295;

const LIVE_QUOTA_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface CachedLiveQuota {
  limit: number;
  consumption: number | null;
  fetchedAt: number;
}

const liveQuotaCache = new Map<LineOaType, CachedLiveQuota>();

export interface QuotaGuardDecision {
  allowed: boolean;
  tier: QuotaTier;
  monthYear: string;
  limit: number;
  localUsed: number;
  lineApiUsed: number | null;
  effectiveUsed: number;
  projectedTotal: number;
  reason?: string;
}

export interface OaQuotaDashboardStatus {
  oaType: LineOaType;
  monthYear: string;
  limit: number;
  localUsed: number;
  lineApiUsed: number | null;
  effectiveUsed: number;
  remaining: number;
  percentUsed: number;
  tier: QuotaTier;
  tokenConfigured: boolean;
  pushCount: number;
  multicastCount: number;
  replyCount: number;
  blockedCount: number;
}

/**
 * Returns the LINE Messaging API billing month in YYYY-MM (Asia/Tokyo, UTC+9).
 * LINE resets monthly free push quota on the 1st of each month at 00:00 JST
 * (= 22:00 ICT on the last day of the preceding month).
 */
export function getLineQuotaMonthJst(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date).slice(0, 7);
}

/**
 * Resolves the Channel Access Token for the requested LINE Official Account.
 */
export function getLineChannelAccessToken(oaType: LineOaType): string | null {
  if (oaType === 'SALES_OA') {
    const token = process.env.LINE_SALES_CHANNEL_ACCESS_TOKEN?.trim();
    return token || null;
  }
  const clockinToken =
    process.env.LINE_CLOCKIN_CHANNEL_ACCESS_TOKEN?.trim() ||
    process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim();
  return clockinToken || null;
}

/**
 * Queries LINE's live monthly quota limit & consumption endpoints with a 5-minute per-OA cache.
 */
export async function fetchLiveLineQuota(
  oaType: LineOaType,
  forceRefresh = false
): Promise<{ limit: number; consumption: number | null }> {
  const now = Date.now();
  const cached = liveQuotaCache.get(oaType);
  if (!forceRefresh && cached && now - cached.fetchedAt < LIVE_QUOTA_CACHE_TTL_MS) {
    return { limit: cached.limit, consumption: cached.consumption };
  }

  const token = getLineChannelAccessToken(oaType);
  if (!token) {
    return { limit: DEFAULT_FREE_QUOTA_LIMIT, consumption: null };
  }

  let limit = DEFAULT_FREE_QUOTA_LIMIT;
  let consumption: number | null = null;

  try {
    const [quotaRes, consumptionRes] = await Promise.all([
      fetch('https://api.line.me/v2/bot/message/quota', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      }),
      fetch('https://api.line.me/v2/bot/message/quota/consumption', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      }),
    ]);

    if (quotaRes.ok) {
      const qData = (await quotaRes.json()) as { type?: string; value?: number };
      if (qData.type === 'limited' && typeof qData.value === 'number' && qData.value > 0) {
        limit = qData.value;
      }
    }

    if (consumptionRes.ok) {
      const cData = (await consumptionRes.json()) as { totalUsage?: number };
      if (typeof cData.totalUsage === 'number' && Number.isFinite(cData.totalUsage)) {
        consumption = cData.totalUsage;
      }
    }
  } catch (err) {
    console.error(`[LINE Quota Fetch Error:${oaType}]`, err);
    if (cached) {
      return { limit: cached.limit, consumption: cached.consumption };
    }
  }

  liveQuotaCache.set(oaType, { limit, consumption, fetchedAt: now });
  return { limit, consumption };
}

/**
 * Sums locally logged billable LINE messages for the JST billing month.
 */
export async function getLocalMonthlyQuotaUsed(
  oaType: LineOaType,
  monthYear: string = getLineQuotaMonthJst()
): Promise<number> {
  try {
    const agg = await prisma.lineQuotaLog.aggregate({
      where: { oaType, monthYear },
      _sum: { chargedCount: true },
    });
    return agg._sum.chargedCount ?? 0;
  } catch (err) {
    console.error(`[LINE Local Quota Query Error:${oaType}]`, err);
    return 0;
  }
}

export function resolveQuotaTier(effectiveUsed: number, limit = DEFAULT_FREE_QUOTA_LIMIT): QuotaTier {
  const ratioCap = Math.min(QUOTA_HARD_STOP_THRESHOLD, limit - 5);
  if (effectiveUsed >= ratioCap || effectiveUsed >= limit) return 'HARD_STOP';
  if (effectiveUsed >= QUOTA_CRITICAL_ONLY_THRESHOLD) return 'CRITICAL_ONLY';
  if (effectiveUsed >= QUOTA_WARN_THRESHOLD) return 'WARN';
  return 'OK';
}

/**
 * Evaluates whether an outbound Push/Multicast is permitted under the 300-message soft/hard caps.
 * Also checks idempotencyKey to prevent duplicate sends across retries.
 */
export async function checkLineQuotaGuard(params: {
  oaType: LineOaType;
  recipientCount: number;
  priority?: LinePushPriority;
  idempotencyKey?: string;
}): Promise<QuotaGuardDecision> {
  const { oaType, recipientCount, priority = 'STANDARD', idempotencyKey } = params;
  const monthYear = getLineQuotaMonthJst();

  if (idempotencyKey) {
    try {
      const existing = await prisma.lineQuotaLog.findUnique({
        where: { idempotencyKey },
        select: { httpStatus: true, chargedCount: true },
      });
      if (existing && existing.httpStatus === 200) {
        return {
          allowed: false,
          tier: 'OK',
          monthYear,
          limit: DEFAULT_FREE_QUOTA_LIMIT,
          localUsed: 0,
          lineApiUsed: null,
          effectiveUsed: 0,
          projectedTotal: 0,
          reason: 'IDEMPOTENT_ALREADY_SENT',
        };
      }
    } catch (err) {
      console.error('[LINE Idempotency Check Error]', err);
    }
  }

  const [localUsed, live] = await Promise.all([
    getLocalMonthlyQuotaUsed(oaType, monthYear),
    fetchLiveLineQuota(oaType),
  ]);

  const effectiveUsed = Math.max(localUsed, live.consumption ?? 0);
  const projectedTotal = effectiveUsed + Math.max(0, recipientCount);
  const tier = resolveQuotaTier(effectiveUsed, live.limit);

  if (tier === 'HARD_STOP' || projectedTotal > live.limit) {
    return {
      allowed: false,
      tier: 'HARD_STOP',
      monthYear,
      limit: live.limit,
      localUsed,
      lineApiUsed: live.consumption,
      effectiveUsed,
      projectedTotal,
      reason: `BLOCKED_QUOTA_CAP (used=${effectiveUsed}, projected=${projectedTotal}, limit=${live.limit})`,
    };
  }

  if (tier === 'CRITICAL_ONLY' && priority !== 'CRITICAL') {
    return {
      allowed: false,
      tier,
      monthYear,
      limit: live.limit,
      localUsed,
      lineApiUsed: live.consumption,
      effectiveUsed,
      projectedTotal,
      reason: `BLOCKED_CRITICAL_ONLY_MODE (used=${effectiveUsed}, priority=${priority})`,
    };
  }

  if (tier === 'WARN' && priority === 'OPTIONAL') {
    return {
      allowed: false,
      tier,
      monthYear,
      limit: live.limit,
      localUsed,
      lineApiUsed: live.consumption,
      effectiveUsed,
      projectedTotal,
      reason: `BLOCKED_WARN_OPTIONAL (used=${effectiveUsed}, priority=OPTIONAL)`,
    };
  }

  return {
    allowed: true,
    tier,
    monthYear,
    limit: live.limit,
    localUsed,
    lineApiUsed: live.consumption,
    effectiveUsed,
    projectedTotal,
  };
}

export interface LineQuotaLogEntry {
  oaType: LineOaType;
  monthYear?: string;
  messageType: 'PUSH' | 'MULTICAST' | 'REPLY';
  targetType: 'USER' | 'GROUP' | 'MULTICAST';
  targetId: string;
  recipientCount: number;
  chargedCount: number;
  triggerSource: string;
  retryKey?: string;
  idempotencyKey?: string;
  httpStatus?: number;
  errorText?: string;
}

/**
 * Records every outbound LINE Messaging API interaction in PostgreSQL for audit & quota tracking.
 */
export async function recordLineQuotaLog(entry: LineQuotaLogEntry): Promise<void> {
  try {
    await prisma.lineQuotaLog.create({
      data: {
        oaType: entry.oaType,
        monthYear: entry.monthYear || getLineQuotaMonthJst(),
        messageType: entry.messageType,
        targetType: entry.targetType,
        targetId: entry.targetId,
        recipientCount: entry.recipientCount,
        chargedCount: entry.chargedCount,
        triggerSource: entry.triggerSource,
        retryKey: entry.retryKey ?? null,
        idempotencyKey: entry.idempotencyKey ?? null,
        httpStatus: entry.httpStatus ?? null,
        errorText: entry.errorText ? entry.errorText.slice(0, 500) : null,
      },
    });

    // Optimistically bump cached consumption so burst calls see updated count immediately
    if (entry.chargedCount > 0) {
      const cached = liveQuotaCache.get(entry.oaType);
      if (cached && cached.consumption !== null) {
        cached.consumption += entry.chargedCount;
      }
    }
  } catch (err: unknown) {
    // Ignore unique constraint collision on idempotencyKey
    const code = (err as { code?: string })?.code;
    if (code !== 'P2002') {
      console.error('[recordLineQuotaLog Error]', err);
    }
  }
}

async function buildOaDashboardStatus(
  oaType: LineOaType,
  monthYear: string,
  forceRefresh: boolean
): Promise<OaQuotaDashboardStatus> {
  const tokenConfigured = Boolean(getLineChannelAccessToken(oaType));
  const [live, logs] = await Promise.all([
    fetchLiveLineQuota(oaType, forceRefresh),
    prisma.lineQuotaLog.findMany({
      where: { oaType, monthYear },
      select: {
        messageType: true,
        chargedCount: true,
        httpStatus: true,
        errorText: true,
      },
    }),
  ]);

  let localUsed = 0;
  let pushCount = 0;
  let multicastCount = 0;
  let replyCount = 0;
  let blockedCount = 0;

  for (const row of logs) {
    localUsed += row.chargedCount;
    if (row.errorText?.startsWith('BLOCKED_')) {
      blockedCount++;
    } else if (row.messageType === 'PUSH') {
      pushCount++;
    } else if (row.messageType === 'MULTICAST') {
      multicastCount++;
    } else if (row.messageType === 'REPLY') {
      replyCount++;
    }
  }

  const effectiveUsed = Math.max(localUsed, live.consumption ?? 0);
  const remaining = Math.max(0, live.limit - effectiveUsed);
  const percentUsed = live.limit > 0 ? Math.round((effectiveUsed / live.limit) * 1000) / 10 : 0;
  const tier = resolveQuotaTier(effectiveUsed, live.limit);

  return {
    oaType,
    monthYear,
    limit: live.limit,
    localUsed,
    lineApiUsed: live.consumption,
    effectiveUsed,
    remaining,
    percentUsed,
    tier,
    tokenConfigured,
    pushCount,
    multicastCount,
    replyCount,
    blockedCount,
  };
}

/**
 * Returns live + local quota telemetry for both SALES_OA and CLOCKIN_OA.
 */
export async function getLineQuotaDashboardStatus(forceRefresh = false): Promise<{
  monthYear: string;
  salesOa: OaQuotaDashboardStatus;
  clockinOa: OaQuotaDashboardStatus;
  checkedAt: string;
}> {
  const monthYear = getLineQuotaMonthJst();
  const [salesOa, clockinOa] = await Promise.all([
    buildOaDashboardStatus('SALES_OA', monthYear, forceRefresh),
    buildOaDashboardStatus('CLOCKIN_OA', monthYear, forceRefresh),
  ]);

  return {
    monthYear,
    salesOa,
    clockinOa,
    checkedAt: new Date().toISOString(),
  };
}
