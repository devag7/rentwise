-- Phase 22: listing details, an hourly free import, honest expiry, and one view
-- for browsing. Run once in the SQL editor. Safe to re-run. Nothing is deleted.
--
-- Order: merge the code first (it works with and without this migration), then
-- run this file.

begin;

-- 1. What renters ask about first. Unknown stays null.
alter table public.properties
    add column if not exists society text,
    add column if not exists maintenance integer,
    add column if not exists maintenance_included boolean,
    add column if not exists floor smallint,
    add column if not exists total_floors smallint,
    add column if not exists balconies smallint,
    add column if not exists parking_for text,
    add column if not exists tenants text[],
    add column if not exists pets_allowed boolean,
    add column if not exists nonveg_allowed boolean,
    add column if not exists gated boolean,
    add column if not exists negotiable boolean,
    add column if not exists available_from date,
    add column if not exists posted_at timestamptz;

create index if not exists properties_unseen_idx
    on public.properties (last_seen_at) where is_active and source = 'scraped';

-- 2. Expiry. A scraped flat nobody has seen for 7 days is taken down (was 14:
--    half of the flats last seen 13 days ago were already let). But when the
--    imports themselves have stopped, silence says nothing about a flat, so
--    the limit is 21 days until they run again.
create or replace function public.deactivate_stale_listings()
returns integer
language sql
security definer
set search_path = public
as $$
    with feed as (
        select count(*) >= 50 as running
        from public.properties
        where source = 'scraped' and last_seen_at > now() - interval '36 hours'
    ), upd as (
        update public.properties p
        set is_active = false
        from feed
        where p.is_active
          and p.source = 'scraped'
          and p.last_seen_at < now() - case when feed.running then interval '7 days' else interval '21 days' end
        returning 1
    )
    select count(*)::int from upd;
$$;
revoke execute on function public.deactivate_stale_listings() from public, anon, authenticated;

-- 3. Reports. The site hides a listing after three reports, but this view ran
--    with the visitor's rights, who may not read listing_reports, so it always
--    failed and nothing was ever hidden. It now runs with the owner's rights
--    and gives out only the ids of listings with three or more reports.
create or replace view public.listing_report_counts
with (security_invoker = false) as
select property_id, count(*)::int as reports
from public.listing_reports
group by property_id
having count(*) >= 3;
grant select on public.listing_report_counts to anon, authenticated;

-- 4. Everything a search page needs, in one place: live, not reported away,
--    with its area, its market and how it compares. The site reads this instead
--    of 400 raw rows per visit.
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
       -- Default order: several photos, then one, then none; prices 75%+ away
       -- from the market (usually a room or a wrong size) after the rest.
       (case when f.photos >= 3 then 0 when f.photos >= 1 then 1 else 2 end)
         + (case when abs(f.rent - m.median) >= 0.75 * m.median then 3 else 0 end) as rank
from f
join public.areas a on a.area_id = f.area_id
left join public.market_stats m on m.area_id = f.area_id and m.property_type = f.property_type;
grant select on public.live_flats to anon, authenticated;

-- Areas with something to let, for filters and tiles. (The site used to read
-- every live row for this, and the API stops at 1,000 rows.)
create or replace view public.listed_areas
with (security_invoker = true) as
select a.area_id, a.name, count(*)::int as flats, max(p.scraped_at) as updated_at
from public.properties p
join public.areas a on a.area_id = p.area_id
where p.is_active
group by a.area_id, a.name;
grant select on public.listed_areas to anon, authenticated;

commit;

-- 5. Schedules: NoBroker every hour (8 pages each), MagicBricks off. Its actor
--    costs three times as much per listing and gives one photo and a link to the
--    building, not the flat. Its listings leave the site as they expire.
select cron.unschedule(jobname) from cron.job where jobname in ('sync-nobroker', 'sync-magicbricks');
select cron.schedule('sync-nobroker', '20 * * * *', $$ select public.invoke_edge_function('sync-nobroker') $$);

-- Check: live flats by number of photos, and the schedule.
select (select count(*) from public.live_flats) as live,
       (select count(*) from public.live_flats where photos > 1) as with_several_photos,
       (select string_agg(jobname || ' ' || schedule, ', ' order by jobname) from cron.job) as jobs;
