/** The search a /properties URL describes. Safe for the browser: no data access here. */
export const SIZES = ['1RK', '1BHK', '2BHK', '3BHK', '4BHK'] as const;
export const SORTS = [
    { value: 'best', label: 'Best match' },
    { value: 'recent', label: 'Newest first' },
    { value: 'price_asc', label: 'Lowest rent' },
    { value: 'price_desc', label: 'Highest rent' },
    { value: 'size_desc', label: 'Largest first' },
] as const;
export const SUITS_OPTIONS = [
    { value: 'family', label: 'Family' },
    { value: 'bachelors', label: 'Bachelors' },
    { value: 'men', label: 'Men' },
    { value: 'women', label: 'Women' },
] as const;
export const FURNISHING = ['Furnished', 'Semi-Furnished', 'Unfurnished'] as const;

type SortValue = (typeof SORTS)[number]['value'];

export interface FlatFilters {
    area: number | null;
    sizes: string[];
    min: number | null;
    max: number | null;
    verdict: '' | 'under' | 'at' | 'over';
    suits: string;
    pets: boolean;
    parking: boolean;
    photos: boolean;
    ready: boolean;
    furnishing: string;
    days: number | null;
    source: string;
    /** Leaves out flats let by a broker who charges the tenant. */
    nofee: boolean;
    sort: SortValue;
    page: number;
}

type Get = (key: string) => string | null | undefined;

const oneOf = <T extends string>(v: string | null | undefined, all: readonly T[]): T | '' =>
    (all as readonly string[]).includes(v ?? '') ? (v as T) : '';
const int = (v: string | null | undefined, max = 10_000_000): number | null => {
    const n = /^\d{1,8}$/.test(v ?? '') ? Number(v) : NaN;
    return n > 0 && n <= max ? n : null;
};

/** Reads and cleans the URL, so equal searches share one cache entry and junk is ignored. */
export function parseFilters(get: Get): FlatFilters {
    const wanted = (get('property_type') ?? '').split(',');
    return {
        area: int(get('area_id')),
        sizes: SIZES.filter((s) => wanted.includes(s)),
        min: int(get('min_rent')),
        max: int(get('max_rent')),
        verdict: oneOf(get('verdict'), ['under', 'at', 'over'] as const),
        suits: oneOf(get('suits'), SUITS_OPTIONS.map((o) => o.value)),
        pets: get('pets') === 'true',
        parking: get('parking') === 'true',
        photos: get('photos') === 'true',
        ready: get('ready') === 'true',
        furnishing: oneOf(get('furnishing_status'), FURNISHING),
        days: int(get('posted_within'), 365),
        nofee: get('nofee') === 'true',
        source: oneOf(get('source'), ['scraped', 'platform'] as const),
        sort: oneOf(get('sort_by'), SORTS.map((s) => s.value)) || 'best',
        page: int(get('page'), 100) ?? 1,
    };
}

/** "2BHK flats for rent in HSR Layout under ₹40,000" */
export function describeSearch(f: FlatFilters, areaName?: string): string {
    const sizes = f.sizes.length ? `${f.sizes.join(' and ')} flats` : 'Flats';
    const budget = f.max ? ` under ₹${f.max.toLocaleString('en-IN')}` : '';
    return `${sizes} for rent in ${areaName ?? 'Bangalore'}${budget}`;
}
