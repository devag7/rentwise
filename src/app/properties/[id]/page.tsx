import { cache } from 'react';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import ApplicationCard from '@/components/property/ApplicationCard';
import InteractiveMediaLinks from '@/components/property/InteractiveMediaLinks';
import CommuteAnalyzer from '@/components/property/CommuteAnalyzer';
import AffordabilityCalculator from '@/components/property/AffordabilityCalculator';
import TourScheduler from '@/components/property/TourScheduler';
import NeighborhoodProfile from '@/components/property/NeighborhoodProfile';
import PropertyReviews, { type Review } from '@/components/property/PropertyReviews';
import PropertyCard from '@/components/PropertyCard';
import ShareListing from '@/components/property/ShareListing';
import PhotoGallery from '@/components/property/PhotoGallery';
import ReportListing from '@/components/property/ReportListing';
import { createPublicClient, stopOnError } from '@/utils/supabase/public';
import { areaSlug, getMarketStats, marketKey, getVerdict, formatINR, WINDOW } from '@/utils/market';
import { lister, listingPhoto, listingPhotos, listingTitle, noPhotos, siteOf, isBuildingPage, seenAgo, suitsLine } from '@/utils/display';
import MarketBar from '@/components/ui/MarketBar';
import { ArrowSquareOut, WarningCircle } from '@phosphor-icons/react/dist/ssr';
import { CARD_COLUMNS, toProperty, queryActive } from '@/utils/listings';
import Container from '@/components/ui/Container';

// Flats change when an import runs or an owner edits one, so half an hour is fresh enough.
export const revalidate = 1800;

// Render on first request, then serve from cache (no DB access at build time).
export async function generateStaticParams() {
    return [];
}

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://rentwise.devshipit.com';

const getProperty = cache(async (id: string) => {
    if (!/^\d+$/.test(id)) return null;
    const { data, error } = await createPublicClient()
        .from('properties')
        .select('*, areas ( name )')
        .eq('property_id', id)
        .maybeSingle();
    stopOnError(error);
    return data ? toProperty(data) as ReturnType<typeof toProperty> & Record<string, unknown> : null;
});

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const p = await getProperty(id);
    if (!p) return { title: 'Listing not found' };

    // People look flats up by building, so the building leads. Without one, the
    // listing number keeps each page's title its own.
    const name = p.society || listingTitle(p.address, p.area_name);
    const kind = p.property_type || 'Flat';
    const title = name.endsWith(` in ${p.area_name}`)
        ? `${kind} for rent in ${p.area_name}: ${formatINR(p.rent)} a month (flat ${id})`
        : `${kind} for rent in ${name}, ${p.area_name}: ${formatINR(p.rent)} a month`;
    const photos = listingPhotos(p.image_url);
    const suits = suitsLine(p.tenants);
    const description = [
        `${kind} to let in ${p.society ? `${p.society}, ` : ''}${p.area_name}, Bangalore at ${formatINR(p.rent)} a month.`,
        [p.size ? `${p.size.toLocaleString('en-IN')} sq ft` : null, p.furnishing_status?.toLowerCase().replace('-', ' '), p.deposit ? `deposit ${formatINR(p.deposit)}` : null, suits ? suits.toLowerCase() : null].filter(Boolean).join(', ') + '.',
        `${photos.length > 1 ? `${photos.length} photos, and` : 'See'} how the rent compares with similar flats nearby.`,
    ].filter((x) => x !== '.').join(' ');
    return {
        title,
        description,
        openGraph: { title, description, type: 'article', ...(photos[0] ? { images: [photos[0]] } : {}) },
        alternates: { canonical: `/properties/${id}` },
    };
}

export default async function PropertyDetails({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const property = await getProperty(id);
    if (!property) notFound();

    const supabase = createPublicClient();
    const areaId = property.area_id as number;

    const [areaStats, { data: similarData }, { data: reviewData }, { data: paidData }] = await Promise.all([
        getMarketStats(supabase, { areaId }),
        queryActive((activeOnly) => {
            let q = supabase.from('properties').select(CARD_COLUMNS)
                .eq('area_id', areaId);
            if (activeOnly) q = q.eq('is_active', true);
            if (property.property_type) q = q.eq('property_type', property.property_type);
            // The same question for every flat of this kind here, so one answer serves them all.
            return q.order('rent', { ascending: true }).limit(25);
        }),
        // Few flats have any, so all are read once and shared. Past 1,000, ask per flat again.
        supabase.from('reviews').select('review_id, property_id, rating, review_text, created_at')
            .order('created_at', { ascending: false }).limit(1000),
        supabase.from('paid_rent_stats').select('property_type, median, count').eq('area_id', areaId),
    ]);

    const stat = areaStats[marketKey(areaId, property.property_type)];
    const reviews = ((reviewData ?? []) as (Review & { property_id: number })[]).filter((r) => r.property_id === property.property_id).slice(0, 20);
    const verdict = getVerdict(property.rent, stat);
    const verdictText = verdict
        ? (verdict.label === 'AT MARKET' ? 'usual rent for the area' : `${formatINR(Math.abs(property.rent - verdict.median))} ${verdict.label === 'UNDER MARKET' ? 'below' : 'above'} usual`)
        : undefined;

    const images = listingPhotos(property.image_url);
    // Cheapest first, but not a price that looks mislabelled. Flats with photos go first, and one
    // building doesn't fill the row.
    const shown = new Set([property.source_url]);
    const similar = ((similarData || []) as Record<string, unknown>[]).map(toProperty)
        .filter((p) => p.property_id !== property.property_id && (!stat || p.rent > stat.median * 0.4))
        .sort((a, b) => Number(!listingPhoto(a.image_url)) - Number(!listingPhoto(b.image_url)))
        .filter((p) => !p.source_url || (!shown.has(p.source_url) && shown.add(p.source_url)))
        .slice(0, 4);
    const isActive = property.is_active !== false;

    const photoAlt = `${property.property_type || 'Flat'} in ${property.area_name}`;
    const bedrooms = Number(property.property_type?.match(/^(\d+)BHK/)?.[1]) || null;
    const where = {
        '@type': 'PostalAddress',
        streetAddress: property.address,
        addressLocality: property.area_name,
        addressRegion: 'Karnataka',
        addressCountry: 'IN',
    };
    const jsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
            {
                '@type': 'RealEstateListing',
                name: `${property.property_type} for rent in ${property.society ? `${property.society}, ` : ''}${property.area_name}`,
                description: property.description || property.address,
                url: `${BASE_URL}/properties/${property.property_id}`,
                ...(property.created_at ? { datePosted: property.created_at } : {}),
                ...(images.length ? { image: images.slice(0, 6) } : {}),
                about: {
                    '@type': 'Apartment',
                    name: property.society || photoAlt,
                    address: where,
                    ...(bedrooms ? { numberOfBedrooms: bedrooms } : {}),
                    ...(property.bathrooms ? { numberOfBathroomsTotal: property.bathrooms } : {}),
                    ...(property.size ? { floorSize: { '@type': 'QuantitativeValue', value: property.size, unitCode: 'FTK' } } : {}),
                    ...(typeof property.pets_allowed === 'boolean' ? { petsAllowed: property.pets_allowed } : {}),
                    ...(property.latitude && property.longitude ? { geo: { '@type': 'GeoCoordinates', latitude: property.latitude, longitude: property.longitude } } : {}),
                },
                offers: {
                    '@type': 'Offer',
                    businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut',
                    price: property.rent,
                    priceCurrency: 'INR',
                    priceSpecification: { '@type': 'UnitPriceSpecification', price: property.rent, priceCurrency: 'INR', unitCode: 'MON' },
                    availability: isActive ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut',
                },
            },
            {
                '@type': 'BreadcrumbList',
                itemListElement: [
                    { '@type': 'ListItem', position: 1, name: 'Flats', item: `${BASE_URL}/properties` },
                    { '@type': 'ListItem', position: 2, name: `Rent in ${property.area_name}`, item: `${BASE_URL}/bangalore/rent/${areaSlug(property.area_name)}` },
                    { '@type': 'ListItem', position: 3, name: property.society || photoAlt, item: `${BASE_URL}/properties/${property.property_id}` },
                ],
            },
        ],
    };

    const name = property.society || listingTitle(property.address, property.area_name);
    const heading = name.endsWith(` in ${property.area_name}`)
        ? `${property.property_type} for rent in ${property.area_name}`
        : `${property.property_type} for rent, ${name}`;
    // Server Component: rendered once per revalidation, not in a render loop.
    // eslint-disable-next-line react-hooks/purity
    const now = Date.now();
    const seen = property.source === 'scraped' ? seenAgo(property.last_seen_at ?? property.scraped_at, now) : null;

    // What it costs, only from what the listing gives.
    const extra = property.maintenance_included ? 0 : property.maintenance ?? null;
    const monthly = property.rent + (extra ?? 0);
    const site = siteOf(property.source, property.source_url);
    // From some sites RentWise takes the rent, size and area only. The rest is there, not missing.
    const onSite = site?.name ?? 'the listing';
    const elsewhere = site?.who ? site.name : null;
    const none = elsewhere ? `See ${elsewhere}` : 'Not given';
    const costs: [string, string][] = [
        ['Maintenance', property.maintenance_included ? 'Included' : extra ? formatINR(extra) : none],
        ['Deposit', property.deposit
            ? `${formatINR(property.deposit)} (${Number((property.deposit / property.rent).toFixed(1))} months)`
            : none],
    ];
    const brokerage = site?.brokerage ?? (property.listed_by === 'manager' ? 'None' : null);
    if (brokerage) costs.push(['Brokerage', brokerage]);

    const free = property.available_from ? Date.parse(property.available_from) : NaN;
    const yesNo = (v: unknown, yes: string, no: string) => (v === true ? yes : v === false ? no : null);
    const flat: [string, string | null][] = [
        ['Size', property.size ? `${property.size.toLocaleString('en-IN')} sq ft` : null],
        ['At this rent', (property.units ?? 0) > 1 ? `${property.units} flats in the building` : null],
        ['Floor', property.floor != null ? `${property.floor === 0 ? 'Ground' : property.floor}${property.total_floors ? ` of ${property.total_floors}` : ''}` : null],
        ['Furnishing', property.furnishing_status?.replace('-F', '-f') ?? null],
        ['Bathrooms', property.bathrooms ? String(property.bathrooms) : null],
        ['Balconies', property.balconies != null ? String(property.balconies) : null],
        ['Parking', (property.parking_for as string) || yesNo(property.parking, 'Yes', 'No')],
    ];
    const letting: [string, string | null][] = [
        ['Available', Number.isFinite(free) ? (free <= now ? 'Now' : `From ${new Date(free).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`) : null],
        ['Let to', suitsLine(property.tenants) ?? ((property.preferences as string) || null)],
        ['Pets', yesNo(property.pets_allowed, 'Allowed', 'Not allowed')],
        ['Cooking', yesNo(property.nonveg_allowed, 'Non-veg allowed', 'Vegetarian only')],
        ['Rent negotiable', yesNo(property.negotiable, 'Yes', 'No')],
    ];
    const given = (rows: [string, string | null][]) => rows.filter((r): r is [string, string] => !!r[1]);
    const missing = elsewhere ? [] : [...flat, ...letting].filter((r) => !r[1] && r[0] !== 'At this rent').map((r) => r[0].toLowerCase());

    const gap = verdict ? Math.abs(property.rent - verdict.median) : 0;
    // Main action: the portal listing for scraped flats, the contact card for owner listings.
    const cta = property.source === 'scraped' && property.source_url
        ? { href: property.source_url as string, label: isBuildingPage(property.source_url) ? 'See the building' : `Contact on ${onSite}`, external: true }
        : { href: '#contact', label: `Contact ${lister(property.listed_by).who}`, external: false };

    return (
        <div className="pb-32 pt-14 lg:pb-24">
            <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />

            <Container className="max-sm:px-0 sm:pt-6">
                <nav aria-label="Breadcrumb" className="mb-3 max-sm:hidden">
                    <ol className="flex flex-wrap items-center gap-x-2 text-footnote text-label-2">
                        <li><Link href="/properties" className="underline-offset-4 hover:underline">Flats</Link></li>
                        <li aria-hidden>/</li>
                        <li><Link href={`/bangalore/rent/${areaSlug(property.area_name)}`} className="underline-offset-4 hover:underline">{property.area_name}</Link></li>
                    </ol>
                </nav>
                <PhotoGallery photos={images} alt={photoAlt} empty={noPhotos(property.source, property.source_url)} href={elsewhere ? property.source_url : undefined} />
            </Container>

            <Container className="mt-5 sm:mt-7">
                {!isActive && (
                    <p role="status" className="mb-6 flex items-start gap-3 rounded-[var(--radius-control)] bg-warn/12 px-4 py-3 text-callout font-semibold">
                        <WarningCircle size={22} aria-hidden className="shrink-0 text-warn" />
                        <span>This flat is no longer on {onSite}, so it has probably been let. <Link href={`/properties?area_id=${areaId}${property.property_type ? `&property_type=${property.property_type}` : ''}`} className="link">See similar flats</Link></span>
                    </p>
                )}

                <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_22.5rem] lg:grid-rows-[auto_1fr]">
                    <header className="min-w-0">
                        <h1 className="text-title-1 text-balance break-words">{heading}</h1>
                        <p className="mt-2 text-lead text-label-2">
                            {property.area_name}, Bangalore
                        </p>
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                            <ShareListing
                                propertyId={property.property_id}
                                address={name}
                                areaName={property.area_name}
                                propertyType={property.property_type}
                                rent={property.rent}
                                verdictText={verdictText}
                            />
                            <InteractiveMediaLinks google_maps_link={(property.google_maps_link as string) || null} />
                        </div>
                    </header>

                    <aside id="contact" aria-label="Rent and contact" className="scroll-mt-20 lg:col-start-2 lg:row-span-2 lg:row-start-1">
                        <div className="card p-5 sm:p-6 lg:sticky lg:top-20">
                            <p>
                                <span className="price text-[2.25rem] leading-none">{formatINR(property.rent)}</span>
                                <span className="text-callout text-label-2"> a month</span>
                            </p>
                            {verdict && (
                                <p className={`mt-1.5 text-headline num ${verdict.label === 'UNDER MARKET' ? 'text-good' : verdict.label === 'OVER MARKET' ? 'text-bad' : ''}`}>
                                    {verdict.label === 'AT MARKET' ? 'Usual rent for this area' : `${formatINR(gap)} ${verdict.label === 'UNDER MARKET' ? 'below' : 'above'} usual`}
                                </p>
                            )}
                            <dl className="mt-5 space-y-2 border-t border-separator pt-4 text-callout">
                                {costs.map(([k, v]) => (
                                    <div key={k} className="flex justify-between gap-4">
                                        <dt className="text-label-2">{k}</dt>
                                        <dd className={`text-right num ${v === none ? 'text-label-2' : 'font-semibold'}`}>{v}</dd>
                                    </div>
                                ))}
                                {property.deposit ? (
                                    <div className="flex justify-between gap-4 border-t border-separator pt-3">
                                        <dt className="font-semibold">To move in<span className="block text-footnote font-normal text-label-2">Deposit and first month</span></dt>
                                        <dd className="price text-right text-[1.1875rem]">{formatINR(property.deposit + monthly)}</dd>
                                    </div>
                                ) : null}
                            </dl>
                            <div className="mt-5">
                                <ApplicationCard
                                    property_id={property.property_id}
                                    landlord_id={(property.landlord_id as string) || null}
                                    source={property.source}
                                    source_url={property.source_url}
                                    listed_by={property.listed_by}
                                />
                            </div>
                            {seen && isActive && <p className="mt-2 text-footnote text-label-2">{seen} on {onSite}.</p>}
                        </div>
                        {property.source !== 'scraped' && <div className="mt-5"><TourScheduler propertyId={property.property_id} landlordId={(property.landlord_id as string) || null} address={property.address} /></div>}
                    </aside>

                    <div className="flex min-w-0 flex-col gap-10 sm:gap-12">
                        <section aria-labelledby="fair-heading">
                            <h2 id="fair-heading" className="text-title-2">Is this rent fair?</h2>
                            {verdict ? (
                                <>
                                    <p className="mt-2 max-w-2xl text-label-2">
                                        Similar {property.property_type} flats in {property.area_name} usually ask <strong className="font-semibold text-label num">{formatINR(verdict.median)}</strong>.
                                        {' '}This one asks <strong className="font-semibold text-label num">{formatINR(property.rent)}</strong>.
                                        {' '}Compared with {verdict.count} flats {WINDOW}.
                                    </p>
                                    <MarketBar className="mt-5 max-w-2xl" median={verdict.median} p25={stat?.p25 ?? null} p75={stat?.p75 ?? null} rent={property.rent} count={verdict.count} />
                                    {verdict.percent >= 75 && (
                                        <p className="mt-4 max-w-2xl rounded-[var(--radius-control)] bg-warn/12 px-4 py-3 text-callout">
                                            That is far from similar flats. The listing may have the wrong size, or be one room rather than a whole flat. Check it on {onSite}.
                                        </p>
                                    )}
                                </>
                            ) : (
                                <p className="mt-2 max-w-2xl text-label-2">
                                    Fewer than three similar flats were listed in {property.area_name} in the last 90 days, so there is nothing fair to compare it with.
                                </p>
                            )}
                        </section>

                        <section aria-labelledby="flat-heading">
                            <h2 id="flat-heading" className="text-title-2">The flat</h2>
                            {[flat, letting].map((rows, i) => given(rows).length > 0 && (
                                <dl key={i} className={`grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 ${i === 0 ? 'mt-4' : 'mt-6 border-t border-separator pt-6'}`}>
                                    {given(rows).map(([k, v]) => (
                                        <div key={k} className="min-w-0">
                                            <dt className="text-footnote text-label-2">{k}</dt>
                                            <dd className="text-headline num">{v}</dd>
                                        </div>
                                    ))}
                                </dl>
                            ))}
                            {elsewhere && <p className="mt-5 text-callout text-label-2">Photos, floor, furnishing and the deposit are on <a href={property.source_url} target="_blank" rel="noopener noreferrer nofollow" className="link">{elsewhere}</a>.</p>}
                            {missing.length > 0 && missing.length < 11 && (
                                <p className="mt-5 text-footnote text-label-2">Not given on {onSite}: {missing.join(', ')}.</p>
                            )}
                        </section>

                        {property.amenities && property.amenities.length > 0 && (
                            <section aria-labelledby="amenities-heading">
                                <h2 id="amenities-heading" className="text-title-2">In the building</h2>
                                <ul className="mt-4 flex flex-wrap gap-2">
                                    {property.amenities.map((a: string) => <li key={a} className="chip px-3 py-1.5 text-callout font-normal">{a}</li>)}
                                </ul>
                            </section>
                        )}

                        {property.source !== 'scraped' && property.description && (
                            <section aria-labelledby="about-heading">
                                <h2 id="about-heading" className="text-title-2">From the {lister(property.listed_by).who}</h2>
                                <p className="mt-3 max-w-2xl whitespace-pre-line text-label-2">{property.description}</p>
                            </section>
                        )}

                        <div className="grid items-start gap-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr))]">
                            <AffordabilityCalculator monthlyRent={monthly} />
                            <CommuteAnalyzer propertyArea={property.area_name} latitude={property.latitude} longitude={property.longitude} />
                        </div>
                        <ReportListing propertyId={property.property_id} />
                    </div>
                </div>

                {property.property_type && (
                    <section className="mt-16 sm:mt-20" aria-labelledby="similar-heading">
                        <h2 id="similar-heading" className="text-title-1 text-balance">Other {property.property_type} flats{similar.length > 0 && ` in ${property.area_name}`}</h2>
                        {similar.length > 0 ? (
                            <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                                {similar.map(p => <PropertyCard key={p.property_id} property={p} marketStat={stat} />)}
                            </div>
                        ) : <p className="mt-2 text-label-2">{isActive ? 'This is the only one' : 'There are none to let'} in {property.area_name} right now.</p>}
                        <Link href={`/properties?property_type=${property.property_type}&max_rent=${Math.ceil((property.rent * 1.15) / 1000) * 1000}`} prefetch={false} className="link mt-5 inline-block num">
                            All {property.property_type} flats in Bangalore up to {formatINR(Math.ceil((property.rent * 1.15) / 1000) * 1000)}
                        </Link>
                    </section>
                )}

                <div className="mt-16 flex flex-col gap-5">
                    <NeighborhoodProfile areaId={areaId} areaName={property.area_name} stats={areaStats} paid={(paidData || []) as { property_type: string; median: number; count: number }[]} />
                    {(property.source !== 'scraped' || reviews.length > 0) && (
                        <PropertyReviews propertyId={property.property_id} initialReviews={reviews} />
                    )}
                </div>
            </Container>

            {/* Phones: price and the main action stay in reach. */}
            <div className="fixed inset-x-0 bottom-0 z-40 border-t border-separator bg-surface-3 pb-[env(safe-area-inset-bottom)] lg:hidden">
                <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
                    <div className="min-w-0">
                        <p className="price text-[1.25rem] leading-tight">{formatINR(property.rent)}</p>
                        <p className="truncate text-caption text-label-2 num">
                            {property.maintenance_included ? 'with maintenance' : extra ? `+ ${formatINR(extra)} maintenance` : 'a month'}
                        </p>
                    </div>
                    {cta.external ? (
                        <a href={cta.href} target="_blank" rel="noopener noreferrer nofollow" className="btn btn-primary shrink-0">
                            {cta.label} <ArrowSquareOut size={18} aria-hidden /><span className="sr-only"> (opens in a new tab)</span>
                        </a>
                    ) : (
                        <a href={cta.href} className="btn btn-primary shrink-0">{cta.label}</a>
                    )}
                </div>
            </div>
        </div>
    );
}
