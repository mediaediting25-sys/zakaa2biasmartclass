// Pure pacing planner: spreads lessons (+ optional unit reviews) across class sessions.
export type PlanItem = { type: "lesson" | "review"; lessonId?: string; unitId: string; title: string };
export type PlanSession = { index: number; date: string; week: number; items: PlanItem[] };

const DAY = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Session dates between start and end (inclusive), `perPeriod` sessions per week (7d) or month (30d). */
export function sessionDates(start: string, end: string, perPeriod: number, period: "week" | "month") {
  const s = Date.parse(start + "T00:00:00Z");
  const e = Date.parse(end + "T00:00:00Z");
  if (!(e >= s) || !Number.isInteger(perPeriod) || perPeriod < 1 || perPeriod > (period === "week" ? 7 : 30)) return [];
  const len = period === "week" ? 7 : 30;
  const out: string[] = [];
  for (let block = s; block <= e; block += len * DAY) {
    for (let i = 0; i < perPeriod; i++) {
      const t = block + Math.floor((i * len) / perPeriod) * DAY;
      if (t <= e) out.push(iso(t));
    }
  }
  return out;
}

export function buildPlan(input: {
  start: string;
  end: string;
  perPeriod: number;
  period: "week" | "month";
  reviewPerUnit: boolean;
  units: { id: string; title: string }[];
  lessons: { id: string; unit_id: string; title: string }[];
}): PlanSession[] {
  const items: PlanItem[] = [];
  for (const u of input.units) {
    const ls = input.lessons.filter((l) => l.unit_id === u.id);
    if (!ls.length) continue;
    ls.forEach((l) => items.push({ type: "lesson", lessonId: l.id, unitId: u.id, title: l.title }));
    if (input.reviewPerUnit) items.push({ type: "review", unitId: u.id, title: u.title });
  }
  const dates = sessionDates(input.start, input.end, input.perPeriod, input.period);
  const S = dates.length;
  const N = items.length;
  if (!S || !N) return [];
  const s0 = Date.parse(input.start + "T00:00:00Z");
  const sessions: PlanSession[] = dates.map((date, index) => ({
    index,
    date,
    week: Math.floor((Date.parse(date + "T00:00:00Z") - s0) / (7 * DAY)) + 1,
    items: [],
  }));
  items.forEach((it, k) => {
    // Each item owns sessions [floor(k*S/N), floor((k+1)*S/N)); when S<N several share one.
    const from = Math.floor((k * S) / N);
    const to = Math.max(from + 1, Math.floor(((k + 1) * S) / N));
    for (let i = from; i < to; i++) sessions[i]?.items.push(it);
  });
  return sessions;
}

/** Keep only the units chosen for a term, in course order. An empty choice means "no units". */
export function unitsForTerm<U extends { id: string }>(units: U[], unitIds: string[]): U[] {
  const set = new Set(unitIds);
  return units.filter((u) => set.has(u.id));
}

export type TermReportLesson = { lessonId?: string | undefined; title: string; type: "lesson" | "review"; firstDate: string; lastDate: string; sessions: number; minutes: number };
export type TermReportUnit = { unitId: string; title: string; lessonCount: number; firstDate: string; lastDate: string; minutes: number; lessons: TermReportLesson[] };
export type TermReport = { sessionCount: number; sessionMinutes: number; totalMinutes: number; firstDate: string; lastDate: string; units: TermReportUnit[] };

/** Turns a built plan into per-unit / per-lesson dates and minutes (a session shared by N items gives each 1/N of the time). */
export function termReport(sessions: PlanSession[], sessionMinutes: number, units: { id: string; title: string }[]): TermReport {
  const mins = Number.isFinite(sessionMinutes) && sessionMinutes > 0 ? sessionMinutes : 60;
  const rows = new Map<string, TermReportLesson & { unitId: string }>();
  for (const s of sessions) {
    for (const it of s.items) {
      const key = it.type === "review" ? `r:${it.unitId}` : `l:${it.lessonId}`;
      const share = mins / s.items.length;
      const cur = rows.get(key);
      if (cur) {
        cur.lastDate = s.date;
        cur.sessions += 1;
        cur.minutes += share;
      } else rows.set(key, { unitId: it.unitId, lessonId: it.lessonId, title: it.type === "review" ? it.title : it.title, type: it.type, firstDate: s.date, lastDate: s.date, sessions: 1, minutes: share });
    }
  }
  const out: TermReportUnit[] = [];
  for (const u of units) {
    const ls = [...rows.values()].filter((r) => r.unitId === u.id).map(({ unitId: _u, ...r }) => ({ ...r, minutes: Math.round(r.minutes) }));
    if (!ls.length) continue;
    out.push({
      unitId: u.id,
      title: u.title,
      lessonCount: ls.filter((l) => l.type === "lesson").length,
      firstDate: ls.reduce((a, l) => (l.firstDate < a ? l.firstDate : a), ls[0]!.firstDate),
      lastDate: ls.reduce((a, l) => (l.lastDate > a ? l.lastDate : a), ls[0]!.lastDate),
      minutes: ls.reduce((a, l) => a + l.minutes, 0),
      lessons: ls,
    });
  }
  return {
    sessionCount: sessions.length,
    sessionMinutes: mins,
    totalMinutes: sessions.length * mins,
    firstDate: sessions[0]?.date ?? "",
    lastDate: sessions[sessions.length - 1]?.date ?? "",
    units: out,
  };
}
