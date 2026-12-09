import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireLiveAccount } from "@/lib/live-account-middleware";

/** Public: creates the account and applies the invite code in one step. */
export const registerWithCode = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({
        fullName: z.string().trim().min(2).max(80),
        phone: z.string().trim().min(6).max(20),
        password: z.string().min(6).max(72),
        code: z.string().trim().min(4).max(20),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { createAccountWithCode } = await import("@/server/invite-codes.server");
    return createAccountWithCode(data);
  });

type Rpc = (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;

/** Admin only: turns a pending reset request into a one-time temporary password. */
export const generateResetCode = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ requestId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const rpc = context.supabase.rpc as unknown as Rpc;
    const allowed = await rpc("has_admin_permission", { _permission: "invites" });
    if (allowed.error || allowed.data !== true) throw new Error("Forbidden");

    const { issueResetCode } = await import("@/server/invite-codes.server");
    const result = await issueResetCode(data.requestId, context.userId);
    await rpc("review_reset_request", { _id: data.requestId, _approve: true, _note: "تم إنشاء كود استعادة" });
    return result;
  });
