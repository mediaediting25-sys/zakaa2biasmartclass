import { useState } from "react";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, WifiOff } from "lucide-react";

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
  let blocked: Awaited<ReturnType<typeof supabase.rpc>>;
  let choice: { data: unknown; error: { message?: string } | null };
  let myRoles: { data: { role: string }[] | null; error: { message?: string } | null };

  try {
    [verified, blocked, choice, myRoles] = await Promise.all([
      supabase.auth.getUser(),
      supabase.rpc("is_account_blocked"),
      onboarding
        ? Promise.resolve({ data: { user_id: userId }, error: null })
        : supabase.from("role_choices").select("user_id").eq("user_id", userId).maybeSingle(),
      supabase.from("user_roles").select("role").eq("user_id", userId),
    ]);
  } catch (error) {
    return { status: "failed", message: messageOf(error) };
  }

  // مفيش مستخدم خالص أو السيرفر قال الجلسة باطلة → صفحة الدخول.
  // فشل شبكة في نفس النداء → شاشة إعادة المحاولة (مش طرد).
  if (verified.error) {
    return isTransientError(verified.error)
      ? { status: "failed", message: messageOf(verified.error) }
      : { status: "signed_out" };
  }
  if (!verified.data?.user) return { status: "signed_out" };

  // لو فحص الحظر نفسه فشل، مش بنسيبه يعدي بالشك ومش بنطرده: شاشة إعادة محاولة.
  if (blocked.error) return { status: "failed", message: messageOf(blocked.error) };

  const roles = myRoles.error ? null : ((myRoles.data ?? []).map((row) => row.role as AppRole));
  return {
    status: "ok",
    guard: {
      userId,
      at: Date.now(),
      user: verified.data.user as GuardResult["user"],
      blocked: !!blocked.data,
      hasChoice: !!(choice.data as { user_id?: string } | null),
      roles,
    },
  };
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
  const { guardFailed, guardError } = Route.useRouteContext();
  useLiveStamp(!guardFailed);
  if (guardFailed) return <GuardRetryScreen detail={guardError} />;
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
      return { user: null, guardFailed: true, guardError: messageOf(error) };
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
      return { user: null, guardFailed: true, guardError: loaded.message };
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

    return { user: guard.user, guardFailed: false, guardError: "" };
  },
  component: AuthenticatedShell,
  // أي خطأ غير متوقع جوه الشاشة يعرض نفس شاشة إعادة المحاولة بدل صفحة بيضا.
  errorComponent: ({ error }) => <GuardRetryScreen detail={messageOf(error)} />,
});
