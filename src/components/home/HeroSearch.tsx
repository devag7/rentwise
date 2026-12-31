'use client'

import { useState } from 'react';
import { formatINR, WINDOW } from '@/utils/market';
import ToLetKannada from './ToLetKannada';

/** What an area usually asks for one size: [median, p25, p75, flats compared]. */
export type Usual = [median: number, p25: number | null, p75: number | null, count: number];
export interface HeroArea { id: number; name: string; usual: Record<string, Usual> }

const SIZES = ['1RK', '1BHK', '2BHK', '3BHK'];
const BUDGETS = [15000, 20000, 25000, 30000, 40000, 50000, 75000, 100000];

/**
 * The search form and the To-Let board it repaints: pick an area and a size and
 * the board shows the usual rent there, before anyone presses a button.
 */
export default function HeroSearch({ areas, start, children }: {
    areas: HeroArea[];
    /** Shown until an area is picked: the market with the most flats. */
    start: { area: number; size: string } | null;
    children: React.ReactNode;
}) {
    const [area, setArea] = useState('');
    const [size, setSize] = useState('');
    const shownArea = areas.find((a) => a.id === Number(area || start?.area));
    const shownSize = size || (shownArea && !shownArea.usual['2BHK'] ? Object.keys(shownArea.usual)[0] : start?.size) || '2BHK';
    const usual = shownArea?.usual[shownSize];

    return (
        <div className="grid items-center gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <div>
                {children}
                <form action="/properties" method="get" className="mt-7 grid grid-cols-2 gap-3 sm:max-w-xl">
                    <div className="col-span-2">
                        <label className="field-label" htmlFor="hero-area">Area</label>
                        <select id="hero-area" name="area_id" value={area} onChange={(e) => setArea(e.target.value)} className="field font-semibold">
                            <option value="">All Bangalore</option>
                            {areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="field-label" htmlFor="hero-size">Size</label>
                        <select id="hero-size" name="property_type" value={size} onChange={(e) => setSize(e.target.value)} className="field font-semibold">
                            <option value="">Any size</option>
                            {SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                    </div>
                    <div>
                        <label className="field-label" htmlFor="hero-max">Highest rent</label>
                        <select id="hero-max" name="max_rent" defaultValue="" className="field num font-semibold">
                            <option value="">Any rent</option>
                            {BUDGETS.map((b) => <option key={b} value={b}>{formatINR(b)}</option>)}
                        </select>
                    </div>
                    <button type="submit" className="btn btn-primary btn-lg col-span-2">Find flats</button>
                </form>
            </div>

            {shownArea && (
                <div className="mx-auto w-full max-w-md lg:max-w-none">
                    {/* Remounting on change replays the swing: the board was just repainted. */}
                    <div key={`${shownArea.id}|${shownSize}`} className="board board-swing px-7 pb-8 pt-7 sm:px-9 sm:pb-10 sm:pt-9" aria-live="polite">
                        <ToLetKannada className="mx-auto h-8 sm:h-10" />
                        <p className="mt-2 text-center text-[clamp(3.5rem,2.2rem+6vw,6rem)] font-extrabold leading-none tracking-[-0.01em] [font-stretch:125%]" aria-hidden>TO LET</p>
                        <div className="mt-5 border-t-2 border-on-accent pt-4">
                            <p className="text-headline">{shownSize} in {shownArea.name}</p>
                            {usual ? (
                                <>
                                    <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
                                        <span className="price text-[clamp(2rem,1.6rem+1.8vw,2.75rem)] leading-none">{formatINR(usual[0])}</span>
                                        <span className="text-callout">usual rent a month</span>
                                    </p>
                                    <p className="mt-3 text-callout num">
                                        {usual[1] && usual[2] ? `Half ask between ${formatINR(usual[1])} and ${formatINR(usual[2])}. ` : ''}
                                        From {usual[3]} flats {WINDOW}.
                                    </p>
                                </>
                            ) : (
                                <p className="mt-2 text-callout">Fewer than three were listed there in the last 90 days, so we don&apos;t name a usual rent.</p>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
