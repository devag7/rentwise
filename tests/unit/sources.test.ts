import test from 'node:test';
import assert from 'node:assert/strict';
import { addressAdvisorsPage, allowedByRobots, heliumOpen, heliumPage, homeraagaPosts, housingBangalorePosts, kotsBuilding, propHuntPage, SOURCES } from '../../supabase/functions/_shared/sources';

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

const heliumUrl = (path: string, freq: string, day = '2026-12-29') => `<url>\n<loc>https://helium.in${path}</loc>\n<lastmod>${day}T07:31:10.252Z</lastmod>\n<changefreq>${freq}</changefreq>\n<priority>0.8</priority>\n</url>`;

test('Helium: its sitemap tells the homes still to let from the ones already let', () => {
    const open = heliumOpen(`<urlset>${heliumUrl('/homes', 'weekly')}${heliumUrl('/homes?society=x-y', 'daily')}${heliumUrl('/homes/3-bhk-flat-for-rent-galaxy-orchid-park-seegehalli-GPneX', 'daily')}${heliumUrl('/homes/2-bhk-flat-for-rent-elv-kingsland-whitefield-8Bcvj', 'weekly')}${heliumUrl('/homes/2-bhk-flat-for-rent-x-varthur-AbCd1', 'daily', '2026-12-30')}</urlset>`);
    assert.deepEqual(open.map((h) => h.id), ['AbCd1', 'GPneX']);
    assert.equal(open[1].path, '/homes/3-bhk-flat-for-rent-galaxy-orchid-park-seegehalli-GPneX');
});

test('Helium: rent, size and area from the page’s own title and summary', () => {
    const home = { path: '/homes/3-bhk-flat-for-rent-galaxy-orchid-park-seegehalli-GPneX', id: 'GPneX', changed: 0 };
    const page = (title: string, about: string) => `<html><head><title>${title}</title><meta name="description" content="${about}"/></head></html>`;
    assert.deepEqual(heliumPage(home, page('3 BHK Flat for Rent in Galaxy Orchid Park, Seegehalli – ₹46,000', '3 BHK, 1,750 sq ft, floor 1 of 10 in Galaxy Orchid Park, Seegehalli for ₹46,000/month.')), {
        id: 'helium-GPneX', areas: ['Seegehalli'], kind: 'Flat', type: '3BHK', rent: 46000, sqft: 1750, url: `https://helium.in${home.path}`,
    });
    assert.equal(heliumPage(home, page('Rented: 4 BHK Flat for Rent in Adarsh Palm Meadows, Whitefield – ₹1,80,000', '')), null);
    assert.equal(heliumPage(home, page('Home not found', '')), null);
    assert.equal(heliumPage(home, ''), null);
});

test('Helium: a share of the homes is read each day and the rest are kept', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `h${String(i).padStart(3, '0')}x`);
    const xml = ids.map((id, i) => heliumUrl(`/homes/2-bhk-flat-for-rent-a-whitefield-${id}`, i < 140 ? 'daily' : 'weekly', i < 5 ? '2026-12-31' : '2026-11-01')).join('');
    const helium = SOURCES.find((s) => s.key === 'helium')!;
    const read = new Set<string>();
    for (let day = 0; day < 3; day++) {
        const asked: string[] = [];
        const r = await helium.collect(async (p) => { asked.push(p); return p === '/sitemap.xml' ? xml : '<title>2 BHK Flat for Rent in A, Whitefield – ₹40,000</title>'; }, new Date(TODAY.getTime() + day * 86_400_000));
        assert.ok(asked.length <= 61);
        assert.equal(r.flats.length + r.keep!.length, 140);
        r.flats.forEach((f) => read.add(f.id));
    }
    assert.equal(read.size, 140);
});

/** A card as PropHunt writes it. Its page holds each one twice, for phones and for desktops. */
const huntCard = (heading: string, building: string, rent: string, size: string, by: string, about = '') =>
    `<div role="link"><h2>${heading}</h2><span>residential</span><p>${building}</p><div><p>${rent}</p><p>${size}</p><p>Semi Furnished</p></div><p>By <!-- -->${by}</p><p>${about}</p><button>Show on map</button><button>Call Agent</button></div>`;
const hunt = (...cards: string[]) => `<html><head><script>{"data":"3 BHK Flat for Rent in Nowhere"}</script></head><body><h1>Flats for Rent in Bellandur</h1>${cards.join('')}${cards.join('')}</body></html>`;

test('PropHunt: rent, size and area from the card, each home once', () => {
    const c = { skipped: {} as Record<string, number>, skip(why: string) { this.skipped[why] = (this.skipped[why] ?? 0) + 1; } };
    const homes = propHuntPage('/bangalore/flat-for-rent-in-bellandur', hunt(
        huntCard('3 BHK Flat for Rent in Green Glen Layout', 'Sobha Hibiscus', '₹80K', '3 BHK', 'Agent • 18/12/2026', 'Bright 1,705 sq. ft home located in Bellandur, Bangalore at 80,500 a month'),
        huntCard('Villa for Rent in Sarjapura Road', 'Adarsh Palm Retreat', '2.5 L + maintenance', '4 BHK', 'Owner • 30/12/2026'),
        huntCard('2 BHK Independent House for Rent in Sultanpalya', '1st Cross 1st main KHB road', '25K', '2 BHK', 'Agent • 15/12/2026'),
        huntCard('3 BHK Flat for Rent', 'Abodh Valmark', 'Call for Price', '3 BHK', 'Owner • 31/12/2026'),
        huntCard('3 BHK Flat for Rent in Hebbal', 'Karle Zenith', '1 L', '3 BHK', 'Agent • 10/11/2026'),
        huntCard('1 BHK Flat for Rent in RT Nagar', 'Near the library', '15 L', '1 BHK', 'Agent • 12/12/2026', '24-month lease amount'),
        huntCard('2 BHK Flat for Rent in HSR Layout', 'NR Lake', '18K', '2 BHK', 'Agent • 20/12/2026', 'Single room for a flatmate'),
        huntCard('2 BHK Flat for Rent in HSR Layout', 'Call 98450 12345', '40K', '2 BHK', 'Agent • 20/12/2026'),
    ), TODAY, c);
    const page = 'https://prophunt.ai/bangalore/flat-for-rent-in-bellandur#:~:text=';
    assert.deepEqual(homes, [
        { id: 'prophunt-sobha-hibiscus-3BHK-80500', areas: ['Green Glen Layout', 'Bellandur', 'Sobha Hibiscus'], kind: 'Flat', type: '3BHK', rent: 80500, sqft: 1705, url: `${page}Sobha%20Hibiscus` },
        { id: 'prophunt-adarsh-palm-retreat-4BHK-250000', areas: ['Sarjapur Road', 'Adarsh Palm Retreat'], kind: 'Villa', type: '4BHK', rent: 250000, sqft: null, url: `${page}Adarsh%20Palm%20Retreat` },
        { id: 'prophunt-1st-cross-1st-main-khb-road-2BHK-25000', areas: ['Sultan Palya', '1st Cross 1st main KHB road'], kind: 'House', type: '2BHK', rent: 25000, sqft: null, url: `${page}1st%20Cross%201st%20main%20KHB%20road` },
    ]);
    assert.deepEqual(c.skipped, { 'no rent or size': 2, 'a lease, not rent': 2, 'not updated lately': 2, 'a room': 2, 'a number for a name': 2, 'posted twice': 3 });
    assert.doesNotMatch(JSON.stringify(homes), /98450/);
    assert.deepEqual(propHuntPage('/x', '', TODAY), []);
});

test('PropHunt: five seconds between reads, and the whole run fits one call', async () => {
    const source = SOURCES.find((s) => s.key === 'prophunt')!;
    const asked: string[] = [];
    const r = await source.collect(async (p) => { asked.push(p); return hunt(huntCard('2 BHK Flat for Rent in Bellandur', 'Salarpuria', '45K', '2 BHK', 'Agent • 18/12/2026')); }, TODAY);
    assert.equal(r.flats.length, 1);
    assert.equal(source.pause, 5_000);
    assert.ok(asked.length * source.pause! < 100_000);
});
