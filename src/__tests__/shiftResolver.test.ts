import { describe, expect, it } from 'vitest';
import {
  computeAutoCloseTimestamp,
  resolveShiftEvaluation,
  shouldAutoCloseStaleShift,
} from '@/lib/shiftResolver';

const B4_BRANCH = {
  code: 'B4',
  slug: 'pinklao',
  name: 'B4_Pinklao',
  shiftStartTime: '10:15',
  eveningShiftStartTime: '18:00',
  eveningShiftCutoffHour: 15,
  lateGraceMins: 15,
  absentCutoffMins: 30,
};

describe('resolveShiftEvaluation — B4 Pinklao per-employee shifts', () => {
  it('evaluates Bird/Kla EVENING 17:00 shift accurately across ON_TIME, grace, LATE, ABSENT', () => {
    const bird = { shiftProfile: 'EVENING', customShiftStartTime: '17:00' };

    const early = resolveShiftEvaluation({
      employee: bird,
      branch: B4_BRANCH,
      nowThaiHour: 16,
      nowThaiMinute: 34,
    });
    expect(early.status).toBe('ON_TIME');
    expect(early.lateMinutes).toBe(0);
    expect(early.shiftType).toBe('EVENING_SHIFT');
    expect(early.shiftTimeStr).toBe('17:00');

    const withinGrace = resolveShiftEvaluation({
      employee: bird,
      branch: B4_BRANCH,
      nowThaiHour: 17,
      nowThaiMinute: 15,
    });
    expect(withinGrace.status).toBe('ON_TIME');
    expect(withinGrace.lateMinutes).toBe(15);

    const late = resolveShiftEvaluation({
      employee: bird,
      branch: B4_BRANCH,
      nowThaiHour: 17,
      nowThaiMinute: 20,
    });
    expect(late.status).toBe('LATE');
    expect(late.lateMinutes).toBe(20);

    const absent = resolveShiftEvaluation({
      employee: bird,
      branch: B4_BRANCH,
      nowThaiHour: 17,
      nowThaiMinute: 35,
    });
    expect(absent.status).toBe('ABSENT');
    expect(absent.lateMinutes).toBe(35);
  });

  it('evaluates Lin SPLIT_SHIFT (11:00 exempt morning prep + 18:00 evening main shift)', () => {
    const lin = {
      shiftProfile: 'SPLIT_SHIFT',
      customShiftStartTime: '11:00',
      customEveningStartTime: '18:00',
      morningPrepExemptLate: true,
    };

    const morningPrep = resolveShiftEvaluation({
      employee: lin,
      branch: B4_BRANCH,
      nowThaiHour: 10,
      nowThaiMinute: 49,
    });
    expect(morningPrep.shiftType).toBe('MORNING_PREP');
    expect(morningPrep.isExemptPrep).toBe(true);
    expect(morningPrep.status).toBe('ON_TIME');
    expect(morningPrep.lateMinutes).toBe(0);

    const morningPrepEvenLate = resolveShiftEvaluation({
      employee: lin,
      branch: B4_BRANCH,
      nowThaiHour: 11,
      nowThaiMinute: 40,
    });
    expect(morningPrepEvenLate.shiftType).toBe('MORNING_PREP');
    expect(morningPrepEvenLate.status).toBe('ON_TIME');
    expect(morningPrepEvenLate.lateMinutes).toBe(0);

    const eveningOnTime = resolveShiftEvaluation({
      employee: lin,
      branch: B4_BRANCH,
      nowThaiHour: 17,
      nowThaiMinute: 41,
    });
    expect(eveningOnTime.shiftType).toBe('EVENING_SHIFT');
    expect(eveningOnTime.shiftTimeStr).toBe('18:00');
    expect(eveningOnTime.status).toBe('ON_TIME');
    expect(eveningOnTime.lateMinutes).toBe(0);

    const eveningLate = resolveShiftEvaluation({
      employee: lin,
      branch: B4_BRANCH,
      nowThaiHour: 18,
      nowThaiMinute: 20,
    });
    expect(eveningLate.status).toBe('LATE');
    expect(eveningLate.lateMinutes).toBe(20);

    const eveningAbsent = resolveShiftEvaluation({
      employee: lin,
      branch: B4_BRANCH,
      nowThaiHour: 18,
      nowThaiMinute: 35,
    });
    expect(eveningAbsent.status).toBe('ABSENT');
    expect(eveningAbsent.lateMinutes).toBe(35);
  });

  it('preserves standard B4 10:15 morning shift for Wawa/Lala/Petch/Pleng', () => {
    const wawa = { shiftProfile: 'BRANCH_DEFAULT' };

    const onTime = resolveShiftEvaluation({
      employee: wawa,
      branch: B4_BRANCH,
      specificScheduleStartTime: '10:15',
      nowThaiHour: 10,
      nowThaiMinute: 5,
    });
    expect(onTime.status).toBe('ON_TIME');
    expect(onTime.shiftType).toBe('FULL_DAY');

    const late = resolveShiftEvaluation({
      employee: wawa,
      branch: B4_BRANCH,
      specificScheduleStartTime: '10:15',
      nowThaiHour: 10,
      nowThaiMinute: 35,
    });
    expect(late.status).toBe('LATE');
    expect(late.lateMinutes).toBe(20);
  });

  it('guards cross-midnight active shifts (<16h) and auto-closes forgotten stale shifts (>=16h)', () => {
    const clockIn = new Date('2026-12-13T10:00:00Z'); // 17:00 ICT
    const at230am = new Date('2026-12-13T19:30:00Z'); // 02:30 ICT (9.5h later)
    const nextDay5pm = new Date('2026-12-14T10:00:00Z'); // 17:00 ICT next day (24h later)

    expect(shouldAutoCloseStaleShift(clockIn, at230am)).toBe(false);
    expect(shouldAutoCloseStaleShift(clockIn, nextDay5pm)).toBe(true);

    const autoOut = computeAutoCloseTimestamp(clockIn, nextDay5pm);
    expect(autoOut.toISOString()).toBe('2026-12-13T19:00:00.000Z'); // +9h = 02:00 ICT
  });
});
