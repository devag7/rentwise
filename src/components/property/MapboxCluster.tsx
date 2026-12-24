'use client'

import { useState, useMemo, useSyncExternalStore } from 'react';
import Map, { Marker, NavigationControl } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Property } from '@/components/PropertyCard';
import Link from 'next/link';
import { formatINR } from '@/utils/market';
import { listingPhoto, listingTitle } from '@/utils/display';

interface Props {
    properties: Property[];
}

// Fixed coordinates for Bangalore areas to avoid live Geocoding API costs
const areaCoordinates: Record<string, [number, number]> = {
    'Indiranagar': [77.6411, 12.9783],
    'Koramangala': [77.6271, 12.9279],
    'Whitefield': [77.7499, 12.9698],
    'HSR Layout': [77.6387, 12.9121],
    'Marathahalli': [77.6974, 12.9569],
    'Bellandur': [77.6688, 12.9304],
    'Jayanagar': [77.5806, 12.9298],
    'BTM Layout': [77.6101, 12.9165],
    'Electronic City': [77.6662, 12.8399],
    'Banashankari': [77.5670, 12.9152],
};

// Map style follows the OS light/dark setting, like the rest of the site.
const DARK_QUERY = '(prefers-color-scheme: dark)';
const subscribeScheme = (cb: () => void) => {
    const mq = window.matchMedia(DARK_QUERY);
    mq.addEventListener('change', cb);
    return () => mq.removeEventListener('change', cb);
};
const getScheme = () => window.matchMedia(DARK_QUERY).matches;

export default function MapboxCluster({ properties }: Props) {
    const [selectedProperty, setSelectedProperty] = useState<(Property & { exact?: boolean }) | null>(null);

    // Prefer real scraped coordinates; fall back to area-center with a
    // deterministic offset only when a listing has no lat/lng.
    const mapData = useMemo(() => {
        return properties.map((p, idx) => {
            if (p.latitude && p.longitude) {
                return { ...p, exact: true };
            }
            const baseCoords = areaCoordinates[p.area_name] || [77.5946, 12.9716]; // Default to Bangalore center
            const seed = (p.property_id ?? idx) * 2654435761 % 1000;
            const offsetLon = ((seed % 100) / 100 - 0.5) * 0.01;
            const offsetLat = ((Math.floor(seed / 100) % 100) / 100 - 0.5) * 0.01;

            return {
                ...p,
                exact: false,
                longitude: baseCoords[0] + offsetLon,
                latitude: baseCoords[1] + offsetLat
            };
        });
    }, [properties]);

    // Open zoomed to the flats shown, not a fixed city-centre view.
    const bounds = useMemo((): [[number, number], [number, number]] | null => {
        if (mapData.length < 2) return null;
        const lngs = mapData.map(p => p.longitude!), lats = mapData.map(p => p.latitude!);
        return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
    }, [mapData]);

    const dark = useSyncExternalStore(subscribeScheme, getScheme, () => false);

    // OpenFreeMap: free OpenStreetMap vector tiles, no API key.
    if (mapData.length === 0) {
        return (
            <div className="flex min-h-[500px] w-full flex-col items-center justify-center rounded-[var(--radius-panel)] bg-surface-2 p-8 text-center">
                <svg xmlns="http://www.w3.org/2000/svg" className="mb-4 h-10 w-10 text-label-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7" />
                </svg>
                <h3 className="text-title-3">No flats to show on the map</h3>
                <p className="mt-2 max-w-md text-label-2">
                    Try fewer filters to see more flats.
                </p>
            </div>
        );
    }

    return (
        <div className="rw-map relative h-[calc(100svh-11rem)] min-h-[420px] w-full overflow-hidden rounded-[var(--radius-card)] shadow-card sm:h-[600px]">
            <Map
                initialViewState={bounds
                    ? { bounds, fitBoundsOptions: { padding: 48, maxZoom: 14 } }
                    : { longitude: mapData[0]?.longitude ?? 77.6411, latitude: mapData[0]?.latitude ?? 12.9783, zoom: 12 }}
                onClick={() => setSelectedProperty(null)}
                mapStyle={dark ? 'https://tiles.openfreemap.org/styles/dark' : 'https://tiles.openfreemap.org/styles/positron'}
                attributionControl={false}
            >
                <NavigationControl position="bottom-right" />

                {mapData.map(p => {
                    const selected = selectedProperty?.property_id === p.property_id;
                    return (
                        <Marker
                            key={`marker-${p.property_id}`}
                            longitude={p.longitude!}
                            latitude={p.latitude!}
                            anchor="bottom"
                            onClick={(e: { originalEvent: MouseEvent }) => {
                                e.originalEvent.stopPropagation();
                                setSelectedProperty(p);
                            }}
                        >
                            <div
                                className={`cursor-pointer rounded-full px-2.5 py-1 text-caption font-semibold num shadow-card transition-[transform,background-color,color] duration-200 ease-[var(--ease-out)] hover:scale-105 ${
                                    selected ? 'bg-accent text-on-accent' : 'bg-surface-3 text-label'
                                }`}
                            >
                                {formatINR(p.rent)}
                            </div>
                        </Marker>
                    );
                })}

            </Map>

            {/* Selected flat: a card along the bottom of the map (fits phones, never off-screen). */}
            {selectedProperty && (() => {
                const photo = listingPhoto(selectedProperty.image_url);
                return (
                    <div className="pop-in absolute inset-x-3 bottom-3 z-10 sm:left-auto sm:right-14 sm:w-80">
                        <div className="card relative flex overflow-hidden">
                            {photo && (
                                <img src={photo} alt="" className="h-auto w-28 shrink-0 bg-fill object-cover" onError={e => { e.currentTarget.style.display = 'none'; }} />
                            )}
                            <div className="min-w-0 flex-1 p-3.5">
                                <p className="text-headline num">
                                    {formatINR(selectedProperty.rent)}<span className="text-footnote font-normal text-label-2">/mo</span>
                                </p>
                                <p className="truncate text-callout">{listingTitle(selectedProperty.address, selectedProperty.area_name)}</p>
                                <p className="truncate text-footnote text-label-2">
                                    {selectedProperty.property_type} · {selectedProperty.area_name}
                                    {selectedProperty.exact ? '' : ' · approximate location'}
                                </p>
                                <Link href={`/properties/${selectedProperty.property_id}`} className="btn btn-primary btn-sm mt-2.5 w-full">
                                    View flat
                                </Link>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedProperty(null)}
                                aria-label="Close"
                                className="material absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full text-label"
                            >
                                <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                            </button>
                        </div>
                    </div>
                );
            })()}

            {/* Map controls in the design tokens. */}
            <style jsx global>{`
                .rw-map .maplibregl-ctrl-group {
                    background: var(--surface-3);
                    border-radius: var(--radius-control);
                    box-shadow: var(--shadow-card);
                    overflow: hidden;
                }
                .rw-map .maplibregl-ctrl-group button + button {
                    border-top-color: var(--separator);
                }
            `}</style>
        </div>
    );
}
