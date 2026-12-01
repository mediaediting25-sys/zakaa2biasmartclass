-- 0032_fix_code_generator.sql
-- Fix for 0031: get_my_link_code runs with search_path=public, so gen_random_bytes()
-- (pgcrypto, lives in the "extensions" schema) is not found and the student's
-- "show link code" fails. gen_random_uuid() is built into Postgres, uses a
-- cryptographic random source, and needs no extension. 12 hex chars as before.
-- Run in the Lovable SQL editor, then commit this file to the repo as
-- drizzle/migrations/0032_fix_code_generator.sql. Safe to re-run.

ALTER TABLE public.courses
  ALTER COLUMN join_code SET DEFAULT upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));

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
    _c := upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
    INSERT INTO public.student_link_codes(student_id, code, expires_at)
    VALUES(auth.uid(), _c, 'infinity'::timestamptz)
    ON CONFLICT(student_id) DO UPDATE
      SET code = excluded.code, expires_at = excluded.expires_at, created_at = now();
  END IF;
  RETURN _c;
END $$;

-- Check (read only, return as CSV). Expected: 1, 1, 0
select (select count(1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'get_my_link_code'
           and pg_get_functiondef(p.oid) like '%gen_random_uuid%') as link_fn_fixed,
       (select count(1) from information_schema.columns
         where table_schema = 'public' and table_name = 'courses' and column_name = 'join_code'
           and column_default like '%gen_random_uuid%') as course_default_fixed,
       (select count(1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname = 'get_my_link_code'
           and pg_get_functiondef(p.oid) like '%gen_random_bytes%') as old_generator_left;
