import { describe, expect, it } from 'vitest';
import {
  buildMonthlyPayrollCarouselFlex,
  formatThaiMonthYearShort,
} from '@/lib/line/flex/monthlyPayroll';
import {
  findLastOperatingDateOfMonth,
  getPreviousMonthYear,
  resolveAutoSummaryTargetMonth,
} from '@/lib/payroll/monthlyLineSummary';
import type { MonthlyPayrollSummary, PayrollEmployeeSummary } from '@/lib/payroll/summary';

function makeEmpRow(overrides: Partial<PayrollEmployeeSummary> & {
  id: string;
  nickname: string;
  branchId: string;
  branchCode: string;
  branchName: string;
  role?: string;
  employmentType?: string;
  excludeFromSalesBonus?: boolean;
}): PayrollEmployeeSummary {
  return {
    employee: {
      id: overrides.id,
      fullName: overrides.nickname,
      nickname: overrides.nickname,
      role: overrides.role ?? 'STAFF',
      employmentType: overrides.employmentType ?? 'FULL_TIME',
      excludeFromSalesBonus: overrides.excludeFromSalesBonus ?? false,
      homeBranchId: overrides.branchId,
      homeBranchName: overrides.branchName,
      homeBranchCode: overrides.branchCode,
      isActive: true,
    },
    shiftsCount: overrides.shiftsCount ?? 25,
    fullDayShiftsCount: overrides.fullDayShiftsCount ?? 25,
    eveningCoverShiftsCount: overrides.eveningCoverShiftsCount ?? 0,
    workedDaysCount: overrides.workedDaysCount ?? 25,
    emergencyShiftsCount: overrides.emergencyShiftsCount ?? 0,
    emergencyPay: overrides.emergencyPay ?? 0,
    extraWorkdayPay: overrides.extraWorkdayPay ?? 0,
    extraWorkdayDetails: overrides.extraWorkdayDetails ?? [],
    bonusAmount: overrides.bonusAmount ?? 300,
    bonusDaysCount: overrides.bonusDaysCount ?? 3,
    bonusDetails: [],
    diligenceAmount: overrides.diligenceAmount ?? 500,
    diligenceStatus: '✅ ผ่านเกณฑ์',
    diligenceEligible: (overrides.diligenceAmount ?? 500) > 0,
    lateCount: overrides.lateCount ?? 0,
    leaveCount: overrides.leaveCount ?? 0,
    absentCount: overrides.absentCount ?? 0,
    totalExtraPay: overrides.totalExtraPay ?? 800,
    totalDaysOff: 4,
    weekdayDaysOffCount: 4,
    weekendDaysOffCount: 0,
    totalWeekendDeduction: overrides.totalWeekendDeduction ?? 0,
    dayOffDetails: [],
    attendanceDetails: [],
    totalNetPay: overrides.totalNetPay ?? 800,
    ...(overrides.partTimeHours ? { partTimeHours: overrides.partTimeHours } : {}),
  };
}

describe('Monthly Payroll LINE Flex Carousel & Auto-Schedule Logic', () => {
  it('builds a 4-branch Flex Carousel under LINE 50KB limit with detailed attendance, B2 pay, and Part-Time hours', () => {
    expect(formatThaiMonthYearShort('2026-12')).toBe('ธ.ค. 2569');
    expect(getPreviousMonthYear('2027-01')).toBe('2026-12');

    const branches = [
      { id: 'b1', code: 'B1', name: 'B1_Ladphrao', displayNameTh: 'ลาดพร้าว' },
      { id: 'b2', code: 'B2', name: 'B2_Theprak', displayNameTh: 'เทพรักษ์' },
      { id: 'b3', code: 'B3', name: 'B3_Muangthong', displayNameTh: 'เมืองทอง' },
      { id: 'b4', code: 'B4', name: 'B4_Pinklao', displayNameTh: 'ปิ่นเกล้า' },
    ];

    const summary: MonthlyPayrollSummary = {
      monthYear: '2026-12',
      branchId: null,
      isLocked: false,
      fromSnapshot: false,
      lockScopeKey: null,
      lockedAt: null,
      fullTimePayroll: [
        makeEmpRow({ id: 'e1', nickname: 'เจษ', branchId: 'b1', branchCode: 'B1', branchName: 'ลาดพร้าว', bonusAmount: 400, diligenceAmount: 500, totalNetPay: 900 }),
        makeEmpRow({ id: 'e2', nickname: 'Kla', branchId: 'b2', branchCode: 'B2', branchName: 'เทพรักษ์', role: 'MANAGER', excludeFromSalesBonus: true, bonusAmount: 0, diligenceAmount: 1000, lateCount: 1, totalNetPay: 1000 }),
        makeEmpRow({ id: 'e3', nickname: 'Joe', branchId: 'b2', branchCode: 'B2', branchName: 'เทพรักษ์', fullDayShiftsCount: 20, eveningCoverShiftsCount: 1, bonusAmount: 300, diligenceAmount: 0, extraWorkdayPay: 250, absentCount: 3, totalNetPay: 550 }),
        makeEmpRow({ id: 'e4', nickname: 'Mint', branchId: 'b3', branchCode: 'B3', branchName: 'เมืองทอง', bonusAmount: 200, diligenceAmount: 500, totalNetPay: 700 }),
        makeEmpRow({ id: 'e5', nickname: 'เพชร', branchId: 'b4', branchCode: 'B4', branchName: 'ปิ่นเกล้า', bonusAmount: 100, diligenceAmount: 0, absentCount: 1, totalNetPay: 100 }),
      ],
      partTimePayroll: [
        makeEmpRow({
          id: 'pt1',
          nickname: 'เพลง',
          branchId: 'b4',
          branchCode: 'B4',
          branchName: 'ปิ่นเกล้า',
          employmentType: 'PART_TIME',
          bonusAmount: 0,
          diligenceAmount: 0,
          totalNetPay: 0,
          partTimeHours: {
            validDaysCount: 10,
            otDaysCount: 2,
            pendingReviewDaysCount: 1,
            pendingReviewDates: ['2026-12-09'],
            totalMinutes: 4800,
            regularMinutes: 4500,
            otMinutes: 300,
            totalHours: 80,
            regularHours: 75,
            otHours: 5,
            dailyDetails: [],
          },
        }),
      ],
      totals: {
        fullTimeCount: 5,
        partTimeCount: 1,
        totalBonus: 1000,
        totalDiligence: 2000,
        totalEmergencyPay: 0,
        totalExtraWorkdayPay: 250,
        totalExtraPay: 3250,
        totalWeekendDeduction: 0,
        grandTotalNet: 3250,
      },
    };

    const flex = buildMonthlyPayrollCarouselFlex({
      summary,
      branches,
      payrollUrl: 'https://pkt-staff-clockin.vercel.app/admin/payroll',
    });

    expect(flex.type).toBe('flex');
    const json = JSON.stringify(flex);
    expect(Buffer.byteLength(json, 'utf8')).toBeLessThan(50_000);
    expect(json).toContain('สาขาลาดพร้าว (B1)');
    expect(json).toContain('สาขาเทพรักษ์ (B2)');
    expect(json).toContain('สาขาเมืองทอง (B3)');
    expect(json).toContain('สาขาปิ่นเกล้า (B4)');
    expect(json).toContain('Kla [MGR]');
    expect(json).toContain('โบนัส: ยกเว้น');
    expect(json).toContain('เข้า 20 วัน + 1 กะเย็น');
    expect(json).toContain('พิเศษB2 +250');
    expect(json).toContain('สาย 0 • ลา 0 • ขาด 3');
    expect(json).toContain('เพลง (PT)');
    expect(json).toContain('ปกติ 75.00 ชม. • OT 5.00 ชม.');
    expect(json).toContain('รอแก้เวลาออก 1 วัน');
  });

  it('finds last operating date skipping StoreHolidays (e.g. Dec 31 closed -> Dec 30)', () => {
    const holidays = [{ dateStr: '2026-12-31', branchId: null }];
    expect(findLastOperatingDateOfMonth('2026-12', 'b1', holidays)).toBe('2026-12-30');
    expect(findLastOperatingDateOfMonth('2027-01', 'b1', [{ dateStr: '2027-01-01', branchId: null }])).toBe('2027-01-31');
  });

  it('triggers on Dec 31 (month-end all-branch holiday) for Dec, and on 1st of normal months for prev month', () => {
    // Dec 31 2026 (all-branch holiday) at 10:00 ICT -> triggers 2026-12 immediately!
    expect(
      resolveAutoSummaryTargetMonth({
        todayDateStr: '2026-12-31',
        nowThaiHour: 10,
        isTodayGlobalStoreHoliday: true,
      })
    ).toBe('2026-12');

    // Dec 31 2026 at 07:00 ICT (too early) -> null
    expect(
      resolveAutoSummaryTargetMonth({
        todayDateStr: '2026-12-31',
        nowThaiHour: 7,
        isTodayGlobalStoreHoliday: true,
      })
    ).toBeNull();

    // Normal month-end (Jan 31, NOT a holiday) -> null (waits for Feb 1!)
    expect(
      resolveAutoSummaryTargetMonth({
        todayDateStr: '2027-01-31',
        nowThaiHour: 10,
        isTodayGlobalStoreHoliday: false,
      })
    ).toBeNull();

    // Feb 1 at 10:00 ICT -> triggers 2027-01
    expect(
      resolveAutoSummaryTargetMonth({
        todayDateStr: '2027-02-01',
        nowThaiHour: 10,
        isTodayGlobalStoreHoliday: false,
      })
    ).toBe('2027-01');

    // Feb 2 (if deferred for late sales) -> still eligible for 2027-01
    expect(
      resolveAutoSummaryTargetMonth({
        todayDateStr: '2027-02-02',
        nowThaiHour: 14,
        isTodayGlobalStoreHoliday: false,
      })
    ).toBe('2027-01');

    // Mid-month (Dec 15) -> null
    expect(
      resolveAutoSummaryTargetMonth({
        todayDateStr: '2026-12-15',
        nowThaiHour: 10,
        isTodayGlobalStoreHoliday: false,
      })
    ).toBeNull();
  });
});
