import { NextResponse } from 'next/server';
import { clearSessionCookie, destroySession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  await destroySession(request);
  const response = NextResponse.json({
    success: true,
    message: 'ออกจากระบบเรียบร้อยแล้ว',
  });
  clearSessionCookie(response);
  return response;
}
