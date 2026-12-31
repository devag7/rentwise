import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANK_SHEET, amount, cells, findArea, needs, parseSheet } from '../../src/utils/parseSheet';

const AREAS = ['HSR Layout', 'Koramangala', 'Whitefield', 'Sarjapur', 'Sarjapur Road', 'Hebbal'].map((name, i) => ({ area_id: i + 1, name }));
const TODAY = new Date('2026-12-31T06:00:00Z');

test('rows pasted from a spreadsheet, headings in any order', () => {
    const { flats, problem } = parseSheet([
        'Property Name\tLocation\tConfiguration\tMonthly Rent\tCarpet Area (sqft)\tSecurity Deposit\tFurnishing\tAvailable From\tPreferred Tenants\tFloor',
        'Sobha Iris\tSarjapur road\t3 BHK\t₹62,000\t1,650\t3 months\tSemi furnished\t15/01/2027\tFamily\t4th',
        '\t5th Block, Koramangala\tStudio\t24k\t\t1,00,000\tFF\tImmediate\tBachelors\tGround',
    ].join('\n'), AREAS, TODAY);
    assert.equal(problem, null);
    assert.deepEqual(flats[0], {
        row: 2, areaId: 5, areaText: 'Sarjapur road', type: '3BHK', rent: 62000, society: 'Sobha Iris', sqft: 1650, deposit: 186000, maintenance: null,
        bathrooms: null, floor: 4, furnishing: 'Semi-Furnished', tenants: ['Family'], available: '2027-01-15', notes: null,
    });
    assert.deepEqual([flats[1].areaId, flats[1].type, flats[1].rent, flats[1].deposit, flats[1].furnishing, flats[1].available, flats[1].floor], [2, '1RK', 24000, 100000, 'Furnished', '2026-12-31', 0]);
    assert.deepEqual(flats[1].tenants, ['Bachelors (men)', 'Bachelors (women)']);
});

test('a CSV file with commas and line breaks inside quotes', () => {
    assert.deepEqual(cells('\ufeffa,b\r\n"x, y","say ""hi""\nthere"\r\n\r\n'), [['a', 'b'], ['x, y', 'say "hi"\nthere']]);
    const { flats } = parseSheet('Area,Size,Rent,Notes\nHSR Layout,2,"42,000","Lift, parking"\n', AREAS, TODAY);
    assert.deepEqual([flats[0].areaId, flats[0].type, flats[0].rent, flats[0].notes], [1, '2BHK', 42000, 'Lift, parking']);
});

test('a row says what it needs, and missing headings are named', () => {
    const { flats } = parseSheet('Area,BHK,Rent\nHSR Lyout,2BHK,30000\nHebbal,,on request\n', AREAS, TODAY);
    assert.deepEqual(flats.map(needs), [['an area'], ['a size', 'a rent']]);
    assert.equal(parseSheet('Sobha,x,30000', AREAS).problem, 'The first row needs headings. There is none for area or size or rent.');
    assert.equal(parseSheet('Area,Rent\nHebbal,3', AREAS).problem, 'The first row needs headings. There is none for size.');
    assert.equal(parseSheet(BLANK_SHEET, AREAS).problem, 'The headings are there. Add a row for each flat.');
    assert.deepEqual(parseSheet('', AREAS), { flats: [], problem: null });
    assert.match(parseSheet(`${BLANK_SHEET}${'Hebbal,2BHK,30000\n'.repeat(60)}`, AREAS).problem!, /first 50 rows/);
});

test('areas and amounts', () => {
    assert.equal(findArea('SARJAPUR', AREAS), 4);
    assert.equal(findArea('Off Sarjapur Road, near Wipro', AREAS), 5);
    assert.equal(findArea('Kora', AREAS), null);
    assert.equal(findArea('Hyderabad', AREAS), null);
    assert.deepEqual(['1.2 L', '35k', 'Rs 35,000/-', '-', '0'].map(amount), [120000, 35000, 35000, null, null]);
});
