-- 0047: course groups, phase 2. Publishing per group.
-- A course with NO groups behaves exactly as before. Once a course has groups, a student sees a unit, lesson,
-- lesson content, activity or presentation only if it was published to the student's own group.
-- The existing "status = published" rules stay; a RESTRICTIVE read policy is added on top of them.

CREATE TABLE IF NOT EXISTS public.group_publications (
  course_id uuid NOT NULL,
  group_id uuid NOT NULL,
  item_type text NOT NULL CHECK (item_type IN ('unit','lesson','activity','presentation')),
  item_id uuid NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  published_by uuid DEFAULT auth.uid(),
  PRIMARY KEY (group_id, item_type, item_id),
  FOREIGN KEY (course_id, group_id) REFERENCES public.course_groups(course_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS group_publications_course_idx ON public.group_publications(course_id);
ALTER TABLE public.group_publications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "group publications teacher" ON public.group_publications;
CREATE POLICY "group publications teacher" ON public.group_publications FOR ALL TO authenticated
  USING (public.is_course_teacher(course_id)) WITH CHECK (public.is_course_teacher(course_id));
DROP POLICY IF EXISTS "group publications blocked accounts denied" ON public.group_publications;
CREATE POLICY "group publications blocked accounts denied" ON public.group_publications AS RESTRICTIVE TO authenticated
  USING (NOT public.is_account_blocked());
REVOKE ALL ON public.group_publications FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.group_publications TO authenticated;
GRANT ALL ON public.group_publications TO service_role;

-- True when the caller may see this item: the course has no groups (old behavior), or it was published to the caller's group.
CREATE OR REPLACE FUNCTION public.group_can_see(_course_id uuid, _item_type text, _item_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
  SELECT NOT public.course_has_groups(_course_id)
    OR EXISTS (SELECT 1 FROM public.group_publications gp
               WHERE gp.course_id = _course_id AND gp.group_id = public.my_group_id(_course_id)
                 AND gp.item_type = _item_type AND gp.item_id = _item_id)
$$;
REVOKE ALL ON FUNCTION public.group_can_see(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.group_can_see(uuid, text, uuid) TO authenticated;

-- RESTRICTIVE gates: combined with the existing policies by AND. The course teacher is never filtered.
DROP POLICY IF EXISTS "group gate" ON public.units;
CREATE POLICY "group gate" ON public.units AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.is_course_teacher(course_id) OR public.group_can_see(course_id, 'unit', id));
DROP POLICY IF EXISTS "group gate" ON public.lessons;
CREATE POLICY "group gate" ON public.lessons AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.is_course_teacher(course_id) OR public.group_can_see(course_id, 'lesson', id));
DROP POLICY IF EXISTS "group gate" ON public.content_items;
CREATE POLICY "group gate" ON public.content_items AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.is_course_teacher(course_id) OR public.group_can_see(course_id, 'lesson', lesson_id));
DROP POLICY IF EXISTS "group gate" ON public.activities;
CREATE POLICY "group gate" ON public.activities AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.is_course_teacher(course_id) OR public.group_can_see(course_id, 'activity', id));
DROP POLICY IF EXISTS "group gate" ON public.lesson_presentations;
CREATE POLICY "group gate" ON public.lesson_presentations AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.is_course_teacher(course_id) OR public.group_can_see(course_id, 'presentation', id));

-- Publish one item to the chosen groups. A group with no students cannot be published to. The lesson and unit above it are published to the same groups, so the student can reach it.
CREATE OR REPLACE FUNCTION public.publish_item_to_groups(_course_id uuid, _item_type text, _item_id uuid, _group_ids uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _lesson uuid; _unit uuid; _n integer := 0; _g uuid;
BEGIN
  IF NOT public.is_course_teacher(_course_id) THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF _group_ids IS NULL OR cardinality(_group_ids) = 0 THEN RAISE EXCEPTION 'choose at least one group'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(_group_ids) g WHERE NOT EXISTS (SELECT 1 FROM public.course_groups cg WHERE cg.id = g AND cg.course_id = _course_id)) THEN
    RAISE EXCEPTION 'group does not belong to this course';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(_group_ids) g WHERE NOT EXISTS (SELECT 1 FROM public.enrollments e WHERE e.course_id = _course_id AND e.group_id = g)) THEN
    RAISE EXCEPTION 'group has no students';
  END IF;
  IF _item_type = 'unit' THEN
    IF NOT EXISTS (SELECT 1 FROM public.units WHERE id = _item_id AND course_id = _course_id) THEN RAISE EXCEPTION 'item not found'; END IF;
    _unit := _item_id;
  ELSIF _item_type = 'lesson' THEN
    SELECT unit_id INTO _unit FROM public.lessons WHERE id = _item_id AND course_id = _course_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'item not found'; END IF;
    _lesson := _item_id;
  ELSIF _item_type = 'activity' THEN
    SELECT lesson_id INTO _lesson FROM public.activities WHERE id = _item_id AND course_id = _course_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'item not found'; END IF;
  ELSIF _item_type = 'presentation' THEN
    SELECT lesson_id INTO _lesson FROM public.lesson_presentations WHERE id = _item_id AND course_id = _course_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'item not found'; END IF;
  ELSE RAISE EXCEPTION 'unknown item type'; END IF;
  IF _unit IS NULL AND _lesson IS NOT NULL THEN SELECT unit_id INTO _unit FROM public.lessons WHERE id = _lesson; END IF;
  FOREACH _g IN ARRAY _group_ids LOOP
    INSERT INTO public.group_publications(course_id, group_id, item_type, item_id) VALUES (_course_id, _g, _item_type, _item_id) ON CONFLICT DO NOTHING;
    IF _lesson IS NOT NULL AND _item_type <> 'lesson' THEN
      INSERT INTO public.group_publications(course_id, group_id, item_type, item_id) VALUES (_course_id, _g, 'lesson', _lesson) ON CONFLICT DO NOTHING;
    END IF;
    IF _unit IS NOT NULL AND _item_type <> 'unit' THEN
      INSERT INTO public.group_publications(course_id, group_id, item_type, item_id) VALUES (_course_id, _g, 'unit', _unit) ON CONFLICT DO NOTHING;
    END IF;
    _n := _n + 1;
  END LOOP;
  RETURN _n;
END $$;

-- Take one item back from the chosen groups. Parent lesson/unit rows stay (other items may still need them).
CREATE OR REPLACE FUNCTION public.unpublish_item_from_groups(_course_id uuid, _item_type text, _item_id uuid, _group_ids uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _n integer;
BEGIN
  IF NOT public.is_course_teacher(_course_id) THEN RAISE EXCEPTION 'not allowed'; END IF;
  DELETE FROM public.group_publications
   WHERE course_id = _course_id AND item_type = _item_type AND item_id = _item_id AND group_id = ANY(_group_ids);
  GET DIAGNOSTICS _n = ROW_COUNT;
  RETURN _n;
END $$;
REVOKE ALL ON FUNCTION public.publish_item_to_groups(uuid, text, uuid, uuid[]), public.unpublish_item_from_groups(uuid, text, uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.publish_item_to_groups(uuid, text, uuid, uuid[]), public.unpublish_item_from_groups(uuid, text, uuid, uuid[]) TO authenticated;

-- The FIRST group of a course that already has students must not hide what they see: it inherits everything published now,
-- and every enrolled student without a group joins it. Later groups start empty (the teacher publishes to them as they progress).
-- A student who joins later stays without a group until the teacher assigns one, and sees nothing until then.
CREATE OR REPLACE FUNCTION public.first_group_inherits() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF (SELECT count(*) FROM public.course_groups WHERE course_id = NEW.course_id) = 1
     AND EXISTS (SELECT 1 FROM public.enrollments WHERE course_id = NEW.course_id) THEN
    INSERT INTO public.group_publications(course_id, group_id, item_type, item_id)
      SELECT NEW.course_id, NEW.id, 'unit', id FROM public.units WHERE course_id = NEW.course_id AND status = 'published'
      UNION ALL SELECT NEW.course_id, NEW.id, 'lesson', id FROM public.lessons WHERE course_id = NEW.course_id AND status = 'published'
      UNION ALL SELECT NEW.course_id, NEW.id, 'activity', id FROM public.activities WHERE course_id = NEW.course_id AND status = 'published'
      UNION ALL SELECT NEW.course_id, NEW.id, 'presentation', id FROM public.lesson_presentations WHERE course_id = NEW.course_id AND status = 'published'
    ON CONFLICT DO NOTHING;
    UPDATE public.enrollments SET group_id = NEW.id WHERE course_id = NEW.course_id AND group_id IS NULL;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS course_groups_first_group ON public.course_groups;
CREATE TRIGGER course_groups_first_group AFTER INSERT ON public.course_groups FOR EACH ROW EXECUTE FUNCTION public.first_group_inherits();

-- Verification: expect table_ok = 1, rls_on = 1, gates = 5, functions = 3, triggers = 1, anon_no_access = 1
SELECT
 (SELECT count(*) FROM pg_class WHERE relname='group_publications' AND relnamespace='public'::regnamespace) AS table_ok,
 (SELECT count(*) FROM pg_class WHERE relname='group_publications' AND relnamespace='public'::regnamespace AND relrowsecurity) AS rls_on,
 (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND policyname='group gate') AS gates,
 (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN ('group_can_see','publish_item_to_groups','unpublish_item_from_groups')) AS functions,
 (SELECT count(*) FROM pg_trigger WHERE tgname = 'course_groups_first_group') AS triggers,
 (SELECT CASE WHEN has_table_privilege('anon','public.group_publications','SELECT') THEN 0 ELSE 1 END) AS anon_no_access;
