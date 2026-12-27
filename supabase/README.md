# Supabase Edge Functions

The data pipeline (scrapers + alert emails) runs here, scheduled by pg_cron
(`db/migrations/supabase_migration_phase16_schedules.sql`). `scripts/` keeps the
old Docker cron as a fallback.

| Function | Called by | Auth | What it does |
|---|---|---|---|
| `sync-nobroker` | pg_cron hourly at :20 (phase 22) | service role | Reads 8 of NoBroker's public area pages per run (free, ~200 listings with all photos and details) → `properties`, and takes down flats NoBroker marks as let. Falls back to Apify `thirdwatch~nobroker-scraper` at 06:00 / 18:00 IST if NoBroker refuses |
| `sync-magicbricks` | nothing since phase 22 | service role | Apify `thirdwatch~magicbricks-scraper` → `properties`. One photo and a building link per listing at three times the price, so it is off |
| `send-alerts` | pg_cron 09:00 IST | service role | One Resend email per watcher address with new matching listings |
| `check-rent` | browser (`supabase.functions.invoke`) | none (`verify_jwt = false`) | "Is this rent fair?" verdict from `market_stats` |

## Deploy

```bash
supabase login
supabase link --project-ref <ref>
supabase secrets set APIFY_API_TOKEN=... RESEND_API_KEY=... \
  SITE_URL=https://rentwise.devshipit.com
# optional: a second Apify account's key, used when the first is refused
# (bad key, or its monthly free credit is used up). Both reset monthly.
supabase secrets set APIFY_API_TOKEN_BACKUP=...
# optional: LLM fallback for parsing free text in check-rent
supabase secrets set ANTHROPIC_API_KEY=...
supabase functions deploy sync-nobroker sync-magicbricks send-alerts check-rent
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically.

Then in the Supabase SQL editor:

1. Run `db/migrations/supabase_migration_phase15_market_engine.sql`.
2. Database → Extensions: enable `pg_cron` and `pg_net`.
3. Fill in the project URL + service role key placeholders in
   `db/migrations/supabase_migration_phase16_schedules.sql` and run it.
4. Run `db/migrations/supabase_migration_phase19_magicbricks_apify.sql`
   (MagicBricks once a day via Apify).
5. Run `db/migrations/supabase_migration_phase22_direct_listings.sql` (detail
   columns, hourly NoBroker import, expiry, the `live_flats` view).

## Email

Resend only sends (domain `devshipit.com`, sending records on `send.devshipit.com`;
receiving is off in Resend). RentWise uses one address for everything:
`rentwise@devshipit.com` sends the alerts (with Reply-To set to itself) and is
the contact address on the site. Inbound mail to it is handled by Cloudflare
Email Routing (root MX `route*.mx.cloudflare.net`) and forwarded to the owner's
Gmail.

## Manual runs

In the SQL editor (uses the stored cron secret):

```sql
select public.invoke_edge_function('sync-nobroker', '{"from": 0, "pages": 25}');
-- the answer, a minute later:
select status_code, content from net._http_response order by created desc limit 1;
```

`from` is a page index (62 areas, first pages first), `pages` up to 25, `checks`
up to 40 unseen listings to re-open, `"apify": true` uses the actor instead.

```bash
curl -X POST https://<ref>.supabase.co/functions/v1/sync-magicbricks \
  -H "Authorization: Bearer $SERVICE_ROLE_KEY" -H "Content-Type: application/json" \
  -d '{"slot": 0}'         # slot 0-3 (4 localities each); omit body for today's slot
```

The three pipeline functions reject any JWT whose role isn't `service_role`
(the public anon key is also a valid JWT, so `verify_jwt` alone isn't enough).

Type-check locally: `deno check supabase/functions/*/index.ts`.
