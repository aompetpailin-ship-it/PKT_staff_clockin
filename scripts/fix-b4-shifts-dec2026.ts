/**
 * Branch B4 (Pinklao) Per-Employee Shift Backfill & Dec 2026 Attendance Repair Script
 *
 * Actions:
 *  1. Backfills Employee shift profiles:
 *     - เบิร์ด (Eh Phoung) & กล้า (Kla) -> EVENING (17:00)
 *     - ลิน (Saw Htet Lin / Lin) -> SPLIT_SHIFT (morning prep 11:00 exempt + evening 18:00)
 *  2. Repairs Dec 2026 (2026-12-01 .. today) Attendance rows at B4:
 *     - Pairs 00:00-05:00 ICT short ghost rows (duration <= 5 min) to close the previous day's
 *       unclosed evening shift, then deletes the ghost 7-second row.
 *     - Re-evaluates shiftType, lateMinutes, status for Bird, Kla, and Lin using resolveShiftEvaluation().
 *     - Auto-closes stale unclosed shifts (>= 16h old) so evening staff are not blocked today.
 *     - Recalculates DailySales bonuses for open 2026-12 dates where B4 has DailySales.
 *
 * Usage:
 *   npx tsx scripts/fix-b4-shifts-dec2026.ts --dry-run
 *   npx tsx scripts/fix-b4-shifts-dec2026.ts --execute
 */

import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

// Auto-load .env when invoked via tsx
if (!process.env.DATABASE_URL) {
  const envPath = path.join(process.cwd(), '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
      }
    }
  }
}
import { getThaiDateStr, getThaiHourAndMinute } from '../src/lib/dateUtils';
import {
  computeAutoCloseTimestamp,
  resolveShiftEvaluation,
  shouldAutoCloseStaleShift,
} from '../src/lib/shiftResolver';
import { recalculateDailyBonus } from '../src/lib/payroll/recalculateDailyBonus';
import { isPayrollPeriodLocked } from '../src/lib/payroll/periodLock';

const prisma = new PrismaClient();
const isExecute = process.argv.includes('--execute');

function prevDateStr(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return dt.toISOString().slice(0, 10);
}

function matchesTargetEmployee(
  emp: { fullName: string; nickname: string | null },
  patterns: string[]
): boolean {
  const hay = `${emp.fullName} ${emp.nickname || ''}`.toLowerCase();
  return patterns.some((p) => hay.includes(p.toLowerCase()));
}

async function main() {
  console.log('===============================================================');
  console.log(`B4 Pinklao Shift Profile Backfill & Dec 2026 Repair (${isExecute ? 'EXECUTE' : 'DRY-RUN'})`);
  console.log('===============================================================');

  const b4 = await prisma.branch.findFirst({
    where: { OR: [{ code: 'B4' }, { slug: 'pinklao' }] },
  });
  if (!b4) {
    throw new Error('Branch B4 (pinklao) not found!');
  }

  const allEmployees = await prisma.employee.findMany({
    where: { isActive: true },
  });

  const profileTargets: Array<{
    emp: (typeof allEmployees)[number];
    shiftProfile: 'EVENING' | 'SPLIT_SHIFT';
    customShiftStartTime: string;
    customEveningStartTime: string | null;
    morningPrepExemptLate: boolean;
  }> = [];

  for (const emp of allEmployees) {
    const fn = emp.fullName.trim().toLowerCase();
    const nn = (emp.nickname || '').trim().toLowerCase();

    if (fn.includes('eh phoung') || nn === 'เบิร์ด') {
      profileTargets.push({
        emp,
        shiftProfile: 'EVENING',
        customShiftStartTime: '17:00',
        customEveningStartTime: null,
        morningPrepExemptLate: false,
      });
    } else if (nn === 'kla' || nn === 'กล้า' || fn.includes('aung myat min')) {
      profileTargets.push({
        emp,
        shiftProfile: 'EVENING',
        customShiftStartTime: '17:00',
        customEveningStartTime: null,
        morningPrepExemptLate: false,
      });
    } else if (fn.includes('saw htet lin') || nn === 'lin' || nn === 'ลิน') {
      profileTargets.push({
        emp,
        shiftProfile: 'SPLIT_SHIFT',
        customShiftStartTime: '11:00',
        customEveningStartTime: '18:00',
        morningPrepExemptLate: true,
      });
    }
  }

  console.log('\n[1] Employee Shift Profiles to Configure:');
  for (const t of profileTargets) {
    console.log(
      `  - ${t.emp.fullName} (${t.emp.nickname || '-'}) -> ${t.shiftProfile} | start=${t.customShiftStartTime} | evening=${t.customEveningStartTime || '-'} | prepExempt=${t.morningPrepExemptLate}`
    );
  }

  const targetEmpMap = new Map(profileTargets.map((t) => [t.emp.id, t]));
  const targetEmpIds = Array.from(targetEmpMap.keys());

  const decAttendances = await prisma.attendance.findMany({
    where: {
      branchId: b4.id,
      employeeId: { in: targetEmpIds },
      dateStr: { gte: '2026-12-01', lte: getThaiDateStr() },
    },
    orderBy: [{ clockInAt: 'asc' }],
  });

  console.log(`\n[2] Found ${decAttendances.length} Dec 2026 B4 attendance rows for target evening/split staff.`);

  if (isExecute) {
    const backupDir = path.join(process.cwd(), 'prisma/backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const backupFile = path.join(backupDir, `b4_dec2026_backup_${Date.now()}.json`);
    fs.writeFileSync(backupFile, JSON.stringify({ capturedAt: new Date().toISOString(), rows: decAttendances }, null, 2));
    console.log(`  [Backup] Saved ${decAttendances.length} rows -> ${backupFile}`);
  }

  // Step 2a: Identify 00:00-05:00 ICT ghost short rows (duration <= 5 min) paired to previous day's unclosed evening shift
  const ghostIdsToDelete = new Set<string>();
  const pairedClockOutByAttId = new Map<string, Date>();

  for (const att of decAttendances) {
    const { hour } = getThaiHourAndMinute(att.clockInAt);
    if (hour >= 0 && hour < 5 && att.clockOutAt) {
      const durMs = att.clockOutAt.getTime() - att.clockInAt.getTime();
      if (durMs >= 0 && durMs <= 5 * 60 * 1000) {
        const yday = prevDateStr(att.dateStr);
        // Find previous day's evening unclosed shift for the same employee
        const prevOpen = decAttendances.find(
          (p) =>
            p.employeeId === att.employeeId &&
            p.dateStr === yday &&
            !p.clockOutAt &&
            !pairedClockOutByAttId.has(p.id) &&
            getThaiHourAndMinute(p.clockInAt).hour >= 14
        );
        if (prevOpen) {
          pairedClockOutByAttId.set(prevOpen.id, att.clockOutAt);
          ghostIdsToDelete.add(att.id);
          const empName = targetEmpMap.get(att.employeeId)?.emp.nickname || att.employeeId;
          console.log(
            `  [Ghost Pair] ${empName}: ${att.dateStr} ${String(hour).padStart(2, '0')}:${String(getThaiHourAndMinute(att.clockInAt).minute).padStart(2, '0')} (${Math.round(durMs / 1000)}s) -> closes ${prevOpen.dateStr} evening shift & deletes ghost row ${att.id.slice(0, 8)}`
          );
        }
      }
    }
  }

  // Step 2b: Re-evaluate remaining rows & auto-close stale shifts >= 16h
  const now = new Date();
  const updates: Array<{
    id: string;
    empName: string;
    dateStr: string;
    timeStr: string;
    before: string;
    after: string;
    data: Record<string, unknown>;
  }> = [];

  for (const att of decAttendances) {
    if (ghostIdsToDelete.has(att.id)) continue;
    const cfg = targetEmpMap.get(att.employeeId)!;
    const { hour, minute } = getThaiHourAndMinute(att.clockInAt);
    const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

    const evalRes = resolveShiftEvaluation({
      employee: cfg,
      branch: b4,
      nowThaiHour: hour,
      nowThaiMinute: minute,
    });

    let newClockOutAt: Date | null = att.clockOutAt;
    let clockOutTag = '';
    if (!newClockOutAt && pairedClockOutByAttId.has(att.id)) {
      newClockOutAt = pairedClockOutByAttId.get(att.id)!;
      clockOutTag = 'paired-02:30-out';
    } else if (!newClockOutAt && shouldAutoCloseStaleShift(att.clockInAt, now)) {
      newClockOutAt = computeAutoCloseTimestamp(att.clockInAt, now);
      clockOutTag = 'stale-auto-closed';
    }

    const changed =
      att.status !== evalRes.status ||
      att.lateMinutes !== evalRes.lateMinutes ||
      att.shiftType !== evalRes.shiftType ||
      Boolean(clockOutTag);

    if (changed) {
      updates.push({
        id: att.id,
        empName: cfg.emp.nickname || cfg.emp.fullName,
        dateStr: att.dateStr,
        timeStr,
        before: `${att.status} (${att.lateMinutes}m, ${att.shiftType}, out=${att.clockOutAt ? 'Y' : 'NULL'})`,
        after: `${evalRes.status} (${evalRes.lateMinutes}m, ${evalRes.shiftType}, out=${newClockOutAt ? (clockOutTag || 'Y') : 'NULL'})`,
        data: {
          status: evalRes.status,
          lateMinutes: evalRes.lateMinutes,
          shiftType: evalRes.shiftType,
          ...(newClockOutAt && !att.clockOutAt ? { clockOutAt: newClockOutAt } : {}),
        },
      });
    }
  }

  console.log(`\n[3] Attendance Row Corrections (${updates.length} updates, ${ghostIdsToDelete.size} ghost deletes):`);
  for (const u of updates) {
    console.log(`  - ${u.dateStr} ${u.timeStr} | ${u.empName}: ${u.before}  ==>  ${u.after}`);
  }

  if (!isExecute) {
    console.log('\n[DRY-RUN COMPLETE] No database changes were made. Re-run with --execute to apply.');
    return;
  }

  // Apply Employee profiles + Attendance repairs in transaction
  await prisma.$transaction(async (tx) => {
    for (const t of profileTargets) {
      await tx.employee.update({
        where: { id: t.emp.id },
        data: {
          shiftProfile: t.shiftProfile,
          customShiftStartTime: t.customShiftStartTime,
          customEveningStartTime: t.customEveningStartTime,
          morningPrepExemptLate: t.morningPrepExemptLate,
        },
      });
    }

    for (const u of updates) {
      await tx.attendance.update({
        where: { id: u.id },
        data: u.data,
      });
    }

    if (ghostIdsToDelete.size > 0) {
      await tx.attendance.deleteMany({
        where: { id: { in: Array.from(ghostIdsToDelete) } },
      });
    }
  });

  // Recalculate bonuses for open Dec 2026 dates that have B4 DailySales
  const { locked } = await isPayrollPeriodLocked(prisma, '2026-12', b4.id);
  if (!locked) {
    const decSales = await prisma.dailySales.findMany({
      where: { branchId: b4.id, dateStr: { startsWith: '2026-12' } },
      select: { dateStr: true },
    });
    for (const s of decSales) {
      await prisma.$transaction(async (tx) => {
        await recalculateDailyBonus(tx, b4.id, s.dateStr);
      });
    }
    console.log(`\n[4] Recalculated B4 DailySales bonuses for ${decSales.length} Dec 2026 dates.`);
  }

  console.log('\n✅ B4 Shift Profile Backfill & Dec 2026 Repair COMPLETE!');
}

main()
  .catch((err) => {
    console.error('❌ Repair script failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
