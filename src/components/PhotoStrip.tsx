'use client'

import Link from 'next/link';
import { useRef, useState } from 'react';
import { CaretLeft, CaretRight, Camera } from '@phosphor-icons/react';

/**
 * A listing's photos in a strip you swipe. Only the first one loads until
 * someone reaches for the strip, so a page of 24 flats fetches 24 photos, not 140.
 */
export default function PhotoStrip({
    photos,
    total,
    alt,
    href,
    priority = false,
    noPhotoText,
}: {
    photos: string[];
    /** Photos on the listing's own page, when it has more than this strip shows. */
    total?: number;
    alt: string;
    href: string;
    priority?: boolean;
    noPhotoText: string;
}) {
    const strip = useRef<HTMLDivElement>(null);
    const [armed, setArmed] = useState(false);
    const [at, setAt] = useState(0);
    const [failed, setFailed] = useState<readonly string[]>([]);
    const visible = photos.filter((p) => !failed.includes(p));
    const all = Math.max(total ?? 0, photos.length) - failed.length;
    const slides = visible.length + (all > visible.length ? 1 : 0);

    if (visible.length === 0) {
        return (
            // Short, so a list of flats without photos is still quick to read. Grows beside a card that has them.
            <div className="flex min-h-14 w-full grow items-center justify-center gap-2 bg-fill px-4 py-3 text-label-2">
                <Camera size={20} aria-hidden />
                <span className="text-footnote">{noPhotoText}</span>
            </div>
        );
    }

    const go = (step: number) => {
        const el = strip.current;
        if (!el) return;
        setArmed(true);
        el.scrollTo({ left: el.clientWidth * Math.min(Math.max(at + step, 0), slides - 1), behavior: 'smooth' });
    };
    const arrow = 'absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[var(--radius-control)] bg-surface-3 text-label shadow-card transition-opacity duration-150 focus-visible:opacity-100 [@media(hover:hover)]:flex opacity-0 group-hover:opacity-100';

    return (
        <div className="relative" onPointerEnter={() => setArmed(true)} onTouchStart={() => setArmed(true)}>
            <div
                ref={strip}
                onScroll={(e) => {
                    const i = Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth);
                    if (i !== at) setAt(i);
                }}
                className="scrollbar-hide relative z-[1] flex aspect-[4/3] w-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain bg-fill"
            >
                {visible.map((src, i) => (
                    <Link key={src} href={href} prefetch={false} tabIndex={-1} aria-hidden className="h-full w-full shrink-0 snap-start snap-always">
                        {(i === 0 || armed) && (
                            <img
                                src={src}
                                alt={i === 0 ? alt : ''}
                                referrerPolicy="no-referrer"
                                loading={i === 0 && priority ? 'eager' : 'lazy'}
                                fetchPriority={i === 0 && priority ? 'high' : 'auto'}
                                decoding="async"
                                onError={() => setFailed((f) => [...f, src])}
                                className="h-full w-full object-cover"
                            />
                        )}
                    </Link>
                ))}
                {all > visible.length && (
                    <Link href={href} prefetch={false} tabIndex={-1} aria-hidden className="flex h-full w-full shrink-0 snap-start items-center justify-center bg-surface-2 text-headline">
                        <span className="link">All {all} photos</span>
                    </Link>
                )}
            </div>
            {slides > 1 && (
                <>
                    <span aria-hidden className="pointer-events-none absolute bottom-2.5 right-2.5 z-[2] rounded-[7px] bg-[#151815]/80 px-2 py-0.5 text-caption font-semibold text-white num">
                        {Math.min(at + 1, all)}/{all}
                    </span>
                    {at > 0 && (
                        <button type="button" onClick={() => go(-1)} aria-label="Previous photo" className={`${arrow} left-2.5`}><CaretLeft size={18} weight="bold" aria-hidden /></button>
                    )}
                    {at < slides - 1 && (
                        <button type="button" onClick={() => go(1)} aria-label="Next photo" className={`${arrow} right-2.5`}><CaretRight size={18} weight="bold" aria-hidden /></button>
                    )}
                </>
            )}
        </div>
    );
}
