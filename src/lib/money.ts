import { Prisma } from '@prisma/client';

export type MoneyInput = number | string | Prisma.Decimal | null | undefined;

/**
 * Round a numeric amount cleanly to 2 decimal places (satang precision).
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Convert Prisma.Decimal / string / number to a safe JS number rounded to 2 decimal places.
 * Always use this at API DTO boundaries so Decimal values never serialize as strings and
 * accidentally concatenate in client arithmetic.
 */
export function toMoneyNumber(value: MoneyInput): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') {
    return roundMoney(value);
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/,/g, '').trim();
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? roundMoney(parsed) : 0;
  }
  // Prisma.Decimal or Decimal-like object
  const num = Number(value.toString());
  return Number.isFinite(num) ? roundMoney(num) : 0;
}

/**
 * Convert number / string / Decimal into a canonical Prisma.Decimal rounded to 2 decimal places.
 */
export function toDecimal(value: MoneyInput): Prisma.Decimal {
  return new Prisma.Decimal(toMoneyNumber(value).toFixed(2));
}

/**
 * Convert percentage input (e.g. 18.00 or 100) into a Prisma.Decimal rounded to 2 decimal places.
 */
export function toPercentDecimal(value: MoneyInput): Prisma.Decimal {
  return new Prisma.Decimal(toMoneyNumber(value).toFixed(2));
}

/**
 * Sum an array of money inputs with clean 2dp rounding.
 */
export function sumMoney(values: MoneyInput[]): number {
  let total = 0;
  for (const v of values) {
    total += toMoneyNumber(v);
  }
  return roundMoney(total);
}
