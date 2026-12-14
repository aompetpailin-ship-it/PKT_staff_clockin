/**
 * Shared server-side helpers for /api/pnl/* routes.
 * Handles RBAC branch scoping, Prisma Decimal -> JS number DTO mapping,
 * budget map assembly, and AuditLog recording.
 */

import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { SessionUser } from '@/lib/auth';
import { toMoneyNumber } from '@/lib/money';
import {
  BRANCH_CODE_TO_SLUG,
  BranchSlug,
  EXPENSE_CATEGORIES,
  EXPENSE_SYNONYMS,
  ExpenseCategoryCode,
  OPERATING_EXPENSE_CATEGORIES,
  OperatingExpenseCategoryCode,
  SALE_CHANNELS,
  isOperatingExpenseCategory,
  normalizeBranchSlug,
  normalizeExpenseCategory,
  normalizeSaleChannel,
} from './constants';
import {
  BranchMeta,
  BranchShareholderInfo,
  BudgetMap,
  PnlTxRecord,
} from './calculations';

export interface PnlScopeContext {
  selectedBranchId: string; // 'all' or specific branch UUID
  selectedBranch: BranchMeta | null;
  permittedBranches: BranchMeta[];
  permittedBranchIds: string[];
  scopedBranchIds: string[];
  shareholders: BranchShareholderInfo[];
  branchById: Map<string, BranchMeta>;
  branchBySlug: Map<string, BranchMeta>;
}

export type LoadPnlScopeResult =
  | { ok: true; scope: PnlScopeContext }
  | { ok: false; response: NextResponse };

export function isValidMonthYear(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}$/.test(value)) return false;
  const month = Number(value.slice(5, 7));
  return month >= 1 && month <= 12;
}

export function isValidDateStr(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * Loads the authenticated user's permitted branches and shareholders from PostgreSQL
 * and strictly validates an optional `?branch=` parameter (UUID, slug, or code).
 * Returns 403 Forbidden if a Partner requests a branch outside their permittedBranchIds.
 */
export async function loadPnlScope(
  session: SessionUser,
  rawBranchParam?: string | null
): Promise<LoadPnlScopeResult> {
  if (session.permittedBranchIds.length === 0) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'บัญชีนี้ยังไม่ได้รับสิทธิ์เข้าถึงสาขาใดๆ' },
        { status: 403 }
      ),
    };
  }

  const [dbBranches, dbShareholders] = await Promise.all([
    prisma.branch.findMany({
      where: { id: { in: session.permittedBranchIds } },
      select: {
        id: true,
        code: true,
        slug: true,
        name: true,
        displayNameTh: true,
        status: true,
      },
      orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }],
    }),
    prisma.branchShareholder.findMany({
      where: { branchId: { in: session.permittedBranchIds } },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            displayName: true,
          },
        },
      },
    }),
  ]);

  const permittedBranches: BranchMeta[] = dbBranches.map((b) => {
    const resolvedSlug: string =
      b.slug ||
      BRANCH_CODE_TO_SLUG[b.code.toUpperCase()] ||
      b.code.toLowerCase();
    return {
      id: b.id,
      code: b.code,
      slug: resolvedSlug,
      name: b.displayNameTh || b.name,
      status: b.status,
    };
  });

  const branchById = new Map<string, BranchMeta>();
  const branchBySlug = new Map<string, BranchMeta>();
  for (const b of permittedBranches) {
    branchById.set(b.id, b);
    branchBySlug.set(b.slug.toLowerCase(), b);
  }

  const permittedBranchIds = permittedBranches.map((b) => b.id);

  // Resolve ?branch= parameter strictly against permitted branches
  const param = (rawBranchParam ?? '').trim();
  let selectedBranchId: string;
  let selectedBranch: BranchMeta | null = null;

  if (!param || param.toLowerCase() === 'all') {
    if (permittedBranches.length > 1) {
      selectedBranchId = 'all';
    } else {
      selectedBranch = permittedBranches[0];
      selectedBranchId = selectedBranch.id;
    }
  } else {
    const normalizedSlug = normalizeBranchSlug(param);
    const matched =
      branchById.get(param) ||
      (normalizedSlug ? branchBySlug.get(normalizedSlug) : undefined) ||
      permittedBranches.find(
        (b) =>
          b.slug.toLowerCase() === param.toLowerCase() ||
          b.code.toLowerCase() === param.toLowerCase()
      );

    if (!matched) {
      return {
        ok: false,
        response: NextResponse.json(
          {
            success: false,
            error: 'ไม่มีสิทธิ์เข้าถึงข้อมูลสาขานี้หรือไม่พบสาขา (Branch Forbidden)',
          },
          { status: 403 }
        ),
      };
    }

    selectedBranch = matched;
    selectedBranchId = matched.id;
  }

  const scopedBranchIds =
    selectedBranchId === 'all' ? permittedBranchIds : [selectedBranchId];

  const shareholders: BranchShareholderInfo[] = dbShareholders.map((s) => ({
    branchId: s.branchId,
    userId: s.userId,
    username: s.user.username,
    displayName: s.user.displayName,
    sharePercent: toMoneyNumber(s.sharePercent),
  }));

  return {
    ok: true,
    scope: {
      selectedBranchId,
      selectedBranch,
      permittedBranches,
      permittedBranchIds,
      scopedBranchIds,
      shareholders,
      branchById,
      branchBySlug,
    },
  };
}

/**
 * Resolves a branch identifier (UUID, slug, or code) against permitted branches.
 */
export function resolvePermittedBranch(
  scope: PnlScopeContext,
  branchInput: string
): BranchMeta | null {
  const trimmed = (branchInput || '').trim();
  if (!trimmed) return null;
  const slug = normalizeBranchSlug(trimmed);
  return (
    scope.branchById.get(trimmed) ||
    (slug ? scope.branchBySlug.get(slug) : undefined) ||
    scope.permittedBranches.find(
      (b) =>
        b.code.toLowerCase() === trimmed.toLowerCase() ||
        b.slug.toLowerCase() === trimmed.toLowerCase()
    ) ||
    null
  );
}

export interface PnlTransactionDto {
  id: string;
  legacyId: string | null;
  branchId: string;
  branchCode: string;
  branchSlug: string;
  branchName: string;
  dateStr: string;
  monthYear: string;
  type: 'INCOME' | 'EXPENSE';
  source: string;
  dailySalesId: string | null;
  channelCode: string | null;
  category: string | null;
  subCategory: string | null;
  categoryOrChannelLabel: string;
  amount: number;
  description: string;
  createdAt: string;
  updatedAt: string;
}

export interface PrismaPnlTxLike {
  id: string;
  legacyId: string | null;
  branchId: string;
  dateStr: string;
  monthYear: string;
  type: string;
  source: string;
  dailySalesId: string | null;
  channelCode: string | null;
  category: string | null;
  subCategory: string | null;
  amount: Prisma.Decimal | number | string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export function mapPrismaTxToRecord(tx: PrismaPnlTxLike): PnlTxRecord {
  return {
    id: tx.id,
    branchId: tx.branchId,
    dateStr: tx.dateStr,
    monthYear: tx.monthYear,
    type: tx.type === 'INCOME' ? 'INCOME' : 'EXPENSE',
    source: tx.source,
    channelCode: tx.channelCode,
    category: tx.category,
    subCategory: tx.subCategory,
    amount: toMoneyNumber(tx.amount),
    description: tx.description,
  };
}

export function mapPrismaTxToDto(
  tx: PrismaPnlTxLike,
  branchById: Map<string, BranchMeta>
): PnlTransactionDto {
  const branch = branchById.get(tx.branchId);
  const isIncome = tx.type === 'INCOME';
  const normCh = tx.channelCode ? normalizeSaleChannel(tx.channelCode) : null;
  const normCat = tx.category ? normalizeExpenseCategory(tx.category) : null;
  const label = isIncome
    ? normCh
      ? SALE_CHANNELS[normCh]
      : tx.channelCode || 'หน้าร้าน'
    : normCat
      ? EXPENSE_CATEGORIES[normCat]
      : tx.category || 'etc.';

  return {
    id: tx.id,
    legacyId: tx.legacyId,
    branchId: tx.branchId,
    branchCode: branch?.code ?? '',
    branchSlug: branch?.slug ?? '',
    branchName: branch?.name ?? tx.branchId,
    dateStr: tx.dateStr,
    monthYear: tx.monthYear,
    type: isIncome ? 'INCOME' : 'EXPENSE',
    source: tx.source,
    dailySalesId: tx.dailySalesId,
    channelCode: tx.channelCode,
    category: tx.category,
    subCategory: tx.subCategory,
    categoryOrChannelLabel: label,
    amount: toMoneyNumber(tx.amount),
    description: tx.description ?? '',
    createdAt: tx.createdAt.toISOString(),
    updatedAt: tx.updatedAt.toISOString(),
  };
}

export function buildBudgetsByBranch(
  rows: Array<{ branchId: string; category: string; percentage: Prisma.Decimal | number | string }>
): Record<string, BudgetMap> {
  const result: Record<string, BudgetMap> = {};
  for (const row of rows) {
    if (!isOperatingExpenseCategory(row.category)) continue;
    if (!result[row.branchId]) {
      result[row.branchId] = {};
    }
    result[row.branchId][row.category as OperatingExpenseCategoryCode] =
      toMoneyNumber(row.percentage);
  }
  return result;
}

export function buildBudgetsByBranchMonth(
  rows: Array<{
    branchId: string;
    monthYear: string;
    category: string;
    percentage: Prisma.Decimal | number | string;
  }>
): Record<string, BudgetMap> {
  const result: Record<string, BudgetMap> = {};
  for (const row of rows) {
    if (!isOperatingExpenseCategory(row.category)) continue;
    const key = `${row.branchId}_${row.monthYear}`;
    if (!result[key]) {
      result[key] = {};
    }
    result[key][row.category as OperatingExpenseCategoryCode] =
      toMoneyNumber(row.percentage);
  }
  return result;
}

export function getPermittedBranchSlugs(scope: PnlScopeContext): BranchSlug[] {
  const validSlugs: BranchSlug[] = [];
  for (const b of scope.permittedBranches) {
    const slug = normalizeBranchSlug(b.slug);
    if (slug) validSlugs.push(slug);
  }
  return validSlugs;
}

export async function writePnlAuditLog(params: {
  actor: SessionUser;
  action: string;
  entityType: string;
  entityId: string;
  branchId?: string | null;
  dateStr?: string | null;
  beforeJson?: Prisma.InputJsonValue | null;
  afterJson?: Prisma.InputJsonValue | null;
}): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorUserId: params.actor.id,
        actorName: params.actor.displayName || params.actor.username,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        branchId: params.branchId ?? null,
        dateStr: params.dateStr ?? null,
        beforeJson: params.beforeJson ?? Prisma.JsonNull,
        afterJson: params.afterJson ?? Prisma.JsonNull,
      },
    });
  } catch (err) {
    // Non-blocking audit log write failure should be logged server-side
    console.error('[PnlAuditLog Error]', err);
  }
}

export function getOperatingCategoriesMeta() {
  return OPERATING_EXPENSE_CATEGORIES;
}

function buildSearchWhere(
  q: string,
  permittedBranches: Array<{ id: string; name: string; slug: string; code: string }>
): Prisma.PnlTransactionWhereInput | null {
  const query = q.trim().toLowerCase();
  if (!query) return null;

  const matchedCategories: string[] = [];
  for (const [catKey, synonyms] of Object.entries(EXPENSE_SYNONYMS)) {
    const label = (EXPENSE_CATEGORIES[catKey as ExpenseCategoryCode] || '').toLowerCase();
    if (
      catKey.includes(query) ||
      label.includes(query) ||
      synonyms.some((syn) => syn.includes(query) || query.includes(syn))
    ) {
      matchedCategories.push(catKey);
    }
  }

  const matchedChannels: string[] = [];
  for (const [chKey, label] of Object.entries(SALE_CHANNELS)) {
    if (chKey.includes(query) || label.toLowerCase().includes(query)) {
      matchedChannels.push(chKey);
    }
  }

  const matchedBranchIds = permittedBranches
    .filter(
      (b) =>
        b.name.toLowerCase().includes(query) ||
        b.slug.toLowerCase().includes(query) ||
        b.code.toLowerCase().includes(query)
    )
    .map((b) => b.id);

  const orConditions: Prisma.PnlTransactionWhereInput[] = [
    { description: { contains: query, mode: 'insensitive' } },
    { legacyId: { contains: query, mode: 'insensitive' } },
    { id: { contains: query, mode: 'insensitive' } },
  ];

  if (matchedCategories.length > 0) {
    orConditions.push({ category: { in: matchedCategories } });
  }
  if (matchedChannels.length > 0) {
    orConditions.push({ channelCode: { in: matchedChannels } });
  }
  if (matchedBranchIds.length > 0) {
    orConditions.push({ branchId: { in: matchedBranchIds } });
  }

  return { OR: orConditions };
}

export function buildTransactionsWhere(params: {
  scopedBranchIds: string[];
  permittedBranches: Array<{ id: string; name: string; slug: string; code: string }>;
  monthYear?: string | null;
  type?: string | null;
  category?: string | null;
  channel?: string | null;
  source?: string | null;
  q?: string | null;
}): Prisma.PnlTransactionWhereInput {
  const andConditions: Prisma.PnlTransactionWhereInput[] = [
    { branchId: { in: params.scopedBranchIds } },
  ];

  if (params.monthYear && isValidMonthYear(params.monthYear)) {
    andConditions.push({ monthYear: params.monthYear });
  }

  const normType = (params.type || '').toUpperCase();
  if (normType === 'INCOME' || normType === 'EXPENSE') {
    andConditions.push({ type: normType });
  }

  if (params.category && params.category !== 'all') {
    if (params.category.startsWith('income_')) {
      andConditions.push({
        type: 'INCOME',
        channelCode: params.category.replace('income_', ''),
      });
    } else if (params.category.startsWith('expense_')) {
      andConditions.push({
        type: 'EXPENSE',
        category: params.category.replace('expense_', ''),
      });
    } else {
      andConditions.push({ category: params.category });
    }
  }

  if (params.channel && params.channel !== 'all') {
    andConditions.push({ channelCode: params.channel });
  }

  if (params.source && params.source !== 'all') {
    andConditions.push({ source: params.source.toUpperCase() });
  }

  if (params.q) {
    const searchWhere = buildSearchWhere(params.q, params.permittedBranches);
    if (searchWhere) andConditions.push(searchWhere);
  }

  return { AND: andConditions };
}
