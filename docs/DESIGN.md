# RentWise design system

**Read as:** a rental search for people in their twenties and thirties flat-hunting
in Bangalore, on a phone, short of time and tired of being misled.
**Language:** the To-Let board, the painted sign that lets most of the city's flats.
Signboard yellow, black lettering, plain cool surfaces around it.

Tokens and classes: `src/app/globals.css`. Primitives: `src/components/ui/`.

## Why it looks and works this way (research, December 2026)

| What renters complain about or rental sites get right | What RentWise does |
| --- | --- |
| Flats already let still shown, wrong prices (reviews of the big portals) | Every card says when the flat was last seen on its own site; a flat that disappears there is taken down |
| Costs that appear late: maintenance, big deposits, brokerage | Maintenance next to the rent, deposit in months on the card, "To move in" total on the flat's page |
| Bachelors, pets and non-veg cooks refused after the visit | "Bachelors", "Pets allowed" and who a flat is let to are filters and card text |
| Baymard: show several photos per item on phones, always with an indicator | Photos swipe on the card, with a visible count |
| StreetEasy, NoBroker: quick filters above results; but NoBroker buries flats under pop-ups | One sticky bar: area, budget, one-tap filters. A flat is on the first screen, and nothing pops up |
| bengaluru.rent spreads because its numbers are fun to share | The board and the budget wall on the home page are live numbers with a WhatsApp share |

## Principles

1. **A price never stands alone.** Next to it: what similar flats ask, in rupees ("₹4,000 below usual").
2. **Say what isn't known.** No verdict under 3 comparable flats (`MIN_COMPS`), or under 5 renters for rents that renters gave (`MIN_RENTERS`). The two are never mixed. Missing details are named as missing, never guessed.
3. **Yellow means the board or an action.** One primary button per view. Green and red are only a verdict on a price, always with words.
4. **Flats first.** On search, chrome is one bar. No pop-ups, no login to look.
5. **The board appears once per page at most.** It is the signature, not a pattern.

## Signature pieces

- **The board** (`components/home/HeroSearch`): the search form repaints it with the usual rent of the area and size being picked. It swings once when repainted, which says "this changed".
- **The budget wall** (`components/home/BudgetWall`): every area is a small board; the ones the budget covers are painted.
- **The market bar** (`ui/MarketBar`): track, darker band = the middle half of rents, tick = usual rent, square = this flat.

## Words

Plain words, sentence case, no em-dashes. "Usual rent" for the median (say "median" only on the data pages),
"below / above usual", "to let", "a month". Buttons say what happens and where: "Contact on NoBroker", "Find flats".
Errors say what went wrong and what to do. Rupees with `formatINR`; short form (₹42k, ₹1.2L) only on map pins.

## Colour

| Token | Use | Light | Dark |
| --- | --- | --- | --- |
| `surface`, `surface-2`, `surface-3` | page, tinted section, card | #fafbfa, #f0f2f0, #fff | #101311, #171b18, #1c211e |
| `label`, `label-2` | text, secondary text (both AA) | #151815, #555c56 | #eff2ef, #a9b1ab |
| `label-3` | placeholders and large text only | #737a74 | #7f8882 |
| `accent` + `on-accent` | the board, primary buttons, chosen filters | #ffc814 + #151815 | #ffcb1f + #151815 |
| `good`, `bad` | below usual, above usual or destructive | #14733a, #bb2a1a | #57cf87, #ff8371 |
| `warn` | caution | #8f4b00 | #ffb04d |

Yellow is never a text colour. Links are ink with a yellow underline (`.link`).
Light and dark follow the OS. No hex in components (the photo viewer, always dark, is the exception).

## Type

Anek Latin (Ek Type, Mumbai), self-hosted, 50 KB, variable weight and width. Headings and prices are wide
(`font-stretch` 105 to 112%), body is normal width. The rupee sign comes from Anek's Indian-script file.

`text-display` (one per page), `text-title-1`, `text-title-2`, `text-title-3`, `text-headline`, `text-lead`, body,
`text-callout`, `text-footnote`, `text-caption`. `price` for a price, `num` for any other figure.

## Shape and layout

- Radius: controls 10px, cards 14px, sheets and boards 18px. Small tags 7px. Nothing is a pill or a circle.
- `<Container>` is 80rem wide with 16px gutters on phones. The header is fixed and 56px high; pages start at `pt-14` plus their own space.
- Cards only for things you can open. Facts sit on the page, grouped by a gap or one rule.
- Touch targets at least 40px, 44px for primary controls.

## Components

`.btn` (`-primary`, `-secondary`, `-sm`, `-lg`), `.toggle` (on = yellow, uses `aria-pressed`), `.field` with `.field-label`,
`.card`, `.chip`, `.board`, `.link`. Icons: Phosphor only, from `/dist/ssr` in Server Components.

`PropertyCard` is the one card for a flat, everywhere. `PhotoStrip` loads one photo until someone reaches for the
strip. `PhotoGallery` is the flat's page: swipe on phones, one large and four small on wider screens, all at full size in a viewer.

## Motion

Only to show that something changed or to answer a press: the board's swing, a sheet sliding in, a button
giving 3%. `transform` and `opacity` only, under 300ms (the swing is 900ms). Nothing moves on scroll.
Reduced motion turns it off.
