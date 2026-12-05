import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { GraduationCap, Home, Languages, LogOut, Repeat, ShieldCheck, Users } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { useProfile, useSession, useRole, useRoles } from "@/hooks/useSession";
import { NotificationBell } from "@/components/NotificationBell";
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
            <span className="grid size-9 place-items-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground">
              <GraduationCap className="size-5" />
            </span>
            <span className="hidden truncate sm:inline">{t("app.name")}</span>
          </Link>
          <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto sm:gap-1">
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
                <Link to="/teachers" aria-label={locale === "ar" ? "المدرسون المتاحون" : "Available teachers"}>
                  <Users className="size-4" />
                  <span className="hidden sm:inline">{locale === "ar" ? "المدرسون المتاحون" : "Available teachers"}</span>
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
            <span className="me-2 hidden text-sm opacity-80 sm:inline">
              {profile?.full_name ?? profile?.email}
            </span>
            {user && <NotificationBell userId={user.id} />}
            {user && <DeleteAccountDialog role={role} email={user.email} />}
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

      <main className="app-main mx-auto w-full max-w-6xl px-3 py-5 sm:px-4 sm:py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="break-words font-display text-xl font-bold sm:text-3xl">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
          </div>
          {actions}
        </div>
        {children}
      </main>
    </div>
  );
}
