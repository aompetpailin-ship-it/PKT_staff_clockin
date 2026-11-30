import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { calculateDailySalesBonus } from '@/lib/bonusEngine';

export const maxDuration = 60;

function normalizeDateStr(rawDate: string): string {
  const clean = rawDate.trim().replace(/\//g, '-');
  const parts = clean.split('-');
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      // YYYY-MM-DD
      return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    } else if (parts[2].length === 4) {
      // MM-DD-YYYY or DD-MM-YYYY
      const p0 = parseInt(parts[0], 10);
      const p1 = parseInt(parts[1], 10);
      // If first part is > 12, it must be DD-MM-YYYY
      if (p0 > 12) {
        return `${parts[2]}-${String(p1).padStart(2, '0')}-${String(p0).padStart(2, '0')}`;
      }
      // Otherwise default to MM-DD-YYYY
      return `${parts[2]}-${String(p0).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
    }
  }
  return clean;
}

/**
 * Bulk Sales Import API from CSV data or Google Sheets copy-paste format.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { csvText, rowsData } = body;

    let itemsToProcess: Array<{ dateStr: string; branchCodeOrName: string; totalSales: number }> = [];

    if (Array.isArray(rowsData)) {
      itemsToProcess = rowsData.map((r) => ({
        ...r,
        dateStr: normalizeDateStr(r.dateStr),
      }));
    } else if (typeof csvText === 'string') {
      const lines = csvText.split(/\r?\n/).filter((line) => line.trim().length > 0);
      
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        // Skip header line if present (Supports English and Thai headers)
        if (
          i === 0 &&
          (line.toLowerCase().includes('date') ||
            line.toLowerCase().includes('branch') ||
            line.includes('วัน') ||
            line.includes('สาขา') ||
            line.includes('ยอด'))
        ) {
          continue;
        }

        // Split by comma or tab
        const parts = line.includes('\t') ? line.split('\t') : line.split(',');
        if (parts.length >= 3) {
          const rawDate = parts[0].trim();
          const dateStr = normalizeDateStr(rawDate);
          const branchCodeOrName = parts[1].trim();
          const salesVal = parseFloat(parts[2].trim().replace(/,/g, ''));

          if (dateStr && branchCodeOrName && !isNaN(salesVal)) {
            itemsToProcess.push({
              dateStr,
              branchCodeOrName,
              totalSales: salesVal,
            });
          }
        }
      }
    }

    if (itemsToProcess.length === 0) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบข้อมูลที่ต้องการนำเข้า กรุณาตรวจสอบรูปแบบ CSV / Google Sheets' },
        { status: 400 }
      );
    }

    // Fetch all branches for code / name mapping
    const branches = await prisma.branch.findMany();

    const results: any[] = [];
    let successCount = 0;
    let failCount = 0;

    // Process in parallel chunks of 10 to prevent serverless timeout
    const CHUNK_SIZE = 10;
    for (let i = 0; i < itemsToProcess.length; i += CHUNK_SIZE) {
      const chunk = itemsToProcess.slice(i, i + CHUNK_SIZE);

      await Promise.all(
        chunk.map(async (item) => {
          const targetBranch = branches.find(
            (b) =>
              b.code.toLowerCase() === item.branchCodeOrName.toLowerCase() ||
              b.name.toLowerCase().includes(item.branchCodeOrName.toLowerCase())
          );

          if (!targetBranch) {
            results.push({
              dateStr: item.dateStr,
              branchCodeOrName: item.branchCodeOrName,
              status: 'FAIL',
              reason: `ไม่พบสาขารหัส/ชื่อ "${item.branchCodeOrName}" ในระบบ`,
            });
            failCount++;
            return;
          }

          // Upsert DailySales
          const dailySales = await prisma.dailySales.upsert({
            where: {
              branchId_dateStr: {
                branchId: targetBranch.id,
                dateStr: item.dateStr,
              },
            },
            update: {
              totalSales: item.totalSales,
              recordedBy: 'CSV_IMPORT',
            },
            create: {
              branchId: targetBranch.id,
              dateStr: item.dateStr,
              totalSales: item.totalSales,
              recordedBy: 'CSV_IMPORT',
            },
          });

          // Fetch attendance and leaves on this date
          const [attendances, leavesOnDate] = await Promise.all([
            prisma.attendance.findMany({
              where: {
                branchId: targetBranch.id,
                dateStr: item.dateStr,
              },
              include: { employee: true },
            }),
            prisma.leaveRecord.findMany({
              where: { dateStr: item.dateStr },
            }),
          ]);

          const halfDayLeaveEmpIds = new Set(
            leavesOnDate
              .filter(
                (l) =>
                  l.leaveType === 'HALF_DAY_MORNING' ||
                  l.leaveType === 'HALF_DAY_AFTERNOON' ||
                  l.leaveType?.includes('HALF_DAY')
              )
              .map((l) => l.employeeId)
          );

          // Identify Full-Time staff who worked full shift
          const fullTimeStaff: any[] = [];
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
              if (!fullTimeStaff.some((e) => e.id === att.employeeId)) {
                fullTimeStaff.push(att.employee);
              }
            }
          }

          const fullTimeCount = fullTimeStaff.length;
          const bonusResult = calculateDailySalesBonus(item.totalSales, fullTimeCount);

          // Clear previous payouts
          await prisma.bonusPayout.deleteMany({
            where: { dailySalesId: dailySales.id },
          });

          const payouts = [];
          if (bonusResult.isQualified && bonusResult.bonusPerPerson > 0) {
            for (const emp of fullTimeStaff) {
              const p = await prisma.bonusPayout.create({
                data: {
                  dailySalesId: dailySales.id,
                  employeeId: emp.id,
                  branchId: targetBranch.id,
                  dateStr: item.dateStr,
                  amount: bonusResult.bonusPerPerson,
                  reason: bonusResult.reason,
                },
              });
              payouts.push(p);
            }
          }

          results.push({
            dateStr: item.dateStr,
            branchName: targetBranch.name,
            totalSales: item.totalSales,
            workingStaffCount: attendances.length,
            bonusPerPerson: bonusResult.bonusPerPerson,
            totalBonusPool: bonusResult.totalBonusPool,
            reason: bonusResult.reason,
            status: 'SUCCESS',
            payoutsCount: payouts.length,
          });
          successCount++;
        })
      );
    }

    return NextResponse.json({
      success: true,
      message: `นำเข้าข้อมูลยอดขายเรียบร้อยแล้ว (สำเร็จ ${successCount} รายการ, ล้มเหลว ${failCount} รายการ)`,
      summary: {
        total: itemsToProcess.length,
        successCount,
        failCount,
      },
      results,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
