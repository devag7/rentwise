# RentWise

Rental listings platform for Bangalore. Next.js 16 App Router on Vercel + Supabase (auth, Postgres, RLS, realtime, Storage, Edge Functions, pg_cron) + Mapbox. An hourly Edge Function reads NoBroker's public area pages (the ones robots.txt allows) into the `properties` table; the Apify actors are only a fallback. Production: https://rentwise.devshipit.com

## Commands

```bash
pnpm run dev          # local dev server
pnpm run build        # production build (standalone output)
pnpm run lint         # eslint (flat config)
pnpm run typecheck    # tsc --noEmit
pnpm run test:unit    # unit tests for the listing import (tests/unit)
pnpm run test:e2e     # playwright smoke suite (defaults to production URL)
pnpm run scrape       # one-off Apify NoBroker sync
```

E2E against local build: `PLAYWRIGHT_BASE_URL=http://localhost:3000 pnpm run test:e2e`.

## Architecture

- `src/app/` — App Router pages. API routes: `api/health`, `api/check-rent` (fallback for the `check-rent` Edge Function). Public pages read through the cookie-less `createPublicClient()` (`src/utils/supabase/public.ts`) so they can be ISR-cached; auth-bound code uses the `@supabase/ssr` client/server variants.
- UI follows `docs/DESIGN.md` (Apple-inspired): semantic colour tokens + type scale + motion curves in `src/app/globals.css` (light/dark via `prefers-color-scheme`, no hex colours in components), primitives in `src/components/ui/` (`Container`, `Reveal`, `VerdictPill`, `MarketBar`). System font stack, no web fonts.
- `src/proxy.ts` — refreshes Supabase session cookies, but only when an `sb-*-auth-token` cookie exists (anonymous traffic skips the Auth round trip).
- Market stats live in Postgres views (`market_stats`, `paid_rent_stats`, `listing_report_counts`); `src/utils/market.ts#getMarketStats` reads them and falls back to computing in JS if the view is missing. Only `is_active` listings count; `src/utils/listings.ts#queryActive` retries without that filter on pre-phase-15 databases.
- `supabase/functions/` — Deno Edge Functions (sync-nobroker, sync-magicbricks, send-alerts, check-rent), scheduled by pg_cron (`db/migrations/..._phase16_schedules.sql`). Excluded from the Next tsconfig/eslint. Deploy: `supabase/README.md`.
- Listing import: `_shared/nobroker.ts` (pure parsing, unit tested) turns a page into rows, `_shared/listings.ts` files and upserts them (unchanged rows are only marked seen). Each photo size on NoBroker has its own file name, so take names from the page's `imagesMap`; never derive `_large` from `_original`. Merging a change under `supabase/functions` deploys it (Supabase's GitHub integration), so it must also work before its migration is run.
- Roles: `tenant` and `landlord`, stored in `user_metadata.role`; separate login/register pages per role. Access control is enforced by Supabase RLS policies (see `db/migrations/`), not app code.
- `scripts/` — legacy scraper scripts (`pnpm run scrape` still works locally; production syncs run in Edge Functions). Zero-fake-data policy everywhere: never invent field values (no default BHK/size), never store scraped owner names/phones, never show a verdict/number without ≥3 real comps.
- `src/utils/analytics.ts` — first-party event tracking into `analytics_events` table (RLS: insert-only for clients). Fire-and-forget; must never throw.
- Visit counts: `AnalyticsTracker` logs a `page_view` per route change; the first one of a visit carries `properties.landing = '1'` and, when the visitor came from another site, `properties.referrer` (hostname only). Vercel Analytics was removed when production moved to Cloudflare (it 404s there). Weekly visits and sources, in the Supabase SQL editor:
  ```sql
  select date_trunc('week', created_at) as week,
         coalesce(properties->>'referrer', '(direct or unknown)') as source,
         count(*) as visits
  from analytics_events
  where event_name = 'page_view' and properties->>'landing' = '1'
  group by 1, 2 order by 1 desc, 3 desc;
  ```
- Cloudflare Web Analytics (optional): set `NEXT_PUBLIC_CF_BEACON_TOKEN` (the site token from Cloudflare > Web Analytics) as a Workers Builds build variable and the layout loads the beacon. Leave it unset if automatic injection is turned on for the hostname in the Cloudflare dashboard, or visits count twice.

## Deploy

Production is the Cloudflare Worker below. The Vercel project `rentwise` still builds every push (previews, rollback) but no longer serves the domain. `.github/workflows/smoke-vercel.yml` runs the Playwright suite against production after each push to `main` (waits until `/api/health` reports the new commit), daily, and on demand. `indexnow.yml` submits every sitemap URL to IndexNow (Bing etc.) on push to `main` and daily; its key file is `public/<key>.txt`. `deploy.yml` runs CI (lint/typecheck/build). The old DigitalOcean droplet is gone (account closed Dec 2026); its Docker deploy files were removed.

### Cloudflare Workers (production)

Production has run on the `rentwise` Worker since 2 Dec 2026 (custom domain rentwise.devshipit.com); the Vercel project is kept only as a rollback. Cloudflare Workers Builds (Git-connected in the dashboard) deploys every push to `main`: build `pnpm exec opennextjs-cloudflare build`, deploy `pnpm exec opennextjs-cloudflare deploy -- --var GIT_COMMIT_SHA:$WORKERS_CI_COMMIT_SHA` (so `/api/health` reports the live commit); `NEXT_PUBLIC_*` are set as build variables there. `pnpm run build:cf` builds the app for Cloudflare Workers with OpenNext (`open-next.config.ts`, `wrangler.jsonc`): ISR pages are cached in R2 (`rentwise-next-cache`) and revalidated through a Durable Object queue. `pnpm run preview:cf` runs it locally; `pnpm run deploy:cf` deploys to production. `NEXT_PUBLIC_*` values must be in the environment at build time; set `NEXT_PUBLIC_SUPABASE_ANON_KEY` as a Worker variable too. A custom domain can't be attached while a DNS record for that hostname exists (error 100117): delete the record first, then deploy. OpenNext needs Next >= 16.4.5.

## Constraints

- ESLint is pinned to v9: `eslint-plugin-react` (via eslint-config-next) breaks on ESLint 10.
- React Compiler lint (`react-hooks/set-state-in-effect`) is enforced — don't call setState-bearing callbacks synchronously in effects; use `.then()` chains or subscription callbacks.
- Listing images come from arbitrary scraped hosts — use `<img>`, not `next/image` (rule disabled in eslint config). Landlord photos go to the `listing-images` Storage bucket, never base64 in the row.
- DB schema changes go in `db/migrations/supabase_migration_phaseN_*.sql` and must be applied manually in the Supabase SQL editor.
