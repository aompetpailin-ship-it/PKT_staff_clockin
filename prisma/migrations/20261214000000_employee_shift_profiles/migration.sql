-- Per-Employee Shift Profiles & Split-Shift Support (Additive, Non-Breaking)
-- Migration: 20261214000000_employee_shift_profiles

ALTER TABLE "Employee"
  ADD COLUMN IF NOT EXISTS "shiftProfile" TEXT NOT NULL DEFAULT 'BRANCH_DEFAULT',
  ADD COLUMN IF NOT EXISTS "customShiftStartTime" TEXT,
  ADD COLUMN IF NOT EXISTS "customEveningStartTime" TEXT,
  ADD COLUMN IF NOT EXISTS "morningPrepExemptLate" BOOLEAN NOT NULL DEFAULT false;
