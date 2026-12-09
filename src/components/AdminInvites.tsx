import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Copy, KeyRound, ShieldCheck, Ticket } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { untyped } from "@/lib/center-catalog";
import { formatDay } from "@/lib/date-format";
import { formatCode } from "@/lib/invite-codes";
import { generateResetCode } from "@/lib/invite-codes.functions";
import { administrativePermissions, canGrantPermission, type AdministrativePermission } from "@/lib/admin";
import { PLANS } from "@/lib/plans";
import { useI18n } from "@/lib/i18n";

type InviteCodeRow = {
  id: string; code: string; role: "teacher" | "admin" | "student" | "parent";
  plan_id: string | null; plan_days: number | null; admin_permissions: string[] | null; label: string | null;
  created_at: string; expires_at: string; used_at: string | null; used_by_name: string | null;
  used_by_phone: string | null; revoked_at: string | null;
};

const SECTION_LABELS: Record<AdministrativePermission, string> = {
  general_admin: "الإدارة العامة", users: "إدارة المستخدمين والحظر", roles: "إدارة أدوار المستخدمين",
  invites: "أكواد الدعوة", pricing: "إدارة الأسعار والباقات", news: "إدارة الأخبار والتحديثات",
  settings: "إدارة النصوص والإعدادات", subscriptions: "إدارة الاشتراكات والمدد المجانية",
  subjects: "إدارة المواد الدراسية", centers: "إدارة السناتر", messages: "رسائل الإدارة",
  groups: "المجموعات", students: "الطلاب وأولياء الأمور", reports: "التقارير",
};
const GRANTABLE = administrativePermissions.filter((p) => p !== "general_admin");
type ResetRequest = {
  id: string; phone: string; status: string; note: string | null; created_at: string;
  reviewed_at: string | null; person_name: string | null; person_id: string | null; has_account: boolean;
};

const PLAN_IDS = ["starter", "pro", "elite", "center_small", "center", "center_large"] as const;

function planName(id: string | null) {
  const plan = PLANS.find((p) => p.id === id);
  return plan ? plan.ar.name : (id ?? "—");
}

function stateOf(row: { used_at: string | null; revoked_at: string | null; expires_at: string }) {
  if (row.used_at) return "used" as const;
  if (row.revoked_at) return "revoked" as const;
  if (Date.parse(row.expires_at) <= Date.now()) return "expired" as const;
  return "free" as const;
}

async function copy(text: string, ar: boolean) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(ar ? "تم النسخ" : "Copied");
  } catch {
    toast.error(ar ? "انسخ الكود بإيدك" : "Copy it by hand");
  }
}

/** The whole message the admin pastes into his own WhatsApp: the code plus how to use it. */
function resetMessage(name: string | null, code: string, ar: boolean) {
  const who = name ? ` ${name}` : "";
  return ar
    ? `أهلاً${who}. كود استعادة كلمة المرور على ذكاؤبيا سمارت كلاس:\n${formatCode(code)}\n\nالكود بيتستخدم مرة واحدة. ادخل برقم موبايلك، وحط الكود ده في خانة كلمة المرور، وهيطلب منك تحدد كلمة مرور جديدة على طول.`
    : `Hello${who}. Your Zakaa2obia Smart Class password reset code:\n${formatCode(code)}\n\nIt works once. Sign in with your phone number and put this code in the password field; you will be asked to set a new password.`;
}

export function AdminInvites({ isOwner, mine }: { isOwner: boolean; mine: string[] }) {
  const { tr, locale } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const makeReset = useServerFn(generateResetCode);

  const [planId, setPlanId] = useState<string>("starter");
  const [days, setDays] = useState("30");
  const [count, setCount] = useState("1");
  const [note, setNote] = useState("");
  const [fresh, setFresh] = useState<string[]>([]);
  const [sections, setSections] = useState<string[]>([]);
  const [adminCount, setAdminCount] = useState("1");
  const [adminNote, setAdminNote] = useState("");
  const [freshAdmin, setFreshAdmin] = useState<string[]>([]);
  const [resetCodes, setResetCodes] = useState<Record<string, string>>({});
  const [codeFilter, setCodeFilter] = useState<"free" | "used" | "expired" | "revoked" | "all">("free");
  const [codeSearch, setCodeSearch] = useState("");

  const codes = useQuery({
    queryKey: ["admin-invite-codes"],
    queryFn: async () => {
      const { data, error } = await untyped.rpc("admin_invite_codes", {});
      if (error) throw error;
      return (data ?? []) as InviteCodeRow[];
    },
    refetchOnWindowFocus: "always",
  });

  const requests = useQuery({
    queryKey: ["admin-reset-requests"],
    queryFn: async () => {
      const { data, error } = await untyped.rpc("admin_reset_requests", {});
      if (error) throw error;
      return (data ?? []) as ResetRequest[];
    },
    refetchOnWindowFocus: "always",
  });

  const issue = useMutation({
    mutationFn: async () => {
      const { data, error } = await untyped.rpc("issue_teacher_codes", {
        _plan_id: planId,
        _days: Number(days) || 30,
        _count: Number(count) || 1,
        _note: note.trim() || null,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as string[];
    },
    onSuccess: async (made) => {
      setFresh(made);
      setNote("");
      await qc.invalidateQueries({ queryKey: ["admin-invite-codes"] });
      toast.success(ar ? `تم إنشاء ${made.length} كود` : `${made.length} codes created`);
    },
    onError: (e: Error) => toast.error(/plan|days|count/i.test(e.message) ? (ar ? "راجع الباقة والمدة والعدد" : "Check plan, days and count") : (ar ? "تعذّر إنشاء الأكواد" : "Could not create the codes")),
  });

  const issueAdmin = useMutation({
    mutationFn: async () => {
      const { data, error } = await untyped.rpc("issue_admin_codes", {
        _permissions: sections,
        _count: Number(adminCount) || 1,
        _note: adminNote.trim() || null,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as string[];
    },
    onSuccess: async (made) => {
      setFreshAdmin(made);
      setAdminNote("");
      await qc.invalidateQueries({ queryKey: ["admin-invite-codes"] });
      toast.success(ar ? `تم إنشاء ${made.length} كود` : `${made.length} codes created`);
    },
    onError: (e: Error) =>
      toast.error(/sections you hold/i.test(e.message) ? (ar ? "مينفعش تدّي قسم مش معاك" : "You cannot grant a section you do not hold")
        : /at least one/i.test(e.message) ? (ar ? "اختار قسم واحد على الأقل" : "Pick at least one section")
        : /general admin/i.test(e.message) ? (ar ? "الإدارة العامة مالهاش كود" : "General administration has no code")
        : (ar ? "تعذّر إنشاء الأكواد" : "Could not create the codes")),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untyped.rpc("revoke_invite_code", { _id: id });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin-invite-codes"] });
      toast.success(ar ? "تم إلغاء الكود" : "Code revoked");
    },
    onError: () => toast.error(ar ? "تعذّر إلغاء الكود" : "Could not revoke"),
  });

  const reset = useMutation({
    mutationFn: (requestId: string) => makeReset({ data: { requestId } }),
    onSuccess: async (result, requestId) => {
      setResetCodes((prev) => ({ ...prev, [requestId]: result.code }));
      await qc.invalidateQueries({ queryKey: ["admin-reset-requests"] });
      toast.success(ar ? "اتعمل كود استعادة. ابعتهوله على واتساب." : "Reset code created.");
    },
    onError: (e: Error) =>
      toast.error(/no_account/i.test(e.message) ? (ar ? "الرقم ده مش متسجل عندنا" : "That phone has no account") : (ar ? "تعذّر إنشاء كود الاستعادة" : "Could not create the reset code")),
  });

  const stateLabel = (s: ReturnType<typeof stateOf>) =>
    s === "used" ? tr("مستخدم") : s === "revoked" ? tr("ملغي") : s === "expired" ? tr("منتهي") : tr("متاح");
  const stateClass = (s: ReturnType<typeof stateOf>) =>
    s === "free" ? "bg-success/15 text-success" : s === "used" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground";

  const pending = (requests.data ?? []).filter((r) => r.status === "pending");

  // Codes list: newest 300 come from admin_invite_codes(); the filter and search run on those rows.
  const allCodes = codes.data ?? [];
  const codeCounts = {
    free: allCodes.filter((r) => stateOf(r) === "free").length,
    used: allCodes.filter((r) => stateOf(r) === "used").length,
    expired: allCodes.filter((r) => stateOf(r) === "expired").length,
    revoked: allCodes.filter((r) => stateOf(r) === "revoked").length,
    all: allCodes.length,
  };
  const bare = (s: string) => s.replace(/[^0-9a-zA-Z]/g, "").toUpperCase();
  const needle = codeSearch.trim().toLowerCase();
  const visibleCodes = allCodes.filter((row) => {
    if (codeFilter !== "all" && stateOf(row) !== codeFilter) return false;
    if (!needle) return true;
    return bare(row.code).includes(bare(needle))
      || (row.label ?? "").toLowerCase().includes(needle)
      || (row.used_by_name ?? "").toLowerCase().includes(needle);
  });

  return (
    <div className="space-y-8">
      <section className="surface p-5">
        <h2 className="mb-1 flex items-center gap-2 font-semibold"><Ticket className="size-4" /> {tr("أكواد المعلمين")}</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          {tr("كل كود بيفتح حساب معلم واحد، مرة واحدة، وبالباقة والمدة اللي بتختارها. الكود بيبدأ يتحسب من لحظة تسجيل المعلم.")}
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">{tr("الباقة")}
            <select className="mt-1 block rounded-md border border-input bg-background p-2" value={planId} onChange={(e) => setPlanId(e.target.value)}>
              {PLANS.filter((p) => (PLAN_IDS as readonly string[]).includes(p.id)).map((p) => (
                <option key={p.id} value={p.id}>{p.ar.name}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">{tr("المدة (يوم)")}
            <Input className="mt-1 w-24" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
          </label>
          <label className="text-sm">{tr("عدد الأكواد")}
            <Input className="mt-1 w-20" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
          </label>
          <label className="min-w-40 flex-1 text-sm">{tr("ملاحظة (اختياري)")}
            <Input className="mt-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr("اسم المعلم أو المصدر")} />
          </label>
          <Button onClick={() => issue.mutate()} disabled={issue.isPending}>{tr("أنشئ الأكواد")}</Button>
        </div>
        {fresh.length > 0 && (
          <div className="mt-4 rounded-xl border border-primary/40 bg-primary/5 p-4">
            <p className="mb-2 text-sm font-bold">{tr("الأكواد الجديدة — انسخها وابعتها للمعلم")}</p>
            <ul className="flex flex-wrap gap-2">
              {fresh.map((c) => (
                <li key={c}>
                  <button type="button" onClick={() => copy(formatCode(c), ar)} className="flex items-center gap-2 rounded-lg bg-background px-3 py-1 font-mono text-sm" dir="ltr">
                    {formatCode(c)} <Copy className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-5 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {([["free", "متاح"], ["used", "مستخدم"], ["expired", "منتهي"], ["revoked", "ملغي"], ["all", "الكل"]] as const).map(([key, label]) => (
              <button key={key} type="button" onClick={() => setCodeFilter(key)} aria-pressed={codeFilter === key}
                className={"rounded-full border px-3 py-1 text-xs font-bold transition-colors " + (codeFilter === key ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
                {tr(label)} <span className="opacity-70">({codeCounts[key]})</span>
              </button>
            ))}
            <Input className="ms-auto w-full sm:w-64" value={codeSearch} onChange={(e) => setCodeSearch(e.target.value)} placeholder={tr("ابحث بالكود أو الملاحظة أو اسم من استخدمه")} />
          </div>
          {codes.isPending && <p role="status">{tr("جارٍ التحميل…")}</p>}
          {visibleCodes.map((row) => {
            const s = stateOf(row);
            return (
              <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono" dir="ltr">{formatCode(row.code)}</span>
                  {row.role === "admin" ? (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">
                      {tr("مدير")} · {(row.admin_permissions ?? []).map((p) => SECTION_LABELS[p as AdministrativePermission] ?? p).join(" · ")}
                    </span>
                  ) : (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{planName(row.plan_id)} · {row.plan_days} {tr("يوم")}</span>
                  )}
                  <span className={`rounded-full px-2 py-0.5 text-xs ${stateClass(s)}`}>{stateLabel(s)}</span>
                  <span className="text-muted-foreground">{formatDay(row.created_at, ar)}</span>
                  {row.used_at && <span className="text-muted-foreground">{row.used_by_name ?? "—"} {row.used_by_phone ? `· ${row.used_by_phone}` : ""}</span>}
                  {row.label && <span className="text-muted-foreground">· {row.label}</span>}
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => copy(formatCode(row.code), ar)}><Copy className="size-3" /></Button>
                  {s === "free" && <Button size="sm" variant="destructive" disabled={revoke.isPending} onClick={() => revoke.mutate(row.id)}>{tr("إلغاء")}</Button>}
                </div>
              </div>
            );
          })}
          {codes.data && !allCodes.length && <p className="text-muted-foreground">{tr("لسه مفيش أكواد.")}</p>}
          {codes.data && allCodes.length > 0 && !visibleCodes.length && <p className="text-muted-foreground">{tr("مفيش أكواد مطابقة للفلتر ده.")}</p>}
        </div>
      </section>

      <section className="surface p-5">
        <h2 className="mb-1 flex items-center gap-2 font-semibold"><ShieldCheck className="size-4" /> {tr("أكواد المديرين")}</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          {tr("كود المدير بيفتح حساب مدير من أول لحظة، بالأقسام اللي بتعلمها بس، من غير دور معلم ومن غير باقة. الإدارة العامة مالهاش كود — دي بتتدي من تاب المستخدمين والأدوار وبالowner بس.")}
        </p>
        <div className="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {GRANTABLE.map((permission) => {
            const on = sections.includes(permission);
            return (
              <label key={permission} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!canGrantPermission(isOwner, mine, permission)}
                  onChange={(e) => setSections((prev) => (e.target.checked ? [...prev, permission] : prev.filter((p) => p !== permission)))}
                />
                <span className={canGrantPermission(isOwner, mine, permission) ? "" : "text-muted-foreground"}>{SECTION_LABELS[permission]}</span>
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">{tr("عدد الأكواد")}
            <Input className="mt-1 w-20" inputMode="numeric" value={adminCount} onChange={(e) => setAdminCount(e.target.value)} />
          </label>
          <label className="min-w-40 flex-1 text-sm">{tr("ملاحظة (اختياري)")}
            <Input className="mt-1" value={adminNote} onChange={(e) => setAdminNote(e.target.value)} placeholder={tr("اسم المدير")} />
          </label>
          <Button onClick={() => issueAdmin.mutate()} disabled={issueAdmin.isPending || !sections.length}>{tr("أنشئ الأكواد")}</Button>
        </div>
        {freshAdmin.length > 0 && (
          <div className="mt-4 rounded-xl border border-primary/40 bg-primary/5 p-4">
            <p className="mb-2 text-sm font-bold">{tr("أكواد المديرين الجديدة")}</p>
            <ul className="flex flex-wrap gap-2">
              {freshAdmin.map((c) => (
                <li key={c}>
                  <button type="button" onClick={() => copy(formatCode(c), ar)} className="flex items-center gap-2 rounded-lg bg-background px-3 py-1 font-mono text-sm" dir="ltr">
                    {formatCode(c)} <Copy className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className="surface p-5">
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <KeyRound className="size-4" /> {tr("طلبات استعادة كلمة المرور")}
          {pending.length > 0 && <span className="rounded-full bg-destructive px-2 py-0.5 text-xs font-bold text-white">{pending.length}</span>}
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">
          {tr("اللي نسى كلمة المرور بيكتب رقمه في شاشة الدخول. هنا بتعمل له كود استعادة مرة واحدة، وتبعتهوله على واتساب، وهو يدخل بيه ويغيّر كلمة المرور.")}
        </p>
        <div className="space-y-2">
          {requests.isPending && <p role="status">{tr("جارٍ التحميل…")}</p>}
          {(requests.data ?? []).map((row) => (
            <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono" dir="ltr">{row.phone}</span>
                <span>{row.person_name ?? tr("رقم غير مسجل")}</span>
                <span className="text-muted-foreground">{formatDay(row.created_at, ar)}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs ${row.status === "pending" ? "bg-destructive/15 text-destructive" : "bg-muted text-muted-foreground"}`}>
                  {row.status === "pending" ? tr("بانتظار") : row.status === "approved" ? tr("تم") : tr("مرفوض")}
                </span>
                {resetCodes[row.id] && (
                  <>
                    <button type="button" onClick={() => copy(resetCodes[row.id] ?? "", ar)} className="flex items-center gap-2 rounded-lg bg-primary/10 px-3 py-1 font-mono text-sm" dir="ltr">
                      {formatCode(resetCodes[row.id] ?? "")} <Copy className="size-3" />
                    </button>
                    <Button size="sm" variant="outline" onClick={() => copy(resetMessage(row.person_name, resetCodes[row.id] ?? "", ar), ar)}>
                      {tr("انسخ الرسالة")}
                    </Button>
                  </>
                )}
              </div>
              {row.status === "pending" && (
                <Button size="sm" disabled={reset.isPending || !row.has_account} onClick={() => reset.mutate(row.id)}>
                  {row.has_account ? tr("كود استعادة") : tr("رقم غير مسجل")}
                </Button>
              )}
            </div>
          ))}
          {requests.data && !requests.data.length && <p className="text-muted-foreground">{tr("مفيش طلبات.")}</p>}
        </div>
      </section>
    </div>
  );
}
