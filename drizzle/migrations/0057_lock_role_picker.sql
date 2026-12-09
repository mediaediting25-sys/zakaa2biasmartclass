-- 0056_lock_role_picker.sql
-- Run this ONLY after the publish that ships the invite-code screens.
-- Until then choose_my_role must keep working, or a signup that lands in between gets stuck with no role.
-- After this file, an account can get a role only through redeem_invite_code.

CREATE OR REPLACE FUNCTION public.choose_my_role(_role public.app_role) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  RAISE EXCEPTION 'registration requires an invite code';
END $$;

REVOKE ALL ON FUNCTION public.choose_my_role(public.app_role) FROM PUBLIC, anon, authenticated;

-- Expected: choose_my_role_locked = 1, old_signups_without_choice = 0
SELECT
 (SELECT CASE WHEN pg_get_functiondef(p.oid) LIKE '%invite code%' THEN 1 ELSE 0 END
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.proname='choose_my_role') AS choose_my_role_locked,
 (SELECT count(*) FROM auth.users u
   WHERE u.created_at > now() - interval '2 days'
     AND NOT EXISTS (SELECT 1 FROM public.role_choices r WHERE r.user_id=u.id)) AS old_signups_without_choice;
