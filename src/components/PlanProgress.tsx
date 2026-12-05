import { useQuery } from "@tanstack/react-query";
import { CalendarDays, Check } from "lucide-react";
import { Fragment, useState } from "react";

import { Button } from "@/components/ui/button";
import { untyped } from "@/lib/center-catalog";
import { useI18n } from "@/lib/i18n";
import { termReport, unitsForTerm, type PlanSession } from "@/lib/pacing";

/** Weekday name for a yyyy-mm-dd date (UTC, same as the plan dates). */
export function weekdayName(d: string, ar: boolean) {
  return new Date(d + "T00:00:00Z").toLocaleDateString(ar ? "ar-EG" : "en-GB", { timeZone: "UTC", weekday: "long" });
}

/** Item key used by plan_lesson_status: a lesson, or the review of a unit. */
export const planItemKey = (l: { type: "lesson" | "review"; lessonId?: string | undefined }, unitId: string) => (l.type === "review" ? `r:${unitId}` : `l:${l.lessonId ?? ""}`);

type PlanView = {
  terms: { term: number; start_date: string; end_date: string; session_minutes: number; schedule: unknown; unit_ids: string[] }[];
  units: { id: string; title: string }[];
  done: { term: number; item_key: string }[];
};

/** Read-only curriculum plan with done marks, for students and parents. */
export function PlanProgress({ courseId, studentId }: { courseId: string; studentId?: string }) {
  const { tr, locale } = useI18n();
  const ar = locale === "ar";
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ["plan-view", courseId],
    enabled: open,
    queryFn: async (): Promise<PlanView> => {
      const { data, error } = await untyped.rpc("get_plan_view", { _course_id: courseId });
      if (error) throw new Error(error.message);
      return data as PlanView;
    },
  });
  const fmt = (d: string) => `${weekdayName(d, ar)} ${new Date(d + "T00:00:00Z").toLocaleDateString(locale, { timeZone: "UTC" })}`;
  const data = q.data;
  const current = data ? (data.terms.find((t) => t.term === (term ?? data.terms[0]?.term)) ?? null) : null;
  const doneSet = new Set((data?.done ?? []).filter((x) => current && x.term === current.term).map((x) => x.item_key));
  const report = current ? termReport((current.schedule ?? []) as PlanSession[], current.session_minutes, unitsForTerm(data!.units, current.unit_ids)) : null;
  const total = report ? report.units.reduce((n, u) => n + u.lessons.length, 0) : 0;
  const finished = report ? report.units.reduce((n, u) => n + u.lessons.filter((l) => doneSet.has(planItemKey(l, u.unitId))).length, 0) : 0;
  return (
    <div className="mt-3 border-t border-border pt-3">
      <AttendanceView courseId={courseId} studentId={studentId} />
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(!open)}><CalendarDays className="me-2 size-4" />{open ? tr("إخفاء خطة المنهج") : tr("خطة المنهج")}</Button>
      {open && (
        <div className="mt-3">
          {q.isPending ? <p role="status" className="text-sm text-muted-foreground">{tr("جارٍ التحميل…")}</p> : q.isError ? <p role="alert" className="text-sm text-destructive">{tr("تعذر تحميل خطة المنهج")}</p> : !data || data.terms.length === 0 || !report ? (
            <p className="text-sm text-muted-foreground">{tr("لا توجد خطة منهج لهذا المقرر بعد.")}</p>
          ) : (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {data.terms.map((t) => (
                  <button key={t.term} type="button" className={`rounded-md px-3 py-1 text-sm font-semibold ${t.term === current?.term ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`} onClick={() => setTerm(t.term)}>
                    {t.term === 1 ? tr("الترم الأول") : tr("الترم الثاني")}
                  </button>
                ))}
                <span className="text-sm text-muted-foreground">{tr("تم {0} من {1}", finished, total)}</span>
              </div>
              <div className="max-h-96 overflow-auto rounded-xl border border-border">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-border text-muted-foreground"><th className="p-2 text-start">{tr("الوحدة / الدرس")}</th><th className="p-2 text-start">{tr("الموعد")}</th><th className="p-2 text-start">{tr("الحالة")}</th></tr></thead>
                  <tbody>
                    {report.units.map((u) => (
                      <Fragment key={u.unitId}>
                        <tr className="border-b border-border bg-muted/40 font-semibold"><td className="p-2" colSpan={3}>{u.title}</td></tr>
                        {u.lessons.map((l, i) => {
                          const done = doneSet.has(planItemKey(l, u.unitId));
                          return (
                            <tr key={i} className="border-b border-border/50 last:border-0">
                              <td className="p-2 ps-6">{l.type === "review" ? tr("مراجعة الوحدة") : l.title}</td>
                              <td className="p-2 whitespace-nowrap">{fmt(l.firstDate)}</td>
                              <td className="p-2 whitespace-nowrap">{done ? <span className="inline-flex items-center gap-1 text-green-600"><Check className="size-4" />{tr("تم")}</span> : <span className="text-muted-foreground">{tr("لم يتم بعد")}</span>}</td>
                            </tr>
                          );
                        })}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const ATT_TEXT: Record<string, [string, string]> = { present: ["حاضر", "Present"], absent: ["غائب", "Absent"], late: ["متأخر", "Late"], excused: ["بعذر", "Excused"] };

/** Read-only attendance for a student (own rows) or a parent (the linked child). */
function AttendanceView({ courseId, studentId }: { courseId: string; studentId?: string | undefined }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["attendance-view", courseId, studentId ?? "me"],
    enabled: open,
    queryFn: async () => {
      let req = untyped.from("course_attendance").select("session_date, status").eq("course_id", courseId).order("session_date", { ascending: false });
      if (studentId) req = req.eq("student_id", studentId);
      const { data, error } = await req;
      if (error) throw new Error(error.message);
      return (data ?? []) as { session_date: string; status: string }[];
    },
  });
  const rows = q.data ?? [];
  const n = (st: string) => rows.filter((r) => r.status === st).length;
  return (
    <div className="mb-2">
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(!open)}>{open ? (ar ? "إخفاء الحضور والغياب" : "Hide attendance") : (ar ? "الحضور والغياب" : "Attendance")}</Button>
      {open && (
        <div className="mt-3">
          {q.isPending ? <p role="status" className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
            : q.isError ? <p role="alert" className="text-sm text-destructive">{ar ? "تعذر تحميل الحضور" : "Could not load attendance"}</p>
            : !rows.length ? <p className="text-sm text-muted-foreground">{ar ? "لا يوجد سجل حضور بعد." : "No attendance recorded yet."}</p> : (
            <>
              <p className="mb-2 text-sm text-muted-foreground">{ar ? `حاضر ${n("present")} · غائب ${n("absent")} · متأخر ${n("late")} · بعذر ${n("excused")}` : `Present ${n("present")} · Absent ${n("absent")} · Late ${n("late")} · Excused ${n("excused")}`}</p>
              <ul className="max-h-72 divide-y divide-border overflow-auto rounded-xl border border-border text-sm">
                {rows.map((r) => (
                  <li key={r.session_date} className="flex items-center justify-between gap-2 p-2">
                    <span>{weekdayName(r.session_date, ar)} {new Date(r.session_date + "T00:00:00Z").toLocaleDateString(locale, { timeZone: "UTC" })}</span>
                    <span className={r.status === "absent" ? "font-semibold text-destructive" : r.status === "late" ? "font-semibold text-amber-600" : "font-semibold text-green-600"}>{(ATT_TEXT[r.status] ?? [r.status, r.status])[ar ? 0 : 1]}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
