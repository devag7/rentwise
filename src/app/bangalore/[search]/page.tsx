import { cache } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Container from '@/components/ui/Container';
import { CITY_SEARCHES, MIN_FLATS, type CitySearch } from '@/utils/citySearches';
import { parseFilters } from '@/utils/flatFilters';
import { searchFlats } from '@/utils/flats';
import { getCachedMarketStats, getSearchAreas } from '@/utils/cachedReads';
import { areaSlug, BHK_TYPES, formatINR, marketKey, newestAsOf, WINDOW } from '@/utils/market';
import { BASE_URL, bhkSlug, formatDate, getCityStats, todayIST, type Bhk } from '../rent/_lib';
import { Breadcrumbs, CheckCta, FaqSection, FlatGrid, JsonLd, breadcrumbJsonLd, faqJsonLd, type Faq } from '../rent/_ui';

export const revalidate = 3600;

// Made on the first visit and then kept, so a build never needs the database.
export function generateStaticParams(): Array<{ search: string }> {
    return [];
}

type Params = Promise<{ search: string }>;

const find = async (params: Params) => {
    const { search } = await params;
    return CITY_SEARCHES.find((s) => s.slug === search);
};

/** Once for the title and the page together. */
const flatsFor = cache((s: CitySearch) => searchFlats({
    ...parseFilters(() => null), sizes: s.size ? [s.size] : [], max: s.max ?? null, furnishing: s.furnishing ?? '',
}));

function moreHref(s: CitySearch): string {
    const q = new URLSearchParams();
    if (s.size) q.set('property_type', s.size);
    if (s.max) q.set('max_rent', String(s.max));
    if (s.furnishing) q.set('furnishing_status', s.furnishing);
    return `/properties?${q}`;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const s = await find(params);
    if (!s) return { title: 'Not found' };
    const [{ total }, city] = await Promise.all([flatsFor(s), getCityStats()]);
    const usual = s.size && city[s.size as Bhk];
    const n = total.toLocaleString('en-IN');
    return {
        title: usual ? `${s.title}: ${total < MIN_FLATS ? '' : `${n} flats, `}usually ${formatINR(usual.median)}` : `${s.title}: ${n} to let now`,
        description: usual
            ? `${total < MIN_FLATS ? `${s.size} flats in Bangalore by area` : `${n} ${s.size} flats to let in Bangalore now, with photos, deposit and maintenance`}. Half ask ${formatINR(usual.p25)} to ${formatINR(usual.p75)} a month. See the usual rent in each area. No login.`
            : `${n} flats to let now, with photos, deposit and maintenance, each compared with the usual rent in its area. Updated through the day. No login.`,
        alternates: { canonical: `/bangalore/${s.slug}` },
        ...(total < MIN_FLATS && !usual ? { robots: { index: false, follow: true } } : {}),
    };
}

export default async function CitySearchPage({ params }: { params: Params }) {
    const s = await find(params);
    if (!s) notFound();

    const [{ flats, total }, city, stats, areas] = await Promise.all([
        flatsFor(s), getCityStats(), getCachedMarketStats(), getSearchAreas(),
    ]);
    const asOf = formatDate(newestAsOf(Object.values(stats)) ?? todayIST());
    const usual = s.size ? city[s.size as Bhk] : undefined;

    // Areas for this search, cheapest first: one size, or every size whose usual rent fits the budget.
    const types: readonly string[] = s.size ? [s.size] : BHK_TYPES;
    const markets = areas
        .flatMap((a) => types.map((type) => ({ name: a.name, slug: areaSlug(a.name), type, stat: stats[marketKey(a.area_id, type)] })))
        .filter((m) => m.stat && (!s.max || m.stat.median <= s.max))
        .sort((a, b) => a.stat.median - b.stat.median);
    // Without a size or a budget there is nothing to rank areas by.
    const ranked = s.size || s.max ? markets : [];
    const where = (m: (typeof markets)[number]) => `${s.size ? '' : `${m.type} in `}${m.name} (${formatINR(m.stat.median)})`;

    const crumbs = [
        { name: 'Home', path: '/' },
        { name: 'Flats', path: '/properties' },
        { name: s.label, path: `/bangalore/${s.slug}` },
    ];

    const faqs: Faq[] = [];
    if (usual) {
        faqs.push({
            q: `What is the usual rent for a ${s.size} in Bangalore?`,
            a: `The median asking rent for a ${s.size} in Bangalore is ${formatINR(usual.median)} a month, and half ask between ${formatINR(usual.p25)} and ${formatINR(usual.p75)}, from ${usual.count.toLocaleString('en-IN')} flats ${WINDOW}, to ${asOf}.`,
        });
    }
    if (ranked.length >= 3) {
        faqs.push({
            q: s.size
                ? `Where in Bangalore is a ${s.size} cheapest?`
                : `Which Bangalore areas have a usual rent below ${formatINR(s.max!)}?`,
            a: `${s.size ? 'The lowest usual rents are' : 'The usual rent fits for a'} ${s.size ? 'in ' : ''}${ranked.slice(0, 5).map(where).join(', ')}, as of ${asOf}. Only sizes with at least three flats in an area to compare are counted.`,
        });
    }

    return (
        <div className="pt-22 pb-24 sm:pt-26 sm:pb-32">
            <JsonLd data={breadcrumbJsonLd(BASE_URL, crumbs)} />
            {flats.length > 0 && (
                <JsonLd data={{
                    '@context': 'https://schema.org',
                    '@type': 'ItemList',
                    name: s.title,
                    numberOfItems: total,
                    itemListElement: flats.map((p, i) => ({
                        '@type': 'ListItem', position: i + 1, url: `${BASE_URL}/properties/${p.property_id}`,
                        name: `${p.property_type} in ${p.area_name}, ${formatINR(p.rent)} a month`,
                    })),
                }} />
            )}
            {faqs.length > 0 && <JsonLd data={faqJsonLd(faqs)} />}
            <Container>
                <Breadcrumbs crumbs={crumbs} />
                <h1 className="text-title-1 text-balance break-words">{s.title}</h1>
                <p className="mt-4 max-w-2xl text-lead text-label-2">
                    {usual ? (
                        <>
                            <span className="num">{total.toLocaleString('en-IN')}</span> to let now. The usual rent is{' '}
                            <strong className="font-semibold text-label num">{formatINR(usual.median)} a month</strong>, and half ask between{' '}
                            <span className="num">{formatINR(usual.p25)}</span> and <span className="num">{formatINR(usual.p75)}</span>.
                        </>
                    ) : (
                        <><span className="num">{total.toLocaleString('en-IN')}</span> to let now, each compared with the usual rent in its area.</>
                    )}
                </p>

                <nav aria-label="Other searches" className="mt-6 flex gap-2 max-sm:-mx-4 max-sm:overflow-x-auto max-sm:px-4 max-sm:[scrollbar-width:none] sm:flex-wrap">
                    {CITY_SEARCHES.map((o) => (
                        <Link
                            key={o.slug}
                            href={`/bangalore/${o.slug}`}
                            aria-current={o.slug === s.slug ? 'page' : undefined}
                            className="toggle num shrink-0 aria-[current=page]:border-accent aria-[current=page]:bg-accent aria-[current=page]:text-on-accent"
                        >
                            {o.label}
                        </Link>
                    ))}
                </nav>

                <FlatGrid className="mt-8" flats={flats} total={total} moreHref={moreHref(s)} none="None to let right now" />

                {ranked.length > 0 && (
                    <section className="mt-16">
                        <h2 className="text-title-2">{s.size ? `Usual ${s.size} rent by area` : `Where the usual rent is below ${formatINR(s.max!)}`}</h2>
                        <p className="mt-2 text-label-2">Cheapest first. Areas with at least three to compare.</p>
                        <ul className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                            {ranked.map((m) => (
                                <li key={`${m.slug}-${m.type}`}>
                                    <Link href={`/bangalore/rent/${m.slug}/${bhkSlug(m.type)}`} prefetch={false} className="block rounded-[var(--radius-control)] bg-surface-2 px-3 py-2.5 hover:bg-fill">
                                        <span className="block truncate text-callout font-semibold">{m.name}</span>
                                        <span className="block text-footnote text-label-2 num">{!s.size && `${m.type}, `}{formatINR(m.stat.median)}</span>
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                <CheckCta />
                <FaqSection faqs={faqs} />
            </Container>
        </div>
    );
}
