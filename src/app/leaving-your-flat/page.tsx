import type { Metadata } from 'next';
import Container from '@/components/ui/Container';
import { createPublicClient, hasSupabaseEnv } from '@/utils/supabase/public';
import { getAreas } from '@/utils/listings';
import { rentAreas } from '@/utils/rentAreas';
import { getCachedMarketStats } from '@/utils/cachedReads';
import PostFlat from '../list-your-flat/PostFlat';

export const metadata: Metadata = {
    title: 'Moving out? Find the next tenant for your Bangalore flat, free',
    description: 'Leaving a rented flat in Bangalore before the notice or lock-in ends? Post it with your photos and move-out date, and renters call you or the owner. Free, no broker.',
    alternates: { canonical: '/leaving-your-flat' },
};

export const revalidate = 3600;

export default async function LeavingYourFlat() {
    const [areas, stats] = await Promise.all([hasSupabaseEnv() ? getAreas(createPublicClient()) : [], getCachedMarketStats()]);
    return (
        <div className="pt-20 pb-24 sm:pt-26 sm:pb-32">
            <Container>
                <h1 className="text-title-1 text-balance">Moving out? Find who moves in next</h1>
                <p className="mt-3 max-w-2xl text-lead text-label-2">Post the flat with your own photos and the day you leave. Renters call you or the owner, and nobody pays a broker.</p>
                <PostFlat areas={rentAreas(areas)} stats={stats} leaving />
            </Container>
        </div>
    );
}
