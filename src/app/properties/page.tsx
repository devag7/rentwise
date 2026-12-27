import Link from 'next/link';
import type { Metadata } from 'next';
import { ListBullets, MapTrifold } from '@phosphor-icons/react/dist/ssr';
import SearchBar from './SearchBar';
import SortSelect from './SortSelect';
import FlatsMap from './FlatsMap';
import PropertyCard from '@/components/PropertyCard';
import WatchArea from '@/components/WatchArea';
import { areaSlug } from '@/utils/market';
import { describeSearch, parseFilters } from '@/utils/flatFilters';
import { searchFlats } from '@/utils/flats';
import { getCachedListedAreas } from '@/utils/cachedReads';

type Params = { [key: string]: string | string[] | undefined };
const reader = (params: Params) => (k: string) => { const v = params[k]; return Array.isArray(v) ? v[0] : v; };

export const metadata: Metadata = {
    title: 'Flats and houses for rent in Bangalore, with the usual rent on each',
    description:
        'Browse Bangalore flats and houses for rent by area, budget and size. Each one shows its photos, deposit and maintenance, and how its rent compares with similar flats nearby. Free, no login.',
    alternates: { canonical: '/properties' },
};

/** Flats on the map at once. */
const MAP_PAGE = 10;

export default async function Properties({ searchParams }: { searchParams: Promise<Params> }) {
    const params = await searchParams;
    const get = reader(params);
    const filters = parseFilters(get);
    const onMap = get('view') === 'map';

    const [{ flats, total }, areas] = await Promise.all([
        searchFlats(onMap ? { ...filters, page: MAP_PAGE } : filters),
        getCachedListedAreas().catch(() => []),
    ]);
    const area = areas.find((a) => a.area_id === filters.area);
    const slug = area && areaSlug(area.name);

    const href = (changes: Record<string, string | null>) => {
        const next = new URLSearchParams(Object.entries(params).flatMap(([k]) => { const v = get(k); return v ? [[k, v]] : []; }));
        for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
        const qs = next.toString();
        return `/properties${qs ? `?${qs}` : ''}`;
    };

    return (
        <div className="pb-24 pt-14">
            <SearchBar areas={areas} total={total} />

            <div className="mx-auto max-w-7xl px-4 pt-5 sm:px-6 sm:pt-7">
                <header>
                    <h1 className="text-title-2">{describeSearch(filters, area?.name)}</h1>
                    <div className="mt-2 flex items-center justify-between gap-4">
                        <p className="text-callout text-label-2 num" aria-live="polite">
                            {total.toLocaleString('en-IN')} {total === 1 ? 'flat' : 'flats'}
                            {onMap && total > flats.length ? `, first ${flats.length} on the map` : ''}
                            {slug && <span className="max-sm:hidden">. <Link href={`/bangalore/rent/${slug}`} className="link">Usual rents in {area.name}</Link></span>}
                        </p>
                        <div className="flex shrink-0 items-center gap-2">
                        {!onMap && <SortSelect value={filters.sort} />}
                        <Link href={href({ view: onMap ? null : 'map', page: null })} scroll={false} prefetch={false} className="toggle min-h-11">
                            {onMap ? <ListBullets size={20} aria-hidden /> : <MapTrifold size={20} aria-hidden />}
                            {onMap ? 'List' : 'Map'}
                        </Link>
                        </div>
                    </div>
                </header>

                {flats.length === 0 ? (
                    <div className="mt-6 rounded-[var(--radius-panel)] bg-surface-2 px-6 py-16 text-center">
                        <h2 className="text-title-3">No flats match these filters</h2>
                        <p className="mx-auto mt-2 max-w-md text-label-2">
                            Try a higher rent or a nearby area, or leave your email below and we will write when a match is listed.
                        </p>
                        <Link href="/properties" className="btn btn-primary mt-6">Clear filters</Link>
                    </div>
                ) : onMap ? (
                    <div className="mt-5"><FlatsMap properties={flats} /></div>
                ) : (
                    <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {flats.map((p, i) => <PropertyCard key={p.property_id} property={p} priority={i < 2} />)}
                    </div>
                )}

                {!onMap && flats.length < total && filters.page < MAP_PAGE && (
                    <div className="mt-10 flex justify-center">
                        <Link href={href({ page: String(filters.page + 1) })} scroll={false} prefetch={false} className="btn btn-secondary">
                            Show more flats
                        </Link>
                    </div>
                )}

                <WatchArea
                    key={`${filters.area}|${filters.sizes}|${filters.max}`}
                    areas={areas}
                    initial={{ areaId: area ? String(area.area_id) : '', bhk: filters.sizes.length === 1 ? filters.sizes[0] : '', maxRent: filters.max ? String(filters.max) : '' }}
                />
            </div>
        </div>
    );
}
