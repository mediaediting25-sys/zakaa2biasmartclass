import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { GraduationCap, UserRound } from "lucide-react";

import { untyped } from "@/lib/center-catalog";
import { useI18n } from "@/lib/i18n";
import { Input } from "./ui/input";

type StudentRow = {
  id: string;
  name: string;
  email: string;
  courses: number;
  teachers: number;
  attempts: number;
  percentage: number | null;
  last_submitted: string | null;
  parent: string;
};
type ParentRow = { id: string; name: string; email: string; children: { id: string; name: string }[]; pending: number };
type PeopleSummary = {
  students: number;
  students_in_courses: number;
  students_with_results: number;
  students_without_parent: number;
  parents: number;
  parents_linked: number;
  average_percentage: number | null;
};
type PeoplePayload = { named: boolean; students: StudentRow[]; parents: ParentRow[]; summary: PeopleSummary };
type StudentReport = {
  student: { id: string; name: string; email: string; created_at: string };
  courses: { id: string; title: string; subject: string | null; grade: string | null; status: string; teacher: string; activities: number; completed: number; percentage: number | null }[];
  attempts: { activity: string; course: string; score: number | null; max_score: number | null; submitted_at: string }[];
  parents: { name: string; email: string; status: string }[];
};

function StudentDetail({ studentId, onBack }: { studentId: string; onBack: () => void }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const date = (v: string | null) => (v ? new Date(v).toLocaleDateString(ar ? "ar-EG" : "en-GB") : "—");
  const report = useQuery({
    queryKey: ["admin-student-report", studentId],
    queryFn: async (): Promise<StudentReport> => {
      const { data, error } = await untyped.rpc("admin_student_report", { _student_id: studentId });
      if (error) throw error;
      return data as StudentReport;
    },
    retry: false,
  });
  const statusLabel: Record<string, string> = {
    published: ar ? "منشور" : "Published",
    draft: ar ? "مسودة" : "Draft",
    archived: ar ? "مؤرشف" : "Archived",
    approved: ar ? "مرتبط" : "Linked",
    pending: ar ? "بانتظار الموافقة" : "Pending",
    rejected: ar ? "مرفوض" : "Rejected",
  };
  return (
    <div>
      <button type="button" onClick={onBack} className="mb-4 text-sm font-semibold text-primary">{ar ? "رجوع لقائمة الطلاب" : "Back to students"}</button>
      {report.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
      ) : report.isError || !report.data ? (
        <p role="alert" className="text-sm text-destructive">{ar ? "تعذر تحميل تقرير الطالب" : "Could not load the student report"}</p>
      ) : (
        <>
          <div className="min-w-0">
            <h3 className="break-words font-display text-xl font-bold">{report.data.student.name || (ar ? "طالب" : "Student")}</h3>
            <p dir="ltr" className="break-all text-start text-sm text-muted-foreground">{report.data.student.email}</p>
            <p className="text-xs text-muted-foreground">{ar ? "على المنصة منذ" : "On the platform since"} {date(report.data.student.created_at)}</p>
          </div>

          <h4 className="mb-2 mt-5 font-semibold">{ar ? "المقررات والنتائج" : "Courses and results"}</h4>
          {!report.data.courses.length ? (
            <p className="text-sm text-muted-foreground">{ar ? "الطالب غير منضم لمقررات بعد." : "The student has no courses yet."}</p>
          ) : (
            <ul className="space-y-2">
              {report.data.courses.map((c) => (
                <li key={c.id} className="rounded-xl border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0 flex-1 basis-44">
                      <p className="break-words font-semibold">{c.title}</p>
                      <p className="text-xs text-muted-foreground">{[c.subject, c.grade, c.teacher].filter(Boolean).join(" · ")}</p>
                    </div>
                    <span className="rounded-full bg-muted px-3 py-0.5 text-xs font-bold">{statusLabel[c.status] ?? c.status}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    <span>{ar ? "أنشطة مكتملة" : "Completed"}: <b>{c.completed}</b> / {c.activities}</span>
                    <span>{ar ? "متوسط النتيجة" : "Average"}: <b>{c.percentage === null ? "—" : `${c.percentage}%`}</b></span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h4 className="mb-2 mt-5 font-semibold">{ar ? "آخر المحاولات" : "Recent attempts"}</h4>
          {!report.data.attempts.length ? (
            <p className="text-sm text-muted-foreground">{ar ? "لا توجد محاولات مسلّمة بعد." : "No submitted attempts yet."}</p>
          ) : (
            <ul className="space-y-2">
              {report.data.attempts.map((a, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border border-border p-3 text-sm">
                  <div className="min-w-0 flex-1 basis-44">
                    <p className="break-words font-semibold">{a.activity}</p>
                    <p className="text-xs text-muted-foreground">{a.course}</p>
                  </div>
                  <span>{ar ? "النتيجة" : "Score"}: <b>{a.score ?? "—"}{a.max_score ? ` / ${a.max_score}` : ""}</b></span>
                  <span className="text-muted-foreground">{date(a.submitted_at)}</span>
                </li>
              ))}
            </ul>
          )}

          <h4 className="mb-2 mt-5 font-semibold">{ar ? "أولياء الأمور" : "Parents"}</h4>
          {!report.data.parents.length ? (
            <p className="text-sm text-muted-foreground">{ar ? "لا يوجد ولي أمر مرتبط." : "No linked parent."}</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {report.data.parents.map((p, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3">
                  <span className="break-words font-semibold">{p.name || (ar ? "ولي أمر" : "Parent")}</span>
                  <span dir="ltr" className="break-all text-start text-xs text-muted-foreground">{p.email}</span>
                  <span className="text-xs text-muted-foreground">{statusLabel[p.status] ?? p.status}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export function AdminPeople({ userId }: { userId: string }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [view, setView] = useState<"students" | "parents">("students");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const date = (v: string | null) => (v ? new Date(v).toLocaleDateString(ar ? "ar-EG" : "en-GB") : "—");
  const people = useQuery({
    queryKey: ["admin-people", userId],
    queryFn: async (): Promise<PeoplePayload> => {
      const { data, error } = await untyped.rpc("admin_people", { _search: null });
      if (error) throw error;
      return data as PeoplePayload;
    },
  });
  const term = search.trim().toLowerCase();
  const summary = people.data?.summary;
  const students = (people.data?.students ?? []).filter((s) => !term || `${s.name} ${s.email}`.toLowerCase().includes(term));
  const parents = (people.data?.parents ?? []).filter((p) => !term || `${p.name} ${p.email} ${p.children.map((c) => c.name).join(" ")}`.toLowerCase().includes(term));

  if (selected) return <StudentDetail studentId={selected} onBack={() => setSelected(null)} />;

  return (
    <section aria-label={ar ? "الطلاب وأولياء الأمور" : "Students and parents"} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold"><GraduationCap className="size-5 text-primary" />{ar ? "الطلاب وأولياء الأمور" : "Students and parents"}</h2>
        {!people.data?.named && <span className="rounded-full border border-border px-3 py-0.5 text-xs font-bold text-primary">{ar ? "أرقام فقط" : "Numbers only"}</span>}
      </div>

      {people.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
      ) : people.isError || !summary ? (
        <p role="alert" className="text-sm text-destructive">{ar ? "تعذر تحميل البيانات" : "Could not load the data"}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              [summary.students, ar ? "طلاب" : "Students"],
              [summary.students_in_courses, ar ? "منضمون لمقررات" : "In courses"],
              [summary.parents, ar ? "أولياء أمور" : "Parents"],
              [summary.parents_linked, ar ? "أولياء مرتبطون" : "Linked parents"],
              [summary.students_with_results, ar ? "طلاب لديهم نتائج" : "Students with results"],
              [summary.students_without_parent, ar ? "طلاب بدون ولي أمر" : "Students without a parent"],
              [summary.average_percentage === null ? "—" : `${summary.average_percentage}%`, ar ? "متوسط النتائج" : "Average results"],
            ].map(([n, label], i) => (
              <div key={i} className="min-w-0 rounded-xl border border-border p-3">
                <b className="block font-display text-2xl text-primary">{n}</b>
                <span className="text-sm text-muted-foreground">{label}</span>
              </div>
            ))}
          </div>

          {!people.data?.named ? (
            <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
              {ar
                ? "أسماء الطلاب ونتائجهم متاحة للمالك والإدارة العامة فقط. الأرقام المجمّعة فوق متاحة لك، وباقي التبويبات تظهر حسب صلاحياتك."
                : "Student names and results are available to the platform owner and the general administration only. The numbers above are available to you; other tabs follow your permissions."}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2" role="tablist" aria-label={ar ? "الطلاب أو أولياء الأمور" : "Students or parents"}>
                {([["students", ar ? `الطلاب (${students.length})` : `Students (${students.length})`], ["parents", ar ? `أولياء الأمور (${parents.length})` : `Parents (${parents.length})`]] as const).map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={"rounded-full border px-4 py-1.5 text-sm font-bold " + (view === id ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground")}>{label}</button>
                ))}
              </div>
              <label className="relative block">
                <Input aria-label={ar ? "بحث بالاسم أو البريد" : "Search by name or email"} placeholder={ar ? "بحث بالاسم أو البريد" : "Search by name or email"} value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>

              {view === "students" ? (
                !students.length ? (
                  <p className="py-6 text-sm text-muted-foreground">{ar ? "لا يوجد طلاب مطابقون." : "No matching students."}</p>
                ) : (
                  <ul className="space-y-2">
                    {students.map((s) => (
                      <li key={s.id}>
                        <button type="button" onClick={() => setSelected(s.id)} className="surface flex w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl p-4 text-start text-sm hover:border-primary">
                          <div className="min-w-0 flex-1 basis-48">
                            <p className="break-words font-semibold">{s.name || (ar ? "طالب" : "Student")}</p>
                            <p dir="ltr" className="break-all text-start text-xs text-muted-foreground">{s.email}</p>
                          </div>
                          <span>{ar ? "مقررات" : "Courses"}: <b>{s.courses}</b></span>
                          <span>{ar ? "معلمون" : "Teachers"}: <b>{s.teachers}</b></span>
                          <span>{ar ? "نتيجة" : "Average"}: <b>{s.percentage === null ? "—" : `${s.percentage}%`}</b></span>
                          <span className="text-muted-foreground">{s.last_submitted ? (ar ? `آخر محاولة ${date(s.last_submitted)}` : `Last ${date(s.last_submitted)}`) : ar ? "بدون محاولات" : "No attempts"}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : !parents.length ? (
                <p className="py-6 text-sm text-muted-foreground">{ar ? "لا يوجد أولياء أمور مطابقون." : "No matching parents."}</p>
              ) : (
                <ul className="space-y-2">
                  {parents.map((p) => (
                    <li key={p.id} className="surface flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl p-4 text-sm">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="break-words font-semibold">{p.name || (ar ? "ولي أمر" : "Parent")}</p>
                        <p dir="ltr" className="break-all text-start text-xs text-muted-foreground">{p.email}</p>
                      </div>
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="text-xs text-muted-foreground">{ar ? "الأبناء المرتبطون" : "Linked children"}</p>
                        <p className="break-words">{p.children.length ? p.children.map((c) => c.name || (ar ? "طالب" : "Student")).join(ar ? " · " : ", ") : ar ? "لا يوجد" : "None"}</p>
                      </div>
                      {p.pending > 0 && <span className="rounded-full bg-warning px-3 py-0.5 text-xs font-bold text-warning-foreground">{ar ? `${p.pending} طلب معلّق` : `${p.pending} pending`}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
