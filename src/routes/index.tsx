import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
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
    { q: "كيف يضيف المعلم طلابه؟", a: "يشارك المعلم كود الانضمام الخاص بالمقرر مع طلابه، أو يقبل طلبات الانضمام التي تصله من دليل المعلمين." },
    { q: "هل يرى الطالب مواد معلمين آخرين؟", a: "لا، الطالب يرى فقط المواد المعتمدة من المعلم الذي انضم إليه." },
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

  return (
    <div className="min-h-screen">
      <SiteHeader />

      <div
        className="relative mx-auto w-full max-w-6xl"
        style={{
          maskImage: "linear-gradient(to right, transparent 0%, #000 5%, #000 95%, transparent 100%)",
          WebkitMaskImage: "linear-gradient(to right, transparent 0%, #000 5%, #000 95%, transparent 100%)",
        }}
      >
        <img
          src={heroBanner}
          width={1672}
          height={941}
          fetchPriority="high"
          decoding="async"
          alt={ar ? "ذكاؤبيا سمارت كلاس" : "Zakaa2obia Smart class"}
          className="block h-auto w-full"
          style={{
            maskImage: "linear-gradient(to bottom, #000 0%, #000 82%, transparent 100%)",
            WebkitMaskImage: "linear-gradient(to bottom, #000 0%, #000 82%, transparent 100%)",
          }}
        />
      </div>

      <section className="gradient-hero hero-section">
        <div className="mx-auto grid min-h-[620px] w-full max-w-6xl items-center gap-12 px-4 py-16 md:py-20 lg:grid-cols-[1.02fr_.98fr]">
          <div className="max-w-xl">
            <p className="text-xs font-semibold tracking-[0.18em] text-primary sm:text-sm">
              {ar ? "ذكاؤبيا سمارت كلاس" : "Zakaa2obia Smart class"}
            </p>
            <h1 className="mt-2 font-display text-4xl leading-[1.15] font-extrabold sm:text-5xl lg:text-6xl">
              {ar ? (
                <>
                  درّس أسرع، صحّح{" "}
                  <span className="bg-gradient-to-l from-primary to-accent bg-clip-text text-transparent">أذكى</span>، تابع كل طالب
                </>
              ) : (
                <>
                  Teach faster, grade{" "}
                  <span className="bg-gradient-to-l from-primary to-accent bg-clip-text text-transparent">smarter</span>, follow every student
                </>
              )}
            </h1>
            <p className="mt-3 max-w-xl font-display text-lg font-bold sm:text-xl">
              {ar
                ? "منصة مصرية بتفهم منهجك: ترفع الملف، تطلع الدروس والأسئلة، وتشوف تقدم كل طالب في مكان واحد."
                : "An Egyptian platform that understands your syllabus: upload the file, get the lessons and questions, and see every student's progress in one place."}
            </p>
            <p className="mt-4 max-w-xl text-base text-muted-foreground sm:text-lg">
              {ar
                ? "ارفع ملف المنهج والامتحانات السابقة، وذكاؤبيا سمارت كلاس يطلعلك وحدات ودروس وأهداف وأسئلة مقترحة. راجع واعتمد بنفسك، ومفيش حاجة بتوصل لطالبك قبل موافقتك."
                : "Upload your syllabus and past exams, and Zakaa2obia Smart class drafts units, lessons, objectives and questions. Review and approve them yourself. Nothing reaches your student before you approve it."}
            </p>
            <p className="mt-3 text-sm font-medium sm:text-base">
              <mark className="rounded-md bg-accent/30 px-2 py-1 font-extrabold text-foreground ring-1 ring-accent/40">
                {ar ? "فهرس كامل للمعلمين والسناتر" : "A full directory of teachers and centers"}
              </mark>
              <span className="ms-1 text-primary">{ar ? "— عشان ولي الأمر يختار بسهولة." : ", so parents can choose easily."}</span>
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" className="h-12 px-7 text-base font-bold">
                <Link to="/auth" search={{ mode: "signup" }}>{ar ? "أنشئ حسابك مجانًا" : "Create a free account"}</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-12 px-7 text-base font-bold">
                <Link to="/pricing">{ar ? "الباقات والأسعار" : "Pricing"}</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-12 px-7 text-base font-bold">
                <Link to="/teachers">{ar ? "اختر معلمك" : "Find your teacher"}</Link>
              </Button>
            </div>
          </div>

          <div className="flex w-full flex-col items-center gap-4">
            <LearningMap />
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

      <section className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-5 px-4 py-10">
        <h2 className="font-display text-2xl font-bold">{ar ? "ابدأ بمنهجك، أو اختر معلم المادة" : "Start with your syllabus, or find a subject teacher"}</h2>
        <div className="flex flex-wrap gap-3">
          <Button asChild size="lg"><Link to="/auth" search={{ mode: "signup" }}>{ar ? "أنشئ حسابك مجانًا" : "Create a free account"}</Link></Button>
          <Button asChild size="lg" variant="outline"><Link to="/pricing">{ar ? "الباقات والأسعار" : "Pricing"}</Link></Button>
          <Button asChild size="lg" variant="outline"><Link to="/teachers">{ar ? "اختر معلمك" : "Find your teacher"}</Link></Button>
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
