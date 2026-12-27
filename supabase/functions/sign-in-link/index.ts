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
 * - At most one mail a minute and five a day per account. The times are kept in
 *   the user's app_metadata, which only the service role can write.
 * - Supabase Auth makes the token: it works once, and the project's email link
 *   expiry applies. It goes in the part of the address after #, which browsers
 *   do not send to servers.
 *
 * Secrets: RESEND_API_KEY, SITE_URL (default https://rentwise.devshipit.com).
 */
import { adminClient } from '../_shared/supabase.ts';
import { corsHeaders, json } from '../_shared/cors.ts';

const FROM = 'RentWise <rentwise@devshipit.com>';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PER_DAY = 5;

interface Account { id: string; email?: string; app_metadata?: { sign_in_links?: number[] } }

async function findAccount(email: string): Promise<Account | null> {
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/admin/users?per_page=200&filter=${encodeURIComponent(email)}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`user lookup ${res.status}`);
    const { users } = await res.json() as { users: Account[] };
    return users.find((u) => u.email?.toLowerCase() === email) ?? null;
}

async function sendLink(email: string): Promise<void> {
    const resendKey = Deno.env.get('RESEND_API_KEY');
    if (!resendKey) throw new Error('no RESEND_API_KEY');
    const account = await findAccount(email);
    if (!account) return;

    const now = Date.now();
    const sent = (account.app_metadata?.sign_in_links ?? []).filter((t) => now - t < DAY);
    if (sent.length >= PER_DAY || sent.some((t) => now - t < MINUTE)) return;

    const { auth } = adminClient();
    const { error: noted } = await auth.admin.updateUserById(account.id, { app_metadata: { sign_in_links: [...sent, now] } });
    if (noted) throw new Error(noted.message);
    const { data, error } = await auth.admin.generateLink({ type: 'recovery', email });
    if (error) throw new Error(error.message);

    const site = (Deno.env.get('SITE_URL') || 'https://rentwise.devshipit.com').replace(/\/+$/, '');
    const link = `${site}/login/link#${data.properties.hashed_token}`;
    const about = 'It works once, and only for a short time. If you did not ask for it, ignore this email: nobody gets in without the link.';
    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            from: FROM, to: [account.email], subject: 'Your RentWise sign-in link',
            text: `Open this link to sign in to RentWise:\n\n${link}\n\n${about}`,
            html: `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#111;max-width:560px"><p>Here is your link to sign in to RentWise.</p><p><a href="${link}" style="display:inline-block;background:#ffc917;color:#111;font-weight:600;padding:12px 20px;border-radius:10px;text-decoration:none">Sign in to RentWise</a></p><p>${about}</p></div>`,
        }),
        signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}`);
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    const body = await req.json().catch(() => null) as { email?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email)) return json({ error: 'email needed' }, 400);

    // After the answer, so its timing says nothing either. No address in the log.
    EdgeRuntime.waitUntil(sendLink(email).catch((e) => console.error('[sign-in-link]', (e as Error).message)));
    return json({ ok: true });
});
