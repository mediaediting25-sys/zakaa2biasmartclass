import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type CatalogCenter = { id: string; name: string; governorate: string; area: string; address: string; active: boolean; added_by_teacher?: boolean; created_at?: string };

// platform_centers is read through an untyped handle so the app builds before the generated types include the new table.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const untyped = supabase as unknown as { from: (table: string) => any; rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: any; error: { message: string } | null }> };

export const publicCentersOptions = queryOptions({
  queryKey: ["public-centers"],
  queryFn: async (): Promise<CatalogCenter[]> => {
    const { data, error } = await untyped.from("platform_centers").select("id, name, governorate, area, address, active").eq("active", true).order("name");
    if (error) throw error;
    return data ?? [];
  },
});

export function centerAreas(centers: CatalogCenter[], governorate: string): string[] {
  return [...new Set(centers.filter(c => c.governorate === governorate).map(c => c.area).filter(Boolean))].sort((a, b) => a.localeCompare(b, "ar"));
}
