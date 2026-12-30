import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rentAreas } from '../../src/utils/rentAreas';
import { MIN_RENTERS, RENT_LIMITS, compareRent, myRentQuery, readMyRent, readRent, rentProblem, shareText } from '../../src/utils/renterRents';

test('reads a rent the way people type it', () => {
    for (const [text, rent] of [['38,000', 38000], ['₹ 38000', 38000], ['Rs. 38k', 38000], ['1.2 lakh', 120000], ['1,20,000', 120000]] as const) assert.equal(readRent(text), rent);
    for (const text of ['', 'abc', '38000 per month', '-5', '0', '38 000 000 x']) assert.equal(readRent(text), null);
});

test('catches a zero too many or too few', () => {
    assert.equal(rentProblem('2BHK', 38000), null);
    assert.match(rentProblem('2BHK', 3800)!, /Check the zeros/);
    assert.match(rentProblem('2BHK', 380000)!, /₹3,80,000/);
});

test('names a usual rent only from five renters up', () => {
    assert.deepEqual(compareRent(38000, { count: 7, median: 42000 }), { enough: true, big: '₹4,000 below usual', sub: 'The usual is ₹42,000, from 7 renters.' });
    assert.equal(compareRent(43000, { count: 7, median: 42000 }).big, 'About the usual rent');
    assert.equal(compareRent(50000, { count: 5, median: 42000 }).big, '₹8,000 above usual');
    const few = compareRent(38000, { count: 1, median: null });
    assert.equal(few.enough, false);
    assert.equal(few.big, '1 rent so far');
    assert.match(few.sub, /4 more/);
    assert.equal(compareRent(38000, { count: 4, median: 42000 }).enough, false);
});

test('a shared link carries area, size and rent, and drops what it cannot be', () => {
    const mine = { area: 12, size: '2BHK', rent: 38000 };
    const read = (qs: string) => { const p = new URLSearchParams(qs); return readMyRent((k) => p.get(k)); };
    assert.deepEqual(read(myRentQuery(mine)), mine);
    assert.deepEqual(read('a=12&s=2BHK&r=99'), { area: 12, size: '2BHK' });
    assert.deepEqual(read('a=1;drop&s=toString&r=38000'), {});
    assert.match(shareText(mine, 'HSR Layout', { count: 2, median: null }, 'https://x/y'), /needs 3 more 2BHK rents/);
    assert.match(shareText(mine, 'HSR Layout', { count: 7, median: 42000 }, 'https://x/y'), /That's ₹4,000 below usual there, going by 7 renters\./);
});

test('the database step has the same limits', () => {
    const sql = readFileSync('db/migrations/supabase_migration_phase25_renter_rents.sql', 'utf8');
    for (const [size, [low, high]] of Object.entries(RENT_LIMITS)) assert.ok(sql.includes(`('${size}', ${low}, ${high})`), size);
    assert.ok(sql.includes(`having count(*) >= ${MIN_RENTERS};`) && sql.includes(`when n >= ${MIN_RENTERS} then`));
});

test('offers real localities once, not shops, buildings or misspellings', () => {
    const areas = ['Leo Tailors', 'Marathahalli', 'Marathalli', 'Marthalli', 'HSR Layout', 'Wipro Park'].map((name) => ({ name }));
    assert.deepEqual(rentAreas(areas).map((a) => a.name), ['Marathahalli', 'HSR Layout']);
});
