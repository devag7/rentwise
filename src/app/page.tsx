import Link from 'next/link';
import { createPublicClient } from '@/utils/supabase/public';
import {
  getMarketStats, getActiveListingCount, marketKey, areaSlug, formatINR, getVerdict, MIN_COMPS,
} from '@/utils/market';
import { getAreas, queryActive, CARD_COLUMNS, toProperty } from '@/utils/listings';
import { getHiddenPropertyIds } from '@/utils/reports';
import { listingPhoto } from '@/utils/display';
import Container from '@/components/ui/Container';
import Reveal from '@/components/ui/Reveal';
import MarketBar from '@/components/ui/MarketBar';
import PropertyCard from '@/components/PropertyCard';

export const revalidate = 1800;

// The home page had no canonical (every other indexable page sets its own); the root layout's metadataBase makes this absolute.
export const metadata = { alternates: { canonical: '/' } };

const PRINCIPLES = [
  {
    title: 'Real comparables',
    body: 'Each flat is compared with live listings of the same size in the same area. With fewer than three, we say so instead of guessing.',
  },
  {
    title: 'Nothing invented',
    body: 'Missing details stay blank. Listings expire after two weeks unseen. Three reports from renters hide a listing.',
  },
  {
    title: 'No login to browse',
    body: 'Search, map, check a rent and get area alerts without an account. Owners list directly — no brokerage.',
  },
];

const SIZES = ['1RK', '1BHK', '2BHK', '3BHK', '4BHK'];

export default async function Home() {
  const supabase = createPublicClient();
  const [stats, active, areas, hidden, { data: rows }] = await Promise.all([
    getMarketStats(supabase),
    getActiveListingCount(supabase),
    getAreas(supabase),
    getHiddenPropertyIds(supabase),
    queryActive((activeOnly) => {
      const q = supabase.from('properties').select(CARD_COLUMNS);
      return (activeOnly ? q.eq('is_active', true) : q).order('created_at', { ascending: false }).limit(600);
    }),
  ]);
  const markets = Object.values(stats).filter(s => s.count >= MIN_COMPS).length;
  const listings = ((rows || []) as Record<string, unknown>[]).map(toProperty).filter(p => !hidden.has(p.property_id));

  // Best deals: under the market median, with a real photo. Savings past 45% are
  // usually a mislabelled listing (wrong BHK or a room, not a flat), so they're
  // not showcased; deeper markets (more comparables) first, then biggest saving.
  const deals = listings
    .map(p => ({ p, v: getVerdict(p.rent, stats[marketKey(p.area_id, p.property_type)]) }))
    .filter(({ p, v }) => v?.label === 'UNDER MARKET' && v.percent >= 10 && v.percent <= 45 && listingPhoto(p.image_url))
    .sort((a, b) => Math.min(b.v!.count, 10) - Math.min(a.v!.count, 10) || b.v!.percent - a.v!.percent)
    .slice(0, 6);

  // Areas with live listings, busiest first.
  const counts = new Map<number, number>();
  for (const p of listings) if (p.area_id != null) counts.set(p.area_id, (counts.get(p.area_id) ?? 0) + 1);
  const areaTiles = areas
    .filter(a => counts.has(a.area_id) && areaSlug(a.name))
    .map(a => ({ ...a, count: counts.get(a.area_id)!, twoBhk: stats[marketKey(a.area_id, '2BHK')] }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);
  const searchAreas = areas.filter(a => counts.has(a.area_id));

  // Signature: the busiest 2BHK market, drawn.
  const featured = areas
    .map(a => ({ ...a, stat: stats[marketKey(a.area_id, '2BHK')] }))
    .filter(a => a.stat && a.stat.count >= MIN_COMPS && areaSlug(a.name))
    .sort((a, b) => b.stat!.count - a.stat!.count)[0];

  return (
    <>
      {/* Hero + search */}
      <section className="pt-32 pb-16 sm:pt-40 sm:pb-20 text-center">
        <Container>
          <p className="text-eyebrow mb-4">Bangalore rent index</p>
          <h1 className="text-display mx-auto max-w-4xl text-balance">
            Know what a flat is really worth.
          </h1>
          <p className="text-lead mx-auto mt-6 max-w-2xl text-label-2 text-balance">
            Every listing is priced against real flats of the same size in the same area — under market, at market or over, with the numbers to show for it.
          </p>

          <form action="/properties" method="get" className="card mx-auto mt-10 flex max-w-3xl flex-col gap-3 p-3 text-left sm:flex-row sm:items-center sm:rounded-full sm:p-2">
            <label className="sr-only" htmlFor="hero-area">Area</label>
            <select id="hero-area" name="area_id" defaultValue="" className="field min-w-0 flex-1 sm:rounded-full sm:border-0 sm:bg-transparent">
              <option value="">All areas</option>
              {searchAreas.map(a => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}
            </select>
            <span aria-hidden className="hidden h-6 w-px bg-separator sm:block" />
            <label className="sr-only" htmlFor="hero-size">Size</label>
            <select id="hero-size" name="property_type" defaultValue="" className="field min-w-0 sm:w-40 sm:rounded-full sm:border-0 sm:bg-transparent">
              <option value="">Any size</option>
              {SIZES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
            <button type="submit" className="btn btn-primary sm:px-7">Find flats</button>
          </form>

          <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-6">
            <Link href="/check" className="link link-chevron text-callout">Already found one? Check if the rent is fair</Link>
          </div>
          {active > 0 && (
            <p className="mt-8 text-footnote text-label-2 num">
              {active.toLocaleString('en-IN')} live listings · {markets} markets with enough data · updated daily
            </p>
          )}
        </Container>
      </section>

      {/* Best deals right now */}
      {deals.length > 0 && (
        <section className="pb-20 sm:pb-28">
          <Container>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-title-2">Below market right now.</h2>
                <p className="mt-2 text-callout text-label-2">Flats asking well under what similar ones nearby ask.</p>
              </div>
              <Link href="/properties?verdict=under" className="link link-chevron text-callout">All below-market flats</Link>
            </div>
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {deals.map(({ p }, i) => (
                <PropertyCard key={p.property_id} property={p} marketStat={stats[marketKey(p.area_id, p.property_type)]} priority={i < 3} />
              ))}
            </div>
          </Container>
        </section>
      )}

      {/* Browse by area */}
      {areaTiles.length > 0 && (
        <section className="bg-surface-2 py-20 sm:py-28">
          <Container>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 className="text-title-2">Browse by area.</h2>
              <Link href="/bangalore/rent" className="link link-chevron text-callout">All areas</Link>
            </div>
            <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {areaTiles.map(a => (
                <li key={a.area_id}>
                  <Link
                    href={`/properties?area_id=${a.area_id}`}
                    className="card pressable flex h-full flex-col justify-between gap-6 p-5"
                  >
                    <span className="text-headline">{a.name}</span>
                    <span className="flex items-baseline justify-between gap-2 text-footnote text-label-2">
                      <span className="num">{a.count} {a.count === 1 ? 'flat' : 'flats'}</span>
                      {a.twoBhk && a.twoBhk.count >= MIN_COMPS && (
                        <span className="num">2BHK typical <span className="font-semibold text-label">{formatINR(a.twoBhk.median)}</span></span>
                      )}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Container>
        </section>
      )}

      {/* Signature: a real market, drawn */}
      {featured?.stat && (
        <section className="py-20 sm:py-28">
          <Container>
            <Reveal className="card mx-auto max-w-3xl p-6 sm:p-10">
              <p className="text-eyebrow">How we judge a rent</p>
              <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-title-3">2BHK in {featured.name}</h2>
                <p className="text-footnote text-label-2 num">{featured.stat.count} live listings</p>
              </div>
              <p className="mt-1 text-callout text-label-2">
                Half of these flats ask less than <span className="font-semibold text-label num">{formatINR(featured.stat.median)}</span> a month.
              </p>
              <MarketBar
                className="mt-8"
                median={featured.stat.median}
                p25={featured.stat.p25}
                p75={featured.stat.p75}
                count={featured.stat.count}
              />
              <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-separator pt-6">
                <p className="text-callout text-label-2">The dark band is the typical range; the line is the median.</p>
                <Link href={`/bangalore/rent/${areaSlug(featured.name)}/2bhk`} className="link link-chevron text-callout">See this market</Link>
              </div>
            </Reveal>
          </Container>
        </section>
      )}

      {/* How it works */}
      <section className="bg-surface-2 py-20 sm:py-28">
        <Container>
          <Reveal>
            <h2 className="text-title-1 max-w-2xl">Data, not broker talk.</h2>
          </Reveal>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {PRINCIPLES.map((p, i) => (
              <Reveal key={p.title} delay={i * 70} className="card p-7">
                <h3 className="text-title-3">{p.title}</h3>
                <p className="mt-3 text-label-2">{p.body}</p>
              </Reveal>
            ))}
          </div>
        </Container>
      </section>

      {/* Closing CTA */}
      <section className="py-20 text-center sm:py-28">
        <Container narrow>
          <Reveal>
            <h2 className="text-title-1 text-balance">Got a flat in mind?</h2>
            <p className="mt-4 text-lead text-label-2 text-balance">
              Paste the listing link or type “2BHK HSR 42k”. See the market median, the comparables behind it and cheaper flats nearby.
            </p>
            <Link href="/check" className="btn btn-primary btn-lg mt-10">Check a rent</Link>
          </Reveal>
        </Container>
      </section>
    </>
  );
}
