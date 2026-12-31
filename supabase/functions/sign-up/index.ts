/// <reference types="jsr:@supabase/functions-js/edge-runtime.d.ts" />
/**
 * sign-up: opens an account and mails the link that confirms it.
 * Called from the browser: supabase.functions.invoke('sign-up', { body: { email, password, name, role, then } }).
 * verify_jwt = false (anon callers).
 *
 * Supabase's own mailer writes only to the project's team, so a new owner's
 * confirmation email never came. This one goes through Resend, like the others.
 *
 * - The account can do nothing until the link is used.
 * - The answer is the same whether or not the address has an account. One that
 *   does gets a sign-in link instead, and its password stays as it is.
 * - Someone whose first confirmation never came can sign up again: the account
 *   takes the password typed last, and only the newest link works.
 * - Limits: per account, see nextMail; for the whole site, PER_HOUR and PER_DAY new
 *   accounts, so nobody can use this to write to strangers in bulk.
 *
 * Secrets: RESEND_API_KEY, SITE_URL (default https://rentwise.devshipit.com).
 */
import { findAccount, listAccounts, mailLink, nextMail, readEmail, updateAccount } from '../_shared/accounts.ts';
import { corsHeaders, json } from '../_shared/cors.ts';

const HOUR = 3_600_000;
const PER_HOUR = 10;
const PER_DAY = 40;

interface NewAccount { email: string; password: string; data: { username: string; role: string }; then?: string }

async function tooMany(): Promise<boolean> {
    const now = Date.now();
    const ages = (await listAccounts(`page=1&per_page=${PER_DAY}`)).map((u) => now - Date.parse(u.created_at ?? ''));
    return ages.filter((a) => a < HOUR).length >= PER_HOUR || ages.filter((a) => a < 24 * HOUR).length >= PER_DAY;
}

async function signUp({ email, password, data, then }: NewAccount): Promise<void> {
    const account = await findAccount(email);
    const times = nextMail(account);
    if (!times) return;

    if (account?.email_confirmed_at) {
        await updateAccount(account.id, { app_metadata: { sign_in_links: times } });
        await mailLink({ type: 'recovery', email }, {
            subject: 'You already have a RentWise account',
            line: 'Someone, probably you, just signed up to RentWise with this address. It has an account already, so here is a link to sign in. Your password has not changed.',
            button: 'Sign in to RentWise',
            ignore: 'If that was not you, ignore this email: nobody gets in without the link.',
            then,
        });
        return;
    }

    if (account) await updateAccount(account.id, { password, user_metadata: data, app_metadata: { sign_in_links: times } });
    const id = await mailLink({ type: 'signup', email, password, data }, {
        subject: 'Confirm your RentWise account',
        line: 'Welcome to RentWise. Confirm your email to finish your account.',
        button: 'Confirm my email',
        ignore: 'If you did not sign up, ignore this email: the account stays closed without the link.',
        then,
    });
    if (!account) await updateAccount(id, { app_metadata: { sign_in_links: times } });
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const email = readEmail(body?.email);
    const password = typeof body?.password === 'string' ? body.password : '';
    const role = body?.role;
    if (!email) return json({ error: 'email needed' }, 400);
    if (password.length < 6 || new TextEncoder().encode(password).length > 72) return json({ error: 'password must be 6 to 72 characters' }, 400);
    if (role !== 'landlord' && role !== 'tenant') return json({ error: 'role needed' }, 400);
    const username = (typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : '') || email.split('@')[0];

    try {
        if (await tooMany()) return json({ error: 'too many new accounts' }, 429);
    } catch (e) {
        console.error('[sign-up]', (e as Error).message);
        return json({ error: 'try again' }, 503);
    }
    // After the answer, so its timing says nothing about the address. Neither it nor the password is logged.
    EdgeRuntime.waitUntil(signUp({ email, password, data: { username, role }, then: ['post', 'sheet', 'leaving'].find((t) => t === body?.then) })
        .catch((e) => console.error('[sign-up]', (e as Error).message)));
    return json({ ok: true });
});
