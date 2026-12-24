'use client'

import dynamic from 'next/dynamic';
import type { Property } from '@/components/PropertyCard';

// The map library is about 1 MB of JavaScript: only fetched when someone opens the map.
const MapboxCluster = dynamic(() => import('@/components/property/MapboxCluster'), {
    ssr: false,
    loading: () => <div className="h-[calc(100svh-11rem)] min-h-[420px] animate-pulse rounded-[var(--radius-card)] bg-fill" role="status" aria-label="Loading map" />,
});

export default function FlatsMap({ properties }: { properties: Property[] }) {
    return <MapboxCluster properties={properties} />;
}
