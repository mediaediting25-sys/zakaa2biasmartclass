-- 0034: a course teacher may delete a question in any status, unless a student already answered it
CREATE OR REPLACE FUNCTION public.delete_teacher_question(_question_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _q public.questions%rowtype;
BEGIN
 SELECT * INTO _q FROM public.questions WHERE id=_question_id FOR UPDATE;
 IF NOT FOUND OR auth.uid() IS NULL OR NOT public.is_course_teacher(_q.course_id) THEN RAISE EXCEPTION 'course teacher required'; END IF;
 IF EXISTS(SELECT 1 FROM public.answers WHERE question_id=_question_id) THEN RAISE EXCEPTION 'question has student answers'; END IF;
 DELETE FROM public.questions WHERE id=_question_id;
END $$;
REVOKE ALL ON FUNCTION public.delete_teacher_question(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_teacher_question(uuid) TO authenticated;

-- Verification: expect fn_ok = 1, anon_cannot_run = 1, signed_in_can_run = 1
SELECT
 (SELECT count(*) FROM pg_proc WHERE proname='delete_teacher_question' AND pronamespace='public'::regnamespace AND prosecdef) AS fn_ok,
 (SELECT CASE WHEN has_function_privilege('anon','public.delete_teacher_question(uuid)','EXECUTE') THEN 0 ELSE 1 END) AS anon_cannot_run,
 (SELECT CASE WHEN has_function_privilege('authenticated','public.delete_teacher_question(uuid)','EXECUTE') THEN 1 ELSE 0 END) AS signed_in_can_run;
