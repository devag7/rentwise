import { SIZES } from '@/utils/flatFilters';

/**
 * City-wide searches people type into Google, each with a page of its own at
 * /bangalore/<slug>. Filtered /properties URLs are kept from crawlers, so these
 * are how such a search finds its flats. Searches a month in India, Dec 2026:
 * 1BHK 14,800, 2BHK 6,600, 1RK 5,400, 3BHK 1,300, furnished 1,300, below 5,000 880.
 */
export interface CitySearch {
    slug: string;
    /** "1BHK flats for rent in Bangalore" */
    title: string;
    /** For links: "1BHK", "Below ₹10,000" */
    label: string;
    size?: (typeof SIZES)[number];
    max?: number;
    furnishing?: 'Furnished';
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export const CITY_SEARCHES: CitySearch[] = [
    ...(['1RK', '1BHK', '2BHK', '3BHK'] as const).map((size) => ({
        slug: `${size.toLowerCase()}-for-rent`, title: `${size} for rent in Bangalore`, label: size, size,
    })),
    ...[5000, 10000, 15000, 20000].map((max) => ({
        slug: `house-for-rent-below-${max}`, title: `Houses and flats for rent in Bangalore below ${rupees(max)}`, label: `Below ${rupees(max)}`, max,
    })),
    { slug: 'furnished-flats-for-rent', title: 'Furnished flats for rent in Bangalore', label: 'Furnished', furnishing: 'Furnished' },
];

/** With fewer flats than this and no usual rents to list by area, a page is not worth a search result. */
export const MIN_FLATS = 6;
