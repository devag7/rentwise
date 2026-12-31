'use client'

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { getClient, mayHaveSession } from '@/utils/supabase/lazy';
import { track } from '@/utils/analytics';
import { signUp, type Then } from '@/utils/signUp';
import CheckEmail from '@/components/CheckEmail';

/** Posting needs an account, so only the person who posted can change or take down a flat. Asked last, once it is written up. */
export default function Account({ then, saved = 'Your flat is saved here, ready to post.' }: { then: NonNullable<Then>; saved?: string }) {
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
            if (isNew) {
                await signUp({ email, password, role: 'landlord', then });
                setSent(true);
                return;
            } else {
                const { error } = await (await getClient()).auth.signInWithPassword({ email, password });
                if (error) throw error;
                track('login', { role: 'landlord' });
            }
            // The page reads the new session as it loads; the draft is kept in this browser.
            window.location.reload();
        } catch (err) {
            const status = (err as { status?: number }).status;
            toast.error(isNew ? (err as Error).message : status === 429 ? 'Too many tries. Wait a few minutes and try again.' : 'Incorrect email or password.');
        } finally { setBusy(false); }
    };

    if (sent) {
        return (
            <div className="card p-6">
                <CheckEmail email={email}>Open it on this phone or computer. {saved}</CheckEmail>
            </div>
        );
    }
    return (
        <form onSubmit={submit} className="card p-6">
            <h2 className="text-title-3">{isNew ? 'Last step: an account' : 'Sign in'}</h2>
            <p className="mt-1 text-callout text-label-2">So only you can change or take down what you post. What you typed is kept.</p>
            <label htmlFor={`pf-email-${id}`} className="field-label mt-5">Email</label>
            <input id={`pf-email-${id}`} type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field" />
            <label htmlFor={`pf-pass-${id}`} className="field-label mt-4">Password</label>
            <input id={`pf-pass-${id}`} type="password" required minLength={6} autoComplete={isNew ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} className="field" />
            <button type="submit" disabled={busy} className="btn btn-primary mt-5 w-full">{busy ? 'One moment…' : isNew ? 'Create account' : 'Sign in'}</button>
            <button type="button" onClick={() => setIsNew(!isNew)} className="link mt-4 text-callout">{isNew ? 'I have an account' : 'I need an account'}</button>
        </form>
    );
}
