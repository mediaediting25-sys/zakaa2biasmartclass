import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import { untyped } from "@/lib/center-catalog";
import { supabase } from "@/integrations/supabase/client";

type Group = { id: string; name: string };
type Member = { id: string; name: string; groupId: string | null };

/** Teacher view: split a course's students into groups. Publishing and attendance per group come in later steps. */
export function CourseGroups({ courseId }: { courseId: string }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const qc = useQueryClient();
  const [name, setName] = useState("");
  // Publishing reads its own group-counts query, so a group or student change must invalidate that too or the publish button stays disabled.
  const refresh = () => { qc.invalidateQueries({ queryKey: ["course-groups", courseId] }); qc.invalidateQueries({ queryKey: ["course-invite-groups", courseId] }); qc.invalidateQueries({ queryKey: ["course-group-counts", courseId] }); };
  const fail = (e: Error) => toast.error(/duplicate|unique/i.test(e.message) ? (ar ? "اسم المجموعة موجود بالفعل" : "A group with this name already exists") : (ar ? "تعذر تنفيذ الطلب. حاول مرة أخرى" : "Could not complete the request. Try again"));

  const data = useQuery({
    queryKey: ["course-groups", courseId],
    queryFn: async () => {
      const g = await untyped.from("course_groups").select("id, name").eq("course_id", courseId).order("position").order("created_at");
      if (g.error) throw g.error;
      const en = await untyped.from("enrollments").select("student_id, group_id").eq("course_id", courseId);
      if (en.error) throw en.error;
      const rows = (en.data ?? []) as { student_id: string; group_id: string | null }[];
      const ids = rows.map(r => r.student_id);
      const names = new Map<string, string>();
      if (ids.length) {
        const { data: pr, error } = await supabase.from("profiles").select("id, full_name, email").in("id", ids);
        if (error) throw error;
        for (const p of pr ?? []) names.set(p.id, p.full_name || p.email || "");
      }
      const members: Member[] = rows
        .map(r => ({ id: r.student_id, name: names.get(r.student_id) || (ar ? "طالب" : "Student"), groupId: r.group_id }))
        .sort((a, b) => a.name.localeCompare(b.name, ar ? "ar" : "en"));
      return { groups: (g.data ?? []) as Group[], members };
    },
  });

  const add = useMutation({
    mutationFn: async () => {
      const { error } = await untyped.from("course_groups").insert({ course_id: courseId, name: name.trim(), position: (data.data?.groups.length ?? 0) + 1 });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { setName(""); refresh(); },
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await untyped.from("course_groups").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: fail,
  });
  const move = useMutation({
    mutationFn: async (a: { studentId: string; groupId: string | null }) => {
      const { error } = await untyped.rpc("set_student_group", { _course_id: courseId, _student_id: a.studentId, _group_id: a.groupId });
      if (error) throw new Error(error.message);
    },
    onSuccess: refresh,
    onError: fail,
  });

  const groups = data.data?.groups ?? [];
  const members = data.data?.members ?? [];
  const count = (id: string | null) => members.filter(m => m.groupId === id).length;
  const unassigned = count(null);

  return (
    <section className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {ar ? "قسّم طلاب المقرر إلى مجموعات. كل طالب في مجموعة واحدة، وتقدر تنقله في أي وقت." : "Split the course students into groups. Each student is in one group and you can move them any time."}
      </p>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (name.trim()) add.mutate(); }}>
        <Input className="h-10 min-w-48 max-w-xs flex-1" maxLength={60} value={name} onChange={e => setName(e.target.value)} placeholder={ar ? "اسم المجموعة، مثل: مجموعة السبت" : "Group name, e.g. Saturday group"} aria-label={ar ? "اسم المجموعة" : "Group name"} />
        <Button type="submit" disabled={add.isPending || !name.trim()}>{ar ? "إضافة مجموعة" : "Add group"}</Button>
      </form>

      {data.isLoading ? <p className="text-sm text-muted-foreground">{ar ? "جارٍ التحميل…" : "Loading…"}</p>
        : data.isError ? <p className="text-sm text-destructive">{ar ? "تعذر تحميل المجموعات" : "Could not load the groups"}</p>
        : (
          <>
            <ul className="flex flex-wrap gap-2">
              {groups.map(g => (
                <li key={g.id} className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm">
                  <b>{g.name}</b>
                  <span className="text-muted-foreground">{ar ? `${count(g.id)} طالب` : `${count(g.id)} students`}</span>
                  <Button size="icon" variant="ghost" title={ar ? "حذف المجموعة" : "Delete group"} aria-label={ar ? "حذف المجموعة" : "Delete group"} disabled={remove.isPending}
                    onClick={() => { if (window.confirm(ar ? "حذف المجموعة؟ الطلاب يفضلوا في المقرر بدون مجموعة." : "Delete this group? Its students stay in the course without a group.")) remove.mutate(g.id); }}>
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              ))}
              {!groups.length && <li className="text-sm text-muted-foreground">{ar ? "لا توجد مجموعات بعد." : "No groups yet."}</li>}
            </ul>

            {!members.length ? <p className="text-sm text-muted-foreground">{ar ? "لا يوجد طلاب مسجلون في المقرر بعد." : "No students enrolled yet."}</p> : (
              <div className="space-y-2">
                {groups.length > 0 && unassigned > 0 && <p className="text-sm text-amber-600">{ar ? `${unassigned} طالب بدون مجموعة` : `${unassigned} students without a group`}</p>}
                <ul className="divide-y rounded-xl border">
                  {members.map(m => (
                    <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                      <span>{m.name}</span>
                      <select className="h-9 rounded-lg border bg-background px-2" disabled={move.isPending || !groups.length} aria-label={ar ? `مجموعة ${m.name}` : `Group of ${m.name}`}
                        value={m.groupId ?? ""} onChange={e => move.mutate({ studentId: m.id, groupId: e.target.value || null })}>
                        <option value="">{ar ? "بدون مجموعة" : "No group"}</option>
                        {groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
                      </select>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
    </section>
  );
}
