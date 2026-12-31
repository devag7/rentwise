'use client'

import { useRef, useState } from 'react';
import { Images, X } from '@phosphor-icons/react';

/**
 * Photos first: a strip to swipe on phones, one large and up to four small on
 * wider screens, and every photo at full size in the viewer.
 */
export default function PhotoGallery({ photos, alt, empty, href }: { photos: string[]; alt: string; empty: string; /** Where the photos are, when they aren't here. */ href?: string }) {
    const [failed, setFailed] = useState<readonly string[]>([]);
    const [at, setAt] = useState(0);
    const viewer = useRef<HTMLDialogElement>(null);
    const [open, setOpen] = useState(false);
    const visible = photos.filter((p) => !failed.includes(p));
    const drop = (src: string) => setFailed((f) => [...f, src]);

    if (visible.length === 0) {
        return (
            <div className="flex min-h-28 w-full items-center justify-center bg-fill px-6 py-8 text-center text-callout text-label-2 sm:min-h-40 sm:rounded-[var(--radius-card)]">
                {href ? <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="link">{empty}</a> : empty}
            </div>
        );
    }

    const show = (i: number) => {
        setOpen(true);
        viewer.current?.showModal();
        // After the photos have been laid out in the opened dialog.
        requestAnimationFrame(() => viewer.current?.querySelector(`[data-photo="${i}"]`)?.scrollIntoView({ block: 'start' }));
    };
    const side = visible.length >= 5 ? 4 : visible.length >= 3 ? 2 : visible.length - 1;

    return (
        <div>
            {/* Phones */}
            <div className="relative sm:hidden">
                <div
                    onScroll={(e) => { const i = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth); if (i !== at) setAt(i); }}
                    className="scrollbar-hide flex aspect-[4/3] snap-x snap-mandatory overflow-x-auto bg-fill"
                >
                    {visible.map((src, i) => (
                        <button key={src} type="button" onClick={() => show(i)} aria-label={`Photo ${i + 1} of ${visible.length}, open full size`} className="h-full w-full shrink-0 snap-start snap-always">
                            <img src={src} alt={i === 0 ? alt : ''} referrerPolicy="no-referrer" loading={i === 0 ? 'eager' : 'lazy'} fetchPriority={i === 0 ? 'high' : 'auto'} decoding="async" onError={() => drop(src)} className="h-full w-full object-cover" />
                        </button>
                    ))}
                </div>
                {visible.length > 1 && (
                    <span aria-hidden className="pointer-events-none absolute bottom-3 right-3 rounded-[7px] bg-[#151815]/80 px-2.5 py-1 text-footnote font-semibold text-white num">
                        {Math.min(at + 1, visible.length)}/{visible.length}
                    </span>
                )}
            </div>

            {/* Wider screens */}
            <div className={`relative hidden aspect-[2.35/1] gap-2 overflow-hidden rounded-[var(--radius-card)] sm:grid ${
                side === 4 ? 'grid-cols-[2fr_1fr_1fr] grid-rows-2' : side === 2 ? 'grid-cols-[2fr_1fr] grid-rows-2' : side === 1 ? 'grid-cols-2' : ''
            }`}>
                {visible.slice(0, side + 1).map((src, i) => (
                    <button key={src} type="button" onClick={() => show(i)} aria-label={`Photo ${i + 1} of ${visible.length}, open full size`} className={`group min-h-0 overflow-hidden bg-fill ${i === 0 && side > 1 ? 'row-span-2' : ''}`}>
                        <img src={src} alt={i === 0 ? alt : ''} referrerPolicy="no-referrer" loading={i === 0 ? 'eager' : 'lazy'} fetchPriority={i === 0 ? 'high' : 'auto'} decoding="async" onError={() => drop(src)} className="h-full w-full object-cover transition-[filter] duration-200 group-hover:brightness-90" />
                    </button>
                ))}
                {visible.length > side + 1 && (
                    <button type="button" onClick={() => show(0)} className="btn btn-sm absolute bottom-3 right-3 bg-surface-3 text-label shadow-card">
                        <Images size={18} aria-hidden /> All {visible.length} photos
                    </button>
                )}
            </div>

            <dialog
                ref={viewer}
                onClose={() => setOpen(false)}
                aria-label={`Photos of ${alt}`}
                className="m-0 h-dvh max-h-none w-screen max-w-none overflow-y-auto overscroll-contain bg-[#0c0e0d] p-0 text-white backdrop:bg-[#0c0e0d]"
            >
                <div className="sticky top-0 z-10 flex items-center justify-between bg-[#0c0e0d]/90 px-4 py-2">
                    <p className="text-callout font-semibold num">{visible.length} {visible.length === 1 ? 'photo' : 'photos'}</p>
                    <button type="button" onClick={() => viewer.current?.close()} aria-label="Close photos" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] focus-visible:outline-white"><X size={24} aria-hidden /></button>
                </div>
                {open && (
                    <div className="mx-auto flex max-w-4xl flex-col gap-2 pb-10 sm:gap-4 sm:px-4">
                        {visible.map((src, i) => (
                            <img key={src} data-photo={i} src={src} alt={`${alt}, photo ${i + 1}`} referrerPolicy="no-referrer" decoding="async" onError={() => drop(src)} className="min-h-40 w-full scroll-mt-16 bg-white/5" />
                        ))}
                    </div>
                )}
            </dialog>
        </div>
    );
}
