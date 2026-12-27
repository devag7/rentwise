// upsertListings against a small in-memory stand-in for the Supabase client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AreaIndex, upsertListings, type ScrapedListing } from '../../supabase/functions/_shared/listings.ts';

type Row = Record<string, unknown>;
type Write = { table: string; op: 'insert' | 'update'; rows: Row[]; ids?: unknown[] };

function fakeDb(tables: Record<string, Row[]>, missingColumns: string[] = []) {
    const writes: Write[] = [];
    const from = (table: string) => {
        let op: 'select' | 'insert' | 'update' = 'select';
        let cols = '';
        let payload: Row[] = [];
        let filter: ((r: Row) => boolean) | null = null;
        let ids: unknown[] = [];
        const run = () => {
            if (op === 'select') {
                if (!tables[table]) return { data: null, error: { message: 'no table' } };
                const bad = missingColumns.find((c) => cols.includes(c));
                if (bad) return { data: null, error: { message: `column ${bad} does not exist` } };
                return { data: tables[table].filter((r) => !filter || filter(r)), error: null };
            }
            writes.push({ table, op, rows: payload, ids });
            if (op === 'insert') {
                if (table === 'areas') payload.forEach((r) => tables.areas.push({ area_id: tables.areas.length + 1, ...r }));
                else (tables[table] ??= []).push(...payload);
            } else tables[table].filter((r) => filter!(r)).forEach((r) => Object.assign(r, payload[0]));
            return { data: null, error: null };
        };
        const q = {
            select: (c: string) => { cols = c; return q; },
            insert: (r: Row | Row[]) => { op = 'insert'; payload = Array.isArray(r) ? r : [r]; return q; },
            update: (r: Row) => { op = 'update'; payload = [r]; return q; },
            in: (k: string, v: unknown[]) => { ids = v; filter = (r) => v.includes(r[k]); return q; },
            eq: (k: string, v: unknown) => { ids = [v]; filter = (r) => r[k] === v; return q; },
            order: () => q,
            limit: () => q,
            then: (ok: (v: unknown) => unknown) => Promise.resolve(run()).then(ok),
        };
        return q;
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { client: { from } as any, writes, tables };
}

const listing = (n: number, over: Partial<ScrapedListing> = {}): ScrapedListing => ({
    external_id: `nobroker-${n}`, area_name: 'Hoodi', area_exact: true, address: '2 BHK Flat for Rent In Hoodi',
    property_type: '2BHK', rent: 30000, size: 900, bathrooms: 2, parking: true, furnishing_status: 'Furnished', deposit: 100000,
    description: 'Hoodi, near ITPL, Whitefield', source_url: `https://www.nobroker.in/property/x/${n}/detail`, image_url: 'a.jpg,b.jpg',
    google_maps_link: '', latitude: 12.99, longitude: 77.71,
    extra: {
        society: 'Sri Homes', maintenance: 2000, maintenance_included: false, floor: 1, total_floors: 4, balconies: 1, parking_for: 'Car',
        tenants: ['Family'], pets_allowed: true, nonveg_allowed: true, gated: true, negotiable: false, available_from: '2027-01-01',
        posted_at: '2026-12-20T10:00:00.000Z', amenities: ['Lift'],
    },
    ...over,
});

const setup = async (missing: string[] = []) => {
    const db = fakeDb({ areas: [{ area_id: 1, name: 'Whitefield' }], properties: [], area_aliases: [], area_centroids: [] }, missing);
    return { ...db, areas: await AreaIndex.load(db.client) };
};

test('adds a flat with its details, under the neighbourhood the source gave', async () => {
    const { client, tables, areas } = await setup();
    const r = await upsertListings(client, [listing(1)], areas);
    assert.deepEqual(r, { inserted: 1, updated: 0, skipped: 0 });
    // The address mentions Whitefield, a known area; the flat still belongs to Hoodi.
    assert.equal(tables.areas.find((a) => a.area_id === tables.properties[0].area_id)!.name, 'Hoodi');
    assert.equal(tables.properties[0].pets_allowed, true);
    assert.equal(tables.properties[0].contact_phone, null);
});

test('an unchanged flat is only marked as seen; a changed one gets just the change', async () => {
    const { client, writes, tables, areas } = await setup();
    await upsertListings(client, [listing(1), listing(2), listing(3)], areas);
    // The database gives timestamps back in another spelling.
    tables.properties.forEach((p) => { p.posted_at = '2026-12-20T10:00:00+00:00'; p.is_active = false; });
    writes.length = 0;
    const r = await upsertListings(client, [listing(1), listing(2), listing(3, { rent: 28000 })], areas);
    assert.deepEqual(r, { inserted: 0, updated: 3, skipped: 0 });
    const updates = writes.filter((w) => w.table === 'properties');
    assert.equal(updates.length, 2);
    assert.deepEqual(updates[0].ids, ['nobroker-1', 'nobroker-2']);
    assert.deepEqual(Object.keys(updates[0].rows[0]).sort(), ['is_active', 'last_seen_at']);
    assert.equal(updates[1].rows[0].rent, 28000);
    assert.equal('address' in updates[1].rows[0], false);
    assert.ok(tables.properties.every((p) => p.is_active));
});

test('a detail missing from one read never wipes the one we have', async () => {
    const { client, tables, areas } = await setup();
    await upsertListings(client, [listing(1)], areas);
    await upsertListings(client, [listing(1, { size: null, image_url: '', extra: { ...listing(1).extra!, pets_allowed: null } })], areas);
    assert.equal(tables.properties[0].size, 900);
    assert.equal(tables.properties[0].image_url, 'a.jpg,b.jpg');
    assert.equal(tables.properties[0].pets_allowed, true);
});

test('works on a database without the phase 22 columns', async () => {
    const { client, tables, areas } = await setup(['society']);
    const r = await upsertListings(client, [listing(1)], areas);
    assert.equal(r.inserted, 1);
    assert.equal('pets_allowed' in tables.properties[0], false);
});
