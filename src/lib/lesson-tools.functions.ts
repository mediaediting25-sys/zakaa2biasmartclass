import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireLiveAccount } from "@/lib/live-account-middleware";
import { buildPlan, unitsForTerm } from "./pacing";
import { requireTeacherAccess } from "./teacher-access";
import { PRESENTATION_STYLES } from "./presentation-styles";

export const saveCoursePlan = createServerFn({ method: "POST" }).middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ courseId: z.string().uuid(), start: z.string().date(), end: z.string().date(), perPeriod: z.number().int().min(1).max(30), period: z.enum(["week", "month"]), reviewPerUnit: z.boolean() }).refine(d => d.end >= d.start && d.perPeriod <= (d.period === "week" ? 7 : 30), "راجع تواريخ الخطة وعدد الحصص في الأسبوع").parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed, error } = await context.supabase.rpc("is_course_teacher", { _course_id: data.courseId });
    if (error || !allowed) throw new Error("غير مصرح");
    await requireTeacherAccess(context.supabase);
    const [units, lessons] = await Promise.all([
      context.supabase.from("units").select("id, title").eq("course_id", data.courseId).neq("status", "rejected").order("position"),
      context.supabase.from("lessons").select("id, unit_id, title").eq("course_id", data.courseId).neq("status", "rejected").order("position"),
    ]);
    if (units.error || lessons.error) throw new Error("تعذر تحميل المنهج");
    const schedule = buildPlan({ ...data, units: units.data ?? [], lessons: lessons.data ?? [] });
    if (!schedule.length) throw new Error("ارفع المنهج وحلّله أولاً");
    const { error: saveError } = await context.supabase.from("course_plans").upsert({ course_id: data.courseId, start_date: data.start, end_date: data.end, sessions_per_period: data.perPeriod, period: data.period, review_per_unit: data.reviewPerUnit, schedule }, { onConflict: "course_id" });
    if (saveError) throw saveError;
    return { schedule };
  });

export const generatePresentation = createServerFn({ method: "POST" }).middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ lessonId: z.string().uuid(), language: z.enum(["ar", "en", "both"]), age: z.number().int().min(4).max(22), count: z.number().int().min(1).max(10).default(3), topic: z.string().trim().max(300).default(""), grade: z.string().trim().max(80).default(""), style: z.enum(PRESENTATION_STYLES).default("living_book") }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: lesson } = await context.supabase.from("lessons").select("course_id").eq("id", data.lessonId).maybeSingle();
    if (!lesson) throw new Error("الدرس غير موجود");
    const { data: allowed } = await context.supabase.rpc("is_course_teacher", { _course_id: lesson.course_id });
    if (!allowed) throw new Error("غير مصرح");
    await requireTeacherAccess(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // The unit is taken before the AI module is loaded, so an exhausted teacher is refused at once.
    const { reserveAi, refundAi } = await import("@/server/ai-quota.server");
    const languages: ("ar" | "en")[] = data.language === "both" ? ["ar", "en"] : [data.language];
    // One unit per language, taken before the first model call. Nothing is saved until all of them are built, so a failure refunds everything.
    const eventId = await reserveAi(supabaseAdmin, context.userId, "presentation", languages.length, `lesson:${data.lessonId}`);
    try {
      const { buildPresentation } = await import("@/server/ai/presentations.server");
      const rows = [];
      for (const language of languages) {
        const result = await buildPresentation(context.supabase, data.lessonId, language, data.age, data);
        rows.push({ lesson_id: data.lessonId, course_id: result.courseId, language, title: result.title, slides: result.slides, created_by: context.userId, status: "draft" as const, style: data.style });
      }
      const { data: saved, error } = await context.supabase.from("lesson_presentations").insert(rows).select("id");
      if (error) throw error;
      return saved;
    } catch (e) {
      await refundAi(supabaseAdmin, eventId);
      throw e;
    }
  });

/** Publish or hide one presentation. A course split into groups gets the presentation published to the chosen groups only. */
export const publishPresentation = createServerFn({ method: "POST" }).middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ presentationId: z.string().uuid(), publish: z.boolean(), groupIds: z.array(z.string().uuid()).max(100).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: pres, error: readError } = await context.supabase.from("lesson_presentations").select("course_id").eq("id", data.presentationId).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!pres) throw new Error("العرض غير موجود");
    await assertTeacher(context, pres.course_id);
    const db = context.supabase as unknown as { from: (table: string) => any; rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }> };
    const { error } = await db.from("lesson_presentations").update({ status: data.publish ? "published" : "draft" }).eq("id", data.presentationId);
    if (error) throw new Error(error.message);
    if (data.publish) {
      if (data.groupIds?.length) {
        const r = await db.rpc("publish_item_to_groups", { _course_id: pres.course_id, _item_type: "presentation", _item_id: data.presentationId, _group_ids: data.groupIds });
        if (r.error) throw new Error(r.error.message);
      }
    } else {
      const g = await db.from("course_groups").select("id").eq("course_id", pres.course_id);
      if (g.error) throw new Error(g.error.message);
      const ids = ((g.data ?? []) as { id: string }[]).map(x => x.id);
      if (ids.length) {
        const r = await db.rpc("unpublish_item_from_groups", { _course_id: pres.course_id, _item_type: "presentation", _item_id: data.presentationId, _group_ids: ids });
        if (r.error) throw new Error(r.error.message);
      }
    }
    return { published: data.publish };
  });

type Db = { from: (table: string) => any };
type Cur = { units: { id: string; title: string }[]; lessons: { id: string; unit_id: string; title: string }[] };

async function loadCurriculum(supabase: any, courseId: string): Promise<Cur> {
  const [units, lessons] = await Promise.all([
    supabase.from("units").select("id, title").eq("course_id", courseId).neq("status", "rejected").order("position"),
    supabase.from("lessons").select("id, unit_id, title").eq("course_id", courseId).neq("status", "rejected").order("position"),
  ]);
  if (units.error || lessons.error) throw new Error("تعذر تحميل المنهج");
  return { units: units.data ?? [], lessons: lessons.data ?? [] };
}

const termShape = z.object({
  term: z.union([z.literal(1), z.literal(2)]),
  start: z.string().date(),
  end: z.string().date(),
  perPeriod: z.number().int().min(1).max(30),
  period: z.enum(["week", "month"]),
  sessionMinutes: z.number().int().min(15).max(480),
  reviewPerUnit: z.boolean(),
  unitIds: z.array(z.string().uuid()).max(200),
}).refine((d) => d.end >= d.start && d.perPeriod <= (d.period === "week" ? 7 : 30), "راجع تواريخ الخطة وعدد الحصص في الأسبوع");

const infoShape = z.object({
  groupName: z.string().trim().max(80),
  className: z.string().trim().max(80),
  academicYear: z.string().trim().max(20),
  subjectName: z.string().trim().max(80),
});

async function assertTeacher(context: { supabase: any }, courseId: string) {
  const { data: allowed, error } = await context.supabase.rpc("is_course_teacher", { _course_id: courseId });
  if (error || !allowed) throw new Error("غير مصرح");
  await requireTeacherAccess(context.supabase);
}

function termRow(courseId: string, t: z.infer<typeof termShape>, cur: Cur) {
  const schedule = buildPlan({ start: t.start, end: t.end, perPeriod: t.perPeriod, period: t.period, reviewPerUnit: t.reviewPerUnit, units: unitsForTerm(cur.units, t.unitIds), lessons: cur.lessons });
  return {
    schedule,
    row: { course_id: courseId, term: t.term, start_date: t.start, end_date: t.end, sessions_per_period: t.perPeriod, period: t.period, session_minutes: t.sessionMinutes, review_per_unit: t.reviewPerUnit, unit_ids: t.unitIds, schedule },
  };
}

/** Saves one term of the curriculum plan (and the group info). Term 1 is also mirrored into the old course_plans table. */
export const saveTermPlan = createServerFn({ method: "POST" }).middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ courseId: z.string().uuid(), info: infoShape, plan: termShape }).parse(d))
  .handler(async ({ data, context }) => {
    await assertTeacher(context, data.courseId);
    const db = context.supabase as unknown as Db;
    const cur = await loadCurriculum(context.supabase, data.courseId);
    const { schedule, row } = termRow(data.courseId, data.plan, cur);
    if (!schedule.length) throw new Error("اختر وحدات فيها دروس، وتأكد من التواريخ");
    const a = await db.from("course_term_plans").upsert(row, { onConflict: "course_id,term" });
    if (a.error) throw new Error(a.error.message);
    const b = await db.from("course_plan_info").upsert({ course_id: data.courseId, group_name: data.info.groupName, class_name: data.info.className, academic_year: data.info.academicYear, subject_name: data.info.subjectName }, { onConflict: "course_id" });
    if (b.error) throw new Error(b.error.message);
    if (data.plan.term === 1) {
      const c = await db.from("course_plans").upsert({ course_id: data.courseId, start_date: data.plan.start, end_date: data.plan.end, sessions_per_period: data.plan.perPeriod, period: data.plan.period, review_per_unit: data.plan.reviewPerUnit, schedule }, { onConflict: "course_id" });
      if (c.error) throw new Error(c.error.message);
    }
    return { schedule };
  });

/** Copies the whole plan (both terms, dates, minutes, info) from one group to other groups of the same teacher; only the group name changes. Units are matched by their order in the course. */
export const copyPlanToGroups = createServerFn({ method: "POST" }).middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ sourceCourseId: z.string().uuid(), targets: z.array(z.object({ courseId: z.string().uuid(), groupName: z.string().trim().min(1).max(80) })).min(1).max(10) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertTeacher(context, data.sourceCourseId);
    const db = context.supabase as unknown as Db;
    const [infoRes, termsRes, srcCur] = await Promise.all([
      db.from("course_plan_info").select("class_name, academic_year, subject_name").eq("course_id", data.sourceCourseId).maybeSingle(),
      db.from("course_term_plans").select("term, start_date, end_date, sessions_per_period, period, session_minutes, review_per_unit, unit_ids").eq("course_id", data.sourceCourseId),
      loadCurriculum(context.supabase, data.sourceCourseId),
    ]);
    if (infoRes.error || termsRes.error) throw new Error("تعذر تحميل الخطة");
    const terms: any[] = termsRes.data ?? [];
    if (!terms.length) throw new Error("احفظ الخطة أولاً");
    const results: { courseId: string; ok: boolean; reason?: string }[] = [];
    for (const target of data.targets) {
      try {
        if (target.courseId === data.sourceCourseId) throw new Error("نفس المجموعة");
        await assertTeacher(context, target.courseId);
        const cur = await loadCurriculum(context.supabase, target.courseId);
        const rows = terms.map((t) => {
          const unitIds = srcCur.units.map((u, i) => (t.unit_ids as string[]).includes(u.id) ? cur.units[i]?.id : undefined).filter((x): x is string => !!x);
          return termRow(target.courseId, { term: t.term, start: t.start_date, end: t.end_date, perPeriod: t.sessions_per_period, period: t.period, sessionMinutes: t.session_minutes, reviewPerUnit: t.review_per_unit, unitIds }, cur);
        });
        if (rows.every((r) => !r.schedule.length)) throw new Error("منهج المجموعة فاضي");
        const a = await db.from("course_term_plans").upsert(rows.map((r) => r.row), { onConflict: "course_id,term" });
        if (a.error) throw new Error(a.error.message);
        const i = infoRes.data ?? {};
        const b = await db.from("course_plan_info").upsert({ course_id: target.courseId, group_name: target.groupName, class_name: i.class_name ?? "", academic_year: i.academic_year ?? "", subject_name: i.subject_name ?? "" }, { onConflict: "course_id" });
        if (b.error) throw new Error(b.error.message);
        const first = rows.find((r) => r.row.term === 1);
        if (first?.schedule.length) {
          const r = first.row;
          const c = await db.from("course_plans").upsert({ course_id: target.courseId, start_date: r.start_date, end_date: r.end_date, sessions_per_period: r.sessions_per_period, period: r.period, review_per_unit: r.review_per_unit, schedule: r.schedule }, { onConflict: "course_id" });
          if (c.error) throw new Error(c.error.message);
        }
        results.push({ courseId: target.courseId, ok: true });
      } catch (e) {
        results.push({ courseId: target.courseId, ok: false, reason: e instanceof Error ? e.message : "فشل" });
      }
    }
    return { results };
  });
