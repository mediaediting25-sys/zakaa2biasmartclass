// Monthly AI file allowance: how many textbook PDFs a teacher may analyse this month.
import { supabase } from "@/integrations/supabase/client";

/** Files per month by plan id; null means unlimited. Mirrors the numbers on the pricing page. */
export const AI_PDF_ALLOWANCE: Record<string, number | null> = {
  starter: 1,
  pro: 10,
  elite: 30,
  center: null,
};

export function aiPdfAllowance(planId?: string | null) {
  if (!planId) return null;
  return AI_PDF_ALLOWANCE[planId] ?? null;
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
