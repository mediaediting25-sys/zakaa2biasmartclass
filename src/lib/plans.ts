import { Building2, Crown, Rocket, Sparkles, Store, Users } from "lucide-react";

/**
 * الباقات المتاحة للاشتراك. الأسعار هنا قيم افتراضية فقط؛ أي تعديل من
 * «إدارة الأسعار والباقات» (جدول platform_plan_overrides) بيظهر فورًا على الصفحة.
 *
 * الأرقام مبنية على تكلفة الذكاء الاصطناعي الحقيقية (Gemini 3.6 Flash بأسعار
 * الفئة المدفوعة من 1 يناير 2027) + هامش. راجع AI_CAPS في src/lib/ai-usage.ts
 * قبل أي تعديل في الحدود.
 */
export const PLANS = [
  {
    id: "starter",
    icon: Rocket,
    comingSoon: false,
    price: { egp: 0, sar: 0, aed: 0, usd: 0 },
    popular: false,
    ar: {
      name: "باقة التجربة",
      blurb: "جرّب المنصة كاملة قبل أي اشتراك",
      cta: "ابدأ مجانًا",
      features: [
        "مقرر واحد فقط",
        "حتى 10 طلاب",
        "تجربة الذكاء الاصطناعي: كتاب كامل + طقم أسئلة + عرض",
        "تقارير أساسية",
      ],
    },
    en: {
      name: "Starter",
      blurb: "Try the full platform before subscribing",
      cta: "Start free",
      features: ["1 course only", "Up to 10 students", "AI trial: one full book + one quiz set + one presentation", "Basic reports"],
    },
  },
  {
    id: "pro",
    icon: Sparkles,
    comingSoon: false,
    price: { egp: 399, sar: 49, aed: 49, usd: 12 },
    popular: true,
    ar: {
      name: "المعلم الفردي",
      blurb: "لمعلم الدروس الخصوصية والمجموعات",
      cta: "اشترك الآن",
      features: [
        "حتى 3 مقررات وحتى 70 طالبًا",
        "12 ملف بالذكاء الاصطناعي شهريًا (بحد أقصى 4 كتب كاملة)",
        "16 طقم أسئلة و5 عروض شهريًا",
        "ربط أولياء الأمور وتقارير تفصيلية",
        "رصيد إضافي في أي وقت لو احتجت أكتر",
      ],
    },
    en: {
      name: "Pro Teacher",
      blurb: "For tutors and small groups",
      cta: "Subscribe now",
      features: [
        "Up to 3 courses and 70 students",
        "12 AI files per month (up to 4 full books)",
        "16 quiz sets and 5 presentations per month",
        "Parent linking and detailed reports",
        "Extra AI credit any time you need it",
      ],
    },
  },
  {
    id: "elite",
    icon: Crown,
    comingSoon: false,
    price: { egp: 599, sar: 99, aed: 99, usd: 18 },
    popular: false,
    ar: {
      name: "المعلم المتميز",
      blurb: "للمعلم الأكثر شعبية أو متعدد المراحل",
      cta: "اشترك الآن",
      features: [
        "مقررات غير محدودة وحتى 250 طالبًا",
        "24 ملف بالذكاء الاصطناعي شهريًا (بحد أقصى 8 كتب كاملة)",
        "20 طقم أسئلة و7 عروض شهريًا",
        "تنبيهات متقدمة ودعم فني عبر واتساب",
        "رصيد إضافي في أي وقت لو احتجت أكتر",
      ],
    },
    en: {
      name: "Elite Teacher",
      blurb: "For popular teachers across grade levels",
      cta: "Subscribe now",
      features: [
        "Unlimited courses, up to 250 students",
        "24 AI files per month (up to 8 full books)",
        "20 quiz sets and 7 presentations per month",
        "Advanced alerts and WhatsApp support",
        "Extra AI credit any time you need it",
      ],
    },
  },
] as const;

/**
 * باقات السناتر: عرض فقط لحد ما نظام الحسابات المتعددة يخلص.
 * مش جزء من PLANS عشان متظهرش في قايمة اشتراك المعلم ولا في شاشة منح
 * الاشتراكات للإدارة، ومفيش لها صف في قاعدة البيانات ولا سعر ولا زر اشتراك.
 */
export const COMING_SOON_PLANS = [
  {
    id: "center_small",
    icon: Store,
    comingSoon: true,
    price: { egp: 0, sar: 0, aed: 0, usd: 0 },
    popular: false,
    ar: {
      name: "سنتر صغير",
      blurb: "3 حسابات معلمين وحتى 300 طالب",
      cta: "قريبًا",
      features: [
        "3 حسابات معلمين",
        "حتى 300 طالب",
        "رصيد ذكاء اصطناعي مشترك",
        "لوحة تحكم موحدة للسنتر",
      ],
    },
    en: {
      name: "Small Center",
      blurb: "3 teacher accounts, up to 300 students",
      cta: "Coming soon",
      features: [
        "3 teacher accounts",
        "Up to 300 students",
        "Shared AI allowance",
        "Combined center dashboard",
      ],
    },
  },
  {
    id: "center",
    icon: Users,
    comingSoon: true,
    price: { egp: 0, sar: 0, aed: 0, usd: 0 },
    popular: false,
    ar: {
      name: "سنتر",
      blurb: "6 حسابات معلمين وحتى 800 طالب",
      cta: "قريبًا",
      features: [
        "6 حسابات معلمين",
        "حتى 800 طالب",
        "رصيد ذكاء اصطناعي مشترك",
        "لوحة تحكم موحدة وتقارير للسنتر",
      ],
    },
    en: {
      name: "Center",
      blurb: "6 teacher accounts, up to 800 students",
      cta: "Coming soon",
      features: [
        "6 teacher accounts",
        "Up to 800 students",
        "Shared AI allowance",
        "Combined dashboard and center reports",
      ],
    },
  },
  {
    id: "center_large",
    icon: Building2,
    comingSoon: true,
    price: { egp: 0, sar: 0, aed: 0, usd: 0 },
    popular: false,
    ar: {
      name: "سنتر كبير / مدرسة",
      blurb: "12 حساب معلم وحتى 2000 طالب",
      cta: "قريبًا",
      features: [
        "12 حساب معلم",
        "حتى 2000 طالب",
        "رصيد ذكاء اصطناعي مشترك",
        "لوحة تحكم موحدة + متابعة كل معلم على حدة",
      ],
    },
    en: {
      name: "Large Center / School",
      blurb: "12 teacher accounts, up to 2,000 students",
      cta: "Coming soon",
      features: [
        "12 teacher accounts",
        "Up to 2,000 students",
        "Shared AI allowance",
        "Combined dashboard plus per-teacher tracking",
      ],
    },
  },
] as const;
