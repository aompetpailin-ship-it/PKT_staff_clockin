const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const MENN_ID = '88ea48a6-3145-4a2a-bdc5-eb8ef87e6230';
const B1_ID = '80543dca-6a3f-4374-bbdb-aba0c32474bf';

const MOCK_DATES = [
  '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-06', '2026-11-07',
  '2026-11-08', '2026-11-09', '2026-11-10', '2026-11-13', '2026-11-16',
  '2026-11-17', '2026-11-18', '2026-11-20', '2026-11-21', '2026-11-22',
  '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-28',
  '2026-11-29',
];

function calculateDailySalesBonus(salesAmount, actualStaffCount) {
  if (actualStaffCount <= 0 || salesAmount <= 0) {
    return {
      isQualified: false,
      actualStaffCount,
      salesAmount,
      matchedTierReqStaff: null,
      matchedTargetSales: null,
      bonusPerPerson: 0,
      totalBonusPool: 0,
      reason: 'ไม่มีพนักงานเข้างานหรือไม่มีการบันทึกยอดขาย',
    };
  }

  let requiredTarget = 42000;
  let requiredStaffTier = 6;

  if (actualStaffCount >= 6) {
    requiredTarget = 42000;
    requiredStaffTier = 6;
  } else if (actualStaffCount === 5) {
    requiredTarget = 35000;
    requiredStaffTier = 5;
  } else if (actualStaffCount === 4) {
    requiredTarget = 28000;
    requiredStaffTier = 4;
  } else if (actualStaffCount === 3) {
    requiredTarget = 21000;
    requiredStaffTier = 3;
  } else if (actualStaffCount === 2) {
    if (salesAmount > 21000) {
      return {
        isQualified: true,
        actualStaffCount,
        salesAmount,
        matchedTierReqStaff: 3,
        matchedTargetSales: 21000,
        bonusPerPerson: 200,
        totalBonusPool: 200 * actualStaffCount,
        reason: `ยอดขาย ${salesAmount.toLocaleString()} บาท (> 21,000 บาท) พนักงานน้อยกว่าเกณฑ์ (มี 2 คน จากเป้าเกณฑ์ 3 คน) ได้รับโบนัสพิเศษ 200 บาท/คน`,
      };
    } else {
      return {
        isQualified: false,
        actualStaffCount,
        salesAmount,
        matchedTierReqStaff: null,
        matchedTargetSales: null,
        bonusPerPerson: 0,
        totalBonusPool: 0,
        reason: `ยอดขาย ${salesAmount.toLocaleString()} บาท ไม่ผ่านเกณฑ์เป้าหมายโบนัส (> 21,000 บาท)`,
      };
    }
  } else {
    return {
      isQualified: false,
      actualStaffCount,
      salesAmount,
      matchedTierReqStaff: null,
      matchedTargetSales: null,
      bonusPerPerson: 0,
      totalBonusPool: 0,
      reason: `จำนวนพนักงาน ${actualStaffCount} คน ไม่ผ่านเกณฑ์โบนัส`,
    };
  }

  const higherTierTarget =
    requiredTarget === 42000
      ? 999999999
      : requiredTarget === 35000
      ? 42000
      : requiredTarget === 28000
      ? 35000
      : 28000;

  if (salesAmount > higherTierTarget) {
    return {
      isQualified: true,
      actualStaffCount,
      salesAmount,
      matchedTierReqStaff: requiredStaffTier + 1,
      matchedTargetSales: higherTierTarget,
      bonusPerPerson: 200,
      totalBonusPool: 200 * actualStaffCount,
      reason: `ยอดขาย ${salesAmount.toLocaleString()} บาท (> ${higherTierTarget.toLocaleString()} บาท) พนักงานน้อยกว่าเกณฑ์ 1 คน (มี ${actualStaffCount} คน จากเป้าเกณฑ์ ${requiredStaffTier + 1} คน) ได้รับโบนัสพิเศษ 200 บาท/คน`,
    };
  }

  if (salesAmount > requiredTarget) {
    return {
      isQualified: true,
      actualStaffCount,
      salesAmount,
      matchedTierReqStaff: requiredStaffTier,
      matchedTargetSales: requiredTarget,
      bonusPerPerson: 100,
      totalBonusPool: 100 * actualStaffCount,
      reason: `ยอดขาย ${salesAmount.toLocaleString()} บาท (> ${requiredTarget.toLocaleString()} บาท) มีพนักงาน ${actualStaffCount} คน ได้รับโบนัสมาตรฐาน 100 บาท/คน`,
    };
  }

  return {
    isQualified: false,
    actualStaffCount,
    salesAmount,
    matchedTierReqStaff: null,
    matchedTargetSales: null,
    bonusPerPerson: 0,
    totalBonusPool: 0,
    reason: `ยอดขาย ${salesAmount.toLocaleString()} บาท ไม่ผ่านเกณฑ์เป้าหมาย ${requiredTarget.toLocaleString()} บาท สำหรับพนักงาน ${actualStaffCount} คน`,
  };
}

async function main() {
  console.log('📌 1. บันทึกข้อมูลเวลาเข้างานย้อนหลังให้ Menn ทั้ง 21 วัน...');

  for (const dateStr of MOCK_DATES) {
    const existing = await prisma.attendance.findFirst({
      where: {
        employeeId: MENN_ID,
        dateStr,
      },
    });

    if (!existing) {
      await prisma.attendance.create({
        data: {
          employeeId: MENN_ID,
          branchId: B1_ID,
          dateStr,
          clockInAt: new Date(`${dateStr}T02:30:00.000Z`), // 09:30 ICT
          clockOutAt: new Date(`${dateStr}T14:00:00.000Z`), // 21:00 ICT
          clockInPhotoUrl: null,
          verificationMethod: 'MANAGER_OVERRIDE',
          deviceId: 'DEV_3szozgsoe_mtces778',
          clockInLat: 13.8238903,
          clockInLng: 100.6115799,
          distanceMeters: 0,
          lateMinutes: 0,
          status: 'ON_TIME',
          notes: 'บันทึกเวลาเข้างานย้อนหลัง (บันทึกโดย Admin: aommyisme)',
        },
      });
      console.log(`  + บันทึกวัน ${dateStr} เรียบร้อย`);
    } else {
      console.log(`  = วัน ${dateStr} มีข้อมูลอยู่แล้ว`);
    }
  }

  console.log('\n📌 2. คำนวณยอดโบนัสยอดขาย (Sales Bonus) ของสาขา B1 ใหม่ทั้งหมด...');

  const b1Sales = await prisma.dailySales.findMany({
    where: {
      branchId: B1_ID,
      dateStr: { gte: '2026-11-01', lte: '2026-11-29' },
    },
    orderBy: { dateStr: 'asc' },
  });

  let totalBonusRecords = 0;

  for (const ds of b1Sales) {
    const [attendances, leavesOnDate] = await Promise.all([
      prisma.attendance.findMany({
        where: {
          branchId: B1_ID,
          dateStr: ds.dateStr,
        },
        include: { employee: true },
      }),
      prisma.leaveRecord.findMany({
        where: { dateStr: ds.dateStr },
      }),
    ]);

    const halfDayLeaveEmpIds = new Set(
      leavesOnDate
        .filter((l) => l.leaveType === 'HALF_DAY_MORNING' || l.leaveType === 'HALF_DAY_AFTERNOON' || l.leaveType?.includes('HALF_DAY'))
        .map((l) => l.employeeId)
    );

    const fullTimeEmployees = [];
    for (const att of attendances) {
      if (!att.employee || att.employee.employmentType === 'PART_TIME') continue;
      const isHalfDay =
        att.status === 'COVER_SHIFT' ||
        att.status === 'HALF_DAY' ||
        halfDayLeaveEmpIds.has(att.employeeId) ||
        att.notes?.includes('ฉุกเฉิน') ||
        att.notes?.includes('เข้ากะแทน') ||
        att.notes?.includes('มาบ่าย');

      if (!isHalfDay) {
        if (!fullTimeEmployees.some((e) => e.id === att.employeeId)) {
          fullTimeEmployees.push(att.employee);
        }
      }
    }

    const fullTimeStaffCount = fullTimeEmployees.length;
    const bonusResult = calculateDailySalesBonus(ds.totalSales, fullTimeStaffCount);

    // Delete existing payouts
    await prisma.bonusPayout.deleteMany({
      where: { dailySalesId: ds.id },
    });

    if (bonusResult.isQualified && bonusResult.bonusPerPerson > 0) {
      for (const emp of fullTimeEmployees) {
        await prisma.bonusPayout.create({
          data: {
            dailySalesId: ds.id,
            employeeId: emp.id,
            branchId: B1_ID,
            dateStr: ds.dateStr,
            amount: bonusResult.bonusPerPerson,
            reason: bonusResult.reason,
          },
        });
        totalBonusRecords++;
      }
      console.log(`  🎉 ${ds.dateStr}: ยอดขาย ${ds.totalSales.toLocaleString()}฿ (${fullTimeStaffCount} คน) -> โบนัสผ่าน! คนละ ${bonusResult.bonusPerPerson}฿ (จ่าย ${fullTimeEmployees.length} คน)`);
    } else {
      console.log(`  ⚪ ${ds.dateStr}: ยอดขาย ${ds.totalSales.toLocaleString()}฿ (${fullTimeStaffCount} คน) -> ไม่ผ่านเกณฑ์`);
    }
  }

  console.log(`\n✅ บันทึกโบนัสใหม่ของ B1 เสร็จสิ้น: รวม ${totalBonusRecords} รายการโบนัส`);
}

main().catch(console.error).finally(() => prisma.$disconnect());
