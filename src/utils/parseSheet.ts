import { parseFlatPost, type FlatPost } from '../../supabase/functions/_shared/flatPost';

/**
 * Turns rows copied from Excel or Google Sheets, or a CSV file, into flats.
 * Headings can be in any order and in most people's words for them. A row that
 * lacks an area, a size or a rent keeps its place and says what it needs.
 */
export interface SheetFlat {
    /** Row number in the sheet, headings being row 1. */
    row: number;
    areaId: number | null;
    /** What the sheet said, to show beside the question when no area matched. */
    areaText: string;
    type: string | null;
    rent: number | null;
    society: string | null;
    sqft: number | null;
    deposit: number | null;
    maintenance: number | null;
    bathrooms: number | null;
    floor: number | null;
    furnishing: FlatPost['furnishing'];
    tenants: string[];
    available: string | null;
    notes: string | null;
}

type Column = 'area' | 'size' | 'rent' | 'society' | 'sqft' | 'deposit' | 'maintenance' | 'bathrooms' | 'floor' | 'furnishing' | 'tenants' | 'available' | 'notes';

/** Read in this order, so "Rent per sqft" or "Carpet area" don't land in the wrong place. */
const HEADINGS: [Column, RegExp][] = [
    ['sqft', /sq\.?\s*(ft|feet)|sqft|\bsft\b|(carpet|built|super)[\s\w-]*area|^sba$/i],
    ['deposit', /deposit|advance|security/i],
    ['maintenance', /maint/i],
    ['furnishing', /furnish/i],
    ['tenants', /tenant|let to|suit|prefer|bachelor|famil/i],
    ['available', /avail|free|vacan|move|possession|ready/i],
    ['bathrooms', /bath|toilet/i],
    ['rent', /rent|price/i],
    ['society', /society|building|project|property|apartment|complex|^name$/i],
    ['area', /area|localit|location|neighbou?rhood|address/i],
    ['size', /bhk|size|type|config|unit|bed/i],
    ['floor', /floor/i],
    ['notes', /note|remark|descr|comment|detail/i],
];

export const BLANK_SHEET = 'Area,Size,Rent,Building,Sq ft,Deposit,Maintenance,Furnishing,Floor,Free from,Let to,Notes\n';
export const MAX_ROWS = 50;

/** Tabs when pasted from a spreadsheet, commas or semicolons in a file. Quoted cells may hold either, and line breaks. */
export function cells(text: string): string[][] {
    const first = text.slice(0, text.search(/\n|$/));
    const sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
    const rows: string[][] = [];
    let row: string[] = [], cell = '', quoted = false;
    const endCell = () => { row.push(cell.trim()); cell = ''; };
    const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
            if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
            else if (c === '"') quoted = false;
            else cell += c;
        } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; }
        else if (c === sep) endCell();
        else if (c === '\n') endRow();
        else if (c !== '\r' && c !== '\ufeff') cell += c;
    }
    endRow();
    return rows;
}

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The area a cell names: the same letters, or the longest area name inside it ("5th Block, Koramangala"). */
export function findArea(text: string, areas: { area_id: number; name: string }[]): number | null {
    const t = key(text);
    if (t.length < 3) return null;
    const inside = areas.filter((a) => { const k = key(a.name); return k === t || (k.length >= 5 && t.includes(k)) || (t.length >= 5 && k.startsWith(t)); })
        .sort((a, b) => Number(key(b.name) === t) - Number(key(a.name) === t) || b.name.length - a.name.length);
    return inside[0]?.area_id ?? null;
}

/** "₹35,000", "35k", "1.2 L" */
export function amount(text: string): number | null {
    const m = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k|l|lakh|lac)?/i);
    if (!m) return null;
    const n = Math.round(parseFloat(m[1]) * (!m[2] ? 1 : /^k/i.test(m[2]) ? 1_000 : 100_000));
    return n > 0 ? n : null;
}

const iso = (y: number, m: number, d: number) => {
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 && d > 0 ? t.toISOString().slice(0, 10) : null;
};

export function parseSheet(text: string, areas: { area_id: number; name: string }[], today = new Date()): { flats: SheetFlat[]; problem: string | null } {
    const [head, ...rows] = cells(text);
    if (!head) return { flats: [], problem: null };
    const at = new Map<Column, number>();
    head.forEach((h, i) => {
        const col = HEADINGS.find(([c, re]) => !at.has(c) && re.test(h))?.[0];
        if (col) at.set(col, i);
    });
    const lacks = (['area', 'size', 'rent'] as const).filter((c) => !at.has(c));
    if (lacks.length) return { flats: [], problem: `The first row needs headings. There is none for ${lacks.join(' or ')}.` };
    if (!rows.length) return { flats: [], problem: 'The headings are there. Add a row for each flat.' };

    const flats = rows.slice(0, MAX_ROWS).map((r, i): SheetFlat => {
        const get = (c: Column) => (at.has(c) ? r[at.get(c)!] ?? '' : '');
        const size = get('size'), free = get('available');
        const dmy = free.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/), ymd = free.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
        const rent = amount(get('rent'));
        const floor = get('floor');
        const months = get('deposit').match(/^(\d{1,2})\s*(?:months?|x)?$/i);
        return {
            row: i + 2,
            areaId: findArea(get('area'), areas), areaText: get('area'),
            type: parseFlatPost(/^\d$/.test(size) ? `${size} BHK` : size, today).type,
            rent: rent && rent >= 1_000 && rent <= 1_000_000 ? rent : null,
            society: get('society').slice(0, 80) || null,
            sqft: amount(get('sqft')),
            // "2" or "2 months" in a deposit column means months of rent.
            deposit: months && rent ? Number(months[1]) * rent || null : amount(get('deposit')),
            maintenance: /incl/i.test(get('maintenance')) ? null : amount(get('maintenance')),
            bathrooms: amount(get('bathrooms')),
            floor: /^g/i.test(floor) ? 0 : /\d/.test(floor) ? parseInt(floor.match(/\d+/)![0], 10) : null,
            furnishing: /^\s*(?:ff|full)/i.test(get('furnishing')) ? 'Furnished' : /^\s*(?:sf|semi)/i.test(get('furnishing')) ? 'Semi-Furnished' : /^\s*(?:uf|un|no)/i.test(get('furnishing')) ? 'Unfurnished' : parseFlatPost(get('furnishing'), today).furnishing,
            tenants: parseFlatPost(get('tenants'), today).tenants,
            available: ymd ? iso(+ymd[1], +ymd[2], +ymd[3]) : dmy ? iso(+dmy[3] + (dmy[3].length === 2 ? 2000 : 0), +dmy[2], +dmy[1]) : free ? parseFlatPost(`available ${free}`, today).available : null,
            notes: get('notes').slice(0, 1000) || null,
        };
    });
    return { flats, problem: rows.length > MAX_ROWS ? `Only the first ${MAX_ROWS} rows are shown. Send these, then the rest.` : null };
}

/** What a row still needs before it can be sent. */
export const needs = (f: SheetFlat): string[] => [
    ...(f.areaId ? [] : ['an area']), ...(f.type ? [] : ['a size']), ...(f.rent ? [] : ['a rent']),
];
