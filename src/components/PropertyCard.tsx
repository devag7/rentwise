'use client'

import { useState, useEffect } from 'react';
import { Heart } from '@phosphor-icons/react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { MarketStat, getVerdict, formatINR } from '@/utils/market';
import { useAppContext } from '@/components/providers/AppContext';
import { loadSavedIds, setSaved } from '@/utils/favorites';
import { toggleSavedFlat, useSavedFlats } from '@/utils/savedFlats';
import { track } from '@/utils/analytics';
import PhotoStrip from '@/components/PhotoStrip';
import MarketBar from '@/components/ui/MarketBar';
import { listingPhotos, listingTitle, noPhotos, siteOf, suitsLine } from '@/utils/display';

export interface Property {
    property_id: number;
    area_id?: number;
    address: string;
    area_name: string;
    property_type: string;
    rent: number;
    size: number | null;
    image_data?: string;
    image_url?: string;
    bathrooms?: number;
    deposit?: number;
    parking?: boolean;
    furnishing_status?: string;
    longitude?: number | null;
    latitude?: number | null;
    source?: string;
    source_url?: string;
    contact_name?: string;
    contact_phone?: string;
    scraped_at?: string;
    created_at?: string;
    external_id?: string;
    description?: string;
    amenities?: string[];
    last_seen_at?: string | null;
    /** From phase 22 on; missing or null = the listing doesn't say. */
    society?: string | null;
    maintenance?: number | null;
    maintenance_included?: boolean | null;
    floor?: number | null;
    total_floors?: number | null;
    tenants?: string[] | null;
    available_from?: string | null;
    /** The flat's market, when the query already joined it. */
    median?: number | null;
    p25?: number | null;
    p75?: number | null;
    comps?: number | null;
    /** Photos on the listing, when `image_url` holds only the first few. */
    photo_count?: number;
    /** From phase 26 on: who posted it here, and how many like it the same building has. */
    listed_by?: string | null;
    units?: number | null;
    /** "Seen today" */
    seen?: string | null;
}

export default function PropertyCard({
    property,
    marketStat,
    priority = false,
}: {
    property: Property;
    marketStat?: MarketStat;
    priority?: boolean;
}) {
    const { user, role } = useAppContext();
    // Tenants with an account keep saved flats there; everyone else, in this browser.
    const account = user && role === 'tenant' ? user.id : null;
    const [inAccount, setInAccount] = useState(false);
    const inBrowser = useSavedFlats().includes(property.property_id);
    const isSaved = account ? inAccount : inBrowser;

    useEffect(() => {
        if (!account) return;
        loadSavedIds(account).then(ids => setInAccount(ids.has(property.property_id)));
    }, [account, property.property_id]);

    const handleToggleSave = async () => {
        if (!account) {
            if (toggleSavedFlat(property.property_id)) track('flat_saved', { property_id: property.property_id });
            return;
        }
        const next = !isSaved;
        setInAccount(next);
        const ok = await setSaved(account, property.property_id, next);
        if (!ok) {
            setInAccount(!next);
            toast.error('Could not update saved flats.');
        }
    };

    // Comps-based verdict only. No comps → no verdict (never a guessed number).
    const stat = marketStat ?? (property.median ? { median: property.median, p25: property.p25 ?? undefined, p75: property.p75 ?? undefined, count: property.comps ?? 0 } : undefined);
    const verdict = getVerdict(property.rent, stat);
    const gap = verdict ? Math.abs(property.rent - verdict.median) : 0;
    const title = property.society || listingTitle(property.address, property.area_name);
    // No building name: "2BHK house in Hennur" rather than "2BHK, House in Hennur".
    const kind = title.match(/^(\w+) in /)?.[1];
    const heading = kind && title.endsWith(` in ${property.area_name}`)
        ? `${property.property_type}${/^(Flat|Studio)$/.test(kind) ? '' : ` ${kind.toLowerCase()}`} in ${property.area_name}`
        : null;
    const broker = siteOf(property.source, property.source_url)?.broker;
    const months = property.deposit && property.rent ? Math.round((property.deposit / property.rent) * 2) / 2 : null;
    const maintenance = property.maintenance_included ? 'maintenance included'
        : property.maintenance ? `+ ${formatINR(property.maintenance)} maintenance` : null;
    const facts = [
        property.size ? `${property.size.toLocaleString('en-IN')} sq ft` : null,
        property.furnishing_status?.toLowerCase().replace('-', ' ') ?? null,
        months ? `${months} ${months === 1 ? 'month' : 'months'} deposit` : null,
    ].filter(Boolean).join(', ');
    const suits = suitsLine(property.tenants);

    const photos = listingPhotos(property.image_url);
    const noPhotoText = noPhotos(property.source, property.source_url);

    return (
        <article className="property-card card pressable group relative flex h-full flex-col overflow-hidden">
            {!photos.length && verdict && stat?.p25 != null && stat.p75 != null ? (
                // No photos to show here, so show what we do know: where this rent sits among similar flats.
                <div className="flex grow flex-col justify-center bg-surface-2 px-4 pb-3 pt-3.5">
                    <p className="text-footnote font-semibold">{property.property_type} rents in {property.area_name}</p>
                    <MarketBar median={stat.median} p25={stat.p25} p75={stat.p75} rent={verdict.percent < 75 ? property.rent : null} count={stat.count} />
                    <p className="mt-2 text-footnote text-label-2">{noPhotoText}</p>
                </div>
            ) : (
                <PhotoStrip
                    photos={photos}
                    total={property.photo_count}
                    alt={`${property.property_type} in ${property.area_name}`}
                    href={`/properties/${property.property_id}`}
                    priority={priority}
                    noPhotoText={noPhotoText}
                />
            )}

            <div className={`flex flex-col p-4 ${photos.length ? 'flex-grow' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0">
                        <span className="price text-[1.5rem] leading-tight">{formatINR(property.rent)}</span>
                        <span className="text-footnote text-label-2"> a month{maintenance && <span className="block num">{maintenance}</span>}</span>
                    </p>
                    <button
                        type="button"
                        onClick={handleToggleSave}
                        className="relative z-[2] -mr-2 -mt-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-label transition-transform duration-150 active:scale-90"
                        aria-label={isSaved ? 'Remove from saved' : 'Save flat'}
                        aria-pressed={isSaved}
                    >
                        <Heart size={24} weight={isSaved ? 'fill' : 'regular'} aria-hidden />
                    </button>
                </div>

                {/* The title link covers the whole card; the photo strip and heart sit above it. */}
                <h3 className="mt-2 text-headline">
                    <Link href={`/properties/${property.property_id}`} prefetch={false} className="line-clamp-2 after:absolute after:inset-0 after:content-['']">
                        {heading ?? `${property.property_type}, ${title}`}
                    </Link>
                </h3>
                <p className="mt-0.5 text-footnote text-label-2">{!heading && <>{property.area_name}<br /></>}<span className="num">{facts}</span></p>
                {(property.units ?? 0) > 1 && <p className="mt-1 text-footnote text-label-2 num">{property.units} flats at this rent in the building</p>}
                {broker && <p className="mt-1 text-footnote font-semibold">{broker}</p>}
                {suits && <p className="mt-1 text-footnote text-label-2">{suits}</p>}

                <div className="mt-auto flex items-baseline justify-between gap-3 pt-3 text-footnote">
                    {!verdict ? (
                        <span className="text-label-2">Too few similar flats to compare</span>
                    ) : verdict.label === 'AT MARKET' ? (
                        <span className="font-semibold">Usual rent for this area</span>
                    ) : (
                        <span className={`font-semibold num ${verdict.label === 'UNDER MARKET' ? 'text-good' : 'text-bad'}`}>
                            {formatINR(gap)} {verdict.label === 'UNDER MARKET' ? 'below' : 'above'} usual
                        </span>
                    )}
                    {property.seen && <span className="shrink-0 text-caption text-label-2">{property.seen}</span>}
                </div>
            </div>
        </article>
    );
}
