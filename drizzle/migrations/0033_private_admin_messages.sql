-- 0033: private one-way admin message to one specific user (backlog #11 extension)
-- Readers: the recipient, any admin with the messages permission, and the owner. Only message admins send.

ALTER TABLE public.admin_messages ADD COLUMN IF NOT EXISTS recipient_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE;
ALTER TABLE public.admin_messages ADD COLUMN IF NOT EXISTS recipient_label text CHECK (recipient_label IS NULL OR char_length(recipient_label) <= 200);

-- Replace the old audience check (whatever it is named) with one that also allows 'user'.
DO $$
DECLARE c record;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint
   WHERE conrelid='public.admin_messages'::regclass AND contype='c'
     AND pg_get_constraintdef(oid) LIKE '%audience%' AND conname <> 'admin_messages_image_in_own_folder'
 LOOP
   EXECUTE format('ALTER TABLE public.admin_messages DROP CONSTRAINT %I', c.conname);
 END LOOP;
END $$;
ALTER TABLE public.admin_messages ADD CONSTRAINT admin_messages_audience_check CHECK (audience IN ('teachers','students','parents','all','user'));
ALTER TABLE public.admin_messages ADD CONSTRAINT admin_messages_recipient_rule CHECK ((audience = 'user' AND recipient_id IS NOT NULL) OR (audience <> 'user' AND recipient_id IS NULL));

-- Reading: message admins read everything; others read active role/all messages, plus active private messages addressed to them.
DROP POLICY IF EXISTS "Audience reads active messages" ON public.admin_messages;
CREATE POLICY "Audience reads active messages" ON public.admin_messages FOR SELECT TO authenticated USING (
 NOT public.is_account_blocked() AND (
   public.has_admin_permission('messages')
   OR (active AND (audience = 'all'
     OR (audience = 'teachers' AND public.has_role(auth.uid(),'teacher'))
     OR (audience = 'students' AND public.has_role(auth.uid(),'student'))
     OR (audience = 'parents' AND public.has_role(auth.uid(),'parent'))
     OR (audience = 'user' AND recipient_id = auth.uid())))
 )
);

-- Message images follow the same rule.
DROP POLICY IF EXISTS "message images audience read" ON storage.objects;
CREATE POLICY "message images audience read" ON storage.objects FOR SELECT TO authenticated USING (
 bucket_id='admin-message-images' AND (
   public.has_admin_permission('messages') OR EXISTS (
     SELECT 1 FROM public.admin_messages m
     WHERE m.image_path = name AND m.active AND (
       m.audience = 'all'
       OR (m.audience='teachers' AND public.has_role(auth.uid(),'teacher'))
       OR (m.audience='students' AND public.has_role(auth.uid(),'student'))
       OR (m.audience='parents' AND public.has_role(auth.uid(),'parent'))
       OR (m.audience='user' AND m.recipient_id = auth.uid())
     )
   )
 )
);

-- Find ONE recipient by exact email. Message admins only; no browsing or partial search.
CREATE OR REPLACE FUNCTION public.find_message_recipient(_email text)
RETURNS TABLE(id uuid, full_name text, email text, roles text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.has_admin_permission('messages') THEN RAISE EXCEPTION 'Forbidden'; END IF;
 RETURN QUERY
  SELECT p.id, p.full_name, p.email,
         COALESCE((SELECT array_agg(r.role::text ORDER BY r.role::text) FROM public.user_roles r WHERE r.user_id = p.id), ARRAY[]::text[])
  FROM public.profiles p
  WHERE lower(p.email) = lower(btrim(_email))
  LIMIT 1;
END $$;
REVOKE ALL ON FUNCTION public.find_message_recipient(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_message_recipient(text) TO authenticated;

-- Verification: expect rule_ok = 1, audience_ok = 1, fn_ok = 1, read_policy_has_user = 1, image_policy_has_user = 1
SELECT
 (SELECT count(*) FROM pg_constraint WHERE conname='admin_messages_recipient_rule' AND conrelid='public.admin_messages'::regclass) AS rule_ok,
 (SELECT count(*) FROM pg_constraint WHERE conname='admin_messages_audience_check' AND conrelid='public.admin_messages'::regclass AND pg_get_constraintdef(oid) LIKE '%user%') AS audience_ok,
 (SELECT count(*) FROM pg_proc WHERE proname='find_message_recipient' AND pronamespace='public'::regnamespace) AS fn_ok,
 (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='admin_messages' AND policyname='Audience reads active messages' AND qual LIKE '%recipient_id%') AS read_policy_has_user,
 (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects' AND policyname='message images audience read' AND qual LIKE '%recipient_id%') AS image_policy_has_user;
