'use client'

import { useSyncExternalStore } from 'react';

/** Flats saved without an account, newest first, kept in this browser. */
const KEY = 'rw_saved_flats';
export const MAX_SAVED = 30;
const NONE: number[] = [];
let ids: number[] | null = null;
const listeners = new Set<() => void>();

function read(): number[] {
    if (ids) return ids;
    try {
        const raw: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]');
        ids = Array.isArray(raw) ? raw.filter((n): n is number => Number.isInteger(n) && n > 0).slice(0, MAX_SAVED) : [];
    } catch { ids = []; }
    return ids;
}

function subscribe(onChange: () => void) {
    // Another tab saved something.
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) { ids = null; onChange(); } };
    listeners.add(onChange);
    window.addEventListener('storage', onStorage);
    return () => { listeners.delete(onChange); window.removeEventListener('storage', onStorage); };
}

/** The flats saved in this browser; none while the page is still loading. */
export const useSavedFlats = () => useSyncExternalStore(subscribe, read, () => NONE);

/** Returns whether the flat is saved now. */
export function toggleSavedFlat(id: number): boolean {
    const now = read();
    const saved = !now.includes(id);
    ids = saved ? [id, ...now].slice(0, MAX_SAVED) : now.filter((n) => n !== id);
    // Private windows can refuse storage: the flat then stays saved until the tab closes.
    try { window.localStorage.setItem(KEY, JSON.stringify(ids)); } catch { /* kept in memory */ }
    listeners.forEach((l) => l());
    return saved;
}

export const savedHref = (list: number[]) => (list.length ? `/saved?flats=${list.join(',')}` : '/saved');
