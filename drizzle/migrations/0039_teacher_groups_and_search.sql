-- 0039: teacher groups (days, hours, seats) and a public read-only teacher search
CREATE TABLE IF NOT EXISTS public.teacher_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL DEFAULT auth.uid(),
  mode text NOT NULL CHECK (mode IN ('online','in_person','center')),
  center_id uuid REFERENCES public.teacher_centers(id) ON DELETE CASCADE,
  group_label text CHECK (group_label IS NULL OR char_length(group_label) <= 40),
  weekdays smallint[] NOT NULL CHECK (cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[0,1,2,3,4,5,6]::smallint[]),
  start_hour smallint NOT NULL CHECK (start_hour BETWEEN 0 AND 23),
  end_hour smallint NOT NULL CHECK (end_hour BETWEEN 1 AND 24),
  seats_total integer NOT NULL DEFAULT 0 CHECK (seats_total BETWEEN 0 AND 500),
  seats_free integer NOT NULL DEFAULT 0 CHECK (seats_free >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_hour > start_hour),
  CHECK (seats_free <= seats_total),
  CHECK ((mode = 'center') = (center_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS teacher_groups_teacher_idx ON public.teacher_groups(teacher_id);
ALTER TABLE public.teacher_groups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own groups read" ON public.teacher_groups;
CREATE POLICY "own groups read" ON public.teacher_groups FOR SELECT TO authenticated USING (teacher_id = auth.uid());
DROP POLICY IF EXISTS "own groups insert" ON public.teacher_groups;
CREATE POLICY "own groups insert" ON public.teacher_groups FOR INSERT TO authenticated
  WITH CHECK (teacher_id = auth.uid() AND public.has_role(auth.uid(),'teacher')
    AND (center_id IS NULL OR EXISTS (SELECT 1 FROM public.teacher_centers tc WHERE tc.id = center_id AND tc.teacher_id = auth.uid())));
DROP POLICY IF EXISTS "own groups update" ON public.teacher_groups;
CREATE POLICY "own groups update" ON public.teacher_groups FOR UPDATE TO authenticated
  USING (teacher_id = auth.uid())
  WITH CHECK (teacher_id = auth.uid() AND (center_id IS NULL OR EXISTS (SELECT 1 FROM public.teacher_centers tc WHERE tc.id = center_id AND tc.teacher_id = auth.uid())));
DROP POLICY IF EXISTS "own groups delete" ON public.teacher_groups;
CREATE POLICY "own groups delete" ON public.teacher_groups FOR DELETE TO authenticated USING (teacher_id = auth.uid());

REVOKE ALL ON public.teacher_groups FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.teacher_groups TO authenticated;
GRANT ALL ON public.teacher_groups TO service_role;

-- Folds Arabic spelling variants so searches match (same idea as normalizeText in the app)
CREATE OR REPLACE FUNCTION public.norm_ar(_t text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(btrim(regexp_replace(translate(regexp_replace(coalesce(_t,''), '[\u064B-\u065F\u0670\u0640]', '', 'g'), 'أإآىة', 'ااايه'), '\s+', ' ', 'g')))
$$;

-- Public search: only listed teachers, only card-safe fields. Raw tables stay closed to signed-out visitors.
CREATE OR REPLACE FUNCTION public.search_teachers(
  _governorate text DEFAULT NULL, _center_id uuid DEFAULT NULL, _name text DEFAULT NULL, _place text DEFAULT NULL,
  _days integer[] DEFAULT NULL, _from_hour integer DEFAULT NULL, _only_free boolean DEFAULT false
) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  WITH centers AS (
    SELECT tc.id, tc.teacher_id, tc.center_id,
           COALESCE(pc.name, tc.name) AS name, COALESCE(pc.address, tc.address) AS address,
           COALESCE(pc.governorate, tc.governorate) AS governorate, COALESCE(pc.area, tc.area) AS area
    FROM public.teacher_centers tc LEFT JOIN public.platform_centers pc ON pc.id = tc.center_id
  ), base AS (
    SELECT l.* FROM public.teacher_listings l
    WHERE l.is_listed
      AND (NULLIF(btrim(_name),'') IS NULL OR strpos(public.norm_ar(l.display_name), public.norm_ar(_name)) > 0)
      AND (( _governorate IS NULL AND _center_id IS NULL AND NULLIF(btrim(_place),'') IS NULL) OR EXISTS (
            SELECT 1 FROM centers c WHERE c.teacher_id = l.teacher_id
              AND (_governorate IS NULL OR c.governorate = _governorate)
              AND (_center_id IS NULL OR c.center_id = _center_id)
              AND (NULLIF(btrim(_place),'') IS NULL OR strpos(public.norm_ar(c.name || ' ' || c.area || ' ' || c.address), public.norm_ar(_place)) > 0)))
      AND ((_days IS NULL AND _from_hour IS NULL AND NOT COALESCE(_only_free,false)) OR EXISTS (
            SELECT 1 FROM public.teacher_groups g WHERE g.teacher_id = l.teacher_id
              AND (_days IS NULL OR g.weekdays && _days::smallint[])
              AND (_from_hour IS NULL OR g.start_hour >= _from_hour)
              AND (NOT COALESCE(_only_free,false) OR g.seats_free > 0)))
    ORDER BY l.display_name LIMIT 100
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'teacher_id', b.teacher_id, 'display_name', b.display_name, 'bio', b.bio, 'subjects', to_jsonb(b.subjects),
    'grade_levels', b.grade_levels, 'photo_path', b.photo_path,
    'teaches_online', b.teaches_online, 'teaches_in_person', b.teaches_in_person, 'teaches_at_center', b.teaches_at_center,
    'centers', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'address',c.address,'governorate',c.governorate,'area',c.area) ORDER BY c.name) FROM centers c WHERE c.teacher_id = b.teacher_id), '[]'::jsonb),
    'groups', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',g.id,'mode',g.mode,'center_id',g.center_id,'label',g.group_label,'weekdays',to_jsonb(g.weekdays),'start_hour',g.start_hour,'end_hour',g.end_hour,'seats_total',g.seats_total,'seats_free',g.seats_free) ORDER BY g.mode, g.start_hour) FROM public.teacher_groups g WHERE g.teacher_id = b.teacher_id), '[]'::jsonb)
  ) ORDER BY b.display_name), '[]'::jsonb) FROM base b
$$;
REVOKE ALL ON FUNCTION public.search_teachers(text, uuid, text, text, integer[], integer, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_teachers(text, uuid, text, text, integer[], integer, boolean) TO anon, authenticated;

-- Verification: expect groups_table = 1, groups_rls = 1, groups_policies = 4, anon_no_table = 1, search_fn = 1, anon_can_search = 1, norm_ok = 1
SELECT
 (SELECT count(*) FROM pg_class WHERE relname='teacher_groups' AND relnamespace='public'::regnamespace) AS groups_table,
 (SELECT count(*) FROM pg_class WHERE relname='teacher_groups' AND relnamespace='public'::regnamespace AND relrowsecurity) AS groups_rls,
 (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='teacher_groups') AS groups_policies,
 (SELECT CASE WHEN has_table_privilege('anon','public.teacher_groups','SELECT') THEN 0 ELSE 1 END) AS anon_no_table,
 (SELECT count(*) FROM pg_proc WHERE proname='search_teachers' AND pronamespace='public'::regnamespace AND prosecdef) AS search_fn,
 (SELECT CASE WHEN has_function_privilege('anon','public.search_teachers(text,uuid,text,text,integer[],integer,boolean)','EXECUTE') THEN 1 ELSE 0 END) AS anon_can_search,
 (SELECT CASE WHEN public.norm_ar('أَحمد ة') = 'احمد ه' THEN 1 ELSE 0 END) AS norm_ok;
