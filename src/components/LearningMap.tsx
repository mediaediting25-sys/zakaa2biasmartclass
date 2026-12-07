import { useState } from "react";
import { BookOpen, ChevronDown, GraduationCap, Users } from "lucide-react";

import { useI18n } from "@/lib/i18n";

type Tab = {
  id: string;
  icon: typeof GraduationCap;
  title: string;
  items: string[];
};

const AR: Tab[] = [
  {
    id: "teacher",
    icon: GraduationCap,
    title: "المعلم",
    items: [
      "أنشئ حسابك مجانًا واعمل مقرر لمادتك.",
      "ارفع ملف المنهج (PDF)، والذكاء الاصطناعي يطلع وحدات ودروس وأسئلة مع رقم الصفحة.",
      "راجع كل سؤال واعتمده، ومفيش حاجة بتظهر للطلاب قبل موافقتك.",
      "ابعت رمز المقرر لطلابك أو اقبل طلبات الانضمام، وقسّمهم مجموعات لو عايز.",
      "انشر وتابع تقرير كل طالب.",
    ],
  },
  {
    id: "student",
    icon: BookOpen,
    title: "الطالب",
    items: [
      "سجّل دخولك واكتب رمز المقرر اللي أخده من مدرسك، أو ابعت طلب انضمام من صفحة المدرسون.",
      "افتح الدروس والعروض اللي مدرسك نشرها لمجموعتك.",
      "حل التمارين وإجاباتك تتسجل.",
      "شوف نسبة إتقانك لكل هدف وتعليقات المعلم.",
    ],
  },
  {
    id: "parent",
    icon: Users,
    title: "ولي الأمر",
    items: [
      "أنشئ حساب ولي أمر واربط حساب ابنك برمز من ابنك نفسه.",
      "تابع تقدمه ودرجاته وتعليقات المعلم.",
      "اختار مدرسين لابنك وابعت طلب انضمام.",
      "مش بتشوف غير ابنك المرتبط بحسابك.",
    ],
  },
];

const EN: Tab[] = [
  {
    id: "teacher",
    icon: GraduationCap,
    title: "Teacher",
    items: [
      "Create your free account and set up a course for your subject.",
      "Upload the syllabus PDF and the AI drafts units, lessons and questions with page numbers.",
      "Review and approve every question. Nothing reaches students before you approve it.",
      "Send the course code to your students or accept join requests, and split them into groups if you want.",
      "Publish and follow each student's report.",
    ],
  },
  {
    id: "student",
    icon: BookOpen,
    title: "Student",
    items: [
      "Sign in and enter the course code from your teacher, or send a join request from the Teachers page.",
      "Open the lessons and presentations your teacher published for your group.",
      "Solve the exercises and your answers are recorded.",
      "See your mastery for each objective and your teacher's comments.",
    ],
  },
  {
    id: "parent",
    icon: Users,
    title: "Parent",
    items: [
      "Create a parent account and link your child's account with a code from your child.",
      "Follow their progress, scores and teacher comments.",
      "Choose teachers for your child and send a join request.",
      "You only see the child linked to your account.",
    ],
  },
];

export function LearningMap() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const tabs = ar ? AR : EN;
  const [open, setOpen] = useState<string>("teacher");

  return (
    <section
      id="learning-map"
      dir={ar ? "rtl" : "ltr"}
      className="mx-auto w-full max-w-4xl scroll-mt-24 px-4 py-12"
      aria-labelledby="learning-map-title"
    >
      <div className="overflow-hidden rounded-2xl border border-cyan-400/40 bg-[#0a1428] text-slate-100 shadow-lg">
        <div className="flex items-center justify-between border-b border-cyan-400/20 bg-[#0d1b36] px-5 py-2 text-[11px] font-semibold tracking-widest text-cyan-300/80" dir="ltr">
          <span>Z.S.C / LEARNING MAP</span>
          <span>{tabs.length.toString().padStart(2, "0")}</span>
        </div>
        <div className="px-5 pt-6 pb-2 sm:px-8">
          <h2 id="learning-map-title" className="font-display text-3xl font-extrabold sm:text-4xl">
            {ar ? "خريطة التعلم" : "Learning map"}
          </h2>
        </div>
        <div className="divide-y divide-cyan-400/15 px-2 pb-3 sm:px-4">
          {tabs.map((tab, index) => {
            const isOpen = open === tab.id;
            const Icon = tab.icon;
            const panelId = `learning-map-panel-${tab.id}`;
            const buttonId = `learning-map-tab-${tab.id}`;
            return (
              <div key={tab.id}>
                <h3>
                  <button
                    type="button"
                    id={buttonId}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpen(tab.id)}
                    className="flex w-full items-center gap-4 rounded-xl px-3 py-4 text-start transition-colors hover:bg-cyan-400/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                  >
                    <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-cyan-400/40 bg-cyan-400/10 text-cyan-300">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <span className="font-display text-sm font-bold text-cyan-300/80" dir="ltr">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="flex-1 font-display text-xl font-bold">{tab.title}</span>
                    <ChevronDown
                      className={`size-5 shrink-0 text-cyan-300 transition-transform ${isOpen ? "rotate-180" : ""}`}
                      aria-hidden="true"
                    />
                  </button>
                </h3>
                <div id={panelId} role="region" aria-labelledby={buttonId} hidden={!isOpen}>
                  <ul className="list-disc space-y-2 px-3 pt-1 pb-5 ps-12 text-sm leading-relaxed text-slate-300 sm:text-base">
                    {tab.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
