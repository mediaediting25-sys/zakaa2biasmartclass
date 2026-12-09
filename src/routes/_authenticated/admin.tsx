import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Ban, Copy, RotateCcw, ShieldCheck, Users, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AdminGroups } from "@/components/AdminGroups";
import { AssistantManager } from "@/components/AssistantManager";
import { AdminInvites } from "@/components/AdminInvites";
import { AdminPeople } from "@/components/AdminPeople";
import { AdminReports } from "@/components/AdminReports";
import { OwnerOverview } from "@/components/OwnerOverview";
import { PendingCleanupButton } from "@/components/PendingCleanupButton";
import { PlatformEditors } from "@/components/PlatformEditors";
import { SubscriptionManager } from "@/components/SubscriptionManager";
import { SubjectManager } from "@/components/SubjectManager";
import { CenterManager } from "@/components/CenterManager";
import { MessagesManager } from "@/components/MessagesManager";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSession } from "@/hooks/useSession";
import { supabase } from "@/integrations/supabase/client";
import { administrativePermissions, canUseAdminSection, canGrantPermission, canManageBlock, canManageRoles, managedRoles, type AdministrativePermission } from "@/lib/admin";
import { zekoUi } from "@/lib/assistant";
import { untyped } from "@/lib/center-catalog";
import { deleteAccount, setAccountBlocked } from "@/lib/admin.functions";
import { useI18n } from "@/lib/i18n";

type AdminAccountRow = {
  user_id: string; full_name: string | null; email: string | null; phone: string | null;
  roles: string[]; is_owner: boolean; is_blocked: boolean;
};

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [
    { title: "إدارة المنصة — ذكاؤبيا سمارت كلاس" },
    { name: "description", content: "إدارة مستخدمي ذكاؤبيا سمارت كلاس وصلاحيات مديري المنصة وحظر الحسابات." },
    { property: "og:title", content: "إدارة المنصة — ذكاؤبيا سمارت كلاس" },
    { property: "og:description", content: "إدارة المستخدمين والأدوار وصلاحيات الإدارة وحظر الحسابات." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: AdminPage,
});

function AdminPage() {
  const { tr, locale } = useI18n();
  const zeko = zekoUi[locale];
  const { user } = useSession();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [tab, setTab] = useState("overview");
  const [settingsTab, setSettingsTab] = useState<"texts" | "zeko">("texts");
  const [roleEditor, setRoleEditor] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<AdminAccountRow | null>(null);
  const [deleteMsg, setDeleteMsg] = useState<string | null>(null);
  const removeAccount = useServerFn(deleteAccount);
  const updateBlock = useServerFn(setAccountBlocked);
  const labels = { admin: tr("مدير"), teacher: tr("معلم"), student: tr("طالب"), parent: tr("ولي أمر") };
  const sectionLabels: Record<AdministrativePermission, string> = {
    general_admin: tr("الإدارة العامة"), users: tr("إدارة المستخدمين والحظر"), roles: tr("إدارة أدوار المستخدمين"), invites: tr("أكواد الدعوة"),
    pricing: tr("إدارة الأسعار والباقات"), news: tr("إدارة الأخبار والتحديثات"),
    settings: tr("إدارة النصوص والإعدادات"), subscriptions: tr("إدارة الاشتراكات والمدد المجانية"),
    subjects: tr("إدارة المواد الدراسية"), centers: tr("إدارة السناتر"), messages: tr("رسائل الإدارة"),
    groups: tr("المجموعات"), students: tr("الطلاب وأولياء الأمور"), reports: tr("التقارير"),
  };
  const access = useQuery({ queryKey: ["admin-access", user?.id], refetchInterval: 5_000, refetchOnWindowFocus: "always", queryFn: async () => {
    const { data, error } = await supabase.rpc("is_platform_owner");
    if (error) throw error;
    return data;
  } });
  const permissions = useQuery({ queryKey: ["admin-permissions", user?.id], enabled: !!user, refetchInterval: 5_000, refetchOnWindowFocus: "always", queryFn: async () => {
    const { data, error } = await supabase.from("admin_permissions").select("user_id, permission");
    if (error) throw error;
    return data ?? [];
  } });
  const mine = (permissions.data ?? []).filter(p => p.user_id === user?.id).map(p => p.permission);
  const visibleSections = administrativePermissions.filter(p => canUseAdminSection(access.data === true, mine, p));
  // Requests waiting for an admin: renewals plus extra-credit requests, shown as a badge on the tab.
  const pendingRequests = useQuery({ queryKey: ["admin-pending", user?.id], enabled: !!user && visibleSections.includes("subscriptions"), refetchInterval: 60_000, queryFn: async () => {
    const { data, error } = await (supabase as unknown as { rpc: (fn: string) => Promise<{ data: { renewals?: number; topups?: number } | null; error: { message: string } | null }> }).rpc("my_admin_pending");
    if (error) throw error;
    return { renewals: data?.renewals ?? 0, topups: data?.topups ?? 0 };
  } });
  const pendingTotal = (pendingRequests.data?.renewals ?? 0) + (pendingRequests.data?.topups ?? 0);
  // Reset requests waiting for an invite admin, shown as a badge on the codes tab.
  const pendingInvites = useQuery({ queryKey: ["admin-invites-pending", user?.id], enabled: !!user && visibleSections.includes("invites"), refetchInterval: 60_000, queryFn: async () => {
    const { data, error } = await untyped.rpc("my_admin_invites_pending", {});
    if (error) throw error;
    return Number(data ?? 0);
  } });
  const manageUsers = !permissions.isError && canUseAdminSection(access.data === true, mine, "users");
  const manageRoles = !permissions.isError && canUseAdminSection(access.data === true, mine, "roles");
  const users = useQuery({ queryKey: ["admin-users", user?.id], enabled: manageUsers || manageRoles, retry: false, queryFn: async () => {
    const { data, error } = await supabase.rpc("admin_list_accounts");
    if (error) throw error;
    return data;
  } });
  const sections = useMutation({ mutationFn: async (value: { id: string; permission: AdministrativePermission; grant: boolean }) => {
    const { error } = await supabase.rpc("set_admin_permission", { _user_id: value.id, _permission: value.permission, _grant: value.grant });
    if (error) throw error;
  }, onSuccess: async () => {
    await qc.invalidateQueries({ queryKey: ["admin-permissions"] });
    toast.success(tr("تم حفظ الصلاحيات"));
  }, onError: () => toast.error(tr("تعذر حفظ الأقسام الإدارية")) });
  const change = useMutation({ mutationFn: async (value: { id: string; role: typeof managedRoles[number]; grant: boolean }) => {
    const { error } = await supabase.rpc("admin_set_role", { _user_id: value.id, _role: value.role, _grant: value.grant });
    if (error) throw error;
  }, onSuccess: async () => {
    await qc.invalidateQueries({ queryKey: ["admin-users"] });
    await qc.invalidateQueries({ queryKey: ["my-role"] });
    await qc.invalidateQueries({ queryKey: ["admin-permissions"] });
    toast.success(tr("تم حفظ الصلاحيات"));
  }, onError: () => toast.error(tr("تعذر تغيير الصلاحية؛ تحقق من صلاحياتك واحتفاظ المستخدم بدور واحد على الأقل")) });
  const blocking = useMutation({
    mutationFn: (value: { id: string; blocked: boolean }) => updateBlock({ data: { userId: value.id, blocked: value.blocked } }),
    onSuccess: async (result) => {
      await qc.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success(tr(result.blocked ? "تم حظر المستخدم وإخراجه من المنصة" : "تم إلغاء حظر المستخدم"));
    },
    onError: () => toast.error(tr("تعذر تغيير حالة الحظر")),
  });
  const deleting = useMutation({
    mutationFn: (userId: string) => removeAccount({ data: { userId } }),
    onSuccess: async (result) => {
      if (result.ok && result.phase === "cleaned") {
        setToDelete(null);
        setDeleteMsg(null);
        await qc.invalidateQueries({ queryKey: ["admin-users"] });
        toast.success(tr("تم حذف الحساب نهائيًا"));
        return;
      }
      if (result.ok && result.phase === "needs_storage_review") {
        setDeleteMsg(tr("الحساب عنده ملفات مرفوعة، فلازم مراجعة قبل الحذف. محصلش أي تغيير."));
        return;
      }
      if (result.ok) {
        setDeleteMsg(tr("بدأ الحذف ولسه مكملش. جرّب تاني بعد شوية، أو من زرار «تنظيف المعلّق» فوق."));
        return;
      }
      const reasons: Record<string, string> = {
        owner: "حساب مالك المنصة مش بيتحذف.",
        admin_needs_owner: "حذف حساب مدير يحتاج مالك المنصة نفسه.",
        has_courses: "الحساب عنده مقررات. انقلها أو امسحها الأول، أو استخدم «حظر». ",
        has_classes: "الحساب عنده فصول. انقلها أو امسحها الأول، أو استخدم «حظر». ",
        has_audit_links: "الحساب مسجل في سجلات اشتراكات أو مراجعات، فمينفعش يتحذف. استخدم «حظر». ",
        self: "مش ممكن تحذف حسابك انت.",
        not_found: "الحساب مش موجود خلاص.",
        forbidden: "الحذف للمالك والمدير العام بس.",
        disabled: "الحذف مش مفعّل في إعدادات المنصة دلوقتي.",
        failed: "تعذر الحذف. حاول تاني.",
      };
      setDeleteMsg(tr(reasons[result.reason] ?? "تعذر الحذف. حاول تاني."));
    },
    onError: () => setDeleteMsg(tr("تعذر الحذف. حاول تاني.")),
  });
  const accounts = (users.data ?? []) as AdminAccountRow[];
  const canDeleteAccounts = access.data === true || mine.includes("general_admin");
  const rows = accounts.filter(u => `${u.full_name ?? ""} ${u.email ?? ""} ${u.phone ?? ""}`.toLowerCase().includes(search.toLowerCase()) && (filter === "all" || u.roles.includes(filter)));
  // One tap to copy: the admin pastes the number straight into WhatsApp.
  const copyPhone = async (phone: string | null) => {
    if (!phone) return;
    try { await navigator.clipboard.writeText(phone); toast.success(tr("تم نسخ الرقم")); }
    catch { toast.error(tr("انسخ الرقم بإيدك")); }
  };

  const ready = !access.isPending && !access.isError && !permissions.isPending && !permissions.isError && !!user;
  const tabs: { id: string; label: string }[] = !ready ? [] : [
    ...(canUseAdminSection(access.data === true, mine, "general_admin") ? [{ id: "overview", label: tr("نظرة عامة") }] : []),
    ...(visibleSections.includes("groups") ? [{ id: "groups", label: tr("المجموعات") }] : []),
    ...(visibleSections.includes("students") ? [{ id: "students", label: tr("الطلاب وأولياء الأمور") }] : []),
    ...(visibleSections.includes("reports") ? [{ id: "reports", label: tr("التقارير") }] : []),
    ...(manageUsers || manageRoles ? [{ id: "users", label: tr("المستخدمون والأدوار") }] : []),
    ...(visibleSections.includes("invites") ? [{ id: "invites", label: tr("أكواد الدعوة") }] : []),
    ...(visibleSections.includes("pricing") ? [{ id: "pricing", label: tr("الأسعار والباقات") }] : []),
    ...(visibleSections.includes("subscriptions") ? [{ id: "subscriptions", label: tr("الاشتراكات") }] : []),
    ...(visibleSections.includes("news") ? [{ id: "news", label: tr("الأخبار والتحديثات") }] : []),
    ...(visibleSections.includes("settings") ? [{ id: "settings", label: tr("النصوص والإعدادات") }] : []),
    ...(visibleSections.includes("subjects") ? [{ id: "subjects", label: tr("المواد الدراسية") }] : []),
    ...(visibleSections.includes("centers") ? [{ id: "centers", label: tr("السناتر") }] : []),
    ...(visibleSections.includes("messages") ? [{ id: "messages", label: tr("رسائل الإدارة") }] : []),
  ];
  const activeTab = tabs.some(t => t.id === tab) ? tab : tabs[0]?.id;

  return <AppShell title={tr("إدارة المنصة")} homeTo={access.data ? "/admin" : "/teacher"}>
    <PendingCleanupButton />
    {access.isError || permissions.isError ? <p role="alert" className="text-destructive">{tr("تعذر تحميل الصلاحيات")}</p> : access.isPending || permissions.isPending ? <p role="status">{tr("جارٍ التحميل…")}</p> : !(manageUsers || manageRoles) ? (tabs.length === 1 && tabs[0]?.id === "overview" ? null : <>
      <p>{tr("لم يُمنح حسابك صلاحية إدارة المستخدمين أو الأدوار")}</p>
      <ul className="mt-4 space-y-2">{visibleSections.map(p => <li key={p}>{sectionLabels[p]}</li>)}</ul>
      
    </>) : null}
    {ready && tabs.length > 0 && <div role="tablist" className="mb-6 mt-2 flex flex-nowrap gap-2 overflow-x-auto border-b border-border sm:flex-wrap sm:overflow-visible">
      {tabs.map(t => <button key={t.id} type="button" role="tab" aria-selected={activeTab === t.id} onClick={() => setTab(t.id)} className={"shrink-0 whitespace-nowrap rounded-t-xl px-4 py-3 text-sm font-bold transition-colors sm:px-5 " + (activeTab === t.id ? "border-b-2 border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>{t.label}{t.id === "subscriptions" && pendingTotal > 0 && <span className="ms-2 inline-block rounded-full bg-destructive px-2 py-0.5 text-xs font-bold text-white">{pendingTotal}</span>}{t.id === "invites" && (pendingInvites.data ?? 0) > 0 && <span className="ms-2 inline-block rounded-full bg-destructive px-2 py-0.5 text-xs font-bold text-white">{pendingInvites.data}</span>}</button>)}
    </div>}
    {ready && tabs.some(t => t.id === "overview") && <div className={activeTab === "overview" ? "" : "hidden"}><OwnerOverview /></div>}
    {ready && user && visibleSections.includes("groups") && <div className={activeTab === "groups" ? "" : "hidden"}><AdminGroups userId={user.id} /></div>}
    {ready && user && visibleSections.includes("students") && <div className={activeTab === "students" ? "" : "hidden"}><AdminPeople userId={user.id} /></div>}
    {ready && user && visibleSections.includes("reports") && <div className={activeTab === "reports" ? "" : "hidden"}><AdminReports userId={user.id} /></div>}
    {ready && (manageUsers || manageRoles) && <div className={activeTab === "users" ? "" : "hidden"}>
      {users.isPending ? <p role="status">{tr("جارٍ التحميل…")}</p> : users.isError ? <p role="alert" className="text-destructive">{tr("هذه الصفحة متاحة لمديري المنصة فقط")}</p> : <>
      <div className="admin-stats surface mb-6 flex flex-wrap gap-6 p-5">
        <div className="flex items-center gap-3"><Users className="text-primary" /><span>{tr("المستخدمون")}: <b>{users.data.length}</b></span></div>
        <div className="flex items-center gap-3"><ShieldCheck className="text-success" /><span>{tr("مديرو المنصة")}: <b>{users.data.filter(u => u.roles.includes("admin")).length}</b></span></div>
        {access.data && <span className="font-bold text-primary">{tr("مالك المنصة")}</span>}
      </div>
      <div className="admin-toolbar surface mb-6 flex flex-wrap gap-3 p-3">
        <label className="relative min-w-0 flex-1"><Search className="absolute start-3 top-3 size-4 text-muted-foreground" /><Input className="ps-10" aria-label={tr("البحث بالاسم أو البريد أو الموبايل")} placeholder={tr("البحث بالاسم أو البريد أو الموبايل")} value={search} onChange={e => setSearch(e.target.value)} /></label>
        <select aria-label={tr("الصلاحية")} className="rounded-md border border-input px-3" value={filter} onChange={e => setFilter(e.target.value)}><option value="all">{tr("الكل")}</option>{managedRoles.map(r => <option key={r} value={r}>{labels[r]}</option>)}</select>
      </div>
      <div className="space-y-3">{rows.map(u => <article key={u.user_id} className="admin-user-row surface flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="min-w-0">
          <h2 className="font-semibold">{u.full_name || tr("مستخدم")}{u.is_owner && <span className="ms-3 text-sm text-primary">{tr("مالك المنصة")}</span>}{u.is_blocked && <span className="ms-3 text-sm text-destructive">{tr("محظور")}</span>}</h2>
          <p dir="ltr" className="break-all text-sm text-muted-foreground">{u.email}</p>
          <p className="mt-1 flex items-center gap-1 text-sm text-muted-foreground">
            <span dir="ltr" className="font-mono">{u.phone || tr("بدون رقم")}</span>
            {u.phone && <button type="button" onClick={() => copyPhone(u.phone)} aria-label={tr("نسخ رقم الموبايل")} title={tr("نسخ رقم الموبايل")}
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><Copy className="size-3.5" /></button>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {u.roles.length
            ? u.roles.map(role => <span key={role} className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary">{labels[role as keyof typeof labels] ?? role}</span>)
            : <span className="text-xs text-muted-foreground">{tr("بدون دور")}</span>}
          {manageRoles && <Button size="sm" variant="outline" aria-expanded={roleEditor === u.user_id} onClick={() => setRoleEditor(roleEditor === u.user_id ? null : u.user_id)}>{tr("تعديل الأدوار")}</Button>}
          {manageUsers && user && canManageBlock(access.data === true, user.id, u) && <Button
            size="sm"
            variant={u.is_blocked ? "outline" : "destructive"}
            disabled={blocking.isPending || change.isPending}
            onClick={() => {
              if (window.confirm(tr(u.is_blocked ? "تأكيد إلغاء حظر هذا المستخدم؟" : "تأكيد حظر هذا المستخدم وإخراجه من المنصة؟"))) {
                blocking.mutate({ id: u.user_id, blocked: !u.is_blocked });
              }
            }}
          >
            {u.is_blocked ? <RotateCcw className="size-4" /> : <Ban className="size-4" />}
            {tr(u.is_blocked ? "إلغاء الحظر" : "حظر")}
          </Button>}
          {canDeleteAccounts && user && u.user_id !== user.id && !u.is_owner && <Button
            size="sm"
            variant="outline"
            className="text-destructive"
            disabled={deleting.isPending || blocking.isPending}
            onClick={() => { setDeleteMsg(null); setToDelete(u); }}
          >
            <Trash2 className="size-4" />
            {tr("حذف")}
          </Button>}
        </div>
        {manageRoles && roleEditor === u.user_id && <div className="flex w-full flex-wrap items-center gap-2 border-t border-border pt-3">
          <span className="text-sm font-semibold">{tr("الأدوار")}</span>
          {managedRoles.map(role => {
            const granted = u.roles.includes(role);
            return <Button key={role} size="sm" variant={granted ? "default" : "outline"} aria-pressed={granted} disabled={change.isPending || blocking.isPending || sections.isPending || !canManageRoles(access.data === true, u, role, mine.includes("general_admin")) || (granted && u.roles.length === 1)} onClick={() => {
              if (window.confirm(tr("تأكيد تغيير صلاحيات هذا المستخدم؟"))) change.mutate({ id: u.user_id, role, grant: !granted });
            }}>{labels[role]}</Button>;
          })}
        </div>}
        {(access.data || mine.includes("general_admin")) && u.roles.includes("admin") && !u.is_owner && <fieldset className="w-full border-t border-border pt-4">
          <legend className="px-2 text-sm font-semibold">{tr("الأقسام الإدارية")}</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{administrativePermissions.map(permission => {
            const granted = permissions.data?.some(p => p.user_id === u.user_id && p.permission === permission) === true;
            return <label key={permission} className="flex min-w-0 items-start gap-2 text-sm">
              <Checkbox checked={granted} disabled={sections.isPending || change.isPending || !canGrantPermission(access.data === true, mine, permission)} onCheckedChange={checked => {
                if (window.confirm(tr("تأكيد تغيير القسم الإداري لهذا المدير؟"))) sections.mutate({ id: u.user_id, permission, grant: checked === true });
              }} /><span>{sectionLabels[permission]}</span>
            </label>;
          })}</div>
        </fieldset>}
      </article>)}</div>
      {!rows.length && <p className="py-8 text-muted-foreground">{tr("لا توجد نتائج")}</p>}
    </>}
    </div>}
    {ready && user && visibleSections.includes("invites") && <div className={activeTab === "invites" ? "" : "hidden"}><AdminInvites isOwner={access.data === true} mine={mine} /></div>}
    {ready && user && visibleSections.includes("pricing") && <div className={activeTab === "pricing" ? "" : "hidden"}><PlatformEditors sections={["pricing"]} userId={user.id} /></div>}
    {ready && user && visibleSections.includes("subscriptions") && <div className={activeTab === "subscriptions" ? "" : "hidden"}><SubscriptionManager userId={user.id} /></div>}
    {ready && user && visibleSections.includes("news") && <div className={activeTab === "news" ? "" : "hidden"}><PlatformEditors sections={["news"]} userId={user.id} /></div>}
    {ready && user && visibleSections.includes("settings") && <div className={activeTab === "settings" ? "" : "hidden"}>
      <div role="tablist" aria-label={tr("إدارة النصوص والإعدادات")} className="mb-6 flex flex-nowrap gap-2 overflow-x-auto border-b border-border">
        {([["texts", zeko.siteTextsTab], ["zeko", zeko.settingsTab]] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={settingsTab === id} onClick={() => setSettingsTab(id)} className={"shrink-0 whitespace-nowrap rounded-t-xl px-4 py-2.5 text-sm font-bold transition-colors " + (settingsTab === id ? "border-b-2 border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>{label}</button>)}
      </div>
      <div className={settingsTab === "texts" ? "" : "hidden"}><PlatformEditors sections={["settings"]} userId={user.id} /></div>
      <div className={settingsTab === "zeko" ? "" : "hidden"}><AssistantManager userId={user.id} /></div>
    </div>}
    {ready && user && visibleSections.includes("subjects") && <div className={activeTab === "subjects" ? "" : "hidden"}><SubjectManager userId={user.id} /></div>}
    {ready && user && visibleSections.includes("centers") && <div className={activeTab === "centers" ? "" : "hidden"}><CenterManager userId={user.id} /></div>}
    {ready && user && visibleSections.includes("messages") && <div className={activeTab === "messages" ? "" : "hidden"}><MessagesManager userId={user.id} /></div>}
    <Dialog open={!!toDelete} onOpenChange={(open) => { if (!open) { setToDelete(null); setDeleteMsg(null); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("حذف الحساب نهائيًا")}</DialogTitle>
          <DialogDescription>{toDelete ? `${toDelete.full_name || tr("مستخدم")}${toDelete.phone ? ` · ${toDelete.phone}` : ""}` : ""}</DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{tr("الحذف نهائي ومش هينفع ترجعه: الحساب هيتقفل، ويتشال من الدخول والبروفايل والأدوار، وبيتسجل في سجل المغادرين. الحسابات اللي عليها مقررات أو فصول أو سجلات مش هتتحذف، وهنقولك السبب — استخدم «حظر» بدلها.")}</p>
        {deleteMsg && <p role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{deleteMsg}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => { setToDelete(null); setDeleteMsg(null); }}>{tr("إلغاء")}</Button>
          <Button variant="destructive" disabled={deleting.isPending} onClick={() => toDelete && deleting.mutate(toDelete.user_id)}>{tr("حذف نهائي")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </AppShell>;
}
