import { adminClient } from './supabase.ts';

const FROM = 'RentWise <rentwise@devshipit.com>';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const PER_DAY = 5;

export interface Account {
    id: string;
    email?: string;
    created_at?: string;
    email_confirmed_at?: string | null;
    app_metadata?: { sign_in_links?: number[] };
}

export async function listAccounts(query: string): Promise<Account[]> {
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/auth/v1/admin/users?${query}`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`user lookup ${res.status}`);
    return (await res.json() as { users: Account[] }).users;
}

export async function findAccount(email: string): Promise<Account | null> {
    const users = await listAccounts(`per_page=200&filter=${encodeURIComponent(email)}`);
    return users.find((u) => u.email?.toLowerCase() === email) ?? null;
}

/** The address in a request, or null if it isn't one. */
export function readEmail(value: unknown): string | null {
    const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return email.length <= 254 && /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(email) ? email : null;
}

/**
 * At most one mail a minute and five a day per account. Answers the times to keep
 * in app_metadata, which only the service role can write, or null for "not now".
 */
export function nextMail(account: Account | null, now = Date.now()): number[] | null {
    const sent = (account?.app_metadata?.sign_in_links ?? []).filter((t) => now - t < DAY);
    return sent.length >= PER_DAY || sent.some((t) => now - t < MINUTE) ? null : [...sent, now];
}

/**
 * Makes a one-time token and mails it. `type` 'signup' confirms a new account;
 * 'recovery' signs in to one that exists, and changes nothing about its password.
 */
export async function mailLink(
    link: { type: 'recovery'; email: string } | { type: 'signup'; email: string; password: string; data: Record<string, string> },
    mail: { subject: string; line: string; button: string; ignore: string; then?: string },
): Promise<string> {
    const resendKey = Deno.env.get('RESEND_API_KEY');
    if (!resendKey) throw new Error('no RESEND_API_KEY');
    const { data, error } = link.type === 'signup'
        ? await adminClient().auth.admin.generateLink({ type: 'signup', email: link.email, password: link.password, options: { data: link.data } })
        : await adminClient().auth.admin.generateLink({ type: 'recovery', email: link.email });
    if (error) throw new Error(error.message);

    // After #, which browsers do not send to servers.
    const site = (Deno.env.get('SITE_URL') || 'https://rentwise.devshipit.com').replace(/\/+$/, '');
    const url = `${site}/login/link#${[data.properties.hashed_token, link.type, mail.then].filter(Boolean).join('.')}`;
    const about = `It works once, and only for a short time. ${mail.ignore}`;
    const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
            from: FROM, to: [link.email], subject: mail.subject,
            text: `${mail.line}\n\n${url}\n\n${about}`,
            html: `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#111;max-width:560px"><p>${mail.line}</p><p><a href="${url}" style="display:inline-block;background:#ffc917;color:#111;font-weight:600;padding:12px 20px;border-radius:10px;text-decoration:none">${mail.button}</a></p><p>${about}</p></div>`,
        }),
        signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}`);
    return data.user.id;
}

export async function updateAccount(id: string, change: { password?: string; user_metadata?: Record<string, string>; app_metadata?: Record<string, unknown> }): Promise<void> {
    const { error } = await adminClient().auth.admin.updateUserById(id, change);
    if (error) throw new Error(error.message);
}
