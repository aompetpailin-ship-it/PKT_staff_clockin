/**
 * Canonical P&L domain constants, enums, defaults, and normalization helpers.
 * Single source of truth shared across API routes, UI components, CSV importer,
 * and historical data migration scripts.
 */

export type BranchSlug = 'ladprao' | 'thepharak' | 'muangthong' | 'pinklao';

export type DailySalesChannelCode =
  | 'storefront'
  | 'lineman'
  | 'grab'
  | 'shopee'
  | 'dotdash';

export type SaleChannelCode = DailySalesChannelCode | 'oil_sales';

export type OperatingExpenseCategoryCode =
  | 'raw_material'
  | 'salary'
  | 'rent'
  | 'marketing'
  | 'packaging'
  | 'gp'
  | 'fixed_cost'
  | 'others';

export type ExpenseCategoryCode = OperatingExpenseCategoryCode | 'capex';

export type CapexSubCategoryCode = 'deposit' | 'kitchen' | 'structure' | 'other';

export const SALE_CHANNELS: Record<SaleChannelCode, string> = {
  storefront: 'หน้าร้าน',
  lineman: 'LINE MAN',
  grab: 'Grab',
  shopee: 'Shopee',
  dotdash: 'Dotdash',
  oil_sales: 'ขายน้ำมัน',
};

export const DAILY_SALES_CHANNELS: readonly DailySalesChannelCode[] = [
  'storefront',
  'lineman',
  'grab',
  'shopee',
  'dotdash',
] as const;

export const ALL_SALE_CHANNEL_CODES: readonly SaleChannelCode[] = [
  'storefront',
  'lineman',
  'grab',
  'shopee',
  'dotdash',
  'oil_sales',
] as const;

export const DAILY_SALES_CHANNEL_SET: ReadonlySet<string> = new Set<string>(
  DAILY_SALES_CHANNELS
);

export const OPERATING_EXPENSE_CATEGORIES: Record<
  OperatingExpenseCategoryCode,
  string
> = {
  raw_material: 'RM (วัตถุดิบ)',
  salary: 'Labor cost (ค่าจ้าง)',
  rent: 'Renting (ค่าเช่า)',
  marketing: 'Marketing (การตลาด)',
  packaging: 'Packaging (บรรจุภัณฑ์)',
  gp: 'GP',
  fixed_cost: 'Fixed cost (ต้นทุนคงที่/น้ำไฟ/แก๊ส)',
  others: 'etc. (อื่นๆ)',
};

export const EXPENSE_CATEGORIES: Record<ExpenseCategoryCode, string> = {
  ...OPERATING_EXPENSE_CATEGORIES,
  capex: 'Capex (เงินลงทุนเปิดร้าน)',
};

export const OPERATING_EXPENSE_CATEGORY_CODES: readonly OperatingExpenseCategoryCode[] =
  [
    'raw_material',
    'salary',
    'rent',
    'marketing',
    'packaging',
    'gp',
    'fixed_cost',
    'others',
  ] as const;

export const ALL_EXPENSE_CATEGORY_CODES: readonly ExpenseCategoryCode[] = [
  ...OPERATING_EXPENSE_CATEGORY_CODES,
  'capex',
] as const;

/** Fixed cost categories used for Break-Even analysis (excludes Capex). */
export const FIXED_COST_CATEGORIES: readonly OperatingExpenseCategoryCode[] = [
  'rent',
  'salary',
  'fixed_cost',
] as const;

export const CAPEX_SUBCATEGORIES: Record<CapexSubCategoryCode, string> = {
  deposit: 'มัดจำ & ค่าเซ้ง',
  kitchen: 'อุปกรณ์ครัว & เครื่องใช้ไฟฟ้า',
  structure: 'งานโครงสร้าง & ระบบช่าง',
  other: 'อื่นๆ (POS / กล้อง / อุปกรณ์ทั่วไป)',
};

/**
 * Default monthly budget targets (% of monthly revenue) for operating expense categories.
 * Excludes deprecated `utilities` & `gp_mkr` and non-operating `capex`.
 * Sum = 81.0% -> Expected minimum operating margin = 19.0%.
 */
export const DEFAULT_BUDGET_PERCENTAGES: Record<
  OperatingExpenseCategoryCode,
  number
> = {
  raw_material: 30,
  salary: 15,
  rent: 10,
  marketing: 5,
  packaging: 4,
  gp: 8,
  fixed_cost: 6,
  others: 3,
};

/** Thai/English search synonyms for Transaction Ledger free-text search. */
export const EXPENSE_SYNONYMS: Record<ExpenseCategoryCode, readonly string[]> = {
  raw_material: ['วัตถุดิบ', 'ค่าวัตถุดิบ', 'rm', 'raw', 'ของสด', 'ไก่', 'แมคโคร'],
  salary: ['ค่าแรง', 'เงินเดือน', 'พนักงาน', 'labor', 'salary', 'ค่าจ้าง'],
  rent: ['ค่าเช่า', 'renting', 'rent', 'ที่จอดรถ'],
  marketing: ['การตลาด', 'โฆษณา', 'marketing', 'ads', 'แอด', 'โปรโมชั่น'],
  packaging: ['บรรจุภัณฑ์', 'แพ็คเกจ', 'กล่อง', 'ถุง', 'แก้ว', 'packaging'],
  gp: ['gp', 'ค่าgp', 'commission', 'royalty', 'คนละครึ่ง'],
  fixed_cost: [
    'ค่าน้ำ',
    'ค่าไฟ',
    'อินเทอร์เน็ต',
    'ค่าเน็ต',
    'แก๊ส',
    'น้ำมัน',
    'fixed',
    'คงที่',
    'utilities',
  ],
  others: ['อื่นๆ', 'etc', 'ของใช้', 'จิปาถะ', 'ค่ารถ'],
  capex: ['capex', 'ลงทุน', 'ก่อสร้าง', 'เปิดร้าน', 'มัดจำ', 'ค่าเซ้ง'],
};

export interface ChannelWaterfallRate {
  channel: SaleChannelCode;
  name: string;
  gpDeductPct: number;
  packagingDeductPct: number;
  color: string;
  note: string;
}

/**
 * Configurable channel profitability deduction assumptions (aligned 30% Delivery GP).
 */
export const DEFAULT_CHANNEL_WATERFALL_RATES: Record<
  SaleChannelCode,
  ChannelWaterfallRate
> = {
  storefront: {
    channel: 'storefront',
    name: 'หน้าร้าน (Dine-in / Takeaway)',
    gpDeductPct: 0,
    packagingDeductPct: 2.5,
    color: '#10b981',
    note: 'รับเงินสด/โอนเต็ม 100% ไม่มีหัก GP',
  },
  lineman: {
    channel: 'lineman',
    name: 'LINE MAN Delivery',
    gpDeductPct: 30,
    packagingDeductPct: 3.5,
    color: '#f43f5e',
    note: 'หัก GP Delivery ~30% + บรรจุภัณฑ์',
  },
  grab: {
    channel: 'grab',
    name: 'GrabFood',
    gpDeductPct: 30,
    packagingDeductPct: 3.5,
    color: '#f59e0b',
    note: 'หัก GP Delivery ~30% + บรรจุภัณฑ์',
  },
  shopee: {
    channel: 'shopee',
    name: 'ShopeeFood',
    gpDeductPct: 30,
    packagingDeductPct: 3.5,
    color: '#3b82f6',
    note: 'หัก GP Delivery ~30% + บรรจุภัณฑ์',
  },
  dotdash: {
    channel: 'dotdash',
    name: 'Dotdash / จัดเลี้ยง',
    gpDeductPct: 25,
    packagingDeductPct: 3.0,
    color: '#8b5cf6',
    note: 'หักค่าบริการแพลตฟอร์ม ~25% + บรรจุภัณฑ์',
  },
  oil_sales: {
    channel: 'oil_sales',
    name: 'ขายน้ำมันใช้แล้ว',
    gpDeductPct: 0,
    packagingDeductPct: 0,
    color: '#eab308',
    note: 'รายได้เสริม ไม่มีต้นทุน GP/บรรจุภัณฑ์',
  },
};

export const BRANCH_SLUG_TO_CODE: Record<BranchSlug, string> = {
  ladprao: 'B1',
  thepharak: 'B2',
  muangthong: 'B3',
  pinklao: 'B4',
};

export const BRANCH_CODE_TO_SLUG: Record<string, BranchSlug> = {
  B1: 'ladprao',
  B2: 'thepharak',
  B3: 'muangthong',
  B4: 'pinklao',
};

export const DEFAULT_BRANCH_CHANNELS: Record<
  BranchSlug,
  readonly DailySalesChannelCode[]
> = {
  ladprao: ['storefront', 'lineman', 'grab', 'shopee'],
  thepharak: ['storefront', 'lineman', 'grab'],
  muangthong: ['storefront', 'lineman', 'grab'],
  pinklao: ['storefront', 'lineman', 'grab', 'dotdash'],
};

/**
 * Canonical branch shareholder ownership (%) using canonical usernames only.
 * Every branch strictly sums to 100.00%.
 * Updated Pinklao (B4) equity: bank 10%, pie/pat/krit/pon/aommyisme 18% each.
 */
export const DEFAULT_BRANCH_SHAREHOLDERS: Record<
  BranchSlug,
  Record<string, number>
> = {
  ladprao: {
    pon: 51,
    aommyisme: 49,
  },
  thepharak: {
    pon: 51,
    aommyisme: 49,
  },
  muangthong: {
    pie: 25,
    pat: 25,
    bank: 25,
    krit: 15,
    pon: 5.1,
    aommyisme: 4.9,
  },
  pinklao: {
    pie: 18,
    pat: 18,
    krit: 18,
    pon: 18,
    aommyisme: 18,
    bank: 10,
  },
};

export const TARGET_NET_MARGIN_PCT = 20;

/**
 * Deterministic, mutually exclusive Capex sub-category classifier.
 * Priority order prevents double-counting items that mention multiple keywords:
 *   deposit -> kitchen -> structure -> other
 */
export function classifyCapexSubCategory(
  description: string
): CapexSubCategoryCode {
  const desc = (description || '').trim();
  const lower = desc.toLowerCase();

  // 1. Deposit & Leasehold / Pre-opening rent
  if (
    desc.includes('มัดจำ') ||
    desc.includes('ค่าเซ้ง') ||
    desc.includes('เดือน08') ||
    lower.includes('(renting)') ||
    lower.includes('deposit')
  ) {
    return 'deposit';
  }

  // 2. Kitchen equipment & appliances (explicit tag takes precedence before structure)
  if (
    lower.includes('(kitchen)') ||
    desc.includes('ครัว') ||
    desc.includes('เตาทอด') ||
    desc.includes('ฮู้ด') ||
    lower.includes('hood') ||
    desc.includes('ตู้แช่') ||
    desc.includes('ซิ้ง') ||
    desc.includes('ถังแก๊ส') ||
    desc.includes('ไมโครเวฟ')
  ) {
    return 'kitchen';
  }

  // 3. Structural work, renovation, contractor labor, utilities buildout, decoration
  if (
    lower.includes('(structure)') ||
    lower.includes('(decorate)') ||
    lower.includes('(labor') ||
    desc.includes('ช่างต้อม') ||
    desc.includes('สายไฟ') ||
    desc.includes('ประปา') ||
    desc.includes('ตู้ไฟ') ||
    desc.includes('กระเบื้อง') ||
    desc.includes('บ่อดัก') ||
    desc.includes('หน้าต่าง') ||
    desc.includes('รางน้ำ')
  ) {
    return 'structure';
  }

  // 4. Everything else (POS, CCTV, phones, miscellaneous setup)
  return 'other';
}

/**
 * Strict branch slug normalizer. Returns null when unrecognized (never defaults to ladprao).
 */
export function normalizeBranchSlug(raw: string): BranchSlug | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;

  if (
    s === 'ladprao' ||
    s === 'b1' ||
    s.startsWith('b1_') ||
    s.includes('ladprao') ||
    s.includes('ladphrao') ||
    s.includes('ลาดพร้าว')
  ) {
    return 'ladprao';
  }
  if (
    s === 'thepharak' ||
    s === 'b2' ||
    s.startsWith('b2_') ||
    s.includes('thepharak') ||
    s.includes('theprak') ||
    s.includes('tpk') ||
    s.includes('เทพรักษ์')
  ) {
    return 'thepharak';
  }
  if (
    s === 'muangthong' ||
    s === 'b3' ||
    s.startsWith('b3_') ||
    s.includes('muangthong') ||
    s.includes('muang') ||
    s.includes('เมืองทอง')
  ) {
    return 'muangthong';
  }
  if (
    s === 'pinklao' ||
    s === 'b4' ||
    s.startsWith('b4_') ||
    s.includes('pinklao') ||
    s.includes('pink') ||
    s.includes('ปิ่นเกล้า')
  ) {
    return 'pinklao';
  }

  return null;
}

/**
 * Strict sale channel normalizer. Returns null if unrecognized.
 */
export function normalizeSaleChannel(raw: string): SaleChannelCode | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;

  if (s === 'oil_sales' || s === 'oil' || s.includes('น้ำมัน') || s.includes('oil')) {
    return 'oil_sales';
  }
  if (
    s === 'storefront' ||
    s === 'store' ||
    s.includes('หน้าร้าน') ||
    s.includes('walk-in') ||
    s.includes('store')
  ) {
    return 'storefront';
  }
  if (s === 'lineman' || s.includes('line') || s.includes('ไลน์')) {
    return 'lineman';
  }
  if (s === 'grab' || s.includes('grab') || s.includes('แกร็บ')) {
    return 'grab';
  }
  if (s === 'shopee' || s.includes('shopee') || s.includes('ช้อป')) {
    return 'shopee';
  }
  if (s === 'dotdash' || s.includes('dot') || s.includes('ดอท') || s.includes('robinhood')) {
    return 'dotdash';
  }

  return null;
}

/**
 * Strict expense category normalizer.
 * Maps legacy `utilities` -> `fixed_cost` and `gp_delivery` / `gp_mkr` -> `gp`.
 * Returns null if unrecognized.
 */
export function normalizeExpenseCategory(
  raw: string
): ExpenseCategoryCode | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;

  if (
    s === 'capex' ||
    s.includes('capex') ||
    s.includes('ลงทุนเปิดร้าน') ||
    s.includes('ค่าก่อสร้าง')
  ) {
    return 'capex';
  }
  if (
    s === 'raw_material' ||
    s === 'rm' ||
    s.startsWith('rm ') ||
    s.includes('(rm)') ||
    s.includes('_rm') ||
    s.includes('วัตถุดิบ') ||
    s.includes('raw')
  ) {
    return 'raw_material';
  }
  if (
    s === 'salary' ||
    s.includes('labor') ||
    s.includes('salary') ||
    s.includes('ค่าจ้าง') ||
    s.includes('ค่าแรง') ||
    s.includes('เงินเดือน')
  ) {
    return 'salary';
  }
  if (s === 'rent' || s.includes('rent') || s.includes('ค่าเช่า')) {
    return 'rent';
  }
  if (
    s === 'marketing' ||
    s.includes('market') ||
    s.includes('การตลาด') ||
    s.includes('โฆษณา') ||
    s.includes('ads')
  ) {
    return 'marketing';
  }
  if (
    s === 'packaging' ||
    s.includes('pack') ||
    s.includes('บรรจุภัณฑ์') ||
    s.includes('แพ็คเกจ')
  ) {
    return 'packaging';
  }
  if (
    s === 'gp' ||
    s === 'gp_delivery' ||
    s === 'gp_mkr' ||
    s.startsWith('gp ') ||
    s.startsWith('gp_') ||
    s.includes('gp delivery') ||
    s.includes('จีพี')
  ) {
    return 'gp';
  }
  if (
    s === 'fixed_cost' ||
    s === 'utilities' ||
    s.includes('fixed') ||
    s.includes('คงที่') ||
    s.includes('utilit') ||
    s.includes('ค่าน้ำ') ||
    s.includes('ค่าไฟ')
  ) {
    return 'fixed_cost';
  }
  if (
    s === 'others' ||
    s === 'other' ||
    s === 'etc' ||
    s === 'etc.' ||
    s.includes('อื่นๆ') ||
    s.includes('อื่่นๆ') ||
    s.includes('other')
  ) {
    return 'others';
  }

  return null;
}

export function isDailySalesChannel(channel: string | null | undefined): boolean {
  return Boolean(channel && DAILY_SALES_CHANNEL_SET.has(channel));
}

export function isOperatingExpenseCategory(
  category: string | null | undefined
): category is OperatingExpenseCategoryCode {
  return Boolean(
    category &&
      Object.prototype.hasOwnProperty.call(OPERATING_EXPENSE_CATEGORIES, category)
  );
}
