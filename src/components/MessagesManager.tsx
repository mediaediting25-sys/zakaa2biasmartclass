import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Megaphone, Eye, EyeOff, Trash2, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useI18n } from "@/lib/i18n";
import { formatDayTime } from "@/lib/date-format";
import {
  untypedMessages,
  messageAudiences,
  messageKinds,
  messageImagePath,
  recipientCanSeeMessages,
  recipientLabel,
  type MessageRecipient,
  type AdminMessage,
  type MessageAudience,
  type MessageKind,
} from "@/lib/admin-messages";
import { Button } from "./ui/button";
import { Textarea } from "./ui/textarea";
import { Input } from "./ui/input";
import { Badge } from "./ui/badge";

const BUCKET = "admin-message-images";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function MessagesManager({ userId }: { userId: string }) {
  const { tr } = useI18n();
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<MessageAudience>("teachers");
  const [kind, setKind] = useState<MessageKind>("news");
  const [image, setImage] = useState<File | null>(null);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipient, setRecipient] = useState<MessageRecipient | null>(null);
  const [lookupState, setLookupState] = useState<"idle" | "loading" | "notfound" | "error">("idle");

  const audienceLabels: Record<MessageAudience, string> = {
    teachers: tr("المعلمون"),
    students: tr("الطلاب"),
    parents: tr("أولياء الأمور"),
    all: tr("الجميع"),
    user: tr("مستخدم محدد"),
  };
  const kindLabels: Record<MessageKind, string> = {
    news: tr("خبر"),
    update: tr("تحديث"),
    warning: tr("تحذير"),
    reward: tr("تكريم"),
  };

  const list = useQuery({
    queryKey: ["admin-messages", userId],
    queryFn: async (): Promise<AdminMessage[]> => {
      const { data, error } = await untypedMessages
        .from("admin_messages")
        .select("id, audience, kind, body, image_path, recipient_id, recipient_label, created_by, created_at, active")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["admin-messages"] });
    await qc.invalidateQueries({ queryKey: ["admin-messages-inbox"] });
  };

  const lookup = async () => {
    const email = recipientEmail.trim();
    if (!email) return;
    setLookupState("loading");
    setRecipient(null);
    const { data, error } = await (supabase as unknown as { rpc: (fn: string, args: object) => Promise<{ data: MessageRecipient[] | null; error: unknown }> }).rpc("find_message_recipient", { _email: email });
    if (error) return setLookupState("error");
    const found = data?.[0];
    if (!found) return setLookupState("notfound");
    setRecipient(found);
    setLookupState("idle");
  };

  const send = useMutation({
    mutationFn: async () => {
      const text = body.trim();
      if (!text) throw new Error("Empty message");
      if (audience === "user" && !recipient) throw new Error("No recipient");
      if (image && (!image.type.startsWith("image/") || image.size > MAX_IMAGE_BYTES)) throw new Error("Invalid image");
      const { data: rows, error: insertError } = await untypedMessages
        .from("admin_messages")
        .insert(
          audience === "user" && recipient
            ? { audience, kind, body: text, created_by: userId, recipient_id: recipient.id, recipient_label: recipientLabel(recipient) }
            : { audience, kind, body: text, created_by: userId },
        )
        .select("id");
      if (insertError) throw insertError;
      const id = rows?.[0]?.id as string | undefined;
      if (!id) throw new Error("Message not saved");
      if (image) {
        const path = messageImagePath(id, image.name);
        const { error: uploadError } = await supabase.storage.from(BUCKET).upload(path, image, { contentType: image.type });
        if (uploadError) {
          await untypedMessages.from("admin_messages").delete().eq("id", id);
          throw uploadError;
        }
        const { error: linkError } = await untypedMessages.from("admin_messages").update({ image_path: path }).eq("id", id);
        if (linkError) {
          await supabase.storage.from(BUCKET).remove([path]);
          await untypedMessages.from("admin_messages").delete().eq("id", id);
          throw linkError;
        }
      }
    },
    onSuccess: async () => {
      setBody("");
      setImage(null);
      setRecipient(null);
      setRecipientEmail("");
      await refresh();
      toast.success(tr("تم إرسال الرسالة"));
    },
    onError: () => toast.error(tr("تعذر إرسال الرسالة")),
  });

  const toggle = useMutation({
    mutationFn: async (message: AdminMessage) => {
      const { error } = await untypedMessages.from("admin_messages").update({ active: !message.active }).eq("id", message.id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: () => toast.error(tr("تعذر تحديث الرسالة")),
  });

  const remove = useMutation({
    mutationFn: async (message: AdminMessage) => {
      if (message.image_path) await supabase.storage.from(BUCKET).remove([message.image_path]);
      const { error } = await untypedMessages.from("admin_messages").delete().eq("id", message.id);
      if (error) throw error;
    },
    onSuccess: refresh,
    onError: () => toast.error(tr("تعذر حذف الرسالة")),
  });

  return (
    <section aria-label={tr("رسائل الإدارة")} className="space-y-6">
      <h2 className="flex items-center gap-2 text-xl font-bold">
        <Megaphone className="size-5 text-primary" />
        {tr("رسائل الإدارة")}
      </h2>
      <form
        className="surface space-y-3 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          send.mutate();
        }}
      >
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">
            {tr("إلى")}
            <select
              aria-label={tr("إلى")}
              className="ms-2 rounded-md border border-input bg-background p-2"
              value={audience}
              onChange={(e) => {
                setAudience(e.target.value as MessageAudience);
                setRecipient(null);
                setLookupState("idle");
              }}
            >
              {messageAudiences.map((a) => (
                <option key={a} value={a}>
                  {audienceLabels[a]}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            {tr("النوع")}
            <select
              aria-label={tr("النوع")}
              className="ms-2 rounded-md border border-input bg-background p-2"
              value={kind}
              onChange={(e) => setKind(e.target.value as MessageKind)}
            >
              {messageKinds.map((k) => (
                <option key={k} value={k}>
                  {kindLabels[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {audience === "user" && (
          <div className="space-y-2 rounded-xl border border-border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="email"
                dir="ltr"
                className="max-w-xs"
                aria-label={tr("بريد المستخدم")}
                placeholder={tr("بريد المستخدم")}
                value={recipientEmail}
                onChange={(e) => {
                  setRecipientEmail(e.target.value);
                  setRecipient(null);
                  setLookupState("idle");
                }}
              />
              <Button type="button" variant="outline" disabled={!recipientEmail.trim() || lookupState === "loading"} onClick={lookup}>
                {tr("بحث")}
              </Button>
            </div>
            {recipient && (
              <p className="text-sm" role="status">
                {tr("المستلم")}: {recipientLabel(recipient)}
                {!recipientCanSeeMessages(recipient.roles) && (
                  <span className="mt-1 block text-destructive">{tr("هذا الحساب ليس معلمًا ولا طالبًا ولا ولي أمر، فلن يرى الرسالة")}</span>
                )}
              </p>
            )}
            {lookupState === "notfound" && <p className="text-sm text-destructive" role="alert">{tr("لا يوجد مستخدم بهذا البريد")}</p>}
            {lookupState === "error" && <p className="text-sm text-destructive" role="alert">{tr("تعذر البحث عن المستخدم")}</p>}
          </div>
        )}
        <Textarea
          aria-label={tr("نص الرسالة")}
          placeholder={tr("اكتب الرسالة هنا")}
          required
          maxLength={4000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <label className="block text-sm">
          {tr("صورة (اختياري)")}
          <Input
            type="file"
            accept="image/*"
            className="mt-1"
            onChange={(e) => setImage(e.target.files?.[0] ?? null)}
          />
        </label>
        <Button type="submit" disabled={send.isPending || !body.trim() || (audience === "user" && !recipient)}>
          <Send className="size-4" />
          {tr("إرسال الرسالة")}
        </Button>
      </form>

      {list.isPending ? (
        <p role="status">{tr("جارٍ التحميل…")}</p>
      ) : list.isError ? (
        <p role="alert" className="text-destructive">{tr("تعذر تحميل الرسائل")}</p>
      ) : (
        <div className="space-y-3">
          {list.data.map((m) => (
            <article key={m.id} className="surface flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={m.kind === "warning" ? "destructive" : "secondary"}>{kindLabels[m.kind]}</Badge>
                  <Badge variant="outline">{m.audience === "user" ? `${audienceLabels.user}: ${m.recipient_label ?? ""}` : audienceLabels[m.audience]}</Badge>
                  <span className="text-xs text-muted-foreground" dir="ltr">
                    <span dir="ltr">{formatDayTime(m.created_at, true)}</span>
                  </span>
                  {!m.active && <span className="text-xs text-muted-foreground">{tr("موقوفة")}</span>}
                </div>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm">{m.body}</p>
              </div>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={toggle.isPending || remove.isPending}
                  onClick={() => toggle.mutate(m)}
                >
                  {m.active ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  {tr(m.active ? "إيقاف" : "إعادة تفعيل")}
                </Button>
                <Button
                  variant="destructive"
                  size="icon"
                  disabled={toggle.isPending || remove.isPending}
                  title={tr("حذف")}
                  aria-label={tr("حذف")}
                  onClick={() => {
                    if (window.confirm(tr("حذف الرسالة نهائيًا؟"))) remove.mutate(m);
                  }}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </article>
          ))}
          {!list.data.length && <p className="text-muted-foreground">{tr("لا توجد رسائل بعد")}</p>}
        </div>
      )}
    </section>
  );
}
