import type { Metadata } from 'next';
import MyRentForm from '@/components/MyRentForm';
import Container from '@/components/ui/Container';
import { createPublicClient } from '@/utils/supabase/public';
import { getAreas } from '@/utils/listings';
import { rentAreas } from '@/utils/rentAreas';
import { MIN_RENTERS, myRentQuery, readMyRent, type MyRent } from '@/utils/renterRents';

const TITLE = 'What do you pay? Rents from renters in Bangalore';
const DESCRIPTION = 'Add your area, flat size and rent, and see how it compares with what other renters in Bangalore pay. No login, no name.';

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

async function fromLink({ searchParams }: Props) {
    const q = await searchParams;
    return readMyRent((k) => { const v = q[k]; return Array.isArray(v) ? v[0] : v; });
}

// A shared link previews with that renter's card.
export async function generateMetadata(props: Props): Promise<Metadata> {
    const mine = await fromLink(props);
    const image = mine.area && mine.size && mine.rent ? `/my-rent/og?${myRentQuery(mine as MyRent)}` : '/my-rent/og';
    return {
        title: TITLE,
        description: DESCRIPTION,
        alternates: { canonical: '/my-rent' },
        openGraph: { title: TITLE, description: DESCRIPTION, images: [{ url: image, width: 1200, height: 630 }] },
        twitter: { card: 'summary_large_image', images: [image] },
    };
}

export default async function MyRentPage(props: Props) {
    const [all, { area, size }] = await Promise.all([getAreas(createPublicClient()), fromLink(props)]);
    const areas = rentAreas(all);
    return (
        <div className="pt-22 pb-24 sm:pt-26 sm:pb-32">
            <Container narrow>
                <h1 className="text-title-1 text-balance">What do you pay?</h1>
                <p className="mt-4 max-w-2xl text-lead text-label-2 text-balance">
                    Tell us your rent and see how it compares with other renters in your area. No login, and we don&apos;t ask who you are.
                </p>
                <MyRentForm className="mt-8" areas={areas} area={areas.some((a) => a.area_id === area) ? area : undefined} size={size} />
                <section className="mt-14" aria-labelledby="how-heading">
                    <h2 id="how-heading" className="text-title-3">Where the answer comes from</h2>
                    <ul className="mt-4 max-w-2xl list-disc space-y-2 pl-5 text-label-2 marker:text-label-3">
                        <li>Only rents that renters gave here. Listings aren&apos;t mixed in.</li>
                        <li>Same size, same area. We name a usual rent once {MIN_RENTERS} renters have given theirs.</li>
                        <li>One rent for each phone. If yours changes, send it again and it replaces the old one.</li>
                    </ul>
                </section>
            </Container>
        </div>
    );
}
