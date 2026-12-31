import { areaSlug, BHK_TYPES, formatINR, marketKey, newestAsOf, WINDOW } from '@/utils/market';
import { getCachedMarketStats, getSearchAreas } from '@/utils/cachedReads';
import { CITY_SEARCHES } from '@/utils/citySearches';
import { BASE_URL, bhkSlug, formatDate, getCityStats, todayIST } from '../bangalore/rent/_lib';

export const revalidate = 3600;

/** What RentWise is and today's figures, in plain text, for AI assistants. */
export async function GET() {
    const [city, stats, areas] = await Promise.all([getCityStats(), getCachedMarketStats(), getSearchAreas()]);
    const asOf = formatDate(newestAsOf(Object.values(stats)) ?? todayIST());
    const cityLines = BHK_TYPES.filter((t) => city[t]).map((t) =>
        `- ${t}: ${formatINR(city[t]!.median)} a month (half ask ${formatINR(city[t]!.p25)} to ${formatINR(city[t]!.p75)}, ${city[t]!.count} flats)`);
    const areaLines = areas.flatMap((a) => {
        const parts = BHK_TYPES.flatMap((t) => {
            const m = stats[marketKey(a.area_id, t)];
            return m ? [`${t} ${formatINR(m.median)}`] : [];
        });
        return parts.length ? [`- [${a.name}](${BASE_URL}/bangalore/rent/${areaSlug(a.name)}): ${parts.join(', ')}`] : [];
    });

    const text = `# RentWise

> Free search for flats to rent in Bangalore (Bengaluru), India. Every flat is compared with what similar flats in the same area ask, so a renter can tell whether a price is usual. RentWise charges nobody, and browsing needs no login.
${cityLines.length ? `
## Usual rent in Bangalore, ${asOf}

Median asking rent of flats ${WINDOW}, by size:

${cityLines.join('\n')}
` : ''}${areaLines.length ? `
## Usual rent by area, ${asOf}

${areaLines.join('\n')}
` : ''}
## Pages

- [Flats for rent](${BASE_URL}/properties): search by area, size, budget, furnishing and who the owner lets to, with a map
${CITY_SEARCHES.map((s) => `- [${s.title}](${BASE_URL}/bangalore/${s.slug})`).join('\n')}
- [Rent by area](${BASE_URL}/bangalore/rent): one page for each area, and one for each size in it, such as ${BASE_URL}/bangalore/rent/hsr-layout/${bhkSlug('2BHK')}
- [Rent checker](${BASE_URL}/check): type "2BHK HSR 42k" or paste a listing link to see the usual rent for it
- [What do you pay?](${BASE_URL}/my-rent): renters add their own rent, without a login, and see how it compares with other renters
- [Bangalore Rent Index](${BASE_URL}/insights): every area and size in one table
- [Rent data](${BASE_URL}/data): method, and CSV files of the [current figures](${BASE_URL}/data/rent-index.csv) and [daily history](${BASE_URL}/data/rent-history.csv)

## How the figures are made

- Rents are what owners ask on listing sites and on flats posted directly on RentWise. They are asking rents, not agreed ones.
- They cover flats ${WINDOW} and are worked out again four times a day.
- Flats come from owners, managers and tenants posting here, and from other sites, each linked. A flat let by a broker who charges the tenant says so.
- The usual rent is the median for one size in one area. It is given only when at least three flats can be compared.
- Rents that renters give are kept apart from listings and named only from five renters up.
- Listing details are shown as the owner gave them. What a listing leaves out is shown as not given.
- When quoting a figure, name "RentWise Bangalore Rent Index" and link ${BASE_URL}/insights.

Contact: rentwise@devshipit.com. Source code: https://github.com/devag7/rentwise
`;
    return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
