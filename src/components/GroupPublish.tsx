import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { untyped } from "@/lib/center-catalog";

export type CourseGroup = { id: string; name: string; students: number };
export type Publication = { item_type: string; item_id: string; group_id: string };

/** Course groups with the number of students in each. A group with no students cannot receive published items. */
export function useCourseGroups(courseId: string) {
  return useQuery({
    queryKey: ["course-group-counts", courseId],
    queryFn: async () => {
      const g = await untyped.from("course_groups").select("id, name").eq("course_id", courseId).order("position").order("created_at");
      if (g.error) throw new Error(g.error.message);
      const en = await untyped.from("enrollments").select("group_id").eq("course_id", courseId);
      if (en.error) throw new Error(en.error.message);
      const rows = (en.data ?? []) as { group_id: string | null }[];
      const groups: CourseGroup[] = ((g.data ?? []) as { id: string; name: string }[]).map(x => ({ ...x, students: rows.filter(r => r.group_id === x.id).length }));
      return { groups, unassigned: rows.filter(r => !r.group_id).length };
    },
    staleTime: 15000,
  });
}

/** Which group each published item went to. Only the course teacher can read these rows. */
export function useGroupPublications(courseId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["group-publications", courseId],
    enabled,
    queryFn: async () => {
      const { data, error } = await untyped.from("group_publications").select("item_type, item_id, group_id").eq("course_id", courseId);
      if (error) throw new Error(error.message);
      return (data ?? []) as Publication[];
    },
  });
}

/** Names of the groups an item is published to, in the course's group order. */
export function publishedToNames(pubs: Publication[] | undefined, groups: CourseGroup[], itemId: string): string[] {
  const ids = new Set((pubs ?? []).filter(p => p.item_id === itemId).map(p => p.group_id));
  return groups.filter(g => ids.has(g.id)).map(g => g.name);
}

/** Arabic text for the errors the group publishing functions raise. */
export function groupPublishError(text: string, ar: boolean): string {
  // سبب الرفض اللي السيرفر بيبعته بين قوسين (زي «بلا صفحة أو اقتباس من الكتاب») بيفضل زي ما هو، عشان المعلم يعرف ناقصه إيه بالظبط.
  const reason = text.match(/\(([^()]*)\)\s*$/)?.[1];
  const withReason = (base: string) => (reason ? `${base} (${reason})` : base);
  if (/group has no students/i.test(text)) return ar ? "مجموعة من غير طلاب. وزّع الطلاب على المجموعات أولًا." : "One of the chosen groups has no students. Assign students to it first.";
  if (/choose at least one group/i.test(text) || /اختار مجموعة واحدة على الأقل/.test(text)) return ar ? "اختر مجموعة واحدة على الأقل قبل النشر." : "Choose at least one group before publishing.";
  if (/group does not belong to this course/i.test(text)) return ar ? "المجموعة مش تابعة للمقرر." : "That group does not belong to this course.";
  if (/أنشئ مجموعة فيها طالب/.test(text)) return ar ? "النشر مقفول: لازم مجموعة فيها طالب واحد على الأقل. اعمل مجموعة من تبويب «الطلاب» ← «المجموعات» وضيف فيها طالب، وبعدها جرّب تاني." : "Publishing is locked: you need a group with at least one student. Create one under Students → Groups, add a student, then try again.";
  if (/لا يوجد سؤال معتمد/.test(text) || /no complete, approved question/i.test(text)) return ar ? withReason("مفيش سؤال معتمد وجاهز للنشر، فمفيش حاجة اتنشرت. اعتمد الأسئلة من تبويب «الأسئلة والأنشطة» ← «المراجعة والسجل»، وبعدها اضغط «نشر المعتمد» تاني") : withReason("No approved question is ready to publish, so nothing was published. Approve questions under Questions & activities → Review, then publish again");
  if (/not allowed/i.test(text)) return ar ? "غير مصرح" : "Not allowed";
  return text;
}

/** Ask the teacher which groups should see one item, then publish it to them. */
export function GroupPublishDialog({ courseId, open, onOpenChange, itemLabel, busy, onConfirm }: {
  courseId: string;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  itemLabel?: string | undefined;
  busy?: boolean | undefined;
  onConfirm: (groupIds: string[]) => void;
}) {
  const { tr, locale } = useI18n();
  const ar = locale === "ar";
  const q = useCourseGroups(courseId);
  const [picked, setPicked] = useState<string[] | null>(null);
  const groups = q.data?.groups ?? [];
  const ready = groups.filter(g => g.students > 0);
  const selected = picked ?? ready.map(g => g.id);
  const toggle = (id: string) => setPicked(selected.includes(id) ? selected.filter(x => x !== id) : [...selected, id]);
  const close = (v: boolean) => { if (!v) setPicked(null); onOpenChange(v); };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md" dir={ar ? "rtl" : "ltr"}>
        <DialogHeader>
          <DialogTitle>{tr("النشر لمجموعات")}</DialogTitle>
          <DialogDescription>{itemLabel ? tr("اختر المجموعات التي تشاهد «{0}».", itemLabel) : tr("اختر المجموعات التي تشاهد هذا المحتوى.")}</DialogDescription>
        </DialogHeader>
        {q.isLoading ? <p className="text-sm text-muted-foreground">{tr("جارٍ التحميل…")}</p>
          : q.isError ? <p className="text-sm text-destructive">{tr("تعذر تحميل المجموعات")}</p>
          : (
            <ul className="space-y-2">
              {groups.map(g => (
                <li key={g.id}>
                  <label className={"flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm " + (g.students ? "cursor-pointer" : "opacity-60")}>
                    <span className="flex items-center gap-2">
                      <input type="checkbox" className="size-4" disabled={!g.students} checked={g.students > 0 && selected.includes(g.id)} onChange={() => toggle(g.id)} />
                      <b>{g.name}</b>
                    </span>
                    <span className="text-muted-foreground">{g.students ? tr("{0} طالب", g.students) : tr("بلا طلاب")}</span>
                  </label>
                </li>
              ))}
              {!groups.length && <li className="text-sm text-muted-foreground">{tr("لا توجد مجموعات في هذا المقرر.")}</li>}
            </ul>
          )}
        {groups.length > 0 && !ready.length && <p className="text-sm text-amber-600">{tr("مفيش مجموعة فيها طلاب. وزّع الطلاب على المجموعات من تبويب الطلاب أولًا.")}</p>}
        {!!ready.length && !selected.length && <p className="text-sm text-amber-600">{ar ? "مفيش مجموعة مختارة. علّم على مجموعة واحدة على الأقل عشان تنشر، أو اقفل النافذة لو مش عايز تنشر دلوقتي." : "No group is selected. Tick at least one group to publish to, or close this window if you do not want to publish now."}</p>}
        {!!q.data?.unassigned && <p className="text-xs text-amber-600">{tr("{0} طالب بدون مجموعة لن يشاهدوا المحتوى حتى تضيفهم لمجموعة.", q.data.unassigned)}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)}>{tr("إلغاء")}</Button>
          <Button
            disabled={busy}
            onClick={() => {
              // الزرار بيفضل شغال عشان لو مفيش مجموعة مختارة يقول للمعلم، بدل ما يقف ساكت.
              if (!groups.length) {
                toast.error(ar ? "المقرر مالوش مجموعات. اعمل مجموعة من تبويب «الطلاب» ← «المجموعات» وضيف فيها طالب، وبعدها ارجع تنشر." : "This course has no groups yet. Create one under Students → Groups, add a student, then come back to publish.");
                return;
              }
              if (!selected.length) {
                toast.error(ar ? "اختار مجموعة واحدة على الأقل قبل النشر." : "Choose at least one group before publishing.");
                return;
              }
              onConfirm(selected);
            }}
          >
            {busy ? tr("جارٍ النشر…") : tr("نشر")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
