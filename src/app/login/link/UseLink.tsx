'use client'

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { getClient } from '@/utils/supabase/lazy';
import { track } from '@/utils/analytics';

const THEN: Record<string, string> = { post: '/list-your-flat', sheet: '/list-your-flat/sheet', leaving: '/leaving-your-flat' };

/**
 * Where the emailed link lands. It signs in on a tap and not by itself, because
 * mail apps open links to scan them, and that would use the link up.
 */
export default function UseLink() {
    const link = useRef({ token: '', isNew: false, then: '/dashboard' });
    const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready');

    useEffect(() => {
        if (!window.location.hash) return;
        // Token, then what kind it is, then where the person was: "abc", "abc.signup", "abc.signup.post".
        const [token, type, then] = window.location.hash.slice(1).split('.');
        link.current = { token, isNew: type === 'signup', then: THEN[then] ?? '/dashboard' };
        window.history.replaceState(null, '', window.location.pathname);
    }, []);

    const signIn = async () => {
        const { token, isNew, then } = link.current;
        if (!token) { setState('failed'); return; }
        setState('busy');
        const { error } = await (await getClient()).auth.verifyOtp({ token_hash: token, type: isNew ? 'signup' : 'recovery' }).catch((error) => ({ error }));
        if (error) { setState('failed'); return; }
        track('login', { method: 'link' });
        window.location.replace(then);
    };

    if (state === 'failed') {
        return (
            <div role="alert">
                <h1 className="text-title-2">This link no longer works</h1>
                <p className="mt-2 text-label-2">A link works once, and only for a short time. Ask for a new one on the sign-in page.</p>
                <Link href="/login" className="btn btn-primary btn-lg mt-6 w-full">Go to sign in</Link>
            </div>
        );
    }
    return (
        <>
            <h1 className="text-title-2">Sign in to RentWise</h1>
            <p className="mt-2 text-label-2">You came from the link in your email.</p>
            <button type="button" onClick={signIn} disabled={state === 'busy'} className="btn btn-primary btn-lg mt-6 w-full">{state === 'busy' ? 'Signing in…' : 'Sign in'}</button>
        </>
    );
}
