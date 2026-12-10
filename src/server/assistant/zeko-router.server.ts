// Server-only. Zeko's second layer: when the deterministic matcher is not sure which entry the
// question is about, a model reads the question and picks ONE entry from a short list.
//
// The model never writes an answer. It returns a slug, and the panel shows the steps stored in the
// database for that entry, exactly as it does for a matcher answer. Slow, missing, "unknown", or a
// slug that was not in the list all mean the same thing: refuse, as Zeko did before this layer.
//
// Why this file calls the providers itself instead of the app's gateway: the gateway's Gemini call
// leaves thinking at Google's default, and thinking is what made this layer take longer than the
// panel can wait. Here thinking is switched off, the list is shortened, and each provider gets its
// own slice of one small budget. The request shapes are copied from gateway.server.ts, which is the
// code already generating content in production, so the keys and the bodies are the ones that work.

const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta/models";
const CHAT_MODEL = process.env["GEMINI_MODEL"]?.trim() || "gemini-3.6-flash";
const OPENROUTER_API = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODEL = process.env["OPENROUTER_MODEL"]?.trim() || "google/gemma-4-31b-it:free";
const CLOUDFLARE_MODEL = process.env["CLOUDFLARE_MODEL"]?.trim() || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** The whole layer, every provider together. */
const TOTAL_BUDGET_MS = 6000;
/**
 * Order matters here and it is not the app's generation order: picking one line out of ten is a
 * tiny classification, and the small Cloudflare model is the fastest at it. Gemini is second
 * because it is the slowest of the three even with thinking off, and OpenRouter is the last resort.
 */
const CLOUDFLARE_BUDGET_MS = 2000;
const GEMINI_BUDGET_MS = 2500;
const OPENROUTER_BUDGET_MS = 1500;
/** Below this there is no point starting another provider. */
const MIN_SLICE_MS = 500;
/** How many entries go to the model when the question gives something to rank them by. */
const SHORT_LIST = 10;
/** The local ranking is trusted only if it covers at least this share of the question's words. */
const SIGNAL_SHARE = 0.5;
/** With a weak or absent signal the model gets the full list rather than an arbitrary ten. */
const MAX_LIST = 80;

export type RouterEntry = {
  slug: string;
  title_ar: string;
  title_en: string;
  /** Optional: used only to rank entries locally, never sent to the model. */
  questions_ar?: string[];
  questions_en?: string[];
};

const SYSTEM = [
  "You route a user's question to one help entry of a school platform.",
  "You are given the question and a list of entries, one per line, as: slug | Arabic title | English title.",
  "Reply with JSON only: {\"slug\":\"<one slug copied exactly from the list>\"}.",
  "If no entry is really about the question, reply {\"slug\":\"unknown\"}.",
  "Never invent a slug. Never answer the question. Never explain.",
].join(" ");

/** JSON Schema in the shape the gateway's Gemini call expects (responseJsonSchema). */
const SLUG_SCHEMA = {
  type: "object",
  properties: { slug: { type: "string" } },
  required: ["slug"],
  additionalProperties: false,
} as Record<string, unknown>;

// ---------------------------------------------------------------------------
// Local text similarity, only to shorten the list. Same normalising idea as the matcher.
// ---------------------------------------------------------------------------
const TASHKEEL = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const QUESTION_WORDS = new Set([
  "ازاي", "ازاى", "إزاي", "ايه", "إيه", "كام", "فين", "امتى", "ليه", "هل", "كيف", "ايه؟",
  "ممكن", "تقولي", "تقولى", "قولي", "قولى", "بقولك", "عايز", "عاوز", "لو", "سمحت", "يا",
  "انا", "أنا", "هو", "هي", "في", "فى", "من", "على", "عن", "مع", "اللي", "اللى", "ده", "دي",
  "please", "tell", "me", "how", "do", "i", "the", "a", "an", "to", "my", "can", "you", "what",
]);

function normalizeText(value: string) {
  return value
    .normalize("NFKC")
    .replace(TASHKEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Light stemming, so «الدرجات» and «درجة» are the same word when the list is being ranked. */
function stemWord(word: string) {
  let out = word;
  if (out.length > 4 && out.startsWith("ال")) out = out.slice(2);
  if (out.length > 4 && (out.endsWith("ات") || out.endsWith("ين") || out.endsWith("ون"))) out = out.slice(0, -2);
  if (out.length > 4 && (out.endsWith("ه") || out.endsWith("ي") || out.endsWith("ك"))) out = out.slice(0, -1);
  // English plurals, so "accounts" and "account" rank the same entry.
  if (out.length > 3 && /[a-z]/.test(out) && out.endsWith("s") && !out.endsWith("ss")) out = out.slice(0, -1);
  return out;
}

function wordsOf(value: string) {
  const out = new Set<string>();
  for (const raw of normalizeText(value).split(" ")) {
    if (raw.length < 2 || QUESTION_WORDS.has(raw)) continue;
    const word = stemWord(raw);
    if (word.length < 2 || QUESTION_WORDS.has(word)) continue;
    out.add(word);
  }
  return out;
}

/**
 * How much of the question this entry already uses. A word in the title counts double a word in a
 * stored question: the title is the topic, and it is what the model is asked to choose on.
 */
function similarity(questionWords: Set<string>, entry: RouterEntry) {
  const titleWords = wordsOf(`${entry.title_ar} ${entry.title_en}`);
  let titleShared = 0;
  for (const word of titleWords) if (questionWords.has(word)) titleShared += 1;

  let bestQuestionShared = 0;
  for (const text of [...(entry.questions_ar ?? []), ...(entry.questions_en ?? [])]) {
    if (!text) continue;
    let shared = 0;
    for (const word of wordsOf(text)) if (questionWords.has(word)) shared += 1;
    if (shared > bestQuestionShared) bestQuestionShared = shared;
  }
  return titleShared * 2 + bestQuestionShared;
}

/**
 * The list to send. A short list is only safe when the question actually shares words with a few
 * entries; with one shared word the ranking is noise («إزاي أحصر العيال اللي كانوا معايا امبارح»
 * shares nothing with «الحضور والغياب»), and a wrong short list would hide the right answer. So:
 * a clear signal gets the closest SHORT_LIST entries, a weak one gets the whole list.
 */
function menuFor(question: string, entries: RouterEntry[]) {
  const questionWords = wordsOf(question);
  const scored = entries.map((entry) => ({ entry, score: similarity(questionWords, entry) }));
  const best = scored.reduce((max, item) => Math.max(max, item.score), 0);
  const share = questionWords.size ? best / questionWords.size : 0;
  const strong = best >= 1 && share >= SIGNAL_SHARE;
  let chosen: RouterEntry[];
  if (strong) {
    const sorted = scored.slice().sort((left, right) => right.score - left.score);
    const top = sorted.slice(0, SHORT_LIST);
    // Entries tied with the last place come in too, because dropping a tie can hide the right entry
    // for a reason the model could never recover from. If the tie is huge the list would stop being
    // short, so in that case the strict top ten stands and the best-scored entry is always in it.
    const cutoff = top[top.length - 1]!.score;
    const tied = sorted.filter((item) => item.score >= cutoff);
    chosen = (tied.length <= 15 ? tied : top).map((item) => item.entry);
  } else {
    chosen = entries.slice(0, MAX_LIST);
  }
  return { entries: chosen, ranked: strong };
}

function buildUser(question: string, entries: RouterEntry[]) {
  const list = entries.map((entry) => `${entry.slug} | ${entry.title_ar} | ${entry.title_en}`).join("\n");
  return `Question: ${question}\n\nEntries:\n${list}`;
}

/**
 * Reads the chosen slug out of whatever came back. Small models do not always answer in the shape
 * they were asked for: some send bare JSON, some wrap it in fences or in a sentence, some send the
 * slug on its own line. Anything that is not one of the slugs we sent is not an answer.
 */
function readSlug(text: string | undefined | null, allowed: Set<string>): string | null {
  if (!text) return null;
  const accept = (value: string | undefined | null) => {
    const slug = (value ?? "").trim().replace(/^[«"'`]+|[»"'`]+$/g, "").trim();
    return slug && allowed.has(slug) ? slug : null;
  };

  // 1. The shape it was asked for: a JSON object.
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1)) as { slug?: unknown };
      if (typeof parsed?.slug === "string") {
        const slug = accept(parsed.slug);
        if (slug) return slug;
      }
    } catch {
      // not valid JSON: keep going
    }
  }

  // 2. A "slug": "..." pair anywhere in the text.
  const pair = text.match(/"slug"\s*:\s*"([^"]{1,80})"/);
  if (pair) {
    const slug = accept(pair[1]);
    if (slug) return slug;
  }

  // 3. A bare slug, or a line that is only a slug, behind fences, quotes or guillemets.
  const stripped = text.replace(/```[a-z]*/gi, " ").replace(/[«»]/g, " ");
  const bare = accept(stripped);
  if (bare) return bare;

  // 4. Any single token that is exactly one of the slugs we sent.
  for (const token of stripped.split(/[\s,;:.()\[\]"'`]+/)) {
    const slug = accept(token);
    if (slug) return slug;
  }
  return null;
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((item) => (item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string" ? (item as { text: string }).text : ""))
      .join("");
  }
  return "";
}

function slice(deadline: number, cap: number) {
  return Math.max(1, Math.min(cap, deadline - Date.now()));
}

// ---------------------------------------------------------------------------
// Providers. Gemini first with thinking off, then OpenRouter with what is left.
// ---------------------------------------------------------------------------
async function askGemini(question: string, entries: RouterEntry[], deadline: number): Promise<string | null> {
  const keys = ["GEMINI_API_KEY", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3"]
    .map((name) => process.env[name]?.trim())
    .filter((key): key is string => !!key);
  if (!keys.length) return null;
  const url = `${GEMINI_API}/${encodeURIComponent(CHAT_MODEL)}:generateContent`;
  const payload = (thinkingOff: boolean) =>
    JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: buildUser(question, entries) }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: SLUG_SCHEMA,
        maxOutputTokens: 96,
        temperature: 0,
        ...(thinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
      },
    });
  const call = (thinkingOff: boolean) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": keys[0]! },
      body: payload(thinkingOff),
      signal: AbortSignal.timeout(slice(deadline, GEMINI_BUDGET_MS)),
    });

  let res = await call(true);
  // Some models reject thinkingConfig; the field is dropped and the call repeated once, without it.
  if (res.status === 400) {
    res = await call(false);
  }
  if (!res.ok) return null;
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts.map((part) => part.text ?? "").join("");
}

async function askOpenRouter(question: string, entries: RouterEntry[], deadline: number): Promise<string | null> {
  const key = process.env["OPENROUTER_API_KEY"]?.trim();
  if (!key) return null;
  const body = (withFormat: boolean) =>
    JSON.stringify({
      model: OPENROUTER_MODEL,
      temperature: 0,
      max_tokens: 64,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: buildUser(question, entries) },
      ],
      ...(withFormat ? { response_format: { type: "json_object" } } : {}),
    });
  const call = (withFormat: boolean) =>
    fetch(OPENROUTER_API, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "X-Title": "SmartClass" },
      body: body(withFormat),
      signal: AbortSignal.timeout(slice(deadline, OPENROUTER_BUDGET_MS)),
    });
  let res = await call(true);
  // Some free routes reject response_format; one retry without it still answers through the prompt.
  if (res.status === 400) res = await call(false);
  if (!res.ok) return null;
  const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
  return messageText(data.choices?.[0]?.message?.content);
}

async function askCloudflare(question: string, entries: RouterEntry[], deadline: number): Promise<string | null> {
  const account = process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim();
  const token = process.env["CLOUDFLARE_AI_TOKEN"]?.trim();
  if (!account || !token) return null;
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${CLOUDFLARE_MODEL}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: buildUser(question, entries) },
        ],
        max_tokens: 64,
      }),
      signal: AbortSignal.timeout(slice(deadline, CLOUDFLARE_BUDGET_MS)),
    },
  );
  if (!res.ok) return null;
  const data = (await res.json()) as {
    result?: unknown;
    response?: unknown;
  };
  return cloudflareText(data);
}

/**
 * Workers AI does not answer in one fixed envelope: chat models come back as
 * { result: { response } }, some as { result: { choices: [{ message: { content } }] } }, and a few
 * as a bare string. All three are read here rather than betting on one.
 */
function cloudflareText(data: unknown): string | null {
  const body = data as {
    result?: unknown;
    response?: unknown;
  } | null;
  if (!body) return null;
  const result = body.result;
  if (typeof result === "string") return result;
  if (typeof body.response === "string") return body.response;
  if (result && typeof result === "object") {
    const inner = result as { response?: unknown; choices?: { message?: { content?: unknown } }[] };
    if (typeof inner.response === "string") return inner.response;
    const content = inner.choices?.[0]?.message?.content;
    if (typeof content === "string") return content;
    const joined = messageText(content);
    if (joined) return joined;
  }
  return null;
}

/**
 * Records which provider actually answered, so the database can say who did the work. It writes one
 * short token into public.zeko_answer_stats.router_provider for today's row (see 0079), awaited
 * with a small cap like every other counter: a diagnostic must never hold the panel.
 */
async function noteProvider(provider: string): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const client = supabaseAdmin as unknown as { rpc?: (name: string, args: Record<string, unknown>) => Promise<unknown> };
    if (typeof client.rpc !== "function") return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => resolve(), 300);
      Promise.resolve()
        .then(() => client.rpc!("zeko_provider", { p_provider: provider }))
        .then(
          () => {
            clearTimeout(timer);
            resolve();
          },
          () => {
            clearTimeout(timer);
            resolve();
          },
        );
    });
  } catch {
    // a diagnostic is never allowed to break an answer
  }
}

/**
 * Picks one entry for a question the matcher could not settle, or null. Null means: refuse, exactly
 * as Zeko did before this layer existed. The returned entry is always one of the entries passed in,
 * so the answer the person sees is always a stored one.
 */
export async function pickEntryWithModel(question: string, entries: RouterEntry[]): Promise<RouterEntry | null> {
  if (!entries.length) return null;
  const bySlug = new Map(entries.map((entry) => [entry.slug, entry]));
  const allowedSlugs = new Set(bySlug.keys());
  const { entries: chosen } = menuFor(question, entries);
  const deadline = Date.now() + TOTAL_BUDGET_MS;

  for (const [name, ask] of [
    ["cloudflare", askCloudflare],
    ["gemini", askGemini],
    ["openrouter", askOpenRouter],
  ] as [string, typeof askGemini][]) {
    if (deadline - Date.now() < MIN_SLICE_MS) break;
    try {
      const slug = readSlug(await ask(question, chosen, deadline), allowedSlugs);
      if (!slug || slug.toLowerCase() === "unknown") continue;
      // A slug that was not in the list is not an answer: it is a failure, and it falls through.
      const picked = bySlug.get(slug);
      if (picked) {
        await noteProvider(name);
        return picked;
      }
    } catch {
      // Timeout, network, quota, junk: try the next provider, never the user.
    }
  }
  return null;
}

/** The list this layer would send for a question, so it can be inspected without a provider. */
export function routerMenu(question: string, entries: RouterEntry[]): { slug: string; ranked: boolean }[] {
  const { entries: chosen, ranked } = menuFor(question, entries);
  return chosen.map((entry) => ({ slug: entry.slug, ranked }));
}
