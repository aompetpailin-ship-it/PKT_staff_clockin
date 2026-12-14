import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  createSession,
  findUserByLoginIdentifier,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

/**
 * Legacy Admin Login Endpoint — delegates to database-backed AppUser + scrypt + HTTP-only UserSession.
 * Strictly requires role === 'ADMIN'. No hardcoded passwords remain.
 */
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

    const user = await findUserByLoginIdentifier(rawUsername);
    if (!user || !user.isActive || user.role !== 'ADMIN') {
      return NextResponse.json(
        { success: false, error: 'ชื่อผู้ใช้งานหรือรหัสผ่านผู้จัดการไม่ถูกต้อง' },
        { status: 401 }
      );
    }

    const isValid = await verifyPassword(rawPassword, user.passwordHash);
    if (!isValid) {
      return NextResponse.json(
        { success: false, error: 'ชื่อผู้ใช้งานหรือรหัสผ่านผู้จัดการไม่ถูกต้อง' },
        { status: 401 }
      );
    }

    const forwarded = request.headers.get('x-forwarded-for');
    const ipAddress = forwarded ? forwarded.split(',')[0].trim() : request.headers.get('x-real-ip') || null;
    const userAgent = request.headers.get('user-agent') || null;
    const { token, expiresAt } = await createSession(user.id, { ipAddress, userAgent });

    await Promise.all([
      prisma.appUser.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      }),
      prisma.auditLog.create({
        data: {
          actorUserId: user.id,
          actorName: user.username,
          action: 'ADMIN_LOGIN',
          entityType: 'AppUser',
          entityId: user.id,
          afterJson: { ipAddress },
        },
      }),
    ]);

    const response = NextResponse.json({
      success: true,
      message: 'เข้าสู่ระบบสำเร็จ',
      user: {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: 'ADMIN' as const,
        mustChangePassword: user.mustChangePassword,
      },
    });

    setSessionCookie(response, token, expiresAt);
    return response;
  } catch (error) {
    console.error('[POST /api/admin/login Error]', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการเข้าสู่ระบบ' },
      { status: 500 }
    );
  }
}
