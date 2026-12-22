export interface DiligenceEvaluationResult {
  employeeId: string;
  monthYear: string;
  lateCount: number;
  leaveCount: number;
  absentCount: number;
  isEligible: boolean;
  isPendingShifts?: boolean;
  allowanceAmount: number;
  reason: string;
}

export const DILIGENCE_ALLOWANCE_AMOUNT = 500.0;
export const MAX_ALLOWED_LATE_COUNT = 3; // Up to 3 times allowed (4th time cuts allowance)
export const MIN_MONTHLY_SHIFTS = 20; // Minimum shifts worked in a month to be eligible for diligence allowance

/**
 * Evaluates monthly diligence allowance qualification for an employee.
 * New-hire eligibility is driven dynamically by `firstActiveDateStr` (derived from `employee.hiredAt`
 * with fallback to earliest of `createdAt` / first attendance in Asia/Bangkok) and `MIN_MONTHLY_SHIFTS`.
 */
export function evaluateMonthlyDiligence(
  employeeId: string,
  monthYear: string,
  lateCount: number,
  leaveCount: number,
  absentCount: number,
  employmentType?: string,
  role?: string,
  totalShifts?: number,
  firstActiveDateStr?: string | null,
  halfDayLeaveCount: number = 0,
  storeHolidayCount: number = 0,
  isInProgressMonth: boolean = false
): DiligenceEvaluationResult {
  const isManager = role === 'MANAGER' || role === 'ADMIN';
  const targetAllowance = isManager ? 1000.0 : 500.0;
  const effectiveMinShifts = Math.max(1, MIN_MONTHLY_SHIFTS - Math.max(0, storeHolidayCount));

  if (employmentType === 'PART_TIME') {
    return {
      employeeId,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      isEligible: false,
      allowanceAmount: 0,
      reason: 'พนักงาน Part-Time ไม่มีสิทธิ์รับเบี้ยขยัน (เฉพาะ Full-Time)',
    };
  }

  // True new hire check: started work after the 5th of the target month
  const isNewHireMidMonth = Boolean(firstActiveDateStr && firstActiveDateStr > `${monthYear}-05`);
  if (isNewHireMidMonth) {
    return {
      employeeId,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      isEligible: false,
      allowanceAmount: 0,
      reason: `เพิ่งเริ่มงานระหว่างเดือน (เริ่มงาน ${firstActiveDateStr} ปฏิบัติงาน ${totalShifts || 0}/${effectiveMinShifts} วัน)`,
    };
  }

  if (absentCount > 0) {
    return {
      employeeId,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      isEligible: false,
      allowanceAmount: 0,
      reason: `ขาดงาน ${absentCount} วัน (ตัดสิทธิ์เบี้ยขยัน)`,
    };
  }

  if (leaveCount > 0) {
    return {
      employeeId,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      isEligible: false,
      allowanceAmount: 0,
      reason: `มีการลางานเต็มวัน ${leaveCount} วัน (ตัดสิทธิ์เบี้ยขยัน)`,
    };
  }

  if (halfDayLeaveCount > 1) {
    return {
      employeeId,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      isEligible: false,
      allowanceAmount: 0,
      reason: `ลาครึ่งวัน ${halfDayLeaveCount} ครั้ง เกินโควตาที่อนุโลม (อนุโลมได้ไม่เกิน 1 ครั้ง/เดือน)`,
    };
  }

  if (lateCount >= 4) {
    return {
      employeeId,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      isEligible: false,
      allowanceAmount: 0,
      reason: `มาสาย ${lateCount} ครั้ง (อนุญาตสายได้ไม่เกิน 3 ครั้ง/เดือน)`,
    };
  }

  // Existing employee has not yet reached minimum shift count
  if (totalShifts !== undefined && totalShifts < effectiveMinShifts) {
    if (isInProgressMonth) {
      return {
        employeeId,
        monthYear,
        lateCount,
        leaveCount,
        absentCount,
        isEligible: false,
        isPendingShifts: true,
        allowanceAmount: 0,
        reason: `กำลังสะสมวันทำงาน (${totalShifts}/${effectiveMinShifts} วัน)`,
      };
    }
    return {
      employeeId,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      isEligible: false,
      allowanceAmount: 0,
      reason: `วันทำงานไม่ครบเกณฑ์ขั้นต่ำ (${totalShifts}/${effectiveMinShifts} วัน)`,
    };
  }

  const halfDayNote = halfDayLeaveCount === 1 ? ' (อนุโลมลาครึ่งวัน 1 ครั้ง)' : '';

  return {
    employeeId,
    monthYear,
    lateCount,
    leaveCount,
    absentCount,
    isEligible: true,
    allowanceAmount: targetAllowance,
    reason: `ผ่านเกณฑ์เบี้ยขยันประจำเดือน (${isManager ? 'Manager +1,000฿' : '+500฿'}, มาสาย ${lateCount} ครั้ง, ไม่ขาด ไม่ลาเต็มวัน${halfDayNote})`,
  };
}
