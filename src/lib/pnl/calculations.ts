/**
 * Pure, Decimal-safe P&L Financial Engine.
 * Zero DOM / Prisma dependencies so it can be shared identically across
 * Next.js API routes, Server Components, Client Components, and Vitest tests.
 *
 * Fixes all P&L math bugs identified in the audit:
 * - Excludes Capex from operating P&L AND Executive Intelligence by default.
 * - Exact 0% shareholder equity handling (never falls back to 100%).
 * - Proportional Capex contribution per shareholder (not hardcoded / 5).
 * - Actual ICT calendar/elapsed days divisor (not hardcoded / 30).
 * - Revenue-weighted multi-branch budget % everywhere (Dashboard + PDF + Intelligence).
 * - Margin MoM delta expressed in percentage points (pp).
 * - Break-Even uses each branch's actual active operating months & valid fixed-cost fallback.
 * - Scorecard Budget Discipline (25 pts) evaluates real over-budget variance vs PnlBudget.
 */

import {
  ALL_SALE_CHANNEL_CODES,
  CAPEX_SUBCATEGORIES,
  CapexSubCategoryCode,
  ChannelWaterfallRate,
  DEFAULT_BUDGET_PERCENTAGES,
  DEFAULT_CHANNEL_WATERFALL_RATES,
  EXPENSE_CATEGORIES,
  ExpenseCategoryCode,
  FIXED_COST_CATEGORIES,
  OPERATING_EXPENSE_CATEGORIES,
  OPERATING_EXPENSE_CATEGORY_CODES,
  OperatingExpenseCategoryCode,
  SALE_CHANNELS,
  SaleChannelCode,
  TARGET_NET_MARGIN_PCT,
  classifyCapexSubCategory,
  normalizeExpenseCategory,
  normalizeSaleChannel,
} from './constants';

// ============================================================================
// Money & Date Utilities (Bangkok ICT, Decimal-safe 2dp rounding)
// ============================================================================

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundPercent(value: number, decimals = 1): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Returns current date string 'YYYY-MM-DD' in Asia/Bangkok (UTC+7). */
export function getCurrentThaiDateStr(now: Date = new Date()): string {
  const bkkMs = now.getTime() + 7 * 60 * 60 * 1000;
  const d = new Date(bkkMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDaysInMonth(monthYear: string): number {
  const [yStr, mStr] = monthYear.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return 30;
  }
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Returns elapsed days if `monthYear` is the current ICT month,
 * or full calendar days for past/future months.
 */
export function getElapsedDaysInMonth(
  monthYear: string,
  nowThaiDateStr: string = getCurrentThaiDateStr()
): number {
  const totalDays = getDaysInMonth(monthYear);
  if (nowThaiDateStr.startsWith(`${monthYear}-`)) {
    const dayNum = Number(nowThaiDateStr.slice(8, 10));
    if (Number.isInteger(dayNum) && dayNum >= 1) {
      return Math.min(totalDays, dayNum);
    }
  }
  return totalDays;
}

export function getPreviousMonth(monthYear: string): string {
  const [year, month] = monthYear.split('-').map(Number);
  if (month === 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

export function getPreviousYearMonth(monthYear: string): string {
  const [year, month] = monthYear.split('-');
  return `${Number(year) - 1}-${month}`;
}

export function getTrailingMonths(endMonthYear: string, count: number): string[] {
  const months: string[] = [];
  let cursor = endMonthYear;
  for (let i = 0; i < count; i++) {
    months.unshift(cursor);
    cursor = getPreviousMonth(cursor);
  }
  return months;
}

const THAI_SHORT_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
] as const;

export function formatThaiMonthShort(monthYear: string): string {
  const parts = monthYear.split('-');
  if (parts.length !== 2) return monthYear;
  const year = parseInt(parts[0], 10);
  const monthIdx = parseInt(parts[1], 10) - 1;
  if (isNaN(year) || monthIdx < 0 || monthIdx > 11) return monthYear;
  const beShort = (year + 543) % 100;
  return `${THAI_SHORT_MONTHS[monthIdx]} ${String(beShort).padStart(2, '0')}`;
}

// ============================================================================
// Domain Data Transfer Types
// ============================================================================

export interface PnlTxRecord {
  id?: string;
  branchId: string;
  dateStr: string;
  monthYear?: string;
  type: 'INCOME' | 'EXPENSE' | 'income' | 'expense';
  source?: string;
  channelCode?: string | null;
  category?: string | null;
  subCategory?: string | null;
  amount: number;
  description?: string | null;
}

export interface BranchShareholderInfo {
  branchId: string;
  userId: string;
  username: string;
  displayName: string;
  sharePercent: number;
}

export interface BranchMeta {
  id: string;
  code: string;
  slug: string;
  name: string;
  status: string;
}

export type BudgetMap = Partial<Record<OperatingExpenseCategoryCode, number>>;

// ============================================================================
// 1. Core Financial Summary
// ============================================================================

export interface FinancialSummary {
  revenue: number;
  operatingExpense: number;
  capexTotal: number;
  totalExpenseWithCapex: number;
  netProfit: number;
  netProfitWithCapex: number;
  netMargin: number;
  expenseRatio: number;
  incomeCount: number;
  expenseCount: number;
  capexCount: number;
}

function getNormalizedType(tx: PnlTxRecord): 'INCOME' | 'EXPENSE' {
  return tx.type === 'INCOME' || tx.type === 'income' ? 'INCOME' : 'EXPENSE';
}

function getTxMonthYear(tx: PnlTxRecord): string {
  if (tx.monthYear && tx.monthYear.length === 7) return tx.monthYear;
  return tx.dateStr ? tx.dateStr.slice(0, 7) : '';
}

function getNormalizedExpenseCategory(tx: PnlTxRecord): ExpenseCategoryCode {
  if (!tx.category) return 'others';
  return normalizeExpenseCategory(tx.category) ?? 'others';
}

function getNormalizedChannel(tx: PnlTxRecord): SaleChannelCode {
  if (!tx.channelCode) return 'storefront';
  return normalizeSaleChannel(tx.channelCode) ?? 'storefront';
}

/**
 * Calculates operating P&L metrics.
 * - Revenue includes all INCOME rows (daily sales + oil_sales).
 * - Operating expense strictly EXCLUDES `capex`.
 * - Capex is tracked separately in `capexTotal`.
 */
export function calculateFinancials(
  txs: readonly PnlTxRecord[]
): FinancialSummary {
  let revenue = 0;
  let operatingExpense = 0;
  let capexTotal = 0;
  let incomeCount = 0;
  let expenseCount = 0;
  let capexCount = 0;

  for (const tx of txs) {
    const amt = Number(tx.amount) || 0;
    if (getNormalizedType(tx) === 'INCOME') {
      revenue += amt;
      incomeCount++;
    } else {
      const cat = getNormalizedExpenseCategory(tx);
      if (cat === 'capex') {
        capexTotal += amt;
        capexCount++;
      } else {
        operatingExpense += amt;
        expenseCount++;
      }
    }
  }

  revenue = roundMoney(revenue);
  operatingExpense = roundMoney(operatingExpense);
  capexTotal = roundMoney(capexTotal);
  const totalExpenseWithCapex = roundMoney(operatingExpense + capexTotal);
  const netProfit = roundMoney(revenue - operatingExpense);
  const netProfitWithCapex = roundMoney(revenue - totalExpenseWithCapex);
  const netMargin = revenue > 0 ? roundPercent((netProfit / revenue) * 100, 2) : 0;
  const expenseRatio =
    revenue > 0 ? roundPercent((operatingExpense / revenue) * 100, 1) : 0;

  return {
    revenue,
    operatingExpense,
    capexTotal,
    totalExpenseWithCapex,
    netProfit,
    netProfitWithCapex,
    netMargin,
    expenseRatio,
    incomeCount,
    expenseCount,
    capexCount,
  };
}

// ============================================================================
// 2. Shareholder Profit Split (Personal + Full Table)
// ============================================================================

export interface UserShareBranchItem {
  branchId: string;
  sharePercent: number;
  revenue: number;
  expense: number;
  profit: number;
}

export interface UserShareSummary {
  /** Exact percentage for single branch (including 0), or null when aggregated across multiple branches. */
  percentage: number | null;
  revenue: number;
  expense: number;
  profit: number;
  byBranch: UserShareBranchItem[];
}

export function calculateUserShare(params: {
  selectedBranchId: string;
  permittedBranchIds: readonly string[];
  userId: string;
  txs: readonly PnlTxRecord[];
  shareholders: readonly BranchShareholderInfo[];
}): UserShareSummary {
  const { selectedBranchId, permittedBranchIds, userId, txs, shareholders } =
    params;

  const targetBranchIds =
    selectedBranchId === 'all'
      ? [...permittedBranchIds]
      : permittedBranchIds.includes(selectedBranchId)
        ? [selectedBranchId]
        : [];

  let totalRevenue = 0;
  let totalExpense = 0;
  let totalProfit = 0;
  const byBranch: UserShareBranchItem[] = [];

  for (const branchId of targetBranchIds) {
    const sh = shareholders.find(
      (s) => s.branchId === branchId && s.userId === userId
    );
    const pct = sh ? Number(sh.sharePercent) : 0;
    const branchTxs = txs.filter((t) => t.branchId === branchId);
    const fin = calculateFinancials(branchTxs);

    const revShare = roundMoney(fin.revenue * (pct / 100));
    const expShare = roundMoney(fin.operatingExpense * (pct / 100));
    const profShare = roundMoney(fin.netProfit * (pct / 100));

    totalRevenue += revShare;
    totalExpense += expShare;
    totalProfit += profShare;

    byBranch.push({
      branchId,
      sharePercent: pct,
      revenue: revShare,
      expense: expShare,
      profit: profShare,
    });
  }

  const percentage =
    selectedBranchId === 'all'
      ? null
      : (byBranch[0]?.sharePercent ?? 0);

  return {
    percentage,
    revenue: roundMoney(totalRevenue),
    expense: roundMoney(totalExpense),
    profit: roundMoney(totalProfit),
    byBranch,
  };
}

export interface ShareholderSplitRow {
  userId: string;
  username: string;
  displayName: string;
  /** Exact share % for single branch, or null when viewing 'all' branches. */
  sharePercent: number | null;
  monthlyRevenueShare: number;
  monthlyExpenseShare: number;
  monthlyDividend: number;
  cumulativeProfitShare: number;
  branchesHeld: Array<{ branchId: string; sharePercent: number }>;
}

/**
 * Full Shareholder Profit Split table (deduplicated strictly by userId).
 * Restores the orphaned shareholder breakdown view with accurate DB equity.
 */
export function calculateFullShareholderSplit(params: {
  selectedBranchId: string;
  permittedBranchIds: readonly string[];
  monthTxs: readonly PnlTxRecord[];
  allTimeTxs: readonly PnlTxRecord[];
  shareholders: readonly BranchShareholderInfo[];
}): ShareholderSplitRow[] {
  const {
    selectedBranchId,
    permittedBranchIds,
    monthTxs,
    allTimeTxs,
    shareholders,
  } = params;

  const targetBranchIds =
    selectedBranchId === 'all'
      ? [...permittedBranchIds]
      : permittedBranchIds.includes(selectedBranchId)
        ? [selectedBranchId]
        : [];

  // Precompute financials per branch to avoid O(shareholders * txs) repeated scans
  const monthFinByBranch = new Map<string, FinancialSummary>();
  const allTimeFinByBranch = new Map<string, FinancialSummary>();
  for (const bId of targetBranchIds) {
    monthFinByBranch.set(
      bId,
      calculateFinancials(monthTxs.filter((t) => t.branchId === bId))
    );
    allTimeFinByBranch.set(
      bId,
      calculateFinancials(allTimeTxs.filter((t) => t.branchId === bId))
    );
  }

  const userMap = new Map<string, ShareholderSplitRow>();

  for (const sh of shareholders) {
    if (!targetBranchIds.includes(sh.branchId)) continue;
    const pct = Number(sh.sharePercent) || 0;
    if (pct <= 0) continue;

    let row = userMap.get(sh.userId);
    if (!row) {
      row = {
        userId: sh.userId,
        username: sh.username,
        displayName: sh.displayName,
        sharePercent: selectedBranchId === 'all' ? null : pct,
        monthlyRevenueShare: 0,
        monthlyExpenseShare: 0,
        monthlyDividend: 0,
        cumulativeProfitShare: 0,
        branchesHeld: [],
      };
      userMap.set(sh.userId, row);
    }

    const mFin = monthFinByBranch.get(sh.branchId);
    const aFin = allTimeFinByBranch.get(sh.branchId);
    if (mFin) {
      row.monthlyRevenueShare = roundMoney(
        row.monthlyRevenueShare + mFin.revenue * (pct / 100)
      );
      row.monthlyExpenseShare = roundMoney(
        row.monthlyExpenseShare + mFin.operatingExpense * (pct / 100)
      );
      row.monthlyDividend = roundMoney(
        row.monthlyDividend + mFin.netProfit * (pct / 100)
      );
    }
    if (aFin) {
      row.cumulativeProfitShare = roundMoney(
        row.cumulativeProfitShare + aFin.netProfit * (pct / 100)
      );
    }
    row.branchesHeld.push({ branchId: sh.branchId, sharePercent: pct });
  }

  return Array.from(userMap.values()).sort(
    (a, b) => b.monthlyDividend - a.monthlyDividend
  );
}

// ============================================================================
// 3. Generalized Branch Capex Summary & Proportional Shareholder Split
// ============================================================================

export interface CapexCategoryBucket {
  subCategory: CapexSubCategoryCode;
  label: string;
  amount: number;
  count: number;
  sharePct: number;
}

export interface CapexShareholderContribution {
  userId: string;
  username: string;
  displayName: string;
  sharePercent: number;
  contributionAmount: number;
}

export interface CapexSummary {
  totalCapex: number;
  itemCount: number;
  dateRange: { start: string | null; end: string | null };
  buckets: CapexCategoryBucket[];
  cumulativeOperatingProfit: number;
  paybackPct: number;
  remainingToPayback: number;
  shareholderContributions: CapexShareholderContribution[];
}

const VALID_CAPEX_SUBS: ReadonlySet<string> = new Set<string>([
  'deposit',
  'kitchen',
  'structure',
  'other',
]);

/**
 * Computes Capex totals, mutually exclusive category buckets, payback progress,
 * and proportional shareholder contributions based on actual `sharePercent`
 * (e.g., Pinklao: bank 10%, 5 others 18% each — never hardcoded `/ 5`).
 */
export function calculateCapexSummary(
  capexTxs: readonly PnlTxRecord[],
  cumulativeOperatingProfit: number,
  shareholders: readonly BranchShareholderInfo[]
): CapexSummary {
  const bucketTotals: Record<CapexSubCategoryCode, { amount: number; count: number }> = {
    deposit: { amount: 0, count: 0 },
    kitchen: { amount: 0, count: 0 },
    structure: { amount: 0, count: 0 },
    other: { amount: 0, count: 0 },
  };

  let totalCapex = 0;
  let minDate: string | null = null;
  let maxDate: string | null = null;

  for (const tx of capexTxs) {
    const amt = Number(tx.amount) || 0;
    totalCapex += amt;

    const sub: CapexSubCategoryCode =
      tx.subCategory && VALID_CAPEX_SUBS.has(tx.subCategory)
        ? (tx.subCategory as CapexSubCategoryCode)
        : classifyCapexSubCategory(tx.description ?? '');

    bucketTotals[sub].amount += amt;
    bucketTotals[sub].count++;

    if (tx.dateStr) {
      if (!minDate || tx.dateStr < minDate) minDate = tx.dateStr;
      if (!maxDate || tx.dateStr > maxDate) maxDate = tx.dateStr;
    }
  }

  totalCapex = roundMoney(totalCapex);
  const opProfit = roundMoney(cumulativeOperatingProfit);

  const buckets: CapexCategoryBucket[] = (
    ['kitchen', 'structure', 'deposit', 'other'] as CapexSubCategoryCode[]
  ).map((sub) => {
    const amt = roundMoney(bucketTotals[sub].amount);
    return {
      subCategory: sub,
      label: CAPEX_SUBCATEGORIES[sub],
      amount: amt,
      count: bucketTotals[sub].count,
      sharePct: totalCapex > 0 ? roundPercent((amt / totalCapex) * 100, 1) : 0,
    };
  });

  const rawPayback = totalCapex > 0 ? (opProfit / totalCapex) * 100 : 0;
  const paybackPct = roundPercent(Math.min(100, Math.max(0, rawPayback)), 1);
  const remainingToPayback = roundMoney(Math.max(0, totalCapex - opProfit));

  const shareholderContributions: CapexShareholderContribution[] = shareholders
    .filter((s) => Number(s.sharePercent) > 0)
    .map((s) => ({
      userId: s.userId,
      username: s.username,
      displayName: s.displayName,
      sharePercent: Number(s.sharePercent),
      contributionAmount: roundMoney(totalCapex * (Number(s.sharePercent) / 100)),
    }))
    .sort((a, b) => b.sharePercent - a.sharePercent);

  return {
    totalCapex,
    itemCount: capexTxs.length,
    dateRange: { start: minDate, end: maxDate },
    buckets,
    cumulativeOperatingProfit: opProfit,
    paybackPct,
    remainingToPayback,
    shareholderContributions,
  };
}

// ============================================================================
// 4. Channel Breakdown & Expense vs Budget Breakdown
// ============================================================================

export interface ChannelBreakdownItem {
  channel: SaleChannelCode;
  name: string;
  amount: number;
  sharePct: number;
  dailyAverage: number;
}

export function calculateChannelBreakdown(
  txs: readonly PnlTxRecord[],
  daysDivisor: number
): ChannelBreakdownItem[] {
  const safeDays = Math.max(1, daysDivisor);
  const sums: Record<SaleChannelCode, number> = {
    storefront: 0,
    lineman: 0,
    grab: 0,
    shopee: 0,
    dotdash: 0,
    oil_sales: 0,
  };

  let total = 0;
  for (const tx of txs) {
    if (getNormalizedType(tx) !== 'INCOME') continue;
    const ch = getNormalizedChannel(tx);
    const amt = Number(tx.amount) || 0;
    sums[ch] += amt;
    total += amt;
  }

  total = roundMoney(total);

  return ALL_SALE_CHANNEL_CODES.map((ch) => {
    const amount = roundMoney(sums[ch]);
    return {
      channel: ch,
      name: SALE_CHANNELS[ch],
      amount,
      sharePct: total > 0 ? roundPercent((amount / total) * 100, 1) : 0,
      dailyAverage: roundMoney(amount / safeDays),
    };
  });
}

export interface ExpenseBreakdownItem {
  category: ExpenseCategoryCode;
  categoryName: string;
  actualVal: number;
  actualPctOfRevenue: number;
  budgetPct: number;
  targetVal: number;
  variance: number;
  usagePct: number;
  isOverBudget: boolean;
}

function getEffectiveBranchBudget(
  budgetMap: BudgetMap | undefined
): Record<OperatingExpenseCategoryCode, number> {
  return {
    raw_material:
      budgetMap?.raw_material ?? DEFAULT_BUDGET_PERCENTAGES.raw_material,
    salary: budgetMap?.salary ?? DEFAULT_BUDGET_PERCENTAGES.salary,
    rent: budgetMap?.rent ?? DEFAULT_BUDGET_PERCENTAGES.rent,
    marketing: budgetMap?.marketing ?? DEFAULT_BUDGET_PERCENTAGES.marketing,
    packaging: budgetMap?.packaging ?? DEFAULT_BUDGET_PERCENTAGES.packaging,
    gp: budgetMap?.gp ?? DEFAULT_BUDGET_PERCENTAGES.gp,
    fixed_cost: budgetMap?.fixed_cost ?? DEFAULT_BUDGET_PERCENTAGES.fixed_cost,
    others: budgetMap?.others ?? DEFAULT_BUDGET_PERCENTAGES.others,
  };
}

/**
 * Calculates Actual vs Budget breakdown per category.
 * For `selectedBranchId === 'all'`, uses revenue-weighted average budget % across permitted branches.
 */
export function calculateExpenseBreakdown(params: {
  selectedBranchId: string;
  permittedBranchIds: readonly string[];
  txs: readonly PnlTxRecord[];
  budgetsByBranch: Record<string, BudgetMap>;
  includeCapex?: boolean;
}): ExpenseBreakdownItem[] {
  const {
    selectedBranchId,
    permittedBranchIds,
    txs,
    budgetsByBranch,
    includeCapex = false,
  } = params;

  const targetBranchIds =
    selectedBranchId === 'all'
      ? [...permittedBranchIds]
      : permittedBranchIds.includes(selectedBranchId)
        ? [selectedBranchId]
        : [];

  const scopedTxs = txs.filter((t) => targetBranchIds.includes(t.branchId));
  const overallFin = calculateFinancials(scopedTxs);

  const categorySums: Record<ExpenseCategoryCode, number> = {
    raw_material: 0,
    salary: 0,
    rent: 0,
    marketing: 0,
    packaging: 0,
    gp: 0,
    fixed_cost: 0,
    others: 0,
    capex: 0,
  };

  for (const tx of scopedTxs) {
    if (getNormalizedType(tx) !== 'EXPENSE') continue;
    const cat = getNormalizedExpenseCategory(tx);
    categorySums[cat] += Number(tx.amount) || 0;
  }

  // Revenue-weighted budget percentages across selected branches
  const weightedBudgetPct: Record<OperatingExpenseCategoryCode, number> = {
    raw_material: 0,
    salary: 0,
    rent: 0,
    marketing: 0,
    packaging: 0,
    gp: 0,
    fixed_cost: 0,
    others: 0,
  };

  if (selectedBranchId === 'all') {
    const branchRevMap = new Map<string, number>();
    for (const bId of targetBranchIds) {
      const bFin = calculateFinancials(scopedTxs.filter((t) => t.branchId === bId));
      branchRevMap.set(bId, bFin.revenue);
    }

    for (const cat of OPERATING_EXPENSE_CATEGORY_CODES) {
      let totalTargetVal = 0;
      for (const bId of targetBranchIds) {
        const bRev = branchRevMap.get(bId) ?? 0;
        const bBudget = getEffectiveBranchBudget(budgetsByBranch[bId]);
        totalTargetVal += bRev * (bBudget[cat] / 100);
      }
      weightedBudgetPct[cat] =
        overallFin.revenue > 0
          ? roundPercent((totalTargetVal / overallFin.revenue) * 100, 2)
          : 0;
    }
  } else if (targetBranchIds.length === 1) {
    const bBudget = getEffectiveBranchBudget(budgetsByBranch[targetBranchIds[0]]);
    for (const cat of OPERATING_EXPENSE_CATEGORY_CODES) {
      weightedBudgetPct[cat] = bBudget[cat];
    }
  }

  const categoriesToInclude: ExpenseCategoryCode[] = includeCapex
    ? [...OPERATING_EXPENSE_CATEGORY_CODES, 'capex']
    : [...OPERATING_EXPENSE_CATEGORY_CODES];

  const list: ExpenseBreakdownItem[] = categoriesToInclude.map((cat) => {
    const actualVal = roundMoney(categorySums[cat]);
    const budgetPct =
      cat === 'capex' ? 0 : weightedBudgetPct[cat as OperatingExpenseCategoryCode];
    const targetVal = roundMoney(overallFin.revenue * (budgetPct / 100));
    const variance = roundMoney(actualVal - targetVal);
    const usagePct =
      targetVal > 0
        ? Math.round((actualVal / targetVal) * 100)
        : actualVal > 0
          ? 100
          : 0;
    const isOverBudget = actualVal > targetVal;
    const actualPctOfRevenue =
      overallFin.revenue > 0
        ? roundPercent((actualVal / overallFin.revenue) * 100, 1)
        : 0;

    return {
      category: cat,
      categoryName: EXPENSE_CATEGORIES[cat],
      actualVal,
      actualPctOfRevenue,
      budgetPct: roundPercent(budgetPct, 1),
      targetVal,
      variance,
      usagePct,
      isOverBudget,
    };
  });

  return list.sort((a, b) => b.actualVal - a.actualVal);
}

// ============================================================================
// 5. Growth Metrics (MoM, YoY, Trailing 12m, Actual ICT Days)
// ============================================================================

export interface GrowthMetrics {
  momRevenuePct: number | null;
  momExpensePct: number | null;
  momProfitPct: number | null;
  /** Margin change in percentage points (pp), NOT relative % change. */
  momMarginDeltaPp: number | null;
  yoyRevenuePct: number | null;
  yoyProfitPct: number | null;
  cumulativeRevenue12m: number;
  cumulativeProfit12m: number;
  daysInPeriod: number;
  dailyAvgRevenue: number;
}

function calcPctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return roundPercent(((current - previous) / Math.abs(previous)) * 100, 1);
}

export function calculateGrowthMetrics(params: {
  selectedMonth: string;
  currentTxs: readonly PnlTxRecord[];
  prevMonthTxs: readonly PnlTxRecord[];
  prevYearTxs: readonly PnlTxRecord[];
  trailing12mTxs: readonly PnlTxRecord[];
  nowThaiDateStr?: string;
}): GrowthMetrics {
  const {
    selectedMonth,
    currentTxs,
    prevMonthTxs,
    prevYearTxs,
    trailing12mTxs,
    nowThaiDateStr,
  } = params;

  const cur = calculateFinancials(currentTxs);
  const prev = calculateFinancials(prevMonthTxs);
  const prevYear = calculateFinancials(prevYearTxs);
  const trailing = calculateFinancials(trailing12mTxs);

  const daysInPeriod = getElapsedDaysInMonth(selectedMonth, nowThaiDateStr);
  const dailyAvgRevenue = roundMoney(cur.revenue / Math.max(1, daysInPeriod));

  const momMarginDeltaPp =
    prev.revenue > 0 ? roundPercent(cur.netMargin - prev.netMargin, 1) : null;

  return {
    momRevenuePct: calcPctChange(cur.revenue, prev.revenue),
    momExpensePct: calcPctChange(cur.operatingExpense, prev.operatingExpense),
    momProfitPct: calcPctChange(cur.netProfit, prev.netProfit),
    momMarginDeltaPp,
    yoyRevenuePct: calcPctChange(cur.revenue, prevYear.revenue),
    yoyProfitPct: calcPctChange(cur.netProfit, prevYear.netProfit),
    cumulativeRevenue12m: trailing.revenue,
    cumulativeProfit12m: trailing.netProfit,
    daysInPeriod,
    dailyAvgRevenue,
  };
}

// ============================================================================
// 6. Multi-Branch Performance Matrix & What-If Simulator
// ============================================================================

export interface BranchMatrixItem {
  branchId: string;
  branchCode: string;
  branchSlug: string;
  branchName: string;
  status: string;
  revenue: number;
  revenueSharePct: number;
  operatingExpense: number;
  netProfit: number;
  netMargin: number;
  topChannel: SaleChannelCode | null;
  topChannelName: string;
  txCount: number;
}

export function calculateBranchMatrix(params: {
  branches: readonly BranchMeta[];
  txs: readonly PnlTxRecord[];
}): BranchMatrixItem[] {
  const { branches, txs } = params;

  const temp = branches.map((b) => {
    const bTxs = txs.filter((t) => t.branchId === b.id);
    const fin = calculateFinancials(bTxs);

    const chSums = new Map<SaleChannelCode, number>();
    for (const tx of bTxs) {
      if (getNormalizedType(tx) === 'INCOME') {
        const ch = getNormalizedChannel(tx);
        chSums.set(ch, (chSums.get(ch) ?? 0) + (Number(tx.amount) || 0));
      }
    }

    let topChannel: SaleChannelCode | null = null;
    let maxChAmt = 0;
    for (const [ch, amt] of chSums.entries()) {
      if (amt > maxChAmt) {
        maxChAmt = amt;
        topChannel = ch;
      }
    }

    return {
      branch: b,
      fin,
      topChannel,
      txCount: bTxs.length,
    };
  });

  const totalChainRevenue = roundMoney(
    temp.reduce((sum, item) => sum + item.fin.revenue, 0)
  );

  return temp.map(({ branch, fin, topChannel, txCount }) => ({
    branchId: branch.id,
    branchCode: branch.code,
    branchSlug: branch.slug,
    branchName: branch.name,
    status: branch.status,
    revenue: fin.revenue,
    revenueSharePct:
      totalChainRevenue > 0
        ? roundPercent((fin.revenue / totalChainRevenue) * 100, 1)
        : 0,
    operatingExpense: fin.operatingExpense,
    netProfit: fin.netProfit,
    netMargin: fin.netMargin,
    topChannel,
    topChannelName: topChannel ? SALE_CHANNELS[topChannel] : '-',
    txCount,
  }));
}

export interface WhatIfSimulationResult {
  referenceRevenue: number;
  originalProfit: number;
  totalSavings: number;
  simulatedProfit: number;
  originalMargin: number;
  simulatedMargin: number;
  savingsByCategory: Partial<Record<OperatingExpenseCategoryCode, number>>;
}

export function calculateWhatIfSimulation(params: {
  currentRevenue: number;
  currentProfit: number;
  categorySums: Partial<Record<OperatingExpenseCategoryCode, number>>;
  reductionsPct: Partial<Record<OperatingExpenseCategoryCode, number>>;
}): WhatIfSimulationResult {
  const { currentRevenue, currentProfit, categorySums, reductionsPct } = params;
  const savingsByCategory: Partial<Record<OperatingExpenseCategoryCode, number>> =
    {};

  let totalSavings = 0;
  for (const cat of OPERATING_EXPENSE_CATEGORY_CODES) {
    const orig = Number(categorySums[cat] ?? 0);
    const pct = Math.max(0, Math.min(100, Number(reductionsPct[cat] ?? 0)));
    if (orig > 0 && pct > 0) {
      const saved = roundMoney(orig * (pct / 100));
      savingsByCategory[cat] = saved;
      totalSavings += saved;
    }
  }

  totalSavings = roundMoney(totalSavings);
  const simulatedProfit = roundMoney(currentProfit + totalSavings);
  const originalMargin =
    currentRevenue > 0
      ? roundPercent((currentProfit / currentRevenue) * 100, 1)
      : 0;
  const simulatedMargin =
    currentRevenue > 0
      ? roundPercent((simulatedProfit / currentRevenue) * 100, 1)
      : 0;

  return {
    referenceRevenue: roundMoney(currentRevenue),
    originalProfit: roundMoney(currentProfit),
    totalSavings,
    simulatedProfit,
    originalMargin,
    simulatedMargin,
    savingsByCategory,
  };
}

// ============================================================================
// 7. Executive Strategic Intelligence Cockpit (View 4)
// ============================================================================

export type IntelligenceRange = '6m' | '12m' | 'all';
export type HealthGrade = 'A+' | 'A' | 'B+' | 'B' | 'C';

export interface MonthlyTrendPoint {
  monthYear: string;
  label: string;
  revenue: number;
  expense: number;
  netProfit: number;
  netMargin: number;
}

export interface ChannelWaterfallItem {
  channel: SaleChannelCode;
  name: string;
  grossRevenue: number;
  grossSharePct: number;
  gpDeductPct: number;
  packagingDeductPct: number;
  netTakeHomePct: number;
  estimatedNetRevenue: number;
  color: string;
  note: string;
}

export interface BranchBreakEvenItem {
  branchId: string;
  branchName: string;
  activeMonths: number;
  activeDays: number;
  monthlyFixedCost: number;
  variableCostRatio: number;
  contributionMarginRatio: number;
  monthlyBreakEven: number;
  dailyBreakEven: number;
  actualDailyRevenue: number;
  safetyMarginPct: number;
  isProfitSafe: boolean;
}

export interface BranchScorecardItem {
  branchId: string;
  branchName: string;
  rank: number;
  totalScore: number;
  grade: HealthGrade;
  profitScore: number;
  budgetDisciplineScore: number;
  breakEvenScore: number;
  channelHealthScore: number;
  netMarginPct: number;
  storefrontPct: number;
  overBudgetPct: number;
  revenue: number;
  netProfit: number;
}

export interface ExecutiveIntelligenceResult {
  range: IntelligenceRange;
  includeCapex: boolean;
  selectedMonths: string[];
  headline: {
    avgHealthScore: number;
    avgGrade: HealthGrade;
    overallSafetyMarginPct: number;
    topProfitableChannel: {
      channel: SaleChannelCode | null;
      name: string;
      netTakeHomePct: number;
      estimatedNetRevenue: number;
    };
    yoyGrowthPct: number | null;
    growthComparisonMode: 'yoy' | 'mom' | 'none';
  };
  trendline: {
    points: MonthlyTrendPoint[];
    totalRevenue: number;
    totalExpense: number;
    totalProfit: number;
    avgMonthlyRevenue: number;
    avgMonthlyProfit: number;
    periodMarginPct: number;
  };
  channelWaterfall: {
    totalRecordedGpExpense: number;
    channels: ChannelWaterfallItem[];
  };
  breakEven: {
    branches: BranchBreakEvenItem[];
    overallSafetyMarginPct: number;
  };
  scorecard: BranchScorecardItem[];
  advisory: {
    strengths: string[];
    opportunities: string[];
  };
}

function scoreToGrade(score: number): HealthGrade {
  if (score >= 90) return 'A+';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B+';
  if (score >= 60) return 'B';
  return 'C';
}

export function calculateExecutiveIntelligence(params: {
  branches: readonly BranchMeta[];
  allTxs: readonly PnlTxRecord[];
  /** Keyed by `${branchId}_${monthYear}` */
  budgetsByBranchMonth: Record<string, BudgetMap>;
  range: IntelligenceRange;
  includeCapex?: boolean;
  waterfallRates?: Partial<Record<SaleChannelCode, ChannelWaterfallRate>>;
  nowThaiDateStr?: string;
}): ExecutiveIntelligenceResult {
  const {
    branches,
    allTxs,
    budgetsByBranchMonth,
    range,
    includeCapex = false,
    waterfallRates,
    nowThaiDateStr = getCurrentThaiDateStr(),
  } = params;

  const branchIdSet = new Set(branches.map((b) => b.id));
  const scopedTxs = allTxs.filter((t) => branchIdSet.has(t.branchId));

  // Filter out Capex unless explicitly requested
  const effectiveTxs = includeCapex
    ? scopedTxs
    : scopedTxs.filter(
        (t) =>
          getNormalizedType(t) === 'INCOME' ||
          getNormalizedExpenseCategory(t) !== 'capex'
      );

  // 1. Distinct sorted months with operating activity
  const allMonthsSet = new Set<string>();
  for (const tx of effectiveTxs) {
    const m = getTxMonthYear(tx);
    if (m.length === 7) allMonthsSet.add(m);
  }
  const sortedAllMonths = Array.from(allMonthsSet).sort();

  const selectedMonths =
    range === '6m'
      ? sortedAllMonths.slice(-6)
      : range === '12m'
        ? sortedAllMonths.slice(-12)
        : sortedAllMonths;

  const selectedMonthSet = new Set(selectedMonths);
  const periodTxs = effectiveTxs.filter((t) =>
    selectedMonthSet.has(getTxMonthYear(t))
  );

  // 2. Pillar 1 — Multi-Month Trendline
  const points: MonthlyTrendPoint[] = [];
  let totalRevenue = 0;
  let totalExpense = 0;

  for (const m of selectedMonths) {
    let mRev = 0;
    let mExp = 0;
    for (const tx of periodTxs) {
      if (getTxMonthYear(tx) !== m) continue;
      const amt = Number(tx.amount) || 0;
      if (getNormalizedType(tx) === 'INCOME') mRev += amt;
      else mExp += amt;
    }
    mRev = roundMoney(mRev);
    mExp = roundMoney(mExp);
    const mProfit = roundMoney(mRev - mExp);
    const mMargin = mRev > 0 ? roundPercent((mProfit / mRev) * 100, 1) : 0;

    points.push({
      monthYear: m,
      label: formatThaiMonthShort(m),
      revenue: mRev,
      expense: mExp,
      netProfit: mProfit,
      netMargin: mMargin,
    });

    totalRevenue += mRev;
    totalExpense += mExp;
  }

  totalRevenue = roundMoney(totalRevenue);
  totalExpense = roundMoney(totalExpense);
  const totalProfit = roundMoney(totalRevenue - totalExpense);
  const nMonths = Math.max(1, selectedMonths.length);
  const avgMonthlyRevenue = roundMoney(totalRevenue / nMonths);
  const avgMonthlyProfit = roundMoney(totalProfit / nMonths);
  const periodMarginPct =
    totalRevenue > 0 ? roundPercent((totalProfit / totalRevenue) * 100, 1) : 0;

  // 3. Pillar 2 — Channel True Profitability Waterfall
  const channelSums: Record<SaleChannelCode, number> = {
    storefront: 0,
    lineman: 0,
    grab: 0,
    shopee: 0,
    dotdash: 0,
    oil_sales: 0,
  };
  let totalRecordedGpExpense = 0;

  for (const tx of periodTxs) {
    const amt = Number(tx.amount) || 0;
    if (getNormalizedType(tx) === 'INCOME') {
      const ch = getNormalizedChannel(tx);
      channelSums[ch] += amt;
    } else if (getNormalizedExpenseCategory(tx) === 'gp') {
      totalRecordedGpExpense += amt;
    }
  }
  totalRecordedGpExpense = roundMoney(totalRecordedGpExpense);

  const channels: ChannelWaterfallItem[] = ALL_SALE_CHANNEL_CODES.map((ch) => {
    const grossRevenue = roundMoney(channelSums[ch]);
    const cfg = waterfallRates?.[ch] ?? DEFAULT_CHANNEL_WATERFALL_RATES[ch];
    const totalDeductPct = cfg.gpDeductPct + cfg.packagingDeductPct;
    const netTakeHomePct = roundPercent(Math.max(0, 100 - totalDeductPct), 1);
    const estimatedNetRevenue = roundMoney(
      grossRevenue * (netTakeHomePct / 100)
    );
    const grossSharePct =
      totalRevenue > 0 ? roundPercent((grossRevenue / totalRevenue) * 100, 1) : 0;

    return {
      channel: ch,
      name: cfg.name,
      grossRevenue,
      grossSharePct,
      gpDeductPct: cfg.gpDeductPct,
      packagingDeductPct: cfg.packagingDeductPct,
      netTakeHomePct,
      estimatedNetRevenue,
      color: cfg.color,
      note: cfg.note,
    };
  })
    .filter((c) => c.grossRevenue > 0)
    .sort((a, b) => b.estimatedNetRevenue - a.estimatedNetRevenue);

  // Top Profitable Channel by estimated net revenue (excluding incidental oil_sales if core channels exist)
  const coreChannels = channels.filter((c) => c.channel !== 'oil_sales');
  const topChannel = coreChannels[0] ?? channels[0] ?? null;

  // 4. Pillar 3 — Break-Even & Daily Targets (Active-month adjusted per branch!)
  const fixedSet = new Set<string>(FIXED_COST_CATEGORIES);
  const breakEvenBranches: BranchBreakEvenItem[] = [];
  let totalActualDailyAll = 0;
  let totalBeDailyAll = 0;

  for (const branch of branches) {
    const bTxs = periodTxs.filter((t) => t.branchId === branch.id);
    const activeMonthsSet = new Set<string>();
    let bRev = 0;
    let bFixed = 0;
    let bVar = 0;

    for (const tx of bTxs) {
      const m = getTxMonthYear(tx);
      const amt = Number(tx.amount) || 0;
      if (getNormalizedType(tx) === 'INCOME') {
        bRev += amt;
        if (amt > 0 && m.length === 7) activeMonthsSet.add(m);
      } else {
        const cat = getNormalizedExpenseCategory(tx);
        // Never treat Capex as recurring variable cost in Break-Even
        if (cat === 'capex') continue;
        if (fixedSet.has(cat)) {
          bFixed += amt;
        } else {
          bVar += amt;
        }
      }
    }

    const activeMonthsList =
      activeMonthsSet.size > 0
        ? Array.from(activeMonthsSet).sort()
        : selectedMonths;
    const activeMonthsCount = Math.max(1, activeMonthsList.length);
    const activeDays = Math.max(
      1,
      activeMonthsList.reduce(
        (sum, m) => sum + getElapsedDaysInMonth(m, nowThaiDateStr),
        0
      )
    );

    // Fixed-cost fallback if a branch has revenue but zero recorded fixed costs yet:
    // Use 25% of period revenue (FIXED bug: previously multiplied by nMonths a second time!)
    if (bFixed === 0 && bRev > 0) {
      bFixed = bRev * 0.25;
    }

    const monthlyFixedCost = roundMoney(bFixed / activeMonthsCount);
    const variableCostRatio = bRev > 0 ? bVar / bRev : 0.52;
    const contributionMarginRatio = Math.max(0.15, 1 - variableCostRatio);
    const monthlyBreakEven = roundMoney(
      monthlyFixedCost / contributionMarginRatio
    );
    const avgDaysPerMonth = activeDays / activeMonthsCount;
    const dailyBreakEven = roundMoney(monthlyBreakEven / avgDaysPerMonth);
    const actualDailyRevenue = roundMoney(bRev / activeDays);
    const safetyMarginPct =
      actualDailyRevenue > 0
        ? roundPercent(
            ((actualDailyRevenue - dailyBreakEven) / actualDailyRevenue) * 100,
            1
          )
        : 0;

    totalActualDailyAll += actualDailyRevenue;
    totalBeDailyAll += dailyBreakEven;

    breakEvenBranches.push({
      branchId: branch.id,
      branchName: branch.name,
      activeMonths: activeMonthsCount,
      activeDays,
      monthlyFixedCost,
      variableCostRatio: roundPercent(variableCostRatio * 100, 1),
      contributionMarginRatio: roundPercent(contributionMarginRatio * 100, 1),
      monthlyBreakEven,
      dailyBreakEven,
      actualDailyRevenue,
      safetyMarginPct,
      isProfitSafe: actualDailyRevenue >= dailyBreakEven,
    });
  }

  const overallSafetyMarginPct =
    totalActualDailyAll > 0
      ? roundPercent(
          ((totalActualDailyAll - totalBeDailyAll) / totalActualDailyAll) * 100,
          1
        )
      : 0;

  // 5. Pillar 4 — Branch Health Scorecard (Real Budget Discipline 25 pts!)
  const scorecardRaw: Omit<BranchScorecardItem, 'rank'>[] = branches.map(
    (branch) => {
      const bTxs = periodTxs.filter((t) => t.branchId === branch.id);
      const fin = calculateFinancials(bTxs);
      const effectiveExp = includeCapex
        ? fin.totalExpenseWithCapex
        : fin.operatingExpense;
      const effectiveProfit = roundMoney(fin.revenue - effectiveExp);
      const effectiveMargin =
        fin.revenue > 0
          ? roundPercent((effectiveProfit / fin.revenue) * 100, 1)
          : 0;

      let storefrontRev = 0;
      for (const tx of bTxs) {
        if (
          getNormalizedType(tx) === 'INCOME' &&
          getNormalizedChannel(tx) === 'storefront'
        ) {
          storefrontRev += Number(tx.amount) || 0;
        }
      }
      const storefrontPct =
        fin.revenue > 0 ? roundPercent((storefrontRev / fin.revenue) * 100, 1) : 0;

      // Real budget target across active months for this branch
      let periodBudgetTarget = 0;
      for (const m of selectedMonths) {
        const mRev = bTxs
          .filter((t) => getTxMonthYear(t) === m && getNormalizedType(t) === 'INCOME')
          .reduce((s, t) => s + (Number(t.amount) || 0), 0);
        if (mRev <= 0) continue;

        const bBudget = getEffectiveBranchBudget(
          budgetsByBranchMonth[`${branch.id}_${m}`]
        );
        const totalBudgetPct = OPERATING_EXPENSE_CATEGORY_CODES.reduce(
          (sum, cat) => sum + bBudget[cat],
          0
        );
        periodBudgetTarget += mRev * (totalBudgetPct / 100);
      }

      const overBudgetPct =
        periodBudgetTarget > 0
          ? roundPercent(
              ((fin.operatingExpense - periodBudgetTarget) / periodBudgetTarget) *
                100,
              1
            )
          : 0;

      // 1) Profit Margin Score (35 pts)
      let profitScore = 15;
      if (effectiveMargin >= 26) profitScore = 35;
      else if (effectiveMargin >= 22) profitScore = 30;
      else if (effectiveMargin >= 18) profitScore = 25;
      else if (effectiveMargin >= 14) profitScore = 20;

      // 2) Real Budget Discipline Score (25 pts)
      let budgetDisciplineScore = 8;
      if (periodBudgetTarget === 0) {
        budgetDisciplineScore = 15; // neutral if no revenue/budget baseline
      } else if (overBudgetPct <= 0) {
        budgetDisciplineScore = 25;
      } else if (overBudgetPct <= 5) {
        budgetDisciplineScore = 21;
      } else if (overBudgetPct <= 10) {
        budgetDisciplineScore = 17;
      } else if (overBudgetPct <= 20) {
        budgetDisciplineScore = 13;
      }

      // 3) Break-Even Buffer Score (20 pts)
      const beInfo = breakEvenBranches.find((b) => b.branchId === branch.id);
      const safety = beInfo?.safetyMarginPct ?? 0;
      let breakEvenScore = 8;
      if (safety >= 30) breakEvenScore = 20;
      else if (safety >= 20) breakEvenScore = 16;
      else if (safety >= 10) breakEvenScore = 12;

      // 4) Channel Health Score (20 pts)
      let channelHealthScore = 12;
      if (storefrontPct >= 42) channelHealthScore = 20;
      else if (storefrontPct >= 30) channelHealthScore = 16;

      const totalScore = Math.min(
        100,
        profitScore + budgetDisciplineScore + breakEvenScore + channelHealthScore
      );

      return {
        branchId: branch.id,
        branchName: branch.name,
        totalScore,
        grade: scoreToGrade(totalScore),
        profitScore,
        budgetDisciplineScore,
        breakEvenScore,
        channelHealthScore,
        netMarginPct: effectiveMargin,
        storefrontPct,
        overBudgetPct,
        revenue: fin.revenue,
        netProfit: effectiveProfit,
      };
    }
  );

  const scorecard: BranchScorecardItem[] = scorecardRaw
    .sort((a, b) => b.totalScore - a.totalScore || b.netMarginPct - a.netMarginPct)
    .map((item, idx) => ({ ...item, rank: idx + 1 }));

  const avgHealthScore =
    scorecard.length > 0
      ? Math.round(
          scorecard.reduce((sum, s) => sum + s.totalScore, 0) / scorecard.length
        )
      : 0;
  const avgGrade = scoreToGrade(avgHealthScore);

  // 6. YoY / MoM Growth Pill
  let yoyGrowthPct: number | null = null;
  let growthComparisonMode: 'yoy' | 'mom' | 'none' = 'none';
  const latestMonth = selectedMonths[selectedMonths.length - 1];

  if (latestMonth) {
    const prevYearMonth = getPreviousYearMonth(latestMonth);
    const curMonthRev = effectiveTxs
      .filter(
        (t) =>
          getTxMonthYear(t) === latestMonth && getNormalizedType(t) === 'INCOME'
      )
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const prevYearRev = effectiveTxs
      .filter(
        (t) =>
          getTxMonthYear(t) === prevYearMonth &&
          getNormalizedType(t) === 'INCOME'
      )
      .reduce((s, t) => s + (Number(t.amount) || 0), 0);

    if (prevYearRev > 0 && curMonthRev > 0) {
      yoyGrowthPct = calcPctChange(curMonthRev, prevYearRev);
      growthComparisonMode = 'yoy';
    } else if (points.length >= 2) {
      const lastRev = points[points.length - 1].revenue;
      const prevRev = points[points.length - 2].revenue;
      if (prevRev > 0) {
        yoyGrowthPct = calcPctChange(lastRev, prevRev);
        growthComparisonMode = 'mom';
      }
    }
  }

  // 7. Data-Driven Executive Advisory
  const topBranch = scorecard[0];
  const lowestBranch = scorecard[scorecard.length - 1];
  const strengths: string[] = [];
  const opportunities: string[] = [];

  if (topBranch) {
    strengths.push(
      `${topBranch.branchName} ครองอันดับ 1 ด้วยคะแนน ${topBranch.totalScore}/100 (เกรด ${topBranch.grade}) อัตรากำไรสุทธิ ${topBranch.netMarginPct.toFixed(1)}%`
    );
  }
  if (topChannel) {
    strengths.push(
      `ช่องทางทำกำไรสุทธิสูงสุดคือ ${topChannel.name} รับสุทธิ ${topChannel.netTakeHomePct.toFixed(1)}% (ประมาณการ ฿${Math.round(topChannel.estimatedNetRevenue).toLocaleString()})`
    );
  }
  if (overallSafetyMarginPct >= 0) {
    strengths.push(
      `ระยะปลอดภัยภาพรวมอยู่ที่ +${overallSafetyMarginPct.toFixed(1)}% ยอดขายเฉลี่ยรายวันสูงกว่าจุดคุ้มทุน`
    );
  } else {
    opportunities.push(
      `ยอดขายเฉลี่ยรายวันต่ำกว่าจุดคุ้มทุน (${overallSafetyMarginPct.toFixed(1)}%) ควรเร่งเพิ่มยอดขายหน้าร้านและทบทวนต้นทุนคงที่ทันที`
    );
  }

  if (totalRecordedGpExpense > 0) {
    opportunities.push(
      `ต้นทุน GP สะสมในช่วงเวลานี้รวม ฿${Math.round(totalRecordedGpExpense).toLocaleString()} แนะนำกระตุ้นออเดอร์หน้าร้าน/Takeaway เพื่อเพิ่มสัดส่วนรับเงินเต็ม 100%`
    );
  }
  if (lowestBranch && lowestBranch.branchId !== topBranch?.branchId) {
    opportunities.push(
      `ติดตามประสิทธิภาพ ${lowestBranch.branchName} (กำไรสุทธิ ${lowestBranch.netMarginPct.toFixed(1)}%, เทียบงบ ${lowestBranch.overBudgetPct > 0 ? `เกิน +${lowestBranch.overBudgetPct}%` : 'อยู่ในงบ'}) เพื่อลดต้นทุนผันแปรและจัดกะให้เหมาะสม`
    );
  }
  if (periodMarginPct < TARGET_NET_MARGIN_PCT) {
    opportunities.push(
      `อัตรากำไรสุทธิรวมช่วงเวลานี้อยู่ที่ ${periodMarginPct.toFixed(1)}% ต่ำกว่าเป้าหมายขั้นต่ำ ${TARGET_NET_MARGIN_PCT}% ควรตรวจสอบหมวดวัตถุดิบ (RM) และงบการตลาด`
    );
  }

  return {
    range,
    includeCapex,
    selectedMonths,
    headline: {
      avgHealthScore,
      avgGrade,
      overallSafetyMarginPct,
      topProfitableChannel: {
        channel: topChannel?.channel ?? null,
        name: topChannel?.name ?? '-',
        netTakeHomePct: topChannel?.netTakeHomePct ?? 0,
        estimatedNetRevenue: topChannel?.estimatedNetRevenue ?? 0,
      },
      yoyGrowthPct,
      growthComparisonMode,
    },
    trendline: {
      points,
      totalRevenue,
      totalExpense,
      totalProfit,
      avgMonthlyRevenue,
      avgMonthlyProfit,
      periodMarginPct,
    },
    channelWaterfall: {
      totalRecordedGpExpense,
      channels,
    },
    breakEven: {
      branches: breakEvenBranches,
      overallSafetyMarginPct,
    },
    scorecard,
    advisory: {
      strengths,
      opportunities,
    },
  };
}
