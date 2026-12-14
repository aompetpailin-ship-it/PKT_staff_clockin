import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { verifyLiffIdToken, verifyPassword } from '@/lib/auth';
import { checkGeofence } from '@/lib/geofence';
import { sendLineGroupNotification } from '@/lib/line';
import { getThaiDateStr, getThaiDayOfWeek, getThaiHourAndMinute } from '@/lib/dateUtils';
import { isPayrollPeriodLocked } from '@/lib/payroll/periodLock';
import {
  acquireBranchDateLock,
  recalculateDailyBonus,
} from '@/lib/payroll/recalculateDailyBonus';

export const dynamic = 'force-dynamic';

const clockInSchema = z.object({
  employeeId: z.string().uuid().optional(),
  lineUserId: z.string().trim().min(1).max(128).optional(),
  liffIdToken: z.string().trim().min(10).optional(),
  branchId: z.string().uuid('รหัสสาขาไม่ถูกต้อง'),
  latitude: z.coerce.number().min(-90).max(90),
  longitude: z.coerce.number().min(-180).max(180),
  photoUrl: z.string().max(2_000_000).nullable().optional(),
  pinCode: z.string().trim().max(12).optional(),
  deviceId: z.string().trim().max(128).optional(),
  // Strictly whitelist public clock-in methods — NEVER allow MANAGER_OVERRIDE here
  verificationMethod: z
    .enum(['PIN_CODE', 'PHOTO_SELFIE', 'LIFF_ID_TOKEN'])
    .default('PIN_CODE'),
  notes: z.string().trim().max(300).optional(),
});

async function verifyEmployeePin(
  employee: { pinCode: string | null; pinHash: string | null },
  candidatePin: string
): Promise<boolean> {
  const trimmed = candidatePin.trim();
  if (!trimmed) return false;
  if (employee.pinHash) {
    return verifyPassword(trimmed, employee.pinHash);
  }
  const expectedPin = (employee.pinCode || '1234').trim();
  return trimmed === expectedPin;
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = clockInSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            parsed.error.issues[0]?.message ||
            'ข้อมูลไม่ครบถ้วนหรือไม่ถูกต้อง (ต้องการพนักงาน, สาขา, พิกัด GPS และวิธีลงเวลาที่ได้รับอนุญาต)',
        },
        { status: 400 }
      );
    }

    const {
      employeeId,
      lineUserId,
      liffIdToken,
      branchId,
      latitude,
      longitude,
      photoUrl,
      pinCode,
      deviceId,
      verificationMethod,
      notes,
    } = parsed.data;

    // 1. Optional LIFF ID Token verification
    let verifiedLiffLineUserId: string | null = null;
    if (liffIdToken) {
      const liffRes = await verifyLiffIdToken(liffIdToken);
      if (!liffRes.valid || !liffRes.lineUserId) {
        return NextResponse.json(
          { success: false, error: 'ไม่สามารถยืนยันตัวตนผ่าน LINE LIFF ได้ กรุณาลองใหม่หรือใช้รหัส PIN' },
          { status: 401 }
        );
      }
      verifiedLiffLineUserId = liffRes.lineUserId;
    }

    if (!employeeId && !verifiedLiffLineUserId && !lineUserId) {
      return NextResponse.json(
        { success: false, error: 'กรุณาระบุพนักงานที่ต้องการลงเวลา' },
        { status: 400 }
      );
    }

    // 2. Fetch Employee & Branch concurrently
    const [employee, branch] = await Promise.all([
      employeeId
        ? prisma.employee.findUnique({ where: { id: employeeId } })
        : verifiedLiffLineUserId
        ? prisma.employee.findUnique({ where: { lineUserId: verifiedLiffLineUserId } })
        : prisma.employee.findUnique({ where: { lineUserId: lineUserId! } }),
      prisma.branch.findUnique({ where: { id: branchId } }),
    ]);

    if (!employee || !employee.isActive) {
      return NextResponse.json(
        { success: false, error: 'ไม่พบข้อมูลพนักงานที่ใช้งานอยู่ในระบบ' },
        { status: 404 }
      );
    }

    if (!branch || branch.status === 'INACTIVE') {
      return NextResponse.json(
        { success: false, error: 'ไม่พบสาขาที่เปิดใช้งาน' },
        { status: 404 }
      );
    }

    // 3. Enforce strict verification method
    let effectiveVerificationMethod: string = verificationMethod;

    if (verificationMethod === 'LIFF_ID_TOKEN') {
      if (!verifiedLiffLineUserId || employee.lineUserId !== verifiedLiffLineUserId) {
        return NextResponse.json(
          { success: false, error: 'บัญชี LINE ไม่ตรงกับข้อมูลพนักงานในระบบ' },
          { status: 401 }
        );
      }
    } else if (verificationMethod === 'PIN_CODE') {
      if (!pinCode) {
        return NextResponse.json(
          { success: false, error: 'กรุณากรอกรหัส PIN ประจำตัวพนักงาน (4-6 หลัก)' },
          { status: 400 }
        );
      }
      const pinOk = await verifyEmployeePin(employee, pinCode);
      if (!pinOk) {
        return NextResponse.json(
          {
            success: false,
            error:
              'รหัส PIN ยืนยันตัวตนไม่ถูกต้อง (กรุณาตรวจสอบรหัส PIN 4-6 หลักของท่าน หรือสอบถามผู้จัดการ)',
          },
          { status: 401 }
        );
      }
      if (verifiedLiffLineUserId && employee.lineUserId === verifiedLiffLineUserId) {
        effectiveVerificationMethod = 'LIFF_ID_TOKEN';
      }
    } else if (verificationMethod === 'PHOTO_SELFIE') {
      if (!photoUrl) {
        return NextResponse.json(
          { success: false, error: 'กรุณาถ่ายรูป Selfie เพื่อยืนยันตัวตน หรือเลือกลงเวลาด้วยรหัส PIN' },
          { status: 400 }
        );
      }
      // Require either valid PIN or verified LIFF token alongside photo to prevent impersonation
      const hasLiffMatch =
        Boolean(verifiedLiffLineUserId) && employee.lineUserId === verifiedLiffLineUserId;
      const hasPinMatch = pinCode ? await verifyEmployeePin(employee, pinCode) : false;
      if (!hasLiffMatch && !hasPinMatch) {
        return NextResponse.json(
          { success: false, error: 'กรุณายืนยันตัวตนด้วยรหัส PIN หรือ LINE LIFF ควบคู่กับการถ่ายภาพ' },
          { status: 401 }
        );
      }
    }

    // 4. Roaming permission check
    if (!employee.canRoam && employee.homeBranchId !== branchId) {
      return NextResponse.json(
        { success: false, error: 'พนักงานไม่มีสิทธิ์เข้างานข้ามสาขานี้' },
        { status: 403 }
      );
    }

    // 5. Geofence check
    const geofenceResult = checkGeofence(
      latitude,
      longitude,
      branch.latitude,
      branch.longitude,
      branch.allowedRadiusMeters
    );

    if (!geofenceResult.isWithinGeofence) {
      return NextResponse.json(
        {
          success: false,
          error: `อยู่นอกพื้นที่สาขา ${branch.name} (ระยะห่าง ${geofenceResult.distanceMeters} เมตร, อนุญาตไม่เกิน ${branch.allowedRadiusMeters} เมตร)`,
          distanceMeters: geofenceResult.distanceMeters,
          allowedRadiusMeters: branch.allowedRadiusMeters,
        },
        { status: 400 }
      );
    }

    const now = new Date();
    const dateStr = getThaiDateStr(now);
    const monthYear = dateStr.slice(0, 7);
    const dayOfWeek = getThaiDayOfWeek(now);
    const { hour: nowThaiHour, minute: nowThaiMin } = getThaiHourAndMinute(now);
    const nowTotalMinutes = nowThaiHour * 60 + nowThaiMin;

    // 6. Determine shift start time from DB branch config + BranchSchedule
    const specificSchedule = await prisma.branchSchedule.findUnique({
      where: {
        branchId_dayOfWeek: { branchId, dayOfWeek },
      },
    });

    const isB4Fallback =
      branch.slug === 'pinklao' ||
      branch.code === 'B4' ||
      branch.name.includes('B4') ||
      branch.name.includes('Pinklao');

    const eveningCutoffHour =
      branch.eveningShiftCutoffHour ?? (isB4Fallback ? 15 : null);
    const eveningStartTime =
      branch.eveningShiftStartTime ?? (isB4Fallback ? '18:00' : null);

    const isEveningShift =
      eveningCutoffHour !== null &&
      eveningStartTime !== null &&
      nowThaiHour >= eveningCutoffHour;

    let shiftTimeStr = specificSchedule
      ? specificSchedule.shiftStartTime
      : branch.shiftStartTime || (isB4Fallback ? '10:15' : '09:00');
    let shiftLabel = isB4Fallback ? `กะเช้า (เริ่ม ${shiftTimeStr} น.)` : '';

    if (isEveningShift && eveningStartTime) {
      shiftTimeStr = eveningStartTime;
      shiftLabel = `กะเย็น (เริ่ม ${eveningStartTime} น.)`;
    }

    const [shiftHour, shiftMin] = shiftTimeStr.split(':').map(Number);
    const shiftTotalMinutes = shiftHour * 60 + shiftMin;

    const lateGraceMins = branch.lateGraceMins ?? 15;
    const absentCutoffMins = branch.absentCutoffMins ?? 30;

    let lateMinutes = 0;
    let status = 'ON_TIME';
    if (nowTotalMinutes > shiftTotalMinutes) {
      lateMinutes = nowTotalMinutes - shiftTotalMinutes;
      if (lateMinutes > absentCutoffMins) {
        status = 'ABSENT';
      } else if (lateMinutes > lateGraceMins) {
        status = 'LATE';
      } else {
        status = 'ON_TIME';
      }
    }

    const methodLabel =
      effectiveVerificationMethod === 'LIFF_ID_TOKEN'
        ? '✅ ยืนยันผ่าน LINE LIFF'
        : '🔑 ยืนยันด้วยรหัส PIN (ล็อกเครื่อง)';

    const statusLabel =
      status === 'ABSENT'
        ? `🛑 ขาดงาน (สายเกิน ${absentCutoffMins} นาที - สาย ${lateMinutes} นาที)`
        : status === 'LATE'
        ? `⚠️ มาสาย ${lateMinutes} นาที`
        : '✅ ตรงเวลา';

    // 7. Execute device check, open-shift guard, Attendance create, and transactional Bonus recalc atomically
    let sharedDeviceOwnerName = '';

    const txResult = await prisma.$transaction(async (tx) => {
      await acquireBranchDateLock(tx, branch.id, dateStr);

      // Check existing unclosed attendance
      const existingOpen = await tx.attendance.findFirst({
        where: {
          employeeId: employee.id,
          clockOutAt: null,
        },
        orderBy: { clockInAt: 'desc' },
      });

      if (existingOpen) {
        return { conflictOpen: existingOpen } as const;
      }

      // Device binding & shared device detection (awaited inside transaction)
      if (deviceId) {
        if (!employee.boundDeviceId) {
          await tx.employee.update({
            where: { id: employee.id },
            data: { boundDeviceId: deviceId },
          });
        } else if (employee.boundDeviceId !== deviceId) {
          const otherOwner = await tx.employee.findFirst({
            where: {
              boundDeviceId: deviceId,
              id: { not: employee.id },
              isActive: true,
            },
            select: { fullName: true, nickname: true },
          });

          if (otherOwner) {
            sharedDeviceOwnerName = `${otherOwner.fullName} (${otherOwner.nickname || 'พนักงาน'})`;
          } else {
            await tx.employee.update({
              where: { id: employee.id },
              data: { boundDeviceId: deviceId },
            });
          }
        }
      }

      const noteParts: string[] = [];
      if (shiftLabel) noteParts.push(shiftLabel);
      if (notes) noteParts.push(notes);
      if (sharedDeviceOwnerName) noteParts.push(`ใช้เครื่องเดียวกับ ${sharedDeviceOwnerName}`);
      const finalNotes = noteParts.length > 0 ? noteParts.join(' | ') : null;

      const attendance = await tx.attendance.create({
        data: {
          employeeId: employee.id,
          branchId: branch.id,
          dateStr,
          clockInAt: now,
          clockInPhotoUrl: photoUrl || null,
          verificationMethod: effectiveVerificationMethod,
          shiftType: 'FULL_DAY',
          deviceId: deviceId || null,
          clockInLat: latitude,
          clockInLng: longitude,
          distanceMeters: geofenceResult.distanceMeters,
          lateMinutes,
          status,
          notes: finalNotes,
        },
        include: {
          employee: {
            select: {
              id: true,
              fullName: true,
              nickname: true,
              role: true,
              employmentType: true,
              homeBranchId: true,
            },
          },
          branch: {
            select: {
              id: true,
              code: true,
              slug: true,
              name: true,
              displayNameTh: true,
            },
          },
        },
      });

      // Synchronously recalculate Daily Sales Bonus if sales already exist for today & period is open
      const { locked } = await isPayrollPeriodLocked(tx, monthYear, branch.id);
      if (!locked) {
        await recalculateDailyBonus(tx, branch.id, dateStr, { skipAdvisoryLock: true });
      }

      return { conflictOpen: null, attendance } as const;
    });

    if (txResult.conflictOpen) {
      return NextResponse.json(
        {
          success: false,
          error: 'ท่านมีรายการเข้างานที่ยังไม่ได้ลงเวลาออกงาน กรุณากดลงเวลาออกงานก่อน',
          attendance: txResult.conflictOpen,
        },
        { status: 400 }
      );
    }

    const { attendance } = txResult;
    const thaiFormattedTime = now.toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok' });

    // Quota-optimized LINE Push: ONLY alert real-time on ABSENT (>30m late).
    // 15-30m LATE and sharedDevice on-time events are rolled into the batched morning digest!
    if (status === 'ABSENT') {
      let lineMsg =
        `🚨 [ร้านผมขอทอด] แจ้งเตือนเข้างานสายเกินเกณฑ์!\n` +
        `👤 พนักงาน: ${employee.fullName} (${employee.nickname || 'พนักงาน'})\n` +
        `🏪 สาขา: ${branch.displayNameTh || branch.name}${shiftLabel ? ` [${shiftLabel}]` : ''}\n` +
        `⏰ เวลา: ${thaiFormattedTime} น.\n` +
        `📌 สถานะ: ${statusLabel}\n` +
        `🔐 วิธียืนยัน: ${methodLabel}`;
      if (sharedDeviceOwnerName) {
        lineMsg += `\n📱 หมายเหตุ: ใช้เครื่องเดียวกับ ${sharedDeviceOwnerName}`;
      }
      await sendLineGroupNotification(
        lineMsg,
        photoUrl && photoUrl.startsWith('https://') ? photoUrl : undefined
      ).catch((err) => console.error('[Clock-In LINE Alert Error]', err));
    }

    return NextResponse.json({
      success: true,
      message: `ลงเวลาเข้างานเรียบร้อยแล้ว (${statusLabel} - ${methodLabel})`,
      attendance,
    });
  } catch (error) {
    console.error('[POST /api/attendance/clock-in Error]', error);
    return NextResponse.json(
      { success: false, error: 'เกิดข้อผิดพลาดในการลงเวลาเข้างาน กรุณาลองใหม่' },
      { status: 500 }
    );
  }
}
