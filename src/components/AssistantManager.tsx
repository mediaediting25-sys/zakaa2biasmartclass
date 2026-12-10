import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Eye, EyeOff, History, ImageUp, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { untyped } from "@/lib/center-catalog";
import { formatDayTime } from "@/lib/date-format";
import { useI18n } from "@/lib/i18n";
import {
  ZEKO_NUMBER_PATTERN,
  zekoAudienceLabel,
  zekoAudiences,
  zekoUi,
  type ZekoAuditRow,
  type ZekoEntry,
} from "@/lib/assistant";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";

/** Splits a textarea into clean lines; the database stores each step and each wording as an array item. */
function lines(value: FormDataEntryValue | null) {
  return String(value ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * The picture is saved with the settings, not in a bucket, so it is cropped square and shrunk to
 * 256 pixels here: one small string that every visitor already has the right to read.
 */
async function shrinkImage(file: File, size = 256): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas");
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  return canvas.toDataURL("image/webp", 0.9);
}

function newSlug() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `zeko-${Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * Zeko's knowledge base: the support number, one card per question with its steps, and the audit
 * trail of who changed what. Lives inside the «النصوص والإعدادات» tab, so it needs no tab of its own.
 */
export function AssistantManager({ userId }: { userId: string }) {
  const { tr, locale } = useI18n();
  const t = zekoUi[locale];
  const qc = useQueryClient();
  const [editing, setEditing] = useState<ZekoEntry | "new" | null>(null);

  const entries = useQuery({
    queryKey: ["zeko-entries", userId],
    queryFn: async (): Promise<ZekoEntry[]> => {
      const { data, error } = await untyped
        .from("assistant_knowledge")
        .select("id, slug, audience, title_ar, title_en, questions_ar, questions_en, steps_ar, steps_en, screens, links, enabled, sort_order, updated_at")
        .order("sort_order")
        .order("title_ar");
      if (error) throw error;
      return (data ?? []) as ZekoEntry[];
    },
  });

  const settings = useQuery({
    queryKey: ["zeko-settings", userId],
    queryFn: async (): Promise<{ number: string; avatar: string }> => {
      const { data, error } = await untyped.from("platform_settings").select("support_whatsapp, assistant_avatar_url").eq("id", "public").maybeSingle();
      if (error) throw error;
      return { number: String(data?.support_whatsapp ?? ""), avatar: String(data?.assistant_avatar_url ?? "") };
    },
  });

  // The picture being saved right now, shown straight away; null means «what the database has».
  const [avatar, setAvatar] = useState<string | null>(null);

  const audit = useQuery({
    queryKey: ["zeko-audit", userId],
    queryFn: async (): Promise<ZekoAuditRow[]> => {
      const { data, error } = await untyped
        .from("assistant_knowledge_audit")
        .select("id, slug, action, actor_id, created_at")
        .order("created_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as ZekoAuditRow[];
    },
  });

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["zeko-entries"] }),
      qc.invalidateQueries({ queryKey: ["zeko-audit"] }),
    ]);
  };

  const saveNumber = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const value = String(new FormData(form).get("number") ?? "").trim();
      if (!ZEKO_NUMBER_PATTERN.test(value)) throw new Error(t.numberInvalid);
      const { error } = await untyped.from("platform_settings").upsert({ id: "public", support_whatsapp: value });
      if (error) throw error;
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["zeko-settings"] });
      toast.success(t.numberSaved);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const saveAvatar = useMutation({
    mutationFn: async (url: string) => {
      const { error } = await untyped.from("platform_settings").upsert({ id: "public", assistant_avatar_url: url });
      if (error) throw error;
    },
    onSuccess: async (_result, url) => {
      await qc.invalidateQueries({ queryKey: ["zeko-settings"] });
      setAvatar(null);
      toast.success(url ? t.avatarSaved : t.avatarRemoved);
    },
    onError: (error: Error) => {
      setAvatar(null);
      toast.error(error.message || t.saveFailed);
    },
  });

  async function pickAvatar(file: File) {
    if (!file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) {
      toast.error(t.avatarInvalid);
      return;
    }
    try {
      const dataUrl = await shrinkImage(file);
      setAvatar(dataUrl);
      saveAvatar.mutate(dataUrl);
    } catch {
      toast.error(t.avatarInvalid);
    }
  }

  const currentAvatar = avatar ?? settings.data?.avatar ?? "";

  const save = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const form$ = new FormData(form);
      const payload = {
        audience: form$.getAll("audience").map(String),
        title_ar: String(form$.get("title_ar") ?? "").trim(),
        title_en: String(form$.get("title_en") ?? "").trim(),
        questions_ar: lines(form$.get("questions_ar")),
        questions_en: lines(form$.get("questions_en")),
        steps_ar: lines(form$.get("steps_ar")),
        steps_en: lines(form$.get("steps_en")),
        screens: lines(form$.get("screens")),
        links: lines(form$.get("links")),
        enabled: form$.get("enabled") === "on",
        sort_order: Math.min(10000, Math.max(0, Number(form$.get("sort_order") ?? 100) || 100)),
      };
      if (payload.title_ar.length < 3) throw new Error(t.needTitle);
      if (!payload.questions_ar.length || !payload.steps_ar.length) throw new Error(t.needArabic);
      if (!payload.audience.length) throw new Error(t.audienceHint);
      const result = editing === "new" || !editing
        ? await untyped.from("assistant_knowledge").insert({ ...payload, slug: newSlug() })
        : await untyped.from("assistant_knowledge").update(payload).eq("id", editing.id);
      if (result.error) throw result.error;
    },
    onSuccess: async () => {
      setEditing(null);
      await refresh();
      toast.success(t.saved);
    },
    onError: (error: Error) => toast.error(error.message || t.saveFailed),
  });

  const toggle = useMutation({
    mutationFn: async (entry: ZekoEntry) => {
      const { error } = await untyped.from("assistant_knowledge").update({ enabled: !entry.enabled }).eq("id", entry.id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: () => toast.error(t.saveFailed),
  });

  const remove = useMutation({
    mutationFn: async (entry: ZekoEntry) => {
      const { error } = await untyped.from("assistant_knowledge").delete().eq("id", entry.id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: () => toast.error(t.saveFailed),
  });

  const actionLabel = { insert: t.actionInsert, update: t.actionUpdate, delete: t.actionDelete } as const;

  return <section aria-label={t.sectionTitle} className="space-y-8">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-xl font-bold"><Bot className="size-5 text-primary" />{t.sectionTitle}</h2>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t.sectionIntro}</p>
      </div>
    </div>

    <form key={settings.data?.number ?? "number"} className="surface max-w-2xl space-y-2 p-5" onSubmit={(e) => { e.preventDefault(); saveNumber.mutate(e.currentTarget); }}>
      <label className="block font-semibold" htmlFor="zeko-number">{t.numberLabel}</label>
      <div className="flex flex-wrap items-center gap-2">
        <Input id="zeko-number" name="number" dir="ltr" inputMode="tel" required defaultValue={settings.data?.number} className="min-w-0 flex-1 basis-full sm:basis-auto" />
        <Button type="submit" disabled={saveNumber.isPending} className="w-full sm:w-auto"><Save className="size-4" />{t.saveNumber}</Button>
      </div>
      <p className="text-sm text-muted-foreground">{t.numberHint}</p>
    </form>

    <form key={`avatar-${currentAvatar}`} className="surface max-w-2xl space-y-3 p-5" onSubmit={(event) => event.preventDefault()}>
      <div>
        <p className="font-semibold">{t.avatarLabel}</p>
        <p className="mt-1 text-sm text-muted-foreground">{t.avatarHint}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-full bg-primary/15 text-xl font-bold text-primary">
          {currentAvatar ? <img src={currentAvatar} alt="" className="size-full object-cover" /> : "ز"}
        </span>
        <label className={`inline-flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-semibold ${saveAvatar.isPending ? "opacity-60" : ""}`}>
          <ImageUp className="size-4" />{t.avatarSave}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={saveAvatar.isPending}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void pickAvatar(file);
            }}
          />
        </label>
        {currentAvatar && <Button type="button" variant="outline" className="text-destructive" disabled={saveAvatar.isPending} onClick={() => saveAvatar.mutate("")}>{t.avatarRemove}</Button>}
      </div>
      {!currentAvatar && <p className="text-sm text-muted-foreground">{t.avatarMissing}</p>}
    </form>

    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold">{t.entriesTitle}</h3>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t.entryIntro}</p>
        </div>
        <Button onClick={() => setEditing("new")}><Plus className="size-4" />{t.addEntry}</Button>
      </div>

      {entries.isPending ? <p role="status">{tr("جارٍ التحميل…")}</p>
        : entries.isError ? <p role="alert" className="text-destructive">{t.loadFailed}</p>
          : !entries.data.length ? <p className="text-muted-foreground">{t.noEntries}</p>
            : <div className="divide-y divide-border">{entries.data.map((entry) => <article key={entry.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
              <div className="min-w-0">
                <h4 className="break-words font-semibold">{locale === "ar" ? entry.title_ar : entry.title_en || entry.title_ar}</h4>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  {entry.audience.map((audience) => <span key={audience} className="rounded-full bg-primary/15 px-2 py-0.5 text-xs font-bold text-primary">{zekoAudienceLabel(locale, audience)}</span>)}
                  <span>{entry.steps_ar.length} {locale === "ar" ? "خطوة" : "steps"}</span>
                  <span className={entry.enabled ? "text-success" : ""}>{entry.enabled ? t.live : t.off}</span>
                  <span className="min-w-0 break-all font-mono text-xs" dir="ltr">{entry.slug}</span>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(entry)}><Pencil className="size-4" />{tr("تعديل")}</Button>
                <Button variant="outline" size="sm" disabled={toggle.isPending} onClick={() => {
                  if (entry.enabled && !window.confirm(t.confirmTurnOff)) return;
                  toggle.mutate(entry);
                }}>{entry.enabled ? <EyeOff className="size-4" /> : <Eye className="size-4" />}{entry.enabled ? t.turnOff : t.turnOn}</Button>
                <Button variant="outline" size="sm" className="text-destructive" disabled={remove.isPending} onClick={() => {
                  if (!window.confirm(t.confirmDelete)) return;
                  remove.mutate(entry);
                }}><Trash2 className="size-4" />{tr("حذف")}</Button>
              </div>
            </article>)}</div>}
    </div>

    <section aria-label={t.auditTitle} className="space-y-2">
      <h3 className="flex items-center gap-2 text-lg font-bold"><History className="size-5 text-primary" />{t.auditTitle}</h3>
      <p className="text-sm text-muted-foreground">{t.auditIntro}</p>
      {audit.isPending ? <p role="status">{tr("جارٍ التحميل…")}</p>
        : audit.isError ? <p role="alert" className="text-destructive">{t.loadFailed}</p>
          : !audit.data.length ? <p className="text-muted-foreground">{t.auditEmpty}</p>
            : <ul className="divide-y divide-border text-sm">{audit.data.map((row) => <li key={row.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2">
              <span className="font-semibold">{actionLabel[row.action] ?? row.action}</span>
              <span className="min-w-0 break-all font-mono text-xs" dir="ltr">{row.slug}</span>
              <span className="text-muted-foreground">{row.actor_id ? row.actor_id.slice(0, 8) : t.auditUnknownActor}</span>
              <span className="ms-auto text-muted-foreground" dir="ltr">{formatDayTime(row.created_at, locale === "ar")}</span>
            </li>)}</ul>}
    </section>

    <Dialog open={editing !== null} onOpenChange={(open) => { if (!open && !save.isPending) setEditing(null); }}>
      <DialogContent className="flex max-h-[85dvh] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="shrink-0 border-b border-border px-5 py-4 pr-12">
          <DialogTitle>{editing === "new" ? t.newEntry : t.editEntry}</DialogTitle>
          <DialogDescription>{t.entryIntro}</DialogDescription>
        </DialogHeader>
        {editing !== null && <form key={editing === "new" ? "new" : editing.id} className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); save.mutate(e.currentTarget); }}>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-5 py-4">
          <fieldset>
            <legend className="mb-2 font-semibold">{t.audienceLabel}</legend>
            <div className="flex flex-wrap gap-4">{zekoAudiences.map((audience) => <label key={audience} className="flex items-center gap-2 text-sm">
              <Checkbox name="audience" value={audience} defaultChecked={editing === "new" ? audience === "public" : editing.audience.includes(audience)} />
              <span>{zekoAudienceLabel(locale, audience)}</span>
            </label>)}</div>
            <p className="mt-1 text-sm text-muted-foreground">{t.audienceHint}</p>
          </fieldset>

          <label className="block">{t.titleAr}<Input name="title_ar" required minLength={3} maxLength={160} defaultValue={editing === "new" ? "" : editing.title_ar} /></label>
          <label className="block">{t.titleEn}<Input name="title_en" maxLength={160} dir="ltr" defaultValue={editing === "new" ? "" : editing.title_en} /></label>
          <label className="block">{t.questionsAr}<Textarea name="questions_ar" required rows={4} defaultValue={editing === "new" ? "" : editing.questions_ar.join("\n")} /></label>
          <label className="block">{t.questionsEn}<Textarea name="questions_en" rows={3} dir="ltr" defaultValue={editing === "new" ? "" : editing.questions_en.join("\n")} /></label>
          <label className="block">{t.stepsAr}<Textarea name="steps_ar" required rows={6} defaultValue={editing === "new" ? "" : editing.steps_ar.join("\n")} /></label>
          <label className="block">{t.stepsEn}<Textarea name="steps_en" rows={4} dir="ltr" defaultValue={editing === "new" ? "" : editing.steps_en.join("\n")} /></label>
          <p className="text-sm text-muted-foreground">{t.englishMissing}</p>
          <label className="block">{t.screens}<Textarea name="screens" rows={2} dir="ltr" defaultValue={editing === "new" ? "" : editing.screens.join("\n")} /></label>
          <label className="block">{t.links}<Textarea name="links" rows={2} dir="ltr" defaultValue={editing === "new" ? "" : editing.links.join("\n")} /></label>
          <div className="flex flex-wrap items-end gap-4">
            <label className="block">{t.sortOrder}<Input name="sort_order" type="number" min={0} max={10000} step={10} defaultValue={editing === "new" ? 100 : editing.sort_order} /></label>
            <label className="flex items-center gap-2"><Checkbox name="enabled" defaultChecked={editing === "new" ? false : editing.enabled} /><span>{t.enabledField}</span></label>
          </div>
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-5 py-3">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => setEditing(null)}>{tr("إلغاء")}</Button>
            <Button type="submit" disabled={save.isPending}><Save className="size-4" />{t.save}</Button>
          </div>
        </form>}
      </DialogContent>
    </Dialog>
  </section>;
}
