import { AT_MARKET_BAND, formatINR } from '@/utils/market';

/**
 * Rents that renters tell us, never mixed with listings. They live in their own
 * table (phase 25) and are only compared with each other.
 */

/** A usual rent is named once this many renters gave theirs. The views and add_rent() enforce it. */
export const MIN_RENTERS = 5;

/** What a rent can be for each size. add_rent() refuses the rest: a zero too many or too few. */
export const RENT_LIMITS: Record<string, [low: number, high: number]> = {
    '1RK': [3000, 60000],
    '1BHK': [4000, 150000],
    '2BHK': [6000, 300000],
    '3BHK': [8000, 600000],
    '4BHK': [12000, 1000000],
};
export const RENT_SIZES = Object.keys(RENT_LIMITS);

/** Reads a rent the way people type it: "38,000", "₹38000", "38k", "1.2 lakh". */
export function readRent(text: string): number | null {
    const m = text.trim().toLowerCase().replace(/^(₹|rs\.?|inr)\s*/, '').match(/^(\d[\d,]*(?:\.\d+)?)\s*(k|l|lac|lakhs?)?$/);
    if (!m) return null;
    const n = Math.round(parseFloat(m[1].replace(/,/g, '')) * (!m[2] ? 1 : m[2] === 'k' ? 1000 : 100000));
    return n > 0 ? n : null;
}

/** Why a rent can't be right, in words, or null when it can. */
export function rentProblem(size: string, rent: number | null): string | null {
    const [low, high] = RENT_LIMITS[size];
    if (!rent) return 'Enter the rent as a number, like 38,000.';
    if (rent < low || rent > high) return `${formatINR(rent)} a month doesn't look right for a ${size}. Check the zeros.`;
    return null;
}

export interface MyRent { area: number; size: string; rent: number }

/** The page a card links to. A friend who opens it finds the same area and size picked. */
export const myRentQuery = ({ area, size, rent }: MyRent) => `a=${area}&s=${size}&r=${rent}`;

/** Reads myRentQuery back. Anything that isn't a possible rent is dropped. */
export function readMyRent(get: (key: string) => string | null | undefined): Partial<MyRent> {
    const out: Partial<MyRent> = {};
    const a = get('a') ?? '', s = get('s') ?? '', r = get('r') ?? '';
    if (/^\d{1,9}$/.test(a)) out.area = Number(a);
    if (Object.hasOwn(RENT_LIMITS, s)) out.size = s;
    if (out.size && /^\d{4,7}$/.test(r) && !rentProblem(out.size, Number(r))) out.rent = Number(r);
    return out;
}

/** How many renters gave a rent for one area and size, and the middle one from MIN_RENTERS up. */
export interface RenterRents { count: number; median: number | null }

/** The answer in two lines: how the rent compares, and what that rests on. */
export function compareRent(rent: number, { count, median }: RenterRents): { big: string; sub: string; enough: boolean } {
    if (!median || count < MIN_RENTERS) {
        const more = Math.max(1, MIN_RENTERS - count);
        return {
            enough: false,
            big: `${count} ${count === 1 ? 'rent' : 'rents'} so far`,
            sub: `Too few to compare. ${more} more and we can say what's usual here.`,
        };
    }
    const gap = Math.abs(rent - median);
    const usual = gap / median <= AT_MARKET_BAND;
    return {
        enough: true,
        big: usual ? 'About the usual rent' : `${formatINR(gap)} ${rent < median ? 'below' : 'above'} usual`,
        sub: `The usual is ${formatINR(median)}, from ${count} renters.`,
    };
}

/** The WhatsApp message. The link under it previews as the card. */
export function shareText({ size, rent }: MyRent, areaName: string, rents: RenterRents, url: string): string {
    const c = compareRent(rent, rents);
    const mine = `I pay ${formatINR(rent)} for a ${size} in ${areaName}.`;
    const answer = !c.enough
        ? `RentWise needs ${Math.max(1, MIN_RENTERS - rents.count)} more ${size} rents there to say what's usual.`
        : c.big.startsWith('About') ? `That's about usual there, going by ${rents.count} renters.` : `That's ${c.big} there, going by ${rents.count} renters.`;
    return `${mine} ${answer}\nWhat do you pay? No login needed.\n${url}`;
}

const rest = (path: string, init?: RequestInit) => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('No database');
    return fetch(`${url}/rest/v1/${path}`, {
        ...init,
        cache: 'no-store',
        signal: AbortSignal.timeout(8000),
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    });
};

/**
 * Read straight from the database, not from the half-hour copies other pages use:
 * the card is drawn seconds after a rent was added and has to count it.
 */
export async function getRenterRents(area: number, size: string): Promise<RenterRents> {
    const where = `area_id=eq.${area}&property_type=eq.${encodeURIComponent(size)}`;
    const [counts, stats] = await Promise.all([
        rest(`paid_rent_counts?select=count&${where}`),
        rest(`paid_rent_stats?select=median,count&${where}`),
    ]);
    if (!counts.ok || !stats.ok) throw new Error('Rents did not load');
    const [c] = await counts.json() as { count: number }[];
    const [s] = await stats.json() as { median: number; count: number }[];
    return { count: s?.count ?? c?.count ?? 0, median: s?.median ?? null };
}

export type AddRentAnswer = ({ ok: true } & RenterRents) | { ok: false; why: 'rent' | 'area' | 'busy' };

/** Adds a rent. `device` is a random id kept on the phone, so a second try replaces the first. */
export async function addRent({ area, size, rent }: MyRent, device: string): Promise<AddRentAnswer> {
    const res = await rest('rpc/add_rent', { method: 'POST', body: JSON.stringify({ p_area: area, p_size: size, p_rent: rent, p_device: device }) });
    if (!res.ok) throw new Error('Not saved');
    return res.json();
}
