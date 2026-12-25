import { cache } from 'react';
import { createPublicClient } from '@/utils/supabase/public';
import { getMarketStats } from '@/utils/market';
import { getListedAreas } from '@/utils/listings';

/** Reads every visitor shares, once per page. `keptFetch` keeps the answers between visits. */
export const getCachedMarketStats = cache(() => getMarketStats(createPublicClient()));
export const getCachedListedAreas = cache(() => getListedAreas(createPublicClient()));
