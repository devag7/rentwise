/** Preview only: answers the site's database reads from a file of real listings. */
import { gunzipSync } from 'node:zlib';
import packed from './data';
type Fixture = { flats: Row[]; listed: Row[]; areas: { area_id: number; name: string }[]; stats: Row[] };
const data = JSON.parse(gunzipSync(Buffer.from(packed, 'base64')).toString()) as Fixture;
type Row = Record<string, unknown>;
const T: Record<string, Row[]> = {
    live_flats: data.flats as unknown as Row[], properties: data.flats as unknown as Row[],
    listed_areas: data.listed as unknown as Row[], areas: data.areas as unknown as Row[], market_stats: data.stats as unknown as Row[],
};
const areaName = new Map(data.areas.map((a) => [a.area_id, a.name]));
const val = (s: string): unknown => (s === 'null' ? null : s === 'true' ? true : s === 'false' ? false : s !== '' && !isNaN(+s) ? +s : s);
const list = (s: string) => s.slice(1, -1).split(',').map((x) => val(x.replace(/^"|"$/g, '')));
function test(row: Row, col: string, expr: string): boolean {
    const m = expr.match(/^(not\.)?(\w+)\.([\s\S]*)$/); if (!m) return true;
    const v = row[col], a = m[3]; let r = true;
    if (m[2] === 'eq') r = v === val(a) || String(v) === a;
    else if (m[2] === 'neq') r = String(v) !== a;
    else if (m[2] === 'is') r = (v ?? null) === val(a);
    else if (m[2] === 'in') r = list(a).map(String).includes(String(v));
    else if (m[2] === 'ov') r = Array.isArray(v) && list(a).some((x) => (v as unknown[]).includes(x));
    else if (m[2] === 'cs') r = Array.isArray(v) && list(a).every((x) => (v as unknown[]).includes(x));
    else if (v == null) r = false;
    else { const x = v as number, y = val(a) as number; r = m[2] === 'gte' ? x >= y : m[2] === 'lte' ? x <= y : m[2] === 'gt' ? x > y : m[2] === 'lt' ? x < y : true; }
    return m[1] ? !r : r;
}
export async function mockFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const h = new Headers(init?.headers); const table = url.pathname.split('/').pop() ?? '';
    let rows = T[table] ?? [];
    let limit = Infinity, offset = 0;
    for (const [k, v] of url.searchParams) {
        if (k === 'select' || k === 'order') continue;
        if (k === 'limit') limit = +v; else if (k === 'offset') offset = +v;
        else if (k === 'or') { const parts = v.slice(1, -1).split(/,(?![^{(]*[})])/); rows = rows.filter((r) => parts.some((p) => { const i = p.indexOf('.'); return test(r, p.slice(0, i), p.slice(i + 1)); })); }
        else rows = rows.filter((r) => test(r, k, v));
    }
    const total = rows.length; const order = url.searchParams.get('order');
    if (order) {
        const keys = order.split(',').map((o) => { const [c, d, n] = o.split('.'); return { c, s: d === 'desc' ? -1 : 1, nf: n === 'nullsfirst' || (!n && d === 'desc') }; });
        rows = [...rows].sort((a, b) => { for (const { c, s, nf } of keys) { const x = a[c] as number, y = b[c] as number; if (x === y) continue; if (x == null) return nf ? -1 : 1; if (y == null) return nf ? 1 : -1; return x < y ? -s : s; } return 0; });
    }
    const sel = url.searchParams.get('select') ?? '*';
    const out = rows.slice(offset, offset + Math.min(limit, 1000)).map((r) => {
        const o: Row = {}; const cols = sel.replace(/\w+\([^)]*\)/g, '').split(',').map((x) => x.trim()).filter(Boolean);
        if (cols.includes('*')) Object.assign(o, r); else for (const c of cols) o[c] = r[c] ?? null;
        if (/areas\(/.test(sel)) o.areas = { name: areaName.get(r.area_id as number) };
        return o;
    });
    const single = /vnd\.pgrst\.object/.test(h.get('accept') ?? '');
    const headers = { 'content-type': 'application/json', 'content-range': `${offset}-${offset + out.length - 1}/${total}` };
    if (single) return out.length === 1 ? new Response(JSON.stringify(out[0]), { headers }) : new Response(JSON.stringify({ code: 'PGRST116', details: `${out.length} rows`, message: 'x', hint: null }), { status: 406, headers });
    return new Response(init?.method === 'HEAD' ? null : JSON.stringify(out), { status: 200, headers });
}
