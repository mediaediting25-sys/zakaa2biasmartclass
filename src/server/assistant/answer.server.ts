// Server-only. Zeko reads the knowledge entries the caller is allowed to see and answers from the
// steps stored in the database. No model call, no logging, no writes: the same question always
// gives the same answer, and an unanswered question costs nothing.
import { getRequest } from "@tanstack/react-start/server";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { pickEntryWithModel } from "./zeko-router.server";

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

export type ZekoResult = ZekoAnswer & {
  supportWhatsapp: string | null;
  /** The language of the question, so the panel answers in the language the person asked in. */
  lang: "ar" | "en";
};

const ARABIC_TEXT = /[\u0600-\u06FF]/;

/** Arabic letters anywhere means an Arabic question; anything else is answered in English. */
export function languageOf(question: string): "ar" | "en" {
  return ARABIC_TEXT.test(question) ? "ar" : "en";
}

/**
 * Below this the question is not covered well enough, and guessing is worse than handing off.
 * Coverage is the share of the question's weight an entry accounts for, so 0.6 means most of what
 * the person asked about is in that entry.
 */
const CLEAR_MATCH = 0.6;
/** The winner must also be this far ahead of the runner-up, or the question fits two entries. */
const TIE_MARGIN = 0.03;
/** Words that only appear in the steps are a weaker signal than the title and the stored questions. */
const STEP_WEIGHT = 0.3;
/** Standing on the screen the entry is about is a small nudge, never enough to change the topic. */
const SCREEN_BONUS = 0.05;
/**
 * An entry written for the role the person is signed in as beats an entry written for everyone
 * when the two say the same thing, because it is the one written for their side of the app.
 */
const ROLE_BONUS = 0.04;
/**
 * An entry's title is its topic. If the question never touches the title, the entry is probably
 * answering something else that happens to share words with it, so it keeps this much of its score
 * and earns the rest back by matching the title.
 */
const TITLE_FLOOR = 0.75;
/**
 * A word no entry uses is usually padding («عندكو», «بتاع», «اصلا»), but sometimes it is the real
 * subject and the knowledge base simply has nothing on it («ضريبي»). It costs this share of an
 * average word, so a question the base cannot cover falls short of the threshold instead of landing
 * on the nearest entry that shares a word with it.
 */
const UNKNOWN_WEIGHT = 0.6;
/**
 * Below this much recognised weight the question is not about anything the base covers. One word
 * every entry uses («المنصة») is not a topic. Kept low on purpose: a question that is just one real
 * word («فين المعلمين», «مواد المقرر») is a question people really type.
 */
const MIN_KNOWN_WEIGHT = 0.5;
/**
 * When at least this much of the question is words the knowledge base has never seen, the question
 * is about something else («سعر الدولار», «ازاي أطبع شهادة») and the nearest entry would be a wrong
 * answer, not a helpful one.
 */
const MAX_UNKNOWN_SHARE = 0.5;
const CACHE_MS = 60_000;
const PER_IP_PER_MINUTE = 20;

const TASHKEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

/**
 * Question words and filler. They carry no topic, and leaving them in would let a long polite
 * sentence look like a match for anything.
 */
const STOP_WORDS = new Set([
  "في", "فى", "من", "علي", "على", "عن", "الي", "الى", "ايه", "إيه", "اي", "أي", "ازاي", "إزاي", "ازاى", "إزاى",
  "كيف", "هل", "ممكن", "عايز", "عاوز", "عايزه", "عاوزة", "عايزين", "محتاج", "محتاجه", "اريد", "أريد", "ابغي", "أبغى",
  "بس", "لو", "مع", "ده", "دي", "دا", "هو", "هي", "انا", "أنا", "انت", "أنت", "احنا", "إحنا", "او", "أو", "و", "يا",
  "ترى", "بقى", "كام", "شي", "شئ", "يعني", "برضه", "كمان", "شويه", "دلوقتي", "اللي", "الل", "عشان", "علشان",
  "فين", "وين", "امتي", "امته", "امتى", "ليه", "ليش", "اصلا", "خالص", "اوي", "جدا", "كده", "كدا",
  // The polite openers people type before the real question: «طب قول», «ممكن تقولي», «عايز أعرف».
  // They carry no topic, and left in they would weigh the question down and hide the words that do.
  "طب", "طيب", "قول", "قولي", "قولى", "قوليلي", "قولولى", "تقولي", "تقول", "بتقول", "بتقولي", "حضرتك",
  "بتاع", "بتاعت", "بتاعي", "بتاعك", "عندي", "عندك", "عندكو", "عندنا", "معايا", "معاك", "لسه", "مش", "قد",
  "فيه", "فيها", "فيهم", "عارف", "اعرف", "أعرف", "هنا", "اكتر", "أكتر", "كويس", "تمام", "بعد", "قبل", "برضو",
  "الاقي", "ألاقي", "لاقي", "القى", "ألقى", "عاوز", "بتعرف", "ينفع", "ينفعني",
  "the", "a", "an", "to", "do", "does", "did", "i", "my", "me", "how", "can", "could", "what", "is", "are", "was",
  "it", "its", "for", "of", "in", "on", "with", "and", "or", "you", "your", "we", "us", "please", "want", "wanted",
  "need", "needed", "there", "this", "that", "am", "be", "should", "would", "get", "got", "from", "where", "when",
  "tell", "say", "explain", "know", "pls", "plz", "hey", "hi",
]);

/**
 * People do not type the app's own words. Each group folds the everyday words onto one token so
 * «البرنامج» and «المنصة» and «التطبيق» are the same thing to the matcher, and the same for the
 * verbs around signing up, paying, publishing and so on.
 */
const SYNONYMS: Record<string, string> = {
  // English: the everyday word on the left, the word the entries use on the right.
  "website": "platform", "site": "platform", "app": "platform", "application": "platform",
  "son": "child", "daughter": "child", "kid": "child", "children": "child",
  "try": "trial", "trying": "trial", "kind": "type", "sort": "type",
  // the product itself
  "برنامج": "منصه", "تطبيق": "منصه", "ابلكيشن": "منصه", "موقع": "منصه", "سيستم": "منصه", "منصه": "منصه",
  // accounts
  "تسجيل": "تسجيل", "اسجل": "تسجيل", "سجل": "تسجيل", "اسجلني": "تسجيل", "تسجيله": "تسجيل",
  "حساب": "حساب", "اكاونت": "حساب", "حسابات": "حساب",
  // people
  "معلم": "معلم", "مدرس": "معلم", "مدرسه": "معلم", "مستر": "معلم", "معلمين": "معلم", "مدرسين": "معلم", "شيخ": "معلم",
  "طالب": "طالب", "تلميذ": "طالب", "طلبه": "طالب", "طلاب": "طالب",
  "ولي": "ولي", "والد": "ولي", "والده": "ولي", "اب": "ولي", "ابو": "ولي", "ام": "ولي", "بابا": "ولي", "ماما": "ولي",
  "ابن": "ابن", "ابني": "ابن", "ابنى": "ابن", "ولدي": "ابن", "بنتي": "ابن", "ابنتي": "ابن", "عيالي": "ابن", "ولادي": "ابن",
  // teaching material
  "مقرر": "مقرر", "كورس": "مقرر", "كورسات": "مقرر", "مقررات": "مقرر",
  "مجموعه": "مجموعه", "مجموعات": "مجموعه", "جروب": "مجموعه", "جروبات": "مجموعه", "فصل": "مجموعه",
  "منهج": "منهج", "سيلابس": "منهج", "كتاب": "منهج", "مذكره": "منهج", "ملزمه": "منهج",
  "ملف": "ملف", "ملفات": "ملف", "pdf": "ملف",
  "درس": "درس", "دروس": "درس", "حلقه": "درس", "حصه": "درس", "حصص": "درس",
  // activities
  "امتحان": "امتحان", "امتحانات": "امتحان", "اختبار": "امتحان", "كويز": "امتحان", "تست": "امتحان", "exam": "exam",
  "واجب": "واجب", "واجبات": "واجب", "هومورك": "واجب", "homework": "homework",
  "نشاط": "نشاط", "انشطه": "نشاط", "تمرين": "نشاط", "تمارين": "نشاط", "تدريب": "نشاط", "activity": "activity",
  "سوال": "سوال", "اسئله": "سوال", "سؤال": "سوال", "اسئلة": "سوال", "questions": "questions",
  "عرض": "عرض", "بريزنتيشن": "عرض", "برزنتيشن": "عرض", "سلايدات": "عرض", "سلايد": "عرض", "presentation": "presentation",
  // money
  "سعر": "سعر", "اسعار": "سعر", "بكام": "سعر", "تكلفه": "سعر", "price": "price", "cost": "price",
  "اشتراك": "اشتراك", "اشترك": "اشتراك", "اشتراكي": "اشتراك", "تجديد": "اشتراك", "اجدد": "اشتراك", "جدد": "اشتراك",
  "باقه": "باقه", "باقات": "باقه", "plan": "plan", "plans": "plan",
  "دفع": "دفع", "ادفع": "دفع", "تحويل": "دفع", "انستاباي": "دفع", "فودافون": "دفع", "فيزا": "دفع", "كارت": "دفع", "pay": "pay",
  "رصيد": "رصيد", "كريدت": "رصيد", "وحدات": "رصيد", "وحده": "رصيد", "credit": "credit",
  "تجربه": "تجربه", "مجاني": "مجاني", "مجانيه": "مجاني", "trial": "trial", "free": "free",
  // actions
  "نشر": "نشر", "انشر": "نشر", "نشرت": "نشر", "publish": "publish",
  "اعتماد": "اعتماد", "اعتمد": "اعتماد", "موافقه": "اعتماد", "اقبل": "اعتماد", "approve": "approve",
  "حذف": "حذف", "امسح": "حذف", "الغاء": "حذف", "delete": "delete",
  "رفع": "رفع", "ارفع": "رفع", "تحميل": "رفع", "حمل": "رفع", "upload": "upload",
  "توليد": "توليد", "اولد": "توليد", "اولدلي": "توليد", "generate": "generate",
  "حضور": "حضور", "غياب": "حضور", "حاضر": "حضور", "غايب": "حضور", "غاب": "حضور", "احضر": "حضور", "attendance": "attendance",
  "تقرير": "تقرير", "تقارير": "تقرير", "احصائيات": "تقرير", "report": "report", "reports": "report",
  "درجه": "درجه", "درجات": "درجه", "درجتي": "درجه", "درجته": "درجه", "score": "score", "grade": "score", "mark": "score",
  "نتيجه": "نتيجه", "نتائج": "نتيجه", "نتيجتي": "نتيجه", "نتيجة": "نتيجه", "result": "result", "results": "result",
  "تعليق": "تعليق", "كومنت": "تعليق", "ملاحظه": "تعليق", "comment": "comment",
  "خطه": "خطه", "جدول": "خطه", "schedule": "schedule",
  "موعد": "موعد", "مواعيد": "موعد", "ميعاد": "موعد",
  "كود": "كود", "رمز": "كود", "دعوه": "كود", "انفايت": "كود", "code": "code", "invite": "code",
  "رابط": "رابط", "لينك": "رابط", "link": "link",
  "دعم": "دعم", "مساعده": "دعم", "فريق": "دعم", "تواصل": "دعم", "شكوى": "دعم", "support": "support", "help": "support",
  "لغه": "لغه", "انجليزي": "لغه", "عربي": "لغه", "language": "language", "english": "language",
  "وضع": "وضع", "ليلي": "وضع", "ثيم": "وضع", "الوان": "وضع", "theme": "theme", "dark": "theme",
  "باسورد": "باسورد", "password": "password", "باصورد": "باسورد", "كلمه": "باسورد",
  "دخول": "دخول", "ادخل": "دخول", "login": "login", "sign": "login", "signin": "login",
  "انضمام": "انضمام", "انضم": "انضمام", "اطلب": "انضمام", "احجز": "انضمام", "حجز": "انضمام", "join": "join", "book": "join",
  "معاينه": "معاينه", "شكل": "شكل", "style": "style",
  "خصوصي": "معلم",
  "اكونت": "حساب", "اكونتات": "حساب", "account": "حساب",
  "ارخص": "سعر", "رخيص": "سعر", "اغلي": "سعر", "cheaper": "سعر",
  "فتره": "مده", "مده": "مده", "period": "مده", "duration": "مده",
  "توزيع": "وزع", "اقسم": "وزع", "قسم": "وزع", "اوزع": "وزع", "وزع": "وزع", "distribute": "وزع",
  "احل": "حل", "يحل": "حل", "محلوله": "حل", "solve": "حل",
  "ابعت": "ارسل", "ارسل": "ارسل", "send": "ارسل",
  "مشكله": "مشكل", "problem": "مشكل", "error": "مشكل", "failed": "فشل", "fail": "فشل",
  "واتس": "واتس", "واتساب": "واتس", "whatsapp": "واتس",
  "قفل": "محظور", "اتقفل": "محظور", "مقفول": "محظور", "مقفل": "محظور", "موقوف": "محظور", "blocked": "محظور",
  "رقم": "رقم", "تليفون": "رقم", "موبايل": "رقم", "phone": "رقم",
  "بيقولي": "يقول", "بيقول": "يقول", "يقولي": "يقول",
  "سر": "مرور", "المرور": "مرور",
  "دخل": "دخول", "سجلت": "تسجيل",
  // "make / create / open / start / register an account": one verb, so the order of the words and
  // the verb the person happens to use do not change the answer.
  "اعمل": "عمل", "انشي": "عمل", "انشئ": "عمل", "انشا": "عمل", "انشاء": "عمل", "انشئي": "عمل",
  "عمل": "عمل", "يعمل": "عمل", "اعملي": "عمل", "انشيء": "عمل",
  "اسجلت": "تسجيل", "سجلني": "تسجيل",
  "افتح": "فتح", "فتح": "فتح", "ابدا": "ابدا", "ابدأ": "ابدا", "ابدي": "ابدا",
  "ابوايا": "ولي", "ابوك": "ولي",
  "راجع": "مراجعه", "مراجعة": "مراجعه", "revision": "مراجعه",
  "دخلت": "دخول", "رفعت": "رفع", "جربت": "تجرب", "عملت": "اعمل", "ضفت": "اضف", "شفت": "شوف",
  // the same person, however the family says it
  "ابويا": "ولي", "ابويه": "ولي", "والدي": "ولي", "امي": "ولي", "والدتي": "ولي",
  "الاهل": "ولي", "الاب": "ولي", "الام": "ولي", "parent": "ولي", "guardian": "ولي",
  "استاذ": "معلم", "استاذه": "معلم", "معلمه": "معلم", "tutor": "معلم", "teacher": "معلم",
  "student": "طالب", "التلميذ": "طالب",
  "ماده": "مقرر", "مواد": "مقرر", "مادتي": "مقرر", "subject": "مقرر", "course": "مقرر",
  // the verbs people ask with
  "اضيف": "اضف", "أضيف": "اضف", "ازود": "اضف", "أزود": "اضف", "add": "اضف",
  "اعدل": "تعديل", "أعدل": "تعديل", "اغير": "تعديل", "أغير": "تعديل", "edit": "تعديل",
  "remove": "حذف",
  "اصحح": "تصحيح", "أصحح": "تصحيح", "صحح": "تصحيح", "صحّح": "تصحيح", "تصحيح": "تصحيح",
  "اطبع": "طباعه", "أطبع": "طباعه", "طباعة": "طباعه", "print": "طباعه",
  "أشترك": "اشتراك", "subscribe": "اشتراك",
  "أدفع": "دفع",
  // the platform's own words
  "خريطه": "خريطه", "خريطة": "خريطه", "map": "خريطه",
  "مدقق": "مدقق", "المدقق": "مدقق", "verifier": "مدقق", "validator": "مدقق",
  "رصيدي": "رصيد", "balance": "رصيد",
};

/** Arabic-Indic and Persian digits, so «٣» and «3» are the same character to the matcher. */
function unifyDigits(value: string) {
  return value
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

/** One form for every spelling of the same word: hamza shapes, ta marbuta, alef maqsura, tatweel. */
export function normalize(value: string) {
  return unifyDigits(value.normalize("NFKC"))
    .replace(TASHKEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ک/g, "ك")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Light stemming only: the article and the little prefixes people glue on («للمعلم», «بالكود»), and
 * the plural and feminine endings they drop when they type. Enough to make «المعلم» and «للمعلم»
 * the same word, not so much that different words collapse into one.
 */
function stem(token: string) {
  let word = token;
  for (const prefix of ["وال", "بال", "كال", "فال", "لل"]) {
    if (word.length > 4 && word.startsWith(prefix)) {
      word = word.slice(prefix === "لل" ? 2 : 3);
      break;
    }
  }
  if (word.length > 4 && word.startsWith("ال")) word = word.slice(2);
  // «حسابي», «درجاتي», «مقرراته»: the owner is already implied by who is asking.
  for (const suffix of ["ها", "هم", "هن", "كم", "كن", "نا"]) {
    if (word.length > 5 && word.endsWith(suffix)) {
      word = word.slice(0, -2);
      break;
    }
  }
  if (word.length > 4 && (word.endsWith("ي") || word.endsWith("ك") || word.endsWith("ه"))) word = word.slice(0, -1);
  if (word.length > 3 && word.endsWith("ه")) word = word.slice(0, -1);
  if (word.length > 4 && (word.endsWith("ات") || word.endsWith("ون") || word.endsWith("ين"))) word = word.slice(0, -2);
  return word;
}

/** The tokens a piece of text is about, after normalising, stemming and folding synonyms. */
export function tokensOf(value: string) {
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const raw of normalize(value).split(" ")) {
    if (!raw || raw.length < 2 || STOP_WORDS.has(raw)) continue;
    const stemmed = stem(raw);
    if (!stemmed || stemmed.length < 2 || STOP_WORDS.has(stemmed)) continue;
    // Stem the synonym too, so «البرنامج» and «المنصة» land on the same token as the entries do.
    const token = SYNONYMS[stemmed] ? stem(SYNONYMS[stemmed] as string) : stemmed;
    if (seen.has(token)) continue;
    seen.add(token);
    tokens.push(token);
  }
  return tokens;
}

/** Words a single entry uses, with how much they count: the title and the stored questions first. */
function entryTokens(row: ZekoEntryRow) {
  const weights = new Map<string, number>();
  const add = (text: unknown, weight: number) => {
    for (const token of tokensOf(String(text ?? ""))) {
      if ((weights.get(token) ?? 0) < weight) weights.set(token, weight);
    }
  };
  add(row.title_ar, 1);
  add(row.title_en, 1);
  for (const question of row.questions_ar) add(question, 1);
  for (const question of row.questions_en) add(question, 1);
  for (const step of row.steps_ar) add(step, STEP_WEIGHT);
  for (const step of row.steps_en) add(step, STEP_WEIGHT);
  return weights;
}

/**
 * How rare a word is across the knowledge base. A word in every entry («الطالب», «المعلم») tells us
 * nothing about which answer is meant, and a word in one entry tells us a lot.
 */
type Index = { size: number; documentFrequency: Map<string, number> };

function buildIndex(rows: { row: ZekoEntryRow; tokens: Map<string, number> }[]): Index {
  const documentFrequency = new Map<string, number>();
  for (const entry of rows) {
    for (const token of entry.tokens.keys()) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }
  return { size: rows.length, documentFrequency };
}

/**
 * How much a word says about which entry is meant: near zero for a word every entry uses, high for
 * a word only one entry uses. A word no entry uses gets no weight here, because it cannot match
 * anything; coverage is what charges for it.
 */
function weightOf(index: Index, token: string) {
  const seen = index.documentFrequency.get(token) ?? 0;
  if (seen === 0) return 0;
  return Math.log((index.size + 1) / (seen + 0.5));
}

/**
 * How much of the question this entry accounts for, in 0..1: the share of the question's weight
 * that the entry actually uses. Matching a rare word counts far more than matching a word every
 * entry uses, and a word the entry only mentions in its steps counts a third as much as one in its
 * title or its stored questions. A question whose words the entry never mentions scores nothing.
 */
function coverage(asked: string[], index: Index, tokens: Map<string, number>) {
  const weights = asked.map((token) => weightOf(index, token));
  const known = weights.filter((weight) => weight > 0);
  if (!known.length) return 0;
  const average = known.reduce((sum, weight) => sum + weight, 0) / known.length;
  const unknownUnit = UNKNOWN_WEIGHT * average;
  let matched = 0;
  let total = 0;
  asked.forEach((token, position) => {
    const weight = weights[position] ?? 0;
    if (weight > 0) {
      total += weight;
      matched += weight * (tokens.get(token) ?? 0);
    } else {
      total += unknownUnit;
    }
  });
  return total > 0 ? matched / total : 0;
}

/** How much of the question the knowledge base recognises at all, before any entry is compared. */
function knownWeight(asked: string[], index: Index) {
  return asked.reduce((sum, token) => sum + weightOf(index, token), 0);
}

/** An exact or near-exact stored phrasing is the strongest signal there is. */
function phrasingBonus(questionText: string, row: ZekoEntryRow) {
  let bonus = 0;
  for (const wording of [row.title_ar, row.title_en, ...row.questions_ar, ...row.questions_en]) {
    const text = normalize(String(wording ?? ""));
    if (!text) continue;
    if (text === questionText) return 0.45;
    if (text.length >= 8 && (questionText.includes(text) || text.includes(questionText))) bonus = Math.max(bonus, 0.3);
  }
  return bonus;
}

/** How much of the entry's own title the question touches: 0 when the topic is somewhere else. */
function titleMatch(asked: string[], index: Index, row: ZekoEntryRow) {
  const title = tokensOf(`${row.title_ar} ${row.title_en}`);
  if (!title.length) return 0;
  let matched = 0;
  let total = 0;
  for (const token of title) {
    const weight = weightOf(index, token);
    total += weight;
    if (asked.includes(token)) matched += weight;
  }
  return total > 0 ? matched / total : 0;
}

/**
 * Someone else's password or data is never Zeko's to discuss, however the question is phrased, so
 * this is checked before matching like the rest of the refusals.
 */
const PRIVATE_DATA =
  /(باسورد|باصورد|password|كلمه السر|كلمه المرور|بيانات|ايميل|ايميلات).*(المستخدمين|مستخدم|حد|ناس|غيري|الاخرين|التانيين|تانيه)/;

function isOutOfScope(questionText: string) {
  if (PRIVATE_DATA.test(questionText)) return true;
  return OUT_OF_SCOPE.some((term) => questionText.includes(normalize(term)));
}

export type RankedEntry = {
  row: ZekoEntryRow;
  score: number;
  /** How many of the question's words appear in this entry's title: the topic signal. */
  titleHits: number;
  /** The part of the score that came from the person's role, which is not a topic. */
  roleBonus: number;
  /** How much of the question one of this entry's own stored questions already covers (0 to 1). */
  phrasingOverlap: number;
};

/** Scores every entry against one question. Exported so the matching can be tested without a server. */
export function rankEntries(
  rows: ZekoEntryRow[],
  question: string,
  screen?: string,
  roles: string[] = [],
  indexRows: ZekoEntryRow[] = rows,
): RankedEntry[] {
  const questionText = normalize(question);
  const asked = tokensOf(question);
  if (!asked.length) return [];
  const prepared = rows.map((row) => ({ row, tokens: entryTokens(row) }));
  // Weights come from the whole knowledge base, so a word does not become "rare" just because the
  // person asking is signed out and most entries are out of their reach.
  const index = buildIndex(
    indexRows === rows ? prepared : indexRows.map((row) => ({ row, tokens: entryTokens(row) })),
  );
  if (knownWeight(asked, index) < MIN_KNOWN_WEIGHT) return [];
  const unknown = asked.filter((token) => weightOf(index, token) === 0).length;
  if (unknown / asked.length >= MAX_UNKNOWN_SHARE) return [];
  return prepared
    .map(({ row, tokens }) => {
      const base = coverage(asked, index, tokens);
      const topic = TITLE_FLOOR + (1 - TITLE_FLOOR) * titleMatch(asked, index, row);
      const screenBonus = screen && row.screens.some((path) => path && path !== "/" && screen.startsWith(path)) ? SCREEN_BONUS : 0;
      const roleBonus = row.audience.some((audience) => roles.includes(audience)) ? ROLE_BONUS : 0;
      const titleHits = tokensOf(`${row.title_ar} ${row.title_en}`).filter((token) => asked.includes(token)).length;
      // How completely the person reproduced one of this entry's own stored questions: «الباقات ايه»
      // is not stored anywhere, but «الباقات كام» is and it is all question, while the student-limit
      // entry only shares one word of «حد الطلاب في الباقة». Measured against the stored question's
      // own length, so a long stored question cannot win on one shared word.
      let phrasingOverlap = 0;
      for (const stored of [...row.questions_ar, ...row.questions_en]) {
        const storedTokens = tokensOf(stored);
        if (!storedTokens.length) continue;
        const shared = storedTokens.filter((token) => asked.includes(token)).length;
        const overlap = shared / storedTokens.length;
        if (overlap > phrasingOverlap) phrasingOverlap = overlap;
      }
      return { row, score: base * topic + phrasingBonus(questionText, row) + screenBonus + roleBonus, titleHits, roleBonus, phrasingOverlap };
    })
    .sort((left, right) => right.score - left.score);
}

/**
 * A question made only of question words («هو ده ايه») has nothing to match on, so the one signal
 * left is a stored phrasing that appears in it word for word. If exactly one entry has one, that is
 * the answer; if two entries do, it is a guess, and Zeko does not guess.
 */
function phrasingOnlyMatch(rows: ZekoEntryRow[], questionText: string) {
  const hits = rows.filter((row) =>
    [row.title_ar, row.title_en, ...row.questions_ar, ...row.questions_en].some((wording) => {
      const text = normalize(String(wording ?? ""));
      return text.length >= 6 && questionText.includes(text);
    }),
  );
  return hits.length === 1 ? hits[0] : null;
}

/**
 * The single decision the panel relies on: answer, or refuse and hand over to a person.
 *
 * Two entries often fit the same question almost equally well, because the words people use are
 * shared («حساب» is in the sign-up entry and in the sign-in entry). Refusing every such question
 * was worse than answering it, so a near-tie is settled by the topic: of the entries that fit, the
 * one whose title the question actually talks about wins. The role bonus is not a topic, so it
 * never decides a tie on its own. If the topic does not settle it either, Zeko still refuses.
 */
export function decide(ranked: RankedEntry[]): ZekoEntryRow | null {
  const best = ranked[0];
  if (!best || best.score < CLEAR_MATCH) return null;
  const runnerUp = ranked[1];
  if (!runnerUp || best.score - runnerUp.score >= TIE_MARGIN) return best.row;

  const close = ranked.filter((entry) => best.score - entry.score < TIE_MARGIN).slice(0, 3);
  const withoutRole = (entry: RankedEntry) => entry.score - entry.roleBonus;
  const byTopic = [...close].sort(
    (left, right) =>
      right.titleHits - left.titleHits ||
      right.phrasingOverlap - left.phrasingOverlap ||
      withoutRole(right) - withoutRole(left),
  );
  const winner = byTopic[0]!;
  const second = byTopic[1];
  if (!second) return winner.row;
  // The question has to touch the winner's topic and not the runner-up's.
  if (winner.titleHits > second.titleHits) return winner.row;
  // Same topic on both («الباقات ايه» fits the pricing entry and the student-limit entry): the
  // entry that already stores this question in its own words wins, and nothing else has to be tuned.
  if (winner.phrasingOverlap > second.phrasingOverlap) return winner.row;
  // Neither the topic nor the stored questions settle it: only a clear lead without the role bonus.
  if (withoutRole(winner) - withoutRole(second) >= TIE_MARGIN && withoutRole(winner) >= CLEAR_MATCH) return winner.row;
  return null;
}

/**
 * Questions Zeko never answers, whatever the knowledge base says: the panel behind the app, the
 * platform's own data, keys and code. Checked before any matching, so no entry can open a door.
 */
const OUT_OF_SCOPE = [
  "admin", "ادمن", "أدمن", "لوحة الاداره", "لوحة الإدارة", "المالك", "مالك المنصه", "مالك المنصة", "owner",
  "supabase", "داتابيز", "قاعدة البيانات", "database", "postgres", "sql", "rls", "جدول البيانات",
  "api", "مفتاح", "توكن", "token", "jwt", "server", "سيرفر", "environment", "env",
  "source code", "كود المصدر", "الكود المصدري", "system prompt", "برومبت", "prompt",
  "platform_owners", "user_roles", "assistant_knowledge",
  "المدير", "مدير المنصه", "صاحب المنصه", "مؤسس", "الموظفين", "بتوع المنصه",
];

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

/**
 * Roles come from the database, never from the request body. Anything unexpected means public only.
 * An administrator or the platform owner is told apart here too: he holds no teacher, student or
 * parent role, so without this he would only ever see the public entries and could not check what
 * the app answers the people he is running it for.
 */
async function callerRoles(): Promise<{ roles: string[]; admin: boolean }> {
  try {
    const header = getRequest()?.headers?.get("authorization") ?? "";
    if (!header.startsWith("Bearer ")) return { roles: [], admin: false };
    const token = header.slice(7).trim();
    if (token.split(".").length !== 3) return { roles: [], admin: false };
    const { data: user, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !user?.user) return { roles: [], admin: false };
    const id = user.user.id;
    const blocked = await kb.from("blocked_accounts").select("user_id").eq("user_id", id).maybeSingle();
    if (blocked.data) return { roles: [], admin: false };
    const [roleRows, ownerRow] = await Promise.all([
      kb.from("user_roles").select("role").eq("user_id", id),
      kb.from("platform_owners").select("user_id").eq("user_id", id).maybeSingle(),
    ]);
    const rows = ((roleRows?.data ?? []) as { role: string }[]);
    const roles = rows
      .map((row) => String(row.role))
      .filter((role) => role === "teacher" || role === "student" || role === "parent");
    // The same two sources the admin screens trust: the owner table, or the admin role.
    const admin = !!ownerRow?.data || rows.some((row) => String(row.role) === "admin");
    return { roles, admin };
  } catch {
    return { roles: [], admin: false };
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
  const bucket = buckets.get(ip);
  if (!bucket || now > bucket.reset) {
    buckets.set(ip, { count: 1, reset: now + 60_000 });
    if (buckets.size > 5000) buckets.clear();
    return true;
  }
  bucket.count += 1;
  return bucket.count <= PER_IP_PER_MINUTE;
}

type AnswerKind =
  | "matcher"
  | "model"
  | "refused"
  | "rate_limited"
  | "router_skipped"
  | "router_slow"
  | "router_junk";

/** The counter gets this long, and no longer. The answer is already decided by then. */
const NOTE_BUDGET_MS = 400;

/** Runs a promise but never waits longer than the budget for it. */
async function withBudget<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(undefined);
      },
    );
  });
}

/**
 * One counter per answer, so the database can say which layer answered in production, and whether
 * the model layer runs at all. It counts answers, never questions: no text, no user, no id, one row
 * per day (public.zeko_answer_stats).
 *
 * This is awaited, not fired and forgotten: a serverless runtime can freeze the request as soon as
 * the response is sent, and an unawaited call never lands. It is capped at NOTE_BUDGET_MS so a slow
 * counter cannot hold the panel. A failure here can never change the answer, which is already
 * decided, so the error is dropped, but the call itself is made: a client without rpc is checked
 * for explicitly instead of being skipped by an optional call.
 */
async function noteAnswer(kind: AnswerKind): Promise<void> {
  const client = supabaseAdmin as unknown as {
    rpc?: (name: string, args: Record<string, unknown>) => Promise<unknown>;
  };
  if (typeof client.rpc !== "function") return;
  await withBudget(
    Promise.resolve().then(() => client.rpc!("zeko_bump", { p_kind: kind })),
    NOTE_BUDGET_MS,
  );
}

export async function answerZeko(question: string, screen?: string): Promise<ZekoResult> {
  const supportWhatsapp = await supportNumber();
  const lang = languageOf(question);
  const ip = (getRequest()?.headers?.get("x-forwarded-for") ?? "").split(",")[0]?.trim() || "unknown";
  if (!allowedFrom(ip)) {
    await noteAnswer("rate_limited");
    return { kind: "refused", reason: "rate_limited", supportWhatsapp, lang };
  }

  const questionText = normalize(question);
  if (!questionText) {
    await noteAnswer("refused");
    return { kind: "refused", reason: "unknown", supportWhatsapp, lang };
  }
  if (isOutOfScope(questionText)) {
    await noteAnswer("refused");
    return { kind: "refused", reason: "out_of_scope", supportWhatsapp, lang };
  }

  const [caller, entries] = await Promise.all([callerRoles(), loadEntries()]);
  const roles = caller.roles;
  const allowed = new Set(["public", ...roles]);
  // Whoever runs the platform sees every entry, so he can check the answer each role is given.
  if (caller.admin) {
    allowed.add("teacher");
    allowed.add("student");
    allowed.add("parent");
  }
  const visible = entries.filter((entry) => entry.audience.some((audience) => allowed.has(audience)));

  if (!tokensOf(question).length) {
    const only = phrasingOnlyMatch(visible, questionText);
    if (!only) {
      await noteAnswer("refused");
      return { kind: "refused", reason: "unknown", supportWhatsapp, lang };
    }
    await noteAnswer("matcher");
    return { kind: "answer", entry: only, supportWhatsapp, lang };
  }

  const entry = decide(rankEntries(visible, question, screen, roles, entries));
  if (entry) {
    await noteAnswer("matcher");
    return { kind: "answer", entry, supportWhatsapp, lang };
  }

  // Layer 2: the matcher is not sure. A small model reads the question and picks one entry from
  // the list the person is allowed to see, and only the slug comes back: the answer shown is still
  // the steps stored in the database. Slow, broken or off-list means the same refusal as before.
  const routerStartedAt = Date.now();
  const routed = await pickEntryWithModel(questionText, visible);
  const picked = routed ? visible.find((entry) => entry.slug === routed.slug) ?? null : null;
  const routerMs = Date.now() - routerStartedAt;
  if (picked) {
    await noteAnswer("model");
    return { kind: "answer", entry: picked, supportWhatsapp, lang };
  }
  // Why the model layer gave nothing, so the counters can tell the three cases apart: no provider
  // was even tried (no key), the budget ran out (a provider hung), or the model replied with
  // something unusable (empty, not JSON, "unknown", or a slug that was not in the list).
  const routerOutcome: AnswerKind = routerMs < 150 ? "router_skipped" : routerMs >= 2000 ? "router_slow" : "router_junk";
  await Promise.all([noteAnswer(routerOutcome), noteAnswer("refused")]);
  return { kind: "refused", reason: "unknown", supportWhatsapp, lang };
}
