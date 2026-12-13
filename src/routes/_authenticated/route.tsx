import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { homeForRole, type AppRole } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { useLiveStamp } from "@/lib/live-stamp";

const ROLE_PRIORITY: AppRole[] = ["admin", "teacher", "parent", "student"];

/** /teacher and everything under it is the teacher dashboard, not a student screen. */
function isTeacherArea(pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/teacher" || path.startsWith("/teacher/");
}

/**
 * نتيجة الهارد جارد بتتخزن في الذاكرة ثواني معدودة، عشان التنقل بين الشاشات
 * مايعملش نفس الأربع نداءات كل مرة (كانوا بيتنفذوا مرتين في كل تحميل).
 * أي تحميل كامل للصفحة بيبدأ من جديد، والحساب التاني ليه مدخل مختلف،
 * فالحساب المحظور بيتقفل برضه، وقواعد RLS على الجداول هي الحماية الأساسية.
 */
type GuardResult = {
  userId: string;
  at: number;
  user: NonNullable<Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"]>;
  verified: boolean;
  blocked: boolean;
  hasChoice: boolean;
  roles: AppRole[] | null;
};

const GUARD_TTL_MS = 30_000;
let guardCache: GuardResult | null = null;
let guardInFlight: Promise<GuardResult> | null = null;

async function loadGuard(userId: string, onboarding: boolean): Promise<GuardResult> {
  const [verified, blocked, choice, myRoles] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc("is_account_blocked"),
    onboarding
      ? Promise.resolve({ data: { user_id: userId }, error: null })
      : supabase.from("role_choices").select("user_id").eq("user_id", userId).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId),
  ]);

  // زي الأصل بالظبط: لو فحص الحظر نفسه فشل، منسيبش حد يعدي.
  if (blocked.error) throw blocked.error;

  const roles = myRoles.error ? null : ((myRoles.data ?? []).map((row) => row.role as AppRole));
  return {
    userId,
    at: Date.now(),
    user: verified.data.user as GuardResult["user"],
    verified: !verified.error && !!verified.data.user,
    blocked: !!blocked.data,
    hasChoice: !!(choice.data as { user_id?: string } | null),
    roles,
  };
}

/** كل الشاشات جوه الحساب بتراقب بصمة واحدة صغيرة وتحدّث نفسها لما تتغير. */
function AuthenticatedShell() {
  useLiveStamp();
  return <Outlet />;
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // الجلسة بتتقرأ من التخزين المحلي، مفيش نداء شبكة، فبنعرف على طول إحنا داخلين ولا لأ.
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.user) throw redirect({ to: "/auth" });

    const userId = sessionData.session.user.id;
    const onboarding = location.pathname === "/onboarding";

    // نفس التلات فحوص + قراءة الأدوار، بس مرة واحدة كل ٣٠ ثانية بدل كل تنقل،
    // ولو أكتر من تنقل حصل في نفس اللحظة بيستنوا نفس النداء.
    let guard: GuardResult;
    const fresh = guardCache && guardCache.userId === userId && Date.now() - guardCache.at < GUARD_TTL_MS;
    if (!onboarding && fresh) {
      guard = guardCache as GuardResult;
    } else if (!onboarding && guardInFlight) {
      guard = await guardInFlight;
    } else {
      const run = loadGuard(userId, onboarding);
      if (!onboarding) {
        guardInFlight = run;
        run.finally(() => {
          guardInFlight = null;
        });
      }
      guard = await run;
      if (!onboarding) guardCache = guard;
    }

    if (!guard.verified) throw redirect({ to: "/auth" });
    if (guard.blocked) throw redirect({ to: "/blocked" });
    if (!onboarding && !guard.hasChoice) throw redirect({ to: "/onboarding" });

    // شاشة المعلم للمعلم والمدير بس: الطالب اللي بيكتب /teacher بيتحوّل على شاشته هو.
    // لو قراءة الأدوار نفسها فشلت، منقفلش الشاشة في وش معلم حقيقي بسبب خطأ شبكة؛
    // وكل اللي جوه الشاشة بيتحقق من الصلاحية على السيرفر برضه.
    const roles = guard.roles;
    if (roles && isTeacherArea(location.pathname) && !roles.includes("teacher") && !roles.includes("admin")) {
      throw redirect({ to: homeForRole(ROLE_PRIORITY.find((role) => roles.includes(role)) ?? "student") });
    }

    return { user: guard.user };
  },
  component: AuthenticatedShell,
});
