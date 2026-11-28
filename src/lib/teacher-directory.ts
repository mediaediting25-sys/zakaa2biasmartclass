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
export type DirectoryCenter = { id: string; teacher_id: string; name: string; address: string; governorate: string };
export type DirectoryTeacher = { teacher_id: string; teaches_online: boolean; teaches_in_person: boolean; teaches_at_center: boolean };

export function governorateLabel(key: string, locale: string) {
  const g = GOVERNORATES.find((x) => x.key === key);
  return g ? (locale === "ar" ? g.ar : g.en) : key;
}

export function teacherHasMode(t: DirectoryTeacher, mode: TeacherMode) {
  return mode === "online" ? t.teaches_online : mode === "in_person" ? t.teaches_in_person : t.teaches_at_center;
}

/** Keeps teachers matching the chosen mode and governorate. A governorate means "has a center there". */
export function filterTeachers<T extends DirectoryTeacher>(teachers: T[], centers: DirectoryCenter[], mode: TeacherMode | null, governorate: string | null): T[] {
  return teachers.filter((t) => {
    if (mode && !teacherHasMode(t, mode)) return false;
    if (governorate && !centers.some((c) => c.teacher_id === t.teacher_id && c.governorate === governorate)) return false;
    return true;
  });
}
