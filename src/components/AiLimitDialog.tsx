import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle } from "lucide-react";
import { onAiLimit, type AiLimitEvent } from "@/lib/ai-limit";
import { useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function AiLimitDialog() {
  const [notice, setNotice] = useState<AiLimitEvent | null>(null);
  const { locale } = useI18n();
  const isArabic = locale === "ar";

  useEffect(() => onAiLimit(setNotice), []);

  return (
    <Dialog open={notice !== null} onOpenChange={(open) => { if (!open) setNotice(null); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="size-5 text-destructive" />
            {isArabic ? "وصلت إلى حد استخدام الذكاء الاصطناعي" : "AI usage limit reached"}
          </DialogTitle>
          <DialogDescription className="whitespace-pre-line text-start">
            {notice?.text ?? ""}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          {notice?.info && (
            <Button asChild>
              <Link to="/pricing">{isArabic ? "عرض الباقات" : "View plans"}</Link>
            </Button>
          )}
          <Button variant="outline" onClick={() => setNotice(null)}>
            {isArabic ? "إغلاق" : "Close"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}