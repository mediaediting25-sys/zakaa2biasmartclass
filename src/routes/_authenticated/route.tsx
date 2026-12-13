import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // الجلسة بتتقرأ من التخزين المحلي، مفيش نداء شبكة، فبنعرف على طول إحنا داخلين ولا لأ.
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user) throw redirect({ to: "/auth" });

    // نفس التلات فحوص اللي كانت بتتنطر واحدة ورا التانية، بس بتشتغل مع بعض:
    // تأكيد الجلسة مع سيرفر المصادقة، الحساب محظور ولا لأ، واختيار الدور معمول ولا لأ.
    // الوقت بيبقى أطول واحد فيهم مش مجموعهم. مفيش فحص اتشال ومفيش فحص بقى أضعف.
    const onboarding = location.pathname === "/onboarding";
    const [verified, blocked, choice] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc("is_account_blocked"),
      onboarding
        ? Promise.resolve({ data: { user_id: sessionData.session.user.id }, error: null })
        : supabase.from("role_choices").select("user_id").eq("user_id", sessionData.session.user.id).maybeSingle(),
    ]);

    if (verified.error || !verified.data.user) throw redirect({ to: "/auth" });
    if (blocked.error) throw blocked.error;
    if (blocked.data) throw redirect({ to: "/blocked" });
    if (!onboarding && !choice.data) throw redirect({ to: "/onboarding" });
    return { user: verified.data.user };
  },
  component: () => <Outlet />,
});
