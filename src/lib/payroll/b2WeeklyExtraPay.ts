/**
 * Branch B2 (Thepharak) weekly extra-workday & day-off evening shift pay calculator.
 *
 * Confirmed PKT B2-only rules:
 * - Applies strictly to FULL_TIME STAFF whose home branch is B2 (excludes MANAGER, PART_TIME, and roaming B1 staff).
 * - Day-off evening cover shift (`shiftType === 'DAY_OFF_EVENING'`, 16:00-16:15 at B2):
 *     - Pays +250 THB in the month of that shift (`EVENING_7TH_DAY`), including during holiday/cross-year weeks (e.g. Dec 28 in W53).
 * - Full 7-day ISO week (Monday–Sunday, attributed to the month containing Sunday):
 *     - Works all 7 distinct days with NO `DAY_OFF_EVENING` shift -> +450 THB (`FULL_7TH_DAY`).
 *     - If the week contains a `DAY_OFF_EVENING` shift, it does NOT also pay +450 THB (no double-counting).
 */

export const B2_SEVENTH_DAY_FULL_PAY = 450;
export const B2_DAY_OFF_EVENING_PAY = 250;

export interface B2WeeklyExtraPayDetail {
  weekKey: string;
  mondayStr: string;
  sundayStr: string;
  dateStr?: string;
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

  const eveningDatesInMonth = new Set<string>();

  for (const att of attendances) {
    if (!att.dateStr || att.dateStr.length < 10) continue;
    const bounds = getIsoWeekBounds(att.dateStr);

    if (att.shiftType === 'DAY_OFF_EVENING' && att.dateStr.slice(0, 7) === monthYear) {
      eveningDatesInMonth.add(att.dateStr);
    }

    // Track ISO weeks whose Sunday falls in `monthYear` for 7-full-day +450 THB check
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

  // 1. Full 7-day weeks without DAY_OFF_EVENING -> +450 THB
  const sortedWeeks = Array.from(weeks.values()).sort((a, b) =>
    a.mondayStr.localeCompare(b.mondayStr)
  );
  for (const w of sortedWeeks) {
    if (w.uniqueDates.size < 7 || w.hasDayOffEvening) continue;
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

  // 2. B2 day-off evening shifts in this month -> +250 THB each
  const sortedEveningDates = Array.from(eveningDatesInMonth).sort();
  for (const dStr of sortedEveningDates) {
    const bounds = getIsoWeekBounds(dStr);
    const weekBucket = weeks.get(bounds.weekKey);
    evening7thDayWeeks += 1;
    totalPay += B2_DAY_OFF_EVENING_PAY;
    details.push({
      weekKey: bounds.weekKey,
      mondayStr: bounds.mondayStr,
      sundayStr: bounds.sundayStr,
      dateStr: dStr,
      daysWorked: weekBucket?.uniqueDates.size ?? 1,
      type: 'EVENING_7TH_DAY',
      amount: B2_DAY_OFF_EVENING_PAY,
      label: `กะเย็นวันหยุด B2 (${dStr})`,
    });
  }

  details.sort((a, b) => (a.dateStr || a.mondayStr).localeCompare(b.dateStr || b.mondayStr));

  return {
    totalPay,
    full7thDayWeeks,
    evening7thDayWeeks,
    details,
  };
}
