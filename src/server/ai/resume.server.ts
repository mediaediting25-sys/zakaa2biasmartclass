import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { extractCurriculum, indexDocument } from "@/server/ai/pipelines.server";
import { reserveAi, refundAi } from "@/server/ai-quota.server";
import { fileUnits } from "@/lib/ai-limit";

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
 * بياخد صف واحد مستحق ويشغّله. الحجز بـconditional UPDATE، فتلات صفحات مفتوحة في نفس اللحظة
 * مستحيل ياخدوا نفس الصف. آمن يتنادى في كل فتح صفحة.
 */
export async function runDueAnalysis(): Promise<ResumeResult> {
  const now = new Date().toISOString();
  const { data: due, error } = await supabaseAdmin
    .from("ai_jobs")
    .select("id, document_id, created_by, attempts")
    .eq("job_type", "extract_curriculum")
    .eq("status", "failed")
    .not("retry_at", "is", null)
    .lte("retry_at", now)
    .order("retry_at", { ascending: true })
    .limit(3);
  if (error) return { ran: false, error: error.message };
  for (const candidate of due ?? []) {
    const { data: claimed, error: claimError } = await supabaseAdmin
      .from("ai_jobs")
      .update({ status: "running", started_at: new Date().toISOString(), retry_at: null })
      .eq("id", candidate.id)
      .eq("status", "failed")
      .not("retry_at", "is", null)
      .select("id, document_id, created_by, attempts")
      .maybeSingle();
    if (claimError || !claimed) continue; // حد تاني خدها
    return runClaimed(claimed as { id: string; document_id: string | null; created_by: string; attempts: number });
  }
  return { ran: false };
}

async function runClaimed(job: { id: string; document_id: string | null; created_by: string; attempts: number }): Promise<ResumeResult> {
  if (!job.document_id) return { ran: false, jobId: job.id, error: "no document" };
  const { data: doc, error } = await supabaseAdmin
    .from("documents")
    .select("id, course_id, storage_path, category, processing_status")
    .eq("id", job.document_id)
    .maybeSingle();
  if (error || !doc) {
    await supabaseAdmin.from("ai_jobs").update({ status: "failed", retry_at: null, error: error?.message ?? "document not found" }).eq("id", job.id);
    return { ran: false, jobId: job.id, error: error?.message ?? "document not found" };
  }
  // قفل المستند بنفس طريقة التحليل العادي: مفيش إعادة بتشتغل جنب تحليل شغّال.
  const { data: claimedDoc } = await supabaseAdmin
    .from("documents")
    .update({ processing_status: "processing", processing_error: null })
    .eq("id", doc.id)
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
        eventId = await reserveAi(supabaseAdmin, job.created_by, "file", fileUnits(total, ocrPages), `document:${doc.id}`);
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
