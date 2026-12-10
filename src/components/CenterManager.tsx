import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BadgeCheck, Eye, EyeOff, FileUp, MapPin, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { untyped, type CatalogCenter } from "@/lib/center-catalog";
import { GOVERNORATES, governorateLabel } from "@/lib/teacher-directory";
import { adminRemoveCenter, adminSaveCenter, adminSetCenterActive, adminSetCenterVerified } from "@/lib/centers.functions";
import { CenterImportDialog } from "./CenterImportDialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";

type AdminCenter = CatalogCenter & {
  source?: string | null;
  source_url?: string | null;
  source_seen_on?: string | null;
  verified?: boolean | null;
  verified_at?: string | null;
  subjects?: string[] | null;
  phone?: string | null;
  import_batch?: string | null;
};

const SELECT = "id, name, governorate, area, address, active, added_by_teacher, created_at, source, source_url, source_seen_on, verified, verified_at, subjects, phone, import_batch";

/** Admins only: the whole directory, including what is hidden and what still needs checking. */
export function CenterManager({ userId }: { userId: string }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AdminCenter | "new" | null>(null);
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState<"all" | "unverified" | "verified" | "teacher" | "import">("all");
  const [merging, setMerging] = useState<AdminCenter | null>(null);
  const [mergeTo, setMergeTo] = useState("");
  const [importing, setImporting] = useState(false);

  const save = useServerFn(adminSaveCenter);
  const setVerified = useServerFn(adminSetCenterVerified);
  const setActive = useServerFn(adminSetCenterActive);
  const remove = useServerFn(adminRemoveCenter);

  const catalog = useQuery({
    queryKey: ["admin-centers", userId],
    queryFn: async (): Promise<AdminCenter[]> => {
      const { data, error } = await untyped.from("platform_centers").select(SELECT).order("name");
      if (error) throw error;
      return (data ?? []) as AdminCenter[];
    },
  });

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["admin-centers"] }),
      qc.invalidateQueries({ queryKey: ["public-centers"] }),
      qc.invalidateQueries({ queryKey: ["teacher-centers"] }),
      qc.invalidateQueries({ queryKey: ["my-centers"] }),
      qc.invalidateQueries({ queryKey: ["center-directory"] }),
    ]);
  };

  const failed = (error: Error) =>
    toast.error(
      error.message === "duplicate_name"
        ? ar ? "الاسم مستخدم بالفعل في نفس المحافظة والمنطقة. عدّل الاسم أو ادمج السنترين." : "That name is already used in the same governorate and area."
        : error.message === "has_links"
          ? ar ? "فيه معلمون مرتبطون بهذا السنتر. أخفِه أو ادمجه بدل حذفه." : "Teachers are linked to this center. Hide or merge it instead."
          : error.message === "forbidden"
            ? ar ? "هذه الصفحة للإدارة فقط" : "Admins only"
            : ar ? "تعذر الحفظ؛ حاول مرة أخرى" : "Could not save, try again",
    );

  const saveMutation = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const values = new FormData(form);
      const text = (key: string) => String(values.get(key) ?? "").trim();
      return save({
        data: {
          ...(editing && editing !== "new" ? { id: editing.id } : {}),
          name: text("name"),
          governorate: text("governorate"),
          area: text("area"),
          address: text("address"),
          subjects: text("subjects"),
          phone: text("phone"),
          sourceUrl: text("source_url"),
          sourceSeenOn: text("source_seen_on"),
        },
      });
    },
    onSuccess: async () => {
      setEditing(null);
      await refresh();
      toast.success(ar ? "تم حفظ السنتر" : "Center saved");
    },
    onError: failed,
  });

  const verifyMutation = useMutation({
    mutationFn: (center: AdminCenter) => setVerified({ data: { id: center.id, verified: !center.verified } }),
    onSuccess: async () => {
      await refresh();
      toast.success(ar ? "تم التحديث" : "Updated");
    },
    onError: failed,
  });

  const activeMutation = useMutation({
    mutationFn: (center: AdminCenter) => setActive({ data: { id: center.id, active: !center.active } }),
    onSuccess: async () => {
      await refresh();
      toast.success(ar ? "تم التحديث" : "Updated");
    },
    onError: failed,
  });

  const removeMutation = useMutation({
    mutationFn: (center: AdminCenter) => remove({ data: { id: center.id } }),
    onSuccess: async () => {
      await refresh();
      toast.success(ar ? "تم حذف السنتر" : "Center removed");
    },
    onError: failed,
  });

  const mergeMutation = useMutation({
    mutationFn: async () => {
      if (!merging || !mergeTo) throw new Error("Choose the center to keep");
      const { error } = await untyped.rpc("merge_platform_centers", { _from: merging.id, _to: mergeTo });
      if (error) throw new Error(error.message);
    },
    onSuccess: async () => {
      setMerging(null);
      setMergeTo("");
      await refresh();
      toast.success(ar ? "تم الدمج" : "Merged");
    },
    onError: failed,
  });

  const all = catalog.data ?? [];
  const counts = {
    all: all.length,
    unverified: all.filter((c) => !c.verified).length,
    verified: all.filter((c) => c.verified).length,
    teacher: all.filter((c) => c.source === "teacher").length,
    import: all.filter((c) => c.source === "import").length,
  };
  const term = filter.trim();
  const shown = all.filter((center) => {
    if (status === "unverified" && center.verified) return false;
    if (status === "verified" && !center.verified) return false;
    if (status === "teacher" && center.source !== "teacher") return false;
    if (status === "import" && center.source !== "import") return false;
    if (!term) return true;
    const haystack = [center.name, center.area, center.address, center.phone ?? "", ...(center.subjects ?? [])].join(" ");
    return haystack.includes(term);
  });

  const statusChips: { key: typeof status; label: string; tone?: string }[] = [
    { key: "all", label: `${ar ? "الكل" : "All"} ${counts.all}` },
    { key: "unverified", label: `${ar ? "قيد التوثيق" : "Needs checking"} ${counts.unverified}`, tone: "amber" },
    { key: "verified", label: `${ar ? "موثّق" : "Verified"} ${counts.verified}`, tone: "primary" },
    { key: "teacher", label: `${ar ? "أضافه معلم" : "Added by teachers"} ${counts.teacher}` },
    { key: "import", label: `${ar ? "مستورد" : "Imported"} ${counts.import}` },
  ];

  const sourceText = (center: AdminCenter) =>
    center.source === "teacher"
      ? ar ? "أضافه معلم" : "Added by a teacher"
      : center.source === "import"
        ? ar ? "مستورد" : "Imported"
        : ar ? "أدخلته الإدارة" : "Entered by the admin";

  return (
    <section aria-label={ar ? "إدارة السناتر" : "Manage centers"} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <MapPin className="size-5 text-primary" />
          {ar ? "إدارة السناتر" : "Manage centers"}
        </h2>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setImporting(true)}>
            <FileUp className="size-4" />
            {ar ? "استيراد من ملف" : "Import from a sheet"}
          </Button>
          <Button onClick={() => setEditing("new")}>
            <Plus className="size-4" />
            {ar ? "إضافة سنتر" : "Add center"}
          </Button>
        </div>
      </div>

      <p className="text-sm text-muted-foreground">
        {ar
          ? "كل سنتر نشط يظهر في دليل السناتر العامة وفي اختيار المعلمين. الشارة «قيد التوثيق» تعني أن أحدًا لم يراجع الاسم والعنوان بعد، ولا تمنع الظهور. إخفاء السنتر يزيله من الدليل والاختيار، ولا يحذف ارتباط المعلمين الحاليين."
          : "Every active center appears in the public directory and in the teacher picker. The «needs checking» badge means nobody has reviewed the name and address yet; it does not hide the center. Hiding removes it from the directory and the picker but keeps the links teachers already made."}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {statusChips.map((chip) => (
          <button
            key={chip.key}
            type="button"
            aria-pressed={status === chip.key}
            onClick={() => setStatus(chip.key)}
            className={
              "rounded-full border px-3 py-1 text-xs font-semibold " +
              (status === chip.key ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground")
            }
          >
            {chip.label}
          </button>
        ))}
      </div>

      <Input
        placeholder={ar ? "بحث بالاسم أو المنطقة أو العنوان أو الهاتف" : "Search by name, area, address or phone"}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
      />

      {catalog.isPending ? (
        <p role="status">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
      ) : catalog.isError ? (
        <p role="alert" className="text-destructive">{ar ? "تعذر تحميل السناتر" : "Could not load centers"}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">{ar ? "لا توجد سناتر في هذا الاختيار." : "No centers in this selection."}</p>
      ) : (
        <div className="divide-y divide-border">
          {shown.map((center) => (
            <article key={center.id} className="grid gap-2 py-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="flex flex-wrap items-center gap-2 break-words font-semibold">
                    {center.name}
                    {center.verified ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                        <BadgeCheck className="size-3" />
                        {ar ? "موثّق" : "Verified"}
                      </span>
                    ) : (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700">{ar ? "قيد التوثيق" : "Needs checking"}</span>
                    )}
                    {!center.active && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">{ar ? "مخفي" : "Hidden"}</span>}
                  </h3>
                  <p className="mt-1 break-words text-sm">{center.address || <span className="font-semibold text-amber-700">{ar ? "ناقص العنوان" : "No address yet"}</span>}</p>
                  <p className="mt-0.5 break-words text-xs text-muted-foreground">
                    {[center.area, governorateLabel(center.governorate, locale)].filter(Boolean).join(" · ")} · {sourceText(center)}
                  </p>
                  {!!center.subjects?.length && <p className="mt-0.5 break-words text-xs text-muted-foreground">{ar ? "المواد: " : "Subjects: "}{center.subjects.join("، ")}</p>}
                  {(center.phone || center.source_url) && (
                    <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                      {center.phone && <span dir="ltr">{center.phone}</span>}
                      {center.source_url && (
                        <a href={center.source_url} target="_blank" rel="noreferrer noopener" className="text-primary underline">
                          {ar ? "المصدر" : "Source"}{center.source_seen_on ? ` · ${center.source_seen_on}` : ""}
                        </a>
                      )}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => setEditing(center)}>
                    <Pencil className="size-4" />
                    {ar ? "تعديل" : "Edit"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={verifyMutation.isPending}
                    onClick={() => {
                      if (center.verified && !window.confirm(ar ? "إزالة التوثيق عن هذا السنتر؟" : "Remove verification from this center?")) return;
                      verifyMutation.mutate(center);
                    }}
                  >
                    <BadgeCheck className="size-4" />
                    {center.verified ? (ar ? "إلغاء التوثيق" : "Unverify") : ar ? "توثيق" : "Verify"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={activeMutation.isPending}
                    onClick={() => {
                      if (center.active && !window.confirm(ar ? "إخفاء هذا السنتر من الدليل والاختيار؟" : "Hide this center from the directory and the picker?")) return;
                      activeMutation.mutate(center);
                    }}
                  >
                    {center.active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    {center.active ? (ar ? "إخفاء" : "Hide") : ar ? "إظهار" : "Show"}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setMerging(center);
                      setMergeTo("");
                    }}
                  >
                    {ar ? "دمج" : "Merge"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={removeMutation.isPending}
                    onClick={() => {
                      if (!window.confirm(ar ? "حذف السنتر نهائيًا؟ لا يمكن التراجع." : "Delete this center for good? This cannot be undone.")) return;
                      removeMutation.mutate(center);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Dialog open={merging !== null} onOpenChange={(open) => { if (!open && !mergeMutation.isPending) setMerging(null); }}>
        <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{ar ? "دمج سنتر مكرر" : "Merge a duplicate center"}</DialogTitle>
            <DialogDescription>{merging ? `${merging.name} · ${merging.address}` : ""}</DialogDescription>
          </DialogHeader>
          {merging && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">
                {ar ? "سيُنقل كل المعلمين المرتبطين بهذا السنتر إلى السنتر الذي تختاره، ثم يُخفى هذا السنتر." : "Teachers linked to this center move to the one you choose, then this center is hidden."}
              </p>
              <select
                className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm"
                value={mergeTo}
                onChange={(event) => setMergeTo(event.target.value)}
              >
                <option value="">{ar ? "السنتر الصحيح…" : "Center to keep…"}</option>
                {all
                  .filter((center) => center.active && center.id !== merging.id)
                  .map((center) => (
                    <option key={center.id} value={center.id}>
                      {center.name} · {center.area ? `${center.area} · ` : ""}
                      {governorateLabel(center.governorate, locale)}
                    </option>
                  ))}
              </select>
              <Button disabled={!mergeTo || mergeMutation.isPending} onClick={() => { if (window.confirm(ar ? "تأكيد الدمج؟" : "Confirm merge?")) mergeMutation.mutate(); }}>
                {ar ? "دمج" : "Merge"}
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(open) => { if (!open && !saveMutation.isPending) setEditing(null); }}>
        <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? (ar ? "إضافة سنتر" : "Add center") : ar ? "تعديل السنتر" : "Edit center"}</DialogTitle>
            <DialogDescription>{ar ? "الاسم والمحافظة والمنطقة والعنوان مطلوبة. العنوان يظهر لكل طالب في الدليل." : "Name, governorate, area and address are required. The address shows to every student in the directory."}</DialogDescription>
          </DialogHeader>
          {editing && (
            <form
              key={editing === "new" ? "new" : editing.id}
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                saveMutation.mutate(event.currentTarget);
              }}
            >
              <label className="block text-sm">
                {ar ? "اسم السنتر" : "Center name"}
                <Input name="name" required maxLength={100} defaultValue={editing === "new" ? "" : editing.name} />
              </label>
              <label className="block text-sm">
                {ar ? "المحافظة" : "Governorate"}
                <select name="governorate" required className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm" defaultValue={editing === "new" ? "" : editing.governorate}>
                  <option value="">{ar ? "اختر…" : "Choose…"}</option>
                  {GOVERNORATES.map((g) => (
                    <option key={g.key} value={g.key}>{ar ? g.ar : g.en}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                {ar ? "المنطقة (مثال: مدينة نصر)" : "Area (e.g. Nasr City)"}
                <Input name="area" maxLength={100} defaultValue={editing === "new" ? "" : editing.area} />
              </label>
              <label className="block text-sm">
                {ar ? "العنوان بالتفصيل" : "Street address"}
                <Input name="address" required maxLength={200} defaultValue={editing === "new" ? "" : editing.address} />
              </label>
              <label className="block text-sm">
                {ar ? "المواد (بينها فاصلة)" : "Subjects (comma separated)"}
                <Input name="subjects" maxLength={300} defaultValue={editing === "new" ? "" : (editing.subjects ?? []).join("، ")} />
              </label>
              <label className="block text-sm">
                {ar ? "هاتف السنتر (اختياري)" : "Center phone (optional)"}
                <Input name="phone" dir="ltr" maxLength={20} defaultValue={editing === "new" ? "" : (editing.phone ?? "")} />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm">
                  {ar ? "رابط المصدر (اختياري)" : "Source link (optional)"}
                  <Input name="source_url" dir="ltr" maxLength={500} defaultValue={editing === "new" ? "" : (editing.source_url ?? "")} />
                </label>
                <label className="block text-sm">
                  {ar ? "تاريخ رؤية المصدر" : "Source seen on"}
                  <Input name="source_seen_on" dir="ltr" type="date" defaultValue={editing === "new" ? "" : (editing.source_seen_on ?? "")} />
                </label>
              </div>
              <Button type="submit" disabled={saveMutation.isPending}>
                <Save className="size-4" />
                {ar ? "حفظ" : "Save"}
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <CenterImportDialog open={importing} onOpenChange={setImporting} onImported={refresh} />
    </section>
  );
}
