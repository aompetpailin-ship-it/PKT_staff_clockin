import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth';
import { getLineQuotaDashboardStatus } from '@/lib/line/quotaGuard';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const auth = await requireAuth({ request, roles: ['ADMIN'] });
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh =
      searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';

    const status = await getLineQuotaDashboardStatus(forceRefresh);
    return NextResponse.json({
      success: true,
      ...status,
    });
  } catch (error) {
    console.error('[GET /api/line/quota Error]', error);
    return NextResponse.json(
      { success: false, error: 'ไม่สามารถดึงสถานะโควต้า LINE ได้ในขณะนี้' },
      { status: 500 }
    );
  }
}
