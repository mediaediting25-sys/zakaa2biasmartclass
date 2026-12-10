import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { centerKeyOf, governorateLabel, normalizeText } from "@/lib/teacher-directory";

/**
 * The centers directory: one row per real-world center in platform_centers, shared by the public
 * directory, the teacher picker and the admin screen. A teacher's link to a center lives in
 * teacher_centers and only points at it; the name and address shown always come from here.
 */
export type CatalogCenter = {
  id: string;
  name: string;
  governorate: string;
  area: string;
  address: string;
  active: boolean;
  added_by_teacher?: boolean;
  created_at?: string;
  subjects?: string[] | null;
  phone?: string | null;
  verified?: boolean | null;
  source?: string | null;
  source_url?: string | null;
  source_seen_on?: string | null;
  import_batch?: string | null;
};

// platform_centers is read through an untyped handle so the app builds before the generated types include the new columns.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const untyped = supabase as unknown as { from: (table: string) => any; rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: { message: string } | null }> };

export const CENTER_COLUMNS = "id, name, governorate, area, address, active, added_by_teacher, created_at, subjects, phone, verified, source, source_url, source_seen_on, import_batch";

export const publicCentersOptions = queryOptions({
  queryKey: ["public-centers"],
  queryFn: async (): Promise<CatalogCenter[]> => {
    const { data, error } = await untyped.from("platform_centers").select(CENTER_COLUMNS).eq("active", true).order("name");
    if (error) throw error;
    return (data ?? []) as CatalogCenter[];
  },
});

export function centerAreas(centers: CatalogCenter[], governorate: string): string[] {
  return [...new Set(centers.filter((c) => c.governorate === governorate).map((c) => c.area).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
}

/** True while nobody has checked the name and address. The center still shows; it just carries the badge. */
export function centerNeedsCheck(center: Pick<CatalogCenter, "verified">) {
  return center.verified !== true;
}

/** «مدينة نصر · القاهرة» — the place line under the name. The street address is its own line. */
export function centerPlaceLine(center: { area?: string | null; governorate: string }, locale: string) {
  return [center.area, governorateLabel(center.governorate, locale)].filter(Boolean).join(" · ");
}

/**
 * A tappable address instead of a dead string: a maps search built from what the row already says.
 * No coordinates are invented and nothing is claimed about the location beyond the address typed in.
 */
export function centerMapLink(center: { name: string; address?: string | null; area?: string | null; governorate: string }, locale: string) {
  const query = [center.name, center.address, center.area, governorateLabel(center.governorate, locale), locale === "ar" ? "مصر" : "Egypt"]
    .filter((part) => (part ?? "").trim().length > 0)
    .join(" ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * The subject filter compares what a student picked (its Arabic and English names) with the subjects
 * typed on the center, folded so «رياضيات» and «رياضه» are not two different answers.
 */
export function centerMatchesSubjects(center: Pick<CatalogCenter, "subjects">, labels: string[]) {
  const wanted = labels.map((label) => normalizeText(label)).filter(Boolean);
  if (wanted.length === 0) return true;
  const have = (center.subjects ?? []).map((subject) => normalizeText(subject));
  return wanted.some((label) => have.includes(label));
}

export function centerMatchesQuery(center: { name: string; area?: string | null; address?: string | null; subjects?: string[] | null }, query: string) {
  const term = normalizeText(query);
  if (!term) return true;
  const haystack = [center.name, center.area, center.address, ...(center.subjects ?? [])].map((part) => normalizeText(part ?? "")).join(" ");
  return haystack.includes(term);
}

/** One link row per teacher per center, as stored in teacher_centers. */
export type CenterLink = { center_id?: string | null; name: string; governorate: string; area?: string | null };

/**
 * How many teachers each center has. A link made before the directory carried ids is matched on the
 * folded name + governorate + area instead, so an older link still counts toward the right center.
 */
export function teachersPerCenter(centers: CatalogCenter[], links: (CenterLink & { teacher_id: string })[]): Map<string, string[]> {
  const byKey = new Map(centers.map((center) => [centerKeyOf(center), center.id]));
  const counts = new Map<string, string[]>();
  for (const link of links) {
    const id = link.center_id || byKey.get(centerKeyOf({ name: link.name, governorate: link.governorate, area: link.area ?? "" }));
    if (!id) continue;
    const list = counts.get(id) ?? [];
    if (!list.includes(link.teacher_id)) list.push(link.teacher_id);
    counts.set(id, list);
  }
  return counts;
}

/** The centers a teacher is linked to, resolved against the directory. */
export function centersOfTeacher(centers: CatalogCenter[], links: (CenterLink & { teacher_id: string })[], teacherId: string): CatalogCenter[] {
  const byKey = new Map(centers.map((center) => [centerKeyOf(center), center]));
  const byId = new Map(centers.map((center) => [center.id, center]));
  const out: CatalogCenter[] = [];
  for (const link of links) {
    if (link.teacher_id !== teacherId) continue;
    const center = (link.center_id ? byId.get(link.center_id) : undefined) ?? byKey.get(centerKeyOf({ name: link.name, governorate: link.governorate, area: link.area ?? "" }));
    if (center && !out.some((existing) => existing.id === center.id)) out.push(center);
  }
  return out;
}
