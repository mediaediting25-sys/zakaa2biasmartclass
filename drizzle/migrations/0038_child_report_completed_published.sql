-- 0038: child_report counts as completed only batches that are still published, so completed can never exceed the total
CREATE OR REPLACE FUNCTION public.child_report(_student_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT public.is_parent_of(_student_id) THEN RAISE EXCEPTION 'not linked'; END IF;
  RETURN jsonb_build_object(
    'courses', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'subject',c.subject,
        'activities',(SELECT count(*) FROM public.activities a WHERE a.course_id=c.id AND a.status='published'),
        'completed',(SELECT count(DISTINCT at.activity_id) FROM public.attempts at JOIN public.activities pa ON pa.id=at.activity_id AND pa.status='published' WHERE at.course_id=c.id AND at.student_id=_student_id AND at.submitted_at IS NOT NULL))
      ORDER BY c.title) FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id WHERE e.student_id=_student_id), '[]'::jsonb),
    'attempts', COALESCE((SELECT jsonb_agg(x ORDER BY x->>'submitted_at' DESC) FROM (
        SELECT jsonb_build_object('id',at.id,'activity',a.title,'course',c.title,'score',at.score,'max_score',at.max_score,'submitted_at',at.submitted_at,'teacher_comment',at.teacher_comment) x
        FROM public.attempts at JOIN public.activities a ON a.id=at.activity_id JOIN public.courses c ON c.id=at.course_id
        WHERE at.student_id=_student_id AND at.submitted_at IS NOT NULL ORDER BY at.submitted_at DESC LIMIT 30) s), '[]'::jsonb),
    'mastery', COALESCE((SELECT jsonb_agg(jsonb_build_object('label',COALESCE(o.description,m.skill,'مهارة عامة'),'course',c.title,
        'mastery',m.mastery,'evidence',m.evidence_count,'correct',m.correct_count) ORDER BY m.mastery DESC)
      FROM public.mastery_records m JOIN public.courses c ON c.id=m.course_id LEFT JOIN public.objectives o ON o.id=m.objective_id
      WHERE m.student_id=_student_id), '[]'::jsonb)
  );
END; $function$;

-- Verification: expect child_report_found = 1, uses_published_join = 1
SELECT
 (SELECT count(*) FROM pg_proc WHERE proname='child_report' AND pronamespace='public'::regnamespace AND prosecdef) AS child_report_found,
 (SELECT count(*) FROM pg_proc WHERE proname='child_report' AND pronamespace='public'::regnamespace AND prosrc LIKE '%pa.status=''published''%') AS uses_published_join;
