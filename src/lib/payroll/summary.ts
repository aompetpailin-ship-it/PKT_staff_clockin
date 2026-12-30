import { prisma } from '@/lib/prisma';
import { getThaiDateStr } from '@/lib/dateUtils';
import { evaluateMonthlyDiligence } from '@/lib/diligenceEngine';
import { roundMoney, toMoneyNumber } from '@/lib/money';
import { isPayrollPeriodLocked } from '@/lib/payroll/periodLock';
import { isHalfDayOrCoverAttendance } from '@/lib/payroll/recalculateDailyBonus';
import {
  computePartTimeHoursSummary,
  type PartTimeHoursSummary,
} from '@/lib/payroll/partTimeHours';
import {
  computeB2WeeklyExtraPay,
  getMonthIsoWeekFetchStart,
  type B2WeeklyExtraPayDetail,
} from '@/lib/payroll/b2WeeklyExtraPay';

export interface PayrollEmployeeSummary {
  employee: {
    id: string;
    fullName: string;
    nickname: string | null;
    role: string;
    employmentType: string;
    excludeFromSalesBonus: boolean;
    homeBranchId: string;
    homeBranchName: string;
    homeBranchCode: string;
    isActive: boolean;
  };
  shiftsCount: number;
  fullDayShiftsCount: number;
  eveningCoverShiftsCount: number;
  workedDaysCount: number;
  emergencyShiftsCount: number;
  emergencyPay: number;
  extraWorkdayPay: number;
  extraWorkdayDetails: B2WeeklyExtraPayDetail[];
  bonusAmount: number;
  bonusDaysCount: number;
  bonusDetails: Array<{
    id: string;
    dateStr: string;
    amount: number;
    reason: string;
    branchName: string;
    branchCode: string;
    totalSales: number;
  }>;
  diligenceAmount: number;
  diligenceStatus: string;
  diligenceEligible: boolean;
  lateCount: number;
  leaveCount: number;
  absentCount: number;
  totalExtraPay: number;
  totalDaysOff: number;
  weekdayDaysOffCount: number;
  weekendDaysOffCount: number;
  totalWeekendDeduction: number;
  dayOffDetails: Array<{
    dateStr: string;
    reason: string;
    type: string;
    dayOfWeek: number;
    dayName: string;
    isWeekend: boolean;
    penaltyAmount: number;
  }>;
  attendanceDetails: Array<{
    id: string;
    dateStr: string;
    branchLabel: string;
    clockInTime: string;
    clockOutTime: string | null;
    shiftType: string;
    status: string;
    lateMinutes: number;
    notes: string | null;
  }>;
  totalNetPay: number;
  partTimeHours?: PartTimeHoursSummary;
}

export interface MonthlyPayrollSummary {
  monthYear: string;
  branchId: string | null;
  isLocked: boolean;
  fromSnapshot: boolean;
  lockScopeKey: string | null;
  lockedAt: string | null;
  fullTimePayroll: PayrollEmployeeSummary[];
  partTimePayroll: PayrollEmployeeSummary[];
  totals: {
    fullTimeCount: number;
    partTimeCount: number;
    totalBonus: number;
    totalDiligence: number;
    totalEmergencyPay: number;
    totalExtraWorkdayPay: number;
    totalExtraPay: number;
    totalWeekendDeduction: number;
    grandTotalNet: number;
  };
}

const THAI_DAY_NAMES = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

const LEAVE_LABELS: Record<string, string> = {
  SICK_LEAVE: 'ลาป่วย',
  CASUAL_LEAVE: 'ลากิจ',
  ANNUAL_LEAVE: 'ลาพักร้อน',
  HALF_DAY_MORNING: 'ลาครึ่งวัน (เช้า)',
  HALF_DAY_AFTERNOON: 'ลาครึ่งวัน (บ่าย)',
  ABSENT: 'ขาดงาน',
  COMP_DAY_OFF: 'วันหยุดชดเชย / สลับวันหยุด (อนุมัติ)',
};

function getIsoWeekKey(dateObj: Date): string {
  const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
  const day = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Single authoritative server-side monthly payroll calculator.
 * Used by GET /api/payroll/summary and snapshotted when locking a period via POST /api/payroll/locks.
 */
export async function computeMonthlyPayrollSummary(
  monthYear: string,
  branchId?: string | null,
  options?: { bypassSnapshot?: boolean }
): Promise<MonthlyPayrollSummary> {
  const { locked, lock } = await isPayrollPeriodLocked(prisma, monthYear, branchId);

  if (
    locked &&
    lock?.snapshotJson &&
    !options?.bypassSnapshot &&
    typeof lock.snapshotJson === 'object' &&
    lock.snapshotJson !== null &&
    'fullTimePayroll' in (lock.snapshotJson as Record<string, unknown>)
  ) {
    const snap = lock.snapshotJson as unknown as MonthlyPayrollSummary;
    if (!branchId || snap.branchId === branchId) {
      return {
        ...snap,
        isLocked: true,
        fromSnapshot: true,
        lockScopeKey: lock.scopeKey,
        lockedAt: lock.lockedAt ? lock.lockedAt.toISOString() : null,
      };
    }

    // Filter a global snapshot down to a requested branchId
    const ft = snap.fullTimePayroll.filter((r) => r.employee.homeBranchId === branchId);
    const pt = snap.partTimePayroll.filter((r) => r.employee.homeBranchId === branchId);
    return {
      monthYear,
      branchId,
      isLocked: true,
      fromSnapshot: true,
      lockScopeKey: lock.scopeKey,
      lockedAt: lock.lockedAt ? lock.lockedAt.toISOString() : null,
      fullTimePayroll: ft,
      partTimePayroll: pt,
      totals: summarizeTotals(ft, pt),
    };
  }

  const isoWeekStart = getMonthIsoWeekFetchStart(monthYear);
  const monthStartStr = `${monthYear}-01`;

  const [employees, attendances, weekLeadAttendances, leaves, bonusPayouts, savedDiligences, storeHolidays] = await Promise.all([
    prisma.employee.findMany({
      where: branchId ? { homeBranchId: branchId } : {},
      select: {
        id: true,
        fullName: true,
        nickname: true,
        role: true,
        employmentType: true,
        excludeFromSalesBonus: true,
        homeBranchId: true,
        isActive: true,
        hiredAt: true,
        createdAt: true,
        homeBranch: {
          select: { id: true, code: true, slug: true, name: true, displayNameTh: true },
        },
      },
      orderBy: { fullName: 'asc' },
    }),
    prisma.attendance.findMany({
      where: { dateStr: { startsWith: monthYear } },
      select: {
        id: true,
        employeeId: true,
        branchId: true,
        dateStr: true,
        clockInAt: true,
        clockOutAt: true,
        status: true,
        shiftType: true,
        lateMinutes: true,
        notes: true,
        branch: {
          select: { code: true, name: true, displayNameTh: true },
        },
      },
    }),
    isoWeekStart < monthStartStr
      ? prisma.attendance.findMany({
          where: {
            dateStr: {
              gte: isoWeekStart,
              lt: monthStartStr,
            },
          },
          select: {
            employeeId: true,
            dateStr: true,
            shiftType: true,
          },
        })
      : Promise.resolve([]),
    prisma.leaveRecord.findMany({
      where: { dateStr: { startsWith: monthYear } },
    }),
    prisma.bonusPayout.findMany({
      where: { dateStr: { startsWith: monthYear } },
      include: {
        dailySales: {
          select: {
            totalSales: true,
            branch: {
              select: { code: true, name: true, displayNameTh: true },
            },
          },
        },
      },
      orderBy: { dateStr: 'asc' },
    }),
    prisma.monthlyDiligence.findMany({
      where: { monthYear },
    }),
    prisma.storeHoliday.findMany({
      where: { dateStr: { startsWith: monthYear } },
      select: { dateStr: true, branchId: true, name: true },
    }),
  ]);

  const [yearStr, monthStr] = monthYear.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);

  const thaiDateNow = getThaiDateStr();
  const [nowYear, nowMonth, nowDay] = thaiDateNow.split('-').map(Number);

  const daysInMonth = new Date(year, month, 0).getDate();
  const lastDay =
    year === nowYear && month === nowMonth ? Math.min(daysInMonth, nowDay) : daysInMonth;

  const attByEmp = new Map<string, typeof attendances>();
  for (const att of attendances) {
    const list = attByEmp.get(att.employeeId) || [];
    list.push(att);
    attByEmp.set(att.employeeId, list);
  }

  const leadAttByEmp = new Map<string, Array<{ dateStr: string; shiftType: string }>>();
  for (const att of weekLeadAttendances) {
    const list = leadAttByEmp.get(att.employeeId) || [];
    list.push({ dateStr: att.dateStr, shiftType: att.shiftType });
    leadAttByEmp.set(att.employeeId, list);
  }

  const leavesByEmp = new Map<string, typeof leaves>();
  for (const l of leaves) {
    const list = leavesByEmp.get(l.employeeId) || [];
    list.push(l);
    leavesByEmp.set(l.employeeId, list);
  }

  const payoutsByEmp = new Map<string, typeof bonusPayouts>();
  for (const bp of bonusPayouts) {
    const list = payoutsByEmp.get(bp.employeeId) || [];
    list.push(bp);
    payoutsByEmp.set(bp.employeeId, list);
  }

  const savedDiligenceByEmp = new Map(savedDiligences.map((d) => [d.employeeId, d]));

  const rows: PayrollEmployeeSummary[] = [];

  for (const emp of employees) {
    const empLogs = attByEmp.get(emp.id) || [];
    const empLeaves = leavesByEmp.get(emp.id) || [];
    const empPayouts = payoutsByEmp.get(emp.id) || [];

    if (!emp.isActive && empLogs.length === 0 && empPayouts.length === 0 && empLeaves.length === 0) {
      continue;
    }

    const bonusDetails = empPayouts.map((bp) => ({
      id: bp.id,
      dateStr: bp.dateStr,
      amount: toMoneyNumber(bp.amount),
      reason: bp.reason,
      branchName:
        bp.dailySales?.branch?.displayNameTh || bp.dailySales?.branch?.name || 'ไม่ทราบสาขา',
      branchCode: bp.dailySales?.branch?.code || 'N/A',
      totalSales: toMoneyNumber(bp.dailySales?.totalSales),
    }));
    const bonusAmount = roundMoney(bonusDetails.reduce((s, b) => s + b.amount, 0));

    const clockedInDateSet = new Set(empLogs.map((l) => l.dateStr));
    const sortedLogDates = empLogs.map((l) => l.dateStr).sort();
    const firstClockInDateStr = sortedLogDates.length > 0 ? sortedLogDates[0] : null;
    const hiredAtDateStr = emp.hiredAt ? getThaiDateStr(emp.hiredAt) : null;
    const createdAtDateStr = getThaiDateStr(emp.createdAt);
    const earliestKnownDateStr =
      firstClockInDateStr && firstClockInDateStr < createdAtDateStr
        ? firstClockInDateStr
        : createdAtDateStr;
    const firstActiveDateStr = hiredAtDateStr || earliestKnownDateStr;

    const empLeavesMap = new Map(empLeaves.map((l) => [l.dateStr, l]));

    // Diligence & day-off calculations
    let lateCount = 0;
    let leaveCount = 0;
    let absentCount = 0;
    let halfDayLeaveCount = 0;

    for (const l of empLeaves) {
      if (
        l.leaveType === 'HALF_DAY_MORNING' ||
        l.leaveType === 'HALF_DAY_AFTERNOON' ||
        l.leaveType.includes('HALF_DAY')
      ) {
        halfDayLeaveCount += 1;
      }
    }

    for (const att of empLogs) {
      if (att.shiftType === 'MORNING_PREP') continue;
      if (att.status === 'LATE' || att.lateMinutes > 15) {
        lateCount += 1;
      }
    }

    const weeklyUnclockedCountMap: Record<string, number> = {};
    const dayOffDetails: PayrollEmployeeSummary['dayOffDetails'] = [];
    const empHolidayMap = new Map<string, string>();
    for (const h of storeHolidays) {
      if (h.branchId === null || h.branchId === emp.homeBranchId) {
        empHolidayMap.set(h.dateStr, h.name);
      }
    }

    for (let day = 1; day <= lastDay; day++) {
      const dStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (firstActiveDateStr && dStr < firstActiveDateStr) continue;
      if (dStr >= thaiDateNow && !clockedInDateSet.has(dStr)) continue;

      if (!clockedInDateSet.has(dStr)) {
        const [y, m, d] = dStr.split('-').map(Number);
        const dObj = new Date(y, m - 1, d);
        const dayOfWeek = dObj.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        const dayName = THAI_DAY_NAMES[dayOfWeek] || '';
        const holidayName = empHolidayMap.get(dStr);

        if (holidayName) {
          dayOffDetails.push({
            dateStr: dStr,
            reason: `วันหยุดร้าน: ${holidayName}`,
            type: 'STORE_HOLIDAY',
            dayOfWeek,
            dayName,
            isWeekend,
            penaltyAmount: 0,
          });
          continue;
        }

        const leaveItem = empLeavesMap.get(dStr);

        let reason = 'วันหยุดประจำสัปดาห์ / ขาดงาน';
        let type = isWeekend ? 'UNCLOCKED_WEEKEND' : 'UNCLOCKED_WEEKDAY';
        let penaltyAmount = isWeekend ? 500 : 0;

        if (leaveItem) {
          reason = leaveItem.reason || LEAVE_LABELS[leaveItem.leaveType] || 'วันหยุด/ลางาน';
          type = leaveItem.leaveType;
          if (leaveItem.leaveType === 'COMP_DAY_OFF') {
            // Approved swapped/compensatory day off: exempt from weekend penalty, leave/absent counts, and weekly quota
            penaltyAmount = 0;
          } else if (leaveItem.leaveType === 'ABSENT') {
            absentCount += 1;
          } else if (!leaveItem.leaveType.includes('HALF_DAY')) {
            leaveCount += 1;
          }
        } else {
          if (isWeekend) {
            reason = 'หยุดวันเสาร์-อาทิตย์ (หัก 500฿)';
          }
          const weekKey = getIsoWeekKey(dObj);
          weeklyUnclockedCountMap[weekKey] = (weeklyUnclockedCountMap[weekKey] || 0) + 1;
          if (weeklyUnclockedCountMap[weekKey] > 1) {
            absentCount += 1;
          }
        }

        dayOffDetails.push({
          dateStr: dStr,
          reason,
          type,
          dayOfWeek,
          dayName,
          isWeekend,
          penaltyAmount,
        });
      }
    }

    let diligenceAmount = 0;
    let diligenceEligible = false;
    let diligenceStatus = 'ตัดสิทธิ์ / ไม่ได้สิทธิ์';

    const savedDiligence = savedDiligenceByEmp.get(emp.id);
    if (locked && savedDiligence) {
      diligenceEligible = savedDiligence.isEligible;
      diligenceAmount = toMoneyNumber(savedDiligence.allowanceAmount);
      lateCount = savedDiligence.lateCount;
      leaveCount = savedDiligence.leaveCount;
      absentCount = savedDiligence.absentCount;
      diligenceStatus = diligenceEligible
        ? `✅ ผ่านเกณฑ์ (+${diligenceAmount.toLocaleString()}฿)`
        : '❌ ไม่ผ่านเกณฑ์';
    } else {
      const isInProgressMonth = year === nowYear && month === nowMonth;
      const evalRes = evaluateMonthlyDiligence(
        emp.id,
        monthYear,
        lateCount,
        leaveCount,
        absentCount,
        emp.employmentType,
        emp.role,
        clockedInDateSet.size,
        firstActiveDateStr,
        halfDayLeaveCount,
        empHolidayMap.size,
        isInProgressMonth
      );
      diligenceEligible = evalRes.isEligible;
      diligenceAmount = evalRes.allowanceAmount;
      diligenceStatus =
        emp.employmentType === 'PART_TIME'
          ? '❌ ไม่มีสิทธิ์ (Part-Time)'
          : evalRes.isEligible
          ? `✅ ผ่านเกณฑ์ (+${diligenceAmount.toLocaleString()}฿)`
          : evalRes.isPendingShifts
          ? `⏳ ${evalRes.reason}`
          : `❌ Cut (${evalRes.reason})`;
    }

    const totalDaysOff = dayOffDetails.length;
    const weekdayDaysOffCount = dayOffDetails.filter((d) => !d.isWeekend).length;
    const weekendDaysOffCount = dayOffDetails.filter((d) => d.isWeekend && d.penaltyAmount > 0).length;
    const totalWeekendDeduction =
      emp.employmentType === 'PART_TIME'
        ? 0
        : roundMoney(dayOffDetails.reduce((sum, d) => sum + d.penaltyAmount, 0));

    let shiftsCount = 0;
    let fullDayShiftsCount = 0;
    let eveningCoverShiftsCount = 0;
    let emergencyShiftsCount = 0;
    for (const l of empLogs) {
      const leaveOnDate = empLeavesMap.get(l.dateStr);
      const hasHalfDayLeave = Boolean(leaveOnDate && leaveOnDate.leaveType.includes('HALF_DAY'));
      const isHalf = isHalfDayOrCoverAttendance(l, hasHalfDayLeave);
      if (l.shiftType === 'DAY_OFF_EVENING') {
        eveningCoverShiftsCount += 1;
      }
      if (isHalf) {
        shiftsCount += 0.5;
        if (
          l.shiftType === 'COVER_SHIFT' ||
          l.shiftType === 'EMERGENCY_COVER' ||
          l.status === 'COVER_SHIFT' ||
          l.notes?.includes('ฉุกเฉิน') ||
          l.notes?.includes('เข้ากะแทน')
        ) {
          emergencyShiftsCount += 1;
        }
      } else {
        shiftsCount += 1.0;
        fullDayShiftsCount += 1;
      }
    }

    const attendanceDetails = empLogs
      .slice()
      .sort(
        (a, b) =>
          a.dateStr.localeCompare(b.dateStr) ||
          new Date(a.clockInAt).getTime() - new Date(b.clockInAt).getTime()
      )
      .map((l) => ({
        id: l.id,
        dateStr: l.dateStr,
        branchLabel: l.branch
          ? `${l.branch.code} ${l.branch.displayNameTh || l.branch.name}`
          : '-',
        clockInTime: new Date(l.clockInAt).toLocaleTimeString('th-TH', {
          timeZone: 'Asia/Bangkok',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
        clockOutTime: l.clockOutAt
          ? new Date(l.clockOutAt).toLocaleTimeString('th-TH', {
              timeZone: 'Asia/Bangkok',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })
          : null,
        shiftType: l.shiftType || 'FULL_DAY',
        status: l.status,
        lateMinutes: l.lateMinutes || 0,
        notes: l.notes || null,
      }));

    const emergencyPay = emergencyShiftsCount * 200;
    const b2ExtraRes = computeB2WeeklyExtraPay({
      monthYear,
      employee: {
        role: emp.role,
        employmentType: emp.employmentType,
        homeBranchCode: emp.homeBranch?.code,
        homeBranchSlug: emp.homeBranch?.slug,
        homeBranchName: emp.homeBranch?.name,
      },
      attendances: [
        ...(leadAttByEmp.get(emp.id) || []),
        ...empLogs.map((l) => ({ dateStr: l.dateStr, shiftType: l.shiftType })),
      ],
    });
    const extraWorkdayPay = b2ExtraRes.totalPay;
    const totalExtraPay = roundMoney(bonusAmount + diligenceAmount + emergencyPay + extraWorkdayPay);
    const totalNetPay = roundMoney(totalExtraPay - totalWeekendDeduction);

    const partTimeHours =
      emp.employmentType === 'PART_TIME'
        ? computePartTimeHoursSummary(
            empLogs.map((l) => ({
              id: l.id,
              dateStr: l.dateStr,
              clockInAt: l.clockInAt,
              clockOutAt: l.clockOutAt,
              branchCode: l.branch?.code,
              branchName: l.branch?.displayNameTh || l.branch?.name,
              notes: l.notes,
            }))
          )
        : undefined;

    rows.push({
      employee: {
        id: emp.id,
        fullName: emp.fullName,
        nickname: emp.nickname,
        role: emp.role,
        employmentType: emp.employmentType,
        excludeFromSalesBonus: Boolean(emp.excludeFromSalesBonus),
        homeBranchId: emp.homeBranchId,
        homeBranchName: emp.homeBranch?.displayNameTh || emp.homeBranch?.name || '-',
        homeBranchCode: emp.homeBranch?.code || 'N/A',
        isActive: emp.isActive,
      },
      shiftsCount,
      fullDayShiftsCount,
      eveningCoverShiftsCount,
      workedDaysCount: clockedInDateSet.size,
      emergencyShiftsCount,
      emergencyPay,
      extraWorkdayPay,
      extraWorkdayDetails: b2ExtraRes.details,
      bonusAmount,
      bonusDaysCount: bonusDetails.length,
      bonusDetails,
      diligenceAmount,
      diligenceStatus,
      diligenceEligible,
      lateCount,
      leaveCount,
      absentCount,
      totalExtraPay,
      totalDaysOff,
      weekdayDaysOffCount,
      weekendDaysOffCount,
      totalWeekendDeduction,
      dayOffDetails,
      attendanceDetails,
      totalNetPay,
      ...(partTimeHours ? { partTimeHours } : {}),
    });
  }

  const fullTimePayroll = rows.filter((r) => r.employee.employmentType !== 'PART_TIME');
  const partTimePayroll = rows.filter((r) => r.employee.employmentType === 'PART_TIME');

  return {
    monthYear,
    branchId: branchId ?? null,
    isLocked: locked,
    fromSnapshot: false,
    lockScopeKey: lock?.scopeKey ?? null,
    lockedAt: lock?.lockedAt ? lock.lockedAt.toISOString() : null,
    fullTimePayroll,
    partTimePayroll,
    totals: summarizeTotals(fullTimePayroll, partTimePayroll),
  };
}

function summarizeTotals(
  fullTimePayroll: PayrollEmployeeSummary[],
  partTimePayroll: PayrollEmployeeSummary[]
) {
  return {
    fullTimeCount: fullTimePayroll.length,
    partTimeCount: partTimePayroll.length,
    totalBonus: roundMoney(fullTimePayroll.reduce((s, r) => s + r.bonusAmount, 0)),
    totalDiligence: roundMoney(fullTimePayroll.reduce((s, r) => s + r.diligenceAmount, 0)),
    totalEmergencyPay: roundMoney(fullTimePayroll.reduce((s, r) => s + r.emergencyPay, 0)),
    totalExtraWorkdayPay: roundMoney(
      fullTimePayroll.reduce((s, r) => s + (r.extraWorkdayPay || 0), 0)
    ),
    totalExtraPay: roundMoney(fullTimePayroll.reduce((s, r) => s + r.totalExtraPay, 0)),
    totalWeekendDeduction: roundMoney(
      fullTimePayroll.reduce((s, r) => s + r.totalWeekendDeduction, 0)
    ),
    grandTotalNet: roundMoney(fullTimePayroll.reduce((s, r) => s + r.totalNetPay, 0)),
  };
}
