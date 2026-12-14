import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  createSession,
  findUserByLoginIdentifier,
  setSessionCookie,
  verifyPassword,
  type AppRole,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

// Simple per-instance sliding window rate limiter (10 failed attempts / 15 min per key)
const FAILED_ATTEMPTS = new Map<string, number[]>();
const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 10;

function isRateLimited(key: string): boolean {
  const now = Date.now();
  const timestamps = (FAILED_ATTEMPTS.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  FAILED_ATTEMPTS.set(key, timestamps);
  return timestamps.length >= MAX_FAILED_ATTEMPTS;
}

function recordFailure(key: string): void {
  const now = Date.now();
  const timestamps = (FAILED_ATTEMPTS.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
  timestamps.push(now);
  FAILED_ATTEMPTS.set(key, timestamps);
}

function clearFailures(key: string): void {
  FAILED_ATTEMPTS.delete(key);
}

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'unknown';
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const rawUsername = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';

    if (!rawUsername || !rawPassword) {
      return NextResponse.json(
        { success: false, error: 'กรุณากรอกชื่อผู้ใช้งานและรหัสผ่าน' },
        { status: 400 }
      );
    }

    const ipAddress = getClientIp(request);
    const rateKey = `${ipAddress}:${rawUsername}`;
    if (isRateLimited(rateKey)) {
      return NextResponse.json(
        { success: false, error: 'ลองเข้าสู่ระบบผิดพลาดหลายครั้งเกินไป กรุณารอ 15 นาทีแล้วลองใหม่' },
        { status: 429 }
      );
    }

    const user = await findUserByLoginIdentifier(rawUsername);
    if (!user || !user.isActive) {
      recordFailure(rateKey);
      return NextResponse.json(
        { success: false, error: 'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง' },
        { status: 401 }
      );
    }

    const isPasswordValid = await verifyPassword(rawPassword, user.passwordHash);
    if (!isPasswordValid) {
      recordFailure(rateKey);
      return NextResponse.json(
        { success: false, error: 'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง' },
        { status: 401 }
      );
    }

    clearFailures(rateKey);

    const userAgent = request.headers.get('user-agent') || null;
    const { token, expiresAt } = await createSession(user.id, {
      ipAddress,
      userAgent,
    });

    const role: AppRole = user.role === 'ADMIN' ? 'ADMIN' : 'PARTNER';

    let permittedBranchIds: string[];
    let permittedBranchSlugs: string[];

    if (role === 'ADMIN') {
      const allBranches = await prisma.branch.findMany({
        select: { id: true, slug: true },
        orderBy: { sortOrder: 'asc' },
      });
      permittedBranchIds = allBranches.map((b) => b.id);
      permittedBranchSlugs = allBranches
        .map((b) => b.slug)
        .filter((s): s is string => Boolean(s));
    } else {
      permittedBranchIds = user.branchAccess.map((ba) => ba.branchId);
      permittedBranchSlugs = user.branchAccess
        .map((ba) => ba.branch.slug)
        .filter((s): s is string => Boolean(s));
    }

    await Promise.all([
      prisma.appUser.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
      prisma.auditLog.create({
        data: {
          actorUserId: user.id,
          actorName: user.username,
          action: 'USER_LOGIN',
          entityType: 'AppUser',
          entityId: user.id,
          afterJson: { role, ipAddress },
        },
      }),
    ]);

    const redirectTo = role === 'ADMIN' ? '/admin' : '/pnl';

    const response = NextResponse.json({
      success: true,
      message: 'เข้าสู่ระบบสำเร็จ',
      redirectTo,
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role,
        mustChangePassword: user.mustChangePassword,
        permittedBranchIds,
        permittedBranchSlugs,
      },
    });

    setSessionCookie(response, token, expiresAt);
    return response;
  } catch (error) {
    console.error('[POST /api/auth/login Error]', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง' },
      { status: 500 }
    );
  }
}
