import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Send, UserRound } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { toast } from "sonner";

import { SiteHeader } from "@/components/SiteHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useRole, useRoles, useSession } from "@/hooks/useSession";
import { useI18n } from "@/lib/i18n";
import { TeacherPhoto } from "@/components/TeacherPhoto";
import { subjectLabel } from "@/lib/subjects";
import { publicSubjectsOptions } from "@/lib/subject-catalog";
import { CenterMapDialog } from "@/components/CenterMapDialog";
import { centerMatchesQuery, centerMatchesSubjects, centerNeedsCheck, centerPlaceLine, publicCentersOptions, teachersPerCenter, untyped, type CatalogCenter } from "@/lib/center-catalog";
import { WEEK_ORDER, daysText, dayName, groupSummary, hourText, hoursText, seatState, type TeacherGroup } from "@/lib/teacher-groups";
import { GOVERNORATES, centerKeyOf, filterTeachers, governorateLabel, groupCenters, listAreas, studentCountText, type DirectoryCenter, type TeacherMode } from "@/lib/teacher-directory";
import { teacherStudentCountsOptions } from "@/lib/teacher-students";

type Search = { subject?: string | undefined; gov?: string | undefined; area?: string | undefined; center?: string | undefined };
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export const Route = createFileRoute("/teachers")({
  loader: ({ context }) => context.queryClient.ensureQueryData(publicSubjectsOptions),
  validateSearch: (s: Record<string, unknown>): Search => ({
    subject: str(s["subject"]),
    gov: str(s["gov"]),
    area: str(s["area"]),
    center: str(s["center"]),
  }),
  head: () => ({
    meta: [
      { title: "المعلمون المتاحون — ذكاؤبيا سمارت كلاس" },
      { name: "description", content: "تصفح المعلمين المتاحين على ذكاؤبيا سمارت كلاس حسب المادة وقدّم طلب انضمام يصل للمعلم مباشرة." },
      { property: "og:title", content: "المعلمون المتاحون — ذكاؤبيا سمارت كلاس" },
      { property: "og:description", content: "اختر مادتك واطلب الانضمام لمجموعة المعلم المناسب." },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://zakaa2biasmartclass.lovable.app/teachers" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://zakaa2biasmartclass.lovable.app/teachers" }],
  }),
  component: TeachersPage,
});

type Listing = { photo_path: string | null; teacher_id: string; display_name: string; bio: string | null; subjects: string[]; grade_levels: string | null; teaches_online: boolean; teaches_in_person: boolean; teaches_at_center: boolean };

function TeachersPage() {
  const { locale } = useI18n();
  const catalog = useSuspenseQuery(publicSubjectsOptions);
  const ar = locale === "ar";
  const { subject, gov: govParam, area: areaParam, center: centerParam } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = useSession();
  const { data: role } = useRole(user);
  const { data: roles } = useRoles(user);
  const teacherParent = role === "teacher" && !!roles?.includes("parent");
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [openBio, setOpenBio] = useState<string[]>([]);
  const [mode, setMode] = useState<TeacherMode | null>(null);
  const [gov, setGov] = useState<string | null>(GOVERNORATES.some((g) => g.key === govParam) ? govParam ?? null : null);
  const [area, setArea] = useState<string | null>(areaParam ?? null);
  const [centerKey, setCenterKey] = useState<string | null>(centerParam ?? null);
  const [tabSel, setTabSel] = useState<"teachers" | "centers" | "requests">("teachers");
  const [showFilters, setShowFilters] = useState(false);

  const [centerQ, setCenterQ] = useState("");
  const [centerSubject, setCenterSubject] = useState<string | null>(null);
  const [mapCenter, setMapCenter] = useState<CatalogCenter | null>(null);
  const [nameQ, setNameQ] = useState("");
  const [placeQ, setPlaceQ] = useState("");
  const [days, setDays] = useState<number[]>([]);
  const [fromHour, setFromHour] = useState<number | null>(null);
  const [onlyFree, setOnlyFree] = useState(false);
  const dName = useDeferredValue(nameQ.trim());
  const dPlace = useDeferredValue(placeQ.trim());
  const slotFilter = !!(dName || dPlace || days.length || fromHour !== null || onlyFree);
  const search = useQuery({
    queryKey: ["teacher-search", dName, dPlace, days, fromHour, onlyFree],
    queryFn: async () => {
      const { data, error } = await untyped.rpc("search_teachers", {
        _name: dName || null, _place: dPlace || null, _days: days.length ? days : null, _from_hour: fromHour, _only_free: onlyFree,
      });
      if (error) throw new Error(error.message);
      return (data ?? []) as { teacher_id: string; centers: { id: string; name: string; address?: string; area?: string; governorate?: string }[]; groups: TeacherGroup[] }[];
    },
  });
  const found = new Map((search.data ?? []).map((t) => [t.teacher_id, t]));

  const listings = useQuery({
    queryKey: ["teacher-listings"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("teacher_listings")
        .select("teacher_id, display_name, bio, subjects, grade_levels, photo_path, teaches_online, teaches_in_person, teaches_at_center")
        .eq("is_listed", true)
        .order("display_name");
      if (error) throw error;
      return (data ?? []) as Listing[];
    },
  });

  // One call for every card on the page, not one per card (same wording as the home page cards).
  const counts = useQuery(teacherStudentCountsOptions((listings.data ?? []).map((l) => l.teacher_id)));

  const centers = useQuery({
    queryKey: ["teacher-centers"],
    queryFn: async () => {
      const { data, error } = await supabase.from("teacher_centers").select("id, teacher_id, name, address, governorate, area").order("name");
      if (error) throw error;
      return (data ?? []) as (DirectoryCenter & { center_id?: string | null })[];
    },
  });

  // The public directory is the source of truth for a center's name and address; a teacher's link only points at it.
  const directory = useQuery(publicCentersOptions);
  const directoryById = new Map<string, CatalogCenter>((directory.data ?? []).map((center) => [center.id, center]));
  const directoryByKey = new Map<string, CatalogCenter>((directory.data ?? []).map((center) => [centerKeyOf(center), center]));
  const centerByLinkId = new Map<string, CatalogCenter>();
  const resolvedLinks: DirectoryCenter[] = (centers.data ?? []).map((row) => {
    const center = (row.center_id ? directoryById.get(row.center_id) : undefined) ?? directoryByKey.get(centerKeyOf({ name: row.name, governorate: row.governorate, area: row.area ?? "" }));
    if (!center) return row;
    centerByLinkId.set(row.id, center);
    return { id: row.id, teacher_id: row.teacher_id, name: center.name, address: center.address, governorate: center.governorate, area: center.area };
  });

  const myRequests = useQuery({
    queryKey: ["my-join-requests", user?.id, role, teacherParent],
    enabled: !!user && (role !== "teacher" || teacherParent),
    queryFn: async () => {
      if (!user) return [];
      let q = supabase
        .from("join_requests")
        .select("id, teacher_id, student_id, student_name, subject, status, created_at")
        .neq("teacher_id", user.id)
        .order("created_at", { ascending: false });
      if (role === "parent" || teacherParent) {
        const { data: kids, error: kidsErr } = await supabase.rpc("list_my_children");
        if (kidsErr) throw kidsErr;
        const ids = (kids ?? []).map((c) => c.student_id);
        if (!ids.length) return [];
        q = q.in("student_id", ids);
      }
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });

  const shown = filterTeachers((listings.data ?? []).filter((l) => !subject || l.subjects.includes(subject)), resolvedLinks, mode, gov, area, centerKey).filter((l) => !slotFilter || found.has(l.teacher_id));
  const areas = listAreas(resolvedLinks, gov);
  const centerGroups = groupCenters(resolvedLinks, gov, area);

  // The centers tab: one card per real center, filtered the same way the teachers tab is.
  const centerSearch = useDeferredValue(centerQ.trim());
  const subjectLabels = (() => {
    if (!centerSubject) return [];
    const picked = catalog.data.find((item) => item.subject_key === centerSubject);
    return picked ? [picked.name_ar, picked.name_en] : [];
  })();
  const visibleCenters = (directory.data ?? []).filter(
    (center) => (!gov || center.governorate === gov) && (!area || center.area === area) && centerMatchesSubjects(center, subjectLabels) && centerMatchesQuery(center, centerSearch),
  );
  const teacherCounts = teachersPerCenter(
    directory.data ?? [],
    (centers.data ?? []).map((row) => ({ center_id: row.center_id ?? null, name: row.name, governorate: row.governorate, area: row.area ?? "", teacher_id: row.teacher_id })),
  );
  const nameOf = (id: string) => listings.data?.find((l) => l.teacher_id === id)?.display_name ?? "—";
  const statusLabel = (s: string) =>
    s === "approved" ? (ar ? "مقبول" : "Approved") : s === "rejected" ? (ar ? "مرفوض" : "Rejected") : ar ? "قيد المراجعة" : "Pending";

  const tabs: ["teachers" | "centers" | "requests", string][] = [
    ["teachers", ar ? "المعلمون" : "Teachers"],
    ["centers", ar ? "السناتر" : "Centers"],
    ...(user && (role !== "teacher" || teacherParent) ? ([["requests", ar ? "طلباتي" : "My requests"]] as ["requests", string][]) : []),
  ];
  const tab = tabs.some(([id]) => id === tabSel) ? tabSel : "teachers";

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl px-4 py-10">
        <h1 className="font-display text-3xl font-extrabold">{ar ? "المعلمون المتاحون على المنصة" : "Teachers on the platform"}</h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          {ar
            ? "اختر المادة، ثم المعلم المناسب، واضغط «اطلب الانضمام». يصل طلبك للمعلم، وعند قبوله يضيفك لمجموعته وتظهر لك مادته فقط."
            : "Pick a subject, then a teacher, and tap “Request to join”. The teacher receives it, and once approved adds you to their group."}
        </p>

        <div role="tablist" className="mb-6 mt-6 flex flex-nowrap gap-2 overflow-x-auto border-b border-border">
          {tabs.map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTabSel(id)}
              className={"shrink-0 whitespace-nowrap rounded-t-xl px-4 py-3 text-sm font-bold transition-colors sm:px-5 " + (tab === id ? "border-b-2 border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}>
              {label}
            </button>
          ))}
        </div>

        <div className={tab === "teachers" ? "" : "hidden"}>
        <Button type="button" size="sm" variant="outline" className="sm:hidden" aria-expanded={showFilters} onClick={() => setShowFilters((v) => !v)}>
          {ar ? "تصفية وبحث" : "Filter & search"}{showFilters ? " ▲" : " ▼"}
        </Button>
        <div className={(showFilters ? "" : "hidden ") + "sm:block"}>
        <div className="mt-4 flex flex-wrap gap-2 sm:mt-0">
          <Button size="sm" variant={!subject ? "default" : "outline"} onClick={() => navigate({ search: {} })}>
            {ar ? "كل المواد" : "All subjects"}
          </Button>
          {catalog.data.map((s) => (
            <Button key={s.subject_key} size="sm" variant={subject === s.subject_key ? "default" : "outline"} onClick={() => navigate({ search: { subject: s.subject_key } })}>
              {ar ? s.name_ar : s.name_en}
            </Button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {([[null, ar ? "الكل" : "All"], ["online", ar ? "أونلاين" : "Online"], ["in_person", ar ? "حضوري" : "In person"], ["center", ar ? "سنتر" : "Center"]] as [TeacherMode | null, string][]).map(([m, label]) => (
            <Button key={String(m)} size="sm" variant={mode === m ? "default" : "outline"} onClick={() => setMode(m)}>{label}</Button>
          ))}
          <select aria-label={ar ? "المحافظة" : "Governorate"} className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={gov ?? ""} onChange={(e) => { setGov(e.target.value || null); setArea(null); setCenterKey(null); }}>
            <option value="">{ar ? "كل المحافظات" : "All governorates"}</option>
            {GOVERNORATES.map((g) => <option key={g.key} value={g.key}>{ar ? g.ar : g.en}</option>)}
          </select>
          {areas.length > 0 && (
            <select aria-label={ar ? "المنطقة" : "Area"} className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={area ?? ""} onChange={(e) => { setArea(e.target.value || null); setCenterKey(null); }}>
              <option value="">{ar ? "كل المناطق" : "All areas"}</option>
              {areas.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
        </div>

        <div className="mt-4 grid gap-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input className="h-9 w-48" maxLength={60} aria-label={ar ? "اسم المعلم" : "Teacher name"} placeholder={ar ? "اسم المعلم" : "Teacher name"} value={nameQ} onChange={(e) => setNameQ(e.target.value)} />
            <Input className="h-9 w-56" maxLength={60} aria-label={ar ? "مكان أو سنتر" : "Place or center"} placeholder={ar ? "مكان أو سنتر أو منطقة" : "Place, center or area"} value={placeQ} onChange={(e) => setPlaceQ(e.target.value)} />
            <select aria-label={ar ? "بعد الساعة" : "From hour"} className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={fromHour ?? ""} onChange={(e) => setFromHour(e.target.value === "" ? null : Number(e.target.value))}>
              <option value="">{ar ? "أي وقت" : "Any time"}</option>
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{ar ? `من ${hourText(h, true)} وبعده` : `From ${hourText(h, false)}`}</option>)}
            </select>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlyFree} onChange={(e) => setOnlyFree(e.target.checked)} />{ar ? "فيه أماكن فاضية" : "Has free seats"}</label>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={ar ? "الأيام" : "Days"}>
            {WEEK_ORDER.map((d) => <Button key={d} type="button" size="sm" variant={days.includes(d) ? "default" : "outline"} aria-pressed={days.includes(d)} onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}>{dayName(d, ar)}</Button>)}
          </div>
          {slotFilter && <div><Button type="button" size="sm" variant="ghost" onClick={() => { setNameQ(""); setPlaceQ(""); setDays([]); setFromHour(null); setOnlyFree(false); }}>{ar ? "مسح البحث" : "Clear search"}</Button></div>}
        </div>

        </div>

        {centerKey && (
          <p className="mt-4 text-sm">
            {ar ? "مفلتر بسنتر: " : "Filtered by center: "}<b>{centerGroups.find((g) => g.key === centerKey)?.name ?? centerKey}</b>{" "}
            <Button type="button" size="sm" variant="ghost" onClick={() => setCenterKey(null)}>{ar ? "إلغاء" : "Clear"}</Button>
          </p>
        )}

        <section className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {listings.isLoading ? (
            <p className="text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
          ) : shown.length === 0 ? (
            <p className="text-muted-foreground">
              {mode || gov || area || centerKey || slotFilter
                ? ar ? "لا يوجد معلمون يطابقون هذا الاختيار حاليًا." : "No teachers match this selection yet."
                : ar ? "لا يوجد معلمون متاحون لهذه المادة حاليًا." : "No teachers available for this subject yet."}
            </p>
          ) : (
            shown.map((l) => (
              <article key={l.teacher_id} className="surface flex h-full flex-col rounded-2xl p-5">
                <div className="flex items-center gap-3">
                  <TeacherPhoto path={l.photo_path} name={l.display_name} />
                  <div>
                    <h2 className="font-display text-lg font-bold">{l.display_name}</h2>
                    {l.grade_levels && <p className="text-xs text-muted-foreground">{l.grade_levels}</p>}
                  </div>
                </div>
                {l.bio && (() => {
                  const long = l.bio.length > 120;
                  const open = openBio.includes(l.teacher_id);
                  return <>
                    <p className={"mt-3 text-sm text-muted-foreground" + (long && !open ? " line-clamp-3" : "")}>{l.bio}</p>
                    {long && <button type="button" onClick={() => setOpenBio(open ? openBio.filter((id) => id !== l.teacher_id) : [...openBio, l.teacher_id])} className="mt-1 self-start text-xs font-semibold text-primary hover:underline">{open ? (ar ? "أقل" : "Show less") : (ar ? "المزيد" : "More")}</button>}
                  </>;
                })()}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {l.subjects.map((s) => (
                    <Badge key={s} variant="secondary">{subjectLabel(s, locale, catalog.data)}</Badge>
                  ))}
                </div>
                {counts.data && <p className="mt-2 text-xs text-muted-foreground">{studentCountText(counts.data.get(l.teacher_id), ar)}</p>}
                {(l.teaches_online || l.teaches_in_person || l.teaches_at_center) && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {l.teaches_online && <Badge>{ar ? "أونلاين" : "Online"}</Badge>}
                    {l.teaches_in_person && <Badge>{ar ? "حضوري" : "In person"}</Badge>}
                    {l.teaches_at_center && <Badge>{ar ? "سنتر" : "Center"}</Badge>}
                  </div>
                )}
                {(() => {
                  const mine = resolvedLinks.filter((c) => c.teacher_id === l.teacher_id);
                  if (mine.length === 0) return null;
                  return (
                    <ul className="mt-3 space-y-2 text-xs">
                      {mine.map((c) => {
                        const full = centerByLinkId.get(c.id);
                        return (
                          <li key={c.id} className="break-words">
                            <b className="text-foreground">{c.name}</b>
                            {full && centerNeedsCheck(full) && (
                              <span className="ms-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">{ar ? "قيد التوثيق" : "Needs checking"}</span>
                            )}
                            <span className="mt-0.5 block text-muted-foreground">{c.address || (ar ? "العنوان لم يُكتب بعد" : "No address yet")}</span>
                            <span className="block text-muted-foreground">{centerPlaceLine(c, locale)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  );
                })()}
                {(() => {
                  const gs = found.get(l.teacher_id)?.groups ?? [];
                  if (!gs.length) return search.isSuccess ? <p className="mt-3 text-xs text-muted-foreground">{ar ? "لم يحدد مواعيده بعد" : "Schedule not set yet"}</p> : null;
                  const sum = groupSummary(gs);
                  const tc = found.get(l.teacher_id)?.centers ?? [];
                  const blocks: { key: string; title: string; sub: string; items: TeacherGroup[] }[] = [];
                  const online = gs.filter((g) => g.mode === "online");
                  const inPerson = gs.filter((g) => g.mode === "in_person");
                  if (online.length) blocks.push({ key: "online", title: ar ? "أونلاين" : "Online", sub: "", items: online });
                  if (inPerson.length) blocks.push({ key: "in_person", title: ar ? "حضوري" : "In person", sub: "", items: inPerson });
                  for (const cid of Array.from(new Set(gs.filter((g) => g.mode === "center").map((g) => g.center_id)))) {
                    const c = tc.find((x) => x.id === cid);
                    blocks.push({ key: `c:${cid}`, title: c?.name || (ar ? "سنتر" : "Center"), sub: c ? [c.address, c.area, governorateLabel(c.governorate ?? "", locale)].filter(Boolean).join(" · ") : "", items: gs.filter((g) => g.mode === "center" && g.center_id === cid) });
                  }
                  return (
                    <div className="mt-3 text-xs">
                      <p className="font-semibold text-foreground">{ar ? `${sum.count} ${sum.count === 1 ? "مجموعة" : "مجموعات"} · ${sum.freeSeats} مكان فاضي` : `${sum.count} group(s) · ${sum.freeSeats} free seat(s)`}</p>
                      <div className="mt-1 space-y-2">
                        {blocks.map((b) => (
                          <div key={b.key} className="rounded-md border border-border p-2">
                            <p className="break-words font-semibold text-foreground">{b.title}</p>
                            {b.sub && <p className="break-words text-muted-foreground">{b.sub}</p>}
                            <ul className="mt-1 space-y-1">
                              {b.items.map((g) => (
                                <li key={g.id} className="border-t border-border/60 pt-1">
                                  {g.label && <span className="font-semibold text-foreground">{g.label} · </span>}
                                  <span className="text-muted-foreground">{daysText(g.weekdays, ar)} · {hoursText(g.start_hour, g.end_hour, ar)}</span>
                                  <span className={"block " + (seatState(g) === "full" ? "font-semibold text-destructive" : "font-semibold text-green-600")}>{seatState(g) === "full" ? (ar ? "مكتمل" : "Full") : ar ? `${g.seats_free} مكان فاضي من ${g.seats_total}` : `${g.seats_free} free of ${g.seats_total}`}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                <div className="mt-auto pt-4">
                  {!user ? (
                    <Button asChild className="w-full"><Link to="/auth">{ar ? "سجّل الدخول لتقديم طلب" : "Sign in to request"}</Link></Button>
                  ) : (role === "teacher" && !teacherParent) || role === "admin" || l.teacher_id === user.id ? null : openFor === l.teacher_id ? (
                    <RequestForm listing={l} role={teacherParent ? "parent" : role} defaultSubject={subject} onDone={() => setOpenFor(null)} />
                  ) : (
                    <Button className="w-full" onClick={() => setOpenFor(l.teacher_id)}>
                      <Send className="size-4" /> {ar ? "اطلب الانضمام" : "Request to join"}
                    </Button>
                  )}
                </div>
              </article>
            ))
          )}
        </section>

        </div>

        <div className={tab === "centers" ? "" : "hidden"}>
        <CenterMapDialog center={mapCenter} onClose={() => setMapCenter(null)} />
        <section>
          <h2 className="font-display text-lg font-bold">{ar ? "دليل السناتر" : "Centers directory"}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            {ar
              ? "كل سنتر وعنوانه، وعدد المعلمين اللي بيدرّسوا فيه. اضغط على السنتر تشوف معلمينه، أو افتح العنوان على الخريطة."
              : "Every center with its address and how many teachers work there. Open a center to see its teachers, or open the address in maps."}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-64">
              <Input className="h-9" maxLength={60} aria-label={ar ? "بحث في السناتر" : "Search centers"} placeholder={ar ? "ابحث باسم السنتر أو المنطقة أو العنوان" : "Search by name, area or address"} value={centerQ} onChange={(event) => setCenterQ(event.target.value)} />
            </div>
            <select aria-label={ar ? "المحافظة" : "Governorate"} className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={gov ?? ""} onChange={(event) => { setGov(event.target.value || null); setArea(null); setCenterKey(null); }}>
              <option value="">{ar ? "كل المحافظات" : "All governorates"}</option>
              {GOVERNORATES.map((g) => <option key={g.key} value={g.key}>{ar ? g.ar : g.en}</option>)}
            </select>
            <select aria-label={ar ? "المنطقة" : "Area"} className="h-9 rounded-md border border-input bg-background px-2 text-sm" value={area ?? ""} onChange={(event) => { setArea(event.target.value || null); setCenterKey(null); }}>
              <option value="">{ar ? "كل المناطق" : "All areas"}</option>
              {listAreas((directory.data ?? []).map((center) => ({ id: center.id, teacher_id: "", name: center.name, address: center.address, governorate: center.governorate, area: center.area })), gov).map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant={!centerSubject ? "default" : "outline"} onClick={() => setCenterSubject(null)}>{ar ? "كل المواد" : "All subjects"}</Button>
            {catalog.data.map((item) => (
              <Button key={item.subject_key} size="sm" variant={centerSubject === item.subject_key ? "default" : "outline"} onClick={() => setCenterSubject(centerSubject === item.subject_key ? null : item.subject_key)}>
                {ar ? item.name_ar : item.name_en}
              </Button>
            ))}
          </div>

          {directory.isPending ? (
            <p className="mt-6 text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
          ) : directory.isError ? (
            <p role="alert" className="mt-6 text-destructive">{ar ? "تعذر تحميل السناتر" : "Could not load the centers"}</p>
          ) : visibleCenters.length === 0 ? (
            <p className="mt-6 text-muted-foreground">{ar ? "لا توجد سناتر مطابقة لهذا الاختيار." : "No centers match this selection."}</p>
          ) : (
            <>
              <p className="mt-4 text-sm text-muted-foreground">{ar ? `${visibleCenters.length} سنتر` : `${visibleCenters.length} center(s)`}</p>
              <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleCenters.map((center) => {
                  const key = centerKeyOf(center);
                  const teachers = teacherCounts.get(center.id) ?? [];
                  const selected = centerKey === key;
                  return (
                    <article key={center.id} className={`flex min-w-0 flex-col rounded-xl border p-3 text-sm ${selected ? "border-primary bg-primary/10" : "border-border"}`}>
                      <h3 className="flex flex-wrap items-center gap-2 break-words font-semibold">
                        {center.name}
                        {centerNeedsCheck(center) && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700">{ar ? "قيد التوثيق" : "Needs checking"}</span>
                        )}
                      </h3>
                      <p className="mt-1 break-words">{center.address || (ar ? "العنوان لم يُكتب بعد" : "No address yet")}</p>
                      <p className="mt-0.5 break-words text-xs text-muted-foreground">{centerPlaceLine(center, locale)}</p>
                      {!!center.subjects?.length && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {center.subjects.slice(0, 4).map((name) => <Badge key={name} variant="secondary">{name}</Badge>)}
                          {center.subjects.length > 4 && <Badge variant="outline">+{center.subjects.length - 4}</Badge>}
                        </div>
                      )}
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-3">
                        <Button size="sm" variant={selected ? "default" : "outline"} aria-pressed={selected} onClick={() => { if (selected) { setCenterKey(null); } else { setCenterKey(key); setTabSel("teachers"); } }}>
                          {teachers.length > 0 ? (ar ? `${teachers.length} معلم هنا` : `${teachers.length} teacher(s) here`) : ar ? "لا يوجد معلمون بعد" : "No teachers yet"}
                        </Button>
                        <Button size="sm" variant="ghost" className="text-xs font-semibold text-primary" onClick={() => setMapCenter(center)}>
                          {ar ? "افتح على الخريطة" : "Open in maps"}
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </section>
        </div>

        <div className={tab === "requests" ? "" : "hidden"}>
        {!!myRequests.data?.length && (
          <section>
            <h2 className="font-display text-xl font-bold">{ar ? "طلباتي" : "My requests"}</h2>
            <div className="surface mt-3 divide-y divide-border rounded-2xl">
              {myRequests.data.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
                  <span>
                    <b>{nameOf(r.teacher_id)}</b>
                    {r.subject && ` · ${subjectLabel(r.subject, locale, catalog.data)}`}
                    {r.student_name && ` · ${r.student_name}`}
                  </span>
                  <Badge variant={r.status === "approved" ? "default" : "outline"}>{statusLabel(r.status)}</Badge>
                </div>
              ))}
            </div>
          </section>
        )}
        {!myRequests.data?.length && <p className="text-muted-foreground">{ar ? "لا توجد طلبات بعد." : "No requests yet."}</p>}
        </div>
      </main>
    </div>
  );
}

function RequestForm({ listing, role, defaultSubject, onDone }: { listing: Listing; role?: string | undefined; defaultSubject?: string | undefined; onDone: () => void }) {
  const { locale } = useI18n();
  const catalog = useSuspenseQuery(publicSubjectsOptions);
  const ar = locale === "ar";
  const { user } = useSession();
  const qc = useQueryClient();
  const [subject, setSubject] = useState(defaultSubject && listing.subjects.includes(defaultSubject) ? defaultSubject : listing.subjects[0] ?? "");
  const [message, setMessage] = useState("");
  const [childId, setChildId] = useState("");
  const isParent = role === "parent";

  const children = useQuery({
    queryKey: ["my-children-list"],
    enabled: isParent,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("list_my_children");
      if (error) throw error;
      return data ?? [];
    },
  });

  const send = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error(ar ? "سجّل الدخول أولًا" : "Sign in first");
      const studentId = isParent ? childId : user.id;
      if (!studentId) throw new Error(ar ? "اختر الابن أولًا" : "Choose a child first");
      const { error } = await supabase.from("join_requests").insert({
        teacher_id: listing.teacher_id,
        student_id: studentId,
        requested_by: user.id,
        subject: subject || null,
        message: message.trim() || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(ar ? "تم إرسال الطلب للمعلم" : "Request sent to the teacher");
      qc.invalidateQueries({ queryKey: ["my-join-requests"] });
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const selectCls = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm";
  return (
    <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      {isParent && (
        children.data?.length ? (
          <select className={selectCls} value={childId} onChange={(e) => setChildId(e.target.value)} required>
            <option value="">{ar ? "اختر الابن" : "Choose child"}</option>
            {children.data.map((c) => <option key={c.student_id} value={c.student_id}>{c.full_name || c.email}</option>)}
          </select>
        ) : (
          <p className="text-xs text-muted-foreground">{ar ? "اربط حساب ابنك أولًا من لوحة ولي الأمر." : "Link your child first from the parent dashboard."}</p>
        )
      )}
      {listing.subjects.length > 0 && (
        <select className={selectCls} value={subject} onChange={(e) => setSubject(e.target.value)}>
          {listing.subjects.map((s) => <option key={s} value={s}>{subjectLabel(s, locale, catalog.data)}</option>)}
        </select>
      )}
      <Textarea rows={2} placeholder={ar ? "رسالة للمعلم (اختياري): الصف، المدرسة…" : "Message (optional): grade, school…"} value={message} onChange={(e) => setMessage(e.target.value)} />
      <div className="flex gap-2">
        <Button type="submit" className="flex-1" disabled={send.isPending}>{ar ? "إرسال الطلب" : "Send request"}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>{ar ? "إلغاء" : "Cancel"}</Button>
      </div>
    </form>
  );
}
