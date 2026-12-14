import {
  FlexBubble,
  FlexMessageObject,
  formatThbNumber,
} from '@/lib/line/flex/dailySales';

export type CelebrationTheme =
  | 'hall_of_fame'
  | 'rocket'
  | 'champion'
  | 'festival'
  | 'crispy_gold'
  | 'emerald_vip'
  | 'sakura_bloom'
  | 'cyber_volt'
  | 'disco_party'
  | 'ocean_wave';

export const CELEBRATION_THEMES: readonly CelebrationTheme[] = [
  'hall_of_fame',
  'rocket',
  'champion',
  'festival',
  'crispy_gold',
  'emerald_vip',
  'sakura_bloom',
  'cyber_volt',
  'disco_party',
  'ocean_wave',
] as const;

export interface NewHighRecord {
  branchSlug?: string;
  branchName: string;
  reportGroup?: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  newTotal: number;
  prevMax: number;
  diff: number;
  pct: string;
  date: string; // 'DD/MM/YYYY'
}

export interface NewHighCandidateBranch {
  slug: string;
  nameTh: string;
  reportGroup?: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  total: number;
}

/**
 * Pure New High detector comparing submitted branch totals against historical max (excluding dateStr).
 * Also checks prevSameDayTotalBySlug on edits so re-saving without beating the day's prior total
 * does not re-trigger celebration spam.
 */
export function detectNewHighRecords(
  submittedBranches: NewHighCandidateBranch[],
  historicalMaxBySlug: Record<string, number>,
  displayDate: string,
  prevSameDayTotalBySlug?: Record<string, number>
): NewHighRecord[] {
  const newHighs: NewHighRecord[] = [];

  for (const b of submittedBranches) {
    const prevMax = historicalMaxBySlug[b.slug] || 0;
    const prevSameDay = prevSameDayTotalBySlug ? prevSameDayTotalBySlug[b.slug] || 0 : 0;

    if (prevMax > 0 && b.total > prevMax && b.total > prevSameDay) {
      const diff = Math.round((b.total - prevMax) * 100) / 100;
      const pct = ((diff / prevMax) * 100).toFixed(1);
      newHighs.push({
        branchSlug: b.slug,
        branchName: b.nameTh,
        reportGroup: b.reportGroup,
        newTotal: b.total,
        prevMax,
        diff,
        pct,
        date: displayDate,
      });
    }
  }

  return newHighs;
}

/**
 * Splits New High records into Admin (all branches) and Partner Group (Muangthong & Pinklao only).
 */
export function partitionNewHighsForAudience(newHighs: NewHighRecord[]): {
  adminNewHighs: NewHighRecord[];
  partnerNewHighs: NewHighRecord[];
} {
  const partnerNewHighs = newHighs.filter(
    (nh) =>
      nh.reportGroup === 'PARTNER_GROUP' ||
      nh.branchSlug === 'muangthong' ||
      nh.branchSlug === 'pinklao' ||
      nh.branchName === 'เมืองทอง' ||
      nh.branchName === 'ปิ่นเกล้า'
  );
  return {
    adminNewHighs: newHighs,
    partnerNewHighs,
  };
}

function pickItem<T>(items: readonly T[], index?: number): T {
  if (typeof index === 'number' && index >= 0 && index < items.length) {
    return items[index];
  }
  return items[Math.floor(Math.random() * items.length)];
}

function createCelebrationHallOfFame(nh: NewHighRecord, catchphraseIdx?: number): FlexBubble {
  const catchphrases = [
    `👑 บัลลังก์ใหม่ถูกจารึก! สาขา${nh.branchName} ท็อปฟอร์มหยุดไม่อยู่แล้ว!`,
    `🏆 ทำเนียบแชมป์เปี้ยนตลอดกาล! ยกย่องทีมงาน${nh.branchName} ทุกคน สุดยอดมาก!`,
    `✨ สถิติในตำนานบทใหม่! ขอคารวะความทุ่มเทของทีมงานสาขา${nh.branchName} ครับ! 👏`,
  ];
  const cheerText = pickItem(catchphrases, catchphraseIdx);

  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      background: {
        type: 'linearGradient',
        angle: '135deg',
        startColor: '#D4AF37',
        endColor: '#8D6E16',
      },
      paddingAll: '18px',
      contents: [
        {
          type: 'text',
          text: '✨ 🏆 ALL-TIME NEW HIGH RECORD 🏆 ✨',
          weight: 'bold',
          color: '#FFFFFF',
          size: 'sm',
          align: 'center',
        },
        {
          type: 'text',
          text: 'ทุบสถิติยอดขายสูงสุดตลอดกาล 🎉',
          color: '#FFF9E6',
          size: 'xs',
          align: 'center',
          margin: 'xs',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      paddingAll: '18px',
      backgroundColor: '#FDFBF7',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: `🍗 สาขา${nh.branchName}`, weight: 'bold', size: 'lg', color: '#8D6E16', flex: 1 },
            { type: 'text', text: `📅 ${nh.date}`, size: 'xs', color: '#8C7A5B', align: 'end' },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          background: {
            type: 'linearGradient',
            angle: '180deg',
            startColor: '#FFFBEA',
            endColor: '#FDF3D6',
          },
          borderColor: '#D4AF37',
          borderWidth: '2px',
          cornerRadius: '12px',
          paddingAll: '16px',
          margin: 'md',
          contents: [
            { type: 'text', text: '👑 สถิติใหม่สูงสุดตลอดกาล', size: 'xs', color: '#8D6E16', weight: 'bold' },
            { type: 'text', text: `${formatThbNumber(nh.newTotal)} ฿`, size: '3xl', weight: 'bold', color: '#8D6E16', margin: 'sm' },
            { type: 'separator', margin: 'sm', color: '#E2C775' },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'md',
              contents: [
                { type: 'text', text: 'สถิติเดิมที่เคยทำไว้:', size: 'xs', color: '#7A6A4E', flex: 5 },
                { type: 'text', text: `${formatThbNumber(nh.prevMax)} ฿`, size: 'xs', color: '#544732', align: 'end', flex: 4 },
              ],
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'xs',
              contents: [
                { type: 'text', text: 'ทุบสถิติเพิ่มขึ้น:', size: 'xs', color: '#8D6E16', weight: 'bold', flex: 5 },
                { type: 'text', text: `+${formatThbNumber(nh.diff)} ฿ (+${nh.pct}%)`, size: 'xs', color: '#B8860B', weight: 'bold', align: 'end', flex: 5 },
              ],
            },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          background: {
            type: 'linearGradient',
            angle: '90deg',
            startColor: '#B8860B',
            endColor: '#8D6E16',
          },
          cornerRadius: '8px',
          paddingAll: '12px',
          margin: 'sm',
          contents: [
            { type: 'text', text: cheerText, color: '#FFFFFF', size: 'xs', weight: 'bold', align: 'center', wrap: true },
          ],
        },
      ],
    },
  };
}

function createCelebrationRocket(nh: NewHighRecord, catchphraseIdx?: number): FlexBubble {
  const catchphrases = [
    `🚀 ยานแม่ลงจอดแล้ว! สาขา${nh.branchName} ทะลุชั้นบรรยากาศสู่ดวงจันทร์!`,
    `🌌 ความเร็วแสงยังต้องยอมแพ้! สถิติเดิมถูกทิ้งไว้ข้างหลังแล้วครับ! ⚡`,
    `🧑‍🚀 พลังเกินต้านทาน! ทีมงาน${nh.branchName} พาแบรนด์พุ่งสู่จักรวาลใหม่! 🛸`,
  ];
  const cheerText = pickItem(catchphrases, catchphraseIdx);

  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      background: {
        type: 'linearGradient',
        angle: '135deg',
        startColor: '#0B0C10',
        endColor: '#1F2833',
      },
      paddingAll: '18px',
      contents: [
        {
          type: 'text',
          text: '🚀 TO THE MOON RECORD! 🌌',
          weight: 'bold',
          color: '#66FCF1',
          size: 'sm',
          align: 'center',
        },
        {
          type: 'text',
          text: 'ยอดขายพุ่งทะยานทะลุชั้นบรรยากาศ 🛸✨',
          color: '#E0E2EC',
          size: 'xs',
          align: 'center',
          margin: 'xs',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      paddingAll: '18px',
      backgroundColor: '#0B0C10',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: `🍗 สาขา${nh.branchName}`, weight: 'bold', size: 'lg', color: '#66FCF1', flex: 1 },
            { type: 'text', text: `📅 ${nh.date}`, size: 'xs', color: '#C5C6C7', align: 'end' },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          backgroundColor: '#1F2833',
          borderColor: '#45A29E',
          borderWidth: '2px',
          cornerRadius: '12px',
          paddingAll: '16px',
          margin: 'md',
          contents: [
            { type: 'text', text: '🛰️ สถิติใหม่พุ่งทะยานสู่ดวงจันทร์', size: 'xs', color: '#45A29E', weight: 'bold' },
            { type: 'text', text: `${formatThbNumber(nh.newTotal)} ฿`, size: '3xl', weight: 'bold', color: '#66FCF1', margin: 'sm' },
            { type: 'separator', margin: 'sm', color: '#45A29E' },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'md',
              contents: [
                { type: 'text', text: 'สถิติเดิมที่เคยทำไว้:', size: 'xs', color: '#C5C6C7', flex: 5 },
                { type: 'text', text: `${formatThbNumber(nh.prevMax)} ฿`, size: 'xs', color: '#FFFFFF', align: 'end', flex: 4 },
              ],
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'xs',
              contents: [
                { type: 'text', text: 'พุ่งทะยานเพิ่มขึ้น:', size: 'xs', color: '#66FCF1', weight: 'bold', flex: 5 },
                { type: 'text', text: `+${formatThbNumber(nh.diff)} ฿ (+${nh.pct}%)`, size: 'xs', color: '#66FCF1', weight: 'bold', align: 'end', flex: 5 },
              ],
            },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          background: {
            type: 'linearGradient',
            angle: '90deg',
            startColor: '#45A29E',
            endColor: '#1F2833',
          },
          borderColor: '#66FCF1',
          borderWidth: '1px',
          cornerRadius: '8px',
          paddingAll: '12px',
          margin: 'sm',
          contents: [
            { type: 'text', text: cheerText, color: '#FFFFFF', size: 'xs', weight: 'bold', align: 'center', wrap: true },
          ],
        },
      ],
    },
  };
}

/**
 * Theme 3 (Champion) — Fixed legacy Code.gs:2174-2180 dev text typo
 * (removed leftover "🥊 ธีม 3: HEAVYWEIGHT CHAMP" / "3 จาก 4").
 */
function createCelebrationChampion(nh: NewHighRecord, catchphraseIdx?: number): FlexBubble {
  const catchphrases = [
    `🥊 น็อคเอาท์สถิติเดิมคาเวที! สาขา${nh.branchName} คว้าเข็มขัดแชมป์ไร้พ่าย!`,
    `🔥 ตัวตึงของแท้! ใครจะต้านไหว สถิติเดิมยอมยกธงขาวแล้วครับ!`,
    `👑 หมัดฮุกพิฆาต! ทีมงาน${nh.branchName} สู้ยิบตาจนคว้าแชมป์เปี้ยนตลอดกาล! 🏆`,
  ];
  const cheerText = pickItem(catchphrases, catchphraseIdx);

  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      background: {
        type: 'linearGradient',
        angle: '135deg',
        startColor: '#7F1D1D',
        endColor: '#991B1B',
      },
      paddingAll: '18px',
      contents: [
        {
          type: 'text',
          text: '🥊 UNDISPUTED CHAMPION! 🔥',
          weight: 'bold',
          color: '#FEF08A',
          size: 'sm',
          align: 'center',
        },
        {
          type: 'text',
          text: 'น็อคเอาท์สถิติเดิม คว้าเข็มขัดแชมป์ตลอดกาล 👑',
          color: '#FEE2E2',
          size: 'xs',
          align: 'center',
          margin: 'xs',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      paddingAll: '18px',
      backgroundColor: '#FEF2F2',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: `🍗 สาขา${nh.branchName}`, weight: 'bold', size: 'lg', color: '#991B1B', flex: 1 },
            { type: 'text', text: `📅 ${nh.date}`, size: 'xs', color: '#7F1D1D', align: 'end' },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          backgroundColor: '#FFFFFF',
          borderColor: '#DC2626',
          borderWidth: '2px',
          cornerRadius: '12px',
          paddingAll: '16px',
          margin: 'md',
          contents: [
            { type: 'text', text: '🥊 ยอดขายแชมป์เปี้ยนสังเวียนเดือด', size: 'xs', color: '#B91C1C', weight: 'bold' },
            { type: 'text', text: `${formatThbNumber(nh.newTotal)} ฿`, size: '3xl', weight: 'bold', color: '#B91C1C', margin: 'sm' },
            { type: 'separator', margin: 'sm', color: '#FECACA' },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'md',
              contents: [
                { type: 'text', text: 'สถิติเดิมที่เคยทำไว้:', size: 'xs', color: '#7F1D1D', flex: 5 },
                { type: 'text', text: `${formatThbNumber(nh.prevMax)} ฿`, size: 'xs', color: '#991B1B', align: 'end', flex: 4 },
              ],
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'xs',
              contents: [
                { type: 'text', text: 'ทุบสถิติเพิ่มขึ้น:', size: 'xs', color: '#B91C1C', weight: 'bold', flex: 5 },
                { type: 'text', text: `+${formatThbNumber(nh.diff)} ฿ (+${nh.pct}%)`, size: 'xs', color: '#DC2626', weight: 'bold', align: 'end', flex: 5 },
              ],
            },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          background: {
            type: 'linearGradient',
            angle: '90deg',
            startColor: '#DC2626',
            endColor: '#991B1B',
          },
          cornerRadius: '8px',
          paddingAll: '12px',
          margin: 'sm',
          contents: [
            { type: 'text', text: cheerText, color: '#FFFFFF', size: 'xs', weight: 'bold', align: 'center', wrap: true },
          ],
        },
      ],
    },
  };
}

function createCelebrationFestival(nh: NewHighRecord, catchphraseIdx?: number): FlexBubble {
  const catchphrases = [
    `🎆 จุดพลุฉลองทั้งอำเภอ! สาขา${nh.branchName} ระเบิดฟอร์มทำลายสถิติ!`,
    `🎪 เทศกาลแห่งความสำเร็จ! วันประวัติศาสตร์ของครอบครัวผมขอทอด! 🥳`,
    `🎉 ฉลองใหญ่ให้สมศักดิ์ศรี! ขอบคุณทีมงาน${nh.branchName} ที่ร่วมแรงร่วมใจกันครับ! 👏`,
  ];
  const cheerText = pickItem(catchphrases, catchphraseIdx);

  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      background: {
        type: 'linearGradient',
        angle: '135deg',
        startColor: '#4C1D95',
        endColor: '#6D28D9',
      },
      paddingAll: '18px',
      contents: [
        {
          type: 'text',
          text: '🎆 FESTIVAL & FIREWORKS! 🎉',
          weight: 'bold',
          color: '#FDE047',
          size: 'sm',
          align: 'center',
        },
        {
          type: 'text',
          text: 'จุดพลุฉลองความสำเร็จครั้งประวัติศาสตร์ 🥳🎊',
          color: '#EDE9FE',
          size: 'xs',
          align: 'center',
          margin: 'xs',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      paddingAll: '18px',
      backgroundColor: '#FAF5FF',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: `🍗 สาขา${nh.branchName}`, weight: 'bold', size: 'lg', color: '#6D28D9', flex: 1 },
            { type: 'text', text: `📅 ${nh.date}`, size: 'xs', color: '#7C3AED', align: 'end' },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          backgroundColor: '#FFFFFF',
          borderColor: '#8B5CF6',
          borderWidth: '2px',
          cornerRadius: '12px',
          paddingAll: '16px',
          margin: 'md',
          contents: [
            { type: 'text', text: '🎊 ยอดขายสถิติใหม่เทศกาลเฉลิมฉลอง', size: 'xs', color: '#7C3AED', weight: 'bold' },
            { type: 'text', text: `${formatThbNumber(nh.newTotal)} ฿`, size: '3xl', weight: 'bold', color: '#6D28D9', margin: 'sm' },
            { type: 'separator', margin: 'sm', color: '#DDD6FE' },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'md',
              contents: [
                { type: 'text', text: 'สถิติเดิมที่เคยทำไว้:', size: 'xs', color: '#6D28D9', flex: 5 },
                { type: 'text', text: `${formatThbNumber(nh.prevMax)} ฿`, size: 'xs', color: '#5B21B6', align: 'end', flex: 4 },
              ],
            },
            {
              type: 'box',
              layout: 'horizontal',
              margin: 'xs',
              contents: [
                { type: 'text', text: 'ทุบสถิติเพิ่มขึ้น:', size: 'xs', color: '#7C3AED', weight: 'bold', flex: 5 },
                { type: 'text', text: `+${formatThbNumber(nh.diff)} ฿ (+${nh.pct}%)`, size: 'xs', color: '#6D28D9', weight: 'bold', align: 'end', flex: 5 },
              ],
            },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          background: {
            type: 'linearGradient',
            angle: '90deg',
            startColor: '#7C3AED',
            endColor: '#4C1D95',
          },
          cornerRadius: '8px',
          paddingAll: '12px',
          margin: 'sm',
          contents: [
            { type: 'text', text: cheerText, color: '#FFFFFF', size: 'xs', weight: 'bold', align: 'center', wrap: true },
          ],
        },
      ],
    },
  };
}

interface ModernCelebrationPalette {
  headerStart: string;
  headerEnd: string;
  pillBg: string;
  pillColor: string;
  pillText: string;
  titleText: string;
  titleColor: string;
  bodyBg: string;
  branchColor: string;
  dateColor: string;
  panelBg: string;
  panelBorder: string;
  labelColor: string;
  labelText: string;
  amountColor: string;
  tileBg: string;
  tileLabelColor: string;
  tileValColor: string;
  deltaBg: string;
  deltaLabelColor: string;
  deltaValColor: string;
  cheerStart: string;
  cheerEnd: string;
  cheerColor: string;
  cheerBorder?: string;
  buildCatchphrases: (branchName: string) => readonly string[];
}

const MODERN_CELEBRATION_PALETTES: Record<
  'crispy_gold' | 'emerald_vip' | 'sakura_bloom' | 'cyber_volt' | 'disco_party' | 'ocean_wave',
  ModernCelebrationPalette
> = {
  crispy_gold: {
    headerStart: '#EA580C',
    headerEnd: '#9A3412',
    pillBg: '#FFF7ED',
    pillColor: '#C2410C',
    pillText: '🔥 CRISPY NEW HIGH',
    titleText: 'ทอดไม่ทันแล้ว! ทุบสถิติใหม่ 🍗',
    titleColor: '#FFFFFF',
    bodyBg: '#FFF7ED',
    branchColor: '#9A3412',
    dateColor: '#C2410C',
    panelBg: '#FFFFFF',
    panelBorder: '#FB923C',
    labelColor: '#EA580C',
    labelText: '🔥 ยอดขายร้อนแรงทะลุปรอท',
    amountColor: '#C2410C',
    tileBg: '#FFEDD5',
    tileLabelColor: '#9A3412',
    tileValColor: '#7C2D12',
    deltaBg: '#FEF3C7',
    deltaLabelColor: '#B45309',
    deltaValColor: '#C2410C',
    cheerStart: '#EA580C',
    cheerEnd: '#DC2626',
    cheerColor: '#FFFFFF',
    buildCatchphrases: (b) => [
      `🍗 กระทะร้อนเป็นไฟ! สาขา${b} ทอดจนมือเป็นระวิง ทุบสถิติใหม่แบบกรอบๆ!`,
      `🔥 อร่อยเกินต้านจนยอดทะลุเพดาน! ยกนิ้วให้ทีมสาขา${b} ทุกคนเลยครับ!`,
      `✨ กรอบนอกนุ่มใน ยอดขายพุ่งไกลไม่หยุด! สาขา${b} ฟอร์มเดือดสุดๆ!`,
    ],
  },
  emerald_vip: {
    headerStart: '#064E3B',
    headerEnd: '#047857',
    pillBg: '#FEF3C7',
    pillColor: '#92400E',
    pillText: '💎 GREEN WEALTH RECORD',
    titleText: 'เฮงปังรับทรัพย์! สถิติสูงสุดใหม่ ✨',
    titleColor: '#ECFDF5',
    bodyBg: '#ECFDF5',
    branchColor: '#065F46',
    dateColor: '#047857',
    panelBg: '#FFFFFF',
    panelBorder: '#10B981',
    labelColor: '#047857',
    labelText: '💰 ยอดขายนิวไฮ เงินไหลมาเทมา',
    amountColor: '#064E3B',
    tileBg: '#F0FDF4',
    tileLabelColor: '#047857',
    tileValColor: '#064E3B',
    deltaBg: '#FEF3C7',
    deltaLabelColor: '#92400E',
    deltaValColor: '#B45309',
    cheerStart: '#059669',
    cheerEnd: '#065F46',
    cheerColor: '#FFFFFF',
    buildCatchphrases: (b) => [
      `💚 เขียวเหนี่ยวทรัพย์ของจริง! สาขา${b} โกยยอดทะลุเพดาน เฮงปังไม่หยุด!`,
      `💎 รวยๆ เฮงๆ กันถ้วนหน้า! ขอบคุณทีมสาขา${b} ที่ช่วยกันปั้นยอดสถิติใหม่ครับ!`,
      `🌟 กราฟเขียวพุ่งปรี๊ด! สาขา${b} สร้างสถิติรับทรัพย์ตลอดกาลเรียบร้อย!`,
    ],
  },
  sakura_bloom: {
    headerStart: '#BE185D',
    headerEnd: '#F43F5E',
    pillBg: '#FFE4E6',
    pillColor: '#9F1239',
    pillText: '🌸 K-CHICKEN NEW HIGH',
    titleText: 'ฮอตเกินต้าน! ทุบสถิติใหม่แล้ว 🎀',
    titleColor: '#FFFFFF',
    bodyBg: '#FFF1F2',
    branchColor: '#9F1239',
    dateColor: '#BE185D',
    panelBg: '#FFFFFF',
    panelBorder: '#FB7185',
    labelColor: '#E11D48',
    labelText: '🌸 ยอดขายปังละลายใจลูกค้า',
    amountColor: '#9F1239',
    tileBg: '#FFE4E6',
    tileLabelColor: '#9F1239',
    tileValColor: '#881337',
    deltaBg: '#FCE7F3',
    deltaLabelColor: '#BE185D',
    deltaValColor: '#9D174D',
    cheerStart: '#E11D48',
    cheerEnd: '#BE185D',
    cheerColor: '#FFFFFF',
    buildCatchphrases: (b) => [
      `🌸 ซารังเฮโย! สาขา${b} ฮอตเกินต้าน ออร์เดอร์รัวจนทุบสถิติเดิมขาดลอย!`,
      `💖 ฟินทั้งลูกค้า ฟินทั้งร้าน! ทีมสาขา${b} เก่งมาก ทุบนิวไฮสวยงามสุดๆ!`,
      `✨ ดอกไม้บานสะพรั่งรับยอดใหม่! สาขา${b} ปังไม่ไหวแล้วครับ!`,
    ],
  },
  cyber_volt: {
    headerStart: '#0F172A',
    headerEnd: '#1E3A8A',
    pillBg: '#FACC15',
    pillColor: '#0F172A',
    pillText: '⚡ OVERDRIVE RECORD',
    titleText: 'พลังทะลุพิกัด! ฟาดสถิติเดิม ⚡',
    titleColor: '#E0F2FE',
    bodyBg: '#0F172A',
    branchColor: '#FACC15',
    dateColor: '#94A3B8',
    panelBg: '#1E293B',
    panelBorder: '#38BDF8',
    labelColor: '#38BDF8',
    labelText: '⚡ HIGH-VOLTAGE NEW HIGH',
    amountColor: '#FACC15',
    tileBg: '#0F172A',
    tileLabelColor: '#94A3B8',
    tileValColor: '#F8FAFC',
    deltaBg: '#172554',
    deltaLabelColor: '#38BDF8',
    deltaValColor: '#FACC15',
    cheerStart: '#0284C7',
    cheerEnd: '#1D4ED8',
    cheerColor: '#FFFFFF',
    cheerBorder: '#38BDF8',
    buildCatchphrases: (b) => [
      `⚡ ฟาดสถิติเดิมขาดกระจุย! สาขา${b} ชาร์จพลังเต็ม 1000% ยอดพุ่งเกินต้าน!`,
      `🔋 สปีดระดับซุปเปอร์ชาร์จ! ทีมสาขา${b} ปิดออร์เดอร์ไว ทำลายสถิติเรียบร้อย!`,
      `🌩️ ฟ้าผ่ากลางตาราง! สาขา${b} ทุบสถิติสูงสุดตลอดกาลอย่างยิ่งใหญ่!`,
    ],
  },
  disco_party: {
    headerStart: '#701A75',
    headerEnd: '#0E7490',
    pillBg: '#FDE047',
    pillColor: '#4A044E',
    pillText: '🪩 NIGHT FEVER RECORD',
    titleText: 'ยอดเดือดยันปิดร้าน! ฉลองเลย 🕺',
    titleColor: '#FDF4FF',
    bodyBg: '#1E1B4B',
    branchColor: '#F472B6',
    dateColor: '#C4B5FD',
    panelBg: '#2E1065',
    panelBorder: '#EC4899',
    labelColor: '#F9A8D4',
    labelText: '🪩 SUPERSTAR ALL-TIME HIGH',
    amountColor: '#FDE047',
    tileBg: '#1E1B4B',
    tileLabelColor: '#C4B5FD',
    tileValColor: '#FFFFFF',
    deltaBg: '#4A044E',
    deltaLabelColor: '#F472B6',
    deltaValColor: '#FDE047',
    cheerStart: '#DB2777',
    cheerEnd: '#7C3AED',
    cheerColor: '#FFFFFF',
    cheerBorder: '#F472B6',
    buildCatchphrases: (b) => [
      `🪩 ปาร์ตี้ตีสองต้องมาแล้ว! สาขา${b} ยอดเดือดยันปิดร้าน ทำลายสถิติเรียบร้อย!`,
      `🕺 เปิดฟลอร์ฉลองให้ทีมสาขา${b}! ฟอร์มซุปเปอร์สตาร์ของจริง!`,
      `🥂 คืนนี้มีแต่คำว่าปัง! สาขา${b} สร้างสถิติใหม่ให้จดจำไปอีกนาน!`,
    ],
  },
  ocean_wave: {
    headerStart: '#0C4A6E',
    headerEnd: '#0284C7',
    pillBg: '#E0F2FE',
    pillColor: '#0369A1',
    pillText: '🌊 TIDAL WAVE RECORD',
    titleText: 'คลื่นยอดขายถล่มทลาย! 🌊✨',
    titleColor: '#FFFFFF',
    bodyBg: '#F0F9FF',
    branchColor: '#0369A1',
    dateColor: '#0284C7',
    panelBg: '#FFFFFF',
    panelBorder: '#38BDF8',
    labelColor: '#0284C7',
    labelText: '🌊 สถิติใหม่คลื่นออร์เดอร์ซัดกระหน่ำ',
    amountColor: '#0C4A6E',
    tileBg: '#E0F2FE',
    tileLabelColor: '#0369A1',
    tileValColor: '#0C4A6E',
    deltaBg: '#FEF3C7',
    deltaLabelColor: '#B45309',
    deltaValColor: '#D97706',
    cheerStart: '#0284C7',
    cheerEnd: '#0369A1',
    cheerColor: '#FFFFFF',
    buildCatchphrases: (b) => [
      `🌊 คลื่นออร์เดอร์ซัดกระหน่ำไม่หยุด! ทีมสาขา${b} เอาอยู่ทุกจาน ทุบสถิติสุดปัง!`,
      `🏄‍♂️ โต้คลื่นยอดขายทะลุสถิติเดิม! สาขา${b} แรงดีไม่มีตกเลยครับ!`,
      `💙 สดชื่นรับยอดนิวไฮ! ขอบคุณความทุ่มเทของทีมงานสาขา${b} ทุกคนครับ!`,
    ],
  },
};

function createModernCelebrationBubble(
  nh: NewHighRecord,
  palette: ModernCelebrationPalette,
  catchphraseIdx?: number
): FlexBubble {
  const cheerText = pickItem(palette.buildCatchphrases(nh.branchName), catchphraseIdx);

  const cheerBox: Record<string, unknown> = {
    type: 'box',
    layout: 'vertical',
    background: {
      type: 'linearGradient',
      angle: '90deg',
      startColor: palette.cheerStart,
      endColor: palette.cheerEnd,
    },
    cornerRadius: '10px',
    paddingAll: '12px',
    margin: 'sm',
    contents: [
      {
        type: 'text',
        text: cheerText,
        color: palette.cheerColor,
        size: 'xs',
        weight: 'bold',
        align: 'center',
        wrap: true,
      },
    ],
  };

  if (palette.cheerBorder) {
    cheerBox.borderColor = palette.cheerBorder;
    cheerBox.borderWidth = '1px';
  }

  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      background: {
        type: 'linearGradient',
        angle: '135deg',
        startColor: palette.headerStart,
        endColor: palette.headerEnd,
      },
      paddingAll: '16px',
      alignItems: 'center',
      contents: [
        {
          type: 'box',
          layout: 'vertical',
          backgroundColor: palette.pillBg,
          cornerRadius: '20px',
          paddingTop: '4px',
          paddingBottom: '4px',
          paddingStart: '12px',
          paddingEnd: '12px',
          contents: [
            {
              type: 'text',
              text: palette.pillText,
              size: 'xxs',
              weight: 'bold',
              color: palette.pillColor,
              align: 'center',
            },
          ],
        },
        {
          type: 'text',
          text: palette.titleText,
          color: palette.titleColor,
          size: 'sm',
          weight: 'bold',
          align: 'center',
          margin: 'sm',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      paddingAll: '16px',
      backgroundColor: palette.bodyBg,
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          alignItems: 'center',
          contents: [
            {
              type: 'text',
              text: `🍗 สาขา${nh.branchName}`,
              weight: 'bold',
              size: 'lg',
              color: palette.branchColor,
              flex: 1,
            },
            {
              type: 'text',
              text: `📅 ${nh.date}`,
              size: 'xs',
              color: palette.dateColor,
              align: 'end',
            },
          ],
        },
        {
          type: 'box',
          layout: 'vertical',
          backgroundColor: palette.panelBg,
          borderColor: palette.panelBorder,
          borderWidth: '2px',
          cornerRadius: '12px',
          paddingAll: '14px',
          margin: 'sm',
          contents: [
            {
              type: 'text',
              text: palette.labelText,
              size: 'xs',
              color: palette.labelColor,
              weight: 'bold',
            },
            {
              type: 'text',
              text: `${formatThbNumber(nh.newTotal)} ฿`,
              size: '3xl',
              weight: 'bold',
              color: palette.amountColor,
              margin: 'xs',
            },
            {
              type: 'box',
              layout: 'horizontal',
              spacing: 'sm',
              margin: 'md',
              contents: [
                {
                  type: 'box',
                  layout: 'vertical',
                  flex: 1,
                  backgroundColor: palette.tileBg,
                  cornerRadius: '8px',
                  paddingAll: '8px',
                  contents: [
                    {
                      type: 'text',
                      text: 'สถิติเดิม',
                      size: 'xxs',
                      color: palette.tileLabelColor,
                    },
                    {
                      type: 'text',
                      text: `${formatThbNumber(nh.prevMax)} ฿`,
                      size: 'xs',
                      weight: 'bold',
                      color: palette.tileValColor,
                      margin: 'xs',
                    },
                  ],
                },
                {
                  type: 'box',
                  layout: 'vertical',
                  flex: 1,
                  backgroundColor: palette.deltaBg,
                  cornerRadius: '8px',
                  paddingAll: '8px',
                  contents: [
                    {
                      type: 'text',
                      text: `ทุบเพิ่ม (+${nh.pct}%)`,
                      size: 'xxs',
                      weight: 'bold',
                      color: palette.deltaLabelColor,
                    },
                    {
                      type: 'text',
                      text: `+${formatThbNumber(nh.diff)} ฿`,
                      size: 'xs',
                      weight: 'bold',
                      color: palette.deltaValColor,
                      margin: 'xs',
                    },
                  ],
                },
              ],
            },
          ],
        },
        cheerBox,
      ],
    },
  };
}

export function createCelebrationBubble(
  nh: NewHighRecord,
  theme?: CelebrationTheme,
  catchphraseIdx?: number
): FlexBubble {
  const chosenTheme = theme ?? pickItem(CELEBRATION_THEMES);
  switch (chosenTheme) {
    case 'hall_of_fame':
      return createCelebrationHallOfFame(nh, catchphraseIdx);
    case 'rocket':
      return createCelebrationRocket(nh, catchphraseIdx);
    case 'champion':
      return createCelebrationChampion(nh, catchphraseIdx);
    case 'festival':
      return createCelebrationFestival(nh, catchphraseIdx);
    case 'crispy_gold':
    case 'emerald_vip':
    case 'sakura_bloom':
    case 'cyber_volt':
    case 'disco_party':
    case 'ocean_wave':
      return createModernCelebrationBubble(
        nh,
        MODERN_CELEBRATION_PALETTES[chosenTheme],
        catchphraseIdx
      );
    default:
      return createCelebrationFestival(nh, catchphraseIdx);
  }
}

export function createCelebrationFlexMessage(
  nh: NewHighRecord,
  theme?: CelebrationTheme
): FlexMessageObject {
  return {
    type: 'flex',
    altText: `🏆✨ ยินดีด้วยค่ะ! สาขา${nh.branchName} ทุบสถิติยอดขายสูงสุดตลอดกาล (NEW HIGH)!`,
    contents: createCelebrationBubble(nh, theme),
  };
}

/**
 * Packs 1..12 New High branch celebrations into a SINGLE Flex Message object
 * (single bubble when count === 1, Flex Carousel when count >= 2)
 * so multiple branches hitting New High on the same day cost ZERO extra push calls!
 */
export function buildCelebrationCarousel(
  newHighs: NewHighRecord[],
  theme?: CelebrationTheme
): FlexMessageObject | null {
  if (!newHighs || newHighs.length === 0) return null;

  if (newHighs.length === 1) {
    return createCelebrationFlexMessage(newHighs[0], theme);
  }

  // Pick distinct themes across multiple branches in the same carousel when no fixed theme is passed
  const shuffledThemes = [...CELEBRATION_THEMES].sort(() => Math.random() - 0.5);
  const bubbles = newHighs.slice(0, 12).map((nh, idx) =>
    createCelebrationBubble(nh, theme ?? shuffledThemes[idx % shuffledThemes.length])
  );
  const branchNames = newHighs.map((nh) => nh.branchName).join(', ');

  return {
    type: 'flex',
    altText: `🏆✨ ยินดีด้วยค่ะ! สาขา${branchNames} ทุบสถิติยอดขายสูงสุดตลอดกาล (NEW HIGH)!`,
    contents: {
      type: 'carousel',
      contents: bubbles,
    },
  };
}
