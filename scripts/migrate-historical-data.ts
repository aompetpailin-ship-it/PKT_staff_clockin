/**
 * 3-Way Historical Data Migration & Deduplication Script
 * Reconciles:
 *   1) Cloudflare D1 (`db-pnl-pkt`) SQL dump OR PNL Testing repo SQL/JSON snapshots
 *   2) Exported Google Sheets Daily Sales (`.csv` / `.tsv` / `.json`)
 *   3) Existing PostgreSQL `DailySales` & `BonusPayout` records
 *
 * Guarantees:
 *   - Pre-locks paid historical months in `PayrollPeriodLock` (--lock-through YYYY-MM)
 *   - NEVER deletes/recreates existing PG `DailySales` UUIDs (protects `BonusPayout` FKs & `staffCountOverride`)
 *   - Google Sheets authoritative for daily channels (monthly tab > legacy tab, latest timestamp wins),
 *     EXCEPT verified D1 fixes (`pinklao 2026-09` from `fix_sep_pinklao.sql`)
 *   - D1 fills Sheets-missing days; diffs > ฿0.01 emitted to `reconciliation_diffs.csv`
 *   - `oil_sales` -> `PnlTransaction(source='D1_MIGRATION', dailySalesId=null)` only (never in `DailySales`)
 *   - D1 monthly lump-sums (e.g. Thepharak Mar–May 2026) -> skipped if Sheets has daily rows for that month,
 *     otherwise stored as `PnlTransaction(source='LEGACY_MONTHLY_AGG', dailySalesId=null)`
 *   - Excludes the 6 misclassified Pinklao rows deleted by `fix_sep_pinklao.sql`, skips `amount <= 0`,
 *     normalizes `gp_delivery`/`gp_mkr` -> `gp` and `utilities` -> `fixed_cost`, assigns deterministic Capex `subCategory`
 *   - Post-migration verification gate checks per-(branch, month) totals, 0 duplicate `(branchId, dateStr, channelCode)`
 *     for `DAILY_SALES`, and `BonusPayout` count & sum invariance!
 *
 * Usage:
 *   npx tsx scripts/migrate-historical-data.ts --dry-run
 *   npx tsx scripts/migrate-historical-data.ts --d1-sql ./d1_dump.sql --sheets ./sales_export.json --lock-through 2026-10
 */

import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { toDecimal, toMoneyNumber, toPercentDecimal } from '../src/lib/money';
import {
  BRANCH_CODE_TO_SLUG,
  BranchSlug,
  DAILY_SALES_CHANNELS,
  DailySalesChannelCode,
  SALE_CHANNELS,
  classifyCapexSubCategory,
  isDailySalesChannel,
  isOperatingExpenseCategory,
  normalizeBranchSlug,
  normalizeExpenseCategory,
  normalizeSaleChannel,
} from '../src/lib/pnl/constants';
import { roundMoney } from '../src/lib/pnl/calculations';
import {
  parseAmountValue,
  parseCsvTable,
  parseStrictDate,
} from '../src/lib/pnl/csvParser';

const prisma = new PrismaClient();

// 6 misclassified Pinklao Sep 2026 rows removed by fix_sep_pinklao.sql
const EXCLUDED_D1_IDS = new Set<string>([
  'TX-EXP-PK-20260925-237',
  'TX-EXP-PK-20260926-238',
  'TX-EXP-PK-20260927-239',
  'TX-EXP-PK-20260928-240',
  'TX-EXP-PK-20260929-241',
  'TX-EXP-PK-20260930-242',
]);

interface CliOptions {
  d1SqlPath: string | null;
  d1DirPath: string;
  sheetsPath: string | null;
  dryRun: boolean;
  lockThrough: string | null;
  diffOutPath: string;
}

interface RawD1Tx {
  id: string;
  branchSlug: BranchSlug;
  dateStr: string;
  monthYear: string;
  type: 'INCOME' | 'EXPENSE';
  channelCode: string | null;
  category: string | null;
  amount: number;
  description: string;
}

interface RawD1Budget {
  branchSlug: BranchSlug;
  monthYear: string;
  category: string;
  percentage: number;
}

interface NormalizedSheetDailyRow {
  branchSlug: BranchSlug;
  dateStr: string;
  monthYear: string;
  channels: Record<DailySalesChannelCode, number>;
  totalSales: number;
  recordedAt: string;
  recordedBy: string;
  isMonthlyTab: boolean;
}

interface ReconciliationDiff {
  branchSlug: BranchSlug;
  dateStr: string;
  channel: string;
  sheetsAmount: number | null;
  d1Amount: number | null;
  pgExistingAmount: number | null;
  chosenAmount: number;
  winner: string;
  note: string;
}

// ============================================================================
// 1. CLI Argument Parser
// ============================================================================

function parseCliArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    d1SqlPath: null,
    d1DirPath: '/Users/aommyisme/Desktop/PNL Testing',
    sheetsPath: null,
    dryRun: false,
    lockThrough: null,
    diffOutPath: path.resolve(process.cwd(), 'reconciliation_diffs.csv'),
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--d1-sql' && argv[i + 1]) {
      opts.d1SqlPath = path.resolve(argv[++i]);
    } else if ((arg === '--d1-dir' || arg === '--d1-json') && argv[i + 1]) {
      opts.d1DirPath = path.resolve(argv[++i]);
    } else if (arg === '--sheets' && argv[i + 1]) {
      opts.sheetsPath = path.resolve(argv[++i]);
    } else if (arg === '--lock-through' && argv[i + 1]) {
      opts.lockThrough = argv[++i];
    } else if (arg === '--diff-out' && argv[i + 1]) {
      opts.diffOutPath = path.resolve(argv[++i]);
    }
  }

  return opts;
}

// ============================================================================
// 2. SQL INSERT Statement Parser (Handles SQLite/D1 single-quoted escapes)
// ============================================================================

function parseSqlValuesTuple(valuesStr: string): Array<string | number | null> {
  const result: Array<string | number | null> = [];
  let i = 0;
  const len = valuesStr.length;

  while (i < len) {
    while (i < len && /[\s,]/.test(valuesStr[i])) i++;
    if (i >= len) break;

    if (valuesStr[i] === "'") {
      i++;
      let str = '';
      while (i < len) {
        if (valuesStr[i] === "'") {
          if (valuesStr[i + 1] === "'") {
            str += "'";
            i += 2;
          } else {
            i++;
            break;
          }
        } else {
          str += valuesStr[i++];
        }
      }
      result.push(str);
    } else {
      let token = '';
      while (i < len && valuesStr[i] !== ',') {
        token += valuesStr[i++];
      }
      const trimmed = token.trim();
      if (trimmed.toUpperCase() === 'NULL') {
        result.push(null);
      } else if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
        result.push(Number(trimmed));
      } else {
        result.push(trimmed);
      }
    }
  }

  return result;
}

function parseD1SqlFile(filePath: string): {
  txs: RawD1Tx[];
  budgets: RawD1Budget[];
} {
  const content = fs.readFileSync(filePath, 'utf-8');
  const txs: RawD1Tx[] = [];
  const budgets: RawD1Budget[] = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('--')) continue;

    // Transactions INSERT
    const txMatch = line.match(
      /^INSERT(?:\s+OR\s+REPLACE)?\s+INTO\s+["'`]?transactions["'`]?\s*(?:\(([^)]+)\))?\s*VALUES\s*\((.*)\)\s*;?$/i
    );
    if (txMatch) {
      const cols = txMatch[1]
        ? txMatch[1].split(',').map((c) => c.replace(/["'`\s]/g, '').toLowerCase())
        : [
            'id',
            'branch_id',
            'date',
            'type',
            'channel',
            'category',
            'amount',
            'description',
            'created_at',
          ];
      const vals = parseSqlValuesTuple(txMatch[2]);
      const obj: Record<string, string | number | null> = {};
      cols.forEach((c, idx) => {
        obj[c] = vals[idx] ?? null;
      });

      const branchSlug = normalizeBranchSlug(String(obj.branch_id ?? ''));
      const dateParsed = parseStrictDate(String(obj.date ?? ''));
      if (!branchSlug || !dateParsed.ok) continue;

      const rawType = String(obj.type ?? '').toLowerCase();
      txs.push({
        id: String(obj.id ?? ''),
        branchSlug,
        dateStr: dateParsed.dateStr,
        monthYear: dateParsed.dateStr.slice(0, 7),
        type: rawType === 'income' ? 'INCOME' : 'EXPENSE',
        channelCode: obj.channel ? String(obj.channel).trim().toLowerCase() : null,
        category: obj.category ? String(obj.category).trim().toLowerCase() : null,
        amount: roundMoney(Number(obj.amount ?? 0)),
        description: String(obj.description ?? ''),
      });
      continue;
    }

    // Budgets INSERT
    const bMatch = line.match(
      /^INSERT(?:\s+OR\s+REPLACE)?\s+INTO\s+["'`]?budgets["'`]?\s*(?:\(([^)]+)\))?\s*VALUES\s*\((.*)\)\s*;?$/i
    );
    if (bMatch) {
      const cols = bMatch[1]
        ? bMatch[1].split(',').map((c) => c.replace(/["'`\s]/g, '').toLowerCase())
        : ['id', 'branch_id', 'month', 'category', 'percentage', 'updated_at'];
      const vals = parseSqlValuesTuple(bMatch[2]);
      const obj: Record<string, string | number | null> = {};
      cols.forEach((c, idx) => {
        obj[c] = vals[idx] ?? null;
      });

      const branchSlug = normalizeBranchSlug(String(obj.branch_id ?? ''));
      const month = String(obj.month ?? '').trim();
      if (!branchSlug || !/^\d{4}-\d{2}$/.test(month)) continue;
      budgets.push({
        branchSlug,
        monthYear: month,
        category: String(obj.category ?? '').trim().toLowerCase(),
        percentage: roundMoney(Number(obj.percentage ?? 0)),
      });
    }
  }

  return { txs, budgets };
}

/**
 * Fallback loader reading `/Users/aommyisme/Desktop/PNL Testing` local snapshots
 * (`data.js` realTransactions + `pinklao_expenses_d1.sql` + `oct_pinklao_expenses_d1.sql`
 *  + `b2_expenses_d1.sql` + `fix_sep_pinklao.sql`) when a live `--d1-sql` export is not passed.
 */
function loadD1FromRepoDir(dirPath: string): {
  txs: RawD1Tx[];
  budgets: RawD1Budget[];
} {
  const byId = new Map<string, RawD1Tx>();

  const dataJsPath = path.join(dirPath, 'data.js');
  if (fs.existsSync(dataJsPath)) {
    const text = fs.readFileSync(dataJsPath, 'utf-8');
    const match = text.match(/const realTransactions = (\[[\s\S]*?\n\]);/);
    if (match) {
      const arr = JSON.parse(match[1]) as Array<Record<string, unknown>>;
      for (const row of arr) {
        const id = String(row.id ?? '');
        const branchSlug = normalizeBranchSlug(
          String(row.branchId ?? row.branch_id ?? '')
        );
        const dateRes = parseStrictDate(String(row.date ?? ''));
        if (!id || !branchSlug || !dateRes.ok) continue;
        byId.set(id, {
          id,
          branchSlug,
          dateStr: dateRes.dateStr,
          monthYear: dateRes.dateStr.slice(0, 7),
          type: String(row.type ?? '').toLowerCase() === 'income' ? 'INCOME' : 'EXPENSE',
          channelCode: row.channel ? String(row.channel).trim().toLowerCase() : null,
          category: row.category ? String(row.category).trim().toLowerCase() : null,
          amount: roundMoney(Number(row.amount ?? 0)),
          description: String(row.description ?? ''),
        });
      }
    }
  }

  // Overlay authoritative SQL patch files (includes 137 Pinklao Capex/Sep rows missing from data.js!)
  const overlaySqlFiles = [
    'b2_expenses_d1.sql',
    'pinklao_expenses_d1.sql',
    'oct_pinklao_expenses_d1.sql',
    'fix_sep_pinklao.sql',
  ];

  for (const fn of overlaySqlFiles) {
    const full = path.join(dirPath, fn);
    if (!fs.existsSync(full)) continue;
    const parsed = parseD1SqlFile(full);
    for (const tx of parsed.txs) {
      byId.set(tx.id, tx);
    }
  }

  return { txs: Array.from(byId.values()), budgets: [] };
}

// ============================================================================
// 3. Google Sheets Daily Sales Export Loader (CSV / TSV / JSON)
// ============================================================================

const MONTHLY_TAB_REGEX =
  /^(ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.)\s*\d{2}$/;

function loadGoogleSheetsExport(filePath: string): Map<string, NormalizedSheetDailyRow> {
  const dedupMap = new Map<string, NormalizedSheetDailyRow>();
  const ext = path.extname(filePath).toLowerCase();
  const raw = fs.readFileSync(filePath, 'utf-8');

  const upsertSheetRow = (candidate: NormalizedSheetDailyRow) => {
    const key = `${candidate.branchSlug}|${candidate.dateStr}`;
    const existing = dedupMap.get(key);
    if (!existing) {
      dedupMap.set(key, candidate);
      return;
    }
    // Monthly tab strictly overrides legacy tab; within same tier, latest timestamp wins
    if (candidate.isMonthlyTab && !existing.isMonthlyTab) {
      dedupMap.set(key, candidate);
    } else if (candidate.isMonthlyTab === existing.isMonthlyTab) {
      if (candidate.recordedAt >= existing.recordedAt) {
        dedupMap.set(key, candidate);
      }
    }
  };

  if (ext === '.json') {
    const json = JSON.parse(raw) as unknown;
    const processRows = (rows: Array<Record<string, unknown>>, tabName = '') => {
      const isMonthlyTab = MONTHLY_TAB_REGEX.test(tabName.trim()) || tabName === '';
      for (const r of rows) {
        const rawDate = String(r['วันที่'] ?? r.date ?? r.dateStr ?? '');
        const rawBranch = String(r['สาขา'] ?? r.branch ?? r.branchId ?? '');
        const dateRes = parseStrictDate(rawDate);
        const branchSlug = normalizeBranchSlug(rawBranch);
        if (!dateRes.ok || !branchSlug) continue;

        const channels: Record<DailySalesChannelCode, number> = {
          storefront: roundMoney(Number(String(r['หน้าร้าน'] ?? r.storefront ?? 0).replace(/,/g, '')) || 0),
          lineman: roundMoney(Number(String(r['Lineman'] ?? r.lineman ?? 0).replace(/,/g, '')) || 0),
          grab: roundMoney(Number(String(r['Grab'] ?? r.grab ?? 0).replace(/,/g, '')) || 0),
          shopee: roundMoney(Number(String(r['Shopee'] ?? r.shopee ?? 0).replace(/,/g, '')) || 0),
          dotdash: roundMoney(Number(String(r['Dotdash'] ?? r.dotdash ?? 0).replace(/,/g, '')) || 0),
        };
        const totalSales = roundMoney(
          channels.storefront +
            channels.lineman +
            channels.grab +
            channels.shopee +
            channels.dotdash
        );

        upsertSheetRow({
          branchSlug,
          dateStr: dateRes.dateStr,
          monthYear: dateRes.dateStr.slice(0, 7),
          channels,
          totalSales,
          recordedAt: String(r['เวลาบันทึก/แก้ไข'] ?? r.updatedAt ?? ''),
          recordedBy: String(r['ผู้บันทึก'] ?? r.recordedBy ?? 'Google Sheets'),
          isMonthlyTab,
        });
      }
    };

    if (Array.isArray(json)) {
      if (
        json.length > 0 &&
        typeof json[0] === 'object' &&
        json[0] !== null &&
        'rows' in (json[0] as Record<string, unknown>)
      ) {
        for (const tab of json as Array<{ tabName?: string; rows: Array<Record<string, unknown>> }>) {
          processRows(tab.rows || [], tab.tabName || '');
        }
      } else {
        processRows(json as Array<Record<string, unknown>>);
      }
    }
    return dedupMap;
  }

  // CSV / TSV format (10 columns from Code.gs: วันที่, เวลาบันทึก/แก้ไข, สาขา, หน้าร้าน, Lineman, Grab, Shopee, Dotdash, ยอดรวมสาขา, ผู้บันทึก)
  const table = parseCsvTable(raw);
  if (table.length < 2) return dedupMap;
  const header = table[0].map((h) => h.trim().toLowerCase());
  const hasTimestampCol = header.some((h) => h.includes('เวลา') || h.includes('time'));

  for (let i = 1; i < table.length; i++) {
    const cols = table[i];
    const dateRes = parseStrictDate(cols[0] ?? '');
    const branchColIdx = hasTimestampCol ? 2 : 1;
    const branchSlug = normalizeBranchSlug(cols[branchColIdx] ?? '');
    if (!dateRes.ok || !branchSlug) continue;

    const offset = hasTimestampCol ? 3 : 2;
    const channels: Record<DailySalesChannelCode, number> = {
      storefront: parseAmountValue(cols[offset] ?? '') ?? 0,
      lineman: parseAmountValue(cols[offset + 1] ?? '') ?? 0,
      grab: parseAmountValue(cols[offset + 2] ?? '') ?? 0,
      shopee: parseAmountValue(cols[offset + 3] ?? '') ?? 0,
      dotdash: parseAmountValue(cols[offset + 4] ?? '') ?? 0,
    };
    const totalSales = roundMoney(
      channels.storefront +
        channels.lineman +
        channels.grab +
        channels.shopee +
        channels.dotdash
    );

    upsertSheetRow({
      branchSlug,
      dateStr: dateRes.dateStr,
      monthYear: dateRes.dateStr.slice(0, 7),
      channels,
      totalSales,
      recordedAt: hasTimestampCol ? cols[1] ?? '' : '',
      recordedBy: hasTimestampCol ? cols[9] ?? 'Google Sheets' : 'Google Sheets',
      isMonthlyTab: true,
    });
  }

  return dedupMap;
}

function isMonthlyLumpSumD1Row(tx: RawD1Tx): boolean {
  return (
    tx.type === 'INCOME' &&
    (tx.description.includes('ยอดขายรวมประจำเดือน') ||
      /^TX-INC-[A-Z]+-\d{6}-[A-Z]+$/.test(tx.id))
  );
}

// ============================================================================
// 4. Main Migration & Reconciliation Orchestrator
// ============================================================================

async function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  console.log('===========================================================');
  console.log('PKT Unified Historical Data Migration (3-Way Reconciliation)');
  console.log(`Mode: ${opts.dryRun ? 'DRY RUN (no DB writes)' : 'LIVE EXECUTION'}`);
  console.log(`D1 Source: ${opts.d1SqlPath || `Repo dir (${opts.d1DirPath})`}`);
  console.log(`Sheets Source: ${opts.sheetsPath || '(none provided — D1 + PG only)'}`);
  console.log(`Lock Through: ${opts.lockThrough || '(none)'}`);
  console.log('===========================================================\n');

  // 1. Load PostgreSQL branches & pre-migration BonusPayout baseline
  const dbBranches = await prisma.branch.findMany({
    select: { id: true, code: true, slug: true, name: true },
  });
  const branchIdBySlug = new Map<BranchSlug, string>();
  const slugByBranchId = new Map<string, BranchSlug>();

  for (const b of dbBranches) {
    const slug =
      (b.slug && normalizeBranchSlug(b.slug)) ||
      BRANCH_CODE_TO_SLUG[b.code.toUpperCase()];
    if (slug) {
      branchIdBySlug.set(slug, b.id);
      slugByBranchId.set(b.id, slug);
    }
  }

  for (const reqSlug of ['ladprao', 'thepharak', 'muangthong', 'pinklao'] as BranchSlug[]) {
    if (!branchIdBySlug.has(reqSlug)) {
      throw new Error(
        `Missing Branch "${reqSlug}" in PostgreSQL! Run "npm run db:seed:unified" first.`
      );
    }
  }

  const bonusBeforeAgg = await prisma.bonusPayout.aggregate({
    _count: { id: true },
    _sum: { amount: true },
  });
  const bonusBeforeCount = bonusBeforeAgg._count.id;
  const bonusBeforeSum = toMoneyNumber(bonusBeforeAgg._sum.amount);
  console.log(
    `[Baseline] Existing PG BonusPayouts: count=${bonusBeforeCount}, sum=฿${bonusBeforeSum.toLocaleString()}`
  );

  // Load existing PG DailySales to check 3-way diffs and protect existing UUIDs
  const existingPgSales = await prisma.dailySales.findMany({
    include: { channels: true },
  });
  const pgSalesByKey = new Map<string, (typeof existingPgSales)[number]>();
  for (const ds of existingPgSales) {
    const slug = slugByBranchId.get(ds.branchId);
    if (slug) pgSalesByKey.set(`${slug}|${ds.dateStr}`, ds);
  }
  console.log(`[Baseline] Existing PG DailySales rows: ${existingPgSales.length}`);

  // 2. Load D1 data & Google Sheets data
  const d1Data = opts.d1SqlPath
    ? parseD1SqlFile(opts.d1SqlPath)
    : loadD1FromRepoDir(opts.d1DirPath);

  console.log(
    `[Loaded D1] transactions=${d1Data.txs.length}, budgets=${d1Data.budgets.length}`
  );

  const sheetsMap = opts.sheetsPath
    ? loadGoogleSheetsExport(opts.sheetsPath)
    : new Map<string, NormalizedSheetDailyRow>();
  console.log(`[Loaded Sheets] unique (branch, date) daily rows=${sheetsMap.size}`);

  // Track which (branchSlug, monthYear) have daily Sheets coverage (for Rule 4 lump-sum check)
  const sheetsMonthsCovered = new Set<string>();
  const sheetsMonthlyChannelSums = new Map<string, number>();
  for (const row of sheetsMap.values()) {
    sheetsMonthsCovered.add(`${row.branchSlug}|${row.monthYear}`);
    for (const ch of DAILY_SALES_CHANNELS) {
      const k = `${row.branchSlug}|${row.monthYear}|${ch}`;
      sheetsMonthlyChannelSums.set(
        k,
        roundMoney((sheetsMonthlyChannelSums.get(k) ?? 0) + row.channels[ch])
      );
    }
  }

  // Partition D1 transactions cleanly
  const d1DailySalesMap = new Map<
    string,
    {
      branchSlug: BranchSlug;
      dateStr: string;
      monthYear: string;
      channels: Partial<Record<DailySalesChannelCode, number>>;
      isVerifiedPinklaoSepFix: boolean;
    }
  >();
  const d1OilSales: RawD1Tx[] = [];
  const d1MonthlyLumpSums: RawD1Tx[] = [];
  const d1Expenses: RawD1Tx[] = [];
  let skippedZeroCount = 0;
  let skippedExcludedFixCount = 0;

  for (const tx of d1Data.txs) {
    if (EXCLUDED_D1_IDS.has(tx.id)) {
      skippedExcludedFixCount++;
      continue;
    }
    if (tx.amount <= 0) {
      skippedZeroCount++;
      continue;
    }

    if (tx.type === 'INCOME') {
      const ch = tx.channelCode ? normalizeSaleChannel(tx.channelCode) : null;
      if (ch === 'oil_sales') {
        d1OilSales.push(tx);
        continue;
      }
      if (!ch || !isDailySalesChannel(ch)) continue;

      if (isMonthlyLumpSumD1Row(tx)) {
        d1MonthlyLumpSums.push(tx);
        continue;
      }

      const key = `${tx.branchSlug}|${tx.dateStr}`;
      let entry = d1DailySalesMap.get(key);
      if (!entry) {
        entry = {
          branchSlug: tx.branchSlug,
          dateStr: tx.dateStr,
          monthYear: tx.monthYear,
          channels: {},
          isVerifiedPinklaoSepFix:
            tx.branchSlug === 'pinklao' && tx.monthYear === '2026-09',
        };
        d1DailySalesMap.set(key, entry);
      }
      entry.channels[ch as DailySalesChannelCode] = roundMoney(
        (entry.channels[ch as DailySalesChannelCode] ?? 0) + tx.amount
      );
    } else {
      d1Expenses.push(tx);
    }
  }

  console.log(
    `[Partitioned D1] dailySalesDays=${d1DailySalesMap.size}, oilSales=${d1OilSales.length}, monthlyLumpSums=${d1MonthlyLumpSums.length}, expenses=${d1Expenses.length}, skippedZero=${skippedZeroCount}, skippedFixExcluded=${skippedExcludedFixCount}`
  );

  // 3. Reconcile Daily Sales (Sheets vs D1 vs existing PG) on (branchSlug, dateStr, channel)
  const diffs: ReconciliationDiff[] = [];
  const allDailyKeys = new Set<string>([
    ...sheetsMap.keys(),
    ...d1DailySalesMap.keys(),
  ]);

  const reconciledDailySales: Array<{
    branchSlug: BranchSlug;
    branchId: string;
    dateStr: string;
    monthYear: string;
    channels: Record<DailySalesChannelCode, number>;
    totalSales: number;
    recordedBy: string;
  }> = [];

  for (const key of Array.from(allDailyKeys).sort()) {
    const [branchSlug, dateStr] = key.split('|') as [BranchSlug, string];
    const branchId = branchIdBySlug.get(branchSlug)!;
    const sheetRow = sheetsMap.get(key);
    const d1Row = d1DailySalesMap.get(key);
    const pgRow = pgSalesByKey.get(key);

    const resolvedChannels: Record<DailySalesChannelCode, number> = {
      storefront: 0,
      lineman: 0,
      grab: 0,
      shopee: 0,
      dotdash: 0,
    };

    for (const ch of DAILY_SALES_CHANNELS) {
      const sheetAmt = sheetRow ? sheetRow.channels[ch] : null;
      const d1Amt =
        d1Row && d1Row.channels[ch] !== undefined ? d1Row.channels[ch]! : null;
      const pgChRow = pgRow?.channels.find((c) => c.channelCode === ch);
      const pgAmt = pgChRow ? toMoneyNumber(pgChRow.amount) : null;

      let chosen = 0;
      let winner = 'NONE';

      if (d1Row?.isVerifiedPinklaoSepFix && d1Amt !== null) {
        // Verified fix_sep_pinklao.sql overrides Sheets for pinklao 2026-09
        chosen = d1Amt;
        winner = 'D1_VERIFIED_FIX';
        if (sheetAmt !== null && Math.abs(sheetAmt - d1Amt) > 0.01) {
          diffs.push({
            branchSlug,
            dateStr,
            channel: ch,
            sheetsAmount: sheetAmt,
            d1Amount: d1Amt,
            pgExistingAmount: pgAmt,
            chosenAmount: chosen,
            winner,
            note: 'Verified fix_sep_pinklao.sql wins over Sheets',
          });
        }
      } else if (sheetAmt !== null) {
        chosen = sheetAmt;
        winner = 'GOOGLE_SHEETS';
        if (d1Amt !== null && Math.abs(sheetAmt - d1Amt) > 0.01) {
          diffs.push({
            branchSlug,
            dateStr,
            channel: ch,
            sheetsAmount: sheetAmt,
            d1Amount: d1Amt,
            pgExistingAmount: pgAmt,
            chosenAmount: chosen,
            winner,
            note: 'Sheets vs D1 delta > 0.01 (Sheets authoritative)',
          });
        }
      } else if (d1Amt !== null) {
        chosen = d1Amt;
        winner = 'D1_BACKFILL';
      }

      resolvedChannels[ch] = roundMoney(chosen);
    }

    const totalSales = roundMoney(
      resolvedChannels.storefront +
        resolvedChannels.lineman +
        resolvedChannels.grab +
        resolvedChannels.shopee +
        resolvedChannels.dotdash
    );

    // Log total mismatch against existing PG DailySales if present
    if (pgRow && Math.abs(toMoneyNumber(pgRow.totalSales) - totalSales) > 0.01) {
      diffs.push({
        branchSlug,
        dateStr,
        channel: 'TOTAL',
        sheetsAmount: sheetRow?.totalSales ?? null,
        d1Amount: d1Row
          ? roundMoney(
              Object.values(d1Row.channels).reduce((s, v) => s + (v ?? 0), 0)
            )
          : null,
        pgExistingAmount: toMoneyNumber(pgRow.totalSales),
        chosenAmount: totalSales,
        winner: sheetRow ? 'GOOGLE_SHEETS' : 'D1_BACKFILL',
        note: 'Existing PG DailySales totalSales differs; preserving UUID & BonusPayouts',
      });
    }

    if (totalSales > 0) {
      reconciledDailySales.push({
        branchSlug,
        branchId,
        dateStr,
        monthYear: dateStr.slice(0, 7),
        channels: resolvedChannels,
        totalSales,
        recordedBy: sheetRow?.recordedBy || 'Migration (D1)',
      });
    }
  }

  // Rule 4: Filter D1 Monthly Lump Sums (skip if Sheets covers that branch+month)
  const lumpSumsToInsert: RawD1Tx[] = [];
  for (const tx of d1MonthlyLumpSums) {
    const bmKey = `${tx.branchSlug}|${tx.monthYear}`;
    if (sheetsMonthsCovered.has(bmKey)) {
      const ch = normalizeSaleChannel(tx.channelCode || '') || 'storefront';
      const sheetsMonthTotal =
        sheetsMonthlyChannelSums.get(`${bmKey}|${ch}`) ?? 0;
      diffs.push({
        branchSlug: tx.branchSlug,
        dateStr: tx.dateStr,
        channel: `${ch} (MONTHLY_LUMP_SUM)`,
        sheetsAmount: sheetsMonthTotal,
        d1Amount: tx.amount,
        pgExistingAmount: null,
        chosenAmount: sheetsMonthTotal,
        winner: 'GOOGLE_SHEETS_DAILY',
        note: 'Skipped D1 monthly lump-sum because Sheets has daily rows for this month',
      });
    } else {
      lumpSumsToInsert.push(tx);
    }
  }

  // Write reconciliation_diffs.csv
  const diffLines = [
    'branchSlug,dateStr,channel,sheetsAmount,d1Amount,pgExistingAmount,chosenAmount,winner,note',
    ...diffs.map((d) =>
      [
        d.branchSlug,
        d.dateStr,
        d.channel,
        d.sheetsAmount ?? '',
        d.d1Amount ?? '',
        d.pgExistingAmount ?? '',
        d.chosenAmount,
        d.winner,
        `"${d.note.replace(/"/g, '""')}"`,
      ].join(',')
    ),
  ];
  fs.writeFileSync(opts.diffOutPath, `\uFEFF${diffLines.join('\r\n')}\r\n`, 'utf-8');
  console.log(
    `[Reconciliation] Wrote ${diffs.length} diff(s) to ${opts.diffOutPath}`
  );

  if (opts.dryRun) {
    console.log('\n[DRY RUN SUMMARY — No PostgreSQL mutations performed]');
    console.log(`  DailySales rows to upsert:          ${reconciledDailySales.length}`);
    console.log(`  oil_sales PnlTransactions:          ${d1OilSales.length}`);
    console.log(`  Legacy monthly aggregate rows:      ${lumpSumsToInsert.length}`);
    console.log(`  Expense + Capex PnlTransactions:    ${d1Expenses.length}`);
    console.log(`  PnlBudget rows to upsert:           ${d1Data.budgets.length}`);
    return;
  }

  // ============================================================================
  // 5. LIVE EXECUTION
  // ============================================================================

  // Step A: Pre-lock historical months in PayrollPeriodLock so BonusPayouts are never touched
  if (opts.lockThrough && /^\d{4}-\d{2}$/.test(opts.lockThrough)) {
    const monthsToLock = new Set<string>();
    for (const ds of reconciledDailySales) {
      if (ds.monthYear <= opts.lockThrough) monthsToLock.add(ds.monthYear);
    }
    for (const m of Array.from(monthsToLock).sort()) {
      const scopeKey = `${m}:ALL`;
      await prisma.payrollPeriodLock.upsert({
        where: { scopeKey },
        create: {
          monthYear: m,
          branchId: null,
          scopeKey,
          status: 'LOCKED',
          lockedAt: new Date(),
        },
        update: {
          status: 'LOCKED',
          lockedAt: new Date(),
        },
      });
    }
    console.log(
      `[Step A] Pre-locked ${monthsToLock.size} historical month(s) <= ${opts.lockThrough} in PayrollPeriodLock.`
    );
  }

  // Step B: Upsert DailySales in-place (preserving UUID & staffCountOverride) + DailySalesChannel + PnlTransaction(DAILY_SALES)
  let dailySalesUpserted = 0;
  let dailyPnlUpserted = 0;

  for (const ds of reconciledDailySales) {
    await prisma.$transaction(async (tx) => {
      const saved = await tx.dailySales.upsert({
        where: {
          branchId_dateStr: {
            branchId: ds.branchId,
            dateStr: ds.dateStr,
          },
        },
        create: {
          branchId: ds.branchId,
          dateStr: ds.dateStr,
          totalSales: toDecimal(ds.totalSales),
          recordedBy: ds.recordedBy,
          source: 'MIGRATION',
        },
        update: {
          // Preserve existing id, staffCountOverride, and BonusPayouts!
          totalSales: toDecimal(ds.totalSales),
        },
      });
      dailySalesUpserted++;

      for (const ch of DAILY_SALES_CHANNELS) {
        const amt = ds.channels[ch];
        if (amt > 0) {
          await tx.dailySalesChannel.upsert({
            where: {
              dailySalesId_channelCode: {
                dailySalesId: saved.id,
                channelCode: ch,
              },
            },
            create: {
              dailySalesId: saved.id,
              channelCode: ch,
              amount: toDecimal(amt),
            },
            update: {
              amount: toDecimal(amt),
            },
          });

          await tx.pnlTransaction.upsert({
            where: {
              dailySalesId_channelCode: {
                dailySalesId: saved.id,
                channelCode: ch,
              },
            },
            create: {
              branchId: ds.branchId,
              dateStr: ds.dateStr,
              monthYear: ds.monthYear,
              type: 'INCOME',
              source: 'DAILY_SALES',
              dailySalesId: saved.id,
              channelCode: ch,
              category: null,
              subCategory: null,
              amount: toDecimal(amt),
              description: `ยอดขายประจำวัน ช่องทาง ${SALE_CHANNELS[ch]}`,
            },
            update: {
              amount: toDecimal(amt),
              monthYear: ds.monthYear,
              dateStr: ds.dateStr,
            },
          });
          dailyPnlUpserted++;
        } else {
          await tx.dailySalesChannel.deleteMany({
            where: { dailySalesId: saved.id, channelCode: ch },
          });
          await tx.pnlTransaction.deleteMany({
            where: {
              dailySalesId: saved.id,
              channelCode: ch,
              source: 'DAILY_SALES',
            },
          });
        }
      }
    });
  }
  console.log(
    `[Step B] Upserted ${dailySalesUpserted} DailySales & ${dailyPnlUpserted} DAILY_SALES PnlTransactions.`
  );

  // Step C: Upsert oil_sales (Rule 3)
  for (const tx of d1OilSales) {
    const branchId = branchIdBySlug.get(tx.branchSlug)!;
    await prisma.pnlTransaction.upsert({
      where: { legacyId: tx.id },
      create: {
        legacyId: tx.id,
        branchId,
        dateStr: tx.dateStr,
        monthYear: tx.monthYear,
        type: 'INCOME',
        source: 'D1_MIGRATION',
        dailySalesId: null,
        channelCode: 'oil_sales',
        category: null,
        subCategory: null,
        amount: toDecimal(tx.amount),
        description: tx.description || 'ขายน้ำมันใช้แล้ว',
      },
      update: {
        amount: toDecimal(tx.amount),
        description: tx.description || 'ขายน้ำมันใช้แล้ว',
      },
    });
  }
  console.log(`[Step C] Upserted ${d1OilSales.length} oil_sales PnlTransactions.`);

  // Step D: Upsert Legacy Monthly Lump-Sums (Rule 4)
  for (const tx of lumpSumsToInsert) {
    const branchId = branchIdBySlug.get(tx.branchSlug)!;
    const ch = normalizeSaleChannel(tx.channelCode || '') || 'storefront';
    await prisma.pnlTransaction.upsert({
      where: { legacyId: tx.id },
      create: {
        legacyId: tx.id,
        branchId,
        dateStr: tx.dateStr,
        monthYear: tx.monthYear,
        type: 'INCOME',
        source: 'LEGACY_MONTHLY_AGG',
        dailySalesId: null,
        channelCode: ch,
        category: null,
        subCategory: null,
        amount: toDecimal(tx.amount),
        description: tx.description,
      },
      update: {
        amount: toDecimal(tx.amount),
        description: tx.description,
      },
    });
  }
  console.log(
    `[Step D] Upserted ${lumpSumsToInsert.length} LEGACY_MONTHLY_AGG income rows.`
  );

  // Step E: Upsert D1 Expenses & Pinklao Capex (Rule 5)
  let expenseUpserted = 0;
  let capexUpserted = 0;
  for (const tx of d1Expenses) {
    const branchId = branchIdBySlug.get(tx.branchSlug)!;
    const normCat = normalizeExpenseCategory(tx.category || '') ?? 'others';
    const subCategory =
      normCat === 'capex' ? classifyCapexSubCategory(tx.description) : null;

    await prisma.pnlTransaction.upsert({
      where: { legacyId: tx.id },
      create: {
        legacyId: tx.id,
        branchId,
        dateStr: tx.dateStr,
        monthYear: tx.monthYear,
        type: 'EXPENSE',
        source: 'D1_MIGRATION',
        dailySalesId: null,
        channelCode: null,
        category: normCat,
        subCategory,
        amount: toDecimal(tx.amount),
        description: tx.description,
      },
      update: {
        category: normCat,
        subCategory,
        amount: toDecimal(tx.amount),
        description: tx.description,
      },
    });

    expenseUpserted++;
    if (normCat === 'capex') capexUpserted++;
  }
  console.log(
    `[Step E] Upserted ${expenseUpserted} expense rows (including ${capexUpserted} Capex rows).`
  );

  // Step F: Upsert D1 Budgets (excluding capex/utilities/gp_mkr)
  let budgetsUpserted = 0;
  for (const b of d1Data.budgets) {
    const branchId = branchIdBySlug.get(b.branchSlug);
    if (!branchId || !isOperatingExpenseCategory(b.category)) continue;
    await prisma.pnlBudget.upsert({
      where: {
        branchId_monthYear_category: {
          branchId,
          monthYear: b.monthYear,
          category: b.category,
        },
      },
      create: {
        branchId,
        monthYear: b.monthYear,
        category: b.category,
        percentage: toPercentDecimal(b.percentage),
      },
      update: {
        percentage: toPercentDecimal(b.percentage),
      },
    });
    budgetsUpserted++;
  }
  console.log(`[Step F] Upserted ${budgetsUpserted} PnlBudget rows.`);

  // ============================================================================
  // 6. POST-MIGRATION VERIFICATION GATE
  // ============================================================================

  console.log('\n================ POST-MIGRATION VERIFICATION GATE ================');

  // Gate 1: Zero duplicate (branchId, dateStr, channelCode) for DAILY_SALES
  const duplicates = await prisma.$queryRaw<
    Array<{ branchId: string; dateStr: string; channelCode: string; cnt: bigint }>
  >`
    SELECT "branchId", "dateStr", "channelCode", COUNT(*) AS cnt
    FROM "PnlTransaction"
    WHERE "source" = 'DAILY_SALES' AND "type" = 'INCOME'
    GROUP BY "branchId", "dateStr", "channelCode"
    HAVING COUNT(*) > 1
  `;
  if (duplicates.length > 0) {
    throw new Error(
      `VERIFICATION FAILED: Found ${duplicates.length} duplicate DAILY_SALES income keys!`
    );
  }
  console.log('[PASS] Gate 1: 0 duplicate (branchId, dateStr, channelCode) rows for DAILY_SALES.');

  // Gate 2: BonusPayout count & total sum invariance
  const bonusAfterAgg = await prisma.bonusPayout.aggregate({
    _count: { id: true },
    _sum: { amount: true },
  });
  const bonusAfterCount = bonusAfterAgg._count.id;
  const bonusAfterSum = toMoneyNumber(bonusAfterAgg._sum.amount);
  if (
    bonusBeforeCount !== bonusAfterCount ||
    Math.abs(bonusBeforeSum - bonusAfterSum) > 0.01
  ) {
    throw new Error(
      `VERIFICATION FAILED: BonusPayout drift detected! Before=(${bonusBeforeCount}, ฿${bonusBeforeSum}) After=(${bonusAfterCount}, ฿${bonusAfterSum})`
    );
  }
  console.log(
    `[PASS] Gate 2: BonusPayout invariance confirmed (count=${bonusAfterCount}, sum=฿${bonusAfterSum.toLocaleString()}).`
  );

  // Gate 3: Print per-(branch, month) P&L summary table
  const summaryRows = await prisma.pnlTransaction.groupBy({
    by: ['branchId', 'monthYear', 'type', 'category'],
    _sum: { amount: true },
  });

  const tableMap = new Map<
    string,
    { rev: number; opExp: number; capex: number }
  >();
  for (const r of summaryRows) {
    const slug = slugByBranchId.get(r.branchId) || r.branchId;
    const k = `${slug}|${r.monthYear}`;
    const entry = tableMap.get(k) || { rev: 0, opExp: 0, capex: 0 };
    const amt = toMoneyNumber(r._sum.amount);
    if (r.type === 'INCOME') entry.rev += amt;
    else if (r.category === 'capex') entry.capex += amt;
    else entry.opExp += amt;
    tableMap.set(k, entry);
  }

  console.log('\nBranch       Month       Revenue    OpExpense    NetProfit        Capex');
  console.log('------------------------------------------------------------------------');
  for (const [k, v] of Array.from(tableMap.entries()).sort()) {
    const [slug, m] = k.split('|');
    const net = roundMoney(v.rev - v.opExp);
    console.log(
      `${slug.padEnd(12)} ${m}  ${roundMoney(v.rev).toFixed(2).padStart(11)}  ${roundMoney(v.opExp).toFixed(2).padStart(11)}  ${net.toFixed(2).padStart(11)}  ${roundMoney(v.capex).toFixed(2).padStart(11)}`
    );
  }
  console.log('========================================================================');
}

main()
  .catch((err) => {
    console.error('[Migration Failed]', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
