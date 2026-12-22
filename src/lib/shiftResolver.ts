/**
 * Per-Employee & Per-Branch Shift Evaluation Engine
 * Supports:
 *  - BRANCH_DEFAULT / MORNING: Standard branch morning shift (e.g. 10:15 at B4, 09:00 at B1-B3)
 *  - EVENING: Dedicated evening staff (e.g. Bird / Kla at B4 starting 17:00)
 *  - SPLIT_SHIFT: Two-part daily staff (e.g. Lin at B4: morning prep ~11:00 exempt from late + evening main shift 18:00)
 *  - Stale cross-midnight open-shift detection (auto-close after 16 hours)
 */

export type ShiftProfile = 'BRANCH_DEFAULT' | 'MORNING' | 'EVENING' | 'SPLIT_SHIFT';

export const STALE_OPEN_SHIFT_HOURS = 16;
export const DEFAULT_EVENING_CUTOFF_HOUR = 15; // 15:00 ICT

export interface ShiftEmployeeInput {
  shiftProfile?: string | null;
  customShiftStartTime?: string | null;
  customEveningStartTime?: string | null;
  morningPrepExemptLate?: boolean | null;
}

export interface ShiftBranchInput {
  code?: string | null;
  slug?: string | null;
  name?: string | null;
  shiftStartTime?: string | null;
  eveningShiftStartTime?: string | null;
  eveningShiftCutoffHour?: number | null;
  lateGraceMins?: number | null;
  absentCutoffMins?: number | null;
}

export interface ShiftEvaluationInput {
  employee: ShiftEmployeeInput;
  branch: ShiftBranchInput;
  specificScheduleStartTime?: string | null;
  nowThaiHour: number;
  nowThaiMinute: number;
}

export interface ShiftEvaluationResult {
  shiftTimeStr: string;
  shiftLabel: string;
  shiftType: 'FULL_DAY' | 'EVENING_SHIFT' | 'MORNING_PREP' | 'DAY_OFF_EVENING';
  isEveningShift: boolean;
  isExemptPrep: boolean;
  lateMinutes: number;
  status: 'ON_TIME' | 'LATE' | 'ABSENT';
  lateGraceMins: number;
  absentCutoffMins: number;
}

export function isValidHHMM(val?: string | null): val is string {
  return Boolean(val && /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim()));
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function resolveShiftEvaluation(input: ShiftEvaluationInput): ShiftEvaluationResult {
  const { employee, branch, specificScheduleStartTime, nowThaiHour, nowThaiMinute } = input;
  const nowTotalMinutes = nowThaiHour * 60 + nowThaiMinute;

  const isB4Branch =
    branch.slug === 'pinklao' ||
    branch.code === 'B4' ||
    Boolean(branch.name?.includes('B4')) ||
    Boolean(branch.name?.includes('Pinklao'));

  const isB2Branch =
    branch.slug === 'thepharak' ||
    branch.code === 'B2' ||
    Boolean(branch.name?.includes('B2')) ||
    Boolean(branch.name?.includes('Theprak')) ||
    Boolean(branch.name?.includes('Thepharak'));

  const lateGraceMins = branch.lateGraceMins ?? 15;
  const absentCutoffMins = branch.absentCutoffMins ?? 30;
  const eveningCutoffHour =
    branch.eveningShiftCutoffHour ?? (isB4Branch ? DEFAULT_EVENING_CUTOFF_HOUR : DEFAULT_EVENING_CUTOFF_HOUR);

  const defaultMorningStart = isValidHHMM(specificScheduleStartTime)
    ? specificScheduleStartTime
    : isValidHHMM(branch.shiftStartTime)
    ? branch.shiftStartTime
    : isB4Branch
    ? '10:15'
    : '09:00';

  const defaultBranchEveningStart = isValidHHMM(branch.eveningShiftStartTime)
    ? branch.eveningShiftStartTime
    : isB4Branch
    ? '18:00'
    : null;

  const profile = (employee.shiftProfile || 'BRANCH_DEFAULT').toUpperCase() as ShiftProfile;

  let shiftTimeStr = defaultMorningStart;
  let shiftLabel = isB4Branch ? `กะเช้า (เริ่ม ${shiftTimeStr} น.)` : '';
  let shiftType: 'FULL_DAY' | 'EVENING_SHIFT' | 'MORNING_PREP' | 'DAY_OFF_EVENING' = 'FULL_DAY';
  let isEveningShift = false;
  let isExemptPrep = false;

  if (profile === 'EVENING') {
    // If an EVENING employee occasionally covers a morning shift (clock-in before 14:00 ICT),
    // evaluate against morning shift; from 14:00 ICT onwards evaluate against their custom evening start (e.g. 17:00).
    if (nowThaiHour < Math.min(eveningCutoffHour, 14)) {
      shiftTimeStr = defaultMorningStart;
      shiftLabel = `กะเช้า (เริ่ม ${shiftTimeStr} น.)`;
      shiftType = 'FULL_DAY';
      isEveningShift = false;
    } else {
      shiftTimeStr = isValidHHMM(employee.customShiftStartTime)
        ? employee.customShiftStartTime
        : defaultBranchEveningStart || '17:00';
      shiftLabel = `กะเย็น (เริ่ม ${shiftTimeStr} น.)`;
      shiftType = 'EVENING_SHIFT';
      isEveningShift = true;
    }
  } else if (profile === 'SPLIT_SHIFT') {
    if (nowThaiHour < eveningCutoffHour) {
      shiftTimeStr = isValidHHMM(employee.customShiftStartTime)
        ? employee.customShiftStartTime
        : '11:00';
      shiftType = 'MORNING_PREP';
      isEveningShift = false;
      isExemptPrep = Boolean(employee.morningPrepExemptLate);
      shiftLabel = isExemptPrep
        ? `กะเช้าเตรียมของ (ไม่นับสาย)`
        : `กะเช้า-Split (เริ่ม ${shiftTimeStr} น.)`;
    } else {
      shiftTimeStr = isValidHHMM(employee.customEveningStartTime)
        ? employee.customEveningStartTime
        : defaultBranchEveningStart || '18:00';
      shiftType = 'EVENING_SHIFT';
      isEveningShift = true;
      shiftLabel = `กะเย็น (เริ่ม ${shiftTimeStr} น.)`;
    }
  } else if (profile === 'MORNING') {
    shiftTimeStr = isValidHHMM(employee.customShiftStartTime)
      ? employee.customShiftStartTime
      : defaultMorningStart;
    shiftLabel = `กะเช้า (เริ่ม ${shiftTimeStr} น.)`;
    shiftType = 'FULL_DAY';
    isEveningShift = false;
  } else {
    // BRANCH_DEFAULT: preserve existing branch morning/evening auto-detection
    const branchHasEvening =
      branch.eveningShiftCutoffHour !== null &&
      branch.eveningShiftCutoffHour !== undefined &&
      defaultBranchEveningStart !== null
        ? true
        : isB4Branch && defaultBranchEveningStart !== null;

    if (branchHasEvening && defaultBranchEveningStart && nowThaiHour >= eveningCutoffHour) {
      shiftTimeStr = defaultBranchEveningStart;
      if (isB2Branch) {
        shiftLabel = `กะเย็นวันหยุด B2 (เริ่ม ${shiftTimeStr} น.)`;
        shiftType = 'DAY_OFF_EVENING';
      } else {
        shiftLabel = `กะเย็น (เริ่ม ${shiftTimeStr} น.)`;
        shiftType = 'EVENING_SHIFT';
      }
      isEveningShift = true;
    } else if (isValidHHMM(employee.customShiftStartTime)) {
      shiftTimeStr = employee.customShiftStartTime;
      shiftLabel = `กะเช้า (เริ่ม ${shiftTimeStr} น.)`;
    }
  }

  let lateMinutes = 0;
  let status: 'ON_TIME' | 'LATE' | 'ABSENT' = 'ON_TIME';

  if (!isExemptPrep) {
    const shiftTotalMinutes = parseMinutes(shiftTimeStr);
    if (nowTotalMinutes > shiftTotalMinutes) {
      lateMinutes = nowTotalMinutes - shiftTotalMinutes;
      if (lateMinutes > absentCutoffMins) {
        status = 'ABSENT';
      } else if (lateMinutes > lateGraceMins) {
        status = 'LATE';
      } else {
        status = 'ON_TIME';
      }
    }
  }

  return {
    shiftTimeStr,
    shiftLabel,
    shiftType,
    isEveningShift,
    isExemptPrep,
    lateMinutes,
    status,
    lateGraceMins,
    absentCutoffMins,
  };
}

/**
 * Returns true if an unclosed Attendance record is stale (>= 16 hours old)
 * and should be auto-closed instead of blocking a brand-new shift clock-in.
 */
export function shouldAutoCloseStaleShift(
  clockInAt: Date | string,
  now: Date = new Date(),
  staleHours: number = STALE_OPEN_SHIFT_HOURS
): boolean {
  const inDate = typeof clockInAt === 'string' ? new Date(clockInAt) : clockInAt;
  if (isNaN(inDate.getTime())) return false;
  const elapsedMs = now.getTime() - inDate.getTime();
  return elapsedMs >= staleHours * 60 * 60 * 1000;
}

export function computeAutoCloseTimestamp(clockInAt: Date | string, now: Date = new Date()): Date {
  const inDate = typeof clockInAt === 'string' ? new Date(clockInAt) : clockInAt;
  const plusNineHours = new Date(inDate.getTime() + 9 * 60 * 60 * 1000);
  const oneMinBeforeNow = new Date(now.getTime() - 60 * 1000);
  if (plusNineHours.getTime() <= oneMinBeforeNow.getTime()) {
    return plusNineHours;
  }
  return oneMinBeforeNow.getTime() > inDate.getTime() ? oneMinBeforeNow : inDate;
}

export function formatShiftProfileBadge(emp: ShiftEmployeeInput): {
  label: string;
  colorClass: string;
} {
  const p = (emp.shiftProfile || 'BRANCH_DEFAULT').toUpperCase();
  if (p === 'EVENING') {
    return {
      label: `🌙 กะเย็น ${emp.customShiftStartTime || '17:00'} น.`,
      colorClass: 'bg-indigo-100 text-indigo-800 border-indigo-200',
    };
  }
  if (p === 'SPLIT_SHIFT') {
    const m = emp.customShiftStartTime || '11:00';
    const e = emp.customEveningStartTime || '18:00';
    return {
      label: `🌗 Split ${m}/${e} น.${emp.morningPrepExemptLate ? ' (เช้าไม่นับสาย)' : ''}`,
      colorClass: 'bg-purple-100 text-purple-800 border-purple-200',
    };
  }
  if (p === 'MORNING') {
    return {
      label: `☀️ กะเช้า ${emp.customShiftStartTime || 'ปกติ'}`,
      colorClass: 'bg-amber-100 text-amber-800 border-amber-200',
    };
  }
  return {
    label: 'ตามเวลาสาขา',
    colorClass: 'bg-slate-100 text-slate-600 border-slate-200',
  };
}
