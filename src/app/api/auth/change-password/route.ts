import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  createSession,
  hashPassword,
  requireAuth,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    const auth = await requireAuth({ request });
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'รูปแบบข้อมูลไม่ถูกต้อง' },
        { status: 400 }
      );
    }

    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

    if (!currentPassword || !newPassword) {
      return NextResponse.json(
        { success: false, error: 'กรุณากรอกรหัสผ่านเดิมและรหัสผ่านใหม่ให้ครบถ้วน' },
        { status: 400 }
      );
    }

    if (newPassword.length < 8) {
      return NextResponse.json(
        { success: false, error: 'รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 8 ตัวอักษร' },
        { status: 400 }
      );
    }

    if (newPassword === currentPassword) {
      return NextResponse.json(
        { success: false, error: 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม' },
        { status: 400 }
      );
    }

    const dbUser = await prisma.appUser.findUnique({
      where: { id: auth.user.id },
    });

    if (!dbUser || !dbUser.isActive) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบบัญชีผู้ใช้งาน' },
        { status: 404 }
      );
    }

    const isCurrentValid = await verifyPassword(currentPassword, dbUser.passwordHash);
    if (!isCurrentValid) {
      return NextResponse.json(
        { success: false, error: 'รหัสผ่านเดิมไม่ถูกต้อง' },
        { status: 401 }
      );
    }

    const newHash = await hashPassword(newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.appUser.update({
        where: { id: dbUser.id },
        data: {
          passwordHash: newHash,
          mustChangePassword: false,
        },
      });

      // Revoke all previous sessions on password rotation
      await tx.userSession.deleteMany({
        where: { userId: dbUser.id },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: dbUser.id,
          actorName: dbUser.username,
          action: 'USER_PASSWORD_CHANGED',
          entityType: 'AppUser',
          entityId: dbUser.id,
        },
      });
    });

    // Issue a fresh session for the current client
    const forwarded = request.headers.get('x-forwarded-for');
    const ipAddress = forwarded ? forwarded.split(',')[0].trim() : request.headers.get('x-real-ip') || null;
    const userAgent = request.headers.get('user-agent') || null;
    const { token, expiresAt } = await createSession(dbUser.id, { ipAddress, userAgent });

    const response = NextResponse.json({
      success: true,
      message: 'เปลี่ยนรหัสผ่านเรียบร้อยแล้ว',
      user: {
        ...auth.user,
        mustChangePassword: false,
      },
    });
    setSessionCookie(response, token, expiresAt);
    return response;
  } catch (error) {
    console.error('[POST /api/auth/change-password Error]', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการเปลี่ยนรหัสผ่าน' },
      { status: 500 }
    );
  }
}
