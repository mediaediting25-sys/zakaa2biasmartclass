import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Inbox, Megaphone } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { TeacherPhoto } from "./TeacherPhoto";
import { TeacherGroupsManager } from "./TeacherGroupsManager";
import { subjectLabel } from "@/lib/subjects";
import { publicSubjectsOptions } from "@/lib/subject-catalog";
import { GOVERNORATES, governorateLabel } from "@/lib/teacher-directory";
import { CenterMapDialog, type MapCenter } from "@/components/CenterMapDialog";
import { centerAreas, centerMatchesQuery, centerNeedsCheck, centerPlaceLine, centersOfTeacher, publicCentersOptions, untyped } from "@/lib/center-catalog";
import { teacherAddCenter, teacherLinkCenter, teacherUnlinkCenter } from "@/lib/centers.functions";

const MAX_CENTERS = 10;

const GRADE_GROUPS: { title: [string, string]; items: [string, string][] }[] = [
  { title: ["رياض الأطفال", "Kindergarten"], items: [["KG1", "KG1"], ["KG2", "KG2"]] },
  { title: ["الابتدائي", "Primary"], items: [["الصف الأول الابتدائي", "Primary 1"], ["الصف الثاني الابتدائي", "Primary 2"], ["الصف الثالث الابتدائي", "Primary 3"], ["الصف الرابع الابتدائي", "Primary 4"], ["الصف الخامس الابتدائي", "Primary 5"], ["الصف السادس الابتدائي", "Primary 6"]] },
  { title: ["الإعدادي", "Preparatory"], items: [["الصف الأول الإعدادي", "Prep 1"], ["الصف الثاني الإعدادي", "Prep 2"], ["الصف الثالث الإعدادي", "Prep 3"]] },
  { title: ["الثانوي", "Secondary"], items: [["الصف الأول الثانوي", "Secondary 1"], ["الصف الثاني الثانوي", "Secondary 2"], ["الصف الثالث الثانوي", "Secondary 3"]] },
];
const GRADE_LABELS = GRADE_GROUPS.flatMap((g) => g.items.map((i) => i[0]));
const gradeTokens = (v: string) => v.split(/[,،·]/).map((x) => x.trim()).filter(Boolean);

export function TeacherDirectoryPanel({ userId, courses, coursesTab }: { userId: string; courses: { id: string; title: string }[]; coursesTab?: ReactNode }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const catalog = useQuery(publicSubjectsOptions);
  const [centersWanted, setCentersWanted] = useState(false);
const catalogCenters = useQuery({ ...publicCentersOptions, enabled: centersWanted });

  const listing = useQuery({
    queryKey: ["my-listing", userId],
    queryFn: async () => {
      const { data, error } = await supabase.from("teacher_listings").select("*").eq("teacher_id", userId).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const requests = useQuery({
    queryKey: ["teacher-join-requests", userId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("join_requests")
        .select("id, student_name, subject, message, status, created_at")
        .eq("teacher_id", userId)
        .eq("status", "pending")
        .order("created_at");
      if (error) throw error;
      return data ?? [];
    },
  });

  const centers = useQuery({
    queryKey: ["my-centers", userId],
    enabled: !!listing.data,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("teacher_centers")
        .select("id, center_id, name, address, governorate, area")
        .eq("teacher_id", userId)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as { id: string; center_id: string | null; name: string; address: string; governorate: string; area: string }[];
    },
  });

  /** What each link points at, resolved against the directory, so a name and an address always come from the center itself. */
  const myCenters = centersOfTeacher(
    catalogCenters.data ?? [],
    (centers.data ?? []).map((row) => ({ ...row, teacher_id: userId })),
    userId,
  );

  const linkCenterFn = useServerFn(teacherLinkCenter);
  const addCenterFn = useServerFn(teacherAddCenter);
  const unlinkCenterFn = useServerFn(teacherUnlinkCenter);

  const refreshCenters = () => {
    qc.invalidateQueries({ queryKey: ["my-centers"] });
    qc.invalidateQueries({ queryKey: ["teacher-centers"] });
    qc.invalidateQueries({ queryKey: ["public-centers"] });
    qc.invalidateQueries({ queryKey: ["center-directory"] });
  };

  const centerErrorText = (error: Error) =>
    error.message === "center_limit"
      ? ar ? "الحد الأقصى ١٠ سناتر" : "Up to 10 centers"
      : error.message === "daily_limit"
        ? ar ? "وصلت للحد اليومي لإضافة سناتر جديدة (٥). جرّب غدًا." : "Daily limit for new centers reached (5). Try tomorrow."
        : error.message === "already_linked"
          ? ar ? "هذا السنتر مضاف عندك بالفعل" : "That center is already on your card"
          : error.message === "center_hidden"
            ? ar ? "هذا السنتر غير متاح حاليًا. تواصل مع الإدارة." : "That center is not available right now. Contact the admins."
            : error.message === "duplicate_name"
              ? ar ? "الاسم مستخدم بالفعل في نفس المنطقة. اختاره من القائمة بدل إضافته." : "That name is already used in the same area. Pick it from the list instead."
              : error.message === "invalid_governorate"
                ? ar ? "اختر المحافظة" : "Choose the governorate"
                : ar ? "تعذرت إضافة السنتر؛ حاول مرة أخرى" : "Could not add the center, try again";

  const linkCenter = useMutation({
    mutationFn: async () => {
      if (!chosenId) throw new Error(ar ? "اختر السنتر من القائمة" : "Choose a center from the list");
      return linkCenterFn({ data: { centerId: chosenId } });
    },
    onSuccess: () => {
      setChosenId("");
      refreshCenters();
      toast.success(ar ? "تمت إضافة السنتر" : "Center added");
    },
    onError: (error: Error) => toast.error(centerErrorText(error)),
  });

  const addNewCenter = useMutation({
    mutationFn: async () => {
      if (!nGov) throw new Error(ar ? "اختر المحافظة" : "Choose the governorate");
      if (!nName.trim()) throw new Error(ar ? "اكتب اسم السنتر" : "Enter the center name");
      if (!nArea.trim()) throw new Error(ar ? "اكتب المنطقة" : "Enter the area");
      if (!nAddress.trim()) throw new Error(ar ? "اكتب عنوان السنتر" : "Enter the center address");
      return addCenterFn({ data: { name: nName, governorate: nGov, area: nArea, address: nAddress, phone: nPhone } });
    },
    onSuccess: () => {
      setNName("");
      setNArea("");
      setNAddress("");
      setNPhone("");
      setNewOpen(false);
      refreshCenters();
      toast.success(ar ? "تمت إضافة السنتر وسيظهر في الدليل فورًا" : "Center added and it shows in the directory right away");
    },
    onError: (error: Error) => toast.error(centerErrorText(error)),
  });

  const removeCenter = useMutation({
    mutationFn: async (id: string) => unlinkCenterFn({ data: { id } }),
    onSuccess: () => {
      refreshCenters();
      toast.success(ar ? "تم حذف السنتر من بطاقتك" : "Removed from your card");
    },
    onError: (error: Error) => toast.error(centerErrorText(error)),
  });

  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [grades, setGrades] = useState("");
  const [subjects, setSubjects] = useState<string[]>([]);
  const [listed, setListed] = useState(true);
  const [online, setOnline] = useState(false);
  const [inPerson, setInPerson] = useState(false);
  const [atCenter, setAtCenter] = useState(false);
  const [chosenId, setChosenId] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [nName, setNName] = useState("");
  const [nArea, setNArea] = useState("");
  const [nAddress, setNAddress] = useState("");
  const [nPhone, setNPhone] = useState("");
  const [nGov, setNGov] = useState("");
  const [pickGov, setPickGov] = useState("");
  const [pickArea, setPickArea] = useState("");
  const [pickQuery, setPickQuery] = useState("");
  const [pick, setPick] = useState<Record<string, string>>({});
  const [mapCenter, setMapCenter] = useState<MapCenter | null>(null);

  useEffect(() => {
    if (!listing.data) return;
    setPhotoPath(listing.data.photo_path);
    setName(listing.data.display_name);
    setBio(listing.data.bio ?? "");
    setGrades(listing.data.grade_levels ?? "");
    setSubjects(listing.data.subjects ?? []);
    setListed(listing.data.is_listed);
    setOnline(listing.data.teaches_online);
    setInPerson(listing.data.teaches_in_person);
    setAtCenter(listing.data.teaches_at_center);
  }, [listing.data]);

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("teacher_listings").upsert({
        teacher_id: userId, display_name: name.trim(), bio: bio.trim() || null,
        grade_levels: grades.trim() || null, subjects, is_listed: listed, photo_path: photoPath,
        teaches_online: online, teaches_in_person: inPerson, teaches_at_center: atCenter,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(ar ? "تم حفظ ملفك في دليل المعلمين" : "Directory profile saved"); qc.invalidateQueries({ queryKey: ["my-listing"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const uploadPhoto = useMutation({
    mutationFn: async (file: File) => {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error(ar ? "اختر صورة JPG أو PNG أو WebP حتى 5 ميغابايت" : "Choose JPG, PNG or WebP up to 5 MB");
      const extension = file.type === "image/jpeg" ? "jpg" : file.type === "image/png" ? "png" : "webp";
      const path = `${userId}/${crypto.randomUUID()}.${extension}`;
      const { error } = await supabase.storage.from("teacher-avatars").upload(path, file, { contentType: file.type });
      if (error) throw error;
      return path;
    },
    onSuccess: path => setPhotoPath(path),
    onError: (e: Error) => toast.error(e.message),
  });

  const decide = useMutation({
    mutationFn: async ({ id, approve }: { id: string; approve: boolean }) => {
      const courseId = pick[id];
      if (approve && !courseId) throw new Error(ar ? "اختر المقرر الذي سيُضاف إليه الطالب" : "Choose a course first");
      const { error } = await supabase.rpc("decide_join_request", { _request_id: id, _approve: approve, _course_id: courseId ?? (null as unknown as string) });
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      toast.success(v.approve ? (ar ? "تمت إضافة الطالب للمقرر" : "Student added to the course") : ar ? "تم رفض الطلب" : "Request declined");
      qc.invalidateQueries({ queryKey: ["teacher-join-requests"] });
      qc.invalidateQueries({ queryKey: ["teacher-dashboard"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const myGroups = useQuery({
    queryKey: ["my-groups", userId],
    queryFn: async () => {
      const { data, error } = await untyped.from("teacher_groups").select("id, mode, center_id, group_label, weekdays, start_hour, end_hour, seats_total, seats_free").eq("teacher_id", userId).order("created_at");
      if (error) throw error;
      return ((data ?? []) as any[]).map((g) => ({ ...g, label: g.group_label, weekdays: (g.weekdays ?? []) as number[] }));
    },
  });
  const [tabSel, setTabSel] = useState<"courses" | "requests" | "profile" | "centers" | "groups" | null>(null);
  const tab = tabSel ?? (requests.data?.length ? "requests" : "courses");
  const tabs: { id: "courses" | "requests" | "profile" | "centers" | "groups"; label: string }[] = [
    { id: "courses", label: ar ? "مقرراتي" : "My courses" },
    { id: "requests", label: ar ? "طلبات الانضمام" : "Join requests" },
    { id: "profile", label: ar ? "ملفي" : "My profile" },
    { id: "centers", label: ar ? "السناتر" : "Centers" },
    { id: "groups", label: ar ? "مجموعاتي ومواعيدي" : "My groups and schedule" },
  ];
  const show = (id: string) => (tab === id ? "" : "hidden");
  useEffect(() => { if (tab === "centers") setCentersWanted(true); }, [tab]);
  return (
    <div className="mt-2">
      {myGroups.isSuccess && myGroups.data.length === 0 && tab !== "groups" && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/10 p-3 text-sm">
          <span>{ar ? "أضف مواعيدك (الأيام والساعات والأماكن) ليراها الطلاب والزوار في بطاقتك." : "Add your schedule (days, hours, places) so students and visitors see it on your card."}</span>
          <Button type="button" size="sm" onClick={() => setTabSel("groups")}>{ar ? "إضافة المواعيد" : "Add schedule"}</Button>
        </div>
      )}
      <div role="tablist" className="mb-6 flex flex-nowrap gap-2 overflow-x-auto border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTabSel(t.id)}
            className={"shrink-0 whitespace-nowrap rounded-t-xl px-4 py-3 text-sm font-bold transition-colors sm:px-5 " + (tab === t.id ? "border-b-2 border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}
          >
            {t.label}
            {t.id === "requests" && !!requests.data?.length && <Badge className="ms-2">{requests.data.length}</Badge>}
          </button>
        ))}
      </div>

      <div className={show("courses")}>{coursesTab}</div>

      <div className={show("requests")}>
      <section className="surface rounded-2xl p-5">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <Inbox className="size-5 text-primary" /> {ar ? "طلبات الانضمام" : "Join requests"}
          {!!requests.data?.length && <Badge>{requests.data.length}</Badge>}
        </h2>
        {!requests.data?.length ? (
          <p className="mt-3 text-sm text-muted-foreground">{ar ? "لا توجد طلبات جديدة." : "No new requests."}</p>
        ) : (
          <div className="mt-3 divide-y divide-border">
            {requests.data.map((r) => (
              <div key={r.id} className="join-request-row grid gap-2 py-3 text-sm">
                <div>
                  <b>{r.student_name || (ar ? "طالب" : "Student")}</b>
                  {r.subject && <span className="text-muted-foreground"> · {subjectLabel(r.subject, locale, catalog.data)}</span>}
                </div>
                {r.message && <p className="text-muted-foreground">{r.message}</p>}
                <div className="flex flex-wrap gap-2">
                  <select className="h-9 flex-1 rounded-md border border-input bg-background px-2 text-sm" value={pick[r.id] ?? ""} onChange={(e) => setPick({ ...pick, [r.id]: e.target.value })}>
                    <option value="">{ar ? "أضفه إلى مقرر…" : "Add to course…"}</option>
                    {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                  </select>
                  <Button size="sm" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: true })}>{ar ? "قبول" : "Accept"}</Button>
                  <Button size="sm" variant="outline" disabled={decide.isPending} onClick={() => decide.mutate({ id: r.id, approve: false })}>{ar ? "رفض" : "Decline"}</Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      </div>

      <div className={show("profile")}>
      <form className="surface grid gap-3 rounded-2xl p-5" onSubmit={(e) => { e.preventDefault(); if (name.trim()) save.mutate(); }}>
        <h2 className="flex items-center gap-2 font-display text-xl font-bold">
          <Megaphone className="size-5 text-primary" /> {ar ? "ملفي في دليل المعلمين" : "My directory profile"}
        </h2>
        <p className="text-xs text-muted-foreground">{ar ? "يظهر للطلاب وأولياء الأمور في صفحة «المعلمون» ليطلبوا الانضمام إليك." : "Shown on the Teachers page so students and parents can request to join."}</p>
        <div className="flex flex-wrap items-center gap-3">
          <TeacherPhoto path={photoPath} name={name} />
          <label className="grid gap-2 text-sm">{ar ? "صورة المعلم" : "Teacher photo"}<Input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadPhoto.isPending} onChange={e => { const file = e.target.files?.[0]; if (file) uploadPhoto.mutate(file); e.target.value = ""; }} /></label>
          {photoPath && <Button type="button" variant="outline" onClick={() => setPhotoPath(null)}>{ar ? "إزالة الصورة" : "Remove photo"}</Button>}
        </div>
        <Input placeholder={ar ? "الاسم الظاهر" : "Display name"} value={name} onChange={(e) => setName(e.target.value)} required />
        <fieldset className="grid gap-2 text-sm">
          <legend className="mb-1 font-semibold">{ar ? "المراحل والصفوف التي أدرّسها" : "Grades I teach"}</legend>
          {(() => {
            const toks = gradeTokens(grades);
            const picked = GRADE_LABELS.filter((l) => toks.includes(l));
            const legacy = toks.filter((t) => !GRADE_LABELS.includes(t));
            const write = (nextPicked: string[], nextLegacy: string[]) => setGrades([...GRADE_LABELS.filter((l) => nextPicked.includes(l)), ...nextLegacy].join("، "));
            return (
              <>
                {GRADE_GROUPS.map((g) => (
                  <div key={g.title[0]} className="flex flex-wrap items-center gap-2">
                    <span className="w-28 shrink-0 text-xs text-muted-foreground">{ar ? g.title[0] : g.title[1]}</span>
                    {g.items.map(([label, en]) => {
                      const on = picked.includes(label);
                      return <Button key={label} type="button" size="sm" variant={on ? "default" : "outline"} aria-pressed={on} onClick={() => write(on ? picked.filter((x) => x !== label) : [...picked, label], legacy)}>{ar ? label.replace("الصف ", "") : en}</Button>;
                    })}
                  </div>
                ))}
                {legacy.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {ar ? "نص قديم محفوظ: " : "Older text kept: "}<b>{legacy.join("، ")}</b>{" "}
                    <Button type="button" size="sm" variant="ghost" onClick={() => write(picked, [])}>{ar ? "مسح" : "Clear"}</Button>
                  </p>
                )}
              </>
            );
          })()}
        </fieldset>
        <Textarea rows={2} placeholder={ar ? "نبذة قصيرة عنك" : "Short bio"} value={bio} onChange={(e) => setBio(e.target.value)} />
        <div className="flex flex-wrap gap-1.5">
          {(catalog.data ?? []).map((s) => {
            const on = subjects.includes(s.subject_key);
            return (
              <Button key={s.subject_key} type="button" size="sm" variant={on ? "default" : "outline"} onClick={() => setSubjects(on ? subjects.filter((x) => x !== s.subject_key) : [...subjects, s.subject_key])}>
                {ar ? s.name_ar : s.name_en}
              </Button>
            );
          })}
        </div>
        <fieldset className="grid gap-1.5 text-sm">
          <legend className="mb-1 font-semibold">{ar ? "أقدّم الدروس" : "I teach"}</legend>
          <label className="flex items-center gap-2"><input type="checkbox" checked={online} onChange={(e) => setOnline(e.target.checked)} />{ar ? "أونلاين" : "Online"}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={inPerson} onChange={(e) => setInPerson(e.target.checked)} />{ar ? "حضوري" : "In person"}</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={atCenter} onChange={(e) => setAtCenter(e.target.checked)} />{ar ? "في سنتر" : "At a center"}</label>
        </fieldset>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={listed} onChange={(e) => setListed(e.target.checked)} />
          {ar ? "اظهر في دليل المعلمين" : "Show me in the directory"}
        </label>
        <Button type="submit" disabled={save.isPending || uploadPhoto.isPending}>{ar ? "حفظ" : "Save"}</Button>
      </form>
      </div>

      <div className={show("centers")}>
      <section className="surface grid content-start gap-4 rounded-2xl p-5">
        <div>
          <h2 className="font-display text-xl font-bold">{ar ? "السناتر التي أعمل بها" : "Centers I work at"}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {ar
              ? "تختار السنتر من دليل السناتر، فيظهر اسمه وعنوانه للطلاب على بطاقتك وفي صفحة «السناتر». العنوان يظهر في سطر مستقل حتى يُقرأ بسهولة."
              : "You pick the center from the directory, so its name and address show to students on your card and on the centers page. The address gets its own line so it stays readable."}
          </p>
        </div>

        {!listing.data ? (
          <p className="text-sm text-muted-foreground">{ar ? "احفظ ملفك أولًا ثم أضف السناتر." : "Save your profile first, then add centers."}</p>
        ) : (
          <>
            {myCenters.length > 0 && (
              <ul className="grid gap-2">
                {myCenters.map((center) => {
                  const linkRow = (centers.data ?? []).find((row) => row.center_id === center.id);
                  return (
                    <li key={center.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-border p-3 text-sm">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          {center.name}
                          {centerNeedsCheck(center) && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700">{ar ? "قيد التوثيق" : "Needs checking"}</span>}
                        </p>
                        <p className="mt-1 break-words">{center.address || (ar ? "العنوان لم يُكتب بعد" : "No address yet")}</p>
                        <p className="mt-0.5 break-words text-xs text-muted-foreground">
                          {centerPlaceLine(center, locale)}
                          {" · "}
                          <button type="button" onClick={() => setMapCenter(center)} className="text-primary underline">{ar ? "افتح على الخريطة" : "Open in maps"}</button>
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={removeCenter.isPending || !linkRow}
                        onClick={() => {
                          if (!linkRow) return;
                          if (window.confirm(ar ? "حذف هذا السنتر من بطاقتك؟" : "Remove this center from your card?")) removeCenter.mutate(linkRow.id);
                        }}
                      >
                        {ar ? "حذف" : "Remove"}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}

            {myCenters.length >= MAX_CENTERS && <p className="text-sm text-amber-700">{ar ? `وصلت للحد الأقصى (${MAX_CENTERS} سناتر).` : `You have reached the maximum (${MAX_CENTERS} centers).`}</p>}

            {myCenters.length < MAX_CENTERS && (
              <div className="grid gap-2 rounded-xl border border-border p-3">
                <p className="text-sm font-semibold">{ar ? "أضف سنترًا من الدليل" : "Add a center from the directory"}</p>
                <Input placeholder={ar ? "ابحث بالاسم أو المنطقة أو العنوان" : "Search by name, area or address"} maxLength={60} value={pickQuery} onChange={(event) => { setPickQuery(event.target.value); setChosenId(""); }} />
                <div className="grid gap-2 sm:grid-cols-2">
                  <select aria-label={ar ? "المحافظة" : "Governorate"} className="h-10 rounded-md border border-input bg-background px-2 text-sm" value={pickGov} onChange={(event) => { setPickGov(event.target.value); setPickArea(""); setChosenId(""); }}>
                    <option value="">{ar ? "كل المحافظات" : "All governorates"}</option>
                    {GOVERNORATES.map((g) => <option key={g.key} value={g.key}>{ar ? g.ar : g.en}</option>)}
                  </select>
                  <select aria-label={ar ? "المنطقة" : "Area"} className="h-10 rounded-md border border-input bg-background px-2 text-sm" value={pickArea} disabled={!pickGov} onChange={(event) => { setPickArea(event.target.value); setChosenId(""); }}>
                    <option value="">{ar ? "كل المناطق" : "All areas"}</option>
                    {centerAreas(catalogCenters.data ?? [], pickGov).map((area) => <option key={area} value={area}>{area}</option>)}
                  </select>
                </div>

                {(() => {
                  const already = new Set(myCenters.map((center) => center.id));
                  const available = (catalogCenters.data ?? []).filter(
                    (center) => !already.has(center.id) && (!pickGov || center.governorate === pickGov) && (!pickArea || center.area === pickArea) && centerMatchesQuery(center, pickQuery),
                  );
                  if (catalogCenters.isPending) return <p role="status" className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>;
                  if (available.length === 0) return <p className="text-sm text-muted-foreground">{ar ? "لا يوجد سنتر مطابق. لو سنترك مش موجود أضفه من الأسفل." : "No matching center. If yours is missing, add it below."}</p>;
                  return (
                    <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border">
                      {available.slice(0, 30).map((center) => (
                        <li key={center.id}>
                          <button
                            type="button"
                            aria-pressed={chosenId === center.id}
                            onClick={() => setChosenId(center.id)}
                            className={"block w-full p-3 text-start text-sm " + (chosenId === center.id ? "bg-primary/10" : "hover:bg-muted/50")}
                          >
                            <span className="flex flex-wrap items-center gap-2 font-semibold">
                              {center.name}
                              {centerNeedsCheck(center) && <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700">{ar ? "قيد التوثيق" : "Needs checking"}</span>}
                            </span>
                            <span className="mt-1 block break-words">{center.address || (ar ? "بدون عنوان بعد" : "No address yet")}</span>
                            <span className="mt-0.5 block break-words text-xs text-muted-foreground">{centerPlaceLine(center, locale)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  );
                })()}

                <div>
                  <Button type="button" disabled={!chosenId || linkCenter.isPending} onClick={() => linkCenter.mutate()}>
                    {ar ? "أضف السنتر المختار" : "Add the selected center"}
                  </Button>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-border p-3">
              <Button type="button" variant="outline" onClick={() => setNewOpen(!newOpen)}>
                {ar ? "السنتر مش في القائمة؟ أضفه" : "Center not in the list? Add it"}
              </Button>
              {newOpen && (
                <div className="mt-3 grid gap-2">
                  <p className="text-xs text-muted-foreground">
                    {ar
                      ? "يُضاف السنتر ويظهر على بطاقتك وفي دليل السناتر فورًا، ويوضع عليه «قيد التوثيق» لحد ما تراجعه الإدارة. الحد ٥ سناتر جديدة يوميًا."
                      : "The center is added, shows on your card and in the directory right away, and carries «needs checking» until the admins review it. Limit: 5 new centers a day."}
                  </p>
                  <Input placeholder={ar ? "اسم السنتر" : "Center name"} maxLength={100} value={nName} onChange={(event) => setNName(event.target.value)} />
                  <select aria-label={ar ? "المحافظة" : "Governorate"} className="h-10 rounded-md border border-input bg-background px-2 text-sm" value={nGov} onChange={(event) => setNGov(event.target.value)}>
                    <option value="">{ar ? "المحافظة…" : "Governorate…"}</option>
                    {GOVERNORATES.map((g) => <option key={g.key} value={g.key}>{ar ? g.ar : g.en}</option>)}
                  </select>
                  <Input placeholder={ar ? "المنطقة (مثال: مدينة نصر)" : "Area (e.g. Nasr City)"} maxLength={100} value={nArea} onChange={(event) => setNArea(event.target.value)} />
                  <Input placeholder={ar ? "العنوان بالتفصيل (مطلوب)" : "Street address (required)"} maxLength={200} value={nAddress} onChange={(event) => setNAddress(event.target.value)} />
                  <Input placeholder={ar ? "هاتف السنتر (اختياري)" : "Center phone (optional)"} dir="ltr" maxLength={20} value={nPhone} onChange={(event) => setNPhone(event.target.value)} />
                  <div>
                    <Button type="button" disabled={addNewCenter.isPending} onClick={() => addNewCenter.mutate()}>
                      {ar ? "حفظ السنتر الجديد" : "Save the new center"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </section>
      </div>

      <CenterMapDialog center={mapCenter} onClose={() => setMapCenter(null)} />

      <div className={show("groups")}>
        {listing.data ? <TeacherGroupsManager userId={userId} centers={(centers.data ?? []).map((c) => ({ id: c.id, name: c.name }))} /> : <p className="surface rounded-2xl p-5 text-sm text-muted-foreground">{ar ? "احفظ ملفك أولًا من تبويب «ملفي» ثم أضف مجموعاتك." : "Save your profile first from the “My profile” tab, then add your groups."}</p>}
      </div>
    </div>
  );
}
