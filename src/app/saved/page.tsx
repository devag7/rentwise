import type { Metadata } from 'next';
import Link from 'next/link';
import Container from '@/components/ui/Container';
import PropertyCard from '@/components/PropertyCard';
import { flatsByIds } from '@/utils/flats';
import { formatINR } from '@/utils/market';
import SavedTools from './SavedTools';

export const metadata: Metadata = {
    title: 'Saved flats',
    description: 'A shortlist of flats for rent in Bangalore, side by side.',
    robots: { index: false, follow: false },
};

const MAX = 30;

/** The shortlist lives in the address, so the link shows the same flats to whoever gets it. */
export default async function SavedFlats({ searchParams }: { searchParams: Promise<{ flats?: string | string[] }> }) {
    const { flats: param } = await searchParams;
    const ids = [...new Set(String(param ?? '').split(',').filter((s) => /^\d{1,9}$/.test(s)).map(Number))].slice(0, MAX);
    const flats = ids.length ? await flatsByIds(ids) : [];
    const gone = ids.length - flats.length;
    const rents = flats.map((f) => f.rent);

    return (
        <div className="pt-22 pb-24 sm:pt-26 sm:pb-32">
            <Container>
                <h1 className="text-title-1">Saved flats</h1>
                {flats.length > 0 && (
                    <p className="mt-3 text-lead text-label-2 num">
                        {flats.length} {flats.length === 1 ? 'flat' : 'flats'}, {flats.length === 1 ? formatINR(rents[0]) : `${formatINR(Math.min(...rents))} to ${formatINR(Math.max(...rents))}`} a month
                    </p>
                )}
                <SavedTools shown={ids} canShare={flats.length > 0} />
                {gone > 0 && (
                    <p className="mt-5 text-callout text-label-2">
                        {gone} {gone === 1 ? 'flat in this list is' : 'flats in this list are'} no longer to let.
                    </p>
                )}
                {flats.length > 0 ? (
                    <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {flats.map((p, i) => <PropertyCard key={p.property_id} property={p} priority={i < 2} />)}
                    </div>
                ) : (
                    <div className="mt-8 rounded-[var(--radius-panel)] bg-surface-2 px-6 py-14 text-center">
                        <p className="text-title-3">Nothing here yet</p>
                        <p className="mx-auto mt-2 max-w-md text-label-2">Tap the heart on a flat to keep it here. No account needed.</p>
                        <Link href="/properties" className="btn btn-primary mt-6">Find flats</Link>
                    </div>
                )}
            </Container>
        </div>
    );
}
