/**
 * Pure RFC-4180 CSV/TSV Parser, Validator, and Exporter for P&L Transactions.
 * Zero external runtime dependencies — handles quoted commas ("1,140.00", "เครื่องปรุง,ไก่เนียว"),
 * escaped quotes (""), UTF-8 BOM, TSV copy-paste from Excel/Google Sheets,
 * Thai DD/MM/YYYY & Buddhist Era (2569 -> 2026) dates, and both Matrix & Ledger layouts.
 */

import {
  BranchSlug,
  CapexSubCategoryCode,
  EXPENSE_CATEGORIES,
  ExpenseCategoryCode,
  SALE_CHANNELS,
  SaleChannelCode,
  classifyCapexSubCategory,
  isDailySalesChannel,
  normalizeBranchSlug,
  normalizeExpenseCategory,
  normalizeSaleChannel,
} from './constants';
import { roundMoney } from './calculations';

export interface ParsedPnlImportRow {
  rowNumber: number;
  branchSlug: BranchSlug;
  dateStr: string;
  monthYear: string;
  type: 'INCOME' | 'EXPENSE';
  channelCode: SaleChannelCode | null;
  category: ExpenseCategoryCode | null;
  subCategory: CapexSubCategoryCode | null;
  amount: number;
  description: string;
}

export interface CsvRowError {
  rowNumber: number;
  field?: string;
  message: string;
  rawLine?: string;
}

export interface ParseImportOptions {
  /** Restrict import strictly to the user's permitted branch slugs. */
  allowedBranchSlugs?: readonly BranchSlug[];
  /**
   * Default `false`: blocks daily sales channels (`storefront|lineman|grab|shopee|dotdash`)
   * so daily sales must go through `/sales` (preventing duplicate income rows).
   * Migration scripts may explicitly pass `true`.
   */
  allowDailySalesChannels?: boolean;
}

export interface ParseImportResult {
  format: 'matrix' | 'ledger';
  validRows: ParsedPnlImportRow[];
  errors: CsvRowError[];
  totalDataRows: number;
}

// ============================================================================
// 1. RFC-4180 Tokenizer (Supports Quotes, Commas inside Quotes, TSV & CSV)
// ============================================================================

function detectDelimiter(text: string): ',' | '\t' {
  // Inspect first non-empty line outside of quotes
  const firstLineEnd = text.search(/\r?\n/);
  const firstLine = firstLineEnd === -1 ? text : text.slice(0, firstLineEnd);

  let inQuotes = false;
  let tabs = 0;
  let commas = 0;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === '\t') tabs++;
      else if (ch === ',') commas++;
    }
  }

  return tabs > 0 && tabs >= commas ? '\t' : ',';
}

/**
 * Parses CSV or TSV text into a 2D array of trimmed strings while preserving
 * quoted commas (`"1,140.00"`, `"เครื่องปรุง,ไก่เนียว"`) and escaped quotes (`""`).
 */
export function parseCsvTable(rawText: string): string[][] {
  const cleaned = (rawText || '').replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];

  const delimiter = detectDelimiter(cleaned);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (next === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"' && currentField.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && next === '\n') {
        i++;
      }
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  // Final row
  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

// ============================================================================
// 2. Strict Date & Amount Parsers
// ============================================================================

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 2020 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function normalizeYear(rawYear: number): number {
  // Buddhist Era 4-digit (e.g., 2569 -> 2026)
  if (rawYear >= 2500 && rawYear <= 2650) {
    return rawYear - 543;
  }
  // 2-digit year: >=50 treated as Thai BE short (e.g., 69 -> 2569 -> 2026), else 20xx
  if (rawYear >= 0 && rawYear < 100) {
    return rawYear >= 50 ? 2500 + rawYear - 543 : 2000 + rawYear;
  }
  return rawYear;
}

/**
 * Strictly parses ISO (`YYYY-MM-DD`, `YYYY/MM/DD`) and Thai (`DD/MM/YYYY`, `DD/MM/YY`, BE years).
 * Rejects invalid calendar dates (e.g., `2026-15-03` from US M/D/YYYY confusion).
 */
export function parseStrictDate(
  rawDate: string
): { ok: true; dateStr: string } | { ok: false; error: string } {
  const cleaned = (rawDate || '').trim().replace(/\s+/g, '');
  if (!cleaned) {
    return { ok: false, error: 'ไม่พบวันที่' };
  }

  // ISO: YYYY-MM-DD or YYYY/MM/DD (also supports BE YYYY like 2569-09-15)
  const isoMatch = cleaned.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (isoMatch) {
    const year = normalizeYear(parseInt(isoMatch[1], 10));
    const month = parseInt(isoMatch[2], 10);
    const day = parseInt(isoMatch[3], 10);
    if (!isValidCalendarDate(year, month, day)) {
      return { ok: false, error: `วันที่ไม่ถูกต้อง: "${rawDate}"` };
    }
    return {
      ok: true,
      dateStr: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }

  // Thai/D-M-Y: DD/MM/YY or DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = normalizeYear(parseInt(dmyMatch[3], 10));
    if (!isValidCalendarDate(year, month, day)) {
      return {
        ok: false,
        error: `วันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD หรือ DD/MM/YYYY): "${rawDate}"`,
      };
    }
    return {
      ok: true,
      dateStr: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    };
  }

  return {
    ok: false,
    error: `รูปแบบวันที่ไม่รองรับ: "${rawDate}" (ใช้ YYYY-MM-DD หรือ DD/MM/YYYY)`,
  };
}

export function parseAmountValue(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[,\s฿]/g, '').trim();
  if (!cleaned) return null;
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return roundMoney(num);
}

// ============================================================================
// 3. Matrix & Ledger Import Parser
// ============================================================================

function isNoteHeader(colName: string): boolean {
  const s = colName.trim().toLowerCase();
  return (
    s === 'หมายเหตุ' ||
    s === 'รายละเอียด' ||
    s === 'คำอธิบาย' ||
    s === 'note' ||
    s === 'notes' ||
    s === 'description' ||
    s === 'desc' ||
    s === 'remark' ||
    s === 'remarks'
  );
}

function isHeaderRow(row: readonly string[]): boolean {
  const joined = row.join(' ').toLowerCase();
  return /date|วันที่|branch|สาขา|ประเภท|หมวด|ช่องทาง|หน้าร้าน|lineman|grab|shopee|วัตถุดิบ|rm|labor|rent|marketing|packaging|fixed|capex|จำนวนเงิน|amount/i.test(
    joined
  );
}

function isMatrixHeader(headerCols: readonly string[]): boolean {
  if (headerCols.length <= 3) return false;
  // A Ledger header has explicit type/category/amount columns instead of per-category columns
  const hasLedgerSignature = headerCols.some((c) =>
    /^(ประเภท|type|จำนวนเงิน|amount|หมวดหมู่.*ช่องทาง|category)$/i.test(c.trim())
  );
  if (hasLedgerSignature) return false;

  let recognizedDataCols = 0;
  for (let i = 2; i < headerCols.length; i++) {
    const col = headerCols[i];
    if (isNoteHeader(col)) continue;
    if (normalizeExpenseCategory(col) || normalizeSaleChannel(col)) {
      recognizedDataCols++;
    }
  }
  return recognizedDataCols >= 2;
}

function isExplicitExpenseType(str: string): boolean {
  const s = (str || '').trim().toLowerCase();
  return s.includes('จ่าย') || s.includes('exp') || s === 'รายจ่าย' || s === 'expense';
}

function isExplicitIncomeType(str: string): boolean {
  const s = (str || '').trim().toLowerCase();
  return s.includes('รับ') || s.includes('inc') || s === 'รายรับ' || s === 'income';
}

/**
 * Parses CSV/TSV text (Matrix or Ledger format) into validated P&L rows + detailed errors.
 */
export function parsePnlImportText(
  rawText: string,
  options: ParseImportOptions = {}
): ParseImportResult {
  const { allowedBranchSlugs, allowDailySalesChannels = false } = options;
  const table = parseCsvTable(rawText);
  if (table.length === 0) {
    return { format: 'ledger', validRows: [], errors: [], totalDataRows: 0 };
  }

  const firstRow = table[0];
  const hasHeader = isHeaderRow(firstRow);
  const startIdx = hasHeader ? 1 : 0;
  const matrixMode = hasHeader && isMatrixHeader(firstRow);

  const validRows: ParsedPnlImportRow[] = [];
  const errors: CsvRowError[] = [];
  const totalDataRows = Math.max(0, table.length - startIdx);

  if (matrixMode) {
    const headerCols = firstRow;
    const noteColIndices = new Set<number>();
    const colMappings: Array<{
      index: number;
      header: string;
      kind: 'expense' | 'income' | 'unknown';
      expenseCategory: ExpenseCategoryCode | null;
      saleChannel: SaleChannelCode | null;
    }> = [];

    for (let c = 2; c < headerCols.length; c++) {
      const h = headerCols[c];
      if (!h) continue;
      if (isNoteHeader(h)) {
        noteColIndices.add(c);
        continue;
      }
      const expCat = normalizeExpenseCategory(h);
      if (expCat) {
        colMappings.push({
          index: c,
          header: h,
          kind: 'expense',
          expenseCategory: expCat,
          saleChannel: null,
        });
        continue;
      }
      const saleCh = normalizeSaleChannel(h);
      if (saleCh) {
        colMappings.push({
          index: c,
          header: h,
          kind: 'income',
          expenseCategory: null,
          saleChannel: saleCh,
        });
        continue;
      }
      colMappings.push({
        index: c,
        header: h,
        kind: 'unknown',
        expenseCategory: null,
        saleChannel: null,
      });
    }

    for (let i = startIdx; i < table.length; i++) {
      const cols = table[i];
      const rowNumber = i + 1;
      if (cols.length < 3) {
        errors.push({
          rowNumber,
          message: 'จำนวนคอลัมน์ไม่ครบ (ต้องมีอย่างน้อย วันที่, สาขา, และยอดเงิน)',
          rawLine: cols.join(', '),
        });
        continue;
      }

      const dateRes = parseStrictDate(cols[0] ?? '');
      if (!dateRes.ok) {
        errors.push({ rowNumber, field: 'date', message: dateRes.error });
        continue;
      }

      const branchSlug = normalizeBranchSlug(cols[1] ?? '');
      if (!branchSlug) {
        errors.push({
          rowNumber,
          field: 'branch',
          message: `ไม่รู้จักสาขา "${cols[1] ?? ''}" (รองรับ: ลาดพร้าว/B1, เทพรักษ์/B2, เมืองทอง/B3, ปิ่นเกล้า/B4)`,
        });
        continue;
      }
      if (allowedBranchSlugs && !allowedBranchSlugs.includes(branchSlug)) {
        errors.push({
          rowNumber,
          field: 'branch',
          message: `ไม่มีสิทธิ์นำเข้าข้อมูลสาขา "${branchSlug}"`,
        });
        continue;
      }

      const rowNote = Array.from(noteColIndices)
        .map((idx) => cols[idx] ?? '')
        .filter(Boolean)
        .join(' | ');

      for (const colMap of colMappings) {
        const rawCell = cols[colMap.index] ?? '';
        if (!rawCell) continue;

        const amount = parseAmountValue(rawCell);
        if (amount === null) {
          errors.push({
            rowNumber,
            field: colMap.header,
            message: `ค่าในคอลัมน์ "${colMap.header}" ไม่ใช่ตัวเลข: "${rawCell}"`,
          });
          continue;
        }
        if (amount <= 0) continue; // Ignore 0 cells in matrix layout

        if (colMap.kind === 'unknown') {
          errors.push({
            rowNumber,
            field: colMap.header,
            message: `ไม่รู้จักหัวคอลัมน์ "${colMap.header}"`,
          });
          continue;
        }

        if (colMap.kind === 'income' && colMap.saleChannel) {
          if (
            !allowDailySalesChannels &&
            isDailySalesChannel(colMap.saleChannel)
          ) {
            errors.push({
              rowNumber,
              field: colMap.header,
              message: `ช่องทาง "${SALE_CHANNELS[colMap.saleChannel]}" เป็นยอดขายประจำวัน กรุณาบันทึกผ่านหน้าลงยอดขาย (/sales) เพื่อป้องกันข้อมูลซ้ำซ้อน`,
            });
            continue;
          }

          validRows.push({
            rowNumber,
            branchSlug,
            dateStr: dateRes.dateStr,
            monthYear: dateRes.dateStr.slice(0, 7),
            type: 'INCOME',
            channelCode: colMap.saleChannel,
            category: null,
            subCategory: null,
            amount,
            description:
              rowNote ||
              `รายรับ ${SALE_CHANNELS[colMap.saleChannel]} (นำเข้า CSV)`,
          });
        } else if (colMap.kind === 'expense' && colMap.expenseCategory) {
          const desc =
            rowNote ||
            `รายจ่าย ${EXPENSE_CATEGORIES[colMap.expenseCategory]} (นำเข้า CSV)`;
          validRows.push({
            rowNumber,
            branchSlug,
            dateStr: dateRes.dateStr,
            monthYear: dateRes.dateStr.slice(0, 7),
            type: 'EXPENSE',
            channelCode: null,
            category: colMap.expenseCategory,
            subCategory:
              colMap.expenseCategory === 'capex'
                ? classifyCapexSubCategory(desc)
                : null,
            amount,
            description: desc,
          });
        }
      }
    }

    return { format: 'matrix', validRows, errors, totalDataRows };
  }

  // Ledger mode (row-by-row)
  for (let i = startIdx; i < table.length; i++) {
    const cols = table[i];
    const rowNumber = i + 1;
    if (cols.length < 4) {
      errors.push({
        rowNumber,
        message:
          'จำนวนคอลัมน์ไม่ครบ (รูปแบบบัญชี: วันที่, สาขา, ประเภท, หมวดหมู่/ช่องทาง, จำนวนเงิน, รายละเอียด)',
        rawLine: cols.join(', '),
      });
      continue;
    }

    const dateRes = parseStrictDate(cols[0] ?? '');
    if (!dateRes.ok) {
      errors.push({ rowNumber, field: 'date', message: dateRes.error });
      continue;
    }

    const branchSlug = normalizeBranchSlug(cols[1] ?? '');
    if (!branchSlug) {
      errors.push({
        rowNumber,
        field: 'branch',
        message: `ไม่รู้จักสาขา "${cols[1] ?? ''}" (รองรับ: ลาดพร้าว/B1, เทพรักษ์/B2, เมืองทอง/B3, ปิ่นเกล้า/B4)`,
      });
      continue;
    }
    if (allowedBranchSlugs && !allowedBranchSlugs.includes(branchSlug)) {
      errors.push({
        rowNumber,
        field: 'branch',
        message: `ไม่มีสิทธิ์นำเข้าข้อมูลสาขา "${branchSlug}"`,
      });
      continue;
    }

    const amtCol4 = parseAmountValue(cols[4] ?? '');
    const amtCol3 = parseAmountValue(cols[3] ?? '');

    let rawType = '';
    let rawCatOrChannel = '';
    let amount: number | null = null;
    let description = '';

    if (amtCol4 !== null) {
      // 6-col: Date, Branch, Type, Category/Channel, Amount, Description
      rawType = cols[2] ?? '';
      rawCatOrChannel = cols[3] ?? '';
      amount = amtCol4;
      description = cols.slice(5).join(', ').trim();
    } else if (amtCol3 !== null) {
      // 5-col: Date, Branch, Category/Channel, Amount, Description
      rawCatOrChannel = cols[2] ?? '';
      amount = amtCol3;
      description = cols.slice(4).join(', ').trim();
    } else {
      errors.push({
        rowNumber,
        field: 'amount',
        message: `ไม่พบจำนวนเงินที่ถูกต้องในแถวนี้: "${cols.join(', ')}"`,
      });
      continue;
    }

    if (amount <= 0) {
      errors.push({
        rowNumber,
        field: 'amount',
        message: `จำนวนเงินต้องมากกว่า 0 (พบ ${amount})`,
      });
      continue;
    }

    // Determine type & category/channel strictly
    const matchedExp = normalizeExpenseCategory(rawCatOrChannel);
    const matchedCh = normalizeSaleChannel(rawCatOrChannel);

    let resolvedType: 'INCOME' | 'EXPENSE' | null = null;
    if (isExplicitExpenseType(rawType)) {
      resolvedType = 'EXPENSE';
    } else if (isExplicitIncomeType(rawType)) {
      resolvedType = 'INCOME';
    } else if (matchedExp && !matchedCh) {
      resolvedType = 'EXPENSE';
    } else if (matchedCh && !matchedExp) {
      resolvedType = 'INCOME';
    }

    if (!resolvedType) {
      errors.push({
        rowNumber,
        field: 'category',
        message: `ไม่สามารถระบุประเภท/หมวดหมู่ได้จาก "${rawType || rawCatOrChannel}"`,
      });
      continue;
    }

    if (resolvedType === 'INCOME') {
      const channel = matchedCh;
      if (!channel) {
        errors.push({
          rowNumber,
          field: 'channel',
          message: `ไม่รู้จักช่องทางรายรับ "${rawCatOrChannel}" (สำหรับรายรับพิเศษใน P&L รองรับ: ขายน้ำมัน / oil_sales)`,
        });
        continue;
      }
      if (!allowDailySalesChannels && isDailySalesChannel(channel)) {
        errors.push({
          rowNumber,
          field: 'channel',
          message: `ช่องทาง "${SALE_CHANNELS[channel]}" เป็นยอดขายประจำวัน กรุณาบันทึกผ่านหน้าลงยอดขาย (/sales) เพื่อป้องกันข้อมูลซ้ำซ้อน`,
        });
        continue;
      }

      validRows.push({
        rowNumber,
        branchSlug,
        dateStr: dateRes.dateStr,
        monthYear: dateRes.dateStr.slice(0, 7),
        type: 'INCOME',
        channelCode: channel,
        category: null,
        subCategory: null,
        amount,
        description: description || `รายรับ ${SALE_CHANNELS[channel]}`,
      });
    } else {
      const category = matchedExp;
      if (!category) {
        errors.push({
          rowNumber,
          field: 'category',
          message: `ไม่รู้จักหมวดหมู่รายจ่าย "${rawCatOrChannel}" (รองรับ: RM, Labor cost, Renting, Marketing, Packaging, GP, Fixed cost, etc., Capex)`,
        });
        continue;
      }

      const desc = description || `รายจ่าย ${EXPENSE_CATEGORIES[category]}`;
      validRows.push({
        rowNumber,
        branchSlug,
        dateStr: dateRes.dateStr,
        monthYear: dateRes.dateStr.slice(0, 7),
        type: 'EXPENSE',
        channelCode: null,
        category,
        subCategory:
          category === 'capex' ? classifyCapexSubCategory(desc) : null,
        amount,
        description: desc,
      });
    }
  }

  return { format: 'ledger', validRows, errors, totalDataRows };
}

// ============================================================================
// 4. UTF-8 BOM RFC-4180 CSV Exporter & Import Templates
// ============================================================================

export interface CsvExportRow {
  id: string;
  dateStr: string;
  branchName: string;
  type: 'INCOME' | 'EXPENSE';
  source: string;
  categoryOrChannelLabel: string;
  amount: number;
  description: string;
}

/**
 * Escapes a single CSV field per RFC-4180 and neutralizes Excel formula injection.
 */
function escapeCsvCell(value: string | number | null | undefined): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value.toFixed(2) : '0.00';
  }
  let str = String(value ?? '');
  // Neutralize spreadsheet formula injection (=, +, -, @ at start)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateCsvExport(rows: readonly CsvExportRow[]): string {
  const header = [
    'ID',
    'วันที่',
    'สาขา',
    'ประเภทธุรกรรม',
    'แหล่งที่มา',
    'หมวดหมู่/ช่องทาง',
    'จำนวนเงิน (บาท)',
    'คำอธิบายเพิ่มเติม',
  ];

  const lines = [header.map(escapeCsvCell).join(',')];

  for (const row of rows) {
    const typeLabel = row.type === 'INCOME' ? 'รายรับ' : 'รายจ่าย';
    lines.push(
      [
        escapeCsvCell(row.id),
        escapeCsvCell(row.dateStr),
        escapeCsvCell(row.branchName),
        escapeCsvCell(typeLabel),
        escapeCsvCell(row.source),
        escapeCsvCell(row.categoryOrChannelLabel),
        escapeCsvCell(row.amount),
        escapeCsvCell(row.description),
      ].join(',')
    );
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/**
 * Generates downloadable CSV templates aligned with the Unified Platform
 * (Expenses + `oil_sales` special income; daily channel sales entered via `/sales`).
 */
export function generateImportTemplate(format: 'matrix' | 'ledger'): {
  filename: string;
  content: string;
} {
  if (format === 'matrix') {
    const lines = [
      'วันที่,สาขา,ขายน้ำมัน,วัตถุดิบ_RM,ค่าจ้าง_Labor,ค่าเช่า_Rent,การตลาด_Marketing,บรรจุภัณฑ์_Packaging,GP,Fixed_Cost,อื่นๆ,Capex,หมายเหตุ',
      '2026-11-01,สาขาลาดพร้าว,0,5200,2500,0,500,300,2400,890,150,0,ค่าใช้จ่ายประจำวัน',
      '2026-11-01,สาขาเมืองทอง,2400,6100,3000,0,500,450,4200,0,0,0,ขายน้ำมันใช้แล้วและวัตถุดิบ',
      '2026-11-15,สาขาปิ่นเกล้า,0,5800,2500,19000,0,350,2900,8300,0,0,ค่าเช่าและค่าไฟฟ้ากลางเดือน',
    ];
    return {
      filename: 'pkt_pnl_template_matrix.csv',
      content: `\uFEFF${lines.join('\r\n')}\r\n`,
    };
  }

  const lines = [
    'วันที่,สาขา,ประเภท,หมวดหมู่_หรือ_ช่องทาง,จำนวนเงิน,รายละเอียด',
    '2026-11-01,สาขาลาดพร้าว,รายจ่าย,RM,5200,ซื้อไก่สดและแป้งทอด',
    '2026-11-01,สาขาลาดพร้าว,รายจ่าย,Labor cost,2500,ค่าแรงพนักงานรายวัน',
    '2026-11-01,สาขาลาดพร้าว,รายจ่าย,GP,2400,หัก GP ระบบเดลิเวอรี่',
    '2026-11-01,สาขาเมืองทอง,รายรับ,ขายน้ำมัน,2400,ขายน้ำมันทอดใช้แล้ว',
    '2026-11-15,สาขาปิ่นเกล้า,รายจ่าย,Renting,19000,ค่าเช่าพื้นที่สาขาปิ่นเกล้า',
    '2026-11-15,สาขาปิ่นเกล้า,รายจ่าย,Fixed cost,8313.61,ค่าไฟฟ้าประจำเดือน',
  ];
  return {
    filename: 'pkt_pnl_template_ledger.csv',
    content: `\uFEFF${lines.join('\r\n')}\r\n`,
  };
}
