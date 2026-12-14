/**
 * Safe Idempotent Unified Seed Script for PKT Unified Platform
 *
 * - Preserves existing Branch UUIDs, coordinates, and allowedRadiusMeters!
 * - Backfills canonical Branch metadata (slug, displayNameTh, salesChannels, reportGroup, shifts, minStaff).
 * - Creates canonical AppUsers (never overwrites existing passwords on re-run).
 * - Sets canonical UserBranchAccess & BranchShareholder (sum = 100.00% per branch).
 *
 * Usage:
 *   SEED_INITIAL_PASSWORD="<temp-strong-password>" npx tsx prisma/seed-unified.ts
 */

import crypto from 'crypto';
import { Prisma, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

interface BranchSeedSpec {
  code: string;
  slug: string;
  fallbackName: string;
  displayNameTh: string;
  status: string;
  sortOrder: number;
  fallbackLat: number;
  fallbackLng: number;
  fallbackRadius: number;
  shiftStartTime: string;
  eveningShiftStartTime: string | null;
  eveningShiftCutoffHour: number | null;
  minStaffWeekday: number;
  minStaffWeekend: number;
  reportGroup: 'ADMIN_ONLY' | 'PARTNER_GROUP';
  salesChannels: string[];
}

const BRANCH_SPECS: BranchSeedSpec[] = [
  {
    code: 'B1',
    slug: 'ladprao',
    fallbackName: 'B1_Ladphrao',
    displayNameTh: 'ลาดพร้าว',
    status: 'ACTIVE',
    sortOrder: 1,
    fallbackLat: 13.8238903,
    fallbackLng: 100.6115799,
    fallbackRadius: 100.0,
    shiftStartTime: '09:00',
    eveningShiftStartTime: null,
    eveningShiftCutoffHour: null,
    minStaffWeekday: 4,
    minStaffWeekend: 5,
    reportGroup: 'ADMIN_ONLY',
    salesChannels: ['storefront', 'lineman', 'grab', 'shopee'],
  },
  {
    code: 'B2',
    slug: 'thepharak',
    fallbackName: 'B2_Theprak',
    displayNameTh: 'เทพรักษ์',
    status: 'ACTIVE',
    sortOrder: 2,
    fallbackLat: 13.8774621,
    fallbackLng: 100.6461618,
    fallbackRadius: 100.0,
    shiftStartTime: '09:00',
    eveningShiftStartTime: null,
    eveningShiftCutoffHour: null,
    minStaffWeekday: 3,
    minStaffWeekend: 4,
    reportGroup: 'ADMIN_ONLY',
    salesChannels: ['storefront', 'lineman', 'grab'],
  },
  {
    code: 'B3',
    slug: 'muangthong',
    fallbackName: 'B3_Muangthong',
    displayNameTh: 'เมืองทอง',
    status: 'ACTIVE',
    sortOrder: 3,
    fallbackLat: 13.912945,
    fallbackLng: 100.5428759,
    fallbackRadius: 100.0,
    shiftStartTime: '09:00',
    eveningShiftStartTime: null,
    eveningShiftCutoffHour: null,
    minStaffWeekday: 3,
    minStaffWeekend: 4,
    reportGroup: 'PARTNER_GROUP',
    salesChannels: ['storefront', 'lineman', 'grab'],
  },
  {
    code: 'B4',
    slug: 'pinklao',
    fallbackName: 'B4_Pinklao',
    displayNameTh: 'ปิ่นเกล้า',
    status: 'ACTIVE',
    sortOrder: 4,
    fallbackLat: 13.778585468534606,
    fallbackLng: 100.4863382529881,
    fallbackRadius: 100.0,
    shiftStartTime: '10:15',
    eveningShiftStartTime: '18:00',
    eveningShiftCutoffHour: 15,
    minStaffWeekday: 3,
    minStaffWeekend: 4,
    reportGroup: 'PARTNER_GROUP',
    salesChannels: ['storefront', 'lineman', 'grab', 'dotdash'],
  },
];

interface UserSeedSpec {
  username: string;
  aliases: string[];
  displayName: string;
  role: 'ADMIN' | 'PARTNER';
  permittedSlugs: string[];
}

const USER_SPECS: UserSeedSpec[] = [
  {
    username: 'aommyisme',
    aliases: ['aom'],
    displayName: 'ออม (Admin)',
    role: 'ADMIN',
    permittedSlugs: ['ladprao', 'thepharak', 'muangthong', 'pinklao'],
  },
  {
    username: 'pon',
    aliases: [],
    displayName: 'พน (Admin)',
    role: 'ADMIN',
    permittedSlugs: ['ladprao', 'thepharak', 'muangthong', 'pinklao'],
  },
  {
    username: 'krit',
    aliases: ['kit'],
    displayName: 'กิต (Partner)',
    role: 'PARTNER',
    permittedSlugs: ['muangthong', 'pinklao'],
  },
  {
    username: 'pie',
    aliases: [],
    displayName: 'พาย (Partner)',
    role: 'PARTNER',
    permittedSlugs: ['muangthong', 'pinklao'],
  },
  {
    username: 'pat',
    aliases: [],
    displayName: 'แพท (Partner)',
    role: 'PARTNER',
    permittedSlugs: ['muangthong', 'pinklao'],
  },
  {
    username: 'bank',
    aliases: [],
    displayName: 'แบงค์ (Partner)',
    role: 'PARTNER',
    permittedSlugs: ['muangthong', 'pinklao'],
  },
];

// Canonical equity percentages (each branch MUST sum to 100.00%)
const SHAREHOLDER_MAP: Record<string, Record<string, number>> = {
  ladprao: {
    pon: 51.0,
    aommyisme: 49.0,
  },
  thepharak: {
    pon: 51.0,
    aommyisme: 49.0,
  },
  muangthong: {
    pie: 25.0,
    pat: 25.0,
    bank: 25.0,
    krit: 15.0,
    pon: 5.1,
    aommyisme: 4.9,
  },
  // Updated Pinklao (B4) equity confirmed by user: 18*5 + 10 = 100.00%
  pinklao: {
    bank: 10.0,
    pie: 18.0,
    pat: 18.0,
    krit: 18.0,
    pon: 18.0,
    aommyisme: 18.0,
  },
};

async function main() {
  console.log('=== PKT Unified Platform Seed ===');

  // Verify shareholder totals before writing
  for (const [slug, shares] of Object.entries(SHAREHOLDER_MAP)) {
    const sum = Math.round(Object.values(shares).reduce((acc, v) => acc + v, 0) * 100) / 100;
    if (sum !== 100) {
      throw new Error(`Invalid shareholder equity sum for ${slug}: ${sum}% (must equal 100.00%)`);
    }
  }

  // 1. Upsert / backfill Branches WITHOUT overwriting live GPS coordinates or radius
  const branchBySlug = new Map<string, { id: string; code: string; slug: string }>();
  const partnerLineGroupId = process.env.LINE_SALES_REPORT_GROUP_ID || null;

  for (const spec of BRANCH_SPECS) {
    const existing = await prisma.branch.findUnique({ where: { code: spec.code } });
    const branch = existing
      ? await prisma.branch.update({
          where: { id: existing.id },
          data: {
            slug: spec.slug,
            displayNameTh: spec.displayNameTh,
            status: spec.status,
            sortOrder: spec.sortOrder,
            eveningShiftStartTime: spec.eveningShiftStartTime,
            eveningShiftCutoffHour: spec.eveningShiftCutoffHour,
            minStaffWeekday: spec.minStaffWeekday,
            minStaffWeekend: spec.minStaffWeekend,
            salesChannels: spec.salesChannels,
            reportGroup: spec.reportGroup,
            ...(spec.reportGroup === 'PARTNER_GROUP' && partnerLineGroupId && !existing.lineGroupId
              ? { lineGroupId: partnerLineGroupId }
              : {}),
          },
        })
      : await prisma.branch.create({
          data: {
            code: spec.code,
            slug: spec.slug,
            name: spec.fallbackName,
            displayNameTh: spec.displayNameTh,
            status: spec.status,
            sortOrder: spec.sortOrder,
            latitude: spec.fallbackLat,
            longitude: spec.fallbackLng,
            allowedRadiusMeters: spec.fallbackRadius,
            shiftStartTime: spec.shiftStartTime,
            eveningShiftStartTime: spec.eveningShiftStartTime,
            eveningShiftCutoffHour: spec.eveningShiftCutoffHour,
            minStaffWeekday: spec.minStaffWeekday,
            minStaffWeekend: spec.minStaffWeekend,
            salesChannels: spec.salesChannels,
            reportGroup: spec.reportGroup,
            lineGroupId: spec.reportGroup === 'PARTNER_GROUP' ? partnerLineGroupId : null,
          },
        });

    branchBySlug.set(spec.slug, { id: branch.id, code: branch.code, slug: spec.slug });
    console.log(`  [Branch] ${branch.code} (${spec.slug} / ${spec.displayNameTh}) -> ${branch.id}`);
  }

  // 2. Seed canonical AppUsers (preserve existing passwordHash on re-runs)
  const envInitialPassword = process.env.SEED_INITIAL_PASSWORD?.trim();
  const envPerUserPasswords: Record<string, string> = (() => {
    const raw = process.env.SEED_USER_PASSWORDS_JSON?.trim();
    if (!raw) return {};
    try {
      return JSON.parse(raw) as Record<string, string>;
    } catch {
      return {};
    }
  })();
  const mustChangePasswordDefault =
    process.env.SEED_MUST_CHANGE_PASSWORD?.trim().toLowerCase() !== 'false';
  const generatedTempPassword = envInitialPassword || `PKT-${crypto.randomBytes(6).toString('hex')}`;
  let createdAnyUser = false;

  const userByUsername = new Map<string, { id: string; username: string }>();

  for (const spec of USER_SPECS) {
    const existing = await prisma.appUser.findUnique({ where: { username: spec.username } });
    let user;
    if (existing) {
      user = await prisma.appUser.update({
        where: { id: existing.id },
        data: {
          aliases: spec.aliases,
          displayName: spec.displayName,
          role: spec.role,
        },
      });
    } else {
      const initialPassword = envPerUserPasswords[spec.username] || generatedTempPassword;
      const passwordHash = await hashPassword(initialPassword);
      user = await prisma.appUser.create({
        data: {
          username: spec.username,
          aliases: spec.aliases,
          displayName: spec.displayName,
          passwordHash,
          role: spec.role,
          isActive: true,
          mustChangePassword: mustChangePasswordDefault,
        },
      });
      createdAnyUser = true;
    }

    userByUsername.set(spec.username, { id: user.id, username: user.username });
    console.log(`  [User] ${user.username} (${user.role}, aliases=${JSON.stringify(spec.aliases)})`);
  }

  if (createdAnyUser && !envInitialPassword && Object.keys(envPerUserPasswords).length === 0) {
    console.log('\n⚠️  Generated one-time initial password for newly created AppUsers (mustChangePassword=true):');
    console.log(`    ${generatedTempPassword}`);
    console.log('    Share securely with users and instruct them to change password on first login.\n');
  }

  // 3. Upsert UserBranchAccess
  for (const spec of USER_SPECS) {
    const user = userByUsername.get(spec.username)!;
    const allowedBranchIds = spec.permittedSlugs
      .map((slug) => branchBySlug.get(slug)?.id)
      .filter((id): id is string => Boolean(id));

    for (const branchId of allowedBranchIds) {
      await prisma.userBranchAccess.upsert({
        where: { userId_branchId: { userId: user.id, branchId } },
        update: {},
        create: { userId: user.id, branchId },
      });
    }

    // Ensure Partners do not retain stale access to non-permitted branches
    if (spec.role === 'PARTNER') {
      await prisma.userBranchAccess.deleteMany({
        where: {
          userId: user.id,
          branchId: { notIn: allowedBranchIds },
        },
      });
    }
  }
  console.log('  [UserBranchAccess] Synced for all 6 canonical users.');

  // 4. Upsert BranchShareholder (exact 100.00% per branch)
  for (const [slug, shares] of Object.entries(SHAREHOLDER_MAP)) {
    const branch = branchBySlug.get(slug);
    if (!branch) continue;

    const validUserIds: string[] = [];
    for (const [username, pct] of Object.entries(shares)) {
      const user = userByUsername.get(username);
      if (!user) continue;
      validUserIds.push(user.id);

      await prisma.branchShareholder.upsert({
        where: { branchId_userId: { branchId: branch.id, userId: user.id } },
        update: {
          sharePercent: new Prisma.Decimal(pct.toFixed(2)),
        },
        create: {
          branchId: branch.id,
          userId: user.id,
          sharePercent: new Prisma.Decimal(pct.toFixed(2)),
        },
      });
    }

    // Remove any stale shareholder rows no longer on this branch
    await prisma.branchShareholder.deleteMany({
      where: {
        branchId: branch.id,
        userId: { notIn: validUserIds },
      },
    });
    console.log(`  [BranchShareholder] ${slug}: ${Object.entries(shares).map(([u, p]) => `${u}=${p}%`).join(', ')}`);
  }

  console.log('=== Seed completed successfully ===');
}

main()
  .catch((err) => {
    console.error('[seed-unified] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
