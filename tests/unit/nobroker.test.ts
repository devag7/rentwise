// Unit tests for the NoBroker page reader. Run: pnpm run test:unit
// Fixtures are synthetic but copy the shape of the real pages (checked 25 Dec 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    NOBROKER_AREAS, areaOf, areaPageUrl, detailStatus, listingObjects, pageAt, pageData, photoUrls, roomType, toListing,
    buildingName, type RawNoBroker,
} from '../../supabase/functions/_shared/nobroker.ts';

const ID = '8aa9b3a3a26a078901a26a5edee326df';
const photo = (n: number, extra = {}) => ({
    state: 'APPROVED',
    imagesMap: {
        thumbnail: `${ID}_${n}_111_thumbnail.jpg`,
        original: `${ID}_${n}_222_original.jpg`,
        large: `${ID}_${n}_333_large.jpg`,
        medium: `${ID}_${n}_444_medium.jpg`,
    },
    ...extra,
});
const raw = (over: Partial<RawNoBroker> = {}): RawNoBroker => ({
    id: ID,
    propertyTitle: '1 BHK House for Rent  In Indiranagar',
    type: 'BHK1', rent: 36000, deposit: 75000, propertySize: 1200, bathroom: 1, balconies: 1, floor: 0, totalFloor: 5,
    furnishing: 'FULLY_FURNISHED', parking: 'TWO_WHEELER', negotiable: false, forLease: false, sharedAccomodation: false,
    propertyType: 'RENT', city: 'bangalore', locality: 'Indiranagar', nbLocality: 'Indiranagar',
    address: 'Independent House, Leela palace road, Indiranagar, bangalore', society: 'Independent House',
    latitude: 12.9783692, longitude: 77.6408356,
    detailUrl: `/property/1-bhk-apartment-for-rent-in-indiranagar-bangalore-for-rs-36000/${ID}/detail`,
    active: true, availableFrom: 1797013800000, activationDate: 1797863111000,
    maintenanceIncluded: false, formattedMaintenanceAmount: '2,500',
    amenitiesMap: { LIFT: true, PB: true, GYM: false, NEWCODE: true },
    leaseType: 'COMPANY', leaseTypeNew: ['ANYONE'],
    aea__: { PET: { value: 'NO' }, NON_VEG_ALLOWED: { value: 'NON_VEG_ALLOWED' }, GATED_SECURITY: { value: 'SECURITY_ONLY' } },
    photos: [photo(1), photo(2, { displayPic: true }), photo(3, { state: 'REJECTED' })],
    ...over,
});

/** A page the way Next.js streams it: one JSON text cut into script pushes at arbitrary points. */
const asPage = (text: string, cuts: number[]) => {
    const parts: string[] = [];
    let at = 0;
    for (const c of [...cuts, text.length]) { parts.push(text.slice(at, c)); at = c; }
    return `<html><script>(self.__next_f=self.__next_f||[]).push([0])</script>${
        parts.map((p) => `<script>self.__next_f.push(${JSON.stringify([1, p]).replace(/</g, '\\u003c')})</script>`).join('')
    }</html>`;
};

test('finds every listing in a streamed page, once, even with braces and quotes in text', () => {
    const a = raw({ society: 'The "Curly {" Heights' });
    const b = raw({ id: ID.replace('8', '9'), propertyTitle: '2 BHK Flat In Sri } Residency for Rent  In Domlur' });
    const text = `5:["$","div",null,{"data":{"list":[${JSON.stringify(a)},${JSON.stringify(b)}]},"again":${JSON.stringify(a)}}]\n`;
    const found = listingObjects(pageData(asPage(text, [40, 300, 1500])));
    assert.deepEqual(found.map((o) => o.id), [a.id, b.id]);
    assert.equal(found[0].society, 'The "Curly {" Heights');
});

test('a page with no listings gives none', () => {
    assert.deepEqual(listingObjects(pageData('<html><body>Sorry</body></html>')), []);
    assert.deepEqual(listingObjects(pageData(asPage('1:{"propertyTitle":1}', []))), []);
});

test('maps a listing without inventing anything', () => {
    const l = toListing(raw(), 'Indiranagar')!;
    assert.equal(l.external_id, `nobroker-${ID}`);
    assert.equal(l.address, '1 BHK House for Rent In Indiranagar');
    assert.equal(l.property_type, '1BHK');
    assert.equal(l.furnishing_status, 'Furnished');
    assert.equal(l.parking, true);
    assert.match(l.source_url, /^https:\/\/www\.nobroker\.in\/property\/.+\/detail$/);
    assert.deepEqual(l.extra, {
        society: null, maintenance: 2500, maintenance_included: false, floor: 0, total_floors: 5, balconies: 1,
        parking_for: 'Bike', tenants: ['Family', 'Bachelors', 'Company'], pets_allowed: false, nonveg_allowed: true,
        gated: true, negotiable: false, available_from: '2026-12-11', posted_at: '2026-12-21T14:25:11.000Z',
        amenities: ['Lift', 'Power backup'],
    });

    const bare = toListing(raw({
        furnishing: undefined, parking: undefined, deposit: 0, propertySize: 1, bathroom: undefined, floor: undefined,
        formattedMaintenanceAmount: '', amenitiesMap: undefined, aea__: { PET: { value: 'MAYBE' } }, leaseType: undefined,
        leaseTypeNew: undefined, latitude: 0, longitude: 0, photos: [], availableFrom: undefined,
    }), 'Indiranagar')!;
    assert.equal(bare.size, null);
    assert.equal(bare.parking, null);
    assert.equal(bare.deposit, null);
    assert.equal(bare.latitude, null);
    assert.equal(bare.image_url, '');
    assert.equal(bare.extra!.maintenance, null);
    assert.equal(bare.extra!.pets_allowed, null);
    assert.equal(bare.extra!.tenants, null);
    assert.equal(bare.extra!.amenities, null);
});

test('leaves out what is not a whole flat for monthly rent', () => {
    for (const o of [
        { forLease: true }, { sharedAccomodation: true }, { active: false }, { propertyType: 'SALE' }, { city: 'mumbai' },
        { rent: 200 }, { type: 'SHOP' }, { detailUrl: 'javascript:alert(1)' }, { id: 'nope' },
    ] as Partial<RawNoBroker>[]) assert.equal(toListing(raw(o), 'Indiranagar'), null, JSON.stringify(o));
});

test('photos use the real name of the large size, display photo first, approved only', () => {
    const base = `https://images.nobroker.in/images/${ID}/${ID}`;
    assert.deepEqual(photoUrls(raw()), [`${base}_2_333_large.jpg`, `${base}_1_333_large.jpg`]);
    assert.deepEqual(photoUrls(raw({ photos: [{ imagesMap: { large: '../../x.jpg' } }] })), []);
    assert.equal(photoUrls(raw({ photos: Array.from({ length: 30 }, (_, i) => photo(i)) })).length, 12);
});

test('files a flat under a neighbourhood, never a road or the city', () => {
    assert.equal(areaOf(raw({ nbLocality: 'Krishnarajapura' })), 'KR Puram');
    assert.equal(areaOf(raw({ nbLocality: 'RR Nagar' })), 'Rajarajeshwari Nagar');
    for (const [from, to] of [['J. P. Nagar', 'JP Nagar'], ['J.P. Nagar', 'JP Nagar'], ['C V Raman Nagar', 'CV Raman Nagar'], ['HSR Layout', 'HSR Layout'], ['K R Puram', 'KR Puram'], ['BTM Layout', 'BTM Layout'], ['Hudi', 'Hoodi']]) {
        assert.equal(areaOf(raw({ nbLocality: from })), to);
    }
    assert.equal(areaOf(raw({ nbLocality: '100 Feet Road', breadcrumbUrls: [] }), 'Koramangala'), 'Koramangala');
    assert.equal(areaOf(raw({ nbLocality: 'East Bangalore', breadcrumbUrls: [{}, { name: 'Hoodi' }] }), 'Whitefield'), 'Hoodi');
    assert.equal(areaOf(raw({ nbLocality: 'Lakeview Residency' }), 'Hennur'), 'Hennur');
    assert.equal(areaOf(raw({ nbLocality: undefined })), null);
});

test('room types', () => {
    assert.deepEqual(['RK1', 'BHK1', 'BHK3', 'BHK4PLUS', 'OFFICE', undefined].map(roomType), ['1RK', '1BHK', '3BHK', '4BHK', null, null]);
});

test("reads a listing page's status, and says nothing when the page doesn't", () => {
    assert.equal(detailStatus(`<a href="/${ID}/"></a>{"active":true}`, ID), true);
    assert.equal(detailStatus(`<a href="/${ID}/"></a>{"active": false,"state":"SUSPENDED"}`, ID), false);
    assert.equal(detailStatus(`<a href="/${ID}/"></a>{"active":true}{"active":false}`, ID), null);
    assert.equal(detailStatus('{"active":false}', ID), null);
    assert.equal(detailStatus(`<p>${ID}</p>`, ID), null);
});

test('page rotation reads every first page before any second page', () => {
    const n = NOBROKER_AREAS.length;
    assert.equal(new Set(NOBROKER_AREAS.map(([s]) => s)).size, n);
    assert.equal(new Set(NOBROKER_AREAS.map(([, a]) => a)).size, n);
    assert.deepEqual(pageAt(0, 3), { slug: NOBROKER_AREAS[0][0], area: NOBROKER_AREAS[0][1], page: 1 });
    assert.equal(pageAt(n, 3).page, 2);
    assert.deepEqual(pageAt(n * 3, 3), pageAt(0, 3));
    assert.equal(areaPageUrl({ slug: 'koramangala', area: 'Koramangala', page: 1 }), 'https://www.nobroker.in/flats-for-rent-in-koramangala_bangalore');
    assert.equal(areaPageUrl({ slug: 'koramangala', area: 'Koramangala', page: 3 }), 'https://www.nobroker.in/flats-for-rent-in-koramangala_bangalore-page-3');
});

test("keeps a building's name and drops what isn't one", () => {
    const name = (s: string) => buildingName(s, 'Whitefield');
    assert.equal(name('Parthu Hallmark, Whitefield'), 'Parthu Hallmark');
    assert.equal(name('Lavyuk Cattleya Orchids&#40;fixed rent and deposit&#41;'), 'Lavyuk Cattleya Orchids');
    assert.equal(name('Villa Rosa'), 'Villa Rosa');
    for (const s of ['SB', 'standlone building', 'Standalone', 'Independent House', 'NA', '#66', '189, 2nd B Cross', 'whitefield', 'Apartment', '']) {
        assert.equal(name(s), null, s);
    }
});
