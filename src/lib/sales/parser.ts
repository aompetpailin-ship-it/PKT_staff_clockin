import { getThaiDateStr, getThaiTimeString } from '@/lib/dateUtils';
import { parseThaiYear } from '@/lib/sales/thaiMonthParser';

export type DailySalesChannelCode =
  | 'storefront'
  | 'lineman'
  | 'grab'
  | 'shopee'
  | 'dotdash';

export const DAILY_SALES_CHANNEL_LABELS: Record<DailySalesChannelCode, string> = {
  storefront: 'หน้าร้าน',
  lineman: 'Lineman',
  grab: 'Grab',
  shopee: 'Shopee',
  dotdash: 'Dotdash',
};

const CHANNEL_MATCH_PATTERNS: Record<DailySalesChannelCode, string[]> = {
  storefront: ['หน้าร้าน', 'storefront'],
  lineman: ['Lineman', 'Line\\s*Man', 'ไลน์แมน'],
  grab: ['Grab', 'แกร็บ'],
  shopee: ['Shopee', 'ShopeeFood', 'ช้อปปี้'],
  dotdash: ['Dotdash', 'Dot\\s*Dash'],
};

export interface BranchSalesParserConfig {
  slug: string;
  nameTh: string;
  aliases?: string[];
  channels: DailySalesChannelCode[];
  reportGroup?: 'ADMIN_ONLY' | 'PARTNER_GROUP';
}

export const DEFAULT_BRANCH_PARSER_CONFIGS: BranchSalesParserConfig[] = [
  {
    slug: 'ladprao',
    nameTh: 'ลาดพร้าว',
    channels: ['storefront', 'lineman', 'grab', 'shopee'],
    reportGroup: 'ADMIN_ONLY',
  },
  {
    slug: 'thepharak',
    nameTh: 'เทพรักษ์',
    channels: ['storefront', 'lineman', 'grab'],
    reportGroup: 'ADMIN_ONLY',
  },
  {
    slug: 'muangthong',
    nameTh: 'เมืองทอง',
    channels: ['storefront', 'lineman', 'grab'],
    reportGroup: 'PARTNER_GROUP',
  },
  {
    slug: 'pinklao',
    nameTh: 'ปิ่นเกล้า',
    channels: ['storefront', 'lineman', 'grab', 'dotdash'],
    reportGroup: 'PARTNER_GROUP',
  },
];

export interface ParsedSalesDate {
  dateStr: string;      // Canonical ISO 'YYYY-MM-DD'
  displayDate: string;  // 'DD/MM/YYYY' (CE)
  day: number;
  month: number;
  year: number;
}

export interface ParsedBranchSales {
  branchSlug: string;
  branchNameTh: string;
  reportGroup: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  channels: Record<string, number>;      // Keyed by canonical channelCode (e.g. 'storefront')
  channelLabels: Record<string, number>; // Keyed by display label (e.g. 'หน้าร้าน')
  total: number;
}

export interface ParsedSalesInput {
  dateStr: string;      // Canonical ISO 'YYYY-MM-DD'
  displayDate: string;  // 'DD/MM/YYYY'
  timestamp: string;    // 'YYYY-MM-DD HH:mm:ss' (Asia/Bangkok)
  branches: ParsedBranchSales[];
  grandTotal: number;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() + 1 === month &&
    d.getUTCDate() === day
  );
}

/**
 * Formats canonical ISO 'YYYY-MM-DD' to Thai display 'DD/MM/YYYY'.
 */
export function isoToDisplayDate(dateStr: string): string {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

/**
 * Parses a date string in DD/MM/YYYY, DD-MM-YY (BE/CE), DD.MM.YYYY, or YYYY-MM-DD format
 * into canonical ISO 'YYYY-MM-DD' (CE).
 * Fixes Code.gs:461 bug where 2-digit BE year '69' became '2069' instead of '2026'.
 */
export function parseSalesDate(
  rawStr: string,
  referenceDate: Date = new Date()
): ParsedSalesDate | null {
  if (!rawStr) return null;
  const clean = String(rawStr).replace(/^'/, '').trim();

  // ISO YYYY-MM-DD / YYYY/MM/DD
  let m = clean.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (m) {
    const year = parseThaiYear(m[1]);
    const month = parseInt(m[2], 10);
    const day = parseInt(m[3], 10);
    if (!isValidCalendarDate(year, month, day)) return null;
    const dd = String(day).padStart(2, '0');
    const mm = String(month).padStart(2, '0');
    return {
      dateStr: `${year}-${mm}-${dd}`,
      displayDate: `${dd}/${mm}/${year}`,
      day,
      month,
      year,
    };
  }

  // Thai DD/MM/YYYY or DD/MM/YY or DD/MM
  m = clean.match(/^(\d{1,2})[\/\-\.](\d{1,2})(?:[\/\-\.](\d{2,4}))?$/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    const fallbackYear = parseInt(getThaiDateStr(referenceDate).slice(0, 4), 10);
    const year = m[3] ? parseThaiYear(m[3]) : fallbackYear;
    if (!isValidCalendarDate(year, month, day)) return null;
    const dd = String(day).padStart(2, '0');
    const mm = String(month).padStart(2, '0');
    return {
      dateStr: `${year}-${mm}-${dd}`,
      displayDate: `${dd}/${mm}/${year}`,
      day,
      month,
      year,
    };
  }

  return null;
}

/**
 * Normalizes channel name/code to canonical DailySalesChannelCode.
 */
export function normalizeChannelCode(input: string): DailySalesChannelCode | null {
  const clean = input.trim().toLowerCase();
  if (clean === 'storefront' || clean === 'หน้าร้าน') return 'storefront';
  if (clean === 'lineman' || clean === 'line man' || clean === 'ไลน์แมน') return 'lineman';
  if (clean === 'grab' || clean === 'แกร็บ') return 'grab';
  if (clean === 'shopee' || clean === 'shopeefood' || clean === 'ช้อปปี้') return 'shopee';
  if (clean === 'dotdash' || clean === 'dot dash') return 'dotdash';
  return null;
}

/**
 * Detects whether a LINE chat text message looks like a daily sales submission form.
 */
export function isSalesInputMessage(
  text: string,
  configs: BranchSalesParserConfig[] = DEFAULT_BRANCH_PARSER_CONFIGS
): boolean {
  if (!text) return false;
  const branchNames = configs
    .flatMap((b) => [b.nameTh, ...(b.aliases || [])])
    .filter(Boolean)
    .map(escapeRegex);

  if (branchNames.length === 0) return false;

  const headerRegex = new RegExp(`(?:\\[|\\(|【)\\s*(?:${branchNames.join('|')})\\s*(?:\\]|\\)|】)`, 'i');
  const allChannelPatterns = Object.values(CHANNEL_MATCH_PATTERNS).flat();
  const channelRegex = new RegExp(`(?:${allChannelPatterns.join('|')})\\s*[:\\-=]`, 'i');

  return headerRegex.test(text) && channelRegex.test(text);
}

/**
 * Parses LINE daily sales text input using dynamic DB branch/channel configs
 * (falling back to the 4 default PKT branches).
 *
 * Fixes both legacy Code.gs bugs:
 * 1. 2-digit Thai BE year (e.g. 'วันที่ 05/10/69') parses as 2026-10-05 (not 2069).
 * 2. Channel separators support ':', '=', AND '-' (e.g. 'Grab - 1,500').
 */
export function parseSalesInput(
  text: string,
  configs: BranchSalesParserConfig[] = DEFAULT_BRANCH_PARSER_CONFIGS,
  referenceDate: Date = new Date()
): ParsedSalesInput {
  const todayIso = getThaiDateStr(referenceDate);
  const thaiTime = getThaiTimeString(referenceDate);

  let dateStr = todayIso;
  let displayDate = isoToDisplayDate(todayIso);

  const dateMatch = text.match(
    /วันที่\s*[:=\-]?\s*(\d{1,2}[\/\-\.]\d{1,2}(?:[\/\-\.]\d{2,4})?|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})/i
  );
  if (dateMatch) {
    const parsedDate = parseSalesDate(dateMatch[1], referenceDate);
    if (parsedDate) {
      dateStr = parsedDate.dateStr;
      displayDate = parsedDate.displayDate;
    }
  }

  const allBranchTokens = configs
    .flatMap((b) => [b.nameTh, ...(b.aliases || [])])
    .filter(Boolean)
    .map(escapeRegex);
  const nextBranchLookahead = allBranchTokens.length > 0
    ? `(?=(?:\\[|\\(|【)?(?:${allBranchTokens.join('|')})(?:\\]|\\)|】)?|$)`
    : '$';

  const branches: ParsedBranchSales[] = [];
  let grandTotal = 0;

  for (const branch of configs) {
    const tokens = [branch.nameTh, ...(branch.aliases || [])]
      .filter(Boolean)
      .map(escapeRegex);
    if (tokens.length === 0) continue;

    const branchRegex = new RegExp(
      `(?:\\[|\\(|【)?(?:${tokens.join('|')})(?:\\]|\\)|】)?([\\s\\S]*?)${nextBranchLookahead}`,
      'i'
    );
    const match = text.match(branchRegex);
    if (!match) continue;

    const sectionText = match[1];
    const channels: Record<string, number> = {};
    const channelLabels: Record<string, number> = {};
    let branchTotal = 0;

    for (const chCode of branch.channels) {
      const patterns = CHANNEL_MATCH_PATTERNS[chCode] || [escapeRegex(chCode)];
      const chRegex = new RegExp(
        `(?:${patterns.join('|')})\\s*[:=\\-]?\\s*([0-9,]+(?:\\.[0-9]+)?)`,
        'i'
      );
      const chMatch = sectionText.match(chRegex);
      let amount = 0;
      if (chMatch) {
        const parsed = parseFloat(chMatch[1].replace(/,/g, ''));
        amount = Number.isFinite(parsed) && parsed >= 0 ? round2(parsed) : 0;
      }
      channels[chCode] = amount;
      channelLabels[DAILY_SALES_CHANNEL_LABELS[chCode] || chCode] = amount;
      branchTotal = round2(branchTotal + amount);
    }

    branches.push({
      branchSlug: branch.slug,
      branchNameTh: branch.nameTh,
      reportGroup: branch.reportGroup || 'ADMIN_ONLY',
      channels,
      channelLabels,
      total: branchTotal,
    });
    grandTotal = round2(grandTotal + branchTotal);
  }

  return {
    dateStr,
    displayDate,
    timestamp: `${todayIso} ${thaiTime}`,
    branches,
    grandTotal,
  };
}

/**
 * Generates the copy-paste raw text sales entry template for 1-on-1 LINE chat.
 */
export function getRawTextTemplate(
  dateStrOrDisplay?: string,
  configs: BranchSalesParserConfig[] = DEFAULT_BRANCH_PARSER_CONFIGS
): string {
  const displayDate = dateStrOrDisplay
    ? dateStrOrDisplay.includes('-')
      ? isoToDisplayDate(dateStrOrDisplay)
      : dateStrOrDisplay
    : isoToDisplayDate(getThaiDateStr());

  const branchBlocks = configs.map((b) => {
    const lines = [`[${b.nameTh}]`];
    for (const ch of b.channels) {
      lines.push(`${DAILY_SALES_CHANNEL_LABELS[ch] || ch}: `);
    }
    return lines.join('\n');
  });

  return `🍗 บันทึกยอดขายประจำวัน ร้านผมขอทอด 🍗
📅 ประจำวันที่: ${displayDate}

รบกวนคัดลอกข้อความด้านล่างนี้ แล้วใส่ตัวเลขยอดขายแต่ละช่องทางส่งกลับมาได้เลยนะคะ ✨

${branchBlocks.join('\n\n')}`;
}
