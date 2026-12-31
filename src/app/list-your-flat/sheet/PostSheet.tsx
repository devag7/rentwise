'use client'

import { useEffect, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { Camera, DownloadSimple, FileCsv, X } from '@phosphor-icons/react';
import { useAppContext } from '@/components/providers/AppContext';
import { formatINR, marketKey, type MarketStatsMap } from '@/utils/market';
import { SIZES } from '@/utils/flatFilters';
import { BLANK_SHEET, needs, parseSheet, type SheetFlat } from '@/utils/parseSheet';
import { track } from '@/utils/analytics';
import Account from '../Account';
import { shrink } from '../draft';
import { sendFlats, whyNot } from '../send';

const MAX_PHOTOS = 10;
const KEPT = 'rentwise-sheet';
const readKept = (): { text: string; phone: string; rows: SheetFlat[] } | null => {
    try { return JSON.parse(localStorage.getItem(KEPT) ?? 'null'); } catch { return null; }
};
type Row = SheetFlat & { photos: { blob: Blob; url: string }[] };

/** Many flats at once, for people who let homes on owners' behalf and already keep them in a spreadsheet. */
export default function PostSheet({ areas, stats }: { areas: { area_id: number; name: string }[]; stats: MarketStatsMap }) {
    const { user, isLoading } = useAppContext();
    const [text, setText] = useState('');
    const [rows, setRows] = useState<Row[]>([]);
    const [problem, setProblem] = useState<string | null>(null);
    const [phone, setPhone] = useState('');
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState(0);
    const areaName = new Map(areas.map((a) => [a.area_id, a.name]));
    const waiting = rows.filter((r) => needs(r).length > 0).length;

    const read = (value: string) => {
        setText(value);
        const { flats, problem } = parseSheet(value, areas);
        setRows(flats.map((f) => ({ ...f, photos: [] })));
        setProblem(problem);
    };
    // Making an account means a trip to the inbox: the sheet is still here after it.
    useEffect(() => {
        const kept = readKept();
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (kept) { setText(kept.text); setPhone(kept.phone); setRows(kept.rows.map((r) => ({ ...r, photos: [] }))); }
    }, []);
    useEffect(() => {
        if (text && !sent) try { localStorage.setItem(KEPT, JSON.stringify({ text, phone, rows: rows.map((r) => ({ ...r, photos: undefined })) })); } catch { /* Private windows can refuse storage. */ }
    }, [text, phone, rows, sent]);

    const change = (row: number, patch: Partial<Row>) => setRows((now) => now.map((r) => (r.row === row ? { ...r, ...patch } : r)));
    const openFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (/\.xlsx?$/i.test(file.name)) { toast.error('Open that file, select the rows with their headings, copy them and paste them here.'); return; }
        read((await file.text()).slice(0, 500_000));
    };
    const addPhotos = async (r: Row, files: File[]) => {
        const done = (await Promise.all(files.slice(0, MAX_PHOTOS - r.photos.length).map(shrink))).filter((b): b is Blob => !!b);
        change(r.row, { photos: [...r.photos, ...done.map((blob) => ({ blob, url: URL.createObjectURL(blob) }))] });
        if (done.length < files.length) toast.error('Some files were left out. Ten photos a flat is the most.');
    };

    const send = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user || waiting || !rows.length) return;
        setBusy(true);
        const t = toast.loading(`Sending ${rows.length} ${rows.length === 1 ? 'flat' : 'flats'}…`);
        try {
            const { photos } = await sendFlats(user.id, rows.map((r) => ({
                photos: r.photos.map((p) => p.blob),
                columns: {
                    area_id: r.areaId, address: r.society ?? `Flat in ${areaName.get(r.areaId!)}`, property_type: r.type, rent: r.rent, size: r.sqft,
                    deposit: r.deposit, maintenance: r.maintenance, bathrooms: r.bathrooms, floor: r.floor, furnishing_status: r.furnishing, society: r.society,
                    tenants: r.tenants.length ? r.tenants : null, available_from: r.available, description: r.notes, listed_by: 'manager',
                },
            })), phone.trim());
            track('sheet_sent', { flats: rows.length, photos });
            toast.success('Your flats are sent.', { id: t });
            setSent(rows.length);
            try { localStorage.removeItem(KEPT); } catch { /* Nothing was kept. */ }
            window.scrollTo({ top: 0 });
        } catch (err) {
            toast.error(whyNot(err, 'The flats could not be sent. Nothing was lost, so please try again.'), { id: t });
        } finally { setBusy(false); }
    };

    if (sent) {
        return (
            <section className="board mt-8 max-w-2xl p-6 sm:p-8" aria-live="polite">
                <h2 className="text-title-2 num">{sent} {sent === 1 ? 'flat is' : 'flats are'} waiting for review</h2>
                <p className="mt-2">We look at each one before renters see it. Your dashboard says when they are live, and it is where you take one down once it is let.</p>
                <Link href="/dashboard" className="btn mt-6 bg-on-accent text-accent">Go to your dashboard</Link>
            </section>
        );
    }

    return (
        <div className="mt-8 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
            <form onSubmit={send} className="min-w-0 space-y-10">
                <section>
                    <label htmlFor="sheet" className="text-title-3">Your rows, with their headings</label>
                    <p className="mt-1 text-callout text-label-2">Select them in Excel or Google Sheets, copy, and paste here. It needs an area, a size and a rent for each flat. The headings can be your own.</p>
                    <textarea
                        id="sheet" value={text} onChange={(e) => read(e.target.value)} rows={6} wrap="off" spellCheck={false}
                        placeholder={'Building\tArea\tSize\tRent\tDeposit\nSobha Iris\tBellandur\t3BHK\t62000\t2 months'}
                        className="field mt-4 min-h-40 resize-y whitespace-pre py-2.5 font-mono text-footnote"
                    />
                    <div className="mt-3 flex flex-wrap gap-3">
                        <label className="btn btn-secondary btn-sm cursor-pointer focus-within:outline-2"><FileCsv size={18} aria-hidden /> Open a CSV file
                            <input type="file" accept=".csv,.tsv,.txt,.xls,.xlsx,text/csv" onChange={openFile} className="sr-only" />
                        </label>
                        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(BLANK_SHEET)}`} download="rentwise-flats.csv" className="btn btn-secondary btn-sm"><DownloadSimple size={18} aria-hidden /> Blank sheet</a>
                    </div>
                    {problem && <p role="status" className="mt-4 rounded-[var(--radius-control)] bg-warn/12 px-4 py-3 text-callout font-semibold">{problem}</p>}
                </section>

                {rows.length > 0 && (
                    <section aria-labelledby="rows-heading">
                        <h2 id="rows-heading" className="text-title-3 num">{rows.length} {rows.length === 1 ? 'flat' : 'flats'} read{waiting > 0 && `, ${waiting} to finish`}</h2>
                        <p className="mt-1 text-callout text-label-2">Add photos where you have them. Flats with photos come first in the search.</p>
                        <ul className="card mt-4 divide-y divide-separator">
                            {rows.map((r) => <RowItem key={r.row} r={r} areas={areas} areaName={areaName} usual={r.areaId && r.type ? stats[marketKey(r.areaId, r.type)]?.median : undefined} change={(p) => change(r.row, p)} addPhotos={(files) => void addPhotos(r, files)} remove={() => setRows((now) => now.filter((x) => x.row !== r.row))} />)}
                        </ul>
                    </section>
                )}

                {rows.length > 0 && (
                    <section className="max-w-xl space-y-5">
                        <div>
                            <label htmlFor="sheet-phone" className="field-label">Number renters can call</label>
                            <input id="sheet-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required pattern="[0-9+ \-]{10,16}" title="A phone number with at least 10 digits" autoComplete="tel" className="field num" />
                            <p className="mt-1.5 text-footnote text-label-2">Shown to signed-in renters on each flat&apos;s page.</p>
                        </div>
                        <label className="flex items-start gap-3 text-callout">
                            <input type="checkbox" required className="mt-1 h-5 w-5 shrink-0 accent-[var(--label)]" />
                            <span>I let these homes with their owners&apos; permission, and tenants pay me no brokerage.</span>
                        </label>
                        {user && <button type="submit" disabled={busy || waiting > 0} className="btn btn-primary btn-lg w-full sm:w-auto num">{busy ? 'Sending…' : waiting ? `Finish ${waiting} ${waiting === 1 ? 'row' : 'rows'} first` : `Send ${rows.length} for review`}</button>}
                    </section>
                )}
            </form>

            <aside className="min-w-0 space-y-6 lg:sticky lg:top-20 lg:self-start">
                <div className="board p-6">
                    <h2 className="text-headline">What it costs</h2>
                    <p className="mt-1 text-callout">Nothing, for you or the tenant. Renters call the number you give, and you deal with them yourself.</p>
                </div>
                {!user && !isLoading && rows.length > 0 && <Account then="sheet" saved="Your rows are saved here. Photos have to be added again." />}
            </aside>
        </div>
    );
}

function RowItem({ r, areas, areaName, usual, change, addPhotos, remove }: {
    r: Row;
    areas: { area_id: number; name: string }[];
    areaName: Map<number, string>;
    usual?: number;
    change: (patch: Partial<Row>) => void;
    addPhotos: (files: File[]) => void;
    remove: () => void;
}) {
    const lacks = needs(r);
    // Kept as typed, so half a number doesn't close the field.
    const [fixing] = useState({ area: !r.areaId, type: !r.type, rent: !r.rent });
    const gap = usual && r.rent ? Math.round(((r.rent - usual) / usual) * 100) : null;
    const facts = [
        r.sqft && `${r.sqft.toLocaleString('en-IN')} sq ft`, r.deposit && `${formatINR(r.deposit)} deposit`, r.maintenance && `${formatINR(r.maintenance)} maintenance`,
        r.furnishing?.toLowerCase().replace('-', ' '), r.floor !== null && (r.floor === 0 ? 'ground floor' : `floor ${r.floor}`),
        r.available && `free from ${new Date(r.available).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`,
    ].filter(Boolean).join(', ');
    return (
        <li className="p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <h3 className="text-headline num">{r.type ?? 'Flat'} in {r.society ? `${r.society}, ` : ''}{(r.areaId && areaName.get(r.areaId)) || r.areaText || 'an area to choose'}</h3>
                    <p className="mt-0.5 num">{r.rent ? <><span className="font-semibold">{formatINR(r.rent)}</span> a month{gap !== null && <span className="text-label-2">, {Math.abs(gap) <= 5 ? 'about usual' : `${Math.abs(gap)}% ${gap > 0 ? 'above' : 'below'} usual`}</span>}</> : 'No rent yet'}</p>
                    {facts && <p className="mt-0.5 text-footnote text-label-2 num">{facts}</p>}
                </div>
                <button type="button" onClick={remove} aria-label={`Leave out row ${r.row}`} className="-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)]"><X size={18} aria-hidden /></button>
            </div>
            {(fixing.area || fixing.type || fixing.rent) && (
                <div className="mt-3 rounded-[var(--radius-control)] bg-fill p-3">
                    <p className="text-callout font-semibold" role="status">{lacks.length ? `Row ${r.row} needs ${lacks.join(' and ')}.` : `Row ${r.row} is ready.`}</p>
                    <div className="mt-2 grid gap-3 sm:grid-cols-3">
                        {fixing.area && (
                            <select aria-label={`Area for row ${r.row}`} value={r.areaId ?? ''} onChange={(e) => change({ areaId: Number(e.target.value) || null })} className="field">
                                <option value="">Choose an area</option>
                                {areas.map((a) => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}
                            </select>
                        )}
                        {fixing.type && (
                            <select aria-label={`Size for row ${r.row}`} value={r.type ?? ''} onChange={(e) => change({ type: e.target.value || null })} className="field">
                                <option value="">Choose a size</option>
                                {SIZES.map((s) => <option key={s}>{s}</option>)}
                            </select>
                        )}
                        {fixing.rent && <input aria-label={`Rent for row ${r.row}`} inputMode="numeric" placeholder="Rent a month (₹)" onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '')); change({ rent: n >= 1000 && n <= 1_000_000 ? n : null }); }} className="field num" />}
                    </div>
                </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
                {r.photos.map((p, i) => (
                    <button key={p.url} type="button" onClick={() => change({ photos: r.photos.filter((x) => x !== p) })} aria-label={`Remove photo ${i + 1} of row ${r.row}`} className="relative h-14 w-14 overflow-hidden rounded-[var(--radius-control)] bg-fill">
                        <img src={p.url} alt="" className="h-full w-full object-cover" />
                        <span className="absolute right-0.5 top-0.5 rounded-[6px] bg-surface-3 p-0.5"><X size={12} aria-hidden /></span>
                    </button>
                ))}
                {r.photos.length < MAX_PHOTOS && (
                    <label className="toggle min-h-11 cursor-pointer focus-within:outline-2">
                        <Camera size={18} aria-hidden /> {r.photos.length ? 'More photos' : 'Add photos'}<span className="sr-only"> to row {r.row}</span>
                        <input type="file" accept="image/*" multiple onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) addPhotos(files); }} className="sr-only" />
                    </label>
                )}
            </div>
        </li>
    );
}
