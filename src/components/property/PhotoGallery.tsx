'use client'

import { useState } from 'react';

/** Main photo plus a thumbnail strip; tapping a thumbnail shows it large. */
export default function PhotoGallery({ photos, alt }: { photos: string[]; alt: string }) {
    const [current, setCurrent] = useState(0);
    const [failed, setFailed] = useState<Set<number>>(() => new Set());
    const visible = photos.map((src, i) => ({ src, i })).filter(p => !failed.has(p.i));
    if (visible.length === 0) {
        return (
            <div className="flex aspect-[16/9] w-full items-center justify-center rounded-[var(--radius-panel)] bg-surface-2 text-footnote text-label-3 sm:aspect-[3/1]">
                No photos for this listing
            </div>
        );
    }
    const main = visible.find(p => p.i === current) ?? visible[0];
    const markFailed = (i: number) => setFailed(prev => new Set(prev).add(i));

    return (
        <div className="flex flex-col gap-2">
            <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[var(--radius-panel)] bg-fill sm:aspect-[16/9]">
                <img
                    key={main.src}
                    src={main.src}
                    alt={`${alt}, photo ${main.i + 1}`}
                    fetchPriority={main.i === 0 ? 'high' : 'auto'}
                    decoding="async"
                    onError={() => markFailed(main.i)}
                    className="h-full w-full object-cover"
                />
                {visible.length > 1 && (
                    <span className="material absolute bottom-3 right-3 rounded-full px-2.5 py-1 text-caption font-semibold text-label num">
                        {visible.findIndex(p => p.i === main.i) + 1} / {visible.length}
                    </span>
                )}
            </div>
            {visible.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1" role="list" aria-label="Photos">
                    {visible.map(p => (
                        <button
                            key={p.src}
                            type="button"
                            role="listitem"
                            onClick={() => setCurrent(p.i)}
                            aria-label={`Show photo ${p.i + 1}`}
                            aria-current={p.i === main.i}
                            className={`aspect-[4/3] w-24 shrink-0 overflow-hidden rounded-[var(--radius-control)] bg-fill transition-opacity duration-200 sm:w-32 ${
                                p.i === main.i ? 'ring-2 ring-accent' : 'opacity-70 hover:opacity-100'
                            }`}
                        >
                            <img src={p.src} alt="" loading="lazy" decoding="async" onError={() => markFailed(p.i)} className="h-full w-full object-cover" />
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
