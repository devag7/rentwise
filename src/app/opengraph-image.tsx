import { ogCard, OG_SIZE, OG_CONTENT_TYPE } from '@/utils/og';

export const alt = 'RentWise: Bangalore flats for rent, with the usual rent on each';
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function Image() {
    return ogCard({
        eyebrow: 'Bangalore rent index',
        title: 'Is your rent fair? Check it against real listings.',
        sub: 'From what similar flats asked over the last 90 days.',
    });
}
