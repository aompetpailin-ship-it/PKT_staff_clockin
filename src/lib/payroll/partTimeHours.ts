/**
 * Pure Part-Time working hours & OT splitter (shared across server payroll summary and admin UI).
 *
 * Confirmed PKT business rules:
 * - Daily regular threshold: 8 hours/day (480 minutes). Excess minutes on the same `dateStr` = OT.
 * - No automatic break deduction (raw `clockOutAt - clockInAt` counts in full).
 * - Exact minute precision (no rounding down/up); monthly decimal hours computed from summed minutes.
 * - Auto-closed shifts (`[ปิดกะอัตโนมัติ: ลืมลงเวลาออก]`), open shifts (`clockOutAt === null`),
 *   and accidental < 1 min taps are excluded from totals and flagged for Admin review.
 */

export const PART_TIME_REGULAR_DAILY_MINUTES = 8 * 60; // 480 mins
export const AUTO_CLOSED_NOTE_MARKER = 'ปิดกะอัตโนมัติ';

export type PartTimeDayIssue = 'AUTO_CLOSED' | 'MISSING_CLOCK_OUT' | 'INVALID_SHORT' | null;

export interface PartTimeAttendanceInput {
  id: string;
  dateStr: string;
  clockInAt: Date | string;
  clockOutAt: Date | string | null;
  branchName?: string;
  branchCode?: string;
  notes?: string | null;
}

export interface PartTimeDailyBreakdown {
  dateStr: string;
  branchLabel: string;
  clockInTime: string;
  clockOutTime: string | null;
  totalMinutes: number;
  regularMinutes: number;
  otMinutes: number;
  totalHours: number;
  regularHours: number;
  otHours: number;
  issue: PartTimeDayIssue;
  issueLabel: string | null;
  notes: string | null;
}

export interface PartTimeHoursSummary {
  validDaysCount: number;
  otDaysCount: number;
  pendingReviewDaysCount: number;
  pendingReviewDates: string[];
  totalMinutes: number;
  regularMinutes: number;
  otMinutes: number;
  totalHours: number;
  regularHours: number;
  otHours: number;
  dailyDetails: PartTimeDailyBreakdown[];
}

export function isAutoClosedShiftNote(notes?: string | null): boolean {
  return Boolean(notes && notes.includes(AUTO_CLOSED_NOTE_MARKER));
}

export function stripAutoClosedNote(notes?: string | null): string {
  if (!notes) return '';
  return notes
    .replace(/\[ปิดกะอัตโนมัติ[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function minutesToDecimalHours(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.round((minutes / 60) * 100) / 100;
}

export function formatMinutesThai(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(safe / 60);
  const mins = safe % 60;
  if (hrs === 0 && mins === 0) return '0 ชม.';
  if (mins === 0) return `${hrs} ชม.`;
  if (hrs === 0) return `${mins} น.`;
  return `${hrs} ชม. ${mins} น.`;
}

function formatThaiClockTime(dt: Date): string {
  return dt.toLocaleTimeString('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function evaluateSinglePartTimeLog(log: {
  clockInAt: Date | string;
  clockOutAt: Date | string | null;
  notes?: string | null;
}): {
  issue: PartTimeDayIssue;
  issueLabel: string | null;
  totalMinutes: number;
  regularMinutes: number;
  otMinutes: number;
} {
  if (isAutoClosedShiftNote(log.notes)) {
    return {
      issue: 'AUTO_CLOSED',
      issueLabel: 'ลืมลงเวลาออก (ปิดกะอัตโนมัติ — รอแก้เวลาออก)',
      totalMinutes: 0,
      regularMinutes: 0,
      otMinutes: 0,
    };
  }
  if (!log.clockOutAt) {
    return {
      issue: 'MISSING_CLOCK_OUT',
      issueLabel: 'ยังไม่ลงเวลาออกงาน',
      totalMinutes: 0,
      regularMinutes: 0,
      otMinutes: 0,
    };
  }
  const inMs = new Date(log.clockInAt).getTime();
  const outMs = new Date(log.clockOutAt).getTime();
  const diffMinutes = Math.round((outMs - inMs) / 60000);
  if (!Number.isFinite(diffMinutes) || diffMinutes < 1) {
    return {
      issue: 'INVALID_SHORT',
      issueLabel: 'เวลาทำงานน้อยกว่า 1 นาที (ตรวจสอบการแตะผิด)',
      totalMinutes: 0,
      regularMinutes: 0,
      otMinutes: 0,
    };
  }
  const regularMinutes = Math.min(diffMinutes, PART_TIME_REGULAR_DAILY_MINUTES);
  const otMinutes = Math.max(0, diffMinutes - PART_TIME_REGULAR_DAILY_MINUTES);
  return {
    issue: null,
    issueLabel: null,
    totalMinutes: diffMinutes,
    regularMinutes,
    otMinutes,
  };
}

export function computePartTimeHoursSummary(
  logs: PartTimeAttendanceInput[]
): PartTimeHoursSummary {
  const byDate = new Map<string, PartTimeAttendanceInput[]>();
  for (const log of logs) {
    const list = byDate.get(log.dateStr) || [];
    list.push(log);
    byDate.set(log.dateStr, list);
  }

  const sortedDates = Array.from(byDate.keys()).sort();
  const dailyDetails: PartTimeDailyBreakdown[] = [];
  const pendingReviewDates: string[] = [];

  let validDaysCount = 0;
  let otDaysCount = 0;
  let totalMinutes = 0;
  let regularMinutes = 0;
  let otMinutes = 0;

  for (const dateStr of sortedDates) {
    const dayLogs = (byDate.get(dateStr) || []).slice().sort(
      (a, b) => new Date(a.clockInAt).getTime() - new Date(b.clockInAt).getTime()
    );

    let dayValidMinutes = 0;
    let dayIssue: PartTimeDayIssue = null;
    let dayIssueLabel: string | null = null;
    const branchLabels = new Set<string>();
    const notesList: string[] = [];

    for (const log of dayLogs) {
      if (log.branchCode || log.branchName) {
        branchLabels.add(
          log.branchCode && log.branchName
            ? `${log.branchCode} ${log.branchName}`
            : log.branchName || log.branchCode || ''
        );
      }
      if (log.notes?.trim()) {
        notesList.push(log.notes.trim());
      }

      const evalLog = evaluateSinglePartTimeLog(log);
      if (evalLog.issue) {
        // Prioritize AUTO_CLOSED > MISSING_CLOCK_OUT > INVALID_SHORT
        if (
          !dayIssue ||
          evalLog.issue === 'AUTO_CLOSED' ||
          (evalLog.issue === 'MISSING_CLOCK_OUT' && dayIssue === 'INVALID_SHORT')
        ) {
          dayIssue = evalLog.issue;
          dayIssueLabel = evalLog.issueLabel;
        }
      } else {
        dayValidMinutes += evalLog.totalMinutes;
      }
    }

    const firstLog = dayLogs[0];
    const lastLog = dayLogs[dayLogs.length - 1];
    const clockInTime = formatThaiClockTime(new Date(firstLog.clockInAt));
    const clockOutTime = lastLog.clockOutAt
      ? formatThaiClockTime(new Date(lastLog.clockOutAt))
      : null;

    let dayRegMins = 0;
    let dayOtMins = 0;

    if (dayValidMinutes > 0) {
      dayRegMins = Math.min(dayValidMinutes, PART_TIME_REGULAR_DAILY_MINUTES);
      dayOtMins = Math.max(0, dayValidMinutes - PART_TIME_REGULAR_DAILY_MINUTES);
      validDaysCount += 1;
      if (dayOtMins > 0) otDaysCount += 1;
      totalMinutes += dayValidMinutes;
      regularMinutes += dayRegMins;
      otMinutes += dayOtMins;
    }

    if (dayIssue) {
      pendingReviewDates.push(dateStr);
    }

    dailyDetails.push({
      dateStr,
      branchLabel: Array.from(branchLabels).join(', ') || '-',
      clockInTime,
      clockOutTime,
      totalMinutes: dayValidMinutes,
      regularMinutes: dayRegMins,
      otMinutes: dayOtMins,
      totalHours: minutesToDecimalHours(dayValidMinutes),
      regularHours: minutesToDecimalHours(dayRegMins),
      otHours: minutesToDecimalHours(dayOtMins),
      issue: dayIssue,
      issueLabel: dayIssueLabel,
      notes: notesList.join(' | ') || null,
    });
  }

  return {
    validDaysCount,
    otDaysCount,
    pendingReviewDaysCount: pendingReviewDates.length,
    pendingReviewDates,
    totalMinutes,
    regularMinutes,
    otMinutes,
    totalHours: minutesToDecimalHours(totalMinutes),
    regularHours: minutesToDecimalHours(regularMinutes),
    otHours: minutesToDecimalHours(otMinutes),
    dailyDetails,
  };
}
