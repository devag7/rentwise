-- Phase 29: PropHunt, a sixth site that collect-listings can read.
-- Adds one switched-off row. Changes no flat, and is safe to run again.
insert into public.listing_sources (key, name) values ('prophunt', 'PropHunt') on conflict (key) do nothing;

select key, enabled, last_ok, last_found, note from public.listing_sources order by key;

-- ─── AFTER THE CODE IS LIVE ──────────────────────────────────────────────────
-- 1. A trial read that saves nothing. Look at a few flats in the answer first:
-- select public.invoke_edge_function('collect-listings', '{"source": "prophunt", "dry": 1}');
-- select status_code, left(content, 3000) from net._http_response order by id desc limit 1;
-- 2. Then switch it on, read it once, and every day at 03:30 IST:
-- update public.listing_sources set enabled = true where key = 'prophunt';
-- select public.invoke_edge_function('collect-listings', '{"source": "prophunt"}');
-- select cron.schedule('collect-prophunt', '0 22 * * *', $$ select public.invoke_edge_function('collect-listings', '{"source": "prophunt"}') $$);
-- To take it off again with its flats: select public.drop_source('prophunt');
