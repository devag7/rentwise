import type { Property } from '@/components/PropertyCard';
import { createPublicClient, hasSupabaseEnv, isMissingRelation, stopOnError } from '@/utils/supabase/public';
import { CARD_COLUMNS, isMissingColumn, queryActive, toProperty } from '@/utils/listings';
import { getVerdict, marketKey } from '@/utils/market';
import { getCachedMarketStats } from '@/utils/cachedReads';
import { getHiddenPropertyIds } from '@/utils/reports';
import { listingPhotos, seenAgo } from '@/utils/display';
import type { FlatFilters } from '@/utils/flatFilters';

/**
 * Search over live flats. Filtering, ordering and paging happen in Postgres
 * (the `live_flats` view, phase 22) and each distinct search is kept for 30
 * minutes, so a popular search costs the database one small read.
 */
export const PAGE_SIZE = 24;
const MAX_PAGES = 10;
/** A card shows a few photos; the flat's page has them all. */
const CARD_PHOTOS = 6;

const FLAT_COLUMNS =
    'property_id, area_id, area_name, address, society, property_type, rent, size, bathrooms, deposit, maintenance, ' +
    'maintenance_included, furnishing_status, floor, total_floors, tenants, available_from, latitude, longitude, ' +
    'source, source_url, image_url, last_seen_at, median, comps, listed_by, units';
/** Before phase 26 the view has neither of the last two. */
const OLD_COLUMNS = FLAT_COLUMNS.replace(', listed_by, units', '');

/** Lettings that suit each kind of household. Owners name them this way. */
const SUITS: Record<string, string[]> = {
    family: ['Family'],
    bachelors: ['Bachelors', 'Bachelors (men)', 'Bachelors (women)'],
    men: ['Bachelors', 'Bachelors (men)'],
    women: ['Bachelors', 'Bachelors (women)'],
};

/** To the hour, so the same search asks the same question and its kept answer is found. */
const daysAgo = (days: number) => `${new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 13)}:00:00Z`;

export interface SearchResult { flats: Property[]; total: number }

function trimPhotos(p: Property): Property {
    const all = listingPhotos(p.image_url);
    return { ...p, image_url: all.slice(0, CARD_PHOTOS).join(','), photo_count: all.length, seen: seenAgo(p.last_seen_at, Date.now()) };
}

async function search(f: FlatFilters, limit: number, columns = FLAT_COLUMNS): Promise<SearchResult> {
    let q = createPublicClient().from('live_flats').select(columns, { count: 'exact' });
    if (f.area) q = q.eq('area_id', f.area);
    if (f.sizes.length) q = q.in('property_type', f.sizes);
    if (f.min) q = q.gte('rent', f.min);
    if (f.max) q = q.lte('rent', f.max);
    if (f.furnishing) q = q.eq('furnishing_status', f.furnishing);
    if (f.parking) q = q.eq('parking', true);
    if (f.pets) q = q.eq('pets_allowed', true);
    if (f.photos) q = q.gte('photos', 3);
    if (f.source) q = q.eq('source', f.source);
    if (f.nofee) q = q.or('source_url.is.null,and(source_url.not.ilike.*homeraaga*,source_url.not.ilike.*addressadvisors*)');
    if (f.suits) q = q.overlaps('tenants', SUITS[f.suits]);
    if (f.ready) q = q.lte('available_from', new Date().toISOString().slice(0, 10));
    if (f.days) q = q.gte('listed_at', daysAgo(f.days));
    // Same bands as the verdict on the card; past 75% off, the listing is probably mislabelled.
    if (f.verdict === 'under') q = q.lt('vs_median', -5).gt('vs_median', -75);
    if (f.verdict === 'at') q = q.gte('vs_median', -5).lte('vs_median', 5);
    if (f.verdict === 'over') q = q.gt('vs_median', 5);

    if (f.sort === 'price_asc') q = q.order('rent');
    else if (f.sort === 'price_desc') q = q.order('rent', { ascending: false });
    else if (f.sort === 'size_desc') q = q.order('size', { ascending: false, nullsFirst: false });
    else if (f.sort !== 'recent') q = q.order('rank');
    q = q.order('listed_at', { ascending: false }).order('property_id');

    const { data, count, error } = await q.limit(limit);
    if (isMissingColumn(error) && columns !== OLD_COLUMNS) return search(f, limit, OLD_COLUMNS);
    if (isMissingRelation(error)) return searchRows(f, limit);
    stopOnError(error);
    const flats = ((data ?? []) as unknown as Property[]).map(trimPhotos);
    return { flats, total: count ?? flats.length };
}

/** The same search on databases without phase 22: the newest 400 rows, judged here. */
async function searchRows(f: FlatFilters, limit: number): Promise<SearchResult> {
    const supabase = createPublicClient();
    // Details the old table doesn't have can't be promised, so nothing matches them.
    if (f.suits || f.pets || f.ready) return { flats: [], total: 0 };
    const [{ data }, stats, hidden] = await Promise.all([
        queryActive((activeOnly) => {
            let q = supabase.from('properties').select(CARD_COLUMNS);
            if (activeOnly) q = q.eq('is_active', true);
            if (f.area) q = q.eq('area_id', f.area);
            if (f.sizes.length) q = q.in('property_type', f.sizes);
            if (f.min) q = q.gte('rent', f.min);
            if (f.max) q = q.lte('rent', f.max);
            if (f.furnishing) q = q.eq('furnishing_status', f.furnishing);
            if (f.parking) q = q.eq('parking', true);
            if (f.source) q = q.eq('source', f.source);
            if (f.days) q = q.gte('created_at', daysAgo(f.days));
            if (f.sort === 'price_asc') q = q.order('rent');
            else if (f.sort === 'price_desc') q = q.order('rent', { ascending: false });
            else if (f.sort === 'size_desc') q = q.order('size', { ascending: false, nullsFirst: false });
            else q = q.order('created_at', { ascending: false });
            return q.limit(400);
        }),
        getCachedMarketStats(),
        getHiddenPropertyIds(supabase),
    ]);
    const want = f.verdict && ({ under: 'UNDER MARKET', at: 'AT MARKET', over: 'OVER MARKET' } as const)[f.verdict];
    let rows = ((data ?? []) as Record<string, unknown>[]).map(toProperty)
        .filter((p) => !hidden.has(p.property_id))
        .map((p) => {
            const m = stats[marketKey(p.area_id, p.property_type)];
            const v = getVerdict(p.rent, m);
            const photos = listingPhotos(p.image_url).length;
            return { p: { ...p, median: m?.median, comps: m?.count }, v, photos, rank: (photos ? 0 : 2) + (v && v.percent >= 75 ? 1 : 0) };
        })
        .filter((r) => (!want || (r.v?.label === want && r.v.percent < 75)) && (!f.photos || r.photos >= 3));
    if (f.sort === 'best') rows = rows.map((r, i) => ({ r, i })).sort((a, b) => a.r.rank - b.r.rank || a.i - b.i).map((x) => x.r);
    return { flats: rows.slice(0, limit).map((r) => trimPhotos(r.p)), total: rows.length };
}

async function byIds(ids: number[]): Promise<Property[]> {
    const supabase = createPublicClient();
    const read = (columns: string) => supabase.from('live_flats').select(columns).in('property_id', ids);
    let res = await read(FLAT_COLUMNS);
    if (isMissingColumn(res.error)) res = await read(OLD_COLUMNS);
    if (!res.error) return ((res.data ?? []) as unknown as Property[]).map(trimPhotos);
    if (!isMissingRelation(res.error)) stopOnError(res.error);
    const { data } = await queryActive((activeOnly) => {
        const q = supabase.from('properties').select(CARD_COLUMNS).in('property_id', ids);
        return activeOnly ? q.eq('is_active', true) : q;
    });
    return ((data ?? []) as Record<string, unknown>[]).map(toProperty).map(trimPhotos);
}

/** These flats, in this order, leaving out any no longer to let. */
export async function flatsByIds(ids: number[]): Promise<Property[]> {
    if (!hasSupabaseEnv()) return [];
    const found = new Map((await byIds([...ids].sort((a, b) => a - b))).map((f) => [f.property_id, f]));
    return ids.flatMap((id) => found.get(id) ?? []);
}

/**
 * Everything up to and including `page`, so "Show more" keeps what's on screen.
 * A failed read throws, so a page that was good stays up.
 */
export async function searchFlats(f: FlatFilters): Promise<SearchResult> {
    if (!hasSupabaseEnv()) return { flats: [], total: 0 }; // CI builds have no database
    const { page, ...rest } = f;
    return search({ ...rest, page: 1 }, Math.min(page, MAX_PAGES) * PAGE_SIZE);
}
