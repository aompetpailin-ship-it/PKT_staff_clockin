import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

/**
 * Lazy-loaded employee avatar endpoint to decouple base64 images from list APIs
 * and drastically reduce Supabase PostgreSQL egress.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const emp = await prisma.employee.findUnique({
      where: { id },
      select: { avatarUrl: true },
    });

    if (!emp || !emp.avatarUrl) {
      return new NextResponse(null, { status: 404 });
    }

    // If stored as data URI (data:image/jpeg;base64,...), decode and serve as cacheable image binary
    const match = emp.avatarUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (match) {
      const contentType = match[1];
      const buffer = Buffer.from(match[2], 'base64');
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
        },
      });
    }

    // If stored as external HTTPS URL, redirect
    if (emp.avatarUrl.startsWith('https://')) {
      return NextResponse.redirect(emp.avatarUrl);
    }

    return new NextResponse(null, { status: 404 });
  } catch (error) {
    console.error('[GET /api/employees/[id]/avatar Error]', error);
    return new NextResponse(null, { status: 500 });
  }
}
