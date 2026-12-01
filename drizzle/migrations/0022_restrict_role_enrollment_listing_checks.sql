CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (
      _user_id = auth.uid()
      OR coalesce(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')
      OR EXISTS (SELECT 1 FROM public.platform_owners o WHERE o.user_id = auth.uid())
      OR (
        EXISTS (SELECT 1 FROM public.user_roles a WHERE a.user_id = auth.uid() AND a.role = 'admin')
        AND NOT EXISTS (SELECT 1 FROM public.blocked_accounts b WHERE b.user_id = auth.uid())
      )
    )
    AND NOT EXISTS (SELECT 1 FROM public.blocked_accounts WHERE user_id = _user_id)
    AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$function$;

CREATE OR REPLACE FUNCTION public.is_enrolled(_course_id uuid, _user_id uuid DEFAULT auth.uid())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (
      _user_id = auth.uid()
      OR coalesce(current_setting('role', true), 'none') NOT IN ('anon', 'authenticated')
    )
    AND EXISTS (SELECT 1 FROM public.enrollments WHERE course_id = _course_id AND student_id = _user_id)
$function$;

CREATE OR REPLACE FUNCTION public.listing_is_visible(_teacher_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.teacher_listings l WHERE l.teacher_id = _teacher_id AND l.is_listed)
     AND NOT EXISTS (SELECT 1 FROM public.blocked_accounts WHERE user_id = _teacher_id)
     AND NOT EXISTS (SELECT 1 FROM public.departed_accounts WHERE user_id = _teacher_id AND committed);
$function$;