'use client'

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { track } from '@/utils/analytics';

/**
 * Tracks a page_view event on every route change.
 * The first page view of a visit also records where the visitor came from
 * (the referring site's hostname, e.g. "www.google.com"), so search, Bing
 * and social visits can be told apart. Only the hostname is kept.
 * Renders nothing; mounted once in the root layout.
 */
export default function AnalyticsTracker() {
    const pathname = usePathname();
    const sentFirstView = useRef(false);

    useEffect(() => {
        if (!pathname) return;
        // Campaign tags (e.g. ?utm_source=alert from alert emails) so clicks can be attributed.
        const params = new URLSearchParams(window.location.search);
        const props: Record<string, string> = { pathname };
        for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) {
            const v = params.get(key);
            if (v) props[key] = v.slice(0, 64);
        }
        if (!sentFirstView.current) {
            sentFirstView.current = true;
            props.landing = '1';
            const host = referrerHost(document.referrer, window.location.hostname);
            if (host) props.referrer = host;
        }
        track('page_view', props);
    }, [pathname]);

    return null;
}

/** Hostname of an external referrer, or null for none, same-site or unparsable. */
function referrerHost(referrer: string, ownHost: string): string | null {
    if (!referrer) return null;
    try {
        const host = new URL(referrer).hostname.toLowerCase();
        return host && host !== ownHost.toLowerCase() ? host.slice(0, 100) : null;
    } catch {
        return null;
    }
}
