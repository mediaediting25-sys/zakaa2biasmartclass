import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { ArrowRight, Eye, EyeOff, GraduationCap } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { homeForRole, type AppRole } from "@/hooks/useSession";
import { untyped } from "@/lib/center-catalog";
import { codeErrorMessage, formatCode, isValidPhone, loginEmail, normalizeCode, normalizePhone } from "@/lib/invite-codes";
import { registerWithCode } from "@/lib/invite-codes.functions";
import { useI18n } from "@/lib/i18n";
import { ThemeToggle } from "@/components/ThemeToggle";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>): { mode?: "signup" | "signin" | undefined } => ({
    mode: search["mode"] === "signup" || search["mode"] === "signin" ? search["mode"] : undefined,
  }),
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://zakaa2biasmartclass.lovable.app/auth" },
      { property: "twitter:card", content: "summary_large_image" },
      { title: "ذكاؤبيا سمارت كلاس — تسجيل الدخول أو إنشاء حساب | Sign in or create an account" },
      {
        name: "description",
        content: "سجّل الدخول برقم الموبايل أو الإيميل، أو أنشئ حسابًا بكود الدعوة من معلمك أو من إدارة المنصة.",
      },
      { property: "og:title", content: "ذكاؤبيا سمارت كلاس — تسجيل الدخول أو إنشاء حساب" },
      {
        property: "og:description",
        content: "حساب واحد للمعلم والطالب وولي الأمر داخل ذكاؤبيا سمارت كلاس.",
      },
    ],
    links: [{ rel: "canonical", href: "https://zakaa2biasmartclass.lovable.app/auth" }],
  }),
  component: AuthPage,
});

/**
 * لو نداء الشبكة ما ردّش، الزرار مايفضلش مقفول للأبد: بعد 20 ثانية بنقول للشخص جرّب تاني
 * بدل ما الصفحة تفضل مستنية رد مش جاي.
 */
const DEADLINE_MS = 20_000;
function withDeadline<T>(work: PromiseLike<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("timeout")), DEADLINE_MS);
    Promise.resolve(work).then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * بعد الدخول بنعرف لوحة الحساب من تلات قراءات. كانت بتتعمل واحدة ورا التانية، فالفورم كان
 * بيفضل ظاهر 5–6 ثواني بعد نجاح الدخول؛ دلوقتي التلاتة مع بعض، فالفترة بقت نداء واحد.
 */
async function resolveRoleAndGo(userId: string, go: (path: string) => void) {
  const [blocked, choice, roles] = await Promise.all([
    supabase.rpc("is_account_blocked"),
    supabase.from("role_choices").select("user_id").eq("user_id", userId).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId),
  ]);
  if (blocked.data) return go("/blocked");
  if (!choice.data) return go("/onboarding");
  const list = (roles.data ?? []).map((r) => r.role as AppRole);
  const priority: AppRole[] = ["admin", "teacher", "parent", "student"];
  go(homeForRole(priority.find((r) => list.includes(r)) ?? "student"));
}

function registerError(err: unknown, ar: boolean): string {
  const raw = err instanceof Error ? err.message : "";
  if (/weak_password/i.test(raw)) {
    return ar
      ? "كلمة المرور دي شائعة أو ظهرت في تسريبات قبل كده، والمنصة بترفضها. اختار كلمة مرور أقوى وجرب تاني."
      : "That password is too common or has appeared in a data breach. Choose a stronger one.";
  }
  if (/phone_taken/i.test(raw)) return ar ? "الرقم ده متسجل قبل كده. سجّل الدخول، أو اطلب استعادة كلمة المرور." : "This phone is already registered.";
  if (/too_many_attempts/i.test(raw)) return ar ? "محاولات كتير غلط. استنى ربع ساعة وجرب تاني." : "Too many attempts. Try again in 15 minutes.";
  if (/create_failed/i.test(raw)) return ar ? "تعذّر إنشاء الحساب. جرب تاني." : "Could not create the account.";
  // الحساب بيتعمل قبل ما الكود يتطبق، فلو التطبيق فشل لسبب نظامي (الدالة مش موجودة، الطلب قطع، صلاحية)
  // الرسالة العامة «تعذّر استخدام الكود» بتلبّس المشكلة للكود وتخلي الشخص يجرب أكواد تانية على الفاضي.
  if (/code_not_applied|code not applied|schema cache|could not find the function|does not exist|timeout|timed out|fetch failed|network|connection|permission denied|deadlock|serialization/i.test(raw)) {
    return ar
      ? "الحساب اتعمل، بس الكود ما اتطبقش، فمش هتلاقي المقرر ولا المجموعة. متسجلش تاني بنفس الكود — ابعت للّي أداهولك الرسالة دي يفعّل الكود على حسابك."
      : "Your account was created but the invite code was not applied, so the course and group are missing. Do not sign up again with the same code: send this message to whoever gave it to you so they can apply it to your account.";
  }
  return codeErrorMessage(raw);
}

function AuthPage() {
  const { t, locale, toggleLocale, message } = useI18n();
  const ar = locale === "ar";
  const navigate = useNavigate();
  const { mode: requestedMode } = Route.useSearch();

  const mode = requestedMode ?? "signin";
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetPhone, setResetPhone] = useState("");
  const [resetSent, setResetSent] = useState(false);
  const register = useServerFn(registerWithCode);

  // عنوان التاب كان «تسجيل الدخول» حتى في شاشة «أنشئ حسابك»، والحاجة اللي الشخص شايفها
  // في التاب كانت بتقول عكس اللي على الشاشة.
  useEffect(() => {
    document.title = mode === "signup" ? "أنشئ حسابك — ذكاؤبيا سمارت كلاس" : "تسجيل الدخول — ذكاؤبيا سمارت كلاس";
  }, [mode]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        setRedirecting(true);
        void resolveRoleAndGo(data.session.user.id, (path) =>
          navigate({ to: path, replace: true }),
        );
      }
    });
  }, [navigate]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (mode === "signup") {
        if (!isValidPhone(phone)) throw new Error("invalid phone");
        const created = await withDeadline(
          register({
            data: { fullName, phone: normalizePhone(phone), password, code: normalizeCode(code) },
          }),
        );
        const { data, error } = await withDeadline(supabase.auth.signInWithPassword({ email: created.email, password }));
        if (error || !data.session) throw error ?? new Error("signin failed");
        toast.success(ar ? "تم إنشاء حسابك" : "Account created");
        setRedirecting(true);
        await withDeadline(resolveRoleAndGo(data.session.user.id, (path) => navigate({ to: path, replace: true })));
      } else {
        const { data, error } = await withDeadline(supabase.auth.signInWithPassword({ email: loginEmail(email), password }));
        if (error) throw error;
        setRedirecting(true);
        await withDeadline(resolveRoleAndGo(data.user.id, (path) => navigate({ to: path, replace: true })));
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      setRedirecting(false);
      if (raw === "timeout") toast.error(ar ? "الاتصال بالسيرفر اتأخر. جرّب تاني بعد لحظة." : "The server took too long. Try again in a moment.");
      else if (mode === "signup") toast.error(registerError(err, ar));
      else if (/invalid phone|invalid login|Invalid/i.test(raw)) toast.error(ar ? "الرقم أو كلمة المرور غلط" : "Wrong phone or password");
      else toast.error(err instanceof Error ? message(raw) : ar ? "تعذّر إكمال العملية" : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function fileReset(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidPhone(resetPhone)) {
      toast.error(ar ? "اكتب رقم موبايل صحيح" : "Enter a valid phone");
      return;
    }
    const { error } = await untyped.rpc("file_reset_request", { _phone: normalizePhone(resetPhone) });
    if (error) {
      toast.error(ar ? "تعذّر إرسال الطلب. جرب تاني." : "Could not send the request");
      return;
    }
    setResetSent(true);
  }

  async function onGoogle() {
    setBusy(true);
    const result = await withDeadline(
      lovable.auth.signInWithOAuth("google", {
        redirect_uri: `${window.location.origin}/auth`,
        // Always show Google's account picker, so a browser that is signed in to one Google account does not skip it.
        extraParams: { prompt: "select_account" },
      }),
    ).catch(() => ({ error: new Error("timeout"), redirected: false }));
    if (result.error) {
      setBusy(false);
      toast.error(ar ? "تعذّر الدخول بحساب Google" : "Google sign-in failed");
      return;
    }
    if (result.redirected) return;
    const { data } = await supabase.auth.getUser();
    if (data.user) {
      setRedirecting(true);
      await resolveRoleAndGo(data.user.id, (path) => navigate({ to: path, replace: true }));
    }
    setBusy(false);
  }

  return (
    <div className="relative grid min-h-screen place-items-center gradient-hero px-4 py-10">
      {redirecting && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-background/90 p-6 text-center">
          <div className="surface w-full max-w-xs space-y-2 p-6">
            <p className="font-display text-lg font-bold">{ar ? "تم الدخول ✓" : "Signed in ✓"}</p>
            <p className="text-sm text-muted-foreground">{ar ? "بنجهّز لوحتك…" : "Opening your dashboard…"}</p>
          </div>
        </div>
      )}
      {/* سهم الرجوع في صفحة الدخول بيروح على صفحة الموقع الرئيسية على طول. */}
      <Button asChild variant="ghost" size="sm" className="absolute top-4 start-4">
        <Link to="/" aria-label={ar ? "رجوع للصفحة الرئيسية" : "Back to home"}>
          <ArrowRight className="size-4 ltr:rotate-180" />
          <span className="hidden sm:inline">{ar ? "رجوع" : "Back"}</span>
        </Link>
      </Button>
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 font-display text-lg font-bold">
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground">
              <GraduationCap className="size-5" />
            </span>
            {t("app.name")}
          </Link>
          <ThemeToggle />
          <Button variant="ghost" size="sm" onClick={toggleLocale}>
            {t("nav.language")}
          </Button>
        </div>

        <div className="surface p-7">
          <h1 className="font-display text-2xl font-bold">
            {mode === "signin" ? t("auth.signInTitle") : t("auth.signUpTitle")}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {mode === "signin"
              ? (ar ? "ادخل برقم الموبايل أو الإيميل." : "Sign in with your phone number or email.")
              : (ar ? "التسجيل بكود الدعوة فقط. الكود بيجي من معلمك، أو من ابنك لو ولي أمر، أو من إدارة المنصة لو معلم." : "Signup is by invite code only.")}
          </p>

          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            {mode === "signup" && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">{t("auth.fullName")}</Label>
                  <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="phone">{ar ? "رقم الموبايل" : "Phone number"}</Label>
                  <Input
                    id="phone"
                    type="tel"
                    dir="ltr"
                    inputMode="tel"
                    placeholder="01xxxxxxxxx"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                  />
                  <p className="text-xs text-muted-foreground">
                    {ar ? "لازم الرقم ده يكون عليه واتساب، عليه هيوصلك كود الاستعادة لو نسيت كلمة المرور." : "This number must have WhatsApp."}
                  </p>
                </div>
              </>
            )}

            {mode === "signin" && (
              <div className="space-y-1.5">
                <Label htmlFor="email">{ar ? "رقم الموبايل أو الإيميل" : "Phone or email"}</Label>
                <Input
                  id="email"
                  type="text"
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="password">{t("auth.password")}</Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  dir="ltr"
                  className="pr-10"
                  minLength={mode === "signup" ? 8 : undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? (ar ? "إخفاء كلمة المرور" : "Hide password") : (ar ? "إظهار كلمة المرور" : "Show password")}
                  aria-pressed={showPassword}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {mode === "signup" && (
                <p className="text-xs text-muted-foreground">
                  {ar
                    ? "كلمة المرور لازم تكون قوية ومش كلمة شائعة: ٨ حروف على الأقل، ويستحسن تحط أرقام ورموز."
                    : "Use a strong password that is not a common one: at least 8 characters, with numbers or symbols."}
                </p>
              )}
            </div>

            {mode === "signup" && (
              <div className="space-y-1.5">
                <Label htmlFor="code">{ar ? "كود الدعوة" : "Invite code"}</Label>
                <Input
                  id="code"
                  dir="ltr"
                  className="font-mono text-lg tracking-widest"
                  placeholder="XXXXX-XXXXX"
                  maxLength={12}
                  value={formatCode(code)}
                  onChange={(e) => setCode(normalizeCode(e.target.value))}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  {ar ? "الكود بيتستخدم مرة واحدة بس وبيبقى مربوط بحسابك." : "The code works once and belongs to this account."}
                </p>
              </div>
            )}

            <Button type="submit" className="w-full" disabled={busy}>
              {mode === "signin" ? t("auth.signIn") : t("auth.signUp")}
            </Button>
          </form>

          {mode === "signin" && (
            <div className="mt-4">
              {!resetOpen ? (
                <button type="button" className="text-sm text-primary underline" onClick={() => setResetOpen(true)}>
                  {ar ? "نسيت كلمة المرور؟" : "Forgot your password?"}
                </button>
              ) : resetSent ? (
                <p className="rounded-xl bg-secondary p-3 text-sm text-secondary-foreground">
                  {ar ? "تم إرسال الطلب للإدارة. هيوصلك كود استعادة على واتساب على الرقم اللي كتبته." : "The admin has your request."}
                </p>
              ) : (
                <form onSubmit={fileReset} className="space-y-2 rounded-xl border border-border p-3">
                  <p className="text-sm">{ar ? "اكتب رقم الموبايل اللي سجلت بيه، والإدارة هتبعتلك كود استعادة على واتساب." : "Enter your registered phone."}</p>
                  <div className="flex gap-2">
                    <Input dir="ltr" inputMode="tel" placeholder="01xxxxxxxxx" value={resetPhone} onChange={(e) => setResetPhone(e.target.value)} />
                    <Button type="submit" variant="outline">{ar ? "أرسل" : "Send"}</Button>
                  </div>
                </form>
              )}
            </div>
          )}

          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
            <span className="h-px flex-1 bg-border" />
            {t("auth.or")}
            <span className="h-px flex-1 bg-border" />
          </div>

          <Button type="button" variant="outline" className="w-full" onClick={onGoogle} disabled={busy}>
            {t("auth.google")}
          </Button>

          <Button
            type="button"
            variant="link"
            className="mt-5 h-auto w-full whitespace-normal text-sm"
            onClick={() => navigate({ to: "/auth", search: { mode: mode === "signin" ? "signup" : "signin" } })}
          >
            {mode === "signin" ? t("auth.toSignUp") : t("auth.toSignIn")}
          </Button>
        </div>
      </div>
    </div>
  );
}
