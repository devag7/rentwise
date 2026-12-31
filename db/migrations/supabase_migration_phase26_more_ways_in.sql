-- Phase 26: more ways for flats to reach RentWise, and usual rents that outlast
-- a quiet week. Run once in the SQL editor, before the code that needs it is
-- live: the code works with and without it. Safe to re-run. Nothing is deleted.
--
-- After the code is live (it brings the collect-listings function), switch the
-- collectors on with the last block of this file.

begin;
set local lock_timeout = '5s';

-- ─── 1. Who lists a flat, and how many alike there are ───────────────────────
alter table public.properties
    add column if not exists listed_by text,
    add column if not exists units smallint;
alter table public.properties drop constraint if exists properties_listed_by_check;
alter table public.properties add constraint properties_listed_by_check check (listed_by in ('owner', 'tenant', 'manager'));

-- ─── 2. A manager's sheet: up to 100 flats waiting, and one mail for the lot ─
create or replace function public.hold_owner_posts()
returns trigger language plpgsql set search_path = ''
as $$
declare most integer;
begin
    if current_user not in ('anon', 'authenticated') then return new; end if;

    if tg_op = 'INSERT' then
        most := case when new.listed_by = 'manager' then 100 else 5 end;
        if (select count(*) from public.properties where landlord_id = (select auth.uid()) and review = 'pending') >= most then
            raise exception '% of your flats are waiting for review already', most using errcode = 'P0001';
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

drop trigger if exists notify_review on public.properties;
create or replace function public.notify_review()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
    if exists (select 1 from added where review = 'pending') then
        perform public.invoke_edge_function('review-notice');
    end if;
    return null;
exception when others then
    raise warning 'review-notice: %', sqlerrm;
    return null;
end $$;
revoke execute on function public.notify_review() from public, anon, authenticated;
create trigger notify_review after insert on public.properties
    referencing new table as added for each statement execute function public.notify_review();

-- ─── 3. Usual rents from 90 days of listings ─────────────────────────────────
-- They came from the flats to let right now, so when imports pause for two weeks
-- every figure on the site would go. They now come from every flat listed in the
-- last 90 days, worked out every six hours and kept, which also spares each
-- search from working them out again.
create table if not exists public.usual_rents (
    area_id bigint not null references public.areas (area_id) on delete cascade,
    property_type text not null,
    median integer not null,
    p25 integer not null,
    p75 integer not null,
    count integer not null,
    /** The day the newest of them was last seen. */
    as_of date not null,
    primary key (area_id, property_type)
);
create table if not exists public.city_rents (
    property_type text primary key,
    median integer not null,
    p25 integer not null,
    p75 integer not null,
    count integer not null,
    as_of date not null,
    worked_out_at timestamptz not null default now()
);
alter table public.usual_rents enable row level security;
alter table public.city_rents enable row level security;
drop policy if exists "usual rents are public" on public.usual_rents;
create policy "usual rents are public" on public.usual_rents for select to anon, authenticated using (true);
drop policy if exists "city rents are public" on public.city_rents;
create policy "city rents are public" on public.city_rents for select to anon, authenticated using (true);
revoke all on public.usual_rents, public.city_rents from anon, authenticated;
grant select on public.usual_rents, public.city_rents to anon, authenticated;

create or replace function public.refresh_usual_rents()
returns integer language plpgsql security definer set search_path = ''
as $$
declare markets integer;
begin
    create temp table fresh on commit drop as
        select p.area_id, p.property_type, p.rent,
               case when p.is_active then now() else coalesce(p.last_seen_at, p.scraped_at, p.created_at) end as seen
        from public.properties p
        where p.review = 'approved' and p.rent > 0 and p.area_id is not null and p.property_type is not null
          and (p.is_active or coalesce(p.last_seen_at, p.scraped_at, p.created_at) > now() - interval '90 days');

    -- Readers see the old figures until the new ones are in.
    delete from public.usual_rents;
    insert into public.usual_rents (area_id, property_type, median, p25, p75, count, as_of)
        select area_id, property_type,
               round(percentile_cont(0.5) within group (order by rent))::int,
               round(percentile_cont(0.25) within group (order by rent))::int,
               round(percentile_cont(0.75) within group (order by rent))::int,
               count(*)::int, (max(seen) at time zone 'Asia/Kolkata')::date
        from pg_temp.fresh group by 1, 2 having count(*) >= 3;
    get diagnostics markets = row_count;

    delete from public.city_rents;
    insert into public.city_rents (property_type, median, p25, p75, count, as_of)
        select property_type,
               round(percentile_cont(0.5) within group (order by rent))::int,
               round(percentile_cont(0.25) within group (order by rent))::int,
               round(percentile_cont(0.75) within group (order by rent))::int,
               count(*)::int, (max(seen) at time zone 'Asia/Kolkata')::date
        from pg_temp.fresh group by 1 having count(*) >= 3;
    drop table pg_temp.fresh;
    return markets;
end $$;
revoke execute on function public.refresh_usual_rents() from public, anon, authenticated;
select public.refresh_usual_rents();

-- Same name and columns as before, so everything that reads it keeps working.
-- (A view can't change its columns' types, so they are taken from the old one.)
do $$
declare area_type text; size_type text;
begin
    select max(format_type(atttypid, atttypmod)) filter (where attname = 'area_id'),
           max(format_type(atttypid, atttypmod)) filter (where attname = 'property_type')
    into area_type, size_type from pg_attribute where attrelid = 'public.market_stats'::regclass and attnum > 0;
    execute format('create or replace view public.market_stats with (security_invoker = true) as
        select area_id::%s as area_id, property_type::%s as property_type, median, p25, p75, count, as_of from public.usual_rents', area_type, size_type);
end $$;
grant select on public.market_stats to anon, authenticated;

-- The history stays a record of what was seen: no new point for a market nothing was seen in.
create or replace function public.snapshot_area_rent_history()
returns integer language sql security definer set search_path = public
as $$
    with ins as (
        insert into public.area_rent_history (snapshot_date, area_id, property_type, median, p25, p75, count)
        select (now() at time zone 'Asia/Kolkata')::date, area_id, property_type, median, p25, p75, count
        from public.usual_rents where as_of >= (now() at time zone 'Asia/Kolkata')::date - 2
        on conflict (snapshot_date, area_id, property_type) do update
            set median = excluded.median, p25 = excluded.p25, p75 = excluded.p75, count = excluded.count
        returning 1
    )
    select count(*)::int from ins;
$$;
revoke execute on function public.snapshot_area_rent_history() from public, anon, authenticated;

-- The search view learns who listed a flat and how many are alike.
create or replace view public.live_flats
with (security_invoker = true) as
with f as (
    select p.*,
           case
               when coalesce(p.image_url, '') = '' or p.image_url ilike '%/static/img/%' then 0
               else length(p.image_url) - length(replace(p.image_url, ',', '')) + 1
           end as photos
    from public.properties p
    where p.is_active and p.rent > 0
      and not exists (select 1 from public.listing_report_counts r where r.property_id = p.property_id)
)
select f.property_id, f.area_id, a.name as area_name, f.address, f.society, f.property_type, f.rent, f.size,
       f.bathrooms, f.balconies, f.deposit, f.maintenance, f.maintenance_included, f.parking, f.parking_for,
       f.furnishing_status, f.floor, f.total_floors, f.tenants, f.pets_allowed, f.nonveg_allowed, f.gated,
       f.negotiable, f.available_from, f.amenities, f.latitude, f.longitude, f.source, f.source_url,
       f.image_url, f.photos, f.created_at, f.last_seen_at,
       coalesce(f.posted_at, f.created_at) as listed_at,
       m.median, m.p25, m.p75, m.count as comps,
       round((f.rent - m.median) * 100.0 / nullif(m.median, 0))::int as vs_median,
       (case when f.photos >= 3 then 0 when f.photos >= 1 then 1 else 2 end)
         + (case when abs(f.rent - m.median) >= 0.75 * m.median then 3 else 0 end) as rank,
       f.listed_by, f.units
from f
join public.areas a on a.area_id = f.area_id
left join public.market_stats m on m.area_id = f.area_id and m.property_type = f.property_type;
grant select on public.live_flats to anon, authenticated;

-- ─── 4. Sites whose lists are read (supabase/functions/collect-listings) ─────
create table if not exists public.listing_sources (
    key text primary key,
    name text not null,
    enabled boolean not null default false,
    last_run timestamptz,
    last_ok timestamptz,
    last_found integer,
    note text
);
alter table public.listing_sources enable row level security;
revoke all on public.listing_sources from anon, authenticated;
insert into public.listing_sources (key, name) values
    ('kots', 'KOTS'), ('homeraaga', 'HomeRaaga'), ('addressadvisors', 'Address Advisors'), ('housingbangalore', 'HousingBangalore')
on conflict (key) do nothing;

-- A site that objects: select public.drop_source('kots');  Its flats go at once and it is not read again.
create or replace function public.drop_source(source_key text)
returns integer language plpgsql security definer set search_path = ''
as $$
declare gone integer;
begin
    update public.listing_sources set enabled = false, note = 'Taken off on ' || current_date where key = source_key;
    if not found then raise exception 'No such source: %', source_key; end if;
    update public.properties set is_active = false where is_active and source = 'scraped' and external_id like source_key || '-%';
    get diagnostics gone = row_count;
    return gone;
end $$;
revoke execute on function public.drop_source(text) from public, anon, authenticated;

-- Areas these sites list that the table has no name for yet.
insert into public.areas (name)
select n from (values ('Old Madras Road'), ('Rajajinagar'), ('Nandi Hills'), ('Hosa Road'), ('Balagere'), ('Kothanur'),
    ('Kasturi Nagar'), ('Bagalur'), ('Rajanukunte'), ('Budigere'), ('Cunningham Road')) v (n)
where not exists (select 1 from public.areas a where lower(regexp_replace(a.name, '[^a-zA-Z0-9]', '', 'g')) = lower(replace(n, ' ', '')));

commit;

select cron.schedule('usual-rents', '20 1,7,13,19 * * *', $$ select public.refresh_usual_rents() $$);

-- Check: markets with a usual rent, flats still live, sources listed.
select (select count(*) from public.market_stats) as markets, (select count(*) from public.live_flats) as live, (select count(*) from public.listing_sources) as sources;

-- ─── AFTER THE CODE IS LIVE: switch the collectors on ────────────────────────
-- update public.listing_sources set enabled = true;
-- select cron.schedule('collect-kots', '10 21 * * *', $$ select public.invoke_edge_function('collect-listings', '{"source": "kots"}') $$);
-- select cron.schedule('collect-homeraaga', '20 21 * * *', $$ select public.invoke_edge_function('collect-listings', '{"source": "homeraaga"}') $$);
-- select cron.schedule('collect-addressadvisors', '30 21 * * *', $$ select public.invoke_edge_function('collect-listings', '{"source": "addressadvisors"}') $$);
-- select cron.schedule('collect-housingbangalore', '40 21 * * *', $$ select public.invoke_edge_function('collect-listings', '{"source": "housingbangalore"}') $$);
