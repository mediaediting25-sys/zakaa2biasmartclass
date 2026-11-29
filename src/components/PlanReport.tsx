import { useQuery } from "@tanstack/react-query";
import { Printer, X, FileText } from "lucide-react";
import { Fragment, useState } from "react";
import { createPortal } from "react-dom";

import { Button } from "@/components/ui/button";
import { useProfile, useSession } from "@/hooks/useSession";
import { untyped } from "@/lib/center-catalog";
import { useI18n } from "@/lib/i18n";
import { termReport, unitsForTerm, type PlanSession, type TermReport } from "@/lib/pacing";

type Audience = "teacher" | "parent";
export type PlanReportData = {
  teacher: string;
  info: { groupName: string; className: string; academicYear: string; subjectName: string };
  terms: { term: number; start: string; end: string; perPeriod: number; period: string; sessionMinutes: number; report: TermReport }[];
};

export const PLAN_REPORT_CSS = `
@page { size: A4 portrait; margin: 12mm; }
.pr-sheet { font-family: inherit; color: #111; background: #fff; padding: 8mm; }
.pr-sheet h1 { font-size: 20pt; text-align: center; margin: 0 0 1mm; }
.pr-sub { text-align: center; font-size: 11pt; color: #444; margin-bottom: 5mm; }
.pr-meta { display: grid; grid-template-columns: repeat(2, 1fr); gap: 2mm 8mm; font-size: 11pt; margin-bottom: 5mm; }
.pr-term { margin-top: 6mm; break-inside: auto; }
.pr-term h2 { font-size: 14pt; margin: 0 0 1mm; border-bottom: 0.5mm solid #333; padding-bottom: 1mm; }
.pr-termmeta { font-size: 10pt; color: #333; margin-bottom: 2mm; }
.pr-table { width: 100%; border-collapse: collapse; font-size: 10pt; }
.pr-table th, .pr-table td { border: 0.3mm solid #444; padding: 1.2mm 2mm; text-align: start; vertical-align: top; }
.pr-table th { background: #e8e8e8; }
.pr-table tr { break-inside: avoid; page-break-inside: avoid; }
.pr-unit td { background: #f3f3f3; font-weight: 700; }
.pr-rev { font-weight: 700; }
.pr-sign { display: flex; gap: 10mm; margin-top: 12mm; font-size: 10.5pt; break-inside: avoid; }
.pr-sign div { flex: 1; border-top: 0.4mm solid #333; padding-top: 1.5mm; text-align: center; }
.pr-empty { text-align: center; padding: 10mm; font-size: 11pt; }
@media print {
  body * { visibility: hidden !important; }
  #pr-print, #pr-print * { visibility: visible !important; }
  #pr-print { position: absolute !important; inset: 0 auto auto 0 !important; width: 100% !important; height: auto !important; overflow: visible !important; background: #fff !important; }
  .pr-noprint { display: none !important; }
}
`;

const hoursText = (mins: number, ar: boolean) => {
  if (mins < 60) return `${Math.round(mins)} ${ar ? "دقيقة" : "min"}`;
  const h = Math.round((mins / 60) * 10) / 10;
  return `${h} ${ar ? "ساعة" : "h"}`;
};

export function PlanReportSheet({ data, ar, audience }: { data: PlanReportData; ar: boolean; audience: Audience }) {
  const fmt = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString(ar ? "ar-EG" : "en-GB", { timeZone: "UTC", day: "numeric", month: "numeric", year: "numeric" });
  const termName = (t: number) => (ar ? (t === 1 ? "الترم الأول" : "الترم الثاني") : `Term ${t}`);
  const parent = audience === "parent";
  const title = parent ? (ar ? "خطة المنهج الدراسي" : "Curriculum plan") : (ar ? "خطة المنهج وتوزيع الحصص" : "Curriculum plan and pacing");
  return (
    <div className="pr-sheet" dir={ar ? "rtl" : "ltr"}>
      <h1>{title}</h1>
      <p className="pr-sub">{[data.info.subjectName, data.info.className, data.info.academicYear].filter(Boolean).join(" - ")}</p>
      <div className="pr-meta">
        <div><b>{ar ? "المادة: " : "Subject: "}</b>{data.info.subjectName}</div>
        <div><b>{ar ? "الصف: " : "Class: "}</b>{data.info.className}</div>
        <div><b>{ar ? "المجموعة: " : "Group: "}</b>{data.info.groupName}</div>
        <div><b>{ar ? "العام الدراسي: " : "Academic year: "}</b>{data.info.academicYear}</div>
        {data.teacher && <div><b>{ar ? "المعلم: " : "Teacher: "}</b>{data.teacher}</div>}
      </div>
      {data.terms.length === 0 ? (
        <p className="pr-empty">{ar ? "لا توجد خطة محفوظة. احفظ خطة الترم أولًا." : "No saved plan. Save a term plan first."}</p>
      ) : data.terms.map((t) => (
        <section key={t.term} className="pr-term">
          <h2>{termName(t.term)}</h2>
          <p className="pr-termmeta">
            {ar ? `من ${fmt(t.start)} إلى ${fmt(t.end)}` : `${fmt(t.start)} to ${fmt(t.end)}`}
            {" | "}{ar ? `${t.report.units.length} وحدات` : `${t.report.units.length} units`}
            {" | "}{ar ? `${t.report.sessionCount} حصة` : `${t.report.sessionCount} sessions`}
            {" | "}{ar ? `مدة الحصة ${t.sessionMinutes} دقيقة` : `${t.sessionMinutes} min each`}
            {" | "}{ar ? `الإجمالي ${hoursText(t.report.totalMinutes, ar)}` : `total ${hoursText(t.report.totalMinutes, ar)}`}
          </p>
          <table className="pr-table">
            <thead>
              <tr>
                <th>{ar ? "الوحدة / الدرس" : "Unit / lesson"}</th>
                {!parent && <th style={{ width: "24%" }}>{ar ? "التاريخ" : "Date"}</th>}
                <th style={{ width: "14%" }}>{ar ? "الوقت" : "Time"}</th>
              </tr>
            </thead>
            <tbody>
              {t.report.units.map((u, ui) => (
                <Fragment key={u.unitId}>
                  <tr className="pr-unit">
                    <td>{ar ? `الوحدة ${ui + 1}: ` : `Unit ${ui + 1}: `}{u.title} ({ar ? `${u.lessonCount} دروس` : `${u.lessonCount} lessons`})</td>
                    {!parent && <td>{fmt(u.firstDate)}{u.lastDate !== u.firstDate ? ` - ${fmt(u.lastDate)}` : ""}</td>}
                    <td>{hoursText(u.minutes, ar)}</td>
                  </tr>
                  {u.lessons.map((l, li) => (
                    <tr key={u.unitId + li}>
                      <td className={l.type === "review" ? "pr-rev" : ""}>{l.type === "review" ? (ar ? "مراجعة الوحدة" : "Unit review") : l.title}</td>
                      {!parent && <td>{fmt(l.firstDate)}{l.lastDate !== l.firstDate ? ` - ${fmt(l.lastDate)}` : ""}</td>}
                      <td>{hoursText(l.minutes, ar)}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <div className="pr-sign">
        <div>{ar ? "توقيع المعلم" : "Teacher signature"}</div>
        {parent ? <div>{ar ? "توقيع ولي الأمر" : "Parent signature"}</div> : <div>{ar ? "توقيع الموجه / مدير السنتر" : "Supervisor / center manager"}</div>}
      </div>
    </div>
  );
}

export function PlanReport({ courseId }: { courseId: string }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const { user } = useSession();
  const profile = useProfile(user);
  const [open, setOpen] = useState(false);
  const [audience, setAudience] = useState<Audience>("teacher");
  const q = useQuery({
    queryKey: ["plan-report", courseId],
    enabled: open,
    queryFn: async (): Promise<Omit<PlanReportData, "teacher">> => {
      const [course, info, terms, units] = await Promise.all([
        untyped.from("courses").select("title, subject, grade_level").eq("id", courseId).maybeSingle(),
        untyped.from("course_plan_info").select("*").eq("course_id", courseId).maybeSingle(),
        untyped.from("course_term_plans").select("*").eq("course_id", courseId).order("term"),
        untyped.from("units").select("id, title").eq("course_id", courseId).neq("status", "rejected").order("position"),
      ]);
      const failed = [course, info, terms, units].find((r) => r.error);
      if (failed?.error) throw failed.error;
      const allUnits = (units.data ?? []) as { id: string; title: string }[];
      return {
        info: {
          groupName: info.data?.group_name || course.data?.title || "",
          className: info.data?.class_name || course.data?.grade_level || "",
          academicYear: info.data?.academic_year || "",
          subjectName: info.data?.subject_name || course.data?.subject || "",
        },
        terms: ((terms.data ?? []) as any[]).map((t) => ({
          term: t.term as number,
          start: t.start_date as string,
          end: t.end_date as string,
          perPeriod: t.sessions_per_period as number,
          period: t.period as string,
          sessionMinutes: t.session_minutes as number,
          report: termReport((t.schedule ?? []) as PlanSession[], t.session_minutes as number, unitsForTerm(allUnits, t.unit_ids as string[])),
        })),
      };
    },
  });
  const data: PlanReportData | null = q.data ? { ...q.data, teacher: profile.data?.full_name ?? profile.data?.email ?? "" } : null;
  const aud = (a: Audience, label: string) => (
    <button type="button" className={`rounded-md px-3 py-1.5 text-sm font-semibold ${audience === a ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`} onClick={() => setAudience(a)}>{label}</button>
  );
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}><FileText className="me-2 size-4" />{ar ? "تقرير الخطة (معاينة وطباعة)" : "Plan report (preview and print)"}</Button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 overflow-auto bg-background/95 p-3 sm:p-6" role="dialog" aria-label={ar ? "تقرير الخطة" : "Plan report"}>
          <style>{PLAN_REPORT_CSS}</style>
          <div className="pr-noprint mx-auto mb-4 flex max-w-3xl flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">{aud("teacher", ar ? "نسخة المعلم" : "Teacher copy")}{aud("parent", ar ? "نسخة ولي الأمر" : "Parent copy")}</div>
            <div className="flex gap-2">
              <Button type="button" disabled={!data || data.terms.length === 0} onClick={() => window.print()}><Printer className="me-2 size-4" />{ar ? "طباعة / حفظ PDF" : "Print / save PDF"}</Button>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}><X className="me-2 size-4" />{ar ? "إغلاق" : "Close"}</Button>
            </div>
            <p className="w-full text-sm text-muted-foreground">{ar ? "من نافذة الطباعة اختر «حفظ كـ PDF» لو عايز ملف تبعته لولي الأمر." : "In the print window choose “Save as PDF” to get a file you can send."}</p>
          </div>
          {q.isPending ? <p role="status" className="text-center">{ar ? "جارٍ التحميل…" : "Loading…"}</p> : q.isError || !data ? <p role="alert" className="text-center text-destructive">{ar ? "تعذر تحميل التقرير" : "Could not load the report"}</p> : (
            <div id="pr-print" className="mx-auto max-w-[210mm] bg-white shadow"><PlanReportSheet data={data} ar={ar} audience={audience} /></div>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
