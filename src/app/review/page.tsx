import type { Metadata } from 'next';
import Container from '@/components/ui/Container';
import ReviewFlats from './ReviewFlats';

export const metadata: Metadata = { title: 'Review flats', robots: { index: false, follow: false } };

export default function ReviewPage() {
    return (
        <div className="min-h-dvh pb-24 pt-20 sm:pt-26">
            <Container>
                <h1 className="text-title-1">Review flats</h1>
                <ReviewFlats />
            </Container>
        </div>
    );
}
