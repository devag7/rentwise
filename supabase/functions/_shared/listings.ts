import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

/**
 * Shared listing pipeline helpers for the scraper Edge Functions.
 *
 * ZERO FAKE DATA: callers pass only values actually scraped. Unknown fields
 * stay null. Scraped contact names / phone numbers are personal data we never
 * verified, so they are never stored (always written as null).
 */

export interface ScrapedListing {
    external_id: string;
    area_name: string;
    /** The source filed the listing under this neighbourhood itself: use it as it is. */
    area_exact?: boolean;
    address: string;
    property_type: string; // '1RK' | '1BHK' | '2BHK' | ... — required, never defaulted
    rent: number;
    size: number | null; // carpet / built-up sqft; null when not scraped
    bathrooms: number | null;
    parking: boolean | null;
    furnishing_status: string | null;
    deposit: number | null;
    description: string;
    source_url: string;
    image_url: string;
    google_maps_link: string;
    latitude: number | null;
    longitude: number | null;
    /** Phase 22 columns; written only when the database has them. */
    extra?: ListingExtra;
}

/** Details renters ask about first. Unknown stays null. */
export interface ListingExtra {
    society: string | null;
    maintenance: number | null;
    maintenance_included: boolean | null;
    floor: number | null;
    total_floors: number | null;
    balconies: number | null;
    parking_for: string | null;
    tenants: string[] | null;
    pets_allowed: boolean | null;
    nonveg_allowed: boolean | null;
    gated: boolean | null;
    negotiable: boolean | null;
    available_from: string | null;
    posted_at: string | null;
    amenities: string[] | null;
}

export interface UpsertResult {
    inserted: number;
    updated: number;
    skipped: number;
}

/** Area key: case/space/punctuation-insensitive ("HSR layout" == "Hsr Layout" == "HSR-Layout").
 *  Matches the areas_name_key_uniq index (phase 17). */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** City-level names are not a market; never file listings under them. */
const CITY_NAMES = new Set(['bangalore', 'bengaluru', 'bangaloreurban', 'bengaluruurban']);

/** Scraped "locality" fields are sometimes street addresses, buildings or landmarks.
 *  Mirrors public.is_locality_name (phase 21). */
const NOT_A_LOCALITY = /\b(apartments?|residency|residences|homes?|enclave|hospital|bank|college|nursing|school|bakery|cent(er|re)|tiffen|tiffin|theat(re|er)|road|rd|cross|main|block|temple|villa|heights|towers?|nivas|shelter|serene|interiors|clinic|fitness|station|signal|phase|sector|stage|gate|junction|building|house|flat|bhk|only|near)\b/i;
const looksLikeLocality = (s: string) =>
    !/[0-9,()&#;*']/.test(s) && !NOT_A_LOCALITY.test(s) && s.trim().split(/\s+/).length <= 4 && s.trim().length >= 3;

/** "pulkeshi nagar" / "DINNUR" -> "Pulkeshi Nagar" / "Dinnur"; mixed case ("RT Nagar") is kept. */
const titleCase = (s: string) =>
    s === s.toLowerCase() || s === s.toUpperCase() ? s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : s;

/** "Haralur&#40;3.5bhk&#41;" -> "Haralur(3.5bhk)" */
const decodeEntities = (s: string) =>
    s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&').replace(/&quot;/g, '"');

/** Squared distance in degrees, longitude scaled for Bangalore's latitude. */
const dist2 = (lat1: number, lng1: number, lat2: number, lng2: number) =>
    (lat1 - lat2) ** 2 + ((lng1 - lng2) * Math.cos((lat1 * Math.PI) / 180)) ** 2;
const MAX_KM = 3;

/** All areas loaded once; missing ones are inserted in bulk. Case-insensitive. */
export class AreaIndex {
    private byName = new Map<string, number>();
    private names = new Map<number, string>();
    private centroids: Array<{ area_id: number; latitude: number; longitude: number }> = [];

    private constructor(private sb: SupabaseClient) {}

    static async load(sb: SupabaseClient): Promise<AreaIndex> {
        const idx = new AreaIndex(sb);
        await idx.reload();
        return idx;
    }

    async reload(): Promise<void> {
        const { data, error } = await this.sb.from('areas').select('area_id, name').order('area_id');
        if (error) throw new Error(`areas load failed: ${error.message}`);
        this.byName.clear();
        this.names.clear();
        for (const a of (data ?? []) as Array<{ area_id: number; name: string }>) {
            if (!a.name) continue;
            // Duplicates (pre-phase-17): keep the oldest, canonical row.
            if (!this.byName.has(norm(a.name))) this.byName.set(norm(a.name), a.area_id);
            this.names.set(a.area_id, a.name);
        }
        // Self-heal names scraped in one case ("dinnur") -> "Dinnur". Same key, so no merge needed.
        for (const [id, name] of this.names) {
            const fixed = titleCase(name);
            if (fixed !== name && looksLikeLocality(name)) {
                const { error: e } = await this.sb.from('areas').update({ name: fixed }).eq('area_id', id);
                if (!e) this.names.set(id, fixed);
            }
        }
        // Spelling variants -> real area (phase 21). Optional: older DBs lack the table.
        const aliases = await this.sb.from('area_aliases').select('alias_key, area_id');
        for (const a of (aliases.data ?? []) as Array<{ alias_key: string; area_id: number }>) {
            if (this.names.has(a.area_id)) this.byName.set(a.alias_key, a.area_id);
        }
        const cents = await this.sb.from('area_centroids').select('area_id, latitude, longitude');
        this.centroids = ((cents.data ?? []) as typeof this.centroids).filter((c) => this.names.has(c.area_id));
    }

    /** Real area whose listings centre lies within 3 km of a point. */
    nearest(lat: number | null | undefined, lng: number | null | undefined): string | null {
        if (lat == null || lng == null) return null;
        let best: { id: number; d: number } | null = null;
        for (const c of this.centroids) {
            const d = dist2(lat, lng, c.latitude, c.longitude);
            if (!best || d < best.d) best = { id: c.area_id, d };
        }
        return best && best.d < (MAX_KM / 111) ** 2 ? this.names.get(best.id) ?? null : null;
    }

    get(name: string): number | null {
        return this.byName.get(norm(name)) ?? null;
    }

    /** Known area whose name appears inside free text (longest match), e.g. an address. */
    findIn(text: string): string | null {
        const t = norm(text);
        let best: string | null = null;
        for (const [key, id] of this.byName) {
            if (key.length >= 5 && !CITY_NAMES.has(key) && t.includes(key) && (!best || key.length > norm(best).length)) best = this.names.get(id) ?? null;
        }
        return best;
    }

    /**
     * Canonical area name for a scraped locality, or null if it can't be placed.
     * `title` is the listing title ("2 BHK Flat for Rent In Hongasandra"): when the
     * locality is only the city name, the area after "for Rent In" is used instead.
     */
    resolve(
        locality: string,
        address?: string | null,
        title?: string | null,
        lat?: number | null,
        lng?: number | null,
    ): string | null {
        locality = decodeEntities(locality);
        if (CITY_NAMES.has(norm(locality))) {
            const fromTitle = title?.match(/\bfor\s+rent\s+in\s+(.+?)\s*$/i)?.[1];
            return fromTitle && !CITY_NAMES.has(norm(fromTitle))
                ? this.resolve(fromTitle, address, null, lat, lng)
                : this.nearest(lat, lng);
        }
        const known = this.get(locality);
        if (known != null) return this.names.get(known) ?? null;
        const inside = this.findIn(`${locality} ${address ?? ''}`);
        if (inside) return inside;
        // A building, landmark or street: file it under the nearest real area.
        if (!looksLikeLocality(locality)) return this.nearest(lat, lng);
        return titleCase(locality.trim().replace(/\s+/g, ' '));
    }

    /** The name to file an exact neighbourhood under (known spelling, else tidied). */
    exact(name: string): string | null {
        if (CITY_NAMES.has(norm(name))) return null;
        const id = this.get(name);
        return id != null ? this.nameOf(id) : titleCase(name.trim().replace(/\s+/g, ' '));
    }

    nameOf(id: number): string | null {
        return this.names.get(id) ?? null;
    }

    all(): Array<{ area_id: number; name: string }> {
        return [...this.names].map(([area_id, name]) => ({ area_id, name }));
    }

    /** Insert any names not yet in `areas`. */
    async ensure(names: string[]): Promise<void> {
        const missing = new Map<string, string>();
        for (const n of names) {
            const clean = n.trim().replace(/\s+/g, ' ');
            if (clean && !this.byName.has(norm(clean))) missing.set(norm(clean), clean);
        }
        if (!missing.size) return;
        const rows = [...missing.values()].map((name) => ({ name }));
        const { error } = await this.sb.from('areas').insert(rows);
        if (error) {
            // e.g. a concurrent insert hit a unique constraint — fall back to one by one.
            for (const r of rows) await this.sb.from('areas').insert(r);
        }
        await this.reload();
    }
}

function chunk<T>(arr: T[], size: number): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
    return out;
}

/** True once phase 22 has added the detail columns. Merging deploys this code before anyone runs the migration. */
async function hasDetailColumns(sb: SupabaseClient): Promise<boolean> {
    const { error } = await sb.from('properties').select('society, posted_at').limit(1);
    return !error;
}

/** Columns compared before an update, so an unchanged listing costs no row rewrite of its own. */
const COMPARED = [
    'rent', 'address', 'property_type', 'size', 'bathrooms', 'parking', 'furnishing_status', 'deposit',
    'description', 'source_url', 'image_url', 'latitude', 'longitude',
];
const DETAILS = [
    'society', 'maintenance', 'maintenance_included', 'floor', 'total_floors', 'balconies', 'parking_for', 'tenants',
    'pets_allowed', 'nonveg_allowed', 'gated', 'negotiable', 'available_from', 'posted_at', 'amenities',
];

const same = (a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => v === b[i]);
    // Timestamps come back as "2026-12-24T00:00:00+00:00" for an ISO string with ".000Z".
    if (typeof a === 'string' && typeof b === 'string' && /^\d{4}-\d\d-\d\dT/.test(b)) return Date.parse(a) === Date.parse(b);
    return false;
};

/** Drops nulls, so a page that omits a detail never wipes one we already have. */
const known = (o: object): Record<string, unknown> =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v != null));

/**
 * Upsert scraped listings by external_id.
 * - Existing rows: last_seen_at = now, is_active = true, plus whatever changed
 *   (scraped_at moves only then); contact fields stay empty.
 * - New rows: full insert with last_seen_at = now, is_active = true.
 * external_id is not assumed to be UNIQUE in the DB, so this does a lookup
 * instead of ON CONFLICT.
 */
export async function upsertListings(
    sb: SupabaseClient,
    listings: ScrapedListing[],
    areas: AreaIndex,
): Promise<UpsertResult> {
    const result: UpsertResult = { inserted: 0, updated: 0, skipped: 0 };
    const now = new Date().toISOString();

    // De-duplicate within the batch (last one wins).
    const byId = new Map<string, ScrapedListing>();
    for (const l of listings) byId.set(l.external_id, l);
    result.skipped += listings.length - byId.size;
    const rows = [...byId.values()];
    if (!rows.length) return result;

    // Map scraped localities onto canonical areas; skip ones that can't be placed
    // (street addresses with no known locality inside) instead of creating junk areas.
    for (const r of rows) {
        // The scrapers put the street address in `description` and the listing title in `address`.
        const resolved = (r.area_exact ? areas.exact(r.area_name) : null) ?? areas.resolve(r.area_name, r.description, r.address, r.latitude, r.longitude);
        r.area_name = resolved ?? '';
    }
    await areas.ensure(rows.map((r) => r.area_name).filter(Boolean));

    const details = rows.some((r) => r.extra) && await hasDetailColumns(sb);
    const extra = (l: ScrapedListing) => (details && l.extra ? known(l.extra) : {});

    type Row = { external_id: string; is_active: boolean } & Record<string, unknown>;
    const existing = new Map<string, Row>();
    const columns = ['external_id', 'is_active', 'area_id', ...COMPARED, ...(details ? DETAILS : [])].join(', ');
    for (const ids of chunk(rows.map((r) => r.external_id), 150)) {
        const { data, error } = await sb.from('properties').select(columns).in('external_id', ids);
        if (error) throw new Error(`properties lookup failed: ${error.message}`);
        for (const d of (data ?? []) as unknown as Row[]) existing.set(d.external_id, d);
    }

    const toInsert: Record<string, unknown>[] = [];
    const toUpdate: ScrapedListing[] = [];
    for (const l of rows) {
        const areaId = l.area_name ? areas.get(l.area_name) : null;
        if (!areaId) {
            result.skipped++;
            continue;
        }
        if (existing.has(l.external_id)) {
            toUpdate.push(l);
            continue;
        }
        toInsert.push({
            area_id: areaId,
            address: l.address,
            property_type: l.property_type,
            rent: l.rent,
            size: l.size,
            bathrooms: l.bathrooms,
            parking: l.parking,
            furnishing_status: l.furnishing_status,
            deposit: l.deposit,
            description: l.description,
            source: 'scraped',
            source_url: l.source_url,
            contact_name: null,
            contact_phone: null,
            external_id: l.external_id,
            scraped_at: now,
            image_url: l.image_url,
            google_maps_link: l.google_maps_link,
            latitude: l.latitude,
            longitude: l.longitude,
            landlord_id: null,
            last_seen_at: now,
            is_active: true,
            ...extra(l),
        });
    }

    for (const batch of chunk(toInsert, 100)) {
        const { error } = await sb.from('properties').insert(batch);
        if (!error) {
            result.inserted += batch.length;
            continue;
        }
        console.warn(`[upsert] batch insert failed (${error.message}); retrying row by row`);
        for (const row of batch) {
            const { error: e } = await sb.from('properties').insert(row);
            if (e) {
                result.skipped++;
                console.warn(`[upsert] ${row.external_id}: ${e.message}`);
            } else result.inserted++;
        }
    }

    // Most listings are unchanged from one read to the next: one statement marks
    // them all as seen, and only real changes are written one by one.
    const unchanged: string[] = [];
    const changed: Array<{ id: string; patch: Record<string, unknown> }> = [];
    for (const l of toUpdate) {
        const row = existing.get(l.external_id)!;
        const next: Record<string, unknown> = {
            ...known({
                // Re-file under the canonical area on every read (self-heals old rows).
                area_id: areas.get(l.area_name), rent: l.rent, address: l.address, property_type: l.property_type,
                size: l.size, bathrooms: l.bathrooms, parking: l.parking, furnishing_status: l.furnishing_status,
                deposit: l.deposit, description: l.description,
                // The page address holds the rent, so it changes with it; the old one still opens.
                source_url: l.source_url || null, image_url: l.image_url || null,
                latitude: l.latitude, longitude: l.longitude,
            }),
            ...extra(l),
        };
        const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => !same(row[k], v)));
        if (Object.keys(patch).length) changed.push({ id: l.external_id, patch });
        else unchanged.push(l.external_id);
    }
    for (const ids of chunk(unchanged, 150)) {
        const { error } = await sb.from('properties').update({ last_seen_at: now, is_active: true }).in('external_id', ids);
        if (error) {
            result.skipped += ids.length;
            console.warn(`[upsert] mark seen: ${error.message}`);
        } else result.updated += ids.length;
    }
    for (const batch of chunk(changed, 10)) {
        await Promise.all(batch.map(async ({ id, patch }) => {
            const { error } = await sb.from('properties')
                .update({ ...patch, scraped_at: now, last_seen_at: now, is_active: true, contact_name: null, contact_phone: null })
                .eq('external_id', id);
            if (error) {
                result.skipped++;
                console.warn(`[upsert] update ${id}: ${error.message}`);
            } else result.updated++;
        }));
    }

    return result;
}

/** Single-listing convenience wrapper around upsertListings. */
export function upsertListing(sb: SupabaseClient, listing: ScrapedListing, areas: AreaIndex): Promise<UpsertResult> {
    return upsertListings(sb, [listing], areas);
}

/** True when an image URL loads (HEAD 200 with an image content type). */
export async function imageLoads(url: string): Promise<boolean> {
    try {
        const r = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
        return r.ok && (r.headers.get('content-type') ?? 'image/').startsWith('image/');
    } catch {
        return false;
    }
}

/** Runs `fn` over items, `size` at a time. */
export async function inBatches<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
    for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}
