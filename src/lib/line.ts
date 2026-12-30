/**
 * LINE Messaging API Integration Helper for PKT Staff Clock-In (CLOCKIN_OA)
 *
 * Security & Quota Rules:
 * - Dead LINE Notify API removed (permanently discontinued March 31, 2025).
 * - /v2/bot/message/broadcast is BANNED (leaks alerts to all staff & drains 300-msg quota).
 * - All alerts are sent via targeted Push/Multicast ONLY to configured Admin LINE User IDs
 *   (LINE_CLOCKIN_ADMIN_USER_IDS or active ADMIN AppUsers with lineUserId), gated by quotaGuard.
 */

import { prisma } from '@/lib/prisma';
import {
  LineMessageObject,
  LineSendResult,
  multicastLineMessages,
} from '@/lib/line/client';
import {
  getLineChannelAccessToken,
  LineOaType,
  LinePushPriority,
} from '@/lib/line/quotaGuard';

function resolveClockinAlertOaType(): LineOaType {
  if (
    process.env.LINE_CLOCKIN_FORCE_SEPARATE_OA !== '1' &&
    Boolean(getLineChannelAccessToken('SALES_OA'))
  ) {
    return 'SALES_OA';
  }
  return 'CLOCKIN_OA';
}

async function resolveClockinAdminUserIds(oaType: LineOaType): Promise<string[]> {
  const envRaw =
    oaType === 'SALES_OA'
      ? process.env.LINE_SALES_ADMIN_USER_IDS ||
        process.env.LINE_CLOCKIN_ADMIN_USER_IDS ||
        process.env.LINE_ADMIN_USER_IDS ||
        process.env.LINE_ADMIN_USER_ID ||
        ''
      : process.env.LINE_CLOCKIN_ADMIN_USER_IDS ||
        process.env.LINE_ADMIN_USER_IDS ||
        process.env.LINE_ADMIN_USER_ID ||
        '';

  const envIds = envRaw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.startsWith('U'));

  if (envIds.length > 0) {
    return Array.from(new Set(envIds));
  }

  // Fallback: look up ADMIN AppUsers who have linked a LINE User ID
  try {
    const admins = await prisma.appUser.findMany({
      where: {
        role: 'ADMIN',
        isActive: true,
        lineUserId: { not: null },
      },
      select: { lineUserId: true },
    });
    return admins
      .map((a) => a.lineUserId?.trim())
      .filter((id): id is string => Boolean(id && id.startsWith('U')));
  } catch (err) {
    console.error('[LINE Clock-in Admin Lookup Error]', err);
    return [];
  }
}

export async function sendLineGroupNotification(
  messageText: string,
  imageUrl?: string,
  opts?: {
    triggerSource?: string;
    priority?: LinePushPriority;
    idempotencyKey?: string;
  }
): Promise<LineSendResult> {
  const oaType = resolveClockinAlertOaType();
  const adminUserIds = await resolveClockinAdminUserIds(oaType);
  if (adminUserIds.length === 0) {
    console.log(
      `[LINE ${oaType}] No admin LINE user IDs configured. Skipping targeted admin push.`
    );
    return { ok: false, skipped: true, chargedCount: 0, reason: 'NO_ADMIN_RECIPIENTS' };
  }

  const messages: LineMessageObject[] = [
    {
      type: 'text',
      text: messageText,
    },
  ];

  if (imageUrl && imageUrl.startsWith('https://')) {
    messages.push({
      type: 'image',
      originalContentUrl: imageUrl,
      previewImageUrl: imageUrl,
    });
  }

  return multicastLineMessages(oaType, adminUserIds, messages, {
    triggerSource: opts?.triggerSource || 'clockin_alert',
    priority: opts?.priority || 'STANDARD',
    idempotencyKey: opts?.idempotencyKey,
  });
}

export async function sendLineUnderstaffedAlert(params: {
  branchName: string;
  dateStr: string;
  actualStaffCount: number;
  minRequiredStaff: number;
  salesAmount?: number;
  reason?: string;
}): Promise<LineSendResult> {
  const { branchName, dateStr, actualStaffCount, minRequiredStaff, salesAmount, reason } = params;

  const msg =
    `🚨 [ร้านผมขอทอด] แจ้งเตือนพนักงานต่ำกว่าเกณฑ์ขั้นต่ำ!\n` +
    `🏬 สาขา: ${branchName}\n` +
    `📅 วันที่: ${dateStr}\n` +
    `👥 พนักงานเข้างานจริง: ${actualStaffCount} คน\n` +
    `🎯 ขั้นต่ำที่ระบบวางไว้: ${minRequiredStaff} คน\n` +
    (salesAmount ? `💰 ยอดขายสุทธิ: ${salesAmount.toLocaleString('th-TH')} บาท\n` : '') +
    (reason ? `📌 รายละเอียด: ${reason}\n` : '') +
    `⚠️ กรุณาตรวจสอบการจัดกะหรือส่งพนักงานเสริมเพื่อความเรียบร้อย`;

  return sendLineGroupNotification(msg, undefined, {
    triggerSource: 'sales_understaffed_alert',
    priority: 'OPTIONAL',
  });
}

export async function sendLineMorningStaffingAlert(params: {
  branchName: string;
  dateStr: string;
  shiftStartTime: string;
  cutoffTime: string;
  clockedInCount: number;
  minRequiredStaff: number;
  clockedInStaffNames: string[];
  missingCount: number;
}): Promise<LineSendResult> {
  const {
    branchName,
    dateStr,
    shiftStartTime,
    cutoffTime,
    clockedInCount,
    minRequiredStaff,
    clockedInStaffNames,
    missingCount,
  } = params;

  const staffListText =
    clockedInStaffNames.length > 0 ? clockedInStaffNames.join(', ') : 'ยังไม่มีพนักงานเข้างาน';

  const msg =
    `🚨 [ร้านผมขอทอด] แจ้งเตือนด่วน! พนักงานกะเช้าเข้างานไม่ครบเกณฑ์\n` +
    `🏬 สาขา: ${branchName}\n` +
    `📅 วันที่: ${dateStr}\n` +
    `⏰ เวลาเริ่มกะ: ${shiftStartTime} น. | ตัดรอบ: ${cutoffTime} น.\n` +
    `👥 เข้างานแล้ว: ${clockedInCount} คน (${staffListText})\n` +
    `🛑 ขาดงาน/ยังไม่เข้า: ${missingCount} คน\n` +
    `🎯 เกณฑ์ขั้นต่ำประจำสาขา: ${minRequiredStaff} คน\n` +
    `⚠️ ข้อเสนอแนะ: พนักงานขาด ${missingCount} คน กรุณาประสานงานย้ายพนักงานจากสาขาอื่นมาช่วยงานด่วน!`;

  return sendLineGroupNotification(msg, undefined, {
    triggerSource: 'audit_morning_single',
    priority: 'CRITICAL',
  });
}

export interface MorningDigestBranchAlert {
  branchId: string;
  branchName: string;
  shiftStartTime: string;
  cutoffTime: string;
  clockedInCount: number;
  minRequiredStaff: number;
  missingCount: number;
  clockedInStaffNames: string[];
}

/**
 * Sends ONE consolidated morning staffing digest covering all understaffed branches
 * in a single Push/Multicast call (eliminates N-branch per-loop quota burn).
 */
export async function sendLineMorningDigestAlert(params: {
  dateStr: string;
  auditedAtBkk: string;
  alerts: MorningDigestBranchAlert[];
}): Promise<LineSendResult> {
  const { dateStr, auditedAtBkk, alerts } = params;
  if (!alerts || alerts.length === 0) {
    return { ok: true, skipped: true, chargedCount: 0, reason: 'NO_ALERTS' };
  }

  const branchBlocks = alerts.map((a, idx) => {
    const staffText =
      a.clockedInStaffNames.length > 0 ? a.clockedInStaffNames.join(', ') : 'ยังไม่มีพนักงานเข้างาน';
    return (
      `${idx + 1}. 🏬 ${a.branchName}\n` +
      `   ⏰ กะ ${a.shiftStartTime} น. (ตัดรอบ ${a.cutoffTime} น.)\n` +
      `   👥 เข้าแล้ว ${a.clockedInCount}/${a.minRequiredStaff} คน | 🛑 ขาด ${a.missingCount} คน\n` +
      `   📋 รายชื่อ: ${staffText}`
    );
  });

  const msg =
    `🚨 [ร้านผมขอทอด] สรุปแจ้งเตือนพนักงานกะเช้าไม่ครบเกณฑ์ (${alerts.length} สาขา)\n` +
    `📅 วันที่: ${dateStr} | 🕒 ตรวจเวลา ${auditedAtBkk} น.\n` +
    `━━━━━━━━━━━━━━━\n` +
    branchBlocks.join('\n\n') +
    `\n━━━━━━━━━━━━━━━\n` +
    `⚠️ กรุณาประสานงานจัดกำลังเสริมหรือโยกพนักงานช่วยสาขาที่ขาดด่วนค่ะ`;

  const sortedIds = alerts
    .map((a) => a.branchId)
    .sort()
    .join(',');

  return sendLineGroupNotification(msg, undefined, {
    triggerSource: 'audit_morning_digest',
    priority: 'CRITICAL',
    idempotencyKey: `morning-audit:${dateStr}:${sortedIds}`,
  });
}
