import { useMutation } from "@tanstack/react-query";
import { FileUp, Upload } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useServerFn } from "@tanstack/react-start";
import { useI18n } from "@/lib/i18n";
import { adminImportCenters, IMPORT_MAX_ROWS } from "@/lib/centers.functions";

/** The eight columns of the import sheet, in the order the header must carry them. */
export const CENTER_SHEET_HEADERS = ["name", "governorate", "area", "address", "subjects", "phone", "source_url", "source_seen_on"] as const;
export const CENTER_SHEET_TEMPLATE = CENTER_SHEET_HEADERS.join(",");

export type ParsedSheet =
  | { ok: true; rows: Record<string, string>[] }
  | { ok: false; error: "empty" | "no_rows" | "headers" | "too_many"; missing?: string[]; extra?: string[] };

function detectDelimiter(firstLine: string) {
  if (firstLine.includes("\t")) return "\t";
  if (firstLine.includes(";") && !firstLine.includes(",")) return ";";
  return ",";
}

/** CSV/TSV records, quotes included: a name like «سنتر "الأمل"» survives, and so does a comma inside a field. */
function splitRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = "";
      continue;
    }
    if (ch === "\n") {
      row.push(field);
      records.push(row);
      row = [];
      field = "";
      continue;
    }
    if (ch === "\r") continue;
    field += ch;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }
  return records.map((r) => r.map((cell) => cell.trim())).filter((r) => r.some((cell) => cell !== ""));
}

/**
 * Strict about the header, lenient about the data: the eight names must be there, in any order, and
 * nothing else may be. A row that is missing a name or a governorate is rejected later by the server
 * with its own line number, so nothing disappears without a reason next to it.
 */
export function parseCenterSheet(text: string): ParsedSheet {
  const clean = text.replace(/^\uFEFF/, "").trim();
  if (!clean) return { ok: false, error: "empty" };
  const records = splitRecords(clean, detectDelimiter(clean.split("\n")[0] ?? ""));
  if (records.length < 2) return { ok: false, error: "no_rows" };
  const header = (records[0] ?? []).map((cell) => cell.toLowerCase().replace(/^\uFEFF/, "").replace(/\s+/g, "_"));
  const missing = CENTER_SHEET_HEADERS.filter((name) => !header.includes(name));
  const extra = header.filter((name) => name !== "" && !(CENTER_SHEET_HEADERS as readonly string[]).includes(name));
  if (missing.length || extra.length) return { ok: false, error: "headers", missing, extra };
  const rows = records.slice(1).map((record) => Object.fromEntries(CENTER_SHEET_HEADERS.map((name) => [name, record[header.indexOf(name)] ?? ""])));
  if (rows.length > IMPORT_MAX_ROWS) return { ok: false, error: "too_many" };
  return { ok: true, rows };
}

type Preview = Awaited<ReturnType<typeof adminImportCenters>>;
type PreviewRow = Preview["rows"][number];

export function CenterImportDialog({ open, onOpenChange, onImported }: { open: boolean; onOpenChange: (open: boolean) => void; onImported: () => void | Promise<void> }) {
  const { locale } = useI18n();
  const ar = locale === "ar";
  const [text, setText] = useState("");
  const [verify, setVerify] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const run = useServerFn(adminImportCenters);

  const parsed = text.trim() ? parseCenterSheet(text) : null;

  const reset = () => {
    setText("");
    setPreview(null);
    setVerify(false);
  };

  const reasonText = (reason?: string) =>
    reason === "name"
      ? ar ? "الاسم ناقص" : "Missing name"
      : reason === "governorate"
        ? ar ? "المحافظة غير معروفة" : "Unknown governorate"
        : reason === "source_url"
          ? ar ? "رابط المصدر غير صالح" : "Invalid source link"
          : reason === "source_seen_on"
            ? ar ? "تاريخ المصدر غير مفهوم" : "Unreadable source date"
            : ar ? "غير صالح" : "Invalid";

  const actionText = (action: PreviewRow["action"]) =>
    action === "create" ? (ar ? "جديد" : "New") : action === "update" ? (ar ? "يُكمل ناقصًا" : "Fills gaps") : action === "skip" ? (ar ? "موجود بالفعل" : "Already there") : ar ? "مرفوض" : "Rejected";

  const dryRun = useMutation({
    mutationFn: async () => {
      if (!parsed || !parsed.ok) throw new Error("invalid_sheet");
      return run({ data: { rows: parsed.rows, dryRun: true, verify, batch: `import-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}` } });
    },
    onSuccess: (result) => setPreview(result),
    onError: (error: Error) => toast.error(error.message === "forbidden" ? (ar ? "هذه الصفحة للإدارة فقط" : "Admins only") : ar ? "تعذرت المعاينة" : "Could not preview"),
  });

  const apply = useMutation({
    mutationFn: async () => {
      if (!parsed || !parsed.ok) throw new Error("invalid_sheet");
      return run({ data: { rows: parsed.rows, dryRun: false, verify, batch: preview?.batch ?? `import-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}` } });
    },
    onSuccess: async (result) => {
      const created = result.dryRun ? 0 : result.applied.created;
      const updated = result.dryRun ? 0 : result.applied.updated;
      toast.success(ar ? `تم الاستيراد: ${created} جديد و${updated} مكمّل` : `Imported: ${created} new, ${updated} filled`);
      await onImported();
      reset();
      onOpenChange(false);
    },
    onError: (error: Error) =>
      toast.error(
        error.message === "duplicate_name"
          ? ar ? "فيه اسم مكرر في نفس المنطقة. راجع الصفوف المكررة ثم أعد المحاولة." : "A name repeats in the same area. Check the duplicates and try again."
          : error.message === "forbidden"
            ? ar ? "هذه الصفحة للإدارة فقط" : "Admins only"
            : ar ? "تعذر تنفيذ الاستيراد" : "Could not run the import",
      ),
  });

  const onFile = async (file: File | null) => {
    if (!file) return;
    if (file.size > 2_000_000) {
      toast.error(ar ? "الملف أكبر من الحد (٢ ميجا)" : "File is over 2 MB");
      return;
    }
    setText(await file.text());
    setPreview(null);
  };

  const headerNote = !parsed || parsed.ok ? null : parsed.error === "headers" ? (
    <p className="text-sm text-destructive">
      {ar ? "أعمدة الملف لا تطابق المطلوب." : "The sheet columns do not match."}
      {!!parsed.missing?.length && <span className="block">{ar ? "ناقص: " : "Missing: "}{parsed.missing.join(", ")}</span>}
      {!!parsed.extra?.length && <span className="block">{ar ? "زائد: " : "Extra: "}{parsed.extra.join(", ")}</span>}
    </p>
  ) : (
    <p className="text-sm text-destructive">
      {parsed.error === "empty"
        ? ar ? "الصق محتوى الملف أولًا." : "Paste the sheet first."
        : parsed.error === "no_rows"
          ? ar ? "لا توجد صفوف تحت العناوين." : "No rows under the header."
          : ar ? `الحد الأقصى ${IMPORT_MAX_ROWS} صف في المرة.` : `Up to ${IMPORT_MAX_ROWS} rows at a time.`}
    </p>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && (dryRun.isPending || apply.isPending)) return; if (!next) reset(); onOpenChange(next); }}>
      <DialogContent className="max-h-[88dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{ar ? "استيراد السناتر من ملف" : "Import centers from a sheet"}</DialogTitle>
          <DialogDescription>
            {ar ? "الصق محتوى الملف أو ارفعه، ثم عاين النتيجة قبل التنفيذ. لا يُحفظ شيء في المعاينة." : "Paste or upload the sheet, then preview before applying. Nothing is saved during a preview."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
            <p className="font-semibold">{ar ? "العناوين المطلوبة بالترتيب" : "Required header, in this order"}</p>
            <code className="mt-1 block break-words" dir="ltr">{CENTER_SHEET_TEMPLATE}</code>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-input px-3 py-2 text-sm">
              <FileUp className="size-4" />
              {ar ? "اختيار ملف CSV" : "Choose a CSV file"}
              <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" className="sr-only" onChange={(event) => void onFile(event.target.files?.[0] ?? null)} />
            </label>
            <span className="text-xs text-muted-foreground">{ar ? "أو الصق المحتوى في المربع" : "or paste it below"}</span>
          </div>

          <textarea
            dir="ltr"
            rows={7}
            className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs"
            placeholder={CENTER_SHEET_TEMPLATE + "\nسنتر النخبة,cairo,مدينة نصر,١٢ شارع عباس العقاد,رياضيات، علوم,01000000000,https://example.com,2026-12-01"}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setPreview(null);
            }}
          />

          {headerNote}
          {parsed?.ok && <p className="text-sm text-muted-foreground">{ar ? `${parsed.rows.length} صف جاهز للمعاينة` : `${parsed.rows.length} row(s) ready to preview`}</p>}

          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1" checked={verify} onChange={(event) => { setVerify(event.target.checked); setPreview(null); }} />
            <span>
              {ar ? "علّم المستورد كموثّق" : "Mark imported rows as verified"}
              <span className="block text-xs text-muted-foreground">
                {ar ? "بدون هذا الخيار يدخل كل صف بشارة «قيد التوثيق» لحد ما تراجعه." : "Without this, every imported row carries the «قيد التوثيق» badge until you review it."}
              </span>
            </span>
          </label>

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={!parsed?.ok || dryRun.isPending || apply.isPending} onClick={() => dryRun.mutate()}>
              {dryRun.isPending ? (ar ? "جارٍ الفحص…" : "Checking…") : ar ? "معاينة بدون حفظ" : "Preview only"}
            </Button>
            <Button type="button" disabled={!preview || apply.isPending || dryRun.isPending || preview.counts.create + preview.counts.update === 0} onClick={() => apply.mutate()}>
              <Upload className="size-4" />
              {apply.isPending ? (ar ? "جارٍ الاستيراد…" : "Importing…") : ar ? "تنفيذ الاستيراد" : "Run the import"}
            </Button>
          </div>

          {preview && (
            <section className="space-y-3" aria-label={ar ? "نتيجة المعاينة" : "Preview result"}>
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-primary/10 px-2 py-1 font-semibold text-primary">{ar ? `جديد: ${preview.counts.create}` : `New: ${preview.counts.create}`}</span>
                <span className="rounded-full bg-secondary px-2 py-1 font-semibold">{ar ? `يكمل ناقصًا: ${preview.counts.update}` : `Fills gaps: ${preview.counts.update}`}</span>
                <span className="rounded-full bg-muted px-2 py-1">{ar ? `موجود: ${preview.counts.skip}` : `Already there: ${preview.counts.skip}`}</span>
                <span className="rounded-full bg-destructive/10 px-2 py-1 text-destructive">{ar ? `مرفوض: ${preview.counts.invalid}` : `Rejected: ${preview.counts.invalid}`}</span>
                {preview.counts.noAddress > 0 && <span className="rounded-full bg-amber-500/15 px-2 py-1 font-semibold text-amber-700">{ar ? `ناقص العنوان: ${preview.counts.noAddress}` : `Missing address: ${preview.counts.noAddress}`}</span>}
              </div>

              {preview.areas.length > 0 && (
                <details className="rounded-lg border border-border p-3 text-xs">
                  <summary className="cursor-pointer font-semibold">
                    {ar ? `المناطق كما ستُستورد (${preview.areas.length})` : `Areas as they will import (${preview.areas.length})`}
                  </summary>
                  <p className="mt-1 text-muted-foreground">
                    {ar ? "راجعها قبل التنفيذ: لو نفس المنطقة مكتوبة بأكتر من شكل هتظهر هنا أكتر من مرة." : "Check these before applying: one district written two ways shows up here twice."}
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {preview.areas.map((entry) => (
                      <li key={`${entry.governorate}-${entry.area}`} className="rounded-full bg-muted px-2 py-0.5">
                        {entry.area || (ar ? "بدون منطقة" : "no area")} · {entry.count}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="max-h-72 overflow-y-auto rounded-lg border border-border">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-muted/80 text-start">
                    <tr>
                      <th className="p-2 text-start">#</th>
                      <th className="p-2 text-start">{ar ? "السنتر" : "Center"}</th>
                      <th className="p-2 text-start">{ar ? "المحافظة" : "Governorate"}</th>
                      <th className="p-2 text-start">{ar ? "النتيجة" : "Result"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.rows.map((row) => (
                      <tr key={`${row.line}-${row.name}`} className="border-t border-border/60">
                        <td className="p-2 text-muted-foreground">{row.line}</td>
                        <td className="p-2">
                          <span className="break-words font-semibold">{row.name || "—"}</span>
                          {!row.address && <span className="ms-1 rounded bg-amber-500/15 px-1 text-[10px] text-amber-700">{ar ? "ناقص العنوان" : "No address"}</span>}
                        </td>
                        <td className="p-2 text-muted-foreground">{row.governorate}</td>
                        <td className={"p-2 font-semibold " + (row.action === "invalid" ? "text-destructive" : row.action === "create" ? "text-primary" : "")}>
                          {row.action === "invalid" ? reasonText(row.reason) : actionText(row.action)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.counts.total > preview.rows.length && <p className="text-xs text-muted-foreground">{ar ? `تظهر أول ${preview.rows.length} صفوف من ${preview.counts.total}.` : `Showing the first ${preview.rows.length} of ${preview.counts.total} rows.`}</p>}
              {!preview.dryRun && <p className="text-xs text-muted-foreground">{ar ? "تم التنفيذ." : "Applied."}</p>}
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
