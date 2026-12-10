import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireLiveAccount } from "@/lib/live-account-middleware";
import { GOVERNORATES, normalizeText } from "@/lib/teacher-directory";

/**
 * Server half of the centers directory.
 *
 * Reads stay on the client: row level security already lets anyone read an active center, and the
 * public list needs nothing more. Everything that writes goes through here, so the permission check
 * and the validation cannot be skipped from the browser. The database is the second line: 0058
 * forces source = 'teacher' on a teacher-added row and refuses a verified change from a non-admin.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type QueryError = { message: string } | null;
type Db = {
  from: (table: string) => any;
  rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: any; error: QueryError }>;
};

const GOVERNORATE_KEYS = GOVERNORATES.map((g) => g.key);
export const CENTER_SUBJECTS_MAX = 8;
export const CENTER_NAME_MAX = 100;
export const CENTER_AREA_MAX = 100;
export const CENTER_ADDRESS_MAX = 200;
export const IMPORT_MAX_ROWS = 2000;

/** Accepts the stored key ("cairo"), or the Arabic or English name typed in a spreadsheet. */
export function resolveGovernorate(raw: string): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  const key = value.toLowerCase().replace(/\s+/g, "_");
  if (GOVERNORATE_KEYS.includes(key)) return key;
  const folded = normalizeText(value);
  const hit = GOVERNORATES.find((g) => normalizeText(g.ar) === folded || normalizeText(g.en) === folded);
  return hit ? hit.key : null;
}

/** "رياضيات، علوم" typed in one cell becomes ["رياضيات", "علوم"], duplicates folded, capped. */
export function parseSubjects(raw: string | string[] | undefined): string[] {
  const parts = Array.isArray(raw) ? raw : (raw ?? "").split(/[,،;|/\n]/);
  const seen = new Map<string, string>();
  for (const part of parts) {
    const text = String(part ?? "").replace(/\s+/g, " ").trim();
    if (!text || text.length > 40) continue;
    const key = normalizeText(text);
    if (key && !seen.has(key)) seen.set(key, text);
  }
  return [...seen.values()].slice(0, CENTER_SUBJECTS_MAX);
}

/**
 * The area column arrives as whatever the source typed: «قسم حلوان», «حي المعادي», «حلوان، القاهرة».
 * The leading administrative word and a trailing governorate are dropped, because they are not part of
 * the district's name and they split one district into three filter entries. «مدينة نصر» is left alone:
 * there the word is part of the name.
 */
export function cleanArea(raw: string | undefined): string {
  const value = (raw ?? "").replace(/\s+/g, " ").trim();
  const first = value.split(/[,،]/)[0] ?? value;
  return first.replace(/^(قسم|حي|مركز|إدارة|ادارة)\s+/u, "").trim();
}

export function cleanPhone(raw: string | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  return /^[\d+\-\s()]{6,20}$/.test(value) ? value : null;
}

/** A provenance link is only kept when it is a real http(s) address; the caller decides what a bad one means. */
export function cleanUrl(raw: string | undefined): { value: string | null; ok: boolean } {
  const value = (raw ?? "").trim();
  if (!value) return { value: null, ok: true };
  try {
    const url = new URL(value);
    const ok = url.protocol === "http:" || url.protocol === "https:";
    return { value: ok ? value.slice(0, 500) : null, ok };
  } catch {
    return { value: null, ok: false };
  }
}

export function cleanSeenOn(raw: string | undefined): { value: string | null; ok: boolean } {
  const value = (raw ?? "").trim();
  if (!value) return { value: null, ok: true };
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { value, ok: true };
  const dotted = value.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (dotted) {
    const [, d, m, y] = dotted;
    return { value: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, ok: true };
  }
  return { value: null, ok: false };
}

const governorateField = z.string().trim().min(1).max(60);

const centerFields = {
  name: z.string().trim().min(2).max(CENTER_NAME_MAX),
  governorate: governorateField,
  area: z.string().trim().max(CENTER_AREA_MAX).optional(),
  address: z.string().trim().min(2).max(CENTER_ADDRESS_MAX),
  subjects: z.union([z.string().max(300), z.array(z.string().max(40))]).optional(),
  phone: z.string().trim().max(20).optional(),
  sourceUrl: z.string().trim().max(600).optional(),
  sourceSeenOn: z.string().trim().max(20).optional(),
};

type CenterFields = z.infer<z.ZodObject<typeof centerFields>>;

async function assertCenterAdmin(db: Db) {
  const { data, error } = await db.rpc("has_admin_permission", { _permission: "centers" });
  if (error || data !== true) throw new Error("forbidden");
}

type ExistingCenter = { id: string; name: string; governorate: string; area: string | null };

/** The same name typed twice in one area is one center; the folded comparison catches "الحياه" and "الحياة". */
async function assertNoDuplicate(db: Db, input: { name: string; governorate: string; area: string }, skipId?: string) {
  const { data, error } = await db.from("platform_centers").select("id, name, governorate, area").eq("governorate", input.governorate);
  if (error) throw new Error("unavailable");
  const key = `${normalizeText(input.name)}|${normalizeText(input.area)}`;
  const clash = ((data ?? []) as ExistingCenter[]).find((row) => row.id !== skipId && `${normalizeText(row.name)}|${normalizeText(row.area)}` === key);
  if (clash) throw new Error("duplicate_name");
}

function rowFrom(input: CenterFields, governorate: string) {
  const url = cleanUrl(input.sourceUrl);
  const seen = cleanSeenOn(input.sourceSeenOn);
  if (!url.ok) throw new Error("invalid_url");
  if (!seen.ok) throw new Error("invalid_date");
  return {
    name: input.name.replace(/\s+/g, " ").trim(),
    governorate,
    area: cleanArea(input.area),
    address: input.address.replace(/\s+/g, " ").trim(),
    subjects: parseSubjects(input.subjects),
    phone: cleanPhone(input.phone),
    source_url: url.value,
    source_seen_on: seen.value,
  };
}

/** Admin: create a center or edit one. A center the admin types himself counts as checked. */
export const adminSaveCenter = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ ...centerFields, id: z.string().uuid().optional() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as Db;
    await assertCenterAdmin(db);
    const governorate = resolveGovernorate(data.governorate);
    if (!governorate) throw new Error("invalid_governorate");
    const row = rowFrom(data, governorate);
    await assertNoDuplicate(db, row, data.id);

    if (data.id) {
      const { error } = await db.from("platform_centers").update({ ...row, updated_at: new Date().toISOString() }).eq("id", data.id);
      if (error) throw new Error(error.message.includes("duplicate") ? "duplicate_name" : "unavailable");
      return { id: data.id, created: false };
    }

    const { data: created, error } = await db
      .from("platform_centers")
      .insert({ ...row, active: true, added_by_teacher: false, source: "admin", verified: true, created_by: context.userId })
      .select("id")
      .single();
    if (error || !created) throw new Error(error?.message.includes("duplicate") ? "duplicate_name" : "unavailable");
    return { id: String((created as { id: string }).id), created: true };
  });

/** Admin: the only way the «قيد التوثيق» badge comes off. */
export const adminSetCenterVerified = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), verified: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as Db;
    await assertCenterAdmin(db);
    const { error } = await db.from("platform_centers").update({ verified: data.verified, updated_at: new Date().toISOString() }).eq("id", data.id);
    if (error) throw new Error("unavailable");
    return { id: data.id, verified: data.verified };
  });

/** Admin: hiding closes the list for everyone; links a teacher already made keep working. */
export const adminSetCenterActive = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid(), active: z.boolean() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as Db;
    await assertCenterAdmin(db);
    const { error } = await db.from("platform_centers").update({ active: data.active, updated_at: new Date().toISOString() }).eq("id", data.id);
    if (error) throw new Error("unavailable");
    return { id: data.id, active: data.active };
  });

/** Admin: remove for good, but only when no teacher is linked to it. Otherwise hide or merge. */
export const adminRemoveCenter = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as Db;
    await assertCenterAdmin(db);
    const { data: links, error: linkError } = await db.from("teacher_centers").select("id").eq("center_id", data.id);
    if (linkError) throw new Error("unavailable");
    if ((links ?? []).length > 0) throw new Error("has_links");
    const { error } = await db.from("platform_centers").delete().eq("id", data.id);
    if (error) throw new Error("unavailable");
    return { id: data.id, removed: true };
  });

const importRowShape = z.object({
  name: z.string().max(200).default(""),
  governorate: z.string().max(80).default(""),
  area: z.string().max(120).default(""),
  address: z.string().max(300).default(""),
  subjects: z.string().max(300).default(""),
  phone: z.string().max(40).default(""),
  source_url: z.string().max(600).default(""),
  source_seen_on: z.string().max(40).default(""),
});

export type ImportAction = "create" | "update" | "skip" | "invalid";
export type ImportPlanRow = { line: number; name: string; governorate: string; area: string; address: string; action: ImportAction; reason?: string };

/**
 * Admin: the bulk import. Always usable as a dry run first, which is how the preview screen works.
 * A row with no address is imported and reported as «ناقص العنوان», never dropped: the address is
 * the point of the directory, so he needs to see what is still missing.
 */
export const adminImportCenters = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) =>
    z
      .object({
        rows: z.array(importRowShape).min(1).max(IMPORT_MAX_ROWS),
        dryRun: z.boolean(),
        verify: z.boolean().default(false),
        batch: z.string().trim().max(80).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as Db;
    await assertCenterAdmin(db);

    const { data: existing, error } = await db
      .from("platform_centers")
      .select("id, name, governorate, area, address, subjects, source_url, source_seen_on, verified")
      .limit(5000);
    if (error) throw new Error("unavailable");

    type Row = { id: string; name: string; governorate: string; area: string | null; address: string | null; subjects: string[] | null; source_url: string | null; source_seen_on: string | null };
    const byKey = new Map<string, Row>();
    for (const row of (existing ?? []) as Row[]) {
      byKey.set(`${normalizeText(row.name)}|${row.governorate}|${normalizeText(row.area)}`, row);
    }

    const batch = (data.batch ?? `import-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}`).slice(0, 80);
    const plan: ImportPlanRow[] = [];
    const creates: Record<string, unknown>[] = [];
    const updates: { id: string; patch: Record<string, unknown> }[] = [];
    let noAddress = 0;

    data.rows.forEach((row, index) => {
      const line = index + 1;
      const name = row.name.replace(/\s+/g, " ").trim();
      const governorate = resolveGovernorate(row.governorate);
      const area = cleanArea(row.area);
      const address = row.address.replace(/\s+/g, " ").trim();
      const subjects = parseSubjects(row.subjects);
      const phone = cleanPhone(row.phone);
      const url = cleanUrl(row.source_url);
      const seen = cleanSeenOn(row.source_seen_on);
      const base = { line, name, governorate: governorate ?? row.governorate.trim(), area, address };

      if (!name || name.length < 2) return void plan.push({ ...base, action: "invalid", reason: "name" });
      if (!governorate) return void plan.push({ ...base, action: "invalid", reason: "governorate" });
      if (!url.ok) return void plan.push({ ...base, action: "invalid", reason: "source_url" });
      if (!seen.ok) return void plan.push({ ...base, action: "invalid", reason: "source_seen_on" });
      if (!address) noAddress += 1;

      const key = `${normalizeText(name)}|${governorate}|${normalizeText(area)}`;
      const match = byKey.get(key);

      if (match) {
        const patch: Record<string, unknown> = {};
        if (address && !(match.address ?? "").trim()) patch["address"] = address;
        if (url.value && !(match.source_url ?? "").trim()) patch["source_url"] = url.value;
        if (seen.value && !match.source_seen_on) patch["source_seen_on"] = seen.value;
        const missing = subjects.filter((s) => !(match.subjects ?? []).some((have) => normalizeText(have) === normalizeText(s)));
        if (missing.length) patch["subjects"] = [...(match.subjects ?? []), ...missing].slice(0, CENTER_SUBJECTS_MAX);
        if (phone) patch["phone"] = phone;
        if (Object.keys(patch).length === 0) return void plan.push({ ...base, action: "skip" });
        updates.push({ id: match.id, patch: { ...patch, updated_at: new Date().toISOString() } });
        return void plan.push({ ...base, action: "update" });
      }

      const insert = {
        name,
        governorate,
        area,
        address,
        subjects,
        phone,
        source_url: url.value,
        source_seen_on: seen.value,
        source: "import",
        import_batch: batch,
        verified: data.verify,
        active: true,
        added_by_teacher: false,
        created_by: context.userId,
      };
      creates.push(insert);
      byKey.set(key, { id: `new-${line}`, name, governorate, area, address, subjects, source_url: url.value, source_seen_on: seen.value });
      plan.push({ ...base, action: "create" });
    });

    // What the area column actually says, once folded: this is how a mixed «حلوان» / «قسم حلوان» /
    // «Helwan» column shows itself before 600 rows land in the directory.
    const areaCounts = new Map<string, { governorate: string; area: string; count: number }>();
    for (const row of data.rows) {
      const governorate = resolveGovernorate(row.governorate);
      if (!governorate) continue;
      const area = cleanArea(row.area);
      const key = `${governorate}|${normalizeText(area)}`;
      const seen = areaCounts.get(key);
      if (seen) seen.count += 1;
      else areaCounts.set(key, { governorate, area, count: 1 });
    }
    const areas = [...areaCounts.values()].sort((a, b) => b.count - a.count || a.area.localeCompare(b.area, "ar")).slice(0, 200);

    const counts = {
      create: plan.filter((r) => r.action === "create").length,
      update: plan.filter((r) => r.action === "update").length,
      skip: plan.filter((r) => r.action === "skip").length,
      invalid: plan.filter((r) => r.action === "invalid").length,
      noAddress,
      total: plan.length,
    };

    if (data.dryRun) return { dryRun: true as const, counts, batch, areas, rows: plan.slice(0, 300) };

    for (let i = 0; i < creates.length; i += 200) {
      const chunk = creates.slice(i, i + 200);
      const { error: insertError } = await db.from("platform_centers").insert(chunk);
      if (insertError) throw new Error(insertError.message.includes("duplicate") ? "duplicate_name" : "unavailable");
    }
    for (const change of updates) {
      const { error: updateError } = await db.from("platform_centers").update(change.patch).eq("id", change.id);
      if (updateError) throw new Error("unavailable");
    }

    return { dryRun: false as const, counts, batch, areas, rows: plan.slice(0, 300), applied: { created: creates.length, updated: updates.length } };
  });

/** Teacher: link an existing center from the directory to his card. */
export const teacherLinkCenter = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ centerId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as Db;
    const { data: center, error } = await db
      .from("platform_centers")
      .select("id, name, governorate, area, address, active")
      .eq("id", data.centerId)
      .maybeSingle();
    if (error) throw new Error("unavailable");
    if (!center) throw new Error("not_found");
    if ((center as { active: boolean }).active !== true) throw new Error("center_hidden");

    const { data: mine, error: mineError } = await db.from("teacher_centers").select("id, center_id").eq("teacher_id", context.userId);
    if (mineError) throw new Error("unavailable");
    const links = (mine ?? []) as { id: string; center_id: string | null }[];
    if (links.some((row) => row.center_id === data.centerId)) throw new Error("already_linked");
    if (links.length >= 10) throw new Error("center_limit");

    const row = center as { id: string; name: string; governorate: string; area: string | null; address: string | null };
    const { error: insertError } = await db.from("teacher_centers").insert({
      teacher_id: context.userId,
      center_id: row.id,
      name: row.name,
      address: row.address ?? "",
      governorate: row.governorate,
      area: row.area ?? "",
    });
    if (insertError) throw new Error(insertError.message.includes("duplicate") ? "already_linked" : "unavailable");
    return { centerId: row.id };
  });

/**
 * Teacher: a center that is not in the directory yet. It is created and linked at once, so it shows
 * on his card and in the public list immediately, unverified, and the admin sees it in «قيد التوثيق».
 * The daily cap and the duplicate check live in add_teacher_center, which predates this file.
 */
export const teacherAddCenter = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ ...centerFields, area: z.string().trim().min(2).max(CENTER_AREA_MAX) }).parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as Db;
    const governorate = resolveGovernorate(data.governorate);
    if (!governorate) throw new Error("invalid_governorate");
    const row = rowFrom(data, governorate);

    const { data: mine, error: mineError } = await db.from("teacher_centers").select("id, center_id").eq("teacher_id", context.userId);
    if (mineError) throw new Error("unavailable");
    if (((mine ?? []) as unknown[]).length >= 10) throw new Error("center_limit");

    const made = await db.rpc("add_teacher_center", {
      _name: row.name,
      _governorate: governorate,
      _area: row.area,
      _address: row.address,
    });
    if (made.error) {
      const message = made.error.message ?? "";
      if (/limit/i.test(message)) throw new Error("daily_limit");
      if (/hidden/i.test(message)) throw new Error("center_hidden");
      throw new Error("unavailable");
    }
    const centerId = String(made.data ?? "");
    if (!centerId) throw new Error("unavailable");

    const { error: insertError } = await db.from("teacher_centers").insert({
      teacher_id: context.userId,
      center_id: centerId,
      name: row.name,
      address: row.address,
      governorate,
      area: row.area,
    });
    if (insertError) throw new Error(insertError.message.includes("duplicate") ? "already_linked" : "unavailable");

    // Provenance on the center itself: who added it, and the phone or link the teacher typed if any.
    if (row.phone || row.source_url) {
      await db
        .from("platform_centers")
        .update({ phone: row.phone, source_url: row.source_url, source_seen_on: row.source_seen_on, updated_at: new Date().toISOString() })
        .eq("id", centerId);
    }
    return { centerId };
  });

/** Teacher: remove his own link. The center itself stays in the directory. */
export const teacherUnlinkCenter = createServerFn({ method: "POST" })
  .middleware([requireLiveAccount])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const db = context.supabase as unknown as Db;
    const { error } = await db.from("teacher_centers").delete().eq("id", data.id).eq("teacher_id", context.userId);
    if (error) throw new Error("unavailable");
    return { id: data.id, removed: true };
  });
