import { useQuery } from "@tanstack/react-query";
import { BarChart3 } from "lucide-react";

import { untyped } from "@/lib/center-catalog";
import { formatDay } from "@/lib/date-format";
import { useI18n } from "@/lib/i18n";

type Totals = {
  teachers: number;
  students: number;
  parents: number;
  courses: number;
  published_courses: number;
  activities: number;
  attempts: number;
  average_percentage: number | null;
  active_subscriptions: number;
};
type NumberRow = { label: string; courses: number; students: number; attempts: number; percentage: number | null };
type TeacherRow = {
  id: string;
  name: string;
  email: string;
  courses: number;
  students: number;
  activities: number;
  attempts: number;
  percentage: number | null;
  ends_at: string | null;
};
type ReportsPayload = { totals: Totals; by_grade: NumberRow[]; by_subject: NumberRow[]; teachers: TeacherRow[] };

export function AdminReports({ userId }: { userId: string }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const date = (v: string | null) => formatDay(v, ar);
  const reports = useQuery({
    queryKey: ["admin-reports", userId],
    queryFn: async (): Promise<ReportsPayload> => {
      const { data, error } = await untyped.rpc("admin_reports", {});
      if (error) throw error;
      return data as ReportsPayload;
    },
  });
  const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
  const rows = (list: NumberRow[]) => (
    <ul className="space-y-2">
      {list.map((r) => (
        <li key={r.label} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-border p-3 text-sm">
          <span className="min-w-0 flex-1 basis-32 break-words font-semibold">{r.label}</span>
          <span>{ar ? "مقررات" : "Courses"}: <b>{r.courses}</b></span>
          <span>{ar ? "طلاب" : "Students"}: <b>{r.students}</b></span>
          <span>{ar ? "محاولات" : "Attempts"}: <b>{r.attempts}</b></span>
          <span>{ar ? "متوسط" : "Average"}: <b>{pct(r.percentage)}</b></span>
        </li>
      ))}
    </ul>
  );

  return (
    <section aria-label={ar ? "تقارير المنصة" : "Platform reports"} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold"><BarChart3 className="size-5 text-primary" />{ar ? "تقارير المنصة" : "Platform reports"}</h2>
        <span className="text-xs text-muted-foreground">{ar ? "أرقام فقط · التصدير لاحقًا" : "Numbers only · Export later"}</span>
      </div>
      {reports.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
      ) : reports.isError || !reports.data ? (
        <p role="alert" className="text-sm text-destructive">{ar ? "تعذر تحميل التقارير" : "Could not load the reports"}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              [reports.data.totals.teachers, ar ? "معلمون" : "Teachers"],
              [reports.data.totals.students, ar ? "طلاب" : "Students"],
              [reports.data.totals.parents, ar ? "أولياء أمور" : "Parents"],
              [reports.data.totals.active_subscriptions, ar ? "اشتراكات سارية" : "Active subscriptions"],
              [reports.data.totals.courses, ar ? `مقررات (${reports.data.totals.published_courses} منشور)` : `Courses (${reports.data.totals.published_courses} published)`],
              [reports.data.totals.activities, ar ? "أنشطة منشورة" : "Published activities"],
              [reports.data.totals.attempts, ar ? "محاولات مسلّمة" : "Submitted attempts"],
              [pct(reports.data.totals.average_percentage), ar ? "متوسط النتائج" : "Average results"],
            ].map(([n, label], i) => (
              <div key={i} className="min-w-0 rounded-xl border border-border p-3">
                <b className="block font-display text-2xl text-primary">{n}</b>
                <span className="text-sm text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>

          <h3 className="mt-2 font-semibold">{ar ? "حسب الصف الدراسي" : "By grade"}</h3>
          {!reports.data.by_grade.length ? <p className="text-sm text-muted-foreground">{ar ? "لا توجد بيانات بعد." : "No data yet."}</p> : rows(reports.data.by_grade)}

          <h3 className="mt-4 font-semibold">{ar ? "حسب المادة" : "By subject"}</h3>
          {!reports.data.by_subject.length ? <p className="text-sm text-muted-foreground">{ar ? "لا توجد بيانات بعد." : "No data yet."}</p> : rows(reports.data.by_subject)}

          <h3 className="mt-4 font-semibold">{ar ? "المعلمون" : "Teachers"}</h3>
          {!reports.data.teachers.length ? (
            <p className="text-sm text-muted-foreground">{ar ? "لا يوجد معلمون بعد." : "No teachers yet."}</p>
          ) : (
            <ul className="space-y-2">
              {reports.data.teachers.map((t) => (
                <li key={t.id} className="rounded-xl border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0 flex-1 basis-44">
                      <p className="break-words font-semibold">{t.name || (ar ? "معلم" : "Teacher")}</p>
                      <p dir="ltr" className="break-all text-start text-xs text-muted-foreground">{t.email}</p>
                    </div>
                    <span className="text-xs text-muted-foreground">{t.ends_at ? <>{ar ? "اشتراك حتى " : "Subscribed to "}<span dir="ltr">{date(t.ends_at)}</span></> : ar ? "بدون اشتراك ساري" : "No active subscription"}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    <span>{ar ? "مقررات" : "Courses"}: <b>{t.courses}</b></span>
                    <span>{ar ? "طلاب" : "Students"}: <b>{t.students}</b></span>
                    <span>{ar ? "أنشطة" : "Activities"}: <b>{t.activities}</b></span>
                    <span>{ar ? "محاولات" : "Attempts"}: <b>{t.attempts}</b></span>
                    <span>{ar ? "متوسط" : "Average"}: <b>{pct(t.percentage)}</b></span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
