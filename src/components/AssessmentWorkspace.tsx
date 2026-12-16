import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useI18n } from "@/lib/i18n";
import { formatDayTime } from "@/lib/date-format";
import { setQuestionImage, generateAssessmentBatch, generateExamStyleQuestions, publishAssessment, deleteQuestion as deleteQuestionFn, deleteActivity as deleteActivityFn } from "@/lib/teacher.functions";
import { quizUnits } from "@/lib/ai-limit";
import { myAiQuota } from "@/lib/ai-usage";
import { ImagePlus, Check, SlidersHorizontal, Sparkles, Trash2, X } from "lucide-react";
import { loadCurriculum, setItemStatus } from "@/lib/api";
import { assessmentSection } from "@/lib/assessment";
import { supabase } from "@/integrations/supabase/client";
import { LessonPresentationTools, usePresentations } from "./LessonTools";
import { ManualQuestionForm } from "./ManualQuestionForm";
import { GroupPublishDialog, groupPublishError, publishedToNames, useCourseGroups, useGroupPublications } from "./GroupPublish";

type Curriculum = Awaited<ReturnType<typeof loadCurriculum>>;
// Gemini's image model has no free tier, so the server falls back to Cloudflare flux-1-schnell, which is
// free and working. Kept as a switch: set to false to hide the button if image generation breaks again.
const QUESTION_IMAGES_ENABLED = true;

export function AssessmentWorkspace({ courseId, curriculum, refresh }: { courseId: string; curriculum: Curriculum; refresh: () => void }) {
  const { tr, message, locale } = useI18n();
  const [tab, setTab] = useState<"presentations" | "questions" | "review">("questions");
  const [qType, setQType] = useState<"practice" | "homework" | "exam" | "manual">("practice");
  const [reviewFilter, setReviewFilter] = useState<"needs" | "published" | "all">("needs");
  const [unitId, setUnitId] = useState("");
  const [lessonId, setLessonId] = useState("");
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(5);
  const [language, setLanguage] = useState<"ar" | "en" | "both">("ar");
  const [age, setAge] = useState(12);
  const [grade, setGrade] = useState("");
  const [gradeTouched, setGradeTouched] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [genError, setGenError] = useState<string | null>(null);
  /**
   * حالة التوليد كما يشوفها المعلم: waiting = الطلب خرج ومستنيين، timeout = عدّى المهلة المعقولة،
   * cancelled = المعلم ساب الانتظار. والطلب نفسه (genRunning) بيفضل شغال لحد ما السيرفر يرد،
   * عشان مفيش طلب تاني يبدأ ويخصم وحدات مرتين.
   */
  const [genPhase, setGenPhase] = useState<"idle" | "waiting" | "timeout" | "cancelled">("idle");
  const [genRunning, setGenRunning] = useState(false);
  const [genStarted, setGenStarted] = useState<number | null>(null);
  const [genElapsed, setGenElapsed] = useState(0);
  const [genSaved, setGenSaved] = useState(0);
  const cancelledRef = useRef(false);
  /** True while the balance is read for the confirmation, so a second click cannot start a second run. */
  const [quoting, setQuoting] = useState(false);
  // The generation form used to show الصف empty while the course already knows its grade level.
  const gradeQ = useQuery({
    queryKey: ["course-grade", courseId],
    queryFn: async () => {
      const { data, error } = await supabase.from("courses").select("grade_level").eq("id", courseId).maybeSingle();
      if (error) throw error;
      return (data?.grade_level as string | null) ?? null;
    },
  });
  useEffect(() => {
    if (!gradeTouched && !grade && gradeQ.data) setGrade(gradeQ.data);
  }, [gradeQ.data, gradeTouched, grade]);
  const [hints, setHints] = useState<Record<string, string>>({});
  const generate = useServerFn(generateAssessmentBatch);
  const exam = useServerFn(generateExamStyleQuestions);
  const publish = useServerFn(publishAssessment);
  const deleteQuestion = useServerFn(deleteQuestionFn);
  const deletion = useMutation({ mutationFn: (questionId: string) => deleteQuestion({ data: { questionId } }), onSuccess: refresh, onError: (e: Error) => toast.error(message(e.message)) });
  const deleteBatch = useServerFn(deleteActivityFn);
  const batchDeletion = useMutation({ mutationFn: (activityId: string) => deleteBatch({ data: { activityId } }), onSuccess: () => { toast.success(tr("تم حذف الدفعة")); refresh(); }, onError: (e: Error) => toast.error(message(e.message)) });
  const imageFn = useServerFn(setQuestionImage);
  const imaging = useMutation({ mutationFn: (a: { questionId: string; remove?: boolean; hint?: string }) => imageFn({ data: a }), onSuccess: r => { if (r?.imageUnavailable) toast.warning(tr("تعذّر توليد صورة الآن. السؤال محفوظ بدون صورة، ويمكنك المحاولة لاحقًا من زر «توليد صورة للسؤال»")); else toast.success(tr("تم تحديث صورة السؤال — راجعها ثم اعتمد السؤال")); refresh(); }, onError: (e: Error) => toast.error(message(e.message)) });
  const pres = usePresentations(courseId);
  /**
   * Before a generation run: the units it will take and what the teacher has left, worded like the file
   * analysis confirmation, so a run never draws from the paid balance without being announced first.
   */
  const confirmSpend = async () => {
    const units = quizUnits(count, language);
    // A failed read still confirms: the units are known here, only the balance is missing.
    const q = await myAiQuota().catch(() => null);
    if (q?.exempt) return true;
    const left = q && q.caps ? Math.max(0, q.caps.quiz - q.used.quiz) : 0;
    const ar = locale === "ar";
    const asked = count === 1 ? "سؤال واحد" : count === 2 ? "سؤالين" : count <= 10 ? `${count} أسئلة` : `${count} سؤال`;
    const what = ar ? `${asked}${language === "both" ? " لكل لغة" : ""}` : `${count} ${count === 1 ? "question" : "questions"}${language === "both" ? " per language" : ""}`;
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
  const generation = useMutation({
    mutationFn: () => qType === "exam" ? exam({ data: { lessonId, topic, count, age, grade, language } }) : generate({ data: { courseId, unitId: unitId || undefined, lessonId: lessonId || undefined, topic, count, age, grade, language, kind: qType === "homework" ? "homework" : "practice" } }),
    onSuccess: r => {
      setGenError(null); setWarnings(r.warnings); refresh();
      if (cancelledRef.current) {
        // ساب الانتظار، لكن الشغل على السيرفر كمّل: بنقول له الأسئلة وصلت بدل ما تظهر من غير سبب.
        toast.success(tr("الأسئلة وصلت بعد ما سبت الانتظار: {0} سؤال في «المراجعة».", r.created));
        return;
      }
      toast.success(tr("تم توليد {0} سؤال موثّق للمراجعة", r.created));
      setReviewFilter("needs"); setTab("review");
    },
    // A toast vanishes before the teacher can read it, so the server's own reason stays on screen.
    onError: (e: Error) => { setGenError(message(e.message)); refresh(); },
    onSettled: () => { setGenRunning(false); setGenPhase("idle"); },
  });

  /** مهلة معقولة: بعدها بنقول للمعلم إن الطلب أخد وقت أطول بدل انتظار مفتوح. */
  const GEN_SOFT_LIMIT_S = 240;
  /** سقف أقصى: بعده الشاشة بترجع للحياة حتى لو الرد عمره ما جه، بدل زرار مقفول للأبد. */
  const GEN_HARD_LIMIT_S = 600;
  const genExpected = Math.max(1, count) * (language === "both" ? 2 : 1);

  // ساعة حقيقية أثناء التوليد، وبعد المهلة بنحوّل الحالة لـ timeout مرة واحدة.
  useEffect(() => {
    if (!genRunning || !genStarted) return;
    const id = window.setInterval(() => {
      const secs = Math.round((Date.now() - genStarted) / 1000);
      setGenElapsed(secs);
      if (secs >= GEN_SOFT_LIMIT_S) setGenPhase(p => (p === "waiting" ? "timeout" : p));
      if (secs >= GEN_HARD_LIMIT_S) {
        setGenRunning(false);
        setGenPhase("idle");
        setGenError(locale === "ar"
          ? "توليد الأسئلة مش رادّ من أكتر من ١٠ دقايق، فالشاشة رجعت لك. جرّب تاني بعد شوية، ولو اتكرر ابعتلنا اسم الدرس وعدد الأسئلة."
          : "Question generation has not answered for over 10 minutes, so the screen is yours again. Try again shortly.");
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [genRunning, genStarted]);

  // تقدم حقيقي: عدد الأسئلة اللي اتكتبت فعلاً في قاعدة البيانات من بداية الطلب.
  useEffect(() => {
    if (!genRunning || !genStarted) return;
    let live = true;
    const read = async () => {
      const { count } = await supabase
        .from("questions")
        .select("id", { count: "exact", head: true })
        .eq("course_id", courseId)
        // ٣٠ ثانية سماحية: ساعة المتصفح ممكن تفرق ثواني عن ساعة قاعدة البيانات.
        .gte("created_at", new Date(genStarted - 30_000).toISOString());
      if (live && typeof count === "number") setGenSaved(count);
    };
    void read();
    const id = window.setInterval(() => { void read(); }, 4000);
    return () => { live = false; window.clearInterval(id); };
  }, [genRunning, genStarted, courseId]);

  const startGeneration = () => {
    cancelledRef.current = false;
    setGenSaved(0);
    setGenElapsed(0);
    setGenStarted(Date.now());
    setGenRunning(true);
    setGenPhase("waiting");
    generation.mutate();
  };

  /** ساب الانتظار: الشاشة بترجع لحالتها، والطلب اللي بدأ بيكمل لحد ما السيرفر يرد. */
  const cancelGeneration = () => {
    cancelledRef.current = true;
    setGenPhase("cancelled");
    refresh();
  };
  const qc = useQueryClient();
  const groupsQ = useCourseGroups(courseId);
  const groups = groupsQ.data?.groups ?? [];
  // Publishing needs a group that already holds a student; a course with none cannot publish at all.
  const canPublish = groups.some(g => g.students > 0);
  const pubsQ = useGroupPublications(courseId, groups.length > 0);
  const [picking, setPicking] = useState<{ activityId: string; title: string } | null>(null);
  const publication = useMutation({
    mutationFn: (a: { activityId: string; publish: boolean; groupIds?: string[] }) => publish({ data: { activityId: a.activityId, publish: a.publish, ...(a.groupIds ? { groupIds: a.groupIds } : {}) } }),
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ["group-publications", courseId] }); },
    onError: (e: Error) => toast.error(groupPublishError(message(e.message), locale === "ar")),
  });
  const approve = useMutation({ mutationFn: (a: { id: string; status: "approved" | "rejected" }) => setItemStatus("questions", a.id, a.status), onSuccess: refresh, onError: (e: Error) => toast.error(message(e.message)) });
  const tabs = [
    { id: "presentations", label: "العروض" },
    { id: "questions", label: "الأسئلة والواجبات" },
    { id: "review", label: "المراجعة والسجل" },
  ] as const;
  const names = { practice: "توليد أسئلة", homework: "توليد واجب", exam: "بأسلوب الامتحانات", manual: "أضف سؤال بنفسك" };
  const lessons = curriculum.lessons.filter(l => !unitId || l.unit_id === unitId);
  const needsReview = (a: { status: string; published_at?: string | null }) => assessmentSection(a) === "review";
  const batches = () => curriculum.activities.filter(a => reviewFilter === "all" || (reviewFilter === "needs" ? needsReview(a) : !needsReview(a)));
  const questionList = (activityId: string) => curriculum.questions.filter(q => q.activity_id === activityId);
  const renderBatches = () => <div className="space-y-5">
    {!batches().length && <p className="py-8 text-muted-foreground">{tr("لا توجد دفعات هنا بعد.")}</p>}
    {batches().map(a => <article key={a.id} className="surface p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-bold">{a.title}</h3><p className="text-sm text-muted-foreground"><span dir="ltr">{formatDayTime(a.created_at, locale === "ar")}</span> · {questionList(a.id).length} {tr("سؤال")} · {a.target_age ? `${tr("سن الطالب")}: ${a.target_age}` : ""}</p>{a.target_topic && <p className="text-sm">{a.target_topic}</p>}{a.status !== "published" && !canPublish && <p className="text-xs text-amber-600">{tr("النشر مقفول: أنشئ مجموعة فيها طالب واحد على الأقل من تبويب الطلاب ← المجموعات.")}</p>}{a.status === "published" && groups.length > 0 && publishedToNames(pubsQ.data, groups, a.id).length > 0 && <p className="text-xs text-muted-foreground">{tr("منشور لمجموعة: {0}", publishedToNames(pubsQ.data, groups, a.id).join("، "))}</p>}</div><div className="flex flex-wrap items-center gap-2">{a.status !== "published" && <Button size="icon" variant="outline" title={tr("حذف الدفعة")} aria-label={tr("حذف الدفعة")} disabled={batchDeletion.isPending} onClick={() => { if (window.confirm(tr("هل تريد حذف هذه الدفعة نهائيًا مع {0} سؤال؟", questionList(a.id).length))) batchDeletion.mutate(a.id); }}><Trash2 className="size-4" /></Button>}<Button disabled={publication.isPending || (a.status !== "published" && !canPublish)} title={a.status !== "published" && !canPublish ? tr("أنشئ مجموعة فيها طالب واحد على الأقل قبل النشر") : undefined} onClick={() => { if (a.status === "published") publication.mutate({ activityId: a.id, publish: false }); else setPicking({ activityId: a.id, title: a.title }); }}>{a.status === "published" ? tr("إلغاء النشر") : needsReview(a) ? tr("نشر للطلاب") : tr("إعادة النشر")}</Button></div></div>
      <details open={needsReview(a)}><summary className="cursor-pointer py-2 font-medium">{tr("عرض الأسئلة")}</summary><ul className="space-y-3">{questionList(a.id).map(q => <li key={q.id} className="question-review-card surface p-4"><div className="flex flex-wrap justify-between gap-2"><p className="font-medium">{q.stem}</p><Badge variant="secondary">{tr(q.status === "published" ? "منشور" : q.status === "approved" ? "معتمد" : q.status === "rejected" ? "مرفوض" : "يحتاج مراجعة")}</Badge></div><ul className="mt-2 list-inside list-disc text-sm">{(Array.isArray(q.options) ? q.options : []).map((o, i) => <li key={i}>{String(o)}</li>)}</ul><p className="mt-2 text-sm text-primary">{tr("الإجابة الصحيحة")}: {String((q.correct_answer as { value?: unknown } | null)?.value ?? "")}</p>{q.image_path && <QuestionImage path={q.image_path} alt={tr("صورة توضيحية للسؤال")} />}{QUESTION_IMAGES_ENABLED && q.status !== "published" && <div className="mt-2 flex flex-wrap gap-2"><Input className="h-9 min-w-48 flex-1 text-sm" maxLength={300} value={hints[q.id] ?? ""} onChange={e => setHints(h => ({ ...h, [q.id]: e.target.value }))} placeholder={tr("فكرة الصورة (اختياري)")} aria-label={tr("فكرة الصورة (اختياري)")} /><Button size="sm" variant="outline" disabled={imaging.isPending} onClick={() => imaging.mutate(hints[q.id]?.trim() ? { questionId: q.id, hint: hints[q.id]!.trim() } : { questionId: q.id })}><ImagePlus className="size-4" />{tr(q.image_path ? "توليد صورة أخرى" : "توليد صورة للسؤال")}</Button>{q.image_path && <Button size="sm" variant="ghost" disabled={imaging.isPending} onClick={() => imaging.mutate({ questionId: q.id, remove: true })}>{tr("إزالة الصورة")}</Button>}</div>}{(q.verification as { manual?: boolean } | null)?.manual ? <p className="mt-2 text-xs text-muted-foreground">{tr("سؤال كتبه المعلم")}</p> : <p className="mt-2 text-xs text-muted-foreground">{tr("المصدر ص")} {q.source_page}: {q.source_quote}</p>}<Button className="mt-3" size="icon" variant="outline" title={tr("حذف السؤال")} aria-label={tr("حذف السؤال")} disabled={deletion.isPending} onClick={() => { if (window.confirm(tr(q.status === "published" ? "هذا السؤال منشور للطلاب. هل تريد حذفه نهائيًا مع صورته؟" : "هل تريد حذف هذا السؤال نهائيًا مع صورته؟"))) deletion.mutate(q.id); }}><Trash2 className="size-4" /></Button>{q.status === "draft" && <div className="mt-3 flex gap-2"><Button size="sm" variant="success" disabled={approve.isPending} onClick={() => approve.mutate({ id: q.id, status: "approved" })}><Check className="size-4" />{tr("اعتماد")}</Button><Button size="sm" variant="destructive" disabled={approve.isPending} onClick={() => approve.mutate({ id: q.id, status: "rejected" })}><X className="size-4" />{tr("رفض")}</Button></div>}</li>)}</ul></details>
    </article>)}
  </div>;
  return <>
    <Tabs value={tab} onValueChange={v => setTab(v as typeof tab)} className="my-8">
    <div className="overflow-x-auto"><TabsList className="h-auto min-w-max gap-1 bg-muted p-2">{tabs.map(t => <TabsTrigger key={t.id} value={t.id} disabled={genRunning} className="min-h-11">{tr(t.label)}</TabsTrigger>)}</TabsList></div>
    <TabsContent value="presentations" className="space-y-4 py-6">{curriculum.lessons.map(l => <section key={l.id}><h3 className="font-bold">{l.title}</h3><LessonPresentationTools courseId={courseId} lessonId={l.id} presentations={pres.data ?? []} mode="generation" /></section>)}</TabsContent>
    <TabsContent value="questions" className="py-6">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="grid gap-2 text-sm font-bold">{tr("نوع التوليد")}<select className="h-11 rounded-md border bg-background px-3" value={qType} onChange={e => setQType(e.target.value as typeof qType)}><option value="practice">{tr(names.practice)}</option><option value="homework">{tr(names.homework)}</option><option value="exam">{tr(names.exam)}</option><option value="manual">{tr(names.manual)}</option></select></label>
      </div>
      {qType === "manual" ? <ManualQuestionForm units={curriculum.units} lessons={curriculum.lessons} activities={curriculum.activities} onSaved={refresh} /> : <form className="assessment-generator surface grid gap-4 p-5 sm:grid-cols-2" onSubmit={async e => { e.preventDefault(); setWarnings([]); setGenError(null); if (quoting || genRunning) return; setQuoting(true); try { if (await confirmSpend()) startGeneration(); } finally { setQuoting(false); } }}>
        <div className="assessment-generator-title sm:col-span-2"><span className="grid size-11 place-items-center rounded-xl bg-secondary text-primary"><SlidersHorizontal className="size-5" /></span><div><h3 className="font-display text-xl font-bold">{tr("إعدادات التوليد")}</h3><p className="text-sm text-muted-foreground">{tr(names[qType])}</p></div></div>
        {genError && (
          <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive sm:col-span-2">
            <p className="min-w-0 break-words">
              <b>{locale === "ar" ? "التوليد لم يكتمل:" : "Generation did not finish:"}</b> {genError}
            </p>
            <button type="button" aria-label={locale === "ar" ? "إخفاء الرسالة" : "Dismiss message"} onClick={() => setGenError(null)} className="shrink-0 rounded-md p-1 hover:bg-destructive/10">
              <X className="size-4" />
            </button>
          </div>
        )}
        {(genRunning || genPhase === "cancelled") && (
          <div role="status" aria-live="polite" className="rounded-xl border border-primary/35 bg-primary/5 p-4 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">
                {genPhase === "cancelled" ? tr("سبت الانتظار") : genPhase === "timeout" ? tr("الطلب أخد وقت أطول من المتوقع") : tr("التوليد شغال")}
                <span className="ms-2 font-mono text-sm text-muted-foreground" dir="ltr">
                  {String(Math.floor(genElapsed / 60)).padStart(2, "0")}:{String(genElapsed % 60).padStart(2, "0")}
                </span>
              </p>
              {genPhase !== "cancelled" && (
                <Button type="button" size="sm" variant="outline" onClick={cancelGeneration}>{tr("إلغاء")}</Button>
              )}
            </div>
            {genPhase === "cancelled" ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {tr("الشاشة رجعت لحالتها. الطلب اللي بدأ بيكمل على السيرفر، ولو خلّص هتلاقي الأسئلة في «المراجعة» والقائمة بتتحدّث لوحدها. مش هينفع تبدأ طلب جديد قبل ما ده يخلص.")}
              </p>
            ) : (
              <>
                <p className="mt-2 text-sm text-muted-foreground">
                  {genPhase === "timeout"
                    ? tr("عدّى ٤ دقايق ومفيش رد لسه. تقدر تستنى شوية كمان، أو تلغي وتجرّب تاني بعد لحظة.")
                    : tr("الطلب وصل للسيرفر ومستنيين رد الموديل. الأسئلة بتتحفظ واحدة واحدة، والعداد ده من قاعدة البيانات مش تقدير.")}
                </p>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted">
                  <div
                    className={"h-full rounded-full bg-primary " + (genSaved > 0 ? "transition-all" : "w-1/4 animate-pulse")}
                    style={genSaved > 0 ? { width: `${Math.min(100, Math.round((genSaved / genExpected) * 100))}%` } : undefined}
                  />
                </div>
                <p className="mt-2 text-sm">
                  {genSaved > 0
                    ? tr("اتحفظ {0} من {1} سؤال.", genSaved, genExpected)
                    : tr("لسه مفيش أسئلة اتحفظت. الموديل بيجهّز الدفعة الأولى.")}
                </p>
              </>
            )}
          </div>
        )}
        <label className="grid gap-2 text-sm">{tr("الوحدة")}<select className="h-11 rounded-md border bg-background px-3" value={unitId} onChange={e => { setUnitId(e.target.value); setLessonId(""); }}><option value="">{tr("المنهج كامل")}</option>{curriculum.units.map(u => <option key={u.id} value={u.id}>{u.title}</option>)}</select></label>
        <label className="grid gap-2 text-sm">{tr("الدرس")}<select required={qType === "exam"} className="h-11 rounded-md border bg-background px-3" value={lessonId} onChange={e => setLessonId(e.target.value)}><option value="">{tr("كل دروس الجزء المختار")}</option>{lessons.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
        <label className="grid gap-2 text-sm">{tr("الجزئية المطلوبة")}<Input value={topic} maxLength={300} onChange={e => setTopic(e.target.value)} placeholder={tr("مثال: دورة الماء فقط")} /></label>
        <label className="grid gap-2 text-sm">{tr("عدد الأسئلة")}<Input type="number" min={1} max={15} required value={count} onChange={e => setCount(Number(e.target.value))} /></label>
        <label className="grid gap-2 text-sm">{tr("لغة التوليد")}<select className="h-11 rounded-md border bg-background px-3" value={language} onChange={e => setLanguage(e.target.value as "ar" | "en" | "both")}><option value="ar">العربية</option><option value="en">English</option><option value="both">{tr("العربية والإنجليزية — العدد لكل لغة")}</option></select></label>
        <label className="grid gap-2 text-sm">{tr("سن الطالب")}<Input type="number" min={4} max={22} required value={age} onChange={e => setAge(Number(e.target.value))} /></label>
        <label className="grid gap-2 text-sm">{tr("الصف")}<Input value={grade} maxLength={80} placeholder={gradeQ.data && !grade ? gradeQ.data : undefined} onChange={e => { setGradeTouched(true); setGrade(e.target.value); }} /></label>
        <Button type="submit" className="min-h-12 text-base sm:col-span-2" disabled={genRunning || quoting || !lessons.length}><Sparkles className="size-5" />{genRunning ? tr("جارٍ التوليد…") : quoting ? (locale === "ar" ? "جارٍ التحقق من الرصيد…" : "Checking your balance…") : tr(names[qType])}</Button>
      </form>}
    </TabsContent>
    <TabsContent value="review" className="py-6">
      <div className="mb-4 flex flex-wrap gap-2">
        {([["needs", "يحتاج مراجعة"], ["published", "منشور"], ["all", "الكل"]] as const).map(([id, label]) => <button key={id} type="button" onClick={() => setReviewFilter(id)} className={"rounded-lg border px-4 py-2 text-sm font-bold transition-colors " + (reviewFilter === id ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>{tr(label)}</button>)}
      </div>
      {renderBatches()}
      {reviewFilter !== "published" && <div className="mt-8 space-y-4">{curriculum.lessons.map(l => <LessonPresentationTools key={l.id} courseId={courseId} lessonId={l.id} presentations={pres.data ?? []} mode="review" />)}</div>}
      {reviewFilter !== "needs" && <div className="mt-8 space-y-4">{curriculum.lessons.map(l => <LessonPresentationTools key={l.id} courseId={courseId} lessonId={l.id} presentations={pres.data ?? []} mode="history" />)}</div>}
    </TabsContent>
    {warnings.length > 0 && <ul role="status" className="mt-4 list-inside list-disc text-sm text-muted-foreground">{warnings.map((w, i) => <li key={i}>{message(w)}</li>)}</ul>}
    </Tabs>
    <GroupPublishDialog courseId={courseId} open={!!picking} onOpenChange={(v) => { if (!v) setPicking(null); }} itemLabel={picking?.title} busy={publication.isPending}
      onConfirm={(ids) => { if (picking) publication.mutate({ activityId: picking.activityId, publish: true, groupIds: ids }); setPicking(null); }} />
  </>;
}
function QuestionImage({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let live = true; supabase.storage.from("question-images").createSignedUrl(path, 45).then(({ data }) => { if (live) setUrl(data?.signedUrl ?? null); }); return () => { live = false; }; }, [path]);
  return url ? <img src={url} alt={alt} loading="lazy" className="mt-3 max-h-60 w-full rounded-lg object-contain" /> : null;
}
