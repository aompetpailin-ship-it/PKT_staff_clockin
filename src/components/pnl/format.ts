/**
 * Client-side formatting helpers for the P&L module.
 * Uses fixed 'en-US' number formatting so server/client output never diverges.
 */

export function baht(value: number | null | undefined, decimals = 0): string {
  const n = Number.isFinite(value as number) ? (value as number) : 0;
  const sign = n < 0 ? '-' : '';
  return `${sign}฿${Math.abs(n).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function signedBaht(value: number | null | undefined, decimals = 0): string {
  const n = Number.isFinite(value as number) ? (value as number) : 0;
  if (n === 0) return baht(0, decimals);
  return `${n > 0 ? '+' : '-'}${baht(Math.abs(n), decimals)}`;
}

export function compactBaht(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}฿${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}฿${Math.round(abs / 1_000)}k`;
  return `${sign}฿${Math.round(abs)}`;
}

export function pct(value: number | null | undefined, decimals = 1): string {
  const n = Number.isFinite(value as number) ? (value as number) : 0;
  return `${n.toFixed(decimals)}%`;
}

export function signedPct(value: number | null | undefined, decimals = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-';
  return `${value > 0 ? '+' : ''}${value.toFixed(decimals)}%`;
}

export const THAI_MONTHS_FULL = [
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

/** "2026-09" -> "กันยายน 2026" */
export function formatMonthLabel(monthYear: string): string {
  const [y, m] = monthYear.split('-');
  const idx = Number(m) - 1;
  if (!y || idx < 0 || idx > 11) return monthYear;
  return `${THAI_MONTHS_FULL[idx]} ${y}`;
}

export function getNextMonth(monthYear: string): string {
  const [y, m] = monthYear.split('-').map(Number);
  if (m === 12) return `${y + 1}-01`;
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function formatThaiDateTime(date: Date = new Date()): string {
  return date.toLocaleString('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  });
}

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

/** Strip the legacy "[Capex] " prefix and trailing "(Category)" tag from migrated descriptions. */
export function cleanCapexDescription(desc: string): string {
  return (desc || '')
    .replace(/^\[Capex\]\s*/i, '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim();
}

export const SOURCE_LABELS: Record<string, string> = {
  DAILY_SALES: 'Sales Sync',
  MANUAL: 'บันทึกเอง',
  CSV_IMPORT: 'นำเข้า CSV',
  D1_MIGRATION: 'ข้อมูลเดิม (D1)',
  LEGACY_MONTHLY_AGG: 'ยอดรวมรายเดือนเดิม',
};
