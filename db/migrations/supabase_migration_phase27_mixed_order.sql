-- Phase 27: an order that stays fair when few flats have photos, and Helium as a
-- source. Run once in the SQL editor, before the code that needs it is live: the
-- code works with and without it. Safe to re-run. Nothing is deleted.
--
-- After the code is live (it brings Helium's reader), switch it on with the last
-- block of this file.

begin;
set local lock_timeout = '5s';

-- Same columns as before, so everything that reads it keeps working, plus two:
--   turn  first one flat of each building, then the second of each, and so on.
--         A flat posted here goes before any of them.
--   mix   a fixed shuffle, so the list isn't one site's upload after another's.
-- A flat seen in the last three days that has a usual rent to compare with now
-- ranks with the ones that have photos.
create or replace view public.live_flats
with (security_invoker = true) as
with f as (
    select p.*,
           case
               when coalesce(p.image_url, '') = '' or p.image_url ilike '%/static/img/%' then 0
               else length(p.image_url) - length(replace(p.image_url, ',', '')) + 1
           end as photos,
           hashint8(p.property_id::bigint) as mix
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
       (case when f.photos >= 3 or f.source is distinct from 'scraped' then 0
             when f.last_seen_at > now() - interval '3 days' then (case when m.median is null then 1 else 0 end)
             when f.photos >= 1 then 1 else 2 end)
         + (case when abs(f.rent - m.median) >= 0.75 * m.median then 3 else 0 end) as rank,
       f.listed_by, f.units,
       (case when f.source is distinct from 'scraped' then 0
             else row_number() over (partition by coalesce(nullif(f.source_url, ''), f.property_id::text) order by f.mix) end)::int as turn,
       f.mix
from f
join public.areas a on a.area_id = f.area_id
left join public.market_stats m on m.area_id = f.area_id and m.property_type = f.property_type;
grant select on public.live_flats to anon, authenticated;

insert into public.listing_sources (key, name) values ('helium', 'Helium') on conflict (key) do nothing;

-- Areas Helium lists that the table has no name for yet.
insert into public.areas (name)
select n from (values ('Seegehalli')) v (n)
where not exists (select 1 from public.areas a where lower(regexp_replace(a.name, '[^a-zA-Z0-9]', '', 'g')) = lower(replace(n, ' ', '')));

commit;

-- Check: as many flats as before, and the first page's order.
select count(*) as live, count(*) filter (where rank = 0) as first_rank, max(turn) as most_in_one_building from public.live_flats;

-- ─── AFTER THE CODE IS LIVE: switch Helium on ────────────────────────────────
-- update public.listing_sources set enabled = true where key = 'helium';
-- select public.invoke_edge_function('collect-listings', '{"source": "helium"}');
-- select cron.schedule('collect-helium', '50 21 * * *', $$ select public.invoke_edge_function('collect-listings', '{"source": "helium"}') $$);
