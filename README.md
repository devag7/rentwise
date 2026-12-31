# RentWise — know what a Bangalore flat is worth

**Live:** https://rentwise.devshipit.com · **Rent data:** [/data](https://rentwise.devshipit.com/data)

⭐ If RentWise helped you check a rent, [star the repo](https://github.com/devag7/rentwise) so other Bangalore tenants can find it, and [follow @devag7](https://github.com/devag7) for new tools.

![RentWise home page](docs/screenshot.png)

RentWise prices every Bangalore rental listing against the **median of real comparable listings** in the same area and BHK, and tells you if it's under, at, or over market — with the number of comps behind the verdict. No estimates, no invented data: fewer than 3 comps means no verdict.

- **Is my rent fair?** — paste a NoBroker / MagicBricks / 99acres link or type `2BHK HSR 42k` at [/check](https://rentwise.devshipit.com/check). You get the median, the typical range, cheaper flats nearby, and a negotiation message to send.
- **Bangalore Rent Index** — median rent by area × BHK from flats listed in the last 90 days, worked out four times a day, plus what tenants report *actually paying* (anonymous, shown only with 5+ reports).
- **Area rent pages** — `/bangalore/rent/hsr-layout/2bhk` with trend history.
- **Area alerts** — watch an area by email, no account needed.
- **Listing a flat, free** — owners write one up or paste the post they already have ([/list-your-flat](https://rentwise.devshipit.com/list-your-flat)), managers paste a whole sheet ([/list-your-flat/sheet](https://rentwise.devshipit.com/list-your-flat/sheet)), and tenants moving out find the next one ([/leaving-your-flat](https://rentwise.devshipit.com/leaving-your-flat)).

## Stack

| Layer | What |
|---|---|
| Web | Next.js 16 (App Router, ISR) on **Cloudflare Workers** via OpenNext (`wrangler.jsonc`; Workers Builds deploys `main`) |
| Database | **Supabase Postgres** — market stats computed in SQL views (`market_stats`, `paid_rent_stats`), daily `area_rent_history` |
| Auth | **Supabase Auth** (tenant / landlord roles) |
| Storage | **Supabase Storage** — `listing-images` (public), `kyc_documents` (private, signed URLs) |
| Jobs | **Supabase Edge Functions** (`collect-listings`, `sync-nobroker`, `sync-magicbricks`, `send-alerts`, `check-rent`) scheduled by **pg_cron** |
| Email | Resend (alert digests with one-click unsubscribe) |
| Maps | Mapbox (map view, real commute times) |

## Run locally

```bash
pnpm install
cp .env.example .env.local   # fill in Supabase URL + anon key (Mapbox optional)
pnpm run dev
```

Database: apply `db/migrations/*.sql` in order in the Supabase SQL editor. Edge Functions: see [`supabase/README.md`](supabase/README.md).

```bash
pnpm run lint && pnpm run typecheck && pnpm run build
PLAYWRIGHT_BASE_URL=http://localhost:3000 pnpm run test:e2e
```

## Data policy

Scraped listings store facts only (rent, BHK, area, size, deposit, date, link to source). Owner names and phone numbers are not stored. Listings unseen for 14 days are marked inactive and leave the search; their rents count towards the medians until 90 days have passed. Anyone can flag a listing; 3 flags hide it.

`collect-listings` reads four rental sites once a day each: rent, size and area only, with a link back, no photos and no contact details. It obeys robots.txt, reads one page at a time with a pause, and switches a site off by itself when the site refuses. If you run one of them and want it off, write to rentwise@devshipit.com and it comes off.

## License

Code: MIT. The licence covers the code, not the rent figures.
