import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Home, Languages, LogOut, Repeat, ShieldCheck, Users } from "lucide-react";
import type { ReactNode } from "react";

import roboLogo from "@/assets/robo-logo.png";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { useProfile, useSession, useRole, useRoles } from "@/hooks/useSession";
import { NotificationBell } from "@/components/NotificationBell";
import { Input } from "@/components/ui/input";
import { untyped } from "@/lib/center-catalog";
import { BackButton } from "@/components/BackButton";
import { DeleteAccountDialog } from "@/components/DeleteAccountDialog";
import { InstallButton } from "@/components/InstallButton";
import { ThemeToggle } from "./ThemeToggle";

type NavItem = { to: string; label: string };

export function AppShell({
  title,
  subtitle,
  nav = [],
  actions,
  homeTo,
  children,
}: {
  title: string;
  subtitle?: string;
  nav?: NavItem[];
  actions?: ReactNode;
  homeTo?: string;
  children: ReactNode;
}) {
  const { t, tr, toggleLocale, locale } = useI18n();
  const { user } = useSession();
  const { data: role } = useRole(user);
  const { data: roles } = useRoles(user);
  const switchTo = roles?.includes("teacher") && roles.includes("parent") ? (homeTo === "/teacher" ? { to: "/parent", label: tr("شاشة ولي الأمر") } : homeTo === "/parent" ? { to: "/teacher", label: tr("شاشة المعلم") } : null) : null;
  const { data: profile } = useProfile(user);
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="min-h-screen">
      <header className="app-header border-b border-border bg-sidebar text-sidebar-foreground">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-4">
          <Link to="/" className="flex min-w-0 shrink-0 items-center gap-2 font-display text-lg font-bold">
            <img src={roboLogo} alt="" aria-hidden="true" width={36} height={36} className="size-9 rounded-xl object-cover" />
            <span className="hidden truncate sm:inline">{t("app.name")}</span>
          </Link>
          <div className="flex min-w-0 items-center gap-0 overflow-x-auto whitespace-nowrap [&>*]:shrink-0 sm:gap-1">
            <BackButton className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
            <InstallButton className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
            <ThemeToggle />
            {role === "admin" && <Button asChild variant="ghost" size="sm" title={tr("إدارة المنصة")}><Link to="/admin" aria-label={tr("إدارة المنصة")}><ShieldCheck className="size-4" /></Link></Button>}
            {switchTo && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate({ to: switchTo.to })}
                aria-label={switchTo.label}
                className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              >
                <Repeat className="size-4" />
                <span className="hidden sm:inline">{switchTo.label}</span>
              </Button>
            )}
            {(role === "student" || role === "parent" || homeTo === "/parent" || homeTo === "/student") && (
              <Button asChild variant="ghost" size="sm" className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground">
                <Link to="/teachers" aria-label={locale === "ar" ? "المعلمون المتاحون" : "Available teachers"}>
                  <Users className="size-4" />
                  <span className="hidden sm:inline">{locale === "ar" ? "المعلمون المتاحون" : "Available teachers"}</span>
                </Link>
              </Button>
            )}
            {homeTo && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate({ to: homeTo })}
                aria-label={tr("الرئيسية")}
                className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
              >
                <Home className="size-4" />
                <span className="hidden sm:inline">{tr("الرئيسية")}</span>
              </Button>
            )}
            <span className="me-2 hidden text-sm opacity-80 lg:inline">
              {profile?.full_name ?? profile?.email}
            </span>
            {user && <NotificationBell userId={user.id} />}
            <div className="hidden sm:block">{user && <DeleteAccountDialog role={role} email={user.email} />}</div>
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleLocale}
              className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <Languages className="size-4" />
              <span className="hidden sm:inline">{t("nav.language")}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={signOut}
              aria-label={t("nav.signOut")}
              className="text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </div>
        {nav.length > 0 && (
          <nav className="mx-auto flex w-full max-w-6xl gap-1 overflow-x-auto px-4 pb-2">
            {nav.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground" }}
                className="rounded-lg px-3 py-1.5 text-sm font-medium opacity-90 transition-colors hover:bg-sidebar-accent"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
      </header>

      {/* pb reserves room for the floating Zeko button, so it never sits on top of the last row of content. */}
      <main className="app-main mx-auto w-full max-w-6xl px-3 py-5 pb-24 sm:px-4 sm:py-8 sm:pb-20">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="break-words font-display text-xl font-bold sm:text-3xl">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          {actions}
        </div>
        {children}
      </main>
      <MustChangePassword />
    </div>
  );
}

/**
 * An admin answers a lost password with a one-time temporary password, so the account carries
 * must_change_password until its owner picks his own. Nothing else opens while it is set.
 */
function MustChangePassword() {
  const { user } = useSession();
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState("");

  const flag = useQuery({
    queryKey: ["must-change-password", user?.id],
    enabled: !!user && !done,
    queryFn: async () => {
      const { data, error } = await untyped.from("profiles").select("must_change_password").eq("id", user?.id).maybeSingle();
      if (error) return false;
      return data?.must_change_password === true;
    },
  });

  if (!user || done || flag.data !== true) return null;

  async function save() {
    if (next.length < 8) return setProblem(ar ? "كلمة المرور ٨ حروف على الأقل" : "At least 8 characters");
    if (next !== again) return setProblem(ar ? "الكلمتين مش زي بعض" : "The two passwords differ");
    setBusy(true);
    setProblem("");
    const { error } = await supabase.auth.updateUser({ password: next });
    if (error) {
      setBusy(false);
      return setProblem(ar ? "تعذّر تغيير كلمة المرور" : "Could not change the password");
    }
    await untyped.from("profiles").update({ must_change_password: false }).eq("id", user?.id);
    setBusy(false);
    setDone(true);
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-background/90 p-4">
      <div className="surface w-full max-w-sm space-y-3 p-6">
        <h2 className="font-display text-lg font-bold">{ar ? "اختار كلمة مرور جديدة" : "Choose a new password"}</h2>
        <p className="text-sm text-muted-foreground">
          {ar ? "دخلت بكود استعادة مؤقت. لازم تحدد كلمة مرور خاصة بيك قبل ما تكمل." : "You signed in with a temporary code. Set your own password to continue."}
        </p>
        <Input type="password" dir="ltr" placeholder={ar ? "كلمة المرور الجديدة" : "New password"} value={next} onChange={(e) => setNext(e.target.value)} />
        <Input type="password" dir="ltr" placeholder={ar ? "تأكيد كلمة المرور" : "Repeat password"} value={again} onChange={(e) => setAgain(e.target.value)} />
        {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
        <Button className="w-full" disabled={busy} onClick={() => { void save(); }}>{ar ? "حفظ" : "Save"}</Button>
      </div>
    </div>
  );
}
