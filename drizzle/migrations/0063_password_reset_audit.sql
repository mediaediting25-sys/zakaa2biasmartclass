-- 0063: password_reset_audit — the record written before any temporary password is issued.
--
-- Why this file exists: 0056 created reset_requests and the admin review functions, but the audit
-- table the reset flow depends on was created on the live database by hand and never committed.
-- The server function refuses to reset anything when this table cannot be written
-- (src/server/invite-codes.server.ts, issueResetCode: audit first, password second), so a fresh
-- database without it has a reset flow that fails closed rather than one that forgets to log.
--
-- The column list below is the live table, checked column by column against the database on
-- 2026-12-10: id, actor_id, target_user_id, request_id, phone, created_at. Nothing else exists on
-- it, and the server writes exactly these fields.
--
-- Not added here, on purpose: foreign keys and CHECK constraints. The publishable key cannot read
-- constraint definitions, so any key written from here would be a guess, and a guessed key on an
-- audit table can delete or block the very rows it is meant to preserve. The columns are plain uuids
-- so the table behaves exactly as it does on the live database.
--
-- Safe to run twice: the table is created only if missing, and every other statement is idempotent.

-- ============================================================
-- 1) The audit table
-- ============================================================
CREATE TABLE IF NOT EXISTS public.password_reset_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL,
  target_user_id uuid NOT NULL,
  request_id uuid,
  phone text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS password_reset_audit_target_idx
  ON public.password_reset_audit(target_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS password_reset_audit_created_idx
  ON public.password_reset_audit(created_at DESC);

-- ============================================================
-- 2) Only the server reaches it
-- ============================================================
-- The admin client (service role) is the only writer and the only reader. No policy is created:
-- with RLS on and no policy, anon and authenticated see nothing, which is what an audit trail wants.
ALTER TABLE public.password_reset_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.password_reset_audit FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.password_reset_audit TO service_role;

-- ============================================================
-- 3) Check
-- ============================================================
SELECT 'password_reset_audit' AS table_name,
       (SELECT count(*) FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'password_reset_audit') AS columns,
       (SELECT count(*) FROM public.password_reset_audit) AS rows,
       (SELECT relrowsecurity FROM pg_class
         WHERE oid = 'public.password_reset_audit'::regclass) AS rls_enabled;

SELECT column_name, data_type, is_nullable, column_default
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'password_reset_audit'
 ORDER BY ordinal_position;
