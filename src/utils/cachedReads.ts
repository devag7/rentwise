import { unstable_cache } from 'next/cache';
import { createPublicClient } from '@/utils/supabase/public';
import { getMarketStats, type MarketStatsMap } from '@/utils/market';
import { getListedAreas, type ListedArea } from '@/utils/listings';

/**
 * Reads every visitor shares, kept in the incremental cache (R2 on Cloudflare)
 * for 30 minutes: listings only change when an import runs. Results must be
 * JSON-serialisable.
 */
const REVALIDATE = 1800;

/** Caches a read, except when it comes back empty: that is an outage, not a city with nothing to let. */
export function cachedUnlessEmpty<T extends object>(key: string, read: () => Promise<T>, empty: T): () => Promise<T> {
    const cached = unstable_cache(async () => {
        const value = await read();
        if (Object.keys(value).length === 0) throw new Error(`${key}: nothing came back`);
        return value;
    }, [key], { revalidate: REVALIDATE, tags: ['listings'] });
    return () => cached().catch(() => empty);
}

export const getCachedMarketStats = cachedUnlessEmpty<MarketStatsMap>(
    'market-stats-all', () => getMarketStats(createPublicClient()), {});

export const getCachedListedAreas = cachedUnlessEmpty<ListedArea[]>(
    'listed-areas-2', () => getListedAreas(createPublicClient()), []);
