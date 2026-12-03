// Helpers for teacher groups (days, hours, seats). Days are numbered Sunday = 0 .. Saturday = 6.
export type GroupMode = "online" | "in_person" | "center";
export type TeacherGroup = {
  id: string;
  mode: GroupMode;
  center_id: string | null;
  label: string | null;
  weekdays: number[];
  start_hour: number;
  end_hour: number;
  seats_total: number;
  seats_free: number;
};

const DAYS_AR = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Week order used in Egypt: Saturday first. */
export const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];

export function dayName(d: number, ar: boolean) {
  return (ar ? DAYS_AR : DAYS_EN)[d] ?? "";
}

export function daysText(days: number[], ar: boolean) {
  return WEEK_ORDER.filter((d) => days.includes(d)).map((d) => dayName(d, ar)).join(ar ? " و" : ", ");
}

/** 0..24 to "6 PM" / "6 م". 0 and 24 are midnight (12 AM / 12 ص). */
export function hourText(h: number, ar: boolean) {
  const pm = h >= 12 && h < 24;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${pm ? (ar ? "م" : "PM") : ar ? "ص" : "AM"}`;
}

export function hoursText(start: number, end: number, ar: boolean) {
  return ar ? `من ${hourText(start, ar)} إلى ${hourText(end, ar)}` : `${hourText(start, ar)} to ${hourText(end, ar)}`;
}

export type SeatState = "full" | "free";
export function seatState(g: Pick<TeacherGroup, "seats_free">): SeatState {
  return g.seats_free > 0 ? "free" : "full";
}

export function groupSummary(groups: Pick<TeacherGroup, "seats_free">[]) {
  return { count: groups.length, freeSeats: groups.reduce((n, g) => n + Math.max(0, g.seats_free), 0), withFree: groups.filter((g) => g.seats_free > 0).length };
}

/** Validates a group form; returns an Arabic error message key or null. */
export function groupError(f: { weekdays: number[]; start: number; end: number; total: number; free: number; mode: GroupMode; centerId: string }): string | null {
  if (f.weekdays.length === 0) return "اختر يومًا واحدًا على الأقل";
  if (!Number.isInteger(f.start) || !Number.isInteger(f.end) || f.start < 0 || f.start > 23 || f.end < 1 || f.end > 24 || f.end <= f.start) return "وقت النهاية لازم يكون بعد البداية";
  if (!Number.isInteger(f.total) || f.total < 0 || f.total > 500) return "عدد الأماكن الكلي من 0 إلى 500";
  if (!Number.isInteger(f.free) || f.free < 0 || f.free > f.total) return "الأماكن الفاضية لازم تكون بين 0 والعدد الكلي";
  if (f.mode === "center" && !f.centerId) return "اختر السنتر";
  return null;
}
