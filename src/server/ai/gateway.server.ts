// Server-only AI adapter. Never import this file from browser code.
//
// Provider chain, in order:
//   1. Google Gemini  - the primary. Also the only provider used for PDF/OCR input and embeddings.
//   2. OpenRouter     - OpenAI-compatible chat completions, free model by default.
//   3. Cloudflare Workers AI - last resort, free daily allowance.
//
// Image generation tries Gemini first and falls back to Cloudflare's flux-1-schnell, which reuses the same
// Cloudflare account and token as the text fallback.
//
// The facade only falls through when a provider is unavailable or refuses the request (missing key, quota,
// auth, model gone, 5xx). A request that a provider rejects for its content stops the chain only after every
// configured provider has had a turn, and the first provider's error is the one reported to the teacher.

export const CHAT_MODEL = process.env["GEMINI_MODEL"] || "gemini-3.6-flash";
export const EMBED_MODEL = "gemini-embedding-2";
const IMAGE_MODEL = "gemini-3.1-flash-image";
const API = "https://generativelanguage.googleapis.com/v1beta/models";

const OPENROUTER_API = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODEL_DEFAULT = "google/gemma-4-31b-it:free";

const CLOUDFLARE_MODEL_DEFAULT = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const CLOUDFLARE_IMAGE_MODEL_DEFAULT = "@cf/black-forest-labs/flux-1-schnell";

export class AiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export type AiProvider = {
  name: string;
  model: string;
  generateJson<T>(input: {
    system: string;
    user: string;
    schemaName: string;
    schema: Record<string, unknown>;
    effort?: "low" | "medium" | "high";
    files?: { filename: string; base64: string }[];
  }): Promise<T>;
};

type Part = {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType: string; data: string };
};
type Generated = {
  promptFeedback?: { blockReason?: string };
  candidates?: { finishReason?: string; content?: { parts?: Part[] } }[];
};

const RETRYABLE = new Set([408, 429, 500, 502, 503, 504]);
const MAX_ATTEMPTS = 3; // first attempt plus at most two retries
const REQUEST_BUDGET_MS = 240_000; // hosting may impose a shorter limit
const ATTEMPT_TIMEOUT_MS = 90_000;
const FALLBACK_TIMEOUT_MS = 75_000; // OpenRouter and Cloudflare get less than Gemini: the chain must stay inside the budget
export const MAX_INLINE_BASE64 = 8_000_000; // about 6 MB of binary, across ALL attachments
const MAX_JSON_BYTES = 12_000_000;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const CHAIN_RETRY_WAIT_MS = 15_000; // before the chain's second pass over the providers
const CHAIN_RETRY_JITTER_MS = 5_000;

function retryDelay(res: Response | undefined, attempt: number): number {
  const raw = res?.headers.get("Retry-After");
  let wait = 0;
  if (raw) {
    const seconds = Number(raw);
    wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(raw) - Date.now();
  }
  // Honor Retry-After as a minimum, never shorten a server-requested wait.
  return Math.max(Number.isFinite(wait) ? wait : 0, 2000 * 2 ** attempt) + Math.floor(Math.random() * 500);
}

async function quotaInfo(res: Response): Promise<{ permanent: boolean; waitMs: number }> {
  if (res.status !== 429) return { permanent: false, waitMs: 0 };
  try {
    const error = (await res.json() as { error?: { message?: string; details?: unknown[] } }).error;
    const details = error?.details ?? [];
    // Used only to classify provider errors. Never log/return the raw body.
    const diagnostic = JSON.stringify({ message: error?.message, details });
    const permanent = /per.?day|daily|billing|limit:\s*0|quotaValue["\s:]+0/i.test(diagnostic);
    let waitMs = 0;
    for (const item of details) {
      if (item && typeof item === "object" && "retryDelay" in item) {
        const delay = (item as { retryDelay?: unknown }).retryDelay;
        if (typeof delay === "string" && /^\d+(?:\.\d+)?s$/.test(delay)) waitMs = Math.max(waitMs, parseFloat(delay) * 1000);
      }
    }
    return { permanent, waitMs };
  } catch { return { permanent: false, waitMs: 0 }; }
}

async function request<T>(model: string, action: string, body: unknown): Promise<T> {
  // Main key plus optional backups (GEMINI_API_KEY_2, GEMINI_API_KEY_3). A backup is used only when the current key is out of quota or rejected.
  const keys = ["GEMINI_API_KEY", "GEMINI_API_KEY_2", "GEMINI_API_KEY_3"].map(name => process.env[name]?.trim()).filter((k): k is string => !!k);
  if (!keys.length) throw new AiError("مفتاح Gemini غير مضبوط على الخادم", 503);
  let keyIndex = 0;
  const payload = JSON.stringify(body);
  if (new TextEncoder().encode(payload).byteLength > MAX_JSON_BYTES) {
    throw new AiError("حجم الطلب كبير للإرسال المباشر. قسم الملف أو قلل حجم الصفحات", 413);
  }
  const deadline = Date.now() + REQUEST_BUDGET_MS;
  for (let attempt = 0; attempt < MAX_ATTEMPTS + keys.length - 1; attempt++) {
    let res: Response | undefined;
    let rotate = false;
    let status = 504;
    let mayRetry = true;
    let providerWait = 0;
    try {
      res = await fetch(`${API}/${encodeURIComponent(model)}:${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": keys[keyIndex]! },
        body: payload,
        signal: AbortSignal.timeout(Math.max(1, Math.min(ATTEMPT_TIMEOUT_MS, deadline - Date.now()))),
      });
      status = res.status;
      if (res.ok) {
        try { return await res.json() as T; }
        catch { throw new AiError("وصل رد غير صالح أو غير مكتمل من Gemini. لم تتم إعادة الطلب تلقائيًا", 502); }
      }
      mayRetry = RETRYABLE.has(status);
      // Google answers an unusable key with 400 API_KEY_INVALID, not 401, so the reason decides whether the
      // key should be skipped. Otherwise one bad backup key would fail every request that rotates onto it.
      let keyRejected = status === 401 || status === 403;
      if (status === 400) {
        try {
          const error = (await res.clone().json() as { error?: { message?: string; details?: { reason?: string }[] } }).error;
          const reasons = (error?.details ?? []).map(d => String(d?.reason ?? ""));
          keyRejected = reasons.includes("API_KEY_INVALID") || /api key not valid/i.test(String(error?.message ?? ""));
        } catch { /* the body is not JSON, so this is a real request-shape error */ }
        try { await res.body?.cancel(); } catch { /* response cleanup only */ }
      }
      if (keyRejected && keyIndex + 1 < keys.length) {
        try { await res.body?.cancel(); } catch { /* response cleanup only */ }
        keyIndex++;
        console.warn("Gemini key rejected, switching to the next key", { model, action, status });
        continue;
      }
      if (keyRejected) {
        throw new AiError("مفتاح Gemini غير صالح. راجع إعدادات الخادم", 401);
      }
      if (status === 429) {
        const quota = await quotaInfo(res);
        rotate = keyIndex + 1 < keys.length;
        mayRetry = !quota.permanent;
        providerWait = quota.waitMs;
      } else {
        try { await res.body?.cancel(); } catch { /* response cleanup only */ }
      }
    } catch (error) {
      if (error instanceof AiError) throw error;
      // Network/timeout failures can be transient. Google may have received the earlier request.
      status = 504;
    }
    if (rotate) {
      keyIndex++;
      console.warn("Gemini quota reached, switching to the next key", { model, action, status });
      continue;
    }
    const delay = Math.max(providerWait, retryDelay(res, attempt));
    const canRetry = mayRetry && attempt + 1 < MAX_ATTEMPTS && Date.now() + delay + 5000 < deadline;
    console.warn("Gemini request status", { model, action, status, attempt: attempt + 1, retrying: canRetry });
    if (canRetry) { await sleep(delay); continue; }
    const messages: Record<number, string> = {
      400: "رفض Gemini صيغة الطلب. راجع النموذج والمخطط وحجم الملف في إعدادات الخادم",
      401: "مفتاح Gemini غير صالح. راجع إعدادات الخادم",
      403: "Gemini رفض الوصول. راجع المفتاح وصلاحيات المشروع وتوفر الخدمة",
      404: "نموذج Gemini المطلوب غير متاح لهذا المشروع",
      413: "الملف أو الطلب كبير جدًا. قسم الملف أو قلل حجم الصفحات",
      429: "حصة Google أو معدل الطلبات غير متاح الآن. راجع الحصة والفوترة أو انتظر المدة المطلوبة",
      503: "خدمة Gemini مشغولة مؤقتًا. انتهت المحاولات المتاحة؛ انتظر قليلًا قبل إعادة المحاولة",
      504: "تعذر الاتصال بـ Gemini أو انتهت المهلة بعد المحاولات المتاحة. تحقق من حالة المهمة قبل المحاولة مجددًا",
    };
    throw new AiError(messages[status] ?? `تعذر إكمال طلب Gemini (${status}) بعد المحاولات المتاحة`, status);
  }
  throw new AiError("تعذر إكمال طلب Gemini", 503);
}

function parts(body: Generated): Part[] {
  const candidate = body.candidates?.[0];
  if (body.promptFeedback?.blockReason || (candidate?.finishReason && candidate.finishReason !== "STOP")) {
    throw new AiError(candidate?.finishReason === "MAX_TOKENS"
      ? "توقف التوليد لأن المحتوى طويل. قلل حجم الدفعة"
      : "لم يكتمل التوليد أو رفض Gemini هذا المحتوى", 422);
  }
  return (candidate?.content?.parts ?? []).filter(p => !p.thought);
}

export const geminiProvider: AiProvider = {
  name: "gemini",
  model: CHAT_MODEL,
  async generateJson<T>({ system, user, schema, files }: Parameters<AiProvider["generateJson"]>[0]): Promise<T> {
    // schemaName and effort are retained for caller compatibility. Google uses its default thinking policy.
    const input: Part[] = [];
    const totalBase64 = (files ?? []).reduce((sum, file) => sum + file.base64.length, 0);
    if (totalBase64 > MAX_INLINE_BASE64) throw new AiError("ملف OCR كبير للإرسال المباشر. قسمه إلى صفحات أصغر أو اضغط الصور", 413);
    for (const file of files ?? []) {
      input.push({ inlineData: { mimeType: "application/pdf", data: file.base64 } });
    }
    input.push({ text: user });
    const body = await request<Generated>(CHAT_MODEL, "generateContent", {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: input }],
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, maxOutputTokens: 32768 },
    });
    const text = parts(body).map(p => p.text ?? "").join("").trim();
    if (!text) throw new AiError("لم يُرجع Gemini محتوى", 502);
    return parseJson<T>(text, "Gemini");
  },
};

/** Non-Google providers get the schema as text and JSON mode, then the same defensive parse as Gemini. */
function schemaInstruction(system: string, schemaName: string, schema: Record<string, unknown>) {
  return `${system}\n\nReturn ONLY one JSON object, with no markdown fence and no commentary, that validates this JSON Schema (name: ${schemaName}):\n${JSON.stringify(schema)}`;
}


/** Reads JSON out of a model string, tolerating code fences and text around the value. */
function parseLoose(text: string): unknown {
  const clean = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(clean); } catch { /* the value may be wrapped in prose */ }
  const start = clean.search(/[[{]/);
  const end = Math.max(clean.lastIndexOf("]"), clean.lastIndexOf("}"));
  if (start >= 0 && end > start) {
    try { return JSON.parse(clean.slice(start, end + 1)); } catch { /* not JSON at all */ }
  }
  return undefined;
}

/** Salvages the complete objects from a JSON array that was cut off mid-way, for example by an output limit. */
function repairTruncatedArray(text: string): unknown[] | undefined {
  const start = text.indexOf("[");
  if (start < 0) return undefined;
  const body = text.slice(start + 1);
  const items: unknown[] = [];
  let depth = 0;
  let from = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === "{") { if (depth === 0) from = i; depth++; continue; }
    if (ch === "}") {
      depth--;
      if (depth === 0 && from >= 0) {
        try { items.push(JSON.parse(body.slice(from, i + 1))); } catch { /* skip a broken object */ }
        from = -1;
      }
    }
  }
  return items.length ? items : undefined;
}

/** Workers AI sometimes returns a nested JSON value as a string, so array fields arrive stringified. */
function normalizeArrays<T>(value: unknown, schema: Record<string, unknown>): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value as T;
  const properties = (schema as { properties?: Record<string, { type?: string }> }).properties ?? {};
  const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
  for (const [key, definition] of Object.entries(properties)) {
    if (definition?.type !== "array") continue;
    const current = out[key];
    if (typeof current === "string") {
      let parsed = parseLoose(current);
      // A double-encoded value parses into another string, so unwrap it once more.
      if (typeof parsed === "string") parsed = parseLoose(parsed);
      if (Array.isArray(parsed)) { out[key] = parsed; continue; }
      // A single requested item sometimes comes back as one object instead of a one-item array.
      if (parsed && typeof parsed === "object") { out[key] = [parsed]; continue; }
      // An answer cut off by the model's output limit still carries usable complete items.
      const salvaged = repairTruncatedArray(current);
      if (salvaged) { out[key] = salvaged; continue; }
      throw new AiError(`أرجع المزوّد الحقل ${key} كنص بدل قائمة (${current.length} حرف) — البداية: ${current.slice(0, 70)} — النهاية: ${current.slice(-70)}`, 502);
    }
    if (current === undefined || current === null) out[key] = [];
  }
  return out as T;
}

function parseJson<T>(text: string, provider: string): T {
  const clean = text.replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  const candidate = start >= 0 && end > start ? clean.slice(start, end + 1) : clean;
  try { return JSON.parse(candidate) as T; }
  catch { throw new AiError(`أرجع ${provider} JSON غير صالح. لم يتم اعتماد المحتوى`, 502); }
}

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map(item => (item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string" ? (item as { text: string }).text : "")).join("");
  }
  return "";
}

type ChatCompletion = {
  choices?: { message?: { content?: unknown; refusal?: string | null }; finish_reason?: string }[];
  error?: { message?: string; code?: number | string };
};

async function chatCompletion(opts: {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  provider: string;
  timeoutMs: number;
}): Promise<string> {
  const payload = JSON.stringify(opts.body);
  if (new TextEncoder().encode(payload).byteLength > MAX_JSON_BYTES) {
    throw new AiError("حجم الطلب كبير للإرسال المباشر. قسم الملف أو قلل عدد الصفحات", 413);
  }
  let res: Response;
  try {
    res = await fetch(opts.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...opts.headers },
      body: payload,
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
  } catch {
    throw new AiError(`تعذر الاتصال بـ ${opts.provider}`, 504);
  }
  const raw = await res.text();
  if (!res.ok) {
    let detail = "";
    try { detail = (JSON.parse(raw) as ChatCompletion).error?.message ?? ""; } catch { /* body is not JSON */ }
    const status = res.status === 402 || res.status === 429 ? 429 : res.status;
    throw new AiError(
      status === 429
        ? `حصة ${opts.provider} المجانية انتهت أو الطلبات كثيرة الآن`
        : `${opts.provider} رفض الطلب (${res.status})${detail ? `: ${detail.slice(0, 160)}` : ""}`,
      status,
    );
  }
  let body: ChatCompletion;
  try { body = JSON.parse(raw) as ChatCompletion; } catch { throw new AiError(`وصل رد غير صالح من ${opts.provider}`, 502); }
  const choice = body.choices?.[0];
  if (choice?.finish_reason === "length") throw new AiError("توقف التوليد لأن المحتوى طويل. قلل حجم الدفعة", 422);
  const text = messageText(choice?.message?.content).trim();
  if (!text) throw new AiError(`لم يُرجع ${opts.provider} محتوى`, 502);
  return text;
}

export const openRouterProvider: AiProvider = {
  name: "openrouter",
  model: process.env["OPENROUTER_MODEL"]?.trim() || OPENROUTER_MODEL_DEFAULT,
  async generateJson<T>({ system, user, schemaName, schema }: Parameters<AiProvider["generateJson"]>[0]): Promise<T> {
    const key = process.env["OPENROUTER_API_KEY"]?.trim();
    if (!key) throw new AiError("مفتاح OpenRouter غير مضبوط على الخادم", 503);
    const model = process.env["OPENROUTER_MODEL"]?.trim() || OPENROUTER_MODEL_DEFAULT;
    const messages = [
      { role: "system", content: schemaInstruction(system, schemaName, schema) },
      { role: "user", content: user },
    ];
    const headers = { Authorization: `Bearer ${key}`, "X-Title": "SmartClass" };
    // One retry with a short backoff: a route that answers 429/503 once often answers the next call.
    return withOneRetry("OpenRouter", async () => {
      let text: string;
      try {
        text = await chatCompletion({
          url: OPENROUTER_API,
          headers,
          provider: "OpenRouter",
          timeoutMs: FALLBACK_TIMEOUT_MS,
          body: { model, messages, max_tokens: 8192, response_format: { type: "json_object" } },
        });
      } catch (error) {
        // Some free routes reject response_format. One retry without it still returns JSON through the prompt.
        if (!(error instanceof AiError) || error.status !== 400) throw error;
        text = await chatCompletion({
          url: OPENROUTER_API,
          headers,
          provider: "OpenRouter",
          timeoutMs: FALLBACK_TIMEOUT_MS,
          body: { model, messages, max_tokens: 8192 },
        });
      }
      return parseJson<T>(text, "OpenRouter");
    });
  },
};

export const cloudflareProvider: AiProvider = {
  name: "cloudflare",
  model: process.env["CLOUDFLARE_MODEL"]?.trim() || CLOUDFLARE_MODEL_DEFAULT,
  async generateJson<T>({ system, user, schemaName, schema }: Parameters<AiProvider["generateJson"]>[0]): Promise<T> {
    const account = process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim();
    const token = process.env["CLOUDFLARE_AI_TOKEN"]?.trim();
    if (!account || !token) throw new AiError("إعداد Cloudflare AI غير مضبوط على الخادم", 503);
    const model = process.env["CLOUDFLARE_MODEL"]?.trim() || CLOUDFLARE_MODEL_DEFAULT;
    const messages = [
      { role: "system", content: schemaInstruction(system, schemaName, schema) },
      { role: "user", content: user },
    ];
    const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${model}`;
    const call = async (withFormat: boolean) => {
      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ messages, max_tokens: 8192, ...(withFormat ? { response_format: { type: "json_object" } } : {}) }),
          signal: AbortSignal.timeout(FALLBACK_TIMEOUT_MS),
        });
      } catch {
        throw new AiError("تعذر الاتصال بـ Cloudflare AI", 504);
      }
      return { res, raw: await res.text() };
    };
    // Workers AI's json_object mode returns malformed fragments for long Arabic answers on this model, so the
    // request is always sent in text mode and the JSON is read out of the reply instead.
    // One retry with a short backoff for a temporary failure; a malformed reply is retried the same way.
    return withOneRetry("Cloudflare AI", async () => {
      const { res, raw } = await call(false);
      if (!res.ok) {
        const status = res.status === 429 ? 429 : res.status;
        throw new AiError(
          status === 429 ? "حصة Cloudflare AI اليومية انتهت" : `Cloudflare AI رفض الطلب (${res.status})`,
          status,
        );
      }
      let parsed: { result?: { response?: unknown }; success?: boolean };
      try { parsed = JSON.parse(raw) as typeof parsed; } catch { throw new AiError("وصل رد غير صالح من Cloudflare AI", 502); }
      const response = parsed.result?.response;
      // With response_format json_object, Workers AI returns the parsed object rather than a string. Reading only
      // the string form made a perfectly good answer look like an empty response.
      if (response && typeof response === "object") return normalizeArrays<T>(response, schema);
      const text = typeof response === "string" ? response.trim() : "";
      if (!text) throw new AiError("لم يُرجع Cloudflare AI محتوى", 502);
      return normalizeArrays<T>(parseJson<T>(text, "Cloudflare AI"), schema);
    });
  },
};

/** True when the failure is about this provider rather than about the content being generated. */
function providerUnavailable(error: unknown): boolean {
  if (!(error instanceof AiError)) return false;
  return [401, 402, 403, 404, 408, 429, 500, 502, 503, 504].includes(error.status);
}

/** A provider that answered 429/503 is skipped for a few minutes instead of costing the chain its latency. */
const PROVIDER_COOLDOWN_MS = 5 * 60_000;
const coolingUntil = new Map<string, number>();
function coolingDown(provider: string): boolean {
  const until = coolingUntil.get(provider);
  if (!until) return false;
  if (until > Date.now()) return true;
  coolingUntil.delete(provider);
  return false;
}
function markCoolingDown(provider: string): void {
  coolingUntil.set(provider, Date.now() + PROVIDER_COOLDOWN_MS);
}

/** One retry after a short backoff for a provider that answered a temporary failure. */
async function withOneRetry<T>(provider: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const status = error instanceof AiError ? error.status : 0;
    if (!RETRYABLE.has(status)) throw error;
    const delay = 2000 + Math.floor(Math.random() * 500);
    console.warn("AI provider retrying once", { provider, status, delay });
    await sleep(delay);
    return run();
  }
}

const chainProvider: AiProvider = {
  name: "chain",
  model: CHAT_MODEL,
  async generateJson<T>(input: Parameters<AiProvider["generateJson"]>[0]): Promise<T> {
    // PDF/OCR needs Gemini's inline document input, and image work needs Gemini's image model.
    if (input.files?.length) return geminiProvider.generateJson<T>(input);
    const providers = [geminiProvider, openRouterProvider, cloudflareProvider];
    const deadline = Date.now() + REQUEST_BUDGET_MS;
    let firstError: unknown;
    const failures: string[] = [];
    const note = (line: string) => { if (!failures.includes(line)) failures.push(line); };
    // Two passes over the chain: a provider that was momentarily overloaded often answers a few seconds later.
    for (let pass = 0; pass < 2; pass += 1) {
      if (pass === 1) {
        const wait = CHAIN_RETRY_WAIT_MS + Math.floor(Math.random() * CHAIN_RETRY_JITTER_MS);
        if (Date.now() + wait + 10_000 > deadline) break;
        console.warn("AI chain retrying after a wait", { wait, failures });
        await sleep(wait);
      }
      let called = false;
      for (const provider of providers) {
        if (coolingDown(provider.name)) continue;
        called = true;
        try {
          return await provider.generateJson<T>(input);
        } catch (error) {
          firstError ??= error;
          const message = error instanceof Error ? error.message : "";
          const status = error instanceof AiError ? error.status : 0;
          note(`${provider.name}: ${message.slice(0, 90)}`);
          if (status === 429 || status === 503) markCoolingDown(provider.name);
          if (!providerUnavailable(error)) throw error;
          console.warn("AI provider unavailable, trying the next one", {
            provider: provider.name,
            status,
            message: message.slice(0, 200),
            pass: pass + 1,
          });
        }
      }
      // Every provider is cooling down, so another pass would not call anything.
      if (!called) break;
    }
    // Name every provider that failed, so the reason is visible instead of only the first one.
    const summary = failures.length ? ` — ${failures.join(" · ")}` : "";
    const base = firstError instanceof Error ? firstError.message : "تعذر إكمال الطلب من كل المزوّدين";
    throw new AiError(`${base}${summary}`, firstError instanceof AiError ? firstError.status : 503);
  },
};

export function getProvider(): AiProvider { return chainProvider; }

export async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let start = 0; start < texts.length; start += 16) {
    const batch = texts.slice(start, start + 16);
    const body = await request<{ embeddings?: { values?: number[] }[] }>(EMBED_MODEL, "batchEmbedContents", {
      requests: batch.map(text => ({ model: `models/${EMBED_MODEL}`, content: { parts: [{ text }] }, outputDimensionality: 3072 })),
    });
    if (body.embeddings?.length !== batch.length) throw new AiError("رد الفهرسة غير مكتمل", 502);
    for (const embedding of body.embeddings) {
      const values = embedding.values;
      if (!values || values.length !== 3072 || values.some(v => !Number.isFinite(v))) throw new AiError("أبعاد الفهرسة غير صالحة", 502);
      out.push(values);
    }
  }
  return out;
}

/** Cloudflare flux-1-schnell: the free image fallback. It answers with base64 JPEG, the same shape as Gemini. */
async function cloudflareImage(prompt: string): Promise<{ base64: string; mimeType: string }> {
  const account = process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim();
  const token = process.env["CLOUDFLARE_AI_TOKEN"]?.trim();
  if (!account || !token) throw new AiError("إعداد Cloudflare AI غير مضبوط على الخادم", 503);
  const model = process.env["CLOUDFLARE_IMAGE_MODEL"]?.trim() || CLOUDFLARE_IMAGE_MODEL_DEFAULT;
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${model}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      // Four steps keeps one illustration near 43 neurons, so the free daily allowance still covers about 230.
      body: JSON.stringify({ prompt: prompt.slice(0, 2000), steps: 4 }),
      signal: AbortSignal.timeout(FALLBACK_TIMEOUT_MS),
    });
  } catch {
    throw new AiError("تعذر الاتصال بـ Cloudflare AI", 504);
  }
  const raw = await res.text();
  if (!res.ok) {
    const status = res.status === 402 || res.status === 429 ? 429 : res.status;
    throw new AiError(
      status === 429 ? "حصة Cloudflare AI اليومية انتهت" : `Cloudflare AI رفض طلب الصورة (${res.status})`,
      status,
    );
  }
  let body: { result?: { image?: unknown }; success?: boolean };
  try { body = JSON.parse(raw) as typeof body; } catch { throw new AiError("وصل رد غير صالح من Cloudflare AI", 502); }
  const image = typeof body.result?.image === "string" ? body.result.image.trim() : "";
  if (!image) throw new AiError("لم يُرجع Cloudflare AI صورة", 502);
  return { base64: image, mimeType: "image/jpeg" };
}

/**
 * Generate a question illustration. Gemini is the primary; when it is unavailable or out of quota the call
 * falls through to Cloudflare. A content refusal stops here, because another provider would refuse it too.
 */
export async function generateQuestionImage(prompt: string): Promise<{ base64: string; mimeType: string }> {
  try {
    const body = await request<Generated>(IMAGE_MODEL, "generateContent", {
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
    });
    const image = parts(body).find(p => p.inlineData?.mimeType.startsWith("image/"))?.inlineData;
    if (!image?.data || !["image/png", "image/jpeg", "image/webp"].includes(image.mimeType)) throw new AiError("لم يرجع Gemini صورة صالحة", 502);
    return { base64: image.data, mimeType: image.mimeType };
  } catch (error) {
    if (!providerUnavailable(error)) throw error;
    console.warn("Gemini image generation unavailable, trying Cloudflare", {
      status: error instanceof AiError ? error.status : 0,
    });
    return cloudflareImage(prompt);
  }
}
