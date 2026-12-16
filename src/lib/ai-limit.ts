import { TEACHER_ACCESS_EXPIRED } from "./teacher-access";

// Shared by the server (builds the limit error) and the browser (shows the dialog).
// One unit = one ~50-page file, one quiz set (up to 10 questions), one presentation or one question image.
export type AiKind = "file" | "quiz" | "presentation" | "image";
export type AiLimitInfo = { kind: AiKind; need: number; planLeft: number; credits: number; plan: string; cap: number };

export const AI_TOPUP_UNITS = 4;
export const AI_TOPUP_PRICE_EGP = 100;

const START = "[[AI_LIMIT:";
const END = "]]";
const EVENT = "ai-limit";
const noun: Record<AiKind, string> = { file: "ملف تحليل", quiz: "طقم أسئلة", presentation: "عرض", image: "صورة سؤال" };

/** Units for a file by page count: one per 50 pages, and a page read by OCR costs about 0.14 of a unit. */
export function fileUnits(pages: number, ocrPages: number) {
  const text = Math.max(0, pages - ocrPages);
  return Math.max(1, Math.ceil(text / 50 + ocrPages * 0.14));
}

/** Units for a quiz request: one per 10 questions, doubled when both languages are asked for. */
export function quizUnits(count: number, language: string) {
  return Math.max(1, Math.ceil(count / 10)) * (language === "both" ? 2 : 1);
}

export function aiLimitText(i: AiLimitInfo) {
  const have = i.planLeft + i.credits;
  const tail = `تقدر ترقّي باقتك أو تشتري رصيد إضافي (${AI_TOPUP_UNITS} وحدات بـ${AI_TOPUP_PRICE_EGP} ج.م) وتكمل فورًا. الطلاب والتقارير شغالين زي ما هم.`;
  // صور الأسئلة: الوحدة = صورة واحدة، وبعض الباقات (زي التجربة المجانية) مالهاش صور خالص.
  if (i.kind === "image")
    return i.cap < 1
      ? `صور الأسئلة بقت بتتحسب من رصيد الذكاء الاصطناعي، وباقتك الحالية (${i.plan === "starter" ? "التجربة المجانية" : i.plan}) مالهاش صور. الوحدة = صورة واحدة، وتقدر تشتري رصيد إضافي (${AI_TOPUP_UNITS} وحدات بـ${AI_TOPUP_PRICE_EGP} ج.م) وتكمل فورًا. الطلاب والتقارير شغالين زي ما هم.`
      : `وصلت لحد صور الأسئلة في باقتك: ${i.cap} صورة، والمتاح عندك ${have}. ${tail}`;
  if (i.kind === "file" && i.need > 1)
    return `الملف ده بياخد ${i.need} وحدات (الكتاب الكامل = 3، والصفحات المصوّرة بتاخد أكتر) والمتاح عندك ${have}. ${tail}`;
  if (i.need > 1) return `الطلب ده يحتاج ${i.need} وحدات والمتاح عندك ${have}. ${tail}`;
  if (i.plan === "starter") return `خلص رصيد التجربة المجانية (${i.cap} ${noun[i.kind]}). اشترك في باقة أو اشترِ رصيد إضافي (${AI_TOPUP_UNITS} وحدات بـ${AI_TOPUP_PRICE_EGP} ج.م) وكمّل فورًا. الطلاب والتقارير شغالين زي ما هم.`;
  return `وصلت للحد الشهري لباقتك: ${i.cap} ${noun[i.kind]}. ${tail}`;
}

/** The message a server function throws: readable text first, the details for the dialog after it. */
export function encodeAiLimit(i: AiLimitInfo) {
  return `${aiLimitText(i)}\n${START}${JSON.stringify(i)}${END}`;
}

export function parseAiLimit(message: string): { text: string; info: AiLimitInfo | null } {
  const at = message.indexOf(START);
  if (at < 0) return { text: message, info: null };
  const end = message.indexOf(END, at);
  const text = message.slice(0, at).trim();
  try {
    return { text, info: JSON.parse(message.slice(at + START.length, end < 0 ? undefined : end)) as AiLimitInfo };
  } catch {
    return { text, info: null };
  }
}

/** Removes the machine part so a plain toast reads as a normal sentence. */
export function stripAiLimit(message: string) {
  return message.includes(START) ? parseAiLimit(message).text : message;
}

/**
 * expired = التجربة أو الاشتراك نفسه خلص، مش حد الوحدات. نفس الديالوج بيظهر،
 * بس بأزرار اشتراك وتجديد بدل ترقية/رصيد إضافي.
 */
export type AiLimitEvent = { text: string; info: AiLimitInfo | null; expired?: boolean };

/** Opens the limit dialog when the error is a limit error. Returns true if it was. */
export function emitAiLimit(error: unknown) {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  if (typeof window === "undefined") return false;
  // المدة نفسها خلصت: الرسالة جاية من requireTeacherAccess أو من reserve_ai_usage (no_access).
  if (raw.includes(TEACHER_ACCESS_EXPIRED)) {
    window.dispatchEvent(new CustomEvent<AiLimitEvent>(EVENT, { detail: { text: raw, info: null, expired: true } }));
    return true;
  }
  const parsed = parseAiLimit(raw);
  if (!parsed.info) return false;
  window.dispatchEvent(new CustomEvent<AiLimitEvent>(EVENT, { detail: parsed }));
  return true;
}

/** Opens the same dialog on its top-up options, for the button on the subscription screen. */
export function showAiTopup() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<AiLimitEvent>(EVENT, { detail: { text: `رصيد إضافي: ${AI_TOPUP_UNITS} وحدات بـ${AI_TOPUP_PRICE_EGP} ج.م. الوحدة = ملف تحليل أو طقم أسئلة أو عرض أو صورة سؤال.`, info: null } }));
}

export function onAiLimit(handler: (event: AiLimitEvent) => void) {
  const listener = (e: Event) => handler((e as CustomEvent<AiLimitEvent>).detail);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
