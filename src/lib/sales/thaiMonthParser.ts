import { getThaiDateStr } from '@/lib/dateUtils';

export const THAI_MONTHS_SHORT = [
  '',
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const;

export const THAI_MONTHS_FULL = [
  '',
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
] as const;

export interface ParsedThaiMonthQuery {
  month: number;      // 1-12
  year: number;       // 4-digit CE year (e.g. 2026)
  monthYear: string;  // 'YYYY-MM'
  label: string;      // e.g. 'พ.ย. 69'
}

const MONTH_PATTERNS: Array<{ m: number; regex: RegExp }> = [
  { m: 1, regex: /(มกราคม|ม\.ค\.?|มค)/i },
  { m: 2, regex: /(กุมภาพันธ์|ก\.พ\.?|กพ)/i },
  { m: 3, regex: /(มีนาคม|มี\.ค\.?|มีค)/i },
  { m: 4, regex: /(เมษายน|เม\.ย\.?|เมย)/i },
  { m: 5, regex: /(พฤษภาคม|พ\.ค\.?|พค)/i },
  { m: 6, regex: /(มิถุนายน|มิ\.ย\.?|มิย)/i },
  { m: 7, regex: /(กรกฎาคม|ก\.ค\.?|กค)/i },
  { m: 8, regex: /(สิงหาคม|ส\.ค\.?|สค)/i },
  { m: 9, regex: /(กันยายน|ก\.ย\.?|กย)/i },
  { m: 10, regex: /(ตุลาคม|ต\.ค\.?|ตค)/i },
  { m: 11, regex: /(พฤศจิกายน|พ\.ย\.?|พย)/i },
  { m: 12, regex: /(ธันวาคม|ธ\.ค\.?|ธค)/i },
];

/**
 * Converts a 2-digit or 4-digit CE/BE year to 4-digit CE year.
 * - 4-digit > 2500 (e.g. 2569) -> 2026
 * - 2-digit >= 50 (e.g. 69)    -> 2569 - 543 = 2026
 * - 2-digit < 50  (e.g. 26)    -> 2026
 */
export function parseThaiYear(rawYear: number | string): number {
  const y = typeof rawYear === 'number' ? rawYear : parseInt(String(rawYear).trim(), 10);
  if (Number.isNaN(y)) return y;
  if (y > 2500) return y - 543;
  if (y >= 0 && y < 100) {
    return y >= 50 ? 2500 + y - 543 : 2000 + y;
  }
  return y;
}

/**
 * Formats a month (1-12) and CE year (e.g. 2026) as Thai short label (e.g. 'พ.ย. 69').
 */
export function formatThaiMonthLabel(month: number, year: number): string {
  const ceYear = parseThaiYear(year);
  const beShort = (ceYear + 543) % 100;
  const mName = THAI_MONTHS_SHORT[month] || '';
  return `${mName} ${String(beShort).padStart(2, '0')}`;
}

/**
 * Parses Thai month queries such as:
 *   "พ.ย.", "พย", "พฤศจิกายน", "พ.ย. 69", "พ.ย.69", "ต.ค. 2569", "ธ.ค. 2025"
 * When year is omitted and requested month > current ICT month, rolls back to previous year.
 */
export function parseThaiMonthQuery(
  text: string,
  referenceDate: Date = new Date()
): ParsedThaiMonthQuery | null {
  if (!text) return null;
  const clean = text.trim();
  if (!clean) return null;

  let foundMonth: number | null = null;
  for (const entry of MONTH_PATTERNS) {
    if (entry.regex.test(clean)) {
      foundMonth = entry.m;
      break;
    }
  }
  if (!foundMonth) return null;

  const todayIso = getThaiDateStr(referenceDate); // YYYY-MM-DD in Asia/Bangkok
  const currYear = parseInt(todayIso.slice(0, 4), 10);
  const currMonth = parseInt(todayIso.slice(5, 7), 10);

  let targetYear = currYear;
  const yearMatch = clean.match(/(?:^|\D)(25\d{2}|20\d{2}|\d{2})(?=\D|$)/);
  if (yearMatch) {
    targetYear = parseThaiYear(yearMatch[1]);
  } else if (foundMonth > currMonth) {
    // e.g. In Jan 2026, "สรุป ธ.ค." means Dec 2025
    targetYear = currYear - 1;
  }

  const mm = String(foundMonth).padStart(2, '0');
  return {
    month: foundMonth,
    year: targetYear,
    monthYear: `${targetYear}-${mm}`,
    label: formatThaiMonthLabel(foundMonth, targetYear),
  };
}
