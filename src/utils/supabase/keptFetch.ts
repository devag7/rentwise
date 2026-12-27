import { getCloudflareContext } from '@opennextjs/cloudflare';

/**
 * Public reads, kept in R2 between releases.
 *
 * Next's own cache starts empty with every release, so each one sent visitors and
 * crawlers to the database for every page at once (25 Dec 2026). Here an answer is
 * used again for half an hour, whichever release asked for it, and when the
 * database is slow the last good answer is shown instead.
 */
const HALF_HOUR = 1_800_000;
/** History gains one row a day per market. */
const maxAge = (url: string) => (url.includes('/area_rent_history?') ? 12 * HALF_HOUR : HALF_HOUR);
/** After a read fails, leave the database alone for this long. */
const REST = 30_000;
const TIMEOUT = 5000;
const HEADERS = ['content-type', 'content-range'];

/** What this needs of an R2 bucket. */
export interface Kept { uploaded: Date; customMetadata?: Record<string, string>; text(): Promise<string> }
export interface Store {
    get(key: string): Promise<Kept | null>;
    put(key: string, value: string, options: { customMetadata: Record<string, string> }): Promise<unknown>;
}

function cloudflareStore(): { store: Store; later: (p: Promise<unknown>) => void } | null {
    try {
        const { env, ctx } = getCloudflareContext();
        const store = (env as unknown as { NEXT_INC_CACHE_R2_BUCKET?: Store }).NEXT_INC_CACHE_R2_BUCKET;
        return store ? { store, later: (p) => ctx.waitUntil(p) } : null;
    } catch {
        return null; // a build, a test or another host
    }
}

async function keyFor(method: string, url: string): Promise<string> {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${method} ${url}`));
    return `reads/${Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

let restUntil = 0;
/** For tests. */
export const forgetFailures = () => { restUntil = 0; };

const noAnswer = () => Response.json({ code: 'TIMEOUT', message: 'The database did not answer' }, { status: 504 });

/** One try, five seconds. supabase-js repeats most failures three more times, but not a 504. */
async function ask(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    try {
        const res = await fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT) });
        if (res.status < 500) return res;
    } catch { /* no answer in time */ }
    return noAnswer();
}

export async function keptFetch(input: RequestInfo | URL, init?: RequestInit, place = cloudflareStore()): Promise<Response> {
    const url = input instanceof Request ? input.url : String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') return ask(input, init);

    let old: Kept | null = null;
    let key = '';
    if (place) {
        key = await keyFor(method, url);
        old = await place.store.get(key).catch(() => null);
        if (old && Date.now() - old.uploaded.getTime() < maxAge(url)) return answer(old, method);
    }

    if (Date.now() < restUntil) return old ? answer(old, method) : noAnswer();
    const res = await ask(input, init);
    if (res.status === 504) {
        restUntil = Date.now() + REST;
        return old ? answer(old, method) : res;
    }
    if (!place || !res.ok) return res;

    const body = method === 'HEAD' ? '' : await res.text();
    const meta: Record<string, string> = { status: String(res.status) };
    for (const h of HEADERS) { const v = res.headers.get(h); if (v) meta[h] = v; }
    place.later(place.store.put(key, body, { customMetadata: meta }).catch(() => undefined));
    return build(body, meta, method);
}

const answer = async (kept: Kept, method: string) => build(await kept.text(), kept.customMetadata ?? {}, method);

function build(body: string, { status, ...headers }: Record<string, string>, method: string): Response {
    return new Response(method === 'HEAD' ? null : body, { status: Number(status) || 200, headers });
}
