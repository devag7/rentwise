import { connection } from 'next/server';
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';
import { keptFetch } from './keptFetch';

/**
 * Cookie-less client for public, cacheable reads (listings, index, area pages).
 * Pages that use it can be statically cached / ISR'd, unlike the cookie-bound
 * server client which forces every request to render dynamically.
 */
let client: SupabaseClient | null = null;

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
 *
 * During a build there is no saved copy, and failing would mean a release can't be
 * undone while the database is down. `connection()` leaves the page out of the
 * build instead, to be made when someone visits.
 */
export function stopOnError(error: unknown): void {
    if (!error || !hasSupabaseEnv()) return;
    if (process.env.NEXT_PHASE === 'phase-production-build') void connection();
    throw new Error(`Database read failed: ${(error as { message?: string }).message ?? error}`);
}

export function createPublicClient(): SupabaseClient {
    if (client) return client;
    client = createSupabaseClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co',
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder',
        {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
                fetch: (input, init) => keptFetch(input, init),
            },
        }
    );
    return client;
}
