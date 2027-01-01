/** Roughly the middle of each area, for flats whose site names only the area. [longitude, latitude] */
export const AREA_MIDDLE: Record<string, [number, number]> = {
    'Banashankari': [77.5670, 12.9152], 'Bellandur': [77.6688, 12.9304], 'Brookefield': [77.7166, 12.9658], 'BTM Layout': [77.6101, 12.9165],
    'Channasandra': [77.7700, 12.9865], 'Doddakannelli': [77.6980, 12.9110], 'Doddanekundi': [77.6950, 12.9700], 'Electronic City': [77.6662, 12.8399],
    'Haralur': [77.6678, 12.9011], 'Hebbal': [77.5970, 13.0360], 'Hennur': [77.6430, 13.0350], 'Hoodi': [77.7160, 12.9920],
    'Horamavu': [77.6600, 13.0270], 'HSR Layout': [77.6387, 12.9121], 'Indiranagar': [77.6411, 12.9783], 'Jayanagar': [77.5806, 12.9298],
    'Jigani': [77.6420, 12.7850], 'Kadugodi': [77.7610, 12.9980], 'Kasavanahalli': [77.6760, 12.9040], 'Koramangala': [77.6271, 12.9279],
    'KR Puram': [77.6950, 13.0070], 'Kundalahalli': [77.7150, 12.9680], 'Mahadevapura': [77.6870, 12.9910], 'Marathahalli': [77.6974, 12.9569],
    'Nagavara': [77.6220, 13.0420], 'Panathur': [77.7050, 12.9380], 'Sarjapur': [77.7890, 12.8600], 'Sarjapur Road': [77.6850, 12.9100],
    'Seegehalli': [77.7650, 13.0080], 'Thanisandra': [77.6340, 13.0580], 'Thubarahalli': [77.7220, 12.9550], 'Varthur': [77.7470, 12.9400],
    'Whitefield': [77.7499, 12.9698], 'Yelahanka': [77.5960, 13.1010],
    'AECS Layout': [77.7128, 12.9640], 'Basavanagudi': [77.5750, 12.9420], 'Bommanahalli': [77.6230, 12.9030], 'CV Raman Nagar': [77.6640, 12.9850],
    'Domlur': [77.6380, 12.9610], 'Frazer Town': [77.6140, 12.9980], 'HBR Layout': [77.6320, 13.0350], 'JP Nagar': [77.5860, 12.9060],
    'Kalyan Nagar': [77.6400, 13.0240], 'Madiwala': [77.6170, 12.9220], 'Malleshwaram': [77.5710, 13.0030], 'Rajajinagar': [77.5550, 12.9910],
    'RT Nagar': [77.5950, 13.0240],
};

/** About how far apart two areas are in km, or null when one isn't placed. */
export function kmBetween(a: string, b: string): number | null {
    const [p, q] = [AREA_MIDDLE[a], AREA_MIDDLE[b]];
    if (!p || !q) return null;
    // At Bangalore's latitude a degree is about 108 km across and 111 km up.
    return Math.hypot((p[0] - q[0]) * 108, (p[1] - q[1]) * 111);
}
