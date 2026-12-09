-- 0056_invite_codes.sql
-- Signup by invite code only. One chain: admin -> teacher -> student (course + group) -> parent.
-- Every code is single-use, revocable, expires in 30 days, 10 characters from a 32-symbol alphabet.
-- Also adds phone identity (profiles.phone) and the admin-issued password reset request flow.
-- Run in the Lovable SQL editor, then save this file at drizzle/migrations/0056_invite_codes.sql.
-- Safe to re-run: every statement is idempotent.

-- ============================================================
-- 1) Phone identity on profiles
-- ============================================================
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS profiles_phone_unique ON public.profiles(phone) WHERE phone IS NOT NULL;

-- New accounts store their phone, and an account created with a phone-only address keeps a NULL email.
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _phone text; _email text;
BEGIN
  _phone := nullif(regexp_replace(coalesce(new.raw_user_meta_data->>'phone',''), '[^0-9]', '', 'g'), '');
  _email := CASE WHEN new.email LIKE '%@phone.zakaa2bia.app' THEN NULL ELSE new.email END;
  INSERT INTO public.profiles(id,email,full_name,avatar_url,phone)
  VALUES (new.id,_email,coalesce(new.raw_user_meta_data->>'full_name',new.raw_user_meta_data->>'name'),new.raw_user_meta_data->>'avatar_url',_phone)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO public.user_roles(user_id,role) VALUES (new.id,'student') ON CONFLICT DO NOTHING;
  RETURN new;
END $$;

-- ============================================================
-- 2) New admin section: invites (أكواد الدعوة)
-- ============================================================
DO $$ DECLARE _bad text; BEGIN
  SELECT string_agg(DISTINCT permission, ', ') INTO _bad FROM public.admin_permissions
   WHERE permission NOT IN ('general_admin','users','roles','pricing','news','settings','subscriptions','subjects','centers','messages','groups','students','reports','invites');
  IF _bad IS NOT NULL THEN
    RAISE EXCEPTION 'Unknown admin permission already in use: %. Send this list to Instinct before running this file.', _bad;
  END IF;
END $$;

ALTER TABLE public.admin_permissions DROP CONSTRAINT IF EXISTS admin_permissions_permission_check;
ALTER TABLE public.admin_permissions ADD CONSTRAINT admin_permissions_permission_check
  CHECK (permission IN ('general_admin','users','roles','pricing','news','settings','subscriptions','subjects','centers','messages','groups','students','reports','invites'));

-- The whitelist now lives only in the constraint above, so a new section never needs these functions rewritten.
CREATE OR REPLACE FUNCTION public.has_admin_permission(_permission text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT _permission IS NOT NULL AND auth.uid() IS NOT NULL AND NOT public.is_account_blocked()
   AND (public.is_platform_owner() OR (public.has_role(auth.uid(),'admin')
     AND EXISTS(SELECT 1 FROM public.admin_permissions WHERE user_id=auth.uid() AND permission IN (_permission,'general_admin'))))
$$;

CREATE OR REPLACE FUNCTION public.set_admin_permission(_user_id uuid, _permission text, _grant boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR public.is_account_blocked() OR NOT public.is_platform_owner() THEN RAISE EXCEPTION 'Forbidden'; END IF;
 PERFORM 1 FROM public.profiles WHERE id=_user_id FOR UPDATE;
 IF NOT FOUND OR NOT public.has_role(_user_id,'admin') OR EXISTS(SELECT 1 FROM public.platform_owners WHERE user_id=_user_id) THEN RAISE EXCEPTION 'Only non-owner administrators may be assigned permissions'; END IF;
 IF _permission IS NULL OR _grant IS NULL THEN RAISE EXCEPTION 'Invalid permission'; END IF;
 IF _grant THEN INSERT INTO public.admin_permissions(user_id,permission,granted_by) VALUES(_user_id,_permission,auth.uid()) ON CONFLICT(user_id,permission) DO UPDATE SET granted_by=EXCLUDED.granted_by,updated_at=now();
 ELSE DELETE FROM public.admin_permissions WHERE user_id=_user_id AND permission=_permission; END IF;
END $$;

REVOKE ALL ON FUNCTION public.has_admin_permission(text), public.set_admin_permission(uuid,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_admin_permission(text), public.set_admin_permission(uuid,text,boolean) TO authenticated;

-- Center plans are real plan ids, so a teacher code may carry one.
ALTER TABLE public.teacher_access_periods DROP CONSTRAINT IF EXISTS teacher_access_periods_plan_id_check;
ALTER TABLE public.teacher_access_periods ADD CONSTRAINT teacher_access_periods_plan_id_check
  CHECK (plan_id IN ('starter','pro','elite','center_small','center','center_large'));

-- ============================================================
-- 3) Invite codes
-- ============================================================
CREATE TABLE IF NOT EXISTS public.invite_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  role public.app_role NOT NULL,
  issued_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE,
  group_id uuid,
  student_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  label text,
  plan_id text,
  plan_days integer,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '30 days',
  used_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT invite_codes_shape CHECK (
    (role = 'teacher' AND course_id IS NULL AND group_id IS NULL AND student_id IS NULL AND plan_id IS NOT NULL AND plan_days IS NOT NULL)
    OR (role = 'student' AND course_id IS NOT NULL AND student_id IS NULL AND plan_id IS NULL AND plan_days IS NULL)
    OR (role = 'parent' AND course_id IS NULL AND group_id IS NULL AND student_id IS NOT NULL AND plan_id IS NULL AND plan_days IS NULL)
  ),
  CONSTRAINT invite_codes_group_same_course_fk FOREIGN KEY (course_id, group_id)
    REFERENCES public.course_groups(course_id, id) ON DELETE SET NULL (group_id)
);
CREATE INDEX IF NOT EXISTS invite_codes_issuer_idx ON public.invite_codes(issued_by);
CREATE INDEX IF NOT EXISTS invite_codes_course_idx ON public.invite_codes(course_id);
CREATE INDEX IF NOT EXISTS invite_codes_student_idx ON public.invite_codes(student_id);

ALTER TABLE public.invite_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invite_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.invite_codes TO service_role;

-- 10 characters from 32 symbols: no 0/O and no 1/I, so it survives being read out on the phone.
-- Two hex digits are 0..255 and 256 is divisible by 32, so the modulo below is unbiased.
CREATE OR REPLACE FUNCTION public.invite_code_new() RETURNS text
LANGUAGE plpgsql SET search_path=public AS $$
DECLARE
  _alphabet text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  _hex text := replace(gen_random_uuid()::text,'-','');
  _out text := '';
  _i int;
BEGIN
  FOR _i IN 1..10 LOOP
    _out := _out || substr(_alphabet, (('x' || substr(_hex, (_i-1)*2+1, 2))::bit(8)::int % 32) + 1, 1);
  END LOOP;
  RETURN _out;
END $$;

CREATE OR REPLACE FUNCTION public.invite_code_fresh() RETURNS text
LANGUAGE plpgsql SET search_path=public AS $$
DECLARE _c text; _i int;
BEGIN
  FOR _i IN 1..40 LOOP
    _c := public.invite_code_new();
    IF NOT EXISTS (SELECT 1 FROM public.invite_codes WHERE code = _c) THEN RETURN _c; END IF;
  END LOOP;
  RAISE EXCEPTION 'could not generate a unique code';
END $$;

-- ============================================================
-- 4) Issuing codes
-- ============================================================
CREATE OR REPLACE FUNCTION public.issue_teacher_codes(_plan_id text, _days integer, _count integer, _note text DEFAULT NULL)
RETURNS SETOF text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _c text; _i int;
BEGIN
  IF auth.uid() IS NULL OR public.is_account_blocked() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT (public.is_platform_owner() OR public.has_admin_permission('invites')) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _plan_id IS NULL OR _plan_id NOT IN ('starter','pro','elite','center_small','center','center_large') THEN RAISE EXCEPTION 'Invalid plan'; END IF;
  IF _days IS NULL OR _days < 1 OR _days > 3650 THEN RAISE EXCEPTION 'Invalid days'; END IF;
  IF _count IS NULL OR _count < 1 OR _count > 50 THEN RAISE EXCEPTION 'Invalid count'; END IF;
  FOR _i IN 1.._count LOOP
    _c := public.invite_code_fresh();
    INSERT INTO public.invite_codes(code, role, issued_by, plan_id, plan_days, label)
    VALUES (_c, 'teacher', auth.uid(), _plan_id, _days, nullif(btrim(coalesce(_note,'')),''));
    RETURN NEXT _c;
  END LOOP;
  RETURN;
END $$;

CREATE OR REPLACE FUNCTION public.issue_group_codes(_course_id uuid, _group_id uuid, _count integer, _label text DEFAULT NULL)
RETURNS SETOF text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _c text; _i int;
BEGIN
  IF auth.uid() IS NULL OR public.is_account_blocked() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT public.is_course_teacher(_course_id) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _group_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.course_groups WHERE id=_group_id AND course_id=_course_id) THEN
    RAISE EXCEPTION 'group does not belong to this course';
  END IF;
  IF _count IS NULL OR _count < 1 OR _count > 100 THEN RAISE EXCEPTION 'Invalid count'; END IF;
  FOR _i IN 1.._count LOOP
    _c := public.invite_code_fresh();
    INSERT INTO public.invite_codes(code, role, issued_by, course_id, group_id, label)
    VALUES (_c, 'student', auth.uid(), _course_id, _group_id, nullif(btrim(coalesce(_label,'')),''));
    RETURN NEXT _c;
  END LOOP;
  RETURN;
END $$;

-- Two parent codes per student. Each approved password reset for one of this student's linked
-- parents unlocks one more, so a parent who loses the password can always get back in.
CREATE OR REPLACE FUNCTION public.issue_parent_code() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _c text; _used int; _extra int;
BEGIN
  IF auth.uid() IS NULL OR public.is_account_blocked() OR NOT public.has_role(auth.uid(),'student') THEN RAISE EXCEPTION 'students only'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.enrollments e JOIN public.courses c ON c.id=e.course_id
    WHERE e.student_id=auth.uid() AND c.status <> 'archived') THEN RAISE EXCEPTION 'active enrollment required'; END IF;
  SELECT count(*) INTO _used FROM public.invite_codes WHERE role='parent' AND student_id=auth.uid() AND revoked_at IS NULL;
  SELECT count(*) INTO _extra FROM public.reset_requests r
    JOIN public.parent_links pl ON pl.student_id=auth.uid() AND pl.status='approved'
    JOIN public.profiles p ON p.id=pl.parent_id AND p.phone=r.phone
   WHERE r.status='approved';
  IF _used >= 2 + _extra THEN RAISE EXCEPTION 'parent code limit reached'; END IF;
  _c := public.invite_code_fresh();
  INSERT INTO public.invite_codes(code, role, issued_by, student_id) VALUES (_c,'parent',auth.uid(),auth.uid());
  RETURN _c;
END $$;

-- ============================================================
-- 5) Redeeming a code: the only way an account gets a role
-- ============================================================
CREATE OR REPLACE FUNCTION public.redeem_invite_code(_code text, _new_user uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  _c public.invite_codes%rowtype;
  _uid uuid;
  _roles public.app_role[];
  _registered boolean;
  _course_title text;
  _group_name text;
BEGIN
  _uid := coalesce(auth.uid(), _new_user);
  IF _uid IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF auth.uid() IS NOT NULL AND _new_user IS NOT NULL AND _new_user <> auth.uid() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF auth.uid() IS NOT NULL AND public.is_account_blocked() THEN RAISE EXCEPTION 'account blocked'; END IF;

  SELECT * INTO _c FROM public.invite_codes
   WHERE code = upper(regexp_replace(coalesce(_code,''), '[^A-Za-z0-9]', '', 'g'))
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invalid code'; END IF;
  IF _c.used_at IS NOT NULL THEN RAISE EXCEPTION 'code already used'; END IF;
  IF _c.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'code revoked'; END IF;
  IF _c.expires_at <= now() THEN RAISE EXCEPTION 'code expired'; END IF;

  SELECT coalesce(array_agg(role),'{}'::public.app_role[]) INTO _roles FROM public.user_roles WHERE user_id=_uid;
  _registered := EXISTS (SELECT 1 FROM public.role_choices WHERE user_id=_uid);

  IF _c.role = 'teacher' THEN
    IF _registered THEN RAISE EXCEPTION 'teacher code is for first registration only'; END IF;
    DELETE FROM public.user_roles WHERE user_id=_uid AND role <> 'admin';
    INSERT INTO public.user_roles(user_id,role) VALUES (_uid,'teacher') ON CONFLICT DO NOTHING;
    INSERT INTO public.teacher_access_periods(teacher_id, plan_id, kind, starts_at, ends_at, granted_by, reason)
    VALUES (_uid, _c.plan_id, 'complimentary', now(), now() + make_interval(days => _c.plan_days), _c.issued_by, 'كود دعوة معلم');
  ELSIF _c.role = 'student' THEN
    IF _registered AND NOT ('student' = ANY(_roles)) THEN RAISE EXCEPTION 'this code is for students only'; END IF;
    IF NOT ('student' = ANY(_roles)) THEN
      DELETE FROM public.user_roles WHERE user_id=_uid AND role <> 'admin';
      INSERT INTO public.user_roles(user_id,role) VALUES (_uid,'student') ON CONFLICT DO NOTHING;
    END IF;
    INSERT INTO public.enrollments(course_id, student_id, group_id)
    VALUES (_c.course_id, _uid, _c.group_id)
    ON CONFLICT (course_id, student_id) DO UPDATE SET group_id = coalesce(excluded.group_id, public.enrollments.group_id);
  ELSE
    IF _registered AND NOT ('parent' = ANY(_roles)) THEN RAISE EXCEPTION 'this code is for parents only'; END IF;
    IF NOT ('parent' = ANY(_roles)) THEN
      INSERT INTO public.user_roles(user_id,role) VALUES (_uid,'parent') ON CONFLICT DO NOTHING;
    END IF;
    INSERT INTO public.parent_links(parent_id, student_id, status) VALUES (_uid, _c.student_id, 'approved')
    ON CONFLICT (parent_id, student_id) DO UPDATE SET status='approved';
  END IF;

  INSERT INTO public.role_choices(user_id) VALUES (_uid) ON CONFLICT DO NOTHING;
  UPDATE public.invite_codes SET used_by=_uid, used_at=now() WHERE id=_c.id;

  SELECT title INTO _course_title FROM public.courses WHERE id=_c.course_id;
  SELECT name INTO _group_name FROM public.course_groups WHERE id=_c.group_id;
  RETURN jsonb_build_object('role',_c.role,'course_id',_c.course_id,'course_title',_course_title,
                            'group_id',_c.group_id,'group_name',_group_name,'student_id',_c.student_id);
END $$;

REVOKE ALL ON FUNCTION public.redeem_invite_code(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_invite_code(text, uuid) TO authenticated, service_role;

-- ============================================================
-- 6) Revoking and listing
-- ============================================================
CREATE OR REPLACE FUNCTION public.revoke_invite_code(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _c public.invite_codes%rowtype;
BEGIN
  IF auth.uid() IS NULL OR public.is_account_blocked() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT * INTO _c FROM public.invite_codes WHERE id=_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'not found'; END IF;
  IF _c.used_at IS NOT NULL THEN RAISE EXCEPTION 'code already used'; END IF;
  IF NOT (public.is_platform_owner() OR public.has_admin_permission('invites')
          OR public.is_course_teacher(_c.course_id)
          OR (_c.role='parent' AND _c.student_id=auth.uid())) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  UPDATE public.invite_codes SET revoked_at=now() WHERE id=_id;
END $$;

CREATE OR REPLACE FUNCTION public.admin_invite_codes() RETURNS TABLE(
  id uuid, code text, plan_id text, plan_days integer, label text, created_at timestamptz, expires_at timestamptz,
  used_at timestamptz, used_by_name text, used_by_phone text, revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT (public.is_platform_owner() OR public.has_admin_permission('invites')) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
    SELECT c.id, c.code, c.plan_id, c.plan_days, c.label, c.created_at, c.expires_at,
           c.used_at, p.full_name, p.phone, c.revoked_at
      FROM public.invite_codes c LEFT JOIN public.profiles p ON p.id=c.used_by
     WHERE c.role='teacher'
     ORDER BY c.created_at DESC LIMIT 300;
END $$;

CREATE OR REPLACE FUNCTION public.course_invite_codes(_course_id uuid) RETURNS TABLE(
  id uuid, code text, group_name text, label text, created_at timestamptz, expires_at timestamptz,
  used_at timestamptz, used_by_name text, used_by_phone text, revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.is_course_teacher(_course_id) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
    SELECT c.id, c.code, g.name, c.label, c.created_at, c.expires_at,
           c.used_at, p.full_name, p.phone, c.revoked_at
      FROM public.invite_codes c
      LEFT JOIN public.profiles p ON p.id=c.used_by
      LEFT JOIN public.course_groups g ON g.id=c.group_id
     WHERE c.role='student' AND c.course_id=_course_id
     ORDER BY c.created_at DESC LIMIT 500;
END $$;

CREATE OR REPLACE FUNCTION public.my_parent_codes() RETURNS TABLE(
  id uuid, code text, created_at timestamptz, expires_at timestamptz,
  used_at timestamptz, used_by_name text, revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  RETURN QUERY
    SELECT c.id, c.code, c.created_at, c.expires_at, c.used_at, p.full_name, c.revoked_at
      FROM public.invite_codes c LEFT JOIN public.profiles p ON p.id=c.used_by
     WHERE c.role='parent' AND c.student_id=auth.uid()
     ORDER BY c.created_at DESC LIMIT 20;
END $$;

REVOKE ALL ON FUNCTION public.revoke_invite_code(uuid), public.admin_invite_codes(),
  public.course_invite_codes(uuid), public.my_parent_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revoke_invite_code(uuid), public.admin_invite_codes(),
  public.course_invite_codes(uuid), public.my_parent_codes() TO authenticated;

-- ============================================================
-- 7) Password reset requests (filed from the login screen, answered by an admin)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.reset_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS reset_requests_one_pending ON public.reset_requests(phone) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS reset_requests_status_idx ON public.reset_requests(status, created_at DESC);
ALTER TABLE public.reset_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reset_requests FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.reset_requests TO service_role;

-- Anyone may file one, signed in or not. An unknown number is accepted on purpose:
-- the requester always sees the same answer, and the admin sees which numbers are not registered.
CREATE OR REPLACE FUNCTION public.file_reset_request(_phone text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _p text;
BEGIN
  _p := nullif(regexp_replace(coalesce(_phone,''), '[^0-9]', '', 'g'), '');
  IF _p IS NULL OR length(_p) < 8 OR length(_p) > 15 THEN RAISE EXCEPTION 'invalid phone'; END IF;
  INSERT INTO public.reset_requests(phone) VALUES (_p)
  ON CONFLICT (phone) WHERE status='pending' DO UPDATE SET created_at=now();
END $$;

CREATE OR REPLACE FUNCTION public.admin_reset_requests() RETURNS TABLE(
  id uuid, phone text, status text, note text, created_at timestamptz, reviewed_at timestamptz,
  person_name text, person_id uuid, has_account boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT (public.is_platform_owner() OR public.has_admin_permission('invites')) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
    SELECT r.id, r.phone, r.status, r.note, r.created_at, r.reviewed_at,
           p.full_name, p.id, (p.id IS NOT NULL)
      FROM public.reset_requests r LEFT JOIN public.profiles p ON p.phone = r.phone
     ORDER BY (r.status='pending') DESC, r.created_at DESC LIMIT 200;
END $$;

CREATE OR REPLACE FUNCTION public.review_reset_request(_id uuid, _approve boolean, _note text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT (public.is_platform_owner() OR public.has_admin_permission('invites')) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _approve IS NULL THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  UPDATE public.reset_requests
     SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         reviewed_at = now(), reviewed_by = auth.uid(),
         note = coalesce(nullif(btrim(coalesce(_note,'')),''), note)
   WHERE id = _id AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'pending request required'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.my_admin_invites_pending() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT CASE WHEN public.is_platform_owner() OR public.has_admin_permission('invites')
   THEN (SELECT count(*)::int FROM public.reset_requests WHERE status='pending') ELSE 0 END
$$;

REVOKE ALL ON FUNCTION public.file_reset_request(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.file_reset_request(text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_reset_requests(), public.review_reset_request(uuid,boolean,text),
  public.my_admin_invites_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_requests(), public.review_reset_request(uuid,boolean,text),
  public.my_admin_invites_pending() TO authenticated;

-- Registration throttle, used only by the server function with the service role.
CREATE TABLE IF NOT EXISTS public.register_attempts (
  phone text PRIMARY KEY,
  failures integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.register_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.register_attempts FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.register_attempts TO service_role;

-- ============================================================
-- 8) Check line (read only, return the result as CSV). Expected: 1, 10, 0, 1, 2, 1
-- ============================================================
SELECT
 (SELECT count(*) FROM pg_class WHERE relname='invite_codes' AND relnamespace='public'::regnamespace) AS invite_codes_ok,
 (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
    AND p.proname IN ('invite_code_new','invite_code_fresh','issue_teacher_codes','issue_group_codes',
                      'issue_parent_code','redeem_invite_code','revoke_invite_code','admin_invite_codes',
                      'course_invite_codes','my_parent_codes')) AS invite_functions,
 (SELECT count(*) FROM public.invite_codes) AS existing_codes,
 (SELECT CASE WHEN pg_get_constraintdef(oid) LIKE '%invites%' THEN 1 ELSE 0 END
    FROM pg_constraint WHERE conname='admin_permissions_permission_check') AS invites_permission_ok,
 (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='profiles'
    AND column_name IN ('phone','must_change_password')) AS profiles_columns,
 (SELECT count(*) FROM pg_class WHERE relname='reset_requests' AND relnamespace='public'::regnamespace) AS reset_requests_ok;
