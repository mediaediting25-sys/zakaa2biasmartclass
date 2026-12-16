-- 0066_parent_codes.sql
-- كود ولي الأمر بقى بيتولد مع كود الطالب من عند المعلم، ومربوط بالمقرر والمجموعة.
-- الطالب مابقاش يقدر يعمل كود ولي أمر بنفسه (issue_parent_code اتشالت)، والأكواد القديمة بتفضل شغالة زي ما هي.
-- يتشغل في Lovable → Settings → Database → SQL editor، وبعدين يتحفظ في drizzle/migrations/0066_parent_codes.sql.
-- آمن لو اتشغل أكتر من مرة.

-- ============================================================
-- 1) ربط كود ولي الأمر بكود الطالب اللي اتولد معاه
-- ============================================================
ALTER TABLE public.invite_codes ADD COLUMN IF NOT EXISTS paired_code_id uuid REFERENCES public.invite_codes(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS invite_codes_paired_idx ON public.invite_codes(paired_code_id) WHERE paired_code_id IS NOT NULL;

-- كود ولي الأمر بقى مسموح إنه يستنى الطالب (student_id فاضي) ويشيل المقرر والمجموعة.
-- قيود المعلم والطالب زي ما هي بالحرف.
ALTER TABLE public.invite_codes DROP CONSTRAINT IF EXISTS invite_codes_shape;
ALTER TABLE public.invite_codes ADD CONSTRAINT invite_codes_shape CHECK (
  (role = 'teacher' AND course_id IS NULL AND group_id IS NULL AND student_id IS NULL AND paired_code_id IS NULL AND plan_id IS NOT NULL AND plan_days IS NOT NULL)
  OR (role = 'student' AND course_id IS NOT NULL AND student_id IS NULL AND plan_id IS NULL AND plan_days IS NULL)
  OR (role = 'parent' AND plan_id IS NULL AND plan_days IS NULL)
);

-- ============================================================
-- 2) توليد أكواد الطلاب: كل كود طالب بيتولد معاه كود ولي أمر
-- ============================================================
CREATE OR REPLACE FUNCTION public.issue_group_codes(_course_id uuid, _group_id uuid, _count integer, _label text DEFAULT NULL)
RETURNS SETOF text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _c text; _p text; _i int; _code_id uuid; _clean text;
BEGIN
  IF auth.uid() IS NULL OR public.is_account_blocked() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT public.is_course_teacher(_course_id) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _group_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.course_groups WHERE id=_group_id AND course_id=_course_id) THEN
    RAISE EXCEPTION 'group does not belong to this course';
  END IF;
  IF _count IS NULL OR _count < 1 OR _count > 100 THEN RAISE EXCEPTION 'Invalid count'; END IF;
  _clean := nullif(btrim(coalesce(_label,'')),'');
  FOR _i IN 1.._count LOOP
    _c := public.invite_code_fresh();
    INSERT INTO public.invite_codes(code, role, issued_by, course_id, group_id, label)
    VALUES (_c, 'student', auth.uid(), _course_id, _group_id, _clean)
    RETURNING id INTO _code_id;
    -- كود ولي الأمر: نفس المقرر والمجموعة، وبيتقفل على الطالب أول ما يدخل بكوده.
    _p := public.invite_code_fresh();
    INSERT INTO public.invite_codes(code, role, issued_by, course_id, group_id, label, paired_code_id)
    VALUES (_p, 'parent', auth.uid(), _course_id, _group_id, _clean, _code_id);
    RETURN NEXT _c;
  END LOOP;
  RETURN;
END $$;

-- ============================================================
-- 3) استخدام الكود: كود الطالب بيربط كود ولي الأمر بيه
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
    -- كود ولي الأمر اللي اتولد مع الكود ده بقى مربوط بالطالب الجديد.
    UPDATE public.invite_codes p SET student_id = _uid
     WHERE p.paired_code_id = _c.id AND p.role = 'parent' AND p.student_id IS NULL;
  ELSE
    IF _c.student_id IS NULL THEN RAISE EXCEPTION 'parent code waits for the student'; END IF;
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
-- 4) إلغاء كود: لو كود طالب اتلغى قبل ما يستخدم، كود ولي الأمر اللي معاه يتلغى كمان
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
  IF _c.role = 'student' THEN
    UPDATE public.invite_codes SET revoked_at=now()
     WHERE paired_code_id = _c.id AND role = 'parent' AND used_at IS NULL AND revoked_at IS NULL;
  END IF;
END $$;

-- ============================================================
-- 5) شاشة المعلم: أكواد الطلاب وأكواد ولي الأمر مع بعض
-- ============================================================
DROP FUNCTION IF EXISTS public.course_invite_codes(uuid);
CREATE FUNCTION public.course_invite_codes(_course_id uuid) RETURNS TABLE(
  id uuid, code text, role text, group_name text, label text, created_at timestamptz, expires_at timestamptz,
  used_at timestamptz, used_by_name text, used_by_phone text, revoked_at timestamptz,
  paired_code_id uuid, student_id uuid, student_name text, used_by uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NOT public.is_course_teacher(_course_id) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN QUERY
    SELECT c.id, c.code, c.role::text, g.name, c.label, c.created_at, c.expires_at,
           c.used_at, p.full_name, p.phone, c.revoked_at,
           c.paired_code_id, c.student_id, s.full_name, c.used_by
      FROM public.invite_codes c
      LEFT JOIN public.profiles p ON p.id=c.used_by
      LEFT JOIN public.profiles s ON s.id=c.student_id
      LEFT JOIN public.course_groups g ON g.id=c.group_id
     WHERE c.role IN ('student','parent') AND c.course_id=_course_id
     ORDER BY c.created_at DESC LIMIT 500;
END $$;

-- ============================================================
-- 6) زرار «كود ولي أمر إضافي» عند المعلم
-- ============================================================
CREATE OR REPLACE FUNCTION public.issue_course_parent_code(_course_id uuid, _student_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE _c text; _group uuid; _open int;
BEGIN
  IF auth.uid() IS NULL OR public.is_account_blocked() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF NOT public.is_course_teacher(_course_id) THEN RAISE EXCEPTION 'Forbidden'; END IF;
  SELECT e.group_id INTO _group FROM public.enrollments e WHERE e.course_id=_course_id AND e.student_id=_student_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'student not in this course'; END IF;
  SELECT count(*) INTO _open FROM public.invite_codes
   WHERE role='parent' AND course_id=_course_id AND student_id=_student_id
     AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now();
  IF _open >= 2 THEN RAISE EXCEPTION 'enough unused parent codes'; END IF;
  _c := public.invite_code_fresh();
  INSERT INTO public.invite_codes(code, role, issued_by, course_id, group_id, student_id)
  VALUES (_c, 'parent', auth.uid(), _course_id, _group, _student_id);
  RETURN _c;
END $$;

-- ============================================================
-- 7) الطالب مابقاش يطلع كود ولي أمر بنفسه
-- ============================================================
DROP FUNCTION IF EXISTS public.issue_parent_code();

-- ============================================================
-- 8) الصلاحيات
-- ============================================================
REVOKE ALL ON FUNCTION public.issue_group_codes(uuid,uuid,integer,text), public.revoke_invite_code(uuid),
  public.course_invite_codes(uuid), public.issue_course_parent_code(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_group_codes(uuid,uuid,integer,text), public.revoke_invite_code(uuid),
  public.course_invite_codes(uuid), public.issue_course_parent_code(uuid,uuid) TO authenticated;

-- ============================================================
-- 9) تأكيد سريع (لازم يرجع كل القيم true و issue_parent_code = 0)
-- ============================================================
SELECT (SELECT count(*) FROM information_schema.columns
         WHERE table_schema='public' AND table_name='invite_codes' AND column_name='paired_code_id') = 1 AS paired_column_ok,
       (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace
          AND proname IN ('issue_group_codes','redeem_invite_code','course_invite_codes','issue_course_parent_code','revoke_invite_code')) = 5 AS functions_ok,
       (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='issue_parent_code') AS issue_parent_code,
       (SELECT count(*) FROM public.invite_codes WHERE role='parent' AND student_id IS NULL) AS waiting_parent_codes;
