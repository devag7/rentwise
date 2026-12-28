/// <reference types="jsr:@supabase/functions-js/edge-runtime.d.ts" />
/**
 * sign-in-link: mails a one-time sign-in link to an address that has an account.
 * Called from the browser: supabase.functions.invoke('sign-in-link', { body: { email } }).
 * verify_jwt = false (anon callers).
 *
 * - The answer is the same, and comes back at once, whether or not the address
 *   has an account, so nobody can use it to find out who does.
 * - It never opens an account: a "recovery" link exists only for a known user.
 *   Nothing about the password changes. Using the link just signs them in.
 * - Mails per account are limited (see nextMail).
 * - Supabase Auth makes the token: it works once, and the project's email link
 *   expiry applies.
 *
 * Secrets: RESEND_API_KEY, SITE_URL (default https://rentwise.devshipit.com).
 */
import { findAccount, mailLink, nextMail, readEmail, updateAccount } from '../_shared/accounts.ts';
import { corsHeaders, json } from '../_shared/cors.ts';

async function sendLink(email: string): Promise<void> {
    const account = await findAccount(email);
    const times = nextMail(account);
    if (!account || !times) return;
    await updateAccount(account.id, { app_metadata: { sign_in_links: times } });
    await mailLink({ type: 'recovery', email }, {
        subject: 'Your RentWise sign-in link',
        line: 'Here is your link to sign in to RentWise.',
        button: 'Sign in to RentWise',
        ignore: 'If you did not ask for it, ignore this email: nobody gets in without the link.',
    });
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    const body = await req.json().catch(() => null) as { email?: unknown } | null;
    const email = readEmail(body?.email);
    if (!email) return json({ error: 'email needed' }, 400);

    // After the answer, so its timing says nothing either. No address in the log.
    EdgeRuntime.waitUntil(sendLink(email).catch((e) => console.error('[sign-in-link]', (e as Error).message)));
    return json({ ok: true });
});
