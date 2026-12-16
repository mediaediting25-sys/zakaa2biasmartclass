-- 0065: صور الأسئلة بقت بتتحسب من رصيد الذكاء الاصطناعي زي أي توليد تاني.
-- الوحدة = صورة واحدة. بتتحجز قبل أي نداء موديل (وصف المشهد + الصورة) وبترجع لو مطلعتش صورة.
-- الحدود الجديدة لازم تطابق AI_CAPS في src/lib/ai-usage.ts لو اتغيّرت.

-- ١) نوع جديد في سجل الاستخدام.
ALTER TABLE public.ai_usage_events DROP CONSTRAINT IF EXISTS ai_usage_events_kind_check;
ALTER TABLE public.ai_usage_events
  ADD CONSTRAINT ai_usage_events_kind_check CHECK (kind IN ('file', 'quiz', 'presentation', 'image'));

-- ٢) حد الصور لكل باقة. التجربة المجانية = صفر صور (الصور من الرصيد الإضافي بس).
--    لازم DROP قبل CREATE لأن شكل الإرجاع بقى فيه عمود زيادة.
DROP FUNCTION IF EXISTS public.ai_plan_caps(text);
CREATE FUNCTION public.ai_plan_caps(_plan text)
RETURNS TABLE(files integer, quizzes integer, presentations integer, images integer)
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _plan WHEN 'pro' THEN 12 WHEN 'elite' THEN 24 WHEN 'center' THEN 24 ELSE 3 END,
         CASE _plan WHEN 'pro' THEN 16 WHEN 'elite' THEN 20 WHEN 'center' THEN 20 ELSE 1 END,
         CASE _plan WHEN 'pro' THEN 5 WHEN 'elite' THEN 7 WHEN 'center' THEN 7 ELSE 1 END,
         CASE _plan WHEN 'pro' THEN 10 WHEN 'elite' THEN 20 WHEN 'center' THEN 20 ELSE 0 END
$$;

-- ٣) حالة الرصيد: الصور بقت جزء من الحدود والمستخدم.
CREATE OR REPLACE FUNCTION public.ai_quota_state(_teacher uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE w record; c record; uf integer; uq integer; up integer; ui integer; credits integer;
BEGIN
  IF NOT public.has_role(_teacher, 'teacher') OR EXISTS (SELECT 1 FROM public.platform_owners WHERE user_id = _teacher) THEN
    RETURN jsonb_build_object('exempt', true);
  END IF;
  credits := coalesce((SELECT sum(units) FROM public.ai_credit_grants WHERE teacher_id = _teacher), 0)
           - coalesce((SELECT sum(credit_units) FROM public.ai_usage_events WHERE teacher_id = _teacher AND refunded_at IS NULL), 0);
  SELECT * INTO w FROM public.ai_current_window(_teacher);
  IF w.v_plan IS NULL THEN
    RETURN jsonb_build_object('exempt', false, 'noAccess', true, 'credits', credits);
  END IF;
  SELECT * INTO c FROM public.ai_plan_caps(w.v_plan);
  SELECT coalesce(sum(plan_units) FILTER (WHERE kind = 'file'), 0),
         coalesce(sum(plan_units) FILTER (WHERE kind = 'quiz'), 0),
         coalesce(sum(plan_units) FILTER (WHERE kind = 'presentation'), 0),
         coalesce(sum(plan_units) FILTER (WHERE kind = 'image'), 0)
    INTO uf, uq, up, ui
  FROM public.ai_usage_events WHERE teacher_id = _teacher AND window_start = w.v_start AND refunded_at IS NULL;
  RETURN jsonb_build_object('exempt', false, 'plan', w.v_plan, 'windowStart', w.v_start, 'windowEnd', w.v_end, 'credits', credits,
    'caps', jsonb_build_object('file', c.files, 'quiz', c.quizzes, 'presentation', c.presentations, 'image', c.images),
    'used', jsonb_build_object('file', uf, 'quiz', uq, 'presentation', up, 'image', ui));
END $$;

-- ٤) الحجز: نفس المنطق بالحرف، ومعاه نوع الصور.
CREATE OR REPLACE FUNCTION public.reserve_ai_usage(_teacher uuid, _kind text, _units integer, _ref text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s jsonb; cap integer; used integer; credits integer; plan_left integer; take_plan integer; take_credit integer; ev uuid;
BEGIN
  IF _kind IS NULL OR _kind NOT IN ('file', 'quiz', 'presentation', 'image') OR _units IS NULL OR _units < 1 OR _units > 200 THEN RAISE EXCEPTION 'Invalid usage'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai-usage:' || _teacher::text, 0));
  s := public.ai_quota_state(_teacher);
  IF (s->>'exempt')::boolean THEN RETURN jsonb_build_object('ok', true, 'exempt', true); END IF;
  IF coalesce((s->>'noAccess')::boolean, false) THEN RETURN jsonb_build_object('ok', false, 'reason', 'no_access'); END IF;
  cap := (s->'caps'->>_kind)::integer; used := (s->'used'->>_kind)::integer; credits := (s->>'credits')::integer;
  plan_left := greatest(cap - used, 0);
  take_plan := least(_units, plan_left);
  take_credit := _units - take_plan;
  IF take_credit > credits THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'limit', 'kind', _kind, 'need', _units, 'planLeft', plan_left, 'credits', credits, 'plan', s->>'plan', 'cap', cap);
  END IF;
  INSERT INTO public.ai_usage_events(teacher_id, kind, units, plan_units, credit_units, plan_id, window_start, ref)
  VALUES (_teacher, _kind, _units, take_plan, take_credit, s->>'plan', (s->>'windowStart')::timestamptz, left(coalesce(_ref, ''), 200))
  RETURNING id INTO ev;
  RETURN jsonb_build_object('ok', true, 'eventId', ev, 'planUnits', take_plan, 'creditUnits', take_credit);
END $$;

-- ٥) الصلاحيات زي ما كانت (الدالة اللي اتعملها DROP رجعت من غير صلاحيات).
REVOKE ALL ON FUNCTION public.ai_plan_caps(text), public.ai_quota_state(uuid), public.reserve_ai_usage(uuid,text,integer,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_plan_caps(text), public.ai_quota_state(uuid), public.reserve_ai_usage(uuid,text,integer,text) TO service_role;

-- ٦) تأكيد سريع: لازم يرجع kind_ok = true و images = 0 للتجربة المجانية و 10 لـ pro.
SELECT (SELECT pg_get_constraintdef(oid) LIKE '%image%' FROM pg_constraint WHERE conname = 'ai_usage_events_kind_check') AS kind_ok,
       (SELECT images FROM public.ai_plan_caps('starter')) AS starter_images,
       (SELECT images FROM public.ai_plan_caps('pro')) AS pro_images,
       (SELECT images FROM public.ai_plan_caps('elite')) AS elite_images;
