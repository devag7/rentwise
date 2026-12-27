-- Phase 23: a flat an owner posts stays hidden until a site admin approves it.
-- Run once in the SQL editor, before the code that needs it is live. Safe to
-- re-run. Imported flats keep showing as before. Nothing is deleted.
--
-- Afterwards, name the admins (user ids only, never in this repository):
--   insert into public.site_admins (user_id) select id from auth.users where email = '...';

begin;
set local lock_timeout = '5s';

alter table public.properties
    add column if not exists landlord_phone text,
    add column if not exists contact_phone text,
    add column if not exists review text not null default 'approved',
    add column if not exists review_note text,
    add column if not exists reviewed_at timestamptz,
    add column if not exists review_notified_at timestamptz;
alter table public.properties drop constraint if exists properties_review_check;
alter table public.properties add constraint properties_review_check check (review in ('pending', 'approved', 'rejected'));
create index if not exists properties_pending_idx on public.properties (created_at) where review = 'pending';

-- 1. Who may approve. No policy, so only the functions below can read it.
create table if not exists public.site_admins (
    user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.site_admins enable row level security;
revoke all on public.site_admins from anon, authenticated;

create or replace function public.is_site_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.site_admins where user_id = (select auth.uid())) $$;
revoke execute on function public.is_site_admin() from public, anon;
grant execute on function public.is_site_admin() to authenticated;

-- 2. What the public can read: approved flats. Owners also see their own, admins all.
do $$
declare p record;
begin
    for p in select policyname from pg_policies where schemaname = 'public' and tablename = 'properties' and cmd = 'SELECT' loop
        execute format('drop policy %I on public.properties', p.policyname);
    end loop;
end $$;
create policy "approved flats are public" on public.properties
    for select to anon using (review = 'approved');
create policy "approved, own or admin" on public.properties
    for select to authenticated
    using (review = 'approved' or landlord_id = (select auth.uid()) or (select public.is_site_admin()));

-- 3. Nobody approves their own flat. This runs with the caller's rights, so the
--    importers (service role) and review_flat (below) pass through untouched.
create or replace function public.hold_owner_posts()
returns trigger language plpgsql set search_path = ''
as $$
begin
    if current_user not in ('anon', 'authenticated') then return new; end if;

    if tg_op = 'INSERT' then
        if (select count(*) from public.properties where landlord_id = (select auth.uid()) and review = 'pending') >= 5 then
            raise exception 'Five of your flats are waiting for review already' using errcode = 'P0001';
        end if;
        new.review := 'pending';
        new.is_active := false;
        new.source := 'platform';
        new.source_url := null;
        new.external_id := null;
        new.created_at := now();
        new.posted_at := null;
    else
        new.source := old.source;
        new.source_url := old.source_url;
        new.external_id := old.external_id;
        new.created_at := old.created_at;
        new.posted_at := old.posted_at;
        -- Showing or hiding an approved flat is the owner's choice. Any other change is looked at again.
        if old.review = 'approved' and to_jsonb(new) - 'is_active' is not distinct from to_jsonb(old) - 'is_active' then return new; end if;
        new.review := 'pending';
        new.is_active := false;
    end if;
    -- Photos come from the owner's own uploads: a link elsewhere could change after it is approved.
    if exists (select 1 from unnest(string_to_array(new.image_url, ',')) u
               where u !~ ('^https://[a-z0-9]+\.supabase\.co/storage/v1/object/public/listing-images/' || (select auth.uid())::text || '/[A-Za-z0-9._-]+$')) then
        raise exception 'Photos have to be uploaded here' using errcode = 'P0001';
    end if;
    new.image_data := null;
    new.review_note := null;
    new.reviewed_at := null;
    new.review_notified_at := null;
    -- A phone number here could be read by anyone. It goes in owner_contacts.
    new.landlord_phone := null;
    new.contact_phone := null;
    return new;
end $$;
drop trigger if exists hold_owner_posts on public.properties;
create trigger hold_owner_posts before insert or update on public.properties
    for each row execute function public.hold_owner_posts();

-- 4. Owners' phone numbers, for signed-in people looking at a flat that is live.
create table if not exists public.owner_contacts (
    property_id integer primary key references public.properties (property_id) on delete cascade,
    phone text not null check (char_length(phone) between 10 and 20)
);
alter table public.owner_contacts enable row level security;
revoke all on public.owner_contacts from anon, authenticated;
grant select, insert on public.owner_contacts to authenticated;
drop policy if exists "owners add their own number" on public.owner_contacts;
create policy "owners add their own number" on public.owner_contacts
    for insert to authenticated
    with check (exists (select 1 from public.properties p where p.property_id = owner_contacts.property_id and p.landlord_id = (select auth.uid())));
drop policy if exists "signed-in people see numbers of live flats" on public.owner_contacts;
create policy "signed-in people see numbers of live flats" on public.owner_contacts
    for select to authenticated
    using (exists (select 1 from public.properties p where p.property_id = owner_contacts.property_id
                   and ((p.review = 'approved' and p.is_active) or p.landlord_id = (select auth.uid()) or (select public.is_site_admin()))));

-- 5. Approve or turn down. A flat counts as new from the day it is approved.
create or replace function public.review_flat(flat integer, approve boolean, note text default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
    if not public.is_site_admin() then raise exception 'Only a site admin can review flats' using errcode = '42501'; end if;
    update public.properties
    set review = case when approve then 'approved' else 'rejected' end,
        is_active = approve,
        review_note = case when approve then null else nullif(left(trim(note), 300), '') end,
        reviewed_at = now(),
        created_at = case when approve and review <> 'approved' then now() else created_at end
    where property_id = flat and source is distinct from 'scraped';
    if not found then raise exception 'No such flat to review' using errcode = 'P0002'; end if;
end $$;
revoke execute on function public.review_flat(integer, boolean, text) from public, anon;
grant execute on function public.review_flat(integer, boolean, text) to authenticated;

-- 6. Tell the admins: a mail for each new flat, and one a day while any still wait.
--    A mail that cannot be sent never stops a flat from being posted.
create or replace function public.notify_review()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    perform public.invoke_edge_function('review-notice');
    return null;
exception when others then
    raise warning 'review-notice: %', sqlerrm;
    return null;
end $$;
revoke execute on function public.notify_review() from public, anon, authenticated;
drop trigger if exists notify_review on public.properties;
create trigger notify_review after insert on public.properties
    for each row when (new.review = 'pending') execute function public.notify_review();

commit;

select cron.schedule('review-notice', '0 4 * * *', $$ select public.invoke_edge_function('review-notice', '{"reminder": true}')
    where exists (select 1 from public.properties where review = 'pending') $$);

-- Check: every flat that showed before still shows, and nothing waits.
select count(*) filter (where is_active) as live, count(*) filter (where review = 'pending') as waiting from public.properties;
