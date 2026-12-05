import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, MapPin, Users } from "lucide-react";

import { untyped } from "@/lib/center-catalog";
import { useI18n } from "@/lib/i18n";
import { daysText, hoursText } from "@/lib/teacher-groups";
import { Input } from "./ui/input";

type AdminGroup = {
  id: string;
  teacher: string;
  teacher_email: string;
  mode: string;
  center: string | null;
  label: string | null;
  weekdays: number[];
  start_hour: number;
  end_hour: number;
  seats_total: number;
  seats_free: number;
};

type GroupsPayload = { groups: AdminGroup[]; totals: { groups: number; seats_total: number; seats_free: number } };

export function AdminGroups({ userId }: { userId: string }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState("all");
  const groups = useQuery({
    queryKey: ["admin-groups", userId],
    queryFn: async (): Promise<GroupsPayload> => {
      const { data, error } = await untyped.rpc("admin_groups", { _search: null });
      if (error) throw error;
      return data as GroupsPayload;
    },
  });
  const modeLabel: Record<string, string> = {
    online: ar ? "أونلاين" : "Online",
    in_person: ar ? "حضوري" : "In person",
    center: ar ? "في سنتر" : "At a center",
  };
  const term = search.trim().toLowerCase();
  const rows = (groups.data?.groups ?? []).filter(
    (g) => (mode === "all" || g.mode === mode) && (!term || `${g.teacher} ${g.teacher_email} ${g.center ?? ""} ${g.label ?? ""}`.toLowerCase().includes(term)),
  );
  const totals = groups.data?.totals;

  return (
    <section aria-label={ar ? "مجموعات المعلمين" : "Teacher groups"} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-xl font-bold"><CalendarClock className="size-5 text-primary" />{ar ? "مجموعات المعلمين" : "Teacher groups"}</h2>
        {totals && (
          <span className="text-sm text-muted-foreground">
            {ar
              ? `${totals.groups} مجموعة · ${totals.seats_total} مقعد · ${totals.seats_free} فاضي`
              : `${totals.groups} groups · ${totals.seats_total} seats · ${totals.seats_free} free`}
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <label className="relative min-w-0 flex-1 basis-56">
          <Input aria-label={ar ? "بحث بالمعلم أو السنتر أو اسم المجموعة" : "Search by teacher, center or group"} placeholder={ar ? "بحث بالمعلم أو السنتر أو اسم المجموعة" : "Search by teacher, center or group"} value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select aria-label={ar ? "نوع المجموعة" : "Group type"} className="rounded-md border border-input px-3" value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="all">{ar ? "الكل" : "All"}</option>
          <option value="online">{modeLabel["online"]}</option>
          <option value="in_person">{modeLabel["in_person"]}</option>
          <option value="center">{modeLabel["center"]}</option>
        </select>
      </div>
      {groups.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
      ) : groups.isError ? (
        <p role="alert" className="text-sm text-destructive">{ar ? "تعذر تحميل المجموعات" : "Could not load groups"}</p>
      ) : !rows.length ? (
        <p className="py-6 text-sm text-muted-foreground">{ar ? "لا توجد مجموعات مطابقة." : "No matching groups."}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((g) => (
            <li key={g.id} className="surface rounded-xl p-4">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="min-w-0 flex-1 basis-52">
                  <p className="break-words font-semibold">{g.teacher || (ar ? "معلم" : "Teacher")}{g.label ? ` · ${g.label}` : ""}</p>
                  <p dir="ltr" className="break-all text-start text-xs text-muted-foreground">{g.teacher_email}</p>
                </div>
                <span className="rounded-full bg-primary/15 px-3 py-0.5 text-xs font-bold text-primary">{modeLabel[g.mode] ?? g.mode}</span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
                <span className="flex items-center gap-1 text-muted-foreground"><CalendarClock className="size-4" />{daysText(g.weekdays, ar)} · {hoursText(g.start_hour, g.end_hour, ar)}</span>
                {g.center && <span className="flex min-w-0 items-center gap-1 text-muted-foreground"><MapPin className="size-4 shrink-0" /><span className="break-words">{g.center}</span></span>}
                <span className="flex items-center gap-1"><Users className="size-4 text-muted-foreground" />{ar ? `${g.seats_free} فاضي من ${g.seats_total}` : `${g.seats_free} free of ${g.seats_total}`}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
