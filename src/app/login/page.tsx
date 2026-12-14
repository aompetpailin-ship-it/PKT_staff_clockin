'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: 'ADMIN' | 'PARTNER';
  mustChangePassword: boolean;
  permittedBranchIds: string[];
  permittedBranchSlugs: string[];
}

function resolvePostLoginPath(role: 'ADMIN' | 'PARTNER', nextParam: string | null): string {
  const safeNext =
    nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : null;

  if (role === 'PARTNER') {
    if (safeNext && (safeNext === '/pnl' || safeNext.startsWith('/pnl/'))) {
      return safeNext;
    }
    return '/pnl';
  }

  return safeNext || '/admin';
}

function LoginPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = searchParams.get('next');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);

  // Forced password change flow when mustChangePassword is true
  const [pendingUser, setPendingUser] = useState<AuthUser | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [isChangingPw, setIsChangingPw] = useState(false);

  useEffect(() => {
    let active = true;
    async function checkExistingSession() {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (!active) return;
        if (res.ok) {
          const data = await res.json();
          if (data.authenticated && data.user) {
            const u = data.user as AuthUser;
            if (u.mustChangePassword) {
              setPendingUser(u);
            } else {
              router.replace(resolvePostLoginPath(u.role, nextParam));
              return;
            }
          }
        }
      } catch {
        // Ignore network error on initial check
      } finally {
        if (active) setCheckingSession(false);
      }
    }
    checkExistingSession();
    return () => {
      active = false;
    };
  }, [router, nextParam]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.error || 'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง');
        return;
      }

      const user = data.user as AuthUser;
      if (user.mustChangePassword) {
        setPendingUser(user);
        setCurrentPassword(password);
        setPassword('');
        return;
      }

      router.replace(resolvePostLoginPath(user.role, nextParam));
      router.refresh();
    } catch {
      setError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);

    if (newPassword.length < 8) {
      setPwError('รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 8 ตัวอักษร');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('ยืนยันรหัสผ่านใหม่ไม่ตรงกัน');
      return;
    }

    setIsChangingPw(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setPwError(data.error || 'ไม่สามารถเปลี่ยนรหัสผ่านได้');
        return;
      }

      const role = pendingUser?.role ?? 'PARTNER';
      router.replace(resolvePostLoginPath(role, nextParam));
      router.refresh();
    } catch {
      setPwError('เกิดข้อผิดพลาดในการเชื่อมต่อ กรุณาลองใหม่');
    } finally {
      setIsChangingPw(false);
    }
  };

  if (checkingSession) {
    return (
      <div className="max-w-md mx-auto py-16 text-center text-xs font-bold text-stone-500">
        กำลังตรวจสอบสถานะการเข้าสู่ระบบ...
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto py-8 px-2">
      <div className="bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-[#EBE4D8] space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-16 h-16 bg-[#FCFAF7] p-2 rounded-2xl shadow-xs border border-[#E8E1D5]">
            <img src="/logo.png" alt="ร้านผมขอทอด" className="w-full h-full object-contain" />
          </div>
          <div>
            <h1 className="text-xl font-black text-stone-900">
              {pendingUser ? 'ตั้งรหัสผ่านใหม่เพื่อความปลอดภัย' : 'เข้าสู่ระบบร้านผมขอทอด'}
            </h1>
            <p className="text-xs text-[#F97316] font-bold mt-1">
              {pendingUser
                ? `บัญชี: ${pendingUser.displayName} (${pendingUser.username})`
                : 'Unified Management Platform • Admin & Partner'}
            </p>
          </div>
        </div>

        {pendingUser ? (
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="p-3 bg-amber-50 text-amber-900 border border-amber-200 rounded-2xl text-xs font-semibold">
              กรุณาเปลี่ยนรหัสผ่านชั่วคราวก่อนเริ่มใช้งานระบบ (อย่างน้อย 8 ตัวอักษร)
            </div>

            {pwError && (
              <div className="p-3 bg-red-50 text-red-800 border border-red-200 rounded-2xl text-xs font-bold text-center">
                ⚠️ {pwError}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                รหัสผ่านเดิม
              </label>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="w-full p-3 bg-[#FAF5EF] border border-[#E5DDD4] text-stone-900 rounded-2xl text-xs font-bold focus:ring-2 focus:ring-[#F97316] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)
              </label>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full p-3 bg-[#FAF5EF] border border-[#E5DDD4] text-stone-900 rounded-2xl text-xs font-bold focus:ring-2 focus:ring-[#F97316] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-700 mb-1.5">
                ยืนยันรหัสผ่านใหม่
              </label>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full p-3 bg-[#FAF5EF] border border-[#E5DDD4] text-stone-900 rounded-2xl text-xs font-bold focus:ring-2 focus:ring-[#F97316] outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isChangingPw}
              className="w-full bg-[#F97316] hover:bg-[#EA580C] text-white font-extrabold py-3.5 px-4 rounded-2xl text-xs md:text-sm shadow-xs transition disabled:opacity-50"
            >
              {isChangingPw ? 'กำลังบันทึก...' : 'บันทึกรหัสผ่านใหม่และเข้าสู่ระบบ'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            {error && (
              <div className="p-3 bg-red-50 text-red-800 border border-red-200 rounded-2xl text-xs font-bold text-center">
                ⚠️ {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-stone-800 mb-1.5">
                ชื่อผู้ใช้งาน (Username)
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="กรอกชื่อผู้ใช้งาน"
                required
                autoComplete="username"
                className="w-full p-3 bg-[#FAF5EF] border border-[#E5DDD4] text-stone-900 rounded-2xl text-xs font-bold focus:ring-2 focus:ring-[#F97316] outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-stone-800 mb-1.5">
                รหัสผ่าน (Password)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="กรอกรหัสผ่าน"
                required
                autoComplete="current-password"
                className="w-full p-3 bg-[#FAF5EF] border border-[#E5DDD4] text-stone-900 rounded-2xl text-xs font-bold focus:ring-2 focus:ring-[#F97316] outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full bg-[#2D2A26] hover:bg-[#1E1C1A] text-white font-extrabold py-3.5 px-4 rounded-2xl text-xs md:text-sm shadow-xs transition disabled:opacity-50"
            >
              {isSubmitting ? 'กำลังตรวจสอบ...' : 'เข้าสู่ระบบ'}
            </button>
          </form>
        )}

        <div className="pt-3 border-t border-[#EBE4D8] text-center space-y-1">
          <p className="text-[11px] text-stone-500 font-semibold">
            Admin เข้าถึงทุกเมนูและทุกสาขา • Partner เข้าถึงรายงาน P&amp;L เมืองทอง &amp; ปิ่นเกล้า
          </p>
          <p className="text-[11px] text-stone-400">
            พนักงานหน้าร้านไม่ต้องเข้าสู่ระบบ สามารถลงเวลาได้ที่หน้าหลัก (Staff Clock-In)
          </p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-md mx-auto py-16 text-center text-xs font-bold text-stone-500">
          กำลังโหลดหน้าเข้าสู่ระบบ...
        </div>
      }
    >
      <LoginPageContent />
    </Suspense>
  );
}
