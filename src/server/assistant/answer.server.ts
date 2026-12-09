// Server-only. Zeko reads the knowledge entries the caller is allowed to see and answers from the
// steps stored in the database. No model call, no logging, no writes: the same question always
// gives the same answer, and an unanswered question costs nothing.
import { getRequest } from "@tanstack/react-start/server";

import { supabaseAdmin } from "@/integrations/supabase/client.server";

// The generated database types predate these two tables, so they are read through an untyped handle.
const kb = supabaseAdmin as unknown as { from: (table: string) => any };

export type ZekoEntryRow = {
  id: string;
  slug: string;
  audience: string[];
  title_ar: string;
  title_en: string;
  questions_ar: string[];
  questions_en: string[];
  steps_ar: string[];
  steps_en: string[];
  links: string[];
  screens: string[];
};

export type ZekoAnswer =
  | { kind: "answer"; entry: ZekoEntryRow }
  | { kind: "refused"; reason: "unknown" | "out_of_scope" | "rate_limited" };

export type ZekoResult = ZekoAnswer & { supportWhatsapp: string | null };

/** Below this the question is not clear enough to answer, and guessing is worse than handing off. */
const CLEAR_MATCH = 0.62;
/** Two entries this close to each other mean the question fits both, so it is not answered. */
const TIE_MARGIN = 0.05;
const CACHE_MS = 60_000;
const PER_IP_PER_MINUTE = 20;

const TASHKEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

const STOP_WORDS = new Set([
  "في", "من", "علي", "على", "عن", "الي", "الى", "ايه", "إيه", "ايه؟", "ازاي", "إزاي", "ازاى", "إزاى", "كيف", "هل",
  "ممكن", "عايز", "عاوز", "عايزه", "عاوزة", "اريد", "أريد", "ابغي", "أبغى", "بس", "لو", "مع", "ده", "دي", "دا",
  "هو", "هي", "انا", "أنا", "انت", "أنت", "احنا", "إحنا", "او", "أو", "و", "يا", "ترى", "بقى", "كام", "شي", "شئ",
  "the", "a", "an", "to", "do", "does", "i", "my", "me", "how", "can", "what", "is", "it", "for", "of", "in", "on",
  "with", "and", "or", "you", "your", "please", "want", "need", "there", "this", "that", "am",
]);

/** Distinctive system words that are never answered, whatever the knowledge base holds. */
const OUT_OF_SCOPE = [
  "admin", "ادمن", "أدمن", "لوحة الاداره", "لوحة الإدارة", "المالك", "مالك المنصه", "مالك المنصة", "owner",
  "supabase", "داتابيز", "قاعدة البيانات", "database", "postgres", "sql", "rls", "جدول البيانات",
  "api", "مفتاح", "توكن", "token", "jwt", "server", "سيرفر", "environment", "env",
  "source code", "كود المصدر", "الكود المصدري", "system prompt", "برومبت", "prompt",
  "platform_owners", "user_roles", "assistant_knowledge",
];

export function normalize(value: string) {
  return value
    .normalize("NFKC")
    .replace(TASHKEEL, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .toLowerCase()
    .trim();
}

/** Drops a leading "ال" so "المقرر" and "مقرر" are the same word for matching. */
function stem(token: string) {
  return token.length > 4 && token.startsWith("ال") ? token.slice(2) : token;
}

export function tokensOf(value: string) {
  const set = new Set<string>();
  for (const token of normalize(value).split(" ")) {
    if (!token || STOP_WORDS.has(token)) continue;
    set.add(stem(token));
  }
  return set;
}

/** 0..1: how well one stored wording answers the question. */
export function scoreWording(question: Set<string>, questionText: string, wording: string) {
  const text = normalize(wording);
  if (!text) return 0;
  if (text === questionText) return 1;
  if (text.length >= 6 && (questionText.includes(text) || text.includes(questionText))) return 0.9;
  const words = tokensOf(wording);
  if (!words.size) return 0;
  let hit = 0;
  for (const word of words) if (question.has(word)) hit += 1;
  let overlap = hit / Math.min(question.size || 1, words.size);
  // One-word entries are too broad to trust against a full sentence.
  if (words.size === 1 && question.size > 1) overlap = Math.min(overlap, 0.5);
  return overlap * 0.95;
}

export function scoreEntry(question: Set<string>, questionText: string, entry: ZekoEntryRow) {
  let best = 0;
  for (const wording of [entry.title_ar, entry.title_en, ...entry.questions_ar, ...entry.questions_en]) {
    best = Math.max(best, scoreWording(question, questionText, String(wording ?? "")));
  }
  return best;
}

function isOutOfScope(questionText: string) {
  return OUT_OF_SCOPE.some((term) => questionText.includes(normalize(term)));
}

// The entries change rarely and are small, so one read serves every visitor for a minute.
let cache: { at: number; rows: ZekoEntryRow[] } | null = null;

async function loadEntries(): Promise<ZekoEntryRow[]> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.rows;
  const { data, error } = await kb
    .from("assistant_knowledge")
    .select("id, slug, audience, title_ar, title_en, questions_ar, questions_en, steps_ar, steps_en, links, screens")
    .eq("enabled", true)
    .order("sort_order")
    .order("title_ar");
  if (error) throw error;
  const rows = (data ?? []) as ZekoEntryRow[];
  cache = { at: Date.now(), rows };
  return rows;
}

/** Roles come from the database, never from the request body. Anything unexpected means public only. */
async function callerRoles(): Promise<string[]> {
  try {
    const header = getRequest()?.headers?.get("authorization") ?? "";
    if (!header.startsWith("Bearer ")) return [];
    const token = header.slice(7).trim();
    if (token.split(".").length !== 3) return [];
    const { data: user, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !user?.user) return [];
    const id = user.user.id;
    const blocked = await supabaseAdmin.from("blocked_accounts").select("user_id").eq("user_id", id).maybeSingle();
    if (blocked.data) return [];
    const { data: roles, error: roleError } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", id);
    if (roleError || !roles) return [];
    return roles.map((row) => String(row.role)).filter((role) => role === "teacher" || role === "student" || role === "parent");
  } catch {
    return [];
  }
}

async function supportNumber(): Promise<string | null> {
  try {
    const { data } = await kb.from("platform_settings").select("support_whatsapp").eq("id", "public").maybeSingle();
    const value = String((data as { support_whatsapp?: string } | null)?.support_whatsapp ?? "").trim();
    return /^\+?[0-9]{8,15}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

// Rough protection for a public endpoint. Per instance only, which is enough for a chat box.
const buckets = new Map<string, { count: number; reset: number }>();

function allowedFrom(ip: string) {
  const now = Date.now();
  // Keeps the map from growing without bound on a public endpoint.
  if (buckets.size > 5000) buckets.clear();
  const bucket = buckets.get(ip);
  if (!bucket || now > bucket.reset) {
    buckets.set(ip, { count: 1, reset: now + 60_000 });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= PER_IP_PER_MINUTE;
}

export async function answerZeko(question: string, screen?: string): Promise<ZekoResult> {
  const supportWhatsapp = await supportNumber();
  const ip = (getRequest()?.headers?.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
  if (!allowedFrom(ip)) return { kind: "refused", reason: "rate_limited", supportWhatsapp };

  const questionText = normalize(question);
  if (!questionText) return { kind: "refused", reason: "unknown", supportWhatsapp };
  if (isOutOfScope(questionText)) return { kind: "refused", reason: "out_of_scope", supportWhatsapp };

  const [roles, entries] = await Promise.all([callerRoles(), loadEntries()]);
  const allowed = new Set(["public", ...roles]);
  const visible = entries.filter((entry) => entry.audience.some((audience) => allowed.has(audience)));

  const asked = tokensOf(question);
  const ranked = visible
    .map((entry) => {
      const base = scoreEntry(asked, questionText, entry);
      // A small nudge for the screen the person is actually on, never enough to answer a wrong topic.
      const here = screen && entry.screens.some((path) => path && screen.startsWith(path)) ? 0.08 : 0;
      return { entry, score: Math.min(1, base + here) };
    })
    .sort((left, right) => right.score - left.score);

  const best = ranked[0];
  if (!best || best.score < CLEAR_MATCH) return { kind: "refused", reason: "unknown", supportWhatsapp };
  const runnerUp = ranked[1];
  if (runnerUp && best.score - runnerUp.score < TIE_MARGIN) return { kind: "refused", reason: "unknown", supportWhatsapp };

  return { kind: "answer", entry: best.entry, supportWhatsapp };
}
