import Link from 'next/link';
import { CITY_SEARCHES } from '@/utils/citySearches';

const GROUPS = [
    {
        title: 'Flats in Bangalore',
        links: CITY_SEARCHES.map(s => ({ href: `/bangalore/${s.slug}`, label: s.label })),
    },
    {
        title: 'Renting',
        links: [
            { href: '/check', label: 'Check a rent' },
            { href: '/my-rent', label: 'What do you pay?' },
            { href: '/properties', label: 'Browse flats' },
            { href: '/bangalore/rent', label: 'Rent by area' },
        ],
    },
    {
        title: 'Data',
        links: [
            { href: '/insights', label: 'Rent index' },
            { href: '/data', label: 'Rent data' },
            { href: 'https://github.com/devag7/rentwise', label: 'Source code' },
        ],
    },
    {
        title: 'Owners',
        links: [
            { href: '/list-your-flat', label: 'List your flat' },
            { href: '/list-your-flat/sheet', label: 'List many flats' },
            { href: '/leaving-your-flat', label: 'Moving out?' },
            { href: '/login/landlord', label: 'Owner sign in' },
            { href: 'mailto:rentwise@devshipit.com', label: 'Contact' },
        ],
    },
];

export default function Footer() {
    return (
        <footer className="border-t border-separator bg-surface-2 text-callout text-label-2">
            <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,2fr)]">
                <div>
                    <p className="max-w-sm">
                        Usual rents are the middle of what similar flats asked over the last 90 days.
                        A price is only judged when at least three similar flats can be compared.
                    </p>
                    <p className="mt-6 text-footnote">
                        Built by{' '}
                        <a href="https://devshipit.com" className="link">Dev Agarwalla at DevShipIt</a>
                    </p>
                </div>
                <div className="grid grid-cols-2 gap-8 sm:grid-cols-4">
                    {GROUPS.map(g => (
                        <nav key={g.title} aria-label={g.title}>
                            <h2 className="mb-2 font-semibold text-label">{g.title}</h2>
                            <ul>
                                {g.links.map(l => (
                                    <li key={l.href}>
                                        <Link href={l.href} className="inline-flex min-h-9 items-center underline-offset-4 hover:text-label hover:underline">{l.label}</Link>
                                    </li>
                                ))}
                            </ul>
                        </nav>
                    ))}
                </div>
            </div>
        </footer>
    );
}
