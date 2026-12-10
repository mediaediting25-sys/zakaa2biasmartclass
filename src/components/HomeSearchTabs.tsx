import { Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";

import { Button } from "@/components/ui/button";
import { CenterMapDialog, type MapCenter } from "@/components/CenterMapDialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TeacherPhoto } from "@/components/TeacherPhoto";
import { supabase } from "@/integrations/supabase/client";
import { centerAreas, centerMatchesQuery, centerMatchesSubjects, centerNeedsCheck, centerPlaceLine, publicCentersOptions, teachersPerCenter } from "@/lib/center-catalog";
import { useI18n } from "@/lib/i18n";
import { subjectLabel } from "@/lib/subjects";
import { publicSubjectsOptions } from "@/lib/subject-catalog";
import { centerKeyOf, GOVERNORATES, governorateLabel, studentCountText, type DirectoryCenter } from "@/lib/teacher-directory";
import { teacherStudentCountsOptions } from "@/lib/teacher-students";

const CENTERS_ON_HOME = 9;

function TeachersTab({ ar }: { ar: boolean }) {
  const { locale } = useI18n();
  const catalog = useSuspenseQuery(publicSubjectsOptions);
  const q = useQuery({
    queryKey: ["teacher-listings-home"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("teacher_listings")
        .select("teacher_id, display_name, subjects, grade_levels, photo_path")
        .eq("is_listed", true)
        .limit(6);
      if (error) throw error;
      return data ?? [];
    },
  });
  // One call for every card on the page, not one per card.
  const counts = useQuery(teacherStudentCountsOptions((q.data ?? []).map((t) => t.teacher_id)));
  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {!q.data?.length ? (
          <p className="text-muted-foreground">{ar ? "سيظهر المعلمون هنا فور انضمامهم للدليل." : "Teachers will appear here once they join the directory."}</p>
        ) : (
          q.data.map((t) => (
            <Link key={t.teacher_id} to="/teachers" className="surface flex items-center gap-3 rounded-2xl p-5 transition-shadow hover:shadow-lg">
              <TeacherPhoto path={t.photo_path} name={t.display_name} />
              <div>
                <div className="font-display font-bold">{t.display_name}</div>
                <div className="text-xs text-muted-foreground">{t.subjects.map((s) => subjectLabel(s, locale, catalog.data)).join(" · ") || t.grade_levels}</div>
                {counts.data && (
                  <div className="text-xs text-muted-foreground">{studentCountText(counts.data.get(t.teacher_id), ar)}</div>
                )}
              </div>
            </Link>
          ))
        )}
      </div>
      <div className="mt-4"><Button asChild variant="outline"><Link to="/teachers">{ar ? "عرض كل المعلمين" : "All teachers"}</Link></Button></div>
    </div>
  );
}

function CentersTab({ ar }: { ar: boolean }) {
  const { locale } = useI18n();
  const [gov, setGov] = useState<string | null>(null);
  const [area, setArea] = useState<string | null>(null);
  const [subject, setSubject] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [mapCenter, setMapCenter] = useState<MapCenter | null>(null);
  const search = useDeferredValue(text.trim());

  // The directory is the source of truth: a center exists whether or not a teacher linked himself to
  // it, so this reads platform_centers and teacher_centers only says who works where. Reading the
  // links alone was why this tab said «لا توجد سناتر» while 557 centers sat in the directory.
  // Only mounted when the tab is opened, so the home page does not load centers up front.
  const directory = useQuery(publicCentersOptions);
  const links = useQuery({
    queryKey: ["teacher-centers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("teacher_centers").select("id, teacher_id, center_id, name, governorate, area").order("name");
      if (error) throw error;
      return (data ?? []) as (DirectoryCenter & { center_id?: string | null })[];
    },
  });
  // A teacher who is not in the directory is not shown anywhere on this page, and he does not count
  // toward a center's teachers either, even when he is the one signed in looking at the card.
  const listed = useQuery({
    queryKey: ["listed-teacher-ids"],
    queryFn: async () => {
      const { data, error } = await supabase.from("teacher_listings").select("teacher_id").eq("is_listed", true);
      if (error) throw error;
      return new Set(((data ?? []) as { teacher_id: string }[]).map((row) => row.teacher_id));
    },
  });
  const catalog = useQuery(publicSubjectsOptions);

  const centers = directory.data ?? [];
  const counts = teachersPerCenter(
    centers,
    (links.data ?? [])
      .filter((row) => !listed.data || listed.data.has(row.teacher_id))
      .map((row) => ({ center_id: row.center_id ?? null, name: row.name, governorate: row.governorate, area: row.area ?? "", teacher_id: row.teacher_id })),
  );
  const subjectLabels = (() => {
    if (!subject) return [];
    const picked = (catalog.data ?? []).find((item) => item.subject_key === subject);
    return picked ? [picked.name_ar, picked.name_en] : [];
  })();
  const visible = centers.filter(
    (center) =>
      (!gov || center.governorate === gov) &&
      (!area || center.area === area) &&
      centerMatchesSubjects(center, subjectLabels) &&
      centerMatchesQuery(center, search),
  );
  const areas = centerAreas(centers, gov ?? "");
  const shown = visible.slice(0, CENTERS_ON_HOME);
  const selectCls = "h-10 rounded-md border border-input bg-background px-2 text-sm";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-full sm:w-64">
          <Input
            className="h-10"
            maxLength={60}
            aria-label={ar ? "بحث في السناتر" : "Search centers"}
            placeholder={ar ? "ابحث باسم السنتر أو المنطقة أو العنوان" : "Search by name, area or address"}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <select aria-label={ar ? "المحافظة" : "Governorate"} className={selectCls} value={gov ?? ""} onChange={(e) => { setGov(e.target.value || null); setArea(null); }}>
          <option value="">{ar ? "كل المحافظات" : "All governorates"}</option>
          {GOVERNORATES.map((g) => <option key={g.key} value={g.key}>{ar ? g.ar : g.en}</option>)}
        </select>
        {areas.length > 0 && (
          <select aria-label={ar ? "المنطقة" : "Area"} className={selectCls} value={area ?? ""} onChange={(e) => setArea(e.target.value || null)}>
            <option value="">{ar ? "كل المناطق" : "All areas"}</option>
            {areas.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
        <select aria-label={ar ? "المادة" : "Subject"} className={selectCls} value={subject ?? ""} onChange={(e) => setSubject(e.target.value || null)}>
          <option value="">{ar ? "كل المواد" : "All subjects"}</option>
          {(catalog.data ?? []).map((item) => <option key={item.subject_key} value={item.subject_key}>{ar ? item.name_ar : item.name_en}</option>)}
        </select>
      </div>

      {directory.isPending ? (
        <p className="mt-4 text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
      ) : directory.isError ? (
        <p className="mt-4 text-muted-foreground">{ar ? "تعذر تحميل السناتر حاليًا." : "Could not load centers right now."}</p>
      ) : centers.length === 0 ? (
        <p className="mt-4 text-muted-foreground">{ar ? "لا توجد سناتر مسجلة في الدليل بعد." : "No centers in the directory yet."}</p>
      ) : visible.length === 0 ? (
        <p className="mt-4 text-muted-foreground">{ar ? "لا توجد سناتر مطابقة لهذا الاختيار." : "No centers match this selection."}</p>
      ) : (
        <>
          <p className="mt-4 text-xs text-muted-foreground">{ar ? `${visible.length} سنتر` : `${visible.length} center(s)`}</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map((center) => {
              const teachers = counts.get(center.id) ?? [];
              return (
                <article key={center.id} className="surface flex min-w-0 flex-col rounded-2xl p-4">
                  <Link
                    to="/teachers"
                    search={{ gov: center.governorate, ...(center.area ? { area: center.area } : {}), center: centerKeyOf(center) }}
                    className="block min-w-0"
                  >
                    <p className="break-words font-display font-bold">{center.name}</p>
                    <p className="break-words text-xs text-muted-foreground">{centerPlaceLine(center, locale)}</p>
                    {center.address && <p className="mt-1 break-words text-xs text-muted-foreground">{center.address}</p>}
                    <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {listed.isSuccess && <span>{ar ? `${teachers.length} معلم` : `${teachers.length} teacher(s)`}</span>}
                      {centerNeedsCheck(center) && (
                        <span className="rounded bg-amber-500/15 px-1 text-[10px] text-amber-700">{ar ? "قيد التوثيق" : "Needs checking"}</span>
                      )}
                    </p>
                  </Link>
                  <div className="mt-3">
                    <Button size="sm" variant="outline" onClick={() => setMapCenter(center)}>
                      {ar ? "افتح على الخريطة" : "Open in maps"}
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
          {visible.length > shown.length && (
            <p className="mt-2 text-xs text-muted-foreground">{ar ? `تظهر أول ${shown.length} من ${visible.length}.` : `Showing the first ${shown.length} of ${visible.length}.`}</p>
          )}
        </>
      )}

      <div className="mt-4">
        <Button asChild variant="outline">
          <Link to="/teachers" search={{ ...(gov ? { gov } : {}), ...(area ? { area } : {}), ...(subject ? { subject } : {}) }}>
            {ar ? "عرض كل السناتر والمعلمين" : "All centers and teachers"}
          </Link>
        </Button>
      </div>

      <CenterMapDialog center={mapCenter} onClose={() => setMapCenter(null)} />
    </div>
  );
}

export function HomeSearchTabs({ ar }: { ar: boolean }) {
  const catalog = useSuspenseQuery(publicSubjectsOptions);
  const [tab, setTab] = useState("subjects");
  return (
    <section id="find-teacher" className="mx-auto w-full max-w-6xl scroll-mt-24 px-4 pt-12 pb-28 sm:pb-12" aria-labelledby="home-search-title">
      <h2 id="home-search-title" className="font-display text-2xl font-extrabold sm:text-3xl">{ar ? "ابحث عن معلمك" : "Find your teacher"}</h2>
      <p className="mt-2 text-muted-foreground">{ar ? "ابحث بالمادة، أو بالمعلم، أو بالسنتر القريب منك." : "Search by subject, by teacher, or by a center near you."}</p>
      <Tabs dir={ar ? "rtl" : "ltr"} value={tab} onValueChange={setTab} className="mt-6">
        <div className="overflow-x-auto">
          <TabsList className="h-auto min-w-max gap-1 bg-muted p-2">
            <TabsTrigger value="subjects" className="min-h-11">{ar ? "بالمادة" : "By subject"}</TabsTrigger>
            <TabsTrigger value="teachers" className="min-h-11">{ar ? "بالمعلم" : "By teacher"}</TabsTrigger>
            <TabsTrigger value="centers" className="min-h-11">{ar ? "بالسنتر" : "By center"}</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="subjects" className="mt-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {catalog.data.map((s) => (
              <Link key={s.subject_key} to="/teachers" search={{ subject: s.subject_key }} className="surface rounded-2xl p-4 text-center font-display font-bold transition-shadow hover:shadow-lg">
                {ar ? s.name_ar : s.name_en}
              </Link>
            ))}
          </div>
        </TabsContent>
        <TabsContent value="teachers" className="mt-6"><TeachersTab ar={ar} /></TabsContent>
        <TabsContent value="centers" className="mt-6"><CentersTab ar={ar} /></TabsContent>
      </Tabs>
    </section>
  );
}
