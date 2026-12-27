// Runs an Apify actor and returns its dataset items.
//
// Two Apify accounts, each with free monthly credit: APIFY_API_TOKEN first,
// then APIFY_API_TOKEN_BACKUP when Apify refuses the first one, i.e. a bad key
// (401) or the account's monthly credit is used up (402/403). Other errors
// (actor failure, timeout) are not retried: the backup would fail the same way.
//
// An account that is out of credit isn't always refused: a pay-per-result actor
// then "succeeds" with a single item. `minItems` treats such a run as refused.

const REFUSED = new Set([401, 402, 403]);

export type ApifyResult<T> =
    | { ok: true; items: T[]; key: 'primary' | 'backup' }
    | { ok: false; status: number; error: string; detail: string };

export async function runActor<T>(actor: string, input: unknown, minItems = 0): Promise<ApifyResult<T>> {
    const keys = [
        { key: 'primary' as const, token: Deno.env.get('APIFY_API_TOKEN') },
        { key: 'backup' as const, token: Deno.env.get('APIFY_API_TOKEN_BACKUP') },
    ].filter((k): k is { key: 'primary' | 'backup'; token: string } => !!k.token);
    if (keys.length === 0) {
        return { ok: false, status: 500, error: 'APIFY_API_TOKEN not set', detail: '' };
    }

    const refusals: string[] = [];
    for (const { key, token } of keys) {
        let res: Response;
        try {
            // Token sent as a header rather than ?token= so it never lands in URL logs.
            res = await fetch(`https://api.apify.com/v2/acts/${actor}/run-sync-get-dataset-items?timeout=140`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                body: JSON.stringify(input),
                signal: AbortSignal.timeout(145_000),
            });
        } catch (e) {
            return { ok: false, status: 502, error: 'Apify request failed', detail: (e as Error).message };
        }
        if (res.ok) {
            const body = await res.json();
            const count = Array.isArray(body) ? body.length : 0;
            if (count < minItems && key !== keys[keys.length - 1].key) {
                refusals.push(`${key} key returned ${count} item(s)`);
                continue;
            }
            if (refusals.length) console.warn(`[apify] ${refusals.join('; ')}; used the ${key} key`);
            return { ok: true, items: Array.isArray(body) ? body : [], key };
        }
        const text = (await res.text()).slice(0, 300);
        if (!REFUSED.has(res.status)) {
            return { ok: false, status: 502, error: `Apify ${res.status}`, detail: text };
        }
        refusals.push(`${key} key refused (${res.status})`);
    }
    return { ok: false, status: 502, error: `Apify refused all keys: ${refusals.join('; ')}`, detail: '' };
}
