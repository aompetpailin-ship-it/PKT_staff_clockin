import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Public minimal active staff directory for the Staff LIFF Clock-In page.
 * Strictly strips sensitive fields (pinCode, pinHash, phone, boundDeviceId, lineUserId, avatarUrl).
 */
export async function GET() {
  try {
    const employees = await prisma.employee.findMany({
      where: { isActive: true },
      select: {
        id: true,
        fullName: true,
        nickname: true,
        role: true,
        employmentType: true,
        homeBranchId: true,
        canRoam: true,
        homeBranch: {
          select: {
            id: true,
            code: true,
            slug: true,
            name: true,
            displayNameTh: true,
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });

    return NextResponse.json(
      { success: true, employees },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (error) {
    console.error('[GET /api/staff/directory Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถโหลดรายชื่อพนักงานได้' },
      { status: 500 }
    );
  }
}
