import crypto from 'crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const SESSION_COOKIE_NAME = 'pkt_session';
export const LEGACY_ADMIN_COOKIE_NAME = 'pkt_admin_user';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days

export type AppRole = 'ADMIN' | 'PARTNER';

export interface SessionUser {
  id: string;
  username: string;
  displayName: string;
  role: AppRole;
  mustChangePassword: boolean;
  permittedBranchIds: string[];
  permittedBranchSlugs: string[];
}

export type RequireAuthResult =
  | { ok: true; user: SessionUser }
  | { ok: false; response: NextResponse };

export interface RequireAuthOptions {
  request?: Request;
  roles?: AppRole[];
  branchId?: string | null;
  branchSlug?: string | null;
}

const SCRYPT_KEYLEN = 64;

/**
 * Hash a password using Node.js built-in crypto.scrypt with a 16-byte random salt.
 * Format: scrypt$<saltHex>$<derivedKeyHex>
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEYLEN, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

/**
 * Verify a plaintext password against a stored scrypt hash using constant-time comparison.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3) {
    return false;
  }
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) {
    return false;
  }

  const expected = Buffer.from(hashHex, 'hex');
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, expected.length, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });

  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Hash a raw session token with SHA-256 before storing or querying in UserSession.
 */
export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Create a new database-backed session for an AppUser.
 */
export async function createSession(
  userId: string,
  meta?: { ipAddress?: string | null; userAgent?: string | null }
): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await prisma.userSession.create({
    data: {
      tokenHash,
      userId,
      expiresAt,
      ipAddress: meta?.ipAddress ?? null,
      userAgent: meta?.userAgent ?? null,
    },
  });

  return { token, expiresAt };
}

/**
 * Set the HTTP-only secure session cookie on a NextResponse.
 */
export function setSessionCookie(response: NextResponse, token: string, expiresAt: Date): void {
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
    maxAge: SESSION_TTL_SECONDS,
  });
  // Always clear legacy unsigned cookie
  response.cookies.delete(LEGACY_ADMIN_COOKIE_NAME);
}

/**
 * Clear session cookies on logout.
 */
export function clearSessionCookie(response: NextResponse): void {
  response.cookies.delete(SESSION_COOKIE_NAME);
  response.cookies.delete(LEGACY_ADMIN_COOKIE_NAME);
}

function parseCookieHeader(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

async function readSessionToken(request?: Request): Promise<string | null> {
  if (request) {
    const fromHeader = parseCookieHeader(request.headers.get('cookie'), SESSION_COOKIE_NAME);
    if (fromHeader) return fromHeader;
  }
  try {
    const store = await cookies();
    return store.get(SESSION_COOKIE_NAME)?.value ?? null;
  } catch {
    return null;
  }
}

/**
 * Resolve the currently authenticated AppUser from the HTTP-only session cookie.
 * Returns null if unauthenticated, expired, or user is inactive.
 */
export async function getSession(request?: Request): Promise<SessionUser | null> {
  const rawToken = await readSessionToken(request);
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const session = await prisma.userSession.findUnique({
    where: { tokenHash },
    include: {
      user: {
        include: {
          branchAccess: {
            include: {
              branch: {
                select: { id: true, slug: true, status: true },
              },
            },
          },
        },
      },
    },
  });

  if (!session || !session.user || !session.user.isActive) {
    return null;
  }

  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.userSession.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  const role: AppRole = session.user.role === 'ADMIN' ? 'ADMIN' : 'PARTNER';

  let permittedBranchIds: string[];
  let permittedBranchSlugs: string[];

  if (role === 'ADMIN') {
    const allBranches = await prisma.branch.findMany({
      select: { id: true, slug: true },
      orderBy: { sortOrder: 'asc' },
    });
    permittedBranchIds = allBranches.map((b) => b.id);
    permittedBranchSlugs = allBranches
      .map((b) => b.slug)
      .filter((s): s is string => Boolean(s));
  } else {
    permittedBranchIds = session.user.branchAccess.map((ba) => ba.branchId);
    permittedBranchSlugs = session.user.branchAccess
      .map((ba) => ba.branch.slug)
      .filter((s): s is string => Boolean(s));
  }

  return {
    id: session.user.id,
    username: session.user.username,
    displayName: session.user.displayName,
    role,
    mustChangePassword: session.user.mustChangePassword,
    permittedBranchIds,
    permittedBranchSlugs,
  };
}

/**
 * Destroy the current session row in PostgreSQL.
 */
export async function destroySession(request?: Request): Promise<void> {
  const rawToken = await readSessionToken(request);
  if (!rawToken) return;
  const tokenHash = hashSessionToken(rawToken);
  await prisma.userSession.deleteMany({ where: { tokenHash } }).catch(() => {});
}

/**
 * Return permitted branch IDs for a verified session user.
 */
export function getPermittedBranchIds(session: SessionUser): string[] {
  return [...session.permittedBranchIds];
}

/**
 * Find an active AppUser by canonical username OR registered login alias (e.g. "aom" -> "aommyisme", "kit" -> "krit").
 * Aliases are ONLY resolved at login; everywhere else uses canonical username & userId.
 */
export async function findUserByLoginIdentifier(identifier: string) {
  const normalized = identifier.trim().toLowerCase();
  if (!normalized) return null;

  return prisma.appUser.findFirst({
    where: {
      OR: [
        { username: normalized },
        { aliases: { has: normalized } },
      ],
    },
    include: {
      branchAccess: {
        include: {
          branch: {
            select: { id: true, slug: true, code: true, displayNameTh: true },
          },
        },
      },
    },
  });
}

/**
 * Enforce server-side authentication, role RBAC, and branch scope on API routes.
 */
export async function requireAuth(options: RequireAuthOptions = {}): Promise<RequireAuthResult> {
  const user = await getSession(options.request);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'กรุณาเข้าสู่ระบบก่อนใช้งาน (Unauthorized)' },
        { status: 401 }
      ),
    };
  }

  if (options.roles && options.roles.length > 0 && !options.roles.includes(user.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, error: 'ไม่มีสิทธิ์เข้าถึงส่วนนี้ (Forbidden)' },
        { status: 403 }
      ),
    };
  }

  if (user.role !== 'ADMIN') {
    if (options.branchId && options.branchId !== 'all' && !user.permittedBranchIds.includes(options.branchId)) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, error: 'ไม่มีสิทธิ์เข้าถึงข้อมูลสาขานี้ (Branch Forbidden)' },
          { status: 403 }
        ),
      };
    }

    if (
      options.branchSlug &&
      options.branchSlug !== 'all' &&
      !user.permittedBranchSlugs.includes(options.branchSlug.toLowerCase())
    ) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, error: 'ไม่มีสิทธิ์เข้าถึงข้อมูลสาขานี้ (Branch Forbidden)' },
          { status: 403 }
        ),
      };
    }
  }

  return { ok: true, user };
}

export interface LiffVerifyResult {
  valid: boolean;
  lineUserId?: string;
  displayName?: string;
  pictureUrl?: string;
  error?: string;
}

/**
 * Verify a LINE LIFF ID Token server-side via LINE's OAuth2 verify endpoint.
 * Never trust a client-submitted lineUserId without verifying the ID Token.
 */
export async function verifyLiffIdToken(idToken: string): Promise<LiffVerifyResult> {
  const clientId =
    process.env.LINE_LOGIN_CHANNEL_ID ||
    process.env.NEXT_PUBLIC_LIFF_CHANNEL_ID;

  if (!idToken || !idToken.trim()) {
    return { valid: false, error: 'Missing LIFF ID Token' };
  }

  if (!clientId) {
    return { valid: false, error: 'LINE_LOGIN_CHANNEL_ID is not configured on server' };
  }

  try {
    const params = new URLSearchParams();
    params.set('id_token', idToken.trim());
    params.set('client_id', clientId.trim());

    const res = await fetch('https://api.line.me/oauth2/v2.1/verify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      cache: 'no-store',
    });

    if (!res.ok) {
      return { valid: false, error: `LINE verify rejected token (${res.status})` };
    }

    const data = (await res.json()) as {
      sub?: string;
      name?: string;
      picture?: string;
      exp?: number;
    };

    if (!data.sub) {
      return { valid: false, error: 'Invalid LINE token payload (missing sub)' };
    }

    return {
      valid: true,
      lineUserId: data.sub,
      displayName: data.name,
      pictureUrl: data.picture,
    };
  } catch (error) {
    console.error('[verifyLiffIdToken Error]', error);
    return { valid: false, error: 'Failed to contact LINE verification service' };
  }
}
