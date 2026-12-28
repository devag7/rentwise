-- Phase 24: two more fixes from the Supabase advisors (28 Dec 2026). Safe to re-run.

-- 1. is_locality_name used whatever search_path the caller had. It only calls
--    built-in functions, which are always found, so an empty path is safe.
alter function public.is_locality_name(text, bigint) set search_path = '';

-- 2. Covering index for the area_aliases -> areas foreign key (joins, and
--    cascading deletes when an area is removed).
create index if not exists area_aliases_area_idx on public.area_aliases (area_id);

-- Left as they are, on purpose:
-- - paid_rent_stats, listing_report_counts: SECURITY DEFINER views that publish
--   only aggregates of tables clients cannot read (see phase 20).
-- - unsubscribe_watch, review_flat, is_site_admin: callable RPCs by design.
-- - analytics_events / rent_submissions insert policies: anyone may add a row.
-- - pg_net in public: the extension cannot be moved without dropping it.
-- - Leaked password protection: the sign-up function answers before it creates
--   the account, so a rejected password would fail without telling the user.
--   Turn it on only after sign-up reports that error.
