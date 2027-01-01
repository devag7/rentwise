import Link from 'next/link';
import type { Metadata } from 'next';
import { ListBullets, MapTrifold } from '@phosphor-icons/react/dist/ssr';
import SearchBar from './SearchBar';
import SortSelect from './SortSelect';
import FlatsMap from './FlatsMap';
import PropertyCard from '@/components/PropertyCard';
import WatchArea from '@/components/WatchArea';
import { areaSlug, BHK_TYPES, formatINR, marketKey, type MarketStatsMap } from '@/utils/market';
import { describeSearch, parseFilters } from '@/utils/flatFilters';
import { searchFlats } from '@/utils/flats';
import { kmBetween } from '@/utils/areaMiddle';
import { getCachedMarketStats, getSearchAreas } from '@/utils/cachedReads';

type Params = { [key: string]: string | string[] | undefined };
const reader = (params: Params) => (k: string) => { const v = params[k]; return Array.isArray(v) ? v[0] : v; };

export const metadata: Metadata = {
    title: 'Flats and houses for rent in Bangalore, with the usual rent on each',
    description:
        'Browse Bangalore flats and houses for rent by area, budget and size. Each one shows how its rent compares with similar flats nearby, and links to its own listing. Free, no login.',
    alternates: { canonical: '/properties' },
};

/** Flats on the map at once. */
const MAP_PAGE = 10;

export default async function Properties({ searchParams }: { searchParams: Promise<Params> }) {
    const params = await searchParams;
    const get = reader(params);
    const filters = parseFilters(get);
    const onMap = get('view') === 'map';

    const [{ flats, total }, areas, stats] = await Promise.all([
        searchFlats(onMap ? { ...filters, page: MAP_PAGE } : filters),
        getSearchAreas().catch(() => []),
        getCachedMarketStats().catch((): MarketStatsMap => ({})),
    ]);
    const area = areas.find((a) => a.area_id === filters.area);
    const slug = area && areaSlug(area.name);
    // Nothing to show: say what this would usually rent for, and where there are flats.
    const usual = area ? BHK_TYPES.filter((t) => !filters.sizes.length || filters.sizes.includes(t)).flatMap((t) => { const m = stats[marketKey(area.area_id, t)]; return m ? [`${t} ${formatINR(m.median)}`] : []; }) : [];
    const others = flats.length ? [] : areas.filter((a) => a.flats > 0 && a.area_id !== filters.area).sort((a, b) => b.flats - a.flats);
    const near = area ? others.flatMap((a) => { const km = kmBetween(area.name, a.name); return km != null && km < 8 ? [{ ...a, km }] : []; }).sort((a, b) => a.km - b.km) : [];
    const instead = (near.length >= 2 ? near : others).slice(0, 8);
    const narrowed = Object.keys(params).some((k) => !['view', 'sort_by', 'page', 'area_id'].includes(k));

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
                        <h2 className="text-title-3">{narrowed ? 'No flats match these filters' : `Nothing to let in ${area?.name ?? 'Bangalore'} right now`}</h2>
                        {usual.length > 0 && <p className="mx-auto mt-2 max-w-md num">Usually there: {usual.join(', ')} a month.</p>}
                        <p className="mx-auto mt-2 max-w-md text-label-2">
                            {narrowed ? 'Try a higher rent or a nearby area, or leave your email below' : 'Leave your email below'} and we will write when a match is listed.
                        </p>
                        <div className="mt-6 flex flex-wrap justify-center gap-3">
                            {narrowed && <Link href={area ? `/properties?area_id=${area.area_id}` : '/properties'} className="btn btn-primary">Clear filters</Link>}
                            <a href="#alerts" className={`btn ${narrowed ? 'btn-secondary' : 'btn-primary'}`}>Email me</a>
                            <Link href="/leaving-your-flat" className="btn btn-secondary">Leaving a flat? Post it</Link>
                        </div>
                        {instead.length > 0 && (
                            <div className="mx-auto mt-8 max-w-2xl">
                                <p className="text-callout font-semibold">{near.length >= 2 ? `Flats to let now near ${area!.name}` : 'Flats to let now in'}</p>
                                <ul className="mt-3 flex flex-wrap justify-center gap-2">
                                    {instead.map((a) => <li key={a.area_id}><Link href={`/properties?area_id=${a.area_id}`} prefetch={false} className="toggle num">{a.name} ({a.flats})</Link></li>)}
                                </ul>
                            </div>
                        )}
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
