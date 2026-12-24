'use client'

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { WhatsappLogo } from '@phosphor-icons/react';
import { track } from '@/utils/analytics';
import { savedHref, useSavedFlats } from '@/utils/savedFlats';

/** Fills in this browser's own shortlist when the address has none, and shares the one on show. */
export default function SavedTools({ shown, canShare }: { shown: number[]; canShare: boolean }) {
    const mine = useSavedFlats();
    const router = useRouter();
    const bare = shown.length === 0 && mine.length > 0;
    useEffect(() => { if (bare) router.replace(savedHref(mine)); }, [bare, mine, router]);

    const changed = !bare && mine.length > 0 && [...mine].sort().join() !== [...shown].sort().join();

    const share = () => {
        const url = `${window.location.origin}${savedHref(shown)}`;
        track('share', { channel: 'whatsapp', kind: 'shortlist', flats: shown.length });
        window.open(`https://wa.me/?text=${encodeURIComponent(`Flats I'm looking at in Bangalore:\n${url}`)}`, '_blank', 'noopener');
    };

    if (!canShare && !changed) return null;
    return (
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            {canShare && (
                <button type="button" onClick={share} className="btn btn-secondary btn-sm">
                    <WhatsappLogo size={18} aria-hidden />
                    Send this list
                </button>
            )}
            {changed && <Link href={savedHref(mine)} className="link text-callout">Show my {mine.length} saved</Link>}
        </div>
    );
}
