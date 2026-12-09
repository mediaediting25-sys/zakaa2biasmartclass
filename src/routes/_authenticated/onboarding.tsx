import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { untyped } from "@/lib/center-catalog";
import { homeForRole, type AppRole } from "@/hooks/useSession";
import { codeErrorMessage, formatCode, normalizeCode } from "@/lib/invite-codes";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/_authenticated/onboarding")({
  head: () => ({
    meta: [
      { property: "og:title", content: "أدخل كود الدعوة — ذكاؤبيا سمارت كلاس" },
      { property: "og:description", content: "أكمل إنشاء حسابك بكود الدعوة من معلمك أو من إدارة المنصة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "أدخل كود الدعوة — ذكاؤبيا سمارت كلاس" },
      { name: "description", content: "أكمل إنشاء حسابك بكود الدعوة من معلمك أو من إدارة المنصة." },
    ],
  }),
  component: Onboarding,
});

/** Reached only when an account has no role yet: a Google sign-up, or an account created before codes. */
function Onboarding() {
  const { tr, locale } = useI18n();
  const ar = locale === "ar";
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();

  async function confirm() {
    const clean = normalizeCode(code);
    if (clean.length < 6) {
      toast.error(ar ? "اكتب الكود كامل" : "Enter the full code");
      return;
    }
    setBusy(true);
    const { data, error } = await untyped.rpc("redeem_invite_code", { _code: clean });
    setBusy(false);
    if (error) {
      toast.error(codeErrorMessage(error.message));
      return;
    }
    const role = (data as { role?: AppRole } | null)?.role;
    await qc.invalidateQueries({ queryKey: ["my-role"] });
    await qc.invalidateQueries({ queryKey: ["my-roles"] });
    toast.success(ar ? "تم تفعيل حسابك" : "Your account is active");
    navigate({ to: homeForRole(role), replace: true });
  }

  return (
    <AppShell title={tr("أكمل حسابك")}>
      <p className="mb-5 text-muted-foreground">
        {ar
          ? "الحساب بيتفتح بكود دعوة مرة واحدة. الطالب بياخد الكود من معلمه، وولي الأمر من ابنه، والمعلم من إدارة المنصة."
          : "An account opens with a one-time invite code."}
      </p>
      <div className="surface max-w-md space-y-3 p-5">
        <Label htmlFor="invite-code">{ar ? "كود الدعوة" : "Invite code"}</Label>
        <Input
          id="invite-code"
          dir="ltr"
          className="font-mono text-lg tracking-widest"
          placeholder="XXXXX-XXXXX"
          maxLength={12}
          value={formatCode(code)}
          onChange={(e) => setCode(normalizeCode(e.target.value))}
        />
        <Button className="w-full" disabled={busy} onClick={confirm}>
          {ar ? "تفعيل الحساب" : "Activate account"}
        </Button>
        <p className="text-xs text-muted-foreground">
          {ar ? "لو الكود مش معاك، اطلبه من معلمك أو من إدارة المنصة." : "Ask your teacher or the platform admin for a code."}
        </p>
        <Button
          variant="link"
          className="h-auto w-full whitespace-normal text-sm"
          onClick={async () => {
            await supabase.auth.signOut();
            navigate({ to: "/auth", replace: true });
          }}
        >
          {ar ? "تسجيل الخروج" : "Sign out"}
        </Button>
      </div>
    </AppShell>
  );
}
