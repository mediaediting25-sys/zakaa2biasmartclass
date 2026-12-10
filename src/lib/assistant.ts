/**
 * Zeko (زيكو), the in-app assistant. This file holds the shape of one knowledge entry and the
 * wording the admin screen and (later) the widget speak. Nothing here is secret: the answers
 * themselves live in the database and are read only by the server.
 *
 * Voice: Egyptian colloquial Arabic by default, plain English when the interface is English.
 */
import type { Locale } from "./i18n-context";

export const zekoAudiences = ["public", "teacher", "student", "parent"] as const;
export type ZekoAudience = typeof zekoAudiences[number];

/** One row of public.assistant_knowledge. */
export type ZekoEntry = {
  id: string;
  slug: string;
  audience: string[];
  title_ar: string;
  title_en: string;
  questions_ar: string[];
  questions_en: string[];
  steps_ar: string[];
  steps_en: string[];
  screens: string[];
  links: string[];
  enabled: boolean;
  sort_order: number;
  updated_at: string;
};

export type ZekoAuditRow = {
  id: number;
  slug: string;
  action: "insert" | "update" | "delete";
  actor_id: string | null;
  created_at: string;
};

const ar = {
  sectionTitle: "مساعد زيكو",
  sectionIntro: "الأسئلة اللي زيكو يعرف يرد عليها، والرقم اللي بيوجّه الناس عليه لما ميعرفش. اللي موقوف مش بيظهر له.",
  settingsTab: "مساعد زيكو",
  siteTextsTab: "نصوص الموقع",
  numberLabel: "رقم واتساب الدعم",
  numberHint: "الزرار اللي بيقول «كلم حد من الفريق» بيفتح الرقم ده. اكتبه بالكود الدولي، مثال +201000779704.",
  saveNumber: "حفظ الرقم",
  numberSaved: "الرقم اتحفظ",
  numberInvalid: "الرقم مش مظبوط؛ اكتبه بالكود الدولي من غير مسافات، مثال +201000779704",
  avatarLabel: "صورة زيكو",
  avatarHint: "الصورة دي بتظهر في هيدر الشات وفي الردود جوه الشات، ونفس الصورة في المكانين. اختار صورة مربعة؛ بنصغّرها أوتوماتيك لـ٢٥٦ بكسل.",
  avatarSave: "حفظ الصورة",
  avatarSaved: "الصورة اتحفظت",
  avatarRemove: "شيل الصورة",
  avatarRemoved: "الصورة اتشالت",
  avatarInvalid: "اختار صورة (JPG أو PNG أو WebP) أقل من ٥ ميجابايت.",
  avatarMissing: "مفيش صورة دلوقتي، بيظهر حرف «ز» بدالها.",
  entriesTitle: "الأسئلة والخطوات",
  addEntry: "أضف سؤال",
  newEntry: "سؤال جديد",
  editEntry: "تعديل السؤال",
  entryIntro: "كل سؤال بخطواته. خلي السؤال موقوف لحد ما تراجع الخطوات على الشاشة، وبعدين شغّله.",
  noEntries: "مفيش أسئلة لسه. ابدأ بأول واحد.",
  live: "شغال",
  off: "موقوف",
  turnOn: "تشغيل",
  turnOff: "إيقاف",
  confirmTurnOff: "إيقاف السؤال ده؟ زيكو مش هيرد عليه لحد ما تشغله تاني.",
  confirmDelete: "حذف السؤال نهائي؟ مش هينفع ترجعه، والتعديل بس هو اللي بيتسجل في السجل.",
  audienceLabel: "مين يشوف الرد",
  audienceHint: "الزائر يشوفه أي حد، والباقي للدور ده بس.",
  titleAr: "السؤال بالعربية",
  titleEn: "السؤال بالإنجليزي",
  questionsAr: "الصيغ اللي الناس بتكتبها بالعربية (سطر لكل صيغة)",
  questionsEn: "Same questions in English (one per line)",
  stepsAr: "الخطوات بالعربية (سطر لكل خطوة)",
  stepsEn: "The same steps in English (one per line)",
  screens: "الشاشات اللي الرد بيخصها (اختياري، سطر لكل مسار، مثال /teacher)",
  links: "لينكات جوه البرنامج (اختياري)",
  sortOrder: "الترتيب",
  enabledField: "ظاهر لزيكو",
  save: "حفظ",
  saved: "اتحفظ",
  saveFailed: "تعذر الحفظ؛ راجع الصلاحية والبيانات",
  loadFailed: "تعذر تحميل أسئلة زيكو",
  needArabic: "لازم صيغة سؤال واحدة على الأقل بالعربية، وخطوة واحدة على الأقل.",
  needTitle: "اكتب السؤال بالعربية (٣ حروف على الأقل).",
  englishMissing: "من غير نسخة إنجليزية زيكو هيرد بالعربي حتى لو الواجهة إنجليزي.",
  auditTitle: "سجل التعديلات",
  auditIntro: "آخر ٢٠ تغيير. مين غيّر، إيه العملية، وامتى.",
  auditEmpty: "مفيش تعديلات لسه.",
  auditUnknownActor: "تعديل يدوي من محرر SQL",
  actionInsert: "إضافة",
  actionUpdate: "تعديل",
  actionDelete: "حذف",
  audiencePublic: "الزائر",
  audienceTeacher: "معلم",
  audienceStudent: "طالب",
  audienceParent: "ولي أمر",
} as const;

const en: Record<keyof typeof ar, string> = {
  sectionTitle: "Zeko assistant",
  sectionIntro: "The questions Zeko can answer, and the number it sends people to when it cannot. Anything switched off is invisible to Zeko.",
  settingsTab: "Zeko assistant",
  siteTextsTab: "Site texts",
  numberLabel: "Support WhatsApp number",
  numberHint: "The \"talk to the team\" button opens this number. Use the international format, for example +201000779704.",
  saveNumber: "Save number",
  numberSaved: "Number saved",
  numberInvalid: "That number does not look right. Use the international format with no spaces, for example +201000779704",
  avatarLabel: "Zeko picture",
  avatarHint: "This picture shows in the chat header and in the replies inside the chat, the same picture in both places. Pick a square image; it is resized to 256 pixels automatically.",
  avatarSave: "Save picture",
  avatarSaved: "Picture saved",
  avatarRemove: "Remove picture",
  avatarRemoved: "Picture removed",
  avatarInvalid: "Pick an image (JPG, PNG or WebP) under 5 MB.",
  avatarMissing: "No picture yet, so the letter «ز» shows instead.",
  entriesTitle: "Questions and steps",
  addEntry: "Add a question",
  newEntry: "New question",
  editEntry: "Edit question",
  entryIntro: "One question with its steps. Keep it off until you have checked the steps against the screen, then switch it on.",
  noEntries: "No questions yet. Start with the first one.",
  live: "Live",
  off: "Off",
  turnOn: "Turn on",
  turnOff: "Turn off",
  confirmTurnOff: "Switch this question off? Zeko will stop answering it until you turn it back on.",
  confirmDelete: "Delete this question for good? It cannot be restored; only the edit history keeps a record.",
  audienceLabel: "Who gets this answer",
  audienceHint: "Visitor means anyone. The others mean that role only.",
  titleAr: "The question in Arabic",
  titleEn: "The question in English",
  questionsAr: "The wordings people type, in Arabic (one per line)",
  questionsEn: "The same wordings in English (one per line)",
  stepsAr: "The steps in Arabic (one per line)",
  stepsEn: "The same steps in English (one per line)",
  screens: "Screens this answer belongs to (optional, one path per line, for example /teacher)",
  links: "Links inside the app (optional)",
  sortOrder: "Order",
  enabledField: "Visible to Zeko",
  save: "Save",
  saved: "Saved",
  saveFailed: "Could not save. Check your permission and the fields.",
  loadFailed: "Could not load Zeko's questions",
  needArabic: "At least one Arabic wording and one Arabic step are required.",
  needTitle: "Write the question in Arabic (3 characters at least).",
  englishMissing: "Without an English copy Zeko answers in Arabic even when the interface is English.",
  auditTitle: "Edit history",
  auditIntro: "The last 20 changes: who, what, and when.",
  auditEmpty: "No changes yet.",
  auditUnknownActor: "Manual edit from the SQL editor",
  actionInsert: "Added",
  actionUpdate: "Edited",
  actionDelete: "Deleted",
  audiencePublic: "Visitor",
  audienceTeacher: "Teacher",
  audienceStudent: "Student",
  audienceParent: "Parent",
};

export const zekoUi: Record<Locale, Record<keyof typeof ar, string>> = { ar, en };

export function zekoAudienceLabel(locale: Locale, audience: string) {
  const t = zekoUi[locale];
  if (audience === "teacher") return t.audienceTeacher;
  if (audience === "student") return t.audienceStudent;
  if (audience === "parent") return t.audienceParent;
  return t.audiencePublic;
}

/** The support number the widget will hand people to, until Stage 2 reads it from settings. */
export const ZEKO_NUMBER_PATTERN = /^\+?[0-9]{8,15}$/;
