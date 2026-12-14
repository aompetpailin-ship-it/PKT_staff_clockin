import { FlexMessageObject, formatThbNumber } from '@/lib/line/flex/dailySales';

function createGridItem(
  iconEmoji: string,
  title: string,
  subtitle: string,
  actionText: string,
  tintBg: string,
  borderLine: string,
  titleColor: string,
  subColor: string
): Record<string, unknown> {
  return {
    type: 'box',
    layout: 'vertical',
    flex: 1,
    backgroundColor: tintBg,
    borderColor: borderLine,
    borderWidth: '1.5px',
    cornerRadius: '16px',
    paddingAll: '10px',
    alignItems: 'center',
    justifyContent: 'center',
    action: {
      type: 'message',
      label: title,
      text: actionText,
    },
    contents: [
      {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#FFFFFF',
        borderColor: borderLine,
        borderWidth: '1px',
        cornerRadius: '30px',
        width: '42px',
        height: '42px',
        alignItems: 'center',
        justifyContent: 'center',
        contents: [
          {
            type: 'text',
            text: iconEmoji,
            size: 'xl',
            align: 'center',
          },
        ],
      },
      {
        type: 'text',
        text: title,
        weight: 'bold',
        size: 'xs',
        color: titleColor,
        align: 'center',
        margin: 'sm',
        wrap: false,
      },
      {
        type: 'text',
        text: subtitle,
        size: 'xxs',
        color: subColor,
        weight: 'bold',
        align: 'center',
        margin: 'xs',
        wrap: false,
      },
    ],
  };
}

/**
 * 8-Tile (3-3-2) Quick Command Help Menu Flex Message.
 */
export function createHelpMenuFlex(): FlexMessageObject {
  return {
    type: 'flex',
    altText: '🍗 เมนูคำสั่งลัด ร้านผมขอทอด',
    contents: {
      type: 'bubble',
      size: 'mega',
      body: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#FFFFFF',
        paddingAll: '18px',
        contents: [
          {
            type: 'box',
            layout: 'vertical',
            backgroundColor: '#F0FDF4',
            borderColor: '#BBF7D0',
            borderWidth: '1.5px',
            cornerRadius: '16px',
            paddingAll: '14px',
            contents: [
              {
                type: 'box',
                layout: 'horizontal',
                alignItems: 'center',
                contents: [
                  {
                    type: 'box',
                    layout: 'vertical',
                    backgroundColor: '#FFFFFF',
                    borderColor: '#86EFAC',
                    borderWidth: '1px',
                    cornerRadius: '20px',
                    width: '28px',
                    height: '28px',
                    alignItems: 'center',
                    justifyContent: 'center',
                    contents: [{ type: 'text', text: '🍗', size: 'sm' }],
                  },
                  {
                    type: 'text',
                    text: 'ร้านผมขอทอด',
                    weight: 'bold',
                    size: 'sm',
                    color: '#166534',
                    margin: 'sm',
                  },
                  {
                    type: 'box',
                    layout: 'vertical',
                    backgroundColor: '#DCFCE7',
                    cornerRadius: '4px',
                    paddingStart: '6px',
                    paddingEnd: '6px',
                    paddingTop: '2px',
                    paddingBottom: '2px',
                    margin: 'xs',
                    contents: [
                      { type: 'text', text: 'Official', size: 'xxs', color: '#15803D', weight: 'bold' },
                    ],
                  },
                ],
              },
              {
                type: 'text',
                text: 'สวัสดีค่ะ ยินดีต้อนรับสู่ระบบรายงานยอดขาย ✨',
                weight: 'bold',
                size: 'xs',
                color: '#14532D',
                margin: 'md',
              },
              {
                type: 'text',
                text: 'แตะเลือกเมนูด้านล่างเพื่อลงยอด หรือเรียกดูสรุปยอดขายแต่ละช่วงเวลาได้ทันทีค่ะ',
                size: 'xxs',
                color: '#166534',
                margin: 'xs',
                wrap: true,
              },
            ],
          },
          {
            type: 'box',
            layout: 'horizontal',
            margin: 'lg',
            contents: [
              {
                type: 'text',
                text: 'เมนูลัดยอดนิยม',
                weight: 'bold',
                size: 'xs',
                color: '#4B5563',
                flex: 1,
              },
              {
                type: 'text',
                text: 'แตะปุ่มเพื่อใช้งาน 👆',
                size: 'xxs',
                color: '#059669',
                weight: 'bold',
                align: 'end',
              },
            ],
          },
          // Row 1 (3 items)
          {
            type: 'box',
            layout: 'horizontal',
            spacing: 'sm',
            margin: 'sm',
            contents: [
              createGridItem('✍️', 'ลงยอดขาย', 'บันทึกรายวัน', 'ลงยอด', '#FEE2E2', '#FCA5A5', '#991B1B', '#DC2626'),
              createGridItem('🔟', 'สรุป 10 วัน', 'รอบ 1-10', 'สรุป 10 วัน', '#FFEDD5', '#FDBA74', '#9A3412', '#EA580C'),
              createGridItem('🗓️', 'สรุป 20 วัน', 'รอบ 1-20', 'สรุป 20 วัน', '#FEF3C7', '#FCD34D', '#854D0E', '#D97706'),
            ],
          },
          // Row 2 (3 items)
          {
            type: 'box',
            layout: 'horizontal',
            spacing: 'sm',
            margin: 'sm',
            contents: [
              createGridItem('📍', 'ถึงปัจจุบัน', 'รอบ 1-วันนี้', 'สรุปยอดขายถึงปัจจุบัน', '#E0F2FE', '#7DD3FC', '#075985', '#0284C7'),
              createGridItem('📈', 'สรุปรายเดือน', 'เดือนนี้/ล่าสุด', 'สรุปยอดขายรายเดือน', '#DCFCE7', '#86EFAC', '#166534', '#16A34A'),
              createGridItem('🚀', 'เทียบ MoM', 'เทียบเดือนก่อน', 'เทียบยอด MoM', '#F3E8FF', '#D8B4FE', '#6B21A8', '#9333EA'),
            ],
          },
          // Row 3 (2 items)
          {
            type: 'box',
            layout: 'horizontal',
            spacing: 'sm',
            margin: 'sm',
            contents: [
              createGridItem('⏪', 'เดือนที่แล้ว', 'สรุปทั้งเดือนก่อน', 'สรุปเดือนที่แล้ว', '#FCE7F3', '#F9A8D4', '#9D174D', '#DB2777'),
              createGridItem('⚡', 'ยอดวันล่าสุด', 'ดูยอดรายวัน', 'ยอดวันนี้', '#F1F5F9', '#CBD5E1', '#334155', '#475569'),
            ],
          },
        ],
      },
    },
  };
}

export interface ConfirmOverwriteFlexParams {
  pendingActionId: string;
  displayDate: string;
  newTotal: number;
  existingTotal?: number;
}

/**
 * Confirm Overwrite Flex Message using Postback actions bound to a DB PendingLineAction ID
 * (replaces stateless-broken GAS CacheService + plain-text collision risk).
 */
export function createConfirmOverwriteFlex(
  params: ConfirmOverwriteFlexParams
): FlexMessageObject {
  const { pendingActionId, displayDate, newTotal, existingTotal } = params;

  const summaryRows: Array<Record<string, unknown>> = [
    {
      type: 'box',
      layout: 'horizontal',
      contents: [
        { type: 'text', text: '📅 วันที่', size: 'sm', color: '#888888', flex: 2 },
        { type: 'text', text: displayDate, size: 'sm', color: '#111111', weight: 'bold', flex: 3, align: 'end' },
      ],
    },
  ];

  if (typeof existingTotal === 'number') {
    summaryRows.push({
      type: 'box',
      layout: 'horizontal',
      margin: 'sm',
      contents: [
        { type: 'text', text: '📂 ยอดรวมเดิม', size: 'sm', color: '#888888', flex: 2 },
        { type: 'text', text: `${formatThbNumber(existingTotal)} บาท`, size: 'sm', color: '#64748B', weight: 'bold', flex: 3, align: 'end' },
      ],
    });
  }

  summaryRows.push({
    type: 'box',
    layout: 'horizontal',
    margin: 'sm',
    contents: [
      { type: 'text', text: '💰 ยอดรวมใหม่', size: 'sm', color: '#888888', flex: 2 },
      { type: 'text', text: `${formatThbNumber(newTotal)} บาท`, size: 'sm', color: '#E65100', weight: 'bold', flex: 3, align: 'end' },
    ],
  });

  return {
    type: 'flex',
    altText: `⚠️ ยืนยันการแก้ไขยอดขาย วันที่ ${displayDate}`,
    contents: {
      type: 'bubble',
      size: 'mega',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#FFF3E0',
        paddingAll: '20px',
        contents: [
          {
            type: 'text',
            text: '⚠️ ตรวจพบข้อมูลซ้ำในระบบ',
            weight: 'bold',
            color: '#E65100',
            size: 'sm',
          },
          {
            type: 'text',
            text: 'ต้องการแก้ไขยอดขายหรือไม่?',
            weight: 'bold',
            size: 'lg',
            color: '#1A1A1A',
            margin: 'xs',
          },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '20px',
        contents: [
          {
            type: 'text',
            text: `ระบบพบว่ามียอดขายของ วันที่ ${displayDate} อยู่ในระบบแล้ว คุณแน่ใจหรือไม่ว่าต้องการอัปเดตทับยอดเดิม? (หมดอายุใน 15 นาที)`,
            wrap: true,
            size: 'sm',
            color: '#555555',
          },
          {
            type: 'box',
            layout: 'vertical',
            margin: 'lg',
            paddingAll: '15px',
            backgroundColor: '#F8F9FA',
            cornerRadius: 'md',
            contents: summaryRows,
          },
        ],
      },
      footer: {
        type: 'box',
        layout: 'horizontal',
        spacing: 'md',
        paddingAll: '20px',
        contents: [
          {
            type: 'button',
            style: 'secondary',
            height: 'sm',
            action: {
              type: 'postback',
              label: '❌ ยกเลิก',
              data: `action=cancel_sales&id=${encodeURIComponent(pendingActionId)}`,
              displayText: 'ยกเลิกการแก้ไข',
            },
            color: '#F1F3F5',
          },
          {
            type: 'button',
            style: 'primary',
            height: 'sm',
            action: {
              type: 'postback',
              label: '✅ ยืนยันแก้ไข',
              data: `action=confirm_sales&id=${encodeURIComponent(pendingActionId)}`,
              displayText: 'ยืนยันแก้ไขยอดขาย',
            },
            color: '#E65100',
          },
        ],
      },
    },
  };
}

/**
 * Daily Sales Entry Prompt Flex Message linking directly to the Next.js `/sales` mobile form
 * plus a zero-quota Reply fallback button for raw text entry.
 */
export function createSalesPromptFlex(
  displayDate: string,
  webSalesUrl: string
): FlexMessageObject {
  return {
    type: 'flex',
    altText: `🍗 บันทึกยอดขายประจำวัน ${displayDate} (เปิดฟอร์มมือถือ)`,
    contents: {
      type: 'bubble',
      size: 'mega',
      header: {
        type: 'box',
        layout: 'vertical',
        backgroundColor: '#D97706',
        paddingAll: '16px',
        contents: [
          { type: 'text', text: '🍗 ร้านผมขอทอด', color: '#FEF3C7', size: 'xs', weight: 'bold' },
          { type: 'text', text: 'บันทึกยอดขายประจำวัน', color: '#FFFFFF', size: 'lg', weight: 'bold', margin: 'xs' },
          { type: 'text', text: `📅 ประจำวันที่: ${displayDate}`, color: '#FDE68A', size: 'xs', margin: 'xs' },
        ],
      },
      body: {
        type: 'box',
        layout: 'vertical',
        paddingAll: '16px',
        contents: [
          {
            type: 'text',
            text: '💡 สะดวก รวดเร็ว ไม่ตาลาย ไม่กรอกสลับสาขา! แตะปุ่มด้านล่างเพื่อเปิดแบบฟอร์มลงยอดแยก 4 สาขา พร้อมคำนวณยอดและอัปเดต P&L อัตโนมัติได้ทันทีค่ะ ✨',
            wrap: true,
            size: 'xs',
            color: '#4B5563',
          },
          {
            type: 'button',
            action: {
              type: 'uri',
              label: '📝 เปิดฟอร์มลงยอดขาย (บนมือถือ)',
              uri: webSalesUrl,
            },
            style: 'primary',
            color: '#059669',
            margin: 'lg',
            height: 'sm',
          },
          {
            type: 'button',
            action: {
              type: 'message',
              label: '📋 ขอแบบฟอร์มข้อความ',
              text: 'ขอฟอร์มข้อความ',
            },
            style: 'secondary',
            margin: 'sm',
            height: 'sm',
          },
        ],
      },
    },
  };
}
