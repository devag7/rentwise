import type { SupabaseClient } from '@supabase/supabase-js';
import { stopOnError } from '@/utils/supabase/public';
import type { Property } from '@/components/PropertyCard';
import { fetchAllRows } from '@/utils/market';

/**
 * Columns a listing card needs. Deliberately excludes `image_data`
 * (legacy base64 blobs that made list payloads huge) and contact fields.
 */
export const CARD_COLUMNS =
    'property_id, area_id, address, property_type, rent, size, image_url, bathrooms, deposit, parking, furnishing_status, latitude, longitude, source, source_url, scraped_at, created_at, areas ( name )';

type Row = Record<string, unknown> & { areas?: { name: string } | { name: string }[] | null };

export function toProperty(row: Row): Property {
    const areas = Array.isArray(row.areas) ? row.areas[0] : row.areas;
    return { ...(row as unknown as Property), area_name: areas?.name || 'Bangalore' };
}

/** Postgres "undefined column" — the phase 15 migration hasn't been applied yet. */
export function isMissingColumn(error: unknown): boolean {
    return !!error && typeof error === 'object' && (error as { code?: string }).code === '42703';
}

/**
 * Runs a listings query restricted to active listings, retrying without the
 * `is_active` filter on databases that predate phase 15.
 */
export async function queryActive<T>(
    build: (activeOnly: boolean) => PromiseLike<{ data: T | null; error: unknown }>
): Promise<{ data: T | null; error: unknown }> {
    const res = await build(true);
    if (isMissingColumn(res.error)) return build(false);
    stopOnError(res.error);
    return res;
}

export async function getAreas(supabase: SupabaseClient): Promise<{ area_id: number; name: string }[]> {
    const { data, error } = await supabase.from('areas').select('area_id, name').order('name');
    stopOnError(error);
    return (data || []) as { area_id: number; name: string }[];
}

/** The view or table isn't in this database (yet). */
export function isMissingRelation(error: unknown): boolean {
    const code = (error as { code?: string } | null)?.code;
    return code === 'PGRST205' || code === '42P01';
}

export interface ListedArea { area_id: number; name: string; flats: number }

/** Areas with something to let, with how much (no empty choices in filters). */
export async function getListedAreas(supabase: SupabaseClient): Promise<ListedArea[]> {
    const { data, error } = await supabase.from('listed_areas').select('area_id, name, flats').order('name');
    if (!error && data) return data as ListedArea[];

    // Before phase 22: count the rows, page by page (the API stops at 1,000).
    const [areas, rows] = await Promise.all([
        getAreas(supabase),
        fetchAllRows<{ area_id: number }>((from, to) =>
            supabase.from('properties').select('area_id').eq('is_active', true).order('property_id').range(from, to)),
    ]);
    const flats = new Map<number, number>();
    for (const r of rows) flats.set(r.area_id, (flats.get(r.area_id) ?? 0) + 1);
    return areas.filter((a) => flats.has(a.area_id)).map((a) => ({ ...a, flats: flats.get(a.area_id)! }));
}
