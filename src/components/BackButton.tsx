import { useRouter } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

export function BackButton({ className = "" }: { className?: string }) {
  const { tr } = useI18n();
  const router = useRouter();
  /**
   * الرجوع آمن بس لو فيه خطوة سابقة جوه الموقع نفسه. اللي بيدخل من لينك مباشر (واتساب مثلًا)
   * مؤشره 0، وكان الزرار بيرجّعه لصفحة فاضية بره الموقع (about:blank). دلوقتي بيروح للرئيسية.
   * التنقل العادي جوه البرنامج زي ما هو بالحرف.
   */
  const goBack = () => {
    const index = (window.history.state as { __TSR_index?: number } | null)?.__TSR_index;
    if (typeof index === "number" && index > 0) router.history.back();
    else router.navigate({ to: "/" });
  };
  return (
    <Button variant="ghost" size="sm" onClick={goBack} aria-label={tr("رجوع")} className={className}>
      <ArrowRight className="size-4 ltr:rotate-180" />
      <span className="hidden sm:inline">{tr("رجوع")}</span>
    </Button>
  );
}
