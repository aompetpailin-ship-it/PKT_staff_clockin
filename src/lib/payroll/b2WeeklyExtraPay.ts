/**
 * Branch B2 (Thepharak) weekly extra-workday & day-off evening shift pay calculator.
 *
 * Confirmed PKT B2-only rules:
 * - Applies strictly to active/historical FULL_TIME STAFF whose home branch is B2 (excludes MANAGER, PART_TIME, and roaming B1 staff).
 * - Week cycle: ISO Monday–Sunday, attributed to the month containing the week's Sunday (prevents cross-month double-counting).
 * - When an eligible B2 staff works all 7 days of an ISO week (no full day off):
 *     - All 7 days full shift -> +450 THB (FULL_7TH_DAY)
 *     - Includes a B2 day-off evening shift (`shiftType === 'DAY_OFF_EVENING'`, 16:00-16:15) -> +250 THB (EVENING_7TH_DAY)
 * - Fewer than 7 days worked in a week -> 0 THB.
 */

export const B2_SEVENTH_DAY_FULL_PAY = 450;
export const B2_DAY_OFF_EVENING_PAY = 250;

export interface B2WeeklyExtraPayDetail {
  weekKey: string;
  mondayStr: string;
  sundayStr: string;
  daysWorked: number;
  type: 'FULL_7TH_DAY' | 'EVENING_7TH_DAY';
  amount: number;
  label: string;
}

export interface B2WeeklyExtraPayResult {
  totalPay: number;
  full7thDayWeeks: number;
  evening7thDayWeeks: number;
  details: B2WeeklyExtraPayDetail[];
}

export function isB2BranchInfo(branch: {
  code?: string | null;
  slug?: string | null;
  name?: string | null;
}): boolean {
  const code = (branch.code || '').trim().toUpperCase();
  const slug = (branch.slug || '').trim().toLowerCase();
  const name = (branch.name || '').trim().toLowerCase();
  return (
    code === 'B2' ||
    slug === 'thepharak' ||
    name.includes('b2') ||
    name.includes('theprak') ||
    name.includes('thepharak')
  );
}

function formatUtcDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getIsoWeekBounds(dateStr: string): {
  weekKey: string;
  mondayStr: string;
  sundayStr: string;
} {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const isoDay = utc.getUTCDay() === 0 ? 7 : utc.getUTCDay(); // 1=Mon .. 7=Sun

  const monday = new Date(utc);
  monday.setUTCDate(utc.getUTCDate() - (isoDay - 1));

  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);

  // ISO week number via Thursday
  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const weekKey = `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;

  return {
    weekKey,
    mondayStr: formatUtcDate(monday),
    sundayStr: formatUtcDate(sunday),
  };
}

/**
 * Returns the Monday date string needed to fully cover any ISO week whose Sunday falls in `monthYear`.
 * E.g. for `2026-12` (Dec 1 is Tue), returns `2026-11-30`.
 */
export function getMonthIsoWeekFetchStart(monthYear: string): string {
  return getIsoWeekBounds(`${monthYear}-01`).mondayStr;
}

export function computeB2WeeklyExtraPay(params: {
  monthYear: string;
  employee: {
    role: string;
    employmentType: string;
    homeBranchCode?: string | null;
    homeBranchSlug?: string | null;
    homeBranchName?: string | null;
  };
  attendances: Array<{
    dateStr: string;
    shiftType?: string | null;
  }>;
}): B2WeeklyExtraPayResult {
  const { monthYear, employee, attendances } = params;

  if (
    employee.role !== 'STAFF' ||
    employee.employmentType === 'PART_TIME' ||
    !isB2BranchInfo({
      code: employee.homeBranchCode,
      slug: employee.homeBranchSlug,
      name: employee.homeBranchName,
    })
  ) {
    return {
      totalPay: 0,
      full7thDayWeeks: 0,
      evening7thDayWeeks: 0,
      details: [],
    };
  }

  const weeks = new Map<
    string,
    {
      weekKey: string;
      mondayStr: string;
      sundayStr: string;
      uniqueDates: Set<string>;
      hasDayOffEvening: boolean;
    }
  >();

  for (const att of attendances) {
    if (!att.dateStr || att.dateStr.length < 10) continue;
    const bounds = getIsoWeekBounds(att.dateStr);
    // Attribute each ISO week strictly to the month of its Sunday
    if (bounds.sundayStr.slice(0, 7) !== monthYear) continue;

    let bucket = weeks.get(bounds.weekKey);
    if (!bucket) {
      bucket = {
        ...bounds,
        uniqueDates: new Set<string>(),
        hasDayOffEvening: false,
      };
      weeks.set(bounds.weekKey, bucket);
    }
    bucket.uniqueDates.add(att.dateStr);
    if (att.shiftType === 'DAY_OFF_EVENING') {
      bucket.hasDayOffEvening = true;
    }
  }

  const details: B2WeeklyExtraPayDetail[] = [];
  let totalPay = 0;
  let full7thDayWeeks = 0;
  let evening7thDayWeeks = 0;

  const sortedWeeks = Array.from(weeks.values()).sort((a, b) =>
    a.mondayStr.localeCompare(b.mondayStr)
  );

  for (const w of sortedWeeks) {
    if (w.uniqueDates.size < 7) continue;

    if (w.hasDayOffEvening) {
      evening7thDayWeeks += 1;
      totalPay += B2_DAY_OFF_EVENING_PAY;
      details.push({
        weekKey: w.weekKey,
        mondayStr: w.mondayStr,
        sundayStr: w.sundayStr,
        daysWorked: w.uniqueDates.size,
        type: 'EVENING_7TH_DAY',
        amount: B2_DAY_OFF_EVENING_PAY,
        label: 'กะเย็นวันหยุด B2 (วันที่ 7)',
      });
    } else {
      full7thDayWeeks += 1;
      totalPay += B2_SEVENTH_DAY_FULL_PAY;
      details.push({
        weekKey: w.weekKey,
        mondayStr: w.mondayStr,
        sundayStr: w.sundayStr,
        daysWorked: w.uniqueDates.size,
        type: 'FULL_7TH_DAY',
        amount: B2_SEVENTH_DAY_FULL_PAY,
        label: 'ทำงานเต็มวันครบ 7 วัน/สัปดาห์ (B2)',
      });
    }
  }

  return {
    totalPay,
    full7thDayWeeks,
    evening7thDayWeeks,
    details,
  };
}
