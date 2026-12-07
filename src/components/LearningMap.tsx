import { useState } from "react";
import { BookOpen, GraduationCap, Users } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import roboWave from "@/assets/robo-wave.png";

type Role = {
  id: string;
  icon: typeof GraduationCap;
  title: string;
  meta: string;
  items: string[];
};

const AR: Role[] = [
  {
    id: "teacher",
    icon: GraduationCap,
    title: "المعلم",
    meta: "5 خطوات",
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
    meta: "4 خطوات",
    items: [
      "سجّل دخولك واكتب رمز المقرر اللي أخده من معلمك، أو ابعت طلب انضمام من صفحة المعلمون.",
      "افتح الدروس والعروض اللي معلمك نشرها لمجموعتك.",
      "حل التمارين وإجاباتك تتسجل.",
      "شوف نسبة إتقانك لكل هدف وتعليقات المعلم.",
    ],
  },
  {
    id: "parent",
    icon: Users,
    title: "ولي الأمر",
    meta: "4 خطوات",
    items: [
      "أنشئ حساب ولي أمر واربط حساب ابنك برمز من ابنك نفسه.",
      "تابع تقدمه ودرجاته وتعليقات المعلم.",
      "اختار معلمين لابنك وابعت طلب انضمام.",
      "مش بتشوف غير ابنك المرتبط بحسابك.",
    ],
  },
];

const EN: Role[] = [
  {
    id: "teacher",
    icon: GraduationCap,
    title: "Teacher",
    meta: "5 steps",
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
    meta: "4 steps",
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
    meta: "4 steps",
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
  const roles = ar ? AR : EN;
  const [open, setOpen] = useState<string>("teacher");

  return (
    <div id="learning-map" className="hero-console scroll-mt-24" dir={ar ? "rtl" : "ltr"}>
      <div className="hero-console-head">
        <span className="hero-console-brand">
          <span className="hero-live-dot" /> Z.S.C / SMART CLASS
        </span>
        <span className="hero-console-status">{ar ? "نظام تعلم ذكي" : "SMART LEARNING"}</span>
      </div>

      <div className="hero-console-core">
        <div className="hero-orbit">
          <span className="hero-orbit-ring" aria-hidden="true" />
          <span className="hero-orbit-dot" aria-hidden="true" />
          <img src={roboWave} alt={ar ? "روبوت ذكاؤبيا" : "Zakaa2obia robot"} width={80} height={80} className="size-16 rounded-full object-contain sm:size-20" />
        </div>
        <div>
          <p className="hero-console-kicker">{ar ? "من الملف إلى الفهم" : "FROM FILE TO MASTERY"}</p>
          <h2>{ar ? "رحلة تعلم متصلة" : "One connected learning journey"}</h2>
          <p>{ar ? "محتوى موثّق، مراجعة بشرية، وتفاعل يناسب كل طالب." : "Sourced content, teacher review, and interaction for every learner."}</p>
        </div>
      </div>

      <div className="hero-flow">
        {roles.map((role, index) => {
          const isOpen = open === role.id;
          const Icon = role.icon;
          const panelId = `learning-map-panel-${role.id}`;
          const buttonId = `learning-map-tab-${role.id}`;
          return (
            <div key={role.id}>
              <button
                type="button"
                id={buttonId}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpen(isOpen ? "" : role.id)}
                className="hero-flow-step w-full cursor-pointer text-start focus-visible:ring-2 focus-visible:ring-primary focus-visible:outline-none"
              >
                <span className="hero-step-icon">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <strong>{role.title}</strong>
                  <small>{role.meta}</small>
                </span>
                <span className="hero-step-number">0{index + 1}</span>
              </button>
              <div
                id={panelId}
                role="region"
                aria-labelledby={buttonId}
                hidden={!isOpen}
                className="mt-2 rounded-[var(--radius)] border border-border/60 bg-secondary/40 px-3 py-3"
              >
                <ul className="list-disc space-y-1.5 ps-8 text-[0.8rem] leading-relaxed text-muted-foreground">
                  {role.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            </div>
          );
        })}
      </div>

      <div className="hero-console-foot">
        <span>{ar ? "منهجك • طلابك • لوحة واحدة" : "YOUR CURRICULUM • YOUR STUDENTS • ONE SPACE"}</span>
        <span className="hero-signal">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      </div>
    </div>
  );
}
