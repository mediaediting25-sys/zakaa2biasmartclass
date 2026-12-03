-- 0035: a course teacher may delete a batch (activity) that is not published, unless a student already attempted it
CREATE OR REPLACE FUNCTION public.delete_teacher_activity(_activity_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _a public.activities%rowtype;
BEGIN
 SELECT * INTO _a FROM public.activities WHERE id=_activity_id FOR UPDATE;
 IF NOT FOUND OR auth.uid() IS NULL OR NOT public.is_course_teacher(_a.course_id) THEN RAISE EXCEPTION 'course teacher required'; END IF;
 IF _a.status = 'published' THEN RAISE EXCEPTION 'activity is published'; END IF;
 IF EXISTS(SELECT 1 FROM public.attempts WHERE activity_id=_activity_id) THEN RAISE EXCEPTION 'activity has student attempts'; END IF;
 DELETE FROM public.activities WHERE id=_activity_id;
END $$;
REVOKE ALL ON FUNCTION public.delete_teacher_activity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_teacher_activity(uuid) TO authenticated;

-- Verification: expect fn_ok = 1, anon_cannot_run = 1, signed_in_can_run = 1
SELECT
 (SELECT count(*) FROM pg_proc WHERE proname='delete_teacher_activity' AND pronamespace='public'::regnamespace AND prosecdef) AS fn_ok,
 (SELECT CASE WHEN has_function_privilege('anon','public.delete_teacher_activity(uuid)','EXECUTE') THEN 0 ELSE 1 END) AS anon_cannot_run,
 (SELECT CASE WHEN has_function_privilege('authenticated','public.delete_teacher_activity(uuid)','EXECUTE') THEN 1 ELSE 0 END) AS signed_in_can_run;
