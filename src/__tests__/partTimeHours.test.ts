import { describe, expect, it } from 'vitest';
import {
  computePartTimeHoursSummary,
  evaluateSinglePartTimeLog,
  formatMinutesThai,
  stripAutoClosedNote,
} from '@/lib/payroll/partTimeHours';
import { evaluateMonthlyDiligence } from '@/lib/diligenceEngine';

describe('Part-Time Regular & OT Hours Calculator (partTimeHours)', () => {
  it('splits shifts <= 8h as regular only and > 8h as 8h regular + excess OT without break deduction', () => {
    const res = computePartTimeHoursSummary([
      {
        id: '1',
        dateStr: '2026-12-16',
        clockInAt: '2026-12-16T16:52:00+07:00',
        clockOutAt: '2026-12-16T21:06:00+07:00', // 4h 14m = 254m
        branchCode: 'B4',
        branchName: 'ปิ่นเกล้า',
      },
      {
        id: '2',
        dateStr: '2026-12-13',
        clockInAt: '2026-12-13T10:03:00+07:00',
        clockOutAt: '2026-12-13T21:01:00+07:00', // 10h 58m = 658m => 480 reg + 178 OT
        branchCode: 'B4',
        branchName: 'ปิ่นเกล้า',
      },
    ]);

    expect(res.validDaysCount).toBe(2);
    expect(res.otDaysCount).toBe(1);
    expect(res.pendingReviewDaysCount).toBe(0);
    expect(res.regularMinutes).toBe(254 + 480); // 734m = 12.23h
    expect(res.otMinutes).toBe(178); // 2h 58m = 2.97h
    expect(res.totalMinutes).toBe(912); // 15h 12m = 15.20h
    expect(res.regularHours).toBe(12.23);
    expect(res.otHours).toBe(2.97);
    expect(res.totalHours).toBe(15.2);
  });

  it('aggregates multiple shifts on the same date before applying the 8h daily OT threshold', () => {
    const res = computePartTimeHoursSummary([
      {
        id: 'a',
        dateStr: '2026-12-15',
        clockInAt: '2026-12-15T10:00:00+07:00',
        clockOutAt: '2026-12-15T15:00:00+07:00', // 5h
      },
      {
        id: 'b',
        dateStr: '2026-12-15',
        clockInAt: '2026-12-15T17:00:00+07:00',
        clockOutAt: '2026-12-15T22:00:00+07:00', // 5h -> total 10h => 8h reg + 2h OT
      },
    ]);

    expect(res.validDaysCount).toBe(1);
    expect(res.otDaysCount).toBe(1);
    expect(res.regularMinutes).toBe(480);
    expect(res.otMinutes).toBe(120);
    expect(res.regularHours).toBe(8);
    expect(res.otHours).toBe(2);
  });

  it('excludes auto-closed, open, and <1m shifts from totals and flags them for review', () => {
    const res = computePartTimeHoursSummary([
      {
        id: 'auto',
        dateStr: '2026-12-09',
        clockInAt: '2026-12-09T16:55:00+07:00',
        clockOutAt: '2026-12-10T01:55:00+07:00', // 9h auto-closed
        notes: '[ปิดกะอัตโนมัติ: ลืมลงเวลาออก]',
      },
      {
        id: 'open',
        dateStr: '2026-12-10',
        clockInAt: '2026-12-10T17:00:00+07:00',
        clockOutAt: null,
      },
      {
        id: 'tap',
        dateStr: '2026-12-11',
        clockInAt: '2026-12-11T00:35:02+07:00',
        clockOutAt: '2026-12-11T00:35:11+07:00', // 9 seconds
      },
      {
        id: 'ok',
        dateStr: '2026-12-12',
        clockInAt: '2026-12-12T10:00:00+07:00',
        clockOutAt: '2026-12-12T19:00:00+07:00', // 9h valid => 8h reg + 1h OT
      },
    ]);

    expect(res.validDaysCount).toBe(1);
    expect(res.otDaysCount).toBe(1);
    expect(res.pendingReviewDaysCount).toBe(3);
    expect(res.pendingReviewDates).toEqual(['2026-12-09', '2026-12-10', '2026-12-11']);
    expect(res.regularHours).toBe(8);
    expect(res.otHours).toBe(1);
    expect(res.totalHours).toBe(9);
  });

  it('formats minutes cleanly in Thai and strips auto-closed note markers', () => {
    expect(formatMinutesThai(0)).toBe('0 ชม.');
    expect(formatMinutesThai(480)).toBe('8 ชม.');
    expect(formatMinutesThai(658)).toBe('10 ชม. 58 น.');
    expect(formatMinutesThai(45)).toBe('45 น.');
    expect(stripAutoClosedNote('[ปิดกะอัตโนมัติ: ลืมลงเวลาออก]')).toBe('');
    expect(
      evaluateSinglePartTimeLog({
        clockInAt: '2026-12-12T10:00:00+07:00',
        clockOutAt: '2026-12-12T19:30:00+07:00',
      })
    ).toMatchObject({ issue: null, regularMinutes: 480, otMinutes: 90 });
  });
});

describe('Store Holiday impact on Monthly Diligence minimum shifts', () => {
  it('reduces MIN_MONTHLY_SHIFTS by storeHolidayCount so store-wide closures do not penalize staff', () => {
    // 19 shifts normally fails 20-shift minimum, but with 2 store holidays (min=18) it passes
    const withoutHoliday = evaluateMonthlyDiligence(
      'emp-1',
      '2026-12',
      0,
      0,
      0,
      'FULL_TIME',
      'STAFF',
      19,
      '2026-01-01',
      0,
      0
    );
    expect(withoutHoliday.isEligible).toBe(false);

    const withTwoHolidays = evaluateMonthlyDiligence(
      'emp-1',
      '2026-12',
      0,
      0,
      0,
      'FULL_TIME',
      'STAFF',
      19,
      '2026-01-01',
      0,
      2
    );
    expect(withTwoHolidays).toMatchObject({ isEligible: true, allowanceAmount: 500 });
  });

  it('shows accumulating-shifts message for existing employees mid-month instead of new-hire wording', () => {
    const midMonthExisting = evaluateMonthlyDiligence(
      'emp-mint',
      '2026-12',
      0,
      0,
      0,
      'FULL_TIME',
      'STAFF',
      18,
      '2026-08-29',
      0,
      1,
      true
    );
    expect(midMonthExisting).toMatchObject({
      isEligible: false,
      isPendingShifts: true,
      allowanceAmount: 0,
      reason: 'กำลังสะสมวันทำงาน (18/19 วัน)',
    });

    const trueNewHire = evaluateMonthlyDiligence(
      'emp-new',
      '2026-12',
      0,
      0,
      0,
      'FULL_TIME',
      'STAFF',
      10,
      '2026-12-10',
      0,
      1,
      true
    );
    expect(trueNewHire.isPendingShifts).toBeUndefined();
    expect(trueNewHire.reason).toContain('เพิ่งเริ่มงานระหว่างเดือน');
  });
});
