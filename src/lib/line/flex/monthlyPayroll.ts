import type { LineMessageObject } from '@/lib/line/client';
import type {
  MonthlyPayrollSummary,
  PayrollEmployeeSummary,
} from '@/lib/payroll/summary';

const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const BRANCH_THEME_BY_CODE: Record<string, { headerBg: string; accent: string; emoji: string }> = {
  B1: { headerBg: '#991B1B', accent: '#DC2626', emoji: '🔴' },
  B2: { headerBg: '#075985', accent: '#0284C7', emoji: '🔵' },
  B3: { headerBg: '#065F46', accent: '#059669', emoji: '🟢' },
  B4: { headerBg: '#9A3412', accent: '#EA580C', emoji: '🟠' },
};

export function formatThaiMonthYearShort(monthYear: string): string {
  const [yStr, mStr] = monthYear.split('-');
  const y = parseInt(yStr, 10);
  const m = parseInt(mStr, 10);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return monthYear;
  return `${THAI_MONTHS_SHORT[m - 1]} ${y + 543}`;
}

function fmtMoney(n: number): string {
  const abs = Math.round(Math.abs(n) * 100) / 100;
  return abs.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function fmtSignedBaht(n: number): string {
  if (n > 0) return `+฿${fmtMoney(n)}`;
  if (n < 0) return `-฿${fmtMoney(n)}`;
  return '฿0';
}

function buildEmployeeDisplayName(emp: PayrollEmployeeSummary['employee']): string {
  const nick = emp.nickname?.trim();
  const full = emp.fullName?.trim() || '';
  const roleTag = emp.role === 'MANAGER' ? ' [MGR]' : '';
  if (nick && full && nick.toLowerCase() !== full.toLowerCase()) {
    const firstWord = full.split(/\s+/)[0];
    if (firstWord.toLowerCase() !== nick.toLowerCase()) {
      return `${nick} (${firstWord})${roleTag}`;
    }
  }
  return `${nick || full || 'พนักงาน'}${roleTag}`;
}

function buildFullTimeRowBox(row: PayrollEmployeeSummary): Record<string, unknown> {
  const fullDays = row.fullDayShiftsCount ?? row.shiftsCount;
  const eveCovers = row.eveningCoverShiftsCount ?? 0;
  const daysText =
    eveCovers > 0 ? `เข้า ${fullDays} วัน + ${eveCovers} กะเย็น` : `เข้า ${fullDays} วัน`;

  const parts: string[] = [daysText];
  if (row.employee.excludeFromSalesBonus && row.bonusAmount === 0) {
    parts.push('โบนัส: ยกเว้น');
  } else {
    parts.push(`โบนัส ${row.bonusAmount > 0 ? `+${fmtMoney(row.bonusAmount)}` : '0'}`);
  }

  parts.push(
    row.diligenceAmount > 0
      ? `ขยัน +${fmtMoney(row.diligenceAmount)}`
      : 'ขยัน 0'
  );

  if ((row.extraWorkdayPay || 0) > 0) {
    parts.push(`พิเศษB2 +${fmtMoney(row.extraWorkdayPay)}`);
  }
  if (row.emergencyPay > 0) {
    parts.push(`ฉุกเฉิน +${fmtMoney(row.emergencyPay)}`);
  }
  if (row.totalWeekendDeduction > 0) {
    parts.push(`หัก -${fmtMoney(row.totalWeekendDeduction)}`);
  }

  const hasAttendanceIssues =
    row.absentCount > 0 || row.leaveCount > 0 || row.lateCount > 0;
  const attendanceLine = hasAttendanceIssues
    ? `⚠️ สาย ${row.lateCount} • ลา ${row.leaveCount} • ขาด ${row.absentCount}`
    : `✅ สาย 0 • ลา 0 • ขาด 0`;
  const attendanceColor =
    row.absentCount > 0 || row.lateCount >= 4
      ? '#DC2626'
      : hasAttendanceIssues
      ? '#B45309'
      : '#15803D';

  const netColor =
    row.totalNetPay > 0 ? '#047857' : row.totalNetPay < 0 ? '#DC2626' : '#64748B';

  return {
    type: 'box',
    layout: 'vertical',
    spacing: 'xs',
    paddingTop: 'sm',
    paddingBottom: 'sm',
    contents: [
      {
        type: 'box',
        layout: 'horizontal',
        contents: [
          {
            type: 'text',
            text: buildEmployeeDisplayName(row.employee),
            size: 'xs',
            weight: 'bold',
            color: '#1C1917',
            flex: 5,
            wrap: true,
          },
          {
            type: 'text',
            text: fmtSignedBaht(row.totalNetPay),
            size: 'xs',
            weight: 'bold',
            color: netColor,
            align: 'end',
            flex: 2,
          },
        ],
      },
      {
        type: 'text',
        text: parts.join(' • '),
        size: 'xxs',
        color: '#57534E',
        wrap: true,
      },
      {
        type: 'text',
        text: attendanceLine,
        size: 'xxs',
        weight: hasAttendanceIssues ? 'bold' : 'regular',
        color: attendanceColor,
        wrap: true,
      },
    ],
  };
}

function buildPartTimeRowBox(row: PayrollEmployeeSummary): Record<string, unknown> {
  const pt = row.partTimeHours;
  const label = `${row.employee.nickname || row.employee.fullName} (PT)`;
  const rightText = pt ? `${pt.totalHours.toFixed(2)} ชม.` : `${row.shiftsCount} กะ`;
  const detailText = pt
    ? `เข้า ${pt.validDaysCount} วัน • ปกติ ${pt.regularHours.toFixed(2)} ชม. • OT ${pt.otHours.toFixed(2)} ชม.`
    : `จำนวนกะ ${row.shiftsCount}`;

  const contents: Record<string, unknown>[] = [
    {
      type: 'box',
      layout: 'horizontal',
      contents: [
        {
          type: 'text',
          text: label,
          size: 'xs',
          weight: 'bold',
          color: '#1C1917',
          flex: 5,
          wrap: true,
        },
        {
          type: 'text',
          text: rightText,
          size: 'xs',
          weight: 'bold',
          color: '#C2410C',
          align: 'end',
          flex: 3,
        },
      ],
    },
    {
      type: 'text',
      text: detailText,
      size: 'xxs',
      color: '#57534E',
      wrap: true,
    },
  ];

  if (pt && pt.pendingReviewDaysCount > 0) {
    contents.push({
      type: 'text',
      text: `⚠️ รอแก้เวลาออก ${pt.pendingReviewDaysCount} วัน`,
      size: 'xxs',
      weight: 'bold',
      color: '#B45309',
    });
  }

  return {
    type: 'box',
    layout: 'vertical',
    spacing: 'xs',
    paddingTop: 'sm',
    paddingBottom: 'sm',
    contents,
  };
}

export interface BranchPayrollCardInput {
  code: string;
  nameTh: string;
  fullTimeRows: PayrollEmployeeSummary[];
  partTimeRows: PayrollEmployeeSummary[];
}

export function buildBranchPayrollBubble(params: {
  monthYear: string;
  branch: BranchPayrollCardInput;
  payrollUrl?: string;
}): Record<string, unknown> {
  const { monthYear, branch, payrollUrl } = params;
  const theme = BRANCH_THEME_BY_CODE[branch.code] || {
    headerBg: '#292524',
    accent: '#EA580C',
    emoji: '🏪',
  };
  const thaiMonth = formatThaiMonthYearShort(monthYear);
  const totalStaff = branch.fullTimeRows.length + branch.partTimeRows.length;

  const bodyContents: Record<string, unknown>[] = [];

  if (branch.fullTimeRows.length === 0 && branch.partTimeRows.length === 0) {
    bodyContents.push({
      type: 'text',
      text: 'ไม่มีข้อมูลพนักงานในเดือนนี้',
      size: 'xs',
      color: '#78716C',
      align: 'center',
      margin: 'md',
    });
  } else {
    branch.fullTimeRows.forEach((row, idx) => {
      if (idx > 0) {
        bodyContents.push({ type: 'separator', color: '#F1EBE2' });
      }
      bodyContents.push(buildFullTimeRowBox(row));
    });

    if (branch.partTimeRows.length > 0) {
      if (branch.fullTimeRows.length > 0) {
        bodyContents.push({ type: 'separator', color: '#E5DDD4', margin: 'sm' });
      }
      bodyContents.push({
        type: 'text',
        text: '⏳ พนักงาน Part-Time',
        size: 'xxs',
        weight: 'bold',
        color: '#9A3412',
        margin: 'sm',
      });
      branch.partTimeRows.forEach((row, idx) => {
        if (idx > 0) {
          bodyContents.push({ type: 'separator', color: '#F1EBE2' });
        }
        bodyContents.push(buildPartTimeRowBox(row));
      });
    }
  }

  const branchBonus = branch.fullTimeRows.reduce((s, r) => s + r.bonusAmount, 0);
  const branchDiligence = branch.fullTimeRows.reduce((s, r) => s + r.diligenceAmount, 0);
  const branchExtraB2 = branch.fullTimeRows.reduce((s, r) => s + (r.extraWorkdayPay || 0), 0);
  const branchEmergency = branch.fullTimeRows.reduce((s, r) => s + r.emergencyPay, 0);
  const branchDeduct = branch.fullTimeRows.reduce((s, r) => s + r.totalWeekendDeduction, 0);
  const branchNet = branch.fullTimeRows.reduce((s, r) => s + r.totalNetPay, 0);

  const summaryParts = [
    `โบนัส +${fmtMoney(branchBonus)}`,
    `ขยัน +${fmtMoney(branchDiligence)}`,
  ];
  if (branchExtraB2 > 0) summaryParts.push(`พิเศษB2 +${fmtMoney(branchExtraB2)}`);
  if (branchEmergency > 0) summaryParts.push(`ฉุกเฉิน +${fmtMoney(branchEmergency)}`);
  if (branchDeduct > 0) summaryParts.push(`หัก -${fmtMoney(branchDeduct)}`);

  const footerContents: Record<string, unknown>[] = [
    {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#FAF5EF',
      cornerRadius: 'md',
      paddingAll: 'md',
      spacing: 'xs',
      contents: [
        {
          type: 'text',
          text: summaryParts.join(' • '),
          size: 'xxs',
          color: '#57534E',
          wrap: true,
        },
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            {
              type: 'text',
              text: 'รวมเงินพิเศษสุทธิสาขา',
              size: 'xs',
              weight: 'bold',
              color: '#292524',
              flex: 5,
            },
            {
              type: 'text',
              text: fmtSignedBaht(branchNet),
              size: 'sm',
              weight: 'bold',
              color: branchNet >= 0 ? '#047857' : '#DC2626',
              align: 'end',
              flex: 3,
            },
          ],
        },
      ],
    },
  ];

  if (payrollUrl && payrollUrl.startsWith('https://')) {
    footerContents.push({
      type: 'button',
      style: 'primary',
      color: theme.accent,
      height: 'sm',
      margin: 'sm',
      action: {
        type: 'uri',
        label: '📊 เปิดหน้าสรุปเงินเดือน',
        uri: payrollUrl,
      },
    });
  }

  return {
    type: 'bubble',
    size: 'mega',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: theme.headerBg,
      paddingAll: 'md',
      spacing: 'xs',
      contents: [
        {
          type: 'box',
          layout: 'horizontal',
          alignItems: 'center',
          contents: [
            {
              type: 'text',
              text: `${theme.emoji} สาขา${branch.nameTh} (${branch.code})`,
              size: 'md',
              weight: 'bold',
              color: '#FFFFFF',
              flex: 6,
              wrap: true,
            },
            {
              type: 'text',
              text: `${totalStaff} คน`,
              size: 'xs',
              weight: 'bold',
              color: '#FDE68A',
              align: 'end',
              flex: 2,
            },
          ],
        },
        {
          type: 'text',
          text: `สรุปเข้างาน & เงินพิเศษ • ${thaiMonth}`,
          size: 'xxs',
          color: '#E7E5E4',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      paddingAll: 'md',
      spacing: 'none',
      contents: bodyContents,
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      paddingAll: 'md',
      paddingTop: 'none',
      contents: footerContents,
    },
  };
}

/**
 * Builds a single LINE Flex Carousel (1 bubble per active branch, ordered by sortOrder/code)
 * summarizing monthly staff attendance, bonus, diligence, B2 extra pay, deductions, and Part-Time hours.
 */
export function buildMonthlyPayrollCarouselFlex(params: {
  summary: MonthlyPayrollSummary;
  branches: Array<{ id: string; code: string; displayNameTh?: string | null; name: string }>;
  payrollUrl?: string;
}): LineMessageObject {
  const { summary, branches, payrollUrl } = params;
  const thaiMonth = formatThaiMonthYearShort(summary.monthYear);

  const bubbles: Record<string, unknown>[] = [];

  for (const b of branches) {
    const ft = summary.fullTimePayroll.filter((r) => r.employee.homeBranchId === b.id);
    const pt = summary.partTimePayroll.filter((r) => r.employee.homeBranchId === b.id);
    if (ft.length === 0 && pt.length === 0) continue;

    bubbles.push(
      buildBranchPayrollBubble({
        monthYear: summary.monthYear,
        branch: {
          code: b.code,
          nameTh: b.displayNameTh || b.name,
          fullTimeRows: ft,
          partTimeRows: pt,
        },
        payrollUrl,
      })
    );
  }

  if (bubbles.length === 0) {
    return {
      type: 'text',
      text: `📊 สรุปเข้างานและเงินพิเศษประจำเดือน ${thaiMonth}: ไม่พบข้อมูลพนักงานในเดือนนี้ค่ะ`,
    };
  }

  const contents =
    bubbles.length === 1
      ? bubbles[0]
      : {
          type: 'carousel',
          contents: bubbles.slice(0, 12),
        };

  return {
    type: 'flex',
    altText: `📊 สรุปเข้างานและเงินพิเศษประจำเดือน ${thaiMonth} (${bubbles.length} สาขา)`,
    contents,
  };
}
