-- 0037: read-only plan view (terms, units, done marks) for the course teacher, enrolled students and linked parents
CREATE OR REPLACE FUNCTION public.get_plan_view(_course_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'sign in required'; END IF;
 IF NOT (public.is_course_teacher(_course_id)
         OR (public.course_is_published(_course_id) AND (public.is_enrolled(_course_id) OR public.parent_sees_course(_course_id)))) THEN
  RAISE EXCEPTION 'not allowed';
 END IF;
 RETURN jsonb_build_object(
  'terms', COALESCE((SELECT jsonb_agg(jsonb_build_object('term',t.term,'start_date',t.start_date,'end_date',t.end_date,'session_minutes',t.session_minutes,'schedule',t.schedule,'unit_ids',to_jsonb(t.unit_ids)) ORDER BY t.term) FROM public.course_term_plans t WHERE t.course_id=_course_id),'[]'::jsonb),
  'units', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',u.id,'title',u.title) ORDER BY u.position) FROM public.units u WHERE u.course_id=_course_id AND u.status <> 'rejected'),'[]'::jsonb),
  'done', COALESCE((SELECT jsonb_agg(jsonb_build_object('term',s.term,'item_key',s.item_key)) FROM public.plan_lesson_status s WHERE s.course_id=_course_id),'[]'::jsonb)
 );
END $$;
REVOKE ALL ON FUNCTION public.get_plan_view(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_plan_view(uuid) TO authenticated;

-- Verification: expect fn_ok = 1, anon_cannot_run = 1, signed_in_can_run = 1
SELECT
 (SELECT count(*) FROM pg_proc WHERE proname='get_plan_view' AND pronamespace='public'::regnamespace AND prosecdef) AS fn_ok,
 (SELECT CASE WHEN has_function_privilege('anon','public.get_plan_view(uuid)','EXECUTE') THEN 0 ELSE 1 END) AS anon_cannot_run,
 (SELECT CASE WHEN has_function_privilege('authenticated','public.get_plan_view(uuid)','EXECUTE') THEN 1 ELSE 0 END) AS signed_in_can_run;
