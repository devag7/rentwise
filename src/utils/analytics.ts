'use client'

import { getClient, mayHaveSession } from '@/utils/supabase/lazy';

/**
 * First-party event tracking into Supabase (analytics_events table).
 * Fire-and-forget: failures must never break the user experience,
 * so every error is swallowed (including the table not existing yet).
 */

const SESSION_KEY = 'rw_session_id';

export function getSessionId(): string | null {
    if (typeof window === 'undefined') return null;
    try {
        let id = window.sessionStorage.getItem(SESSION_KEY);
        if (!id) {
            id = crypto.randomUUID();
            window.sessionStorage.setItem(SESSION_KEY, id);
        }
        return id;
    } catch {
        return null;
    }
}

export function track(
    eventName: string,
    properties: Record<string, string | number | boolean | null> = {}
): void {
    if (typeof window === 'undefined') return;
    try {
        const event = {
            event_name: eventName,
            user_id: null as string | null,
            session_id: getSessionId(),
            path: window.location.pathname,
            properties,
        };
        const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
        if (!url || !key) return;
        if (mayHaveSession()) {
            void getClient().then(async (db) => {
                const { data } = await db.auth.getUser();
                await db.from('analytics_events').insert({ ...event, user_id: data.user?.id ?? null });
            }).catch(() => {});
            return;
        }
        // Signed out: one plain request, without downloading the client library.
        void fetch(`${url}/rest/v1/analytics_events`, {
            method: 'POST',
            keepalive: true,
            headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
            body: JSON.stringify(event),
        }).catch(() => {});
    } catch {
        // Analytics must never throw into app code.
    }
}
