import crypto from 'crypto';
import {
  checkLineQuotaGuard,
  getLineChannelAccessToken,
  getLineQuotaMonthJst,
  LineOaType,
  LinePushPriority,
  recordLineQuotaLog,
} from '@/lib/line/quotaGuard';

export type LineMessageObject = Record<string, unknown>;

export interface LinePushOptions {
  triggerSource: string;
  priority?: LinePushPriority;
  idempotencyKey?: string;
  recipientCountOverride?: number;
}

export interface LineSendResult {
  ok: boolean;
  skipped?: boolean;
  blocked?: boolean;
  httpStatus?: number;
  chargedCount: number;
  retryKey?: string;
  reason?: string;
  error?: string;
}

const GROUP_COUNT_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const groupMemberCountCache = new Map<string, { count: number; fetchedAt: number }>();

const DEFAULT_REPORT_GROUP_MEMBERS = Number(process.env.LINE_REPORT_GROUP_MEMBER_COUNT || 6) || 6;

/**
 * Queries LINE's group member count API (excluding the bot itself) with a 15-min cache.
 * Falls back to configured LINE_REPORT_GROUP_MEMBER_COUNT (default: 6).
 */
export async function getGroupMemberCount(
  oaType: LineOaType,
  groupId: string,
  forceRefresh = false
): Promise<number> {
  const cacheKey = `${oaType}:${groupId}`;
  const now = Date.now();
  const cached = groupMemberCountCache.get(cacheKey);
  if (!forceRefresh && cached && now - cached.fetchedAt < GROUP_COUNT_CACHE_TTL_MS) {
    return cached.count;
  }

  const token = getLineChannelAccessToken(oaType);
  if (!token || !groupId) {
    return DEFAULT_REPORT_GROUP_MEMBERS;
  }

  try {
    const endpoint = groupId.startsWith('R')
      ? `https://api.line.me/v2/bot/room/${encodeURIComponent(groupId)}/members/count`
      : `https://api.line.me/v2/bot/group/${encodeURIComponent(groupId)}/members/count`;

    const res = await fetch(endpoint, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });

    if (res.ok) {
      const data = (await res.json()) as { count?: number };
      if (typeof data.count === 'number' && data.count > 0) {
        groupMemberCountCache.set(cacheKey, { count: data.count, fetchedAt: now });
        return data.count;
      }
    }
  } catch (err) {
    console.error(`[LINE Group Count Error:${oaType}]`, err);
  }

  return cached?.count ?? DEFAULT_REPORT_GROUP_MEMBERS;
}

/**
 * Replies to a LINE webhook event using Reply API (0 push quota — 100% FREE).
 * Strictly NO silent fallback to Push API on failure (prevents accidental quota leaks).
 */
export async function replyLineMessages(
  oaType: LineOaType,
  replyToken: string,
  messages: LineMessageObject[],
  triggerSource = 'webhook_reply'
): Promise<LineSendResult> {
  if (!replyToken || !messages || messages.length === 0) {
    return { ok: false, skipped: true, chargedCount: 0, reason: 'EMPTY_REPLY' };
  }

  const token = getLineChannelAccessToken(oaType);
  if (!token) {
    return { ok: false, skipped: true, chargedCount: 0, reason: 'NO_CHANNEL_TOKEN' };
  }

  const batch = messages.slice(0, 5);

  try {
    const res = await fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        replyToken,
        messages: batch,
      }),
    });

    const errText = res.ok ? undefined : await res.text().catch(() => '');

    await recordLineQuotaLog({
      oaType,
      monthYear: getLineQuotaMonthJst(),
      messageType: 'REPLY',
      targetType: 'USER',
      targetId: 'replyToken',
      recipientCount: 1,
      chargedCount: 0,
      triggerSource,
      httpStatus: res.status,
      errorText: errText,
    });

    if (!res.ok) {
      console.error(`[LINE Reply Error:${oaType}]`, res.status, errText);
      return { ok: false, httpStatus: res.status, chargedCount: 0, error: errText };
    }

    return { ok: true, httpStatus: res.status, chargedCount: 0 };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[LINE Reply Exception:${oaType}]`, msg);
    return { ok: false, chargedCount: 0, error: msg };
  }
}

/**
 * Sends a Push API request (max 5 message objects = 1 call) with:
 * - X-Line-Retry-Key (UUID v4) for network retry idempotency
 * - Pre-flight 300-message quota guardrails
 * - Automatic group member count calculation for C.../R... targets
 */
export async function pushLineMessages(
  oaType: LineOaType,
  targetId: string,
  messages: LineMessageObject[],
  opts: LinePushOptions
): Promise<LineSendResult> {
  const cleanTarget = targetId?.trim();
  if (!cleanTarget || !messages || messages.length === 0) {
    return { ok: false, skipped: true, chargedCount: 0, reason: 'EMPTY_PUSH' };
  }

  const token = getLineChannelAccessToken(oaType);
  if (!token) {
    console.log(`[LINE Push:${oaType}] Channel access token not configured. Skipping.`);
    return { ok: false, skipped: true, chargedCount: 0, reason: 'NO_CHANNEL_TOKEN' };
  }

  const isGroupTarget = cleanTarget.startsWith('C') || cleanTarget.startsWith('R');
  const targetType = isGroupTarget ? 'GROUP' : 'USER';
  const recipientCount =
    opts.recipientCountOverride ??
    (isGroupTarget ? await getGroupMemberCount(oaType, cleanTarget) : 1);

  const decision = await checkLineQuotaGuard({
    oaType,
    recipientCount,
    priority: opts.priority ?? 'STANDARD',
    idempotencyKey: opts.idempotencyKey,
  });

  if (!decision.allowed) {
    if (decision.reason !== 'IDEMPOTENT_ALREADY_SENT') {
      await recordLineQuotaLog({
        oaType,
        monthYear: decision.monthYear,
        messageType: 'PUSH',
        targetType,
        targetId: cleanTarget,
        recipientCount,
        chargedCount: 0,
        triggerSource: opts.triggerSource,
        httpStatus: 429,
        errorText: decision.reason || 'BLOCKED_QUOTA_CAP',
      });
    }
    return {
      ok: false,
      blocked: decision.reason !== 'IDEMPOTENT_ALREADY_SENT',
      skipped: decision.reason === 'IDEMPOTENT_ALREADY_SENT',
      chargedCount: 0,
      reason: decision.reason,
    };
  }

  const retryKey = crypto.randomUUID();
  const batch = messages.slice(0, 5);

  try {
    const res = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Line-Retry-Key': retryKey,
      },
      body: JSON.stringify({
        to: cleanTarget,
        messages: batch,
      }),
    });

    const errText = res.ok ? undefined : await res.text().catch(() => '');
    const chargedCount = res.ok ? recipientCount : 0;

    await recordLineQuotaLog({
      oaType,
      monthYear: decision.monthYear,
      messageType: 'PUSH',
      targetType,
      targetId: cleanTarget,
      recipientCount,
      chargedCount,
      triggerSource: opts.triggerSource,
      retryKey,
      idempotencyKey: res.ok ? opts.idempotencyKey : undefined,
      httpStatus: res.status,
      errorText: errText,
    });

    if (!res.ok) {
      console.error(`[LINE Push Error:${oaType}]`, res.status, errText);
      return { ok: false, httpStatus: res.status, chargedCount: 0, retryKey, error: errText };
    }

    return { ok: true, httpStatus: res.status, chargedCount, retryKey };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[LINE Push Exception:${oaType}]`, msg);
    await recordLineQuotaLog({
      oaType,
      monthYear: decision.monthYear,
      messageType: 'PUSH',
      targetType,
      targetId: cleanTarget,
      recipientCount,
      chargedCount: 0,
      triggerSource: opts.triggerSource,
      retryKey,
      httpStatus: 0,
      errorText: msg,
    });
    return { ok: false, chargedCount: 0, retryKey, error: msg };
  }
}

/**
 * Sends a Multicast API request to specific 1-on-1 user IDs (NEVER broadcasts to all OA followers).
 */
export async function multicastLineMessages(
  oaType: LineOaType,
  toUserIds: string[],
  messages: LineMessageObject[],
  opts: LinePushOptions
): Promise<LineSendResult> {
  const uniqueIds = Array.from(
    new Set((toUserIds || []).map((id) => id.trim()).filter(Boolean))
  ).slice(0, 500);

  if (uniqueIds.length === 0 || !messages || messages.length === 0) {
    return { ok: false, skipped: true, chargedCount: 0, reason: 'EMPTY_MULTICAST' };
  }

  // Single user target: use Push API directly for cleaner logging
  if (uniqueIds.length === 1) {
    return pushLineMessages(oaType, uniqueIds[0], messages, {
      ...opts,
      recipientCountOverride: 1,
    });
  }

  const token = getLineChannelAccessToken(oaType);
  if (!token) {
    console.log(`[LINE Multicast:${oaType}] Channel access token not configured. Skipping.`);
    return { ok: false, skipped: true, chargedCount: 0, reason: 'NO_CHANNEL_TOKEN' };
  }

  const recipientCount = uniqueIds.length;
  const decision = await checkLineQuotaGuard({
    oaType,
    recipientCount,
    priority: opts.priority ?? 'STANDARD',
    idempotencyKey: opts.idempotencyKey,
  });

  if (!decision.allowed) {
    if (decision.reason !== 'IDEMPOTENT_ALREADY_SENT') {
      await recordLineQuotaLog({
        oaType,
        monthYear: decision.monthYear,
        messageType: 'MULTICAST',
        targetType: 'MULTICAST',
        targetId: uniqueIds.join(',').slice(0, 200),
        recipientCount,
        chargedCount: 0,
        triggerSource: opts.triggerSource,
        httpStatus: 429,
        errorText: decision.reason || 'BLOCKED_QUOTA_CAP',
      });
    }
    return {
      ok: false,
      blocked: decision.reason !== 'IDEMPOTENT_ALREADY_SENT',
      skipped: decision.reason === 'IDEMPOTENT_ALREADY_SENT',
      chargedCount: 0,
      reason: decision.reason,
    };
  }

  const retryKey = crypto.randomUUID();
  const batch = messages.slice(0, 5);

  try {
    const res = await fetch('https://api.line.me/v2/bot/message/multicast', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Line-Retry-Key': retryKey,
      },
      body: JSON.stringify({
        to: uniqueIds,
        messages: batch,
      }),
    });

    const errText = res.ok ? undefined : await res.text().catch(() => '');
    const chargedCount = res.ok ? recipientCount : 0;

    await recordLineQuotaLog({
      oaType,
      monthYear: decision.monthYear,
      messageType: 'MULTICAST',
      targetType: 'MULTICAST',
      targetId: uniqueIds.join(',').slice(0, 200),
      recipientCount,
      chargedCount,
      triggerSource: opts.triggerSource,
      retryKey,
      idempotencyKey: res.ok ? opts.idempotencyKey : undefined,
      httpStatus: res.status,
      errorText: errText,
    });

    if (!res.ok) {
      console.error(`[LINE Multicast Error:${oaType}]`, res.status, errText);
      return { ok: false, httpStatus: res.status, chargedCount: 0, retryKey, error: errText };
    }

    return { ok: true, httpStatus: res.status, chargedCount, retryKey };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[LINE Multicast Exception:${oaType}]`, msg);
    await recordLineQuotaLog({
      oaType,
      monthYear: decision.monthYear,
      messageType: 'MULTICAST',
      targetType: 'MULTICAST',
      targetId: uniqueIds.join(',').slice(0, 200),
      recipientCount,
      chargedCount: 0,
      triggerSource: opts.triggerSource,
      retryKey,
      httpStatus: 0,
      errorText: msg,
    });
    return { ok: false, chargedCount: 0, retryKey, error: msg };
  }
}
