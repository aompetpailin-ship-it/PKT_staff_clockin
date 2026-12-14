import { getThaiDateStr } from '@/lib/dateUtils';
import {
  DAILY_SALES_CHANNEL_LABELS,
  DailySalesChannelCode,
} from '@/lib/sales/parser';
import { THAI_MONTHS_SHORT } from '@/lib/sales/thaiMonthParser';
import {
  FlexBubble,
  FlexMessageObject,
  formatThbNumber,
} from '@/lib/line/flex/dailySales';

export type PeriodicReportType = '10days' | '20days' | 'current' | 'monthly';

export interface PeriodRangeInfo {
  reportType: PeriodicReportType;
  startDay: number;
  endDay: number;
  month: number; // 1-12
  year: number;  // 4-digit CE
  startDateStr: string;     // 'YYYY-MM-DD'
  endDateStr: string;       // 'YYYY-MM-DD'
  startDisplayDate: string; // 'DD/MM/YYYY'
  endDisplayDate: string;   // 'DD/MM/YYYY'
  periodTitle: string;
  isAutoFallback?: boolean;
}

export interface PeriodicBranchStats {
  maxDay: string;   // 'DD/MM' or '-'
  maxVal: number;
  minDay: string;   // 'DD/MM' or '-'
  minVal: number;
  avgVal: number;
  daysCount: number;
}

export interface PeriodicBranchData {
  slug: string;
  nameTh: string;
  reportGroup?: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  total: number;
  channels: Record<string, number>;
  stats: PeriodicBranchStats;
}

export interface PeriodicReportInput {
  period: PeriodRangeInfo;
  branches: PeriodicBranchData[];
}

export interface PeriodicReportFlexBundle {
  card1: FlexMessageObject;
  card2: FlexMessageObject;
  adminMessages: FlexMessageObject[];
  partnerMessages: FlexMessageObject[];
  /** Packs both bubbles into 1 Flex Carousel object for quota-efficient single-push batching */
  adminCarousel: FlexMessageObject;
}

export function getLastDayOfMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function isLastDayOfMonth(year: number, month: number, day: number): boolean {
  return day === getLastDayOfMonth(year, month);
}

/**
 * Determines whether a saved sales date ('YYYY-MM-DD') triggers an automatic periodic report:
 * day 10 -> '10days', day 20 -> '20days', last day of month (28/29/30/31) -> 'monthly'.
 */
export function resolveAutoPeriodicReportType(dateStr: string): PeriodicReportType | null {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10);
  const day = parseInt(m[3], 10);

  if (day === 10) return '10days';
  if (day === 20) return '20days';
  if (isLastDayOfMonth(year, month, day)) return 'monthly';
  return null;
}

/**
 * Computes date boundaries and Thai title for 10-day, 20-day, current (MTD), or full-month reports.
 * Always evaluates "today" in Asia/Bangkok (UTC+7).
 */
export function getPeriodRange(options: {
  reportType?: PeriodicReportType;
  month?: number;
  year?: number;
  referenceDate?: Date;
} = {}): PeriodRangeInfo {
  const todayIso = getThaiDateStr(options.referenceDate || new Date());
  const todayYear = parseInt(todayIso.slice(0, 4), 10);
  const todayMonth = parseInt(todayIso.slice(5, 7), 10);
  const todayDay = parseInt(todayIso.slice(8, 10), 10);

  const year = options.year ?? todayYear;
  const month = options.month ?? todayMonth;
  const isCurrentMonth = year === todayYear && month === todayMonth;
  const lastDay = getLastDayOfMonth(year, month);
  const effectiveDay = isCurrentMonth ? todayDay : lastDay;
  const monthName = THAI_MONTHS_SHORT[month] || '';

  let resolvedType: PeriodicReportType;
  if (options.reportType) {
    resolvedType = options.reportType;
  } else if (effectiveDay <= 10) {
    resolvedType = '10days';
  } else if (effectiveDay <= 20) {
    resolvedType = '20days';
  } else {
    resolvedType = 'monthly';
  }

  let startDay = 1;
  let endDay = lastDay;
  let periodTitle = '';

  switch (resolvedType) {
    case '10days':
      startDay = 1;
      endDay = 10;
      periodTitle = `สรุป 10 วัน (1 - 10 ${monthName})`;
      break;
    case '20days':
      startDay = 1;
      endDay = 20;
      periodTitle = `สรุป 20 วัน (1 - 20 ${monthName})`;
      break;
    case 'current':
      startDay = 1;
      endDay = effectiveDay;
      periodTitle = `สรุปถึงปัจจุบัน (1 - ${effectiveDay} ${monthName})`;
      break;
    case 'monthly':
    default:
      startDay = 1;
      endDay = lastDay;
      periodTitle = `สรุปรายเดือน (1 - ${lastDay} ${monthName})`;
      break;
  }

  const mm = String(month).padStart(2, '0');
  const startDd = String(startDay).padStart(2, '0');
  const endDd = String(endDay).padStart(2, '0');

  return {
    reportType: resolvedType,
    startDay,
    endDay,
    month,
    year,
    startDateStr: `${year}-${mm}-${startDd}`,
    endDateStr: `${year}-${mm}-${endDd}`,
    startDisplayDate: `${startDd}/${mm}/${year}`,
    endDisplayDate: `${endDd}/${mm}/${year}`,
    periodTitle,
  };
}

/**
 * Smart Month-Transition Auto-Fallback helper:
 * When the current month has zero recorded rows (e.g. morning of the 1st after 02:00 closing),
 * shifts cleanly to the previous month so users see actual data instead of 0 baht.
 */
export function getPreviousMonthPeriodRange(
  currentPeriod: PeriodRangeInfo,
  markAutoFallback = true
): PeriodRangeInfo {
  const prevMonth = currentPeriod.month === 1 ? 12 : currentPeriod.month - 1;
  const prevYear = currentPeriod.month === 1 ? currentPeriod.year - 1 : currentPeriod.year;
  const fallbackType: PeriodicReportType =
    currentPeriod.reportType === '10days' || currentPeriod.reportType === '20days'
      ? currentPeriod.reportType
      : 'monthly';

  const prev = getPeriodRange({
    reportType: fallbackType,
    month: prevMonth,
    year: prevYear,
  });

  if (markAutoFallback) {
    return {
      ...prev,
      periodTitle: `${prev.periodTitle} (อัตโนมัติ: เดือนใหม่ยังไม่มียอด)`,
      isAutoFallback: true,
    };
  }
  return prev;
}

/**
 * Computes max day, min day, average/day, and active days count from daily totals map.
 * Keys may be 'YYYY-MM-DD' or 'DD/MM'.
 */
export function computePeriodicBranchStats(
  dailyTotals: Record<string, number>
): PeriodicBranchStats {
  const entries = Object.entries(dailyTotals);
  if (entries.length === 0) {
    return {
      maxDay: '-',
      maxVal: 0,
      minDay: '-',
      minVal: 0,
      avgVal: 0,
      daysCount: 0,
    };
  }

  let maxDay = '-';
  let maxVal = -Infinity;
  let minDay = '-';
  let minVal = Infinity;
  let sum = 0;

  for (const [dateKey, val] of entries) {
    const label = /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
      ? `${dateKey.slice(8, 10)}/${dateKey.slice(5, 7)}`
      : dateKey;

    sum += val;
    if (val > maxVal) {
      maxVal = val;
      maxDay = label;
    }
    if (val < minVal) {
      minVal = val;
      minDay = label;
    }
  }

  const daysCount = entries.length;
  return {
    maxDay,
    maxVal: maxVal === -Infinity ? 0 : maxVal,
    minDay,
    minVal: minVal === Infinity ? 0 : minVal,
    avgVal: daysCount > 0 ? Math.round((sum / daysCount) * 100) / 100 : 0,
    daysCount,
  };
}

function getChannelDisplayLabel(channelKey: string): string {
  return DAILY_SALES_CHANNEL_LABELS[channelKey as DailySalesChannelCode] || channelKey;
}

function createPeriodicBranchBox(branch: PeriodicBranchData): Record<string, unknown> {
  const channelBoxes = Object.entries(branch.channels).map(([channelKey, amount]) => {
    const pct = branch.total > 0 ? ((amount / branch.total) * 100).toFixed(1) : '0.0';
    return {
      type: 'box',
      layout: 'horizontal',
      margin: 'sm',
      contents: [
        { type: 'text', text: getChannelDisplayLabel(channelKey), size: 'xs', color: '#666666', flex: 3 },
        { type: 'text', text: `${formatThbNumber(amount)} บ.`, size: 'xs', color: '#333333', align: 'end', flex: 3 },
        {
          type: 'box',
          layout: 'vertical',
          width: '55px',
          alignItems: 'flex-end',
          contents: [
            {
              type: 'text',
              text: `${pct}%`,
              size: 'xxs',
              color: '#1565C0',
              weight: 'bold',
            },
          ],
        },
      ],
    };
  });

  const statsBox =
    branch.stats && branch.stats.daysCount > 0
      ? [
          {
            type: 'box',
            layout: 'vertical',
            margin: 'sm',
            paddingAll: '8px',
            backgroundColor: '#FFFDE7',
            borderColor: '#FFF59D',
            borderWidth: '1px',
            cornerRadius: 'sm',
            contents: [
              {
                type: 'box',
                layout: 'horizontal',
                contents: [
                  { type: 'text', text: '🏆 ขายดีสุด:', size: 'xxs', color: '#2E7D32', weight: 'bold', flex: 3 },
                  {
                    type: 'text',
                    text: `${branch.stats.maxDay} (${formatThbNumber(branch.stats.maxVal)} ฿)`,
                    size: 'xxs',
                    color: '#1B5E20',
                    align: 'end',
                    weight: 'bold',
                    flex: 5,
                  },
                ],
              },
              {
                type: 'box',
                layout: 'horizontal',
                margin: 'xs',
                contents: [
                  { type: 'text', text: '📉 ขายน้อยสุด:', size: 'xxs', color: '#C62828', weight: 'bold', flex: 3 },
                  {
                    type: 'text',
                    text: `${branch.stats.minDay} (${formatThbNumber(branch.stats.minVal)} ฿)`,
                    size: 'xxs',
                    color: '#B71C1C',
                    align: 'end',
                    weight: 'bold',
                    flex: 5,
                  },
                ],
              },
              {
                type: 'box',
                layout: 'horizontal',
                margin: 'xs',
                contents: [
                  { type: 'text', text: '⚖️ เฉลี่ย/วัน:', size: 'xxs', color: '#E65100', weight: 'bold', flex: 3 },
                  {
                    type: 'text',
                    text: `${formatThbNumber(branch.stats.avgVal)} ฿/วัน (${branch.stats.daysCount} วัน)`,
                    size: 'xxs',
                    color: '#BF360C',
                    align: 'end',
                    weight: 'bold',
                    flex: 5,
                  },
                ],
              },
            ],
          },
        ]
      : [];

  return {
    type: 'box',
    layout: 'vertical',
    margin: 'lg',
    paddingAll: '14px',
    backgroundColor: '#FFFFFF',
    cornerRadius: 'md',
    borderColor: '#E3F2FD',
    borderWidth: '1px',
    contents: [
      {
        type: 'box',
        layout: 'horizontal',
        contents: [
          { type: 'text', text: `🍗 สาขา${branch.nameTh}`, weight: 'bold', size: 'sm', color: '#222222' },
          { type: 'text', text: `${formatThbNumber(branch.total)} ฿`, weight: 'bold', size: 'sm', color: '#0D47A1', align: 'end' },
        ],
      },
      ...statsBox,
      { type: 'separator', margin: 'sm', color: '#E0E0E0' },
      ...channelBoxes,
    ],
  };
}

/**
 * Builds Periodic Sales Report Flex Messages (10-day, 20-day, current, monthly, prev/custom month).
 * - Card 1: Ladprao & Thepharak (ADMIN_ONLY)
 * - Card 2: Muangthong & Pinklao (ADMIN + PARTNER_GROUP)
 * - adminCarousel: Single Flex Carousel message containing both cards for quota-saving Push batching
 */
export function buildPeriodicReportFlexMessages(
  input: PeriodicReportInput
): PeriodicReportFlexBundle {
  const { period, branches } = input;

  const isPartnerBranch = (b: PeriodicBranchData): boolean =>
    b.reportGroup === 'PARTNER_GROUP' ||
    b.slug === 'muangthong' ||
    b.slug === 'pinklao' ||
    b.nameTh === 'เมืองทอง' ||
    b.nameTh === 'ปิ่นเกล้า';

  const group1 = branches.filter((b) => !isPartnerBranch(b));
  const group2 = branches.filter((b) => isPartnerBranch(b));

  const group1Label = group1.map((b) => b.nameTh).join(' & ') || 'ลาดพร้าว & เทพรักษ์';
  const group2Label = group2.map((b) => b.nameTh).join(' & ') || 'เมืองทอง & ปิ่นเกล้า';
  const periodHeaderDate = `📅 ${period.startDisplayDate} - ${period.endDisplayDate}`;

  const bubble1: FlexBubble = {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#0D47A1',
      paddingAll: '18px',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: 'ร้านผมขอทอด 🍗', color: '#90CAF9', size: 'xs', weight: 'bold' },
            { type: 'text', text: 'สรุป (1/2)', color: '#FFFFFF', size: 'xs', align: 'end' },
          ],
        },
        {
          type: 'text',
          text: period.periodTitle,
          color: '#FFFFFF',
          weight: 'bold',
          size: 'md',
          wrap: true,
          margin: 'xs',
        },
        {
          type: 'text',
          text: `📍 ${group1Label}  |  ${periodHeaderDate}`,
          color: '#E3F2FD',
          size: 'xs',
          margin: 'xs',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#FAFAFA',
      paddingAll: '16px',
      contents: group1.map(createPeriodicBranchBox),
    },
  };

  const bubble2: FlexBubble = {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#0D47A1',
      paddingAll: '18px',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: 'ร้านผมขอทอด 🍗', color: '#90CAF9', size: 'xs', weight: 'bold' },
            { type: 'text', text: 'สรุป (2/2)', color: '#FFFFFF', size: 'xs', align: 'end' },
          ],
        },
        {
          type: 'text',
          text: period.periodTitle,
          color: '#FFFFFF',
          weight: 'bold',
          size: 'md',
          wrap: true,
          margin: 'xs',
        },
        {
          type: 'text',
          text: `📍 ${group2Label}  |  ${periodHeaderDate}`,
          color: '#E3F2FD',
          size: 'xs',
          margin: 'xs',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#FAFAFA',
      paddingAll: '16px',
      contents: [
        ...group2.map(createPeriodicBranchBox),
        {
          type: 'box',
          layout: 'horizontal',
          margin: 'lg',
          paddingAll: '10px',
          backgroundColor: '#E8F5E9',
          cornerRadius: 'md',
          justifyContent: 'center',
          contents: [
            {
              type: 'text',
              text: '📊 ข้อมูลสรุปสะสมจากระบบร้านผมขอทอด',
              size: 'xs',
              color: '#2E7D32',
              weight: 'bold',
              align: 'center',
            },
          ],
        },
      ],
    },
  };

  const card1: FlexMessageObject = {
    type: 'flex',
    altText: `📈 ${period.periodTitle}: ${group1Label}`,
    contents: bubble1,
  };

  const card2: FlexMessageObject = {
    type: 'flex',
    altText: `📈 ${period.periodTitle}: ${group2Label}`,
    contents: bubble2,
  };

  const adminCarousel: FlexMessageObject = {
    type: 'flex',
    altText: `📈 ${period.periodTitle} (4 สาขา)`,
    contents: {
      type: 'carousel',
      contents: [bubble1, bubble2],
    },
  };

  return {
    card1,
    card2,
    adminMessages: [card1, card2],
    partnerMessages: [card2],
    adminCarousel,
  };
}
