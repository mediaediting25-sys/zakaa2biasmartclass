import { useI18n } from "@/lib/i18n";
import { formatDay } from "@/lib/date-format";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRoles, useSession } from "@/hooks/useSession";
import {
  getCourse,
  listDocuments,
  loadCurriculum,
  uploadCourseDocument,
} from "@/lib/api";
import { deleteDocument, processDocument, publishCourse, quoteDocument } from "@/lib/teacher.functions";
import { emitAiLimit } from "@/lib/ai-limit";
import { aiPdfAllowance, monthlyAiUsage } from "@/lib/ai-usage";
import { PacingPanel } from "@/components/LessonTools";
import { untyped } from "@/lib/center-catalog";
import { supabase } from "@/integrations/supabase/client";
import { weekdayName } from "@/components/PlanProgress";
import { TeacherMaterialsPanel } from "@/components/CourseMaterials";
import { AssessmentWorkspace } from "@/components/AssessmentWorkspace";
import { CourseGroups } from "@/components/CourseGroups";
import { InviteCodes } from "@/components/InviteCodes";
import { GroupPublishDialog, groupPublishError, useCourseGroups } from "@/components/GroupPublish";
import { grantRetake, listCourseReports, setTeacherComment } from "@/lib/reports.functions";

export const Route = createFileRoute("/_authenticated/course/$courseId")({
  /**
   * زر «عرض التقرير» في لوحة المعلم بيفتح المقرر على تبويب الطلاب ← تقارير الطلاب
   * ومفلتر على طالب واحد. من غير الباراميترز دول الصفحة بتفتح على الملفات والمواد.
   */
  validateSearch: (s: Record<string, unknown>): { tab?: string | undefined; student?: string | undefined } => ({
    tab: typeof s["tab"] === "string" && s["tab"] ? s["tab"] : undefined,
    student: typeof s["student"] === "string" && s["student"] ? s["student"] : undefined,
  }),
  head: () => ({
    meta: [
      { property: "og:title", content: "استوديو المنهج — ذكاؤبيا سمارت كلاس" },
      { property: "og:description", content: "مراجعة المنهج والأسئلة ونشر الأنشطة ومتابعة تقارير الطلاب." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "استوديو المنهج — ذكاؤبيا سمارت كلاس" },
      { name: "description", content: "مراجعة المنهج والأسئلة ونشر الأنشطة ومتابعة تقارير الطلاب." },
    ],
  }),
  component: CourseStudio,
});

function CourseStudio() {
  const { tr, locale, message } = useI18n();
const docStatusLabel: Record<string, string> = {
  pending: tr("في الانتظار"),
  uploaded: tr("تم الرفع"),
  processing: tr("جارٍ المعالجة"),
  processed: tr("تمت المعالجة"),
  failed: tr("فشلت"),
};

const statusLabel: Record<string, string> = {
  draft: tr("يحتاج مراجعة"),
  approved: tr("معتمد"),
  published: tr("منشور"),
  rejected: tr("مرفوض"),
};


  const { courseId } = Route.useParams();
  const { tab: tabParam, student: studentParam } = Route.useSearch();
  const { user } = useSession();
  const qc = useQueryClient();
  const process = useServerFn(processDocument);
  const quote = useServerFn(quoteDocument);
  const remove = useServerFn(deleteDocument);
  /** Tells the teacher what a file will cost before it starts when it draws extra credit or needs OCR, then analyses it. */
  const analyse = async (documentId: string, redo = false) => {
    const q = await quote({ data: { documentId } }).catch(() => null);
    const cost = q
      ? locale === "ar"
        ? `هياخد ${q.units} وحدة. المتاح عندك: ${q.planLeft} من باقتك و${q.credits} رصيد إضافي.`
        : `It will use ${q.units} units. You have ${q.planLeft} left in your plan and ${q.credits} extra credit.`
      : "";
    if (redo) {
      // «إعادة» بتقرا الملف من الأول ونتيجتها بتحل محل المسودة القديمة، فبنقول التكلفة والنتيجة قبل ما تبدأ.
      const ok = window.confirm(
        locale === "ar"
          ? `هيتعاد تحليل الملف من الأول، والنتيجة الجديدة هتحل محل مسودة الوحدات والدروس اللي طلعت منه في خطة الدراسة. الدروس اللي عليها أسئلة أو عروض بتفضل زي ما هي. ${cost} نكمل؟`
          : `The file will be analysed again from scratch and the new result will replace the draft it produced in the study plan. Lessons that already have questions or presentations stay as they are. ${cost} Continue?`,
      );
      if (!ok) throw new Error(locale === "ar" ? "مفيش حاجة اتغيرت. الملف زي ما هو." : "Nothing changed. The file is as it was.");
    } else if (q && (q.ocrPages > 0 || q.drawsCredit)) {
      const ok = window.confirm(
        locale === "ar"
          ? `الملف ده ${q.pages} صفحة${q.ocrPages ? ` (منها ${q.ocrPages} صفحة مصوّرة بتتقرأ بالذكاء الاصطناعي)` : ""}، وهيحسب ${q.units} وحدة. المتاح عندك: ${q.planLeft} من باقتك و${q.credits} رصيد إضافي. نكمل؟`
          : `This file has ${q.pages} pages${q.ocrPages ? ` (${q.ocrPages} scanned pages read by AI)` : ""} and will use ${q.units} units. You have ${q.planLeft} left in your plan and ${q.credits} extra credit. Continue?`,
      );
      if (!ok) throw new Error(locale === "ar" ? "لم يبدأ التحليل. الملف محفوظ، وتقدر تضغط «تحليل الملف» لما تحب." : "Analysis did not start. The file is saved; press “Analyse file” whenever you like.");
    }
    return process({ data: { documentId, language, redo } });
  };
  /** حذف الملف: بيتأكد الأول، وبيقول للمعلم اللي هيتحذف واللي هيفضل. */
  const removeDocument = async (doc: { id: string; file_name: string }) => {
    const ok = window.confirm(
      locale === "ar"
        ? `هيتحذف «${doc.file_name}» نهائيًا: الملف نفسه، وصفحاته المفهرسة، ومسودة الوحدات والدروس اللي طلعت منه واللي لسه من غير أسئلة أو عروض. الدروس اللي عليها أسئلة أو عروض بتفضل في خطة الدراسة، والمقرر وطلابه زي ما هم. مفيش رجعة.`
        : `“${doc.file_name}” will be deleted for good: the file, its indexed pages, and the draft units and lessons it produced that carry no questions or presentations. Lessons with questions or presentations stay in the study plan, and the course and its students are untouched. This cannot be undone.`,
    );
    if (!ok) return;
    setDeleting(doc.id);
    try {
      const r = await remove({ data: { documentId: doc.id } });
      toast.success(
        locale === "ar"
          ? `اتحذف «${doc.file_name}»${r.units || r.lessons ? ` مع ${r.units} وحدة و${r.lessons} درس` : ""}${r.keptLessons ? `، وفضل ${r.keptLessons} درس عليه شغل بتاعك` : ""}.`
          : `“${doc.file_name}” deleted${r.units || r.lessons ? ` with ${r.units} units and ${r.lessons} lessons` : ""}${r.keptLessons ? `; ${r.keptLessons} lessons with your own work were kept` : ""}.`,
      );
      refresh();
    } catch (e) {
      toast.error(message((e as Error).message));
    } finally {
      setDeleting(null);
    }
  };
  const publish = useServerFn(publishCourse);
  const [category, setCategory] = useState<"curriculum" | "previous_exams">("curriculum");
  const [language, setLanguage] = useState<"ar" | "en">("ar");
  /** The document whose analysis this tab started, so the row button cannot start a second one. */
  const [analysing, setAnalysing] = useState<string | null>(null);
  /** The document being deleted right now, so a second click cannot delete twice. */
  const [deleting, setDeleting] = useState<string | null>(null);

  const course = useQuery({ queryKey: ["course", courseId], queryFn: () => getCourse(courseId) });
  // This route renders the teacher studio, so it has to know how the viewer relates to this course
  // before rendering anything. Same rule as public.is_course_teacher(): the course's own teacher, or an admin.
  const rolesQ = useRoles(user);
  const enrolledQ = useQuery({
    queryKey: ["my-enrollment", courseId, user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("enrollments")
        .select("id")
        .eq("course_id", courseId)
        .eq("student_id", user!.id)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const isCourseTeacher = !!course.data && !!user && (course.data as any).teacher_id === user.id;
  const isAdmin = (rolesQ.data ?? []).includes("admin");
  const viewer: "pending" | "teacher" | "student" | "none" =
    !user || course.isLoading || rolesQ.isLoading
      ? "pending"
      : isCourseTeacher || isAdmin
        ? "teacher"
        : enrolledQ.data
          ? "student"
          : "none";
  const navigate = useNavigate();
  useEffect(() => {
    if (viewer === "student") navigate({ to: "/student", hash: `course-${courseId}`, replace: true });
  }, [viewer, navigate, courseId]);
  const docs = useQuery({ queryKey: ["docs", courseId], queryFn: () => listDocuments(courseId),
    refetchInterval: (q) => (q.state.data?.some((d) => d.processing_status === "processing" || d.processing_status === "pending") ? 3000 : false),
  });
  const cur = useQuery({ queryKey: ["curriculum", courseId], queryFn: () => loadCurriculum(courseId) });
  const usage = useQuery({ queryKey: ["ai-usage", user?.id], enabled: !!user, queryFn: () => monthlyAiUsage(user!.id) });
  const planQ = useQuery({
    queryKey: ["my-plan", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("teacher_access_periods")
        .select("plan_id, ends_at")
        .eq("teacher_id", user!.id)
        .gt("ends_at", new Date().toISOString())
        .order("ends_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data?.plan_id as string | undefined) ?? null;
    },
  });
  const allowance = usage.data ? usage.data.cap : aiPdfAllowance(planQ.data);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["docs", courseId] });
    qc.invalidateQueries({ queryKey: ["curriculum", courseId] });
    qc.invalidateQueries({ queryKey: ["course", courseId] });
    // The study-plan tab keeps its own queries; without this it showed the old unit list until a reload.
    qc.invalidateQueries({ queryKey: ["plan-units", courseId] });
    qc.invalidateQueries({ queryKey: ["plan-course", courseId] });
    qc.invalidateQueries({ queryKey: ["ai-usage"] });
  };

  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (!user) throw new Error("Please sign in");
      const id = await uploadCourseDocument({ courseId, userId: user.id, file, category });
      refresh();
      return analyse(id);
    },
    onSuccess: (r) => {
      toast.success(tr("تم التحليل: {0} وحدة، {1} درس", r.units, r.lessons));
      r.warnings.slice(0, 3).forEach((w) => toast.warning(message(w)));
      refresh();
    },
    onError: (e: Error) => {
      toast.error(message(e.message));
      refresh();
    },
  });

  const groupsQ = useCourseGroups(courseId);
  const groups = groupsQ.data?.groups ?? [];
  // Publishing needs a group that already holds a student; a course with none cannot publish at all.
  const canPublish = groups.some(g => g.students > 0);
  const [picking, setPicking] = useState(false);
  const publishAll = useMutation({
    mutationFn: (groupIds?: string[]) => publish({ data: { courseId, ...(groupIds ? { groupIds } : {}) } }),
    onSuccess: (r, ids) => {
      // بعد النشر المعلم لازم يعرف اتنشر إيه وفين، مش رقم لوحده.
      const to = groups.filter((g) => (ids ?? []).includes(g.id)).map((g) => g.name);
      toast.success(
        to.length
          ? locale === "ar"
            ? `تم نشر ${r.published} سؤال معتمد للطلاب في مجموعة: ${to.join("، ")}.`
            : `Published ${r.published} approved questions to: ${to.join(", ")}.`
          : tr("تم نشر {0} سؤال معتمد للطلاب", r.published),
      );
      r.rejected.slice(0, 3).forEach((x) => toast.warning(tr("لم يُنشر «{0}»: {1}", x.stem, x.reasons.map(message).join(locale === "ar" ? "، " : ", "))));
      qc.invalidateQueries({ queryKey: ["group-publications", courseId] });
      refresh();
    },
    onError: (e: Error) => toast.error(groupPublishError(message(e.message), locale === "ar")),
  });

  const c = cur.data;
  const [tab, setTab] = useState<"files" | "pacing" | "questions" | "students">(tabParam === "students" ? "students" : "files");
  const [studentView, setStudentView] = useState<"reports" | "attendance" | "groups" | "codes">("reports");
  // لو الرابط جه من «عرض التقرير» وفيه طالب، نفتح تبويب الطلاب ← التقارير عليه طول ما الباراميتر موجود.
  useEffect(() => {
    if (tabParam === "students") {
      setTab("students");
      setStudentView("reports");
    }
  }, [tabParam, studentParam]);
  /**
   * «نشر المعتمد» بيقول للمعلم هو عمل إيه أو ناقصه إيه. قبل كده الزرار كان بيبقى مقفول
   * فيسكت تمامًا لو مفيش مجموعة فيها طالب: مفيش رسالة، مفيش تفسير، ومفيش حاجة بتحصل.
   */
  const openPublish = () => {
    const ar = locale === "ar";
    if (!c) {
      toast.error(ar ? "لسه بجيب دروس المقرر. اضغط «نشر المعتمد» تاني بعد لحظة." : "The course lessons are still loading. Press Publish again in a moment.");
      return;
    }
    if (groupsQ.isLoading) {
      toast.error(ar ? "لسه بجيب مجموعات المقرر. اضغط «نشر المعتمد» تاني بعد لحظة." : "The course groups are still loading. Press Publish again in a moment.");
      return;
    }
    if (groupsQ.isError) {
      toast.error(ar ? "تعذر تحميل مجموعات المقرر، فمش عارفين هنشر لمين. حدّث الصفحة وجرّب تاني." : "Could not load the course groups, so there is nowhere to publish. Refresh the page and try again.");
      return;
    }
    if (!canPublish) {
      toast.error(
        groups.length
          ? ar
            ? "النشر مقفول: المجموعات اللي عندك فيها مفيش طالب واحد. ضيف الطلاب لمجموعة من تبويب «الطلاب» ← «المجموعات»، وبعدها اضغط «نشر المعتمد» تاني."
            : "Publishing is locked: none of your groups has a student yet. Add students to a group under Students → Groups, then press Publish again."
          : ar
            ? "النشر مقفول: المقرر مالوش مجموعات. اعمل مجموعة من تبويب «الطلاب» ← «المجموعات» وضيف فيها طالب، وبعدها اضغط «نشر المعتمد» تاني."
            : "Publishing is locked: this course has no groups yet. Create one under Students → Groups, add a student to it, then press Publish again.",
        { duration: 12000 },
      );
      setTab("students");
      setStudentView("groups");
      return;
    }
    setPicking(true);
  };
  const tabs: { id: typeof tab; label: string }[] = [
    { id: "files", label: tr("الملفات والمواد") },
    { id: "pacing", label: tr("خطة الدراسة") },
    { id: "questions", label: tr("الأسئلة والأنشطة") },
    { id: "students", label: tr("الطلاب") },
  ];
  if (viewer === "pending") {
    return (
      <AppShell title={tr("المقرر")} homeTo="/teacher">
        <p className="p-6 text-sm text-muted-foreground">{tr("جارٍ التحميل…")}</p>
      </AppShell>
    );
  }
  if (viewer === "student") {
    return (
      <AppShell title={tr("المقرر")} homeTo="/student">
        <p className="p-6 text-sm text-muted-foreground">{tr("جارٍ تحويلك إلى صفحتك في المقرر…")}</p>
      </AppShell>
    );
  }
  if (viewer === "none") {
    return (
      <AppShell title={tr("المقرر")} homeTo="/">
        <section className="surface mx-auto max-w-lg rounded-2xl p-6 text-center">
          <h1 className="mb-2 font-display text-lg font-bold">{tr("هذا المقرر غير متاح لك")}</h1>
          <p className="mb-4 text-sm text-muted-foreground">{tr("المقرر مش موجود، أو إنك مش مسجل فيه. لو معاك رمز انضمام، اطلبه من معلمك.")}</p>
          <Button asChild><Link to="/student">{tr("رجوع إلى مقرراتي")}</Link></Button>
        </section>
      </AppShell>
    );
  }
  return (
    <>
    <AppShell
      title={course.data?.title ?? tr("المقرر")}
      subtitle={tr("ارفع الكتاب، راجع ما استخرجه الذكاء الاصطناعي مع المصدر، ثم اعتمد وانشر")}
      homeTo="/teacher"
      nav={[{ to: "/teacher", label: tr("مقرراتي") }]}
      actions={
        <div className="flex items-center gap-3">
          <Button onClick={openPublish} disabled={publishAll.isPending} title={!canPublish ? tr("أنشئ مجموعة فيها طالب واحد على الأقل قبل النشر") : undefined}>
            {publishAll.isPending ? tr("جارٍ النشر…") : tr("نشر المعتمد")}
          </Button>
          {!canPublish && !groupsQ.isLoading && !groupsQ.isError && (
            <button type="button" onClick={() => { setTab("students"); setStudentView("groups"); }} className="text-sm font-bold text-amber-600 underline">
              {tr("أنشئ مجموعة فيها طالب أولًا")}
            </button>
          )}
        </div>
      }
    >
      <div role="tablist" className="mb-6 flex flex-nowrap gap-2 overflow-x-auto border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => {
              setTab(t.id);
              if (t.id === "pacing") {
                qc.invalidateQueries({ queryKey: ["plan-units", courseId] });
                qc.invalidateQueries({ queryKey: ["plan-course", courseId] });
              }
            }}
            className={
              "shrink-0 whitespace-nowrap rounded-t-xl px-4 py-3 text-sm font-bold transition-colors sm:px-5 " +
              (tab === t.id ? "border-b-2 border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")
            }
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className={tab === "files" ? "" : "hidden"}>
      <section className="surface mb-8 rounded-2xl p-5">
        <h2 className="mb-3 font-display text-lg font-bold">{tr("ملفات المقرر")}</h2>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
            value={category}
            onChange={(e) => setCategory(e.target.value as typeof category)}
          >
            <option value="curriculum">{tr("كتاب / منهج")}</option>
            <option value="previous_exams">{tr("امتحانات سابقة")}</option>
          </select>
          <label className="flex items-center gap-2 text-sm">{tr("لغة التوليد")}<select className="h-10 rounded-md border bg-background px-3" value={language} onChange={e => setLanguage(e.target.value as "ar" | "en")}><option value="ar">العربية</option><option value="en">English</option></select></label>
          {usage.data && (
            <span className="text-xs text-muted-foreground">
              {allowance === null
                ? locale === "ar"
                  ? `ملفات التحليل بالذكاء الاصطناعي هذا الشهر: ${usage.data.used}`
                  : `AI analysis files this month: ${usage.data.used}`
                : locale === "ar"
                  ? `ملفات التحليل بالذكاء الاصطناعي هذا الشهر: ${usage.data.used} من ${allowance}`
                  : `AI analysis files this month: ${usage.data.used} of ${allowance}`}
              {usage.data.credits > 0 && (locale === "ar" ? ` · رصيد إضافي: ${usage.data.credits}` : ` · extra credit: ${usage.data.credits}`)}
            </span>
          )}
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">
            <FileUp className="size-4" />
            {upload.isPending ? tr("جارٍ الرفع والتحليل…") : tr("رفع PDF")}
            <input
              type="file"
              accept="application/pdf"
              className="hidden"
              disabled={upload.isPending}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload.mutate(f);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <ul className="space-y-2 text-sm">
          {docs.data?.map((d) => (
            <li key={d.id} className="document-row flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
              <span className="min-w-0 flex-1 basis-40">
                <span className="block truncate">{d.file_name}</span>
                {d.processing_status === "processing" && (
                  <span className="mt-1 block">
                    <span className="block h-1.5 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full w-1/3 animate-pulse rounded-full bg-primary" />
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {tr("جارٍ قراءة الصفحات")}{d.page_count ? tr(" ({0} صفحة)", d.page_count) : ""} {tr("— الكتب المصورة والكبيرة (أكثر من 200 صفحة) قد تستغرق عدة دقائق، لا تغلق الصفحة.")}
                    </span>
                  </span>
                )}
              </span>
              <span className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
                {d.processing_error && <span className="max-w-full break-words text-destructive">{message(d.processing_error)}</span>}
                <Badge variant="secondary">{docStatusLabel[d.processing_status] ?? d.processing_status}</Badge>
                {(d.processing_status === "failed" || d.processing_status === "uploaded" || d.processing_status === "processed") && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={upload.isPending || analysing !== null}
                    onClick={async () => {
                      // The row stays clickable for a few seconds after a run starts, so the second click is refused
                      // here as well as on the server.
                      if (analysing !== null) return;
                      const redo = d.processing_status === "processed";
                      setAnalysing(d.id);
                      try {
                        const r = await analyse(d.id, redo);
                        if (redo) {
                          toast.success(locale === "ar" ? `تمت الإعادة: ${r.units} وحدة، ${r.lessons} درس` : `Redone: ${r.units} units, ${r.lessons} lessons`);
                          r.warnings.slice(0, 3).forEach((w) => toast.warning(message(w)));
                        }
                        refresh();
                      } catch (e) {
                        const err = e as Error;
                        emitAiLimit(e);
                        toast.error(message(err.message));
                        refresh();
                      } finally {
                        setAnalysing(null);
                      }
                    }}
                  >
                    {analysing === d.id ? tr("جارٍ التحليل…") : d.processing_status === "uploaded" ? tr("تحليل الملف") : tr("إعادة")}
                  </Button>
                )}
                {d.processing_status !== "processing" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-destructive hover:text-destructive"
                    title={tr("حذف")}
                    aria-label={tr("حذف")}
                    disabled={deleting !== null || analysing !== null}
                    onClick={() => removeDocument(d)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </span>
            </li>
          ))}
          {!docs.data?.length && <li className="text-muted-foreground">{tr("لم يُرفع أي ملف بعد.")}</li>}
        </ul>
      </section>

      <TeacherMaterialsPanel courseId={courseId} />
      </div>

      <div className={tab === "pacing" ? "" : "hidden"}>
        <PacingPanel courseId={courseId} />
      </div>

      <div className={tab === "questions" ? "" : "hidden"}>
        {c && <AssessmentWorkspace courseId={courseId} curriculum={c} refresh={refresh} />}
      </div>

      <div className={tab === "students" ? "" : "hidden"}>
        <div role="tablist" aria-label={tr("الطلاب")} className="mb-5 inline-flex flex-wrap gap-1 rounded-xl border border-border p-1">
          {(["reports", "attendance", "groups", "codes"] as const).map((view) => (
            <button key={view} type="button" role="tab" aria-selected={studentView === view} onClick={() => setStudentView(view)}
              className={"rounded-lg px-4 py-2 text-sm font-bold transition-colors " + (studentView === view ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
              {view === "reports" ? tr("تقارير الطلاب") : view === "attendance" ? tr("الحضور والغياب") : view === "groups" ? tr("المجموعات") : tr("أكواد الدعوة")}
            </button>
          ))}
        </div>
        <div className={studentView === "reports" ? "" : "hidden"}>
          <StudentReports courseId={courseId} studentId={studentParam} />
        </div>
        <div className={studentView === "attendance" ? "" : "hidden"}>
          <AttendancePanel courseId={courseId} />
        </div>
        <div className={studentView === "groups" ? "" : "hidden"}>
          <CourseGroups courseId={courseId} />
        </div>
        <div className={studentView === "codes" ? "" : "hidden"}>
          <InviteCodes courseId={courseId} />
        </div>
      </div>
    </AppShell>
    <GroupPublishDialog courseId={courseId} open={picking} onOpenChange={setPicking} busy={publishAll.isPending}
      onConfirm={(ids) => { publishAll.mutate(ids); setPicking(false); }} />
    </>
  );
}

type Report = {
  id: string;
  studentId: string;
  studentName: string;
  activityTitle: string;
  score: number | null;
  maxScore: number | null;
  submittedAt: string | null;
  teacherComment: string | null;
  retakeGranted: boolean;
  answers: { stem: string; choice: string | null; correctAnswer: string | null; isCorrect: boolean | null; score: number | null; points: number }[];
};

function StudentReports({ courseId, studentId }: { courseId: string; studentId?: string | undefined }) {
  const { tr, locale, message } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** لما الصفحة تتفتح من «عرض التقرير» بنعرض تقارير الطالب ده لوحده، وفيه زرار يرجع لكل الطلاب. */
  const [only, setOnly] = useState<string | null>(studentId ?? null);
  useEffect(() => {
    setOnly(studentId ?? null);
  }, [studentId]);
  const { data, isLoading } = useQuery({
    queryKey: ["course-reports", courseId],
    queryFn: () => listCourseReports({ data: { courseId } }),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["course-reports", courseId] });

  const retake = useMutation({
    mutationFn: (attemptId: string) => grantRetake({ data: { attemptId } }),
    onSuccess: () => { toast.success(tr("تم السماح للطالب بإعادة الحل")); refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const comment = useMutation({
    mutationFn: (a: { attemptId: string; comment: string }) => setTeacherComment({ data: a }),
    onSuccess: () => { toast.success(tr("تم حفظ التعليق — سيظهر للطالب وولي أمره")); refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });

  const allReports = (data?.reports ?? []) as Report[];
  const reports = only ? allReports.filter((r) => r.studentId === only) : allReports;
  return (
    <section className="surface mt-8 rounded-2xl p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-bold">{tr("تقارير الطلاب")}</h2>
        {only && (
          <div className="flex items-center gap-2">
            {reports[0] && <Badge variant="secondary">{reports[0].studentName}</Badge>}
            <Button size="sm" variant="outline" onClick={() => setOnly(null)}>
              {tr("عرض كل الطلاب")}
            </Button>
          </div>
        )}
      </div>
      {isLoading ? (
        <p className="text-sm text-muted-foreground">{tr("جارٍ التحميل…")}</p>
      ) : !reports.length ? (
        <p className="text-sm text-muted-foreground">
          {only ? tr("الطالب ده لسه مسلّمش أي نشاط.") : tr("لم يسلّم أي طالب نشاطاً بعد.")}
        </p>
      ) : (
        <ul className="space-y-3">
          {reports.map((r) => (
            <li key={r.id} className="report-card rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">{r.studentName === "طالب" ? tr("طالب") : r.studentName}</p>
                  <p className="text-sm text-muted-foreground">
                    {r.activityTitle} · {r.submittedAt ? <span dir="ltr">{formatDay(r.submittedAt, locale === "ar")}</span> : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={Number(r.maxScore) > 0 && Number(r.score ?? 0) / Number(r.maxScore) >= 0.5 ? "default" : "destructive"}>
                    <span dir="ltr">{Number(r.maxScore) > 0 ? `${r.score ?? 0} / ${r.maxScore}` : `${r.score ?? 0}`}</span>
                  </Badge>
                  <Button size="sm" variant="outline" onClick={() => setOpen(open === r.id ? null : r.id)}>
                    {open === r.id ? tr("إخفاء الإجابات") : tr("عرض الإجابات")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={r.retakeGranted || retake.isPending}
                    onClick={() => retake.mutate(r.id)}
                  >
                    {r.retakeGranted ? tr("إعادة الحل مفتوحة") : tr("السماح بإعادة الحل")}
                  </Button>
                </div>
              </div>

              {open === r.id && (
                <ul className="mt-3 space-y-2 border-t border-border pt-3 text-sm">
                  {r.answers.map((an, i) => (
                    <li key={i} className="rounded-lg bg-muted/50 p-3">
                      <p className="mb-1 font-medium">{i + 1}. {an.stem}</p>
                      <p>
                        {tr("إجابة الطالب:")} <span className={an.isCorrect ? "text-primary" : "text-destructive"}>{an.choice ?? "—"}</span>
                        {an.isCorrect ? " ✓" : tr(" — الصحيحة: {0}", an.correctAnswer ?? "—")}
                      </p>
                    </li>
                  ))}
                  {!r.answers.length && <li className="text-muted-foreground">{tr("لا توجد إجابات مسجلة.")}</li>}
                </ul>
              )}

              <form
                className="mt-3 flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  comment.mutate({ attemptId: r.id, comment: drafts[r.id] ?? r.teacherComment ?? "" });
                }}
              >
                <Input
                  placeholder={tr("تعليقك على نتيجة الطالب (يظهر للطالب وولي أمره)")}
                  value={drafts[r.id] ?? r.teacherComment ?? ""}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) => setDrafts((d) => ({ ...d, [r.id]: e.target.value }))}
                />
                <Button type="submit" size="sm" disabled={comment.isPending}>{tr("حفظ التعليق")}</Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type AttStatus = "present" | "absent" | "late" | "excused";
const ATT_LABELS: [AttStatus, string, string][] = [["present", "حاضر", "Present"], ["absent", "غائب", "Absent"], ["late", "متأخر", "Late"], ["excused", "بعذر", "Excused"]];

function AttendancePanel({ courseId }: { courseId: string }) {
  const { locale, message } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const [date, setDate] = useState(localToday);
  const students = useQuery({
    queryKey: ["att-students", courseId],
    queryFn: async () => {
      const { data: en, error } = await supabase.from("enrollments").select("student_id").eq("course_id", courseId);
      if (error) throw error;
      const ids = (en ?? []).map((e) => e.student_id);
      if (!ids.length) return [] as { id: string; name: string }[];
      const { data: pr, error: pe } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
      if (pe) throw pe;
      const byId = new Map((pr ?? []).map((p) => [p.id, p.full_name || p.email || ""]));
      return ids.map((id) => ({ id, name: byId.get(id) || (ar ? "طالب" : "Student") })).sort((a, b) => a.name.localeCompare(b.name, ar ? "ar" : "en"));
    },
  });
  const rows = useQuery({
    queryKey: ["att-rows", courseId],
    queryFn: async () => {
      const { data, error } = await untyped.from("course_attendance").select("student_id, session_date, status").eq("course_id", courseId);
      if (error) throw error;
      return (data ?? []) as { student_id: string; session_date: string; status: AttStatus }[];
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["att-rows", courseId] });
  const mark = useMutation({
    mutationFn: async (v: { studentId: string; status: AttStatus | null }) => {
      const q = v.status
        ? await untyped.from("course_attendance").upsert({ course_id: courseId, student_id: v.studentId, session_date: date, status: v.status, updated_at: new Date().toISOString() }, { onConflict: "course_id,student_id,session_date" })
        : await untyped.from("course_attendance").delete().eq("course_id", courseId).eq("student_id", v.studentId).eq("session_date", date);
      if (q.error) throw new Error(q.error.message);
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const allPresent = useMutation({
    mutationFn: async () => {
      const have = new Set((rows.data ?? []).filter((r) => r.session_date === date).map((r) => r.student_id));
      const todo = (students.data ?? []).filter((s) => !have.has(s.id)).map((s) => ({ course_id: courseId, student_id: s.id, session_date: date, status: "present" }));
      if (!todo.length) return;
      const { error } = await untyped.from("course_attendance").insert(todo);
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(message(e.message)),
  });

  const list = students.data ?? [];
  const all = rows.data ?? [];
  const today = new Map(all.filter((r) => r.session_date === date).map((r) => [r.student_id, r.status]));
  const dayCount = new Set(all.map((r) => r.session_date)).size;
  const countFor = (id: string) => {
    const c = { present: 0, absent: 0, late: 0, excused: 0 };
    for (const r of all) if (r.student_id === id) c[r.status]++;
    return c;
  };
  return (
    <section className="surface mt-2 rounded-2xl p-5">
      <h2 className="mb-1 font-display text-lg font-bold">{ar ? "الحضور والغياب" : "Attendance"}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{ar ? "اختر تاريخ الحصة وسجّل حالة كل طالب. التسجيل بيتحفظ فورًا. الطالب وولي أمره بيشوفوه فقط ومش بيقدروا يعدلوا." : "Pick the session date and mark each student. It saves right away. Students and parents can only view it."}</p>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">{ar ? "تاريخ الحصة" : "Session date"}<Input type="date" value={date} max={localToday()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <span className="pb-2 text-sm text-muted-foreground">{weekdayName(date, ar)}</span>
        <Button type="button" variant="outline" size="sm" disabled={allPresent.isPending || !list.length} onClick={() => allPresent.mutate()}>{ar ? "الكل حاضر (للي لسه متسجلش)" : "All present (unmarked)"}</Button>
        <span className="pb-2 text-xs text-muted-foreground">{ar ? `عدد الأيام المسجلة: ${dayCount}` : `Days recorded: ${dayCount}`}</span>
      </div>
      {students.isLoading || rows.isLoading ? <p className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
        : rows.isError ? <p role="alert" className="text-sm text-destructive">{ar ? "تعذر تحميل الحضور" : "Could not load attendance"}</p>
        : !list.length ? <p className="text-sm text-muted-foreground">{ar ? "لا يوجد طلاب مسجلون في المقرر بعد." : "No students enrolled yet."}</p> : (
        <ul className="divide-y divide-border">
          {list.map((s) => {
            const cur = today.get(s.id) ?? null;
            const c = countFor(s.id);
            const total = c.present + c.absent + c.late + c.excused;
            return (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="break-words font-medium">{s.name}</p>
                  <p className="text-xs text-muted-foreground">{total ? (ar ? `حاضر ${c.present} · غائب ${c.absent} · متأخر ${c.late} · بعذر ${c.excused} · نسبة الحضور ${Math.round(((c.present + c.late) / total) * 100)}%` : `Present ${c.present} · Absent ${c.absent} · Late ${c.late} · Excused ${c.excused} · ${Math.round(((c.present + c.late) / total) * 100)}% attended`) : (ar ? "لا يوجد سجل بعد" : "No record yet")}</p>
                </div>
                <div className="flex flex-wrap gap-1.5" role="group">
                  {ATT_LABELS.map(([k, a, e]) => (
                    <Button key={k} type="button" size="sm" variant={cur === k ? (k === "absent" ? "destructive" : "default") : "outline"} aria-pressed={cur === k} disabled={mark.isPending}
                      onClick={() => mark.mutate({ studentId: s.id, status: cur === k ? null : k })}>{ar ? a : e}</Button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
