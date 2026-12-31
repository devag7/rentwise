import type { Metadata } from 'next';
import Link from 'next/link';
import Container from '@/components/ui/Container';
import { createPublicClient, hasSupabaseEnv } from '@/utils/supabase/public';
import { getAreas } from '@/utils/listings';
import { rentAreas } from '@/utils/rentAreas';
import { getCachedMarketStats } from '@/utils/cachedReads';
import PostSheet from './PostSheet';

export const metadata: Metadata = {
    title: 'List many flats at once in Bangalore, free',
    description: 'For property managers and co-living operators: paste your rows from Excel or Google Sheets and list up to 50 Bangalore flats in one go. No fee, and tenants pay no brokerage.',
    alternates: { canonical: '/list-your-flat/sheet' },
};

export const revalidate = 3600;

export default async function ListFromSheet() {
    const [areas, stats] = await Promise.all([hasSupabaseEnv() ? getAreas(createPublicClient()) : [], getCachedMarketStats()]);
    return (
        <div className="pt-20 pb-24 sm:pt-26 sm:pb-32">
            <Container>
                <h1 className="text-title-1 text-balance">List all your flats from one sheet</h1>
                <p className="mt-3 max-w-2xl text-lead text-label-2">For people who manage homes for their owners. Paste up to 50 rows and send them together. <Link href="/list-your-flat" className="link">Only one flat?</Link></p>
                <PostSheet areas={rentAreas(areas)} stats={stats} />
            </Container>
        </div>
    );
}
