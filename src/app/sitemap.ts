import type { MetadataRoute } from 'next';
import { createPublicClient, hasSupabaseEnv } from '@/utils/supabase/public';
import { fetchAllRows, getMarketStats, marketKey, areaSlug, BHK_TYPES, MIN_COMPS } from '@/utils/market';
import { getAreas, queryActive } from '@/utils/listings';
import { CITY_SEARCHES } from '@/utils/citySearches';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://rentwise.devshipit.com';

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
    const staticRoutes: MetadataRoute.Sitemap = [
        { url: BASE_URL, changeFrequency: 'daily', priority: 1 },
        { url: `${BASE_URL}/properties`, changeFrequency: 'hourly', priority: 0.9 },
        { url: `${BASE_URL}/check`, changeFrequency: 'weekly', priority: 0.9 },
        { url: `${BASE_URL}/my-rent`, changeFrequency: 'weekly', priority: 0.8 },
        { url: `${BASE_URL}/bangalore/rent`, changeFrequency: 'daily', priority: 0.9 },
        { url: `${BASE_URL}/insights`, changeFrequency: 'daily', priority: 0.8 },
        { url: `${BASE_URL}/list-your-flat`, changeFrequency: 'monthly', priority: 0.8 },
        { url: `${BASE_URL}/list-your-flat/sheet`, changeFrequency: 'monthly', priority: 0.7 },
        { url: `${BASE_URL}/leaving-your-flat`, changeFrequency: 'monthly', priority: 0.7 },
        { url: `${BASE_URL}/data`, changeFrequency: 'daily', priority: 0.6 },
        ...CITY_SEARCHES.map((s) => ({ url: `${BASE_URL}/bangalore/${s.slug}`, changeFrequency: 'daily' as const, priority: 0.9 })),
    ];

    if (!hasSupabaseEnv()) return staticRoutes;

    // A failed read throws: the saved sitemap stays up, not one with eight pages.
    // Cookie-less client: sitemap only needs public data and may run
    // outside a request scope (e.g. at build time).
    const supabase = createPublicClient();
    // Flats without a photo say little, so they aren't offered to search engines.
    const [stats, areas, flats] = await Promise.all([
        getMarketStats(supabase),
        getAreas(supabase),
        fetchAllRows<{ property_id: number; scraped_at: string | null }>((from, to) => queryActive((activeOnly) => {
            let q = supabase.from('properties').select('property_id, scraped_at').like('image_url', 'http%');
            if (activeOnly) q = q.eq('is_active', true);
            return q.order('property_id', { ascending: false }).range(from, to);
        })),
    ]);

    // Area + area/BHK pages, only for markets that actually exist.
    const marketRoutes: MetadataRoute.Sitemap = [];
    const seen = new Set<string>();
    for (const a of areas) {
        const slug = areaSlug(a.name);
        // Area pages resolve a slug to the first matching area, so skip duplicates.
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);
        // Only pages that are indexable: an area/BHK page with fewer than MIN_COMPS
        // listings sets noindex, so listing it here makes Search Console report it.
        const bhks = BHK_TYPES.filter(t => (stats[marketKey(a.area_id, t)]?.count ?? 0) >= MIN_COMPS);
        if (bhks.length === 0) continue;
        marketRoutes.push({ url: `${BASE_URL}/bangalore/rent/${slug}`, changeFrequency: 'daily', priority: 0.8 });
        for (const t of bhks) {
            marketRoutes.push({ url: `${BASE_URL}/bangalore/rent/${slug}/${t.toLowerCase()}`, changeFrequency: 'daily', priority: 0.8 });
        }
    }

    const propertyRoutes: MetadataRoute.Sitemap = flats.map((p) => ({
        url: `${BASE_URL}/properties/${p.property_id}`,
        lastModified: p.scraped_at ? new Date(p.scraped_at) : undefined,
        changeFrequency: 'daily',
        priority: 0.7,
    }));

    return [...staticRoutes, ...marketRoutes, ...propertyRoutes];
}
