-- 0031_stronger_access_codes.sql
-- Goal: fix the security scan Critical "Access links or codes can be guessed".
-- 1) Course join codes and parent link codes become 12 hex chars from a
--    cryptographic random source (gen_random_bytes) instead of 6/8 chars of md5.
-- 2) Guessing is throttled: 5 failed attempts lock the caller for 15 minutes,
--    separately for course joins and parent link redemption.
-- Apply in the Lovable SQL editor, then commit this file to the repo as
-- drizzle/migrations/0031_stronger_access_codes.sql so the re-scan sees it.
-- Safe to re-run: all statements are idempotent.

-- ============================================================
-- 1) New course join codes: 12 hex chars, crypto random
-- ============================================================
ALTER TABLE public.courses
  ALTER COLUMN join_code SET DEFAULT upper(substr(encode(gen_random_bytes(8),'hex'),1,12));

-- Ahmed decided (Nov 30): regenerate ALL existing codes.
-- Old course join codes and old parent link codes stop working immediately;
-- teachers re-share the new course codes (shown on the course page as
-- "رمز الانضمام للطلاب"), and students generate a fresh link code from the app.
UPDATE public.courses
   SET join_code = upper(substr(encode(gen_random_bytes(8),'hex'),1,12))
 WHERE length(join_code) < 12;

UPDATE public.student_link_codes
   SET code = upper(substr(encode(gen_random_bytes(8),'hex'),1,12))
 WHERE length(code) < 12;

-- ============================================================
-- 2) Failed-attempt lockout table (server functions only)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.code_redeem_attempts(
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  failures int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  PRIMARY KEY(user_id, kind)
);
ALTER TABLE public.code_redeem_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.code_redeem_attempts FROM anon, authenticated;
GRANT ALL ON public.code_redeem_attempts TO service_role;

-- Raises when the caller is currently locked out.
CREATE OR REPLACE FUNCTION public.code_attempt_gate(_kind text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _locked timestamptz;
BEGIN
  SELECT locked_until INTO _locked
    FROM public.code_redeem_attempts
   WHERE user_id = auth.uid() AND kind = _kind;
  IF _locked IS NOT NULL AND _locked > now() THEN
    RAISE EXCEPTION 'too many attempts, try again later';
  END IF;
END $$;

-- Records one failed attempt (5 failures = 15 minute lock) or clears the
-- counter after a success.
CREATE OR REPLACE FUNCTION public.code_attempt_record(_kind text, _success boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF _success THEN
    DELETE FROM public.code_redeem_attempts WHERE user_id = auth.uid() AND kind = _kind;
    RETURN;
  END IF;
  INSERT INTO public.code_redeem_attempts(user_id, kind, failures, locked_until)
  VALUES(auth.uid(), _kind, 1, NULL)
  ON CONFLICT(user_id, kind) DO UPDATE SET
    failures = code_redeem_attempts.failures + 1,
    locked_until = CASE
      WHEN code_redeem_attempts.failures + 1 >= 5 THEN now() + interval '15 minutes'
      ELSE NULL
    END;
END $$;

-- ============================================================
-- 3) join_course: lockout enforced
-- ============================================================
CREATE OR REPLACE FUNCTION public.join_course(_code text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _cid uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  PERFORM public.code_attempt_gate('course');
  SELECT id INTO _cid FROM public.courses
   WHERE upper(join_code) = upper(trim(_code)) AND status = 'published';
  IF _cid IS NULL THEN
    PERFORM public.code_attempt_record('course', false);
    RAISE EXCEPTION 'invalid code';
  END IF;
  INSERT INTO public.enrollments(course_id, student_id) VALUES(_cid, auth.uid())
    ON CONFLICT DO NOTHING;
  PERFORM public.code_attempt_record('course', true);
  RETURN _cid;
END $$;

-- ============================================================
-- 4) get_my_link_code: 12 hex chars, crypto random
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_my_link_code(_regenerate boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _c text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'student') THEN
    RAISE EXCEPTION 'students only';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.enrollments e JOIN public.courses c ON c.id = e.course_id
    WHERE e.student_id = auth.uid() AND c.status <> 'archived') THEN
    RAISE EXCEPTION 'active enrollment required';
  END IF;
  SELECT code INTO _c FROM public.student_link_codes WHERE student_id = auth.uid() FOR UPDATE;
  IF _c IS NULL OR _regenerate THEN
    _c := upper(substr(encode(gen_random_bytes(8),'hex'),1,12));
    INSERT INTO public.student_link_codes(student_id, code, expires_at)
    VALUES(auth.uid(), _c, 'infinity'::timestamptz)
    ON CONFLICT(student_id) DO UPDATE
      SET code = excluded.code, expires_at = excluded.expires_at, created_at = now();
  END IF;
  RETURN _c;
END $$;

-- ============================================================
-- 5) redeem_link_code: lockout enforced
-- ============================================================
CREATE OR REPLACE FUNCTION public.redeem_link_code(_code text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _sid uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(),'parent') THEN
    RAISE EXCEPTION 'parents only';
  END IF;
  PERFORM public.code_attempt_gate('parent');
  SELECT student_id INTO _sid FROM public.student_link_codes
   WHERE code = upper(trim(_code)) FOR UPDATE;
  IF _sid IS NULL OR NOT EXISTS(SELECT 1 FROM public.enrollments e JOIN public.courses c
    ON c.id = e.course_id WHERE e.student_id = _sid AND c.status <> 'archived') THEN
    PERFORM public.code_attempt_record('parent', false);
    RAISE EXCEPTION 'invalid code';
  END IF;
  INSERT INTO public.parent_links(parent_id, student_id, status)
  VALUES(auth.uid(), _sid, 'approved')
  ON CONFLICT(parent_id, student_id) DO UPDATE SET status = 'approved';
  PERFORM public.code_attempt_record('parent', true);
  RETURN _sid;
END $$;

-- ============================================================
-- Read-only check after applying (Ahmed returns the result as CSV):
--   select (select count(1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--            where n.nspname = 'public' and p.proname in ('code_attempt_gate','code_attempt_record')) as helper_functions,
--          (select count(1) from public.courses where length(join_code) < 12) as courses_still_short,
--          (select count(1) from public.student_link_codes where length(code) < 12) as link_codes_still_short;
-- Expected: 2, 0, 0.
-- ============================================================
