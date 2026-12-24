'use client'

import { WhatsappLogo } from '@phosphor-icons/react';
import { track } from '@/utils/analytics';

interface Props {
    propertyId: number;
    address: string;
    areaName: string;
    propertyType: string;
    rent: number;
    verdictText?: string;
}

export default function ShareListing({ propertyId, address, areaName, propertyType, rent, verdictText }: Props) {
    const handleShare = () => {
        const url = `${window.location.origin}/properties/${propertyId}`;
        const lines = [
            `${propertyType} in ${areaName}, ₹${rent.toLocaleString('en-IN')} a month${verdictText ? ` (${verdictText})` : ''}`,
            address,
            url,
        ];
        track('share', { channel: 'whatsapp', property_id: propertyId });
        window.open(`https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`, '_blank', 'noopener');
    };

    return (
        <button
            onClick={handleShare}
            className="btn btn-secondary btn-sm shrink-0"
            aria-label="Share on WhatsApp"
        >
            <WhatsappLogo size={18} aria-hidden />
            Share
        </button>
    );
}
