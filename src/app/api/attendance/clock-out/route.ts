import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getSession, verifyLiffIdToken, verifyPassword } from '@/lib/auth';
import { getThaiDateStr } from '@/lib/dateUtils';

export const dynamic = 'force-dynamic';

const clockOutSchema = z.object({
  attendanceId: z.string().uuid().optional(),
  employeeId: z.string().uuid().optional(),
  pinCode: z.string().trim().min(4).max(12).optional(),
  liffIdToken: z.string().trim().min(10).optional(),
});

async function verifyEmployeePin(
  employee: { pinCode: string | null; pinHash: string | null },
  candidatePin: string
): Promise<boolean> {
  const trimmed = candidatePin.trim();
  if (!trimmed) return false;
  if (employee.pinHash) {
    return verifyPassword(trimmed, employee.pinHash);
  }
  const expectedPin = (employee.pinCode || '1234').trim();
  return trimmed === expectedPin;
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = clockOutSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'ข้อมูลไม่ถูกต้อง กรุณาระบุพนักงานและรหัส PIN หรือยืนยันผ่าน LINE' },
        { status: 400 }
      );
    }

    const { attendanceId, employeeId, pinCode, liffIdToken } = parsed.data;

    // Allow authenticated ADMIN session, verified LIFF ID Token, OR employee PIN
    const adminSession = await getSession(request);
    const isAdmin = adminSession?.role === 'ADMIN';

    let verifiedLineUserId: string | null = null;
    if (!isAdmin && liffIdToken) {
      const liffRes = await verifyLiffIdToken(liffIdToken);
      if (liffRes.valid && liffRes.lineUserId) {
        verifiedLineUserId = liffRes.lineUserId;
      }
    }

    if (!isAdmin && !pinCode && !verifiedLineUserId) {
      return NextResponse.json(
        {
          success: false,
          error: 'กรุณากรอกรหัส PIN ประจำตัวพนักงาน หรือยืนยันผ่าน LINE LIFF ก่อนลงเวลาออกงาน',
        },
        { status: 401 }
      );
    }

    const now = new Date();
    const dateStr = getThaiDateStr(now);

    let targetEmployeeId = employeeId;
    if (!targetEmployeeId && !attendanceId && verifiedLineUserId) {
      const emp = await prisma.employee.findUnique({
        where: { lineUserId: verifiedLineUserId },
        select: { id: true },
      });
      targetEmployeeId = emp?.id;
    }

    let attendance;
    if (attendanceId) {
      attendance = await prisma.attendance.findUnique({
        where: { id: attendanceId },
        include: { employee: true },
      });
    } else if (targetEmployeeId) {
      attendance = await prisma.attendance.findFirst({
        where: {
          employeeId: targetEmployeeId,
          dateStr,
          clockOutAt: null,
        },
        include: { employee: true },
      });

      // Fallback for cross-midnight shifts ending next morning
      if (!attendance) {
        attendance = await prisma.attendance.findFirst({
          where: {
            employeeId: targetEmployeeId,
            clockOutAt: null,
          },
          include: { employee: true },
          orderBy: { clockInAt: 'desc' },
        });
      }
    }

    if (!attendance || attendance.clockOutAt !== null) {
      return NextResponse.json(
        {
          success: false,
          error: 'ไม่พบรายการเข้างานที่ต้องออกงาน (หากลงเวลาออกไปแล้วไม่ต้องกดซ้ำ)',
        },
        { status: 404 }
      );
    }

    // Verify caller identity matches the attendance's employee (unless ADMIN)
    if (!isAdmin) {
      const liffMatches =
        Boolean(verifiedLineUserId) &&
        attendance.employee.lineUserId === verifiedLineUserId;
      const pinMatches = pinCode
        ? await verifyEmployeePin(attendance.employee, pinCode)
        : false;

      if (!liffMatches && !pinMatches) {
        return NextResponse.json(
          { success: false, error: 'รหัส PIN หรือบัญชี LINE ไม่ตรงกับพนักงานที่ลงเวลาเข้างาน' },
          { status: 401 }
        );
      }
    }

    const updated = await prisma.attendance.update({
      where: { id: attendance.id },
      data: { clockOutAt: now },
      include: {
        employee: {
          select: {
            id: true,
            fullName: true,
            nickname: true,
            role: true,
            employmentType: true,
          },
        },
        branch: {
          select: {
            id: true,
            code: true,
            slug: true,
            name: true,
            displayNameTh: true,
          },
        },
      },
    });

    const inTime = new Date(attendance.clockInAt);
    const durationMinutes = Math.max(
      0,
      Math.round((now.getTime() - inTime.getTime()) / (1000 * 60))
    );
    const hours = Math.floor(durationMinutes / 60);
    const mins = durationMinutes % 60;
    const durationText = `${hours} ชม. ${mins} นาที`;

    return NextResponse.json({
      success: true,
      message: `ลงเวลาออกงานเรียบร้อยแล้ว (รวมเวลาปฏิบัติงาน: ${durationText})`,
      attendance: updated,
      durationText,
      durationMinutes,
    });
  } catch (error) {
    console.error('[POST /api/attendance/clock-out Error]', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการลงเวลาออกงาน' },
      { status: 500 }
    );
  }
}
