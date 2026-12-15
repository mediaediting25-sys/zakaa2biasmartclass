import { useState } from "react";
import { createFileRoute, Link, Outlet, redirect, useLocation } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, ShieldAlert, WifiOff } from "lucide-react";

import { Button } from "@/components/ui/button";
import { homeForRole, type AppRole } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { useLiveStamp } from "@/lib/live-stamp";

const ROLE_PRIORITY: AppRole[] = ["admin", "teacher", "parent", "student"];

/** /teacher and everything under it is the teacher dashboard, not a student screen. */
function isTeacherArea(pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/teacher" || path.startsWith("/teacher/");
}

/**
 * الشاشات اللي ليها صاحب واحد. ولي الأمر اللي بيفتح شاشة الطالب، أو المعلم اللي بيفتح
 * شاشة ولي الأمر، مش بيشوف رسالة مفهومة ولا زرار يرجع منه: الصفحة كانت بتفضل بيضا أو
 * «جارٍ التحميل…» للأبد، لأن كل اللي جوه الشاشة بيعتمد على صلاحية مش موجودة.
 * الدالة دي بتقول الشاشة دي محتاجة أنهي دور، والحارس اللي تحت بيعرض رسالة واضحة بدلها.
 */
function areaRole(pathname: string): AppRole | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/student" || path === "/play" || path.startsWith("/play/")) return "student";
  if (path === "/parent" || path.startsWith("/parent/")) return "parent";
  return null;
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
  blocked: boolean;
  hasChoice: boolean;
  roles: AppRole[] | null;
};

/**
 * نتيجة الحارس: يا إما معانا قرار واضح، يا إما الجلسة خلصت (نروّح لـ/auth)،
 * يا إما الحارس نفسه فشل (شبكة/تايم أوت/خطأ سيرفر) — والحالة دي بتعرض
 * شاشة إعادة محاولة، مش صفحة بيضا ومش طرد لصفحة الدخول.
 */
type GuardLoad =
  | { status: "ok"; guard: GuardResult }
  | { status: "signed_out" }
  | { status: "failed"; message: string };

const GUARD_TTL_MS = 30_000;
let guardCache: GuardResult | null = null;
let guardInFlight: Promise<GuardLoad> | null = null;

function messageOf(error: unknown) {
  if (error instanceof Error) return error.message;
  const maybe = error as { message?: unknown } | null | undefined;
  return maybe && typeof maybe.message === "string" ? maybe.message : "";
}

/**
 * رد السيرفر القاطع (4xx) معناه إن الجلسة/الصلاحية فعلاً مش صالحة.
 * أي حاجة تانية (شبكة وقعت، تايم أوت، 5xx) مؤقتة، ومينفعش نطرد المستخدم بسببها.
 */
function isTransientError(error: unknown) {
  const status = (error as { status?: unknown } | null | undefined)?.status;
  if (typeof status === "number" && status >= 400 && status < 500) return false;
  return true;
}


async function loadGuard(userId: string, onboarding: boolean): Promise<GuardLoad> {
  let verified: Awaited<ReturnType<typeof supabase.auth.getUser>>;
  let guard: { data: unknown; error: { message?: string } | null };

  try {
    [verified, guard] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc("app_guard" as never) as unknown as Promise<{ data: unknown; error: { message?: string } | null }>,
    ]);
  } catch (error) {
    return { status: "failed", message: messageOf(error) };
  }

  if (verified.error) {
    return isTransientError(verified.error)
      ? { status: "failed", message: messageOf(verified.error) }
      : { status: "signed_out" };
  }
  if (!verified.data?.user) return { status: "signed_out" };

  if (guard.error) return { status: "failed", message: messageOf(guard.error) };

  const info = (guard.data ?? {}) as { blocked?: boolean; has_choice?: boolean; roles?: string[] };
  const roles = Array.isArray(info.roles) ? (info.roles as AppRole[]) : null;
  return {
    status: "ok",
    guard: {
      userId,
      at: Date.now(),
      user: verified.data.user as GuardResult["user"],
      blocked: info.blocked === true,
      hasChoice: onboarding ? true : info.has_choice === true,
      roles,
    },
  };
}

/** صفحة مش من حساب الداخل: رسالة واحدة واضحة وزرار واحد يرجّعه للوحته. */
function NotYourScreen({ homeTo }: { homeTo: ReturnType<typeof homeForRole> }) {
  const { tr } = useI18n();
  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <section className="surface w-full max-w-md p-8 text-center">
        <ShieldAlert className="mx-auto size-12 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-5 font-display text-2xl font-bold">{tr("الصفحة دي مش متاحة لحسابك")}</h1>
        <p className="mt-3 text-muted-foreground">
          {tr("الصفحة دي بتاعة نوع حساب تاني. حسابك شغال زي ما هو، ارجع للوحتك وكمّل من هناك.")}
        </p>
        <Button asChild className="mt-6 w-full">
          <Link to={homeTo}>{tr("الرجوع إلى لوحتي")}</Link>
        </Button>
      </section>
    </main>
  );
}

function GuardRetryScreen({ detail }: { detail?: string }) {
  const { tr } = useI18n();
  const queryClient = useQueryClient();
  const [retrying, setRetrying] = useState(false);

  function retry() {
    setRetrying(true);
    // إعادة تحميل كاملة بتبدأ الحارس من الأول من غير ما نعتمد على أي كاش.
    window.setTimeout(() => window.location.reload(), 50);
  }

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    window.location.replace("/auth");
  }

  return (
    <main className="grid min-h-screen place-items-center px-4 py-10">
      <section className="surface w-full max-w-md p-8 text-center">
        <WifiOff className="mx-auto size-12 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-5 font-display text-2xl font-bold">{tr("مش قادرين نحمّل بياناتك دلوقتي")}</h1>
        <p className="mt-3 text-muted-foreground">
          {tr("الاتصال بالسيرفر اتأخر أو وقع. حسابك وبياناتك زي ما هي — جرّب تاني بعد لحظة.")}
        </p>
        <Button className="mt-6 w-full" onClick={retry} disabled={retrying}>
          <RefreshCw className="size-4" aria-hidden="true" />
          {retrying ? tr("بيحاول تاني…") : tr("إعادة المحاولة")}
        </Button>
        <Button className="mt-2 w-full" variant="ghost" onClick={() => void signOut()}>
          {tr("تسجيل الخروج")}
        </Button>
        {detail ? (
          <p className="mt-4 break-words text-xs text-muted-foreground/70" dir="ltr">
            {detail.slice(0, 160)}
          </p>
        ) : null}
      </section>
    </main>
  );
}

/** كل الشاشات جوه الحساب بتراقب بصمة واحدة صغيرة وتحدّث نفسها لما تتغير. */
function AuthenticatedShell() {
  const { guardFailed, guardError, roles } = Route.useRouteContext();
  const pathname = useLocation({ select: (location) => location.pathname });
  useLiveStamp(!guardFailed);
  if (guardFailed) return <GuardRetryScreen detail={guardError} />;
  // لو قراءة الأدوار نفسها فشلت (roles = null) مبنقفلش الشاشة في وش حد بسبب خطأ شبكة؛
  // السيرفر بيرفض العمليات غير المصرّح بيها في كل الأحوال.
  const needed = areaRole(pathname);
  const allowed = !needed || !roles || roles.length === 0 || roles.includes(needed) || roles.includes("admin");
  if (!allowed) {
    return <NotYourScreen homeTo={homeForRole(ROLE_PRIORITY.find((role) => (roles ?? []).includes(role)) ?? "student")} />;
  }
  return <Outlet />;
}

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // الجلسة بتتقرأ من التخزين المحلي، مفيش نداء شبكة، فبنعرف على طول إحنا داخلين ولا لأ.
    let session: Awaited<ReturnType<typeof supabase.auth.getSession>>;
    try {
      session = await supabase.auth.getSession();
    } catch (error) {
      return { user: null, guardFailed: true, guardError: messageOf(error), roles: null as AppRole[] | null };
    }
    if (!session.data.session?.user) throw redirect({ to: "/auth" });

    const userId = session.data.session.user.id;
    const onboarding = location.pathname === "/onboarding";

    // نفس التلات فحوص + قراءة الأدوار، بس مرة واحدة كل ٣٠ ثانية بدل كل تنقل،
    // ولو أكتر من تنقل حصل في نفس اللحظة بيستنوا نفس النداء.
    let loaded: GuardLoad;
    const fresh = guardCache && guardCache.userId === userId && Date.now() - guardCache.at < GUARD_TTL_MS;
    if (!onboarding && fresh) {
      loaded = { status: "ok", guard: guardCache as GuardResult };
    } else if (!onboarding && guardInFlight) {
      loaded = await guardInFlight;
    } else {
      const run = loadGuard(userId, onboarding);
      if (!onboarding) {
        guardInFlight = run;
        // بنفضّي النداء المشترك في الحالتين، ومن غير ما نسيب rejection مش متمسوك.
        void run.then(
          () => {
            if (guardInFlight === run) guardInFlight = null;
          },
          () => {
            if (guardInFlight === run) guardInFlight = null;
          },
        );
      }
      loaded = await run;
    }

    // الكاش بياخد النتيجة الناجحة بس، عشان فشل عابر مايتحفظش ويتكرر.
    if (loaded.status === "ok" && !onboarding) guardCache = loaded.guard;

    // فشل الحارس (شبكة/تايم أوت/خطأ سيرفر) ميعملش صفحة بيضا ومش بيطرد المستخدم:
    // الواجهة بتعرض شاشة واضحة فيها زرار إعادة المحاولة.
    if (loaded.status === "failed") {
      return { user: null, guardFailed: true, guardError: loaded.message, roles: null as AppRole[] | null };
    }
    if (loaded.status === "signed_out") throw redirect({ to: "/auth" });

    const guard = loaded.guard;
    if (guard.blocked) throw redirect({ to: "/blocked" });
    if (!onboarding && !guard.hasChoice) throw redirect({ to: "/onboarding" });

    // شاشة المعلم للمعلم والمدير بس: الطالب اللي بيكتب /teacher بيتحوّل على شاشته هو.
    // لو قراءة الأدوار نفسها فشلت، منقفلش الشاشة في وش معلم حقيقي بسبب خطأ شبكة؛
    // وكل اللي جوه الشاشة بيتحقق من الصلاحية على السيرفر برضه.
    const roles = guard.roles;
    if (roles && isTeacherArea(location.pathname) && !roles.includes("teacher") && !roles.includes("admin")) {
      throw redirect({ to: homeForRole(ROLE_PRIORITY.find((role) => roles.includes(role)) ?? "student") });
    }

    return { user: guard.user, guardFailed: false, guardError: "", roles: guard.roles };
  },
  component: AuthenticatedShell,
  // أي خطأ غير متوقع جوه الشاشة يعرض نفس شاشة إعادة المحاولة بدل صفحة بيضا.
  errorComponent: ({ error }) => <GuardRetryScreen detail={messageOf(error)} />,
});
