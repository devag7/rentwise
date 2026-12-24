'use client'

import { useRef, useState, useMemo, useSyncExternalStore } from 'react';
import Map, { Marker, NavigationControl, type MapRef } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Property } from '@/components/PropertyCard';
import Link from 'next/link';
import { MapTrifold, X } from '@phosphor-icons/react';
import { formatINR } from '@/utils/market';
import { listingPhoto, listingTitle } from '@/utils/display';

interface Props {
    properties: Property[];
}

type Pin = Property & { exact: boolean; longitude: number; latitude: number };
interface Group { pins: Pin[]; longitude: number; latitude: number }

/** A pin takes about this much room on screen, so closer ones share a pin. */
const PIN_W = 64;
const PIN_H = 30;
/** From here on, flats still sharing a pin are in the same building: show them one by one. */
const STREET_ZOOM = 16;

/** Groups flats whose pins would cover each other at this zoom, cheapest first. */
function groupPins(pins: Pin[], zoom: number): Group[] {
    const world = 512 * 2 ** zoom;
    const groups: (Group & { x: number; y: number })[] = [];
    for (const p of pins) {
        const x = ((p.longitude + 180) / 360) * world;
        const sin = Math.sin((p.latitude * Math.PI) / 180);
        const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world;
        const near = groups.find((g) => Math.abs(g.x - x) < PIN_W && Math.abs(g.y - y) < PIN_H);
        if (near) near.pins.push(p);
        else groups.push({ x, y, pins: [p], longitude: p.longitude, latitude: p.latitude });
    }
    for (const g of groups) g.pins.sort((a, b) => a.rent - b.rent);
    return groups;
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
    const [picked, setPicked] = useState<{ pins: Pin[]; at: number } | null>(null);
    const [zoom, setZoom] = useState(11);
    const selectedProperty = picked?.pins[picked.at] ?? null;

    // Prefer real scraped coordinates; fall back to area-center with a
    // deterministic offset only when a listing has no lat/lng.
    const mapData = useMemo((): Pin[] => {
        return properties.map((p, idx) => {
            if (p.latitude && p.longitude) {
                return { ...p, exact: true, longitude: p.longitude, latitude: p.latitude };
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
        const lngs = mapData.map(p => p.longitude), lats = mapData.map(p => p.latitude);
        return [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]];
    }, [mapData]);

    const groups = useMemo(() => groupPins(mapData, zoom), [mapData, zoom]);

    const map = useRef<MapRef>(null);
    const open = (g: Group) => {
        if (g.pins.length > 1 && zoom < STREET_ZOOM) {
            setPicked(null);
            map.current?.flyTo({ center: [g.longitude, g.latitude], zoom: Math.min(zoom + 2, STREET_ZOOM), duration: 500 });
        } else setPicked({ pins: g.pins, at: 0 });
    };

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
                ref={map}
                initialViewState={bounds
                    ? { bounds, fitBoundsOptions: { padding: 48, maxZoom: 14 } }
                    : { longitude: mapData[0]?.longitude ?? 77.6411, latitude: mapData[0]?.latitude ?? 12.9783, zoom: 12 }}
                onClick={() => setPicked(null)}
                onLoad={(e) => setZoom(e.target.getZoom())}
                onZoomEnd={(e) => setZoom(e.viewState.zoom)}
                mapStyle={dark ? 'https://tiles.openfreemap.org/styles/dark' : 'https://tiles.openfreemap.org/styles/positron'}
                attributionControl={{ compact: true }}
            >
                <NavigationControl position="bottom-right" />

                {groups.map((g) => {
                    const cheapest = g.pins[0];
                    const selected = !!selectedProperty && g.pins.includes(selectedProperty);
                    const several = g.pins.length > 1;
                    return (
                        <Marker
                            key={`${cheapest.property_id}-${g.pins.length}`}
                            longitude={g.longitude}
                            latitude={g.latitude}
                            anchor="bottom"
                            onClick={(e) => {
                                e.originalEvent.stopPropagation();
                                open(g);
                            }}
                        >
                            <button
                                type="button"
                                aria-label={several
                                    ? `${g.pins.length} flats from ${formatINR(cheapest.rent)}`
                                    : `${cheapest.property_type} at ${formatINR(cheapest.rent)}`}
                                className={`flex cursor-pointer items-center gap-1.5 rounded-[7px] px-2 py-0.5 font-sans text-footnote font-bold num shadow-raised transition-[background-color,color] duration-200 ${
                                    selected ? 'bg-label text-surface' : 'bg-accent text-on-accent'
                                }`}
                            >
                                {shortRent(cheapest.rent)}
                                {several && <span className="font-medium opacity-80">+{g.pins.length - 1}</span>}
                            </button>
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
                                {picked && picked.pins.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => setPicked({ ...picked, at: (picked.at + 1) % picked.pins.length })}
                                        className="link mt-2 min-h-8 text-footnote"
                                    >
                                        Next of {picked.pins.length} flats here
                                    </button>
                                )}
                            </div>
                            <button
                                type="button"
                                onClick={() => setPicked(null)}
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
