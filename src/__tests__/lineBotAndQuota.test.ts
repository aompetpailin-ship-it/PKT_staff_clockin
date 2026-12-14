import crypto from 'crypto';
import { describe, expect, it } from 'vitest';
import { verifyLineSignature } from '@/lib/line/signature';
import { buildDailySummaryFlexMessages } from '@/lib/line/flex/dailySales';
import { buildMoMReportFlexMessages } from '@/lib/line/flex/momReport';
import {
  buildCelebrationCarousel,
  CELEBRATION_THEMES,
  createCelebrationBubble,
  detectNewHighRecords,
  partitionNewHighsForAudience,
} from '@/lib/line/flex/celebration';
import {
  getPeriodRange,
  getPreviousMonthPeriodRange,
  resolveAutoPeriodicReportType,
} from '@/lib/line/flex/periodicSales';
import {
  createConfirmOverwriteFlex,
  createHelpMenuFlex,
  createSalesPromptFlex,
} from '@/lib/line/flex/helpMenu';
import { getLineQuotaMonthJst, resolveQuotaTier } from '@/lib/line/quotaGuard';

describe('LINE Webhook Signature Verification', () => {
  const secret = 'pkt_line_sales_secret_2026';
  const payload = JSON.stringify({ events: [{ type: 'message', webhookEventId: 'evt-1' }] });

  it('accepts a valid HMAC-SHA256 signature', () => {
    const validSig = crypto.createHmac('sha256', secret).update(payload).digest('base64');
    expect(verifyLineSignature(payload, validSig, secret)).toBe(true);
  });

  it('rejects tampered payloads, wrong signatures, and missing inputs', () => {
    const validSig = crypto.createHmac('sha256', secret).update(payload).digest('base64');
    expect(verifyLineSignature(payload + ' ', validSig, secret)).toBe(false);
    expect(verifyLineSignature(payload, 'invalid-base64-signature==', secret)).toBe(false);
    expect(verifyLineSignature(payload, null, secret)).toBe(false);
    expect(verifyLineSignature(payload, '', secret)).toBe(false);
    expect(verifyLineSignature(payload, validSig, '')).toBe(false);
  });
});

describe('LINE Flex Message Isolation, Batching & Bug Fixes', () => {
  it('splits Daily Summary into 2 cards (B1/B2 admin-only, B3/B4 partner) with NO 4-branch grand total', () => {
    const bundle = buildDailySummaryFlexMessages({
      dateStr: '2026-10-05',
      branches: [
        { slug: 'ladprao', nameTh: 'ลาดพร้าว', reportGroup: 'ADMIN_ONLY', total: 12000, channels: { storefront: 7000, lineman: 5000 } },
        { slug: 'thepharak', nameTh: 'เทพรักษ์', reportGroup: 'ADMIN_ONLY', total: 8000, channels: { storefront: 5000, grab: 3000 } },
        { slug: 'muangthong', nameTh: 'เมืองทอง', reportGroup: 'PARTNER_GROUP', total: 11000, channels: { storefront: 6000, lineman: 5000 } },
        { slug: 'pinklao', nameTh: 'ปิ่นเกล้า', reportGroup: 'PARTNER_GROUP', total: 10500, channels: { storefront: 6500, dotdash: 4000 } },
      ],
    });

    expect(bundle.adminMessages).toHaveLength(2);
    expect(bundle.partnerMessages).toHaveLength(1);

    const card1Json = JSON.stringify(bundle.card1);
    const card2Json = JSON.stringify(bundle.card2);

    expect(card1Json).toContain('ลาดพร้าว');
    expect(card1Json).toContain('เทพรักษ์');
    expect(card1Json).not.toContain('เมืองทอง');
    expect(card1Json).not.toContain('รวมยอดขาย 4 สาขา');

    expect(card2Json).toContain('เมืองทอง');
    expect(card2Json).toContain('ปิ่นเกล้า');
    expect(card2Json).not.toContain('ลาดพร้าว');
    expect(card2Json).not.toContain('เทพรักษ์');
    expect(card2Json).not.toContain('รวมยอดขาย 4 สาขา');
    expect(card2Json).not.toContain('41,500');
  });

  it('strictly isolates MoM Partner Card 2 from B1/B2 & 4-branch totals and fixes topSign bug', () => {
    const mom = buildMoMReportFlexMessages({
      currMonth: 11,
      currYear: 2026,
      prevMonth: 10,
      prevYear: 2026,
      endDay: 20,
      branches: [
        { slug: 'ladprao', nameTh: 'ลาดพร้าว', reportGroup: 'ADMIN_ONLY', currTotal: 95000, prevTotal: 100000, currChannels: { storefront: 95000 }, prevChannels: { storefront: 100000 } },
        { slug: 'thepharak', nameTh: 'เทพรักษ์', reportGroup: 'ADMIN_ONLY', currTotal: 70000, prevTotal: 80000, currChannels: { storefront: 70000 }, prevChannels: { storefront: 80000 } },
        { slug: 'muangthong', nameTh: 'เมืองทอง', reportGroup: 'PARTNER_GROUP', currTotal: 85000, prevTotal: 100000, currChannels: { storefront: 85000 }, prevChannels: { storefront: 100000 } },
        { slug: 'pinklao', nameTh: 'ปิ่นเกล้า', reportGroup: 'PARTNER_GROUP', currTotal: 90000, prevTotal: 100000, currChannels: { storefront: 90000 }, prevChannels: { storefront: 100000 } },
      ],
    });

    const partnerJson = JSON.stringify(mom.card2Partner);
    const adminJson = JSON.stringify(mom.card2Admin);

    // Partner card must NEVER leak 4-branch total, Top Growth, or Ladprao/Thepharak
    expect(partnerJson).toContain('เมืองทอง');
    expect(partnerJson).toContain('ปิ่นเกล้า');
    expect(partnerJson).not.toContain('ลาดพร้าว');
    expect(partnerJson).not.toContain('เทพรักษ์');
    expect(partnerJson).not.toContain('รวม 4 สาขา');
    expect(partnerJson).not.toContain('Top Growth');

    // Admin card keeps 4-branch summary and uses topGrowthPct's own negative sign (not '+-')
    expect(adminJson).toContain('รวม 4 สาขา');
    expect(adminJson).toContain('Top Growth');
    expect(adminJson).toContain('(-5.0%)');
    expect(adminJson).not.toContain('+-5.0%');
  });

  it('batches multiple New High celebrations into 1 Flex Carousel, fixes Champion Theme 3 typo, and avoids edit spam', () => {
    const newHighs = detectNewHighRecords(
      [
        { slug: 'ladprao', nameTh: 'ลาดพร้าว', reportGroup: 'ADMIN_ONLY', total: 28000 },
        { slug: 'muangthong', nameTh: 'เมืองทอง', reportGroup: 'PARTNER_GROUP', total: 26000 },
        { slug: 'pinklao', nameTh: 'ปิ่นเกล้า', reportGroup: 'PARTNER_GROUP', total: 25000 },
      ],
      { ladprao: 25000, muangthong: 24000, pinklao: 22000 },
      '14/12/2026'
    );

    expect(newHighs).toHaveLength(3);
    const { adminNewHighs, partnerNewHighs } = partitionNewHighsForAudience(newHighs);
    expect(adminNewHighs).toHaveLength(3);
    expect(partnerNewHighs).toHaveLength(2);

    const partnerCarousel = buildCelebrationCarousel(partnerNewHighs, 'champion');
    expect(partnerCarousel).not.toBeNull();
    expect((partnerCarousel?.contents as { type: string }).type).toBe('carousel');
    expect((partnerCarousel?.contents as { contents: unknown[] }).contents).toHaveLength(2);

    // Theme 3 typo removed & all 10 celebration themes render valid Flex Bubbles
    const championJson = JSON.stringify(createCelebrationBubble(newHighs[0], 'champion'));
    expect(championJson).not.toContain('HEAVYWEIGHT CHAMP');
    expect(championJson).not.toContain('3 จาก 4');

    expect(CELEBRATION_THEMES).toHaveLength(10);
    for (const theme of CELEBRATION_THEMES) {
      const bubble = createCelebrationBubble(newHighs[2], theme, 0);
      expect(bubble.type).toBe('bubble');
      const json = JSON.stringify(bubble);
      expect(json).toContain('สาขาปิ่นเกล้า');
      expect(json).toContain('25,000 ฿');
      expect(json).toContain('22,000 ฿');
      expect(json).toContain('+3,000 ฿');
    }

    // Editing same day without beating prior same-day total must NOT re-trigger New High
    const reEditHighs = detectNewHighRecords(
      [{ slug: 'ladprao', nameTh: 'ลาดพร้าว', reportGroup: 'ADMIN_ONLY', total: 28000 }],
      { ladprao: 25000 },
      '14/12/2026',
      { ladprao: 28000 }
    );
    expect(reEditHighs).toHaveLength(0);
  });

  it('handles Periodic auto-triggers, Smart Month-Transition fallback, and Postback Confirm Flex', () => {
    expect(resolveAutoPeriodicReportType('2026-10-10')).toBe('10days');
    expect(resolveAutoPeriodicReportType('2026-10-20')).toBe('20days');
    expect(resolveAutoPeriodicReportType('2026-02-28')).toBe('monthly');
    expect(resolveAutoPeriodicReportType('2026-10-15')).toBeNull();

    const jan = getPeriodRange({ reportType: 'monthly', month: 1, year: 2026 });
    const prev = getPreviousMonthPeriodRange(jan, true);
    expect(prev.month).toBe(12);
    expect(prev.year).toBe(2025);
    expect(prev.isAutoFallback).toBe(true);

    const confirmFlex = createConfirmOverwriteFlex({
      pendingActionId: 'pending-xyz',
      displayDate: '14/12/2026',
      newTotal: 45000,
      existingTotal: 42000,
    });
    const confirmJson = JSON.stringify(confirmFlex);
    expect(confirmJson).toContain('action=confirm_sales&id=pending-xyz');
    expect(confirmJson).toContain('action=cancel_sales&id=pending-xyz');
    expect(createHelpMenuFlex().type).toBe('flex');
    expect(createSalesPromptFlex('14/12/2026', 'https://pkt.app/sales').type).toBe('flex');
  });
});

describe('LINE 300-Message Quota Guardrails & JST Reset Rollover', () => {
  it('classifies soft/hard quota tiers accurately against the 300-message Free Plan cap', () => {
    expect(resolveQuotaTier(0, 300)).toBe('OK');
    expect(resolveQuotaTier(239, 300)).toBe('OK');
    expect(resolveQuotaTier(240, 300)).toBe('WARN');
    expect(resolveQuotaTier(279, 300)).toBe('WARN');
    expect(resolveQuotaTier(280, 300)).toBe('CRITICAL_ONLY');
    expect(resolveQuotaTier(294, 300)).toBe('CRITICAL_ONLY');
    expect(resolveQuotaTier(295, 300)).toBe('HARD_STOP');
    expect(resolveQuotaTier(300, 300)).toBe('HARD_STOP');
  });

  it('rolls over billing month at 00:00 JST (= 22:00 ICT on last day of month)', () => {
    // 2026-10-31 21:59:59 ICT == 2026-10-31 23:59:59 JST == 2026-10-31T14:59:59Z
    expect(getLineQuotaMonthJst(new Date('2026-10-31T14:59:59Z'))).toBe('2026-10');
    // 2026-10-31 22:00:01 ICT == 2026-11-01 00:00:01 JST == 2026-10-31T15:00:01Z
    expect(getLineQuotaMonthJst(new Date('2026-10-31T15:00:01Z'))).toBe('2026-11');
  });
});
