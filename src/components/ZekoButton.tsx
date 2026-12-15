import { useEffect, useState } from "react";

import zekoFace from "@/assets/WhatsApp Image 2026-12-09 at 6.02.12 PM.jpeg";
import { useI18n } from "@/lib/i18n";

/**
 * The floating Zeko button. It shows the picture saved in the admin screen, the same one the chat
 * header and the replies use, and falls back to the bundled headset mascot while no picture is
 * saved. Motion is CSS only (transform and opacity), the float stops while the panel is open, and
 * the ring and mic pulse stop after the first open so the button stops nagging.
 */
const SEEN_KEY = "zeko.seen";

const MOTION = `
@keyframes zeko-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-5px); } }
@keyframes zeko-ring { 0% { transform: scale(1); opacity: .5; } 70%, 100% { transform: scale(1.28); opacity: 0; } }
@keyframes zeko-mic { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
.zeko-float { animation: zeko-float 6s ease-in-out infinite; }
.zeko-ring { animation: zeko-ring 3.2s ease-out infinite; }
.zeko-mic { animation: zeko-mic 2.4s ease-in-out infinite; }
.zeko-fab[data-open="true"] .zeko-float,
.zeko-fab[data-seen="true"] .zeko-ring,
.zeko-fab[data-seen="true"] .zeko-mic { animation: none; }
@media (prefers-reduced-motion: reduce) {
  .zeko-float, .zeko-ring, .zeko-mic { animation: none !important; }
}
`;

export function ZekoButton({ open = false, avatar = "", onClick }: { open?: boolean; avatar?: string; onClick?: () => void }) {
  const { locale } = useI18n();
  // Starts as "seen" so the first paint never differs from the server's, then the effect decides.
  const [seen, setSeen] = useState(true);

  useEffect(() => {
    try {
      setSeen(window.localStorage.getItem(SEEN_KEY) === "1");
    } catch {
      setSeen(false);
    }
  }, []);

  function press() {
    try {
      window.localStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* Private mode can refuse storage; the button still opens. */
    }
    setSeen(true);
    onClick?.();
  }

  const label = locale === "ar" ? "مساعد زيكو" : "Zeko assistant";

  return (
    <>
      <style>{MOTION}</style>
      {/* Physical left, not insetInlineStart: the Arabic screen is RTL, so inline-start is the right side,
          and the Lovable badge sits in the bottom-right corner. */}
      <div
        className="zeko-fab fixed z-40"
        data-open={open ? "true" : "false"}
        data-seen={seen ? "true" : "false"}
        style={{ left: "1rem", bottom: "calc(1rem + env(safe-area-inset-bottom))" }}
      >
        <button
          type="button"
          onClick={press}
          aria-label={label}
          title={label}
          aria-expanded={open}
          className="zeko-float relative grid size-[52px] place-items-center rounded-full border border-primary/35 bg-white shadow-lg transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:size-14"
        >
          <span aria-hidden="true" className="zeko-ring absolute -inset-1 rounded-full border-2 border-[#22d3ee]" />
          {/* The face file has a white square background, so it is clipped to the circle here. The
              clipping lives on this wrapper, not on the button, because the ring above deliberately
              sits outside the button's box and would be cut off by overflow-hidden on the button. */}
          <span aria-hidden="true" className="absolute inset-0 overflow-hidden rounded-full">
            <img
              src={avatar || zekoFace}
              alt=""
              width={256}
              height={256}
              decoding="async"
              draggable={false}
              /* The saved picture is already cropped square, so it fills the circle; the bundled
                 mascot is drawn with a white margin and has to stay contained. */
              className={`size-full select-none ${avatar ? "object-cover" : "object-contain"}`}
            />
          </span>
          {/* Sits on the microphone tip baked into the bundled mascot, so it only belongs to that one. */}
          {!avatar && <span aria-hidden="true" className="zeko-mic absolute size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#22d3ee] opacity-75" style={{ left: "34.8%", top: "64.5%" }} />}
        </button>
      </div>
    </>
  );
}
