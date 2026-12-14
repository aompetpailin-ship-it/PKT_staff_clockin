import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BRANCH_PARSER_CONFIGS,
  getRawTextTemplate,
  isSalesInputMessage,
  normalizeChannelCode,
  parseSalesDate,
  parseSalesInput,
} from '@/lib/sales/parser';
import { parseThaiMonthQuery, parseThaiYear } from '@/lib/sales/thaiMonthParser';

describe('Sales Text Parser & Thai Month Query Parser', () => {
  it('parses all 4 branches with comma-formatted and decimal amounts', () => {
    const input = `
วันที่: 05/10/2026
[ลาดพร้าว]
หน้าร้าน: 5,420.50
Lineman: 3,150
Grab: 2,800
Shopee: 1,200

[เทพรักษ์]
หน้าร้าน: 4,100
Lineman: 2,500
Grab: 1,890

[เมืองทอง]
หน้าร้าน: 6,300
Lineman: 3,400
Grab: 2,100

[ปิ่นเกล้า]
หน้าร้าน: 4,800
Lineman: 2,200
Grab: 1,950
Dotdash: 1,500
`;
    expect(isSalesInputMessage(input)).toBe(true);
    const parsed = parseSalesInput(input);

    expect(parsed.dateStr).toBe('2026-10-05');
    expect(parsed.displayDate).toBe('05/10/2026');
    expect(parsed.branches).toHaveLength(4);

    const bySlug = Object.fromEntries(parsed.branches.map((b) => [b.branchSlug, b]));
    expect(bySlug.ladprao.total).toBe(12570.5);
    expect(bySlug.ladprao.channels).toEqual({
      storefront: 5420.5,
      lineman: 3150,
      grab: 2800,
      shopee: 1200,
    });
    expect(bySlug.thepharak.total).toBe(8490);
    expect(bySlug.muangthong.total).toBe(11800);
    expect(bySlug.pinklao.total).toBe(10450);
    expect(bySlug.pinklao.channels.dotdash).toBe(1500);
    expect(parsed.grandTotal).toBe(43310.5);
  });

  it('fixes legacy 2-digit Thai BE year bug (05/10/69 -> 2026-10-05, not 2069)', () => {
    const input = `วันที่: 05/10/69
[ลาดพร้าว]
หน้าร้าน: 1000
Lineman: 500
Grab: 500
Shopee: 0`;

    const parsed = parseSalesInput(input);
    expect(parsed.dateStr).toBe('2026-10-05');
    expect(parsed.displayDate).toBe('05/10/2026');

    expect(parseSalesDate('05/10/2569')?.dateStr).toBe('2026-10-05');
    expect(parseSalesDate('05/10/26')?.dateStr).toBe('2026-10-05');
    expect(parseSalesDate('2026-10-05')?.dateStr).toBe('2026-10-05');
    expect(parseSalesDate('31/02/2026')).toBeNull();
  });

  it('supports :, =, and - channel separators without dropping amounts to zero', () => {
    const input = `วันที่ 14/12/69
[ลาดพร้าว]
หน้าร้าน - 5,000
Lineman = 3,200
Grab: 1,800
Shopee - 450.25`;

    expect(isSalesInputMessage(input)).toBe(true);
    const parsed = parseSalesInput(input);
    expect(parsed.dateStr).toBe('2026-12-14');
    expect(parsed.branches).toHaveLength(1);
    expect(parsed.branches[0].channels).toEqual({
      storefront: 5000,
      lineman: 3200,
      grab: 1800,
      shopee: 450.25,
    });
    expect(parsed.branches[0].total).toBe(10450.25);
  });

  it('strictly excludes oil_sales from bonus-eligible daily sales channels', () => {
    expect(normalizeChannelCode('oil_sales')).toBeNull();
    expect(normalizeChannelCode('ขายน้ำมัน')).toBeNull();
    expect(normalizeChannelCode('storefront')).toBe('storefront');
    expect(normalizeChannelCode('หน้าร้าน')).toBe('storefront');
    expect(normalizeChannelCode('Dotdash')).toBe('dotdash');

    const input = `วันที่: 10/10/2026
[ลาดพร้าว]
หน้าร้าน: 10,000
Lineman: 2,000
Grab: 1,000
Shopee: 500
ขายน้ำมัน: 800
oil_sales: 500`;

    const parsed = parseSalesInput(input, DEFAULT_BRANCH_PARSER_CONFIGS);
    expect(parsed.branches[0].channels).not.toHaveProperty('oil_sales');
    expect(parsed.branches[0].total).toBe(13500);
  });

  it('ignores casual chat messages that are not sales forms', () => {
    expect(isSalesInputMessage('สวัสดีครับ วันนี้ลาดพร้าวขายดีมาก')).toBe(false);
    expect(isSalesInputMessage('สรุปยอดขายเดือนนี้')).toBe(false);
    expect(getRawTextTemplate('2026-10-05')).toContain('[ลาดพร้าว]');
    expect(getRawTextTemplate('2026-10-05')).toContain('Dotdash:');
  });

  it('parses Thai month queries across full/abbreviated forms, BE/CE years, and past-year rollover', () => {
    const refJan2026 = new Date('2026-01-15T10:00:00Z');
    const refDec2026 = new Date('2026-12-15T10:00:00Z');

    expect(parseThaiYear(2569)).toBe(2026);
    expect(parseThaiYear(69)).toBe(2026);
    expect(parseThaiYear(26)).toBe(2026);

    expect(parseThaiMonthQuery('พ.ย. 69', refDec2026)).toEqual({
      month: 11,
      year: 2026,
      monthYear: '2026-11',
      label: 'พ.ย. 69',
    });

    expect(parseThaiMonthQuery('พฤศจิกายน 2569', refDec2026)?.monthYear).toBe('2026-11');
    expect(parseThaiMonthQuery('กพ 2026', refDec2026)?.monthYear).toBe('2026-02');
    expect(parseThaiMonthQuery('ต.ค.68', refDec2026)?.monthYear).toBe('2025-10');

    // Past-year rollover: in Jan 2026, querying "ธ.ค." without year means Dec 2025
    const rolled = parseThaiMonthQuery('ธ.ค.', refJan2026);
    expect(rolled).toEqual({
      month: 12,
      year: 2025,
      monthYear: '2025-12',
      label: 'ธ.ค. 68',
    });

    expect(parseThaiMonthQuery('ไม่ระบุเดือน')).toBeNull();
  });
});
