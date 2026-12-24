'use client'

import Link from 'next/link';
import { useState } from 'react';
import { WhatsappLogo } from '@phosphor-icons/react';
import { formatINR } from '@/utils/market';
import { track } from '@/utils/analytics';

export interface WallArea { name: string; slug: string; usual: Record<string, number> }

const SIZES = ['1RK', '1BHK', '2BHK', '3BHK'];
/** On phones, only the boards around the edge of the budget show until asked for all. */
const NEAR = 6;

/** A wall of area boards: move the budget and the areas you can afford turn yellow. */
export default function BudgetWall({ areas }: { areas: WallArea[] }) {
    const bySize = (s: string) => areas.filter((a) => a.usual[s]).sort((a, b) => a.usual[s] - b.usual[s]);
    // Start in the middle: half the areas lit.
    const middle = (s: string) => { const r = bySize(s); return r.length ? Math.round(r[Math.floor(r.length / 2)].usual[s] / 1000) * 1000 : 30000; };
    const [size, setSize] = useState('2BHK');
    const [budget, setBudget] = useState(() => middle('2BHK'));
    const [all, setAll] = useState(false);

    const rows = bySize(size);
    const within = rows.filter((a) => a.usual[size] <= budget).length;
    const max = Math.max(...rows.map((a) => a.usual[size]), 20000);

    const share = () => {
        const nearest = rows.slice(Math.max(0, within - 3), within).reverse().map((a) => `${a.name} ${formatINR(a.usual[size])}`);
        const text = [
            `${formatINR(budget)} is the usual rent or more for a ${size} in ${within} of ${rows.length} Bangalore areas.`,
            nearest.length ? `Closest to that budget: ${nearest.join(', ')}.` : '',
            window.location.origin,
        ].filter(Boolean).join('\n');
        track('share', { channel: 'whatsapp', what: 'budget' });
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
    };

    return (
        <div>
            <div className="mt-6 grid gap-5 md:grid-cols-[auto_minmax(0,1fr)] md:items-end md:gap-10">
                <fieldset>
                    <legend className="field-label">Size</legend>
                    <div className="flex gap-2">
                        {SIZES.map((s) => (
                            <button key={s} type="button" className="toggle max-sm:flex-1 max-sm:px-2" aria-pressed={size === s} onClick={() => { setSize(s); setBudget(middle(s)); }}>{s}</button>
                        ))}
                    </div>
                </fieldset>
                <div>
                    <label htmlFor="wall-budget" className="flex items-baseline justify-between gap-3">
                        <span className="field-label mb-0">Your monthly budget</span>
                        <output htmlFor="wall-budget" className="price text-[1.75rem] leading-none">{formatINR(budget)}</output>
                    </label>
                    <input
                        id="wall-budget"
                        type="range"
                        min={8000}
                        max={Math.ceil((max * 1.05) / 1000) * 1000}
                        step={1000}
                        value={budget}
                        onChange={(e) => setBudget(Number(e.target.value))}
                        aria-valuetext={formatINR(budget)}
                        className="budget-range mt-1 w-full"
                    />
                </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-headline num" aria-live="polite">
                    {within === 0
                        ? `No area has a usual ${size} rent this low.`
                        : `Enough for the usual ${size} rent in ${within} of ${rows.length} areas.`}
                </p>
                <button type="button" onClick={share} className="btn btn-secondary btn-sm"><WhatsappLogo size={20} aria-hidden /> Share</button>
            </div>

            <ul className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
                {rows.map((a, i) => {
                    const lit = i < within;
                    const near = i >= within - NEAR && i < within + NEAR;
                    return (
                        <li key={a.slug} className={all || near ? '' : 'max-sm:hidden'}>
                            <Link
                                href={`/bangalore/rent/${a.slug}`}
                                prefetch={false}
                                className={`flex h-full flex-col justify-between rounded-[var(--radius-control)] px-3 py-2.5 transition-colors duration-200 hover:underline underline-offset-4 ${
                                    lit ? 'bg-accent text-on-accent' : 'bg-fill text-label-2'
                                }`}
                            >
                                <span className="text-callout font-semibold leading-snug">{a.name}</span>
                                <span className="text-footnote num">{formatINR(a.usual[size])}</span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
            {!all && rows.length > NEAR * 2 && (
                <button type="button" onClick={() => setAll(true)} className="link mt-4 min-h-11 sm:hidden">Show all {rows.length} areas</button>
            )}
        </div>
    );
}
