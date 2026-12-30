/**
 * Areas a renter can pick on /my-rent. The areas table is filled by the listing
 * import, which also leaves shops, buildings and misspellings in it ("Marathalli",
 * "Marthalli"), and those would split one area's rents three ways. So this is a
 * list of real localities, spelt as the table spells them.
 */
const LOCALITIES = new Set([
    'Adugodi', 'AECS Layout', 'Akshayanagar', 'Arekere', 'Attibele', 'Balagere', 'Banashankari', 'Banaswadi',
    'Bannerghatta Road', 'Basavanagar', 'Basavanagudi', 'Basaveshwar Nagar', 'Battarahalli', 'Bayappanhalli',
    'Begur', 'Bellandur', 'Bommanahalli', 'Brookefield', 'BTM Layout', 'Chandapura', 'Chandra Layout',
    'Channasandra', 'Chikkanagamangala', 'Chinnappanahalli', 'CV Raman Nagar', 'Dasarahalli', 'Devanahalli',
    'Devarachikkana Halli', 'Doddakannelli', 'Doddanekundi', 'Doddathoguru', 'Domlur', 'Dommasandra', 'Ejipura',
    'Electronic City', 'EPIP Zone', 'Frazer Town', 'Ganganagar', 'Garvebhavi Palya', 'Gottigere',
    'Green Glen Layout', 'Halasuru', 'Haralur', 'HBR Layout', 'Hebbagodi', 'Hebbal', 'Hennur', 'Hongasandra',
    'Hoodi', 'Horamavu', 'Hosapalaya', 'Hoskote', 'HSR Layout', 'Hulimavu', 'Immadihalli', 'Indiranagar',
    'ITI Layout', 'Ittamadu', 'Jakkasandra', 'Jakkur', 'Jayanagar', 'Jeevan Bima Nagar', 'Jigani', 'Jogupalya',
    'JP Nagar', 'Junnasandra', 'Kadubeesanahalli', 'Kadugodi', 'Kadugondanahalli', 'Kaggadasapura',
    'Kalyan Nagar', 'Kammanahalli', 'Kammasandra', 'Kanakapura Road', 'Kasavanahalli', 'Kasthuriba Nagar',
    'Kaval Bairasandra', 'Kempapura', 'Kengeri', 'Kodichikkanahalli', 'Kodihalli', 'Koramangala', 'KR Puram',
    'Kudlu', 'Kundalahalli', 'Madiwala', 'Mahadevapura', 'Malleshpalya', 'Malleshwaram', 'Mangammanapalya',
    'Marathahalli', 'Munnekollal', 'Murgesh Pallya', 'Mysore Road', 'Nagarbhavi', 'Nagavara', 'Nayanda Halli',
    'Neeladri Nagar', 'New Tippasandra', 'Old Airport Road', 'Padmanabhanagar', 'Panathur',
    'Parappana Agrahara', 'Peenya', 'Rachenahalli', 'Rajajinagar', 'Rajarajeshwari Nagar', 'Ramamurthy Nagar',
    'Rayasandra', 'RBI Layout', 'Richmond Town', 'RT Nagar', 'S.G. Palya', 'Sadashivanagar', 'Sanjaynagar',
    'Sarjapur', 'Sarjapur Road', 'Shivaji Nagar', 'Somasundarapalya', 'Sudhama Nagar', 'Sultan Palya',
    'Thanisandra', 'Thubarahalli', 'Tumkur Road', 'Uttarahalli', 'Varthur', 'Veerasandra', 'Vidyaranyapura',
    'Vijayanagar', 'Vimanapura', 'Whitefield', 'Wilson Garden', 'Yelahanka', 'Yemalur', 'Yeshwanthpur',
]);

export const rentAreas = <T extends { name: string }>(areas: T[]): T[] => areas.filter((a) => LOCALITIES.has(a.name));
