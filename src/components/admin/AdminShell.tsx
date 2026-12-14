'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

export interface AdminAuthUser {
  id: string;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'PARTNER';
  mustChangePassword: boolean;
  permittedBranchIds: string[];
  permittedBranchSlugs: string[];
}

const AdminUserContext = createContext<AdminAuthUser | null>(null);

export function useAdminUser(): AdminAuthUser | null {
  return useContext(AdminUserContext);
}

const ADMIN_NAV_ITEMS = [
  { href: '/admin', label: 'ภาพรวม', icon: '📊', exact: true },
  { href: '/admin/attendance', label: 'ลงเวลา & ลางาน', icon: '⏰', exact: false },
  { href: '/admin/payroll', label: 'เงินเดือน & โบนัส', icon: '💵', exact: false },
  { href: '/admin/employees', label: 'พนักงาน', icon: '👥', exact: false },
  { href: '/admin/settings', label: 'ตั้งค่า & Audit', icon: '⚙️', exact: false },
];

export default function AdminShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AdminAuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function verifySession() {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (!active) return;

        if (!res.ok) {
          router.replace(`/login?next=${encodeURIComponent(pathname || '/admin')}`);
          return;
        }

        const data = await res.json();
        if (!data.authenticated || !data.user) {
          router.replace(`/login?next=${encodeURIComponent(pathname || '/admin')}`);
          return;
        }

        const authUser = data.user as AdminAuthUser;
        if (authUser.mustChangePassword) {
          router.replace('/login');
          return;
        }

        if (authUser.role !== 'ADMIN') {
          router.replace('/pnl');
          return;
        }

        setUser(authUser);
      } catch {
        if (active) {
          router.replace('/login');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    verifySession();
    return () => {
      active = false;
    };
  }, [router, pathname]);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    router.replace('/login');
    router.refresh();
  };

  if (loading || !user) {
    return (
      <div className="py-16 text-center space-y-2">
        <div className="w-8 h-8 border-2 border-[#F97316] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs font-bold text-stone-500">กำลังตรวจสอบสิทธิ์ผู้ดูแลระบบ...</p>
      </div>
    );
  }

  return (
    <AdminUserContext.Provider value={user}>
      <div className="space-y-5">
        {/* Unified Admin Header & Navigation */}
        <div className="bg-white rounded-3xl border border-[#EBE4D8] p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="bg-[#2D2A26] text-white text-[10px] font-black px-2.5 py-1 rounded-full">
                ADMIN PORTAL
              </span>
              <span className="text-sm font-extrabold text-stone-900">
                {user.displayName}{' '}
                <span className="text-xs font-semibold text-stone-400">({user.username})</span>
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Link
                href="/sales"
                className="px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#EA580C] border border-orange-200 text-xs font-extrabold transition"
              >
                💰 ลงยอดขาย
              </Link>
              <Link
                href="/pnl"
                className="px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-extrabold transition"
              >
                📈 รายงาน P&amp;L
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-red-50 hover:text-red-700 text-stone-700 text-xs font-bold transition cursor-pointer"
              >
                ออกจากระบบ
              </button>
            </div>
          </div>

          <nav className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {ADMIN_NAV_ITEMS.map((item) => {
              const isActive = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname?.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3.5 py-2 rounded-2xl text-xs font-extrabold whitespace-nowrap transition flex items-center gap-1.5 ${
                    isActive
                      ? 'bg-[#F97316] text-white shadow-xs'
                      : 'bg-[#FAF5EF] text-stone-700 hover:bg-[#EFE8E2]'
                  }`}
                >
                  <span>{item.icon}</span>
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Route Content */}
        <div>{children}</div>
      </div>
    </AdminUserContext.Provider>
  );
}
