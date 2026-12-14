import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const SESSION_COOKIE_NAME = 'pkt_session';

const PROTECTED_PAGE_PREFIXES = ['/admin', '/sales', '/pnl'];

/**
 * Edge middleware guards protected UI routes (/admin/**, /sales/**, /pnl/**)
 * by requiring the HTTP-only pkt_session cookie. Full DB session validation,
 * expiry checks, and role/branch RBAC are enforced server-side in requireAuth().
 *
 * Public routes kept unobstructed:
 * - `/` (Staff LINE LIFF clock-in)
 * - `/login` (Unified Admin & Partner login)
 * - `/api/line/sales-webhook` (LINE Messaging API webhook - HMAC verified)
 * - `/api/attendance/clock-in`, `/api/attendance/clock-out`, `/api/attendance/audit-morning`
 */
export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const isProtectedPage = PROTECTED_PAGE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  if (!isProtectedPage) {
    return NextResponse.next();
  }

  const sessionToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!sessionToken || sessionToken.trim().length < 32) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('next', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*', '/sales/:path*', '/pnl/:path*'],
};
