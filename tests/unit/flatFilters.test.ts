import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeSearch, parseFilters } from '../../src/utils/flatFilters';
import { listingPhotos, seenAgo, suitsLine } from '../../src/utils/display';

const parse = (qs: string) => { const p = new URLSearchParams(qs); return parseFilters((k) => p.get(k)); };

test('reads a search from the URL, old links included', () => {
    const f = parse('area_id=12&property_type=2BHK&max_rent=40000&verdict=under&parking=true&sort_by=price_asc');
    assert.equal(f.area, 12);
    assert.deepEqual(f.sizes, ['2BHK']);
    assert.equal(f.max, 40000);
    assert.equal(f.verdict, 'under');
    assert.equal(f.parking, true);
    assert.equal(f.sort, 'price_asc');
    assert.equal(f.page, 1);
});

test('equal searches are equal: size order and junk do not matter', () => {
    assert.deepEqual(parse('property_type=3BHK,2BHK'), parse('property_type=2BHK,3BHK,9XX&area_id=1;drop&sort_by=evil&max_rent=-5&page=0&suits=cats'));
});

test('describes the search in words', () => {
    assert.equal(describeSearch(parse('')), 'Flats for rent in Bangalore');
    assert.equal(describeSearch(parse('property_type=1BHK,2BHK&max_rent=40000'), 'HSR Layout'), '1BHK and 2BHK flats for rent in HSR Layout under ₹40,000');
});

test('says who a flat is let to', () => {
    assert.equal(suitsLine(['Family', 'Bachelors', 'Company']), 'Family or bachelors');
    assert.equal(suitsLine(['Family']), 'Family only');
    assert.equal(suitsLine(['Bachelors (women)']), 'Single women only');
    assert.equal(suitsLine(['Family', 'Bachelors (men)']), 'Family or single men');
    assert.equal(suitsLine(['Company']), 'Company lease only');
    assert.equal(suitsLine([]), null);
});

test('photos and last-seen dates', () => {
    assert.deepEqual(listingPhotos('https://a/1.jpg, https://a/2.jpg,'), ['https://a/1.jpg', 'https://a/2.jpg']);
    assert.deepEqual(listingPhotos('https://assets.nobroker.in/static/img/x_notxt.jpg'), []);
    const now = Date.parse('2026-12-25T06:00:00Z');
    assert.equal(seenAgo('2026-12-25T01:00:00Z', now), 'Seen today');
    assert.equal(seenAgo('2026-12-20T01:00:00Z', now), 'Seen 5 days ago');
    assert.equal(seenAgo(null, now), null);
});
