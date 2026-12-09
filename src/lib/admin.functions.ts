import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireLiveAccount } from "@/lib/live-account-middleware";
import { canManageBlock } from "@/lib/admin";
import type { DbLike } from "@/server/account-deletion.server";

export const setAccountBlocked = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid(), blocked: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const [{ data: isOwner, error: ownerError }, { data: allowed, error: permissionError }] = await Promise.all([
      context.supabase.rpc("is_platform_owner"),
      context.supabase.rpc("has_admin_permission", { _permission: "users" }),
    ]);
    if (ownerError || permissionError || !allowed) throw new Error("Forbidden");

    const { data: accounts, error: listError } = await context.supabase.rpc("admin_list_accounts");
    if (listError) throw new Error("Forbidden");
    const target = (accounts ?? []).find((account) => account.user_id === data.userId);
    if (!target || !canManageBlock(isOwner === true, context.userId, target)) throw new Error("Forbidden");

    const { error: recordError } = await context.supabase.rpc("admin_set_blocked", {
      _user_id: data.userId,
      _blocked: data.blocked,
    });
    if (recordError) throw new Error("Unable to change account access");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error: authError } = await supabaseAdmin.auth.admin.updateUserById(data.userId, {
      ban_duration: data.blocked ? "876000h" : "none",
    });
    if (authError) {
      await context.supabase.rpc("admin_set_blocked", { _user_id: data.userId, _blocked: target.is_blocked });
      throw new Error("Unable to change account access");
    }

    if (data.blocked) await supabaseAdmin.auth.admin.signOut(data.userId, "global");
    return { blocked: data.blocked };
  });

export type DeleteAccountReason =
  | "forbidden" | "not_found" | "self" | "owner" | "admin_needs_owner"
  | "has_courses" | "has_classes" | "has_audit_links" | "disabled" | "failed";
export type DeleteAccountResult =
  | { ok: true; phase: string; note?: string | undefined }
  | { ok: false; reason: DeleteAccountReason; debug?: string | undefined };

/**
 * TEMPORARY - diagnosis only, remove after the flag check. Reports what the deployed server actually sees for the
 * deletion flag, without printing any secret: whether the variable exists, its exact JSON, its length, and how many
 * variables the runtime hands the server at all.
 */
function deletionEnvProbe(env: Record<string, string | undefined>): string {
  const raw = env["ACCOUNT_DELETION_ENABLED"];
  const testList = env["ACCOUNT_DELETION_TEST_USER_IDS"];
  const keys = Object.keys(env);
  return [
    `flag=${raw === undefined ? "absent" : JSON.stringify(raw)}`,
    `len=${raw?.length ?? 0}`,
    `trimmedTrue=${raw?.trim() === "true"}`,
    `testList=${testList === undefined ? "absent" : "present"}`,
    `envKeys=${keys.length}`,
    `deletionKeys=${keys.filter((k) => k.includes("DELETION")).join("|") || "none"}`,
    `supabaseUrl=${env["SUPABASE_URL"] ? "yes" : "no"}`,
    `nodeEnv=${env["NODE_ENV"] ?? "none"}`,
    `process=${typeof process}`,
  ].join(" · ");
}

/**
 * Deletes an account for good. Only the platform owner or a general admin gets past is_deletion_approver(), and the
 * database refuses accounts that hold courses, classes or audit links. The work is done by the existing deletion job:
 * this only files the approved request, then runs the job that blocks the login, saves the departed record, deletes the
 * auth user and cleans the leftover rows.
 */
export const deleteAccount = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ userId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<DeleteAccountResult> => {
    const approver = await context.supabase.rpc("is_deletion_approver");
    if (approver.error || approver.data !== true)
      return { ok: false, reason: "forbidden", debug: `approver: ${approver.error?.message ?? "returned false"}` };

    const { deletionEnabled, runDeletionJob } = await import("@/server/account-deletion.server");
    // The job only runs for accounts the feature flag allows; say so instead of failing later inside the job.
    if (!deletionEnabled(process.env, data.userId))
      return { ok: false, reason: "disabled", debug: deletionEnvProbe(process.env as Record<string, string | undefined>) };

    type RpcError = { message?: string; code?: string; details?: string; hint?: string };
    const call = context.supabase as unknown as {
      rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: RpcError | null }>;
    };
    const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
    const rpcDebug = (e: RpcError) =>
      `rpc: ${e.message ?? ""}${e.code ? ` | code=${e.code}` : ""}${e.details ? ` | details=${e.details}` : ""}${e.hint ? ` | hint=${e.hint}` : ""}`;

    let started: { data: unknown; error: RpcError | null };
    try {
      started = await call.rpc("admin_delete_account", { _user_id: data.userId });
    } catch (e) {
      return { ok: false, reason: "failed", debug: `rpc throw: ${errText(e)}` };
    }
    if (started.error) {
      const message = started.error.message ?? "";
      for (const reason of ["admin_needs_owner", "has_courses", "has_classes", "has_audit_links", "not_found", "self", "owner"] as const) {
        if (message.includes(reason)) return { ok: false, reason, debug: rpcDebug(started.error) };
      }
      return { ok: false, reason: /forbidden/i.test(message) ? "forbidden" : "failed", debug: rpcDebug(started.error) };
    }

    const jobId = typeof started.data === "string" ? started.data : "";
    if (!jobId) return { ok: false, reason: "failed", debug: `no job id returned: ${JSON.stringify(started.data)}` };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    try {
      const outcome = await runDeletionJob(supabaseAdmin as unknown as DbLike, jobId, process.env);
      return { ok: true, phase: outcome.phase, note: "note" in outcome ? outcome.note : undefined };
    } catch (e) {
      return { ok: false, reason: "failed", debug: `job throw: ${errText(e)}` };
    }
  });
