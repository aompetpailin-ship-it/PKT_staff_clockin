import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { isValidDateStr } from '@/lib/dateUtils';
import { PayrollLockedError } from '@/lib/payroll/periodLock';
import {
  saveDailySales,
  SalesValidationError,
} from '@/lib/sales/saveDailySales';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/**
 * Parse ISO (YYYY-MM-DD) or Thai DD/MM/YYYY (incl. Buddhist Era 2569 -> 2026).
 * Strictly validates real calendar dates; never silently swaps to US MM/DD when DD/MM is valid.
 */
function parseSalesImportDate(rawDate: string): string | null {
  const clean = rawDate.trim().replace(/\//g, '-');
  if (!clean) return null;

  if (isValidDateStr(clean)) return clean;

  const parts = clean.split('-');
  if (parts.length !== 3) return null;

  if (parts[0].length === 4) {
    let year = parseInt(parts[0], 10);
    if (year > 2400) year -= 543;
    const candidate = `${year}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    return isValidDateStr(candidate) ? candidate : null;
  }

  if (parts[2].length === 4) {
    let year = parseInt(parts[2], 10);
    if (year > 2400) year -= 543;
    const p0 = parseInt(parts[0], 10);
    const p1 = parseInt(parts[1], 10);
    // Prefer Thai DD-MM-YYYY first
    const thaiDmy = `${year}-${String(p1).padStart(2, '0')}-${String(p0).padStart(2, '0')}`;
    if (isValidDateStr(thaiDmy)) return thaiDmy;
    // Only if p1 > 12 (impossible month in DD-MM), fallback to MM-DD-YYYY
    if (p1 > 12 && p0 <= 12) {
      const usMdy = `${year}-${String(p0).padStart(2, '0')}-${String(p1).padStart(2, '0')}`;
      return isValidDateStr(usMdy) ? usMdy : null;
    }
  }

  return null;
}

interface ImportCandidate {
  dateStr: string;
  branchCodeOrName: string;
  channels: Record<string, number>;
}

/**
 * Bulk Sales Import API (ADMIN only).
 * Deduplicates same (branch, dateStr) rows in batch (last row wins) and delegates to saveDailySales().
 */
export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const { csvText, rowsData } = body as {
      csvText?: string;
      rowsData?: Array<{
        dateStr: string;
        branchCodeOrName: string;
        totalSales?: number;
        channels?: Record<string, number>;
      }>;
    };

    const rawItems: ImportCandidate[] = [];
    const parseErrors: Array<{ row: number; reason: string }> = [];

    if (Array.isArray(rowsData)) {
      rowsData.forEach((r, idx) => {
        const normalized = parseSalesImportDate(String(r.dateStr || ''));
        if (!normalized) {
          parseErrors.push({ row: idx + 1, reason: `วันที่ไม่ถูกต้อง: "${r.dateStr}"` });
          return;
        }
        const channels: Record<string, number> =
          r.channels && typeof r.channels === 'object'
            ? r.channels
            : { storefront: Number(r.totalSales ?? 0) };
        rawItems.push({
          dateStr: normalized,
          branchCodeOrName: String(r.branchCodeOrName || '').trim(),
          channels,
        });
      });
    } else if (typeof csvText === 'string') {
      const lines = csvText.split(/\r?\n/).filter((line) => line.trim().length > 0);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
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

        const parts = line.includes('\t') ? line.split('\t') : line.split(',');
        if (parts.length < 3) {
          parseErrors.push({ row: i + 1, reason: 'จำนวนคอลัมน์น้อยกว่า 3 (ต้องมี วันที่, สาขา, ยอดขาย)' });
          continue;
        }

        const dateStr = parseSalesImportDate(parts[0]);
        if (!dateStr) {
          parseErrors.push({ row: i + 1, reason: `วันที่ไม่ถูกต้อง: "${parts[0].trim()}"` });
          continue;
        }

        const branchCodeOrName = parts[1].trim();
        const salesVal = Number(parts[2].trim().replace(/,/g, ''));
        if (!branchCodeOrName || !Number.isFinite(salesVal) || salesVal < 0) {
          parseErrors.push({ row: i + 1, reason: `ข้อมูลสาขาหรือยอดขายไม่ถูกต้องในแถวที่ ${i + 1}` });
          continue;
        }

        rawItems.push({
          dateStr,
          branchCodeOrName,
          channels: { storefront: salesVal },
        });
      }
    }

    if (rawItems.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'ไม่พบข้อมูลที่ต้องการนำเข้า กรุณาตรวจสอบรูปแบบ CSV / Google Sheets',
          parseErrors,
        },
        { status: 400 }
      );
    }

    const branches = await prisma.branch.findMany({
      select: { id: true, code: true, slug: true, name: true, displayNameTh: true },
    });

    // Resolve branches and deduplicate by (branchId, dateStr) — last row in batch wins
    const dedupMap = new Map<
      string,
      { branch: (typeof branches)[number]; dateStr: string; channels: Record<string, number> }
    >();
    const results: Array<Record<string, unknown>> = [];
    let failCount = parseErrors.length;

    for (const err of parseErrors) {
      results.push({
        row: err.row,
        status: 'FAIL',
        reason: err.reason,
      });
    }

    for (const item of rawItems) {
      const q = item.branchCodeOrName.toLowerCase();
      const targetBranch = branches.find(
        (b) =>
          b.code.toLowerCase() === q ||
          (b.slug && b.slug.toLowerCase() === q) ||
          (b.displayNameTh && b.displayNameTh.toLowerCase() === q) ||
          b.name.toLowerCase().includes(q)
      );

      if (!targetBranch) {
        results.push({
          dateStr: item.dateStr,
          branchCodeOrName: item.branchCodeOrName,
          status: 'FAIL',
          reason: `ไม่พบสาขารหัส/ชื่อ "${item.branchCodeOrName}" ในระบบ`,
        });
        failCount++;
        continue;
      }

      dedupMap.set(`${targetBranch.id}:${item.dateStr}`, {
        branch: targetBranch,
        dateStr: item.dateStr,
        channels: item.channels,
      });
    }

    const uniqueItems = Array.from(dedupMap.values());
    let successCount = 0;

    // Process deduplicated items cleanly in sequential chunks of 5
    const CHUNK_SIZE = 5;
    for (let i = 0; i < uniqueItems.length; i += CHUNK_SIZE) {
      const chunk = uniqueItems.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        chunk.map(async (entry) => {
          try {
            const saved = await saveDailySales({
              branchId: entry.branch.id,
              dateStr: entry.dateStr,
              channels: entry.channels,
              recordedBy: auth.user.username,
              updatedByUserId: auth.user.id,
              source: 'CSV_IMPORT',
            });

            results.push({
              dateStr: entry.dateStr,
              branchName: entry.branch.displayNameTh || entry.branch.name,
              totalSales: saved.dailySales.totalSales,
              workingStaffCount: saved.workingStaffCount,
              bonusPerPerson: saved.bonusResult?.bonusPerPerson ?? 0,
              totalBonusPool: saved.bonusResult?.totalBonusPool ?? 0,
              bonusSkippedDueToLock: saved.bonusSkippedDueToLock,
              reason: saved.bonusSkippedDueToLock
                ? 'งวดเงินเดือนถูกล็อก (ข้ามการคำนวณโบนัส)'
                : saved.bonusResult?.reason ?? '',
              status: 'SUCCESS',
              payoutsCount: saved.payoutsCount,
            });
            successCount++;
          } catch (err) {
            const msg =
              err instanceof SalesValidationError || err instanceof PayrollLockedError
                ? err.message
                : 'บันทึกข้อมูลไม่สำเร็จ';
            results.push({
              dateStr: entry.dateStr,
              branchName: entry.branch.displayNameTh || entry.branch.name,
              status: 'FAIL',
              reason: msg,
            });
            failCount++;
          }
        })
      );
    }

    return NextResponse.json({
      success: true,
      message: `นำเข้าข้อมูลยอดขายเรียบร้อยแล้ว (สำเร็จ ${successCount} รายการ, ล้มเหลว ${failCount} รายการ)`,
      summary: {
        total: uniqueItems.length + failCount,
        successCount,
        failCount,
      },
      results,
    });
  } catch (error) {
    console.error('[POST /api/sales/import Error]', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการนำเข้าข้อมูลยอดขาย' },
      { status: 500 }
    );
  }
}
