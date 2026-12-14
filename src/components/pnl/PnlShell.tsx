'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Compass,
  DollarSign,
  LayoutDashboard,
  Loader2,
  LogOut,
  Receipt,
  Settings,
  ShieldCheck,
  Sliders,
  UserCheck,
} from 'lucide-react';
import { usePnlContext } from './PnlContext';
import { PnlFilterBar } from './PnlFilterBar';
import { cn } from './format';

const PNL_NAV_ITEMS = [
  {
    href: '/pnl',
    label: 'แดชบอร์ดวิเคราะห์',
    shortLabel: 'แดชบอร์ด',
    title: 'แดชบอร์ดสรุปรายรับรายจ่าย (P&L)',
    subtitle: 'วิเคราะห์ผลประกอบการ สัดส่วนช่องทางขาย งบประมาณ และปันผลผู้ถือหุ้น',
    icon: LayoutDashboard,
  },
  {
    href: '/pnl/budget',
    label: 'ปรับแต่งงบประมาณ',
    shortLabel: 'งบประมาณ',
    title: 'ปรับแต่งเป้าหมายงบประมาณ & What-If Simulator',
    subtitle: 'กำหนดเพดานงบประมาณ (% ของยอดขาย) และจำลองการลดต้นทุนแบบเรียลไทม์',
    icon: Sliders,
  },
  {
    href: '/pnl/transactions',
    label: 'ประวัติธุรกรรม',
    shortLabel: 'ธุรกรรม',
    title: 'บัญชีรายการธุรกรรม (Transaction Ledger)',
    subtitle: 'ค้นหา กรอง เพิ่มรายจ่าย/ขายน้ำมัน นำเข้า-ส่งออก CSV และเชื่อมโยงยอดขายรายวัน',
    icon: Receipt,
  },
  {
    href: '/pnl/intelligence',
    label: 'วิเคราะห์กลยุทธ์ผู้บริหาร',
    shortLabel: 'กลยุทธ์',
    title: 'ศูนย์วิเคราะห์กลยุทธ์ผู้บริหาร (Strategic Intelligence)',
    subtitle: 'แนวโน้มระยะยาว กำไรแท้จริงรายช่องทาง จุดคุ้มทุนรายวัน และคะแนนสุขภาพสาขา',
    icon: Compass,
  },
] as const;

export function PnlShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, authLoading, theme, logout } = usePnlContext();

  // Print view renders clean A4 document without navigation chrome
  if (pathname === '/pnl/print') {
    return <div className="bg-white text-slate-900">{children}</div>;
  }

  if (authLoading) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 rounded-3xl border border-slate-200 bg-white/80 p-10 text-slate-600">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
        <p className="text-sm font-semibold">กำลังตรวจสอบสิทธิ์เข้าใช้งานระบบ P&amp;L...</p>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  const isAdmin = user.role === 'ADMIN';
  const activeNav =
    PNL_NAV_ITEMS.find((item) =>
      item.href === '/pnl'
        ? pathname === '/pnl'
        : pathname.startsWith(item.href)
    ) ?? PNL_NAV_ITEMS[0];

  return (
    <div className={cn(theme === 'dark' && 'dark')}>
      <div className="min-h-[82vh] rounded-3xl border border-slate-200/80 bg-slate-50 text-slate-900 shadow-sm transition-colors dark:border-slate-700/80 dark:bg-slate-950 dark:text-slate-100">
        {/* Top Unified Navigation Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 py-3 backdrop-blur rounded-t-3xl dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-sm">
              <DollarSign className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                  ผมขอทอด P&amp;L
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  PostgreSQL Live
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isAdmin
                  ? 'สิทธิ์ผู้บริหาร (Admin) • เข้าถึงครบ 4 สาขา'
                  : `สิทธิ์ผู้ถือหุ้น (Partner) • ${user.permittedBranchSlugs.length} สาขา`}
              </p>
            </div>
          </div>

          {/* Admin-only cross-module navigation (strictly hidden for Partners!) */}
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>HR / Admin</span>
                </Link>
                <Link
                  href="/sales"
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                >
                  <DollarSign className="h-3.5 w-3.5 text-emerald-500" />
                  <span>ลงยอดขาย</span>
                </Link>
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-xs">
                  <LayoutDashboard className="h-3.5 w-3.5" />
                  <span>P&amp;L</span>
                </span>
              </div>
            )}

            {/* User badge + Logout */}
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-700 dark:bg-slate-800">
              {isAdmin ? (
                <ShieldCheck className="h-4 w-4 text-indigo-500" />
              ) : (
                <UserCheck className="h-4 w-4 text-amber-500" />
              )}
              <div className="leading-tight">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {user.displayName}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isAdmin ? 'Admin' : 'ผู้ถือหุ้น'}
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                title="ออกจากระบบ"
                className="ml-1 rounded-lg p-1.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-rose-500/20 dark:hover:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* 4-View P&L Tabs (Desktop/Tablet) */}
        <nav
          aria-label="P&L Navigation"
          className="hidden sm:flex items-center gap-1.5 border-b border-slate-200/80 bg-white/60 px-4 py-2 dark:border-slate-800 dark:bg-slate-900/50"
        >
          {PNL_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/pnl'
                ? pathname === '/pnl'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition',
                  isActive
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Main Content Container */}
        <div className="space-y-5 p-4 pb-24 sm:p-6 sm:pb-8">
          {/* View Title + Global Filter Bar */}
          <div className="flex flex-col gap-3">
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
                {activeNav.title}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
                {activeNav.subtitle}
              </p>
            </div>
            <PnlFilterBar />
          </div>

          {children}
        </div>

        {/* Sticky Mobile Bottom Navigation (4 P&L Views) */}
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur sm:hidden dark:border-slate-800 dark:bg-slate-900/95">
          {PNL_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/pnl'
                ? pathname === '/pnl'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-bold transition',
                  isActive
                    ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300'
                    : 'text-slate-500 dark:text-slate-400'
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{item.shortLabel}</span>
              </Link>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
