'use client'

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { WhatsappLogo } from '@phosphor-icons/react';
import { track } from '@/utils/analytics';
import { formatINR } from '@/utils/market';
import { RENT_SIZES, addRent, compareRent, myRentQuery, readRent, rentProblem, shareText, type MyRent, type RenterRents } from '@/utils/renterRents';

const DEVICE_KEY = 'rw_rent_device';

/** A random id for this phone, used for nothing but replacing an earlier rent. */
function deviceId(): string {
    try {
        const kept = window.localStorage.getItem(DEVICE_KEY);
        if (kept) return kept;
        const id = crypto.randomUUID();
        window.localStorage.setItem(DEVICE_KEY, id);
        return id;
    } catch {
        return crypto.randomUUID(); // storage is off
    }
}

type Answer = MyRent & { areaName: string; rents: RenterRents };

/** Asks a renter for area, size and rent, then gives back a card to share. */
export default function MyRentForm({ areas, area: startArea, size: startSize = '2BHK', className = '' }: {
    areas: { area_id: number; name: string }[];
    area?: number;
    size?: string;
    className?: string;
}) {
    const [area, setArea] = useState(startArea ? String(startArea) : '');
    const [size, setSize] = useState(startSize);
    const [rent, setRent] = useState('');
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<{ field: 'area' | 'rent' | 'form'; text: string } | null>(null);
    const [answer, setAnswer] = useState<Answer | null>(null);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        const picked = areas.find((a) => a.area_id === Number(area));
        if (!picked) return setProblem({ field: 'area', text: 'Choose your area.' });
        const amount = readRent(rent);
        const wrong = rentProblem(size, amount);
        if (wrong || !amount) return setProblem({ field: 'rent', text: wrong ?? '' });

        setProblem(null);
        setBusy(true);
        const mine: MyRent = { area: picked.area_id, size, rent: amount };
        try {
            const res = await addRent(mine, deviceId());
            if (res.ok) {
                track('paid_rent_submitted', { area_id: mine.area, bhk: size });
                setAnswer({ ...mine, areaName: picked.name, rents: { count: res.count, median: res.median } });
            } else if (res.why === 'busy') {
                setProblem({ field: 'form', text: 'Your network has already sent a lot of rents today. Try again tomorrow, or on mobile data.' });
            } else {
                setProblem({ field: res.why, text: res.why === 'area' ? 'Choose your area again.' : 'That rent doesn\'t look right. Check the zeros.' });
            }
        } catch {
            setProblem({ field: 'form', text: 'Your rent wasn\'t saved. Check your connection and try again.' });
        } finally {
            setBusy(false);
        }
    };

    if (answer) return <Result answer={answer} className={className} onChange={() => setAnswer(null)} />;

    const invalid = (field: string) => (problem?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'mr-problem' } : {});
    const message = (field: string) => problem?.field === field && (
        <p id="mr-problem" role="alert" className="mt-1.5 text-callout text-bad">{problem.text}</p>
    );

    return (
        <form onSubmit={submit} noValidate className={`max-w-xl space-y-5 ${className}`}>
            <div>
                <label htmlFor="mr-area" className="field-label">Area</label>
                <select id="mr-area" value={area} onChange={(e) => { setArea(e.target.value); setProblem(null); }} className="field font-semibold" {...invalid('area')}>
                    <option value="">Choose your area</option>
                    {areas.map((a) => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}
                </select>
                {message('area')}
                <p className="mt-1.5 text-footnote text-label-2">Not in the list? Pick the nearest one.</p>
            </div>
            <fieldset>
                <legend className="field-label">Flat size</legend>
                <div className="grid grid-cols-5 gap-2">
                    {RENT_SIZES.map((s) => (
                        <label key={s} className="toggle min-h-11 !px-0">
                            <input type="radio" name="size" value={s} checked={size === s} onChange={() => { setSize(s); setProblem(null); }} className="sr-only" />
                            {s}
                        </label>
                    ))}
                </div>
            </fieldset>
            <div>
                <label htmlFor="mr-rent" className="field-label">Rent a month, in rupees</label>
                <input
                    id="mr-rent" value={rent} onChange={(e) => { setRent(e.target.value); setProblem(null); }} className="field num font-semibold"
                    inputMode="numeric" autoComplete="off" maxLength={12} placeholder="38,000" {...invalid('rent')}
                />
                {message('rent')}
                <p className="mt-1.5 text-footnote text-label-2">For the whole flat, without maintenance.</p>
            </div>
            <div>
                <button disabled={busy} className="btn btn-primary btn-lg w-full sm:w-auto">{busy ? 'Comparing…' : 'Compare my rent'}</button>
                {message('form')}
            </div>
        </form>
    );
}

function Result({ answer, className, onChange }: { answer: Answer; className: string; onChange: () => void }) {
    const { area, size, rent, areaName, rents } = answer;
    const heading = useRef<HTMLHeadingElement>(null);
    useEffect(() => { heading.current?.focus(); }, []);

    const query = myRentQuery({ area, size, rent });
    const { big, sub, enough } = compareRent(rent, rents);
    const card = `/my-rent/og?${query}`;
    const text = shareText(answer, areaName, rents, `${window.location.origin}/my-rent?${query}`);

    return (
        <section className={className} aria-label="Your answer">
            <h2 ref={heading} tabIndex={-1} className="text-title-2 text-balance outline-none">
                {enough ? big : `Your rent is in. ${big} for a ${size} in ${areaName}.`}
            </h2>
            <p className="mt-2 text-label-2 num">{sub}{enough && ' Yours is one of them.'}</p>
            <Image
                src={card} width={1200} height={630} unoptimized
                alt={`Card: ${size} in ${areaName} at ${formatINR(rent)}. ${big}. ${sub}`}
                className="mt-6 h-auto w-full rounded-[var(--radius-panel)] bg-accent"
            />
            <div className="mt-5 grid gap-3 sm:flex">
                <a
                    href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"
                    onClick={() => track('my_rent_shared', { channel: 'whatsapp', enough })}
                    className="btn btn-primary btn-lg"
                >
                    <WhatsappLogo size={22} aria-hidden />
                    {enough ? 'Share on WhatsApp' : 'Ask a neighbour on WhatsApp'}
                </a>
                <a href={card} download="my-rent.png" className="btn btn-secondary btn-lg">Save the card</a>
            </div>
            <p className="mt-3 text-footnote text-label-2">The card shows your area, size and rent, and nothing else about you.</p>
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-2">
                <button type="button" onClick={onChange} className="link min-h-11">Change my answer</button>
                <Link href={`/check?q=${encodeURIComponent(`${size} ${areaName} ${rent}`)}`} className="link inline-flex min-h-11 items-center">See what owners ask for a {size} there</Link>
            </div>
        </section>
    );
}
