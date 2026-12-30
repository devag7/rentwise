-- Phase 25: rents that renters tell us, kept as a set of their own.
-- Run once in the SQL editor just before the code that needs it goes live (the
-- form on /insights can't save between the two). Safe to re-run. Nothing is
-- deleted, and no listing is read or changed.
--
-- Until now anyone with the public key could insert any number of rows into
-- rent_submissions. From here on a rent goes in through add_rent() alone:
--   * the rent has to be possible for its size (a missing or extra zero is not);
--   * one rent for each phone or computer, and sending again replaces it;
--   * at most 3 for the same area and size, and 20 in all, from one connection a day.
-- It takes an area, a size and a rent. Nothing asks for a name or an address.

begin;
set local lock_timeout = '5s';

-- 1. Renters' rents outlive listings: tidying up areas can no longer take them along.
alter table public.rent_submissions drop constraint if exists rent_submissions_area_id_fkey;
alter table public.rent_submissions add constraint rent_submissions_area_id_fkey
    foreign key (area_id) references public.areas (area_id) on delete restrict;

-- 2. What each connection sent today. Holds a salted hash, not the address, isn't
--    tied to a rent, and is emptied of anything older than a day at each use.
create table if not exists public.rent_entry_limits (
    who text not null,
    area_id bigint not null,
    property_type text not null,
    at timestamptz not null default now()
);
create index if not exists rent_entry_limits_who_idx on public.rent_entry_limits (who);
create index if not exists rent_entry_limits_at_idx on public.rent_entry_limits (at);
create table if not exists public.rent_entry_salt (
    one boolean primary key default true check (one),
    salt uuid not null default gen_random_uuid()
);
insert into public.rent_entry_salt (one) values (true) on conflict do nothing;
alter table public.rent_entry_limits enable row level security;
alter table public.rent_entry_salt enable row level security;
revoke all on public.rent_entry_limits, public.rent_entry_salt from anon, authenticated;

-- 3. The only way in. Answers { ok, count, median } or { ok: false, why }.
create or replace function public.add_rent(p_area bigint, p_size text, p_rent integer, p_device uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
    headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}');
    address text := coalesce(headers ->> 'cf-connecting-ip', trim(split_part(headers ->> 'x-forwarded-for', ',', 1)));
    who_hash text;
    known boolean;
    today int;
    here int;
    n int;
    mid int;
begin
    -- Keep in step with RENT_LIMITS in src/utils/renterRents.ts.
    if p_device is null or p_rent is null or not exists (
        select 1 from (values
            ('1RK', 3000, 60000), ('1BHK', 4000, 150000), ('2BHK', 6000, 300000),
            ('3BHK', 8000, 600000), ('4BHK', 12000, 1000000)
        ) v (size, low, high)
        where v.size = p_size and p_rent between v.low and v.high
    ) then
        return jsonb_build_object('ok', false, 'why', 'rent');
    end if;
    if not exists (select 1 from public.areas a where a.area_id = p_area) then
        return jsonb_build_object('ok', false, 'why', 'area');
    end if;

    -- A home or phone gets a whole /64 of IPv6 addresses, so those count as one.
    begin
        address := case when family(address::inet) = 6
            then host(network(set_masklen(address::inet, 64))) else host(address::inet) end;
    exception when others then
        address := null;
    end;
    who_hash := case when address is null then 'unknown' else
        encode(sha256(convert_to((select s.salt::text from public.rent_entry_salt s) || address, 'UTF8')), 'hex') end;

    -- One at a time for each connection, so quick repeats can't slip past the count.
    perform pg_advisory_xact_lock(hashtextextended(who_hash, 25));
    delete from public.rent_entry_limits l where l.at < now() - interval '1 day';
    known := exists (select 1 from public.rent_submissions r
        where r.submitter_session = p_device::text and r.area_id = p_area and r.property_type = p_size);
    select count(*), count(*) filter (where l.area_id = p_area and l.property_type = p_size) into today, here
    from public.rent_entry_limits l where l.who = who_hash;
    -- Without an address nobody can be told apart, so that is one larger limit for all.
    if (address is null and today >= 500) or (address is not null and (today >= 20 or (here >= 3 and not known)))
    then
        return jsonb_build_object('ok', false, 'why', 'busy');
    end if;
    insert into public.rent_entry_limits (who, area_id, property_type) values (who_hash, p_area, p_size);

    delete from public.rent_submissions r where r.submitter_session = p_device::text;
    insert into public.rent_submissions (area_id, property_type, rent, submitter_session)
    values (p_area, p_size, p_rent, p_device::text);

    select count(*), round(percentile_cont(0.5) within group (order by r.rent)) into n, mid
    from public.rent_submissions r where r.area_id = p_area and r.property_type = p_size;
    return jsonb_build_object('ok', true, 'count', n, 'median', case when n >= 5 then mid end);
end $$;
revoke execute on function public.add_rent(bigint, text, integer, uuid) from public;
grant execute on function public.add_rent(bigint, text, integer, uuid) to anon, authenticated;

drop policy if exists "rent submissions insert for all" on public.rent_submissions;
revoke insert, update, delete, truncate on public.rent_submissions from anon, authenticated;

-- 4. What the public sees: a usual rent from 5 renters up (it was 3), and below
--    that only how many have answered. Both views run as their owner on purpose,
--    like phase 15: the table itself can't be read.
create or replace view public.paid_rent_stats as
select
    area_id,
    property_type,
    round(percentile_cont(0.5) within group (order by rent))::int as median,
    round(avg(deposit::numeric / nullif(rent, 0)), 1) as deposit_months,
    count(*)::int as count
from public.rent_submissions
group by area_id, property_type
having count(*) >= 5;

create or replace view public.paid_rent_counts as
select area_id, property_type, count(*)::int as count
from public.rent_submissions
group by area_id, property_type;
revoke all on public.paid_rent_stats, public.paid_rent_counts from anon, authenticated;
grant select on public.paid_rent_stats, public.paid_rent_counts to anon, authenticated;

commit;
notify pgrst, 'reload schema';
