import { useEffect, useState } from "react";
import { ArrowRightLeft, Copy, MessageCircle, Smartphone, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AI_TOPUP_PRICE_EGP, AI_TOPUP_UNITS, onAiLimit, type AiLimitEvent } from "@/lib/ai-limit";
import { useI18n } from "@/lib/i18n";
import { manualPaymentDetails, whatsappSubscriptionUrl } from "@/lib/manual-payments";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

/**
 * Shown when a teacher reaches a monthly AI limit (and from the "extra credit" button on the subscription screen).
 * Mounted once in the root layout; the server's limit error and showAiTopup() open it through a window event.
 * Payment is manual like subscriptions: the teacher pays, sends the proof on WhatsApp, and the admin adds the units.
 */
export function AiLimitDialog() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [event, setEvent] = useState<AiLimitEvent | null>(null);
  const [paying, setPaying] = useState(false);
  const [email, setEmail] = useState("");

  useEffect(() => onAiLimit((e) => { setEvent(e); setPaying(!e.info); }), []);
  useEffect(() => {
    if (!event) return;
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""), () => setEmail(""));
  }, [event]);

  const message = `أرغب في شراء رصيد إضافي للذكاء الاصطناعي: ${AI_TOPUP_UNITS} وحدات — ${AI_TOPUP_PRICE_EGP} ج.م${email ? ` — حسابي: ${email}` : ""}`;
  const whatsappUrl = whatsappSubscriptionUrl(manualPaymentDetails.whatsapp, message);
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); toast.success(ar ? "تم النسخ" : "Copied"); } catch { toast.error(ar ? "تعذر النسخ" : "Copy failed"); }
  };

  return (
    <Dialog open={!!event} onOpenChange={(open) => { if (!open) setEvent(null); }}>
      <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto" dir={ar ? "rtl" : "ltr"}>
        <DialogHeader>
          <DialogTitle>{event?.info ? (ar ? "وصلت للحد المسموح" : "You reached your limit") : ar ? "شراء رصيد إضافي" : "Buy extra credit"}</DialogTitle>
          <DialogDescription className="leading-relaxed">
            {event?.info ? event.text : ar ? event?.text : `Extra credit: ${AI_TOPUP_UNITS} units for EGP ${AI_TOPUP_PRICE_EGP}. One unit is one analysed file, one quiz set or one presentation.`}
          </DialogDescription>
        </DialogHeader>
        {!paying ? (
          <div className="grid gap-2">
            <Button asChild>
              <a href="/pricing"><TrendingUp className="size-4" />{ar ? "ترقية الباقة" : "Upgrade my plan"}</a>
            </Button>
            <Button variant="outline" onClick={() => setPaying(true)}>
              {ar ? `شراء رصيد إضافي (${AI_TOPUP_UNITS} وحدات بـ${AI_TOPUP_PRICE_EGP} ج.م)` : `Buy extra credit (${AI_TOPUP_UNITS} units, EGP ${AI_TOPUP_PRICE_EGP})`}
            </Button>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              {ar
                ? "حوّل المبلغ بإحدى الطرق دي، وابعت إثبات التحويل على واتساب مع إيميل حسابك. الرصيد بيتضاف على حسابك بعد مراجعة الإدارة."
                : "Send the payment by one of these methods, then send the proof on WhatsApp with your account email. The credit is added to your account after the administration checks it."}
            </p>
            {whatsappUrl && (
              <Button asChild className="w-full">
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" />{ar ? "فتح واتساب" : "Open WhatsApp"}</a>
              </Button>
            )}
            {manualPaymentDetails.instapay && (
              <Button variant="outline" className="w-full justify-start" onClick={() => copy(manualPaymentDetails.instapay)}>
                <ArrowRightLeft className="size-4" />{ar ? "إنستاباي" : "InstaPay"}: <span dir="ltr">{manualPaymentDetails.instapay}</span><Copy className="size-4 ms-auto" />
              </Button>
            )}
            {manualPaymentDetails.vodafone_cash && (
              <Button variant="outline" className="w-full justify-start" onClick={() => copy(manualPaymentDetails.vodafone_cash)}>
                <Smartphone className="size-4" />{ar ? "فودافون كاش" : "Vodafone Cash"}: <span dir="ltr">{manualPaymentDetails.vodafone_cash}</span><Copy className="size-4 ms-auto" />
              </Button>
            )}
            {event?.info && <Button variant="ghost" className="w-full" onClick={() => setPaying(false)}>{ar ? "رجوع" : "Back"}</Button>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
