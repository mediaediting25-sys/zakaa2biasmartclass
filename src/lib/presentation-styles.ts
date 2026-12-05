export const PRESENTATION_STYLES = ["living_book", "slides", "cards"] as const;

export type PresentationStyle = (typeof PRESENTATION_STYLES)[number];

export type PresentationStyleInfo = {
  id: PresentationStyle;
  ar: string;
  en: string;
  hintAr: string;
  hintEn: string;
};

/** The three looks a teacher can pick for a generated presentation. The stored slides never change. */
export const PRESENTATION_STYLE_LIST: PresentationStyleInfo[] = [
  { id: "living_book", ar: "الكتاب الحي", en: "Living book", hintAr: "رسمة وشرح جنب بعض، زي الكتاب", hintEn: "Illustration beside the explanation" },
  { id: "slides", ar: "شرائح نظيفة", en: "Clean slides", hintAr: "عنوان كبير ونقاط واضحة", hintEn: "Big title and clear points" },
  { id: "cards", ar: "بطاقات ملونة", en: "Colour cards", hintAr: "كل نقطة في كارت، مناسب للصفوف الصغيرة", hintEn: "One card per point, good for younger grades" },
];

export function isPresentationStyle(value: unknown): value is PresentationStyle {
  return typeof value === "string" && (PRESENTATION_STYLES as readonly string[]).includes(value);
}

const FALLBACK_STYLE: PresentationStyleInfo = PRESENTATION_STYLE_LIST[0]!;

export function presentationStyleInfo(value: unknown): PresentationStyleInfo {
  return PRESENTATION_STYLE_LIST.find((style) => style.id === value) ?? FALLBACK_STYLE;
}
