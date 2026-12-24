/**
 * Presentation helpers for scraped listings: short titles and real photos.
 * Never invents anything — they only shorten or drop what was scraped.
 */

/** Source-site "no photo" images: treated as no photo at all. */
const PLACEHOLDER_IMAGES = [/assets\.nobroker\.in\/static\/img\/.*notxt/i];

/** Every real photo of a listing, in order. */
export function listingPhotos(imageUrl?: string | null): string[] {
    return (imageUrl ?? '').split(',').map((u) => u.trim()).filter((u) => u && !PLACEHOLDER_IMAGES.some((re) => re.test(u)));
}

/** First real photo URL, or null when the listing has none. */
export function listingPhoto(imageUrl?: string | null): string | null {
    return listingPhotos(imageUrl)[0] ?? null;
}

/** "Seen today", "Seen yesterday", "Seen 5 days ago": when the listing was last still up on its site. */
export function seenAgo(iso: string | null | undefined, now: number): string | null {
    const t = iso ? Date.parse(iso) : NaN;
    if (!Number.isFinite(t)) return null;
    const days = Math.floor((now - t) / 86_400_000);
    return days <= 0 ? 'Seen today' : days === 1 ? 'Seen yesterday' : `Seen ${days} days ago`;
}

/** Who the owner lets to, in a few words, or null when they don't say. */
export function suitsLine(tenants?: string[] | null): string | null {
    if (!tenants?.length) return null;
    const has = (t: string) => tenants.includes(t);
    const single = has('Bachelors') || (has('Bachelors (men)') && has('Bachelors (women)')) ? 'bachelors'
        : has('Bachelors (men)') ? 'single men' : has('Bachelors (women)') ? 'single women' : null;
    if (has('Family') && single === 'bachelors') return 'Family or bachelors';
    if (has('Family')) return single ? `Family or ${single}` : 'Family only';
    if (single) return `${single[0].toUpperCase()}${single.slice(1)} only`;
    return 'Company lease only';
}

const KINDS: Array<[RegExp, string]> = [
    [/\bindependent house\b|\bhouse\b/i, 'House'],
    [/\bvilla\b/i, 'Villa'],
    [/\bpenthouse\b/i, 'Penthouse'],
    [/\bstudio\b|\b1\s*rk\b/i, 'Studio'],
];

/** Building "names" that say nothing about the building. */
const GENERIC = /^(standalone|independent|individual|separate|private)?\s*(building|house|apartment|flat|villa|floor)s?$/i;

const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s,.-]+|[\s,.-]+$/g, '').trim();
const titleCase = (s: string) => (s === s.toUpperCase() || s === s.toLowerCase()
    ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
    : s);

/**
 * Short card title from a portal headline:
 *   "3BHK Multistorey Apartment for Rent in Shriram Summit at Electronic City" -> "Shriram Summit"
 *   "3 BHK Flat In Shanders Dwellington for Rent In Electronic City"           -> "Shanders Dwellington"
 *   "2 BHK Flat for Rent In Electronic City" (no building)                     -> "Flat in Electronic City"
 */
export function listingTitle(address: string | null | undefined, areaName: string): string {
    const t = tidy(address ?? '');
    const building =
        t.match(/\bfor\s+rent\s+in\s+(.+?)\s+at\s+.+$/i)?.[1] ??
        t.match(/\b(?:flat|house|apartment|villa|penthouse)\s+in\s+(.+?)\s+for\s+rent\b/i)?.[1];
    const name = tidy((building ?? '').replace(/\(.*?\)|\(.*$/g, ''));
    if (name.length >= 3 && !GENERIC.test(name) && name.toLowerCase() !== areaName.toLowerCase()) {
        return titleCase(name);
    }
    // Owner-written titles without the portal pattern are kept, if short enough to read.
    if (t && !/\bfor\s+rent\b/i.test(t) && t.length <= 60) return t;
    const kind = KINDS.find(([re]) => re.test(t))?.[1] ?? 'Flat';
    return `${kind} in ${areaName}`;
}

/** Where a listing lives: 'NoBroker', 'MagicBricks', another portal, or the owner. */
export function sourceSite(source?: string | null, url?: string | null): string {
    if (source !== 'scraped') return 'Listed by owner';
    if (/magicbricks/i.test(url ?? '')) return 'MagicBricks';
    if (/nobroker/i.test(url ?? '')) return 'NoBroker';
    return 'Listing portal';
}

/** MagicBricks' scraper only gives the building's project page, not the flat's own listing. */
export const isBuildingPage = (url?: string | null) => !!url && /magicbricks\.com\/propertyDetails-pdpid-/.test(url);
