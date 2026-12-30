import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import RentTrendChart from '@/components/RentTrendChart';
import Container from '@/components/ui/Container';
import MarketBar from '@/components/ui/MarketBar';
import { BHK_TYPES } from '@/utils/market';
import { MIN_RENTERS } from '@/utils/renterRents';
import {
    BASE_URL, HISTORY_DAYS, bhkFromSlug, bhkSlug, findAreaBySlug, getAreaStats, getPaidStats,
    getAreaHistory, getAreaFlats, listingsHref, formatINR, formatDate, todayIST,
} from '../../_lib';
import { JsonLd, Breadcrumbs, SectionLabel, Stat, FaqSection, CheckCta, FlatGrid, breadcrumbJsonLd, faqJsonLd, type Faq } from '../../_ui';

export const revalidate = 3600;
export const dynamicParams = true;

// No DB at build time: render on first request, then cache (ISR).
export function generateStaticParams(): Array<{ area: string; bhk: string }> {
    return [];
}

type Params = Promise<{ area: string; bhk: string }>;

async function resolve(params: Params) {
    const { area: slug, bhk: bhkParam } = await params;
    const bhk = bhkFromSlug(bhkParam);
    if (!bhk || bhkParam !== bhkSlug(bhk)) return null;
    const area = await findAreaBySlug(slug);
    if (!area) return null;
    return { area, bhk, slug };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
    const r = await resolve(params);
    if (!r) return { title: 'Not found' };
    const { area, bhk, slug } = r;
    const stat = (await getAreaStats(area.area_id))[bhk];
    const canonical = `/bangalore/rent/${slug}/${bhkSlug(bhk)}`;

    if (!stat) {
        return {
            title: `${bhk} for rent in ${area.name}, Bangalore`,
            description: `${bhk} flats to let in ${area.name} right now. There are too few to give a usual rent yet: RentWise needs at least three.`,
            alternates: { canonical },
            robots: { index: false, follow: true },
        };
    }

    const range = stat.p25 != null && stat.p75 != null ? ` Half ask ${formatINR(stat.p25)} to ${formatINR(stat.p75)}.` : '';
    return {
        title: `${bhk} for rent in ${area.name}, Bangalore: usually ${formatINR(stat.median)}`,
        description:
            `${stat.count} ${bhk} flats to let in ${area.name} now, with photos and deposit. The usual rent is ${formatINR(stat.median)} a month.${range}`,
        alternates: { canonical },
        openGraph: {
            title: `${bhk} for rent in ${area.name}: usually ${formatINR(stat.median)}`,
            url: `${BASE_URL}${canonical}`,
        },
    };
}

export default async function BhkRentPage({ params }: { params: Params }) {
    const r = await resolve(params);
    if (!r) notFound();
    const { area, bhk, slug } = r;

    const [stats, paid, history, found] = await Promise.all([
        getAreaStats(area.area_id),
        getPaidStats(area.area_id),
        getAreaHistory(area.area_id, bhk),
        getAreaFlats(area.area_id, bhk),
    ]);
    const stat = stats[bhk];
    const paidStat = paid[bhk];
    const points = history[bhk] ?? [];
    const asOf = formatDate(todayIST());

    const areaPathName = `/bangalore/rent/${slug}`;
    const crumbs = [
        { name: 'Home', path: '/' },
        { name: 'Bangalore rent', path: '/bangalore/rent' },
        { name: area.name, path: areaPathName },
        { name: bhk, path: `${areaPathName}/${bhkSlug(bhk)}` },
    ];

    const faqs: Faq[] = [];
    if (stat) {
        faqs.push({
            q: `What is the average rent for a ${bhk} in ${area.name}?`,
            a: `The median asking rent for a ${bhk} in ${area.name}, Bangalore is ${formatINR(stat.median)} per month, based on ${stat.count} active listings tracked by RentWise as of ${asOf}.`,
        });
        if (stat.p25 != null && stat.p75 != null) {
            faqs.push({
                q: `What is the typical rent range for a ${bhk} in ${area.name}?`,
                a: `The middle half of active ${bhk} listings in ${area.name} ask between ${formatINR(stat.p25)} and ${formatINR(stat.p75)} per month (25th to 75th percentile of ${stat.count} listings, as of ${asOf}).`,
            });
        }
    }
    if (paidStat) {
        faqs.push({
            q: `How much do tenants actually pay for a ${bhk} in ${area.name}?`,
            a: `Based on ${paidStat.count} rents reported by tenants on RentWise, the median rent actually paid for a ${bhk} in ${area.name} is ${formatINR(paidStat.median)} per month` +
                (paidStat.deposit_months != null ? `, with an average deposit of ${paidStat.deposit_months} months' rent.` : '.'),
        });
    }
    if (points.length >= 2) {
        const a = points[0];
        const b = points[points.length - 1];
        const pct = Math.round(((b.value - a.value) / a.value) * 1000) / 10;
        faqs.push({
            q: `Is ${bhk} rent in ${area.name} going up?`,
            a: `The median asking rent for a ${bhk} in ${area.name} moved from ${formatINR(a.value)} on ${formatDate(a.date)} to ${formatINR(b.value)} on ${formatDate(b.date)} (${pct > 0 ? '+' : ''}${pct}%), across ${points.length} daily snapshots.`,
        });
    }

    const otherBhks = BHK_TYPES.filter(t => t !== bhk);

    return (
        <div className="pt-22 pb-24 sm:pt-26 sm:pb-32">
            <JsonLd data={breadcrumbJsonLd(BASE_URL, crumbs)} />
            {faqs.length > 0 && <JsonLd data={faqJsonLd(faqs)} />}

            <Container>
                <Breadcrumbs crumbs={crumbs} />

                <h1 className="text-title-1 break-words text-balance">{bhk} for rent in {area.name}, Bangalore</h1>

                <p className="mt-4 max-w-2xl text-lead text-label-2">
                    {stat ? (
                        <>
                            The usual rent for a {bhk} in {area.name} is{' '}
                            <strong className="font-semibold text-label num">{formatINR(stat.median)} a month</strong>, from{' '}
                            <span className="num">{stat.count}</span> flats to let on {asOf}.
                        </>
                    ) : (
                        <>Fewer than three {bhk} flats are to let in {area.name} right now, too few to give a usual rent.</>
                    )}
                </p>

                <FlatGrid
                    className="mt-10"
                    flats={found.flats}
                    total={found.total}
                    moreHref={listingsHref(area.area_id, bhk)}
                    none={`No ${bhk} flats to let in ${area.name} right now`}
                />

                {stat && (
                    <section className="mt-16" aria-label="Rent statistics">
                        <div className="card p-6 sm:p-8">
                            <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <div>
                                    <p className="text-footnote text-label-2">Median asking rent</p>
                                    <p className="mt-1 text-title-1 num">
                                        {formatINR(stat.median)}<span className="text-title-3 font-normal text-label-2">/mo</span>
                                    </p>
                                </div>
                                <p className="text-footnote text-label-2 num">{stat.count} live listings · {asOf}</p>
                            </div>
                            {stat.p25 != null && stat.p75 != null && (
                                <>
                                    <MarketBar className="mt-8" median={stat.median} p25={stat.p25} p75={stat.p75} count={stat.count} />
                                    <p className="mt-4 text-callout text-label-2">
                                        The dark band is the typical range. The middle half of listings ask between{' '}
                                        <span className="num">{formatINR(stat.p25)}</span> and <span className="num">{formatINR(stat.p75)}</span>. The line is the median.
                                    </p>
                                </>
                            )}
                        </div>
                        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <Stat
                                label="Typical range"
                                value={stat.p25 != null && stat.p75 != null ? `${formatINR(stat.p25)} to ${formatINR(stat.p75)}` : 'Too few'}
                                sub="Middle half of listings"
                            />
                            <Stat label="Comparables" value={String(stat.count)} sub={`Live listings as of ${asOf}`} />
                            {paidStat ? (
                                <Stat
                                    label="Actually paid"
                                    value={formatINR(paidStat.median)}
                                    sub={`${paidStat.count} tenant reports${paidStat.deposit_months != null ? ` · deposit about ${paidStat.deposit_months} months` : ''}`}
                                />
                            ) : (
                                <Stat label="Actually paid" value="Too few" sub={`Fewer than ${MIN_RENTERS} renters have told us`} />
                            )}
                        </div>
                    </section>
                )}

                <section className="mt-16">
                    <SectionLabel>Median trend, last <span className="num">{HISTORY_DAYS}</span> days</SectionLabel>
                    <RentTrendChart points={points} label={`${bhk} median asking rent, ${area.name}`} />
                </section>

                <section className="mt-16">
                    <SectionLabel>More in {area.name}</SectionLabel>
                    <ul className="card divide-y divide-separator overflow-hidden">
                        {otherBhks.map(t => {
                            const s = stats[t];
                            return (
                                <li key={t}>
                                    <Link
                                        href={`${areaPathName}/${bhkSlug(t)}`}
                                        className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-fill"
                                    >
                                        <span className="text-headline">{t} rent</span>
                                        <span className="flex items-baseline gap-3">
                                            {s
                                                ? <span className="text-headline num">{formatINR(s.median)}</span>
                                                : <span className="text-footnote text-label-2">Too few listings</span>}
                                            <span aria-hidden className="text-label-3">›</span>
                                        </span>
                                    </Link>
                                </li>
                            );
                        })}
                        <li>
                            <Link href={areaPathName} className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-fill">
                                <span className="text-headline">All of {area.name}</span>
                                <span aria-hidden className="text-label-3">›</span>
                            </Link>
                        </li>
                        <li>
                            <Link href="/bangalore/rent" className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-fill">
                                <span className="text-headline">Other areas</span>
                                <span aria-hidden className="text-label-3">›</span>
                            </Link>
                        </li>
                    </ul>
                </section>

                <CheckCta />

                <FaqSection faqs={faqs} />

                <p className="mt-10 text-footnote text-label-2">
                    Median is the middle asking rent of live {bhk} listings in {area.name}. Markets with fewer than 3 comparables are not published.
                    “Actually paid” comes from rents that renters gave us, shown once {MIN_RENTERS} have. <Link href={`/my-rent?a=${area.area_id}&s=${bhk}`} className="link">Add yours</Link>
                </p>
                <div className="mt-3 text-footnote">
                    <Link href="/data" className="link link-chevron">Open data and methodology</Link>
                </div>
            </Container>
        </div>
    );
}
