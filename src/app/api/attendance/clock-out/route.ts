import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getThaiNow, getThaiDateStr } from '@/lib/dateUtils';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { attendanceId, employeeId } = body;

    const now = new Date();
    const dateStr = getThaiDateStr(now);

    let attendance;
    if (attendanceId) {
      attendance = await prisma.attendance.findUnique({
        where: { id: attendanceId },
      });
    } else if (employeeId) {
      // 1. Try finding today's open attendance first
      attendance = await prisma.attendance.findFirst({
        where: {
          employeeId,
          dateStr,
          clockOutAt: null,
        },
      });

      // 2. If not found (e.g. cross-midnight shift ending at 02:00 AM next morning), find most recent unclosed attendance
      if (!attendance) {
        attendance = await prisma.attendance.findFirst({
          where: {
            employeeId,
            clockOutAt: null,
          },
          orderBy: { clockInAt: 'desc' },
        });
      }
    }

    if (!attendance) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบรายการเข้างานที่ต้องออกงาน (หากลงเวลาออกไปแล้วไม่ต้องกดซ้ำ)' },
        { status: 404 }
      );
    }

    const updated = await prisma.attendance.update({
      where: { id: attendance.id },
      data: {
        clockOutAt: now,
      },
      include: {
        employee: true,
        branch: true,
      },
    });

    // Calculate working duration
    const inTime = new Date(attendance.clockInAt);
    const durationMinutes = Math.max(0, Math.round((now.getTime() - inTime.getTime()) / (1000 * 60)));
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
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
