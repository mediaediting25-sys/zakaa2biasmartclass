-- 0058: the centers directory, its provenance and its verification flag.
--
-- platform_centers and teacher_centers already exist in the live database, but they were created
-- outside the migration runner (0022 is a placeholder), so this file also carries their baseline.
-- Everything below is additive and safe to re-run on a database that already has them:
--   * CREATE TABLE IF NOT EXISTS, and every column added only when absent;
--   * constraints and indexes created only when an equivalent one is not there yet;
--   * policies dropped and recreated by name, so re-running cannot stack duplicates;
--   * the shape check at the end proves what the two tables look like.
--
-- Two different flags, two different meanings:
--   active   = it shows up at all: in the public directory and in the teacher's picker. Hiding it
--              only closes the list, existing teacher links keep working.
--   verified = a human checked the name and address against source_url, or typed it in himself.
--              Verified only removes the «قيد التوثيق» badge; it never hides a center. A teacher
--              adds a center and it appears in the public list immediately, unverified.

-- ============================================================
-- 1) Baseline: platform_centers
-- ============================================================
CREATE TABLE IF NOT EXISTS public.platform_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  governorate text NOT NULL,
  area text NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  added_by_teacher boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================
-- 2) Baseline: teacher_centers (the link, one row per teacher per center)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.teacher_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL,
  center_id uuid,
  name text NOT NULL DEFAULT '-',
  address text NOT NULL DEFAULT '-',
  governorate text NOT NULL DEFAULT '',
  area text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The foreign key to platform_centers, when it is not already there.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'teacher_centers_center_id_fkey'
      AND conrelid = 'public.teacher_centers'::regclass
  ) THEN
    ALTER TABLE public.teacher_centers
      ADD CONSTRAINT teacher_centers_center_id_fkey
      FOREIGN KEY (center_id) REFERENCES public.platform_centers(id) ON DELETE CASCADE;
  END IF;
END $$;

-- ============================================================
-- 3) Provenance columns on platform_centers
-- ============================================================
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS source text;
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS source_url text;
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS source_seen_on date;
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS verified boolean NOT NULL DEFAULT false;
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS verified_by uuid;
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS import_batch text;
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS subjects text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.platform_centers ADD COLUMN IF NOT EXISTS phone text;

-- Rows that were already there get the source their shape implies: a teacher added it, or an
-- admin typed it. Anything created from now on says so explicitly.
UPDATE public.platform_centers
   SET source = CASE WHEN added_by_teacher THEN 'teacher' ELSE 'admin' END
 WHERE source IS NULL;

ALTER TABLE public.platform_centers ALTER COLUMN source SET DEFAULT 'admin';
ALTER TABLE public.platform_centers ALTER COLUMN source SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'platform_centers_source_check'
      AND conrelid = 'public.platform_centers'::regclass
  ) THEN
    ALTER TABLE public.platform_centers
      ADD CONSTRAINT platform_centers_source_check
      CHECK (source IN ('admin', 'teacher', 'import'));
  END IF;
END $$;

-- ============================================================
-- 4) Indexes
-- ============================================================
CREATE INDEX IF NOT EXISTS platform_centers_gov_area_idx
  ON public.platform_centers (governorate, area);
CREATE INDEX IF NOT EXISTS platform_centers_public_idx
  ON public.platform_centers (governorate, area, name) WHERE active;
CREATE INDEX IF NOT EXISTS teacher_centers_teacher_idx
  ON public.teacher_centers (teacher_id);
CREATE INDEX IF NOT EXISTS teacher_centers_center_idx
  ON public.teacher_centers (center_id);

-- One center per (name, governorate, area). Created only when the data is clean enough to carry it,
-- and only when an equivalent unique index is not already there: the live database may already have
-- one under another name, and a half-applied migration is worse than a missing index.
DO $$
DECLARE _has_unique boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_index i
    JOIN pg_class t ON t.oid = i.indrelid
    WHERE t.relname = 'platform_centers'
      AND i.indisunique
      AND (
        SELECT array_agg(a.attname::text ORDER BY a.attname)
        FROM unnest(i.indkey) AS k(attnum)
        JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
      ) = ARRAY['area', 'governorate', 'name']
  ) INTO _has_unique;

  IF NOT _has_unique THEN
    BEGIN
      EXECUTE 'CREATE UNIQUE INDEX platform_centers_name_area_uniq
               ON public.platform_centers (name, governorate, area)';
      RAISE NOTICE '0058: created the duplicate guard on (name, governorate, area).';
    EXCEPTION WHEN unique_violation THEN
      RAISE NOTICE '0058: skipped the duplicate guard, existing duplicate rows in platform_centers. Merge them in the admin screen, then re-run this file.';
    END;
  ELSE
    RAISE NOTICE '0058: a unique index on (name, governorate, area) already exists.';
  END IF;
END $$;

-- ============================================================
-- 5) Provenance and the verified flag are not the writer's to set
-- ============================================================
-- Two rules, both enforced in the database so no screen or client can bypass them:
--   * a row that says a teacher added it is recorded with source = 'teacher', whoever wrote the
--     insert (the add_teacher_center function predates this file and sets only added_by_teacher);
--   * a signed-in person cannot mark a center verified. Only an admin may, and the flag always
--     carries who set it and when. Server work and the SQL editor (auth.uid() is null) are exempt,
--     which is how the backfill below and the admin server functions run.
CREATE OR REPLACE FUNCTION public.guard_center_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _is_admin boolean;
BEGIN
  IF TG_OP = 'INSERT' AND NEW.added_by_teacher AND NEW.source = 'admin' THEN
    NEW.source := 'teacher';
  END IF;

  _is_admin := auth.uid() IS NULL OR public.has_admin_permission('centers');

  IF TG_OP = 'INSERT' THEN
    IF NEW.verified AND NOT _is_admin THEN
      NEW.verified := false;   -- a teacher adding a center cannot verify it himself
    END IF;
  ELSIF NEW.verified IS DISTINCT FROM OLD.verified AND NOT _is_admin THEN
    RAISE EXCEPTION 'Forbidden: only an admin may verify a center';
  END IF;

  IF NEW.verified AND NEW.verified_at IS NULL THEN
    NEW.verified_at := now();
    NEW.verified_by := auth.uid();
  ELSIF NOT NEW.verified THEN
    NEW.verified_at := NULL;
    NEW.verified_by := NULL;
  END IF;

  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS platform_centers_guard_row ON public.platform_centers;
CREATE TRIGGER platform_centers_guard_row
  BEFORE INSERT OR UPDATE ON public.platform_centers
  FOR EACH ROW EXECUTE FUNCTION public.guard_center_row();

-- The older name of the same guard, in case an earlier draft of this file was already run.
DROP TRIGGER IF EXISTS platform_centers_guard_verified ON public.platform_centers;
DROP FUNCTION IF EXISTS public.guard_center_verified();

-- ============================================================
-- 6) Row level security
-- ============================================================
ALTER TABLE public.platform_centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_centers ENABLE ROW LEVEL SECURITY;

-- Anyone may read an active center, verified or not: the badge tells them which is which.
DROP POLICY IF EXISTS platform_centers_public_read ON public.platform_centers;
CREATE POLICY platform_centers_public_read ON public.platform_centers
  FOR SELECT TO anon, authenticated
  USING (active);

-- Left over from an earlier draft of this file, which hid unverified rows from the public tab.
DROP POLICY IF EXISTS platform_centers_member_read ON public.platform_centers;

DROP POLICY IF EXISTS platform_centers_admin_write ON public.platform_centers;
CREATE POLICY platform_centers_admin_write ON public.platform_centers
  FOR ALL TO authenticated
  USING (public.has_admin_permission('centers'))
  WITH CHECK (public.has_admin_permission('centers'));

DROP POLICY IF EXISTS teacher_centers_public_read ON public.teacher_centers;
CREATE POLICY teacher_centers_public_read ON public.teacher_centers
  FOR SELECT TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS teacher_centers_own_write ON public.teacher_centers;
CREATE POLICY teacher_centers_own_write ON public.teacher_centers
  FOR ALL TO authenticated
  USING (teacher_id = auth.uid())
  WITH CHECK (teacher_id = auth.uid());

-- Table privileges. Supabase grants these by default on the public schema; writing them out keeps
-- a fresh database identical to the live one. What a role may actually touch is still decided by
-- the policies above, not by the grant.
GRANT SELECT ON public.platform_centers TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.platform_centers TO authenticated;
GRANT SELECT ON public.teacher_centers TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.teacher_centers TO authenticated;

-- ============================================================
-- 7) Existing rows entered by the admin count as checked
-- ============================================================
-- The verified flag stands for "a human checked this". A row the admin typed himself meets that
-- standard, so it is marked verified here. Teacher-added rows stay unverified on purpose, and the
-- admin works through them from the «غير الموثّقة» filter.
UPDATE public.platform_centers
   SET verified = true, verified_at = now()
 WHERE source = 'admin' AND verified = false;

-- ============================================================
-- 8) Shape check
-- ============================================================
SELECT 'platform_centers' AS table_name,
       (SELECT count(*) FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'platform_centers') AS columns,
       (SELECT count(*) FROM public.platform_centers) AS rows,
       (SELECT count(*) FROM public.platform_centers WHERE verified) AS verified_rows,
       (SELECT count(*) FROM public.platform_centers WHERE NOT verified) AS unverified_rows,
       (SELECT count(*) FROM public.platform_centers WHERE source = 'teacher') AS teacher_added,
       (SELECT count(*) FROM public.platform_centers WHERE coalesce(address, '') = '') AS no_address
UNION ALL
SELECT 'teacher_centers',
       (SELECT count(*) FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'teacher_centers'),
       (SELECT count(*) FROM public.teacher_centers),
       NULL, NULL, NULL, NULL;

SELECT policyname, cmd, roles::text
  FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('platform_centers', 'teacher_centers')
 ORDER BY tablename, policyname;
