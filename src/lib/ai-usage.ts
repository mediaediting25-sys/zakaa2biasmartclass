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
  starter: { books: 3, quizzes: 1, presentations: 1 },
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

/** What the server enforces. These numbers are also in the database function ai_plan_caps(): change both together. */
export type AiQuota = {
  exempt: boolean;
  /** Units used this period, by kind. */
  used: { file: number; quiz: number; presentation: number };
  /** Plan allowance this period, by kind; null when the account has no limit. */
  caps: { file: number; quiz: number; presentation: number } | null;
  /** Purchased or granted units left. */
  credits: number;
  plan: string | null;
  windowEnd: string | null;
};

/** The signed-in teacher's limits, usage and extra credit, read from the same counters the server enforces. */
export async function myAiQuota(): Promise<AiQuota> {
  const { data, error } = await (supabase as unknown as { rpc: (fn: string) => Promise<{ data: any; error: unknown }> }).rpc("my_ai_quota");
  if (error) throw error;
  if (!data || data.exempt) return { exempt: true, used: { file: 0, quiz: 0, presentation: 0 }, caps: null, credits: 0, plan: null, windowEnd: null };
  return { exempt: false, used: data.used ?? { file: 0, quiz: 0, presentation: 0 }, caps: data.caps ?? null, credits: data.credits ?? 0, plan: data.plan ?? null, windowEnd: data.windowEnd ?? null };
}

/** File units used this period, the plan's file cap (null = no limit) and the credit left. */
export async function monthlyAiUsage(_userId?: string) {
  const q = await myAiQuota();
  return { used: q.used.file, cap: q.exempt ? null : (q.caps?.file ?? null), credits: q.credits, quota: q };
}
