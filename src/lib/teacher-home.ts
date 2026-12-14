// src/lib/teacher-home.ts
// نداء واحد بيجيب كل اللي لوحة المعلم محتاجاه، وبيسخّن كاش الاستعلامات اللي الشاشات
// جواها بتقرأه (بدل ٢٣ استعلام في نفس اللحظة). الشاشات نفسها ماتغيرتش: كل واحدة بتلاقي
// بياناتها جاهزة في الكاش، فبتفضل تعمل نفس اللي كانت بتعمله (تحديث، أخطاء، حالات تحميل)
// لكن من غير استعلام أولي.
import { useEffect } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { setLiveScope } from "@/lib/live-stamp";
import type { AppRole } from "@/hooks/useSession";

type Row = Record<string, unknown>;

export type TeacherHome = {
  user_id: string;
  courses: Row[];
  roles: string[];
  profile: (Row & { created_at?: string | null; must_change_password?: boolean | null }) | null;
  must_change_password: boolean;
  notifications: Row[];
  admin_messages: Row[];
  listing: Row | null;
  join_requests: Row[];
  centers: Row[];
  groups: (Row & { group_label?: string | null; weekdays?: number[] | null })[];
  subscription: {
    periods: Row[];
    requests: Row[];
    createdAt: string | null;
    active: boolean;
  };
  public_centers: Row[];
  ai_usage: unknown;
};

const ROLE_PRIORITY: AppRole[] = ["admin", "teacher", "parent", "student"];

/** الدالة لسه مش في types.ts المولّد، فبنناديها بالاسم ونعمل cast للنتيجة بس. */
const rpc = supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: { message?: string } | null }>;

export async function fetchTeacherHome(): Promise<TeacherHome> {
  const { data, error } = await rpc("teacher_home");
  if (error) throw error;
  if (!data) throw new Error("empty teacher_home");
  return data as TeacherHome;
}

/** نفس تحويل monthlyAiUsage بالظبط، عشان كارت الباقة يعرض نفس الأرقام. */
function toUsage(raw: unknown) {
  const q = (raw ?? null) as
    | { exempt?: boolean; used?: { file?: number; quiz?: number; presentation?: number }; caps?: unknown; credits?: number; plan?: string | null; windowEnd?: string | null }
    | null;
  const quota = !q || q.exempt
    ? { exempt: true, used: { file: 0, quiz: 0, presentation: 0 }, caps: null, credits: 0, plan: null, windowEnd: null }
    : {
        exempt: false,
        used: { file: q.used?.file ?? 0, quiz: q.used?.quiz ?? 0, presentation: q.used?.presentation ?? 0 },
        caps: (q.caps ?? null) as { file: number; quiz: number; presentation: number } | null,
        credits: q.credits ?? 0,
        plan: q.plan ?? null,
        windowEnd: q.windowEnd ?? null,
      };
  return { used: quota.used.file, cap: quota.exempt ? null : (quota.caps?.file ?? null), credits: quota.credits, quota };
}

/**
 * بيسخّن كاش الاستعلامات بمفاتيح الشاشات الحالية. أي مفتاح مش موجود في الرد مابنلمسوش،
 * فالشاشة بتاعته بتفضل تشتغل باستعلامها العادي — يعني أسوأ حالة هي السلوك القديم، مش شاشة مكسورة.
 */
export function primeTeacherHome(qc: QueryClient, userId: string, home: TeacherHome) {
  const roles = (home.roles ?? []) as AppRole[];
  qc.setQueryData(["courses"], home.courses ?? []);
  qc.setQueryData(["my-roles", userId], roles);
  qc.setQueryData(["my-role", userId], ROLE_PRIORITY.find((role) => roles.includes(role)) ?? "student");
  qc.setQueryData(["my-profile", userId], home.profile ?? null);
  qc.setQueryData(["must-change-password", userId], home.must_change_password === true);
  qc.setQueryData(["notifications", userId], home.notifications ?? []);
  qc.setQueryData(["admin-messages-inbox", "teachers"], home.admin_messages ?? []);
  qc.setQueryData(["my-listing", userId], home.listing ?? null);
  qc.setQueryData(["teacher-join-requests", userId], home.join_requests ?? []);
  qc.setQueryData(["my-centers", userId], home.centers ?? []);
  qc.setQueryData(
    ["my-groups", userId],
    (home.groups ?? []).map((g) => ({ ...g, label: g.group_label, weekdays: (g.weekdays ?? []) as number[] })),
  );
  qc.setQueryData(["teacher-subscription", userId], {
    periods: home.subscription?.periods ?? [],
    requests: home.subscription?.requests ?? [],
    createdAt: home.subscription?.createdAt ?? null,
    active: home.subscription?.active === true,
  });
  qc.setQueryData(["ai-usage", userId], toUsage(home.ai_usage));
  qc.setQueryData(["public-centers"], home.public_centers ?? []);
}

/**
 * قراءة واحدة للوحة المعلم. البصمة (live_stamp) لسه شغالة زي ما هي، بس الشاشة دي
 * بتسجّل نطاق تحديثها: لما البصمة تتغير بينادي النداء الموحّد ده بس (طلب واحد)
 * وبيسخّن كاش باقي المكوّنات، بدل ما كل مكوّن يعمل استعلامه من جديد.
 */
export function useTeacherHome(userId: string | undefined) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!userId) return;
    setLiveScope([["teacher-home", userId]]);
    return () => setLiveScope(null);
  }, [userId]);

  return useQuery({
    queryKey: ["teacher-home", userId],
    enabled: !!userId,
    staleTime: 60_000,
    queryFn: async () => {
      const home = await fetchTeacherHome();
      if (userId) primeTeacherHome(qc, userId, home);
      return home;
    },
  });
}
