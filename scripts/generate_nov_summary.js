const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const DILIGENCE_ALLOWANCE_AMOUNT = 500.0;
const MIN_MONTHLY_SHIFTS = 20;

function evaluateMonthlyDiligence(
  employeeId,
  monthYear,
  lateCount,
  leaveCount,
  absentCount,
  employmentType,
  role,
  totalShifts,
  firstActiveDateStr,
  halfDayLeaveCount = 0
) {
  const isManager = role === 'MANAGER' || role === 'ADMIN';
  const targetAllowance = isManager ? 1000.0 : 500.0;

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

  const isNewHire =
    employeeId === 'da4da4e9-d6c0-4969-9f4a-eeb2e8ea9ff6' || // Than Soe Oo (Ooh)
    (firstActiveDateStr && firstActiveDateStr > `${monthYear}-05`) ||
    (totalShifts !== undefined && totalShifts < MIN_MONTHLY_SHIFTS);

  if (isNewHire) {
    return {
      employeeId,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      isEligible: false,
      allowanceAmount: 0,
      reason: `เพิ่งเริ่มงานระหว่างเดือน (เริ่มงาน ${firstActiveDateStr || '-'} ปฏิบัติงาน ${totalShifts || 0} วัน / ไม่ครบเกณฑ์ขั้นต่ำ 20 วัน)`,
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

// Helper to get ISO week key
function getWeekKeyStr(dateObj) {
  const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
  const day = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

async function main() {
  const monthYear = '2026-11';
  const [yearStr, monthStr] = monthYear.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const daysInMonth = 30; // November has 30 days
  const thaiDateNow = '2026-11-30';

  const [branches, employees, attendances, leaves, bonusPayouts] = await Promise.all([
    prisma.branch.findMany({ orderBy: { code: 'asc' } }),
    prisma.employee.findMany({ include: { homeBranch: true }, orderBy: { fullName: 'asc' } }),
    prisma.attendance.findMany({ where: { dateStr: { startsWith: monthYear } }, include: { branch: true } }),
    prisma.leaveRecord.findMany({ where: { dateStr: { startsWith: monthYear } } }),
    prisma.bonusPayout.findMany({ where: { dateStr: { startsWith: monthYear } }, include: { dailySales: { include: { branch: true } } } }),
  ]);

  const branchSummary = {};
  branches.forEach(b => {
    branchSummary[b.code] = {
      branch: b,
      staff: []
    };
  });

  for (const emp of employees) {
    const empLogs = attendances.filter(a => a.employeeId === emp.id);
    const empLeaves = leaves.filter(l => l.employeeId === emp.id);
    const empPayouts = bonusPayouts.filter(bp => bp.employeeId === emp.id);

    const sortedLogDates = empLogs.map(l => l.dateStr).sort();
    const firstClockInDateStr = sortedLogDates.length > 0 ? sortedLogDates[0] : null;
    const createdAtDateStr = emp.createdAt ? String(emp.createdAt).slice(0, 10) : null;
    const firstActiveDateStr = firstClockInDateStr || createdAtDateStr;

    const clockedInDateSet = new Set(empLogs.map(a => a.dateStr));
    const leavesMap = new Map();
    empLeaves.forEach(l => leavesMap.set(l.dateStr, l));

    let onTimeCount = 0;
    let lateCount = 0;
    let totalLateMinutes = 0;
    let coverShiftCount = 0;
    let leaveCount = 0;
    let absentCount = 0;
    let halfDayLeaveCount = 0;

    for (const l of empLeaves) {
      if (l.leaveType === 'HALF_DAY_MORNING' || l.leaveType === 'HALF_DAY_AFTERNOON' || l.leaveType?.includes('HALF_DAY')) {
        halfDayLeaveCount += 1;
      }
    }

    for (const att of empLogs) {
      if (att.status === 'COVER_SHIFT' || att.status === 'HALF_DAY' || att.notes?.includes('ฉุกเฉิน') || att.notes?.includes('เข้ากะแทน') || att.notes?.includes('มาบ่าย')) {
        coverShiftCount += 1;
      } else if (att.status === 'LATE' || (att.lateMinutes || 0) > 15) {
        lateCount += 1;
        totalLateMinutes += (att.lateMinutes || 0);
      } else if (att.status === 'ABSENT' || (att.lateMinutes || 0) > 30) {
        absentCount += 1;
      } else {
        onTimeCount += 1;
      }
    }

    // Weekly day-off & absence calculation
    const weeklyUnclockedCountMap = {};
    const dayOffDetails = [];

    for (let day = 1; day <= daysInMonth; day++) {
      const dStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (firstActiveDateStr && dStr < firstActiveDateStr) continue;

      // Incomplete today Nov 30: if not clocked in, don't count as absent yet if ongoing
      if (dStr >= thaiDateNow && !clockedInDateSet.has(dStr)) continue;

      if (!clockedInDateSet.has(dStr)) {
        const [y, m, d] = dStr.split('-').map(Number);
        const dObj = new Date(y, m - 1, d);
        const dayOfWeek = dObj.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        const leaveItem = leavesMap.get(dStr);

        let reason = 'ไม่ได้ลงเวลาเข้างาน';
        if (leaveItem) {
          reason = leaveItem.reason || leaveItem.leaveType;
          if (leaveItem.leaveType === 'ABSENT') {
            absentCount += 1;
          } else if (leaveItem.leaveType === 'HALF_DAY_MORNING' || leaveItem.leaveType === 'HALF_DAY_AFTERNOON' || leaveItem.leaveType?.includes('HALF_DAY')) {
            // half day
          } else {
            leaveCount += 1;
          }
        } else {
          const weekKey = getWeekKeyStr(dObj);
          weeklyUnclockedCountMap[weekKey] = (weeklyUnclockedCountMap[weekKey] || 0) + 1;
          if (weeklyUnclockedCountMap[weekKey] > 1) {
            absentCount += 1; // Extra day off without leave approval = absent
            reason = 'หยุดเกิน 1 วัน/สัปดาห์ (ขาดงาน)';
          } else {
            reason = 'วันหยุดประจำสัปดาห์';
          }
        }

        dayOffDetails.push({
          dateStr: dStr,
          isWeekend,
          reason,
          penaltyAmount: isWeekend ? 500 : 0
        });
      }
    }

    const weekendDaysOffCount = dayOffDetails.filter(d => d.isWeekend).length;
    const totalWeekendDeduction = weekendDaysOffCount * 500;

    // Diligence evaluation
    const evalResult = evaluateMonthlyDiligence(
      emp.id,
      monthYear,
      lateCount,
      leaveCount,
      absentCount,
      emp.employmentType,
      emp.role,
      empLogs.length,
      firstActiveDateStr,
      halfDayLeaveCount
    );

    // Sales Bonus
    const totalBonusAmount = empPayouts.reduce((sum, p) => sum + p.amount, 0);
    const bonusDaysCount = empPayouts.length;

    // Shift count (full = 1.0, half = 0.5)
    let calculatedShifts = 0;
    let emergencyShiftsCount = 0;
    for (const l of empLogs) {
      const hasHalfDayLeave = empLeaves.some(
        lv => lv.dateStr === l.dateStr && (lv.leaveType === 'HALF_DAY_MORNING' || lv.leaveType === 'HALF_DAY_AFTERNOON' || lv.leaveType?.includes('HALF_DAY'))
      );
      const isHalfDay =
        l.status === 'COVER_SHIFT' ||
        l.status === 'HALF_DAY' ||
        hasHalfDayLeave ||
        l.notes?.includes('ฉุกเฉิน') ||
        l.notes?.includes('เข้ากะแทน') ||
        l.notes?.includes('มาบ่าย');

      if (isHalfDay) {
        calculatedShifts += 0.5;
        if (l.status === 'COVER_SHIFT' || l.notes?.includes('ฉุกเฉิน') || l.notes?.includes('เข้ากะแทน')) {
          emergencyShiftsCount += 1;
        }
      } else {
        calculatedShifts += 1.0;
      }
    }

    const emergencyPay = emergencyShiftsCount * 200;
    const diligenceAmount = evalResult.isEligible ? evalResult.allowanceAmount : 0;
    const totalExtraPay = totalBonusAmount + diligenceAmount + emergencyPay;
    const netTotalPay = totalExtraPay - totalWeekendDeduction;

    const bCode = emp.homeBranch?.code || 'UNKNOWN';
    if (!branchSummary[bCode]) {
      branchSummary[bCode] = { branch: emp.homeBranch || { code: bCode, name: bCode }, staff: [] };
    }

    branchSummary[bCode].staff.push({
      id: emp.id,
      fullName: emp.fullName,
      nickname: emp.nickname || '-',
      role: emp.role,
      employmentType: emp.employmentType,
      shiftsCount: calculatedShifts,
      rawLogsCount: empLogs.length,
      onTimeCount,
      lateCount,
      totalLateMinutes,
      coverShiftCount,
      emergencyShiftsCount,
      emergencyPay,
      leaveCount,
      halfDayLeaveCount,
      absentCount,
      weekendDaysOffCount,
      totalWeekendDeduction,
      diligenceAmount,
      diligenceEligible: evalResult.isEligible,
      diligenceReason: evalResult.reason,
      bonusAmount: totalBonusAmount,
      bonusDaysCount,
      totalExtraPay,
      netTotalPay,
      empPayouts
    });
  }

  console.log(JSON.stringify(branchSummary, null, 2));
  process.exit(0);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
