/// <reference types="jsr:@supabase/functions-js/edge-runtime.d.ts" />
/**
 * sync-nobroker — reads NoBroker's public rent pages directly, a few per run.
 * Free, unlike the Apify actor it replaces, and each listing comes with all its
 * photos and the details renters ask about (parsing: _shared/nobroker.ts).
 *
 * Each run, called hourly by pg_cron (phase 22):
 *   1. reads PAGES_PER_RUN area pages (26 listings each), so every area's first
 *      three pages are read about once a day;
 *   2. opens the pages of a few live listings not seen for two days and takes
 *      down the ones NoBroker says are let.
 *
 * Polite by design: only pages robots.txt allows, one at a time with a pause,
 * under a User-Agent that says who we are. If NoBroker refuses, the run stops
 * and, twice a day, falls back to the Apify actor (needs APIFY_API_TOKEN).
 *
 * ZERO FAKE DATA: unknown fields stay null; contact names, phone numbers and
 * owner-written descriptions are never stored.
 */
import { adminClient, requireServiceRole } from '../_shared/supabase.ts';
import { json } from '../_shared/cors.ts';
import { AreaIndex, upsertListings, imageLoads, inBatches, type ScrapedListing } from '../_shared/listings.ts';
import { runActor } from '../_shared/apify.ts';
import {
    NOBROKER, areaPageUrl, detailStatus, listingObjects, pageAt, pageData, toListing as fromPage, type PageRef,
} from '../_shared/nobroker.ts';

const PAGES_PER_RUN = 8;
const PAGES_PER_AREA = 3;
const CHECKS_PER_RUN = 12;
const PAUSE_MS = 1200;
const UNSEEN_DAYS = 2;
const USER_AGENT = 'RentWiseBot/1.0 (+https://rentwise.devshipit.com; rentwise@devshipit.com)';

const pause = () => new Promise((r) => setTimeout(r, PAUSE_MS));

/** The page's HTML, or null when NoBroker refuses or fails. */
async function page(url: string): Promise<string | null> {
    try {
        const res = await fetch(url, {
            headers: { 'User-Agent': USER_AGENT, Accept: 'text/html', 'Accept-Language': 'en-IN,en;q=0.9' },
            signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) {
            console.warn(`[sync-nobroker] ${res.status} ${url}`);
            await res.body?.cancel();
            return null;
        }
        return await res.text();
    } catch (e) {
        console.warn(`[sync-nobroker] ${(e as Error).message} ${url}`);
        return null;
    }
}

/** Reads `count` area pages starting at `from`; stops at the second refusal in a row. */
async function readPages(from: number, count: number) {
    const listings: ScrapedListing[] = [];
    const read: string[] = [];
    let found = 0;
    let refusals = 0;
    for (let i = 0; i < count && refusals < 2; i++) {
        if (i) await pause();
        const ref: PageRef = pageAt(from + i, PAGES_PER_AREA);
        const html = await page(areaPageUrl(ref));
        const objects = html ? listingObjects(pageData(html)) : [];
        if (!objects.length) {
            // Small areas have no third page; only an empty first page means trouble.
            if (!html || ref.page === 1) refusals++;
            continue;
        }
        refusals = 0;
        found += objects.length;
        read.push(`${ref.slug}:${ref.page}`);
        for (const o of objects) {
            const l = fromPage(o, ref.area);
            if (l) listings.push(l);
        }
    }
    return { listings, read, found };
}

/** Opens live listings nobody has seen for a while, oldest first, and takes down the ones that are let. */
async function checkUnseen(sb: ReturnType<typeof adminClient>, count: number) {
    const out = { checked: 0, let: 0 };
    if (count <= 0) return out;
    const { data, error } = await sb.from('properties')
        .select('property_id, external_id, source_url')
        .eq('is_active', true).eq('source', 'scraped').like('external_id', 'nobroker-%')
        .lt('last_seen_at', new Date(Date.now() - UNSEEN_DAYS * 86_400_000).toISOString())
        .order('last_seen_at', { ascending: true })
        .limit(count);
    if (error) {
        console.warn(`[sync-nobroker] unseen: ${error.message}`);
        return out;
    }
    const gone: number[] = [];
    const seen: number[] = [];
    for (const r of (data ?? []) as Array<{ property_id: number; external_id: string; source_url: string | null }>) {
        if (!r.source_url?.startsWith(`${NOBROKER}/property/`)) continue;
        await pause();
        const html = await page(r.source_url);
        if (html == null) break;
        out.checked++;
        const listed = detailStatus(html, r.external_id.replace('nobroker-', ''));
        if (listed === false) gone.push(r.property_id);
        else if (listed) seen.push(r.property_id);
    }
    if (gone.length) await sb.from('properties').update({ is_active: false }).in('property_id', gone);
    if (seen.length) await sb.from('properties').update({ last_seen_at: new Date().toISOString() }).in('property_id', seen);
    out.let = gone.length;
    return out;
}

// ─── Fallback: the Apify actor ─────────────────────────────────────────────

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

/**
 * Photo URLs for a listing, comma-separated. The actor gives only the names of
 * the originals; the large size has the same name for about half the listings,
 * so it is checked, and the originals (which always load) are used otherwise.
 */
async function photosFor(item: ApifyItem): Promise<string> {
    const all = [...new Set((item.images ?? []).filter((u) => typeof u === 'string' && u.startsWith('https://')))].slice(0, MAX_PHOTOS);
    if (!all.length) return item.thumbnail ?? '';
    const large = all.map(largePhoto);
    return (await imageLoads(large[0]) ? large : all).join(',');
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

async function viaApify(slotOverride?: number): Promise<{ listings: ScrapedListing[]; note: Record<string, unknown> }> {
    const localities = localitiesForSlot(slotOverride);
    const run = await runActor<ApifyItem>(
        ACTOR, { searchMode: 'rent', city: 'Bangalore', localities, ownerOnly: false, maxResults: MAX_RESULTS }, 5,
    );
    if (!run.ok) return { listings: [], note: { apify_error: run.error, detail: run.detail } };
    const withItems = run.items.flatMap((item) => {
        const l = toListing(item);
        return l ? [{ l, item }] : [];
    });
    await inBatches(withItems, 10, async ({ l, item }) => { l.image_url = await photosFor(item); });
    return { listings: withItems.map((x) => x.l), note: { localities, apify_key: run.key, fetched: run.items.length } };
}

/**
 * Body (all optional): {"from": n} first page index, {"pages": n} up to 25,
 * {"checks": n} up to 40, {"apify": true} to use the actor now.
 */
Deno.serve(async (req) => {
    const denied = requireServiceRole(req);
    if (denied) return denied;

    let body: { from?: number; pages?: number; checks?: number; slot?: number; apify?: boolean } = {};
    try {
        body = (await req.json()) ?? {};
    } catch {
        // no body
    }
    const int = (v: unknown, fallback: number, max: number) =>
        Number.isInteger(v) && (v as number) >= 0 ? Math.min(v as number, max) : fallback;
    const pages = int(body.pages, PAGES_PER_RUN, 25);
    const from = int(body.from, Math.floor(Date.now() / 3_600_000) * PAGES_PER_RUN, Number.MAX_SAFE_INTEGER);

    try {
        const sb = adminClient();
        let result: { listings: ScrapedListing[]; note: Record<string, unknown> };
        let direct = false;
        if (body.apify) result = await viaApify(body.slot);
        else {
            const r = await readPages(from, pages);
            direct = r.listings.length > 0;
            result = { listings: r.listings, note: { pages: r.read, found: r.found } };
            // Refused: use the actor, but only at 06:00 and 18:00 IST so its small free credit lasts.
            if (!direct && [0, 12].includes(new Date().getUTCHours())) {
                const f = await viaApify(body.slot);
                result = { listings: f.listings, note: { ...result.note, ...f.note } };
            }
        }

        const r = result.listings.length
            ? await upsertListings(sb, result.listings, await AreaIndex.load(sb))
            : { inserted: 0, updated: 0, skipped: 0 };
        const unseen = direct ? await checkUnseen(sb, int(body.checks, CHECKS_PER_RUN, 40)) : { checked: 0, let: 0 };
        const out = { ...result.note, ...r, checked: unseen.checked, taken_down: unseen.let };
        console.log('[sync-nobroker]', JSON.stringify(out));
        return json(out, result.listings.length ? 200 : 502);
    } catch (e) {
        return json({ error: (e as Error).message }, 500);
    }
});
