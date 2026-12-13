import { useI18n } from "@/lib/i18n";
import { formatDay } from "@/lib/date-format";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { StudentMaterials } from "@/components/CourseMaterials";
import { AdminMessagesInbox } from "@/components/AdminMessagesInbox";
import { PlanProgress } from "@/components/PlanProgress";
import { listMyAttempts, listStudentActivities, listStudentCourses } from "@/lib/api";
import { untyped } from "@/lib/center-catalog";
import { formatCode } from "@/lib/invite-codes";
import { displayActivityTitle } from "@/lib/assessment";

export const Route = createFileRoute("/_authenticated/student")({
  head: () => ({
    meta: [
      { property: "og:title", content: "لوحة الطالب — ذكاؤبيا سمارت كلاس" },
      { property: "og:description", content: "مقرراتك وأنشطتك ونتائجك في ذكاؤبيا سمارت كلاس." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "لوحة الطالب — ذكاؤبيا سمارت كلاس" },
      { name: "description", content: "مقرراتك وأنشطتك ونتائجك في ذكاؤبيا سمارت كلاس." },
    ],
  }),
  component: StudentHome,
});

function CourseActivities({ courseId }: { courseId: string }) {
  const { tr, locale } = useI18n();
  const [showHistory, setShowHistory] = useState(false);
  const { data = [] } = useQuery({
    queryKey: ["student-activities", courseId],
    queryFn: () => listStudentActivities(courseId),
  });
  const { data: attempts = [] } = useQuery({ queryKey: ["my-attempts"], queryFn: () => listMyAttempts() });
  const { data: grants = [] } = useQuery({
    queryKey: ["my-retake-grants"],
    queryFn: async () => {
      const { data, error } = await supabase.from("retake_grants").select("activity_id").is("consumed_at", null);
      if (error) throw error;
      return data ?? [];
    },
    refetchOnWindowFocus: true,
  });
  if (!data.length) return <p className="text-sm text-muted-foreground">{tr("لا توجد أنشطة منشورة بعد.")}</p>;
  const granted = new Set(grants.map((g) => g.activity_id));
  const latest = new Map<string, (typeof attempts)[number]>();
  for (const a of attempts) if (a.submitted_at && !latest.has(a.activity_id)) latest.set(a.activity_id, a);
  const current = data.filter((a) => !latest.has(a.id) || granted.has(a.id));
  const done = data.filter((a) => latest.has(a.id));
  return (
    <div className="space-y-3">
      {current.length ? (
        <ul className="space-y-2">
          {current.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0 flex-1 break-words">{displayActivityTitle(a.title)}{granted.has(a.id) && <span className="ms-2 rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">{tr("متاح للإعادة")}</span>}</span>
              <Button asChild size="sm" className="shrink-0">
                <Link to="/play/$activityId" params={{ activityId: a.id }}>{tr("ابدأ")}</Link>
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{tr("لا توجد أنشطة جديدة الآن.")}</p>
      )}
      {done.length > 0 && (
        <div>
          <Button variant="outline" size="sm" onClick={() => setShowHistory((v) => !v)}>
            {showHistory ? tr("إخفاء السجل") : tr("السجل")} ({done.length})
          </Button>
          {showHistory && (
            <ul className="mt-2 space-y-2">
              {done.map((a) => {
                const at = latest.get(a.id)!;
                const retake = granted.has(a.id);
                return (
                  <li key={a.id} className="flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="break-words">{displayActivityTitle(a.title)}</div>
                      <div className="mt-0.5 text-xs text-muted-foreground"><span dir="ltr">{Number(at.max_score) > 0 ? `${at.score} / ${at.max_score}` : `${at.score ?? 0}`}</span> · <span dir="ltr">{formatDay(at.submitted_at, locale === "ar")}</span></div>
                    </div>
                    {retake ? (
                      <Button asChild size="sm"><Link to="/play/$activityId" params={{ activityId: a.id }}>{tr("ابدأ")}</Link></Button>
                    ) : (
                      <span className="shrink-0 whitespace-nowrap rounded-full bg-muted px-3 py-1 text-xs">{tr("تم الانتهاء ✓")}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function StudentHome() {
  const { tr, locale, message } = useI18n();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"courses" | "attempts" | "parent">("courses");
  const { data: courses = [], isPending: coursesPending, isError: coursesFailed } = useQuery({ queryKey: ["student-courses"], queryFn: listStudentCourses });
  const { data: attempts = [], isPending: attemptsPending } = useQuery({ queryKey: ["my-attempts"], queryFn: () => listMyAttempts() });

  return (
    <AppShell title={tr("لوحة الطالب")} homeTo="/student">
      <AdminMessagesInbox audience="students" />
      <div role="tablist" className="mb-6 mt-2 flex flex-nowrap gap-2 overflow-x-auto border-b border-border">
        {([["courses", tr("مقرراتي")], ["attempts", tr("محاولاتي")], ["parent", tr("ربط ولي الأمر")]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
            className={"shrink-0 whitespace-nowrap rounded-t-xl px-4 py-3 text-sm font-bold transition-colors sm:px-5 " + (tab === id ? "border-b-2 border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>

      <div className={tab === "courses" ? "" : "hidden"}>
      <Card className="mb-6 flex flex-wrap items-center justify-between gap-3 p-5">
        <div>
          <h2 className="font-semibold">{locale === "ar" ? "المعلمون المتاحون" : "Available teachers"}</h2>
          <p className="text-sm text-muted-foreground">{locale === "ar" ? "تصفح المعلمين واطلب الانضمام لمجموعة." : "Browse teachers and request to join a group."}</p>
        </div>
        <Button asChild><Link to="/teachers">{locale === "ar" ? "تصفح المعلمين" : "Browse teachers"}</Link></Button>
      </Card>
      <div className="grid gap-4">
        {courses.map((c: any) => (
          <Card key={c.id} id={`course-${c.id}`} className="scroll-mt-24 p-5">
            <h3 className="mb-1 text-lg font-semibold">{c.title}</h3>
            <p className="mb-4 text-sm text-muted-foreground">{[c.subject, c.grade_level].filter(Boolean).join(" · ")}</p>
            <CourseActivities courseId={c.id} />
            <StudentMaterials courseId={c.id} />
            <PlanProgress courseId={c.id} />
          </Card>
        ))}
        {coursesPending && <p role="status" className="text-muted-foreground">{tr("جارٍ التحميل…")}</p>}
        {!coursesPending && !courses.length && (coursesFailed
          ? <p role="alert" className="text-muted-foreground">{tr("تعذر تحميل المحتوى")}</p>
          : <p className="text-muted-foreground">{tr("لم تنضم لأي مقرر بعد. اطلب كود الدعوة من معلمك.")}</p>)}
      </div>
      </div>

      <div className={tab === "parent" ? "" : "hidden"}>
        <ParentLinkCard />
      </div>

      <div className={tab === "attempts" ? "" : "hidden"}>
      {attemptsPending && <p role="status" className="text-muted-foreground">{tr("جارٍ التحميل…")}</p>}
      {!attemptsPending && attempts.length === 0 && <p className="text-muted-foreground">{tr("لا توجد محاولات مسلّمة بعد.")}</p>}
      {attempts.length > 0 && (
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">{tr("محاولاتي")}</h2>
          <ul className="space-y-1 text-sm">
            {attempts.map((a) => (
              <li key={a.id} className="space-y-1">
                <div className="flex justify-between">
                  <span dir="ltr">{formatDay(a.started_at, locale === "ar")}</span>
                  <span>{a.score} / {a.max_score}</span>
                </div>
                {(a as any).teacher_comment && (
                  <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
                    {tr("تعليق المعلم:")} {(a as any).teacher_comment}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      </div>
    </AppShell>
  );
}

function ParentLinkCard() {
  const { tr, locale, message } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const codes = useQuery({
    queryKey: ["my-parent-codes"],
    queryFn: async () => {
      const { data, error } = await untyped.rpc("my_parent_codes", {});
      if (error) throw error;
      return (data ?? []) as { id: string; code: string; created_at: string; expires_at: string; used_at: string | null; used_by_name: string | null; revoked_at: string | null }[];
    },
    refetchOnWindowFocus: "always",
  });
  const make = useMutation({
    mutationFn: async () => {
      const { data, error } = await untyped.rpc("issue_parent_code", {});
      if (error) throw new Error(error.message);
      return data as string;
    },
    onSuccess: async () => {
      toast.success(ar ? "اتعمل كود. ابعته لولي أمرك." : "Code created");
      await qc.invalidateQueries({ queryKey: ["my-parent-codes"] });
    },
    onError: (e: Error) =>
      toast.error(/limit/i.test(e.message) ? (ar ? "وصلت لحد الأكواد المسموح. اطلب من الإدارة." : "Code limit reached") : message(e.message)),
  });
  const rows = codes.data ?? [];
  const available = rows.filter((r) => !r.used_at && !r.revoked_at && Date.parse(r.expires_at) > Date.now());
  return (
    <Card className="p-5">
      <h2 className="mb-1 font-semibold">{tr("ربط ولي الأمر")}</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        {tr("اطلع كود وابعته لولي أمرك. كل كود بيفتح حساب ولي أمر واحد مرة واحدة، وبيربطه بيك. مسموح بكودين (الأب والأم)، والكود صالح 30 يوم.")}
      </p>
      <Button onClick={() => make.mutate()} disabled={make.isPending}>{tr("أنشئ كود لولي أمرك")}</Button>
      {rows.length > 0 && (
        <ul className="mt-4 space-y-2 text-sm">
          {rows.map((row) => {
            const used = !!row.used_at;
            const dead = !!row.revoked_at || Date.parse(row.expires_at) <= Date.now();
            return (
              <li key={row.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
                <span className="font-mono text-lg tracking-widest" dir="ltr">{formatCode(row.code)}</span>
                <span className={"rounded-full px-2 py-0.5 text-xs " + (used ? "bg-primary/15 text-primary" : dead ? "bg-muted text-muted-foreground" : "bg-success/15 text-success")}>
                  {used ? tr("مستخدم") : dead ? tr("منتهي") : tr("متاح")}
                </span>
                {row.used_by_name && <span className="text-muted-foreground">{row.used_by_name}</span>}
                {!used && !dead && (
                  <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(formatCode(row.code)); toast.success(ar ? "تم النسخ" : "Copied"); }}>
                    {tr("نسخ")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {available.length === 0 && rows.length > 0 && <p className="mt-3 text-sm text-muted-foreground">{tr("مفيش كود متاح دلوقتي. اطلع واحد جديد لو محتاج.")}</p>}
    </Card>
  );
}
