import { randomInt } from "node:crypto";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { normalizeCode, normalizePhone, phoneToEmail } from "@/lib/invite-codes";

/**
 * Server-side half of the invite-code signup. The auth user is created here with the service role,
 * because a phone-only account has no mailbox to confirm, and because the role must be applied
 * atomically with the code. If applying the code fails, the fresh user is deleted again, so a wrong
 * code never leaves a half-made account behind.
 */

type QueryError = { message: string } | null;
type Row = Record<string, unknown>;

type SelectOne<T> = { maybeSingle: () => Promise<{ data: T | null; error: QueryError }> };
type Table = {
  select: (columns?: string) => { eq: (column: string, value: string) => SelectOne<Row> };
  update: (values: Row) => { eq: (column: string, value: string) => Promise<{ error: QueryError }> };
  upsert: (values: Row) => Promise<{ error: QueryError }>;
  insert: (values: Row) => Promise<{ error: QueryError }>;
  delete: () => { eq: (column: string, value: string) => Promise<{ error: QueryError }> };
};

const admin = supabaseAdmin as unknown as {
  auth: { admin: {
    createUser: (input: Row) => Promise<{ data: { user: { id: string } | null } | null; error: QueryError }>;
    deleteUser: (id: string) => Promise<{ error: QueryError }>;
    updateUserById: (id: string, values: Row) => Promise<{ error: QueryError }>;
  } };
  from: (table: string) => Table;
  rpc: (fn: string, args?: Row) => Promise<{ data: unknown; error: QueryError }>;
};

const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const TEMP_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export type RegisterInput = { fullName: string; phone: string; password: string; code: string };

export type RegisterResult = {
  email: string;
  role: string;
  courseTitle: string | null;
  groupName: string | null;
};

async function assertRegisterAllowed(phone: string) {
  const { data, error } = await admin.from("register_attempts").select("failures,locked_until").eq("phone", phone).maybeSingle();
  if (error) return; // the throttle is a guard, not a gate: never block a real signup because it is unreadable
  const lockedUntil = data?.["locked_until"] ? Date.parse(String(data["locked_until"])) : 0;
  if (lockedUntil > Date.now()) throw new Error("too_many_attempts");
}

async function recordRegisterAttempt(phone: string, success: boolean) {
  if (success) {
    await admin.from("register_attempts").update({ failures: 0, locked_until: null, updated_at: new Date().toISOString() }).eq("phone", phone);
    return;
  }
  const { data } = await admin.from("register_attempts").select("failures").eq("phone", phone).maybeSingle();
  const failures = Number(data?.["failures"] ?? 0) + 1;
  const lockedUntil = failures >= MAX_FAILURES ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
  await admin.from("register_attempts").upsert({ phone, failures, locked_until: lockedUntil, updated_at: new Date().toISOString() });
}

function tempPassword(): string {
  let out = "";
  for (let i = 0; i < 10; i += 1) out += TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)];
  return out;
}

export async function createAccountWithCode(input: RegisterInput): Promise<RegisterResult> {
  const phone = normalizePhone(input.phone);
  const email = phoneToEmail(phone);
  await assertRegisterAllowed(phone);

  const created = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: { full_name: input.fullName, phone },
  });
  if (created.error || !created.data?.user) {
    const message = created.error?.message ?? "";
    if (/already|exists|registered|duplicate/i.test(message)) throw new Error("phone_taken");
    throw new Error("create_failed");
  }

  const userId = created.data.user.id;
  const redeemed = await admin.rpc("redeem_invite_code", { _code: normalizeCode(input.code), _new_user: userId });
  if (redeemed.error) {
    const reason = redeemed.error.message;
    // The code was not applied. Remove the half-made account; if that fails, take its roles away so it cannot pass
    // for a working account: with no role the app sends the person to /onboarding to enter the code again.
    const removed = await admin.auth.admin.deleteUser(userId);
    if (removed.error) {
      const stripped = await admin.from("user_roles").delete().eq("user_id", userId);
      const cleared = await admin.from("role_choices").delete().eq("user_id", userId);
      console.error("[signup] the code was not applied and the account could not be removed", {
        userId,
        reason,
        deleteError: removed.error.message,
        stripError: stripped.error?.message ?? null,
        clearError: cleared.error?.message ?? null,
      });
      await recordRegisterAttempt(phone, false);
      throw new Error(`code_not_applied: ${reason}`);
    }
    await recordRegisterAttempt(phone, false);
    throw new Error(reason);
  }

  await recordRegisterAttempt(phone, true);
  const result = (redeemed.data ?? {}) as { role?: string; course_title?: string | null; group_name?: string | null };
  return {
    email,
    role: result.role ?? "student",
    courseTitle: result.course_title ?? null,
    groupName: result.group_name ?? null,
  };
}

/**
 * The admin answers a reset request with a one-time temporary password he sends on WhatsApp.
 * Every generated code is recorded first in password_reset_audit (who, for which account, when);
 * if that record cannot be written, the account is left untouched. The password itself is never stored.
 */
export async function issueResetCode(requestId: string, actorId: string): Promise<{ code: string; name: string | null; phone: string }> {
  const { data: request, error } = await admin.from("reset_requests").select("id,phone,status").eq("id", requestId).maybeSingle();
  if (error || !request) throw new Error("request_not_found");
  if (String(request["status"]) !== "pending") throw new Error("request_not_pending");
  const phone = String(request["phone"]);

  const { data: profile } = await admin.from("profiles").select("id,full_name").eq("phone", phone).maybeSingle();
  if (!profile?.["id"]) throw new Error("no_account");

  const audited = await admin.from("password_reset_audit").insert({
    actor_id: actorId,
    target_user_id: String(profile["id"]),
    request_id: requestId,
    phone,
  });
  if (audited.error) throw new Error("audit_failed");

  const code = tempPassword();
  const changed = await admin.auth.admin.updateUserById(String(profile["id"]), { password: code });
  if (changed.error) throw new Error("reset_failed");

  await admin.from("profiles").update({ must_change_password: true }).eq("id", String(profile["id"]));
  return { code, name: (profile["full_name"] as string | null) ?? null, phone };
}
