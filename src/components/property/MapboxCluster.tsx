'use client'

import { useState, useMemo, useSyncExternalStore } from 'react';
import Map, { Marker, NavigationControl } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Property } from '@/components/PropertyCard';
import Link from 'next/link';
import { MapTrifold, X } from '@phosphor-icons/react';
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

/** ₹42k, ₹1.2L: short enough for a pin. */
const shortRent = (n: number) => (n >= 100000 ? `₹${(n / 100000).toFixed(1).replace('.0', '')}L` : `₹${Math.round(n / 1000)}k`);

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
                <MapTrifold size={36} aria-hidden className="mb-3 text-label-2" />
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
                attributionControl={{ compact: true }}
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
                                className={`cursor-pointer rounded-[7px] px-2 py-0.5 font-sans text-footnote font-bold num shadow-raised transition-[transform,background-color,color] duration-200 ease-[var(--ease-out)] hover:scale-105 ${
                                    selected ? 'bg-label text-surface' : 'bg-accent text-on-accent'
                                }`}
                            >
                                {shortRent(p.rent)}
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
                                <p className="pr-6">
                                    <span className="price text-[1.25rem]">{formatINR(selectedProperty.rent)}</span><span className="text-footnote text-label-2"> a month</span>
                                </p>
                                <p className="truncate text-callout">{selectedProperty.society || listingTitle(selectedProperty.address, selectedProperty.area_name)}</p>
                                <p className="truncate text-footnote text-label-2">
                                    {selectedProperty.property_type}, {selectedProperty.area_name}
                                    {selectedProperty.exact ? '' : ' (approximate place)'}
                                </p>
                                <Link href={`/properties/${selectedProperty.property_id}`} className="btn btn-primary btn-sm mt-2.5 w-full">
                                    View flat
                                </Link>
                            </div>
                            <button
                                type="button"
                                onClick={() => setSelectedProperty(null)}
                                aria-label="Close"
                                className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] text-label"
                            >
                                <X size={16} aria-hidden />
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
