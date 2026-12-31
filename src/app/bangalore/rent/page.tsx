import type { Metadata } from 'next';
import Link from 'next/link';
import { createPublicClient } from '@/utils/supabase/public';
import { getMarketStats, marketKey, BHK_TYPES, areaSlug, newestAsOf, WINDOW, type MarketStat } from '@/utils/market';
import { getAreas } from '@/utils/listings';
import { BASE_URL, bhkSlug, formatINR, formatDate, todayIST, getCityStats, monthYearIST, type Bhk, type CityStat } from './_lib';
import { JsonLd, Breadcrumbs, CheckCta, SectionLabel, Stat, FaqSection, breadcrumbJsonLd, faqJsonLd, type Faq } from './_ui';
import Container from '@/components/ui/Container';

export const revalidate = 3600;

/** How many areas to name in the cheapest / priciest lists. */
const RANK_SIZE = 5;

function cityLine(city: Partial<Record<Bhk, CityStat>>): string {
    return BHK_TYPES.filter(t => city[t]).map(t => `${t} ${formatINR(city[t]!.median)}`).join(', ');
}

export async function generateMetadata(): Promise<Metadata> {
    const city = await getCityStats();
    const month = monthYearIST();
    const line = cityLine(city);
    const total = BHK_TYPES.reduce((s, t) => s + (city[t]?.count ?? 0), 0);
    return {
        title: `Average rent in Bangalore, ${month}`,
        description: line
            ? `Median asking rent in Bengaluru for ${month}: ${line}, from ${total.toLocaleString('en-IN')} flats ${WINDOW}. Area-by-area medians and ranges, updated daily.`
            : 'Median asking rent for every Bangalore area with enough listings, by configuration. Built from real listings with at least 3 comparables, no estimates.',
        alternates: { canonical: '/bangalore/rent' },
    };
}

export default async function BangaloreRentIndex() {
    const supabase = createPublicClient();
    const [stats, areas, city] = await Promise.all([getMarketStats(supabase), getAreas(supabase), getCityStats()]);
    const asOf = formatDate(newestAsOf(Object.values(stats)) ?? todayIST());
    const month = monthYearIST();

    const rows = areas
        .map(a => ({
            ...a,
            slug: areaSlug(a.name),
            cells: BHK_TYPES.map(t => ({ bhk: t, stat: stats[marketKey(a.area_id, t)] })),
        }))
        .filter(r => r.slug && r.cells.some(c => c.stat));

    const cityTypes = BHK_TYPES.filter(t => city[t]);
    const cityTotal = cityTypes.reduce((s, t) => s + city[t]!.count, 0);

    // 2BHK is the most common search; rank areas by it.
    const ranked2 = rows
        .map(r => ({ name: r.name, slug: r.slug, stat: r.cells.find(c => c.bhk === '2BHK')?.stat }))
        .filter((r): r is { name: string; slug: string; stat: MarketStat } => !!r.stat)
        .sort((a, b) => a.stat.median - b.stat.median);
    const showRanks = ranked2.length >= RANK_SIZE * 2;
    const cheapest = showRanks ? ranked2.slice(0, RANK_SIZE) : [];
    const priciest = showRanks ? ranked2.slice(-RANK_SIZE).reverse() : [];

    const faqs: Faq[] = [];
    if (cityTypes.length > 0) {
        faqs.push({
            q: 'What is the average rent in Bangalore?',
            a: `The median asking rent in Bangalore (Bengaluru) in ${month} is ` +
                cityTypes.map(t => `${formatINR(city[t]!.median)} for a ${t}`).join(', ') +
                `, from ${cityTotal.toLocaleString('en-IN')} flats ${WINDOW} on RentWise, to ${asOf}.`,
        });
        faqs.push({
            q: 'What is the typical rent range in Bangalore?',
            a: 'The middle half of listings (25th to 75th percentile) ask ' +
                cityTypes.map(t => `${formatINR(city[t]!.p25)} to ${formatINR(city[t]!.p75)} for a ${t}`).join(', ') +
                ` per month, as of ${asOf}.`,
        });
    }
    if (showRanks) {
        faqs.push({
            q: 'Which Bangalore areas have the cheapest 2BHK rent?',
            a: 'Among areas with at least 3 2BHK listings, the lowest median asking rents are in ' +
                cheapest.map(r => `${r.name} (${formatINR(r.stat.median)})`).join(', ') + `, as of ${asOf}.`,
        });
        faqs.push({
            q: 'Which Bangalore areas have the highest 2BHK rent?',
            a: 'Among areas with at least 3 2BHK listings, the highest median asking rents are in ' +
                priciest.map(r => `${r.name} (${formatINR(r.stat.median)})`).join(', ') + `, as of ${asOf}.`,
        });
    }
    faqs.push({
        q: 'How are these rents calculated?',
        a: 'Each figure is the median asking rent of flats listed over the last 90 days, worked out again four times a day. ' +
            'An area and flat size gets a number only when it has at least 3 listings; with fewer, RentWise shows "Too few listings" instead of an estimate.',
    });

    const crumbs = [
        { name: 'Home', path: '/' },
        { name: 'Bangalore rent', path: '/bangalore/rent' },
    ];

    const itemList = {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: 'Rent in Bangalore by area',
        itemListElement: rows.map((r, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: `Rent in ${r.name}`,
            url: `${BASE_URL}/bangalore/rent/${r.slug}`,
        })),
    };

    return (
        <div className="pt-22 pb-24 sm:pt-26 sm:pb-32">
            <JsonLd data={breadcrumbJsonLd(BASE_URL, crumbs)} />
            {rows.length > 0 && <JsonLd data={itemList} />}
            <JsonLd data={faqJsonLd(faqs)} />
            <Container>
                <Breadcrumbs crumbs={crumbs} />
                <h1 className="text-title-1 text-balance">Rent in Bangalore, {month}</h1>
                {cityTypes.length > 0 ? (
                    <p className="mt-4 max-w-2xl text-lead text-label-2 text-balance">
                        The median asking rent in Bangalore (Bengaluru) is{' '}
                        {cityTypes.map((t, i) => (
                            <span key={t}>
                                {i > 0 && (i === cityTypes.length - 1 ? ' and ' : ', ')}
                                <span className="num font-semibold text-label">{formatINR(city[t]!.median)}</span> for a {t}
                            </span>
                        ))}
                        , from <span className="num">{cityTotal.toLocaleString('en-IN')}</span> flats {WINDOW}, to {asOf}.
                        Below: the same figures for <span className="num">{rows.length}</span> {rows.length === 1 ? 'area' : 'areas'}.
                    </p>
                ) : (
                    <p className="mt-4 max-w-2xl text-lead text-label-2 text-balance">
                        Median asking rent for <span className="num">{rows.length}</span> {rows.length === 1 ? 'area' : 'areas'} with at least 3 listings to compare, as of {asOf}.
                        Pick an area for ranges, trends and the cheapest flats available now.
                    </p>
                )}

                {cityTypes.length > 0 && (
                    <section className="mt-10" aria-label="Bangalore median rent by flat size">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            {cityTypes.map(t => (
                                <Stat
                                    key={t}
                                    label={`${t}, all of Bangalore`}
                                    value={formatINR(city[t]!.median)}
                                    sub={`Typical ${formatINR(city[t]!.p25)} to ${formatINR(city[t]!.p75)} · ${city[t]!.count.toLocaleString('en-IN')} listings`}
                                />
                            ))}
                        </div>
                    </section>
                )}

                {showRanks && (
                    <section className="mt-16 grid grid-cols-1 gap-8 sm:grid-cols-2">
                        {[
                            { title: 'Cheapest areas for a 2BHK', list: cheapest },
                            { title: 'Most expensive areas for a 2BHK', list: priciest },
                        ].map(block => (
                            <div key={block.title}>
                                <SectionLabel>{block.title}</SectionLabel>
                                <ol className="card divide-y divide-separator overflow-hidden">
                                    {block.list.map(r => (
                                        <li key={r.slug}>
                                            <Link
                                                href={`/bangalore/rent/${r.slug}/2bhk`}
                                                className="flex items-baseline justify-between gap-3 px-5 py-3 text-callout transition-colors hover:bg-fill"
                                            >
                                                <span className="truncate">{r.name}</span>
                                                <span className="font-semibold num">{formatINR(r.stat.median)}</span>
                                            </Link>
                                        </li>
                                    ))}
                                </ol>
                            </div>
                        ))}
                    </section>
                )}

                <h2 className="mt-16 text-title-2">Rent by area</h2>
                {rows.length === 0 ? (
                    <div className="card mt-6 px-6 py-16 text-center">
                        <p className="text-title-3">No area has enough listings yet</p>
                        <p className="mt-2 text-label-2">We publish a median once an area has 3 live comparables. Check back after the next data sync.</p>
                        <Link href="/properties" className="btn btn-secondary mt-6">Browse flats</Link>
                    </div>
                ) : (
                    <ul className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {rows.map(r => (
                            <li key={r.area_id} className="card min-w-0 overflow-hidden">
                                <Link
                                    href={`/bangalore/rent/${r.slug}`}
                                    className="flex items-center justify-between gap-3 px-5 pt-5 pb-3 transition-colors hover:underline decoration-accent decoration-[3px] underline-offset-4"
                                >
                                    <h3 className="text-title-3 truncate">{r.name}</h3>
                                    <span aria-hidden className="text-label-3">›</span>
                                </Link>
                                <ul className="divide-y divide-separator border-t border-separator">
                                    {r.cells.map(c => (
                                        <li key={c.bhk}>
                                            {c.stat ? (
                                                <Link
                                                    href={`/bangalore/rent/${r.slug}/${bhkSlug(c.bhk)}`}
                                                    className="flex items-baseline justify-between gap-3 px-5 py-2.5 text-callout transition-colors hover:bg-fill"
                                                >
                                                    <span className="text-label-2">{c.bhk}</span>
                                                    <span className="font-semibold num">{formatINR(c.stat.median)}</span>
                                                </Link>
                                            ) : (
                                                <div className="flex items-baseline justify-between gap-3 px-5 py-2.5 text-callout">
                                                    <span className="text-label-2">{c.bhk}</span>
                                                    <span className="text-footnote text-label-3">Too few listings</span>
                                                </div>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ul>
                )}

                <p className="mt-6 text-footnote text-label-2">
                    Figures are median asking rent per month. “Too few listings” means fewer than 3 live comparables, so no median is published.
                </p>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-footnote">
                    <Link href="/insights" className="link link-chevron">Full rent index table</Link>
                    <Link href="/data" className="link link-chevron">Download the data</Link>
                </div>

                <FaqSection faqs={faqs} />

                <CheckCta />
            </Container>
        </div>
    );
}
