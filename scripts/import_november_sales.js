const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const rawData = `วันที่,รหัสสาขา,ยอดรวมสาขา
11/1/2026,B2,20943
11/2/2026,B2,13500
11/3/2026,B2,11326
11/4/2026,B2,14989
11/5/2026,B2,12724
11/6/2026,B2,14553
11/7/2026,B2,19610
11/8/2026,B2,16587
11/9/2026,B2,12192
11/10/2026,B2,11968
11/11/2026,B2,14849
11/12/2026,B2,12331
11/13/2026,B2,14795
11/14/2026,B2,23035
11/15/2026,B2,21652
11/16/2026,B2,16620
11/17/2026,B2,10180
11/18/2026,B2,11832
11/19/2026,B2,12791
11/20/2026,B2,19092
11/21/2026,B2,20247
11/22/2026,B2,26211
11/23/2026,B2,16250
11/24/2026,B2,16401
11/25/2026,B2,13128
11/26/2026,B2,17440
11/27/2026,B2,19393
11/28/2026,B2,20864
11/29/2026,B2,23162
11/1/2026,B4,19071
11/2/2026,B4,16486
11/3/2026,B4,11301
11/4/2026,B4,17532
11/5/2026,B4,17911
11/6/2026,B4,16061
11/7/2026,B4,20148
11/8/2026,B4,23451
11/9/2026,B4,17023
11/10/2026,B4,15648
11/11/2026,B4,16101
11/12/2026,B4,13973
11/13/2026,B4,21744
11/14/2026,B4,22041
11/15/2026,B4,21991
11/16/2026,B4,18606
11/17/2026,B4,21391
11/18/2026,B4,20194
11/19/2026,B4,20171
11/20/2026,B4,18346
11/21/2026,B4,20514
11/22/2026,B4,21160
11/23/2026,B4,14472
11/24/2026,B4,20151.7
11/25/2026,B4,17895
11/26/2026,B4,18563
11/27/2026,B4,19381
11/28/2026,B4,21350
11/29/2026,B4,24283
11/1/2026,B3,19936
11/2/2026,B3,18615
11/3/2026,B3,18748
11/4/2026,B3,17989
11/5/2026,B3,21908
11/6/2026,B3,23091
11/7/2026,B3,20436
11/8/2026,B3,26660
11/9/2026,B3,20810.25
11/10/2026,B3,20496
11/11/2026,B3,16681
11/12/2026,B3,20322
11/13/2026,B3,21772.25
11/14/2026,B3,23454
11/15/2026,B3,26022
11/16/2026,B3,18709
11/17/2026,B3,20110
11/18/2026,B3,25727
11/19/2026,B3,20169.25
11/20/2026,B3,23435
11/21/2026,B3,22889
11/22/2026,B3,27222
11/23/2026,B3,18132
11/24/2026,B3,20758
11/25/2026,B3,21824
11/26/2026,B3,21729
11/27/2026,B3,20810
11/28/2026,B3,29943
11/29/2026,B3,28938
11/1/2026,B1,37308
11/2/2026,B1,29168
11/3/2026,B1,27542
11/4/2026,B1,25689
11/5/2026,B1,31481
11/6/2026,B1,36474
11/7/2026,B1,37900
11/8/2026,B1,33588
11/9/2026,B1,28036
11/10/2026,B1,31167
11/11/2026,B1,26819
11/12/2026,B1,30188
11/13/2026,B1,30388
11/14/2026,B1,40835
11/15/2026,B1,38110
11/16/2026,B1,27924
11/17/2026,B1,27069
11/18/2026,B1,27408
11/19/2026,B1,35390
11/20/2026,B1,29623
11/21/2026,B1,40726
11/22/2026,B1,37687
11/23/2026,B1,28193
11/24/2026,B1,25528
11/25/2026,B1,30059
11/26/2026,B1,26673
11/27/2026,B1,33750
11/28/2026,B1,42054
11/29/2026,B1,45745`;

function normalizeDateStr(rawDate) {
  const clean = rawDate.trim().replace(/\//g, '-');
  const parts = clean.split('-');
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    } else if (parts[2].length === 4) {
      const p0 = parseInt(parts[0], 10);
      const p1 = parseInt(parts[1], 10);
      // M/D/YYYY
      return `${parts[2]}-${String(p0).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
    }
  }
  return clean;
}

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
  console.log('🚀 Starting import of November 2026 sales data...');

  const branches = await prisma.branch.findMany();
  const branchMap = new Map();
  branches.forEach((b) => {
    branchMap.set(b.code.toUpperCase(), b);
    branchMap.set(b.name, b);
  });

  const lines = rawData.split('\n').filter((l) => l.trim().length > 0);
  let importedCount = 0;
  let bonusGeneratedCount = 0;

  for (let i = 1; i < lines.length; i++) {
    const [rawDate, branchCode, rawSales] = lines[i].split(',').map((s) => s.trim());
    if (!rawDate || !branchCode || !rawSales) continue;

    const dateStr = normalizeDateStr(rawDate);
    const salesAmount = parseFloat(rawSales);
    const branch = branchMap.get(branchCode.toUpperCase());

    if (!branch) {
      console.error(`❌ Branch not found: ${branchCode}`);
      continue;
    }

    // 1. Upsert DailySales
    const dailySales = await prisma.dailySales.upsert({
      where: {
        branchId_dateStr: {
          branchId: branch.id,
          dateStr,
        },
      },
      update: {
        totalSales: salesAmount,
        recordedBy: 'ADMIN_AOMMY',
      },
      create: {
        branchId: branch.id,
        dateStr,
        totalSales: salesAmount,
        recordedBy: 'ADMIN_AOMMY',
      },
    });

    // 2. Fetch attendances and leaves to calculate bonus for full-time staff
    const [attendances, leavesOnDate] = await Promise.all([
      prisma.attendance.findMany({
        where: {
          branchId: branch.id,
          dateStr,
        },
        include: { employee: true },
      }),
      prisma.leaveRecord.findMany({
        where: { dateStr },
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
    const bonusResult = calculateDailySalesBonus(salesAmount, fullTimeStaffCount);

    // Delete existing payouts for this daily sales record
    await prisma.bonusPayout.deleteMany({
      where: { dailySalesId: dailySales.id },
    });

    if (bonusResult.isQualified && bonusResult.bonusPerPerson > 0) {
      for (const emp of fullTimeEmployees) {
        await prisma.bonusPayout.create({
          data: {
            dailySalesId: dailySales.id,
            employeeId: emp.id,
            branchId: branch.id,
            dateStr,
            amount: bonusResult.bonusPerPerson,
            reason: bonusResult.reason,
          },
        });
        bonusGeneratedCount++;
      }
    }

    importedCount++;
  }

  console.log(`✅ Successfully imported ${importedCount} sales records for November 2026.`);
  console.log(`🎁 Total bonus payout records created: ${bonusGeneratedCount}`);

  // Print monthly summary
  const allNovSales = await prisma.dailySales.findMany({
    where: { dateStr: { startsWith: '2026-11' } },
    include: { branch: true },
  });

  const totalSales = allNovSales.reduce((sum, s) => sum + s.totalSales, 0);
  console.log(`📊 Total November Sales across 4 branches: ฿${totalSales.toLocaleString()}`);

  const byBranch = {};
  for (const s of allNovSales) {
    const code = s.branch.code;
    byBranch[code] = (byBranch[code] || 0) + s.totalSales;
  }
  console.log('สาขา:', byBranch);

  process.exit(0);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
