import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BRANCH_SHAREHOLDERS,
  classifyCapexSubCategory,
} from '@/lib/pnl/constants';
import {
  BranchMeta,
  BranchShareholderInfo,
  PnlTxRecord,
  calculateCapexSummary,
  calculateExecutiveIntelligence,
  calculateExpenseBreakdown,
  calculateFinancials,
  calculateUserShare,
} from '@/lib/pnl/calculations';
import { parsePnlImportText } from '@/lib/pnl/csvParser';

describe('P&L Financial Engine — Core, Equity, Capex, Budgets & Intelligence', () => {
  it('excludes Capex from operating expense and includes oil_sales in revenue', () => {
    const txs: PnlTxRecord[] = [
      { branchId: 'b4', dateStr: '2026-10-01', type: 'INCOME', channelCode: 'storefront', amount: 100000 },
      { branchId: 'b4', dateStr: '2026-10-02', type: 'INCOME', channelCode: 'oil_sales', amount: 2500 },
      { branchId: 'b4', dateStr: '2026-10-03', type: 'EXPENSE', category: 'raw_material', amount: 30000 },
      { branchId: 'b4', dateStr: '2026-10-04', type: 'EXPENSE', category: 'rent', amount: 10000 },
      { branchId: 'b4', dateStr: '2026-10-05', type: 'EXPENSE', category: 'capex', amount: 50000, description: 'เตาทอดแก๊ส' },
    ];

    const fin = calculateFinancials(txs);
    expect(fin.revenue).toBe(102500);
    expect(fin.operatingExpense).toBe(40000);
    expect(fin.capexTotal).toBe(50000);
    expect(fin.totalExpenseWithCapex).toBe(90000);
    expect(fin.netProfit).toBe(62500);
    expect(fin.netProfitWithCapex).toBe(12500);
    expect(fin.capexCount).toBe(1);
  });

  it('enforces updated Pinklao equity (bank 10%, 5 others 18% = 100%) and proportional Capex split (not /5)', () => {
    const pkEq = DEFAULT_BRANCH_SHAREHOLDERS.pinklao;
    expect(pkEq.bank).toBe(10);
    expect(pkEq.pie).toBe(18);
    expect(pkEq.pat).toBe(18);
    expect(pkEq.krit).toBe(18);
    expect(pkEq.pon).toBe(18);
    expect(pkEq.aommyisme).toBe(18);
    const totalPct = Object.values(pkEq).reduce((a, b) => a + b, 0);
    expect(totalPct).toBe(100);

    const pinklaoShareholders: BranchShareholderInfo[] = Object.entries(pkEq).map(
      ([username, sharePercent]) => ({
        branchId: 'b4',
        userId: `u_${username}`,
        username,
        displayName: username,
        sharePercent,
      })
    );

    const capexTxs: PnlTxRecord[] = [
      { branchId: 'b4', dateStr: '2026-08-01', type: 'EXPENSE', category: 'capex', amount: 100000, description: 'ค่ามัดจำเช่าร้านเดือน08' },
      { branchId: 'b4', dateStr: '2026-08-05', type: 'EXPENSE', category: 'capex', amount: 150000, description: 'เตาทอด + ฮู้ดดูดควัน (Kitchen)' },
      { branchId: 'b4', dateStr: '2026-08-10', type: 'EXPENSE', category: 'capex', amount: 150000, description: 'ช่างต้อม เดินสายไฟ (Structure)' },
    ];

    expect(classifyCapexSubCategory('มัดจำค่าเตาทอด')).toBe('deposit'); // priority: deposit -> kitchen

    const summary = calculateCapexSummary(capexTxs, 100000, pinklaoShareholders);
    expect(summary.totalCapex).toBe(400000);
    expect(summary.paybackPct).toBe(25);
    expect(summary.remainingToPayback).toBe(300000);

    const byUser = Object.fromEntries(
      summary.shareholderContributions.map((c) => [c.username, c.contributionAmount])
    );
    // Proportional: 10% of 400k = 40k; 18% of 400k = 72k (NEVER 400k / 5 = 80k!)
    expect(byUser.bank).toBe(40000);
    expect(byUser.pie).toBe(72000);
    expect(byUser.pat).toBe(72000);
    expect(byUser.krit).toBe(72000);
    expect(byUser.pon).toBe(72000);
    expect(byUser.aommyisme).toBe(72000);
  });

  it('handles 0% shareholder equity strictly as 0 (never falls back to 100%)', () => {
    const txs: PnlTxRecord[] = [
      { branchId: 'b1', dateStr: '2026-10-01', type: 'INCOME', channelCode: 'storefront', amount: 200000 },
      { branchId: 'b1', dateStr: '2026-10-02', type: 'EXPENSE', category: 'raw_material', amount: 80000 },
    ];

    const shareholders: BranchShareholderInfo[] = [
      { branchId: 'b1', userId: 'u_pon', username: 'pon', displayName: 'Pon', sharePercent: 51 },
      { branchId: 'b1', userId: 'u_aom', username: 'aommyisme', displayName: 'Aom', sharePercent: 49 },
      { branchId: 'b1', userId: 'u_krit', username: 'krit', displayName: 'Krit', sharePercent: 0 },
    ];

    const zeroShare = calculateUserShare({
      selectedBranchId: 'b1',
      permittedBranchIds: ['b1'],
      userId: 'u_krit',
      txs,
      shareholders,
    });

    expect(zeroShare.percentage).toBe(0);
    expect(zeroShare.revenue).toBe(0);
    expect(zeroShare.expense).toBe(0);
    expect(zeroShare.profit).toBe(0);
  });

  it('computes revenue-weighted multi-branch budget % when viewing all branches', () => {
    const txs: PnlTxRecord[] = [
      // Branch A: 100k revenue, RM budget 30% -> 30k target
      { branchId: 'b1', dateStr: '2026-10-01', type: 'INCOME', channelCode: 'storefront', amount: 100000 },
      { branchId: 'b1', dateStr: '2026-10-02', type: 'EXPENSE', category: 'raw_material', amount: 32000 },
      // Branch B: 300k revenue, RM budget 20% -> 60k target
      { branchId: 'b2', dateStr: '2026-10-01', type: 'INCOME', channelCode: 'storefront', amount: 300000 },
      { branchId: 'b2', dateStr: '2026-10-02', type: 'EXPENSE', category: 'raw_material', amount: 58000 },
    ];

    const breakdown = calculateExpenseBreakdown({
      selectedBranchId: 'all',
      permittedBranchIds: ['b1', 'b2'],
      txs,
      budgetsByBranch: {
        b1: { raw_material: 30 },
        b2: { raw_material: 20 },
      },
    });

    const rmRow = breakdown.find((r) => r.category === 'raw_material');
    expect(rmRow).toBeDefined();
    // Weighted target = 30k + 60k = 90k out of 400k = 22.5% (NOT naive average 25%!)
    expect(rmRow!.budgetPct).toBe(22.5);
    expect(rmRow!.targetVal).toBe(90000);
    expect(rmRow!.actualVal).toBe(90000);
    expect(rmRow!.variance).toBe(0);
    expect(rmRow!.isOverBudget).toBe(false);
  });

  it('computes active-month Break-Even, excludes Capex, and scores real Budget Discipline in Executive Intelligence', () => {
    const branches: BranchMeta[] = [
      { id: 'b1', code: 'B1', slug: 'ladprao', name: 'ลาดพร้าว', status: 'ACTIVE' },
      { id: 'b4', code: 'B4', slug: 'pinklao', name: 'ปิ่นเกล้า', status: 'ACTIVE' },
    ];

    const allTxs: PnlTxRecord[] = [
      // B1 active across 2 months (Aug & Sep), disciplined under budget (exp = 65% of rev vs 81% default budget)
      { branchId: 'b1', dateStr: '2026-08-15', monthYear: '2026-08', type: 'INCOME', channelCode: 'storefront', amount: 200000 },
      { branchId: 'b1', dateStr: '2026-08-20', monthYear: '2026-08', type: 'EXPENSE', category: 'rent', amount: 30000 },
      { branchId: 'b1', dateStr: '2026-08-21', monthYear: '2026-08', type: 'EXPENSE', category: 'raw_material', amount: 100000 },
      { branchId: 'b1', dateStr: '2026-09-15', monthYear: '2026-09', type: 'INCOME', channelCode: 'storefront', amount: 200000 },
      { branchId: 'b1', dateStr: '2026-09-20', monthYear: '2026-09', type: 'EXPENSE', category: 'rent', amount: 30000 },
      { branchId: 'b1', dateStr: '2026-09-21', monthYear: '2026-09', type: 'EXPENSE', category: 'raw_material', amount: 100000 },

      // B4 active ONLY in Sep (1 active month!), way over budget (exp = 105% of rev vs 81% budget) + huge Capex excluded
      { branchId: 'b4', dateStr: '2026-09-15', monthYear: '2026-09', type: 'INCOME', channelCode: 'storefront', amount: 100000 },
      { branchId: 'b4', dateStr: '2026-09-20', monthYear: '2026-09', type: 'EXPENSE', category: 'rent', amount: 35000 },
      { branchId: 'b4', dateStr: '2026-09-21', monthYear: '2026-09', type: 'EXPENSE', category: 'raw_material', amount: 70000 },
      { branchId: 'b4', dateStr: '2026-09-01', monthYear: '2026-09', type: 'EXPENSE', category: 'capex', amount: 400000 },
    ];

    const intel = calculateExecutiveIntelligence({
      branches,
      allTxs,
      budgetsByBranchMonth: {},
      range: '6m',
      includeCapex: false,
      nowThaiDateStr: '2026-10-15',
    });

    // Capex must be excluded from totalExpense (130k + 130k + 105k = 365k, NOT 765k)
    expect(intel.trendline.totalExpense).toBe(365000);

    // Active-month Break-Even: B1 = 2 months, B4 = 1 month (NOT 2!)
    const beB1 = intel.breakEven.branches.find((b) => b.branchId === 'b1')!;
    const beB4 = intel.breakEven.branches.find((b) => b.branchId === 'b4')!;
    expect(beB1.activeMonths).toBe(2);
    expect(beB1.monthlyFixedCost).toBe(30000);
    expect(beB4.activeMonths).toBe(1);
    expect(beB4.monthlyFixedCost).toBe(35000);

    // Real Budget Discipline (25 pts max)
    const scB1 = intel.scorecard.find((s) => s.branchId === 'b1')!;
    const scB4 = intel.scorecard.find((s) => s.branchId === 'b4')!;
    expect(scB1.budgetDisciplineScore).toBe(25);
    expect(scB4.budgetDisciplineScore).toBe(8);
    expect(scB1.totalScore).toBeGreaterThan(scB4.totalScore);
  });
});

describe('P&L RFC-4180 CSV/TSV Bulk Importer', () => {
  it('parses quoted commas, Buddhist Era dates (2569 -> 2026), oil_sales, and auto-classifies Capex', () => {
    const csv = [
      'วันที่,สาขา,ประเภท,หมวดหมู่/ช่องทาง,จำนวนเงิน,รายละเอียด',
      '15/09/2569,ปิ่นเกล้า,รายจ่าย,วัตถุดิบ,"1,140.00","เครื่องปรุง,ไก่เนียว"',
      '2026-09-16,B3,รายรับ,oil_sales,"850.50","ขายน้ำมันใช้แล้ว"',
      '17/09/2569,pinklao,รายจ่าย,capex,"25,000","ซื้อเตาทอดแก๊ส (Kitchen)"',
    ].join('\n');

    const res = parsePnlImportText(csv);
    expect(res.format).toBe('ledger');
    expect(res.errors).toHaveLength(0);
    expect(res.validRows).toHaveLength(3);

    expect(res.validRows[0]).toMatchObject({
      branchSlug: 'pinklao',
      dateStr: '2026-09-15',
      type: 'EXPENSE',
      category: 'raw_material',
      amount: 1140,
      description: 'เครื่องปรุง,ไก่เนียว',
    });

    expect(res.validRows[1]).toMatchObject({
      branchSlug: 'muangthong',
      dateStr: '2026-09-16',
      type: 'INCOME',
      channelCode: 'oil_sales',
      amount: 850.5,
    });

    expect(res.validRows[2]).toMatchObject({
      branchSlug: 'pinklao',
      dateStr: '2026-09-17',
      type: 'EXPENSE',
      category: 'capex',
      subCategory: 'kitchen',
      amount: 25000,
    });
  });

  it('rejects unknown branches (never defaults to ladprao) and blocks daily sales channels by default', () => {
    const csv = [
      'วันที่,สาขา,ประเภท,หมวดหมู่/ช่องทาง,จำนวนเงิน,รายละเอียด',
      '15/09/2026,สาขาเชียงใหม่,รายจ่าย,วัตถุดิบ,500,ทดสอบสาขาไม่รู้จัก',
      '15/09/2026,ลาดพร้าว,รายรับ,storefront,12000,ยอดหน้าร้าน',
      '15/09/2026,ลาดพร้าว,รายรับ,grab,4500,ยอด Grab',
    ].join('\n');

    const res = parsePnlImportText(csv);
    expect(res.validRows).toHaveLength(0);
    expect(res.errors).toHaveLength(3);
    expect(res.errors[0].field).toBe('branch');
    expect(res.errors[1].field).toBe('channel');
    expect(res.errors[2].field).toBe('channel');
  });
});
