-- Store-wide or branch-specific holiday dates (exempt from absence/weekend deductions, diligence cuts, and morning staffing alerts)
CREATE TABLE IF NOT EXISTS "StoreHoliday" (
  "id" TEXT NOT NULL,
  "dateStr" TEXT NOT NULL,
  "branchId" TEXT,
  "scopeKey" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "notes" TEXT,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "StoreHoliday_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "StoreHoliday_scopeKey_key" ON "StoreHoliday"("scopeKey");
CREATE INDEX IF NOT EXISTS "StoreHoliday_dateStr_idx" ON "StoreHoliday"("dateStr");
CREATE INDEX IF NOT EXISTS "StoreHoliday_branchId_dateStr_idx" ON "StoreHoliday"("branchId", "dateStr");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'StoreHoliday_branchId_fkey'
  ) THEN
    ALTER TABLE "StoreHoliday"
      ADD CONSTRAINT "StoreHoliday_branchId_fkey"
      FOREIGN KEY ("branchId") REFERENCES "Branch"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
