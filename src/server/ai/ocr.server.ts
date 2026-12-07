// OCR for scanned PDF pages. Small sequential requests reduce burst rate and payload size.
import { PDFDocument } from "pdf-lib";
import { AiError, getProvider, MAX_INLINE_BASE64 } from "./gateway.server";

const BATCH = 2;
const MAX_OCR_PAGES = 200;
// The gateway rejects a request whose base64 attachments pass MAX_INLINE_BASE64 characters.
// Base64 adds about a third, so the binary budget is 3/4 of that, minus room for the JSON envelope.
const MAX_PDF_BYTES = Math.floor((MAX_INLINE_BASE64 * 3) / 4) - 200_000; // ~5.8 MB per request

type Page = { page: number; text: string };

function toBase64(bytes: Uint8Array) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["pages"],
  properties: {
    pages: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "text"],
        properties: { index: { type: "integer" }, text: { type: "string" } },
      },
    },
  },
};

/** Fills text for pages with almost no text layer. Never silently skips unprocessed pages. */
export async function ocrScannedPages(bytes: Uint8Array, pages: Page[]) {
  const warnings: string[] = [];
  const targets = pages.filter((p) => p.text.replace(/\s/g, "").length < 20);
  if (!targets.length) return { pages, warnings };
  if (targets.length > MAX_OCR_PAGES)
    throw new AiError(
      `الملف فيه ${targets.length} صفحة مصورة والحد الأقصى 200 صفحة في المرة الواحدة. قسّم الكتاب إلى جزأين وارفع كل جزء لوحده`,
      413,
    );
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const provider = getProvider();

  async function run(batch: Page[]): Promise<void> {
    const out = await PDFDocument.create();
    const copied = await out.copyPages(
      src,
      batch.map((p) => p.page - 1),
    );
    copied.forEach((pg) => out.addPage(pg));
    const pdf = await out.save();
    if (pdf.byteLength > MAX_PDF_BYTES) {
      if (batch.length > 1) {
        const middle = Math.ceil(batch.length / 2);
        await run(batch.slice(0, middle));
        await run(batch.slice(middle));
        return;
      }
      // One page that is too heavy to send: skip it and keep the rest of the book readable.
      warnings.push(
        `صفحة ${batch[0]!.page} حجمها أكبر من الحد المسموح للقراءة (حوالي 6 ميجابايت للصفحة) فتم تخطيها. لو محتاجها، صدّر الكتاب بجودة أقل (150 نقطة/بوصة) وأعد الرفع.`,
      );
      return;
    }
    let res: { pages: { index: number; text: string }[] };
    try {
      res = await provider.generateJson<{ pages: { index: number; text: string }[] }>({
        system:
          "You are a precise OCR engine. Transcribe ALL visible text on each page exactly as written (keep Arabic as Arabic, keep numbers, headings, exercises and tables as plain text lines). Do not summarize, translate, correct or invent anything. If a page has no text, return an empty string.",
        user: `The attached PDF has ${batch.length} page(s). Return one entry per page with index 1..${batch.length} in order.`,
        schemaName: "ocr_pages",
        schema: SCHEMA,
        effort: "low",
        files: [{ filename: `pages-${batch[0]!.page}.pdf`, base64: toBase64(pdf) }],
      });
    } catch (error) {
      // A payload rejection can be reduced. Do not multiply 429/503 retries by splitting.
      if (error instanceof AiError && error.status === 413) {
        if (batch.length > 1) {
          for (const page of batch) await run([page]);
          return;
        }
        warnings.push(
          `صفحة ${batch[0]!.page} لم تُقرأ لأن حجمها أكبر من الحد المسموح للقراءة. لو محتاجها، صدّر الكتاب بجودة أقل (150 نقطة/بوصة) وأعد الرفع.`,
        );
        return;
      }
      // One stubborn page must not throw away a whole textbook: note it and continue.
      if (batch.length === 1) {
        warnings.push(`صفحة ${batch[0]!.page} لم تُقرأ (${error instanceof Error ? error.message : "خطأ غير معروف"}). أعد المحاولة لو الصفحة دي مهمة.`);
        return;
      }
      const middle = Math.ceil(batch.length / 2);
      await run(batch.slice(0, middle));
      await run(batch.slice(middle));
      return;
    }
    if (!Array.isArray(res.pages) || res.pages.length !== batch.length) throw new AiError("رد قراءة الصفحات غير مكتمل. لم يتم اعتماد الملف", 502);
    const seen = new Set<number>();
    for (const page of res.pages) {
      if (!Number.isInteger(page.index) || page.index < 1 || page.index > batch.length || seen.has(page.index) || typeof page.text !== "string") {
        throw new AiError("ترقيم أو محتوى صفحات OCR غير صالح. لم يتم اعتماد الملف", 502);
      }
      seen.add(page.index);
    }
    for (const page of res.pages) batch[page.index - 1]!.text = page.text;
  }

  for (let index = 0; index < targets.length; index += BATCH) {
    const batch = targets.slice(index, index + BATCH);
    console.info("OCR batch", { firstPage: batch[0]!.page, pageCount: batch.length, totalOcrPages: targets.length });
    await run(batch);
  }
  return { pages, warnings };
}
