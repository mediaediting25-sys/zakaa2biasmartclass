import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { untyped } from "@/lib/center-catalog";
import { useI18n } from "@/lib/i18n";
import { WEEK_ORDER, dayName, daysText, groupError, hourText, hoursText, seatState, type GroupMode, type TeacherGroup } from "@/lib/teacher-groups";

const HOURS_START = Array.from({ length: 24 }, (_, i) => i);
const HOURS_END = Array.from({ length: 24 }, (_, i) => i + 1);
const MAX_GROUPS = 30;

export function TeacherGroupsManager({ userId, centers }: { userId: string; centers: { id: string; name: string }[] }) {
  const { tr, locale, message } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const [mode, setMode] = useState<GroupMode>("online");
  const [centerId, setCenterId] = useState("");
  const [label, setLabel] = useState("");
  const [weekdays, setWeekdays] = useState<number[]>([]);
  const [start, setStart] = useState(16);
  const [end, setEnd] = useState(18);
  const [total, setTotal] = useState(10);
  const [free, setFree] = useState(10);

  const groups = useQuery({
    queryKey: ["my-groups", userId],
    queryFn: async () => {
      const { data, error } = await untyped.from("teacher_groups").select("id, mode, center_id, group_label, weekdays, start_hour, end_hour, seats_total, seats_free").eq("teacher_id", userId).order("created_at");
      if (error) throw error;
      return ((data ?? []) as any[]).map((g) => ({ ...g, label: g.group_label, weekdays: (g.weekdays ?? []) as number[] })) as TeacherGroup[];
    },
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["my-groups"] }); qc.invalidateQueries({ queryKey: ["teacher-search"] }); };

  const add = useMutation({
    mutationFn: async () => {
      const err = groupError({ weekdays, start, end, total, free, mode, centerId });
      if (err) throw new Error(tr(err));
      if ((groups.data?.length ?? 0) >= MAX_GROUPS) throw new Error(tr("وصلت للحد الأقصى من المجموعات"));
      const { error } = await untyped.from("teacher_groups").insert({
        teacher_id: userId, mode, center_id: mode === "center" ? centerId : null, group_label: label.trim() || null,
        weekdays, start_hour: start, end_hour: end, seats_total: total, seats_free: free,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success(tr("تمت إضافة المجموعة")); setLabel(""); setWeekdays([]); refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const setSeats = useMutation({
    mutationFn: async (v: { id: string; seats_free: number }) => {
      const { error } = await untyped.from("teacher_groups").update({ seats_free: v.seats_free }).eq("id", v.id).eq("teacher_id", userId);
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: (e: Error) => toast.error(message(e.message)),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untyped.from("teacher_groups").delete().eq("id", id).eq("teacher_id", userId);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success(tr("تم حذف المجموعة")); refresh(); },
    onError: (e: Error) => toast.error(message(e.message)),
  });

  const modeLabel = (m: GroupMode) => (m === "online" ? tr("أونلاين") : m === "in_person" ? tr("حضوري") : tr("سنتر"));
  const centerName = (id: string | null) => centers.find((c) => c.id === id)?.name ?? "";
  const selectCls = "h-10 rounded-md border border-input bg-background px-2 text-sm";
  const toggleDay = (d: number) => setWeekdays(weekdays.includes(d) ? weekdays.filter((x) => x !== d) : [...weekdays, d]);

  return (
    <section className="surface grid content-start gap-3 rounded-2xl p-5 lg:col-span-2">
      <h2 className="font-display text-xl font-bold">{tr("مجموعاتي ومواعيدي")}</h2>
      <p className="text-xs text-muted-foreground">{tr("كل مجموعة ليها أيام وساعات وعدد أماكن. الأماكن الفاضية تظهر للطلاب وأولياء الأمور في صفحة «المدرسون» عشان ميبعتوش لك يسألوا. حدّث الأماكن الفاضية بنفسك لما تتغير.")}</p>

      {!!groups.data?.length && (
        <ul className="grid gap-2">
          {groups.data.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
              <div className="min-w-0 flex-1 basis-56">
                <p className="font-semibold">{modeLabel(g.mode)}{g.mode === "center" && centerName(g.center_id) ? ` · ${centerName(g.center_id)}` : ""}{g.label ? ` · ${g.label}` : ""}</p>
                <p className="text-xs text-muted-foreground">{daysText(g.weekdays, ar)} · {hoursText(g.start_hour, g.end_hour, ar)}</p>
              </div>
              <label className="flex items-center gap-2 text-xs">{tr("أماكن فاضية")}
                <Input className="h-9 w-20" type="number" min={0} max={g.seats_total} value={g.seats_free} disabled={setSeats.isPending}
                  onChange={(e) => { const n = Math.max(0, Math.min(g.seats_total, Math.floor(Number(e.target.value)))); if (Number.isFinite(n) && n !== g.seats_free) setSeats.mutate({ id: g.id, seats_free: n }); }} />
                <span>{tr("من {0}", g.seats_total)}</span>
              </label>
              <span className={`text-xs font-semibold ${seatState(g) === "full" ? "text-destructive" : "text-green-600"}`}>{seatState(g) === "full" ? tr("مكتمل") : tr("فيه أماكن")}</span>
              <Button type="button" size="sm" variant="outline" disabled={remove.isPending} aria-label={tr("حذف المجموعة")} onClick={() => { if (window.confirm(tr("حذف هذه المجموعة؟"))) remove.mutate(g.id); }}><Trash2 className="size-4" /></Button>
            </li>
          ))}
        </ul>
      )}
      {groups.data && groups.data.length === 0 && <p className="text-sm text-muted-foreground">{tr("لم تضف مجموعات بعد.")}</p>}

      <form className="grid gap-3 rounded-xl border border-border p-3" onSubmit={(e) => { e.preventDefault(); add.mutate(); }}>
        <p className="text-sm font-semibold">{tr("إضافة مجموعة")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label={tr("نوع المجموعة")} className={selectCls} value={mode} onChange={(e) => setMode(e.target.value as GroupMode)}>
            <option value="online">{tr("أونلاين")}</option><option value="in_person">{tr("حضوري")}</option><option value="center">{tr("سنتر")}</option>
          </select>
          {mode === "center" && (
            <select aria-label={tr("السنتر")} className={selectCls} value={centerId} onChange={(e) => setCenterId(e.target.value)}>
              <option value="">{tr("اختر السنتر…")}</option>
              {centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
          <Input className="h-10 w-48" maxLength={40} placeholder={tr("اسم المجموعة (اختياري)")} value={label} onChange={(e) => setLabel(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={tr("الأيام")}>
          {WEEK_ORDER.map((d) => <Button key={d} type="button" size="sm" variant={weekdays.includes(d) ? "default" : "outline"} aria-pressed={weekdays.includes(d)} onClick={() => toggleDay(d)}>{dayName(d, ar)}</Button>)}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <label className="flex items-center gap-1">{tr("من")}<select className={selectCls} value={start} onChange={(e) => setStart(Number(e.target.value))}>{HOURS_START.map((h) => <option key={h} value={h}>{hourText(h, ar)}</option>)}</select></label>
          <label className="flex items-center gap-1">{tr("إلى")}<select className={selectCls} value={end} onChange={(e) => setEnd(Number(e.target.value))}>{HOURS_END.map((h) => <option key={h} value={h}>{hourText(h, ar)}</option>)}</select></label>
          <label className="flex items-center gap-1">{tr("عدد الأماكن")}<Input className="h-10 w-20" type="number" min={0} max={500} value={total} onChange={(e) => { const n = Math.floor(Number(e.target.value)); setTotal(n); if (free > n) setFree(Math.max(0, n)); }} /></label>
          <label className="flex items-center gap-1">{tr("فاضي منها")}<Input className="h-10 w-20" type="number" min={0} max={Math.max(0, total)} value={free} onChange={(e) => setFree(Math.floor(Number(e.target.value)))} /></label>
        </div>
        <div><Button type="submit" disabled={add.isPending}>{tr("إضافة المجموعة")}</Button></div>
      </form>
    </section>
  );
}
