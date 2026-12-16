import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Copy, Ticket } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { untyped } from "@/lib/center-catalog";
import { formatDay } from "@/lib/date-format";
import { formatCode } from "@/lib/invite-codes";
import { useI18n } from "@/lib/i18n";

/** أقصى عدد أكواد في الطلب الواحد. قاعدة البيانات بتقبل لحد 100، والواجهة بتقف عند 50. */
const MAX_CODES = 50;

/** عدد صحيح من 1 لـ50: الكسر بياخد الجزء الصحيح، والحروف والسالب بيتشالوا، وأكبر من 50 بيرجع 50. */
export function clampCodeCount(raw: string) {
  const latin = raw.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  const whole = latin.split(/[.,٫]/)[0] ?? "";
  const digits = whole.replace(/[^\d]/g, "");
  if (!digits) return "";
  return String(Math.min(Math.max(Number(digits), 1), MAX_CODES));
}

type GroupCode = {
  id: string; code: string; role: "student" | "parent"; group_name: string | null; label: string | null; created_at: string;
  expires_at: string; used_at: string | null; used_by_name: string | null; used_by_phone: string | null; revoked_at: string | null;
  paired_code_id: string | null; student_id: string | null; student_name: string | null; used_by: string | null;
};

/**
 * Teacher view: one single-use code per student, tied to a course and a group.
 * A student who already has an account uses a fresh code from the new group to move, so the
 * teacher issues a new one instead of reusing an old code.
 */
export function InviteCodes({ courseId }: { courseId: string }) {
  const { tr, locale } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const [groupId, setGroupId] = useState("");
  const [count, setCount] = useState("1");
  const [label, setLabel] = useState("");
  const [fresh, setFresh] = useState<string[]>([]);

  const groups = useQuery({
    queryKey: ["course-invite-groups", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("course_groups").select("id, name").eq("course_id", courseId).order("position");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
  });

  const codes = useQuery({
    queryKey: ["course-invite-codes", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.rpc("course_invite_codes", { _course_id: courseId });
      if (error) throw error;
      return (data ?? []) as GroupCode[];
    },
    refetchOnWindowFocus: "always",
  });

  const issue = useMutation({
    mutationFn: async () => {
      const { data, error } = await untyped.rpc("issue_group_codes", {
        _course_id: courseId,
        _group_id: groupId || null,
        _count: Math.min(Math.max(Math.trunc(Number(count)) || 1, 1), MAX_CODES),
        _label: label.trim() || null,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as string[];
    },
    onSuccess: async (made) => {
      setFresh(made);
      setLabel("");
      await qc.invalidateQueries({ queryKey: ["course-invite-codes", courseId] });
      toast.success(ar ? `تم إنشاء ${made.length} كود` : `${made.length} codes created`);
    },
    onError: (e: Error) =>
      toast.error(/group/i.test(e.message) ? (ar ? "اختار مجموعة أول" : "Pick a group first") : (ar ? "تعذّر إنشاء الأكواد" : "Could not create codes")),
  });

  /** كود ولي أمر إضافي لطالب مسجل بالفعل — المعلم بس. */
  const extraParent = useMutation({
    mutationFn: async (studentId: string) => {
      const { data, error } = await untyped.rpc("issue_course_parent_code", { _course_id: courseId, _student_id: studentId });
      if (error) throw new Error(error.message);
      return data as string;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["course-invite-codes", courseId] });
      toast.success(ar ? "اتعمل كود ولي أمر إضافي" : "Extra parent code created");
    },
    onError: (e: Error) =>
      toast.error(/enough/i.test(e.message)
        ? (ar ? "فيه كودين ولي أمر متاحين بالفعل — استخدمهم أو الغِيهم الأول." : "Two unused parent codes already")
        : (ar ? "تعذّر إنشاء كود ولي الأمر" : "Could not create a parent code")),
  });

  const revoke = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untyped.rpc("revoke_invite_code", { _id: id });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["course-invite-codes", courseId] });
      toast.success(ar ? "تم إلغاء الكود" : "Code revoked");
    },
    onError: () => toast.error(ar ? "تعذّر إلغاء الكود" : "Could not revoke"),
  });

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(ar ? "تم النسخ" : "Copied");
    } catch {
      toast.error(ar ? "انسخ الكود بإيدك" : "Copy it by hand");
    }
  }

  const state = (row: GroupCode) =>
    row.used_at ? tr("مستخدم") : row.revoked_at ? tr("ملغي") : Date.parse(row.expires_at) <= Date.now() ? tr("منتهي") : tr("متاح");
  const stateClass = (row: GroupCode) =>
    row.used_at ? "bg-primary/15 text-primary" : row.revoked_at || Date.parse(row.expires_at) <= Date.now() ? "bg-muted text-muted-foreground" : "bg-success/15 text-success";

  const allCodes = codes.data ?? [];
  const studentRows = allCodes.filter((r) => r.role !== "parent");
  const parentRows = allCodes.filter((r) => r.role === "parent");
  /** أكواد ولي الأمر بتاعة كود الطالب: اللي اتولد معاه، وكل اللي المعلم عمله بعدين لنفس الطالب. */
  const parentsOf = (row: GroupCode) =>
    parentRows.filter((p) => p.paired_code_id === row.id || (!!row.used_by && !p.paired_code_id && p.student_id === row.used_by));

  return (
    <section className="surface p-5">
      <h2 className="mb-1 flex items-center gap-2 font-semibold"><Ticket className="size-4" /> {tr("أكواد دعوة الطلاب")}</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        {tr("كل كود بيفتح حساب طالب واحد في المجموعة اللي بتختارها، وبيستخدم مرة واحدة. لو طالب عنده حساب وعايز ينقل لمجموعة تانية، اطلعله كود من المجموعة الجديدة وهو يستخدمه وينتقل.")}
      </p>

      {!groups.data?.length ? (
        <p className="rounded-lg bg-muted p-3 text-sm">{tr("اعمل مجموعة الأول من تاب «المجموعات»، وبعدها تقدر تطلع أكواد دعوة.")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm">{tr("المجموعة")}
              <select className="mt-1 block min-w-40 rounded-md border border-input bg-background p-2" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
                <option value="">{tr("اختار مجموعة")}</option>
                {(groups.data ?? []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
            <label className="text-sm">{tr("عدد الأكواد")}
              <Input
                className="mt-1 block w-24"
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                value={count}
                onChange={(e) => setCount(clampCodeCount(e.target.value))}
                onBlur={() => setCount((current) => current || "1")}
                aria-label={tr("عدد الأكواد")}
              />
            </label>
            <label className="min-w-40 flex-1 text-sm">{tr("اسم الطالب (اختياري)")}
              <Input className="mt-1" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={tr("لو بتطلع كود لطالب واحد")} />
            </label>
            <Button onClick={() => issue.mutate()} disabled={issue.isPending || !groupId}>{tr("أنشئ الأكواد")}</Button>
          </div>

          {fresh.length > 0 && (
            <div className="mt-4 rounded-xl border border-primary/40 bg-primary/5 p-4">
              <p className="mb-2 text-sm font-bold">{tr("الأكواد الجديدة — انسخها وابعتها للطلاب")}</p>
              <ul className="flex flex-wrap gap-2">
                {fresh.map((c) => (
                  <li key={c}>
                    <button type="button" onClick={() => copy(formatCode(c))} className="flex items-center gap-2 rounded-lg bg-background px-3 py-1 font-mono text-sm" dir="ltr">
                      {formatCode(c)} <Copy className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-5 space-y-2">
            {codes.isPending && <p role="status">{tr("جارٍ التحميل…")}</p>}
            {studentRows.map((row) => {
              const parents = parentsOf(row);
              return (
                <div key={row.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-mono" dir="ltr">{formatCode(row.code)}</span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{row.group_name ?? tr("بدون مجموعة")}</span>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${stateClass(row)}`}>{state(row)}</span>
                      <span className="text-muted-foreground">{formatDay(row.created_at, ar)}</span>
                      {row.used_at && <span className="text-muted-foreground">· {row.used_by_name ?? "—"} {row.used_by_phone ? `· ${row.used_by_phone}` : ""}</span>}
                      {row.label && <span className="text-muted-foreground">· {row.label}</span>}
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => copy(formatCode(row.code))}><Copy className="size-3" /></Button>
                      {!row.used_at && !row.revoked_at && <Button size="sm" variant="destructive" disabled={revoke.isPending} onClick={() => revoke.mutate(row.id)}>{tr("إلغاء")}</Button>}
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-border/60 pt-2 text-xs">
                    <span className="font-semibold">{tr("كود ولي الأمر")}</span>
                    {parents.length === 0 && (
                      <span className="text-muted-foreground">
                        {row.used_at ? tr("مفيش كود ولي أمر — اضغط «كود ولي أمر إضافي».") : tr("هيتولد تلقائي لما الطالب يدخل بكوده.")}
                      </span>
                    )}
                    {parents.map((parent) => (
                      <span key={parent.id} className="flex flex-wrap items-center gap-2">
                        <span className="font-mono" dir="ltr">{formatCode(parent.code)}</span>
                        <span className={`rounded-full px-2 py-0.5 text-xs ${stateClass(parent)}`}>{state(parent)}</span>
                        {parent.used_at && <span className="text-muted-foreground">· {parent.used_by_name ?? "—"}</span>}
                        <Button size="sm" variant="outline" onClick={() => copy(formatCode(parent.code))}><Copy className="size-3" /></Button>
                        {!parent.used_at && !parent.revoked_at && <Button size="sm" variant="destructive" disabled={revoke.isPending} onClick={() => revoke.mutate(parent.id)}>{tr("إلغاء")}</Button>}
                      </span>
                    ))}
                    {row.used_at && row.used_by && (
                      <Button size="sm" variant="outline" disabled={extraParent.isPending} onClick={() => extraParent.mutate(row.used_by as string)}>
                        {tr("كود ولي أمر إضافي")}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
            {codes.data && !studentRows.length && <p className="text-muted-foreground">{tr("لسه مفيش أكواد للمقرر ده.")}</p>}
          </div>
        </>
      )}
    </section>
  );
}
