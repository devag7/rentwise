/**
 * Reads NoBroker's public rent pages (the ones its robots.txt allows) and turns
 * them into listings. Pure functions, no Deno or network use, so they are unit
 * tested in tests/unit/nobroker.test.ts.
 *
 * Each area page ("/flats-for-rent-in-koramangala_bangalore", then "-page-2",
 * "-page-3"...) is server-rendered with the full data of its 26 listings inside
 * the `self.__next_f.push([1,"..."])` scripts. A listing's own page carries the
 * same object plus `active` / `state`, which say whether it is still to let.
 *
 * ZERO FAKE DATA: a field that isn't on the page stays null. Owner names, phone
 * numbers and owner-written descriptions are never read out of it.
 */
import type { ScrapedListing } from './listings.ts';

export const NOBROKER = 'https://www.nobroker.in';

/** Areas read in turn: [slug on NoBroker, name on RentWise]. Busiest markets first. */
export const NOBROKER_AREAS: ReadonlyArray<readonly [slug: string, name: string]> = [
    ['whitefield', 'Whitefield'], ['marathahalli', 'Marathahalli'], ['electronic_city', 'Electronic City'],
    ['hsr_layout', 'HSR Layout'], ['koramangala', 'Koramangala'], ['indira_nagar', 'Indiranagar'],
    ['bellandur', 'Bellandur'], ['btm_layout', 'BTM Layout'], ['sarjapur', 'Sarjapur'],
    ['j_p_nagar', 'JP Nagar'], ['jayanagar', 'Jayanagar'], ['hebbal', 'Hebbal'],
    ['banashankari', 'Banashankari'], ['yelahanka', 'Yelahanka'], ['kalyan_nagar', 'Kalyan Nagar'],
    ['brookefield', 'Brookefield'], ['r_t_nagar', 'RT Nagar'], ['kundalahalli_brookefield', 'Kundalahalli'],
    ['mahadevapura', 'Mahadevapura'], ['k_r_puram', 'KR Puram'], ['c_v_raman_nagar', 'CV Raman Nagar'],
    ['domlur_layout', 'Domlur'], ['ulsoor', 'Halasuru'], ['rajajinagar', 'Rajajinagar'],
    ['malleswaram', 'Malleshwaram'], ['vijayanagar', 'Vijayanagar'], ['basavanagudi', 'Basavanagudi'],
    ['kengeri', 'Kengeri'], ['yeshwanthpur', 'Yeshwanthpur'], ['nagarbhavi', 'Nagarbhavi'],
    ['hennur', 'Hennur'], ['thanisandra', 'Thanisandra'], ['hbr_layout', 'HBR Layout'],
    ['kammanahalli', 'Kammanahalli'], ['banaswadi', 'Banaswadi'], ['ramamurthy_nagar', 'Ramamurthy Nagar'],
    ['hoodi', 'Hoodi'], ['kadugodi', 'Kadugodi'], ['harlur', 'Haralur'], ['kasavanahalli', 'Kasavanahalli'],
    ['varthur', 'Varthur'], ['panathur', 'Panathur'], ['kadubeesanahalli', 'Kadubeesanahalli'],
    ['munnekollal', 'Munnekollal'], ['doddanekkundi', 'Doddanekundi'], ['kaggadasapura', 'Kaggadasapura'],
    ['murugeshpalya', 'Murugeshpalya'], ['ejipura', 'Ejipura'], ['bommanahalli', 'Bommanahalli'],
    ['begur', 'Begur'], ['hongasandra', 'Hongasandra'], ['arakere', 'Arekere'], ['hulimavu', 'Hulimavu'],
    ['gottigere', 'Gottigere'], ['bannerghatta_road', 'Bannerghatta Road'], ['kanakapura_road', 'Kanakapura Road'],
    ['rr_nagar', 'Rajarajeshwari Nagar'], ['sahakara_nagar', 'Sahakar Nagar'], ['jakkur', 'Jakkur'],
    ['vidyaranyapura', 'Vidyaranyapura'], ['jalahalli', 'Jalahalli'], ['nagawara', 'Nagavara'],
    ['frazer_town', 'Frazer Town'], ['kudlu', 'Kudlu'],
];

export interface PageRef { slug: string; area: string; page: number }

/** First page of every area, then every second page, and so on: fresh listings are seen before deep ones. */
export function pageAt(index: number, pagesPerArea: number): PageRef {
    const n = NOBROKER_AREAS.length;
    const i = ((index % (n * pagesPerArea)) + n * pagesPerArea) % (n * pagesPerArea);
    const [slug, area] = NOBROKER_AREAS[i % n];
    return { slug, area, page: Math.floor(i / n) + 1 };
}

export function areaPageUrl({ slug, page }: PageRef): string {
    return `${NOBROKER}/flats-for-rent-in-${slug}_bangalore${page > 1 ? `-page-${page}` : ''}`;
}

/** The listing object as NoBroker embeds it (only the fields read here). */
export interface RawNoBroker {
    id?: string;
    propertyTitle?: string;
    type?: string; // RK1 | BHK1 ... BHK4PLUS
    rent?: number;
    deposit?: number;
    propertySize?: number;
    bathroom?: number;
    balconies?: number;
    floor?: number;
    totalFloor?: number;
    furnishing?: string;
    parking?: string;
    lift?: boolean;
    negotiable?: boolean;
    forLease?: boolean;
    sharedAccomodation?: boolean;
    propertyType?: string; // RENT
    city?: string;
    locality?: string;
    nbLocality?: string;
    address?: string;
    street?: string;
    society?: string;
    latitude?: number;
    longitude?: number;
    detailUrl?: string;
    active?: boolean;
    state?: string;
    inactiveReason?: string;
    availableFrom?: number;
    activationDate?: number;
    maintenanceIncluded?: boolean;
    formattedMaintenanceAmount?: string;
    amenitiesMap?: Record<string, boolean>;
    leaseType?: string;
    leaseTypeNew?: string[];
    breadcrumbUrls?: Array<{ name?: string }>;
    aea__?: Record<string, { value?: string } | undefined>;
    photos?: Array<{ state?: string; displayPic?: boolean; imagesMap?: Record<string, string | undefined> }>;
}

const PUSH = 'self.__next_f.push(';

/** Joins the text of the page's data scripts. They hold JSON strings, cut at arbitrary points. */
export function pageData(html: string): string {
    let out = '';
    let i = 0;
    while ((i = html.indexOf(PUSH, i)) >= 0) {
        const start = i + PUSH.length;
        const end = html.indexOf(')</script>', start);
        if (end < 0) break;
        try {
            const v = JSON.parse(html.slice(start, end)) as unknown;
            if (Array.isArray(v) && typeof v[1] === 'string') out += v[1];
        } catch {
            // not a data push
        }
        i = end;
    }
    return out;
}

/**
 * Whether a listing's own page says it is still to let. That page is older
 * markup with one `"active":true|false`. Null = the page doesn't say (not a
 * listing page, or its markup changed), so nothing should be concluded.
 */
export function detailStatus(html: string, id: string): boolean | null {
    if (!html.includes(id)) return null;
    const found = new Set([...html.matchAll(/"active":\s*(true|false)\b/g)].map((m) => m[1]));
    return found.size === 1 ? found.has('true') : null;
}

/** End index (exclusive) of the JSON object starting at `from`, or -1. Braces inside strings are skipped. */
function objectEnd(s: string, from: number): number {
    let depth = 0;
    let quoted = false;
    for (let i = from; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (quoted) {
            if (c === 92) i++; // backslash
            else if (c === 34) quoted = false;
        } else if (c === 34) quoted = true;
        else if (c === 123) depth++;
        else if (c === 125 && --depth === 0) return i + 1;
    }
    return -1;
}

const MARK = '"propertyTitle":';

/** Every listing object in a page's data, once each. */
export function listingObjects(data: string): RawNoBroker[] {
    const byId = new Map<string, RawNoBroker>();
    let at = 0;
    while ((at = data.indexOf(MARK, at)) >= 0) {
        // Walk back to candidate opening braces; the first one that parses into an
        // object holding this very key is the listing (nested objects end earlier).
        let open = at;
        let next = at + MARK.length;
        for (let tries = 0; tries < 40; tries++) {
            open = data.lastIndexOf('{', open - 1);
            if (open < 0) break;
            const end = objectEnd(data, open);
            if (end < 0 || end <= at) continue;
            try {
                const o = JSON.parse(data.slice(open, end)) as RawNoBroker;
                if (o.propertyTitle && o.id) {
                    if (!byId.has(o.id)) byId.set(o.id, o);
                    next = end;
                }
            } catch {
                // keep walking
                continue;
            }
            break;
        }
        at = next;
    }
    return [...byId.values()];
}

const AMENITIES: Record<string, string> = {
    LIFT: 'Lift', GYM: 'Gym', POOL: 'Swimming pool', PB: 'Power backup', SECURITY: 'Security', PARK: 'Park',
    CLUB: 'Clubhouse', INTERCOM: 'Intercom', GP: 'Piped gas', FS: 'Fire safety', CPA: "Children's play area",
    VP: 'Visitor parking', SERVANT: 'Servant room', AC: 'Air conditioning', INTERNET: 'Internet',
    HK: 'Housekeeping', SC: 'Shopping centre', RWH: 'Rainwater harvesting', STP: 'Sewage treatment',
};

const PARKING: Record<string, string> = { TWO_WHEELER: 'Bike', FOUR_WHEELER: 'Car', BOTH: 'Bike and car' };

const TENANTS: Record<string, string[]> = {
    ANYONE: ['Family', 'Bachelors', 'Company'], FAMILY: ['Family'], COMPANY: ['Company'],
    BACHELOR: ['Bachelors'], BACHELOR_MALE: ['Bachelors (men)'], BACHELOR_FEMALE: ['Bachelors (women)'],
};

const FURNISHING: Record<string, string> = {
    FULLY_FURNISHED: 'Furnished', SEMI_FURNISHED: 'Semi-Furnished', NOT_FURNISHED: 'Unfurnished', UNFURNISHED: 'Unfurnished',
};

const MAX_PHOTOS = 12;
const HOST = 'https://images.nobroker.in/images';

/**
 * Photo URLs, display photo first. Each size of a photo has a file name of its
 * own, so names are taken from `imagesMap` and never derived from one another.
 */
export function photoUrls(o: RawNoBroker): string[] {
    const photos = (o.photos ?? []).filter((p) => p.imagesMap && (!p.state || p.state === 'APPROVED'));
    photos.sort((a, b) => Number(!!b.displayPic) - Number(!!a.displayPic));
    const names = photos
        .map((p) => p.imagesMap!.large ?? p.imagesMap!.medium ?? p.imagesMap!.original)
        .filter((n): n is string => !!n && /^[\w-]+\.(jpe?g|png|webp)$/i.test(n));
    return [...new Set(names)].slice(0, MAX_PHOTOS).map((n) => `${HOST}/${o.id}/${n}`);
}

export function roomType(type?: string): string | null {
    if (!type) return null;
    if (/^RK\d$/.test(type)) return '1RK';
    const n = type.match(/^BHK([1-9])(PLUS)?$/)?.[1];
    return n ? `${n}BHK` : null;
}

/** "2,500" -> 2500 */
const money = (s?: string): number | null => {
    const n = Number((s ?? '').replace(/[^\d]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : null;
};

/** Yes / no from a listing attribute. A value we don't know stays null. */
const flag = (v: { value?: string } | undefined, yes: RegExp, no: RegExp): boolean | null => {
    const s = v?.value;
    if (!s) return null;
    if (no.test(s)) return false;
    return yes.test(s) ? true : null;
};

const inRange = (n: unknown, lo: number, hi: number): number | null =>
    typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : null;

const iso = (ms: unknown): string | null =>
    typeof ms === 'number' && ms > 1_500_000_000_000 && ms < 2_500_000_000_000 ? new Date(ms).toISOString() : null;

const tidy = (s?: string): string => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * The building's name, or null when the owner typed something else in its box:
 * "SB" and "standlone building", a door number, or just the area again.
 */
export function buildingName(raw: string | undefined, area: string): string | null {
    const name = tidy(raw?.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))))
        .replace(/\s*\(.*$/, '').split(',')[0].trim();
    const notAName = /^((sb|n\/?a|nil|none|own|rc|individual|private|separate|house|home|flat|apartments?|building|villa|pg)\b\s*)+$|^(independent|stand\s?-?\s?a?lone)\b/i;
    if (name.length < 4 || !/[a-z]{3}/i.test(name) || /^[#\d]/.test(name) || notAName.test(name)) return null;
    return name.toLowerCase() === area.toLowerCase() ? null : name.slice(0, 120);
}

/** "J. P. Nagar", "C V Raman Nagar" -> "JP Nagar", "CV Raman Nagar": one spelling, one market. */
const joinInitials = (s: string): string =>
    s.replace(/\b([A-Z])(?:\.\s*|\s+)(?=[A-Z](?:\.|\s))/g, '$1').replace(/\b([A-Z]{2,4})\.\s*/g, '$1 ').trim();

/** NoBroker's spelling -> the name RentWise already uses. */
const AREA_NAMES: Record<string, string> = {
    krishnarajapura: 'KR Puram', 'krishna raja puram': 'KR Puram', 'rr nagar': 'Rajarajeshwari Nagar',
    'indira nagar': 'Indiranagar', arakere: 'Arekere', nagawara: 'Nagavara', harlur: 'Haralur', ulsoor: 'Halasuru',
    'electronics city': 'Electronic City', malleswaram: 'Malleshwaram', 'sahakara nagar': 'Sahakar Nagar',
    'pulikeshi nagar': 'Frazer Town', 'hennur gardens': 'Hennur', hudi: 'Hoodi',
};

/** Roads, buildings and catch-alls NoBroker uses as a locality: they don't name the neighbourhood. */
const NOT_AN_AREA =
    /[0-9,()&#;*]|\b(road|rd|bangalore|bengaluru|main|cross|street|highway|phase|stage|block|sector|residency|apartments?|enclave|township|towers?|heights|villas?|park|homes?)\b/i;

/** The neighbourhood of a listing found on `pageArea`'s page. */
export function areaOf(o: RawNoBroker, pageArea?: string): string | null {
    for (const name of [o.nbLocality, o.breadcrumbUrls?.[1]?.name].map((n) => joinInitials(tidy(n)))) {
        if (!name) continue;
        const same = AREA_NAMES[name.toLowerCase()];
        if (same) return same;
        if (!NOT_AN_AREA.test(name) && name.length >= 3 && name.split(' ').length <= 4) return name;
    }
    return pageArea ?? null;
}

export const externalId = (id: string) => `nobroker-${id}`;

/** False when the page itself says the flat is gone. Null when it doesn't say. */
export function isStillListed(o: RawNoBroker): boolean | null {
    if (o.active === false) return false;
    if (o.active === true) return true;
    return null;
}

/**
 * A listing row, or null when it isn't a whole flat for monthly rent in
 * Bangalore. Rooms in shared flats and lump-sum leases are left out: their
 * price can't be compared with a flat's rent.
 */
export function toListing(o: RawNoBroker, pageArea?: string): ScrapedListing | null {
    if (!o.id || !/^[0-9a-f]{32}$/.test(o.id) || !o.detailUrl || isStillListed(o) === false) return null;
    if (o.forLease || o.sharedAccomodation || (o.propertyType && o.propertyType !== 'RENT')) return null;
    if (o.city && !/^(bangalore|bengaluru)$/i.test(o.city.trim())) return null;
    const type = roomType(o.type);
    const rent = inRange(o.rent, 3000, 1_000_000);
    const title = tidy(o.propertyTitle);
    if (!type || !rent || !title) return null;
    if (!/^\/property\/[^\s"'<>]+\/detail$/.test(o.detailUrl)) return null;

    const area = areaOf(o, pageArea);
    if (!area) return null;

    const hasCoords = typeof o.latitude === 'number' && typeof o.longitude === 'number' &&
        o.latitude > 12.5 && o.latitude < 13.6 && o.longitude > 77.2 && o.longitude < 78.1;
    const society = buildingName(o.society, area);
    const lets = (o.leaseTypeNew?.length ? o.leaseTypeNew : [o.leaseType]).flatMap((t) => TENANTS[t ?? ''] ?? []);
    const amenities = Object.entries(o.amenitiesMap ?? {}).filter(([k, v]) => v && AMENITIES[k]).map(([k]) => AMENITIES[k]);

    return {
        external_id: externalId(o.id),
        area_name: area,
        area_exact: true,
        address: title,
        property_type: type,
        rent,
        size: inRange(o.propertySize, 51, 20_000),
        bathrooms: inRange(o.bathroom, 1, 9),
        parking: o.parking === 'NONE' ? false : PARKING[o.parking ?? ''] ? true : null,
        furnishing_status: FURNISHING[o.furnishing ?? ''] ?? null,
        deposit: inRange(o.deposit, 1, 50_000_000),
        description: tidy(o.address) || tidy(o.street) || area,
        source_url: `${NOBROKER}${o.detailUrl}`,
        image_url: photoUrls(o).join(','),
        google_maps_link: hasCoords ? `https://www.google.com/maps?q=${o.latitude},${o.longitude}` : '',
        latitude: hasCoords ? o.latitude! : null,
        longitude: hasCoords ? o.longitude! : null,
        extra: {
            society,
            maintenance: money(o.formattedMaintenanceAmount),
            maintenance_included: typeof o.maintenanceIncluded === 'boolean' ? o.maintenanceIncluded : null,
            floor: inRange(o.floor, 0, 80),
            total_floors: inRange(o.totalFloor, 0, 80),
            balconies: inRange(o.balconies, 0, 9),
            parking_for: PARKING[o.parking ?? ''] ?? null,
            tenants: lets.length ? [...new Set(lets)] : null,
            pets_allowed: flag(o.aea__?.PET, /^YES$/, /^NO$/),
            nonveg_allowed: flag(o.aea__?.NON_VEG_ALLOWED, /^NON_VEG_ALLOWED$/, /^ONLY_VEG$/),
            gated: flag(o.aea__?.GATED_SECURITY, /./, /^NO$/),
            negotiable: typeof o.negotiable === 'boolean' ? o.negotiable : null,
            available_from: iso(o.availableFrom)?.slice(0, 10) ?? null,
            posted_at: iso(o.activationDate),
            amenities: amenities.length ? amenities : null,
        },
    };
}
