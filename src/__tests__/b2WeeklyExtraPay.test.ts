import { describe, expect, it } from 'vitest';
import { resolveShiftEvaluation } from '@/lib/shiftResolver';
import { filterEligibleBonusEmployees } from '@/lib/payroll/recalculateDailyBonus';
import {
  computeB2WeeklyExtraPay,
  getMonthIsoWeekFetchStart,
} from '@/lib/payroll/b2WeeklyExtraPay';

const B2_BRANCH = {
  code: 'B2',
  slug: 'thepharak',
  name: 'B2_Theprak',
  shiftStartTime: '09:00',
  eveningShiftStartTime: '16:00',
  eveningShiftCutoffHour: 15,
  lateGraceMins: 15,
  absentCutoffMins: 30,
};

describe('B2 Day-Off Evening Shift Resolution (resolveShiftEvaluation)', () => {
  it('classifies clock-in at B2 from 15:00 onwards as DAY_OFF_EVENING evaluated against 16:00-16:15', () => {
    const at1558 = resolveShiftEvaluation({
      employee: { shiftProfile: 'BRANCH_DEFAULT' },
      branch: B2_BRANCH,
      specificScheduleStartTime: '10:00',
      nowThaiHour: 15,
      nowThaiMinute: 58,
    });
    expect(at1558).toMatchObject({
      shiftType: 'DAY_OFF_EVENING',
      shiftTimeStr: '16:00',
      status: 'ON_TIME',
      lateMinutes: 0,
    });

    const at1615 = resolveShiftEvaluation({
      employee: { shiftProfile: 'BRANCH_DEFAULT' },
      branch: B2_BRANCH,
      specificScheduleStartTime: '10:00',
      nowThaiHour: 16,
      nowThaiMinute: 15,
    });
    expect(at1615).toMatchObject({
      shiftType: 'DAY_OFF_EVENING',
      status: 'ON_TIME',
      lateMinutes: 15,
    });

    const at1616 = resolveShiftEvaluation({
      employee: { shiftProfile: 'BRANCH_DEFAULT' },
      branch: B2_BRANCH,
      specificScheduleStartTime: '10:00',
      nowThaiHour: 16,
      nowThaiMinute: 16,
    });
    expect(at1616).toMatchObject({
      shiftType: 'DAY_OFF_EVENING',
      status: 'LATE',
      lateMinutes: 16,
    });

    const morningLate = resolveShiftEvaluation({
      employee: { shiftProfile: 'BRANCH_DEFAULT' },
      branch: B2_BRANCH,
      specificScheduleStartTime: '10:00',
      nowThaiHour: 10,
      nowThaiMinute: 40,
    });
    expect(morningLate).toMatchObject({
      shiftType: 'FULL_DAY',
      status: 'ABSENT',
      lateMinutes: 40,
    });
  });

  it('excludes DAY_OFF_EVENING from daily sales bonus headcount & payouts', () => {
    const res = filterEligibleBonusEmployees(
      [
        {
          employeeId: 'htet',
          status: 'ON_TIME',
          shiftType: 'FULL_DAY',
          employee: { id: 'htet', employmentType: 'FULL_TIME', excludeFromSalesBonus: false },
        },
        {
          employeeId: 'joe',
          status: 'ON_TIME',
          shiftType: 'FULL_DAY',
          employee: { id: 'joe', employmentType: 'FULL_TIME', excludeFromSalesBonus: false },
        },
        {
          employeeId: 'dao',
          status: 'ON_TIME',
          shiftType: 'DAY_OFF_EVENING',
          employee: { id: 'dao', employmentType: 'FULL_TIME', excludeFromSalesBonus: false },
        },
      ],
      new Set()
    );
    expect(res.workingStaffCount).toBe(3);
    expect(res.fullTimeEmployees.map((e) => e.id)).toEqual(['htet', 'joe']);
  });
});

describe('B2 Weekly Extra Pay (+450 full 7th day / +250 evening 7th day)', () => {
  it('pays +450 for 7 full days in a cross-month ISO week and +250 for 6 full + 1 DAY_OFF_EVENING', () => {
    expect(getMonthIsoWeekFetchStart('2026-12')).toBe('2026-11-30');

    const res = computeB2WeeklyExtraPay({
      monthYear: '2026-12',
      employee: {
        role: 'STAFF',
        employmentType: 'FULL_TIME',
        homeBranchCode: 'B2',
        homeBranchSlug: 'thepharak',
      },
      attendances: [
        // W49 (Nov 30 - Dec 6): 7 full days -> +450
        { dateStr: '2026-11-30', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-01', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-02', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-03', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-04', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-05', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-06', shiftType: 'FULL_DAY' },
        // W50 (Dec 7 - Dec 13): 6 days only -> 0
        { dateStr: '2026-12-07', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-08', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-10', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-11', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-12', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-13', shiftType: 'FULL_DAY' },
        // W51 (Dec 14 - Dec 20): 6 full + 1 DAY_OFF_EVENING -> +250 (not 450+250)
        { dateStr: '2026-12-14', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-15', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-16', shiftType: 'DAY_OFF_EVENING' },
        { dateStr: '2026-12-17', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-18', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-19', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-20', shiftType: 'FULL_DAY' },
      ],
    });

    expect(res.totalPay).toBe(700);
    expect(res.full7thDayWeeks).toBe(1);
    expect(res.evening7thDayWeeks).toBe(1);
    expect(res.details.map((d) => ({ weekKey: d.weekKey, type: d.type, amount: d.amount }))).toEqual([
      { weekKey: '2026-W49', type: 'FULL_7TH_DAY', amount: 450 },
      { weekKey: '2026-W51', type: 'EVENING_7TH_DAY', amount: 250 },
    ]);
  });

  it('pays 0 when a week has only 6 days worked even if one was DAY_OFF_EVENING, and excludes managers & non-B2 staff', () => {
    const sixDaysWithEvening = computeB2WeeklyExtraPay({
      monthYear: '2026-12',
      employee: { role: 'STAFF', employmentType: 'FULL_TIME', homeBranchCode: 'B2' },
      attendances: [
        { dateStr: '2026-12-14', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-15', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-16', shiftType: 'DAY_OFF_EVENING' },
        { dateStr: '2026-12-18', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-19', shiftType: 'FULL_DAY' },
        { dateStr: '2026-12-20', shiftType: 'FULL_DAY' },
      ],
    });
    expect(sixDaysWithEvening.totalPay).toBe(0);

    const sevenFullDays = [
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
    ].map((dateStr) => ({ dateStr, shiftType: 'FULL_DAY' }));

    // Manager excluded
    expect(
      computeB2WeeklyExtraPay({
        monthYear: '2026-12',
        employee: { role: 'MANAGER', employmentType: 'FULL_TIME', homeBranchCode: 'B2' },
        attendances: sevenFullDays,
      }).totalPay
    ).toBe(0);

    // B1 roaming staff (e.g., Ooh) excluded
    expect(
      computeB2WeeklyExtraPay({
        monthYear: '2026-12',
        employee: { role: 'STAFF', employmentType: 'FULL_TIME', homeBranchCode: 'B1' },
        attendances: sevenFullDays,
      }).totalPay
    ).toBe(0);
  });
});
