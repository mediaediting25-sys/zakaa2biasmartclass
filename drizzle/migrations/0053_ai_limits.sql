-- 0053: AI limits that are enforced, plus extra credit.
-- 1 unit = one ~50-page file, one quiz set (up to 10 questions) or one presentation.
-- A teacher's plan allowance is used first, then purchased/granted credit.
-- The caps in ai_plan_caps() must match AI_CAPS in src/lib/ai-usage.ts.

CREATE TABLE IF NOT EXISTS public.ai_credit_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  units integer NOT NULL CHECK (units BETWEEN 1 AND 10000),
  source text NOT NULL CHECK (source IN ('topup','admin')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  granted_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_credit_grants_teacher ON public.ai_credit_grants(teacher_id);

CREATE TABLE IF NOT EXISTS public.ai_usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('file','quiz','presentation')),
  units integer NOT NULL CHECK (units > 0),
  plan_units integer NOT NULL CHECK (plan_units >= 0),
  credit_units integer NOT NULL CHECK (credit_units >= 0),
  plan_id text NOT NULL,
  window_start timestamptz NOT NULL,
  ref text NOT NULL DEFAULT '',
  refunded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (plan_units + credit_units = units)
);
CREATE INDEX IF NOT EXISTS ai_usage_events_teacher_window ON public.ai_usage_events(teacher_id, window_start, kind) WHERE refunded_at IS NULL;

ALTER TABLE public.ai_credit_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_usage_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_credit_grants, public.ai_usage_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_credit_grants, public.ai_usage_events TO authenticated;
GRANT ALL ON public.ai_credit_grants, public.ai_usage_events TO service_role;
DROP POLICY IF EXISTS "teacher reads own credit grants" ON public.ai_credit_grants;
CREATE POLICY "teacher reads own credit grants" ON public.ai_credit_grants FOR SELECT TO authenticated
  USING (NOT public.is_account_blocked() AND (teacher_id = auth.uid() OR public.has_admin_permission('subscriptions')));
DROP POLICY IF EXISTS "teacher reads own usage events" ON public.ai_usage_events;
CREATE POLICY "teacher reads own usage events" ON public.ai_usage_events FOR SELECT TO authenticated
  USING (NOT public.is_account_blocked() AND (teacher_id = auth.uid() OR public.has_admin_permission('subscriptions')));

-- Monthly caps per plan. Anything that is not pro/elite/center is treated as the free trial plan.
CREATE OR REPLACE FUNCTION public.ai_plan_caps(_plan text)
RETURNS TABLE(files integer, quizzes integer, presentations integer)
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _plan WHEN 'pro' THEN 12 WHEN 'elite' THEN 24 WHEN 'center' THEN 24 ELSE 3 END,
         CASE _plan WHEN 'pro' THEN 16 WHEN 'elite' THEN 20 WHEN 'center' THEN 20 ELSE 1 END,
         CASE _plan WHEN 'pro' THEN 5 WHEN 'elite' THEN 7 WHEN 'center' THEN 7 ELSE 1 END
$$;

-- The one-month slice of the teacher's subscription period that contains now.
-- A free trial is one 30-day slice from sign-up. No slice means no access.
CREATE OR REPLACE FUNCTION public.ai_current_window(_teacher uuid)
RETURNS TABLE(v_plan text, v_start timestamptz, v_end timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE pid text; pstart timestamptz; m integer; created timestamptz;
BEGIN
  SELECT t.plan_id, t.starts_at INTO pid, pstart
  FROM public.teacher_access_periods t
  WHERE t.teacher_id = _teacher AND now() BETWEEN t.starts_at AND t.ends_at
  ORDER BY t.starts_at DESC LIMIT 1;
  IF pid IS NOT NULL THEN
    m := (extract(year FROM age(now(), pstart)) * 12 + extract(month FROM age(now(), pstart)))::integer;
    RETURN QUERY SELECT pid, pstart + make_interval(months => m), pstart + make_interval(months => m + 1);
    RETURN;
  END IF;
  SELECT p.created_at INTO created FROM public.profiles p WHERE p.id = _teacher AND p.created_at > now() - interval '30 days';
  IF created IS NOT NULL THEN
    RETURN QUERY SELECT 'starter'::text, created, created + interval '30 days';
  END IF;
END $$;

-- Caps, usage this window and credit balance, as one JSON object. Server use only.
CREATE OR REPLACE FUNCTION public.ai_quota_state(_teacher uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE w record; c record; uf integer; uq integer; up integer; credits integer;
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
  SELECT coalesce(sum(plan_units) FILTER (WHERE kind = 'file'), 0), coalesce(sum(plan_units) FILTER (WHERE kind = 'quiz'), 0), coalesce(sum(plan_units) FILTER (WHERE kind = 'presentation'), 0)
    INTO uf, uq, up
  FROM public.ai_usage_events WHERE teacher_id = _teacher AND window_start = w.v_start AND refunded_at IS NULL;
  RETURN jsonb_build_object('exempt', false, 'plan', w.v_plan, 'windowStart', w.v_start, 'windowEnd', w.v_end, 'credits', credits,
    'caps', jsonb_build_object('file', c.files, 'quiz', c.quizzes, 'presentation', c.presentations),
    'used', jsonb_build_object('file', uf, 'quiz', uq, 'presentation', up));
END $$;

-- Takes the units before any AI work starts: plan allowance first, then credit. Atomic per teacher.
CREATE OR REPLACE FUNCTION public.reserve_ai_usage(_teacher uuid, _kind text, _units integer, _ref text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s jsonb; cap integer; used integer; credits integer; plan_left integer; take_plan integer; take_credit integer; ev uuid;
BEGIN
  IF _kind IS NULL OR _kind NOT IN ('file','quiz','presentation') OR _units IS NULL OR _units < 1 OR _units > 200 THEN RAISE EXCEPTION 'Invalid usage'; END IF;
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

-- Gives the units back when a run produced nothing.
CREATE OR REPLACE FUNCTION public.refund_ai_usage(_event uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.ai_usage_events SET refunded_at = now() WHERE id = _event AND refunded_at IS NULL
$$;

-- What the signed-in teacher sees on their own screens.
CREATE OR REPLACE FUNCTION public.my_ai_quota()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.ai_quota_state(auth.uid())
$$;

-- For an admin screen later. From the SQL editor use the INSERT shown at the bottom instead (there is no signed-in admin there).
CREATE OR REPLACE FUNCTION public.grant_ai_credits(_teacher_id uuid, _units integer, _source text, _note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF NOT public.has_admin_permission('subscriptions') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _units IS NULL OR _units < 1 OR _units > 10000 OR _source IS NULL OR _source NOT IN ('topup','admin') OR _note IS NULL OR length(_note) > 1000 THEN RAISE EXCEPTION 'Invalid credit'; END IF;
  IF NOT public.has_role(_teacher_id, 'teacher') THEN RAISE EXCEPTION 'Teacher account required'; END IF;
  INSERT INTO public.ai_credit_grants(teacher_id, units, source, note, granted_by) VALUES (_teacher_id, _units, _source, _note, auth.uid()) RETURNING id INTO new_id;
  RETURN new_id;
END $$;

REVOKE ALL ON FUNCTION public.ai_plan_caps(text), public.ai_current_window(uuid), public.ai_quota_state(uuid), public.reserve_ai_usage(uuid,text,integer,text), public.refund_ai_usage(uuid), public.my_ai_quota(), public.grant_ai_credits(uuid,integer,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_plan_caps(text), public.ai_current_window(uuid), public.ai_quota_state(uuid), public.reserve_ai_usage(uuid,text,integer,text), public.refund_ai_usage(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.my_ai_quota(), public.grant_ai_credits(uuid,integer,text,text) TO authenticated, service_role;

-- Check (should return both tables = 2 and functions = 7):
SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('ai_credit_grants','ai_usage_events')) AS tables,
       (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('ai_plan_caps','ai_current_window','ai_quota_state','reserve_ai_usage','refund_ai_usage','my_ai_quota','grant_ai_credits')) AS functions;

-- ===== Granting credit by hand after a payment (run in the SQL editor, change the email and units) =====
-- 4 units = 100 EGP.
-- INSERT INTO public.ai_credit_grants(teacher_id, units, source, note)
-- SELECT id, 4, 'topup', 'instapay 100 EGP' FROM public.profiles WHERE email = 'teacher@example.com';
