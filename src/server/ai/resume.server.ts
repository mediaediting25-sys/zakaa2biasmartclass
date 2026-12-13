import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { checkedDocumentObjectKey, extractCurriculum, indexDocument } from "@/server/ai/pipelines.server";
import { reserveAi, refundAi } from "@/server/ai-quota.server";
import { fileUnits } from "@/lib/ai-limit";
import { assertAccountLive } from "@/server/account-deletion.server";

/** محاولات التحليل التلقائية: الأولى من المعلم + محاولتين من إعادة التشغيل. */
export const MAX_ANALYSIS_ATTEMPTS = 3;
const RETRY_IN_MS = 30 * 60_000;

/** إزاحة توقيت لوس أنجلوس بالدقايق عن UTC في اللحظة دي (بتتغير مع التوقيت الصيفي). */
function laOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? "0");
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return (asUtc - at.getTime()) / 60_000;
}

/** نص ليل المحيط الهادي = معاد رجوع حصة Google اليومية (10 الصبح بتوقيت القاهرة). */
export function nextQuotaReset(from: Date = new Date()): Date {
  const offset = laOffsetMinutes(from);
  const laNow = new Date(from.getTime() + offset * 60_000);
  const laMidnightUtc = Date.UTC(laNow.getUTCFullYear(), laNow.getUTCMonth(), laNow.getUTCDate() + 1, 0, 0, 0);
  const guess = new Date(laMidnightUtc - offset * 60_000);
  // نعيد حساب الإزاحة عند اللحظة الجديدة، عشان تغيير التوقيت الصيفي في النص ما يزحلقش المعاد.
  return new Date(laMidnightUtc - laOffsetMinutes(guess) * 60_000);
}

const RETRYABLE = /429|503|502|504|500|rate limit|busy|overload|timeout|timed out|fetch failed|network|json|parse|غير صالح|غير مكتمل|limit|quota|حصة/i;
const DAILY_QUOTA = /per.?day|daily|quota|حصة|limit:\s*0/i;

/** إمتى نعيد المحاولة، وهل لسه فيه محاولات. */
export function retryPlan(raw: string, attemptsBefore: number): { attempts: number; retryAt: string | null; final: boolean } {
  const attempts = attemptsBefore + 1;
  if (attempts >= MAX_ANALYSIS_ATTEMPTS) return { attempts, retryAt: null, final: true };
  if (!RETRYABLE.test(raw)) return { attempts, retryAt: null, final: true };
  // الحصة اليومية مش بترجع بعد نص ساعة: بنستنى المعاد بدل ما نحرق المحاولات.
  const retryAt = DAILY_QUOTA.test(raw) ? nextQuotaReset() : new Date(Date.now() + RETRY_IN_MS);
  return { attempts, retryAt: retryAt.toISOString(), final: false };
}

export type ResumeResult = { ran: boolean; jobId?: string; documentId?: string; error?: string; result?: unknown };

/**
 * The scheduled service claims one due server-authorized job with a conditional update.
 */
export async function runDueAnalysis(): Promise<ResumeResult> {
  const now = new Date().toISOString();
  const { data: due, error } = await supabaseAdmin
    .from("ai_jobs")
    .select("id, course_id, document_id, created_by, attempts")
    .eq("job_type", "extract_curriculum")
    .not("retry_authorized_at", "is", null)
    .eq("status", "failed")
    .lte("retry_at", now)
    .order("retry_at", { ascending: true })
    .limit(3);
  if (error) return { ran: false, error: error.message };
  for (const candidate of due ?? []) {
    const { data: claimed, error: claimError } = await supabaseAdmin
      .from("ai_jobs")
      .update({ status: "running", started_at: new Date().toISOString(), retry_at: null })
      .eq("id", candidate.id)
      .eq("job_type", "extract_curriculum")
      .not("retry_authorized_at", "is", null)
      .eq("status", "failed")
      .lte("retry_at", now)
      .select("id, course_id, document_id, created_by, attempts")
      .maybeSingle();
    if (claimError || !claimed) continue; // حد تاني خدها
    return runClaimed(claimed);
  }
  return { ran: false };
}

async function runClaimed(job: { id: string; course_id: string; document_id: string | null; created_by: string; attempts: number }): Promise<ResumeResult> {
  async function stop(reason: string): Promise<ResumeResult> {
    await supabaseAdmin.from("ai_jobs")
      .update({ status: "failed", retry_at: null, error: reason, finished_at: new Date().toISOString() })
      .eq("id", job.id);
    return { ran: false, jobId: job.id, error: reason };
  }
  if (!job.document_id) return stop("No retry document");
  const { data: doc, error } = await supabaseAdmin
    .from("documents")
    .select("id, course_id, storage_path, category, processing_status")
    .eq("id", job.document_id)
    .eq("course_id", job.course_id)
    .maybeSingle();
  if (error || !doc) return stop("Retry document is unavailable for this course");
  const { data: course, error: courseError } = await supabaseAdmin
    .from("courses").select("teacher_id").eq("id", doc.course_id).maybeSingle();
  if (courseError || !course || course.teacher_id !== job.created_by) return stop("Retry owner does not match the course owner");
  const ownerId = course.teacher_id;
  try {
    checkedDocumentObjectKey(doc);
    await assertAccountLive(supabaseAdmin as never, ownerId);
  } catch {
    return stop("Retry document or owner could not be verified");
  }
  // قفل المستند بنفس طريقة التحليل العادي: مفيش إعادة بتشتغل جنب تحليل شغّال.
  const { data: claimedDoc } = await supabaseAdmin
    .from("documents")
    .update({ processing_status: "processing", processing_error: null })
    .eq("id", doc.id)
    .eq("course_id", doc.course_id)
    .eq("storage_path", doc.storage_path)
    .or("processing_status.neq.processing,processing_status.is.null")
    .select("id");
  if (!claimedDoc?.length) {
    await supabaseAdmin.from("ai_jobs").update({ status: "failed", retry_at: new Date(Date.now() + 15 * 60_000).toISOString() }).eq("id", job.id);
    return { ran: false, jobId: job.id, documentId: doc.id, error: "document busy" };
  }
  let eventId: string | null = null;
  try {
    const { pages, warnings: ocrWarnings } = await indexDocument(supabaseAdmin, doc, {
      beforeOcr: async ({ pages: total, ocrPages }) => {
        const { data: currentCourse, error: ownershipError } = await supabaseAdmin
          .from("courses").select("teacher_id").eq("id", doc.course_id).maybeSingle();
        if (ownershipError || currentCourse?.teacher_id !== ownerId) throw new Error("Retry owner changed");
        eventId = await reserveAi(supabaseAdmin, ownerId, "file", fileUnits(total, ocrPages), `document:${doc.id}`);
      },
    });
    const analysis =
      doc.category === "curriculum"
        ? await extractCurriculum(supabaseAdmin, doc, pages)
        : { units: 0, lessons: 0, warnings: [] as string[] };
    if (doc.category === "curriculum" && analysis.units === 0) await refundAi(supabaseAdmin, eventId);
    const result = { ...analysis, warnings: [...ocrWarnings, ...analysis.warnings], retried: true };
    await supabaseAdmin.from("documents").update({ processing_status: "processed", processing_error: null }).eq("id", doc.id);
    await supabaseAdmin.from("ai_jobs").update({ status: "succeeded", result, finished_at: new Date().toISOString() }).eq("id", job.id);
    return { ran: true, jobId: job.id, documentId: doc.id, result };
  } catch (e) {
    await refundAi(supabaseAdmin, eventId);
    const raw = e instanceof Error ? e.message : String(e);
    const plan = retryPlan(raw, job.attempts);
    await supabaseAdmin
      .from("ai_jobs")
      .update({ status: "failed", error: raw.slice(0, 2000), finished_at: new Date().toISOString(), attempts: plan.attempts, retry_at: plan.retryAt })
      .eq("id", job.id);
    await supabaseAdmin
      .from("documents")
      .update({
        processing_status: "failed",
        processing_error: plan.final
          ? "التحليل فشل بعد المحاولات التلقائية. اضغط «إعادة» بعد شوية، ولو اتكرر ابعتلنا اسم الملف."
          : "التحليل هيتعاد تلقائيًا في الخلفية — مش محتاج تعمل حاجة.",
      })
      .eq("id", doc.id);
    console.error("[ai] automatic retry failed", { jobId: job.id, documentId: doc.id, attempts: plan.attempts, final: plan.final, raw: raw.slice(0, 1200) });
    return { ran: false, jobId: job.id, documentId: doc.id, error: raw.slice(0, 300) };
  }
}
