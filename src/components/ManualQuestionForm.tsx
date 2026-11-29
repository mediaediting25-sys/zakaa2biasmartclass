import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import { addManualQuestion } from "@/lib/teacher.functions";

type Unit = { id: string; title: string };
type Lesson = { id: string; unit_id: string; title: string };
type Activity = { id: string; lesson_id: string | null; kind: string; title: string; status: string; published_at?: string | null };
type QType = "multiple_choice" | "true_false" | "short_answer";

export function ManualQuestionForm({ units, lessons, activities, onSaved }: { units: Unit[]; lessons: Lesson[]; activities: Activity[]; onSaved: () => void }) {
  const { locale, message } = useI18n();
  const ar = locale === "ar";
  const call = useServerFn(addManualQuestion);
  const [unitId, setUnitId] = useState("");
  const [lessonId, setLessonId] = useState("");
  const [batchKind, setBatchKind] = useState<"practice" | "homework">("practice");
  const [activityId, setActivityId] = useState("");
  const [type, setType] = useState<QType>("multiple_choice");
  const [stem, setStem] = useState("");
  const [options, setOptions] = useState(["", "", "", ""]);
  const [answer, setAnswer] = useState("");
  const [accepted, setAccepted] = useState("");
  const [explanation, setExplanation] = useState("");

  const lessonList = lessons.filter((l) => !unitId || l.unit_id === unitId);
  const draftBatches = activities.filter((a) => a.lesson_id === lessonId && a.kind === batchKind && a.status !== "published" && !a.published_at);
  const field = "h-11 rounded-md border bg-background px-3";

  const m = useMutation({
    mutationFn: () => call({ data: {
      lessonId, batchKind, ...(activityId ? { activityId } : {}), type, stem,
      options: type === "multiple_choice" ? options.map((o) => o.trim()).filter(Boolean) : [],
      answer: type === "true_false" ? answer : answer.trim(),
      accepted: type === "short_answer" ? accepted.split("\n").map((x) => x.trim()).filter(Boolean) : [],
      explanation,
    } }),
    onSuccess: (r) => {
      toast.success(ar ? "تم حفظ السؤال. هتلاقيه في (المراجعة والاعتماد)" : "Question saved. Find it in Review and approve");
      setActivityId(r.activityId);
      setStem(""); setOptions(["", "", "", ""]); setAnswer(""); setAccepted(""); setExplanation("");
      onSaved();
    },
    onError: (e: Error) => toast.error(message(e.message)),
  });

  const filled = options.map((o) => o.trim());
  const ready = !!lessonId && stem.trim().length >= 5 && !!answer.trim() && (type !== "multiple_choice" || (filled.filter(Boolean).length >= 2 && filled.includes(answer.trim())));

  return (
    <form className="surface grid gap-4 p-5 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <div className="sm:col-span-2">
        <h3 className="font-display text-xl font-bold">{ar ? "أضف سؤال بنفسك" : "Add your own question"}</h3>
        <p className="text-sm text-muted-foreground">{ar ? "السؤال بيتحفظ كمسودة، وتراجعه وتعتمده وتنشره زي باقي الأسئلة. مش محتاج صفحة من الكتاب." : "Saved as a draft; review, approve and publish it like the others. No book page needed."}</p>
      </div>
      <label className="grid gap-2 text-sm">{ar ? "الوحدة" : "Unit"}
        <select className={field} value={unitId} onChange={(e) => { setUnitId(e.target.value); setLessonId(""); setActivityId(""); }}>
          <option value="">{ar ? "كل الوحدات" : "All units"}</option>{units.map((u) => <option key={u.id} value={u.id}>{u.title}</option>)}
        </select>
      </label>
      <label className="grid gap-2 text-sm">{ar ? "الدرس" : "Lesson"}
        <select required className={field} value={lessonId} onChange={(e) => { setLessonId(e.target.value); setActivityId(""); }}>
          <option value="">{ar ? "اختر الدرس" : "Choose a lesson"}</option>{lessonList.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
        </select>
      </label>
      <label className="grid gap-2 text-sm">{ar ? "النوع" : "Kind"}
        <select className={field} value={batchKind} onChange={(e) => { setBatchKind(e.target.value as "practice" | "homework"); setActivityId(""); }}>
          <option value="practice">{ar ? "تدريب" : "Practice"}</option><option value="homework">{ar ? "واجب" : "Homework"}</option>
        </select>
      </label>
      <label className="grid gap-2 text-sm">{ar ? "الدفعة" : "Batch"}
        <select className={field} value={activityId} onChange={(e) => setActivityId(e.target.value)} disabled={!lessonId}>
          <option value="">{ar ? "دفعة جديدة" : "New batch"}</option>{draftBatches.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
        </select>
      </label>
      <label className="grid gap-2 text-sm sm:col-span-2">{ar ? "نوع السؤال" : "Question type"}
        <select className={field} value={type} onChange={(e) => { setType(e.target.value as QType); setAnswer(""); }}>
          <option value="multiple_choice">{ar ? "اختيار من متعدد" : "Multiple choice"}</option>
          <option value="true_false">{ar ? "صح / خطأ" : "True / false"}</option>
          <option value="short_answer">{ar ? "إجابة قصيرة" : "Short answer"}</option>
        </select>
      </label>
      <label className="grid gap-2 text-sm sm:col-span-2">{ar ? "نص السؤال" : "Question"}
        <Textarea required minLength={5} maxLength={600} rows={3} value={stem} onChange={(e) => setStem(e.target.value)} />
      </label>

      {type === "multiple_choice" && (
        <fieldset className="grid gap-2 sm:col-span-2">
          <legend className="mb-1 text-sm">{ar ? "الخيارات (علّم الإجابة الصحيحة)" : "Options (mark the correct one)"}</legend>
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="radio" name="manual-correct" aria-label={ar ? `الإجابة الصحيحة هي الخيار ${i + 1}` : `Option ${i + 1} is correct`} disabled={!o.trim()} checked={!!o.trim() && answer === o.trim()} onChange={() => setAnswer(o.trim())} />
              <Input value={o} maxLength={200} placeholder={ar ? `الخيار ${i + 1}` : `Option ${i + 1}`} onChange={(e) => { const v = e.target.value; const next = options.map((x, k) => (k === i ? v : x)); if (answer && answer === o.trim()) setAnswer(v.trim()); setOptions(next); }} />
            </div>
          ))}
          {options.length < 6 && <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={() => setOptions([...options, ""])}><Plus className="me-1 size-4" />{ar ? "خيار آخر" : "Add option"}</Button>}
        </fieldset>
      )}
      {type === "true_false" && (
        <fieldset className="flex gap-6 sm:col-span-2">
          <legend className="mb-1 text-sm">{ar ? "الإجابة الصحيحة" : "Correct answer"}</legend>
          {["صح", "خطأ"].map((v) => <label key={v} className="flex items-center gap-2 text-sm"><input type="radio" name="manual-tf" checked={answer === v} onChange={() => setAnswer(v)} />{ar ? v : v === "صح" ? "True" : "False"}</label>)}
        </fieldset>
      )}
      {type === "short_answer" && (
        <>
          <label className="grid gap-2 text-sm sm:col-span-2">{ar ? "الإجابة الصحيحة" : "Correct answer"}<Input value={answer} maxLength={300} onChange={(e) => setAnswer(e.target.value)} /></label>
          <label className="grid gap-2 text-sm sm:col-span-2">{ar ? "صيغ تانية مقبولة (اختياري، كل صيغة في سطر)" : "Other accepted answers (optional, one per line)"}<Textarea rows={2} value={accepted} onChange={(e) => setAccepted(e.target.value)} /></label>
        </>
      )}
      <label className="grid gap-2 text-sm sm:col-span-2">{ar ? "شرح الإجابة (اختياري)" : "Explanation (optional)"}<Textarea rows={2} maxLength={500} value={explanation} onChange={(e) => setExplanation(e.target.value)} /></label>
      <Button type="submit" className="min-h-12 text-base sm:col-span-2" disabled={m.isPending || !ready}>{m.isPending ? (ar ? "جارٍ الحفظ…" : "Saving…") : ar ? "احفظ السؤال" : "Save question"}</Button>
    </form>
  );
}
