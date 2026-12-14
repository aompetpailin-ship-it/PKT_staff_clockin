import { NextResponse } from 'next/server';
import { clearSessionCookie, destroySession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    await destroySession(request);
    const response = NextResponse.json({
      success: true,
      message: 'ออกจากระบบเรียบร้อยแล้ว',
    });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    console.error('[POST /api/auth/logout Error]', error);
    const response = NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการออกจากระบบ' },
      { status: 500 }
    );
    clearSessionCookie(response);
    return response;
  }
}
