import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Languages, LogOut } from "lucide-react";

import { NotificationBell } from "@/components/NotificationBell";
import { BackButton } from "@/components/BackButton";
import roboLogo from "@/assets/robo-logo.png";
import { InstallButton } from "@/components/InstallButton";
import { useLocation } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { homeForRole, useProfile, useRole, useSession } from "@/hooks/useSession";
import { useI18n } from "@/lib/i18n";
import { publicPlatformOptions } from "@/lib/platform";
import { ThemeToggle } from "./ThemeToggle";

export function SiteHeader() {
  const { t, tr, toggleLocale, locale } = useI18n();
  const platform = useQuery(publicPlatformOptions);
  const announcement = locale === "ar" ? platform.data?.settings?.announcement_ar : platform.data?.settings?.announcement_en;
  const { user, loading } = useSession();
  const { data: role } = useRole(user);
  const { data: profile } = useProfile(user);
  const roleLabel: Record<string, string> = { teacher: tr("معلم"), student: tr("طالب"), parent: tr("ولي أمر"), admin: tr("مدير") };
  const teachersLabel = locale === "ar" ? "المعلمون المتاحون" : "Available teachers";
  const teachersNavLabel = locale === "ar" ? "المعلمون" : "Teachers";
  const navigate = useNavigate();
  const pathname = useLocation({ select: (l) => l.pathname });
  const queryClient = useQueryClient();

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <header className="site-header sticky top-0 z-40 border-b border-border/70 bg-sidebar backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-4">
        <Link to="/" className="flex min-w-0 shrink-0 items-center gap-2 font-display text-lg font-bold">
          <img src={roboLogo} alt="" aria-hidden="true" width={36} height={36} className="size-9 rounded-xl object-cover" />
          <span className="hidden truncate sm:inline">{t("app.name")}</span>
        </Link>

        <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto whitespace-nowrap [&>*]:shrink-0 sm:gap-2">
          {pathname !== "/" && <BackButton />}
          <InstallButton />
          <ThemeToggle />
          <Button asChild variant="ghost" size="sm" className="hidden h-9 px-2 text-sm font-bold lg:inline-flex">
            <Link to="/" hash="find-teacher">{tr("ابحث عن معلم")}</Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="hidden h-9 px-2 text-sm font-bold lg:inline-flex"><Link to="/teachers">{teachersLabel}</Link></Button>
          <Button asChild variant="ghost" size="sm" className="hidden h-9 px-2 text-sm font-bold lg:inline-flex">
            <Link to="/pricing">{tr("الباقات والأسعار")}</Link>
          </Button>
          <Button asChild variant="ghost" size="sm" className="hidden h-9 px-2 text-sm font-bold lg:inline-flex"><Link to="/news">{tr("الأخبار")}</Link></Button>
          <Button variant="ghost" size="sm" className="h-9 shrink-0 px-2 text-sm font-bold" onClick={toggleLocale} aria-label={t("nav.language")} title={t("nav.language")}>
            <Languages className="size-4" />
            <span className="hidden sm:inline">{t("nav.language")}</span>
          </Button>

          {!loading && user ? (
            <>
              <NotificationBell userId={user.id} />
              <span className="hidden text-sm lg:inline">
                <span className="font-medium">{profile?.full_name || user.email}</span>
                {role && <span className="ms-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{roleLabel[role]}</span>}
              </span>
              <Button asChild size="sm" className="h-9 shrink-0 whitespace-nowrap px-4 text-sm font-bold">
                <Link to={homeForRole(role)}>{t("nav.dashboard")}</Link>
              </Button>
              <Button variant="ghost" size="sm" onClick={signOut} aria-label={t("nav.signOut")}>
                <LogOut className="size-4" />
              </Button>
            </>
          ) : (
            !loading && (
              <Button asChild size="sm" className="h-9 shrink-0 whitespace-nowrap px-4 text-sm font-bold">
                <Link to="/auth">{t("nav.signIn")}</Link>
              </Button>
            )
          )}
        </div>
      </div>
      <nav aria-label={locale === "ar" ? "روابط الموقع" : "Site links"} className="mx-auto mt-2 flex w-full max-w-6xl flex-wrap items-center justify-center gap-1.5 px-3 pb-1 sm:hidden">
        <Button asChild variant="outline" size="sm" className="shrink-0 whitespace-nowrap px-2 text-xs"><Link to="/" hash="find-teacher">{tr("ابحث عن معلم")}</Link></Button>
        <Button asChild variant="outline" size="sm" className="shrink-0 whitespace-nowrap px-2 text-xs"><Link to="/teachers">{teachersNavLabel}</Link></Button>
        <Button asChild variant="outline" size="sm" className="shrink-0 whitespace-nowrap px-2 text-xs"><Link to="/pricing">{tr("الباقات والأسعار")}</Link></Button>
        <Button asChild variant="outline" size="sm" className="shrink-0 whitespace-nowrap px-2 text-xs"><Link to="/news">{tr("الأخبار")}</Link></Button>
      </nav>
      {announcement && <p className="border-t border-border bg-secondary px-4 py-2.5 text-center text-base font-extrabold leading-snug text-[#e6f26b] break-words sm:text-[22px]">{announcement}</p>}
    </header>
  );
}
