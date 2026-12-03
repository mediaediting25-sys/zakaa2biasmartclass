-- 0036: "done" marks for the curriculum plan (teacher marks, students and linked parents read)
CREATE TABLE IF NOT EXISTS public.plan_lesson_status (
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  term integer NOT NULL CHECK (term IN (1,2)),
  item_key text NOT NULL CHECK (char_length(item_key) BETWEEN 3 AND 80),
  done_at timestamptz NOT NULL DEFAULT now(),
  marked_by uuid NOT NULL DEFAULT auth.uid(),
  PRIMARY KEY (course_id, term, item_key)
);
ALTER TABLE public.plan_lesson_status ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.parent_sees_course(_course_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.parent_links p JOIN public.enrollments e ON e.student_id=p.student_id
    WHERE p.parent_id=auth.uid() AND p.status='approved' AND e.course_id=_course_id)
$$;
REVOKE ALL ON FUNCTION public.parent_sees_course(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.parent_sees_course(uuid) TO authenticated;

DROP POLICY IF EXISTS "plan status read" ON public.plan_lesson_status;
CREATE POLICY "plan status read" ON public.plan_lesson_status FOR SELECT TO authenticated
  USING (public.is_course_teacher(course_id) OR public.is_enrolled(course_id) OR public.parent_sees_course(course_id));
DROP POLICY IF EXISTS "plan status teacher insert" ON public.plan_lesson_status;
CREATE POLICY "plan status teacher insert" ON public.plan_lesson_status FOR INSERT TO authenticated
  WITH CHECK (public.is_course_teacher(course_id) AND marked_by = auth.uid());
DROP POLICY IF EXISTS "plan status teacher delete" ON public.plan_lesson_status;
CREATE POLICY "plan status teacher delete" ON public.plan_lesson_status FOR DELETE TO authenticated
  USING (public.is_course_teacher(course_id));

REVOKE ALL ON public.plan_lesson_status FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.plan_lesson_status TO authenticated;
GRANT ALL ON public.plan_lesson_status TO service_role;

-- Verification: expect table_ok = 1, rls_on = 1, policies = 3, anon_no_access = 1, fn_ok = 1
SELECT
 (SELECT count(*) FROM pg_class WHERE relname='plan_lesson_status' AND relnamespace='public'::regnamespace) AS table_ok,
 (SELECT count(*) FROM pg_class WHERE relname='plan_lesson_status' AND relnamespace='public'::regnamespace AND relrowsecurity) AS rls_on,
 (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='plan_lesson_status') AS policies,
 (SELECT CASE WHEN has_table_privilege('anon','public.plan_lesson_status','SELECT') THEN 0 ELSE 1 END) AS anon_no_access,
 (SELECT count(*) FROM pg_proc WHERE proname='parent_sees_course' AND pronamespace='public'::regnamespace AND prosecdef) AS fn_ok;
