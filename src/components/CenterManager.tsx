import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MapPin, Plus, Pencil, Eye, EyeOff, Save } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { untyped, type CatalogCenter } from "@/lib/center-catalog";
import { GOVERNORATES, governorateLabel } from "@/lib/teacher-directory";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";

export function CenterManager({ userId }: { userId: string }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const [editing, setEditing] = useState<CatalogCenter | "new" | null>(null);
  const [filter, setFilter] = useState("");
  const [teacherOnly, setTeacherOnly] = useState(false);
  const [merging, setMerging] = useState<CatalogCenter | null>(null);
  const [mergeTo, setMergeTo] = useState("");
  const catalog = useQuery({ queryKey: ["admin-centers", userId], queryFn: async (): Promise<CatalogCenter[]> => {
    const { data, error } = await untyped.from("platform_centers").select("id, name, governorate, area, address, active, added_by_teacher, created_at").order("name");
    if (error) throw error;
    return data ?? [];
  } });
  const refresh = async () => { await Promise.all([qc.invalidateQueries({ queryKey: ["admin-centers"] }), qc.invalidateQueries({ queryKey: ["public-centers"] }), qc.invalidateQueries({ queryKey: ["teacher-centers"] }), qc.invalidateQueries({ queryKey: ["my-centers"] })]); };
  const failed = () => toast.error(ar ? "تعذر حفظ السنتر؛ تحقق من الصلاحية وعدم تكرار الاسم في نفس المنطقة" : "Could not save the center. Check your permission and that the name is not already used in that area");
  const save = useMutation({ mutationFn: async (form: HTMLFormElement) => {
    const values = new FormData(form);
    const row = { name: String(values.get("name") ?? "").trim(), governorate: String(values.get("governorate") ?? ""), area: String(values.get("area") ?? "").trim(), address: String(values.get("address") ?? "").trim() };
    if (!row.name || !row.address || !GOVERNORATES.some(g => g.key === row.governorate)) throw new Error("Invalid center");
    const result = editing === "new" ? await untyped.from("platform_centers").insert(row)
      : editing ? await untyped.from("platform_centers").update(row).eq("id", editing.id).select("id").single() : null;
    if (!result || result.error) throw result?.error ?? new Error("No center selected");
  }, onSuccess: async () => { setEditing(null); await refresh(); toast.success(ar ? "تم حفظ السنتر" : "Center saved"); }, onError: failed });
  const visibility = useMutation({ mutationFn: async (center: CatalogCenter) => {
    const { error } = await untyped.from("platform_centers").update({ active: !center.active }).eq("id", center.id).select("id").single();
    if (error) throw error;
  }, onSuccess: async () => { await refresh(); toast.success(ar ? "تم الحفظ" : "Saved"); }, onError: failed });
  const merge = useMutation({ mutationFn: async () => {
    if (!merging || !mergeTo) throw new Error("Choose the center to keep");
    const { error } = await untyped.rpc("merge_platform_centers", { _from: merging.id, _to: mergeTo });
    if (error) throw error;
  }, onSuccess: async () => { setMerging(null); setMergeTo(""); await refresh(); toast.success(ar ? "تم الدمج" : "Merged"); }, onError: failed });
  const shown = (catalog.data ?? []).filter(c => (!teacherOnly || c.added_by_teacher) && (!filter.trim() || `${c.name} ${c.area} ${c.address}`.includes(filter.trim())));
  return <section aria-label={ar ? "إدارة السناتر" : "Manage centers"} className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-xl font-bold"><MapPin className="size-5 text-primary" />{ar ? "إدارة السناتر" : "Manage centers"}</h2><Button onClick={() => setEditing("new")}><Plus className="size-4" />{ar ? "إضافة سنتر" : "Add center"}</Button></div>
    <p className="text-sm text-muted-foreground">{ar ? "المعلمون يختارون سنترهم من هذه القائمة. إخفاء السنتر يزيله من الاختيار للمعلمين الجدد، ولا يحذفه من صفحات المعلمين الحاليين." : "Teachers pick their center from this list. Hiding a center removes it from new choices but not from teachers already linked to it."}</p>
    <Input placeholder={ar ? "بحث بالاسم أو المنطقة أو العنوان" : "Search by name, area or address"} value={filter} onChange={e => setFilter(e.target.value)} />
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={teacherOnly} onChange={e => setTeacherOnly(e.target.checked)} />{ar ? "المضافة بواسطة المعلمين فقط" : "Added by teachers only"}</label>
    {catalog.isPending ? <p role="status">{ar ? "جارٍ التحميل…" : "Loading…"}</p> : catalog.isError ? <p role="alert" className="text-destructive">{ar ? "تعذر تحميل السناتر" : "Could not load centers"}</p> : shown.length === 0 ? <p className="text-sm text-muted-foreground">{ar ? "لا توجد سناتر بعد." : "No centers yet."}</p> : <div className="divide-y divide-border">{shown.map(center => <article key={center.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div className="min-w-0"><h3 className="break-words font-semibold">{center.name}</h3><p className="break-words text-sm text-muted-foreground">{center.address} · {center.area ? `${center.area} · ` : ""}{governorateLabel(center.governorate, locale)} · {center.active ? (ar ? "ظاهر" : "Visible") : (ar ? "مخفي" : "Hidden")}{center.added_by_teacher ? ` · ${ar ? "أضافه معلم" : "Added by a teacher"}` : ""}</p></div>
      <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={visibility.isPending} onClick={() => setEditing(center)}><Pencil className="size-4" />{ar ? "تعديل" : "Edit"}</Button><Button variant="outline" size="sm" disabled={visibility.isPending} onClick={() => { if (center.active && !window.confirm(ar ? "إخفاء هذا السنتر من الاختيار؟" : "Hide this center from new choices?")) return; visibility.mutate(center); }}>{center.active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}{center.active ? (ar ? "إخفاء" : "Hide") : (ar ? "إظهار" : "Show")}</Button><Button variant="outline" size="sm" onClick={() => { setMerging(center); setMergeTo(""); }}>{ar ? "دمج" : "Merge"}</Button></div>
    </article>)}</div>}
    <Dialog open={merging !== null} onOpenChange={open => { if (!open && !merge.isPending) setMerging(null); }}><DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto"><DialogHeader><DialogTitle>{ar ? "دمج سنتر مكرر" : "Merge a duplicate center"}</DialogTitle><DialogDescription>{merging ? `${merging.name} · ${merging.address}` : ""}</DialogDescription></DialogHeader>{merging && <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{ar ? "سيُنقل كل المعلمين المرتبطين بهذا السنتر إلى السنتر الذي تختاره، ثم يُخفى هذا السنتر." : "Teachers linked to this center move to the one you choose, then this center is hidden."}</p>
      <select className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm" value={mergeTo} onChange={e => setMergeTo(e.target.value)}><option value="">{ar ? "السنتر الصحيح…" : "Center to keep…"}</option>{(catalog.data ?? []).filter(c => c.active && c.id !== merging.id).map(c => <option key={c.id} value={c.id}>{c.name} · {c.area ? `${c.area} · ` : ""}{governorateLabel(c.governorate, locale)}</option>)}</select>
      <Button disabled={!mergeTo || merge.isPending} onClick={() => { if (window.confirm(ar ? "تأكيد الدمج؟" : "Confirm merge?")) merge.mutate(); }}>{ar ? "دمج" : "Merge"}</Button>
    </div>}</DialogContent></Dialog>
    <Dialog open={editing !== null} onOpenChange={open => { if (!open && !save.isPending) setEditing(null); }}><DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto"><DialogHeader><DialogTitle>{editing === "new" ? (ar ? "إضافة سنتر" : "Add center") : (ar ? "تعديل السنتر" : "Edit center")}</DialogTitle><DialogDescription>{ar ? "الاسم والمحافظة والمنطقة والعنوان" : "Name, governorate, area and address"}</DialogDescription></DialogHeader>{editing && <form key={editing === "new" ? "new" : editing.id} className="space-y-4" onSubmit={e => { e.preventDefault(); save.mutate(e.currentTarget); }}>
      <label className="block text-sm">{ar ? "اسم السنتر" : "Center name"}<Input name="name" required maxLength={100} defaultValue={editing === "new" ? "" : editing.name} /></label>
      <label className="block text-sm">{ar ? "المحافظة" : "Governorate"}<select name="governorate" required className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm" defaultValue={editing === "new" ? "" : editing.governorate}><option value="">{ar ? "اختر…" : "Choose…"}</option>{GOVERNORATES.map(g => <option key={g.key} value={g.key}>{ar ? g.ar : g.en}</option>)}</select></label>
      <label className="block text-sm">{ar ? "المنطقة (مثال: مدينة نصر)" : "Area (e.g. Nasr City)"}<Input name="area" maxLength={100} defaultValue={editing === "new" ? "" : editing.area} /></label>
      <label className="block text-sm">{ar ? "العنوان" : "Address"}<Input name="address" required maxLength={200} defaultValue={editing === "new" ? "" : editing.address} /></label>
      <Button type="submit" disabled={save.isPending}><Save className="size-4" />{ar ? "حفظ" : "Save"}</Button>
    </form>}</DialogContent></Dialog>
  </section>;
}
