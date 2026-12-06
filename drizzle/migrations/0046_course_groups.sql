-- 0046: course groups, phase 1. A course keeps ONE shared curriculum; a teacher can split its students into
-- groups. This phase only stores groups and each student's group. Publishing, attendance and reports
-- per group come in later phases, so nothing students see changes yet.

CREATE TABLE IF NOT EXISTS public.course_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, id),
  UNIQUE (course_id, name)
);
CREATE INDEX IF NOT EXISTS course_groups_course_idx ON public.course_groups(course_id);

-- One group per student per course: the group lives on the enrollment row (already one row per course and student).
ALTER TABLE public.enrollments ADD COLUMN IF NOT EXISTS group_id uuid;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'enrollments_group_same_course_fk') THEN
    -- The pair must exist in course_groups, so a student can never sit in another course's group.
    ALTER TABLE public.enrollments ADD CONSTRAINT enrollments_group_same_course_fk
      FOREIGN KEY (course_id, group_id) REFERENCES public.course_groups(course_id, id) ON DELETE SET NULL (group_id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS enrollments_group_idx ON public.enrollments(group_id) WHERE group_id IS NOT NULL;

ALTER TABLE public.course_groups ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.course_has_groups(_course_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM public.course_groups WHERE course_id = _course_id)
$$;

CREATE OR REPLACE FUNCTION public.my_group_id(_course_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT group_id FROM public.enrollments WHERE course_id = _course_id AND student_id = auth.uid()
$$;

-- A linked parent may read the group their child sits in.
CREATE OR REPLACE FUNCTION public.parent_sees_group(_group_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.enrollments e JOIN public.parent_links p ON p.student_id = e.student_id
    WHERE e.group_id = _group_id AND p.parent_id = auth.uid() AND p.status = 'approved')
$$;

DROP POLICY IF EXISTS "groups read" ON public.course_groups;
CREATE POLICY "groups read" ON public.course_groups FOR SELECT TO authenticated
  USING (public.is_course_teacher(course_id) OR public.my_group_id(course_id) = id OR public.parent_sees_group(id));
DROP POLICY IF EXISTS "groups teacher insert" ON public.course_groups;
CREATE POLICY "groups teacher insert" ON public.course_groups FOR INSERT TO authenticated
  WITH CHECK (public.is_course_teacher(course_id));
DROP POLICY IF EXISTS "groups teacher update" ON public.course_groups;
CREATE POLICY "groups teacher update" ON public.course_groups FOR UPDATE TO authenticated
  USING (public.is_course_teacher(course_id)) WITH CHECK (public.is_course_teacher(course_id));
DROP POLICY IF EXISTS "groups teacher delete" ON public.course_groups;
CREATE POLICY "groups teacher delete" ON public.course_groups FOR DELETE TO authenticated
  USING (public.is_course_teacher(course_id));
DROP POLICY IF EXISTS "groups blocked accounts denied" ON public.course_groups;
CREATE POLICY "groups blocked accounts denied" ON public.course_groups AS RESTRICTIVE TO authenticated
  USING (NOT public.is_account_blocked());

REVOKE ALL ON public.course_groups FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.course_groups TO authenticated;
GRANT ALL ON public.course_groups TO service_role;

-- The teacher moves a student between groups (or out of every group with NULL). No UPDATE grant on enrollments is needed.
CREATE OR REPLACE FUNCTION public.set_student_group(_course_id uuid, _student_id uuid, _group_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.is_course_teacher(_course_id) THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF _group_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.course_groups WHERE id = _group_id AND course_id = _course_id) THEN
    RAISE EXCEPTION 'group does not belong to this course';
  END IF;
  UPDATE public.enrollments SET group_id = _group_id WHERE course_id = _course_id AND student_id = _student_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'student is not enrolled in this course'; END IF;
END $$;

REVOKE ALL ON FUNCTION public.course_has_groups(uuid), public.my_group_id(uuid), public.parent_sees_group(uuid), public.set_student_group(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.course_has_groups(uuid), public.my_group_id(uuid), public.parent_sees_group(uuid), public.set_student_group(uuid, uuid, uuid) TO authenticated;

-- Verification: expect table_ok = 1, rls_on = 1, policies = 5, fk_ok = 1, anon_no_access = 1
SELECT
 (SELECT count(*) FROM pg_class WHERE relname='course_groups' AND relnamespace='public'::regnamespace) AS table_ok,
 (SELECT count(*) FROM pg_class WHERE relname='course_groups' AND relnamespace='public'::regnamespace AND relrowsecurity) AS rls_on,
 (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='course_groups') AS policies,
 (SELECT count(*) FROM pg_constraint WHERE conname='enrollments_group_same_course_fk') AS fk_ok,
 (SELECT CASE WHEN has_table_privilege('anon','public.course_groups','SELECT') THEN 0 ELSE 1 END) AS anon_no_access;
