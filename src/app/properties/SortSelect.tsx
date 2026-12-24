'use client'

import { useRouter, useSearchParams } from 'next/navigation';
import { SORTS } from '@/utils/flatFilters';

export default function SortSelect({ value }: { value: string }) {
    const router = useRouter();
    const params = useSearchParams();
    return (
        <>
            <label htmlFor="s-sort" className="sr-only">Sort by</label>
            <select
                id="s-sort"
                value={value}
                onChange={(e) => {
                    const next = new URLSearchParams(params.toString());
                    next.delete('page');
                    if (e.target.value === 'best') next.delete('sort_by');
                    else next.set('sort_by', e.target.value);
                    const qs = next.toString();
                    router.push(`/properties${qs ? `?${qs}` : ''}`, { scroll: false });
                }}
                className="field w-auto py-1.5 text-callout"
            >
                {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
        </>
    );
}
