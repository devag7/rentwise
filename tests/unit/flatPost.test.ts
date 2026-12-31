import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFlatPost } from '../../supabase/functions/_shared/flatPost';

const TODAY = new Date('2026-12-31T06:00:00Z');
const read = (s: string) => parseFlatPost(s, TODAY);

test('a WhatsApp post with everything in it', () => {
    const p = read(`*2BHK semi furnished flat for rent* in HSR Layout sector 2
Rent: ₹42,000 + maintenance 3,500
Deposit 1.5 lakh. 1,150 sqft, 3rd floor of 5, 2 bathrooms, covered car parking
Family or bachelors. Available from 15th Jan. Call 98765 43210. No pets please`);
    assert.deepEqual(p, {
        type: '2BHK', rent: 42000, sqft: 1150, deposit: 150000, maintenance: 3500, furnishing: 'Semi-Furnished', bathrooms: 2,
        floor: 3, totalFloors: 5, parking: true, pets: false, tenants: [], available: '2027-01-15',
    });
});

test('misspelt deposit, lower-case units, and a phone number that looks like money', () => {
    const p = read('RENT:35000 (Negotiable)\nDeposite: 1 lakh( Non-negotiable)\nArea:1175 sq ft\n2 Bhk\nOwner 9876543210');
    assert.equal(p.rent, 35000);
    assert.equal(p.deposit, 100000);
    assert.equal(p.sqft, 1175);
    assert.equal(p.type, '2BHK');
});

test('the deposit is never taken for the rent', () => {
    assert.equal(read('1RK in BTM, deposit 50,000').rent, null);
    assert.equal(read('1 bhk, advance 1L, rent 18k').rent, 18000);
    assert.equal(read('Security deposit: 2,00,000. Rent 40k per month').deposit, 200000);
});

test('deposit given in months, and rents written each way', () => {
    assert.equal(read('3BHK rent 60k, 5 months deposit').deposit, 300000);
    assert.equal(read('Rent is Rs. 1.2 Lakh').rent, 120000);
    assert.equal(read('2bhk for 35k/month').rent, 35000);
    assert.equal(read('₹62,000/month plus maintenance').rent, 62000);
    assert.equal(read('RENT:\n25K\nDEPOSIT:\n1 lakh').rent, 25000);
    assert.equal(read('₹46,000 | 1725 sq. ft. | 12th Floor').rent, 46000);
    assert.equal(read('₹46,000 or ₹52,000 | 1725 sq. ft.').rent, null);
});

test('sizes, floors and who it is for', () => {
    assert.equal(read('studio apartment').type, '1RK');
    assert.equal(read('1 RK').type, '1RK');
    assert.equal(read('3.5 BHK').type, '3BHK');
    assert.equal(read('Ground floor 1bhk').floor, 0);
    assert.deepEqual(read('2BHK only for family').tenants, ['Family']);
    assert.deepEqual(read('1BHK, ladies only').tenants, ['Bachelors (women)']);
    assert.deepEqual(read('no bachelors, family preferred').tenants, ['Family']);
});

test('dates', () => {
    assert.equal(read('available from 1st Feb').available, '2027-02-01');
    assert.equal(read('Available 25th Dec').available, '2026-12-25');
    assert.equal(read('vacant from 5/2/2027').available, '2027-02-05');
    assert.equal(read('available immediately').available, '2026-12-31');
    assert.equal(read('available 31st Feb').available, null);
});

test('nothing is made up', () => {
    assert.deepEqual(read('Looking for a flat, please help'), {
        type: null, rent: null, sqft: null, deposit: null, maintenance: null, furnishing: null, bathrooms: null, floor: null,
        totalFloors: null, parking: null, pets: null, tenants: [], available: null,
    });
});

test('maintenance after a plus sign', () => {
    const f = parseFlatPost('Rent: 38k + 3000 maintenance, deposit 1.5 lakh', new Date('2026-12-31'));
    assert.deepEqual([f.rent, f.maintenance, f.deposit], [38000, 3000, 150000]);
});
