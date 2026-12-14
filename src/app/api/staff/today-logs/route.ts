import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getThaiDateStr } from '@/lib/dateUtils';

export const dynamic = 'force-dynamic';

/**
 * Minimal read-only today/open shift lookup for the Staff Clock-In page.
 * Restricted strictly to today's ICT date + unclosed shift for a single employeeId.
 * Strips GPS coordinates, deviceId, photoUrl, and employee PII.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const employeeId = searchParams.get('employeeId');
    if (!employeeId) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุ employeeId' },
        { status: 400 }
      );
    }

    const today = getThaiDateStr();

    const logs = await prisma.attendance.findMany({
      where: {
        employeeId,
        OR: [{ dateStr: today }, { clockOutAt: null }],
      },
      select: {
        id: true,
        dateStr: true,
        clockInAt: true,
        clockOutAt: true,
        status: true,
        lateMinutes: true,
        notes: true,
        branch: {
          select: {
            id: true,
            code: true,
            name: true,
            displayNameTh: true,
          },
        },
      },
      orderBy: { clockInAt: 'desc' },
      take: 5,
    });

    return NextResponse.json(
      { success: true, logs },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/staff/today-logs Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดประวัติเข้างานวันนี้ได้' },
      { status: 500 }
    );
  }
}
