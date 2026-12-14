/**
 * Client-side TypeScript interfaces matching all /api/pnl/* JSON responses.
 */

import type {
  BranchMatrixItem,
  CapexSummary,
  ChannelBreakdownItem,
  ExecutiveIntelligenceResult,
  ExpenseBreakdownItem,
  FinancialSummary,
  GrowthMetrics,
  ShareholderSplitRow,
  UserShareSummary,
} from '@/lib/pnl/calculations';
import type { OperatingExpenseCategoryCode } from '@/lib/pnl/constants';

export interface AuthSessionUser {
  id: string;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'PARTNER';
  mustChangePassword: boolean;
  permittedBranchIds: string[];
  permittedBranchSlugs: string[];
}

export interface PnlBranchOption {
  id: string;
  code: string;
  slug: string;
  name: string;
  status: string;
}

export interface DashboardApiData {
  monthYear: string;
  selectedBranchId: string;
  selectedBranch: PnlBranchOption | null;
  branches: PnlBranchOption[];
  user: {
    id: string;
    username: string;
    displayName: string;
    role: 'ADMIN' | 'PARTNER';
  };
  financials: FinancialSummary;
  growth: GrowthMetrics;
  userShare: UserShareSummary;
  shareholderSplit: ShareholderSplitRow[];
  branchMatrix: BranchMatrixItem[];
  channels: ChannelBreakdownItem[];
  expenseBreakdown: ExpenseBreakdownItem[];
  capexSummary: CapexSummary | null;
  insights: {
    overallStatus: 'strong' | 'watch' | 'loss';
    topBranch: BranchMatrixItem | null;
    topExpense: ExpenseBreakdownItem | null;
  };
}

export interface BudgetCategoryItem {
  category: OperatingExpenseCategoryCode;
  categoryName: string;
  budgetPct: number;
  actualVal: number;
  targetVal: number;
  variance: number;
}

export interface BudgetsApiData {
  monthYear: string;
  selectedBranchId: string;
  selectedBranch: PnlBranchOption | null;
  canEdit: boolean;
  referenceRevenue: number;
  originalProfit: number;
  totalBudgetPct: number;
  expectedMinMarginPct: number;
  categoryBudgets: Record<OperatingExpenseCategoryCode, number>;
  actualsByCategory: Record<OperatingExpenseCategoryCode, number>;
  items: BudgetCategoryItem[];
}

export interface PnlTransactionItem {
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

export interface TransactionsApiData {
  items: PnlTransactionItem[];
  pagination: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
  summary: {
    totalIncome: number;
    totalOperatingExpense: number;
    totalCapex: number;
  };
  canEdit: boolean;
}

export interface ImportPreviewRow {
  rowNumber: number;
  branchSlug: string;
  branchName: string;
  dateStr: string;
  monthYear: string;
  type: 'INCOME' | 'EXPENSE';
  channelCode: string | null;
  category: string | null;
  subCategory: string | null;
  amount: number;
  description: string;
}

export interface ImportErrorItem {
  rowNumber: number;
  field?: string;
  message: string;
  rawLine?: string;
}

export interface ImportDryRunData {
  dryRun: true;
  format: 'matrix' | 'ledger';
  totalDataRows: number;
  validCount: number;
  errorCount: number;
  previewRows: ImportPreviewRow[];
  errors: ImportErrorItem[];
}

export interface ImportCommitData {
  dryRun: false;
  format: 'matrix' | 'ledger';
  insertedCount: number;
  errorCount: number;
  errors: ImportErrorItem[];
}

export interface CapexApiData {
  selectedBranchId: string;
  selectedBranch: PnlBranchOption | null;
  summary: CapexSummary;
  items: PnlTransactionItem[];
}

export interface IntelligenceApiData extends ExecutiveIntelligenceResult {
  selectedBranchId: string;
  selectedBranch: PnlBranchOption | null;
  branches: PnlBranchOption[];
}

export interface MonthsApiData {
  currentMonth: string;
  months: string[];
}
