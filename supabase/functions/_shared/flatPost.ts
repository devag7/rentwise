/**
 * Reads a rental post the way people write them ("2BHK semi furnished, rent 35k,
 * deposite 1 lakh, 1175 sqft, 2nd floor") into the fields of a flat.
 * Only what the post says: anything it leaves out stays null. No imports, so the
 * site's form and the collectors use the same file.
 */
export interface FlatPost {
    type: string | null;
    rent: number | null;
    sqft: number | null;
    deposit: number | null;
    maintenance: number | null;
    furnishing: 'Furnished' | 'Semi-Furnished' | 'Unfurnished' | null;
    bathrooms: number | null;
    floor: number | null;
    totalFloors: number | null;
    parking: boolean | null;
    pets: boolean | null;
    tenants: string[];
    /** YYYY-MM-DD */
    available: string | null;
}

// "35,000", "35k", "35 K", "1.2 lakh", "1L", "3,10,000"
const MONEY = String.raw`(?:₹|rs\.?|inr)?\s*(\d{1,3}(?:,\d{2,3})+|\d+(?:\.\d+)?)(?:\s*(k|thousand|lakhs?|lacs?|l)\b)?(?![\d.,]*\s*(?:sq|sft|bhk|months?\b|mos?\b|%|km|min))\b`;

function money(amount: string, unit: string | undefined): number {
    const n = parseFloat(amount.replace(/,/g, ''));
    const u = (unit ?? '').toLowerCase();
    return Math.round(n * (u.startsWith('l') ? 100_000 : u ? 1_000 : 1));
}

/** The first amount that follows one of `words`, within a short distance on the same line. */
function after(text: string, words: string, min: number, max: number): number | null {
    const re = new RegExp(String.raw`(?<![a-z])(?:${words})\b[^\d\n₹]{0,25}${MONEY}`, 'gi');
    for (const m of text.matchAll(re)) {
        const n = money(m[1], m[2]);
        if (n >= min && n <= max) return n;
    }
    return null;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "from 1st Jan", "available 15 February 2027", "5/2/2027" (day first). Without a year, the next such day. */
function dateIn(text: string, today: Date): string | null {
    const iso = (y: number, m: number, d: number) => {
        const t = new Date(Date.UTC(y, m, d));
        return t.getUTCMonth() === m && d > 0 ? t.toISOString().slice(0, 10) : null;
    };
    const lead = String.raw`(?:available|vacant|free|move[ -]?in|ready|possession)[^\n\d]{0,40}`;
    const words = text.match(new RegExp(String.raw`${lead}(\d{1,2})(?:st|nd|rd|th)?\s*(?:of\s*)?(${MONTHS.join('|')})[a-z]*\.?,?\s*(20\d\d)?`, 'i'));
    if (words) {
        const m = MONTHS.indexOf(words[2].toLowerCase());
        if (words[3]) return iso(+words[3], m, +words[1]);
        const y = today.getUTCFullYear();
        const soon = iso(y, m, +words[1]);
        // A day up to three months back was meant for this year; anything older, for the next.
        return soon && Date.parse(soon) < today.getTime() - 92 * 86_400_000 ? iso(y + 1, m, +words[1]) : soon;
    }
    const nums = text.match(new RegExp(String.raw`${lead}(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d)`, 'i'));
    if (nums) return iso(+nums[3], +nums[2] - 1, +nums[1]);
    if (/\b(?:available|move[ -]?in|ready|vacant)\s*(?:to\s+(?:move|occupy)(?:\s+in)?)?\s*(?:from\s+)?:?\s*(?:immediate(?:ly)?|now|today)\b|\bimmediate(?:ly)?\s+(?:available|possession|move|occupancy)|\bready to (?:move|occupy)\b/i.test(text)) {
        return today.toISOString().slice(0, 10);
    }
    return null;
}

export function parseFlatPost(input: string, today = new Date()): FlatPost {
    // Bold and italics from WhatsApp, non-breaking spaces, and phone numbers are noise here.
    const text = input.slice(0, 8000)
        .replace(/[*_~`]/g, ' ')
        .replace(/(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, ' ')
        .replace(/[ \t\u00a0]+/g, ' ')
        // "RENT:" on one line and "25K" on the next.
        .replace(/:[^\S\n]*\n+\s*/g, ': ');

    let type: string | null = null;
    const bhk = text.match(/\b([1-9])(?:\.5)?\s*-?\s*(?:b\s*\.?\s*h\s*\.?\s*k|bed\s?rooms?|bed)\b/i);
    if (/\b1\s*-?\s*rk\b|\bstudio\b/i.test(text) && !bhk) type = '1RK';
    else if (bhk) type = `${bhk[1]}BHK`;

    // "Rent: 42,000 + 3,000 maintenance"; "35000/month"; "for 35k". Never the deposit.
    const noDeposit = text.replace(new RegExp(String.raw`(?:security|advance|deposit\w*)[^\d\n]{0,25}${MONEY}`, 'gi'), ' ');
    const perMonth = noDeposit.match(new RegExp(String.raw`${MONEY}\s*(?:\/-?)?\s*(?:per month|a month|\/\s*mo(?:nth)?|p\.?m\b|monthly)`, 'i'));
    const inRange = (n: number) => (n >= 2_000 && n <= 1_000_000 ? n : null);
    // "₹46,000 | 1725 sq ft": one amount in rupees and nothing else it could be.
    const alone = new Set([...noDeposit.replace(/maint\w*[^\n]{0,40}/gi, ' ').matchAll(/(?:₹|\brs\.?)\s*(\d{1,3}(?:,\d{2,3})+|\d{4,6})(?!\d)/gi)].map((m) => money(m[1], undefined)));
    const rent = after(noDeposit, String.raw`rent(?:al)?s?(?: amount| price| per month| expected)?|price|asking`, 2_000, 1_000_000)
        ?? (perMonth ? inRange(money(perMonth[1], perMonth[2])) : null)
        ?? (alone.size === 1 ? inRange([...alone][0]) : null);

    // "38k + 3,000 maintenance"
    const extra = text.match(new RegExp(String.raw`[+&]\s*${MONEY}\s*(?:for\s+|as\s+)?maint`, 'i'));
    const size = text.match(/(\d{1,2},\d{3}|\d{3,5})\s*(?:\+\s*)?(?:sq\.?\s*-?\s*(?:ft|feet|foot)|sft|s\.?f\.?t|square\s*f(?:ee|oo)t)/i);
    const sqft = size ? parseInt(size[1].replace(',', ''), 10) : null;

    let deposit = after(text, String.raw`(?:security\s+)?deposit\w*|advance|security`, 5_000, 10_000_000);
    if (deposit == null && rent) {
        const months = text.match(/(?:deposit\w*|advance)[^\n\d]{0,20}(\d{1,2})\s*months?|(\d{1,2})\s*months?['’]?s?\s*(?:rent\s*(?:as\s*)?)?(?:security\s*)?(?:deposit|advance)/i);
        const n = months ? +(months[1] ?? months[2]) : 0;
        if (n >= 1 && n <= 12) deposit = n * rent;
    }

    let furnishing: FlatPost['furnishing'] = null;
    if (/\bsemi[\s-]*furnish/i.test(text)) furnishing = 'Semi-Furnished';
    else if (/\bun[\s-]*furnish/i.test(text)) furnishing = 'Unfurnished';
    else if (/\b(?:fully?[\s-]*)?furnished\b/i.test(text)) furnishing = 'Furnished';

    const bath = text.match(/\b([1-9])\s*(?:attached\s*)?(?:bath(?:room)?s?|toilets?|washrooms?)\b/i);
    const fl = text.match(/\b(\d{1,2})(?:st|nd|rd|th)\s*floor|\bfloor\s*(?:no\.?|number)?\s*[:-]?\s*(\d{1,2})\b/i);
    const of = text.match(/\bfloor[^\n\d]{0,12}(?:\d{1,2}\s*)?(?:of|\/|out of)\s*(\d{1,2})\b/i);

    const no = (what: string) => new RegExp(String.raw`\b(?:no|not|without)\s+(?:${what})|(?:${what})\s*[:-]?\s*(?:not\s+allowed|no\b|not\s+available)`, 'i').test(text);
    const parking = /\bparking\b/i.test(text) ? !no(String.raw`(?:car\s+|bike\s+)?parking`) : null;
    const pets = no('pets?') ? false : /\bpets?\b[^\n]{0,15}(?:allowed|friendly|ok|welcome|yes)|\bpet[\s-]friendly\b/i.test(text) ? true : null;

    const tenants: string[] = [];
    const only = /\b(?:only\s+(?:for\s+)?famil(?:y|ies)|famil(?:y|ies)\s+only)\b/i.test(text);
    if (/\bfamil(?:y|ies)\b/i.test(text) && !no('famil(?:y|ies)')) tenants.push('Family');
    if (!only && !no('bachelors?')) {
        const women = /\b(?:ladies|women|girls|females?|bachelorettes?)\b/i.test(text), men = /\b(?:gents|men|boys|males?)\b/i.test(text);
        const any = /\bbachelors?\b/i.test(text);
        if (men || (any && !women)) tenants.push('Bachelors (men)');
        if (women || (any && !men)) tenants.push('Bachelors (women)');
    }

    return {
        type, rent,
        sqft: sqft && sqft >= 100 && sqft <= 20_000 ? sqft : null,
        deposit,
        maintenance: after(text, String.raw`maint[a-z]*(?: charges?)?`, 100, 100_000) ?? (extra ? money(extra[1], extra[2]) : null),
        furnishing,
        bathrooms: bath ? +bath[1] : null,
        floor: /\bground floor\b/i.test(text) ? 0 : fl ? +(fl[1] ?? fl[2]) : null,
        totalFloors: of ? +of[1] : null,
        parking, pets,
        tenants: tenants.length === 3 ? [] : tenants,
        available: dateIn(text, today),
    };
}
