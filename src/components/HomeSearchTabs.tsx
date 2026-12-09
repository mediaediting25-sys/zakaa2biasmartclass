import { Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TeacherPhoto } from "@/components/TeacherPhoto";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { subjectLabel } from "@/lib/subjects";
import { publicSubjectsOptions } from "@/lib/subject-catalog";
import { GOVERNORATES, governorateLabel, groupCenters, listAreas, studentCountText, type DirectoryCenter } from "@/lib/teacher-directory";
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
  // Only mounted when the tab is opened, so the home page does not load centers up front.
  const q = useQuery({
    queryKey: ["teacher-centers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("teacher_centers").select("id, teacher_id, name, address, governorate, area").order("name");
      if (error) throw error;
      return (data ?? []) as DirectoryCenter[];
    },
  });
  const centers = q.data ?? [];
  const areas = listAreas(centers, gov);
  const groups = groupCenters(centers, gov, area);
  const shown = groups.slice(0, CENTERS_ON_HOME);
  const selectCls = "h-10 rounded-md border border-input bg-background px-2 text-sm";
  return (
    <div>
      <div className="flex flex-wrap gap-2">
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
      </div>
      {q.isPending ? (
        <p className="mt-4 text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
      ) : q.isError ? (
        <p className="mt-4 text-muted-foreground">{ar ? "تعذر تحميل السناتر حاليًا." : "Could not load centers right now."}</p>
      ) : groups.length === 0 ? (
        <p className="mt-4 text-muted-foreground">{ar ? "لا توجد سناتر مسجلة لهذا الاختيار بعد." : "No centers listed for this choice yet."}</p>
      ) : (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((g) => (
            <Link key={g.key} to="/teachers" search={{ gov: g.governorate, ...(g.area ? { area: g.area } : {}), center: g.key }} className="surface min-w-0 rounded-2xl p-4 transition-shadow hover:shadow-lg">
              <p className="break-words font-display font-bold">{g.name}</p>
              <p className="break-words text-xs text-muted-foreground">{g.address} · {g.area ? `${g.area} · ` : ""}{governorateLabel(g.governorate, locale)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{ar ? `${g.teacherIds.length} معلم` : `${g.teacherIds.length} teacher(s)`}</p>
            </Link>
          ))}
        </div>
      )}
      <div className="mt-4"><Button asChild variant="outline"><Link to="/teachers" search={gov ? { gov, ...(area ? { area } : {}) } : {}}>{ar ? "عرض كل السناتر والمعلمين" : "All centers and teachers"}</Link></Button></div>
    </div>
  );
}

export function HomeSearchTabs({ ar }: { ar: boolean }) {
  const catalog = useSuspenseQuery(publicSubjectsOptions);
  const [tab, setTab] = useState("subjects");
  return (
    <section id="find-teacher" className="mx-auto w-full max-w-6xl scroll-mt-24 px-4 py-12" aria-labelledby="home-search-title">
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
