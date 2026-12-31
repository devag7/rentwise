'use client'

import { useEffect, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { useAppContext } from '@/components/providers/AppContext';
import { getClient } from '@/utils/supabase/lazy';
import { listingPhotos, suitsLine } from '@/utils/display';
import { formatINR, marketKey } from '@/utils/market';

interface Flat {
    property_id: number; landlord_id: string | null; listed_by?: string | null; area_id: number; property_type: string; rent: number; size: number | null; society: string | null;
    deposit: number | null; maintenance: number | null; bathrooms: number | null; floor: number | null; total_floors: number | null;
    furnishing_status: string | null; tenants: string[] | null; pets_allowed: boolean | null; description: string | null;
    image_url: string | null; created_at: string; review: string;
    areas: { name: string } | null; owner_contacts: { phone: string } | null;
}

const REASONS = ['The photos are missing or not of this flat', 'The rent or details look wrong', 'This flat is already listed', 'This looks like a broker or an advert'];
const nameOf = (f: Flat) => `${f.property_type} in ${f.society ? `${f.society}, ` : ''}${f.areas?.name ?? 'Bangalore'}`;

type Queue = { waiting: Flat[]; approved: Flat[]; usual: Record<string, number> };

/** Null when this account is not a site admin. */
async function loadQueue(): Promise<Queue | null> {
    const db = await getClient();
    const { data: ok, error } = await db.rpc('is_site_admin');
    if (error) throw error;
    if (!ok) return null;
    const flats = (review: string, order: string, ascending: boolean) => db.from('properties')
        .select('*, areas ( name ), owner_contacts ( phone )').eq('source', 'platform').eq('review', review).order(order, { ascending }).limit(review === 'pending' ? 100 : 20);
    const [w, a, m] = await Promise.all([
        flats('pending', 'created_at', true),
        flats('approved', 'reviewed_at', false),
        db.from('market_stats').select('area_id, property_type, median'),
    ]);
    if (w.error) throw w.error;
    return {
        waiting: w.data as unknown as Flat[],
        approved: (a.data ?? []) as unknown as Flat[],
        usual: Object.fromEntries((m.data ?? []).map((s) => [marketKey(s.area_id, s.property_type), s.median])),
    };
}

/** The database decides who may see and approve; this page only shows what it returns. */
export default function ReviewFlats() {
    const { user, isLoading } = useAppContext();
    const [queue, setQueue] = useState<Queue | null | undefined>(undefined);
    const [failed, setFailed] = useState(false);
    const [busy, setBusy] = useState<number | null>(null);
    const userId = user?.id;

    useEffect(() => { if (userId) loadQueue().then(setQueue, () => setFailed(true)); }, [userId]);

    const decide = async (flat: Flat, approve: boolean, note?: string) => {
        setBusy(flat.property_id);
        const { error } = await (await getClient()).rpc('review_flat', { flat: flat.property_id, approve, note: note ?? null });
        if (error) toast.error('That did not go through. Try again.');
        else {
            toast.success(approve ? 'Approved. It joins the search within half an hour.' : 'Turned down. The owner sees the reason.');
            await loadQueue().then(setQueue, () => setFailed(true));
        }
        setBusy(null);
    };

    /** A manager's sheet: one look, one tap. */
    const approveAll = async (flats: Flat[]) => {
        if (!confirm(`Put all ${flats.length} flats on the site?`)) return;
        setBusy(-1);
        const db = await getClient();
        let done = 0;
        for (const f of flats) if (!(await db.rpc('review_flat', { flat: f.property_id, approve: true, note: null })).error) done++;
        if (done < flats.length) toast.error(`${done} of ${flats.length} went through. Try again for the rest.`);
        else toast.success(`${done} approved. They join the search within half an hour.`);
        await loadQueue().then(setQueue, () => setFailed(true));
        setBusy(null);
    };

    if (!isLoading && !user) return <p className="mt-6">Sign in with your RentWise account to review flats. <Link href="/login" className="link">Sign in</Link></p>;
    if (failed) return <p className="mt-6">The flats could not be loaded. <button type="button" onClick={() => window.location.reload()} className="link">Try again</button></p>;
    if (queue === undefined) return <div className="card mt-8 h-64 max-w-2xl animate-pulse" aria-busy="true" aria-label="Loading" />;
    if (!queue) return <p className="mt-6">This account can&apos;t review flats.</p>;
    const { waiting, approved, usual } = queue;
    const sheets = Object.values(waiting.reduce<Record<string, Flat[]>>((all, f) => {
        if (f.listed_by === 'manager' && f.landlord_id) (all[f.landlord_id] ??= []).push(f);
        return all;
    }, {})).filter((flats) => flats.length > 1);

    return (
        <div className="mt-3 max-w-2xl">
            <p className="text-lead text-label-2">{waiting.length === 0 ? 'Nothing is waiting.' : `${waiting.length === 100 ? 'At least 100' : waiting.length} waiting, oldest first.`}</p>
            {sheets.map((flats) => (
                <div key={flats[0].landlord_id} className="card mt-6 flex flex-wrap items-center justify-between gap-4 p-5">
                    <p className="num"><span className="font-semibold">{flats.length} flats from one manager</span>{flats[0].owner_contacts && <>, <a href={`tel:${flats[0].owner_contacts.phone}`} className="link whitespace-nowrap">{flats[0].owner_contacts.phone}</a></>}</p>
                    <button type="button" disabled={busy !== null} onClick={() => void approveAll(flats)} className="btn btn-primary btn-sm num">{busy === -1 ? 'One moment…' : `Approve all ${flats.length}`}</button>
                </div>
            ))}
            <ul className="mt-6 space-y-6">
                {waiting.map((f) => <Waiting key={f.property_id} flat={f} usual={usual[marketKey(f.area_id, f.property_type)]} busy={busy === f.property_id} decide={decide} />)}
            </ul>
            {approved.length > 0 && (
                <section className="mt-14">
                    <h2 className="text-title-3">Approved</h2>
                    <ul className="card mt-4 divide-y divide-separator">
                        {approved.map((f) => (
                            <li key={f.property_id} className="flex items-center justify-between gap-4 px-5 py-4">
                                <Link href={`/properties/${f.property_id}`} prefetch={false} className="link min-w-0 num">{nameOf(f)}, {formatINR(f.rent)}</Link>
                                <button type="button" disabled={busy === f.property_id} onClick={() => { if (confirm('Take this flat off the site?')) void decide(f, false, 'Taken down after a second look'); }} className="btn btn-secondary btn-sm shrink-0">Take down</button>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}

function Waiting({ flat: f, usual, busy, decide }: { flat: Flat; usual?: number; busy: boolean; decide: (f: Flat, approve: boolean, note?: string) => void }) {
    const [turningDown, setTurningDown] = useState(false);
    const photos = listingPhotos(f.image_url);
    const gap = usual ? Math.round(((f.rent - usual) / usual) * 100) : null;
    const facts = [
        f.size && `${f.size.toLocaleString('en-IN')} sq ft`, f.furnishing_status, f.bathrooms && `${f.bathrooms} bathrooms`,
        f.floor !== null && `floor ${f.floor}${f.total_floors ? ` of ${f.total_floors}` : ''}`,
        f.deposit && `${formatINR(f.deposit)} deposit`, f.maintenance && `${formatINR(f.maintenance)} maintenance`,
        suitsLine(f.tenants), f.pets_allowed !== null && (f.pets_allowed ? 'pets allowed' : 'no pets'),
    ].filter(Boolean).join(', ');
    return (
        <li className="card overflow-hidden">
            {photos.length > 0 ? (
                <div className="flex snap-x gap-1 overflow-x-auto bg-fill">
                    {photos.map((src, i) => <a key={src} href={src} target="_blank" rel="noopener noreferrer" className="shrink-0 snap-start"><img src={src} alt={`Photo ${i + 1} of ${photos.length}`} loading="lazy" className="h-64 w-auto object-cover" /></a>)}
                </div>
            ) : <p className="bg-fill px-5 py-8 text-center font-semibold">No photos</p>}
            <div className="p-5">
                <h2 className="text-title-3">{nameOf(f)}</h2>
                <p className="mt-1 num"><span className="price text-[1.375rem]">{formatINR(f.rent)}</span> a month{gap !== null && `, ${Math.abs(gap) <= 5 ? 'about usual' : `${Math.abs(gap)}% ${gap > 0 ? 'above' : 'below'} usual`}`}</p>
                {facts && <p className="mt-2 text-callout text-label-2 num">{facts}</p>}
                {f.description && <p className="mt-3 whitespace-pre-line break-words">{f.description}</p>}
                <p className="mt-3 text-callout">{photos.length} {photos.length === 1 ? 'photo' : 'photos'}, sent {new Date(f.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{f.owner_contacts && <>. {f.listed_by === 'tenant' ? 'Tenant moving out' : f.listed_by === 'manager' ? 'Manager' : 'Owner'}: <a href={`tel:${f.owner_contacts.phone}`} className="link whitespace-nowrap num">{f.owner_contacts.phone}</a></>}</p>
                {turningDown ? (
                    <div className="mt-5">
                        <p className="font-semibold">Why? The owner sees this.</p>
                        <div className="mt-3 flex flex-col items-start gap-2">
                            {REASONS.map((r) => <button key={r} type="button" disabled={busy} onClick={() => decide(f, false, r)} className="btn btn-secondary btn-sm text-left">{r}</button>)}
                            <button type="button" onClick={() => setTurningDown(false)} className="link mt-1 text-callout">Go back</button>
                        </div>
                    </div>
                ) : (
                    <div className="mt-5 grid grid-cols-2 gap-3">
                        <button type="button" disabled={busy} onClick={() => decide(f, true)} className="btn btn-primary">{busy ? 'One moment…' : 'Approve'}</button>
                        <button type="button" disabled={busy} onClick={() => setTurningDown(true)} className="btn btn-secondary">Turn down</button>
                    </div>
                )}
            </div>
        </li>
    );
}
