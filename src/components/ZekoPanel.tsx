import { useEffect, useRef, useState } from "react";
import { useLocation } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { MessageCircle, Send, X } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import { ZekoButton } from "@/components/ZekoButton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import { askZeko } from "@/lib/assistant.functions";

type Entry = {
  id: string;
  slug: string;
  title_ar: string;
  title_en: string;
  steps_ar: string[];
  steps_en: string[];
  links: string[];
};

type Message =
  | { id: number; from: "user"; text: string }
  | {
      id: number;
      from: "zeko";
      text: string;
      entry?: Entry;
      handoff?: string | null;
      refused?: true;
      /** The language of the question, so the answer comes back in the same language. */
      lang?: "ar" | "en";
    };

/**
 * The answer comes back in the language the person asked in, whatever the interface is set to, so a
 * question typed in English gets the English title and steps even on an Arabic screen. If an entry
 * has no English yet, the Arabic shows instead of an empty answer.
 */
function entryText(message: { entry?: Entry; lang?: "ar" | "en" }) {
  const entry = message.entry as Entry;
  if (message.lang === "en") {
    return {
      title: entry.title_en || entry.title_ar,
      steps: entry.steps_en.length ? entry.steps_en : entry.steps_ar,
    };
  }
  return { title: entry.title_ar, steps: entry.steps_ar };
}

const copy = {
  ar: {
    title: "زيكو",
    subtitle: "مساعدك فى سمارت كلاس",
    intro: "أهلاً 👋 أنا زيكو. اسألني عن أي خطوة في البرنامج وهقولك عليها بالتفصيل، ولو مش عارف حاجة هوجّهك لحد من الفريق.",
    placeholder: "اكتب سؤالك…",
    send: "ابعت",
    close: "إغلاق",
    thinking: "بفكر…",
    unknown: "مش عارف أرد على ده بثقة. الأفضل تكلم حد من الفريق وهو هيساعدك.",
    outOfScope: "الموضوع ده برّه اللي أقدر أساعد فيه. كلم حد من الفريق.",
    rateLimited: "استنى شوية وجرّب تاني.",
    error: "حصلت مشكلة في الاتصال. جرّب تاني.",
    handoff: "كلم حد من الفريق",
    suggestionsTitle: "تقدر تسألني:",
    suggestions: ["إزاي أعمل حساب؟", "إزاي ألاقي معلم؟", "إزاي الطالب ينضم لمقرر؟", "إزاي أتابع ابني؟", "الباقات والأسعار إزاي؟"],
    note: "زيكو بيرد من دليل مكتوب بإيد الفريق، مش من بياناتك.",
    wa: "أهلاً، عندي سؤال في البرنامج: {0}",
    waScreen: "الصفحة: {0}",
  },
  en: {
    title: "Zeko",
    subtitle: "Your assistant in SmartClass",
    intro: "Hi 👋 I'm Zeko. Ask me about any step in the platform and I'll walk you through it, and if I don't know something I'll point you to a person.",
    placeholder: "Type your question…",
    send: "Send",
    close: "Close",
    thinking: "Thinking…",
    unknown: "I don't know this one well enough to answer. Better to talk to someone on the team.",
    outOfScope: "That is outside what I can help with. Talk to someone on the team.",
    rateLimited: "Give it a moment and try again.",
    error: "Something went wrong. Try again.",
    handoff: "Talk to the team",
    suggestionsTitle: "You can ask:",
    suggestions: ["How do I create an account?", "How do I find a teacher?", "How does a student join a course?", "How do I follow my child?", "What do the plans cost?"],
    note: "Zeko answers from a guide the team writes, not from your data.",
    wa: "Hello, I have a question about the platform: {0}",
    waScreen: "Page: {0}",
  },
} as const;

function whatsappUrl(number: string | null | undefined, question: string, screen: string, ar: boolean) {
  const digits = String(number ?? "").replace(/[^0-9]/g, "");
  if (!digits) return null;
  const text = copy[ar ? "ar" : "en"];
  const body = [text.wa.replace("{0}", question), screen ? text.waScreen.replace("{0}", screen) : ""].filter(Boolean).join("\n");
  return `https://wa.me/${digits}?text=${encodeURIComponent(body)}`;
}

/**
 * Zeko's picture, from the settings the admin screen writes: the header and every reply inside the
 * chat use this one picture. Until a picture is uploaded the letter «ز» stands in for it.
 */
function ZekoFace({ url, small = false }: { url: string; small?: boolean }) {
  const box = small ? "size-6 text-[11px]" : "size-9 text-sm";
  if (url) return <img src={url} alt="" aria-hidden="true" className={`${box} shrink-0 rounded-full object-cover`} />;
  return <span aria-hidden="true" className={`${box} grid shrink-0 place-items-center rounded-full bg-primary/15 font-bold text-primary`}>ز</span>;
}

/** The way out when Zeko cannot answer: a WhatsApp message with the question already written. */
function Handoff({ number, screen, ar, label }: { number: string | null | undefined; screen: string; ar: boolean; label: string }) {
  const href = whatsappUrl(number, ar ? "من زيكو" : "from Zeko", screen, ar);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground"
    >
      <MessageCircle className="size-3.5" />{label}
    </a>
  );
}

function ZekoPanel({ open, avatar, onClose }: { open: boolean; avatar: string; onClose: () => void }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const t = copy[ar ? "ar" : "en"];
  const pathname = useLocation({ select: (location) => location.pathname });
  const ask = useServerFn(askZeko);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const nextId = useRef(1);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setDraft("");
    setMessages((current) => [...current, { id: nextId.current++, from: "user", text: question }]);
    setBusy(true);
    try {
      const result = await ask({ data: { question, screen: pathname } });
      if (result.kind === "answer") {
        setMessages((current) => [...current, { id: nextId.current++, from: "zeko", text: "", entry: result.entry, handoff: result.supportWhatsapp, lang: result.lang }]);
      } else {
        const reason = result.reason ?? "unknown";
        const text = reason === "out_of_scope" ? t.outOfScope : reason === "rate_limited" ? t.rateLimited : t.unknown;
        setMessages((current) => [...current, { id: nextId.current++, from: "zeko", text, handoff: result.supportWhatsapp, refused: true, lang: result.lang }]);
      }
    } catch {
      setMessages((current) => [...current, { id: nextId.current++, from: "zeko", text: t.error, refused: true }]);
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    /* The panel opens above the button, so it uses the same physical left as the button (not inline-start, which is the right side in RTL). */
    <div className="fixed z-50" style={{ left: "1rem", bottom: "calc(4.75rem + env(safe-area-inset-bottom))" }}>
      <section
        role="dialog"
        aria-label={t.title}
        className="surface flex max-h-[min(30rem,calc(100dvh-9rem))] min-h-[17rem] w-[min(23rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border shadow-xl"
      >
        <header className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
          <ZekoFace url={avatar} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-bold">{t.title}</span>
            <span className="block truncate text-xs text-muted-foreground">{t.subtitle}</span>
          </span>
          <button type="button" onClick={onClose} aria-label={t.close} className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <X className="size-4" />
          </button>
        </header>

        <div ref={listRef} aria-live="polite" className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3">
          <div className="flex items-start gap-2">
            <ZekoFace url={avatar} small />
            <p className="min-w-0 flex-1 rounded-xl bg-muted px-3 py-2 text-sm leading-relaxed">{t.intro}</p>
          </div>

          {messages.map((message) => message.from === "user" ? (
            <p key={message.id} className="ms-auto max-w-[85%] rounded-xl bg-primary/15 px-3 py-2 text-sm leading-relaxed">{message.text}</p>
          ) : (
            <div key={message.id} className="flex items-start gap-2">
              <ZekoFace url={avatar} small />
              <div className="min-w-0 max-w-[92%] space-y-2">
              {message.entry ? (
                <div className="rounded-xl bg-muted px-3 py-2 text-sm leading-relaxed">
                  <p className="font-semibold">{entryText(message).title}</p>
                  <ol className="mt-2 space-y-1.5">
                    {entryText(message).steps.map((step, index) => (
                      <li key={index} className="flex items-start gap-2">
                        <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">{index + 1}</span>
                        <span className="min-w-0 flex-1">{step}</span>
                      </li>
                    ))}
                  </ol>
                  {message.entry.links.length > 0 && (
                    <p className="mt-2 flex flex-wrap gap-2">
                      {message.entry.links.map((link) => (
                        <a key={link} href={link} onClick={onClose} dir="ltr" className="rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-primary">{link}</a>
                      ))}
                    </p>
                  )}
                </div>
              ) : (
                <p className="rounded-xl bg-muted px-3 py-2 text-sm leading-relaxed">{message.text}</p>
              )}
              <Handoff number={message.handoff} screen={pathname} ar={ar} label={t.handoff} />
              </div>
            </div>
          ))}

          {busy && <p className="rounded-xl bg-muted px-3 py-2 text-sm text-muted-foreground">{t.thinking}</p>}
          {!messages.length && (
            <div className="space-y-2 pt-1">
              <p className="text-xs font-semibold text-muted-foreground">{t.suggestionsTitle}</p>
              <div className="flex flex-wrap gap-2">
                {t.suggestions.map((suggestion) => (
                  <button key={suggestion} type="button" onClick={() => { void send(suggestion); }} className="rounded-full border border-border px-2.5 py-1 text-xs transition-colors hover:bg-muted">{suggestion}</button>
                ))}
              </div>
            </div>
          )}
        </div>

        <form className="shrink-0 border-t border-border px-3 py-2.5" onSubmit={(event) => { event.preventDefault(); void send(draft); }}>
          <div className="flex items-center gap-2">
            <Input ref={inputRef} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={t.placeholder} aria-label={t.placeholder} maxLength={300} className="min-w-0 flex-1" />
            <Button type="submit" size="sm" disabled={busy || draft.trim().length < 3} aria-label={t.send}><Send className="size-4" /></Button>
          </div>
          <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">{t.note}</p>
        </form>
      </section>
    </div>
  );
}

/**
 * The button and the panel share one open state, and neither shows on the admin screens. They also
 * share one picture: a single small read of the public settings row, refreshed each time the panel
 * opens, so the launcher, the header and the replies never disagree.
 */
export function ZekoWidget() {
  const [open, setOpen] = useState(false);
  const [avatar, setAvatar] = useState("");
  const pathname = useLocation({ select: (location) => location.pathname });

  useEffect(() => {
    let live = true;
    const db = supabase as unknown as { from: (table: string) => any };
    db.from("platform_settings")
      .select("assistant_avatar_url")
      .eq("id", "public")
      .maybeSingle()
      .then(({ data }: { data: { assistant_avatar_url?: string } | null }) => {
        if (live) setAvatar(String(data?.assistant_avatar_url ?? ""));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open]);

  if (pathname.startsWith("/admin")) return null;
  return (
    <>
      <ZekoButton open={open} avatar={avatar} onClick={() => setOpen((value) => !value)} />
      <ZekoPanel open={open} avatar={avatar} onClose={() => setOpen(false)} />
    </>
  );
}
