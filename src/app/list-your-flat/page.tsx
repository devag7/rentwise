import type { Metadata } from 'next';
import Link from 'next/link';
import Container from '@/components/ui/Container';
import { createPublicClient, hasSupabaseEnv } from '@/utils/supabase/public';
import { getAreas } from '@/utils/listings';
import { rentAreas } from '@/utils/rentAreas';
import { getCachedMarketStats } from '@/utils/cachedReads';
import PostFlat from './PostFlat';

export const metadata: Metadata = {
    title: 'Post your property for rent in Bangalore, free',
    description: 'Post your flat or house for rent in a few minutes, with photos from your phone. See what similar flats nearby ask before you set the rent. No fee and no broker.',
    alternates: { canonical: '/list-your-flat' },
};

export const revalidate = 3600;

export default async function ListYourFlat() {
    const [areas, stats] = await Promise.all([
        hasSupabaseEnv() ? getAreas(createPublicClient()) : [],
        getCachedMarketStats(),
    ]);
    return (
        <div className="pt-20 pb-24 sm:pt-26 sm:pb-32">
            <Container>
                <h1 className="text-title-1">List your flat</h1>
                <p className="mt-3 max-w-2xl text-lead text-label-2">Free, with no broker. Renters contact you directly.</p>
                <p className="mt-2 max-w-2xl text-callout text-label-2"><Link href="/list-your-flat/sheet" className="link">Many flats? List them from a sheet</Link> or <Link href="/leaving-your-flat" className="link">moving out and need the next tenant?</Link></p>
                <PostFlat areas={rentAreas(areas)} stats={stats} />
            </Container>
        </div>
    );
}
