import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

/** A slow database gets one request per read, never the retries and "read every row" that kept it down on 25 Dec 2026. */
test('a read that times out is not repeated or replaced by a heavier one', async () => {
    let requests = 0;
    const server = http.createServer(() => { requests++; }).listen(0); // takes the call, never answers
    process.env.NEXT_PUBLIC_SUPABASE_URL = `http://localhost:${(server.address() as AddressInfo).port}`;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test';
    const { createPublicClient } = await import('../../src/utils/supabase/public');
    const { getMarketStats } = await import('../../src/utils/market');
    await assert.rejects(getMarketStats(createPublicClient()), /did not answer/);
    assert.equal(requests, 1);
    server.closeAllConnections();
    server.close();
});
