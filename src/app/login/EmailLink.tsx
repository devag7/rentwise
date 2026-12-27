'use client'

import { useState } from 'react';
import toast from 'react-hot-toast';
import { getClient } from '@/utils/supabase/lazy';

/** For someone who forgot their password: a one-time link to the address in the form's #email box. */
export default function EmailLink({ email }: { email: string }) {
    const [busy, setBusy] = useState(false);
    const [sentTo, setSentTo] = useState('');

    const send = async () => {
        const box = document.getElementById('email') as HTMLInputElement | null;
        if (!email.trim() || (box && !box.checkValidity())) { toast.error('Type your email first.'); box?.focus(); return; }
        setBusy(true);
        const { error } = await (await getClient()).functions.invoke('sign-in-link', { body: { email } }).catch((error) => ({ error }));
        setBusy(false);
        if (error) toast.error('The link could not be sent. Try again.');
        else setSentTo(email.trim());
    };

    return (
        <div className="mt-5 border-t border-separator pt-5 text-center text-callout">
            <button type="button" onClick={send} disabled={busy} className="link">{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
            <p role="status" className={sentTo ? 'mt-3 break-words text-label-2' : 'sr-only'}>
                {sentTo && `If ${sentTo} has a RentWise account, a link is on its way. It works once. Check spam if you don't see it.`}
            </p>
        </div>
    );
}
