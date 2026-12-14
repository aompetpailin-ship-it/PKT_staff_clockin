import {
  DAILY_SALES_CHANNEL_LABELS,
  DailySalesChannelCode,
  isoToDisplayDate,
} from '@/lib/sales/parser';

export type FlexBubble = Record<string, unknown>;
export type FlexCarousel = {
  type: 'carousel';
  contents: FlexBubble[];
};

export interface FlexMessageObject {
  type: 'flex';
  altText: string;
  contents: FlexBubble | FlexCarousel;
}

export interface DailySalesBranchSummary {
  slug: string;
  nameTh: string;
  reportGroup?: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  total: number;
  channels: Record<string, number>;
}

export interface DailySalesReportInput {
  dateStr: string;       // Canonical 'YYYY-MM-DD' or 'DD/MM/YYYY'
  displayDate?: string;  // Optional pre-formatted 'DD/MM/YYYY'
  branches: DailySalesBranchSummary[];
  isUpdated?: boolean;
}

export interface DailySummaryFlexBundle {
  card1: FlexMessageObject | null;
  card2: FlexMessageObject | null;
  adminMessages: FlexMessageObject[];
  partnerMessages: FlexMessageObject[];
}

export function formatThbNumber(num: number): string {
  return Number(num || 0).toLocaleString('th-TH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function getChannelDisplayLabel(channelKey: string): string {
  return DAILY_SALES_CHANNEL_LABELS[channelKey as DailySalesChannelCode] || channelKey;
}

function createDailyBranchBox(branch: DailySalesBranchSummary): Record<string, unknown> {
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
              color: '#E65100',
              weight: 'bold',
            },
          ],
        },
      ],
    };
  });

  return {
    type: 'box',
    layout: 'vertical',
    margin: 'lg',
    paddingAll: '14px',
    backgroundColor: '#FFFFFF',
    cornerRadius: 'md',
    borderColor: '#EAEAEA',
    borderWidth: '1px',
    contents: [
      {
        type: 'box',
        layout: 'horizontal',
        contents: [
          { type: 'text', text: `🍗 สาขา${branch.nameTh}`, weight: 'bold', size: 'sm', color: '#222222' },
          { type: 'text', text: `${formatThbNumber(branch.total)} ฿`, weight: 'bold', size: 'sm', color: '#D35400', align: 'end' },
        ],
      },
      { type: 'separator', margin: 'sm', color: '#F0F0F0' },
      ...channelBoxes,
    ],
  };
}

/**
 * Builds the 2-Card Daily Sales Summary Flex Messages:
 * - Card 1: Ladprao & Thepharak (ADMIN_ONLY) — NO 4-branch grand total
 * - Card 2: Muangthong & Pinklao (ADMIN + PARTNER_GROUP) — NO 4-branch grand total
 */
export function buildDailySummaryFlexMessages(
  data: DailySalesReportInput
): DailySummaryFlexBundle {
  const displayDate =
    data.displayDate ||
    (data.dateStr.includes('-') ? isoToDisplayDate(data.dateStr) : data.dateStr);

  const isPartnerBranch = (b: DailySalesBranchSummary): boolean =>
    b.reportGroup === 'PARTNER_GROUP' ||
    b.slug === 'muangthong' ||
    b.slug === 'pinklao' ||
    b.nameTh === 'เมืองทอง' ||
    b.nameTh === 'ปิ่นเกล้า';

  const group1Branches = data.branches.filter((b) => !isPartnerBranch(b));
  const group2Branches = data.branches.filter((b) => isPartnerBranch(b));

  const group1Label =
    group1Branches.map((b) => b.nameTh).join(' & ') || 'ลาดพร้าว & เทพรักษ์';
  const group2Label =
    group2Branches.map((b) => b.nameTh).join(' & ') || 'เมืองทอง & ปิ่นเกล้า';

  const statusText = data.isUpdated
    ? '🔄 อัปเดตแก้ไขยอดขายในระบบเรียบร้อยแล้วค่ะ'
    : '✅ บันทึกยอดขายเข้าระบบเรียบร้อยแล้วค่ะ';

  const card1: FlexMessageObject | null =
    group1Branches.length > 0
      ? {
          type: 'flex',
          altText: `📊 รายงานยอดขาย: ${group1Label} (${displayDate})`,
          contents: {
            type: 'bubble',
            size: 'mega',
            header: {
              type: 'box',
              layout: 'vertical',
              backgroundColor: '#D35400',
              paddingAll: '18px',
              contents: [
                {
                  type: 'box',
                  layout: 'horizontal',
                  contents: [
                    { type: 'text', text: 'ร้านผมขอทอด 🍗', color: '#FFD180', size: 'xs', weight: 'bold' },
                    { type: 'text', text: 'รายงาน (1/2)', color: '#FFFFFF', size: 'xs', align: 'end' },
                  ],
                },
                {
                  type: 'text',
                  text: 'สรุปยอดขายประจำวัน',
                  color: '#FFFFFF',
                  weight: 'bold',
                  size: 'lg',
                  margin: 'xs',
                },
                {
                  type: 'text',
                  text: `📍 ${group1Label}  |  📅 ${displayDate}`,
                  color: '#FFF3E0',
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
              contents: group1Branches.map(createDailyBranchBox),
            },
          },
        }
      : null;

  const card2: FlexMessageObject | null =
    group2Branches.length > 0
      ? {
          type: 'flex',
          altText: `📊 รายงานยอดขาย: ${group2Label} (${displayDate})`,
          contents: {
            type: 'bubble',
            size: 'mega',
            header: {
              type: 'box',
              layout: 'vertical',
              backgroundColor: '#D35400',
              paddingAll: '18px',
              contents: [
                {
                  type: 'box',
                  layout: 'horizontal',
                  contents: [
                    { type: 'text', text: 'ร้านผมขอทอด 🍗', color: '#FFD180', size: 'xs', weight: 'bold' },
                    { type: 'text', text: 'รายงาน (2/2)', color: '#FFFFFF', size: 'xs', align: 'end' },
                  ],
                },
                {
                  type: 'text',
                  text: 'สรุปยอดขายประจำวัน',
                  color: '#FFFFFF',
                  weight: 'bold',
                  size: 'lg',
                  margin: 'xs',
                },
                {
                  type: 'text',
                  text: `📍 ${group2Label}  |  📅 ${displayDate}`,
                  color: '#FFF3E0',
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
                ...group2Branches.map(createDailyBranchBox),
                {
                  type: 'box',
                  layout: 'horizontal',
                  margin: 'lg',
                  paddingAll: '10px',
                  backgroundColor: '#F1F8E9',
                  cornerRadius: 'md',
                  justifyContent: 'center',
                  contents: [
                    {
                      type: 'text',
                      text: statusText,
                      size: 'xs',
                      color: '#2E7D32',
                      weight: 'bold',
                      align: 'center',
                    },
                  ],
                },
              ],
            },
          },
        }
      : null;

  const adminMessages: FlexMessageObject[] = [];
  if (card1) adminMessages.push(card1);
  if (card2) adminMessages.push(card2);

  const partnerMessages: FlexMessageObject[] = card2 ? [card2] : [];

  return {
    card1,
    card2,
    adminMessages,
    partnerMessages,
  };
}
