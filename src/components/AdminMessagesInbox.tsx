import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Megaphone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { formatDay } from "@/lib/date-format";
import { untypedMessages, type AdminMessage, type MessageKind } from "@/lib/admin-messages";
import { Badge } from "./ui/badge";

const BUCKET = "admin-message-images";

function MessageImage({ path, alt }: { path: string; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    supabase.storage
      .from(BUCKET)
      .createSignedUrl(path, 3600)
      .then(({ data }) => {
        if (live) setUrl(data?.signedUrl ?? null);
      });
    return () => {
      live = false;
    };
  }, [path]);
  if (!url) return null;
  return <img src={url} alt={alt} className="mt-3 max-h-64 rounded-xl" />;
}

/** Shows active messages sent by the platform administration to one audience (plus messages to everyone). */
export function AdminMessagesInbox({ audience }: { audience: "teachers" | "students" | "parents" }) {
  const { tr } = useI18n();
  const kindLabels: Record<MessageKind, string> = {
    news: tr("خبر"),
    update: tr("تحديث"),
    warning: tr("تحذير"),
    reward: tr("تكريم"),
  };
  const messages = useQuery({
    queryKey: ["admin-messages-inbox", audience],
    refetchInterval: 60_000,
    queryFn: async (): Promise<AdminMessage[]> => {
      const { data: sessionData } = await supabase.auth.getSession();
      const uid = sessionData.session?.user.id;
      if (!uid) return [];
      const { data, error } = await untypedMessages
        .from("admin_messages")
        .select("id, audience, kind, body, image_path, recipient_id, recipient_label, created_by, created_at, active")
        .eq("active", true)
        .or(`audience.in.(${audience},all),and(audience.eq.user,recipient_id.eq.${uid})`)
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data ?? [];
    },
  });
  if (!messages.data?.length) return null;
  return (
    <section aria-label={tr("رسائل الإدارة")} className="surface mb-8 space-y-4 rounded-2xl p-4">
      <h2 className="flex items-center gap-2 font-bold">
        <Megaphone className="size-5 text-primary" />
        {tr("رسائل الإدارة")}
      </h2>
      <ul className="space-y-3">
        {messages.data.map((m) => (
          <li key={m.id} className="rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={m.kind === "warning" ? "destructive" : m.kind === "reward" ? "default" : "secondary"}>
                {kindLabels[m.kind]}
              </Badge>
              {m.audience === "user" && <Badge variant="outline">{tr("رسالة خاصة لك")}</Badge>}
              <span className="text-xs text-muted-foreground" dir="ltr">
                <span dir="ltr">{formatDay(m.created_at, true)}</span>
              </span>
            </div>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.body}</p>
            {m.image_path && <MessageImage path={m.image_path} alt={tr("صورة مرفقة برسالة الإدارة")} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
