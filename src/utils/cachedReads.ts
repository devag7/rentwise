import { cache } from 'react';
import { createPublicClient } from '@/utils/supabase/public';
import { getMarketStats } from '@/utils/market';
import { getAreas, getListedAreas, type ListedArea } from '@/utils/listings';
import { rentAreas } from '@/utils/rentAreas';

/** Reads every visitor shares, once per page. `keptFetch` keeps the answers between visits. */
export const getCachedMarketStats = cache(() => getMarketStats(createPublicClient()));
export const getCachedListedAreas = cache(() => getListedAreas(createPublicClient()));

/** Every real area of the city, with how many flats it has now, which can be none. */
export const getSearchAreas = cache(async (): Promise<ListedArea[]> => {
    const [listed, all] = await Promise.all([getCachedListedAreas(), getAreas(createPublicClient())]);
    const have = new Set(listed.map((a) => a.area_id));
    return [...listed, ...rentAreas(all).filter((a) => !have.has(a.area_id)).map((a) => ({ ...a, flats: 0 }))]
        .sort((a, b) => a.name.localeCompare(b.name));
});
