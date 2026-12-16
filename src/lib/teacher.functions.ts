import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireLiveAccount } from "@/lib/live-account-middleware";
import { questionIssues } from "./lesson-tools";
import { assessmentOptions, batchReadyForPublication, buildActivityTitle, distributeQuestionCount, canDeleteQuestion, canDeleteActivity, isRepeatedQuestion } from "./assessment";
import { requireTeacherAccess } from "./teacher-access";
import { fileUnits, quizUnits, parseAiLimit } from "./ai-limit";
import { attemptsLabel, errorText } from "./teacher-document-errors.server";

async function assertTeacher(supabase: any, courseId: string) {
  const { data, error } = await supabase.rpc("is_course_teacher", { _course_id: courseId });
  if (error || !data) throw new Error("غير مصرح — not the course teacher");
  await requireTeacherAccess(supabase);
}

/** Turns a pipeline or gateway failure into one plain sentence a teacher can act on. */
function plainError(raw: string): string {
  const m = raw.toLowerCase();
  if (m.includes("file download failed") || m.includes("تعذّر تحميل الملف"))
    return "الملف المرفوع مش موجود في التخزين، فمفيش حاجة نقراها. امسح السطر ده وارفع الملف تاني.";
  if (m.includes("صفحة") && (m.includes("كبيرة") || m.includes("لم تُقرأ"))) return raw;
  if (m.includes("no readable text") || m.includes("تعذّر استخراج نص"))
    return "الملف ده صور بدون نص مقروء. ارفع نسخة PDF فيها نص (تصدير من Word أو Google Docs) بدل صورة ممسوحة.";
  if (m.includes("429") || m.includes("rate limit") || m.includes("busy") || m.includes("503"))
    return "خدمة التحليل مشغولة دلوقتي. استنى دقيقة واضغط «إعادة» — الملف محفوظ ومش هتحتاج ترفعه تاني.";
  if (m.includes("timeout") || m.includes("timed out") || m.includes("aborted") || m.includes("budget"))
    return "التحليل أخد وقت أطول من المسموح، غالبًا لأن الكتاب كبير. اضغط «إعادة» على نفس الملف؛ ولو اتكرر، ارفع الكتاب في جزأين.";
  if (m.includes("json") || m.includes("schema") || m.includes("parse") || m.includes("غير مكتمل") || m.includes("غير صالح"))
    return "التحليل وقف وهو بيقرا رد الموديل. الملف محفوظ وصفحاته اتفهرست، وأي وحدات اتسجلت قبل الوقفة هتلاقيها في «خطة الدراسة». اضغط «إعادة»؛ ولو اتكرر، استنى شوية وجرّب تاني.";
  if (m.includes("jwt") || m.includes("غير مصرح") || m.includes("not the course teacher") || m.includes("session"))
    return "الجلسة انتهت أو حسابك مش مدرس المقرر ده. سجّل خروج ودخول تاني وجرّب.";
  if (m.includes("fetch failed") || m.includes("network") || m.includes("502") || m.includes("504"))
    return "الاتصال بخدمة التحليل اتقطع. اضغط «إعادة» — الملف محفوظ.";
  return raw;
}

/** Index a PDF and extract a grounded curriculum draft (never auto-published). */
export const processDocument = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) =>
    z.object({ documentId: z.string().uuid(), language: z.enum(["ar", "en"]).optional(), redo: z.boolean().optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: doc, error } = await context.supabase
      .from("documents")
      .select("id, course_id, storage_path, category, processing_status")
      .eq("id", data.documentId)
      .maybeSingle();
    if (error || !doc) throw new Error("المستند غير موجود — document not found");
    await assertTeacher(context.supabase, doc.course_id);
    // «إعادة» على ملف خلص تحليله قبل كده: نتيجته القديمة لسه في خطة الدراسة، فلازم نعرف نرجّعها لو الإعادة فشلت.
    const wasProcessed = doc.processing_status === "processed";
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { checkedDocumentObjectKey, indexDocument, extractCurriculum } = await import("@/server/ai/pipelines.server");
    checkedDocumentObjectKey(doc);
    const { reserveAi, refundAi } = await import("@/server/ai-quota.server");
    // Claim the file with one conditional UPDATE, before anything else. The old read-then-write check let two
    // clicks that arrived together both pass it, and both reserved a unit for the same pages.
    const { data: claimed, error: claimError } = await supabaseAdmin
      .from("documents")
      .update({ processing_status: "processing", processing_error: null })
      .eq("id", doc.id)
      .eq("course_id", doc.course_id)
      .eq("storage_path", doc.storage_path)
      .or("processing_status.neq.processing,processing_status.is.null")
      .select("id");
    if (claimError) throw new Error(claimError.message);
    if (!claimed?.length)
      throw new Error("الملف ده بيتحلّل دلوقتي. استنى لحد ما التحليل يخلص (شريط التقدم تحت اسم الملف) وبعدها جرّب تاني.");
    let eventId: string | null = null;
    const { data: job } = await supabaseAdmin
      .from("ai_jobs")
      .insert({
        course_id: doc.course_id,
        document_id: doc.id,
        created_by: context.userId,
        job_type: "extract_curriculum",
        status: "running",
        started_at: new Date().toISOString(),
      })
      .select("id, attempts")
      .single();
    try {
      // The units are taken once the page count is known and before any paid OCR or model call starts.
      const { pages, warnings: ocrWarnings } = await indexDocument(supabaseAdmin, doc, {
        storageClient: context.supabase,
        beforeOcr: async ({ pages: total, ocrPages }) => {
          eventId = await reserveAi(supabaseAdmin, context.userId, "file", fileUnits(total, ocrPages), `document:${doc.id}`);
        },
      });
      const analysis =
        doc.category === "curriculum"
          ? await extractCurriculum(supabaseAdmin, doc, pages, data.language, { force: data.redo === true })
          : { units: 0, lessons: 0, warnings: [] as string[] };
      // A curriculum run that found nothing gives the units back.
      if (doc.category === "curriculum" && analysis.units === 0) await refundAi(supabaseAdmin, eventId);
      const result = { ...analysis, warnings: [...ocrWarnings, ...analysis.warnings] };
      await supabaseAdmin.from("documents").update({ processing_status: "processed" }).eq("id", doc.id);
      if (job) await supabaseAdmin.from("ai_jobs").update({ status: "succeeded", result, finished_at: new Date().toISOString() }).eq("id", job.id);
      return result;
    } catch (e) {
      const raw = errorText(e);
      // Every row this run reserved for this document goes back, not only the id this request happens to hold.
      const { data: refundedRows, error: refundError } = await (supabaseAdmin as any).rpc("refund_ai_usage_ref", {
        _teacher: context.userId,
        _ref: `document:${doc.id}`,
      });
      if (refundError) console.error("[ai] refund_ai_usage_ref failed", { documentId: doc.id, error: refundError.message });
      else if (!refundedRows) console.error("[ai] a failed analysis left no row to refund", { documentId: doc.id, eventId });
      // The sentence the teacher reads deliberately hides the cause, so the cause is kept here and on the job row:
      // without it a failed run cannot be explained afterwards.
      console.error("[ai] document analysis failed", { documentId: doc.id, category: doc.category, raw: raw.slice(0, 2000) });
      // اعادة تلقائية: الصف بيفضل مستحق ويترجع لوحده، بدل ما الفشل يوصل للمعلم على طول.
      const { retryPlan } = await import("@/server/ai/resume.server");
      const plan = retryPlan(raw, job?.attempts ?? 0);
      const jobPatch = { status: "failed" as const, finished_at: new Date().toISOString(), attempts: plan.attempts, retry_at: plan.retryAt };
      if (parseAiLimit(raw).info) {
        // Out of allowance: nothing ran, so the file goes back to how it was and can be analysed after a top-up.
        await supabaseAdmin.from("documents").update({ processing_status: doc.processing_status, processing_error: null }).eq("id", doc.id);
        if (job) await supabaseAdmin.from("ai_jobs").update({ ...jobPatch, error: parseAiLimit(raw).text }).eq("id", job.id);
        throw new Error(raw);
      }
      const msg = plan.final
        ? `${plainError(raw)} (اتجرب تلقائيًا ${attemptsLabel(plan.attempts)} ومفيش محاولات فاضلة.)`
        : plainError(raw);
      // إعادة على ملف كان خلص: النسخة القديمة من التحليل لسه مكانها، فحالة الملف تفضل «تمت المعالجة»
      // والخطأ يظهر جنبها، بدل ما الملف يبان فاشل وهو عنده وحدات ودروس شغالة.
      const failedStatus = wasProcessed ? "processed" : "failed";
      const failedText = wasProcessed ? `الإعادة ما تمّتش، والنسخة القديمة من التحليل زي ما هي. ${msg}` : msg;
      await supabaseAdmin.from("documents").update({ processing_status: failedStatus, processing_error: failedText }).eq("id", doc.id);
      // The raw cause goes on the job row for later diagnosis; the teacher still reads msg.
      if (job) await supabaseAdmin.from("ai_jobs").update({ ...jobPatch, error: raw.slice(0, 2000) }).eq("id", job.id);
      throw new Error(failedText);
    }
  });

/** Before a file is analysed: how many units it will take and what the teacher has left. Costs nothing. */
export const quoteDocument = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ documentId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: doc, error } = await context.supabase.from("documents").select("id, course_id, storage_path").eq("id", data.documentId).maybeSingle();
    if (error || !doc) throw new Error("المستند غير موجود — document not found");
    await assertTeacher(context.supabase, doc.course_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { inspectDocument } = await import("@/server/ai/pipelines.server");
    const info = await inspectDocument(context.supabase, doc);
    const units = fileUnits(info.pages, info.ocrPages);
    const { data: q } = await (supabaseAdmin as any).rpc("ai_quota_state", { _teacher: context.userId });
    const exempt = q?.exempt === true;
    const planLeft = exempt ? units : Math.max(0, (q?.caps?.file ?? 0) - (q?.used?.file ?? 0));
    return { pages: info.pages, ocrPages: info.ocrPages, units, planLeft, credits: (q?.credits ?? 0) as number, exempt, drawsCredit: !exempt && units > planLeft };
  });

/**
 * حذف ملف مرفوع: الملف نفسه + صفحاته المفهرسة + مسودة الوحدات والدروس اللي هو أنشأها.
 * أي درس عليه شغل من عمل المعلم (أسئلة/أنشطة، عرض تقديمي، أو حالة مش «مسودة») بيفضل مكانه في المقرر،
 * وكذلك الوحدة اللي فيها درس زي ده. المقرر وباقي الملفات وأسئلة الطلاب وإجاباتهم مش بتتلمس.
 */
export const deleteDocument = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ documentId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: doc, error } = await context.supabase
      .from("documents")
      .select("id, course_id, storage_path, file_name, processing_status")
      .eq("id", data.documentId)
      .maybeSingle();
    if (error || !doc) throw new Error("الملف غير موجود — document not found");
    await assertTeacher(context.supabase, doc.course_id);
    if (doc.processing_status === "processing")
      throw new Error("الملف بيتحلّل دلوقتي. استنى لحد ما التحليل يخلص وبعدها امسحه.");

    const { data: unitRows, error: unitsError } = await context.supabase
      .from("units")
      .select("id, status")
      .eq("course_id", doc.course_id)
      .eq("source_document_id", doc.id);
    if (unitsError) throw new Error("تعذر قراءة وحدات الملف. جرّب تاني.");
    const unitIds = (unitRows ?? []).map((u) => u.id);
    // معرّف مستحيل بدل قايمة فاضية، عشان الاستعلام يفضل استعلام واحد بنفس الشكل.
    const NO_IDS = ["00000000-0000-0000-0000-000000000000"];

    const { data: lessonRows, error: lessonsError } = await context.supabase
      .from("lessons")
      .select("id, unit_id, status, source_document_id")
      .eq("course_id", doc.course_id)
      .in("unit_id", unitIds.length ? unitIds : NO_IDS);
    if (lessonsError) throw new Error("تعذر قراءة دروس الملف. جرّب تاني.");
    const lessonIds = (lessonRows ?? []).map((l) => l.id);

    // اللي عليه شغل من عمل المعلم مايتحذفش: نشاط/أسئلة (وعليها إجابات طلاب) أو عرض تقديمي.
    const { data: activityRows } = await context.supabase
      .from("activities")
      .select("lesson_id")
      .in("lesson_id", lessonIds.length ? lessonIds : NO_IDS);
    const { data: presentationRows } = await context.supabase
      .from("lesson_presentations")
      .select("lesson_id")
      .in("lesson_id", lessonIds.length ? lessonIds : NO_IDS);
    const used = new Set<string>([
      ...(activityRows ?? []).map((a) => a.lesson_id),
      ...(presentationRows ?? []).map((p) => p.lesson_id),
    ].filter((id): id is string => !!id));

    const removable = (lessonRows ?? [])
      .filter((l) => l.source_document_id === doc.id && l.status === "draft" && !used.has(l.id))
      .map((l) => l.id);
    const removableSet = new Set(removable);
    const keptLessons = (lessonRows ?? []).filter((l) => !removableSet.has(l.id)).length;
    const keptUnits = new Set((lessonRows ?? []).filter((l) => !removableSet.has(l.id)).map((l) => l.unit_id));
    const emptyUnits = (unitRows ?? []).filter((u) => u.status === "draft" && !keptUnits.has(u.id)).map((u) => u.id);

    if (removable.length) {
      const { error: deleteLessonsError } = await context.supabase.from("lessons").delete().in("id", removable);
      if (deleteLessonsError) throw new Error("تعذر حذف دروس الملف. جرّب تاني.");
    }
    if (emptyUnits.length) {
      const { error: deleteUnitsError } = await context.supabase.from("units").delete().in("id", emptyUnits);
      if (deleteUnitsError) throw new Error("تعذر حذف وحدات الملف. جرّب تاني.");
    }
    // صفحات الملف وفهرسه وسجل تحليله بيمشوا مع الصف نفسه.
    const { error: deleteDocError } = await context.supabase.from("documents").delete().eq("id", doc.id);
    if (deleteDocError) throw new Error("تعذر حذف الملف. جرّب تاني.");

    if (doc.storage_path && doc.storage_path !== "pending") {
      try {
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const folder = `${doc.course_id}/${doc.id}`;
        const { data: files } = await supabaseAdmin.storage.from("course-documents").list(folder);
        const paths = (files ?? []).map((f) => `${folder}/${f.name}`);
        if (paths.length) await supabaseAdmin.storage.from("course-documents").remove(paths);
      } catch (e) {
        // الصف اتشال خلاص؛ ملف عالق في التخزين مش بيضر حد ومش بيرجّع الصف.
        console.error("[docs] storage cleanup after delete failed", { documentId: doc.id, error: errorText(e) });
      }
    }

    return { deleted: true, fileName: doc.file_name, units: emptyUnits.length, lessons: removable.length, keptLessons };
  });

export const generateQuestions = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) =>
    assessmentOptions.extend({ lessonId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: lesson } = await context.supabase.from("lessons").select("course_id").eq("id", data.lessonId).maybeSingle();
    if (!lesson) throw new Error("الدرس غير موجود");
    await assertTeacher(context.supabase, lesson.course_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { generateLessonQuestions } = await import("@/server/ai/pipelines.server");
    const { withAiReservation } = await import("@/server/ai-quota.server");
    return withAiReservation(supabaseAdmin, context.userId, "quiz", quizUnits(data.count, data.language), `lesson:${data.lessonId}`,
      () => generateLessonQuestions(supabaseAdmin, data.lessonId, data), (r) => r.created > 0);
  });

export const deleteQuestion = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ questionId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: q, error } = await context.supabase.from("questions").select("course_id, status, image_path").eq("id", data.questionId).single();
    if (error || !q) throw new Error("السؤال غير موجود");
    await assertTeacher(context.supabase, q.course_id);
    if (!canDeleteQuestion(q.status)) throw new Error("تعذر حذف السؤال");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: deletionError } = await (context.supabase as any).rpc("delete_teacher_question", { _question_id: data.questionId });
    if (deletionError) throw new Error(String(deletionError.message ?? "").includes("student answers") ? "لا يمكن حذف سؤال أجاب عنه طلاب" : "تعذر حذف السؤال");
    if (q.image_path && q.image_path.startsWith(`${q.course_id}/`) && !q.image_path.includes("..")) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.storage.from("question-images").remove([q.image_path]);
    }
    return { deleted: true };
  });

export const deleteActivity = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ activityId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: a, error } = await context.supabase.from("activities").select("course_id, status").eq("id", data.activityId).single();
    if (error || !a) throw new Error("النشاط غير موجود");
    await assertTeacher(context.supabase, a.course_id);
    if (!canDeleteActivity(a.status)) throw new Error("ألغِ نشر الدفعة قبل حذفها");
    const { data: qs } = await context.supabase.from("questions").select("image_path").eq("activity_id", data.activityId);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error: deletionError } = await (context.supabase as any).rpc("delete_teacher_activity", { _activity_id: data.activityId });
    if (deletionError) {
      const text = String(deletionError.message ?? "");
      throw new Error(text.includes("student attempts") ? "لا يمكن حذف دفعة حلّ منها طلاب" : text.includes("published") ? "ألغِ نشر الدفعة قبل حذفها" : "تعذر حذف الدفعة");
    }
    const paths = (qs ?? []).map(q => q.image_path).filter((p): p is string => !!p && p.startsWith(`${a.course_id}/`) && !p.includes(".."));
    if (paths.length) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      await supabaseAdmin.storage.from("question-images").remove(paths);
    }
    return { deleted: true };
  });

export const generateHomework = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => assessmentOptions.extend({ lessonId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: lesson } = await context.supabase.from("lessons").select("course_id").eq("id", data.lessonId).maybeSingle();
    if (!lesson) throw new Error("الدرس غير موجود");
    await assertTeacher(context.supabase, lesson.course_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { generateLessonQuestions } = await import("@/server/ai/pipelines.server");
    const { withAiReservation } = await import("@/server/ai-quota.server");
    return withAiReservation(supabaseAdmin, context.userId, "quiz", quizUnits(data.count, data.language), `lesson:${data.lessonId}`,
      () => generateLessonQuestions(supabaseAdmin, data.lessonId, { ...data, homework: true }), (r) => r.created > 0);
  });

/**
 * Generate questions styled after the course's previous exams:
 * extracts pattern guidance from uploaded exam PDFs, then generates
 * grounded questions (never copying exam text verbatim).
 */
export const generateExamStyleQuestions = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) =>
    assessmentOptions.extend({ lessonId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: lesson } = await context.supabase.from("lessons").select("course_id").eq("id", data.lessonId).maybeSingle();
    if (!lesson) throw new Error("الدرس غير موجود");
    await assertTeacher(context.supabase, lesson.course_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: examDocs } = await supabaseAdmin
      .from("documents")
      .select("id")
      .eq("course_id", lesson.course_id)
      .eq("category", "previous_exams")
      .eq("processing_status", "processed");
    if (!examDocs?.length)
      throw new Error("لا توجد امتحانات سابقة محلّلة — ارفع ملف امتحانات وانتظر تحليله أولًا.");

    const { data: pages } = await supabaseAdmin
      .from("source_pages")
      .select("text_content")
      .in("document_id", examDocs.map((d) => d.id))
      .order("page_number")
      .limit(30);
    const examText = (pages ?? [])
      .map((p) => (p.text_content ?? "").replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n")
      .slice(0, 60_000);
    if (!examText) throw new Error("ملفات الامتحانات بلا نص قابل للقراءة.");

    const { withAiReservation } = await import("@/server/ai-quota.server");
    return withAiReservation(supabaseAdmin, context.userId, "quiz", quizUnits(data.count, data.language), `lesson:${data.lessonId}`, async () => {
    const { getProvider } = await import("@/server/ai/gateway.server");
    const patterns = await getProvider().generateJson<{ patterns: string }>({
      schemaName: "exam_patterns",
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["patterns"],
        properties: { patterns: { type: "string" } },
      },
      effort: "low",
      system:
        "You analyze past school exams and summarize their STYLE only: question formats used, wording conventions, difficulty distribution, marks weighting, common skill focus. Never quote or copy actual exam questions. Output concise bullet points in the exam's language.",
      user: `PAST EXAMS:\n${examText}`,
    });

    const { generateLessonQuestions } = await import("@/server/ai/pipelines.server");
    return generateLessonQuestions(supabaseAdmin, data.lessonId, {
      ...data,
      examPatterns: patterns.patterns,
    });
    }, (r) => r.created > 0);
  });

/** Value of a stored correct answer ({value} object or raw string). */
export function answerValue(a: unknown): string | null {
  if (a == null) return null;
  if (typeof a === "object" && "value" in (a as any)) return String((a as any).value);
  return String(a);
}

/** Why an approved question can't be published (empty list = OK). */
export const questionGateIssues = questionIssues;

/** Every group of a course (empty when the course was never split into groups). */
async function courseGroupIds(sb: any, courseId: string): Promise<string[]> {
  const { data, error } = await sb.from("course_groups").select("id").eq("course_id", courseId);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string }[]).map(g => g.id);
}

/** Record one item, and the lesson and unit above it, as published to the chosen groups. */
async function publishToGroups(sb: any, courseId: string, itemType: "unit" | "lesson" | "activity" | "presentation", itemId: string, groupIds: string[]) {
  // Publishing without a group is never silent: the teacher must pick the groups that see this item.
  if (!groupIds.length) throw new Error("choose at least one group");
  const { error } = await sb.rpc("publish_item_to_groups", { _course_id: courseId, _item_type: itemType, _item_id: itemId, _group_ids: groupIds });
  if (error) throw new Error(error.message);
}

/** Publishing is blocked until the course has a group with at least one student in it. */
async function assertPublishableGroup(sb: any, courseId: string) {
  const { data, error } = await sb.rpc("course_has_publishable_group", { _course_id: courseId });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("أنشئ مجموعة فيها طالب واحد على الأقل قبل النشر");
}

/** Take one item back from every group of the course. */
async function clearGroupPublishing(sb: any, courseId: string, itemType: "unit" | "lesson" | "activity" | "presentation", itemId: string) {
  const ids = await courseGroupIds(sb, courseId);
  if (!ids.length) return;
  const { error } = await sb.rpc("unpublish_item_from_groups", { _course_id: courseId, _item_type: itemType, _item_id: itemId, _group_ids: ids });
  if (error) throw new Error(error.message);
}

/** Hierarchical publish gate: approved+grounded question → activity → lesson → unit → course. */
export const publishCourse = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ courseId: z.string().uuid(), groupIds: z.array(z.string().uuid()).max(100).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    await assertTeacher(sb, data.courseId);
    await assertPublishableGroup(sb, data.courseId);
    const [qs, acts, lessons] = await Promise.all([
      sb.from("questions").select("id, stem, kind, activity_id, options, correct_answer, source_page, source_quote, status, verification").eq("course_id", data.courseId).neq("status", "rejected"),
      sb.from("activities").select("id, lesson_id, status, published_at").eq("course_id", data.courseId),
      sb.from("lessons").select("id, unit_id").eq("course_id", data.courseId),
    ]);
    if (qs.error || acts.error || lessons.error) throw qs.error ?? acts.error ?? lessons.error;
    const rejected: { stem: string; reasons: string[] }[] = [];
    const good = (qs.data ?? []).filter((q: any) => {
      const siblings = (qs.data ?? []).filter(other => other.activity_id === q.activity_id);
      const activity = acts.data?.find(a => a.id === q.activity_id);
      if (activity?.published_at && activity.status !== "published") return false;
      if (!batchReadyForPublication(siblings, other => questionGateIssues(other).length > 0)) return false;
      const r = questionGateIssues(q);
      if (r.length) rejected.push({ stem: q.stem.slice(0, 60), reasons: r });
      return !r.length;
    });
    if (!good.length) {
      throw new Error("لا يمكن النشر: لا يوجد سؤال معتمد مكتمل وموثّق بالمصدر" + (rejected[0] ? ` (${rejected[0].reasons.join("، ")})` : ""));
    }
    const actIds = new Set(good.map((q: any) => q.activity_id));
    const lessonIds = new Set((acts.data ?? []).filter((a: any) => actIds.has(a.id)).map((a: any) => a.lesson_id).filter(Boolean));
    const unitIds = new Set((lessons.data ?? []).filter((l: any) => lessonIds.has(l.id)).map((l: any) => l.unit_id));
    const upd = async (table: string, ids: string[]) => {
      if (!ids.length) return;
      const { error } = await sb.from(table as any).update({ status: "published" }).in("id", ids);
      if (error) throw new Error(error.message);
    };
    // رفض صريح بدل النشر بصفر صفوف: نشر المقرر من غير مجموعات كان بيعدّي في صمت.
    const groupIds = data.groupIds ?? [];
    if (!groupIds.length) throw new Error("اختار مجموعة واحدة على الأقل قبل نشر المقرر");
    // المجموعات الأول، وبعدين الحالات: لو الفشل هنا، مفيش سؤال ولا نشاط بيتغيّر.
    for (const id of actIds) await publishToGroups(sb, data.courseId, "activity", String(id), groupIds);
    await upd("questions", good.map((q: any) => q.id));
    await upd("activities", [...actIds] as string[]);
    await upd("lessons", [...lessonIds] as string[]);
    await upd("units", [...unitIds] as string[]);
    const { error } = await sb.from("courses").update({ status: "published" }).eq("id", data.courseId);
    if (error) throw new Error(error.message);
    return { published: good.length, rejected };
  });

export const generateAssessmentBatch = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => assessmentOptions.extend({ courseId: z.string().uuid(), unitId: z.string().uuid().optional(), lessonId: z.string().uuid().optional(), kind: z.enum(["practice", "homework"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertTeacher(context.supabase, data.courseId);
    let query = context.supabase.from("lessons").select("id").eq("course_id", data.courseId).neq("status", "rejected").order("position");
    if (data.unitId) query = query.eq("unit_id", data.unitId);
    if (data.lessonId) query = query.eq("id", data.lessonId);
    const { data: lessons, error } = await query;
    if (error) throw error;
    if (!lessons?.length) throw new Error("لا توجد دروس في الجزء المختار");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // One reservation for the whole batch, taken before the AI module is even loaded, so a teacher who
    // is out of units is refused at once instead of waiting for the pipeline to warm up.
    const { reserveAi, refundAi } = await import("@/server/ai-quota.server");
    const eventId = await reserveAi(supabaseAdmin, context.userId, "quiz", quizUnits(data.count, data.language), `course:${data.courseId}`);
    let created = 0;
    const warnings: string[] = [];
    try {
      const { generateLessonQuestions } = await import("@/server/ai/pipelines.server");
      for (const allocation of distributeQuestionCount(data.count, lessons.map(l => l.id))) {
        const result = await generateLessonQuestions(supabaseAdmin, allocation.lessonId, { ...data, count: allocation.count, homework: data.kind === "homework" });
        created += result.created; warnings.push(...result.warnings);
      }
    } catch (e) {
      // Questions already saved are kept and paid for; only a batch that produced nothing is refunded.
      if (created === 0) await refundAi(supabaseAdmin, eventId);
      throw e;
    }
    if (created === 0) await refundAi(supabaseAdmin, eventId);
    return { created, warnings };
  });

export const publishAssessment = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ activityId: z.string().uuid(), publish: z.boolean(), groupIds: z.array(z.string().uuid()).max(100).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: activity, error } = await sb.from("activities").select("course_id, lesson_id").eq("id", data.activityId).single();
    if (error || !activity) throw new Error("النشاط غير موجود");
    await assertTeacher(sb, activity.course_id);
    if (!data.publish) {
      const { error: e } = await sb.from("activities").update({ status: "draft" }).eq("id", data.activityId);
      if (e) throw e;
      await clearGroupPublishing(sb, activity.course_id, "activity", data.activityId);
      return { published: 0 };
    }
    await assertPublishableGroup(sb, activity.course_id);
    const { data: questions, error: qError } = await sb.from("questions").select("*").eq("activity_id", data.activityId).neq("status", "rejected");
    if (qError) throw qError;
    if (!questions || !batchReadyForPublication(questions, q => questionIssues(q).length > 0)) throw new Error("اعتمد جميع الأسئلة المكتملة والموثقة قبل نشر الدفعة");
    // المجموعات الأول: لو النشر للمجموعات فشل، مفيش حالة بتتغيّر والنشاط بيفضل زي ما هو.
    await publishToGroups(sb, activity.course_id, "activity", data.activityId, data.groupIds ?? []);
    const { error: qe } = await sb.from("questions").update({ status: "published" }).eq("activity_id", data.activityId).in("status", ["approved", "published"]);
    if (qe) throw qe;
    if (activity.lesson_id) {
      const { data: lesson, error: le } = await sb.from("lessons").update({ status: "published" }).eq("id", activity.lesson_id).select("unit_id").single();
      if (le) throw le;
      const { error: ue } = await sb.from("units").update({ status: "published" }).eq("id", lesson.unit_id);
      if (ue) throw ue;
    }
    const { error: ae } = await sb.from("activities").update({ status: "published" }).eq("id", data.activityId);
    if (ae) throw ae;
    const { error: ce } = await sb.from("courses").update({ status: "published" }).eq("id", activity.course_id);
    if (ce) throw ce;
    return { published: questions.length };
  });

/** Generate an educational illustration for a question; it returns to draft for teacher review. */
export const setQuestionImage = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => z.object({ questionId: z.string().uuid(), remove: z.boolean().optional(), hint: z.string().trim().max(300).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: q, error } = await context.supabase.from("questions").select("course_id, status, stem, image_path, correct_answer, explanation").eq("id", data.questionId).single();
    if (error || !q) throw new Error("السؤال غير موجود");
    await assertTeacher(context.supabase, q.course_id);
    if (q.status === "published") throw new Error("ألغِ نشر النشاط قبل تعديل صورة السؤال");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let path: string | null = null;
    let imageUnavailable = false;
    if (!data.remove) {
      // صور الأسئلة بقت بتتحسب من الرصيد زي أي توليد تاني: الوحدة بتتحجز قبل أي نداء موديل، وبترجع لو مطلعتش صورة.
      const { withAiReservation } = await import("@/server/ai-quota.server");
      await withAiReservation(
        supabaseAdmin,
        context.userId,
        "image",
        1,
        `question:${data.questionId}`,
        async () => {
          const { generateQuestionImage, getProvider } = await import("@/server/ai/gateway.server");
          let image: { base64: string; mimeType: string } | null = null;
          try {
            // Image models follow short English scene descriptions, not Arabic questions. The scene always comes
            // from the question itself; a teacher's note only changes the style, never the subject.
            const answer = String((q.correct_answer as { value?: unknown } | null)?.value ?? "").slice(0, 300);
            let scene = "";
            let style = "";
            try {
              const out = await getProvider().generateJson<{ scene: string; style: string }>({
                schemaName: "image_scene",
                schema: { type: "object", additionalProperties: false, required: ["scene", "style"], properties: { scene: { type: "string" }, style: { type: "string" } } },
                effort: "low",
                system:
                  "You write prompts for an image generator that illustrates school questions. Reply with a scene and a style. SCENE: ONE English description of 25 to 50 words of the concrete objects, characters and setting that show the IDEA of the question itself, chosen from the question, the correct answer and the explanation (use a simple visual metaphor if the idea is abstract, for example a computer processor chip shown as a glowing brain inside a computer). The scene must come from the question and never from the teacher's note. Describe only what is visible. Never include words, letters, numbers, labels or writing in the scene. Do not write the answer as a caption. STYLE: if the message has a TEACHER STYLE, translate it to English and return a short visual style directive (colours, drawing style, mood, level of detail); otherwise return an empty string.",
                user: `${data.hint ? `TEACHER STYLE: ${data.hint}\n` : ""}Question: ${q.stem}\nCorrect answer: ${answer}\nExplanation: ${String(q.explanation ?? "").slice(0, 300)}`,
              });
              scene = typeof out.scene === "string" ? out.scene.trim().slice(0, 600) : "";
              style = typeof out.style === "string" ? out.style.trim().slice(0, 300) : "";
            } catch (e) {
              console.warn("Image scene prompt unavailable, using the question text", { reason: e instanceof Error ? e.message : "" });
            }
            // No scene means the scene model could not be reached. A generic classroom picture would be wrong for
            // this question, so no image is better than a misleading one.
            if (!scene) throw new Error("تعذر تجهيز وصف الصورة الآن");
            const subject = scene;
            image = await generateQuestionImage(
              `${subject}. ${style ? `Visual style: ${style}. ` : "Friendly flat vector illustration for school children, bright colors, simple clean composition, centered subject. "}The picture is purely visual: no letters, no words, no numbers, no captions, no labels, no signs, no writing anywhere. Any surface that normally carries text or symbols, including a chalkboard, whiteboard, poster, sign, book cover, screen, name tag, keyboard keys, keypad buttons, clock face, ruler or calculator display, is left completely blank.`,
            );
          } catch (e) {
            // The question is already saved. A missing illustration must not fail the whole action or show a raw provider error.
            console.warn("Question image unavailable", { questionId: data.questionId, reason: e instanceof Error ? e.message : "" });
            imageUnavailable = true;
          }
          if (image) {
            const bytes = Uint8Array.from(atob(image.base64), c => c.charCodeAt(0));
            const extension = image.mimeType === "image/jpeg" ? "jpg" : image.mimeType.split("/")[1];
            path = `${q.course_id}/${data.questionId}-${Date.now()}.${extension}`;
            const up = await supabaseAdmin.storage.from("question-images").upload(path, bytes, { contentType: image.mimeType });
            if (up.error) throw new Error("تعذر حفظ الصورة");
          }
          return { imagePath: path, imageUnavailable };
        },
        (r) => !r.imageUnavailable && !!r.imagePath,
      );
    }
    if (imageUnavailable) return { imagePath: q.image_path, imageUnavailable: true };
    const { error: updateError } = await context.supabase.from("questions").update({ image_path: path, status: "draft" }).eq("id", data.questionId);
    if (updateError) throw new Error("تعذر حفظ الصورة");
    if (q.image_path && q.image_path.startsWith(`${q.course_id}/`) && !q.image_path.includes("..")) await supabaseAdmin.storage.from("question-images").remove([q.image_path]);
    return { imagePath: path, imageUnavailable: false };
  });

const manualQuestionInput = z.object({
  lessonId: z.string().uuid(),
  batchKind: z.enum(["practice", "homework"]),
  activityId: z.string().uuid().optional(),
  type: z.enum(["multiple_choice", "true_false", "short_answer"]),
  stem: z.string().trim().min(5, "اكتب نص السؤال").max(600),
  options: z.array(z.string().trim().max(200)).max(6).default([]),
  answer: z.string().trim().min(1, "اختر أو اكتب الإجابة الصحيحة").max(300),
  accepted: z.array(z.string().trim().min(1).max(300)).max(8).default([]),
  explanation: z.string().trim().max(500).default(""),
});

/** A teacher writes a question by hand: saved as a draft in a draft batch, to be approved and published like the AI ones. */
export const addManualQuestion = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((d: unknown) => manualQuestionInput.parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: lesson } = await sb.from("lessons").select("id, course_id, title").eq("id", data.lessonId).maybeSingle();
    if (!lesson) throw new Error("الدرس غير موجود");
    await assertTeacher(sb, lesson.course_id);

    let options: string[] = [];
    let correct: { value: string; accepted: string[] };
    if (data.type === "short_answer") {
      correct = { value: data.answer, accepted: data.accepted };
    } else {
      options = data.type === "true_false" ? ["صح", "خطأ"] : data.options.filter((o) => o.length > 0);
      if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) throw new Error("الخيارات مكررة");
      if (options.length < 2) throw new Error("اكتب خيارين على الأقل");
      if (!options.includes(data.answer)) throw new Error("الإجابة الصحيحة لازم تكون واحدة من الخيارات");
      correct = { value: data.answer, accepted: [] };
    }

    const { data: existing, error: eErr } = await sb.from("questions").select("stem").eq("course_id", lesson.course_id).neq("status", "rejected");
    if (eErr) throw eErr;
    if (isRepeatedQuestion(data.stem, (existing ?? []).map((q) => q.stem))) throw new Error("السؤال ده موجود قبل كده أو شبهه جدًا");

    let activityId = data.activityId;
    if (activityId) {
      const { data: act } = await sb.from("activities").select("id, course_id, lesson_id, status, published_at").eq("id", activityId).maybeSingle();
      if (!act || act.course_id !== lesson.course_id || act.lesson_id !== lesson.id) throw new Error("الدفعة غير موجودة");
      if (act.status === "published" || act.published_at) throw new Error("الدفعة منشورة؛ أنشئ دفعة جديدة");
    } else {
      const { count } = await sb.from("activities").select("id", { count: "exact", head: true }).eq("lesson_id", lesson.id).eq("kind", data.batchKind);
      const title = buildActivityTitle({ language: "ar", homework: data.batchKind === "homework", lessonTitle: lesson.title, sequence: (count ?? 0) + 1 }).replace(/^(واجب|تدريب)/, (m) => `${m} (أسئلتي)`);
      const { data: created, error: aErr } = await sb.from("activities").insert({ course_id: lesson.course_id, lesson_id: lesson.id, title, kind: data.batchKind, status: "draft" }).select("id").single();
      if (aErr || !created) throw new Error("تعذر إنشاء الدفعة");
      activityId = created.id;
    }

    const { count: n } = await sb.from("questions").select("id", { count: "exact", head: true }).eq("activity_id", activityId);
    const { error } = await sb.from("questions").insert({
      course_id: lesson.course_id,
      activity_id: activityId,
      kind: data.type,
      stem: data.stem,
      options,
      correct_answer: correct,
      explanation: data.explanation || null,
      difficulty: "medium",
      verification: { manual: true },
      position: n ?? 0,
      status: "draft",
    });
    if (error) throw new Error("تعذر حفظ السؤال");
    return { activityId };
  });
