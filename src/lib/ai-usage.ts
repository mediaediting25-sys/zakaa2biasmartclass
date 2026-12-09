// Monthly AI caps: what each plan includes every month, and the ceiling that keeps the plan
// profitable. Sizing note (Gemini paid prices from 1 Jan 2027, 1 USD = 53.98 EGP):
//   ملف تحليل (مذكرة ~50 صفحة) ≈ 4.4 ج.م، كتاب كامل 150 صفحة ≈ 13.5 ج.م،
//   كتاب مصوّر 150 صفحة ≈ 93.4 ج.م على 3.6-flash (≈39.6 لو اتحوّل لـflash-lite)،
//   طقم 10 أسئلة ≈ 7.4 ج.م، عرض ≈ 11.7 ج.م.
// The caps sit above a normal month on purpose: the top-up is the release valve, not a wall.
// A full textbook counts as THREE files (12 ملف = 4 كتب كاملة، 24 ملف = 8 كتب كاملة).
import { supabase } from "@/integrations/supabase/client";

export type AiCaps = { books: number; quizzes: number; presentations: number };

/** Monthly caps by plan id. Books = AI file uploads (a scanned book draws more than a text PDF). */
export const AI_CAPS: Record<string, AiCaps> = {
  starter: { books: 1, quizzes: 1, presentations: 1 },
  pro: { books: 12, quizzes: 16, presentations: 5 },
  elite: { books: 24, quizzes: 20, presentations: 7 },
  // باقات السناتر لسه معروضة «قريبًا»: الأرقام دي مخططة ليوم الإطلاق، ومفيش صف ليها
  // في قاعدة البيانات فمحدش يقدر يشترك فيها دلوقتي.
  center_small: { books: 40, quizzes: 50, presentations: 20 },
  center: { books: 90, quizzes: 110, presentations: 45 },
  center_large: { books: 180, quizzes: 220, presentations: 90 },
};

/** Files per month by plan id; null means unlimited. Kept for the screens that show one number. */
export const AI_PDF_ALLOWANCE: Record<string, number | null> = Object.fromEntries(
  Object.entries(AI_CAPS).map(([id, caps]) => [id, caps.books]),
);

export function aiCaps(planId?: string | null): AiCaps | null {
  if (!planId) return null;
  return AI_CAPS[planId] ?? null;
}

export function aiPdfAllowance(planId?: string | null) {
  return aiCaps(planId)?.books ?? null;
}

export function monthStart(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

/** Files this teacher uploaded for analysis since the first of the month, across all their courses. */
export async function monthlyAiUsage(userId: string) {
  const { data: courses, error } = await supabase.from("courses").select("id").eq("teacher_id", userId);
  if (error) throw error;
  const ids = (courses ?? []).map((c) => c.id);
  if (!ids.length) return { used: 0 };
  const { count, error: countError } = await supabase
    .from("documents")
    .select("id", { count: "exact", head: true })
    .in("course_id", ids)
    .gte("created_at", monthStart());
  if (countError) throw countError;
  return { used: count ?? 0 };
}
