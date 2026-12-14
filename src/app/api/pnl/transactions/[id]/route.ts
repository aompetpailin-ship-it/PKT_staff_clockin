import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { toDecimal, toMoneyNumber } from '@/lib/money';
import {
  ALL_EXPENSE_CATEGORY_CODES,
  CapexSubCategoryCode,
  ExpenseCategoryCode,
  classifyCapexSubCategory,
  isDailySalesChannel,
} from '@/lib/pnl/constants';
import {
  isValidDateStr,
  loadPnlScope,
  mapPrismaTxToDto,
  resolvePermittedBranch,
  writePnlAuditLog,
} from '@/lib/pnl/server';

const patchTxSchema = z.object({
  branchId: z.string().min(1).optional(),
  dateStr: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'รูปแบบวันที่ต้องเป็น YYYY-MM-DD')
    .refine((v) => isValidDateStr(v), 'วันที่ไม่ถูกต้อง')
    .optional(),
  category: z.string().optional().nullable(),
  channelCode: z.string().optional().nullable(),
  subCategory: z
    .enum(['deposit', 'kitchen', 'structure', 'other'])
    .optional()
    .nullable(),
  amount: z.number().positive('จำนวนเงินต้องมากกว่า 0').max(100_000_000).optional(),
  description: z.string().max(500).optional().nullable(),
});

function buildDailySalesConflictResponse(branchSlugOrId: string, dateStr: string) {
  return NextResponse.json(
    {
      success: false,
      code: 'MANAGED_BY_DAILY_SALES',
      error:
        'รายการนี้เชื่อมโยงจากระบบลงยอดขายรายวัน ไม่สามารถแก้ไขหรือลบโดยตรงในหน้า P&L กรุณาแก้ไขที่หน้าลงยอดขาย',
      redirectUrl: `/sales?branch=${encodeURIComponent(branchSlugOrId)}&date=${encodeURIComponent(dateStr)}`,
    },
    { status: 409 }
  );
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const existing = await prisma.pnlTransaction.findUnique({
      where: { id },
      include: {
        branch: { select: { id: true, slug: true, code: true } },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการธุรกรรมที่ต้องการแก้ไข' },
        { status: 404 }
      );
    }

    if (existing.source === 'DAILY_SALES') {
      return buildDailySalesConflictResponse(
        existing.branch.slug || existing.branchId,
        existing.dateStr
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = patchTxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'ข้อมูลแก้ไขธุรกรรมไม่ถูกต้อง',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const scopeRes = await loadPnlScope(auth.user);
    if (!scopeRes.ok) return scopeRes.response;

    let nextBranchId = existing.branchId;
    if (parsed.data.branchId) {
      const resolved = resolvePermittedBranch(scopeRes.scope, parsed.data.branchId);
      if (!resolved) {
        return NextResponse.json(
          { success: false, error: 'ไม่พบสาขาที่ระบุ' },
          { status: 404 }
        );
      }
      nextBranchId = resolved.id;
    }

    const nextDateStr = parsed.data.dateStr ?? existing.dateStr;
    const nextMonthYear = nextDateStr.slice(0, 7);
    const nextDescription =
      parsed.data.description !== undefined
        ? (parsed.data.description || '').trim()
        : existing.description || '';

    let nextChannelCode = existing.channelCode;
    let nextCategory = existing.category;
    let nextSubCategory = existing.subCategory;

    if (existing.type === 'INCOME') {
      if (parsed.data.channelCode !== undefined) {
        const ch = (parsed.data.channelCode || '').trim().toLowerCase();
        if (isDailySalesChannel(ch)) {
          return NextResponse.json(
            {
              success: false,
              error: 'ไม่สามารถเปลี่ยนรายรับตรงเป็นช่องทางยอดขายรายวันได้ กรุณาใช้หน้าลงยอดขาย (/sales)',
            },
            { status: 400 }
          );
        }
        if (ch !== 'oil_sales') {
          return NextResponse.json(
            { success: false, error: 'ช่องทางรายรับพิเศษรองรับเฉพาะ oil_sales เท่านั้น' },
            { status: 400 }
          );
        }
        nextChannelCode = ch;
      }
    } else {
      if (parsed.data.category !== undefined) {
        const cat = (parsed.data.category || '').trim().toLowerCase() as ExpenseCategoryCode;
        if (!ALL_EXPENSE_CATEGORY_CODES.includes(cat)) {
          return NextResponse.json(
            { success: false, error: 'หมวดหมู่รายจ่ายไม่ถูกต้อง' },
            { status: 400 }
          );
        }
        nextCategory = cat;
      }

      if (nextCategory === 'capex') {
        nextSubCategory =
          (parsed.data.subCategory as CapexSubCategoryCode | null | undefined) ??
          existing.subCategory ??
          classifyCapexSubCategory(nextDescription);
      } else {
        nextSubCategory = null;
      }
    }

    const updated = await prisma.pnlTransaction.update({
      where: { id },
      data: {
        branchId: nextBranchId,
        dateStr: nextDateStr,
        monthYear: nextMonthYear,
        channelCode: nextChannelCode,
        category: nextCategory,
        subCategory: nextSubCategory,
        amount:
          parsed.data.amount !== undefined
            ? toDecimal(parsed.data.amount)
            : undefined,
        description: nextDescription,
        updatedByUserId: auth.user.id,
      },
    });

    await writePnlAuditLog({
      actor: auth.user,
      action: 'PNL_TX_UPDATED',
      entityType: 'PnlTransaction',
      entityId: id,
      branchId: nextBranchId,
      dateStr: nextDateStr,
      beforeJson: {
        branchId: existing.branchId,
        dateStr: existing.dateStr,
        category: existing.category,
        channelCode: existing.channelCode,
        subCategory: existing.subCategory,
        amount: toMoneyNumber(existing.amount),
        description: existing.description,
      },
      afterJson: {
        branchId: updated.branchId,
        dateStr: updated.dateStr,
        category: updated.category,
        channelCode: updated.channelCode,
        subCategory: updated.subCategory,
        amount: toMoneyNumber(updated.amount),
        description: updated.description,
      },
    });

    return NextResponse.json({
      success: true,
      data: mapPrismaTxToDto(updated, scopeRes.scope.branchById),
    });
  } catch (error) {
    console.error('[PATCH /api/pnl/transactions/[id] Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถแก้ไขรายการธุรกรรมได้' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const existing = await prisma.pnlTransaction.findUnique({
      where: { id },
      include: {
        branch: { select: { id: true, slug: true } },
      },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการธุรกรรมที่ต้องการลบ' },
        { status: 404 }
      );
    }

    if (existing.source === 'DAILY_SALES') {
      return buildDailySalesConflictResponse(
        existing.branch.slug || existing.branchId,
        existing.dateStr
      );
    }

    await prisma.pnlTransaction.delete({ where: { id } });

    await writePnlAuditLog({
      actor: auth.user,
      action: 'PNL_TX_DELETED',
      entityType: 'PnlTransaction',
      entityId: id,
      branchId: existing.branchId,
      dateStr: existing.dateStr,
      beforeJson: {
        id: existing.id,
        legacyId: existing.legacyId,
        branchId: existing.branchId,
        dateStr: existing.dateStr,
        type: existing.type,
        source: existing.source,
        channelCode: existing.channelCode,
        category: existing.category,
        subCategory: existing.subCategory,
        amount: toMoneyNumber(existing.amount),
        description: existing.description,
      },
    });

    return NextResponse.json({
      success: true,
      message: 'ลบรายการธุรกรรมเรียบร้อยแล้ว',
    });
  } catch (error) {
    console.error('[DELETE /api/pnl/transactions/[id] Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถลบรายการธุรกรรมได้' },
      { status: 500 }
    );
  }
}
