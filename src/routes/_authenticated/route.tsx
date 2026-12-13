import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { homeForRole, type AppRole } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";

const ROLE_PRIORITY: AppRole[] = ["admin", "teacher", "parent", "student"];

/** /teacher and everything under it is the teacher dashboard, not a student screen. */
function isTeacherArea(pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/teacher" || path.startsWith("/teacher/");
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // الجلسة بتتقرأ من التخزين المحلي، مفيش نداء شبكة، فبنعرف على طول إحنا داخلين ولا لأ.
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user) throw redirect({ to: "/auth" });

    const userId = sessionData.session.user.id;
    // نفس التلات فحوص اللي كانت بتتنطر واحدة ورا التانية، بس بتشتغل مع بعض:
    // تأكيد الجلسة مع سيرفر المصادقة، الحساب محظور ولا لأ، واختيار الدور معمول ولا لأ.
    // الوقت بيبقى أطول واحد فيهم مش مجموعهم. مفيش فحص اتشال ومفيش فحص بقى أضعف.
    // ومعاهم قراءة أدوار الحساب، عشان شاشة المعلم متتفتحش لطالب.
    const onboarding = location.pathname === "/onboarding";
    const [verified, blocked, choice, myRoles] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc("is_account_blocked"),
      onboarding
        ? Promise.resolve({ data: { user_id: userId }, error: null })
        : supabase.from("role_choices").select("user_id").eq("user_id", userId).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", userId),
    ]);

    if (verified.error || !verified.data.user) throw redirect({ to: "/auth" });
    if (blocked.error) throw blocked.error;
    if (blocked.data) throw redirect({ to: "/blocked" });
    if (!onboarding && !choice.data) throw redirect({ to: "/onboarding" });

    // شاشة المعلم للمعلم والمدير بس: الطالب اللي بيكتب /teacher بيتحوّل على شاشته هو.
    // لو قراءة الأدوار نفسها فشلت، منقفلش الشاشة في وش معلم حقيقي بسبب خطأ شبكة؛
    // وكل اللي جوه الشاشة بيتحقق من الصلاحية على السيرفر برضه.
    const roles = myRoles.error ? null : (myRoles.data ?? []).map((row) => row.role as AppRole);
    if (roles && isTeacherArea(location.pathname) && !roles.includes("teacher") && !roles.includes("admin")) {
      throw redirect({ to: homeForRole(ROLE_PRIORITY.find((role) => roles.includes(role)) ?? "student") });
    }

    return { user: verified.data.user };
  },
  component: () => <Outlet />,
});
