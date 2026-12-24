import { unstable_cache } from 'next/cache';
import { createPublicClient } from '@/utils/supabase/public';
import { getMarketStats, getActiveListingCount, type MarketStatsMap } from '@/utils/market';
import { getHiddenPropertyIds } from '@/utils/reports';
import { getListedAreas } from '@/utils/listings';

/**
 * Shared, cookie-less reads for /properties, cached in the incremental cache
 * (R2 on Cloudflare). /properties is rendered per request because of its
 * filters, so without this every visit (and every crawler hit on a filter or
 * page URL) re-ran the market-wide aggregation, the active-area scan, the
 * report counts and the active count against Postgres. Listings only change
 * at the twice-daily syncs, so 30 minutes is fresh enough.
 *
 * Results must be JSON-serialisable: Sets are returned as arrays.
 */
const REVALIDATE = 1800;

export const getCachedMarketStats = unstable_cache(
    async (): Promise<MarketStatsMap> => getMarketStats(createPublicClient()),
    ['market-stats-all'],
    { revalidate: REVALIDATE, tags: ['listings'] }
);

export const getCachedHiddenPropertyIds = unstable_cache(
    async (): Promise<number[]> => [...(await getHiddenPropertyIds(createPublicClient()))],
    ['hidden-property-ids'],
    { revalidate: REVALIDATE, tags: ['listings'] }
);

export const getCachedListedAreas = unstable_cache(
    async () => getListedAreas(createPublicClient()),
    ['listed-areas'],
    { revalidate: REVALIDATE, tags: ['listings'] }
);

export const getCachedActiveListingCount = unstable_cache(
    async (): Promise<number> => getActiveListingCount(createPublicClient()),
    ['active-listing-count'],
    { revalidate: REVALIDATE, tags: ['listings'] }
);
