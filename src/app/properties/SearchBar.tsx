'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useRef, useTransition } from 'react';
import { MapPin, SlidersHorizontal, X } from '@phosphor-icons/react';
import { FURNISHING, SIZES, SUITS_OPTIONS, parseFilters } from '@/utils/flatFilters';

interface Area { area_id: number; name: string; flats: number }

const BUDGETS = [15000, 20000, 25000, 30000, 40000, 50000, 75000, 100000];
const short = (n: number) => (n >= 100000 ? `₹${n / 100000} lakh` : `₹${n.toLocaleString('en-IN')}`);

/**
 * The search, always in reach: area and budget on top, one-tap filters under
 * them, the rest in a sheet. Every choice is in the URL, so a search can be
 * shared or bookmarked.
 */
export default function SearchBar({ areas, total }: { areas: Area[]; total: number }) {
    const router = useRouter();
    const pathname = usePathname();
    const params = useSearchParams();
    const [pending, startTransition] = useTransition();
    const sheet = useRef<HTMLDialogElement>(null);
    const f = parseFilters((k) => params.get(k));

    const set = (changes: Record<string, string>) => {
        const next = new URLSearchParams(params.toString());
        next.delete('page');
        for (const [k, v] of Object.entries(changes)) {
            if (v) next.set(k, v);
            else next.delete(k);
        }
        const qs = next.toString();
        startTransition(() => router.push(`${pathname}${qs ? `?${qs}` : ''}`, { scroll: false }));
    };
    const flip = (key: string, on: boolean) => set({ [key]: on ? '' : 'true' });
    const flipSize = (s: string) =>
        set({ property_type: (f.sizes.includes(s) ? f.sizes.filter((x) => x !== s) : [...f.sizes, s]).join(',') });
    const clearAll = () => set(Object.fromEntries(
        ['area_id', 'property_type', 'min_rent', 'max_rent', 'verdict', 'posted_within', 'source', 'furnishing_status', 'parking', 'pets', 'photos', 'ready', 'suits', 'nofee'].map((k) => [k, ''])
    ));

    // What the sheet holds that the bar doesn't show as chosen.
    const more = [f.min, f.verdict === 'at' || f.verdict === 'over', f.days, f.source, f.furnishing, f.parking, f.photos, f.ready, f.pets, f.nofee, f.suits && f.suits !== 'bachelors']
        .filter(Boolean).length;
    const any = more > 0 || !!f.area || !!f.max || f.sizes.length > 0 || !!f.verdict || !!f.suits;

    const toggle = (label: string, on: boolean, onClick: () => void) => (
        <button key={label} type="button" className="toggle shrink-0" aria-pressed={on} onClick={onClick}>{label}</button>
    );
    const budgetOptions = [...new Set([...BUDGETS, ...(f.max ? [f.max] : [])])].sort((a, b) => a - b);

    return (
        <section aria-label="Search flats" aria-busy={pending} className="material sticky top-14 z-30 border-b border-separator">
            <div className="mx-auto max-w-7xl py-2.5">
                <div className="flex gap-2 px-4 sm:px-6">
                    <div className="relative min-w-0 flex-[1.5] sm:max-w-xs">
                        <MapPin size={20} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
                        <label className="sr-only" htmlFor="s-area">Area</label>
                        <select id="s-area" value={f.area ?? ''} onChange={(e) => set({ area_id: e.target.value })} className="field truncate pl-9 text-callout font-semibold">
                            <option value="">All Bangalore</option>
                            {areas.map((a) => <option key={a.area_id} value={a.area_id}>{a.flats ? `${a.name} (${a.flats})` : a.name}</option>)}
                        </select>
                    </div>
                    <div className="min-w-0 flex-1 sm:max-w-44">
                        <label className="sr-only" htmlFor="s-max">Highest rent</label>
                        <select id="s-max" value={f.max ?? ''} onChange={(e) => set({ max_rent: e.target.value })} className="field num truncate text-callout font-semibold">
                            <option value="">Any rent</option>
                            {budgetOptions.map((b) => <option key={b} value={b}>Up to {short(b)}</option>)}
                        </select>
                    </div>
                    <button type="button" onClick={() => sheet.current?.showModal()} className="toggle min-h-11 shrink-0 px-3" aria-haspopup="dialog" aria-pressed={more > 0}>
                        <SlidersHorizontal size={20} aria-hidden />
                        <span className="max-sm:sr-only">Filters</span>
                        {more > 0 && <span className="num">{more}<span className="sr-only"> chosen</span></span>}
                    </button>
                </div>
                <div className="scrollbar-hide mt-2 flex gap-2 overflow-x-auto px-4 sm:px-6" role="group" aria-label="Quick filters">
                    {SIZES.map((s) => toggle(s, f.sizes.includes(s), () => flipSize(s)))}
                    <span aria-hidden className="mx-0.5 my-2 w-px shrink-0 bg-separator" />
                    {toggle('Below usual rent', f.verdict === 'under', () => set({ verdict: f.verdict === 'under' ? '' : 'under' }))}
                    {toggle('Bachelors', f.suits === 'bachelors', () => set({ suits: f.suits === 'bachelors' ? '' : 'bachelors' }))}
                    {toggle('Pets allowed', f.pets, () => flip('pets', f.pets))}
                    {toggle('Furnished', f.furnishing === 'Furnished', () => set({ furnishing_status: f.furnishing === 'Furnished' ? '' : 'Furnished' }))}
                    {toggle('Ready to move in', f.ready, () => flip('ready', f.ready))}
                    {any && <button type="button" onClick={clearAll} className="link shrink-0 px-2 text-callout">Clear</button>}
                </div>
            </div>

            <dialog
                ref={sheet}
                aria-labelledby="sheet-title"
                onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}
                className="sheet m-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-hidden rounded-t-[var(--radius-panel)] bg-surface-3 p-0 text-label shadow-raised backdrop:bg-black/45 sm:ml-auto sm:mt-0 sm:h-dvh sm:max-h-none sm:w-[26rem] sm:rounded-none"
            >
                <div className="flex max-h-[88dvh] flex-col sm:h-full sm:max-h-none">
                    <header className="flex items-center justify-between border-b border-separator px-5 py-3">
                        <h2 id="sheet-title" className="text-title-3">Filters</h2>
                        <button type="button" onClick={() => sheet.current?.close()} aria-label="Close filters" className="-mr-2 flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)]"><X size={22} aria-hidden /></button>
                    </header>
                    <div className="flex-1 space-y-7 overflow-y-auto overscroll-contain px-5 py-6">
                        <fieldset>
                            <legend className="field-label">Monthly rent</legend>
                            <div className="grid grid-cols-2 gap-3">
                                {([['min_rent', 'Lowest', f.min], ['max_rent', 'Highest', f.max]] as const).map(([name, label, value]) => (
                                    <label key={name} className="text-footnote text-label-2">
                                        {label} (₹)
                                        <input
                                            key={value ?? 'any'}
                                            name={name}
                                            inputMode="numeric"
                                            defaultValue={value ?? ''}
                                            onBlur={(e) => { const v = e.target.value.replace(/\D/g, ''); if (v !== String(value ?? '')) set({ [name]: v }); }}
                                            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                                            className="field num mt-1"
                                        />
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                        <Choice legend="Size" options={SIZES.map((s) => ({ value: s, label: s }))} value={f.sizes} onPick={flipSize} />
                        <Choice legend="Who is moving in" options={SUITS_OPTIONS} value={[f.suits]} onPick={(v) => set({ suits: f.suits === v ? '' : v })} />
                        <Choice legend="Furnishing" options={FURNISHING.map((v) => ({ value: v, label: v.replace('-F', '-f') }))} value={[f.furnishing]} onPick={(v) => set({ furnishing_status: f.furnishing === v ? '' : v })} />
                        <Choice legend="Rent compared with similar flats" options={[{ value: 'under', label: 'Below usual' }, { value: 'at', label: 'Usual' }, { value: 'over', label: 'Above usual' }]} value={[f.verdict]} onPick={(v) => set({ verdict: f.verdict === v ? '' : v })} />
                        <Choice legend="Listed in the last" options={[{ value: '3', label: '3 days' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} value={[String(f.days ?? '')]} onPick={(v) => set({ posted_within: String(f.days) === v ? '' : v })} />
                        <fieldset>
                            <legend className="field-label">Must have</legend>
                            <div className="flex flex-wrap gap-2">
                                {toggle('Ready to move in', f.ready, () => flip('ready', f.ready))}
                                {toggle('Pets allowed', f.pets, () => flip('pets', f.pets))}
                                {toggle('No broker’s fee', f.nofee, () => flip('nofee', f.nofee))}
                                {toggle('Parking', f.parking, () => flip('parking', f.parking))}
                                {toggle('3 or more photos', f.photos, () => flip('photos', f.photos))}
                            </div>
                        </fieldset>
                    </div>
                    <footer className="flex items-center justify-between gap-4 border-t border-separator px-5 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-3.5">
                        <button type="button" onClick={clearAll} disabled={!any} className="link disabled:opacity-40">Clear all</button>
                        <button type="button" onClick={() => sheet.current?.close()} className="btn btn-primary num min-w-44" aria-live="polite">
                            {pending ? 'Counting…' : `Show ${total.toLocaleString('en-IN')} ${total === 1 ? 'flat' : 'flats'}`}
                        </button>
                    </footer>
                </div>
            </dialog>
        </section>
    );
}

function Choice({ legend, options, value, onPick }: {
    legend: string;
    options: readonly { value: string; label: string }[];
    value: string[];
    onPick: (value: string) => void;
}) {
    return (
        <fieldset>
            <legend className="field-label">{legend}</legend>
            <div className="flex flex-wrap gap-2">
                {options.map((o) => (
                    <button key={o.value} type="button" className="toggle" aria-pressed={value.includes(o.value)} onClick={() => onPick(o.value)}>{o.label}</button>
                ))}
            </div>
        </fieldset>
    );
}
