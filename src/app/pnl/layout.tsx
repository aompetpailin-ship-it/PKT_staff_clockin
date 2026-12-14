import React, { Suspense } from 'react';
import { PnlProvider } from '@/components/pnl/PnlContext';
import { PnlShell } from '@/components/pnl/PnlShell';

export const metadata = {
  title: 'ระบบวิเคราะห์ P&L - ร้านผมขอทอด',
  description: 'แดชบอร์ดวิเคราะห์รายรับ รายจ่าย งบประมาณ กำไรสุทธิ และสัดส่วนผู้ถือหุ้น ร้านผมขอทอด',
};

export default function PnlLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center text-sm font-semibold text-slate-500">
          กำลังโหลดระบบ P&amp;L...
        </div>
      }
    >
      <PnlProvider>
        <PnlShell>{children}</PnlShell>
      </PnlProvider>
    </Suspense>
  );
}
