import Link from 'next/link';
import HeroSearch, { type HeroArea, type Usual } from '@/components/home/HeroSearch';
import BudgetWall, { type WallArea } from '@/components/home/BudgetWall';
import Container from '@/components/ui/Container';
import PropertyCard from '@/components/PropertyCard';
import { BHK_TYPES, areaSlug, marketKey } from '@/utils/market';
import { getCachedMarketStats, getSearchAreas } from '@/utils/cachedReads';
import { parseFilters } from '@/utils/flatFilters';
import { searchFlats } from '@/utils/flats';

export const revalidate = 1800;

// The home page had no canonical (every other indexable page sets its own); the root layout's metadataBase makes this absolute.
export const metadata = { alternates: { canonical: '/' } };

/** Flats well under the usual rent, with photos. */
const BELOW_USUAL = parseFilters((k) => ({ verdict: 'under', photos: 'true' })[k]);

export default async function Home() {
  const [stats, listed, below] = await Promise.all([getCachedMarketStats(), getSearchAreas(), searchFlats(BELOW_USUAL)]);

  // Areas with flats now, or with enough lately to know what they rent for.
  const areas: HeroArea[] = listed.filter((a) => a.flats > 0 || BHK_TYPES.some((t) => stats[marketKey(a.area_id, t)])).map((a) => ({
    id: a.area_id,
    name: a.name,
    usual: Object.fromEntries(BHK_TYPES.flatMap((size) => {
      const m = stats[marketKey(a.area_id, size)];
      return m ? [[size, [m.median, m.p25 ?? null, m.p75 ?? null, m.count] satisfies Usual]] : [];
    })),
  }));
  const busiest = areas.filter((a) => a.usual['2BHK']).sort((a, b) => b.usual['2BHK'][3] - a.usual['2BHK'][3])[0];
  const wall: WallArea[] = areas
    .filter((a) => areaSlug(a.name) && Object.keys(a.usual).length > 0)
    .map((a) => ({ name: a.name, slug: areaSlug(a.name), usual: Object.fromEntries(Object.entries(a.usual).map(([size, u]) => [size, u[0]])) }));

  // One flat per building and at most two per area, so the row shows the city and not one agent's upload.
  const seen = new Map<string, number>();
  const varied = (flats: typeof below.flats) => flats.filter((p) => {
    const once = (key: string, max: number) => { const n = seen.get(key) ?? 0; seen.set(key, n + 1); return n < max; };
    return once(`b:${p.society ?? p.source_url ?? p.address}`, 1) && once(`a:${p.area_id}`, 2);
  }).slice(0, 8);
  const deals = varied(below.flats);
  // With few bargains, still show what there is.
  const now = deals.length >= 4 ? [] : varied((await searchFlats(parseFilters(() => null))).flats);

  return (
    <>
      <section className="pb-14 pt-20 sm:pb-20 sm:pt-24">
        <Container>
          <HeroSearch areas={areas} start={busiest ? { area: busiest.id, size: '2BHK' } : null}>
            <h1 className="text-display text-balance">Flats for rent in Bangalore, with the usual rent on each</h1>
            <p className="mt-4 max-w-xl text-lead text-label-2">
              See what similar flats nearby rent for before you call the owner.
            </p>
          </HeroSearch>
        </Container>
      </section>

      {now.length > 0 && (
        <section className="pb-16 sm:pb-24" aria-labelledby="now-heading">
          <Container>
            <h2 id="now-heading" className="text-title-1">To let now</h2>
            <Link href="/properties" className="link mt-3 inline-block">See all flats</Link>
            <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {now.map((p) => <li key={p.property_id}><PropertyCard property={p} /></li>)}
            </ul>
          </Container>
        </section>
      )}

      {deals.length > 0 && (
        <section className="pb-16 sm:pb-24" aria-labelledby="below-heading">
          <Container>
            <h2 id="below-heading" className="text-title-1">Below the usual rent today</h2>
            <p className="mt-2 max-w-xl text-label-2">
              Real photos, and at least 5% less than similar flats in the same area.
            </p>
            <Link href="/properties?verdict=under" className="link mt-3 inline-block">See all below usual rent</Link>
          </Container>
          <ul className="scrollbar-hide mt-5 flex snap-x snap-proximity gap-4 overflow-x-auto pb-3 pt-1 [--edge:max(1rem,calc((100vw-80rem)/2+1.5rem))] px-(--edge) scroll-px-(--edge) sm:gap-5 sm:max-xl:[--edge:1.5rem]">
            {deals.map((p, i) => (
              <li key={p.property_id} className="w-[17.5rem] shrink-0 snap-start sm:w-[19rem]"><PropertyCard property={p} priority={i < 2} /></li>
            ))}
          </ul>
        </section>
      )}

      {wall.length > 0 && (
        <section className="bg-surface-2 py-16 sm:py-24" aria-labelledby="wall-heading">
          <Container>
            <h2 id="wall-heading" className="text-title-1 text-balance">Where your budget is enough</h2>
            <p className="mt-2 max-w-xl text-label-2">Move the slider. An area turns yellow when its usual rent fits.</p>
            <BudgetWall areas={wall} />
          </Container>
        </section>
      )}

      <section className="py-16 sm:py-24" aria-labelledby="check-heading">
        <Container>
          <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <div>
              <h2 id="check-heading" className="text-title-1 text-balance">Already have a flat in mind?</h2>
              <p className="mt-2 max-w-xl text-label-2">Type its size, area and rent, or paste its link. You get the usual rent there and cheaper flats nearby.</p>
              <form action="/check" method="get" className="mt-6 max-w-xl">
                <label className="field-label" htmlFor="home-check">The flat</label>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <input id="home-check" name="q" required maxLength={300} placeholder="2BHK HSR Layout 42000" className="field min-h-[52px] min-w-0 flex-1" />
                  <button type="submit" className="btn btn-secondary btn-lg">Check the rent</button>
                </div>
              </form>
            </div>
            <div>
              <h2 className="text-title-3">How a price is judged</h2>
              <dl className="mt-4 space-y-5 text-callout">
                <div>
                  <dt className="font-semibold">Compared with real flats</dt>
                  <dd className="mt-0.5 text-label-2">Same size, same area, listed in the last 90 days. With fewer than three to compare, we say so and give no verdict.</dd>
                </div>
                <div>
                  <dt className="font-semibold">Taken down when it&apos;s gone</dt>
                  <dd className="mt-0.5 text-label-2">Each flat is checked against its own listing. One that disappears there disappears here too.</dd>
                </div>
                <div>
                  <dt className="font-semibold">Missing details stay missing</dt>
                  <dd className="mt-0.5 text-label-2">If the owner didn&apos;t give the deposit or the size, you see that it isn&apos;t given.</dd>
                </div>
                <div>
                  <dt className="font-semibold">A broker&apos;s fee is named</dt>
                  <dd className="mt-0.5 text-label-2">When a flat is let by a broker who charges you, it says so on the flat before you open it.</dd>
                </div>
              </dl>
            </div>
          </div>
        </Container>
      </section>

      <section className="pb-16 sm:pb-20" aria-labelledby="mine-heading">
        <Container>
          <div className="flex flex-col items-start gap-6 border-t border-separator pt-12 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="mine-heading" className="text-title-2">What do you pay?</h2>
              <p className="mt-1.5 max-w-lg text-label-2">Add your area, flat size and rent. You get back a card that shows how it compares with other renters. No login.</p>
            </div>
            <Link href="/my-rent" className="btn btn-secondary btn-lg shrink-0">Compare my rent</Link>
          </div>
        </Container>
      </section>

      <section className="pb-20 sm:pb-28" aria-labelledby="owner-heading">
        <Container>
          <div className="flex flex-col items-start gap-6 rounded-[var(--radius-panel)] bg-surface-2 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-10">
            <div>
              <h2 id="owner-heading" className="text-title-2">Have a flat to let?</h2>
              <p className="mt-1.5 max-w-lg text-label-2">List it free. Tenants write to you directly, and nobody takes a month&apos;s rent as brokerage.</p>
              <p className="mt-3 text-callout"><Link href="/leaving-your-flat" className="link">Moving out? Post it for the next tenant</Link></p>
            </div>
            <Link href="/list-your-flat" className="btn btn-primary btn-lg shrink-0">List your flat</Link>
          </div>
        </Container>
      </section>
    </>
  );
}
