import { MapPin } from '@phosphor-icons/react/dist/ssr';

interface Props {
    google_maps_link: string | null;
}

// Honest media links only. The previous "3D tour" played a hardcoded
// Matterport demo on every listing — removed until real per-property
// tours exist (landlord upload, future phase).
export default function InteractiveMediaLinks({ google_maps_link }: Props) {
    if (!google_maps_link) return null;

    return (
        <div>
            <a
                href={google_maps_link}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
            >
                <MapPin size={18} aria-hidden />
                Map
                <span className="sr-only">in Google Maps (opens in a new tab)</span>
            </a>
        </div>
    );
}
