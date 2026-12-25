'use client'

import { useEffect, useState } from 'react';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { Camera, WhatsappLogo, X } from '@phosphor-icons/react';
import { useAppContext } from '@/components/providers/AppContext';
import { getClient, mayHaveSession } from '@/utils/supabase/lazy';
import { formatINR, marketKey, type MarketStatsMap } from '@/utils/market';
import { FURNISHING, SIZES } from '@/utils/flatFilters';
import { track } from '@/utils/analytics';
import { clearDraft, loadDraft, saveDraft, shrink } from './draft';

const MAX_PHOTOS = 10;
const TENANTS = [
    { value: 'Family', label: 'Families' },
    { value: 'Bachelors (men)', label: 'Single men' },
    { value: 'Bachelors (women)', label: 'Single women' },
] as const;
const EMPTY: Record<string, string> = {
    area: '', size: '2BHK', society: '', rent: '', maintenance: '', deposit: '', sqft: '', furnishing: '',
    floor: '', total_floors: '', bathrooms: '', parking: '', pets: '', available: '', phone: '', description: '',
};

interface Photo { blob: Blob; url: string }
const asPhoto = (blob: Blob): Photo => ({ blob, url: URL.createObjectURL(blob) });
const int = (v: string) => { const n = parseInt(v.replace(/\D/g, ''), 10); return Number.isFinite(n) ? n : null; };
const yesNo = (v: string) => (v === '' ? null : v === 'yes');

export default function PostFlat({ areas, stats }: { areas: { area_id: number; name: string }[]; stats: MarketStatsMap }) {
    const { user, isLoading } = useAppContext();
    const [f, setF] = useState(EMPTY);
    const [tenants, setTenants] = useState<string[]>([]);
    const [photos, setPhotos] = useState<Photo[]>([]);
    const [ready, setReady] = useState(false);
    const [adding, setAdding] = useState(false);
    const [busy, setBusy] = useState(false);
    const [posted, setPosted] = useState<{ id: number; text: string } | null>(null);

    // Pick up where this browser left off, then keep what is typed.
    useEffect(() => {
        loadDraft().then((d) => {
            if (d) {
                setF({ ...EMPTY, ...d.fields });
                setTenants(d.tenants);
                setPhotos(d.photos.map(asPhoto));
            }
            setReady(true);
        });
    }, []);
    useEffect(() => {
        if (!ready || posted) return;
        const t = setTimeout(() => { void saveDraft({ fields: f, tenants, photos: photos.map((p) => p.blob) }); }, 400);
        return () => clearTimeout(t);
    }, [ready, posted, f, tenants, photos]);

    const set = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [e.target.name]: e.target.value });
    const area = areas.find((a) => String(a.area_id) === f.area);
    const stat = area ? stats[marketKey(area.area_id, f.size)] : undefined;
    const rent = int(f.rent);
    const gap = stat && rent ? Math.round(((rent - stat.median) / stat.median) * 100) : null;

    const addPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const files = [...(e.target.files ?? [])].slice(0, MAX_PHOTOS - photos.length);
        e.target.value = '';
        if (!files.length) return;
        setAdding(true);
        const done = (await Promise.all(files.map(shrink))).filter((b): b is Blob => !!b);
        setPhotos((now) => [...now, ...done.map(asPhoto)].slice(0, MAX_PHOTOS));
        setAdding(false);
        if (done.length < files.length) toast.error('Some files could not be read as photos.');
    };
    const removePhoto = (url: string) => { URL.revokeObjectURL(url); setPhotos((now) => now.filter((p) => p.url !== url)); };

    const publish = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user || !area || !rent) return;
        setBusy(true);
        const t = toast.loading(photos.length ? 'Sending your photos…' : 'Posting your flat…');
        try {
            const db = await getClient();
            const stamp = Date.now();
            const urls = await Promise.all(photos.map(async ({ blob }, i) => {
                const path = `${user.id}/${stamp}-${i}.jpg`;
                const { error } = await db.storage.from('listing-images').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
                if (error) throw error;
                return db.storage.from('listing-images').getPublicUrl(path).data.publicUrl;
            }));
            const society = f.society.trim() || null;
            const core = {
                landlord_id: user.id, area_id: area.area_id, address: society ?? `Flat in ${area.name}`, property_type: f.size, rent,
                size: int(f.sqft), deposit: int(f.deposit), bathrooms: int(f.bathrooms), furnishing_status: f.furnishing || null,
                parking: yesNo(f.parking), description: f.description.trim() || null, landlord_phone: f.phone.trim(), image_url: urls.join(',') || null,
            };
            const details = {
                society, maintenance: int(f.maintenance), floor: int(f.floor), total_floors: int(f.total_floors),
                tenants: tenants.length ? tenants : null, pets_allowed: yesNo(f.pets), available_from: f.available || null,
            };
            let res = await db.from('properties').insert({ ...core, ...details }).select('property_id').single();
            // A database without phase 22 has no room for the details; the flat still goes up.
            if (res.error?.code === 'PGRST204' || res.error?.code === '42703') res = await db.from('properties').insert(core).select('property_id').single();
            if (res.error || !res.data) throw res.error ?? new Error('Nothing came back');
            track('listing_created', { area_id: area.area_id, property_type: f.size, photos: urls.length });
            toast.success('Your flat is posted.', { id: t });
            setPosted({ id: res.data.property_id as number, text: `${f.size} for rent in ${society ? `${society}, ` : ''}${area.name}, ${formatINR(rent)} a month` });
            void clearDraft();
            window.scrollTo({ top: 0 });
        } catch {
            toast.error('Your flat could not be posted. Nothing was lost, so please try again.', { id: t });
        } finally {
            setBusy(false);
        }
    };

    if (posted) {
        const path = `/properties/${posted.id}`;
        const share = () => {
            track('share', { channel: 'whatsapp', kind: 'owner', property_id: posted.id });
            window.open(`https://wa.me/?text=${encodeURIComponent(`${posted.text}\n${window.location.origin}${path}`)}`, '_blank', 'noopener');
        };
        return (
            <section className="board mt-8 max-w-2xl p-6 sm:p-8" aria-live="polite">
                <h2 className="text-title-2">Your flat is posted</h2>
                <p className="mt-2 text-lead">{posted.text}. It joins the search within half an hour.</p>
                <div className="mt-6 flex flex-wrap gap-3">
                    <button type="button" onClick={share} className="btn bg-on-accent text-accent"><WhatsappLogo size={20} aria-hidden /> Send it to your groups</button>
                    <Link href={path} className="btn border border-on-accent text-on-accent">See your flat</Link>
                </div>
            </section>
        );
    }

    const board = (
        <div className="board p-6" aria-live="polite">
            <p className="font-semibold">{area ? `${f.size} in ${area.name}` : 'What similar flats ask'}</p>
            {stat ? (
                <>
                    <p className="mt-1"><span className="price text-[2.25rem] leading-tight">{formatINR(stat.median)}</span> usual rent a month</p>
                    {stat.p25 != null && stat.p75 != null && <p className="mt-2 text-callout num">Half ask between {formatINR(stat.p25)} and {formatINR(stat.p75)}.</p>}
                    {gap !== null && (
                        <p className="mt-3 border-t-2 border-on-accent pt-3 font-semibold num">
                            {Math.abs(gap) <= 5 ? 'Yours is about usual.' : `Yours is ${Math.abs(gap)}% ${gap > 0 ? 'above' : 'below'} usual.`}
                        </p>
                    )}
                </>
            ) : (
                <p className="mt-1 text-callout">{area ? 'Too few similar flats to compare here yet.' : 'Choose an area and a size to see the usual rent.'}</p>
            )}
        </div>
    );

    return (
        <div className="mt-8 grid gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
            <form id="post-flat" onSubmit={publish} className="min-w-0 space-y-12">
                <section>
                    <h2 className="text-title-3">Photos</h2>
                    <p className="mt-1 text-callout text-label-2">Up to {MAX_PHOTOS}. Every room, the bathroom and the view from the street. Flats with photos come first in the search.</p>
                    <ul className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5">
                        {photos.map((p, i) => (
                            <li key={p.url} className="relative aspect-square overflow-hidden rounded-[var(--radius-control)] bg-fill">
                                <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                                <button type="button" onClick={() => removePhoto(p.url)} aria-label={`Remove photo ${i + 1}`} className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] bg-surface-3 text-label shadow-card"><X size={16} aria-hidden /></button>
                                {i === 0 && <span className="absolute bottom-1 left-1 rounded-[7px] bg-surface-3 px-1.5 text-caption font-semibold">Cover</span>}
                            </li>
                        ))}
                        {photos.length < MAX_PHOTOS && (
                            <li>
                                <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--radius-control)] border-2 border-dashed border-separator text-center text-footnote font-semibold focus-within:border-label hover:border-label">
                                    <Camera size={26} aria-hidden />
                                    {adding ? 'Adding…' : 'Add photos'}
                                    <input type="file" accept="image/*" multiple onChange={addPhotos} disabled={adding} className="sr-only" />
                                </label>
                            </li>
                        )}
                    </ul>
                </section>

                <section>
                    <h2 className="text-title-3">The flat</h2>
                    <p className="mt-1 text-callout text-label-2">Area, size, rent and phone are needed. Leave the rest empty if you like.</p>
                    <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5">
                        <Field label="Area" name="area">
                            <select id="pf-area" name="area" value={f.area} onChange={set} required className="field">
                                <option value="">Choose an area</option>
                                {areas.map((a) => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}
                            </select>
                        </Field>
                        <Field label="Size" name="size">
                            <select id="pf-size" name="size" value={f.size} onChange={set} className="field">
                                {SIZES.map((s) => <option key={s}>{s}</option>)}
                            </select>
                        </Field>
                        <Field label="Building or society" name="society" wide>
                            <input id="pf-society" name="society" value={f.society} onChange={set} maxLength={80} autoComplete="off" className="field" />
                        </Field>
                        <Num label="Sq ft" name="sqft" f={f} set={set} />
                        <Num label="Bathrooms" name="bathrooms" f={f} set={set} />
                        <Num label="Floor, 0 is ground" name="floor" f={f} set={set} />
                        <Num label="Floors in all" name="total_floors" f={f} set={set} />
                        <Choice label="Furnishing" name="furnishing" f={f} set={set} options={FURNISHING.map((x) => [x, x.replace('-F', '-f')])} />
                        <Choice label="Parking" name="parking" f={f} set={set} options={[['yes', 'Yes'], ['no', 'No']]} />
                    </div>
                </section>

                <section>
                    <h2 className="text-title-3">Rent</h2>
                    <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3">
                        <Num label="Rent a month (₹)" name="rent" f={f} set={set} required wide />
                        <Num label="Maintenance (₹)" name="maintenance" f={f} set={set} />
                        <Num label="Deposit (₹)" name="deposit" f={f} set={set} />
                    </div>
                    <div className="mt-6 lg:hidden">{board}</div>
                </section>

                <section>
                    <h2 className="text-title-3">Letting</h2>
                    <fieldset className="mt-4">
                        <legend className="field-label">Who do you let to? <span className="font-normal text-label-2">Leave empty if you don&apos;t mind</span></legend>
                        <div className="flex flex-wrap gap-2">
                            {TENANTS.map((o) => (
                                <button key={o.value} type="button" aria-pressed={tenants.includes(o.value)} className="toggle min-h-11"
                                    onClick={() => setTenants((now) => (now.includes(o.value) ? now.filter((x) => x !== o.value) : [...now, o.value]))}>
                                    {o.label}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                    <div className="mt-5 grid gap-5 sm:grid-cols-2">
                        <Choice label="Pets" name="pets" f={f} set={set} options={[['yes', 'Allowed'], ['no', 'Not allowed']]} />
                        <Field label="Free from" name="available">
                            <input id="pf-available" type="date" name="available" value={f.available} onChange={set} className="field num" />
                        </Field>
                        <Field label="Anything else a renter should know" name="description" wide>
                            <textarea id="pf-description" name="description" value={f.description} onChange={set} maxLength={1000} className="field min-h-[110px] resize-y" />
                        </Field>
                        <Field label="Your phone number" name="phone" wide hint="Shown on your flat's page to renters who are signed in.">
                            <input id="pf-phone" type="tel" name="phone" value={f.phone} onChange={set} required pattern="[0-9+ \-]{10,16}" title="A phone number with at least 10 digits" autoComplete="tel" className="field num" />
                        </Field>
                    </div>
                </section>
                {user && <button type="submit" disabled={busy || adding} className="btn btn-primary btn-lg w-full sm:w-auto">{busy ? 'Posting…' : 'Post my flat'}</button>}
            </form>

            <aside className="min-w-0 space-y-8 lg:sticky lg:top-20 lg:self-start">
                <div className="max-lg:hidden">{board}</div>
                {!user && !isLoading && <Account />}
            </aside>
        </div>
    );
}

type Setter = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => void;

function Field({ label, name, wide, hint, children }: { label: string; name: string; wide?: boolean; hint?: string; children: React.ReactNode }) {
    return (
        <div className={wide ? 'col-span-full' : 'min-w-0'}>
            <label htmlFor={`pf-${name}`} className="field-label">{label}</label>
            {children}
            {hint && <p className="mt-1.5 text-footnote text-label-2">{hint}</p>}
        </div>
    );
}

function Num({ label, name, f, set, required, wide }: { label: string; name: string; f: Record<string, string>; set: Setter; required?: boolean; wide?: boolean }) {
    return (
        <Field label={label} name={name} wide={wide}>
            <input id={`pf-${name}`} name={name} value={f[name]} onChange={set} inputMode="numeric" pattern="[0-9, ]*" title="Numbers only" required={required} className="field num" />
        </Field>
    );
}

function Choice({ label, name, f, set, options }: { label: string; name: string; f: Record<string, string>; set: Setter; options: (readonly [string, string])[] }) {
    return (
        <Field label={label} name={name}>
            <select id={`pf-${name}`} name={name} value={f[name]} onChange={set} className="field">
                <option value="">Not given</option>
                {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
        </Field>
    );
}

/** Posting needs an account, so an owner can change or take down the flat. Asked last, once the flat is written up. */
function Account() {
    const [isNew, setIsNew] = useState(true);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const [sent, setSent] = useState(false);
    const id = isNew ? 'new' : 'known';

    // The link in the email signs them in, often in another tab. Back here, pick that up.
    useEffect(() => {
        if (!sent) return;
        const check = () => { if (document.visibilityState === 'visible' && mayHaveSession()) window.location.reload(); };
        document.addEventListener('visibilitychange', check);
        return () => document.removeEventListener('visibilitychange', check);
    }, [sent]);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        try {
            const auth = (await getClient()).auth;
            if (isNew) {
                const { data, error } = await auth.signUp({
                    email, password,
                    options: { data: { username: email.split('@')[0], role: 'landlord' }, emailRedirectTo: `${window.location.origin}/list-your-flat` },
                });
                if (error) throw error;
                if (data.user?.identities?.length === 0) { setIsNew(false); toast.error('You already have an account with this email. Sign in instead.'); return; }
                track('signup', { role: 'landlord' });
                if (!data.session) { setSent(true); return; }
            } else {
                const { error } = await auth.signInWithPassword({ email, password });
                if (error) throw error;
                track('login', { role: 'landlord' });
            }
            // The page reads the new session as it loads; the draft is kept in this browser.
            window.location.reload();
        } catch (err) {
            const status = (err as { status?: number }).status;
            toast.error(status === 429 ? 'Too many tries. Wait a few minutes and try again.' : isNew ? 'That account could not be made. Check the email and password.' : 'Incorrect email or password.');
        } finally { setBusy(false); }
    };

    if (sent) {
        return (
            <div className="card p-6" role="status">
                <h2 className="text-title-3">Check your email</h2>
                <p className="mt-2 text-label-2">Open the link we sent to {email} on this phone or computer, then come back to this page. Your flat is saved here, ready to post.</p>
            </div>
        );
    }
    return (
        <form onSubmit={submit} className="card p-6">
            <h2 className="text-title-3">{isNew ? 'Last step: an account' : 'Sign in'}</h2>
            <p className="mt-1 text-callout text-label-2">So only you can take your flat down. What you typed is kept.</p>
            <label htmlFor={`pf-email-${id}`} className="field-label mt-5">Email</label>
            <input id={`pf-email-${id}`} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field" />
            <label htmlFor={`pf-pass-${id}`} className="field-label mt-4">Password</label>
            <input id={`pf-pass-${id}`} type="password" required minLength={6} autoComplete={isNew ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className="field" />
            <button type="submit" disabled={busy} className="btn btn-primary mt-5 w-full">{busy ? 'One moment…' : isNew ? 'Create account' : 'Sign in'}</button>
            <button type="button" onClick={() => setIsNew(!isNew)} className="link mt-4 text-callout">{isNew ? 'I have an account' : 'I need an account'}</button>
        </form>
    );
}
