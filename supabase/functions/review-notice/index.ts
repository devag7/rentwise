/// <reference types="jsr:@supabase/functions-js/edge-runtime.d.ts" />
/**
 * review-notice: mails the site admins that flats wait for review (phase 23).
 * Called by the database when an owner posts, for flats nobody was told about
 * yet, and once a day by pg_cron with {"reminder": true}, for all that wait.
 *
 * Who the admins are is read from public.site_admins; their addresses from Auth.
 * Secrets: RESEND_API_KEY, SITE_URL (default https://rentwise.devshipit.com).
 */
import { adminClient, requireServiceRole } from '../_shared/supabase.ts';
import { json } from '../_shared/cors.ts';

const FROM = 'RentWise <rentwise@devshipit.com>';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

interface Flat { property_id: number; property_type: string | null; society: string | null; rent: number; image_url: string | null; areas: { name: string } | null }

Deno.serve(async (req) => {
    const denied = requireServiceRole(req);
    if (denied) return denied;
    const resendKey = Deno.env.get('RESEND_API_KEY');
    if (!resendKey) return json({ skipped: 'no RESEND_API_KEY' });
    const site = (Deno.env.get('SITE_URL') || 'https://rentwise.devshipit.com').replace(/\/+$/, '');
    const { reminder } = await req.json().catch(() => ({})) as { reminder?: boolean };
    const sb = adminClient();

    // Marked before sending, so two posts at once make one mail each and not two.
    const now = new Date().toISOString();
    let q = sb.from('properties').update({ review_notified_at: now }).eq('review', 'pending');
    if (!reminder) q = q.is('review_notified_at', null);
    const { data, error } = await q.select('property_id, property_type, society, rent, image_url, areas ( name )');
    if (error) return json({ error: error.message }, 500);
    const flats = (data ?? []) as unknown as Flat[];
    if (!flats.length) return json({ waiting: 0 });

    const undo = () => sb.from('properties').update({ review_notified_at: null }).in('property_id', flats.map((f) => f.property_id)).eq('review_notified_at', now);
    const { data: admins } = await sb.from('site_admins').select('user_id');
    const to = (await Promise.all((admins ?? []).map(async ({ user_id }) => (await sb.auth.admin.getUserById(user_id)).data.user?.email)))
        .filter((e): e is string => !!e);
    if (!to.length) { await undo(); return json({ error: 'no admin with an address' }, 500); }

    const line = (f: Flat) => {
        const photos = f.image_url ? f.image_url.split(',').length : 0;
        return `${f.property_type ?? 'Flat'} in ${f.society ? `${f.society}, ` : ''}${f.areas?.name ?? 'Bangalore'}, ₹${f.rent.toLocaleString('en-IN')} a month, ${photos} photo${photos === 1 ? '' : 's'}`;
    };
    const one = flats.length === 1;
    const subject = `${reminder ? 'Still waiting' : 'New'}: ${one ? line(flats[0]) : `${flats.length} flats to review`}`.slice(0, 150);
    const link = `${site}/review`;
    try {
        const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                from: FROM, to, subject,
                text: `${one ? 'A flat waits' : `${flats.length} flats wait`} for your review. Renters can't see ${one ? 'it' : 'them'} until you approve.\n\n${flats.map(line).join('\n')}\n\n${link}`,
                html: `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#111;max-width:560px"><p>${one ? 'A flat waits' : `${flats.length} flats wait`} for your review. Renters can&#39;t see ${one ? 'it' : 'them'} until you approve.</p>${flats.map((f) => `<p>${esc(line(f))}</p>`).join('')}<p><a href="${link}" style="display:inline-block;background:#ffc917;color:#111;font-weight:600;padding:12px 20px;border-radius:10px;text-decoration:none">Review ${one ? 'it' : 'them'}</a></p></div>`,
            }),
            signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
    } catch (e) {
        await undo();
        console.error('[review-notice]', (e as Error).message);
        return json({ error: (e as Error).message }, 502);
    }
    return json({ waiting: flats.length, mailed: to.length });
});
