-- 0059: close the two teacher_centers policies that are wider than the rule they sit next to.
--
-- 0058 added a broad pair while writing the baseline for that table. The table already had a
-- narrower pair, so the broad ones did not add a capability, they removed a restriction:
--   * teacher_centers_own_write allowed ANY signed-in account (student, parent) to link itself as if
--     it were a teacher, which inflates the teacher count shown on every public center card;
--   * teacher_centers_public_read used qual = true, so every link was readable, including links of
--     teachers who are not listed in the directory, which is exactly what the narrower policy hides.
--
-- This file drops both by name and recreates the public read with the listed-teacher rule. Nothing
-- else changes: teachers keep writing their own links through the policy that was already there, and
-- the guard below aborts the file rather than let that path disappear.
--
-- Safe to run twice: every drop and create is by name, and the guard is a read.

-- ============================================================
-- 1) Drop the two loose policies from 0058
-- ============================================================
DROP POLICY IF EXISTS teacher_centers_own_write ON public.teacher_centers;
DROP POLICY IF EXISTS teacher_centers_public_read ON public.teacher_centers;

-- ============================================================
-- 2) Public read: listed teachers only
-- ============================================================
-- Same condition as «Centers of listed teachers are public», restated under this file's name so a
-- later drop of either one still leaves the table readable by the public.
DROP POLICY IF EXISTS teacher_centers_listed_read ON public.teacher_centers;
CREATE POLICY teacher_centers_listed_read ON public.teacher_centers
  FOR SELECT TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.teacher_listings l
      WHERE l.teacher_id = teacher_centers.teacher_id
        AND (l.is_listed OR l.teacher_id = auth.uid())
    )
  );

-- ============================================================
-- 3) Guard: do not leave a teacher unable to manage his own links
-- ============================================================
DO $$
DECLARE _writes integer;
DECLARE _reads integer;
BEGIN
  SELECT count(*) INTO _writes
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'teacher_centers'
     AND cmd IN ('ALL', 'INSERT', 'UPDATE')
     AND 'authenticated' = ANY(roles);
  IF _writes = 0 THEN
    RAISE EXCEPTION '0059: no policy lets a teacher write a center link any more; stopping before the teacher flow breaks';
  END IF;

  SELECT count(*) INTO _reads
    FROM pg_policies
   WHERE schemaname = 'public' AND tablename = 'teacher_centers'
     AND cmd IN ('ALL', 'SELECT')
     AND ('anon' = ANY(roles) OR 'public' = ANY(roles));
  IF _reads = 0 THEN
    RAISE EXCEPTION '0059: nothing can read teacher_centers any more; stopping before the public directory breaks';
  END IF;
END $$;

-- ============================================================
-- 4) Check: what is left on the table, and what the public can read
-- ============================================================
SELECT policyname, cmd, roles::text, qual, with_check
  FROM pg_policies
 WHERE schemaname = 'public' AND tablename = 'teacher_centers'
 ORDER BY policyname;

SELECT count(*) AS links_total,
       count(*) FILTER (WHERE l.is_listed) AS links_of_listed_teachers,
       count(*) FILTER (WHERE NOT coalesce(l.is_listed, false)) AS links_hidden_from_public
  FROM public.teacher_centers tc
  LEFT JOIN public.teacher_listings l ON l.teacher_id = tc.teacher_id;
