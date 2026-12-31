import { createPublicClient, isMissingRelation, stopOnError } from '@/utils/supabase/public';
import { toCsv, csvResponse, getAreaNames, todayIST } from '../_csv';

export const revalidate = 3600;

const HEADER = ['area', 'area_id', 'bhk', 'median_rent_inr', 'p25', 'p75', 'listings', 'as_of'];
const FILENAME = 'bangalore-rent-index.csv';

interface Row { area_id: number; property_type: string; median: number; p25: number | null; p75: number | null; count: number; as_of?: string }

export async function GET() {
    const supabase = createPublicClient();
    const [{ data, error }, names] = await Promise.all([
        supabase
            .from('market_stats')
            .select('*')
            .order('area_id')
            .order('property_type'),
        getAreaNames(supabase),
    ]);

    if (!isMissingRelation(error)) stopOnError(error);
    // View missing (phase 15 not applied): headers only, never invented rows.
    if (error || !data) return csvResponse(toCsv(HEADER, []), FILENAME);

    const asOf = todayIST();
    const rows = (data as Row[])
        .map(r => [names.get(r.area_id) ?? '', r.area_id, r.property_type, r.median, r.p25, r.p75, r.count, r.as_of ?? asOf])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[2]).localeCompare(String(b[2])));

    return csvResponse(toCsv(HEADER, rows), FILENAME);
}
