import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRightLeft, CalendarClock, Copy, MessageCircle, Smartphone, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AI_TOPUP_PRICE_EGP, AI_TOPUP_UNITS, onAiLimit, type AiLimitEvent } from "@/lib/ai-limit";
import { useI18n } from "@/lib/i18n";
import { manualPaymentDetails, whatsappSubscriptionUrl } from "@/lib/manual-payments";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

/** Only the call this dialog makes; the generated Supabase types learn the function after the migration runs. */
const db = supabase as unknown as { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ error: { message: string } | null }> };

/**
 * Shown when a teacher reaches a monthly AI limit (and from the "extra credit" button on the subscription screen).
 * Mounted once in the root layout; the server's limit error and showAiTopup() open it through a window event.
 * Payment is manual like subscriptions: the request is recorded for the admin, the teacher pays, sends the proof
 * on WhatsApp, and the admin approves it, which adds the units to the account.
 */
export function AiLimitDialog() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const navigate = useNavigate();
  const [event, setEvent] = useState<AiLimitEvent | null>(null);
  const [paying, setPaying] = useState(false);
  const [sending, setSending] = useState(false);
  const [email, setEmail] = useState("");

  // Always start on the request button, even when opened from the subscription screen: the pending row
  // must be written before the payment details are shown, otherwise the teacher pays with no record.
  useEffect(() => onAiLimit((e) => { setEvent(e); setPaying(false); setSending(false); }), []);
  useEffect(() => {
    if (!event) return;
    supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""), () => setEmail(""));
  }, [event]);

  const message = `أرغب في شراء رصيد إضافي للذكاء الاصطناعي: ${AI_TOPUP_UNITS} وحدات — ${AI_TOPUP_PRICE_EGP} ج.م${email ? ` — حسابي: ${email}` : ""}`;
  const whatsappUrl = whatsappSubscriptionUrl(manualPaymentDetails.whatsapp, message);
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); toast.success(ar ? "تم النسخ" : "Copied"); } catch { toast.error(ar ? "تعذر النسخ" : "Copy failed"); }
  };

  // The click records a pending request for the admin, then shows the payment details.
  const requestTopup = async () => {
    setSending(true);
    const { error } = await db.rpc("request_ai_topup", { _units: AI_TOPUP_UNITS, _note: email ? `حساب: ${email}` : "" });
    setSending(false);
    if (error) { toast.error(ar ? "تعذر تسجيل الطلب — حاول مرة أخرى" : "Could not record the request — try again"); return; }
    setPaying(true);
    toast.success(ar ? "سجلنا طلبك — حوّل المبلغ وابعت الإثبات على واتساب" : "Request recorded — send the payment and the proof on WhatsApp");
  };

  return (
    <Dialog open={!!event} onOpenChange={(open) => { if (!open) { setEvent(null); setPaying(false); } }}>
      <DialogContent className="max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto" dir={ar ? "rtl" : "ltr"}>
        <DialogHeader>
          <DialogTitle>
            {event?.expired
              ? (ar ? "انتهت مدة التجربة أو الاشتراك" : "Your trial or subscription has ended")
              : event?.info ? (ar ? "وصلت للحد المسموح" : "You reached your limit") : ar ? "شراء رصيد إضافي" : "Buy extra credit"}
          </DialogTitle>
          <DialogDescription className="leading-relaxed">
            {event?.expired || event?.info ? event.text : ar ? event?.text : `Extra credit: ${AI_TOPUP_UNITS} units for EGP ${AI_TOPUP_PRICE_EGP}. One unit is one analysed file, one quiz set or one presentation.`}
          </DialogDescription>
        </DialogHeader>
        {event?.expired ? (
          <div className="grid gap-2">
            <Button asChild>
              <Link to="/pricing" onClick={() => setEvent(null)}><TrendingUp className="size-4" />{ar ? "اشترك الآن" : "Subscribe now"}</Link>
            </Button>
            <Button variant="outline" onClick={() => { setEvent(null); navigate({ to: "/teacher" }); }}>
              <CalendarClock className="size-4" />{ar ? "اطلب تجديد الاشتراك" : "Request a renewal"}
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {ar
                ? "اطلب التجديد من «اشتراكي» في لوحتك: تختار الباقة وتشوف طرق الدفع، والإدارة بتفعّل الحساب بعد وصول المبلغ. قراءة مقرراتك وتقاريرك شغالة زي ما هي."
                : "Request the renewal from «My subscription» on your dashboard: pick a plan, see the payment methods, and the administration activates the account once the payment arrives. Reading your courses and reports keeps working."}
            </p>
          </div>
        ) : !paying ? (
          <div className="grid gap-2">
            <Button asChild>
              <a href="/pricing"><TrendingUp className="size-4" />{ar ? "ترقية الباقة" : "Upgrade my plan"}</a>
            </Button>
            <Button variant="outline" disabled={sending} onClick={requestTopup}>
              {sending
                ? (ar ? "جارٍ تسجيل الطلب…" : "Recording the request…")
                : (ar ? `شراء رصيد إضافي (${AI_TOPUP_UNITS} وحدات بـ${AI_TOPUP_PRICE_EGP} ج.م)` : `Buy extra credit (${AI_TOPUP_UNITS} units, EGP ${AI_TOPUP_PRICE_EGP})`)}
            </Button>
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p className="rounded-lg border border-primary/30 bg-primary/10 p-3 text-primary">
              {ar
                ? "سجلنا طلبك عند الإدارة. حوّل المبلغ بإحدى الطرق دي، وابعت إثبات التحويل على واتساب مع إيميل حسابك، والرصيد بيتضاف بعد المراجعة."
                : "Your request is recorded for the administration. Send the payment by one of these methods, then send the proof on WhatsApp with your account email; the credit is added after the review."}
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
