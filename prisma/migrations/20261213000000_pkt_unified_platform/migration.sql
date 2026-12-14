-- PKT Unified Platform Additive Migration (Non-Breaking to Existing Clock-In Data)
-- Migration: 20261213000000_pkt_unified_platform
-- NOTE: Before running against a live production DB, verify:
--   1. No employee has >1 open Attendance row (WHERE "clockOutAt" IS NULL)
--   2. No duplicate BonusPayout rows exist for the same ("dailySalesId", "employeeId")

-- ============================================================================
-- 1. Additive Extensions to Existing Tables
-- ============================================================================

ALTER TABLE "Branch"
  ADD COLUMN IF NOT EXISTS "slug" TEXT,
  ADD COLUMN IF NOT EXISTS "displayNameTh" TEXT,
  ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS "sortOrder" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "eveningShiftStartTime" TEXT,
  ADD COLUMN IF NOT EXISTS "eveningShiftCutoffHour" INTEGER,
  ADD COLUMN IF NOT EXISTS "lateGraceMins" INTEGER NOT NULL DEFAULT 15,
  ADD COLUMN IF NOT EXISTS "absentCutoffMins" INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS "minStaffWeekday" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "minStaffWeekend" INTEGER NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS "salesChannels" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "reportGroup" TEXT NOT NULL DEFAULT 'ADMIN_ONLY',
  ADD COLUMN IF NOT EXISTS "lineGroupId" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Branch_slug_key" ON "Branch"("slug");

ALTER TABLE "Employee"
  ADD COLUMN IF NOT EXISTS "pinHash" TEXT,
  ADD COLUMN IF NOT EXISTS "isActive" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "hiredAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "Employee_boundDeviceId_idx" ON "Employee"("boundDeviceId");
CREATE INDEX IF NOT EXISTS "Employee_homeBranchId_idx" ON "Employee"("homeBranchId");
CREATE INDEX IF NOT EXISTS "Employee_isActive_idx" ON "Employee"("isActive");

CREATE INDEX IF NOT EXISTS "LeaveRecord_dateStr_idx" ON "LeaveRecord"("dateStr");

ALTER TABLE "Attendance"
  ADD COLUMN IF NOT EXISTS "shiftType" TEXT NOT NULL DEFAULT 'FULL_DAY';

CREATE INDEX IF NOT EXISTS "Attendance_branchId_dateStr_idx" ON "Attendance"("branchId", "dateStr");
CREATE INDEX IF NOT EXISTS "Attendance_employeeId_dateStr_idx" ON "Attendance"("employeeId", "dateStr");
CREATE INDEX IF NOT EXISTS "Attendance_employeeId_clockOutAt_idx" ON "Attendance"("employeeId", "clockOutAt");
CREATE INDEX IF NOT EXISTS "Attendance_dateStr_idx" ON "Attendance"("dateStr");

-- Custom partial unique index: prevent concurrent double-tap duplicate open shifts per employee per day
CREATE UNIQUE INDEX IF NOT EXISTS "idx_attendance_single_open_shift"
  ON "Attendance"("employeeId", "dateStr")
  WHERE "clockOutAt" IS NULL;

-- Safe lossless Float -> Decimal(12,2) conversion for THB money fields
ALTER TABLE "DailySales"
  ALTER COLUMN "totalSales" TYPE DECIMAL(12,2) USING ROUND("totalSales"::numeric, 2),
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'WEB_ADMIN',
  ADD COLUMN IF NOT EXISTS "notes" TEXT,
  ADD COLUMN IF NOT EXISTS "updatedByUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "bonusRecalcSkippedDueToLock" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "lastBonusRecalcAt" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "DailySales_dateStr_idx" ON "DailySales"("dateStr");

ALTER TABLE "BonusPayout"
  ALTER COLUMN "amount" TYPE DECIMAL(12,2) USING ROUND("amount"::numeric, 2);

CREATE UNIQUE INDEX IF NOT EXISTS "BonusPayout_dailySalesId_employeeId_key" ON "BonusPayout"("dailySalesId", "employeeId");
CREATE INDEX IF NOT EXISTS "BonusPayout_dateStr_idx" ON "BonusPayout"("dateStr");
CREATE INDEX IF NOT EXISTS "BonusPayout_employeeId_dateStr_idx" ON "BonusPayout"("employeeId", "dateStr");
CREATE INDEX IF NOT EXISTS "BonusPayout_branchId_dateStr_idx" ON "BonusPayout"("branchId", "dateStr");

ALTER TABLE "MonthlyDiligence"
  ALTER COLUMN "allowanceAmount" TYPE DECIMAL(12,2) USING ROUND("allowanceAmount"::numeric, 2);
ALTER TABLE "MonthlyDiligence"
  ALTER COLUMN "allowanceAmount" SET DEFAULT 500.0;

-- ============================================================================
-- 2. New Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS "DailySalesChannel" (
  "id" TEXT NOT NULL,
  "dailySalesId" TEXT NOT NULL,
  "channelCode" TEXT NOT NULL,
  "amount" DECIMAL(12,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DailySalesChannel_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "DailySalesChannel_dailySalesId_channelCode_key"
  ON "DailySalesChannel"("dailySalesId", "channelCode");
CREATE INDEX IF NOT EXISTS "DailySalesChannel_dailySalesId_idx"
  ON "DailySalesChannel"("dailySalesId");

CREATE TABLE IF NOT EXISTS "AppUser" (
  "id" TEXT NOT NULL,
  "username" TEXT NOT NULL,
  "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "displayName" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" TEXT NOT NULL DEFAULT 'PARTNER',
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
  "lineUserId" TEXT,
  "lastLoginAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AppUser_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AppUser_username_key" ON "AppUser"("username");
CREATE UNIQUE INDEX IF NOT EXISTS "AppUser_lineUserId_key" ON "AppUser"("lineUserId");

CREATE TABLE IF NOT EXISTS "UserSession" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserSession_tokenHash_key" ON "UserSession"("tokenHash");
CREATE INDEX IF NOT EXISTS "UserSession_userId_idx" ON "UserSession"("userId");
CREATE INDEX IF NOT EXISTS "UserSession_expiresAt_idx" ON "UserSession"("expiresAt");

CREATE TABLE IF NOT EXISTS "UserBranchAccess" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UserBranchAccess_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UserBranchAccess_userId_branchId_key"
  ON "UserBranchAccess"("userId", "branchId");
CREATE INDEX IF NOT EXISTS "UserBranchAccess_branchId_idx"
  ON "UserBranchAccess"("branchId");

CREATE TABLE IF NOT EXISTS "BranchShareholder" (
  "id" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "sharePercent" DECIMAL(5,2) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BranchShareholder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BranchShareholder_branchId_userId_key"
  ON "BranchShareholder"("branchId", "userId");
CREATE INDEX IF NOT EXISTS "BranchShareholder_userId_idx"
  ON "BranchShareholder"("userId");

CREATE TABLE IF NOT EXISTS "PnlTransaction" (
  "id" TEXT NOT NULL,
  "legacyId" TEXT,
  "branchId" TEXT NOT NULL,
  "dateStr" TEXT NOT NULL,
  "monthYear" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'MANUAL',
  "dailySalesId" TEXT,
  "channelCode" TEXT,
  "category" TEXT,
  "subCategory" TEXT,
  "amount" DECIMAL(12,2) NOT NULL,
  "description" TEXT,
  "createdByUserId" TEXT,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PnlTransaction_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PnlTransaction_legacyId_key" ON "PnlTransaction"("legacyId");
CREATE UNIQUE INDEX IF NOT EXISTS "PnlTransaction_dailySalesId_channelCode_key"
  ON "PnlTransaction"("dailySalesId", "channelCode");
CREATE INDEX IF NOT EXISTS "PnlTransaction_branchId_monthYear_idx" ON "PnlTransaction"("branchId", "monthYear");
CREATE INDEX IF NOT EXISTS "PnlTransaction_branchId_dateStr_idx" ON "PnlTransaction"("branchId", "dateStr");
CREATE INDEX IF NOT EXISTS "PnlTransaction_type_monthYear_idx" ON "PnlTransaction"("type", "monthYear");
CREATE INDEX IF NOT EXISTS "PnlTransaction_source_idx" ON "PnlTransaction"("source");

-- Custom partial unique index: guarantee zero duplicate synced daily sales income rows per branch/date/channel
CREATE UNIQUE INDEX IF NOT EXISTS "idx_pnl_daily_sales_unique"
  ON "PnlTransaction"("branchId", "dateStr", "channelCode")
  WHERE "source" = 'DAILY_SALES' AND "type" = 'INCOME';

CREATE TABLE IF NOT EXISTS "PnlBudget" (
  "id" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "monthYear" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "percentage" DECIMAL(5,2) NOT NULL,
  "notes" TEXT,
  "updatedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PnlBudget_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PnlBudget_branchId_monthYear_category_key"
  ON "PnlBudget"("branchId", "monthYear", "category");
CREATE INDEX IF NOT EXISTS "PnlBudget_branchId_monthYear_idx"
  ON "PnlBudget"("branchId", "monthYear");

CREATE TABLE IF NOT EXISTS "PayrollPeriodLock" (
  "id" TEXT NOT NULL,
  "monthYear" TEXT NOT NULL,
  "branchId" TEXT,
  "scopeKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'LOCKED',
  "lockedAt" TIMESTAMP(3),
  "lockedByUserId" TEXT,
  "unlockedAt" TIMESTAMP(3),
  "unlockedByUserId" TEXT,
  "unlockReason" TEXT,
  "snapshotJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PayrollPeriodLock_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PayrollPeriodLock_scopeKey_key" ON "PayrollPeriodLock"("scopeKey");
CREATE INDEX IF NOT EXISTS "PayrollPeriodLock_monthYear_status_idx" ON "PayrollPeriodLock"("monthYear", "status");

CREATE TABLE IF NOT EXISTS "LineQuotaLog" (
  "id" TEXT NOT NULL,
  "oaType" TEXT NOT NULL,
  "monthYear" TEXT NOT NULL,
  "messageType" TEXT NOT NULL,
  "targetType" TEXT NOT NULL,
  "targetId" TEXT NOT NULL,
  "recipientCount" INTEGER NOT NULL DEFAULT 1,
  "chargedCount" INTEGER NOT NULL DEFAULT 0,
  "triggerSource" TEXT NOT NULL,
  "retryKey" TEXT,
  "idempotencyKey" TEXT,
  "httpStatus" INTEGER,
  "errorText" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LineQuotaLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "LineQuotaLog_idempotencyKey_key" ON "LineQuotaLog"("idempotencyKey");
CREATE INDEX IF NOT EXISTS "LineQuotaLog_oaType_monthYear_idx" ON "LineQuotaLog"("oaType", "monthYear");
CREATE INDEX IF NOT EXISTS "LineQuotaLog_createdAt_idx" ON "LineQuotaLog"("createdAt");

CREATE TABLE IF NOT EXISTS "LineWebhookEvent" (
  "webhookEventId" TEXT NOT NULL,
  "oaType" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LineWebhookEvent_pkey" PRIMARY KEY ("webhookEventId")
);

CREATE INDEX IF NOT EXISTS "LineWebhookEvent_oaType_receivedAt_idx" ON "LineWebhookEvent"("oaType", "receivedAt");

CREATE TABLE IF NOT EXISTS "PendingLineAction" (
  "id" TEXT NOT NULL,
  "oaType" TEXT NOT NULL,
  "lineUserId" TEXT NOT NULL,
  "actionType" TEXT NOT NULL,
  "payloadJson" JSONB NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PendingLineAction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "PendingLineAction_oaType_lineUserId_consumedAt_idx"
  ON "PendingLineAction"("oaType", "lineUserId", "consumedAt");
CREATE INDEX IF NOT EXISTS "PendingLineAction_expiresAt_idx"
  ON "PendingLineAction"("expiresAt");

CREATE TABLE IF NOT EXISTS "MorningAuditLog" (
  "id" TEXT NOT NULL,
  "branchId" TEXT NOT NULL,
  "dateStr" TEXT NOT NULL,
  "clockedInCount" INTEGER NOT NULL DEFAULT 0,
  "minRequiredStaff" INTEGER NOT NULL DEFAULT 0,
  "isUnderstaffed" BOOLEAN NOT NULL DEFAULT false,
  "notifiedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MorningAuditLog_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "MorningAuditLog_branchId_dateStr_key"
  ON "MorningAuditLog"("branchId", "dateStr");
CREATE INDEX IF NOT EXISTS "MorningAuditLog_dateStr_idx"
  ON "MorningAuditLog"("dateStr");

CREATE TABLE IF NOT EXISTS "AuditLog" (
  "id" TEXT NOT NULL,
  "actorUserId" TEXT,
  "actorName" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "branchId" TEXT,
  "dateStr" TEXT,
  "beforeJson" JSONB,
  "afterJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "AuditLog_branchId_dateStr_idx" ON "AuditLog"("branchId", "dateStr");
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- ============================================================================
-- 3. Foreign Keys (Idempotent)
-- ============================================================================

DO $$ BEGIN
  ALTER TABLE "DailySales"
    ADD CONSTRAINT "DailySales_updatedByUserId_fkey"
    FOREIGN KEY ("updatedByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "DailySalesChannel"
    ADD CONSTRAINT "DailySalesChannel_dailySalesId_fkey"
    FOREIGN KEY ("dailySalesId") REFERENCES "DailySales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "UserSession"
    ADD CONSTRAINT "UserSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "UserBranchAccess"
    ADD CONSTRAINT "UserBranchAccess_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "UserBranchAccess"
    ADD CONSTRAINT "UserBranchAccess_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BranchShareholder"
    ADD CONSTRAINT "BranchShareholder_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "BranchShareholder"
    ADD CONSTRAINT "BranchShareholder_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "AppUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PnlTransaction"
    ADD CONSTRAINT "PnlTransaction_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PnlTransaction"
    ADD CONSTRAINT "PnlTransaction_dailySalesId_fkey"
    FOREIGN KEY ("dailySalesId") REFERENCES "DailySales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PnlTransaction"
    ADD CONSTRAINT "PnlTransaction_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PnlTransaction"
    ADD CONSTRAINT "PnlTransaction_updatedByUserId_fkey"
    FOREIGN KEY ("updatedByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PnlBudget"
    ADD CONSTRAINT "PnlBudget_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PnlBudget"
    ADD CONSTRAINT "PnlBudget_updatedByUserId_fkey"
    FOREIGN KEY ("updatedByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PayrollPeriodLock"
    ADD CONSTRAINT "PayrollPeriodLock_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PayrollPeriodLock"
    ADD CONSTRAINT "PayrollPeriodLock_lockedByUserId_fkey"
    FOREIGN KEY ("lockedByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "PayrollPeriodLock"
    ADD CONSTRAINT "PayrollPeriodLock_unlockedByUserId_fkey"
    FOREIGN KEY ("unlockedByUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "MorningAuditLog"
    ADD CONSTRAINT "MorningAuditLog_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "AuditLog"
    ADD CONSTRAINT "AuditLog_actorUserId_fkey"
    FOREIGN KEY ("actorUserId") REFERENCES "AppUser"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
