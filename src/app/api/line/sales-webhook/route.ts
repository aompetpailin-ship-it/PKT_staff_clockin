import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getThaiDateStr } from '@/lib/dateUtils';
import { toMoneyNumber } from '@/lib/money';
import { verifyLineSignature } from '@/lib/line/signature';
import { LineMessageObject, replyLineMessages } from '@/lib/line/client';
import {
  getRawTextTemplate,
  isSalesInputMessage,
  isoToDisplayDate,
  ParsedSalesInput,
  parseSalesInput,
} from '@/lib/sales/parser';
import { parseThaiMonthQuery } from '@/lib/sales/thaiMonthParser';
import {
  buildMonthlyPayrollFlexMessage,
  getPreviousMonthYear,
} from '@/lib/payroll/monthlyLineSummary';
import { saveDailySales } from '@/lib/sales/saveDailySales';
import {
  ActiveBranchConfig,
  dispatchSalesLineNotifications,
  getDailyReportBundle,
  getHistoricalMaxByBranchSlug,
  getMoMReportBundle,
  getPeriodicReportBundle,
  loadActiveBranchConfigs,
  resolveSalesAdminLineUserIds,
} from '@/lib/sales/lineReportData';
import { DailySalesBranchSummary } from '@/lib/line/flex/dailySales';
import { detectNewHighRecords } from '@/lib/line/flex/celebration';
import {
  createConfirmOverwriteFlex,
  createHelpMenuFlex,
  createSalesPromptFlex,
} from '@/lib/line/flex/helpMenu';
import { PeriodicReportType } from '@/lib/line/flex/periodicSales';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const PENDING_ACTION_TTL_MS = 15 * 60 * 1000; // 15 minutes

interface LineWebhookEventPayload {
  type: string;
  webhookEventId?: string;
  deliveryContext?: { isRedelivery?: boolean };
  replyToken?: string;
  source?: {
    type?: 'user' | 'group' | 'room';
    userId?: string;
    groupId?: string;
    roomId?: string;
  };
  message?: {
    id?: string;
    type?: string;
    text?: string;
  };
  postback?: {
    data?: string;
  };
}

type DmAuthRole = 'ADMIN' | 'PARTNER' | 'UNAUTHORIZED';

async function resolveDmAuth(
  lineUserId: string | undefined
): Promise<{ role: DmAuthRole; appUserId: string | null; username: string | null }> {
  if (!lineUserId) {
    return { role: 'UNAUTHORIZED', appUserId: null, username: null };
  }

  const adminLineIds = await resolveSalesAdminLineUserIds();
  const appUser = await prisma.appUser.findFirst({
    where: {
      lineUserId,
      isActive: true,
    },
    select: { id: true, username: true, role: true },
  });

  if (appUser?.role === 'ADMIN' || adminLineIds.includes(lineUserId)) {
    return {
      role: 'ADMIN',
      appUserId: appUser?.id ?? null,
      username: appUser?.username ?? 'LINE_ADMIN',
    };
  }

  if (appUser?.role === 'PARTNER') {
    return {
      role: 'PARTNER',
      appUserId: appUser.id,
      username: appUser.username,
    };
  }

  return { role: 'UNAUTHORIZED', appUserId: null, username: null };
}

function getWebSalesUrl(request: Request): string {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL?.trim() ||
    process.env.APP_BASE_URL?.trim() ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.trim()}` : '');

  if (configured) {
    return `${configured.replace(/\/$/, '')}/sales`;
  }

  const url = new URL(request.url);
  return `${url.origin}/sales`;
}

async function persistAndDispatchParsedSales(params: {
  parsed: ParsedSalesInput;
  branches: ActiveBranchConfig[];
  isUpdate: boolean;
  replyToken: string;
  lineUserId: string;
  appUserId: string | null;
  username: string | null;
  triggerSource: string;
}): Promise<void> {
  const {
    parsed,
    branches,
    isUpdate,
    replyToken,
    lineUserId,
    appUserId,
    username,
    triggerSource,
  } = params;

  const branchBySlug = new Map(branches.map((b) => [b.slug, b]));

  // Snapshot historical max & existing same-day totals BEFORE upserting
  const [historicalMaxBySlug, existingSameDay] = await Promise.all([
    getHistoricalMaxByBranchSlug(parsed.dateStr, branches),
    prisma.dailySales.findMany({
      where: { dateStr: parsed.dateStr },
      select: { branchId: true, totalSales: true },
    }),
  ]);

  const slugById = new Map(branches.map((b) => [b.id, b.slug]));
  const prevSameDayBySlug: Record<string, number> = {};
  for (const row of existingSameDay) {
    const slug = slugById.get(row.branchId);
    if (slug) prevSameDayBySlug[slug] = toMoneyNumber(row.totalSales);
  }

  const savedSummaries: DailySalesBranchSummary[] = [];

  for (const bInput of parsed.branches) {
    const branchCfg = branchBySlug.get(bInput.branchSlug);
    if (!branchCfg) continue;

    await saveDailySales({
      branchId: branchCfg.id,
      dateStr: parsed.dateStr,
      channels: bInput.channels,
      recordedBy: username || lineUserId,
      updatedByUserId: appUserId,
      source: 'LINE_BOT',
    });

    savedSummaries.push({
      slug: branchCfg.slug,
      nameTh: branchCfg.nameTh,
      reportGroup: branchCfg.reportGroup,
      total: bInput.total,
      channels: bInput.channels,
    });
  }

  const newHighs = detectNewHighRecords(
    savedSummaries.map((s) => ({
      slug: s.slug,
      nameTh: s.nameTh,
      reportGroup: s.reportGroup,
      total: s.total,
    })),
    historicalMaxBySlug,
    parsed.displayDate,
    isUpdate ? prevSameDayBySlug : undefined
  );

  // Reply API for Admin DM (0 quota!) + 1 batched Push for Partner Group (6 quota!)
  await dispatchSalesLineNotifications({
    dateStr: parsed.dateStr,
    branches: savedSummaries,
    isUpdate,
    newHighs,
    sendToGroup: true,
    sendToAdmin: false, // Already delivered via replyToken (0 quota!)
    adminLineUserId: lineUserId,
    replyToken,
    triggerSource,
  });
}

async function handleConfirmPendingSales(params: {
  pendingActionId?: string;
  lineUserId: string;
  replyToken: string;
  branches: ActiveBranchConfig[];
  appUserId: string | null;
  username: string | null;
}): Promise<void> {
  const { pendingActionId, lineUserId, replyToken, branches, appUserId, username } = params;
  const now = new Date();

  const pending = pendingActionId
    ? await prisma.pendingLineAction.findUnique({ where: { id: pendingActionId } })
    : await prisma.pendingLineAction.findFirst({
        where: {
          oaType: 'SALES_OA',
          lineUserId,
          actionType: 'CONFIRM_SALES_OVERWRITE',
          consumedAt: null,
          expiresAt: { gt: now },
        },
        orderBy: { createdAt: 'desc' },
      });

  if (
    !pending ||
    pending.lineUserId !== lineUserId ||
    pending.consumedAt !== null ||
    pending.expiresAt.getTime() <= now.getTime()
  ) {
    await replyLineMessages(
      'SALES_OA',
      replyToken,
      [
        {
          type: 'text',
          text: '⚠️ ไม่พบรายการที่รอยืนยัน หรือหมดเวลาแล้ว (เกิน 15 นาที) กรุณาส่งยอดใหม่อีกครั้งนะคะ',
        },
      ],
      'webhook_confirm_expired'
    );
    return;
  }

  // Mark consumed atomically before executing save
  const updated = await prisma.pendingLineAction.updateMany({
    where: { id: pending.id, consumedAt: null },
    data: { consumedAt: now },
  });
  if (updated.count === 0) return;

  const parsed = pending.payloadJson as unknown as ParsedSalesInput;
  await persistAndDispatchParsedSales({
    parsed,
    branches,
    isUpdate: true,
    replyToken,
    lineUserId,
    appUserId,
    username,
    triggerSource: 'line_chat_confirm_overwrite',
  });
}

async function handleCancelPendingSales(params: {
  pendingActionId?: string;
  lineUserId: string;
  replyToken: string;
}): Promise<void> {
  const { pendingActionId, lineUserId, replyToken } = params;
  const now = new Date();

  if (pendingActionId) {
    await prisma.pendingLineAction.updateMany({
      where: { id: pendingActionId, lineUserId, consumedAt: null },
      data: { consumedAt: now },
    });
  } else {
    await prisma.pendingLineAction.updateMany({
      where: {
        oaType: 'SALES_OA',
        lineUserId,
        actionType: 'CONFIRM_SALES_OVERWRITE',
        consumedAt: null,
      },
      data: { consumedAt: now },
    });
  }

  await replyLineMessages(
    'SALES_OA',
    replyToken,
    [
      {
        type: 'text',
        text: '❌ ยกเลิกการแก้ไขเรียบร้อยแล้วค่ะ ข้อมูลเดิมในระบบยังคงอยู่เหมือนเดิมนะคะ 😊',
      },
    ],
    'webhook_cancel_overwrite'
  );
}

async function replyReportAudienceAware(params: {
  replyToken: string;
  isGroup: boolean;
  dmRole: DmAuthRole;
  adminMessages: LineMessageObject[];
  partnerMessages: LineMessageObject[];
  triggerSource: string;
}): Promise<void> {
  const { replyToken, isGroup, dmRole, adminMessages, partnerMessages, triggerSource } = params;

  if (isGroup) {
    // Group chats ALWAYS receive Card 2 only (Muangthong & Pinklao) — zero B1/B2 leakage!
    await replyLineMessages('SALES_OA', replyToken, partnerMessages, `${triggerSource}_group`);
    return;
  }

  if (dmRole === 'ADMIN') {
    await replyLineMessages('SALES_OA', replyToken, adminMessages, `${triggerSource}_admin`);
    return;
  }

  if (dmRole === 'PARTNER') {
    await replyLineMessages('SALES_OA', replyToken, partnerMessages, `${triggerSource}_partner`);
    return;
  }

  await replyLineMessages(
    'SALES_OA',
    replyToken,
    [
      {
        type: 'text',
        text: '🔒 บัญชี LINE นี้ยังไม่ได้รับสิทธิ์ดูรายงานยอดขายส่วนตัว กรุณาติดต่อผู้ดูแลระบบเพื่อผูกบัญชีค่ะ',
      },
    ],
    'webhook_dm_unauthorized'
  );
}

async function handleTextEvent(
  event: LineWebhookEventPayload,
  request: Request
): Promise<void> {
  const text = (event.message?.text || '').trim();
  const replyToken = event.replyToken;
  if (!text || !replyToken) return;

  const source = event.source || {};
  const isGroup = source.type === 'group' || source.type === 'room';
  const userId = source.userId;

  // 1. Group ID command (works in groups and DMs)
  if (/^(ขอไอดีกลุ่ม|ไอดีกลุ่ม|group id|groupid)$/i.test(text)) {
    const replyText = source.groupId
      ? `📌 Group ID ของกลุ่มนี้คือ:\n${source.groupId}\n\n(นำรหัสนี้ไปตั้งค่าใน LINE_SALES_REPORT_GROUP_ID หรือหน้าตั้งค่าสาขาเพื่อให้บอทส่งสรุปยอดเข้ากลุ่มนี้ค่ะ)`
      : '⚠️ คำสั่งนี้ใช้สำหรับดูไอดีกลุ่ม กรุณาพิมพ์ในกลุ่มแชทที่ดึงบอทเข้าไปนะคะ';
    await replyLineMessages('SALES_OA', replyToken, [{ type: 'text', text: replyText }], 'cmd_group_id');
    return;
  }

  // 2. Help Menu (0 quota Reply)
  if (/^(เมนู|คำสั่ง|help|\?|menu)$/i.test(text)) {
    await replyLineMessages(
      'SALES_OA',
      replyToken,
      [createHelpMenuFlex() as unknown as LineMessageObject],
      'cmd_help_menu'
    );
    return;
  }

  const dmAuth = isGroup
    ? { role: 'PARTNER' as DmAuthRole, appUserId: null, username: null }
    : await resolveDmAuth(userId);

  // 2.5 Admin-only DM command: Monthly Staff Attendance & Payroll Flex Carousel (FREE Reply API)
  const payrollCmdMatch = text.match(
    /^(?:สรุปเข้างาน|สรุปเงินเดือน|สรุปพนักงาน|สรุปโบนัส|payroll)(?:\s*(.*))?$/i
  );
  if (payrollCmdMatch) {
    if (isGroup || dmAuth.role !== 'ADMIN') {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [
          {
            type: 'text',
            text: '🔒 คำสั่งสรุปเข้างานและเงินพิเศษพนักงานใช้ได้เฉพาะ Admin ในแชทส่วนตัวเท่านั้นค่ะ',
          },
        ],
        'cmd_payroll_denied'
      );
      return;
    }

    const arg = (payrollCmdMatch[1] || '').trim();
    const todayIso = getThaiDateStr();
    const currMonth = todayIso.slice(0, 7);
    const currDay = parseInt(todayIso.slice(8, 10), 10);

    let targetMonth = currDay <= 5 ? getPreviousMonthYear(currMonth) : currMonth;
    if (arg) {
      if (/^(?:เดือนที่แล้ว|เดือนก่อน)$/i.test(arg)) {
        targetMonth = getPreviousMonthYear(currMonth);
      } else if (/^(?:เดือนนี้)$/i.test(arg)) {
        targetMonth = currMonth;
      } else if (/^\d{4}-\d{2}$/.test(arg)) {
        targetMonth = arg;
      } else {
        const parsedMonth = parseThaiMonthQuery(arg);
        if (parsedMonth) {
          targetMonth = parsedMonth.monthYear;
        }
      }
    }

    const { message } = await buildMonthlyPayrollFlexMessage(targetMonth);
    await replyLineMessages('SALES_OA', replyToken, [message], 'cmd_payroll_summary_admin');
    return;
  }

  // 3. Report Query Commands (Group & DM — always FREE Reply API)
  // 3.0 Today / Latest Daily Report
  if (/^(ยอดวันนี้|สรุปวันนี้|ยอดขายวันนี้|สรุปยอดวันนี้|รายงานวันนี้|ยอดวันล่าสุด|today)$/i.test(text)) {
    const res = await getDailyReportBundle();
    if (!res) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: 'ยังไม่มีข้อมูลยอดขายในระบบค่ะ' }],
        'cmd_daily_empty'
      );
      return;
    }
    await replyReportAudienceAware({
      replyToken,
      isGroup,
      dmRole: dmAuth.role,
      adminMessages: res.bundle.adminMessages as unknown as LineMessageObject[],
      partnerMessages: res.bundle.partnerMessages as unknown as LineMessageObject[],
      triggerSource: 'cmd_daily',
    });
    return;
  }

  // 3.1 10-day summary
  if (/^(สรุป\s*10\s*วัน|ยอด\s*10\s*วัน|10\s*วัน)$/i.test(text)) {
    const res = await getPeriodicReportBundle({ reportType: '10days' });
    if (!res) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: 'ไม่พบข้อมูลยอดขายรอบ 10 วันในระบบค่ะ' }],
        'cmd_10d_empty'
      );
      return;
    }
    await replyReportAudienceAware({
      replyToken,
      isGroup,
      dmRole: dmAuth.role,
      adminMessages: res.bundle.adminMessages as unknown as LineMessageObject[],
      partnerMessages: res.bundle.partnerMessages as unknown as LineMessageObject[],
      triggerSource: 'cmd_10d',
    });
    return;
  }

  // 3.2 20-day summary
  if (/^(สรุป\s*20\s*วัน|ยอด\s*20\s*วัน|20\s*วัน)$/i.test(text)) {
    const res = await getPeriodicReportBundle({ reportType: '20days' });
    if (!res) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: 'ไม่พบข้อมูลยอดขายรอบ 20 วันในระบบค่ะ' }],
        'cmd_20d_empty'
      );
      return;
    }
    await replyReportAudienceAware({
      replyToken,
      isGroup,
      dmRole: dmAuth.role,
      adminMessages: res.bundle.adminMessages as unknown as LineMessageObject[],
      partnerMessages: res.bundle.partnerMessages as unknown as LineMessageObject[],
      triggerSource: 'cmd_20d',
    });
    return;
  }

  // 3.3 Current (MTD) summary
  if (/^(สรุปยอดขายถึงปัจจุบัน|สรุปถึงปัจจุบัน|ยอดถึงปัจจุบัน|ถึงปัจจุบัน|ยอดสะสมถึงปัจจุบัน)$/i.test(text)) {
    const res = await getPeriodicReportBundle({ reportType: 'current' });
    if (!res) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: 'ไม่พบข้อมูลยอดขายถึงปัจจุบันในระบบค่ะ' }],
        'cmd_current_empty'
      );
      return;
    }
    await replyReportAudienceAware({
      replyToken,
      isGroup,
      dmRole: dmAuth.role,
      adminMessages: res.bundle.adminMessages as unknown as LineMessageObject[],
      partnerMessages: res.bundle.partnerMessages as unknown as LineMessageObject[],
      triggerSource: 'cmd_current',
    });
    return;
  }

  // 3.4 Monthly summary
  if (/^(สรุปยอดขายรายเดือน|สรุปรายเดือน|สรุปทั้งเดือน|ยอดรายเดือน|ยอดทั้งเดือน|รายเดือน|สรุปเดือนนี้|ยอดเดือนนี้)$/i.test(text)) {
    const res = await getPeriodicReportBundle({ reportType: 'monthly' });
    if (!res) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: 'ไม่พบข้อมูลยอดขายรายเดือนในระบบค่ะ' }],
        'cmd_monthly_empty'
      );
      return;
    }
    await replyReportAudienceAware({
      replyToken,
      isGroup,
      dmRole: dmAuth.role,
      adminMessages: res.bundle.adminMessages as unknown as LineMessageObject[],
      partnerMessages: res.bundle.partnerMessages as unknown as LineMessageObject[],
      triggerSource: 'cmd_monthly',
    });
    return;
  }

  // 3.4b Previous month summary
  if (/^(สรุปยอดขายเดือนที่แล้ว|สรุปเดือนที่แล้ว|ยอดเดือนที่แล้ว|สรุปเดือนก่อน|ยอดเดือนก่อน|รายเดือนเดือนที่แล้ว|เดือนที่แล้ว)$/i.test(text)) {
    const todayIso = getThaiDateStr();
    const currYear = parseInt(todayIso.slice(0, 4), 10);
    const currMonth = parseInt(todayIso.slice(5, 7), 10);
    const prevMonth = currMonth === 1 ? 12 : currMonth - 1;
    const prevYear = currMonth === 1 ? currYear - 1 : currYear;

    const res = await getPeriodicReportBundle({
      reportType: 'monthly',
      month: prevMonth,
      year: prevYear,
      allowAutoFallback: false,
    });
    if (!res) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: 'ไม่พบข้อมูลยอดขายเดือนที่แล้วในระบบค่ะ' }],
        'cmd_prev_month_empty'
      );
      return;
    }
    await replyReportAudienceAware({
      replyToken,
      isGroup,
      dmRole: dmAuth.role,
      adminMessages: res.bundle.adminMessages as unknown as LineMessageObject[],
      partnerMessages: res.bundle.partnerMessages as unknown as LineMessageObject[],
      triggerSource: 'cmd_prev_month',
    });
    return;
  }

  // 3.5 MoM Growth Deep-Dive
  if (/^(เทียบยอด\s*mom|เทียบยอด|เทียบเดือนก่อน|เติบโต\s*mom|mom)(\s*เดือนที่แล้ว|\s*เดือนก่อน)?$/i.test(text)) {
    let momBundle;
    if (/(เดือนที่แล้ว|เดือนก่อน)/i.test(text)) {
      const todayIso = getThaiDateStr();
      const currYear = parseInt(todayIso.slice(0, 4), 10);
      const currMonth = parseInt(todayIso.slice(5, 7), 10);
      const prevMonth = currMonth === 1 ? 12 : currMonth - 1;
      const prevYear = currMonth === 1 ? currYear - 1 : currYear;
      momBundle = await getMoMReportBundle({ month: prevMonth, year: prevYear });
    } else {
      momBundle = await getMoMReportBundle();
    }

    if (!momBundle) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: 'ไม่พบข้อมูลเพียงพอสำหรับการวิเคราะห์ MoM ค่ะ' }],
        'cmd_mom_empty'
      );
      return;
    }
    await replyReportAudienceAware({
      replyToken,
      isGroup,
      dmRole: dmAuth.role,
      adminMessages: momBundle.adminMessages as unknown as LineMessageObject[],
      partnerMessages: momBundle.partnerMessages as unknown as LineMessageObject[],
      triggerSource: 'cmd_mom',
    });
    return;
  }

  // 3.5b MoM with specific Thai month (e.g. "เทียบ mom พ.ย.", "mom พ.ย. 69")
  const momMonthMatch = text.match(/^(?:เทียบยอด\s*mom|เทียบ\s*mom|mom)\s+(.+)$/i);
  if (momMonthMatch) {
    const parsedM = parseThaiMonthQuery(momMonthMatch[1]);
    if (parsedM) {
      const momBundle = await getMoMReportBundle({
        month: parsedM.month,
        year: parsedM.year,
      });
      if (!momBundle) {
        await replyLineMessages(
          'SALES_OA',
          replyToken,
          [{ type: 'text', text: `ไม่พบข้อมูลยอดขายเดือน ${parsedM.label} สำหรับเทียบ MoM ค่ะ` }],
          'cmd_mom_custom_empty'
        );
        return;
      }
      await replyReportAudienceAware({
        replyToken,
        isGroup,
        dmRole: dmAuth.role,
        adminMessages: momBundle.adminMessages as unknown as LineMessageObject[],
        partnerMessages: momBundle.partnerMessages as unknown as LineMessageObject[],
        triggerSource: 'cmd_mom_custom',
      });
      return;
    }
  }

  // 3.4c Custom Thai month summary (e.g. "สรุป พ.ย.", "สรุป 10 วัน พ.ย. 69")
  const customMonthMatch = text.match(
    /^(?:สรุปยอดขาย|สรุปรายเดือน|สรุปเดือน|สรุป|ยอดขายเดือน|ยอดขาย|ยอดเดือน|ยอด)\s*(?:(10\s*วัน|20\s*วัน)\s*)?(?:เดือน\s*)?(.+)$/i
  );
  if (customMonthMatch) {
    const subTypeRaw = (customMonthMatch[1] || '').replace(/\s+/g, '');
    const parsedM = parseThaiMonthQuery(customMonthMatch[2]);
    if (parsedM) {
      let reportType: PeriodicReportType = 'monthly';
      if (subTypeRaw === '10วัน') reportType = '10days';
      else if (subTypeRaw === '20วัน') reportType = '20days';

      const res = await getPeriodicReportBundle({
        reportType,
        month: parsedM.month,
        year: parsedM.year,
        allowAutoFallback: false,
      });
      if (!res) {
        await replyLineMessages(
          'SALES_OA',
          replyToken,
          [{ type: 'text', text: `ไม่พบข้อมูลยอดขายสำหรับเดือน ${parsedM.label} ค่ะ` }],
          'cmd_custom_month_empty'
        );
        return;
      }
      await replyReportAudienceAware({
        replyToken,
        isGroup,
        dmRole: dmAuth.role,
        adminMessages: res.bundle.adminMessages as unknown as LineMessageObject[],
        partnerMessages: res.bundle.partnerMessages as unknown as LineMessageObject[],
        triggerSource: 'cmd_custom_month',
      });
      return;
    }
  }

  // =========================================================================
  // STRICT GROUP SILENCE RULE: Ignore all non-command messages in group chats
  // =========================================================================
  if (isGroup) {
    return;
  }

  // =========================================================================
  // 1-on-1 DM ONLY BELOW THIS LINE (Sales Entry & Confirmation — ADMIN ONLY!)
  // =========================================================================
  const branchConfigs = await loadActiveBranchConfigs();

  // 4. Request raw text template
  if (/^(ขอฟอร์มข้อความ|ฟอร์มข้อความ|ขอข้อความ)$/i.test(text)) {
    if (dmAuth.role !== 'ADMIN') {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: '🔒 เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถบันทึกยอดขายได้ค่ะ' }],
        'dm_template_unauthorized'
      );
      return;
    }
    const todayDisplay = isoToDisplayDate(getThaiDateStr());
    await replyLineMessages(
      'SALES_OA',
      replyToken,
      [{ type: 'text', text: getRawTextTemplate(todayDisplay, branchConfigs) }],
      'cmd_raw_template'
    );
    return;
  }

  // 4b. Request Web Form prompt card
  if (/^(ขอฟอร์ม|ลงยอด|กรอกยอด|แบบฟอร์ม|ฟอร์ม|ส่งยอด|บันทึกยอด|ขอแบบฟอร์ม|ลงยอดวันนี้|กรอกยอดวันนี้)$/i.test(text)) {
    if (dmAuth.role !== 'ADMIN') {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: '🔒 เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถบันทึกยอดขายได้ค่ะ' }],
        'dm_form_unauthorized'
      );
      return;
    }
    const todayDisplay = isoToDisplayDate(getThaiDateStr());
    const webSalesUrl = getWebSalesUrl(request);
    await replyLineMessages(
      'SALES_OA',
      replyToken,
      [createSalesPromptFlex(todayDisplay, webSalesUrl) as unknown as LineMessageObject],
      'cmd_web_form_prompt'
    );
    return;
  }

  // 5. Legacy text fallback for confirm / cancel overwrite
  if (text === 'ยืนยันแก้ไขยอดขาย' && userId) {
    if (dmAuth.role !== 'ADMIN') return;
    await handleConfirmPendingSales({
      lineUserId: userId,
      replyToken,
      branches: branchConfigs,
      appUserId: dmAuth.appUserId,
      username: dmAuth.username,
    });
    return;
  }

  if (text === 'ยกเลิกการแก้ไข' && userId) {
    if (dmAuth.role !== 'ADMIN') return;
    await handleCancelPendingSales({
      lineUserId: userId,
      replyToken,
    });
    return;
  }

  // 6. Sales Text Submission (ADMIN DM ONLY)
  if (isSalesInputMessage(text, branchConfigs)) {
    if (dmAuth.role !== 'ADMIN' || !userId) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [{ type: 'text', text: '🔒 ขออภัยค่ะ เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่สามารถลงยอดขายผ่านบอทได้' }],
        'dm_submit_unauthorized'
      );
      return;
    }

    const parsed = parseSalesInput(text, branchConfigs);
    if (!parsed || parsed.branches.length === 0) {
      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [
          {
            type: 'text',
            text: '⚠️ ไม่พบตัวเลขยอดขายที่ถูกต้อง กรุณาพิมพ์ "ลงยอด" เพื่อรับแบบฟอร์มแล้วกรอกตัวเลขนะคะ',
          },
        ],
        'dm_submit_parse_error'
      );
      return;
    }

    // Check if any submitted branch already has DailySales for this date
    const branchIdBySlug = new Map(branchConfigs.map((b) => [b.slug, b.id]));
    const submittedBranchIds = parsed.branches
      .map((b) => branchIdBySlug.get(b.branchSlug))
      .filter((id): id is string => Boolean(id));

    const existingRows = await prisma.dailySales.findMany({
      where: {
        dateStr: parsed.dateStr,
        branchId: { in: submittedBranchIds },
      },
      select: { totalSales: true },
    });

    if (existingRows.length > 0) {
      const existingTotal = existingRows.reduce(
        (sum, r) => sum + toMoneyNumber(r.totalSales),
        0
      );

      const pending = await prisma.pendingLineAction.create({
        data: {
          oaType: 'SALES_OA',
          lineUserId: userId,
          actionType: 'CONFIRM_SALES_OVERWRITE',
          payloadJson: JSON.parse(JSON.stringify(parsed)),
          expiresAt: new Date(Date.now() + PENDING_ACTION_TTL_MS),
        },
      });

      await replyLineMessages(
        'SALES_OA',
        replyToken,
        [
          createConfirmOverwriteFlex({
            pendingActionId: pending.id,
            displayDate: parsed.displayDate,
            newTotal: parsed.grandTotal,
            existingTotal,
          }) as unknown as LineMessageObject,
        ],
        'dm_confirm_overwrite_prompt'
      );
      return;
    }

    // Brand-new date -> persist & send batched Reply (0 quota!) + 1 batched Group Push
    await persistAndDispatchParsedSales({
      parsed,
      branches: branchConfigs,
      isUpdate: false,
      replyToken,
      lineUserId: userId,
      appUserId: dmAuth.appUserId,
      username: dmAuth.username,
      triggerSource: 'line_chat_submit',
    });
  }
}

export async function POST(request: Request) {
  const channelSecret = process.env.LINE_SALES_CHANNEL_SECRET?.trim();
  if (!channelSecret) {
    console.error('[LINE Sales Webhook] LINE_SALES_CHANNEL_SECRET is not configured.');
    return NextResponse.json(
      { success: false, error: 'Webhook secret not configured' },
      { status: 500 }
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get('x-line-signature');

  if (!verifyLineSignature(rawBody, signature, channelSecret)) {
    return NextResponse.json(
      { success: false, error: 'Invalid X-Line-Signature' },
      { status: 401 }
    );
  }

  let body: { events?: LineWebhookEventPayload[] };
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const events = body.events || [];
  if (events.length === 0) {
    // LINE Webhook Verify sends an empty events array
    return NextResponse.json({ status: 'ok' });
  }

  for (const event of events) {
    // Idempotency check via LineWebhookEvent(webhookEventId)
    if (event.webhookEventId) {
      try {
        await prisma.lineWebhookEvent.create({
          data: {
            webhookEventId: event.webhookEventId,
            oaType: 'SALES_OA',
          },
        });
      } catch (err: unknown) {
        const code = (err as { code?: string })?.code;
        if (code === 'P2002') {
          // Redelivered duplicate event — skip cleanly
          continue;
        }
        console.error('[LINE Webhook Dedup Error]', err);
      }
    }

    try {
      if (event.type === 'join' && event.replyToken && event.source?.groupId) {
        await replyLineMessages(
          'SALES_OA',
          event.replyToken,
          [
            {
              type: 'text',
              text:
                `🍗 สวัสดีค่ะ! บอทบันทึกยอดขายร้านผมขอทอด เข้าร่วมกลุ่มเรียบร้อยแล้วนะคะ ✨\n\n` +
                `📌 Group ID ของกลุ่มนี้คือ:\n${event.source.groupId}\n\n` +
                `(นำรหัสนี้ไปตั้งค่าใน LINE_SALES_REPORT_GROUP_ID เพื่อให้บอทส่งสรุปยอดขายเข้ากลุ่มนี้ได้ทันทีค่ะ)`,
            },
          ],
          'event_join_group'
        );
      } else if (event.type === 'postback' && event.replyToken && event.postback?.data) {
        const params = new URLSearchParams(event.postback.data);
        const action = params.get('action');
        const id = params.get('id') || undefined;
        const userId = event.source?.userId;

        if (userId && (action === 'confirm_sales' || action === 'cancel_sales')) {
          const dmAuth = await resolveDmAuth(userId);
          if (dmAuth.role !== 'ADMIN') {
            await replyLineMessages(
              'SALES_OA',
              event.replyToken,
              [{ type: 'text', text: '🔒 เฉพาะผู้ดูแลระบบ (Admin) เท่านั้นที่ยืนยันการแก้ไขยอดขายได้ค่ะ' }],
              'postback_unauthorized'
            );
            continue;
          }

          if (action === 'confirm_sales') {
            const branches = await loadActiveBranchConfigs();
            await handleConfirmPendingSales({
              pendingActionId: id,
              lineUserId: userId,
              replyToken: event.replyToken,
              branches,
              appUserId: dmAuth.appUserId,
              username: dmAuth.username,
            });
          } else {
            await handleCancelPendingSales({
              pendingActionId: id,
              lineUserId: userId,
              replyToken: event.replyToken,
            });
          }
        }
      } else if (event.type === 'message' && event.message?.type === 'text') {
        await handleTextEvent(event, request);
      }
    } catch (err) {
      console.error('[LINE Sales Webhook Event Error]', err);
    }
  }

  return NextResponse.json({ status: 'ok' });
}
