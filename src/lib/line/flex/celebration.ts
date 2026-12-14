import {
  FlexBubble,
  FlexMessageObject,
  formatThbNumber,
} from '@/lib/line/flex/dailySales';

export type CelebrationTheme = 'hall_of_fame' | 'rocket' | 'champion' | 'festival';

export const CELEBRATION_THEMES: readonly CelebrationTheme[] = [
  'hall_of_fame',
  'rocket',
  'champion',
  'festival',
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

  const bubbles = newHighs.slice(0, 12).map((nh) => createCelebrationBubble(nh, theme));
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
