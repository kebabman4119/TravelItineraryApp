# Travel Itinerary App (MVP)

A mobile app for travelers with a few free hours and no plans (a layover, a cruise port stop, a free afternoon). Pick where you are and how long you have, swipe through nearby attractions, and get a timed, walkable itinerary.

> **Status: Stages (a) to (d) of 5.** Trip setup, interest chips, the swipe deck, preference scoring, the itinerary generator, the route map, the timeline and editing work. Offline caching and the live deadline countdown come in stage (e).

> ⚠️ **All bundled place data is SAMPLE DATA TO VERIFY.** Coordinates, opening hours, prices and visit lengths were hand-curated and have not been checked against primary sources. See [What is placeholder data](#what-is-placeholder-data).

## Run it on your phone (Expo Go)

1. Install **Expo Go** from the App Store or Google Play. It needs to support Expo SDK 58.
2. On your computer (Node 20+):
   ```bash
   git clone https://github.com/kebabman4119/travelitineraryapp.git
   cd travelitineraryapp
   npm install
   cp .env.example .env   # optional; everything works without keys
   npx expo start
   ```
3. Scan the QR code with the camera (iPhone) or from inside Expo Go (Android). Phone and computer must be on the same Wi-Fi; if that's not possible, run `npx expo start --tunnel`.

Other commands:

```bash
npm test            # unit tests (Jest)
npm run typecheck   # TypeScript
npx expo start --web  # run in a desktop browser (http://localhost:8081)
```

## Project layout

```
app/                     Screens (Expo Router): index (setup), taste (chips), swipe, plan
src/
  core/                  Pure TypeScript, no React Native: easy to unit test
    types/               Data models (Attraction, Neighborhood, Destination, Trip, Itinerary...)
    geo.ts               Distance and point-in-polygon helpers
    time.ts, hours.ts    Local wall-clock times and opening-hours checks
    scoring.ts           Preference profile (weights per category/tag) and card scoring
    deck.ts              Re-ranking with pigeonhole protection
    routing.ts           Leg estimates, transit/taxi for long hops, detours around flagged areas
    scheduler.ts         Itinerary generator (priorities, hours, deadline, meal, NN + 2-opt)
  state/                 React context wiring core logic to the screens
  data/
    seed/                Bundled JSON: destinations.json and <city>/{attractions.json, neighborhoods.geo.json}
    sources/             AttractionSource / NeighborhoodSource interfaces
                         seedSource (used now), overpassSource and wikivoyageSource (stubs for later)
    validateSeed.ts      Rules every destination's data must pass
  services/              Device/network side: config (.env); later weather, routing, storage, offline cache
  components/            Shared UI
__tests__/               Jest tests
```

## Data model in brief

- **Destination**: id, time zone, center and bounding box, and preset points (airport, cruise terminal, stations) that can be used as a start point or a hard-deadline return point.
- **Attraction**: categories (the 11 interest chips), tags, 1-2 sentence description, location, neighborhood, visit minutes (typical/min/max), cost level 0-3, indoor flag (for rain), meal-stop flag, weekly opening hours in local time, and a `source` with `verified: false` for seed data.
- **Neighborhood** (GeoJSON Feature): name, character line, tags, `visitorStatus` (`recommended` | `fine` | `avoid-after-dark` | `avoid`), a `cautionLevel` (`low` | `elevated` | `high`) with a one-line `cautionReason` shown as a colored badge, a plain-language `statusNote`, and at least one cited `statusSource` (publisher, URL, date accessed, what it says). The validator keeps caution level and status consistent (avoid = high, avoid-after-dark = elevated or high, recommended = low).

Neighborhood files use the `.geo.json` extension: they are standard GeoJSON, but the React Native bundler only loads files ending in `.json`.

### Neighborhood visitor status rules

- A status must come from cited sources: official travel advisories, tourism boards, or published police/crime data. **Never** from demographic data. The validator rejects status text that mentions demographic terms, as a tripwire for review.
- The app shows this disclaimer with the data: *"Neighborhood guidance summarizes the cited public sources as of the date shown. It is never based on demographic data. Conditions change: check current local advice and use your own judgment."*
- Users can turn **Avoid flagged areas** on or off in setup (on by default). When it's on, places in `avoid` areas (and in `avoid-after-dark` areas once it's dark) are left out, and stage (c) routes will go around them. Either way, every card shows the area's caution badge so people can decide for themselves.
- In the current seed data **no neighborhood is marked `avoid`**, because none of the sources checked (UK FCDO Portugal advice, Australian Embassy Portugal, Florida Keys tourism council visitor-safety page) names an area to avoid in either city. Nightlife districts in Lisbon are `fine` with `elevated` caution and a note quoting the FCDO's "risk is highest late at night around popular nightlife locations". The avoid-routing logic will be tested with test fixtures instead of invented real-world labels.

## How the swipe deck learns

- Each interest chip gives its category a head start of +2.
- Every swipe moves the weights: like +1, must-do (super like) +2, nope -0.75 for the card's main category. Secondary categories and tags move by half that.
- Cards are re-ranked after every swipe. The score also adds a boost for indoor places when Open-Meteo forecasts rain (50%+ chance), and penalties for places above your budget or beyond your walking range.
- Places closed for your whole window, or too far to walk to and back, are left out of the deck.
- **Pigeonhole protection** (tunable in `src/core/scoring.ts` `WEIGHTS` and `src/core/deck.ts` `DECK_TUNING`):
  1. Category weights are capped at 6.
  2. Streak damping: after 2 cards in a row from one category, each further one loses 1.5 points.
  3. Exploration: every 5th card (~20%) comes from the category you've seen least.
- 5 likes unlock "Build my day" (you can tap it earlier once you have 1). Every liked place goes into the itinerary in stage (c); ones that don't fit will be shown as "didn't fit", never dropped silently.
- Swipes and trip settings are saved on the device, and undo replays the swipe log exactly.

## How "Build my day" works

1. **What goes in:** must-dos (super likes) first, then a meal stop if the window is over 4 hours (a liked café or market if possible, otherwise a suggested one near the middle of the day), then places you swapped in, then your other likes by score.
2. **Every like is accounted for.** A place is added only if the whole plan still works. Anything that can't be added goes on the **Didn't fit** list with a reason (not enough time, closed during your window, only reachable through a flagged area, or removed by you). Use "Swap in" or "Add back" to change the plan.
3. **Rules it respects:** opening hours (it waits for a place to open or reorders around it), your end time or deadline minus buffer (with a final leg back to the return point), and the meal near the middle of the window.
4. **Order:** nearest-neighbor from your start point, then 2-opt to remove backtracking. Walks through neighborhoods tagged *interesting* count slightly cheaper, so routes lean through them.
5. **Getting around:** walking is straight-line x 1.3 at 4.5 km/h. If you allow transit, walks longer than your comfort distance (1.2 / 2 / 3 km for easy / moderate / lots) become "transit/taxi": 10 min overhead plus 18 km/h.
6. **Flagged areas:** with "Avoid flagged areas" on, walking legs detour around `avoid` areas, and around `avoid-after-dark` areas after the real sunset time from Open-Meteo (19:00 if offline). If there's no way around, it uses transit/taxi when allowed. If not, the place goes on Didn't fit with a clear message; it never routes through silently.
7. **Map:** the plan opens with a map of the route (MapLibre on the free OpenFreeMap basemap, built from OpenStreetMap data), numbered stops, and neighborhoods shaded by caution color. Lines are straight between stops until a routing API is added; the map needs a connection for now.
8. **Caution on the route:** each walk lists the neighborhoods it passes through with their caution colors, and the plan warns if any are elevated.

9. **Editing:** each stop has ↑ / ↓ (your order is then kept as-is, and anything that no longer fits moves to Didn't fit), **Swap** (replaces it with the best liked place that didn't fit, or else the best unswiped place nearby, in the same slot), and **Remove**. "Reset to suggested order" hands the order back to the optimizer. The timeline and map update after every edit.

Tunable constants are `SCHEDULER` in `src/core/scheduler.ts` and `ROUTING` in `src/core/routing.ts`.

## Add a new destination

1. Create `src/data/seed/<id>/attractions.json` and `src/data/seed/<id>/neighborhoods.geo.json`. Copy the Lisbon files as a template. Use ids of the form `<id>:<slug>`.
2. Add the destination to `src/data/seed/destinations.json` (time zone, center, bbox, preset points).
3. Register the two files in `src/data/seed/index.ts` (one import pair and one `SEED_FILES` entry; the bundler needs literal paths).
4. Run `npm test`. The validation test checks every destination automatically: ids, categories, hours format, visit-time ranges, coordinates inside the bbox, each attraction inside its neighborhood polygon, closed polygons, and cited sources for every neighborhood status.

GeoJSON coordinates are `[longitude, latitude]`; attraction locations are `{ lat, lng }`. [geojson.io](https://geojson.io) is handy for drawing neighborhood polygons.

Later, live sources (OpenStreetMap Overpass for places, Wikivoyage/Wikipedia for descriptions and photos) plug in behind the same `AttractionSource` interface in `src/data/sources/`, so new cities won't need hand-curated files.

## API keys

Keys go in `.env` (git-ignored); see `.env.example`. None are required:

| Variable | Used for | Without it |
| --- | --- | --- |
| `EXPO_PUBLIC_ORS_API_KEY` | OpenRouteService walking routes | Straight-line distance x 1.3 at 4.5 km/h |
| `EXPO_PUBLIC_OSRM_BASE_URL` | OSRM foot-profile routing | Same fallback |
| Open-Meteo | Weather (rain boosts indoor places) | Keyless |
| `EXPO_PUBLIC_MAP_STYLE_URL` | Basemap style (default OpenFreeMap, keyless). Note that tile.openstreetmap.org blocks apps | Keyless default |

Expo bundles `EXPO_PUBLIC_*` values into the app, so only use free or restricted keys.

## What is placeholder data

- **Everything in `src/data/seed/`.** Lisbon (29 attractions, 6 neighborhoods) and Key West (27 attractions, 6 neighborhoods). Hours, prices and seasonal notes are from general knowledge, not checked against official sites. Some places change hours seasonally or close for works (for example Belém Tower has had restoration closures).
- **Neighborhood polygons** are rough hand-drawn shapes, good enough for "which area is this in?" but not exact boundaries.
- **Neighborhood statuses**: the cited pages were opened on 2026-12-09; "recommended" vs "fine" is a curator call based on how many sights an area has, since none of the sources rank areas.
- **No photos yet.** `photoUrl` is empty; the swipe cards will use category illustrations until a photo source is added.

## Out of scope for the MVP

Live attraction data, accounts and cloud sync, booking/tickets, affiliate links, group sharing, multiple languages, post-visit ratings. The types and source interfaces leave room for these.
