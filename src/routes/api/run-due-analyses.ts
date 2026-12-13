import { createFileRoute } from "@tanstack/react-router";
import { createHash, timingSafeEqual } from "node:crypto";

import { runDueAnalysis } from "@/server/ai/resume.server";

const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();

/** Only the scheduled service can start this global worker. App sessions do not give worker access. */
export const Route = createFileRoute("/api/run-due-analyses")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["LOVABLE_CRON_SECRET"]?.trim() || process.env["CRON_SECRET"]?.trim();
        const token = /^Bearer ([^\s,]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
        if (!secret || !token || !timingSafeEqual(digest(token), digest(secret))) {
          return new Response("forbidden", { status: 403 });
        }
        const result = await runDueAnalysis();
        return Response.json({ ran: result.ran });
      },
    },
  },
});
