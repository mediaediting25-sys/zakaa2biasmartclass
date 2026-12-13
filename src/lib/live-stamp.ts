// src/lib/live-stamp.ts
// بول خفيف: طلب واحد صغير كل ٢٥ ثانية بيسأل الداتابيز "فيه حاجة اتغيرت في نطاقي؟"
// لو البصمة اتغيرت، بنعمل invalidate للاستعلامات النشطة، فالشاشة بتحدّث نفسها
// من غير ما المستخدم يعمل ريفريش، ومن غير ٢٧ استعلام كل دقيقة.
import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

const POLL_MS = 25_000;

type LiveStampResult = { data: Record<string, string> | null; error: { message?: string } | null };

// الدالة دي لسه مش موجودة في types.ts المولّد (بيتولّد بعد ما الـmigration تشتغل).
// بننادي supabase.rpc كـmethod عشان يفضل مربوط بالعميل، وبنعمل cast للنتيجة بس.
// (لو سحبنا الدالة نفسها في متغير وناديناها، بيفقد الـthis وبيرمي خطأ صامت.)
async function fetchLiveStamp(): Promise<LiveStampResult> {
  return (await supabase.rpc("live_stamp" as never)) as unknown as LiveStampResult;
}

export function useLiveStamp(enabled = true) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;

    let last: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;

    const schedule = () => {
      if (stopped) return;
      timer = setTimeout(tick, POLL_MS);
    };

    const tick = async () => {
      if (stopped) return;
      // التاب في الخلفية: منسألش، عشان ما نصرفش بيانات على الفاضي.
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        schedule();
        return;
      }
      try {
        const { data, error } = await fetchLiveStamp();
        if (!error && data && typeof data === "object") {
          const next = JSON.stringify(data);
          // أول قراءة بتخزن البصمة من غير ما تعمل ريفريش.
          if (last !== null && next !== last) {
            queryClient.invalidateQueries();
          }
          last = next;
        }
      } catch {
        // الشبكة وقعت أو الجلسة اتغيرت: منعملش حاجة، المحاولة الجاية بعد ٢٥ ثانية.
      }
      schedule();
    };

    const onVisible = () => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      if (timer) clearTimeout(timer);
      void tick();
    };

    void tick();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, queryClient]);
}
