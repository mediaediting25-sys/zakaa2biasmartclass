-- 0054: extra-credit (top-up) requests become real records an admin can approve.
-- The teacher still pays by manual transfer (InstaPay / Vodafone Cash / WhatsApp) and sends the proof on WhatsApp.
-- Approving a request inserts the units into ai_credit_grants, so the teacher's balance really rises.
-- Run this once in the Lovable SQL editor, and keep the file at drizzle/migrations/0054_ai_topup_requests.sql.

CREATE TABLE IF NOT EXISTS public.ai_topup_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  units integer NOT NULL CHECK (units BETWEEN 1 AND 400),
  amount_egp integer NOT NULL CHECK (amount_egp > 0),
  currency text NOT NULL DEFAULT 'EGP' CHECK (currency IN ('EGP')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  review_note text NOT NULL DEFAULT '' CHECK (length(review_note) <= 1000),
  credit_grant_id uuid REFERENCES public.ai_credit_grants(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id)
);
CREATE INDEX IF NOT EXISTS ai_topup_requests_teacher ON public.ai_topup_requests(teacher_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ai_topup_requests_pending ON public.ai_topup_requests(created_at DESC) WHERE status = 'pending';
-- One open request per teacher: asking again updates the same row instead of piling up duplicates.
CREATE UNIQUE INDEX IF NOT EXISTS ai_topup_requests_one_pending ON public.ai_topup_requests(teacher_id) WHERE status = 'pending';

ALTER TABLE public.ai_topup_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_topup_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_topup_requests TO authenticated;
GRANT ALL ON public.ai_topup_requests TO service_role;
DROP POLICY IF EXISTS "teacher reads own topup requests" ON public.ai_topup_requests;
CREATE POLICY "teacher reads own topup requests" ON public.ai_topup_requests FOR SELECT TO authenticated
  USING (NOT public.is_account_blocked() AND (teacher_id = auth.uid() OR public.has_admin_permission('subscriptions')));

-- The teacher asks for extra credit. Writes one pending row; 4 units cost 100 EGP, so 25 EGP a unit.
CREATE OR REPLACE FUNCTION public.request_ai_topup(_units integer, _note text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE new_id uuid;
BEGIN
  IF auth.uid() IS NULL OR public.is_account_blocked() OR NOT public.has_role(auth.uid(), 'teacher') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _units IS NULL OR _units < 1 OR _units > 400 THEN RAISE EXCEPTION 'Invalid units'; END IF;
  INSERT INTO public.ai_topup_requests(teacher_id, units, amount_egp, currency, note)
  VALUES (auth.uid(), _units, _units * 25, 'EGP', left(coalesce(_note, ''), 1000))
  ON CONFLICT (teacher_id) WHERE status = 'pending'
  DO UPDATE SET units = EXCLUDED.units, amount_egp = EXCLUDED.amount_egp, note = EXCLUDED.note, created_at = now()
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;

-- An admin with the subscriptions section approves or rejects one request.
-- Approving inserts the units into ai_credit_grants in the same transaction, so the balance rises at once.
CREATE OR REPLACE FUNCTION public.review_ai_topup(_request_id uuid, _approve boolean, _review_note text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE req public.ai_topup_requests; gid uuid;
BEGIN
  IF NOT public.has_admin_permission('subscriptions') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _approve IS NULL THEN RAISE EXCEPTION 'Invalid decision'; END IF;
  SELECT * INTO req FROM public.ai_topup_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR req.status <> 'pending' THEN RAISE EXCEPTION 'Pending request required'; END IF;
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

-- Manual grant from the admin panel: the teacher paid without pressing the top-up button.
-- Finds the account by email and inserts the same row an approved request would.
CREATE OR REPLACE FUNCTION public.grant_ai_credits_by_email(_email text, _units integer, _note text DEFAULT '')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tid uuid; new_id uuid;
BEGIN
  IF NOT public.has_admin_permission('subscriptions') THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF _email IS NULL OR length(btrim(_email)) < 3 THEN RAISE EXCEPTION 'Invalid email'; END IF;
  IF _units IS NULL OR _units < 1 OR _units > 10000 THEN RAISE EXCEPTION 'Invalid units'; END IF;
  SELECT id INTO tid FROM public.profiles WHERE lower(email) = lower(btrim(_email)) LIMIT 1;
  IF tid IS NULL THEN RAISE EXCEPTION 'No account with this email'; END IF;
  IF NOT public.has_role(tid, 'teacher') THEN RAISE EXCEPTION 'Teacher account required'; END IF;
  INSERT INTO public.ai_credit_grants(teacher_id, units, source, note, granted_by)
  VALUES (tid, _units, 'topup', left(coalesce(_note, ''), 1000), auth.uid())
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;

-- How many requests are waiting, for the counter on the admin panel. Anyone else gets zeros.
CREATE OR REPLACE FUNCTION public.my_admin_pending()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_admin_permission('subscriptions') THEN RETURN jsonb_build_object('renewals', 0, 'topups', 0); END IF;
  RETURN jsonb_build_object(
    'renewals', (SELECT count(*) FROM public.teacher_renewal_requests WHERE status = 'pending'),
    'topups', (SELECT count(*) FROM public.ai_topup_requests WHERE status = 'pending'));
END $$;

REVOKE ALL ON FUNCTION public.request_ai_topup(integer, text), public.review_ai_topup(uuid, boolean, text), public.my_admin_pending(), public.grant_ai_credits_by_email(text, integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_ai_topup(integer, text), public.review_ai_topup(uuid, boolean, text), public.my_admin_pending(), public.grant_ai_credits_by_email(text, integer, text) TO authenticated, service_role;

-- Check (should return tables = 1 and functions = 4):
SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'ai_topup_requests') AS tables,
       (SELECT count(*) FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND proname IN ('request_ai_topup','review_ai_topup','my_admin_pending','grant_ai_credits_by_email')) AS functions;
