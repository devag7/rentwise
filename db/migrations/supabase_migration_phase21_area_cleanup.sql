-- Phase 21: file every listing under a real locality.
-- Scraped "localities" included misspellings ("Kormangala", "Eletronic City"),
-- building names ("Asta Apartment"), landmarks ("Jeevika Hospital") and street
-- addresses. Each became its own area, splitting comparables and filling the
-- area filter with junk. This migration:
--   1. adds area_aliases (spelling variants -> real area), also read by the sync
--      functions so new listings land in the right area;
--   2. adds area_centroids (mean position of each real area's listings), used
--      to place listings whose locality is a building, landmark or address;
--   3. re-files listings, watches and paid-rent reports from junk areas, decodes
--      HTML entities in names, and deletes junk areas left with nothing in them.
-- Run once in the SQL editor. Safe to re-run.

begin;

-- A locality name: no digits/punctuation, at most 4 words, not a building,
-- landmark or street. Curated areas (ids 1-50, phase 8) always count.
create or replace function public.is_locality_name(n text, id bigint default null)
returns boolean language sql immutable as $$
    select coalesce(id <= 50, false) or (
        n !~ '[0-9,()&#;*'']'
        and array_length(regexp_split_to_array(trim(n), '\s+'), 1) <= 4
        and length(trim(n)) >= 3
        and lower(regexp_replace(n, '[^a-zA-Z0-9]', '', 'g'))
            not in ('bangalore', 'bengaluru', 'bangaloreurban', 'bengaluruurban')
        and n !~* '\m(apartments?|residency|residences|homes?|enclave|hospital|bank|college|nursing|school|bakery|cent(er|re)|tiffen|tiffin|theat(re|er)|road|rd|cross|main|block|temple|villa|heights|towers?|nivas|shelter|serene|interiors|clinic|fitness|station|signal|phase|sector|stage|gate|junction|layout main|building|house|flat|bhk|only|near)\M'
    )
$$;

create table if not exists public.area_aliases (
    alias_key text primary key,       -- lower(name) with non-alphanumerics removed
    area_id bigint not null references public.areas (area_id) on delete cascade
);
alter table public.area_aliases enable row level security;
drop policy if exists "area_aliases readable" on public.area_aliases;
create policy "area_aliases readable" on public.area_aliases for select using (true);

-- Spelling variants seen in scraped data -> the area they mean.
with v(alias, canonical) as (values
    ('Electronics City', 'Electronic City'), ('Eletronic City', 'Electronic City'),
    ('Electronics City Phase 2', 'Electronic City'), ('Eletronic City Phase 2', 'Electronic City'),
    ('Electronic City Phase 2', 'Electronic City'), ('Electronic City Phase 1', 'Electronic City'),
    ('koramngala', 'Koramangala'), ('Kormamgala', 'Koramangala'), ('Kormangala', 'Koramangala'),
    ('Kormangla', 'Koramangala'), ('NGV Koramangala', 'Koramangala'),
    ('Koramangala Jakkasandra', 'Koramangala'), ('Koramangala Sony Signal', 'Koramangala'),
    ('Indra Nagar', 'Indiranagar'), ('indiranagr', 'Indiranagar'), ('Indiranagar Metro Station', 'Indiranagar'),
    ('WHITEFLELD', 'Whitefield'), ('Whitefield Main Road', 'Whitefield'), ('Whitefield Hope Farm Junction', 'Whitefield'),
    ('HSr', 'HSR Layout'), ('HSR Extension', 'HSR Layout'), ('HSR latout sector 7', 'HSR Layout'),
    ('halasur', 'Halasuru'), ('Ulsoor', 'Halasuru'),
    ('laksmipuram', 'Lakshmipuram'), ('Lakshmipuram, cms road', 'Lakshmipuram'),
    ('Munnekolala', 'Munnekollal'), ('Doddanekkundi', 'Doddanekundi'),
    ('Kanaka Nagar, Hebbal', 'Kanaka Nagar'), ('Hebbal Guddadahalli', 'Hebbal'),
    ('Harlur', 'Haralur'), ('Haralur Main Road', 'Haralur'), ('Haralur Road', 'Haralur'),
    ('Madivala', 'Madiwala'), ('Kengeri Satellite', 'Kengeri Satellite Town'),
    ('Krishnarajapuram', 'KR Puram'), ('Sanjaynagar', 'Sanjay Nagar'), ('Sanjayanagara', 'Sanjay Nagar'),
    ('Somasundarpalya', 'Somasundarapalya'), ('Somasundarapalaya', 'Somasundarapalya'),
    ('SOMASUNDRA PALAYA', 'Somasundarapalya'), ('Somasandra Palya', 'Somasundarapalya'),
    ('Sultanpalya', 'Sultan Palya'), ('Kidichikkanahli', 'Kodichikkanahalli'),
    ('Hosapaliya', 'Hosapalaya')
), k as (
    select lower(regexp_replace(v.alias, '[^a-zA-Z0-9]', '', 'g')) alias_key,
           (select min(a.area_id) from public.areas a
            where lower(regexp_replace(a.name, '[^a-zA-Z0-9]', '', 'g'))
                = lower(regexp_replace(v.canonical, '[^a-zA-Z0-9]', '', 'g'))) area_id
    from v
)
insert into public.area_aliases (alias_key, area_id)
select alias_key, area_id from k
where area_id is not null
  and alias_key <> (select lower(regexp_replace(name, '[^a-zA-Z0-9]', '', 'g')) from public.areas where area_id = k.area_id)
on conflict (alias_key) do update set area_id = excluded.area_id;

-- Decode HTML entities left in scraped names ("Haralur&#40;3.5bhk&#41;").
update public.areas set name = replace(replace(replace(replace(replace(name,
    '&#40;', '('), '&#41;', ')'), '&#39;', ''''), '&amp;', '&'), '&quot;', '"')
where name ~ '&(#[0-9]+|amp|quot);'
  and not exists (   -- skip if the decoded name already exists (unique key)
      select 1 from public.areas b
      where b.area_id <> areas.area_id
        and lower(regexp_replace(b.name, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(replace(replace(replace(replace(replace(areas.name,
            '&#40;', '('), '&#41;', ')'), '&#39;', ''''), '&amp;', '&'), '&quot;', '"'), '[^a-zA-Z0-9]', '', 'g')));

-- Mean position of each real area's listings (3+ listings with coordinates).
create or replace view public.area_centroids with (security_invoker = true) as
select p.area_id, avg(p.latitude) as latitude, avg(p.longitude) as longitude, count(*)::int as listings
from public.properties p
join public.areas a on a.area_id = p.area_id
where p.latitude is not null and p.longitude is not null
  and public.is_locality_name(a.name, a.area_id)
  and not exists (select 1 from public.area_aliases al
                  where al.alias_key = lower(regexp_replace(a.name, '[^a-zA-Z0-9]', '', 'g')))
group by p.area_id
having count(*) >= 3;
grant select on public.area_centroids to anon, authenticated;

-- 1) Areas that are a known alias -> their real area.
create temp table area_map on commit drop as
select a.area_id as old_id, al.area_id as new_id
from public.areas a
join public.area_aliases al on al.alias_key = lower(regexp_replace(a.name, '[^a-zA-Z0-9]', '', 'g'))
where al.area_id <> a.area_id;

-- 2) Listings in junk areas -> nearest real area within 3 km (by listing coordinates).
create temp table listing_moves on commit drop as
select p.property_id, (
    select c.area_id from public.area_centroids c
    where (c.latitude - p.latitude) ^ 2 + ((c.longitude - p.longitude) * cos(radians(p.latitude))) ^ 2
          < (3.0 / 111.0) ^ 2
    order by (c.latitude - p.latitude) ^ 2 + ((c.longitude - p.longitude) * cos(radians(p.latitude))) ^ 2
    limit 1) as new_id
from public.properties p
join public.areas a on a.area_id = p.area_id
where not public.is_locality_name(a.name, a.area_id)
  and a.area_id not in (select old_id from area_map)
  and p.latitude is not null;
delete from listing_moves where new_id is null;

update public.properties p set area_id = m.new_id from area_map m where p.area_id = m.old_id;
update public.properties p set area_id = m.new_id from listing_moves m where p.property_id = m.property_id;
update public.area_watches w set area_id = m.new_id from area_map m where w.area_id = m.old_id;
update public.rent_submissions r set area_id = m.new_id from area_map m where r.area_id = m.old_id;

-- Delete merged areas and junk areas nothing refers to any more.
delete from public.areas a
where (a.area_id in (select old_id from area_map) or not public.is_locality_name(a.name, a.area_id))
  and not exists (select 1 from public.properties p where p.area_id = a.area_id)
  and not exists (select 1 from public.area_watches w where w.area_id = a.area_id)
  and not exists (select 1 from public.rent_submissions r where r.area_id = a.area_id)
  and not exists (select 1 from public.area_aliases al where al.area_id = a.area_id);

-- Re-snapshot today's medians on the cleaned areas.
delete from public.area_rent_history
where snapshot_date = (now() at time zone 'Asia/Kolkata')::date;
select public.snapshot_area_rent_history();

commit;

-- Check: areas left, listings still in junk areas, markets with enough comps.
select (select count(*) from public.areas) as areas_left,
       (select count(*) from public.properties p join public.areas a using (area_id)
        where not public.is_locality_name(a.name, a.area_id)) as listings_in_junk_areas,
       (select count(*) from public.market_stats) as markets;
