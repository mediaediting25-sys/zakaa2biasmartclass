import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useRoles, useSession } from "@/hooks/useSession";
import { useI18n } from "@/lib/i18n";

export function ParentModeCard() {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const { user } = useSession();
  const roles = useRoles(user);
  const qc = useQueryClient();
  const on = !!roles.data?.includes("parent");
  const toggle = useMutation({
    mutationFn: async (enabled: boolean) => {
      // The function is new, so it is called through an untyped handle until the generated types include it.
      const rpc = (supabase as unknown as { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }> }).rpc;
      const { error } = await rpc.call(supabase, "set_my_parent_mode", { _enabled: enabled });
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["my-roles"] }), qc.invalidateQueries({ queryKey: ["my-role"] })]);
      toast.success(ar ? "تم الحفظ" : "Saved");
    },
    onError: () => toast.error(ar ? "تعذر تغيير وضع ولي الأمر" : "Could not change parent mode"),
  });
  if (!user || roles.isPending || roles.isError) return null;
  return (
    <section className="surface mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
      <div className="flex min-w-0 items-start gap-3">
        <Users className="mt-1 size-5 shrink-0 text-primary" />
        <div className="min-w-0">
          <h2 className="font-display font-bold">{ar ? "وضع ولي الأمر" : "Parent mode"}</h2>
          <p className="text-sm text-muted-foreground">
            {on
              ? (ar ? "مفعّل. تجد زر «شاشة ولي الأمر» في الشريط العلوي لمتابعة أبنائك، وتستطيع طلب مكان لهم عند أي معلم من صفحة «ابحث عن معلم»." : "On. Use the “Parent screen” button in the top bar to follow your children, and request places for them with any teacher.")
              : (ar ? "هل أنت أيضًا ولي أمر؟ فعّل هذا الوضع لتتابع أبناءك من نفس الحساب." : "Are you also a parent? Turn this on to follow your children from the same account.")}
          </p>
        </div>
      </div>
      <Button type="button" variant={on ? "outline" : "default"} disabled={toggle.isPending} onClick={() => { if (!on || window.confirm(ar ? "إيقاف وضع ولي الأمر؟ ستظل روابط أبنائك محفوظة." : "Turn off parent mode? Your children links are kept.")) toggle.mutate(!on); }}>
        {on ? (ar ? "إيقاف" : "Turn off") : (ar ? "تفعيل" : "Turn on")}
      </Button>
    </section>
  );
}
