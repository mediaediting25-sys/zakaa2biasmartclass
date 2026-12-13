import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Presentation, Sparkles, Trash2, X } from "lucide-react";
import { Fragment, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { myAiQuota } from "@/lib/ai-usage";
import { formatStoredDay } from "@/lib/date-format";
import { readSlides, type LessonSlide } from "@/lib/lesson-tools";
import { untyped } from "@/lib/center-catalog";
import { copyPlanToGroups, generatePresentation, publishPresentation, saveTermPlan } from "@/lib/lesson-tools.functions";
import { GroupPublishDialog, groupPublishError, publishedToNames, useCourseGroups, useGroupPublications } from "./GroupPublish";
import { termReport, unitsForTerm, type PlanSession } from "@/lib/pacing";
import { LivingBookViewer } from "@/components/LivingBookViewer";
import { PRESENTATION_STYLE_LIST, presentationStyleInfo, type PresentationStyle } from "@/lib/presentation-styles";
import { PlanReport } from "@/components/PlanReport";
import { planItemKey, weekdayName } from "@/components/PlanProgress";

type TermForm = { start: string; end: string; perPeriod: number; period: "week" | "month"; sessionMinutes: number; reviewPerUnit: boolean; unitIds: string[] };
type InfoForm = { groupName: string; className: string; academicYear: string; subjectName: string };
type TermRow = { term: number; start_date: string; end_date: string; sessions_per_period: number; period: string; session_minutes: number; review_per_unit: boolean; unit_ids: string[]; schedule: unknown };

export function PacingPanel({ courseId }: { courseId: string }) {
  const { locale, message } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const saveTerm = useServerFn(saveTermPlan);
  const copyPlan = useServerFn(copyPlanToGroups);
  const today = new Date().toISOString().slice(0, 10);

  const course = useQuery({
    queryKey: ["plan-course", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("courses").select("id, title, subject, grade_level, teacher_id").eq("id", courseId).maybeSingle();
      if (error) throw error;
      return data as { id: string; title: string; subject: string | null; grade_level: string | null; teacher_id: string } | null;
    },
  });
  const units = useQuery({
    queryKey: ["plan-units", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("units").select("id, title").eq("course_id", courseId).neq("status", "rejected").order("position");
      if (error) throw error;
      return (data ?? []) as { id: string; title: string }[];
    },
  });
  const terms = useQuery({
    queryKey: ["course-terms", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("course_term_plans").select("*").eq("course_id", courseId);
      if (error) throw error;
      return (data ?? []) as TermRow[];
    },
  });
  const infoQ = useQuery({
    queryKey: ["course-plan-info", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("course_plan_info").select("*").eq("course_id", courseId).maybeSingle();
      if (error) throw error;
      return data as { group_name: string; class_name: string; academic_year: string; subject_name: string } | null;
    },
  });
  const others = useQuery({
    enabled: !!course.data?.teacher_id,
    queryKey: ["plan-other-groups", course.data?.teacher_id, courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("courses").select("id, title").eq("teacher_id", course.data!.teacher_id).neq("id", courseId).order("title");
      if (error) throw error;
      return (data ?? []) as { id: string; title: string }[];
    },
  });

  const [term, setTerm] = useState<1 | 2>(1);
  const [planTab, setPlanTab] = useState<"setup" | "schedule" | "copy">("setup");
  const [edits, setEdits] = useState<{ 1?: Partial<TermForm>; 2?: Partial<TermForm> }>({});
  const [infoEdit, setInfoEdit] = useState<Partial<InfoForm>>({});
  const [copyOpen, setCopyOpen] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});

  const allUnits = units.data ?? [];
  const info: InfoForm = {
    groupName: infoQ.data?.group_name ?? course.data?.title ?? "",
    className: infoQ.data?.class_name ?? course.data?.grade_level ?? "",
    academicYear: infoQ.data?.academic_year ?? "",
    subjectName: infoQ.data?.subject_name ?? course.data?.subject ?? "",
    ...infoEdit,
  };
  const rowFor = (t: 1 | 2) => terms.data?.find((r) => r.term === t);
  const formFor = (t: 1 | 2): TermForm => {
    const r = rowFor(t);
    return {
      start: r?.start_date ?? today,
      end: r?.end_date ?? today,
      perPeriod: r?.sessions_per_period ?? 2,
      period: (r?.period as "week" | "month") ?? "week",
      sessionMinutes: r?.session_minutes ?? 60,
      reviewPerUnit: r?.review_per_unit ?? true,
      unitIds: r ? r.unit_ids : t === 1 ? allUnits.map((u) => u.id) : [],
      ...edits[t],
    };
  };
  const f = formFor(term);
  const otherTerm = term === 1 ? 2 : 1;
  const set = (p: Partial<TermForm>) => setEdits({ ...edits, [term]: { ...edits[term], ...p } });
  const toggleUnit = (id: string, on: boolean) => {
    const mine = on ? [...f.unitIds, id] : f.unitIds.filter((x) => x !== id);
    const theirs = formFor(otherTerm).unitIds.filter((x) => x !== id);
    setEdits({ ...edits, [term]: { ...edits[term], unitIds: mine }, [otherTerm]: { ...edits[otherTerm], unitIds: on ? theirs : formFor(otherTerm).unitIds } });
  };

  const refresh = () => { for (const k of ["course-terms", "course-plan-info", "course-plan", "plan-other-groups"]) qc.invalidateQueries({ queryKey: [k] }); };
  const doneQ = useQuery({
    queryKey: ["plan-done", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("plan_lesson_status").select("term, item_key").eq("course_id", courseId);
      if (error) throw error;
      return (data ?? []) as { term: number; item_key: string }[];
    },
  });
  const toggleDone = useMutation({
    mutationFn: async (v: { key: string; on: boolean }) => {
      const { error } = v.on
        ? await untyped.from("plan_lesson_status").upsert({ course_id: courseId, term, item_key: v.key }, { onConflict: "course_id,term,item_key" })
        : await untyped.from("plan_lesson_status").delete().eq("course_id", courseId).eq("term", term).eq("item_key", v.key);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["plan-done", courseId] }),
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const doneSet = new Set((doneQ.data ?? []).filter((x) => x.term === term).map((x) => x.item_key));
  const m = useMutation({
    mutationFn: () => saveTerm({ data: { courseId, info, plan: { term, start: f.start, end: f.end, perPeriod: f.perPeriod, period: f.period, sessionMinutes: f.sessionMinutes, reviewPerUnit: f.reviewPerUnit, unitIds: f.unitIds } } }),
    onSuccess: () => { toast.success(ar ? `تم حفظ خطة الترم ${term}` : `Term ${term} plan saved`); setEdits((e) => ({ ...e, [term]: undefined })); setInfoEdit({}); refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const cp = useMutation({
    mutationFn: () => copyPlan({ data: { sourceCourseId: courseId, targets: Object.entries(picked).filter(([, n]) => n.trim()).map(([id, groupName]) => ({ courseId: id, groupName })) } }),
    onSuccess: (r) => {
      const ok = r.results.filter((x) => x.ok).length;
      const bad = r.results.filter((x) => !x.ok);
      if (ok) toast.success(ar ? `تم النسخ إلى ${ok} مجموعة` : `Copied to ${ok} group(s)`);
      for (const b of bad) toast.error(`${others.data?.find((o) => o.id === b.courseId)?.title ?? ""}: ${message(b.reason ?? "")}`);
      setCopyOpen(false); setPicked({}); refresh();
    },
    onError: (e: Error) => toast.error(message(e.message)),
  });

  const saved = rowFor(term);
  const report = saved ? termReport((saved.schedule ?? []) as PlanSession[], saved.session_minutes, unitsForTerm(allUnits, saved.unit_ids)) : null;
  const hours = (mins: number) => { if (mins < 60) return `${Math.round(mins)} ${ar ? "دقيقة" : "min"}`; const h = Math.round((mins / 60) * 10) / 10; return `${h} ${ar ? "ساعة" : "h"}`; };
  const lessonsText = (n: number) => (ar ? (n === 1 ? "درس" : n === 2 ? "درسين" : n <= 10 ? `${n} دروس` : `${n} درس`) : `${n} ${n === 1 ? "lesson" : "lessons"}`);
  const sameDates = f.end <= f.start;
  const fmt = (d: string) => `${weekdayName(d, ar)} ${formatStoredDay(d, ar)}`;
  const tab = (t: 1 | 2) => `rounded-md px-4 py-2 text-sm font-semibold ${term === t ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`;

  return (
    <section className="pacing-panel surface mb-8 rounded-2xl p-5">
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-bold"><CalendarDays className="size-5 text-primary" />{ar ? "خطة المنهج" : "Curriculum plan"}</h2>

      <div role="tablist" className="mb-4 flex flex-nowrap gap-2 overflow-x-auto border-b border-border">
        {([["setup", ar ? "إعداد الخطة" : "Setup"], ["schedule", ar ? "الجدول والمتابعة" : "Schedule"], ["copy", ar ? "نسخ وتقرير" : "Copy & report"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={planTab === id} onClick={() => setPlanTab(id)}
            className={"shrink-0 whitespace-nowrap rounded-t-xl px-4 py-3 text-sm font-bold transition-colors sm:px-5 " + (planTab === id ? "border-b-2 border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>

      <div className={planTab === "setup" ? "" : "hidden"}>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm">{ar ? "اسم المجموعة" : "Group name"}<Input value={info.groupName} maxLength={80} onChange={(e) => setInfoEdit({ ...infoEdit, groupName: e.target.value })} /></label>
        <label className="text-sm">{ar ? "الصف" : "Class"}<Input value={info.className} maxLength={80} onChange={(e) => setInfoEdit({ ...infoEdit, className: e.target.value })} /></label>
        <label className="text-sm">{ar ? "العام الدراسي" : "Academic year"}<Input value={info.academicYear} maxLength={20} placeholder="2026/2027" onChange={(e) => setInfoEdit({ ...infoEdit, academicYear: e.target.value })} /></label>
        <label className="text-sm">{ar ? "المادة" : "Subject"}<Input value={info.subjectName} maxLength={80} onChange={(e) => setInfoEdit({ ...infoEdit, subjectName: e.target.value })} /></label>
      </div>

      </div>

      <div className={planTab === "copy" ? "hidden" : "mb-3 flex gap-2"} dir={ar ? "rtl" : "ltr"}>
        <button type="button" className={tab(1)} onClick={() => setTerm(1)}>{ar ? "الترم الأول" : "Term 1"}{rowFor(1) ? " ✓" : ""}</button>
        <button type="button" className={tab(2)} onClick={() => setTerm(2)}>{ar ? "الترم الثاني" : "Term 2"}{rowFor(2) ? " ✓" : ""}</button>
      </div>

      <div className={planTab === "setup" ? "" : "hidden"}>
      <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <label className="text-sm">{ar ? "بداية الترم" : "Term start"}<Input type="date" value={f.start} onChange={(e) => set({ start: e.target.value })} required /></label>
        <label className="text-sm">{ar ? "نهاية الترم" : "Term end"}<Input type="date" value={f.end} min={f.start} onChange={(e) => set({ end: e.target.value })} required /></label>
        <label className="text-sm">{ar ? "مدة الحصة (بالدقائق)" : "Session length (minutes)"}
          <Input type="number" min={15} max={480} step={5} value={f.sessionMinutes} onChange={(e) => set({ sessionMinutes: Number(e.target.value) })} required />
          <span className="mt-1 flex gap-1">{[60, 90, 120].map((v) => <button key={v} type="button" className="rounded border border-input px-2 py-0.5 text-xs" onClick={() => set({ sessionMinutes: v })}>{v === 60 ? (ar ? "ساعة" : "1h") : v === 90 ? (ar ? "ساعة ونصف" : "1.5h") : (ar ? "ساعتين" : "2h")}</button>)}</span>
        </label>
        <label className="text-sm">{ar ? "عدد الحصص" : "Sessions"}<Input type="number" min={1} max={f.period === "week" ? 7 : 30} value={f.perPeriod} onChange={(e) => set({ perPeriod: Number(e.target.value) })} required /></label>
        <label className="text-sm">{ar ? "كل" : "per"}
          <select className="h-10 w-full rounded-md border border-input bg-background px-3" value={f.period} onChange={(e) => set({ period: e.target.value as "week" | "month" })}>
            <option value="week">{ar ? "أسبوع" : "week"}</option><option value="month">{ar ? "شهر" : "month"}</option>
          </select>
        </label>
        <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={f.reviewPerUnit} onChange={(e) => set({ reviewPerUnit: e.target.checked })} />{ar ? "حصة مراجعة بعد كل وحدة" : "Review session after each unit"}</label>

        <fieldset className="sm:col-span-2 lg:col-span-3">
          <legend className="mb-1 text-sm font-semibold">{ar ? `وحدات الترم ${term === 1 ? "الأول" : "الثاني"}` : `Units in term ${term}`}</legend>
          {allUnits.length === 0 ? <p className="text-sm text-muted-foreground">{ar ? "ارفع المنهج وحلّله أولاً" : "Upload and analyse the curriculum first"}</p> : (
            <div className="grid gap-1 sm:grid-cols-2">
              {allUnits.map((u) => {
                const inOther = formFor(otherTerm).unitIds.includes(u.id);
                return (
                  <label key={u.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={f.unitIds.includes(u.id)} onChange={(e) => toggleUnit(u.id, e.target.checked)} />
                    <span>{u.title}</span>
                    {inOther && <Badge variant="secondary">{ar ? `في الترم ${otherTerm === 1 ? "الأول" : "الثاني"}` : `in term ${otherTerm}`}</Badge>}
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>
        {sameDates && <p className="text-sm text-amber-500 sm:col-span-2 lg:col-span-3">{ar ? "حدد بداية ونهاية الترم الحقيقية (النهاية لازم تبقى بعد البداية)" : "Set the real term start and end dates (end must be after start)"}</p>}
        <div className="sm:col-span-2 lg:col-span-3"><Button type="submit" disabled={m.isPending || !f.unitIds.length || sameDates}>{m.isPending ? (ar ? "جارٍ الحساب…" : "Calculating…") : ar ? `احسب واحفظ الترم ${term === 1 ? "الأول" : "الثاني"}` : `Calculate and save term ${term}`}</Button></div>
      </form>
      </div>

      <div className={planTab === "schedule" ? "" : "hidden"}>
      {!(report && report.units.length > 0) && <p className="text-sm text-muted-foreground">{ar ? "لا يوجد جدول لهذا الترم بعد. احسب واحفظ الخطة من تبويب إعداد الخطة." : "No schedule for this term yet. Calculate and save the plan from the Setup tab."}</p>}
      {report && report.units.length > 0 && (
        <div className="pacing-schedule mt-4 max-h-[28rem] overflow-auto rounded-xl border border-border">
          <p className="border-b border-border p-2 text-sm text-muted-foreground">
            {ar ? `${report.sessionCount} حصة × ${report.sessionMinutes} دقيقة = ${hours(report.totalMinutes)} (${fmt(report.firstDate)} → ${fmt(report.lastDate)})` : `${report.sessionCount} sessions × ${report.sessionMinutes} min = ${hours(report.totalMinutes)} (${fmt(report.firstDate)} → ${fmt(report.lastDate)})`}
          </p>
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border text-muted-foreground"><th className="p-2 text-start">{ar ? "الوحدة / الدرس" : "Unit / lesson"}</th><th className="p-2 text-start">{ar ? "من" : "From"}</th><th className="p-2 text-start">{ar ? "إلى" : "To"}</th><th className="p-2 text-start">{ar ? "الوقت" : "Time"}</th><th className="p-2 text-start">{ar ? "تم" : "Done"}</th></tr></thead>
            <tbody>
              {report.units.map((u) => (
                <Fragment key={u.unitId}>
                  <tr className="border-b border-border bg-muted/40 font-semibold"><td className="p-2">{u.title} <span className="font-normal text-muted-foreground">({lessonsText(u.lessonCount)})</span></td><td className="p-2 whitespace-nowrap">{fmt(u.firstDate)}</td><td className="p-2 whitespace-nowrap">{fmt(u.lastDate)}</td><td className="p-2 whitespace-nowrap">{hours(u.minutes)}</td><td className="p-2" /></tr>
                  {u.lessons.map((l, i) => (
                    <tr key={i} className="border-b border-border/50 last:border-0">
                      <td className="p-2 ps-6">{l.type === "review" && <Badge variant="secondary" className="me-2">{ar ? "مراجعة" : "Review"}</Badge>}{l.title}</td>
                      <td className="p-2 whitespace-nowrap">{fmt(l.firstDate)}</td>
                      <td className="p-2 whitespace-nowrap">{l.lastDate === l.firstDate ? "" : fmt(l.lastDate)}</td>
                      <td className="p-2 whitespace-nowrap">{l.minutes} {ar ? "د" : "min"}</td>
                      <td className="p-2"><input type="checkbox" aria-label={ar ? "تم" : "Done"} checked={doneSet.has(planItemKey(l, u.unitId))} disabled={toggleDone.isPending} onChange={(e) => toggleDone.mutate({ key: planItemKey(l, u.unitId), on: e.target.checked })} /></td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>

      <div className={planTab === "copy" ? "" : "hidden"}>
      {!(terms.data && terms.data.length > 0) && <p className="text-sm text-muted-foreground">{ar ? "احفظ خطة ترم أولًا ليظهر النسخ والتقرير." : "Save a term plan first to copy it or build a report."}</p>}
      {terms.data && terms.data.length > 0 && (
        <div className="rounded-xl border border-border p-3">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setCopyOpen(!copyOpen)}><Copy className="me-2 size-4" />{ar ? "انسخ الخطة لمجموعات تانية" : "Copy plan to other groups"}</Button>
            <PlanReport courseId={courseId} />
          </div>
          {copyOpen && (others.data?.length ?? 0) === 0 && <p className="mt-3 text-sm text-muted-foreground">{ar ? "مفيش مجموعات تانية. اعمل كورس جديد للمجموعة التانية الأول وبعدها هتلاقيها هنا." : "No other groups yet. Create a course for the other group first and it will appear here."}</p>}
          {copyOpen && (others.data?.length ?? 0) > 0 && (
            <div className="mt-3 space-y-2">
              <p className="text-xs text-muted-foreground">{ar ? "اختار المجموعات واكتب اسم كل مجموعة. هيتنسخ الترمين بالتواريخ والمدة، والوحدات بالترتيب. لو المجموعة عندها خطة هتتبدّل." : "Pick groups and type each group's name. Both terms, dates and session length are copied; units match by order. An existing plan in that group is replaced."}</p>
              {(others.data ?? []).map((o) => (
                <div key={o.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={o.id in picked} onChange={(e) => { const n = { ...picked }; if (e.target.checked) n[o.id] = o.title; else delete n[o.id]; setPicked(n); }} />{o.title}</label>
                  {o.id in picked && <Input className="h-8 w-48" value={picked[o.id]} maxLength={80} onChange={(e) => setPicked({ ...picked, [o.id]: e.target.value })} />}
                </div>
              ))}
              <Button type="button" disabled={cp.isPending || !Object.values(picked).some((n) => n.trim())} onClick={() => { if (window.confirm(ar ? "هتتنسخ الخطة وتستبدل أي خطة موجودة في المجموعات المختارة. متأكد؟" : "This replaces any existing plan in the selected groups. Continue?")) cp.mutate(); }}>{cp.isPending ? (ar ? "جارٍ النسخ…" : "Copying…") : ar ? "انسخ" : "Copy"}</Button>
            </div>
          )}
        </div>
      )}
      </div>
    </section>
  );
}

type Pres = { id: string; lesson_id: string; language: string; title: string; slides: unknown; status: string; published_at: string | null; style?: string | null };

export function usePresentations(courseId: string) {
  return useQuery({
    queryKey: ["presentations", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("lesson_presentations").select("id, lesson_id, language, title, slides, status, published_at, style").eq("course_id", courseId);
      if (error) throw error;
      return (data ?? []) as Pres[];
    },
  });
}

export function LessonPresentationTools({ courseId, lessonId, presentations, mode = "generation" }: { courseId: string; lessonId: string; presentations: Pres[]; mode?: "generation" | "review" | "history" }) {
  const { tr, locale, message } = useI18n();
  const qc = useQueryClient();
  const gen = useServerFn(generatePresentation);
  const [language, setLanguage] = useState<"ar" | "en" | "both">("ar");
  const [age, setAge] = useState(12);
  const [count, setCount] = useState(3);
  const [topic, setTopic] = useState("");
  const [grade, setGrade] = useState("");
  const [chosenStyle, setChosenStyle] = useState<PresentationStyle>("living_book");
  const [formOpen, setFormOpen] = useState(false);
  const [show, setShow] = useState<Pres | null>(null);
  /** True while the balance is read for the confirmation, so a second click cannot start a second run. */
  const [quoting, setQuoting] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ["presentations", courseId] });
  /**
   * Before a presentation run: the units it will take and what the teacher has left, worded like the file
   * analysis confirmation, so a run never draws from the paid balance without being announced first.
   */
  const confirmSpend = async () => {
    // One unit per language; the slide count does not change it.
    const units = language === "both" ? 2 : 1;
    // A failed read still confirms: the units are known here, only the balance is missing.
    const q = await myAiQuota().catch(() => null);
    if (q?.exempt) return true;
    const left = q && q.caps ? Math.max(0, q.caps.presentation - q.used.presentation) : 0;
    const ar = locale === "ar";
    const what = ar
      ? language === "both" ? "عرضين، واحد عربي وواحد إنجليزي" : language === "en" ? "عرض بالإنجليزي" : "عرض بالعربي"
      : language === "both" ? "two presentations, one in Arabic and one in English" : language === "en" ? "one presentation in English" : "one presentation in Arabic";
    return window.confirm(
      q
        ? ar
          ? `الطلب ده ${what}، وهيحسب ${units} وحدة. المتاح عندك: ${left} من باقتك و${q.credits} رصيد إضافي. نكمل؟`
          : `This request is ${what} and will use ${units} units. You have ${left} left in your plan and ${q.credits} extra credit. Continue?`
        : ar
          ? `الطلب ده ${what}، وهيحسب ${units} وحدة. نكمل؟`
          : `This request is ${what} and will use ${units} units. Continue?`,
    );
  };
  const m = useMutation({
    mutationFn: () => gen({ data: { lessonId, language, age, count, topic, grade, style: chosenStyle } }),
    onSuccess: () => { toast.success(tr("تم توليد العرض — راجعه ثم انشره")); setFormOpen(false); refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const publishPres = useServerFn(publishPresentation);
  const groupsQ = useCourseGroups(courseId);
  const groups = groupsQ.data?.groups ?? [];
  const pubsQ = useGroupPublications(courseId, groups.length > 0);
  const [picking, setPicking] = useState<Pres | null>(null);
  const setStatus = useMutation({
    mutationFn: (a: { id: string; publish: boolean; groupIds?: string[] }) => publishPres({ data: { presentationId: a.id, publish: a.publish, ...(a.groupIds ? { groupIds: a.groupIds } : {}) } }),
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ["group-publications", courseId] }); },
    onError: (e: Error) => toast.error(groupPublishError(message(e.message), locale === "ar")),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("lesson_presentations").delete().eq("id", id).neq("status", "published").select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("not deleted");
    },
    onSuccess: () => { toast.success(tr("تم حذف العرض")); refresh(); },
    onError: () => toast.error(tr("تعذر حذف العرض. ألغِ نشره أولًا")),
  });
  const setStyle = useMutation({
    mutationFn: async ({ id, style }: { id: string; style: PresentationStyle }) => {
      const { error } = await untyped.from("lesson_presentations").update({ style }).eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success(tr("تم حفظ شكل العرض")); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const mine = presentations.filter(p => p.lesson_id === lessonId && (mode === "history" ? p.status === "published" || !!p.published_at : mode === "review" ? p.status !== "published" && !p.published_at : false));
  if (mode !== "generation" && !mine.length) return null;

  return (
    <div className="mt-3 rounded-xl border border-border p-3 text-sm">
      {mode === "generation" && <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Presentation className="size-4 shrink-0 text-primary" />
          <span className="truncate font-medium">{tr("عرض رحلة تفاعلية")}</span>
          <Badge variant="outline" className="shrink-0">{locale === "ar" ? presentationStyleInfo(chosenStyle).ar : presentationStyleInfo(chosenStyle).en}</Badge>
        </div>
        <Button size="sm" variant="outline" onClick={() => setFormOpen(true)}><Sparkles className="size-4" />{tr("توليد عرض")}</Button>
      </div>}
      {mode === "generation" && <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md" dir={locale === "ar" ? "rtl" : "ltr"}>
          <DialogHeader>
            <DialogTitle>{tr("توليد عرض")}</DialogTitle>
            <DialogDescription>{tr("اختار شكل العرض والإعدادات، وبعدها اضغط توليد.")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <label className="grid gap-1 text-sm font-medium">{tr("شكل العرض")}
              <select className="h-11 rounded-md border border-input bg-background px-3" value={chosenStyle} onChange={e => setChosenStyle(e.target.value as PresentationStyle)}>
                {PRESENTATION_STYLE_LIST.map(o => <option key={o.id} value={o.id}>{locale === "ar" ? o.ar : o.en}</option>)}
              </select>
              <span className="text-xs font-normal text-muted-foreground">{locale === "ar" ? presentationStyleInfo(chosenStyle).hintAr : presentationStyleInfo(chosenStyle).hintEn}</span>
            </label>
            <label className="grid gap-1 text-sm font-medium">{tr("لغة التوليد")}
              <select className="h-11 rounded-md border border-input bg-background px-3" value={language} onChange={e => setLanguage(e.target.value as "ar" | "en" | "both")}>
                <option value="ar">العربية</option><option value="en">English</option><option value="both">{tr("العربية والإنجليزية — العدد لكل لغة")}</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1 text-sm font-medium">{tr("سن الطالب")}<Input className="h-11" type="number" min={4} max={22} value={age} onChange={e => setAge(Number(e.target.value))} /></label>
              <label className="grid gap-1 text-sm font-medium">{tr("عدد الأسئلة")}<Input className="h-11" type="number" min={1} max={10} value={count} onChange={e => setCount(Number(e.target.value))} /></label>
            </div>
            <label className="grid gap-1 text-sm font-medium">{tr("الصف")}<Input className="h-11" placeholder={tr("الصف")} value={grade} maxLength={80} onChange={e => setGrade(e.target.value)} /></label>
            <label className="grid gap-1 text-sm font-medium">{tr("الجزئية المطلوبة")}<Input className="h-11" placeholder={tr("مثال: دورة الماء فقط")} value={topic} maxLength={300} onChange={e => setTopic(e.target.value)} /></label>
          </div>
          <DialogFooter>
            <Button disabled={m.isPending || quoting} onClick={async () => { if (quoting || m.isPending) return; setQuoting(true); try { if (await confirmSpend()) m.mutate(); } finally { setQuoting(false); } }}><Sparkles className="size-4" />{m.isPending ? tr("جارٍ التوليد…") : quoting ? (locale === "ar" ? "جارٍ التحقق من الرصيد…" : "Checking your balance…") : tr("توليد العرض")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>}
      {mine.map((p) => (
        <div key={p.id} className="mt-2 flex flex-wrap items-center gap-2">
          <Badge variant="outline">{p.language === "ar" ? "AR" : "EN"}</Badge>
          <span className="min-w-0 flex-1 truncate">{p.title}</span>
          <Badge variant={p.status === "published" ? "default" : "secondary"}>{p.status === "published" ? tr("منشور") : tr("يحتاج مراجعة")}</Badge>
          {p.status === "published" && groups.length > 0 && publishedToNames(pubsQ.data, groups, p.id).length > 0 && <Badge variant="outline">{tr("لمجموعة: {0}", publishedToNames(pubsQ.data, groups, p.id).join("، "))}</Badge>}
          <select aria-label={tr("شكل العرض")} title={tr("شكل العرض")} className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={presentationStyleInfo(p.style).id} disabled={setStyle.isPending} onChange={(e) => setStyle.mutate({ id: p.id, style: e.target.value as PresentationStyle })}>
            {PRESENTATION_STYLE_LIST.map((option) => <option key={option.id} value={option.id}>{locale === "ar" ? option.ar : option.en}</option>)}
          </select>
          <Button size="sm" variant="outline" onClick={() => setShow(p)}>{tr("عرض")}</Button>
          {p.status !== "published" && <Button size="icon" variant="outline" title={tr("حذف العرض")} aria-label={tr("حذف العرض")} disabled={remove.isPending} onClick={() => { if (window.confirm(tr("هل تريد حذف هذا العرض نهائيًا؟"))) remove.mutate(p.id); }}><Trash2 className="size-4" /></Button>}
          <Button size="sm" disabled={setStatus.isPending} onClick={() => {
            if (p.status === "published") setStatus.mutate({ id: p.id, publish: false });
            else if (groups.length) setPicking(p);
            else setStatus.mutate({ id: p.id, publish: true });
          }}>
            {p.status === "published" ? tr("إلغاء النشر") : tr("نشر للطلاب")}
          </Button>
        </div>
      ))}
      <GroupPublishDialog courseId={courseId} open={!!picking} onOpenChange={(v) => { if (!v) setPicking(null); }} itemLabel={picking?.title} busy={setStatus.isPending}
        onConfirm={(ids) => { if (picking) setStatus.mutate({ id: picking.id, publish: true, groupIds: ids }); setPicking(null); }} />
      {show && <SlideViewer title={show.title} slides={readSlides(show.slides)} style={presentationStyleInfo(show.style).id} dir={show.language === "ar" ? "rtl" : "ltr"} onClose={() => setShow(null)} />}
    </div>
  );
}

export function SlideViewer({ title, slides, dir, style, onClose }: { title: string; slides: LessonSlide[]; dir: "rtl" | "ltr"; style?: PresentationStyle | undefined; onClose: () => void }) {
  if (slides.some(slide => slide.livingBook)) return <LivingBookViewer title={title} slides={slides} dir={dir} style={style} onClose={onClose} />;
  return <LegacySlideViewer title={title} slides={slides} dir={dir} onClose={onClose} />;
}

function LegacySlideViewer({ title, slides, dir, onClose }: { title: string; slides: LessonSlide[]; dir: "rtl" | "ltr"; onClose: () => void }) {
  const { tr } = useI18n();
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<string | null>(null);
  const s = slides[i];
  const go = (n: number) => { setI(Math.min(slides.length - 1, Math.max(0, n))); setPick(null); };
  return (
    <div className="adventure-viewer fixed inset-0 z-50 flex flex-col bg-background/95 p-4 backdrop-blur" dir={dir} role="dialog" aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="truncate font-display text-lg font-bold">{title}</h2>
        <span className="text-sm text-muted-foreground">{i + 1} / {slides.length}</span>
        <Button size="icon" variant="ghost" onClick={onClose} aria-label={tr("إغلاق")}><X className="size-5" /></Button>
      </div>
      {s ? (
        <div className="adventure-slide surface mx-auto w-full max-w-3xl flex-1 overflow-y-auto rounded-2xl p-6">
          <h3 className="mb-3 font-display text-2xl font-bold text-primary">{s.title}</h3>
          <p className="mb-4 leading-relaxed">{s.narrative}</p>
          <ul className="mb-4 list-inside list-disc space-y-1">{s.points.map((p, k) => <li key={k}>{p}</li>)}</ul>
          {s.challenge && (
            <div className="adventure-challenge rounded-xl border border-primary/40 p-4">
              <p className="mb-2 font-semibold">{s.challenge}</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {s.options.map((o) => (
                  <Button key={o} variant={pick === o ? (o === s.correctAnswer ? "success" : "destructive") : "outline"} onClick={() => setPick(o)}>{o}</Button>
                ))}
              </div>
              {pick && <p className="mt-2 text-sm">{pick === s.correctAnswer ? "✓ " : "✗ "}{s.explanation}</p>}
            </div>
          )}
          <p className="mt-4 text-xs text-muted-foreground">{tr("المصدر ص")} {s.sourcePage}: «{s.sourceQuote}»</p>
        </div>
      ) : <p className="text-center text-muted-foreground">{tr("لا توجد شرائح")}</p>}
      <div className="adventure-progress mx-auto mt-2 h-1.5 w-full max-w-3xl overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${slides.length ? ((i + 1) / slides.length) * 100 : 0}%` }} /></div>
      <div className="mt-3 flex justify-center gap-3">
        <Button variant="outline" onClick={() => go(i - 1)} disabled={i === 0}><ChevronRight className="size-4 ltr:rotate-180" />{tr("السابق")}</Button>
        <Button onClick={() => go(i + 1)} disabled={i >= slides.length - 1}>{tr("التالي")}<ChevronLeft className="size-4 ltr:rotate-180" /></Button>
      </div>
    </div>
  );
}
