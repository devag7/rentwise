import test from 'node:test';
import assert from 'node:assert/strict';
import { addressAdvisorsPage, allowedByRobots, homeraagaPosts, housingBangalorePosts, kotsBuilding, SOURCES } from '../../supabase/functions/_shared/sources';

const TODAY = new Date('2026-12-31T06:00:00Z');

test('robots.txt: longest rule wins, other crawlers’ rules are not ours', () => {
    const kots = 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\nDisallow: /*?*\nDisallow: /api/\nAllow: /*/_payload.json\n';
    assert.equal(allowedByRobots(kots, '/bangalore/hennur/kots-aube/_payload.json'), true);
    assert.equal(allowedByRobots(kots, '/bangalore?page=2'), false);
    assert.equal(allowedByRobots(kots, '/api/flats'), false);
    const aa = 'User-agent: *\nDisallow: /properties-listing?\nDisallow: /properties-listing/?\n';
    assert.equal(allowedByRobots(aa, '/properties-listing?type=RENT'), false);
    assert.equal(allowedByRobots(aa, '/project/2-bhk'), true);
    assert.equal(allowedByRobots('User-agent: a\nUser-agent: *\nDisallow: /x$', '/x'), false);
    assert.equal(allowedByRobots('User-agent: a\nUser-agent: *\nDisallow: /x$', '/xy'), true);
    assert.equal(allowedByRobots('', '/anything'), true);
    assert.equal(allowedByRobots('User-agent: *\nDisallow:\n', '/anything'), true);
});

/** Nuxt's own format: values are indexes into one list. */
const payload = (value: unknown) => {
    const cells: unknown[] = [];
    const put = (v: unknown): number => {
        const i = cells.push(null) - 1;
        cells[i] = Array.isArray(v) ? v.map(put) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, put(x)])) : v;
        return i;
    };
    put(value);
    return JSON.stringify(cells);
};

test('KOTS: same size and rent in one building is one listing; booked flats are left out', () => {
    const flat = { flat_type: '1 BHK', selling_price: 23800, built_up_area: '400 square feet', status: 1, archived: 0, flat_available_status: 1, flat_next_booking_status: 'Not booked' };
    const found = kotsBuilding('/bangalore/hennur/kots-aube', payload({ data: { menu: null, page: { display_location: 'Hormavu, Hennur', flats: [
        flat, { ...flat, built_up_area: '420' }, { ...flat, selling_price: 25800 }, { ...flat, flat_type: 'Studio', built_up_area: null },
        { ...flat, flat_next_booking_status: 'Booked' }, { ...flat, archived: 1 }, { ...flat, selling_price: 0 },
    ] } } }));
    assert.deepEqual(found.map((f) => [f.id, f.type, f.rent, f.sqft, f.units]), [
        ['kots-hennur-kots-aube-1BHK-23800', '1BHK', 23800, 400, 2],
        ['kots-hennur-kots-aube-1BHK-25800', '1BHK', 25800, 400, 1],
        ['kots-hennur-kots-aube-1RK-23800', '1RK', 23800, null, 1],
    ]);
    assert.deepEqual(found[0].areas, ['Hennur', 'Horamavu']);
    assert.deepEqual(kotsBuilding('/x/y', payload({ data: {} })), []);
});

test('HomeRaaga: rentals changed in the last weeks, with the rent from the text', () => {
    const post = (slug: string, modified: string, title: string, text: string) => ({ slug, modified, link: `https://homeraaga.com/properties/${slug}/`, title: { rendered: title }, content: { rendered: `<p>${text}</p>` } });
    const found = homeraagaPosts([
        post('4-bhk-villa-sunny-brooks-sarjapur-road_pr21598509_r', '2026-12-31T10:36:15', '4 BHK Villa Sunny Brooks, Sarjapur Road', 'PR21598509: A 4bhk Fully Furnished East facing 4000 Sq.ft Villa &#8211; Sunny Brooks, is available for rent for a price of Rs. 2 Lakh'),
        post('3-bhk-old_pr1_r', '2026-08-01T10:00:00', '3 BHK Apartment X, Hebbal', 'for a price of Rs. 90 K'),
        post('3-bhk-sale_pr2_s', '2026-12-30T10:00:00', '3 BHK Apartment Y, Hebbal', 'for a price of Rs. 2 Cr'),
    ], TODAY);
    assert.deepEqual(found, [{ id: 'homeraaga-pr21598509', areas: ['Sarjapur Road'], kind: 'Villa', type: '4BHK', rent: 200000, sqft: 4000, url: 'https://homeraaga.com/properties/4-bhk-villa-sunny-brooks-sarjapur-road_pr21598509_r/' }]);
});

test('Address Advisors: the home’s own price, never the headline of one already let', () => {
    const page = (price: string, day = '2026-11-22') => `<script type="application/ld+json">{"@type":"PostalAddress","addressLocality":"Bellandur"}</script><img src="https://x/projects/${Date.parse(day)}-8.jpg"><h1>3 BHK Flats for Rent in Sobha Hibiscus</h1>₹55,000 Onwards <b>Available Configuration:</b>3 BHK<p>SBA 1700 Sq.ft</p>Bedroom 3 Price <span>₹${price}</span>Calculate EMI`;
    const f = addressAdvisorsPage('/project/sobha-hibiscus', page('70000'), TODAY)!;
    assert.deepEqual([f.rent, f.type, f.sqft, f.areas], [70000, '3BHK', 1700, ['Bellandur']]);
    assert.equal(addressAdvisorsPage('/p', page('1.05 L'), TODAY)!.rent, 105000);
    for (const p of ['Rented out', 'Price on Request', '1.3 Cr', '2.50']) assert.equal(addressAdvisorsPage('/p', page(p), TODAY), null, p);
    assert.equal(addressAdvisorsPage('/p', page('70000', '2026-07-01'), TODAY), null);
    assert.equal(addressAdvisorsPage('/p', '', TODAY), null);
});

test('HousingBangalore: recent whole homes with a rent, and no phone number anywhere', () => {
    const entry = (title: string, text: string, published = '2026-12-24T10:00:00+05:30') => ({ id: { $t: 'tag:blogger.com,1999:blog-1.post-77' }, published: { $t: published }, title: { $t: title }, content: { $t: text }, category: ['2 BHK FLAT', 'Bangalore', 'Rent', 'Varthur'].map((term) => ({ term })), link: [{ rel: 'alternate', href: 'http://www.housingbangalore.com/a.html' }] });
    const title = '2 BHK Flat for Rent in MidTown Opulent, Sorahunase Road, Varthur, Bangalore';
    const found = housingBangalorePosts([
        entry(title, 'OWNER WHATSAPP 9876543210<br>RENT:<br>35000 (Negotiable)<br>Area:1175 sq ft'),
        entry('Room available for rent for Male in Hoodi, Bangalore', 'Rent: 14k'),
        entry(title, 'OWNER 9876543210'),
        entry(title, 'Rent 35k', '2026-10-01T10:00:00+05:30'),
    ], TODAY);
    assert.equal(found.length, 1);
    assert.deepEqual(found[0], { id: 'housingbangalore-77', areas: ['Varthur', 'Varthur', 'Sorahunase Road', 'MidTown Opulent'], kind: 'Flat', type: '2BHK', rent: 35000, sqft: 1175, url: 'https://www.housingbangalore.com/a.html' });
    assert.doesNotMatch(JSON.stringify(found), /98765/);
});

test('Address Advisors reads a share of its pages a day and keeps the rest', async () => {
    const aa = SOURCES.find((s) => s.key === 'addressadvisors')!;
    const urls = Array.from({ length: 100 }, (_, i) => `/project/rent-${i}`);
    const asked: string[] = [];
    const r = await aa.collect(async (p) => { asked.push(p); return p === '/sitemap.xml' ? urls.map((u) => `<loc>https://residential.addressadvisors.com${u}</loc>`).join('') : ''; }, TODAY);
    assert.ok(asked.length <= 41);
    assert.equal(r.keep!.length + asked.length - 1, 100);
});
