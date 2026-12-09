// OCR for scanned PDF pages. Small sequential requests reduce burst rate and payload size.
import { PDFDocument } from "pdf-lib";
import { AiError, getProvider, MAX_INLINE_BASE64 } from "./gateway.server";

const BATCH = 2;
const MAX_OCR_PAGES = 200;
// The gateway rejects a request whose base64 attachments pass MAX_INLINE_BASE64 characters.
// Base64 adds about a third, so the binary budget is 3/4 of that, minus room for the JSON envelope.
const MAX_PDF_BYTES = Math.floor((MAX_INLINE_BASE64 * 3) / 4) - 200_000; // ~5.8 MB per request

type Page = { page: number; text: string; needsOcr?: boolean };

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

/** Fills text for pages with almost no text layer, and re-reads pages whose own text layer came out with reversed ligatures. Never silently skips unprocessed pages. */
export async function ocrScannedPages(bytes: Uint8Array, pages: Page[]) {
  const warnings: string[] = [];
  const isEmpty = (p: Page) => p.text.replace(/\s/g, "").length < 20;
  const empty = pages.filter(isEmpty);
  // A page flagged for reversed ligatures still has text, so it can never fail the upload: only empty pages can.
  const transposed = pages.filter((p) => !isEmpty(p) && p.needsOcr);
  if (empty.length > MAX_OCR_PAGES)
    throw new AiError(
      `الملف فيه ${empty.length} صفحة مصورة والحد الأقصى 200 صفحة في المرة الواحدة. قسّم الكتاب إلى جزأين وارفع كل جزء لوحده`,
      413,
    );
  const room = Math.max(0, MAX_OCR_PAGES - empty.length);
  const targets = [...empty, ...transposed.slice(0, room)];
  if (transposed.length)
    warnings.push(
      `${transposed.length} صفحة نصّها جوه الملف نفسه حروفه مقلوبة (زي «املواقع» بدل «المواقع»)، فبتتقري من صور الصفحات بدل النص. لو الملف ده تصدير قديم، الأفضل تصدّره تاني PDF من Word.`,
    );
  if (transposed.length > room)
    warnings.push(
      `سيبت ${transposed.length - room} صفحة بنصّها الأصلي لأنها فوق حد القراءة (${MAX_OCR_PAGES} صفحة في المرة). قسّم الكتاب لو محتاج تصحّحها كلها.`,
    );
  if (!targets.length) return { pages, warnings };
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const provider = getProvider();

  /** Copy just these pages into their own PDF. Kept separate so a page the library cannot copy is handled like any other page failure. */
  async function batchPdf(batch: Page[]) {
    const out = await PDFDocument.create();
    const copied = await out.copyPages(
      src,
      batch.map((p) => p.page - 1),
    );
    copied.forEach((pg) => out.addPage(pg));
    return await out.save();
  }

  async function run(batch: Page[]): Promise<void> {
    let pdf: Uint8Array;
    try {
      pdf = await batchPdf(batch);
    } catch (error) {
      // One page the PDF library cannot even copy must not throw away the whole book.
      if (batch.length > 1) {
        const middle = Math.ceil(batch.length / 2);
        await run(batch.slice(0, middle));
        await run(batch.slice(middle));
        return;
      }
      warnings.push(
        `صفحة ${batch[0]!.page} مش قابلة للقراءة في الملف نفسه (${error instanceof Error ? error.message : "خطأ غير معروف"}) فتم تخطيها. باقي الكتاب اتحلّل عادي — لو الصفحة دي مهمة، صدّرها لوحدها وارفعها.`,
      );
      return;
    }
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
    // A short or slightly off reply used to fail the whole upload. Keep the pages that came back,
    // name the ones that did not, and let the rest of the book through.
    const got = new Map<number, string>();
    for (const page of Array.isArray(res?.pages) ? res.pages : []) {
      if (Number.isInteger(page?.index) && page.index >= 1 && page.index <= batch.length && typeof page.text === "string") {
        got.set(page.index, page.text);
      }
    }
    if (!got.size) {
      if (batch.length > 1) {
        const middle = Math.ceil(batch.length / 2);
        await run(batch.slice(0, middle));
        await run(batch.slice(middle));
        return;
      }
      warnings.push(
        `صفحة ${batch[0]!.page} لم تُقرأ من صورتها فتم تخطيها. باقي الكتاب اتحلّل عادي — أعد رفع الصفحة دي لو محتاجها.`,
      );
      return;
    }
    const missing: number[] = [];
    for (let i = 0; i < batch.length; i++) {
      const text = got.get(i + 1);
      // An empty answer must not wipe text the page already had: a reversed-ligature page keeps its own text as a fallback.
      if (typeof text === "string" && text.trim()) batch[i]!.text = text;
      else missing.push(batch[i]!.page);
    }
    if (missing.length) {
      warnings.push(
        `${missing.length === 1 ? "صفحة" : "صفحات"} ${missing.join("، ")} لم تُقرأ من صورتها (فاضية أو مش واضحة) فتم تخطيها. باقي الملف اتحلّل عادي — أعد رفع الصفحة دي لو محتاجها.`,
      );
    }
  }

  for (let index = 0; index < targets.length; index += BATCH) {
    const batch = targets.slice(index, index + BATCH);
    console.info("OCR batch", { firstPage: batch[0]!.page, pageCount: batch.length, totalOcrPages: targets.length });
    await run(batch);
  }
  return { pages, warnings };
}
