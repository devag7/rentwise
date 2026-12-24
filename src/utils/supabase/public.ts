import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Cookie-less client for public, cacheable reads (listings, index, area pages).
 * Pages that use it can be statically cached / ISR'd, unlike the cookie-bound
 * server client which forces every request to render dynamically.
 */
let client: SupabaseClient | null = null;

/**
 * One try, five seconds. supabase-js repeats a read that times out three more
 * times, so when the database is slow every visit asks it four times over and it
 * never catches up (25 Dec 2026). It doesn't repeat a 504.
 */
export async function fetchOnce(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    try {
        return await fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(5000) });
    } catch {
        return Response.json({ code: 'TIMEOUT', message: 'The database did not answer' }, { status: 504 });
    }
}

export function hasSupabaseEnv(): boolean {
    return !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

/** Postgres or its API says the table or view isn't there: a migration hasn't run. */
export function isMissingRelation(error: unknown): boolean {
    const code = (error as { code?: string } | null)?.code;
    return code === 'PGRST205' || code === '42P01';
}

/**
 * Stops a page whose data didn't arrive. The saved copy of the page stays up, and
 * nobody sees "not found" or an empty site because the database was busy.
 */
export function stopOnError(error: unknown): void {
    if (error && hasSupabaseEnv()) throw new Error(`Database read failed: ${(error as { message?: string }).message ?? error}`);
}

export function createPublicClient(): SupabaseClient {
    if (client) return client;
    client = createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co',
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder',
        {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
                fetch: fetchOnce,
            },
        }
    );
    return client;
}
