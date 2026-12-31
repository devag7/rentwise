'use client'

import { getClient } from '@/utils/supabase/lazy';

/** One flat as the properties table takes it, with its photos still on this device. */
export interface NewFlat { columns: Record<string, unknown>; photos: Blob[] }

/**
 * Sends flats for review: photos first, then every flat in one insert, then the
 * phone numbers, which are kept apart from the flats anyone can read. If the
 * numbers fail, the flats are taken back, so nothing is left half posted.
 */
export async function sendFlats(userId: string, flats: NewFlat[], phone: string): Promise<{ photos: number }> {
    const db = await getClient();
    const stamp = Date.now();
    let sent = 0;
    const rows: Record<string, unknown>[] = [];
    for (const [n, flat] of flats.entries()) {
        const urls = await Promise.all(flat.photos.map(async (blob, i) => {
            const path = `${userId}/${stamp}-${n}-${i}.jpg`;
            const { error } = await db.storage.from('listing-images').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
            if (error) throw error;
            return db.storage.from('listing-images').getPublicUrl(path).data.publicUrl;
        }));
        sent += urls.length;
        rows.push({ ...flat.columns, landlord_id: userId, image_url: urls.join(',') || null });
    }
    const { data, error } = await db.from('properties').insert(rows).select('property_id');
    if (error || !data?.length) throw error ?? new Error('Nothing came back');
    const { error: noPhone } = await db.from('owner_contacts').insert(data.map((d) => ({ property_id: d.property_id, phone })));
    if (noPhone) {
        await db.from('properties').delete().in('property_id', data.map((d) => d.property_id));
        throw noPhone;
    }
    return { photos: sent };
}

/** P0001 is the database's own message: too many flats waiting. */
export function whyNot(err: unknown, fallback: string): string {
    const { code, message } = err as { code?: string; message?: string };
    return code === 'P0001' && message ? `${message}. Post more after that.` : fallback;
}
