import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ExternalLink, FileQuestion, Presentation, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { untyped } from "@/lib/center-catalog";
import { GroupPublishDialog, groupPublishError, publishedToNames, useCourseGroups, useGroupPublications } from "./GroupPublish";
import { MAX_UPLOAD_BYTES } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

const BUCKET = "course-materials";
type Kind = "lesson" | "presentation" | "questions";
type Material = { id: string; kind: string; title: string; description: string | null; storage_path: string | null; file_name: string | null; link_url: string | null; status: string; created_at: string };

const KIND_LABEL: Record<Kind, string> = { lesson: "درس", presentation: "عرض تقديمي", questions: "أسئلة" };
const KIND_ICON = { lesson: BookOpen, presentation: Presentation, questions: FileQuestion };

function useMaterials(courseId: string) {
  return useQuery({
    queryKey: ["materials", courseId],
    queryFn: async () => {
      const { data, error } = await supabase.from("course_materials").select("id, kind, title, description, storage_path, file_name, link_url, status, created_at").eq("course_id", courseId).order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Material[];
    },
  });
}

type Viewer = { kind: "frame" | "image" | "video" | "audio"; src: string; external: string; note?: string };

export function embedUrl(raw: string): { src: string; known: boolean } {
  let u: URL;
  try { u = new URL(raw); } catch { return { src: raw, known: false }; }
  const host = u.hostname.replace(/^www\./, "");
  const seg = u.pathname.split("/").filter(Boolean);
  if (host === "youtu.be" && seg[0]) return { src: `https://www.youtube-nocookie.com/embed/${seg[0]}`, known: true };
  if (host === "youtube.com" || host === "m.youtube.com") {
    const id = u.searchParams.get("v") ?? (["shorts", "embed", "live"].includes(seg[0] ?? "") ? seg[1] : undefined);
    const list = u.searchParams.get("list");
    if (id) return { src: `https://www.youtube-nocookie.com/embed/${id}`, known: true };
    if (list && seg[0] === "playlist") return { src: `https://www.youtube-nocookie.com/embed/videoseries?list=${list}`, known: true };
  }
  if (host === "vimeo.com" && /^\d+$/.test(seg[0] ?? "")) return { src: `https://player.vimeo.com/video/${seg[0]}`, known: true };
  if (host === "docs.google.com") {
    const i = seg.indexOf("d");
    const id = i >= 0 ? seg[i + 1] : undefined;
    if (id && seg[0] === "presentation") return { src: `https://docs.google.com/presentation/d/${id}/embed?start=false&loop=false`, known: true };
    if (id && seg[0] === "document") return { src: `https://docs.google.com/document/d/${id}/preview`, known: true };
    if (id && seg[0] === "spreadsheets") return { src: `https://docs.google.com/spreadsheets/d/${id}/preview`, known: true };
  }
  if (host === "drive.google.com" && seg[0] === "file" && seg[1] === "d" && seg[2]) return { src: `https://drive.google.com/file/d/${seg[2]}/preview`, known: true };
  return { src: raw, known: false };
}

async function viewerFor(m: Material): Promise<Viewer | null> {
  if (m.link_url) {
    const e = embedUrl(m.link_url);
    return { kind: "frame", src: e.src, external: m.link_url, ...(e.known ? {} : { note: "link" }) };
  }
  if (!m.storage_path) return null;
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(m.storage_path, 600);
  if (error) { toast.error(error.message); return null; }
  const url = data.signedUrl;
  const name = (m.file_name ?? m.storage_path).toLowerCase();
  if (/\.(png|jpe?g|gif|webp|svg)$/.test(name)) return { kind: "image", src: url, external: url };
  if (/\.(mp4|webm|mov|m4v|ogv)$/.test(name)) return { kind: "video", src: url, external: url };
  if (/\.(mp3|wav|m4a|ogg|aac)$/.test(name)) return { kind: "audio", src: url, external: url };
  if (/\.pdf$/.test(name)) return { kind: "frame", src: url, external: url };
  if (/\.(pptx?|docx?|xlsx?)$/.test(name)) return { kind: "frame", src: `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`, external: url, note: "office" };
  return { kind: "frame", src: url, external: url };
}

function MaterialRow({ m, children }: { m: Material; children?: React.ReactNode }) {
  const { tr, locale } = useI18n();
  const ar = locale === "ar";
  const Icon = KIND_ICON[m.kind as Kind] ?? BookOpen;
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [opening, setOpening] = useState(false);
  const open = async () => {
    setOpening(true);
    try { setViewer(await viewerFor(m)); } finally { setOpening(false); }
  };
  return (
    <li className="material-row flex flex-wrap items-center gap-2 rounded-xl border border-border p-3">
      <Icon className="size-5 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{m.title}</p>
        {m.description && <p className="text-sm text-muted-foreground">{m.description}</p>}
      </div>
      <Badge variant="outline">{tr(KIND_LABEL[m.kind as Kind] ?? "درس")}</Badge>
      <Button size="sm" variant="outline" disabled={opening} onClick={open}><ExternalLink className="size-4" />{tr("فتح")}</Button>
      {children}
      <Dialog open={!!viewer} onOpenChange={(v) => { if (!v) setViewer(null); }}>
        <DialogContent className="flex h-[90vh] w-[95vw] max-w-5xl flex-col gap-3 p-4">
          <DialogHeader>
            <DialogTitle className="truncate pe-6">{m.title}</DialogTitle>
            <DialogDescription className="sr-only">{m.title}</DialogDescription>
          </DialogHeader>
          {viewer && (
            <>
              <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-border bg-black/5">
                {viewer.kind === "image" ? <img src={viewer.src} alt={m.title} className="mx-auto h-full w-full object-contain" />
                  : viewer.kind === "video" ? <video src={viewer.src} controls className="h-full w-full" />
                  : viewer.kind === "audio" ? <div className="grid h-full place-items-center p-6"><audio src={viewer.src} controls className="w-full" /></div>
                  : <iframe src={viewer.src} title={m.title} className="h-full w-full border-0" allow="fullscreen; autoplay; encrypted-media; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                <span>
                  {viewer.note === "link" ? (ar ? "لو الموقع مش بيظهر هنا، افتحه في تبويب جديد." : "If the site does not show here, open it in a new tab.")
                    : viewer.note === "office" ? (ar ? "لو الملف مش بيظهر، حمّله من الزر." : "If the file does not show, download it with the button.")
                    : ""}
                </span>
                <Button asChild size="sm" variant="outline">
                  <a href={viewer.external} target="_blank" rel="noopener noreferrer"><ExternalLink className="size-4" />{viewer.note === "office" ? (ar ? "تحميل الملف" : "Download file") : (ar ? "فتح في تبويب جديد" : "Open in new tab")}</a>
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </li>
  );
}

const TAB_ORDER: Kind[] = ["lesson", "presentation", "questions"];
const TAB_LABEL: Record<Kind, [string, string]> = { lesson: ["دروس", "Lessons"], presentation: ["عروض تقديمية", "Presentations"], questions: ["أسئلة", "Questions"] };

function MaterialTabs({ items, render }: { items: Material[]; render: (m: Material) => React.ReactNode }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const present = TAB_ORDER.filter((k) => items.some((m) => m.kind === k));
  const known = new Set<string>(TAB_ORDER);
  const other = items.filter((m) => !known.has(m.kind));
  const ids: string[] = other.length ? [...present, "other"] : present;
  const [sel, setSel] = useState<string | null>(null);
  const active = sel && ids.includes(sel) ? sel : ids[0];
  const inTab = (id: string) => (id === "other" ? other : items.filter((m) => m.kind === id));
  if (ids.length <= 1) return <ul className="space-y-2">{items.map(render)}</ul>;
  return (
    <div>
      <div role="tablist" className="mb-3 flex flex-nowrap gap-2 overflow-x-auto border-b border-border">
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={active === id}
            onClick={() => setSel(id)}
            className={"shrink-0 whitespace-nowrap rounded-t-xl px-4 py-2 text-sm font-bold transition-colors " + (active === id ? "border-b-2 border-primary bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground")}
          >
            {id === "other" ? (ar ? "أخرى" : "Other") : TAB_LABEL[id as Kind][ar ? 0 : 1]}
            <Badge variant="outline" className="ms-2">{inTab(id).length}</Badge>
          </button>
        ))}
      </div>
      {ids.map((id) => (
        <ul key={id} role="tabpanel" className={active === id ? "space-y-2" : "hidden"}>{inTab(id).map(render)}</ul>
      ))}
    </div>
  );
}

export function TeacherMaterialsPanel({ courseId }: { courseId: string }) {
  const { tr, message, locale } = useI18n();
  const qc = useQueryClient();
  const list = useMaterials(courseId);
  const groupsQ = useCourseGroups(courseId);
  const groups = groupsQ.data?.groups ?? [];
  // A material is published to groups like a question is: never while no group holds a student.
  const canPublish = groups.some((g) => g.students > 0);
  const pubs = useGroupPublications(courseId, groups.length > 0);
  const [picking, setPicking] = useState<{ id: string; title: string } | null>(null);
  const [kind, setKind] = useState<Kind>("lesson");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [link, setLink] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["materials", courseId] });

  const add = useMutation({
    mutationFn: async () => {
      if (!file && !link.trim()) throw new Error(tr("ارفع ملفًا أو أضف رابطًا"));
      if (link.trim() && !/^https:\/\//i.test(link.trim())) throw new Error(tr("الرابط يجب أن يبدأ بـ https://"));
      if (file && file.size > MAX_UPLOAD_BYTES) throw new Error(tr("الملف أكبر من 500 ميجابايت"));
      const id = crypto.randomUUID();
      let storage_path: string | null = null;
      if (file) {
        storage_path = `${courseId}/${id}/${file.name.replace(/[^\w.\-]+/g, "_")}`;
        // The database refuses a path outside this course's own folder; check here first for a clear error.
        if (!storage_path.startsWith(`${courseId}/`)) throw new Error(tr("مسار الملف لازم يكون داخل مجلد المقرر"));
        const up = await supabase.storage.from(BUCKET).upload(storage_path, file, { contentType: file.type || "application/octet-stream" });
        if (up.error) throw up.error;
      }
      const { error } = await supabase.from("course_materials").insert({ id, course_id: courseId, kind, title: title.trim(), description: description.trim() || null, storage_path, file_name: file?.name ?? null, mime_type: file?.type ?? null, size_bytes: file?.size ?? null, link_url: link.trim() || null });
      if (error) { if (storage_path) await supabase.storage.from(BUCKET).remove([storage_path]); throw error; }
    },
    onSuccess: () => { toast.success(tr("تمت الإضافة — انشرها ليراها الطلاب")); setTitle(""); setDescription(""); setLink(""); setFile(null); refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const publishTo = useMutation({
    mutationFn: async (a: { id: string; groupIds: string[] }) => {
      const { error } = await untyped.rpc("publish_item_to_groups", { _course_id: courseId, _item_type: "material", _item_id: a.id, _group_ids: a.groupIds });
      if (error) throw new Error(error.message);
      const { error: statusError } = await supabase.from("course_materials").update({ status: "published" }).eq("id", a.id);
      if (statusError) throw statusError;
    },
    onSuccess: (_r, a) => {
      const names = groups.filter((g) => a.groupIds.includes(g.id)).map((g) => g.name);
      if (names.length) toast.success(tr("منشور لمجموعة: {0}", names.join(locale === "ar" ? "، " : ", ")));
      refresh();
      qc.invalidateQueries({ queryKey: ["group-publications", courseId] });
    },
    onError: (e: Error) => toast.error(groupPublishError(message(e.message), locale === "ar")),
  });
  const unpublish = useMutation({
    mutationFn: async (m: Material) => {
      const ids = groups.map((g) => g.id);
      if (ids.length) {
        const { error } = await untyped.rpc("unpublish_item_from_groups", { _course_id: courseId, _item_type: "material", _item_id: m.id, _group_ids: ids });
        if (error) throw new Error(error.message);
      }
      const { error } = await supabase.from("course_materials").update({ status: "draft" }).eq("id", m.id);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ["group-publications", courseId] }); },
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const remove = useMutation({
    mutationFn: async (m: Material) => {
      if (m.storage_path) await supabase.storage.from(BUCKET).remove([m.storage_path]);
      const { error } = await supabase.from("course_materials").delete().eq("id", m.id);
      if (error) throw error;
    },
    onSuccess: refresh, onError: (e: Error) => toast.error(message(e.message)),
  });

  return (
    <section className="materials-panel surface mb-8 rounded-2xl p-5">
      <h2 className="mb-1 flex items-center gap-2 font-display text-lg font-bold"><Upload className="size-5 text-primary" />{tr("مواد خارجية للطلاب")}</h2>
      <p className="mb-3 text-sm text-muted-foreground">{tr("ارفع دروسًا أو عروضًا تقديمية أو أسئلة من عندك، ثم انشرها لتظهر لطلاب المقرر.")}</p>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <label className="text-sm">{tr("النوع")}
          <select className="h-10 w-full rounded-md border border-input bg-background px-3" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="lesson">{tr("درس")}</option><option value="presentation">{tr("عرض تقديمي")}</option><option value="questions">{tr("أسئلة")}</option>
          </select>
        </label>
        <label className="text-sm">{tr("العنوان")}<Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required /></label>
        <label className="text-sm sm:col-span-2">{tr("وصف (اختياري)")}<Input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /></label>
        <label
          className="material-upload text-sm sm:col-span-2"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); setFile(e.dataTransfer.files[0] ?? null); }}
        >
          {tr("ملف المادة للطلاب (PDF، PowerPoint، Word، صور، فيديو، صوت). تحليل المنهج بياخد PDF بس من قسم «ملفات المقرر» فوق.")}
          <span className="material-file-input">
            <Upload className="size-7 text-primary" aria-hidden="true" />
            <strong>{file?.name ?? tr("اسحب الملف هنا أو اضغط للاختيار")}</strong>
            <small>{tr("حتى 500 ميجابايت")}</small>
            <input className="sr-only" type="file" accept=".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,image/*,video/*,audio/*" disabled={add.isPending} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </span>
        </label>
        <label className="text-sm sm:col-span-2">{tr("أو رابط (يوتيوب، Google Slides…)")}<Input type="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} /></label>
        <div className="sm:col-span-2"><Button type="submit" disabled={add.isPending}>{add.isPending ? tr("جارٍ الرفع…") : tr("إضافة")}</Button></div>
      </form>
      <div className="mt-4">
        <MaterialTabs
          items={list.data ?? []}
          render={(m) => (
            <MaterialRow key={m.id} m={m}>
              <Badge variant={m.status === "published" ? "default" : "secondary"}>{m.status === "published" ? tr("منشور") : tr("مسودة")}</Badge>
              {m.status === "published" && publishedToNames(pubs.data, groups, m.id).length > 0 && (
                <span className="text-xs text-muted-foreground">{tr("منشور لمجموعة: {0}", publishedToNames(pubs.data, groups, m.id).join(locale === "ar" ? "، " : ", "))}</span>
              )}
              <Button size="sm" disabled={publishTo.isPending || unpublish.isPending || (m.status !== "published" && !canPublish)}
                title={m.status !== "published" && !canPublish ? tr("أنشئ مجموعة فيها طالب واحد على الأقل قبل النشر") : undefined}
                onClick={() => { if (m.status === "published") unpublish.mutate(m); else setPicking({ id: m.id, title: m.title }); }}>
                {m.status === "published" ? tr("إلغاء النشر") : tr("نشر للطلاب")}
              </Button>
              <Button size="icon" variant="ghost" aria-label={tr("حذف")} onClick={() => { if (confirm(tr("حذف هذه المادة؟"))) remove.mutate(m); }}><Trash2 className="size-4" /></Button>
            </MaterialRow>
          )}
        />
      </div>
      <GroupPublishDialog courseId={courseId} open={!!picking} onOpenChange={(v) => { if (!v) setPicking(null); }} itemLabel={picking?.title} busy={publishTo.isPending}
        onConfirm={(ids) => { if (picking) publishTo.mutate({ id: picking.id, groupIds: ids }); setPicking(null); }} />
    </section>
  );
}

export function StudentMaterials({ courseId }: { courseId: string }) {
  const { tr } = useI18n();
  const { data = [] } = useMaterials(courseId);
  if (!data.length) return null;
  return (
    <div className="mt-4">
      <h4 className="mb-2 text-sm font-semibold">{tr("مواد من المعلم")}</h4>
      <MaterialTabs items={data} render={(m) => <MaterialRow key={m.id} m={m} />} />
    </div>
  );
}
