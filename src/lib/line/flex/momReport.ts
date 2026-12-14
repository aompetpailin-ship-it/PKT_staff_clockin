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

export interface MoMBranchData {
  slug: string;
  nameTh: string;
  reportGroup?: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  currTotal: number;
  prevTotal: number;
  currChannels: Record<string, number>;
  prevChannels: Record<string, number>;
  channelOrder?: string[];
}

export interface MoMReportInput {
  currMonth: number; // 1-12
  currYear: number;  // 4-digit CE
  prevMonth: number; // 1-12
  prevYear: number;  // 4-digit CE
  endDay: number;    // Like-for-like cutoff day (1..endDay)
  branches: MoMBranchData[];
}

export interface MoMReportFlexBundle {
  card1: FlexMessageObject;
  /** Admin Card 2 (includes 4-branch Top Growth & 4-branch Total) */
  card2Admin: FlexMessageObject;
  /** Partner Card 2 (STRICTLY strips 4-branch Total & B1/B2 Top Growth — zero privacy leak!) */
  card2Partner: FlexMessageObject;
  adminMessages: FlexMessageObject[];
  partnerMessages: FlexMessageObject[];
}

function getChannelDisplayLabel(channelKey: string): string {
  return DAILY_SALES_CHANNEL_LABELS[channelKey as DailySalesChannelCode] || channelKey;
}

function calcGrowthPct(curr: number, prev: number): number {
  if (prev > 0) return ((curr - prev) / prev) * 100;
  return curr > 0 ? 100 : 0;
}

function buildBranchMoMBox(
  branch: MoMBranchData,
  currMonthName: string,
  prevMonthName: string
): Record<string, unknown> {
  const cTot = branch.currTotal;
  const pTot = branch.prevTotal;
  const diff = cTot - pTot;
  const pct = calcGrowthPct(cTot, pTot);
  const isUp = diff >= 0;
  const statusColor = isUp ? '#2E7D32' : '#C62828';
  const badgeBg = isUp ? '#E8F5E9' : '#FFEBEE';
  const icon = isUp ? '▲' : '▼';
  const sign = isUp ? '+' : '';

  const channelKeys =
    branch.channelOrder && branch.channelOrder.length > 0
      ? branch.channelOrder
      : Array.from(
          new Set([
            ...Object.keys(branch.currChannels),
            ...Object.keys(branch.prevChannels),
          ])
        );

  const chBoxes = channelKeys.map((chKey) => {
    const cCh = branch.currChannels[chKey] || 0;
    const pCh = branch.prevChannels[chKey] || 0;
    const chDiff = cCh - pCh;
    const chPct = calcGrowthPct(cCh, pCh);
    const chIsUp = chDiff >= 0;
    const chColor = chIsUp ? '#2E7D32' : '#C62828';
    const chSign = chIsUp ? '+' : '';

    return {
      type: 'box',
      layout: 'horizontal',
      contents: [
        { type: 'text', text: `• ${getChannelDisplayLabel(chKey)}`, size: 'xs', color: '#555555', flex: 4 },
        { type: 'text', text: `${formatThbNumber(cCh)} ฿`, size: 'xs', color: '#222222', weight: 'bold', align: 'end', flex: 3 },
        { type: 'text', text: `(${chSign}${chPct.toFixed(1)}%)`, size: 'xxs', color: chColor, weight: 'bold', align: 'end', flex: 3 },
      ],
    };
  });

  return {
    type: 'box',
    layout: 'vertical',
    backgroundColor: '#FFFFFF',
    borderColor: '#E0E0E0',
    borderWidth: '1px',
    cornerRadius: '12px',
    paddingAll: '14px',
    margin: 'md',
    contents: [
      {
        type: 'box',
        layout: 'horizontal',
        contents: [
          { type: 'text', text: `🍗 สาขา${branch.nameTh}`, weight: 'bold', size: 'md', color: '#1A365D', flex: 1 },
          {
            type: 'box',
            layout: 'horizontal',
            backgroundColor: badgeBg,
            cornerRadius: '6px',
            paddingStart: '8px',
            paddingEnd: '8px',
            paddingTop: '2px',
            paddingBottom: '2px',
            contents: [
              { type: 'text', text: `${icon} ${sign}${pct.toFixed(1)}%`, size: 'xs', color: statusColor, weight: 'bold' },
            ],
          },
        ],
      },
      {
        type: 'box',
        layout: 'horizontal',
        margin: 'md',
        contents: [
          {
            type: 'box',
            layout: 'vertical',
            flex: 5,
            contents: [
              { type: 'text', text: `เดือน ${currMonthName}`, size: 'xxs', color: '#718096' },
              { type: 'text', text: `${formatThbNumber(cTot)} ฿`, size: 'lg', weight: 'bold', color: '#2D3748' },
            ],
          },
          {
            type: 'box',
            layout: 'vertical',
            flex: 5,
            contents: [
              { type: 'text', text: `เทียบ ${prevMonthName}`, size: 'xxs', color: '#718096', align: 'end' },
              { type: 'text', text: `${formatThbNumber(pTot)} ฿`, size: 'sm', color: '#A0AEC0', align: 'end', margin: 'xs' },
            ],
          },
        ],
      },
      {
        type: 'box',
        layout: 'horizontal',
        margin: 'xs',
        contents: [
          { type: 'text', text: 'ส่วนต่างยอดขาย:', size: 'xs', color: '#718096' },
          { type: 'text', text: `${sign}${formatThbNumber(diff)} ฿`, size: 'xs', weight: 'bold', color: statusColor, align: 'end' },
        ],
      },
      { type: 'separator', margin: 'sm', color: '#EDF2F7' },
      {
        type: 'text',
        text: '📊 เจาะลึกรายช่องทาง (เทียบเดือนก่อน):',
        size: 'xxs',
        color: '#718096',
        weight: 'bold',
        margin: 'sm',
      },
      {
        type: 'box',
        layout: 'vertical',
        spacing: 'xs',
        margin: 'xs',
        contents: chBoxes,
      },
    ],
  };
}

/**
 * Builds MoM Growth Deep-Dive Flex Messages.
 *
 * Fixes both legacy Code.gs bugs:
 * 1. Code.gs:1797 bug: Top Growth uses its own sign (`topSign`) instead of 4-branch `allSign`.
 * 2. Code.gs:1782-1810 privacy leak: `card2Partner` strictly omits 4-branch totals and
 *    Ladprao/Thepharak Top Growth so Partner group never sees B1/B2 performance.
 */
export function buildMoMReportFlexMessages(
  input: MoMReportInput
): MoMReportFlexBundle {
  const currMonthName = THAI_MONTHS_SHORT[input.currMonth] || '';
  const prevMonthName = THAI_MONTHS_SHORT[input.prevMonth] || '';
  const periodText = `1-${input.endDay} ${currMonthName} vs 1-${input.endDay} ${prevMonthName}`;

  const isPartnerBranch = (b: MoMBranchData): boolean =>
    b.reportGroup === 'PARTNER_GROUP' ||
    b.slug === 'muangthong' ||
    b.slug === 'pinklao' ||
    b.nameTh === 'เมืองทอง' ||
    b.nameTh === 'ปิ่นเกล้า';

  const group1 = input.branches.filter((b) => !isPartnerBranch(b));
  const group2 = input.branches.filter((b) => isPartnerBranch(b));

  const group1Label = group1.map((b) => b.nameTh).join(' & ') || 'ลาดพร้าว & เทพรักษ์';
  const group2Label = group2.map((b) => b.nameTh).join(' & ') || 'เมืองทอง & ปิ่นเกล้า';

  // Executive 4-branch summary (Admin-only)
  let topBranch = '-';
  let topGrowthPct = -Infinity;
  let allCurrTotal = 0;
  let allPrevTotal = 0;

  for (const b of input.branches) {
    allCurrTotal += b.currTotal;
    allPrevTotal += b.prevTotal;
    const gPct = calcGrowthPct(b.currTotal, b.prevTotal);
    if (gPct > topGrowthPct) {
      topGrowthPct = gPct;
      topBranch = b.nameTh;
    }
  }
  if (topGrowthPct === -Infinity) topGrowthPct = 0;

  const topSign = topGrowthPct >= 0 ? '+' : '';
  const topColor = topGrowthPct >= 0 ? '#2E7D32' : '#C62828';

  const allDiff = allCurrTotal - allPrevTotal;
  const allPct = calcGrowthPct(allCurrTotal, allPrevTotal);
  const allSign = allDiff >= 0 ? '+' : '';

  const buildHeader = (subtitle: string, partLabel: string): Record<string, unknown> => ({
    type: 'box',
    layout: 'vertical',
    background: {
      type: 'linearGradient',
      angle: '135deg',
      startColor: '#1A365D',
      endColor: '#2B6CB0',
    },
    paddingAll: '16px',
    contents: [
      {
        type: 'box',
        layout: 'horizontal',
        contents: [
          { type: 'text', text: 'ร้านผมขอทอด 🍗', color: '#FEFCBF', size: 'xs', weight: 'bold' },
          { type: 'text', text: partLabel, color: '#FFFFFF', size: 'xs', align: 'end' },
        ],
      },
      {
        type: 'text',
        text: 'อัตราการเติบโตเทียบเดือนก่อน',
        color: '#FFFFFF',
        weight: 'bold',
        size: 'lg',
        margin: 'xs',
      },
      {
        type: 'text',
        text: `📍 ${subtitle} | 📅 ${periodText}`,
        color: '#E2E8F0',
        size: 'xs',
        margin: 'xs',
      },
    ],
  });

  const bubble1: FlexBubble = {
    type: 'bubble',
    size: 'mega',
    header: buildHeader(group1Label, 'วิเคราะห์ MoM (1/2)'),
    body: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#F7FAFC',
      paddingAll: '14px',
      contents: group1.map((b) => buildBranchMoMBox(b, currMonthName, prevMonthName)),
    },
  };

  const partnerBranchBoxes = group2.map((b) =>
    buildBranchMoMBox(b, currMonthName, prevMonthName)
  );

  // Admin Card 2: includes 4-branch Top Growth & 4-branch Total
  const adminSummaryBox: Record<string, unknown> = {
    type: 'box',
    layout: 'vertical',
    backgroundColor: '#EDF2F7',
    borderColor: '#CBD5E0',
    borderWidth: '1px',
    cornerRadius: '10px',
    paddingAll: '12px',
    margin: 'lg',
    contents: [
      {
        type: 'box',
        layout: 'horizontal',
        contents: [
          { type: 'text', text: '🏆 Top Growth:', size: 'xs', color: '#2D3748', weight: 'bold', flex: 4 },
          {
            type: 'text',
            text: `สาขา${topBranch} (${topSign}${topGrowthPct.toFixed(1)}%) 🚀`,
            size: 'xs',
            color: topColor,
            weight: 'bold',
            align: 'end',
            flex: 6,
          },
        ],
      },
      {
        type: 'box',
        layout: 'horizontal',
        margin: 'xs',
        contents: [
          { type: 'text', text: '🌐 รวม 4 สาขา:', size: 'xs', color: '#2D3748', weight: 'bold', flex: 4 },
          {
            type: 'text',
            text: `${formatThbNumber(allCurrTotal)} ฿ (${allSign}${allPct.toFixed(1)}%)`,
            size: 'xs',
            color: '#1A365D',
            weight: 'bold',
            align: 'end',
            flex: 6,
          },
        ],
      },
    ],
  };

  const bubble2Admin: FlexBubble = {
    type: 'bubble',
    size: 'mega',
    header: buildHeader(group2Label, 'วิเคราะห์ MoM (2/2)'),
    body: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#F7FAFC',
      paddingAll: '14px',
      contents: [...partnerBranchBoxes, adminSummaryBox],
    },
  };

  // Partner Card 2: ONLY Muangthong & Pinklao — zero 4-branch totals or B1/B2 Top Growth
  const bubble2Partner: FlexBubble = {
    type: 'bubble',
    size: 'mega',
    header: buildHeader(group2Label, 'วิเคราะห์ MoM'),
    body: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#F7FAFC',
      paddingAll: '14px',
      contents: partnerBranchBoxes,
    },
  };

  const card1: FlexMessageObject = {
    type: 'flex',
    altText: `📈 เปรียบเทียบยอดขาย MoM: ${group1Label} (${periodText})`,
    contents: bubble1,
  };

  const card2Admin: FlexMessageObject = {
    type: 'flex',
    altText: `📈 เปรียบเทียบยอดขาย MoM: ${group2Label} (${periodText})`,
    contents: bubble2Admin,
  };

  const card2Partner: FlexMessageObject = {
    type: 'flex',
    altText: `📈 เปรียบเทียบยอดขาย MoM: ${group2Label} (${periodText})`,
    contents: bubble2Partner,
  };

  return {
    card1,
    card2Admin,
    card2Partner,
    adminMessages: [card1, card2Admin],
    partnerMessages: [card2Partner],
  };
}
