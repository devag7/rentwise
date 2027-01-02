/// <reference types="jsr:@supabase/functions-js/edge-runtime.d.ts" />
/**
 * collect-listings: reads the rental lists in _shared/sources.ts, one source a
 * call, once a day each (pg_cron, phase 26).
 *
 * POST {"source": "kots"}            read it and update the flats
 * POST {"source": "kots", "dry": 1}  read it and only say what was found
 * POST {"source": "helium", "ahead": 1}  read the share of a later day, to fill a new source at once
 *
 * Polite by design: robots.txt is read first and obeyed, one request at a time
 * with a pause between, and a refusal (401, 403, 429, a bot check) stops the run
 * and switches the source off until someone looks at it.
 */
import { adminClient, requireServiceRole } from '../_shared/supabase.ts';
import { json } from '../_shared/cors.ts';
import { AreaIndex, upsertListings, type ScrapedListing } from '../_shared/listings.ts';
import { allowedByRobots, Blocked, SOURCES, type Found, type Source } from '../_shared/sources.ts';

const AGENT = 'RentWiseBot/1.0 (+https://rentwise.devshipit.com)';
const PAUSE_MS = 1_500;
const MAX_BYTES = 5_000_000;

async function read(url: string): Promise<{ status: number; text: string }> {
    const res = await fetch(url, { headers: { 'User-Agent': AGENT, Accept: 'text/html,application/json,application/xml;q=0.9,*/*;q=0.5' }, signal: AbortSignal.timeout(20_000) });
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error(`${new URL(url).pathname} is too large`);
    return { status: res.status, text };
}

/** Reads from the source's own site only, in turn, as its robots.txt allows. */
async function reader(source: Source) {
    const { status, text } = await read(`${source.origin}/robots.txt`);
    if ([401, 403, 429].includes(status)) throw new Blocked(`robots.txt answered ${status}`);
    if (status >= 500) throw new Error(`robots.txt answered ${status}`);
    const robots = status === 200 ? text : '';
    let reads = 0;
    const get = async (path: string) => {
        if (!allowedByRobots(robots, path)) throw new Blocked(`robots.txt does not allow ${path.split('?')[0]}`);
        if (reads++) await new Promise((r) => setTimeout(r, source.pause ?? PAUSE_MS));
        const page = await read(source.origin + path);
        if ([401, 403, 429].includes(page.status) || /<title>\s*(?:just a moment|attention required|access denied)/i.test(page.text.slice(0, 5_000))) {
            throw new Blocked(`${path.split('?')[0]} answered ${page.status}`);
        }
        // One page taken down between two reads is not a failure of the source.
        if (page.status === 404 || page.status === 410) return '';
        if (page.status !== 200) throw new Error(`${path.split('?')[0]} answered ${page.status}`);
        return page.text;
    };
    return { get, reads: () => reads };
}

const same = (a: { area_id: number | null; property_type: string; rent: number; size: number | null }) => `${a.area_id}|${a.property_type}|${a.rent}|${a.size}`;

Deno.serve(async (req) => {
    const denied = requireServiceRole(req);
    if (denied) return denied;
    const body = await req.json().catch(() => ({})) as { source?: string; dry?: unknown; ahead?: unknown };
    const source = SOURCES.find((s) => s.key === body.source);
    if (!source) return json({ error: `source must be one of ${SOURCES.map((s) => s.key).join(', ')}` }, 400);

    const sb = adminClient();
    const { data: row, error: noRow } = await sb.from('listing_sources').select('enabled').eq('key', source.key).maybeSingle();
    if (noRow) return json({ error: noRow.message }, 500);
    // A trial read saves nothing, so it also works before a source is switched on.
    if (!row || (!row.enabled && !body.dry)) return json({ source: source.key, skipped: 'switched off' });

    const note = (patch: Record<string, unknown>) => sb.from('listing_sources').update({ last_run: new Date().toISOString(), ...patch }).eq('key', source.key);
    try {
        const { get, reads } = await reader(source);
        const { flats, keep = [], skipped } = await source.collect(get, new Date(Date.now() + Math.min(Math.max(Number(body.ahead) || 0, 0), 14) * 86_400_000));
        if (body.dry) return json({ source: source.key, reads: reads(), found: flats.length, skipped, flats });

        const areas = await AreaIndex.load(sb);
        const mine = `${source.key}-%`;
        const { data: live, error } = await sb.from('properties').select('area_id, property_type, rent, size').eq('is_active', true).not('size', 'is', null).not('external_id', 'like', mine).limit(5000);
        if (error) throw new Error(error.message);
        // The same home on two sites: whoever had it first keeps it.
        const elsewhere = new Set((live ?? []).map(same));

        const listings: ScrapedListing[] = [];
        for (const f of flats) {
            const area_name = placed(f, areas);
            if (!area_name) { skipped['area not known'] = (skipped['area not known'] ?? 0) + 1; continue; }
            if (f.sqft && elsewhere.has(same({ area_id: areas.get(area_name), property_type: f.type, rent: f.rent, size: f.sqft }))) { skipped['on another site'] = (skipped['on another site'] ?? 0) + 1; continue; }
            listings.push({
                external_id: f.id, area_name, address: `${f.kind} in ${area_name}`, property_type: f.type, rent: f.rent, size: f.sqft, units: f.units ?? null,
                bathrooms: null, parking: null, furnishing_status: null, deposit: null, description: '', source_url: f.url,
                image_url: '', google_maps_link: '', latitude: null, longitude: null,
            });
        }

        // Saved in a mixed order, so a list of the newest isn't one building after another.
        const mix = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
        listings.sort((a, b) => mix(a.external_id) - mix(b.external_id));

        // Far fewer than last time means the page changed, not that everything was let at once.
        const { count: before } = await sb.from('properties').select('property_id', { count: 'exact', head: true }).eq('is_active', true).like('external_id', mine);
        const kept = new Set([...listings.map((l) => l.external_id), ...keep]);
        if ((before ?? 0) >= 10 && kept.size < before! * 0.3) throw new Error(`only ${kept.size} found, ${before} are live: nothing changed`);

        const r = await upsertListings(sb, listings, areas);
        const { data: mineLive, error: e2 } = await sb.from('properties').select('property_id, external_id').eq('is_active', true).like('external_id', mine);
        if (e2) throw new Error(e2.message);
        const gone = (mineLive ?? []).filter((p) => !kept.has(p.external_id)).map((p) => p.property_id);
        // Still listed but not read today: seen, so the 14-day rule leaves them alone.
        const still = (mineLive ?? []).filter((p) => keep.includes(p.external_id)).map((p) => p.property_id);
        for (let i = 0; i < gone.length; i += 200) await sb.from('properties').update({ is_active: false }).in('property_id', gone.slice(i, i + 200));
        for (let i = 0; i < still.length; i += 200) await sb.from('properties').update({ last_seen_at: new Date().toISOString() }).in('property_id', still.slice(i, i + 200));

        const out = { source: source.key, reads: reads(), found: flats.length, inserted: r.inserted, updated: r.updated, taken_down: gone.length, skipped };
        await note({ last_ok: new Date().toISOString(), last_found: flats.length, note: null });
        console.log('[collect-listings]', JSON.stringify(out));
        return json(out);
    } catch (e) {
        const message = (e as Error).message.slice(0, 300);
        const blocked = e instanceof Blocked;
        if (!body.dry) await note({ note: message, ...(blocked ? { enabled: false } : {}) });
        console.error('[collect-listings]', source.key, message);
        return json({ source: source.key, error: message, switched_off: blocked && !body.dry }, blocked ? 200 : 502);
    }
});

/** The first of its area names that RentWise already has, or the last resort: one that reads like an area. */
function placed(f: Found, areas: AreaIndex): string | null {
    for (const a of f.areas) {
        const id = areas.get(a);
        if (id != null) return areas.nameOf(id);
    }
    for (const a of f.areas) {
        const inside = areas.findIn(a);
        if (inside) return inside;
    }
    return null;
}
