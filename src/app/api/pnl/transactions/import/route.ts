import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { toDecimal } from '@/lib/money';
import { parsePnlImportText } from '@/lib/pnl/csvParser';
import {
  getPermittedBranchSlugs,
  loadPnlScope,
  writePnlAuditLog,
} from '@/lib/pnl/server';

const importPayloadSchema = z.object({
  rawText: z.string().min(1, 'กรุณาวางข้อมูลหรืออัปโหลดไฟล์ CSV').max(2_000_000),
  dryRun: z.boolean().optional().default(true),
});

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null);
    const parsed = importPayloadSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'ข้อมูลนำเข้าไม่ถูกต้อง',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const scopeRes = await loadPnlScope(auth.user);
    if (!scopeRes.ok) return scopeRes.response;
    const { scope } = scopeRes;

    const allowedBranchSlugs = getPermittedBranchSlugs(scope);
    const result = parsePnlImportText(parsed.data.rawText, {
      allowedBranchSlugs,
      allowDailySalesChannels: false, // Daily sales must go through /sales
    });

    if (parsed.data.dryRun) {
      return NextResponse.json({
        success: true,
        data: {
          dryRun: true,
          format: result.format,
          totalDataRows: result.totalDataRows,
          validCount: result.validRows.length,
          errorCount: result.errors.length,
          previewRows: result.validRows.slice(0, 100).map((row) => ({
            ...row,
            branchName: scope.branchBySlug.get(row.branchSlug)?.name ?? row.branchSlug,
          })),
          errors: result.errors.slice(0, 100),
        },
      });
    }

    if (result.validRows.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'ไม่พบรายการที่ถูกต้องสำหรับนำเข้า กรุณาตรวจสอบข้อผิดพลาด',
          data: {
            format: result.format,
            validCount: 0,
            errorCount: result.errors.length,
            errors: result.errors.slice(0, 100),
          },
        },
        { status: 400 }
      );
    }

    // Resolve branchSlug -> branchId strictly from DB
    const recordsToCreate = result.validRows.map((row) => {
      const branch = scope.branchBySlug.get(row.branchSlug);
      if (!branch) {
        throw new Error(`Branch slug not found in database: ${row.branchSlug}`);
      }
      return {
        branchId: branch.id,
        dateStr: row.dateStr,
        monthYear: row.monthYear,
        type: row.type,
        source: 'CSV_IMPORT',
        dailySalesId: null,
        channelCode: row.channelCode,
        category: row.category,
        subCategory: row.subCategory,
        amount: toDecimal(row.amount),
        description: row.description,
        createdByUserId: auth.user.id,
        updatedByUserId: auth.user.id,
      };
    });

    const createdResult = await prisma.$transaction(async (tx) => {
      return tx.pnlTransaction.createMany({
        data: recordsToCreate,
      });
    });

    await writePnlAuditLog({
      actor: auth.user,
      action: 'PNL_CSV_IMPORTED',
      entityType: 'PnlTransaction',
      entityId: `import-${Date.now()}`,
      afterJson: {
        format: result.format,
        insertedCount: createdResult.count,
        skippedErrorCount: result.errors.length,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: `นำเข้าข้อมูลธุรกรรมเรียบร้อยแล้ว ${createdResult.count} รายการ`,
        data: {
          dryRun: false,
          format: result.format,
          insertedCount: createdResult.count,
          errorCount: result.errors.length,
          errors: result.errors.slice(0, 50),
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[POST /api/pnl/transactions/import Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถนำเข้าข้อมูล CSV ได้' },
      { status: 500 }
    );
  }
}
