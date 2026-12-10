import { ExternalLink } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { centerMapLink, centerPlaceLine } from "@/lib/center-catalog";
import { useI18n } from "@/lib/i18n";

export type MapCenter = { name: string; address?: string | null; area?: string | null; governorate: string };

/**
 * The map opens inside the app, not in a new tab: a Google Maps embed built from the name, the address
 * and the governorate the center itself carries. It uses `output=embed`, which needs no API key and no
 * account. Nothing is invented about the location beyond what the row says.
 *
 * An embed can be refused (a blocked frame, an offline browser, a strict network). Then the frame would
 * be an empty box, so it is replaced by a plain link that always works, and the link sits under the map
 * as well so there is always a way out.
 */
export function CenterMapDialog({ center, onClose, ar }: { center: MapCenter | null; onClose: () => void; ar?: boolean }) {
  const { locale } = useI18n();
  const isAr = ar ?? locale === "ar";
  const [state, setState] = useState<"loading" | "ready" | "blocked">("loading");
  const loadedRef = useRef(false);

  useEffect(() => {
    loadedRef.current = false;
    setState("loading");
    if (!center) return;
    // A frame that never loads is the same as a refused one for the person looking at it. The window is
    // generous because Google's embed loads its own document first and paints the map several seconds
    // later, and a map replaced by a link halfway through loading would be worse than a short wait.
    const timer = window.setTimeout(() => {
      if (!loadedRef.current) setState("blocked");
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [center]);

  // `onLoad` fires when Google's document is ready, which is before the map itself is drawn: without
  // this hold the loading panel would disappear onto a plain white box. The panel stays for another
  // moment so the map is already there when it goes.
  const onFrameLoad = () => {
    loadedRef.current = true;
    window.setTimeout(() => setState((current) => (current === "blocked" ? current : "ready")), 1500);
  };

  if (!center) return null;

  const place = [center.name, center.address, center.area, centerPlaceLine(center, locale), isAr ? "مصر" : "Egypt"]
    .filter((part) => (part ?? "").trim().length > 0)
    .join(" ");
  const embed = `https://maps.google.com/maps?q=${encodeURIComponent(place)}&output=embed&z=15&hl=${isAr ? "ar" : "en"}`;
  const external = centerMapLink(center, locale);
  const openLabel = isAr ? "افتح في خرائط جوجل" : "Open in Google Maps";

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-2xl p-0 sm:w-full">
        <DialogHeader className="px-4 pt-4">
          <DialogTitle className="break-words text-start">{center.name}</DialogTitle>
          <DialogDescription className="break-words text-start">
            {centerPlaceLine(center, locale)}
            {center.address ? ` · ${center.address}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="px-4 pb-4">
          <div className="relative h-[55vh] max-h-[420px] min-h-[220px] w-full overflow-hidden rounded-lg border border-border bg-slate-950">
            <iframe
              key={embed}
              title={isAr ? `خريطة ${center.name}` : `Map of ${center.name}`}
              src={embed}
              className="h-full w-full"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              onLoad={onFrameLoad}
              onError={() => setState("blocked")}
            />
            {state !== "ready" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950/95 p-4 text-center">
                {state === "loading" ? (
                  <p className="text-sm text-slate-300">{isAr ? "جارٍ تحميل الخريطة…" : "Loading the map…"}</p>
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {isAr ? "الخريطة مش متاحة هنا. العنوان جاهز تفتحه في خرائط جوجل." : "The map cannot show here. The address opens in Google Maps."}
                    </p>
                    <Button asChild>
                      <a href={external} target="_blank" rel="noreferrer noopener">
                        <ExternalLink className="size-4" />
                        {openLabel}
                      </a>
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <Button asChild variant="outline" size="sm">
              <a href={external} target="_blank" rel="noreferrer noopener">
                <ExternalLink className="size-4" />
                {openLabel}
              </a>
            </Button>
            <p className="text-xs text-muted-foreground">{isAr ? "الخريطة من جوجل" : "Map by Google"}</p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
