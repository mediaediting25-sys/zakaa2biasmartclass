import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

// الفيديوهين بقوا في مجلد public وبقوا أخف بكتير (٣٩٢ كيلو بدل ٢ ميجا،
// و٢٨١ كيلو بدل ١.٧ ميجا)، فبيوصلوا أسرع بكتير على الموبايل.
const PORTRAIT_SRC = "/splash-portrait.mp4";
const LANDSCAPE_SRC = "/splash-landscape.mp4";

// فيديو الافتتاح بيتعرض مرة واحدة في المتصفح، مش مرة في كل جلسة،
// ومش بيغطي الشاشة وهو لسه بيحمّل: الصفحة اللي تحته بتفضل ظاهرة
// لحد ما أول فريم يبقى جاهز، والمقطع نفسه محدود بـ ٤ ثواني.
const SEEN_KEY = "intro-seen-day";
const PLAY_MS = 2000;
const BUFFER_MS = 3000;
const FADE_MS = 400;

// يوم محلي بصيغة YYYY-MM-DD: الفيديو بيظهر أول مرة في اليوم، مش أول مرة في العمر.
function todayKey() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

function alreadySeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === todayKey();
  } catch {
    // لو التخزين مقفول، منعرضش حاجة عشان ما نعلقش الشاشة.
    return true;
  }
}

function rememberSeen() {
  try {
    localStorage.setItem(SEEN_KEY, todayKey());
  } catch {
    // التخزين مقفول: الفيديو هيحاول تاني المرة الجاية، وده أهون من شاشة عالقة.
  }
}

export function IntroSplash() {
  const { tr } = useI18n();
  const [src, setSrc] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (alreadySeen()) {
      setDone(true);
      return;
    }
    const isPortrait = window.matchMedia("(orientation: portrait)").matches;
    setSrc(isPortrait ? PORTRAIT_SRC : LANDSCAPE_SRC);
  }, []);

  const close = () => {
    rememberSeen();
    setLeaving(true);
    setTimeout(() => setDone(true), FADE_MS);
  };

  // لو الفيديو اتأخر في التحميل، بنسيب الصفحة زي ما هي من غير شاشة سودة.
  useEffect(() => {
    if (!src || ready || done) return;
    const t = setTimeout(() => setDone(true), BUFFER_MS);
    return () => clearTimeout(t);
  }, [src, ready, done]);

  // وبعد ما يبدأ، بيتقفل بعد ٤ ثواني كحد أقصى.
  useEffect(() => {
    if (!ready || done) return;
    const t = setTimeout(close, PLAY_MS);
    return () => clearTimeout(t);
  }, [ready, done]);

  if (!src || done) return null;
  const shown = ready && !leaving;
  return (
    <div
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-background p-4 transition-opacity duration-500 ${shown ? "opacity-100" : "pointer-events-none opacity-0"}`}
    >
      <video
        src={src}
        autoPlay
        muted
        playsInline
        preload="auto"
        onCanPlay={() => setReady(true)}
        onEnded={close}
        onError={close}
        style={{ maxHeight: "calc(100dvh - 2rem)", maxWidth: "calc(100vw - 2rem)" }}
        className="rounded-2xl object-contain"
      />
      <Button
        variant="ghost"
        onClick={close}
        className="absolute top-4 left-4 rounded-full bg-card px-4 py-1.5 text-sm text-foreground opacity-80 hover:opacity-100"
      >
        {tr("تخطي")}
      </Button>
    </div>
  );
}
