import { z } from "zod";
import { buildActivityTitle, isDuplicateQuestion, parseModelReply, type AssessmentOptions } from "@/lib/assessment";
import { extractText, getDocumentProxy } from "unpdf";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { embed, getProvider } from "./gateway.server";
import { chunkPages, locateQuote } from "./grounding.server";

type Admin = SupabaseClient<Database>;

const GROUNDING_RULES = `
STRICT GROUNDING RULES (non-negotiable):
- Use ONLY the SOURCE text provided. Never add facts, definitions, dates, numbers or examples that are not in the source.
- Every item MUST include "source_page" (the [p.N] marker it came from) and "source_quote": a SHORT verbatim excerpt (5-25 words) copied character-for-character from that page that supports the item.
- If the source is unclear, incomplete, or you are unsure, lower "confidence" (0..1) and add a note to "warnings". Never guess.
- Keep the language of the source (Arabic stays Arabic, English stays English).
- Output must match the JSON schema exactly.`;

/* ---------- Text extraction ---------- */
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

/**
 * Repairs the letter forms PDF text layers often carry: presentation forms and lam-alef ligatures
 * (NFKC), tatweel and invisible direction marks. This is what makes Arabic read correctly and lets
 * a quote match the page it came from.
 */
export function cleanArabic(value: string) {
  return value.normalize("NFKC").replace(INVISIBLE, "").replace(/\u0640/g, "").replace(/\r\n?/g, "\n");
}

/** A text layer full of replacement or private-use glyphs is unusable and should be OCR'd instead. */
export function looksGarbled(value: string) {
  const solid = value.replace(/\s/g, "");
  if (solid.length < 20) return false;
  const bad = (solid.match(/[\uFFFD\uE000-\uF8FF]/g) ?? []).length;
  return bad / solid.length > 0.05;
}

/**
 * Arabic never puts an alef straight after an alef (اا) or an alef with hamza (اأ، اإ) or madda (اآ).
 * Those pairs are what a reversed lam-alef ligature looks like after NFKC: the PDF's own ToUnicode table
 * spells the ligature out in visual order, so «المواقع» comes out «املواقع» and «الأول» comes out «األول».
 * NFKC cannot repair that and swapping the letters back is guesswork, so such a page is read from its image
 * by OCR instead of its text layer. Two hits, not one: a single hit can be two words glued by a broken space,
 * while a correct Arabic page produces none.
 */
export function looksTransposed(value: string) {
  const solid = value.replace(/\s/g, "");
  if (solid.length < 40) return false;
  // An isolated pair only: a run of three or more alefs is someone stretching a word (جاااامد), not a ligature.
  return (value.match(/(?<![\u0627])[\u0627][\u0627\u0623\u0625\u0622\u0671](?![\u0627])/g) ?? []).length >= 2;
}

export async function extractPdfPages(bytes: Uint8Array) {
  const pdf = await getDocumentProxy(bytes);
  const { text } = await extractText(pdf, { mergePages: false });
  const pages = (text as string[]).map((t, i) => {
    const cleaned = cleanArabic(t ?? "");
    // Garbled text is worse than no text: clear it so the page image is read by OCR instead.
    if (looksGarbled(cleaned)) return { page: i + 1, text: "", needsOcr: true };
    // A page whose ligatures came out reversed keeps its text as a fallback; OCR overwrites it when it answers.
    return { page: i + 1, text: cleaned, needsOcr: looksTransposed(cleaned) };
  });
  const textChars = pages.reduce((n, p) => n + p.text.replace(/\s/g, "").length, 0);
  return { pages, scanned: textChars < 40 * Math.max(1, pages.length * 0.2) };
}

/** Pages a document has and how many of them need OCR, read from the text layer only (no model call, no cost). */
export function countOcrPages(pages: { text: string; needsOcr?: boolean }[]) {
  return pages.filter((p) => p.needsOcr || p.text.replace(/\s/g, "").length < 20).length;
}

export async function inspectDocument(admin: Admin, doc: { storage_path: string }) {
  const { data: file, error } = await admin.storage.from("course-documents").download(doc.storage_path);
  if (error || !file) throw new Error("تعذّر تحميل الملف — file download failed");
  const { pages } = await extractPdfPages(new Uint8Array(await file.arrayBuffer()));
  return { pages: pages.length, ocrPages: countOcrPages(pages) };
}

/** `beforeOcr` runs once the page count is known and before any paid OCR or embedding starts. It may throw to stop the run. */
export async function indexDocument(
  admin: Admin,
  doc: { id: string; course_id: string; storage_path: string },
  hooks?: { beforeOcr?: (info: { pages: number; ocrPages: number }) => Promise<void> },
) {
  const { data: file, error } = await admin.storage.from("course-documents").download(doc.storage_path);
  if (error || !file) throw new Error("تعذّر تحميل الملف — file download failed");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { pages } = await extractPdfPages(bytes.slice());
  if (hooks?.beforeOcr) await hooks.beforeOcr({ pages: pages.length, ocrPages: countOcrPages(pages) });
  const { ocrScannedPages } = await import("./ocr.server");
  const { warnings } = await ocrScannedPages(bytes, pages);
  const readable = pages.reduce((n, p) => n + p.text.replace(/\s/g, "").length, 0);
  if (readable < 40)
    throw new Error("تعذّر استخراج نص من الملف حتى بعد قراءة الصور — No readable text found, even after OCR.");

  await admin.from("source_pages").delete().eq("document_id", doc.id);
  await admin.from("source_chunks").delete().eq("document_id", doc.id);
  await admin.from("source_pages").insert(
    pages.map((p) => ({
      document_id: doc.id,
      page_number: p.page,
      text_content: p.text,
      needs_ocr: p.text.trim().length < 20,
    })),
  );
  const chunks = chunkPages(pages);
  const vectors = await embed(chunks.map((c) => c.content));
  for (let s = 0; s < chunks.length; s += 100) {
    const rows = chunks.slice(s, s + 100).map((c, i) => ({
      document_id: doc.id,
      course_id: doc.course_id,
      page_number: c.page,
      chunk_index: c.index,
      content: c.content,
      embedding: JSON.stringify(vectors[s + i]),
    }));
    const { error: insErr } = await admin.from("source_chunks").insert(rows as never);
    if (insErr) throw insErr;
  }
  await admin.from("documents").update({ page_count: pages.length }).eq("id", doc.id);
  return { pages, warnings };
}

/* ---------- Curriculum extraction ---------- */
const nullableInt = { type: ["integer", "null"] };
const curriculumSchema = {
  type: "object",
  additionalProperties: false,
  required: ["units", "warnings"],
  properties: {
    warnings: { type: "array", items: { type: "string" } },
    units: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "description", "source_page", "confidence", "lessons"],
        properties: {
          title: { type: "string" },
          description: { type: ["string", "null"] },
          source_page: nullableInt,
          confidence: { type: "number" },
          lessons: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["title", "summary", "source_page", "source_quote", "confidence", "objectives"],
              properties: {
                title: { type: "string" },
                summary: { type: "string" },
                source_page: nullableInt,
                source_quote: { type: "string" },
                confidence: { type: "number" },
                objectives: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["description", "skill", "source_page", "source_quote"],
                    properties: {
                      description: { type: "string" },
                      skill: { type: "string" },
                      source_page: nullableInt,
                      source_quote: { type: "string" },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

const CurriculumZ = z.object({
  warnings: z.array(z.string()),
  units: z.array(
    z.object({
      title: z.string().min(1),
      description: z.string().nullable(),
      source_page: z.number().int().nullable(),
      confidence: z.number().min(0).max(1),
      lessons: z.array(
        z.object({
          title: z.string().min(1),
          summary: z.string(),
          source_page: z.number().int().nullable(),
          source_quote: z.string(),
          confidence: z.number().min(0).max(1),
          objectives: z.array(
            z.object({
              description: z.string().min(1),
              skill: z.string(),
              source_page: z.number().int().nullable(),
              source_quote: z.string(),
            }),
          ),
        }),
      ),
    }),
  ),
});

/**
 * A reply that is valid JSON but the wrong shape used to reach the teacher as a raw zod dump. It now becomes one
 * sentence she can act on, while the zod detail stays in the error text for the server log and ai_jobs.
 */
function parseCurriculum(raw: unknown) {
  try {
    return CurriculumZ.parse(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`unusable curriculum reply - schema: ${detail.slice(0, 800)}`);
  }
}

/**
 * Removes the drafts a previous analysis of this document left behind. Approved or published
 * content is never touched, and a lesson that already carries activities or questions is kept.
 */
async function clearPreviousDrafts(admin: Admin, doc: { id: string }) {
  const warnings: string[] = [];
  const { data: draftLessons } = await admin.from("lessons").select("id").eq("source_document_id", doc.id).eq("status", "draft");
  const lessonIds = (draftLessons ?? []).map((l) => l.id);
  const inUse = new Set<string>();
  if (lessonIds.length) {
    const [acts, qs] = await Promise.all([
      admin.from("activities").select("lesson_id").in("lesson_id", lessonIds),
      admin.from("questions").select("lesson_id").in("lesson_id", lessonIds),
    ]);
    for (const row of [...(acts.data ?? []), ...(qs.data ?? [])] as { lesson_id: string | null }[]) {
      if (row.lesson_id) inUse.add(row.lesson_id);
    }
  }
  const free = lessonIds.filter((id) => !inUse.has(id));
  if (free.length) {
    const obj = await admin.from("objectives").delete().in("lesson_id", free);
    if (obj.error) warnings.push("مسودة أهداف قديمة لم تُحذف — Old draft objectives kept.");
    const les = await admin.from("lessons").delete().in("id", free);
    if (les.error) warnings.push("مسودة دروس قديمة لم تُحذف — Old draft lessons kept.");
  }
  const { data: draftUnits } = await admin.from("units").select("id").eq("source_document_id", doc.id).eq("status", "draft");
  for (const unit of draftUnits ?? []) {
    const { error } = await admin.from("units").delete().eq("id", unit.id);
    if (error) warnings.push("وحدة مسودة قديمة لم تُحذف — Old draft unit kept.");
  }
  return warnings;
}

type CurriculumUnit = ReturnType<typeof CurriculumZ.parse>["units"][number];

/** Pages per analysis call: a small part keeps the model's JSON inside its output limit. */
const CURRICULUM_PAGES_PER_CALL = 4;
const CURRICULUM_CHUNK_CHARS = 24_000;

/** Splits the document into page groups small enough that one reply comes back complete. */
function splitForAnalysis(pages: { page: number; text: string }[], warnings: string[]) {
  const chunks: { page: number; text: string }[][] = [];
  let current: { page: number; text: string }[] = [];
  let chars = 0;
  for (const page of pages) {
    const text = page.text.length > CURRICULUM_CHUNK_CHARS ? page.text.slice(0, CURRICULUM_CHUNK_CHARS) : page.text;
    if (text.length !== page.text.length) {
      warnings.push(`صفحة ${page.page} أطول من حد التحليل فاتقرأ جزء منها — Page ${page.page} truncated for analysis.`);
    }
    if (current.length && (current.length >= CURRICULUM_PAGES_PER_CALL || chars + text.length > CURRICULUM_CHUNK_CHARS)) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push({ page: page.page, text });
    chars += text.length;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

const unitKey = (title: string) => cleanArabic(title).replace(/\s+/g, " ").trim();

/** The same unit can come back in two parts: its lessons are merged by title instead of duplicated. */
function mergeUnits(target: CurriculumUnit[], seen: Map<string, CurriculumUnit>, incoming: CurriculumUnit[]) {
  for (const unit of incoming) {
    const key = unitKey(unit.title);
    const existing = seen.get(key);
    if (!existing) {
      const copy: CurriculumUnit = { ...unit, lessons: [...unit.lessons] };
      seen.set(key, copy);
      target.push(copy);
      continue;
    }
    existing.description = existing.description ?? unit.description;
    existing.source_page = existing.source_page ?? unit.source_page;
    existing.confidence = Math.max(existing.confidence, unit.confidence);
    const titles = new Set(existing.lessons.map((l) => unitKey(l.title)));
    for (const lesson of unit.lessons) {
      const key2 = unitKey(lesson.title);
      if (titles.has(key2)) continue;
      titles.add(key2);
      existing.lessons.push(lesson);
    }
  }
}

export async function extractCurriculum(
  admin: Admin,
  doc: { id: string; course_id: string },
  pages: { page: number; text: string }[],
  language?: "ar" | "en",
) {
  const pageMap = new Map(pages.map((p) => [p.page, p.text]));
  const warnings: string[] = [];
  const chunks = splitForAnalysis(pages, warnings);
  if (chunks.length > 1) {
    warnings.push(`الملف اتقسم ${chunks.length} أجزاء للتحليل والنتايج اتدمجت — File analysed in ${chunks.length} parts and merged.`);
  }
  const system = `You are a meticulous curriculum analyst for K-12 teachers in MENA. Extract the faithful structure of the textbook: units -> lessons -> learning objectives (with a short skill tag). Follow the book's own headings and order.${GROUNDING_RULES}${language ? `\nOUTPUT LANGUAGE OVERRIDE: Write titles, descriptions, summaries and objectives in ${language === "ar" ? "Arabic" : "English"}, regardless of source language. Preserve verbatim source_quote in the original source language. Translate faithfully without adding facts.` : ""}`;
  const units: CurriculumUnit[] = [];
  const seen = new Map<string, CurriculumUnit>();
  for (const [index, chunk] of chunks.entries()) {
    const source = chunk.map((p) => `[p.${p.page}]\n${p.text.replace(/\s+/g, " ").trim()}`).join("\n\n");
    const raw = await getProvider().generateJson<unknown>({
      schemaName: "curriculum",
      schema: curriculumSchema as unknown as Record<string, unknown>,
      effort: "medium",
      // A part is told which part it is, so it extracts what these pages hold instead of inventing the rest.
      system: chunks.length > 1 ? `${system}\nPART ${index + 1} OF ${chunks.length}: extract only what these pages contain.` : system,
      user: `SOURCE:\n${source}`,
    });
    const parsed = parseCurriculum(raw);
    warnings.push(...parsed.warnings);
    mergeUnits(units, seen, parsed.units);
  }
  // Re-analysing the same file must replace the drafts it produced last time, not add a second copy.
  warnings.push(...(await clearPreviousDrafts(admin, doc)));

  let uPos = 0;
  let lPos = 0;
  let dropped = 0;
  for (const u of units) {
    const { data: unit, error } = await admin
      .from("units")
      .insert({
        course_id: doc.course_id,
        title: cleanArabic(u.title),
        description: u.description === null ? null : cleanArabic(u.description),
        position: uPos++,
        confidence: u.confidence,
        source_document_id: doc.id,
        source_page: u.source_page,
        status: "draft",
      })
      .select("id")
      .single();
    if (error) throw error;
    for (const l of u.lessons) {
      const quote = cleanArabic(l.source_quote ?? "");
      const loc = locateQuote(quote, pageMap, l.source_page);
      const conf = Math.min(l.confidence, loc.score >= 0.85 ? 1 : loc.score * 0.6);
      if (loc.score < 0.5) warnings.push(`درس «${l.title}»: لم يُعثر على الاقتباس في الكتاب — يحتاج مراجعة.`);
      const { data: lesson, error: le } = await admin
        .from("lessons")
        .insert({
          course_id: doc.course_id,
          unit_id: unit.id,
          title: cleanArabic(l.title),
          summary: cleanArabic(l.summary ?? ""),
          position: lPos++,
          confidence: Number(conf.toFixed(2)),
          source_document_id: doc.id,
          source_page: loc.page || l.source_page,
          source_quote: quote,
          status: "draft",
        })
        .select("id")
        .single();
      if (le) throw le;
      const objs = l.objectives
        .map((o) => ({ o, loc: locateQuote(o.source_quote, pageMap, o.source_page) }))
        .filter(({ loc: x }) => {
          if (x.score < 0.4) dropped++;
          return x.score >= 0.4;
        });
      if (objs.length) {
        await admin.from("objectives").insert(
          objs.map(({ o, loc: x }) => ({
            course_id: doc.course_id,
            lesson_id: lesson.id,
            description: cleanArabic(o.description),
            skill: o.skill === null ? null : cleanArabic(o.skill),
            source_document_id: doc.id,
            source_page: x.page || o.source_page,
            source_quote: cleanArabic(o.source_quote ?? ""),
            confidence: Number(x.score.toFixed(2)),
            status: "draft" as const,
          })),
        );
      }
    }
  }
  if (dropped) warnings.push(`تم استبعاد ${dropped} هدف/أهداف لعدم وجود دليل نصي في الكتاب.`);
  return { units: units.length, lessons: lPos, warnings };
}

/* ---------- Grounded question generation + verifier ---------- */
const questionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["questions", "warnings"],
  properties: {
    warnings: { type: "array", items: { type: "string" } },
    questions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: [
          "kind", "stem", "options", "correct_answer", "accepted_answers",
          "explanation", "difficulty", "skill", "source_page", "source_quote", "confidence",
        ],
        properties: {
          kind: { type: "string", enum: ["multiple_choice", "true_false", "fill_blank", "short_answer"] },
          stem: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          correct_answer: { type: "string" },
          accepted_answers: { type: "array", items: { type: "string" } },
          explanation: { type: "string" },
          difficulty: { type: "string", enum: ["easy", "medium", "challenge"] },
          skill: { type: "string" },
          source_page: nullableInt,
          source_quote: { type: "string" },
          confidence: { type: "number" },
        },
      },
    },
  },
} as const;

const QuestionZ = z.object({
  kind: z.enum(["multiple_choice", "true_false", "fill_blank", "short_answer"]),
  stem: z.string().min(3),
  options: z.array(z.string()),
  correct_answer: z.string().min(1),
  accepted_answers: z.array(z.string()),
  explanation: z.string(),
  difficulty: z.enum(["easy", "medium", "challenge"]),
  skill: z.string(),
  source_page: z.number().int().nullable(),
  source_quote: z.string(),
  confidence: z.number().min(0).max(1),
});
type GenQ = z.infer<typeof QuestionZ>;

const verifySchema = {
  type: "object",
  additionalProperties: false,
  required: ["verdicts"],
  properties: {
    verdicts: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "supported", "answer_correct", "distractors_wrong", "single_best_answer", "issues"],
        properties: {
          index: { type: "integer" },
          supported: { type: "boolean" },
          answer_correct: { type: "boolean" },
          distractors_wrong: { type: "boolean" },
          single_best_answer: { type: "boolean" },
          issues: { type: "string" },
        },
      },
    },
  },
} as const;
const VerifyZ = z.object({
  verdicts: z.array(
    z.object({
      index: z.number().int(),
      supported: z.boolean(),
      answer_correct: z.boolean(),
      distractors_wrong: z.boolean(),
      single_best_answer: z.boolean(),
      issues: z.string(),
    }),
  ),
});


/** Models answer with the same fields in slightly different shapes; repair the shapes before validation. */
function coerceQuestion(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const q = { ...(raw as Record<string, unknown>) };
  const kinds: Record<string, string> = {
    mcq: "multiple_choice", "multiple-choice": "multiple_choice", multiple_choice: "multiple_choice",
    choice: "multiple_choice", truefalse: "true_false", tf: "true_false", "true-false": "true_false",
    true_false: "true_false", fill: "fill_blank", "fill-blank": "fill_blank", fill_blank: "fill_blank",
    blank: "fill_blank", short: "short_answer", "short-answer": "short_answer", short_answer: "short_answer",
  };
  if (typeof q["kind"] === "string") q["kind"] = kinds[q["kind"].trim().toLowerCase()] ?? q["kind"].trim().toLowerCase();
  const answer = q["correct_answer"];
  if (answer && typeof answer === "object") q["correct_answer"] = String((answer as { value?: unknown }).value ?? "");
  if (typeof q["correct_answer"] === "number") q["correct_answer"] = String(q["correct_answer"]);
  if (typeof q["accepted_answers"] === "string") q["accepted_answers"] = q["accepted_answers"].trim() ? [q["accepted_answers"]] : [];
  if (!Array.isArray(q["accepted_answers"])) q["accepted_answers"] = [];
  if (typeof q["options"] === "string") {
    const text = q["options"].trim();
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { parsed = undefined; }
    q["options"] = Array.isArray(parsed) ? parsed : text ? text.split(/\s*[|،,]\s*/).filter(Boolean) : [];
  }
  if (!Array.isArray(q["options"])) q["options"] = [];
  q["options"] = (q["options"] as unknown[]).map(o => (typeof o === "string" ? o : String((o as { text?: unknown })?.text ?? o)));
  const difficulties: Record<string, string> = {
    easy: "easy", simple: "easy", medium: "medium", moderate: "medium", normal: "medium",
    hard: "challenge", difficult: "challenge", challenge: "challenge",
  };
  q["difficulty"] = typeof q["difficulty"] === "string" ? difficulties[q["difficulty"].trim().toLowerCase()] ?? "medium" : "medium";
  const confidence = typeof q["confidence"] === "string" ? Number(q["confidence"]) : q["confidence"];
  q["confidence"] = typeof confidence === "number" && Number.isFinite(confidence) ? Math.min(1, Math.max(0, confidence)) : 0.7;
  if (typeof q["source_page"] === "string") {
    const page = Number(q["source_page"]);
    q["source_page"] = Number.isFinite(page) ? Math.trunc(page) : null;
  }
  if (q["source_page"] === undefined) q["source_page"] = null;
  for (const key of ["stem", "explanation", "skill", "source_quote"] as const) {
    if (typeof q[key] !== "string") q[key] = q[key] === undefined || q[key] === null ? "" : String(q[key]);
  }
  return q;
}

function structurallyValid(q: GenQ) {
  if (q.kind === "multiple_choice")
    return q.options.length >= 3 && q.options.filter((o) => o === q.correct_answer).length === 1;
  if (q.kind === "true_false")
    return q.options.length === 2 && q.options.includes(q.correct_answer);
  return q.options.length === 0 && q.correct_answer.trim().length > 0;
}

/**
 * Any letter that is neither Arabic nor Latin is a language leak: a model sometimes drops a Chinese, Cyrillic or
 * Devanagari word into Arabic text and the student would read it. Digits, punctuation, symbols and Arabic marks
 * pass untouched, so a genuine Arabic or English question is never rejected over its punctuation.
 */
const FOREIGN_LETTER = /[^\P{L}\u0041-\u024F\u1E00-\u1EFF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;

function hasForeignLetters(values: (string | null | undefined)[]) {
  return values.some((value) => typeof value === "string" && FOREIGN_LETTER.test(value));
}

/** The teacher reads these warnings, so a rejected field is named in Arabic and never by a library code. */
const QUESTION_FIELDS: Record<string, string> = {
  stem: "نص السؤال",
  kind: "نوع السؤال",
  options: "الخيارات",
  correct_answer: "الإجابة الصحيحة",
  accepted_answers: "الإجابات المقبولة",
  explanation: "الشرح",
  difficulty: "الصعوبة",
  skill: "المهارة",
  source_page: "رقم الصفحة",
  source_quote: "الاقتباس",
  confidence: "درجة الثقة",
};

function questionFieldName(field: unknown) {
  return QUESTION_FIELDS[String(field ?? "")] ?? "بيانات ناقصة";
}

/** The verifier is asked for Arabic; if a provider answers in English anyway, the teacher gets this instead. */
function verifierReason(issues: string | undefined) {
  const text = (issues ?? "").trim();
  return text && /[\u0621-\u064A]/.test(text) ? text : "المراجع المستقل لم يجد دليلًا كافيًا في الكتاب على السؤال أو على إجابته";
}

export async function generateLessonQuestions(
  admin: Admin,
  lessonId: string,
  opts: AssessmentOptions & { examPatterns?: string | null; homework?: boolean; attachTo?: string },
): Promise<{ created: number; warnings: string[] }> {
  if (opts.language === "both") {
    const ar = await generateLessonQuestions(admin, lessonId, { ...opts, language: "ar" });
    const en = await generateLessonQuestions(admin, lessonId, { ...opts, language: "en" });
    return { created: ar.created + en.created, warnings: [...ar.warnings, ...en.warnings] };
  }
  const { data: lesson } = await admin
    .from("lessons")
    .select("id, title, summary, source_document_id, source_page, course_id, courses(content_language, subject, grade_level)")
    .eq("id", lessonId)
    .single();
  if (!lesson) throw new Error("الدرس غير موجود");
  if (!lesson.source_document_id || !lesson.source_page) throw new Error("لا توجد صفحات مصدر لهذا الدرس");
  const { data: objectives } = await admin
    .from("objectives")
    .select("id, description, skill")
    .eq("lesson_id", lessonId)
    .neq("status", "rejected");

  // Retrieve evidence (RAG)
  const [qv] = await embed([`${lesson.title}\n${lesson.summary ?? ""}\n${(objectives ?? []).map((o) => o.description).join("\n")}`]);
  const { data: hits, error: mErr } = await admin.rpc("match_source_chunks", {
    _course_id: lesson.course_id,
    _query: JSON.stringify(qv),
    _count: 10,
  } as never);
  if (mErr) throw mErr;
  let chunks = (hits ?? []) as { page_number: number; content: string; document_id: string; similarity: number }[];
  if (lesson.source_document_id && lesson.source_page) {
    if (!lesson.source_document_id || !lesson.source_page) throw new Error("لا توجد صفحات مصدر لهذا الدرس");
    const { data: next } = await admin.from("lessons").select("source_page").eq("source_document_id", lesson.source_document_id).gt("source_page", lesson.source_page).order("source_page").limit(1).maybeSingle();
    const { data: lessonPages, error: lpError } = await admin.from("source_pages").select("page_number, text_content, document_id").eq("document_id", lesson.source_document_id).gte("page_number", lesson.source_page).lt("page_number", next?.source_page ?? lesson.source_page + 12).order("page_number").limit(12);
    if (lpError) throw lpError;
    chunks = (lessonPages ?? []).filter(p => p.text_content?.trim()).map(p => ({ page_number: p.page_number, document_id: p.document_id, content: p.text_content ?? "", similarity: 1 }));
  }
  if (!chunks.length) throw new Error("لا توجد نصوص مفهرسة لهذا المقرر — analyze a document first.");

  const pageIds = [...new Set(chunks.map((c) => c.document_id))];
  const { data: pageRows } = await admin
    .from("source_pages")
    .select("document_id, page_number, text_content")
    .in("document_id", pageIds)
    .in("page_number", [...new Set(chunks.map((c) => c.page_number))]);
  const pageMap = new Map((pageRows ?? []).map((p) => [p.page_number, p.text_content ?? ""]));
  const source = chunks.map((c) => `[p.${c.page_number}] ${c.content}`).join("\n\n");

  // The hard duplicate check looks at this lesson only: the same fact may legitimately be tested in another lesson,
  // and comparing against the whole course used to throw away every fresh question once a lesson had a few sets.
  const { data: lessonActivities } = await admin.from("activities").select("id").eq("lesson_id", lessonId);
  const lessonActivityIds = (lessonActivities ?? []).map((a: { id: string }) => a.id);
  const { data: previousQuestions, error: previousError } = lessonActivityIds.length
    ? await admin.from("questions").select("stem").in("activity_id", lessonActivityIds)
    : { data: [] as { stem: string }[], error: null };
  if (previousError) throw previousError;
  const previousStems = (previousQuestions ?? []).map(q => q.stem);
  const previousQs = previousStems.map(stem => ({ stem, correct_answer: null as string | null }));
  // Prompt hint only (not a rejection rule): every question already in the course, so the model avoids repeating any.
  const { data: courseQuestions } = await admin.from("questions").select("stem").eq("course_id", lesson.course_id).limit(500);
  const avoidStems = (courseQuestions ?? []).map(q => q.stem).slice(-250);
  // Ask for extra questions so duplicates removed by the server check do not leave the set short. A small request
  // used to ask for only one spare (count 1 -> 2), so two rejected candidates meant zero questions and no retry.
  const requested = opts.count + Math.max(2, Math.ceil(opts.count / 2));

  // Few-shot from teacher-approved questions (continuous improvement without training)
  const { data: examples } = await admin
    .from("questions")
    .select("stem, kind, options, correct_answer, explanation")
    .eq("course_id", lesson.course_id)
    .in("status", ["approved", "published"])
    .order("updated_at", { ascending: false })
    .limit(3);
  const { data: rejected } = await admin
    .from("ai_feedback")
    .select("reason")
    .eq("course_id", lesson.course_id)
    .eq("decision", "rejected")
    .not("reason", "is", null)
    .order("created_at", { ascending: false })
    .limit(5);

  const course = lesson.courses as { content_language: string; subject: string | null; grade_level: string | null } | null;
  const provider = getProvider();
  const raw = await provider.generateJson<unknown>({
    schemaName: "questions",
    schema: questionSchema as unknown as Record<string, unknown>,
    effort: "medium",
    system: `You are an expert assessment designer writing exam-quality questions for ${course?.subject ?? "a school subject"} (${course?.grade_level ?? "K-12"}). Write in language: ${opts.language}.
Audience: age ${opts.age}; grade ${opts.grade || course?.grade_level || "unspecified"}. Use short playful concrete wording for young children; reasoning and less childish wording for teenagers.
Quality rules:
- Each question tests ONE objective; tag "skill" with the matching objective skill.
- multiple_choice: exactly 4 options, one unambiguous correct answer copied exactly into correct_answer. Build the 3 distractors on purpose, never as filler: each one plausible at first glance and still clearly wrong per the source. A distractor is the same kind of thing as the answer (same category, same unit or role, same grammatical form), about the same length, taken from this lesson's own vocabulary and context, and it differs from the correct answer in one respect that the source settles. No silly, absurd, joke, invented or off-topic options. No option that is false from its wording alone (for example the bare negation of the answer). No two options that say the same thing. No option that is also true under the stem as written. Never leave a second defensible answer: if a careful student could defend two options, replace the weaker one. Before returning each multiple_choice question, re-read its four options as a student and keep only one that survives the source.
- true_false: options must be the two words for true/false in the content language.
- fill_blank: use "____" in the stem; accepted_answers lists all acceptable spellings.
- Within this set, every question must test a DIFFERENT fact or sentence from the source. Never ask the same fact twice, not even with different wording or in a different format (for example as multiple choice and again as true/false). Before answering, check that no two questions share the same answer or the same source_quote.
- Mix difficulty (about 40% easy, 40% medium, 20% challenge). No trick questions. No "all of the above" or "none of the above" (nor «كل ما سبق» / «لا شيء مما سبق») unless the question genuinely needs that form.
- fill_blank and short_answer: options must be empty; include a concise correct_answer and accepted_answers.
- Explanation cites why, using only the source.${GROUNDING_RULES}
OUTPUT LANGUAGE OVERRIDE: Write stem, options, correct_answer, accepted_answers and explanation in ${opts.language === "en" ? "English" : "Arabic"} regardless of source language. Preserve source_quote verbatim in its original language. Keep skill tags identical to the supplied objectives.`,
    user: `LESSON: ${lesson.title}\nSUMMARY: ${lesson.summary ?? ""}\nOBJECTIVES:\n${(objectives ?? []).map((o) => `- [${o.skill}] ${o.description}`).join("\n")}
${opts.examPatterns ? `\nEXAM PATTERNS (style guidance only, do not copy text):\n${opts.examPatterns}\n` : ""}
${examples?.length ? `\nTEACHER-APPROVED EXAMPLES (match this quality/style):\n${JSON.stringify(examples)}\n` : ""}
${rejected?.length ? `\nAVOID these problems the teacher rejected before:\n${rejected.map((r) => `- ${r.reason}`).join("\n")}\n` : ""}
${opts.homework ? `\nHOMEWORK MODE: This is an interactive homework set. Stay strictly inside this lesson's content and objectives. Do NOT copy the book's own exercises or questions word-for-word; write NEW questions in the same context with different wording, examples and situations from the source. Vary formats (multiple_choice, true_false, fill_blank, short_answer) and cover every objective.\n` : ""}
${opts.topic ? `TARGET TOPIC (only this part of the lesson, never invent missing material): ${opts.topic}\n` : ""}
DO NOT REPEAT any of these existing questions, including rephrased versions:\n${JSON.stringify(avoidStems)}
Generate exactly ${requested} questions, all different from each other.\n\nSOURCE:\n${source}`,
  });
  const gen = parseModelReply(z.object({ questions: z.array(z.unknown()), warnings: z.array(z.string()) }), raw, "questions");
  const warnings = [...gen.warnings];
  const candidates: (GenQ & { support: number; page: number })[] = [];
  for (const item of gen.questions) {
    const r = QuestionZ.safeParse(coerceQuestion(item));
    if (!r.success || !structurallyValid(r.data)) {
      const reason = r.success ? "خيارات أو إجابة غير متوافقة" : questionFieldName(r.error.issues[0]?.path?.[0]);
      warnings.push(`تم استبعاد سؤال بصيغة غير صالحة (${reason}).`);
      continue;
    }
    if (hasForeignLetters([r.data.stem, ...r.data.options, r.data.explanation, r.data.correct_answer, ...r.data.accepted_answers])) {
      warnings.push("تم استبعاد سؤال فيه حروف من لغة تانية (الموديل كتب كلمة مش عربي ولا إنجليزي).");
      continue;
    }
    if (isDuplicateQuestion({ stem: r.data.stem, correct_answer: r.data.correct_answer }, [...previousQs, ...candidates.map(q => ({ stem: q.stem, correct_answer: q.correct_answer }))])) {
      warnings.push("تم استبعاد سؤال مكرر.");
      continue;
    }
    if (candidates.length >= opts.count) break;
    const loc = locateQuote(r.data.source_quote, pageMap, r.data.source_page);
    if (loc.score < 0.5) {
      warnings.push(`تم استبعاد سؤال بلا دليل في الكتاب: «${r.data.stem.slice(0, 60)}…»`);
      continue;
    }
    candidates.push({ ...r.data, support: loc.score, page: loc.page });
  }
  if (!candidates.length) return { created: 0, warnings };

  // Independent verifier pass
  const ver = parseModelReply(
    VerifyZ,
    await provider.generateJson<unknown>({
      schemaName: "verification",
      schema: verifySchema as unknown as Record<string, unknown>,
      effort: "high",
      system: `You are a strict independent exam reviewer. For each question, judge ONLY against the SOURCE:
supported = the question and answer are fully supported by the source; answer_correct = the marked answer is correct; distractors_wrong = every other option is wrong per the source (true for non-MCQ); single_best_answer = exactly one defensible answer. Put concrete problems in "issues" (empty string if none), written in Arabic in one short sentence because the teacher reads them. Be skeptical.`,
      user: `SOURCE:\n${source}\n\nQUESTIONS:\n${JSON.stringify(candidates.map((q, index) => ({ index, kind: q.kind, stem: q.stem, options: q.options, correct_answer: q.correct_answer })))}`,
    }),
    "verification",
  );
  const byIdx = new Map(ver.verdicts.map((v) => [v.index, v]));

  // Never keep more than the teacher asked for: the spares exist to survive rejections, not to enlarge the batch.
  const passedCandidates = candidates.filter((_q, i) => {
    const v = byIdx.get(i);
    return v?.supported && v.answer_correct && v.distractors_wrong && v.single_best_answer;
  }).slice(0, opts.count);
  if (!passedCandidates.length) return { created: 0, warnings: [...warnings, "لم يجتز أي سؤال المراجعة"] };
  const activityKind = opts.homework ? "homework" : opts.examPatterns ? "exam" : "practice";
  let activityId = opts.attachTo ?? "";
  if (!activityId) {
    const { count: sameKindCount } = await admin.from("activities").select("id", { count: "exact", head: true }).eq("lesson_id", lessonId).eq("kind", activityKind);
    const activityTitle = buildActivityTitle({ language: opts.language, homework: !!opts.homework, exam: !!opts.examPatterns, lessonTitle: lesson.title, sequence: (sameKindCount ?? 0) + 1 });
    const { data: activity, error: activityError } = await admin.from("activities").insert({
      course_id: lesson.course_id, lesson_id: lessonId,
      title: activityTitle,
      kind: opts.homework ? "homework" : opts.examPatterns ? "exam" : "practice", status: "draft",
      target_age: opts.age, target_grade: opts.grade || null, target_topic: opts.topic || null,
    }).select("id").single();
    if (activityError || !activity) throw activityError ?? new Error("تعذر حفظ الدفعة");
    activityId = activity.id;
  }
  // When appending to an existing batch, keep numbering after the questions already in it.
  let positionBase = 0;
  if (opts.attachTo) {
    const { count: existing } = await admin.from("questions").select("id", { count: "exact", head: true }).eq("activity_id", activityId);
    positionBase = existing ?? 0;
  }
  const skillToObj = new Map((objectives ?? []).map((o) => [(o.skill ?? "").trim(), o.id]));

  for (const [i, q] of candidates.entries()) {
    const v = byIdx.get(i);
    const passed = !!v && v.supported && v.answer_correct && v.distractors_wrong && v.single_best_answer;
    if (!passed) warnings.push(`استبعد المدقق سؤالًا: ${verifierReason(v?.issues)}`);
  }
  let created = 0;
  const rows = passedCandidates.map((q, position) => {
    const v = byIdx.get(candidates.indexOf(q));
    const confidence = Number((Math.min(q.confidence, q.support)).toFixed(2));
    created++;
    return {
      course_id: lesson.course_id,
      activity_id: activityId,
      objective_id: skillToObj.get(q.skill.trim()) ?? objectives?.[0]?.id ?? null,
      kind: q.kind,
      stem: q.stem,
      options: q.options,
      correct_answer: { value: q.correct_answer, accepted: q.accepted_answers },
      explanation: q.explanation,
      difficulty: q.difficulty,
      confidence,
      source_page: q.page,
      source_document_id: lesson.source_document_id,
      source_quote: q.source_quote,
      verification: { quote_support: q.support, ...(v ?? {}), model: provider.model },
      position: positionBase + position,
      status: "draft" as const,
    };
  });
  if (rows.length) {
    const { error } = await admin.from("questions").insert(rows);
    if (error) throw error;
  }
  // A shortfall gets exactly one more pass, appended to the same activity, never a loop.
  if (created < opts.count && !opts.attachTo) {
    const topUp = await generateLessonQuestions(admin, lessonId, { ...opts, count: opts.count - created, attachTo: activityId });
    created += topUp.created;
    warnings.push(...topUp.warnings);
  }
  if (created < opts.count) warnings.push(`تم حفظ ${created} من ${opts.count} سؤال؛ استُبعدت الأسئلة المكررة أو غير الموثقة.`);
  return { created, warnings };
}
