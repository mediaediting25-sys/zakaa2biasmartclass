export const GOVERNORATES: { key: string; ar: string; en: string }[] = [
  { key: "cairo", ar: "القاهرة", en: "Cairo" },
  { key: "giza", ar: "الجيزة", en: "Giza" },
  { key: "alexandria", ar: "الإسكندرية", en: "Alexandria" },
  { key: "qalyubia", ar: "القليوبية", en: "Qalyubia" },
  { key: "port_said", ar: "بورسعيد", en: "Port Said" },
  { key: "suez", ar: "السويس", en: "Suez" },
  { key: "damietta", ar: "دمياط", en: "Damietta" },
  { key: "dakahlia", ar: "الدقهلية", en: "Dakahlia" },
  { key: "sharqia", ar: "الشرقية", en: "Sharqia" },
  { key: "monufia", ar: "المنوفية", en: "Monufia" },
  { key: "gharbia", ar: "الغربية", en: "Gharbia" },
  { key: "kafr_el_sheikh", ar: "كفر الشيخ", en: "Kafr El Sheikh" },
  { key: "beheira", ar: "البحيرة", en: "Beheira" },
  { key: "ismailia", ar: "الإسماعيلية", en: "Ismailia" },
  { key: "fayoum", ar: "الفيوم", en: "Fayoum" },
  { key: "beni_suef", ar: "بني سويف", en: "Beni Suef" },
  { key: "minya", ar: "المنيا", en: "Minya" },
  { key: "asyut", ar: "أسيوط", en: "Asyut" },
  { key: "sohag", ar: "سوهاج", en: "Sohag" },
  { key: "qena", ar: "قنا", en: "Qena" },
  { key: "luxor", ar: "الأقصر", en: "Luxor" },
  { key: "aswan", ar: "أسوان", en: "Aswan" },
  { key: "red_sea", ar: "البحر الأحمر", en: "Red Sea" },
  { key: "new_valley", ar: "الوادي الجديد", en: "New Valley" },
  { key: "matrouh", ar: "مطروح", en: "Matrouh" },
  { key: "north_sinai", ar: "شمال سيناء", en: "North Sinai" },
  { key: "south_sinai", ar: "جنوب سيناء", en: "South Sinai" },
];

export type TeacherMode = "online" | "in_person" | "center";
export type DirectoryCenter = { id: string; teacher_id: string; name: string; address: string; governorate: string; area?: string | null };
export type DirectoryTeacher = { teacher_id: string; teaches_online: boolean; teaches_in_person: boolean; teaches_at_center: boolean };

export function governorateLabel(key: string, locale: string) {
  const g = GOVERNORATES.find((x) => x.key === key);
  return g ? (locale === "ar" ? g.ar : g.en) : key;
}

export function teacherHasMode(t: DirectoryTeacher, mode: TeacherMode) {
  return mode === "online" ? t.teaches_online : mode === "in_person" ? t.teaches_in_person : t.teaches_at_center;
}

/** Lowercases and folds common Arabic spelling variants so "حدائق أكتوبر" and "حدائق اكتوبر" count as one area. */
export function normalizeText(value: string | null | undefined) {
  return (value ?? "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function centerMatchesArea(c: DirectoryCenter, area: string | null) {
  return !area || normalizeText(c.area) === normalizeText(area);
}

/** Distinct area names (as first typed) used by centers, optionally inside one governorate. */
export function listAreas(centers: DirectoryCenter[], governorate: string | null): string[] {
  const seen = new Map<string, string>();
  for (const c of centers) {
    if (governorate && c.governorate !== governorate) continue;
    const key = normalizeText(c.area);
    if (key && !seen.has(key)) seen.set(key, (c.area ?? "").replace(/\s+/g, " ").trim());
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "ar"));
}

export function centerKeyOf(c: Pick<DirectoryCenter, "name" | "governorate" | "area">) {
  return `${normalizeText(c.name)}|${c.governorate}|${normalizeText(c.area)}`;
}

export type CenterGroup = { key: string; name: string; address: string; governorate: string; area: string; teacherIds: string[] };

/** One row per real-world center: the same name + governorate + area typed by several teachers is merged. */
export function groupCenters(centers: DirectoryCenter[], governorate: string | null, area: string | null): CenterGroup[] {
  const groups = new Map<string, CenterGroup>();
  for (const c of centers) {
    if (governorate && c.governorate !== governorate) continue;
    if (!centerMatchesArea(c, area)) continue;
    const key = centerKeyOf(c);
    const g = groups.get(key);
    if (g) {
      if (!g.teacherIds.includes(c.teacher_id)) g.teacherIds.push(c.teacher_id);
    } else {
      groups.set(key, { key, name: c.name.trim(), address: c.address, governorate: c.governorate, area: (c.area ?? "").trim(), teacherIds: [c.teacher_id] });
    }
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "ar"));
}

/**
 * Keeps teachers matching the chosen mode, governorate, area and center.
 * Governorate, area and center all mean "has a center there"; when several are set, ONE center of the teacher must satisfy all of them.
 */
export function filterTeachers<T extends DirectoryTeacher>(
  teachers: T[],
  centers: DirectoryCenter[],
  mode: TeacherMode | null,
  governorate: string | null,
  area: string | null = null,
  centerKey: string | null = null,
): T[] {
  return teachers.filter((t) => {
    if (mode && !teacherHasMode(t, mode)) return false;
    if (governorate || area || centerKey) {
      const ok = centers.some((c) => {
        if (c.teacher_id !== t.teacher_id) return false;
        if (governorate && c.governorate !== governorate) return false;
        if (!centerMatchesArea(c, area)) return false;
        if (centerKey && centerKeyOf(c) !== centerKey) return false;
        return true;
      });
      if (!ok) return false;
    }
    return true;
  });
}

/**
 * Card wording for a teacher's student count.
 * A teacher with no students yet reads as "new" instead of "0 students": it is still true, and it is a better
 * first impression on a public directory. Arabic uses the usual counted-noun forms (طالب واحد، طالبان، ٣ طلاب، ١١ طالبًا).
 */
export function studentCountText(n: number | null | undefined, ar: boolean): string {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  if (count === 0) return ar ? "معلم جديد" : "New teacher";
  if (!ar) return count === 1 ? "1 student" : `${count} students`;
  if (count === 1) return "طالب واحد";
  if (count === 2) return "طالبان";
  const last = count % 100;
  if (last >= 3 && last <= 10) return `${count} طلاب`;
  if (last >= 11) return `${count} طالبًا`;
  return `${count} طالب`;
}
