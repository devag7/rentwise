import { cache } from 'react';
import { createPublicClient, isMissingRelation, stopOnError } from '@/utils/supabase/public';
import { getMarketStats, marketKey, areaSlug, BHK_TYPES, MIN_COMPS, formatINR, type MarketStat } from '@/utils/market';
import { queryActive, getAreas } from '@/utils/listings';
import { parseFilters } from '@/utils/flatFilters';
import { searchFlats, type SearchResult } from '@/utils/flats';

export const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://rentwise.devshipit.com';

export type Bhk = (typeof BHK_TYPES)[number];

export const HISTORY_DAYS = 180;

/** "2bhk" → "2BHK"; anything else → null. */
export function bhkFromSlug(slug: string): Bhk | null {
    const upper = slug.toUpperCase();
    return (BHK_TYPES as readonly string[]).includes(upper) ? (upper as Bhk) : null;
}

export function bhkSlug(bhk: string): string {
    return bhk.toLowerCase();
}

export function areaPath(name: string): string {
    return `/bangalore/rent/${areaSlug(name)}`;
}

/** Today's date in IST as YYYY-MM-DD (data is read live at render time). */
export function todayIST(): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

/** "2026-10-26" → "26 Oct 2026". */
export function formatDate(iso: string): string {
    const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function daysAgoISO(days: number): string {
    return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
}

/** Areas, deduped per request between generateMetadata and the page. */
export const getAllAreas = cache(async () => getAreas(createPublicClient()));

export const findAreaBySlug = cache(async (slug: string) => {
    const areas = await getAllAreas();
    return areas.find(a => areaSlug(a.name) === slug) ?? null;
});

/** Market stats for one area, keyed by property_type. */
export const getAreaStats = cache(async (areaId: number): Promise<Partial<Record<string, MarketStat>>> => {
    const all = await getMarketStats(createPublicClient(), { areaId });
    const out: Partial<Record<string, MarketStat>> = {};
    for (const [key, stat] of Object.entries(all)) {
        const type = key.slice(key.indexOf('|') + 1);
        if (key === marketKey(areaId, type) && stat.count >= MIN_COMPS) out[type] = stat;
    }
    return out;
});

export interface PaidStat {
    median: number;
    deposit_months: number | null;
    count: number;
}

/** Crowdsourced "actually paid" aggregates (5 or more, enforced by the view). Empty if the view is missing. */
export const getPaidStats = cache(async (areaId: number): Promise<Partial<Record<string, PaidStat>>> => {
    const { data, error } = await createPublicClient()
        .from('paid_rent_stats')
        .select('property_type, median, deposit_months, count')
        .eq('area_id', areaId);
    if (error || !data) return {};
    const out: Partial<Record<string, PaidStat>> = {};
    for (const r of data as Array<{ property_type: string; median: number; deposit_months: number | string | null; count: number }>) {
        out[r.property_type] = {
            median: r.median,
            deposit_months: r.deposit_months == null ? null : Number(r.deposit_months),
            count: r.count,
        };
    }
    return out;
});

export interface HistoryPoint {
    date: string;
    value: number;
}

/** Daily median snapshots for the last HISTORY_DAYS days, keyed by property_type. */
export const getAreaHistory = cache(async (areaId: number, propertyType?: string): Promise<Partial<Record<string, HistoryPoint[]>>> => {
    let q = createPublicClient()
        .from('area_rent_history')
        .select('snapshot_date, property_type, median')
        .eq('area_id', areaId)
        .gte('snapshot_date', daysAgoISO(HISTORY_DAYS));
    if (propertyType) q = q.eq('property_type', propertyType);
    const { data, error } = await q.order('snapshot_date', { ascending: true }).limit(1000);
    if (error || !data) return {};
    const out: Partial<Record<string, HistoryPoint[]>> = {};
    for (const r of data as Array<{ snapshot_date: string; property_type: string; median: number }>) {
        (out[r.property_type] ??= []).push({ date: r.snapshot_date, value: r.median });
    }
    return out;
});

/** Flats to let in an area, best listings first, and how many there are in all. */
export function getAreaFlats(areaId: number, propertyType?: string): Promise<SearchResult> {
    return searchFlats({ ...parseFilters(() => null), area: areaId, sizes: propertyType ? [propertyType] : [] });
}

export function listingsHref(areaId: number, propertyType?: string): string {
    const qs = new URLSearchParams({ area_id: String(areaId) });
    if (propertyType) qs.set('property_type', propertyType);
    return `/properties?${qs.toString()}`;
}

export { formatINR };

export interface CityStat {
    median: number;
    p25: number;
    p75: number;
    count: number;
}

/** percentile_cont, matching the `market_stats` view: linear interpolation over sorted values. */
function percentileCont(sorted: number[], p: number): number {
    const pos = (sorted.length - 1) * p;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    return Math.round(sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo));
}

/**
 * City-wide median asking rent per BHK, from the same flats the `market_stats`
 * view uses. The database works both out together (phase 26). A type with fewer
 * than MIN_COMPS listings is left out rather than estimated.
 */
async function readCityStats(): Promise<Partial<Record<Bhk, CityStat>>> {
    const { data, error } = await createPublicClient().from('city_rents').select('property_type, median, p25, p75, count');
    if (isMissingRelation(error)) return countCityStats();
    stopOnError(error);
    const byType = new Map(((data ?? []) as Array<CityStat & { property_type: string }>).map(({ property_type, ...stat }) => [property_type, stat]));
    return Object.fromEntries(BHK_TYPES.flatMap((t) => { const s = byType.get(t); return s ? [[t, s]] : []; }));
}

/** Before phase 26: from the flats to let now, page by page. */
async function countCityStats(): Promise<Partial<Record<Bhk, CityStat>>> {
    const supabase = createPublicClient();
    const rents = new Map<string, number[]>();
    const PAGE = 1000;
    for (let from = 0; from < 20000; from += PAGE) {
        const { data, error } = await queryActive((activeOnly) => {
            let q = supabase
                .from('properties')
                .select('property_type, rent')
                .gt('rent', 0)
                .not('area_id', 'is', null)
                .in('property_type', [...BHK_TYPES]);
            if (activeOnly) q = q.eq('is_active', true);
            return q.order('property_id').range(from, from + PAGE - 1);
        });
        if (error || !data) break;
        const rows = data as Array<{ property_type: string; rent: number }>;
        for (const r of rows) {
            const list = rents.get(r.property_type);
            if (list) list.push(r.rent);
            else rents.set(r.property_type, [r.rent]);
        }
        if (rows.length < PAGE) break;
    }
    const out: Partial<Record<Bhk, CityStat>> = {};
    for (const bhk of BHK_TYPES) {
        const list = rents.get(bhk);
        if (!list || list.length < MIN_COMPS) continue;
        list.sort((a, b) => a - b);
        out[bhk] = {
            median: percentileCont(list, 0.5),
            p25: percentileCont(list, 0.25),
            p75: percentileCont(list, 0.75),
            count: list.length,
        };
    }
    return out;
}

export const getCityStats = cache(readCityStats);

/** "December 2026" for the current IST month. */
export function monthYearIST(): string {
    return new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date());
}
