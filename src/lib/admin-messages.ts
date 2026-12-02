import { supabase } from "@/integrations/supabase/client";

export const messageAudiences = ["teachers", "students", "parents", "all", "user"] as const;
export type MessageAudience = (typeof messageAudiences)[number];

export const messageKinds = ["news", "update", "warning", "reward"] as const;
export type MessageKind = (typeof messageKinds)[number];

export type AdminMessage = {
  id: string;
  audience: MessageAudience;
  kind: MessageKind;
  body: string;
  image_path: string | null;
  recipient_id: string | null;
  recipient_label: string | null;
  created_by: string;
  created_at: string;
  active: boolean;
};

// admin_messages is read through an untyped handle so the app builds before the generated types include the new table.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const untypedMessages = supabase as unknown as { from: (table: string) => any };

/** The roles a message audience is meant for. */
export function audienceRoles(audience: MessageAudience): string[] {
  switch (audience) {
    case "teachers":
      return ["teacher"];
    case "students":
      return ["student"];
    case "parents":
      return ["parent"];
    case "all":
      return ["teacher", "student", "parent", "admin"];
    case "user":
      return [];
  }
}

/** Storage path for a message image, always inside the message's own folder. */
export function messageImagePath(messageId: string, fileName: string): string {
  const safe = fileName.replace(/[^A-Za-z0-9._-]/g, "_").slice(-80) || "image";
  return `${messageId}/${Date.now()}-${safe}`;
}

/** A stored image path may only point inside the message's own folder. */
export function isMessageImageInOwnFolder(messageId: string, path: string | null): boolean {
  return path === null || path.startsWith(`${messageId}/`);
}

export type MessageRecipient = { id: string; full_name: string | null; email: string | null; roles: string[] };

/** A private message can only be read on a teacher, student or parent dashboard. */
export function recipientCanSeeMessages(roles: string[]): boolean {
  return roles.some((r) => r === "teacher" || r === "student" || r === "parent");
}

/** Short label stored with a private message so admins can see who it went to. */
export function recipientLabel(r: Pick<MessageRecipient, "full_name" | "email">): string {
  return [r.full_name?.trim(), r.email ? `<${r.email}>` : ""].filter(Boolean).join(" ").slice(0, 200);
}
