import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { forgetFailures, keptFetch, type Kept, type Store } from '../../src/utils/supabase/keptFetch';

beforeEach(forgetFailures);

/** A database that counts its requests. `reply` null: it takes the call and never answers. */
function database(reply: { status: number; body: string } | null) {
    const db = { requests: 0, reply, url: '', close: () => { server.closeAllConnections(); server.close(); } };
    const server = http.createServer((req, res) => {
        db.requests++;
        if (!db.reply) return;
        res.writeHead(db.reply.status, { 'content-type': 'application/json', 'content-range': '0-0/7' });
        res.end(req.method === 'HEAD' ? undefined : db.reply.body);
    }).listen(0);
    db.url = `http://localhost:${(server.address() as AddressInfo).port}`;
    return db;
}

/** R2, in memory, with a clock that can be turned back. */
function bucket() {
    const kept = new Map<string, { body: string; at: number; meta: Record<string, string> }>();
    const store: Store = {
        async get(key) {
            const k = kept.get(key);
            return k ? { uploaded: new Date(k.at), customMetadata: k.meta, text: async () => k.body } satisfies Kept : null;
        },
        async put(key, body, { customMetadata }) { kept.set(key, { body, at: Date.now(), meta: customMetadata }); },
    };
    const writes: Promise<unknown>[] = [];
    return { place: { store, later: (p: Promise<unknown>) => { writes.push(p); } }, age: (ms: number) => kept.forEach((k) => { k.at -= ms; }), size: () => kept.size };
}

/** A slow database gets one request per read, never the retries and "read every row" that kept it down on 25 Dec 2026. */
test('a read that times out is not repeated or replaced by a heavier one', async () => {
    const db = database(null);
    process.env.NEXT_PUBLIC_SUPABASE_URL = db.url;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test';
    const { createPublicClient } = await import('../../src/utils/supabase/public');
    const { getMarketStats } = await import('../../src/utils/market');
    await assert.rejects(getMarketStats(createPublicClient()), /did not answer/);
    assert.equal(db.requests, 1);
    // The next reads don't add to the queue either.
    await assert.rejects(getMarketStats(createPublicClient()), /did not answer/);
    assert.equal(db.requests, 1);
    db.close();
});

test('an answer is used again for half an hour, and shown when the database fails after that', async () => {
    const db = database({ status: 200, body: '[{"a":1}]' });
    const r2 = bucket();
    const read = () => keptFetch(`${db.url}/rest/v1/areas?select=a`, {}, r2.place);

    assert.deepEqual(await (await read()).json(), [{ a: 1 }]);
    db.reply = { status: 200, body: '[{"a":2}]' };
    const again = await read();
    assert.deepEqual(await again.json(), [{ a: 1 }]);
    assert.equal(again.headers.get('content-range'), '0-0/7');
    assert.equal(db.requests, 1);

    r2.age(31 * 60_000);
    assert.deepEqual(await (await read()).json(), [{ a: 2 }]);

    r2.age(31 * 60_000);
    db.reply = { status: 503, body: '' };
    assert.deepEqual(await (await read()).json(), [{ a: 2 }]);
    assert.deepEqual(await (await read()).json(), [{ a: 2 }]);
    assert.equal(db.requests, 3, 'after one failure the kept answer is shown without asking');
    db.close();
});

test('counts are kept, and writes and refusals are not', async () => {
    const db = database({ status: 200, body: '' });
    const r2 = bucket();
    for (let i = 0; i < 2; i++) {
        const res = await keptFetch(`${db.url}/rest/v1/properties?select=property_id`, { method: 'HEAD' }, r2.place);
        assert.equal(res.headers.get('content-range'), '0-0/7');
    }
    assert.equal(db.requests, 1);
    assert.equal(r2.size(), 1);

    db.reply = { status: 404, body: '{"code":"PGRST205"}' };
    assert.equal((await keptFetch(`${db.url}/rest/v1/missing`, {}, r2.place)).status, 404);
    db.reply = { status: 200, body: 'true' };
    await keptFetch(`${db.url}/rest/v1/rpc/unsubscribe_watch`, { method: 'POST', body: '{}' }, r2.place);
    assert.equal(r2.size(), 1);
    db.close();
});
