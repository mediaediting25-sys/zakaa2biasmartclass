// Server-only. Zeko's second layer: when the deterministic matcher is not sure which entry the
// question is about, a small model reads the question and picks ONE entry from the list it is given.
//
// The model never writes an answer. It returns a slug, and the panel shows the steps stored in the
// database for that entry, exactly as it does for a matcher answer. If the model is slow, missing,
// or returns anything that is not one of the slugs it was given, Zeko refuses the question the same
// way it did before: no answer is better than a wrong one.
//
// Providers, in the same order the rest of the app uses (see gateway.server.ts):
//   1. Google Gemini
//   2. OpenRouter (free model)
//   3. Cloudflare Workers AI
// Each gets one attempt and no retry, inside a single short budget, so a slow provider cannot make
// the panel wait. The whole thing is silent: no logs, no thrown errors, no user-visible trace.

const GEMINI_API = "https://generativelanguage.googleapis.com/v1beta/models";
const CHAT_MODEL = process.env["GEMINI_MODEL"]?.trim() || "gemini-3.6-flash";
const OPENROUTER_API = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODEL = process.env["OPENROUTER_MODEL"]?.trim() || "google/gemma-4-31b-it:free";
const CLOUDFLARE_MODEL = process.env["CLOUDFLARE_MODEL"]?.trim() || "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

/** The whole second layer, all three providers together, must finish inside this. */
const BUDGET_MS = 2500;
const MAX_TOKENS = 32;

export type RouterEntry = {
  slug: string;
  title_ar: string;
  title_en: string;
};

const SYSTEM = [
  "You pick the one help entry that answers a user's question about a school platform.",
  "You are given the question and a numbered list of entries as: slug | Arabic title | English title.",
  "Reply with JSON only, no other text: {\"slug\":\"<one slug copied exactly from the list>\"}.",
  "If no entry is really about the question, reply {\"slug\":\"unknown\"}.",
  "Never invent a slug. Never answer the question. Never explain.",
].join(" ");

function buildUser(question: string, entries: RouterEntry[]) {
  const list = entries.map((entry) => `${entry.slug} | ${entry.title_ar} | ${entry.title_en}`).join("\n");
  return `Question: ${question}\n\nEntries:\n${list}`;
}

/** Reads the slug out of whatever the model sent back, without trusting the shape of the reply. */
function readSlug(text: string | undefined | null): string | null {
  if (!text) return null;
  const cleaned = text.replace(/```json/gi, "```").split("```").join(" ").trim();
  try {
    const parsed = JSON.parse(cleaned) as { slug?: unknown };
    if (typeof parsed?.slug === "string") return parsed.slug.trim();
  } catch {
    // fall through to the loose match below: a model that wrapped the JSON in prose is still usable
  }
  const match = cleaned.match(/"slug"\s*:\s*"([^"]{1,80})"/);
  return match ? match[1]!.trim() : null;
}

function remaining(deadline: number) {
  return Math.max(1, deadline - Date.now());
}

async function askGemini(question: string, entries: RouterEntry[], deadline: number): Promise<string | null> {
  const keys = ["GEMINI_API_KEY", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3"]
    .map((name) => process.env[name]?.trim())
    .filter((key): key is string => !!key);
  if (!keys.length) return null;
  const res = await fetch(`${GEMINI_API}/${encodeURIComponent(CHAT_MODEL)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": keys[0]! },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: buildUser(question, entries) }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: MAX_TOKENS,
        responseMimeType: "application/json",
        responseSchema: { type: "OBJECT", properties: { slug: { type: "STRING" } }, required: ["slug"] },
      },
    }),
    signal: AbortSignal.timeout(remaining(deadline)),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const parts = data.candidates?.[0]?.content?.parts ?? [];
  return parts.map((part) => part.text ?? "").join("");
}

async function askOpenRouter(question: string, entries: RouterEntry[], deadline: number): Promise<string | null> {
  const key = process.env["OPENROUTER_API_KEY"]?.trim();
  if (!key) return null;
  const res = await fetch(OPENROUTER_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: OPENROUTER_MODEL,
      temperature: 0,
      max_tokens: MAX_TOKENS,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: buildUser(question, entries) },
      ],
    }),
    signal: AbortSignal.timeout(remaining(deadline)),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content ?? null;
}

async function askCloudflare(question: string, entries: RouterEntry[], deadline: number): Promise<string | null> {
  const account = process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim();
  const token = process.env["CLOUDFLARE_AI_TOKEN"]?.trim();
  if (!account || !token) return null;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${CLOUDFLARE_MODEL}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: buildUser(question, entries) },
      ],
      max_tokens: MAX_TOKENS,
    }),
    signal: AbortSignal.timeout(remaining(deadline)),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: { response?: string } };
  return data.result?.response ?? null;
}

/**
 * Picks one entry for a question the matcher could not settle, or null. Null means: refuse, exactly
 * as Zeko did before this layer existed. The returned entry is always one of the entries passed in,
 * so the answer the person sees is always a stored one.
 */
export async function pickEntryWithModel(question: string, entries: RouterEntry[]): Promise<RouterEntry | null> {
  if (!entries.length) return null;
  const deadline = Date.now() + BUDGET_MS;
  // The list is only titles, never content: enough for the model to choose, nothing private.
  const menu = entries.map((entry) => ({ slug: entry.slug, title_ar: entry.title_ar, title_en: entry.title_en }));
  const bySlug = new Map(entries.map((entry) => [entry.slug, entry]));

  for (const ask of [askGemini, askOpenRouter, askCloudflare]) {
    if (Date.now() >= deadline) break;
    try {
      const slug = readSlug(await ask(question, menu, deadline));
      if (!slug || slug.toLowerCase() === "unknown") continue;
      const picked = bySlug.get(slug);
      // A slug that was not in the list is not an answer: it is a failure, and it falls through.
      if (picked) return picked;
    } catch {
      // Timeout, network, quota, a provider that returned junk: try the next one, never the user.
    }
  }
  return null;
}
