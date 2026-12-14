import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/auth';
import { toMoneyNumber, toPercentDecimal } from '@/lib/money';
import {
  DEFAULT_BUDGET_PERCENTAGES,
  OPERATING_EXPENSE_CATEGORIES,
  OPERATING_EXPENSE_CATEGORY_CODES,
  OperatingExpenseCategoryCode,
} from '@/lib/pnl/constants';
import {
  calculateFinancials,
  getCurrentThaiDateStr,
  roundMoney,
  roundPercent,
} from '@/lib/pnl/calculations';
import {
  buildBudgetsByBranch,
  isValidMonthYear,
  loadPnlScope,
  mapPrismaTxToRecord,
  resolvePermittedBranch,
  writePnlAuditLog,
} from '@/lib/pnl/server';

const budgetUpdateSchema = z.object({
  branchId: z.string().min(1, 'กรุณาระบุสาขา'),
  monthYear: z
    .string()
    .regex(/^\d{4}-\d{2}$/, 'รูปแบบเดือนต้องเป็น YYYY-MM')
    .refine((v) => isValidMonthYear(v), 'เดือนไม่ถูกต้อง'),
  categoryBudgets: z
    .object({
      raw_material: z.number().min(0).max(100).optional(),
      salary: z.number().min(0).max(100).optional(),
      rent: z.number().min(0).max(100).optional(),
      marketing: z.number().min(0).max(100).optional(),
      packaging: z.number().min(0).max(100).optional(),
      gp: z.number().min(0).max(100).optional(),
      fixed_cost: z.number().min(0).max(100).optional(),
      others: z.number().min(0).max(100).optional(),
    })
    .strict(),
  notes: z.string().max(500).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN', 'PARTNER'] });
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    const rawBranch = url.searchParams.get('branch');
    const rawMonth = url.searchParams.get('month');

    const scopeRes = await loadPnlScope(auth.user, rawBranch);
    if (!scopeRes.ok) return scopeRes.response;
    const { scope } = scopeRes;

    const selectedMonth = isValidMonthYear(rawMonth)
      ? rawMonth
      : getCurrentThaiDateStr().slice(0, 7);

    const [budgetRows, txRows] = await Promise.all([
      prisma.pnlBudget.findMany({
        where: {
          branchId: { in: scope.scopedBranchIds },
          monthYear: selectedMonth,
        },
        select: {
          branchId: true,
          category: true,
          percentage: true,
          notes: true,
          updatedAt: true,
        },
      }),
      prisma.pnlTransaction.findMany({
        where: {
          branchId: { in: scope.scopedBranchIds },
          monthYear: selectedMonth,
        },
        select: {
          id: true,
          legacyId: true,
          branchId: true,
          dateStr: true,
          monthYear: true,
          type: true,
          source: true,
          dailySalesId: true,
          channelCode: true,
          category: true,
          subCategory: true,
          amount: true,
          description: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);

    const txs = txRows.map(mapPrismaTxToRecord);
    const fin = calculateFinancials(txs);

    const actualsByCategory: Record<OperatingExpenseCategoryCode, number> = {
      raw_material: 0,
      salary: 0,
      rent: 0,
      marketing: 0,
      packaging: 0,
      gp: 0,
      fixed_cost: 0,
      others: 0,
    };

    for (const tx of txs) {
      if (tx.type !== 'EXPENSE' || !tx.category) continue;
      if (tx.category in actualsByCategory) {
        const key = tx.category as OperatingExpenseCategoryCode;
        actualsByCategory[key] = roundMoney(actualsByCategory[key] + tx.amount);
      }
    }

    const budgetsByBranch = buildBudgetsByBranch(budgetRows);
    const activeBranchBudget =
      scope.selectedBranchId !== 'all'
        ? budgetsByBranch[scope.selectedBranchId] ?? {}
        : {};

    const effectiveBudgets: Record<OperatingExpenseCategoryCode, number> = {
      raw_material:
        activeBranchBudget.raw_material ?? DEFAULT_BUDGET_PERCENTAGES.raw_material,
      salary: activeBranchBudget.salary ?? DEFAULT_BUDGET_PERCENTAGES.salary,
      rent: activeBranchBudget.rent ?? DEFAULT_BUDGET_PERCENTAGES.rent,
      marketing:
        activeBranchBudget.marketing ?? DEFAULT_BUDGET_PERCENTAGES.marketing,
      packaging:
        activeBranchBudget.packaging ?? DEFAULT_BUDGET_PERCENTAGES.packaging,
      gp: activeBranchBudget.gp ?? DEFAULT_BUDGET_PERCENTAGES.gp,
      fixed_cost:
        activeBranchBudget.fixed_cost ?? DEFAULT_BUDGET_PERCENTAGES.fixed_cost,
      others: activeBranchBudget.others ?? DEFAULT_BUDGET_PERCENTAGES.others,
    };

    const totalBudgetPct = roundPercent(
      OPERATING_EXPENSE_CATEGORY_CODES.reduce(
        (sum, cat) => sum + effectiveBudgets[cat],
        0
      ),
      1
    );
    const expectedMinMarginPct = roundPercent(Math.max(0, 100 - totalBudgetPct), 1);

    const items = OPERATING_EXPENSE_CATEGORY_CODES.map((cat) => {
      const budgetPct = effectiveBudgets[cat];
      const actualVal = actualsByCategory[cat];
      const targetVal = roundMoney(fin.revenue * (budgetPct / 100));
      const variance = roundMoney(actualVal - targetVal);
      return {
        category: cat,
        categoryName: OPERATING_EXPENSE_CATEGORIES[cat],
        budgetPct,
        actualVal,
        targetVal,
        variance,
      };
    });

    return NextResponse.json({
      success: true,
      data: {
        monthYear: selectedMonth,
        selectedBranchId: scope.selectedBranchId,
        selectedBranch: scope.selectedBranch,
        canEdit: auth.user.role === 'ADMIN' && scope.selectedBranchId !== 'all',
        referenceRevenue: fin.revenue,
        originalProfit: fin.netProfit,
        totalBudgetPct,
        expectedMinMarginPct,
        categoryBudgets: effectiveBudgets,
        actualsByCategory,
        items,
      },
    });
  } catch (error) {
    console.error('[GET /api/pnl/budgets Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดข้อมูลงบประมาณได้' },
      { status: 500 }
    );
  }
}

export async function PUT(request: Request) {
  try {
    const auth = await requireAuth({ request, roles: ['ADMIN'] });
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null);
    const parsed = budgetUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: 'ข้อมูลเป้าหมายงบประมาณไม่ถูกต้อง (ไม่อนุญาตให้ตั้งงบ Capex หรือหมวดที่ยกเลิกแล้ว)',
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

    const { monthYear, categoryBudgets, notes } = parsed.data;
    const entries = Object.entries(categoryBudgets).filter(
      ([, v]) => v !== undefined
    ) as Array<[OperatingExpenseCategoryCode, number]>;

    if (entries.length === 0) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุอย่างน้อย 1 หมวดหมู่งบประมาณ' },
        { status: 400 }
      );
    }

    const beforeRows = await prisma.pnlBudget.findMany({
      where: { branchId: targetBranch.id, monthYear },
      select: { category: true, percentage: true },
    });
    const beforeSnapshot: Record<string, number> = {};
    for (const r of beforeRows) {
      beforeSnapshot[r.category] = toMoneyNumber(r.percentage);
    }

    await prisma.$transaction(
      entries.map(([category, pct]) =>
        prisma.pnlBudget.upsert({
          where: {
            branchId_monthYear_category: {
              branchId: targetBranch.id,
              monthYear,
              category,
            },
          },
          create: {
            branchId: targetBranch.id,
            monthYear,
            category,
            percentage: toPercentDecimal(pct),
            notes: notes ?? null,
            updatedByUserId: auth.user.id,
          },
          update: {
            percentage: toPercentDecimal(pct),
            notes: notes ?? undefined,
            updatedByUserId: auth.user.id,
          },
        })
      )
    );

    await writePnlAuditLog({
      actor: auth.user,
      action: 'PNL_BUDGET_UPDATED',
      entityType: 'PnlBudget',
      entityId: `${targetBranch.id}:${monthYear}`,
      branchId: targetBranch.id,
      dateStr: `${monthYear}-01`,
      beforeJson: beforeSnapshot,
      afterJson: categoryBudgets,
    });

    return NextResponse.json({
      success: true,
      message: `บันทึกเป้าหมายงบประมาณสาขา${targetBranch.name} เดือน ${monthYear} เรียบร้อยแล้ว`,
      data: {
        branchId: targetBranch.id,
        monthYear,
        categoryBudgets,
      },
    });
  } catch (error) {
    console.error('[PUT /api/pnl/budgets Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถบันทึกเป้าหมายงบประมาณได้' },
      { status: 500 }
    );
  }
}
