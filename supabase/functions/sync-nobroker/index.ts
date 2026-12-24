/// <reference types="jsr:@supabase/functions-js/edge-runtime.d.ts" />
/**
 * sync-nobroker — NoBroker listings via the Apify actor thirdwatch/nobroker-scraper.
 * Port of scripts/apify_sync.ts. Invoked by pg_cron (phase 16) with the service role key.
 *
 * Secrets: APIFY_API_TOKEN.
 *
 * ZERO FAKE DATA (stricter than the old script):
 *   - property_type null when bhk unknown → row skipped (no '2BHK' default)
 *   - size null when carpet area unknown (no 500 default)
 *   - contact_phone / contact_name never stored
 */
import { adminClient, requireServiceRole } from '../_shared/supabase.ts';
import { json } from '../_shared/cors.ts';
import { AreaIndex, upsertListings, imageLoads, inBatches, type ScrapedListing } from '../_shared/listings.ts';
import { runActor } from '../_shared/apify.ts';

const ACTOR = 'thirdwatch~nobroker-scraper';

// Apify free plan: $5 of usage a month. Since 22 Dec 2026 this actor bills
// $1 per 1,000 results, so 2 runs a day x 50 = ~3,100 results (~$3.10) in a
// 31-day month, leaving room for sync-magicbricks on the same account.
const MAX_RESULTS = 50;

const BANGALORE_LOCALITIES = [
    'Indiranagar', 'Koramangala', 'HSR Layout', 'Whitefield', 'Marathahalli',
    'Bellandur', 'Jayanagar', 'BTM Layout', 'Electronic City', 'Banashankari',
    'Sarjapur Road', 'JP Nagar', 'Hebbal', 'Yelahanka', 'Kalyan Nagar', 'Brookefield',
];

// The actor fills maxResults from the first localities it is given, so one big
// list puts ~70% of results in Indiranagar. Rotate 4 localities per run
// (every 12h) so all 16 are covered every 2 days. POST {"slot": n} overrides.
const PER_RUN = 4;
function localitiesForSlot(override?: number): string[] {
    const slots = Math.ceil(BANGALORE_LOCALITIES.length / PER_RUN);
    const slot = Number.isInteger(override) && override! >= 0 && override! < slots
        ? override!
        : Math.floor(Date.now() / (12 * 3600_000)) % slots;
    return BANGALORE_LOCALITIES.slice(slot * PER_RUN, (slot + 1) * PER_RUN);
}

interface ApifyItem {
    listing_id?: string;
    title?: string;
    bhk?: number | string;
    bathrooms?: number;
    carpet_area_sqft?: number;
    price_inr?: number;
    furnishing?: string;
    deposit_inr?: number;
    locality?: string;
    address?: string;
    latitude?: number;
    longitude?: number;
    thumbnail?: string;
    images?: string[];
    url?: string;
}

function propertyType(item: ApifyItem): string | null {
    if (item.title && /\b1\s*-?\s*RK\b/i.test(item.title)) return '1RK';
    const n = typeof item.bhk === 'string' ? parseInt(item.bhk, 10) : item.bhk;
    if (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 9) return `${n}BHK`;
    return null;
}

function furnishing(f?: string): string | null {
    if (!f) return null;
    const s = f.toLowerCase();
    if (s.startsWith('semi')) return 'Semi-Furnished';
    if (s.startsWith('full')) return 'Furnished';
    if (s.startsWith('un')) return 'Unfurnished';
    return f;
}

const validCoord = (lat?: number, lng?: number) =>
    typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) &&
    lat !== 0 && lng !== 0 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

const MAX_PHOTOS = 6;

/** NoBroker serves each photo at _thumbnail/_medium/_large sizes; the bare name 404s. */
const largePhoto = (u: string) =>
    /_(thumbnail|medium|large|original)\.\w+$/.test(u)
        ? u.replace(/_(thumbnail|medium|large|original)(\.\w+)$/, '_large$2')
        : u.replace(/(\.\w+)$/, '_large$1');

/** Photo URLs for a listing, comma-separated. The first is checked; the rest share its pattern. */
async function photosFor(item: ApifyItem): Promise<string> {
    const all = [...new Set((item.images ?? []).filter((u) => typeof u === 'string' && u.startsWith('https://')).map(largePhoto))];
    if (all.length && await imageLoads(all[0])) return all.slice(0, MAX_PHOTOS).join(',');
    // Fall back to the thumbnail (always public), at the larger size when that loads.
    if (!item.thumbnail) return '';
    const large = largePhoto(item.thumbnail);
    return (await imageLoads(large)) ? large : item.thumbnail;
}

function toListing(item: ApifyItem): ScrapedListing | null {
    if (!item.title || !item.price_inr || !item.url) return null;
    const rent = Math.round(item.price_inr);
    if (rent < 3000 || rent > 1000000) return null;
    const type = propertyType(item);
    if (!type) return null;

    const hasCoords = validCoord(item.latitude, item.longitude);
    const areaName = (item.locality || '').trim();
    if (!areaName) return null; // no area → can't be placed in a market

    return {
        external_id: `nobroker-${item.listing_id || item.title.replace(/\s+/g, '').slice(0, 15)}`,
        area_name: areaName,
        address: item.title,
        property_type: type,
        rent,
        size: item.carpet_area_sqft && item.carpet_area_sqft > 50 ? Math.round(item.carpet_area_sqft) : null,
        bathrooms: item.bathrooms && item.bathrooms > 0 && item.bathrooms < 10 ? item.bathrooms : null,
        parking: null, // actor doesn't expose parking; never invent it
        furnishing_status: furnishing(item.furnishing),
        deposit: item.deposit_inr && item.deposit_inr > 0 ? Math.round(item.deposit_inr) : null,
        description: item.address || `Property in ${areaName}`,
        source_url: item.url,
        image_url: '', // filled with checked photo URLs below
        google_maps_link: hasCoords ? `https://www.google.com/maps?q=${item.latitude},${item.longitude}` : '',
        latitude: hasCoords ? item.latitude! : null,
        longitude: hasCoords ? item.longitude! : null,
    };
}

Deno.serve(async (req) => {
    const denied = requireServiceRole(req);
    if (denied) return denied;

    let slotOverride: number | undefined;
    try {
        const b = await req.json();
        if (Number.isInteger(b?.slot)) slotOverride = b.slot;
    } catch {
        // no body
    }
    const localities = localitiesForSlot(slotOverride);

    const input = {
        searchMode: 'rent',
        city: 'Bangalore',
        localities,
        ownerOnly: false,
        maxResults: MAX_RESULTS,
    };

    const run = await runActor<ApifyItem>(ACTOR, input);
    if (!run.ok) return json({ error: run.error, detail: run.detail }, run.status);
    const items = run.items;

    const listings: ScrapedListing[] = [];
    let skipped = 0;
    const withItems: Array<{ l: ScrapedListing; item: ApifyItem }> = [];
    for (const item of items) {
        const l = toListing(item);
        if (l) withItems.push({ l, item });
        else skipped++;
    }
    await inBatches(withItems, 10, async ({ l, item }) => { l.image_url = await photosFor(item); });
    for (const { l } of withItems) listings.push(l);

    try {
        const sb = adminClient();
        const areas = await AreaIndex.load(sb);
        const r = await upsertListings(sb, listings, areas);
        const out = { localities, apify_key: run.key, fetched: items.length, inserted: r.inserted, updated: r.updated, skipped: skipped + r.skipped };
        console.log('[sync-nobroker]', JSON.stringify(out));
        return json(out);
    } catch (e) {
        return json({ error: (e as Error).message }, 500);
    }
});
