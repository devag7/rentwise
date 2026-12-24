'use client'

/**
 * The flat an owner is writing up, photos included, kept in this browser. Making
 * an account means a trip to the inbox, and nothing should be lost on the way.
 */
export interface Draft { fields: Record<string, string>; tenants: string[]; photos: Blob[] }

const open = () => new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('rentwise', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('drafts');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
});

async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
    try {
        const db = await open();
        return await new Promise<T>((resolve, reject) => {
            const req = act(db.transaction('drafts', mode).objectStore('drafts'));
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    } catch { return undefined; } // Private windows can refuse storage: the form still works.
}

export const loadDraft = () => run<Draft | undefined>('readonly', (s) => s.get('flat'));
export const saveDraft = (d: Draft) => run('readwrite', (s) => s.put(d, 'flat'));
export const clearDraft = () => run('readwrite', (s) => s.delete('flat'));

/** Phone photos are several MB: 1,600 px is plenty on a screen and uploads in a moment. */
export async function shrink(file: Blob): Promise<Blob | null> {
    try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();
        return await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    } catch { return null; }
}
