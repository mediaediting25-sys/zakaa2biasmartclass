-- 0040: fix the center check in the teacher_groups policies (center_id was read as teacher_centers.center_id inside the subquery)

CREATE OR REPLACE FUNCTION public.owns_teacher_center(_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT EXISTS (SELECT 1 FROM public.teacher_centers tc WHERE tc.id = _id AND tc.teacher_id = auth.uid())
$$;
REVOKE ALL ON FUNCTION public.owns_teacher_center(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owns_teacher_center(uuid) TO authenticated;
DROP POLICY IF EXISTS "own groups insert" ON public.teacher_groups;
CREATE POLICY "own groups insert" ON public.teacher_groups FOR INSERT TO authenticated
  WITH CHECK (teacher_id = auth.uid() AND public.has_role(auth.uid(),'teacher') AND (center_id IS NULL OR public.owns_teacher_center(center_id)));
DROP POLICY IF EXISTS "own groups update" ON public.teacher_groups;
CREATE POLICY "own groups update" ON public.teacher_groups FOR UPDATE TO authenticated
  USING (teacher_id = auth.uid())
  WITH CHECK (teacher_id = auth.uid() AND (center_id IS NULL OR public.owns_teacher_center(center_id)));

-- Verification: expect owns_fn_found = 1, group_policies_now = 4, insert_policy_fixed = 1, update_policy_fixed = 1
SELECT
 (SELECT count(*) FROM pg_proc WHERE proname='owns_teacher_center' AND pronamespace='public'::regnamespace AND prosecdef) AS owns_fn_found,
 (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='teacher_groups') AS group_policies_now,
 (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='teacher_groups' AND cmd='INSERT' AND with_check LIKE '%owns_teacher_center%') AS insert_policy_fixed,
 (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='teacher_groups' AND cmd='UPDATE' AND with_check LIKE '%owns_teacher_center%') AS update_policy_fixed;
