-- Add per-employee sales bonus exclusion flag (excluded from daily sales bonus headcount and payouts)
ALTER TABLE "Employee"
  ADD COLUMN IF NOT EXISTS "excludeFromSalesBonus" BOOLEAN NOT NULL DEFAULT false;
