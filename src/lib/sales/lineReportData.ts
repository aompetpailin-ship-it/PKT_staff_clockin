import { prisma } from '@/lib/prisma';
import { getThaiDateStr } from '@/lib/dateUtils';
import { roundMoney, toMoneyNumber } from '@/lib/money';
import {
  BranchSalesParserConfig,
  DailySalesChannelCode,
  DEFAULT_BRANCH_PARSER_CONFIGS,
  isoToDisplayDate,
  normalizeChannelCode,
} from '@/lib/sales/parser';
import {
  buildDailySummaryFlexMessages,
  DailySalesBranchSummary,
  DailySummaryFlexBundle,
} from '@/lib/line/flex/dailySales';
import {
  buildPeriodicReportFlexMessages,
  computePeriodicBranchStats,
  getLastDayOfMonth,
  getPeriodRange,
  getPreviousMonthPeriodRange,
  PeriodicBranchData,
  PeriodicReportFlexBundle,
  PeriodicReportType,
  resolveAutoPeriodicReportType,
} from '@/lib/line/flex/periodicSales';
import {
  buildMoMReportFlexMessages,
  MoMBranchData,
  MoMReportFlexBundle,
} from '@/lib/line/flex/momReport';
import {
  buildCelebrationCarousel,
  NewHighRecord,
  partitionNewHighsForAudience,
} from '@/lib/line/flex/celebration';
import {
  LineMessageObject,
  LineSendResult,
  multicastLineMessages,
  pushLineMessages,
  replyLineMessages,
} from '@/lib/line/client';

export interface ActiveBranchConfig extends BranchSalesParserConfig {
  id: string;
  code: string;
  name: string;
  reportGroup: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  lineGroupId: string | null;
  status: string;
  sortOrder: number;
}

const DEFAULT_CONFIG_BY_SLUG = new Map(
  DEFAULT_BRANCH_PARSER_CONFIGS.map((c) => [c.slug, c])
);

function inferBranchSlug(branch: { slug?: string | null; code: string; name: string }): string {
  if (branch.slug) return branch.slug.toLowerCase();
  const code = branch.code.toUpperCase();
  if (code.includes('B1') || branch.name.includes('ลาดพร้าว')) return 'ladprao';
  if (code.includes('B2') || branch.name.includes('เทพรักษ์')) return 'thepharak';
  if (code.includes('B3') || branch.name.includes('เมืองทอง')) return 'muangthong';
  if (code.includes('B4') || branch.name.includes('ปิ่นเกล้า')) return 'pinklao';
  return branch.code.toLowerCase();
}

function inferBranchNameTh(branch: { displayNameTh?: string | null; name: string }, slug: string): string {
  if (branch.displayNameTh && branch.displayNameTh.trim()) {
    return branch.displayNameTh.trim();
  }
  const fallback = DEFAULT_CONFIG_BY_SLUG.get(slug);
  if (fallback) return fallback.nameTh;
  return branch.name.replace(/^สาขา\s*/, '').trim() || branch.name;
}

function parseBranchChannelsJson(raw: unknown, slug: string): DailySalesChannelCode[] {
  if (Array.isArray(raw) && raw.length > 0) {
    const parsed = raw
      .map((item) => normalizeChannelCode(String(item)))
      .filter((c): c is DailySalesChannelCode => c !== null);
    if (parsed.length > 0) {
      return Array.from(new Set(parsed));
    }
  }
  return DEFAULT_CONFIG_BY_SLUG.get(slug)?.channels || ['storefront', 'lineman', 'grab'];
}

/**
 * Loads all active branches from PostgreSQL in canonical display order with parsed salesChannels.
 */
export async function loadActiveBranchConfigs(): Promise<ActiveBranchConfig[]> {
  const rows = await prisma.branch.findMany({
    where: { status: { not: 'INACTIVE' } },
    orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
  });

  return rows.map((b) => {
    const slug = inferBranchSlug(b);
    const nameTh = inferBranchNameTh(b, slug);
    const channels = parseBranchChannelsJson(b.salesChannels, slug);
    const defaultCfg = DEFAULT_CONFIG_BY_SLUG.get(slug);
    const reportGroup: 'ADMIN_ONLY' | 'PARTNER_GROUP' =
      b.reportGroup === 'PARTNER_GROUP'
        ? 'PARTNER_GROUP'
        : b.reportGroup === 'ADMIN_ONLY'
        ? 'ADMIN_ONLY'
        : defaultCfg?.reportGroup || 'ADMIN_ONLY';

    return {
      id: b.id,
      code: b.code,
      name: b.name,
      slug,
      nameTh,
      aliases: [b.name, b.code].filter((a) => a && a !== nameTh),
      channels,
      reportGroup,
      lineGroupId: b.lineGroupId,
      status: b.status,
      sortOrder: b.sortOrder,
    };
  });
}

export async function resolveSalesReportGroupId(
  branches?: ActiveBranchConfig[]
): Promise<string | null> {
  const envGroup =
    process.env.LINE_SALES_REPORT_GROUP_ID?.trim() ||
    process.env.LINE_REPORT_GROUP_ID?.trim();
  if (envGroup) return envGroup;

  const list = branches || (await loadActiveBranchConfigs());
  const partnerWithGroup = list.find(
    (b) => b.reportGroup === 'PARTNER_GROUP' && b.lineGroupId
  );
  return partnerWithGroup?.lineGroupId?.trim() || null;
}

export async function resolveSalesAdminLineUserIds(): Promise<string[]> {
  const envRaw =
    process.env.LINE_SALES_ADMIN_USER_IDS ||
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
}

function buildOrderedChannelMap(
  branch: ActiveBranchConfig,
  dbChannels: Array<{ channelCode: string; amount: unknown }>
): Record<string, number> {
  const map: Record<string, number> = {};
  for (const ch of branch.channels) {
    map[ch] = 0;
  }
  for (const row of dbChannels) {
    const code = normalizeChannelCode(row.channelCode) || row.channelCode;
    const amt = toMoneyNumber(row.amount as Parameters<typeof toMoneyNumber>[0]);
    if (code in map || amt > 0) {
      map[code] = roundMoney((map[code] || 0) + amt);
    }
  }
  return map;
}

/**
 * Queries DailySales + DailySalesChannel for a specific date (or latest recorded date)
 * and builds the 2-Card Daily Sales Flex Bundle.
 */
export async function getDailyReportBundle(
  specificDateStr?: string
): Promise<{ dateStr: string; bundle: DailySummaryFlexBundle } | null> {
  const branches = await loadActiveBranchConfigs();
  if (branches.length === 0) return null;

  let targetDate = specificDateStr;
  if (!targetDate) {
    const todayIso = getThaiDateStr();
    const todayExists = await prisma.dailySales.findFirst({
      where: { dateStr: todayIso },
      select: { dateStr: true },
    });
    if (todayExists) {
      targetDate = todayIso;
    } else {
      const latest = await prisma.dailySales.findFirst({
        orderBy: { dateStr: 'desc' },
        select: { dateStr: true },
      });
      if (!latest) return null;
      targetDate = latest.dateStr;
    }
  }

  const salesRows = await prisma.dailySales.findMany({
    where: { dateStr: targetDate },
    include: { channels: true },
  });

  if (salesRows.length === 0) return null;

  const salesByBranchId = new Map(salesRows.map((s) => [s.branchId, s]));

  const summaries: DailySalesBranchSummary[] = branches.map((b) => {
    const row = salesByBranchId.get(b.id);
    const channels = buildOrderedChannelMap(b, row?.channels || []);
    const total = row ? toMoneyNumber(row.totalSales) : 0;
    return {
      slug: b.slug,
      nameTh: b.nameTh,
      reportGroup: b.reportGroup,
      total,
      channels,
    };
  });

  const bundle = buildDailySummaryFlexMessages({
    dateStr: targetDate,
    displayDate: isoToDisplayDate(targetDate),
    branches: summaries,
    isUpdated: false,
  });

  return { dateStr: targetDate, bundle };
}

/**
 * Queries Periodic Sales (10-day, 20-day, current, monthly, prev/custom month)
 * with Smart Month-Transition Auto-Fallback when current month has 0 rows.
 */
export async function getPeriodicReportBundle(options: {
  reportType: PeriodicReportType;
  month?: number;
  year?: number;
  allowAutoFallback?: boolean;
}): Promise<{ periodTitle: string; bundle: PeriodicReportFlexBundle } | null> {
  const branches = await loadActiveBranchConfigs();
  if (branches.length === 0) return null;

  let period = getPeriodRange({
    reportType: options.reportType,
    month: options.month,
    year: options.year,
  });

  let rows = await prisma.dailySales.findMany({
    where: {
      dateStr: {
        gte: period.startDateStr,
        lte: period.endDateStr,
      },
    },
    include: { channels: true },
  });

  // Smart Month-Transition Auto-Fallback (e.g. morning of the 1st before any new-month sales)
  const allowFallback = options.allowAutoFallback !== false && !options.month;
  if (rows.length === 0 && allowFallback) {
    const prevPeriod = getPreviousMonthPeriodRange(period, true);
    const prevRows = await prisma.dailySales.findMany({
      where: {
        dateStr: {
          gte: prevPeriod.startDateStr,
          lte: prevPeriod.endDateStr,
        },
      },
      include: { channels: true },
    });
    if (prevRows.length > 0) {
      period = prevPeriod;
      rows = prevRows;
    }
  }

  if (rows.length === 0) return null;

  const branchAgg = new Map<
    string,
    { total: number; channels: Record<string, number>; dailyTotals: Record<string, number> }
  >();

  for (const b of branches) {
    const chMap: Record<string, number> = {};
    for (const ch of b.channels) chMap[ch] = 0;
    branchAgg.set(b.id, { total: 0, channels: chMap, dailyTotals: {} });
  }

  for (const row of rows) {
    const agg = branchAgg.get(row.branchId);
    if (!agg) continue;

    const rowTotal = toMoneyNumber(row.totalSales);
    agg.total = roundMoney(agg.total + rowTotal);
    agg.dailyTotals[row.dateStr] = roundMoney((agg.dailyTotals[row.dateStr] || 0) + rowTotal);

    for (const ch of row.channels) {
      const code = normalizeChannelCode(ch.channelCode) || ch.channelCode;
      const amt = toMoneyNumber(ch.amount);
      if (code in agg.channels || amt > 0) {
        agg.channels[code] = roundMoney((agg.channels[code] || 0) + amt);
      }
    }
  }

  const branchData: PeriodicBranchData[] = branches.map((b) => {
    const agg = branchAgg.get(b.id)!;
    return {
      slug: b.slug,
      nameTh: b.nameTh,
      reportGroup: b.reportGroup,
      total: agg.total,
      channels: agg.channels,
      stats: computePeriodicBranchStats(agg.dailyTotals),
    };
  });

  const bundle = buildPeriodicReportFlexMessages({
    period,
    branches: branchData,
  });

  return { periodTitle: period.periodTitle, bundle };
}

/**
 * Queries like-for-like Month-over-Month (1..endDay) sales across all branches
 * with Smart Month-Transition Auto-Fallback.
 */
export async function getMoMReportBundle(options: {
  month?: number;
  year?: number;
} = {}): Promise<MoMReportFlexBundle | null> {
  const branches = await loadActiveBranchConfigs();
  if (branches.length === 0) return null;

  const todayIso = getThaiDateStr();
  const todayYear = parseInt(todayIso.slice(0, 4), 10);
  const todayMonth = parseInt(todayIso.slice(5, 7), 10);
  const todayDay = parseInt(todayIso.slice(8, 10), 10);

  let currYear = options.year ?? todayYear;
  let currMonth = options.month ?? todayMonth;

  const findMonthSales = async (y: number, m: number) => {
    const prefix = `${y}-${String(m).padStart(2, '0')}`;
    return prisma.dailySales.findMany({
      where: { dateStr: { startsWith: prefix } },
      include: { channels: true },
    });
  };

  let currRows = await findMonthSales(currYear, currMonth);

  // Smart Auto-Fallback: if current month has 0 records and user didn't pick a custom month
  if (!options.month && currRows.length === 0) {
    const shiftedMonth = currMonth === 1 ? 12 : currMonth - 1;
    const shiftedYear = currMonth === 1 ? currYear - 1 : currYear;
    const shiftedRows = await findMonthSales(shiftedYear, shiftedMonth);
    if (shiftedRows.length > 0) {
      currMonth = shiftedMonth;
      currYear = shiftedYear;
      currRows = shiftedRows;
    }
  }

  const prevMonth = currMonth === 1 ? 12 : currMonth - 1;
  const prevYear = currMonth === 1 ? currYear - 1 : currYear;
  const prevRows = await findMonthSales(prevYear, prevMonth);

  if (currRows.length === 0 && prevRows.length === 0) return null;

  let maxDayRecorded = 0;
  for (const r of currRows) {
    const d = parseInt(r.dateStr.slice(8, 10), 10);
    if (d > maxDayRecorded) maxDayRecorded = d;
  }

  const lastDayOfCurr = getLastDayOfMonth(currYear, currMonth);
  const endDay =
    maxDayRecorded > 0 ? maxDayRecorded : options.month ? lastDayOfCurr : todayDay;

  const initMap = () => {
    const m = new Map<string, { total: number; channels: Record<string, number> }>();
    for (const b of branches) {
      const chMap: Record<string, number> = {};
      for (const ch of b.channels) chMap[ch] = 0;
      m.set(b.id, { total: 0, channels: chMap });
    }
    return m;
  };

  const currMap = initMap();
  const prevMap = initMap();

  const accumulate = (
    target: Map<string, { total: number; channels: Record<string, number> }>,
    rows: typeof currRows
  ) => {
    for (const row of rows) {
      const d = parseInt(row.dateStr.slice(8, 10), 10);
      if (d < 1 || d > endDay) continue;
      const agg = target.get(row.branchId);
      if (!agg) continue;

      agg.total = roundMoney(agg.total + toMoneyNumber(row.totalSales));
      for (const ch of row.channels) {
        const code = normalizeChannelCode(ch.channelCode) || ch.channelCode;
        const amt = toMoneyNumber(ch.amount);
        if (code in agg.channels || amt > 0) {
          agg.channels[code] = roundMoney((agg.channels[code] || 0) + amt);
        }
      }
    }
  };

  accumulate(currMap, currRows);
  accumulate(prevMap, prevRows);

  const momBranches: MoMBranchData[] = branches.map((b) => ({
    slug: b.slug,
    nameTh: b.nameTh,
    reportGroup: b.reportGroup,
    currTotal: currMap.get(b.id)?.total || 0,
    prevTotal: prevMap.get(b.id)?.total || 0,
    currChannels: currMap.get(b.id)?.channels || {},
    prevChannels: prevMap.get(b.id)?.channels || {},
    channelOrder: b.channels,
  }));

  return buildMoMReportFlexMessages({
    currMonth,
    currYear,
    prevMonth,
    prevYear,
    endDay,
    branches: momBranches,
  });
}

/**
 * Returns historical all-time maximum daily sales per branch slug, excluding excludeDateStr.
 * Fixes legacy Code.gs normalizeDate() year-stripping bug via canonical ISO YYYY-MM-DD comparison.
 */
export async function getHistoricalMaxByBranchSlug(
  excludeDateStr: string,
  branches?: ActiveBranchConfig[]
): Promise<Record<string, number>> {
  const list = branches || (await loadActiveBranchConfigs());
  const slugById = new Map(list.map((b) => [b.id, b.slug]));

  const grouped = await prisma.dailySales.groupBy({
    by: ['branchId'],
    where: {
      dateStr: { not: excludeDateStr },
    },
    _max: {
      totalSales: true,
    },
  });

  const maxBySlug: Record<string, number> = {};
  for (const row of grouped) {
    const slug = slugById.get(row.branchId);
    if (!slug) continue;
    maxBySlug[slug] = toMoneyNumber(row._max.totalSales);
  }
  return maxBySlug;
}

/**
 * Returns existing sales data for all active branches on a given dateStr, plus PayrollPeriodLock status.
 */
export async function getExistingSalesForDate(dateStr: string) {
  const monthYear = dateStr.slice(0, 7);
  const [branches, existingSales, locks] = await Promise.all([
    loadActiveBranchConfigs(),
    prisma.dailySales.findMany({
      where: { dateStr },
      include: { channels: true },
    }),
    prisma.payrollPeriodLock.findMany({
      where: {
        monthYear,
        status: 'LOCKED',
      },
      select: {
        id: true,
        branchId: true,
        monthYear: true,
        lockedAt: true,
      },
    }),
  ]);

  const salesByBranchId = new Map(existingSales.map((s) => [s.branchId, s]));
  const globalLocked = locks.some((l) => l.branchId === null);
  const lockedBranchIds = new Set(
    locks.map((l) => l.branchId).filter((id): id is string => Boolean(id))
  );

  const branchEntries = branches.map((b) => {
    const row = salesByBranchId.get(b.id);
    const channels = buildOrderedChannelMap(b, row?.channels || []);
    return {
      branchId: b.id,
      code: b.code,
      slug: b.slug,
      name: b.name,
      nameTh: b.nameTh,
      reportGroup: b.reportGroup,
      salesChannels: b.channels,
      exists: Boolean(row),
      totalSales: row ? toMoneyNumber(row.totalSales) : 0,
      staffCountOverride: row?.staffCountOverride ?? null,
      channels,
      isLocked: globalLocked || lockedBranchIds.has(b.id),
    };
  });

  return {
    dateStr,
    monthYear,
    hasExistingData: existingSales.length > 0,
    isMonthLocked: globalLocked || lockedBranchIds.size > 0,
    lockedBranchIds: Array.from(lockedBranchIds),
    branches: branchEntries,
  };
}

export interface DispatchSalesLineResult {
  adminResult: LineSendResult | null;
  groupResult: LineSendResult | null;
  includedPeriodicReport: PeriodicReportType | null;
  newHighCount: number;
}

/**
 * Single-Call Batching LINE Dispatcher:
 * Packs Daily Summary + Auto Periodic (days 10/20/month-end) + New High Celebration Carousel
 * into AT MOST ONE Reply/Push call per audience (max 5 message objects), slashing push quota!
 */
export async function dispatchSalesLineNotifications(params: {
  dateStr: string;
  branches: DailySalesBranchSummary[];
  isUpdate: boolean;
  newHighs: NewHighRecord[];
  sendToGroup: boolean;
  sendToAdmin: boolean;
  adminLineUserId?: string;
  replyToken?: string;
  triggerSource: string;
}): Promise<DispatchSalesLineResult> {
  const {
    dateStr,
    branches,
    isUpdate,
    newHighs,
    sendToGroup,
    sendToAdmin,
    adminLineUserId,
    replyToken,
    triggerSource,
  } = params;

  const displayDate = isoToDisplayDate(dateStr);
  const dailyBundle = buildDailySummaryFlexMessages({
    dateStr,
    displayDate,
    branches,
    isUpdated: isUpdate,
  });

  // Check if saved date is day 10, day 20, or last day of month -> build Periodic report
  const autoPeriodicType = resolveAutoPeriodicReportType(dateStr);
  let periodicBundle: PeriodicReportFlexBundle | null = null;
  if (autoPeriodicType) {
    const year = parseInt(dateStr.slice(0, 4), 10);
    const month = parseInt(dateStr.slice(5, 7), 10);
    const periodicRes = await getPeriodicReportBundle({
      reportType: autoPeriodicType,
      month,
      year,
      allowAutoFallback: false,
    });
    periodicBundle = periodicRes?.bundle ?? null;
  }

  const { adminNewHighs, partnerNewHighs } = partitionNewHighsForAudience(newHighs);
  const adminCelebration = buildCelebrationCarousel(adminNewHighs);
  const partnerCelebration = buildCelebrationCarousel(partnerNewHighs);

  // 1. Admin Audience Batch (max 4 message objects <= 5 LINE limit: daily1, daily2, periodicCarousel, celebrationCarousel)
  const adminBatch: LineMessageObject[] = [];
  if (dailyBundle.card1) adminBatch.push(dailyBundle.card1 as unknown as LineMessageObject);
  if (dailyBundle.card2) adminBatch.push(dailyBundle.card2 as unknown as LineMessageObject);
  if (periodicBundle) adminBatch.push(periodicBundle.adminCarousel as unknown as LineMessageObject);
  if (adminCelebration) adminBatch.push(adminCelebration as unknown as LineMessageObject);

  let adminResult: LineSendResult | null = null;
  if (adminBatch.length > 0) {
    if (replyToken) {
      // Submitting via LINE DM -> Reply API = 0 QUOTA!
      adminResult = await replyLineMessages(
        'SALES_OA',
        replyToken,
        adminBatch.slice(0, 5),
        `${triggerSource}_admin_reply`
      );
    } else if (sendToAdmin) {
      const targetIds = adminLineUserId
        ? [adminLineUserId]
        : await resolveSalesAdminLineUserIds();
      if (targetIds.length > 0) {
        adminResult = await multicastLineMessages('SALES_OA', targetIds, adminBatch.slice(0, 5), {
          triggerSource: `${triggerSource}_admin_push`,
          priority: isUpdate ? 'OPTIONAL' : 'STANDARD',
        });
      }
    }
  }

  // 2. Partner Group Audience Batch (max 3 message objects <= 5 LINE limit: daily2, periodic2, partnerCelebration)
  const partnerBatch: LineMessageObject[] = [];
  if (dailyBundle.card2) partnerBatch.push(dailyBundle.card2 as unknown as LineMessageObject);
  if (periodicBundle) partnerBatch.push(periodicBundle.card2 as unknown as LineMessageObject);
  if (partnerCelebration) partnerBatch.push(partnerCelebration as unknown as LineMessageObject);

  let groupResult: LineSendResult | null = null;
  if (sendToGroup && partnerBatch.length > 0) {
    const reportGroupId = await resolveSalesReportGroupId();
    if (reportGroupId) {
      groupResult = await pushLineMessages('SALES_OA', reportGroupId, partnerBatch.slice(0, 5), {
        triggerSource: `${triggerSource}_group_push`,
        priority: isUpdate ? 'STANDARD' : 'CRITICAL',
      });
    }
  }

  return {
    adminResult,
    groupResult,
    includedPeriodicReport: autoPeriodicType,
    newHighCount: newHighs.length,
  };
}
