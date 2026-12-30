-- =============================================================================
-- Optional Supabase pg_cron + pg_net Schedule for PKT Morning Staffing Audit
-- =============================================================================
-- Why use this?
--   Vercel Hobby Plan allows max 2 cron jobs/day with up to ±59 minutes jitter.
--   Running these jobs in Supabase pg_cron triggers /api/attendance/audit-morning
--   at the exact minute (09:35 ICT and 10:50 ICT) with zero jitter.
--   MorningAuditLog(branchId, dateStr) guarantees idempotency even if both
--   Vercel Cron and Supabase pg_cron are enabled at the same time.
--
-- Prerequisites:
--   1. Enable extensions `pg_cron` and `pg_net` in Supabase Dashboard -> Extensions.
--   2. Replace <YOUR_APP_URL> (e.g. https://pkt-staff-clockin.vercel.app)
--      and <YOUR_CRON_SECRET> (matching Vercel env CRON_SECRET).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Remove old jobs if re-running this script
SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname IN ('pkt_audit_morning_0935_ict', 'pkt_audit_morning_1050_ict');

-- Job 1: 02:35 UTC = 09:35 ICT (Audits 09:00 shift branches after 09:30 cutoff: B1/B2/B3)
SELECT cron.schedule(
  'pkt_audit_morning_0935_ict',
  '35 2 * * *',
  $$
  SELECT net.http_post(
    url := '<YOUR_APP_URL>/api/attendance/audit-morning',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <YOUR_CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);

-- Job 2: 03:50 UTC = 10:50 ICT (Audits 10:15 shift branch after 10:45 cutoff: B4 Pinklao)
SELECT cron.schedule(
  'pkt_audit_morning_1050_ict',
  '50 3 * * *',
  $$
  SELECT net.http_post(
    url := '<YOUR_APP_URL>/api/attendance/audit-morning',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <YOUR_CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);

-- Job 3 (Optional exact-minute 10:00 ICT): Monthly Payroll Flex Summary on 1st of month (03:00 UTC)
SELECT cron.unschedule(jobid)
FROM cron.job
WHERE jobname IN ('pkt_monthly_payroll_summary_1000_ict');

SELECT cron.schedule(
  'pkt_monthly_payroll_summary_1000_ict',
  '0 3 1 * *',
  $$
  SELECT net.http_post(
    url := '<YOUR_APP_URL>/api/payroll/monthly-line-summary',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer <YOUR_CRON_SECRET>'
    ),
    body := '{}'::jsonb
  );
  $$
);
