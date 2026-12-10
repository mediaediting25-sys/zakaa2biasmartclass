-- 0064_three_security_fixes.sql
-- ثلاث إصلاحات صغيرة من فحص Lovable (14 بندًا). لا شيء آخر يتغير.
-- آمن للتنفيذ أكثر من مرة: كل سياسة ودالة تُحذف/تُستبدل بنفس الاسم قبل الإنشاء.
-- احفظ الملف في المستودع باسم: drizzle/migrations/0064_three_security_fixes.sql

-- ============================================================
-- 1) teacher_centers: إخفاء مراكز المعلم فقط عندما يلغي ظهوره صراحةً
--    الوضع الحالي: أي زائر (حتى بدون تسجيل دخول) يقرأ كل صفوف الجدول.
--    بعد التعديل: صف المركز يبقى ظاهرًا للجميع، ويُخفى فقط إذا كان للمعلم
--    صف في teacher_listings وقيمته is_listed = false.
--    معلم عنده مراكز وليس له صف في teacher_listings: مراكزه تبقى ظاهرة.
--    السياسة RESTRICTIVE تُضاف فوق السياسات القائمة وتضيّقها فقط،
--    ولا تمس الإضافة والتعديل والحذف: لوحة المعلم (TeacherDirectoryPanel) تبقى كما هي.
--    السبب في الدالة المساعدة: الزائر لا يستطيع قراءة صفوف teacher_listings غير المعلنة
--    بسبب RLS، فبدون دالة SECURITY DEFINER لا يمكن التمييز بين «غير معلن» و«لا يوجد صف».
-- ============================================================
CREATE OR REPLACE FUNCTION public.teacher_center_visible(_teacher_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.teacher_listings t
    WHERE t.teacher_id = _teacher_id AND t.is_listed = false
  )
$$;
REVOKE ALL ON FUNCTION public.teacher_center_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teacher_center_visible(uuid) TO anon, authenticated;

DROP POLICY IF EXISTS "teacher_centers listed only" ON public.teacher_centers;
DROP POLICY IF EXISTS "teacher_centers listed or own or admin" ON public.teacher_centers;
DROP POLICY IF EXISTS "teacher_centers visible unless unlisted" ON public.teacher_centers;
CREATE POLICY "teacher_centers visible unless unlisted" ON public.teacher_centers
  AS RESTRICTIVE FOR SELECT TO anon
  USING (public.teacher_center_visible(teacher_centers.teacher_id));

DROP POLICY IF EXISTS "teacher_centers own or admin or visible" ON public.teacher_centers;
CREATE POLICY "teacher_centers own or admin or visible" ON public.teacher_centers
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    teacher_id = auth.uid()
    OR public.has_role(auth.uid(), 'admin')
    OR public.teacher_center_visible(teacher_centers.teacher_id)
  );

-- ============================================================
-- 2) review_ai_topup: مشرف الفواتير لا يوافق على طلب رصيد لنفسه
--    نفس تعريف 0054 بالحرف + سطر واحد بعد قراءة الطلب.
--    أي محاولة موافقة على طلب مقدَّم من نفس الحساب تفشل بالرسالة self_approval.
--    الحالة الوحيدة المتأثرة: حساب يجمع دور معلم + مشرف بصلاحية الاشتراكات.
-- ============================================================
CREATE OR REPLACE FUNCTION public.review_ai_topup(_request_id uuid, _approve boolean, _review_note text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE req public.ai_topup_requests; gid uuid;
BEGIN
  IF NOT public.has_admin_permission('subscriptions') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _approve IS NULL THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  SELECT * INTO req FROM public.ai_topup_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR req.status <> 'pending' THEN RAISE EXCEPTION 'Pending request required'; END IF;
  IF req.teacher_id = auth.uid() THEN RAISE EXCEPTION 'self_approval'; END IF;
  IF _approve THEN
    INSERT INTO public.ai_credit_grants(teacher_id, units, source, note, granted_by)
    VALUES (req.teacher_id, req.units, 'topup', left(coalesce(_review_note, ''), 1000), auth.uid())
    RETURNING id INTO gid;
  END IF;
  UPDATE public.ai_topup_requests
     SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         reviewed_at = now(), reviewed_by = auth.uid(), credit_grant_id = gid,
         review_note = left(coalesce(_review_note, ''), 1000)
   WHERE id = _request_id;
END $$;

-- ============================================================
-- 3) retake_grants: لا منح محاولة إلا لطالب مسجل فعلًا في مقرر النشاط
--    الوضع الحالي: معلم المقرر يستطيع منح المحاولة لأي حساب، بما في ذلك نفسه.
--    بعد التعديل: الإدخال يُقبل فقط إذا كان student_id مسجلًا في مقرر النشاط.
--    RESTRICTIVE على INSERT فقط، فلا يتأثر حذف/تحديث/قراءة شيء.
--    مسار التطبيق (grantRetake) يستخدم service_role فلا يتأثر بهذا الشرط،
--    ولذلك يأتي إغلاقه في ملف الكود المنفصل.
-- ============================================================
DROP POLICY IF EXISTS "retake grants enrolled student only" ON public.retake_grants;
CREATE POLICY "retake grants enrolled student only" ON public.retake_grants
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    public.is_enrolled(
      (SELECT a.course_id FROM public.activities a WHERE a.id = retake_grants.activity_id),
      retake_grants.student_id
    )
  );

-- ============================================================
-- استعلامات التحقق — شغّلها بعد التنفيذ، وكل واحد يطبع نتيجة تقرأها مباشرة
-- ============================================================

-- (1) الاستعلام الحاسم: الفرق قبل/بعد في سطر واحد.
-- قبل التنفيذ: كل الصفوف كانت مقروءة للجميع، أي visible_to_public = total_rows دائمًا.
-- بعد التنفيذ: المتوقع أن يبقى visible_to_public = total_rows أيضًا، لأن كل المعلمين الحاليين غير ملغين الظهور.
-- لو ظهر visible_to_public أصغر، فالصفوف الناقصة تخص معلمًا ألغى الظهور (وهذا هو المطلوب).
SELECT
  count(*) AS total_rows,
  count(*) FILTER (WHERE public.teacher_center_visible(tc.teacher_id)) AS visible_to_public
FROM public.teacher_centers tc;

-- (1أ) تفصيل لكل معلم: هل له صف في الدليل؟ وهل ألغى الظهور؟
-- المتوقع: has_listing_row = false لا يخفي شيئًا (المراكز تبقى ظاهرة).
SELECT tc.teacher_id,
       count(*) AS center_rows,
       EXISTS (SELECT 1 FROM public.teacher_listings t WHERE t.teacher_id = tc.teacher_id) AS has_listing_row,
       COALESCE((SELECT t.is_listed FROM public.teacher_listings t WHERE t.teacher_id = tc.teacher_id), true) AS is_listed
FROM public.teacher_centers tc
GROUP BY tc.teacher_id
ORDER BY tc.teacher_id;

-- (1ب) سياسات teacher_centers بعد التنفيذ.
-- المتوقع: سياستان جديدتان، مع بقاء السياسات القديمة كما هي (الجديدة RESTRICTIVE تضيّق ولا تحذف).
SELECT policyname, permissive, roles::text AS roles, cmd
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'teacher_centers'
ORDER BY policyname;

-- (2أ) هل السطر الجديد داخل الدالة فعلًا؟ المتوقع: guard_present = true
SELECT proname, prosrc LIKE '%self_approval%' AS guard_present
FROM pg_proc
WHERE proname = 'review_ai_topup';

-- (2ب) هل توجد اليوم حسابات تجمع معلم + مشرف بصلاحية الاشتراكات؟ المتوقع: صفر
SELECT p.id, p.email
FROM public.user_roles ur
JOIN public.profiles p ON p.id = ur.user_id
WHERE ur.role = 'teacher'
  AND EXISTS (SELECT 1 FROM public.admin_permissions ap
              WHERE ap.user_id = ur.user_id AND ap.permission = 'subscriptions');

-- (2ج) هل سبق أن وافق أحد على طلبه بنفسه؟ المتوقع: صفر
SELECT count(*) AS self_reviewed_requests
FROM public.ai_topup_requests
WHERE reviewed_by IS NOT NULL AND reviewed_by = teacher_id;

-- (3أ) سياسات retake_grants بعد التنفيذ.
-- المتوقع: retake grants enrolled student only مع with_check يحتوي is_enrolled.
SELECT policyname, permissive, cmd, with_check
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'retake_grants'
ORDER BY policyname;

-- (3ب) هل توجد منح قائمة لطالب غير مسجل في مقرر النشاط؟ المتوقع: صفر
-- أي رقم أكبر يعني بيانات قديمة مخالفة للقاعدة الجديدة (تُترك كما هي، لا تُحذف).
SELECT count(*) AS grants_without_enrollment
FROM public.retake_grants rg
JOIN public.activities a ON a.id = rg.activity_id
WHERE NOT EXISTS (SELECT 1 FROM public.enrollments e
                  WHERE e.course_id = a.course_id AND e.student_id = rg.student_id);

-- ============================================================
-- تحقق يدوي سريع بعد التنفيذ (خارج SQL):
-- 1. افتح صفحة السناتر في نافذة خاصة بدون تسجيل دخول: يجب أن تظهر السناتر كما هي.
-- 2. ادخل بحساب المعلم وافتح لوحة السناتر: يجب أن يرى مراكزه ويضيف ويحذف كالمعتاد.
-- 3. ادخل بحساب الطالب وحل نشاطًا، ثم أعده من لوحة المعلم: يجب أن يُقبل المنح.
-- ============================================================
