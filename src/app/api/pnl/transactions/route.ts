import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { toDecimal, toMoneyNumber } from '@/lib/money';
import {
  ALL_EXPENSE_CATEGORY_CODES,
  CAPEX_SUBCATEGORIES,
  CapexSubCategoryCode,
  EXPENSE_CATEGORIES,
  ExpenseCategoryCode,
  SALE_CHANNELS,
  SaleChannelCode,
  classifyCapexSubCategory,
  isDailySalesChannel,
} from '@/lib/pnl/constants';
import {
  buildTransactionsWhere,
  isValidDateStr,
  loadPnlScope,
  mapPrismaTxToDto,
  resolvePermittedBranch,
  writePnlAuditLog,
} from '@/lib/pnl/server';

const createTxSchema = z.object({
  branchId: z.string().min(1, 'กรุณาระบุสาขา'),
  dateStr: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'รูปแบบวันที่ต้องเป็น YYYY-MM-DD')
    .refine((v) => isValidDateStr(v), 'วันที่ไม่ถูกต้อง'),
  type: z.enum(['INCOME', 'EXPENSE']),
  channelCode: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  subCategory: z
    .enum(['deposit', 'kitchen', 'structure', 'other'])
    .optional()
    .nullable(),
  amount: z.number().positive('จำนวนเงินต้องมากกว่า 0').max(100_000_000),
  description: z.string().max(500).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN', 'PARTNER'] });
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const rawBranch = url.searchParams.get('branch');
    const monthYear = url.searchParams.get('month');
    const type = url.searchParams.get('type');
    const category = url.searchParams.get('category');
    const channel = url.searchParams.get('channel');
    const source = url.searchParams.get('source');
    const q = url.searchParams.get('q');

    const rawPage = parseInt(url.searchParams.get('page') || '1', 10);
    const rawLimit = parseInt(url.searchParams.get('limit') || '20', 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(100, Math.max(1, rawLimit))
      : 20;

    const scopeRes = await loadPnlScope(auth.user, rawBranch);
    if (!scopeRes.ok) return scopeRes.response;
    const { scope } = scopeRes;

    const where = buildTransactionsWhere({
      scopedBranchIds: scope.scopedBranchIds,
      permittedBranches: scope.permittedBranches,
      monthYear,
      type,
      category,
      channel,
      source,
      q,
    });

    const [totalItems, rows, groupedTotals] = await Promise.all([
      prisma.pnlTransaction.count({ where }),
      prisma.pnlTransaction.findMany({
        where,
        orderBy: [{ dateStr: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.pnlTransaction.groupBy({
        by: ['type', 'category'],
        where,
        _sum: { amount: true },
      }),
    ]);

    let totalIncome = 0;
    let totalOperatingExpense = 0;
    let totalCapex = 0;
    for (const g of groupedTotals) {
      const amt = toMoneyNumber(g._sum.amount);
      if (g.type === 'INCOME') totalIncome += amt;
      else if (g.category === 'capex') totalCapex += amt;
      else totalOperatingExpense += amt;
    }

    const totalPages = Math.max(1, Math.ceil(totalItems / limit));

    return NextResponse.json({
      success: true,
      data: {
        items: rows.map((r) => mapPrismaTxToDto(r, scope.branchById)),
        pagination: {
          page,
          limit,
          totalItems,
          totalPages,
        },
        summary: {
          totalIncome: Math.round(totalIncome * 100) / 100,
          totalOperatingExpense: Math.round(totalOperatingExpense * 100) / 100,
          totalCapex: Math.round(totalCapex * 100) / 100,
        },
        canEdit: auth.user.role === 'ADMIN',
      },
    });
  } catch (error) {
    console.error('[GET /api/pnl/transactions Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดรายการธุรกรรมได้' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null);
    const parsed = createTxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'ข้อมูลรายการธุรกรรมไม่ถูกต้อง',
          details: parsed.error.flatten(),
        },
        { status: 400 }
      );
    }

    const scopeRes = await loadPnlScope(auth.user, parsed.data.branchId);
    if (!scopeRes.ok) return scopeRes.response;

    const targetBranch = resolvePermittedBranch(
      scopeRes.scope,
      parsed.data.branchId
    );
    if (!targetBranch) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบสาขาที่ระบุ' },
        { status: 404 }
      );
    }

    const { dateStr, type, amount } = parsed.data;
    const monthYear = dateStr.slice(0, 7);
    const cleanDesc = (parsed.data.description || '').trim();

    if (type === 'INCOME') {
      const ch = (parsed.data.channelCode || '').trim().toLowerCase();
      if (isDailySalesChannel(ch)) {
        return NextResponse.json(
          {
            success: false,
            code: 'USE_DAILY_SALES_FORM',
            error:
              'กรุณาบันทึกรายรับประจำวัน (หน้าร้าน/LINE MAN/Grab/Shopee/Dotdash) ผ่านหน้าลงยอดขาย (/sales) เพื่อป้องกันข้อมูลซ้ำซ้อนและคำนวณโบนัสอัตโนมัติ',
            redirectUrl: `/sales?branch=${encodeURIComponent(targetBranch.slug)}&date=${encodeURIComponent(dateStr)}`,
          },
          { status: 400 }
        );
      }

      if (ch !== 'oil_sales') {
        return NextResponse.json(
          {
            success: false,
            error:
              'รายรับที่บันทึกตรงในหน้า P&L รองรับเฉพาะหมวด "ขายน้ำมัน" (oil_sales) เท่านั้น',
          },
          { status: 400 }
        );
      }

      const created = await prisma.pnlTransaction.create({
        data: {
          branchId: targetBranch.id,
          dateStr,
          monthYear,
          type: 'INCOME',
          source: 'MANUAL',
          channelCode: 'oil_sales' as SaleChannelCode,
          category: null,
          subCategory: null,
          amount: toDecimal(amount),
          description: cleanDesc || `ยอดขาย (${SALE_CHANNELS.oil_sales})`,
          createdByUserId: auth.user.id,
          updatedByUserId: auth.user.id,
        },
      });

      await writePnlAuditLog({
        actor: auth.user,
        action: 'PNL_TX_CREATED',
        entityType: 'PnlTransaction',
        entityId: created.id,
        branchId: targetBranch.id,
        dateStr,
        afterJson: {
          type: 'INCOME',
          channelCode: 'oil_sales',
          amount,
          description: created.description,
        },
      });

      return NextResponse.json(
        {
          success: true,
          data: mapPrismaTxToDto(created, scopeRes.scope.branchById),
        },
        { status: 201 }
      );
    }

    // EXPENSE
    const cat = (parsed.data.category || '').trim().toLowerCase() as ExpenseCategoryCode;
    if (!ALL_EXPENSE_CATEGORY_CODES.includes(cat)) {
      return NextResponse.json(
        {
          success: false,
          error: `หมวดหมู่รายจ่ายไม่ถูกต้อง (รองรับ: ${ALL_EXPENSE_CATEGORY_CODES.join(', ')})`,
        },
        { status: 400 }
      );
    }

    const description = cleanDesc || `ค่าใช้จ่าย (${EXPENSE_CATEGORIES[cat]})`;
    const subCategory: CapexSubCategoryCode | null =
      cat === 'capex'
        ? parsed.data.subCategory && parsed.data.subCategory in CAPEX_SUBCATEGORIES
          ? parsed.data.subCategory
          : classifyCapexSubCategory(description)
        : null;

    const created = await prisma.pnlTransaction.create({
      data: {
        branchId: targetBranch.id,
        dateStr,
        monthYear,
        type: 'EXPENSE',
        source: 'MANUAL',
        channelCode: null,
        category: cat,
        subCategory,
        amount: toDecimal(amount),
        description,
        createdByUserId: auth.user.id,
        updatedByUserId: auth.user.id,
      },
    });

    await writePnlAuditLog({
      actor: auth.user,
      action: 'PNL_TX_CREATED',
      entityType: 'PnlTransaction',
      entityId: created.id,
      branchId: targetBranch.id,
      dateStr,
      afterJson: {
        type: 'EXPENSE',
        category: cat,
        subCategory,
        amount,
        description: created.description,
      },
    });

    return NextResponse.json(
      {
        success: true,
        data: mapPrismaTxToDto(created, scopeRes.scope.branchById),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[POST /api/pnl/transactions Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกรายการธุรกรรมได้' },
      { status: 500 }
    );
  }
}
