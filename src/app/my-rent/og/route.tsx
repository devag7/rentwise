import { ogCard } from '@/utils/og';
import { createPublicClient } from '@/utils/supabase/public';
import { getAreas } from '@/utils/listings';
import { formatINR } from '@/utils/market';
import { compareRent, getRenterRents, readMyRent } from '@/utils/renterRents';

const EYEBROW = 'What renters pay in Bangalore';

/**
 * The card a renter shares: /my-rent/og?a=12&s=2BHK&r=38000. The comparison is
 * read from the database each time, never taken from the address.
 */
export async function GET(req: Request) {
    const q = new URL(req.url).searchParams;
    const { area, size, rent } = readMyRent((k) => q.get(k));
    let img;
    if (area && size && rent) {
        try {
            const [areas, rents] = await Promise.all([getAreas(createPublicClient()), getRenterRents(area, size)]);
            const name = areas.find((a) => a.area_id === area)?.name;
            if (name) img = ogCard({ eyebrow: EYEBROW, title: `${size} in ${name} at ${formatINR(rent)}`, ...pick(compareRent(rent, rents)) });
        } catch { /* the plain card below */ }
    }
    const plain = !img;
    img ??= ogCard({ eyebrow: EYEBROW, title: 'What do you pay?', sub: 'Add your rent and see how it compares with other renters. No login.' });
    img.headers.set('Cache-Control', `public, max-age=${plain ? 60 : 300}`);
    return img;
}

const pick = ({ big, sub }: { big: string; sub: string }) => ({ big, sub });
