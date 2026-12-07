import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { BookOpenCheck, FileText, LineChart, ShieldCheck, Sparkles } from "lucide-react";

import { SiteHeader } from "@/components/SiteHeader";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { HomeSearchTabs } from "@/components/HomeSearchTabs";
import { publicSubjectsOptions } from "@/lib/subject-catalog";
import { publicPlatformOptions } from "@/lib/platform";
import heroBanner from "@/assets/smartclass-hero.jpg";
import { LearningMap } from "@/components/LearningMap";

export const Route = createFileRoute("/")({
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(publicPlatformOptions), context.queryClient.ensureQueryData(publicSubjectsOptions)]),
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://zakaa2biasmartclass.lovable.app/" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "ذكاؤبيا سمارت كلاس | منصة تعليمية تحول المنهج لاختبارات تفاعلية" },
      {
        name: "description",
        content:
          "منصة تعليمية تحوّل ملفات المنهج والامتحانات السابقة إلى دروس وأهداف وأسئلة يعتمدها المعلم، مع متابعة تقدم حقيقية للطالب وولي الأمر.",
      },
      { property: "og:title", content: "ذكاؤبيا سمارت كلاس — منهج ذكي من ملفاتك" },
      {
        property: "og:description",
        content: "حوّل ملفات المنهج إلى دروس وأسئلة يعتمدها المعلم، وتابع إتقان كل طالب.",
      },
    ],
    links: [{ rel: "canonical", href: "https://zakaa2biasmartclass.lovable.app/" }],
    scripts: [{
      type: "application/ld+json",
      children: JSON.stringify({
        "@context": "https://schema.org",
        "@graph": [
          { "@type": "SoftwareApplication", name: "ذكاؤبيا سمارت كلاس — Zakaa2obia Smart class", applicationCategory: "EducationalApplication", operatingSystem: "Web, Android, iOS", url: "https://zakaa2biasmartclass.lovable.app", inLanguage: ["ar", "en"] },
          { "@type": "Organization", name: "ذكاؤبيا سمارت كلاس", url: "https://zakaa2biasmartclass.lovable.app", logo: "https://zakaa2biasmartclass.lovable.app/icon-512.png" },
          { "@type": "FAQPage", mainEntity: FAQ.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
        ],
      }),
    }],
  }),
  component: Landing,
});

const FAQ = [
    { q: "ما هي منصة ذكاؤبيا سمارت كلاس؟", a: "منصة تعليمية بالذكاء الاصطناعي تحوّل ملفات المنهج إلى دروس وأهداف وأسئلة تفاعلية يراجعها المعلم ويعتمدها قبل وصولها للطلاب." },
    { q: "هل يمكن تجربة المنصة مجانًا؟", a: "نعم، تبدأ بباقة تجربة مجانية، ثم تختار الباقة المناسبة لعدد طلابك." },
    { q: "كيف يضيف المعلم طلابه؟", a: "يشارك المعلم كود الانضمام الخاص بالمقرر مع طلابه، أو يقبل طلبات الانضمام التي تصله من دليل المدرسين." },
    { q: "هل يرى الطالب مواد مدرسين آخرين؟", a: "لا، الطالب يرى فقط المواد المعتمدة من المدرس الذي انضم إليه." },
    { q: "ما حجم ملف المنهج الذي يمكن رفعه؟", a: "يمكن رفع ملف PDF حتى 500 ميغابايت." },
    { q: "هل يتابع ولي الأمر تقدم أبنائه؟", a: "نعم، يرى ولي الأمر تقارير الإتقان والدرجات لأبنائه المرتبطين بحسابه فقط." },
];

function FaqSection() {
  const { tr } = useI18n();
  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-12" aria-labelledby="faq-title">
      <h2 id="faq-title" className="mb-6 text-center font-display text-2xl font-bold sm:text-3xl">{tr("الأسئلة الشائعة")}</h2>
      <div className="space-y-3">
        {FAQ.map((f) => (
          <details key={f.q} className="surface group p-4">
            <summary className="cursor-pointer list-none font-semibold">{tr(f.q)}</summary>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{tr(f.a)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function Landing() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const catalog = useSuspenseQuery(publicSubjectsOptions);

  const platform = useSuspenseQuery(publicPlatformOptions);
  const st = platform.data?.settings;
  const tagline = (ar ? st?.hero_tagline_ar : st?.hero_tagline_en)?.trim();
  const body = (ar ? st?.hero_body_ar : st?.hero_body_en)?.trim();
  return (
    <div className="min-h-screen">
      <SiteHeader />

      <img
        src={heroBanner}
        width={1672}
        height={941}
        fetchPriority="high"
        decoding="async"
        alt={ar ? "ذكاؤبيا سمارت كلاس" : "Zakaa2obia Smart class"}
        className="block h-auto w-full"
      />

      <section className="gradient-hero hero-section">
        <div className="mx-auto grid min-h-[620px] w-full max-w-6xl items-center gap-12 px-4 py-16 md:py-20 lg:grid-cols-[1.02fr_.98fr]">
          <div className="max-w-xl">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-muted-foreground">
              <Sparkles className="size-3.5 text-accent" />
              {ar ? "عربي وإنجليزي — بلا ترجمة تلقائية للمحتوى" : "Arabic & English, no auto-translation"}
            </p>
            <h1 className="font-display text-4xl leading-tight font-extrabold sm:text-5xl">
              {ar ? "ذكاؤبيا سمارت كلاس" : "Zakaa2obia Smart class"}
            </h1>
            <p className="mt-3 font-display text-xl font-bold text-primary sm:text-2xl">
              {tagline || (ar ? "منصة للمعلم تحوّل ملفات المنهج إلى دروس وأسئلة تفاعلية" : "A teacher platform that turns syllabus files into interactive lessons and questions")}
            </p>
            <p className="mt-5 max-w-xl text-base text-muted-foreground sm:text-lg">
              {body || (ar
                ? "ارفع ملف المنهج والامتحانات السابقة، واحصل على وحدات ودروس وأهداف وأسئلة مقترحة تعتمدها بنفسك قبل أن يراها أي طالب."
                : "Upload your syllabus and past exams, then review and approve every generated unit, lesson and question before students see it.")}
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link to="/auth" search={{ mode: "signup" }}>{ar ? "أنشئ حسابك مجانًا" : "Create a free account"}</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link to="/pricing">{ar ? "الباقات والأسعار" : "Pricing"}</Link>
              </Button>
            </div>
          </div>

          <div className="flex flex-col items-center gap-4">
          <div className="hero-console" aria-hidden="true">
            <div className="hero-console-head">
              <span className="hero-console-brand"><span className="hero-live-dot" /> Z.S.C / SMART CLASS</span>
              <span className="hero-console-status">{ar ? "نظام تعلم ذكي" : "SMART LEARNING"}</span>
            </div>
            <div className="hero-console-core">
              <div className="hero-orbit">
                <span className="hero-orbit-ring" />
                <span className="hero-orbit-dot" />
                <BookOpenCheck className="size-9" />
              </div>
              <div>
                <p className="hero-console-kicker">{ar ? "من الملف إلى الفهم" : "FROM FILE TO MASTERY"}</p>
                <h2>{ar ? "رحلة تعلم متصلة" : "One connected learning journey"}</h2>
                <p>{ar ? "محتوى موثّق، مراجعة بشرية، وتفاعل يناسب كل طالب." : "Sourced content, teacher review, and interaction for every learner."}</p>
              </div>
            </div>
            <div className="hero-flow">
              {[
                { icon: FileText, label: ar ? "تحليل المنهج" : "Syllabus analysis", meta: "PDF / AI" },
                { icon: ShieldCheck, label: ar ? "اعتماد المعلم" : "Teacher approval", meta: ar ? "مراجعة" : "REVIEW" },
                { icon: LineChart, label: ar ? "تقدم حقيقي" : "Real progress", meta: ar ? "إتقان" : "MASTERY" },
              ].map((step, index) => (
                <div className="hero-flow-step" key={step.label}>
                  <span className="hero-step-icon"><step.icon className="size-5" /></span>
                  <span><strong>{step.label}</strong><small>{step.meta}</small></span>
                  <span className="hero-step-number">0{index + 1}</span>
                </div>
              ))}
            </div>
            <div className="hero-console-foot">
              <span>{ar ? "منهجك • طلابك • لوحة واحدة" : "YOUR CURRICULUM • YOUR STUDENTS • ONE SPACE"}</span>
              <span className="hero-signal"><i /><i /><i /><i /><i /></span>
            </div>
          </div>
          <a
            href="#learning-map"
            onClick={(e) => {
              e.preventDefault();
              document.getElementById("learning-map")?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
            className="text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            {ar ? "اعرف أكتر عن البرنامج وإزاي تستخدمه" : "Learn more about the app and how to use it"}
          </a>
          </div>
        </div>
      </section>

      <LearningMap />

      <section className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-5 px-4 py-10">
        <h2 className="font-display text-2xl font-bold">{ar ? "ابدأ بمنهجك، أو اختر مدرس المادة" : "Start with your syllabus, or find a subject teacher"}</h2>
        <div className="flex flex-wrap gap-3">
          <Button asChild size="lg"><Link to="/auth" search={{ mode: "signup" }}>{ar ? "أنشئ حسابك مجانًا" : "Create a free account"}</Link></Button>
          <Button asChild size="lg" variant="outline"><Link to="/teachers">{ar ? "اختر مدرسك" : "Find your teacher"}</Link></Button>
        </div>
      </section>

      <HomeSearchTabs ar={ar} />
      <FaqSection />

      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        {ar ? "ذكاؤبيا سمارت كلاس — تعليم مبني على الأدلة" : "Zakaa2obia Smart class — evidence-based teaching"}
      </footer>
    </div>
  );
}
