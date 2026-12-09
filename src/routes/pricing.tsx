import { createFileRoute, Link } from "@tanstack/react-router";
import { BadgeCheck } from "lucide-react";
import { useState } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { PLANS, COMING_SOON_PLANS } from "@/lib/plans";
import { publicPlatformOptions, annualPrice } from "@/lib/platform";

import { SiteHeader } from "@/components/SiteHeader";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { SubscriptionPaymentDialog } from "@/components/SubscriptionPaymentDialog";

export const Route = createFileRoute("/pricing")({
  loader: ({ context }) => context.queryClient.ensureQueryData(publicPlatformOptions),
  head: () => ({
    meta: [
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://zakaa2biasmartclass.lovable.app/pricing" },
      { name: "twitter:card", content: "summary_large_image" },
      { title: "الباقات والأسعار — ذكاؤبيا سمارت كلاس | Pricing — Zakaa2obia Smart class" },
      {
        property: "description",
        content:
          "باقات مناسبة للمعلم في مصر والخليج: ابدأ مجانًا، واشترك في الباقة التي تناسب عدد طلابك وملفات الذكاء الاصطناعي. باقات السناتر قريبًا.",
      },
      { property: "og:title", content: "الباقات والأسعار — ذكاؤبيا سمارت كلاس" },
      {
        property: "og:description",
        content: "ابدأ مجانًا واختر الباقة التي تناسب عدد طلابك ومذكراتك.",
      },
    ],
    links: [{ rel: "canonical", href: "https://zakaa2biasmartclass.lovable.app/pricing" }],
  }),
  component: PricingPage,
});

type Currency = "egp" | "sar" | "aed" | "usd";

const CURRENCIES: { id: Currency; ar: string; en: string }[] = [
  { id: "egp", ar: "ج.م", en: "EGP" },
  { id: "sar", ar: "ر.س", en: "SAR" },
  { id: "aed", ar: "د.إ", en: "AED" },
  { id: "usd", ar: "دولار", en: "USD" },
];

// الرصيد الإضافي: نفس عدد الوحدات في كل عملة (4 وحدات؛ الوحدة = ملف تحليل أو طقم أسئلة أو عرض)، والسعر متدرج مع أسعار الباقات.
const ADDONS = {
  egp: { ar: "100 ج.م = 4 وحدات إضافية (ملف أو طقم أسئلة أو عرض)", en: "EGP 100 = 4 extra units (a file, a quiz set or a presentation)" },
  sar: { ar: "8 ر.س = 4 وحدات إضافية (ملف أو طقم أسئلة أو عرض)", en: "SAR 8 = 4 extra units (a file, a quiz set or a presentation)" },
  aed: { ar: "8 د.إ = 4 وحدات إضافية (ملف أو طقم أسئلة أو عرض)", en: "AED 8 = 4 extra units (a file, a quiz set or a presentation)" },
  usd: { ar: "8 دولار = 4 وحدات إضافية (ملف أو طقم أسئلة أو عرض)", en: "$8 = 4 extra units (a file, a quiz set or a presentation)" },
} as const;

const ALL_CARDS = [...PLANS, ...COMING_SOON_PLANS];

function PricingPage() {
  const { locale } = useI18n();
  const { data } = useSuspenseQuery(publicPlatformOptions);
  const ar = locale === "ar";
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [currency, setCurrency] = useState<Currency>("egp");
  const [selectedPlan, setSelectedPlan] = useState<{ name: string; amount: string; cycle: string } | null>(null);

  const symbol = CURRENCIES.find((c) => c.id === currency)?.[ar ? "ar" : "en"] ?? "EGP";

  return (
    <div className="min-h-screen">
      <SiteHeader />

      <main className="mx-auto w-full max-w-6xl px-4 py-12">
        <div className="mx-auto max-w-2xl text-center">
          <h1 className="font-display text-3xl font-extrabold sm:text-4xl">
            {ar ? "باقات تناسب كل معلم" : "Plans for every teacher"}
          </h1>
          <p className="mt-3 text-muted-foreground">
            {ar
              ? "ابدأ مجانًا، واختر الباقة حسب عدد طلابك وعدد المذكرات التي تريد رفعها بالذكاء الاصطناعي."
              : "Start free, then pick a plan by your student count and AI uploads."}
          </p>
        </div>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <div className="flex rounded-full border border-border bg-card p-1">
            {(["monthly", "yearly"] as const).map((p) => (
              <Button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={
                  "rounded-full px-4 py-1.5 text-sm font-medium transition-colors " +
                  (period === p
                    ? "bg-primary text-primary-foreground"
                    : "bg-transparent text-foreground hover:bg-muted")
                }
              >
                {p === "monthly" ? (ar ? "شهري" : "Monthly") : ar ? "سنوي — وفّر شهرين" : "Yearly — 2 months free"}
              </Button>
            ))}
          </div>
          <div className="flex rounded-full border border-border bg-card p-1">
            {CURRENCIES.map((c) => (
              <Button
                key={c.id}
                type="button"
                onClick={() => setCurrency(c.id)}
                className={
                  "rounded-full px-4 py-1.5 text-sm font-medium transition-colors " +
                  (currency === c.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-transparent text-foreground hover:bg-muted")
                }
              >
                {c[ar ? "ar" : "en"]}
              </Button>
            ))}
          </div>
        </div>

        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {ALL_CARDS.map((plan) => {
            const override = data.plans.find(p => p.id === plan.id);
            // الدرهم مش متخزن لوحده بعد: بياخد نفس رقم الريال، فتعديل واحد في «إدارة الأسعار» بيحرك الاتنين.
            const stored = !override
              ? undefined
              : currency === "egp"
                ? override.price_egp
                : currency === "usd"
                  ? override.price_usd
                  : override.price_sar;
            const fallback =
              currency === "egp" ? plan.price.egp
                : currency === "usd" ? plan.price.usd
                  : currency === "sar" ? plan.price.sar
                    : plan.price.aed;
            const monthly = stored ?? fallback;
            const price = period === "yearly" ? annualPrice(monthly) : monthly;
            const name = (ar ? override?.name_ar : override?.name_en) || plan[ar ? "ar" : "en"].name;
            const blurb = plan[ar ? "ar" : "en"].blurb;
            const features = override ? (ar ? override.features_ar : override.features_en) : plan[ar ? "ar" : "en"].features;
            return (
              <article
                key={plan.id}
                className={
                  "relative flex flex-col p-6 " +
                  (plan.popular ? "surface ring-2 ring-primary" : plan.comingSoon ? "surface border-dashed" : "surface")
                }
              >
                {plan.comingSoon ? (
                  <span className="absolute -top-3 start-6 rounded-full border border-border bg-card px-3 py-0.5 text-xs font-semibold text-muted-foreground">
                    {ar ? "قريبًا" : "Coming soon"}
                  </span>
                ) : plan.popular ? (
                  <span className="absolute -top-3 start-6 rounded-full bg-primary px-3 py-0.5 text-xs font-semibold text-primary-foreground">
                    {ar ? "الأكثر اختيارًا" : "Most popular"}
                  </span>
                ) : null}
                <span className="grid size-10 place-items-center rounded-xl bg-secondary text-secondary-foreground">
                  <plan.icon className="size-5" />
                </span>
                <h2 className="mt-4 font-display text-lg font-bold">{name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{blurb}</p>
                {plan.comingSoon ? (
                  <p className="mt-4 font-display text-2xl font-extrabold text-muted-foreground">
                    {ar ? "قريبًا" : "Coming soon"}
                  </p>
                ) : (
                  <p className="mt-4 flex items-baseline gap-1" dir="ltr">
                    <span className="font-display text-3xl font-extrabold">{price}</span>
                    <span className="text-sm text-muted-foreground">
                      {symbol} / {period === "yearly" ? (ar ? "سنة" : "year") : ar ? "شهر" : "month"}
                    </span>
                  </p>
                )}
                <ul className="mt-5 flex-1 space-y-2.5 text-sm">
                  {features.map((f) => (
                    <li key={f} className="flex items-start gap-2">
                      <BadgeCheck className="mt-0.5 size-4 shrink-0 text-accent" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
                {plan.comingSoon ? (
                  <p className="mt-6 rounded-md border border-border px-3 py-2 text-center text-sm text-muted-foreground">
                    {ar ? "الاشتراك هيفتح قريبًا" : "Subscriptions open soon"}
                  </p>
                ) : plan.id === "starter" ? (
                  <Button asChild className="mt-6 w-full" variant="outline">
                    <Link to="/auth" search={{ mode: "signup" }}>{plan[ar ? "ar" : "en"].cta}</Link>
                  </Button>
                ) : (
                  <Button
                    className="mt-6 w-full"
                    variant={plan.popular ? "default" : "outline"}
                    onClick={() => setSelectedPlan({ name, amount: `${price} ${symbol}`, cycle: period })}
                  >
                    {plan[ar ? "ar" : "en"].cta}
                  </Button>
                )}
              </article>
            );
          })}
        </div>

        <section className="surface mt-10 p-6 sm:p-8">
          <h2 className="font-display text-xl font-bold">
            {ar ? "إذا خلص رصيد الذكاء الاصطناعي" : "If your AI credit runs out"}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {ar
              ? "كل باقة تشمل رصيدًا شهريًا للذكاء الاصطناعي (ملفات وأطقم أسئلة وعروض). لو خلص خلال الشهر، يظل كل الطلاب يحلون ويظهر لهم النتائج والتقارير بشكل طبيعي، ويمكنك شراء رصيد إضافي فقط إذا أردت رفع مذكرات جديدة."
              : "Each plan includes a monthly AI allowance (files, quiz sets and presentations). If it runs out, students keep solving and reports keep working normally — buy extra credits only when you want new uploads."}
          </p>
          <p className="mt-3 text-sm font-medium" dir={ar ? "rtl" : "ltr"}>
            {ar ? "رصيد إضافي: " : "Extra credit: "}
            {ADDONS[currency][ar ? "ar" : "en"]}
          </p>
        </section>

        <div className="mt-10 text-center">
          <Button asChild size="lg">
            <Link to="/auth" search={{ mode: "signup" }}>{ar ? "ابدأ الآن مجانًا" : "Get started free"}</Link>
          </Button>
        </div>
      </main>
      {selectedPlan && <SubscriptionPaymentDialog open onOpenChange={open => { if (!open) setSelectedPlan(null); }} planName={selectedPlan.name} amount={selectedPlan.amount} cycle={selectedPlan.cycle} />}

      <footer className="border-t border-border py-8 text-center text-sm text-muted-foreground">
        {ar ? "ذكاؤبيا سمارت كلاس — تعليم مبني على الأدلة" : "Zakaa2obia Smart class — evidence-based teaching"}
      </footer>
    </div>
  );
}
