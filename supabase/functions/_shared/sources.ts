/**
 * Sites whose rental lists RentWise reads by itself, and how to read each one.
 * Their terms were checked between 31 Dec 2026 and 3 Jan 2027: none forbids it and none grants it, so
 * only facts are taken (rent, size, area) with a link back. Never photos, text,
 * names or phone numbers. A site that objects or blocks us is switched off in
 * public.listing_sources. The parsing here has no imports beyond flatPost.ts and
 * touches no database, so it can be tested on its own.
 */
import { parseFlatPost } from './flatPost.ts';

export interface Found {
    /** Stable across runs: "kots-whitefield-kots-abode-1BHK-29800" */
    id: string;
    /** Most exact first. The first one the site knows is used. */
    areas: string[];
    kind: 'Flat' | 'House' | 'Villa' | 'Penthouse';
    type: string;
    rent: number;
    sqft: number | null;
    url: string;
    /** Same building, size and rent, shown once. */
    units?: number;
}

export interface Collected {
    flats: Found[];
    /** Ids that are still listed though their page was not read this time. */
    keep?: string[];
    /** Listed but left out, by reason. */
    skipped: Record<string, number>;
}

/** Reads one address on the source's own site, politely. Throws `Blocked` on a refusal. */
export type Get = (path: string) => Promise<string>;

export interface Source {
    key: string;
    name: string;
    origin: string;
    /** Wait between two reads, when its robots.txt asks for longer than ours. */
    pause?: number;
    collect: (get: Get, today: Date) => Promise<Collected>;
}

export class Blocked extends Error {}

const DAY = 86_400_000;
/** A post older than this has probably been let. */
export const MAX_AGE_DAYS = 45;

/** How these sites spell an area, and how the areas table does. */
const SPELT: Record<string, string> = {
    HSR: 'HSR Layout', BTM: 'BTM Layout', Mahadevpura: 'Mahadevapura', Hormavu: 'Horamavu', 'Jeevanbhima Nagar': 'Jeevan Bima Nagar',
    Kundanhalli: 'Kundalahalli', Doddakanneli: 'Doddakannelli', Rajankunte: 'Rajanukunte', 'kasturi nagar': 'Kasturi Nagar', KRP: 'KR Puram', 'Kodathi Gate': 'Sarjapur Road',
    'Sarjapura Road': 'Sarjapur Road', 'SARJAPURA ROAD': 'Sarjapur Road', Sultanpalya: 'Sultan Palya', Horamauv: 'Horamavu',
};
const spelt = (area: string) => SPELT[area] ?? area;

const count = () => {
    const skipped: Record<string, number> = {};
    return { skipped, skip: (why: string) => { skipped[why] = (skipped[why] ?? 0) + 1; } };
};
const sane = (rent: number | null): rent is number => rent != null && rent >= 3_000 && rent <= 1_000_000;
const kindOf = (s: string): Found['kind'] => (/villa/i.test(s) ? 'Villa' : /pent\s*house/i.test(s) ? 'Penthouse' : /\bhouse\b|bungalow|duplex/i.test(s) ? 'House' : 'Flat');
const plain = (html: string) => html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#8377;|&#x20b9;/gi, '₹').replace(/&#8211;|&ndash;/g, '-').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
const locs = (xml: string) => [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map((m) => m[1]);

// ─── KOTS: rents its own buildings ───────────────────────────────────────────
// Each building's page has a data file with every flat that can be booked.

/** Nuxt payload: one flat array whose values point at each other by index. */
export function readPayload(text: string): Record<string, unknown> {
    const cells = JSON.parse(text) as unknown[];
    const done = new Map<number, unknown>();
    const at = (i: unknown): unknown => {
        if (typeof i !== 'number' || i < 0) return null;
        if (done.has(i)) return done.get(i);
        const v = cells[i];
        if (v === null || typeof v !== 'object') { done.set(i, v); return v; }
        if (Array.isArray(v)) {
            if (typeof v[0] === 'string') return v[0] === 'Date' ? v[1] : /^(Shallow)?(Reactive|Ref)$/.test(v[0]) ? at(v[1]) : null;
            const list: unknown[] = [];
            done.set(i, list);
            for (const x of v) list.push(at(x));
            return list;
        }
        const o: Record<string, unknown> = {};
        done.set(i, o);
        for (const [k, x] of Object.entries(v)) o[k] = at(x);
        return o;
    };
    return (at(0) ?? {}) as Record<string, unknown>;
}

interface KotsFlat { flat_type?: string; selling_price?: number; built_up_area?: string | null; status?: number; archived?: number; flat_available_status?: number; flat_next_booking_status?: string | null }
interface KotsBuilding { display_location?: string; flats?: KotsFlat[] }

export function kotsBuilding(path: string, payload: string, c = count()): Found[] {
    if (!payload) return [];
    const data = (readPayload(payload).data ?? {}) as Record<string, KotsBuilding | null>;
    const b = Object.values(data).find((d) => d && Array.isArray(d.flats) && d.display_location !== undefined);
    if (!b) return [];
    // "Hormavu, Hennur": the wider name last, and the one renters search for.
    const areas = (b.display_location ?? '').split(',').map((s) => s.trim()).filter(Boolean).reverse().map(spelt);
    const groups = new Map<string, Found>();
    for (const f of b.flats!) {
        if (f.status !== 1 || f.archived || f.flat_available_status !== 1 || /^booked$/i.test(f.flat_next_booking_status ?? '')) { c.skip('booked'); continue; }
        const type = /studio/i.test(f.flat_type ?? '') ? '1RK' : f.flat_type?.match(/^([1-9])\s*BHK$/i)?.[1]?.concat('BHK');
        const rent = Number(f.selling_price);
        if (!type || !sane(rent)) { c.skip('no rent or size'); continue; }
        const sqft = parseInt(f.built_up_area ?? '', 10) || null;
        const id = `kots-${path.split('/').slice(-2).join('-')}-${type}-${rent}`;
        const same = groups.get(id);
        if (same) { same.units! += 1; if (sqft && (!same.sqft || sqft < same.sqft)) same.sqft = sqft; }
        else groups.set(id, { id, areas, kind: 'Flat', type, rent, sqft, url: `https://www.kots.world${path}`, units: 1 });
    }
    return [...groups.values()];
}

const kots: Source = {
    key: 'kots', name: 'KOTS', origin: 'https://www.kots.world',
    async collect(get) {
        const c = count();
        const paths = locs(await get('/sitemap-apartment.xml')).map((u) => new URL(u).pathname).filter((p) => /^\/bangalore\/[^/]+\/kots-[^/]+$/.test(p));
        const flats: Found[] = [];
        for (const p of [...new Set(paths)]) flats.push(...kotsBuilding(p, await get(`${p}/_payload.json`), c));
        return { flats, skipped: c.skipped };
    },
};

// ─── HomeRaaga: a broker ─────────────────────────────────────────────────────
// Its WordPress site gives its listings as data, newest change first.

interface WpPost { slug: string; modified: string; link: string; title: { rendered: string }; content: { rendered: string } }

export function homeraagaPosts(posts: WpPost[], today: Date, c = count()): Found[] {
    return posts.flatMap((p) => {
        // Rentals end in _r, sales in _s. A rental nobody touched for weeks has probably been let.
        if (!/_r$/.test(p.slug)) return [];
        if (today.getTime() - Date.parse(`${p.modified}Z`) > MAX_AGE_DAYS * DAY) { c.skip('not updated lately'); return []; }
        const title = plain(p.title.rendered).trim(), body = plain(p.content.rendered);
        if (/rented|not available/i.test(title)) { c.skip('let'); return []; }
        const flat = parseFlatPost(`${title}\n${body}`, today);
        const area = title.split(',').pop()?.trim();
        if (!flat.type || !sane(flat.rent) || !area) { c.skip('no rent or size'); return []; }
        return [{ id: `homeraaga-${p.slug.match(/pr\d+/i)?.[0]?.toLowerCase() ?? p.slug}`, areas: [spelt(area)], kind: kindOf(title), type: flat.type, rent: flat.rent, sqft: flat.sqft, url: p.link }];
    });
}

const homeraaga: Source = {
    key: 'homeraaga', name: 'HomeRaaga', origin: 'https://homeraaga.com',
    async collect(get, today) {
        const c = count();
        const [term] = JSON.parse(await get('/wp-json/wp/v2/property_action_category?slug=rentals&_fields=id')) as { id: number }[];
        if (!term) throw new Error('no rentals category');
        const flats: Found[] = [];
        for (let page = 1; page <= 3; page++) {
            const posts = JSON.parse(await get(`/wp-json/wp/v2/estate_property?property_action_category=${term.id}&orderby=modified&order=desc&per_page=100&page=${page}&_fields=slug,modified,link,title,content`)) as WpPost[];
            const live = homeraagaPosts(posts, today, c);
            flats.push(...live);
            if (posts.length < 100 || live.length === 0) break;
        }
        return { flats, skipped: c.skipped };
    },
};

// ─── Address Advisors: a broker ──────────────────────────────────────────────
// One page for each home it lets. A few dozen are read a day, so each is seen
// about twice a week.

export function addressAdvisorsPage(path: string, html: string, today: Date, c = count()): Found | null {
    const text = plain(html).replace(/\s+/g, ' ');
    // The headline price stays after a home is let. The price of the home itself is the one to trust.
    const home = text.match(/Available Configuration:([\s\S]{0,400}?)(?:Calculate EMI|Amenities)/i)?.[1] ?? '';
    const price = home.match(/₹\s*([\d.,]+)\s*(L|K|Cr)?\b/i);
    if (/rented out/i.test(home)) { c.skip('let'); return null; }
    // Its photos carry the day they were uploaded, the only date on the page.
    const added = html.match(/projects\/(\d{13})-/)?.[1];
    if (!added || today.getTime() - Number(added) > 2 * MAX_AGE_DAYS * DAY) { c.skip('not updated lately'); return null; }
    const type = home.match(/\b([1-9])(?:\.5)?\s*BHK/i)?.[1];
    const n = price ? parseFloat(price[1].replace(/,/g, '')) * ({ l: 100_000, k: 1_000, cr: 0 }[(price[2] ?? '').toLowerCase()] ?? 1) : 0;
    const area = html.match(/"addressLocality\\*":\s*\\*"([^"\\]+)/)?.[1]?.trim();
    if (!type || !sane(Math.round(n)) || !area) { c.skip('no rent or size'); return null; }
    const sqft = parseInt(home.match(/SBA\s*([\d,]+)/i)?.[1]?.replace(/,/g, '') ?? '', 10) || null;
    return { id: `addressadvisors-${path.split('/').pop()}`, areas: [spelt(area)], kind: kindOf(text.slice(0, 300)), type: `${type}BHK`, rent: Math.round(n), sqft, url: `https://residential.addressadvisors.com${path}` };
}

const PER_DAY = 40;
const addressadvisors: Source = {
    key: 'addressadvisors', name: 'Address Advisors', origin: 'https://residential.addressadvisors.com',
    async collect(get, today) {
        const c = count();
        const paths = [...new Set(locs(await get('/sitemap.xml')).map((u) => new URL(u).pathname).filter((p) => /^\/project\/[^/]*rent/i.test(p) && !/hyderabad|chennai|pune|mumbai/i.test(p)))].sort();
        const parts = Math.max(1, Math.ceil(paths.length / PER_DAY));
        const turn = Math.floor(today.getTime() / DAY) % parts;
        const flats: Found[] = [], keep: string[] = [];
        for (const [i, p] of paths.entries()) {
            if (i % parts !== turn) { keep.push(`addressadvisors-${p.split('/').pop()}`); continue; }
            const f = addressAdvisorsPage(p, await get(p), today, c);
            if (f) flats.push(f);
        }
        return { flats, keep, skipped: c.skipped };
    },
};

// ─── HousingBangalore: owners' posts on a blog ───────────────────────────────

interface FeedEntry { id: { $t: string }; published: { $t: string }; title: { $t: string }; content?: { $t: string }; category?: { term: string }[]; link: { rel: string; href: string }[] }

export function housingBangalorePosts(entries: FeedEntry[], today: Date, c = count()): Found[] {
    return entries.flatMap((e) => {
        if (today.getTime() - Date.parse(e.published.$t) > MAX_AGE_DAYS * DAY) { c.skip('not updated lately'); return []; }
        const title = e.title.$t;
        if (/\broom\b|\bPG\b|flat\s?mate|sharing|rented out/i.test(title)) { c.skip('a room, or let'); return []; }
        const flat = parseFlatPost(`${title}\n${plain(e.content?.$t ?? '')}`, today);
        const url = e.link.find((l) => l.rel === 'alternate')?.href;
        if (!flat.type || !sane(flat.rent) || !url) { c.skip('no rent or size'); return []; }
        const labels = (e.category ?? []).map((x) => x.term).filter((t) => !/bhk|\brk\b|^rent$|^bangalore$|flat|house|villa/i.test(t));
        // "... for Rent in Midtown Opulent, Sorahunase Road, Varthur, Bangalore"
        const named = (title.split(/\brent\b.*?\b(?:in|at|near)\b/i)[1] ?? '').split(',').map((s) => s.trim()).filter((s) => s && !/^bangalore$/i.test(s)).reverse();
        return [{ id: `housingbangalore-${e.id.$t.split('post-').pop()}`, areas: [...labels, ...named].map(spelt), kind: kindOf(title), type: flat.type, rent: flat.rent, sqft: flat.sqft, url: url.replace(/^http:/, 'https:') }];
    });
}

const housingbangalore: Source = {
    key: 'housingbangalore', name: 'HousingBangalore', origin: 'https://www.housingbangalore.com',
    async collect(get, today) {
        const c = count();
        const { feed } = JSON.parse(await get('/feeds/posts/default/-/Rent?alt=json&max-results=50')) as { feed: { entry?: FeedEntry[] } };
        return { flats: housingBangalorePosts(feed.entry ?? [], today, c), skipped: c.skipped };
    },
};

// ─── Helium: lets gated homes for their owners ──────────────────────────────
// Its sitemap marks the homes still to let (checked daily, priority 0.8) apart
// from the ones already let (weekly, 0.5), so one read a day shows what has gone.

export interface HeliumHome { path: string; id: string; changed: number }

/** The homes its sitemap says are still to let, the latest change first. */
export function heliumOpen(xml: string): HeliumHome[] {
    return [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].flatMap(([, u]) => {
        const path = u.match(/<loc>\s*https:\/\/helium\.in(\/homes\/[\w-]+)\s*<\/loc>/)?.[1];
        const id = path?.split(/[/-]/).pop();
        if (!path || !id || !/<changefreq>\s*daily/.test(u)) return [];
        return [{ path, id, changed: Date.parse(u.match(/<lastmod>\s*([^<\s]+)/)?.[1] ?? '') || 0 }];
    }).sort((a, b) => b.changed - a.changed);
}

/** "3 BHK, 1,750 sq ft, floor 1 of 10 in Galaxy Orchid Park, Seegehalli for ₹46,000/month." */
export function heliumPage(home: HeliumHome, html: string, c = count()): Found | null {
    if (!html) return null;
    const title = plain(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim();
    if (/^rented\b/i.test(title)) { c.skip('let'); return null; }
    const tag = html.match(/<meta[^>]*name="description"[^>]*>/i)?.[0] ?? '';
    const about = plain(tag.match(/content="([^"]*)"/i)?.[1] ?? '');
    const type = title.match(/^([1-9])(?:\.5)?\s*BHK/i)?.[1];
    const rent = parseInt((title.match(/₹\s*([\d,]+)\s*$/)?.[1] ?? '').replace(/,/g, ''), 10);
    // "... in Adarsh Palm Meadows, Whitefield – ₹1,80,000"
    const area = title.replace(/\s*[–-]\s*₹.*$/, '').split(',').pop()?.trim();
    if (!type || !sane(rent) || !area) { c.skip('no rent or size'); return null; }
    const sqft = parseInt((about.match(/([\d,]+)\s*sq\.?\s*ft/i)?.[1] ?? '').replace(/,/g, ''), 10) || null;
    return { id: `helium-${home.id}`, areas: [spelt(area)], kind: kindOf(title), type: `${type}BHK`, rent, sqft, url: `https://helium.in${home.path}` };
}

/** At a read every second and a half, as many as fit in one run. */
const HELIUM_PER_DAY = 60;
const helium: Source = {
    key: 'helium', name: 'Helium', origin: 'https://helium.in',
    async collect(get, today) {
        const c = count();
        const open = heliumOpen(await get('/sitemap.xml'));
        // What changed in the last two days first, then the rest in turn, a share a day.
        const fresh = open.filter((h) => today.getTime() - h.changed < 2 * DAY).slice(0, HELIUM_PER_DAY);
        const rest = open.filter((h) => !fresh.includes(h)).sort((a, b) => a.id.localeCompare(b.id));
        const room = Math.max(10, HELIUM_PER_DAY - fresh.length);
        const parts = Math.max(1, Math.ceil(rest.length / room));
        const turn = Math.floor(today.getTime() / DAY) % parts;
        const flats: Found[] = [], keep: string[] = [];
        for (const h of [...fresh, ...rest.filter((_, i) => i % parts === turn)]) {
            const f = heliumPage(h, await get(h.path), c);
            if (f) flats.push(f);
        }
        for (const [i, h] of rest.entries()) if (i % parts !== turn) keep.push(`helium-${h.id}`);
        return { flats, keep, skipped: c.skipped };
    },
};

// ─── PropHunt: homes that agents, and a few owners, post ────────────────────
// One page an area shows up to 50 homes with the rent, the day and a line or two
// of text, so eighteen reads a day cover the city. Its robots.txt asks for five
// seconds between reads.

const PROPHUNT = 'https://prophunt.ai';
const PROPHUNT_AREAS = [
    'whitefield', 'marathahalli', 'bellandur', 'hsr-layout', 'koramangala', 'indiranagar', 'electronic-city', 'hebbal', 'sarjapur-road',
    'btm-layout', 'jp-nagar', 'jayanagar', 'yelahanka', 'thanisandra', 'banashankari', 'kr-puram', 'cv-raman-nagar', 'banaswadi',
];

/** Opens the page at the line that names the home. Browsers without this just open the page. */
const atText = (page: string, text: string) => `${page}#:~:text=${encodeURIComponent(text).replace(/-/g, '%2D')}`;

const CARD = /(?:^|\n)[ \t]*((?:([1-9])(?:\.5)?[ \t]*BHK[ \t]+|Studio[ \t]+)?(Flat|Apartment|Studio|Independent House|House|Villa|Penthouse|Builder Floor) for Rent(?:[ \t]+(?:in|near|at)[ \t]+([^\n]+?))?)[ \t]*\n((?:(?! for Rent\b)[\s\S]){1,600}?)\bBy\s+(Agent|Owner)\s*•\s*(\d{2})\/(\d{2})\/(\d{4})(?=\s*([^\n]*))/g;

export function propHuntPage(path: string, html: string, today: Date, c = count()): Found[] {
    // The page's own data repeats every home in scripts. Without them there is little left to read.
    const text = plain(html.replace(/<script[\s\S]*?<\/script>/gi, ''));
    const homes = new Map<string, Found>();
    for (const [, heading, bhk, kind, place = '', body, , d, m, y, about] of text.matchAll(CARD)) {
        if (today.getTime() - Date.UTC(+y, +m - 1, +d) > MAX_AGE_DAYS * DAY) { c.skip('not updated lately'); continue; }
        const facts = body.replace(/\s+/g, ' ').trim(), all = `${heading} ${facts} ${about}`;
        if (/rented out/i.test(facts)) { c.skip('let'); continue; }
        if (/flat\s?mate|\bshar(?:ed|ing)\b|paying guest|\bPG\b|(?:single|private|one) room\b/i.test(all)) { c.skip('a room'); continue; }
        if (/lease (?:amount|deposit|only)/i.test(about) || (/(?:for|on) lease\b/i.test(about) && !/\brent|per month/i.test(about))) { c.skip('a lease, not rent'); continue; }
        if (/\bcommercial\b/i.test(facts)) { c.skip('not a home'); continue; }
        // "residential Prestige Sunnyside Elm 73K 3 BHK Fully Furnished"
        const [, building = '', amount, unit] = facts.match(/^(?:residential)?\s*(.*?)\s*(?:₹\s*)?\b(\d+(?:\.\d+)?)\s?(K|L)\b/) ?? [];
        const type = bhk ?? facts.match(/\b([1-9])(?:\.5)?\s*BHK/i)?.[1];
        const small = !type && /\b1\s*RK\b|\bstudio\b/i.test(all);
        const near = Math.round(parseFloat(amount ?? '') * (unit === 'L' ? 100_000 : 1_000));
        if ((!type && !small) || !sane(near || null)) { c.skip('no rent or size'); continue; }
        // The card rounds the rent. The text often has it in full.
        const rent = [...about.matchAll(/\d[\d,]{3,}/g)].map(([n]) => parseInt(n.replace(/,/g, ''), 10)).find((n) => Math.abs(n - near) <= near * 0.01) ?? near;
        const sqft = parseInt((about.match(/(\d[\d,]{2,})\s*(?:sq\.?\s*f(?:ee|oo)?t|square\s+f(?:ee|oo)t|sft)/i)?.[1] ?? '').replace(/,/g, ''), 10) || null;
        // "... located in Bellandur, Bangalore"
        const town = about.match(/\b(?:in|at|on|near)\s+([A-Z][\w .]{3,40}?),\s*(?:Bengaluru|Bangalore)\b/)?.[1];
        const size = small ? '1RK' : `${type}BHK`;
        const name = building || place;
        // Nobody's number reaches us through a building's name.
        if (/\d{8,}/.test(name.replace(/[\s+-]/g, ''))) { c.skip('a number for a name'); continue; }
        // An agent who posts the same home twice changes the day and the wording, not these.
        const id = `prophunt-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)}-${size}-${rent}`;
        if (homes.has(id)) { c.skip('posted twice'); continue; }
        homes.set(id, {
            id, areas: [place, town ?? '', building].filter(Boolean).map(spelt), kind: kindOf(kind), type: size, rent, sqft,
            url: atText(`${PROPHUNT}${path}`, building || heading),
        });
    }
    return [...homes.values()];
}

const prophunt: Source = {
    key: 'prophunt', name: 'PropHunt', origin: PROPHUNT, pause: 5_000,
    async collect(get, today) {
        const c = count();
        const homes = new Map<string, Found>();
        for (const a of PROPHUNT_AREAS) {
            const path = `/bangalore/flat-for-rent-in-${a}`;
            // Neighbouring areas show some of the same homes.
            for (const f of propHuntPage(path, await get(path), today, c)) if (!homes.has(f.id)) homes.set(f.id, f);
        }
        return { flats: [...homes.values()], skipped: c.skipped };
    },
};

export const SOURCES: Source[] = [kots, homeraaga, addressadvisors, housingbangalore, helium, prophunt];

/**
 * May a crawler without a name of its own read this path? The longest matching
 * rule wins, and Allow wins a tie, as in RFC 9309.
 */
export function allowedByRobots(robots: string, path: string): boolean {
    let mine = false, heading = false;
    let best = { length: -1, allow: true };
    for (const raw of robots.split(/\r?\n/)) {
        const line = raw.replace(/#.*$/, '').trim();
        const [, field, value] = line.match(/^([a-z-]+)\s*:\s*(.*)$/i) ?? [];
        if (!field) continue;
        if (/^user-agent$/i.test(field)) {
            mine = (heading && mine) || value.trim() === '*';
            heading = true;
            continue;
        }
        heading = false;
        if (!mine || !value || !/^(dis)?allow$/i.test(field)) continue;
        const ends = value.endsWith('$');
        const re = new RegExp(`^${(ends ? value.slice(0, -1) : value).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}${ends ? '$' : ''}`);
        const allow = /^allow$/i.test(field);
        if (re.test(path) && (value.length > best.length || (value.length === best.length && allow))) best = { length: value.length, allow };
    }
    return best.allow;
}
