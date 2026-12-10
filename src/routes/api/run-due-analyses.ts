import { createFileRoute } from "@tanstack/react-router";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { runDueAnalysis } from "@/server/ai/resume.server";

/**
 * بيشغّل تحليل واحد مستحق (فشل قبل كده وحان معاد إعادته).
 * بينادى من داخل التطبيق بمستخدم مسجّل (التحديث التلقائي لصفحة المقرر)، أو بمشغّل مجدول بالسيكرت.
 * أي طلب من غير واحد منهم بيترفض قبل أي شغل.
 */
export const Route = createFileRoute("/api/run-due-analyses")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
        const cronSecret = process.env["LOVABLE_CRON_SECRET"]?.trim() || process.env["CRON_SECRET"]?.trim();
        const fromCron = !!cronSecret && token === cronSecret;
        if (!fromCron) {
          if (!token) return new Response("forbidden", { status: 403 });
          const { data, error } = await supabaseAdmin.auth.getUser(token);
          if (error || !data?.user) return new Response("forbidden", { status: 403 });
        }
        const result = await runDueAnalysis();
        return Response.json(result);
      },
    },
  },
});
