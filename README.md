# Travel Itinerary App (MVP)

A mobile app for travelers with a few free hours and no plans (a layover, a cruise port stop, a free afternoon). Search for almost any city, say how long you have, swipe through nearby attractions, and get a timed, walkable itinerary.

> **Status: MVP complete (stages a to e), plus "any city".** City search, trip setup, interest chips, the swipe deck, preference scoring, the itinerary generator, the route map, the timeline and editing, "Open in Google Maps", offline use and live mode (deadline countdown and behind-schedule warnings) all work.

> ⚠️ **Lisbon and Key West are SAMPLE DATA TO VERIFY**, hand-curated and not checked against primary sources. **Other cities are live data** from OpenStreetMap and Wikipedia: unverified, sometimes incomplete, and with no safety guidance. See [What is placeholder data](#what-is-placeholder-data).

## Run it on your computer (browser)

```bash
git clone https://github.com/kebabman4119/travelitineraryapp.git
cd travelitineraryapp
npm install
npx expo start --web     # opens http://localhost:8081
```

After pulling new changes, run `npm install` again and restart the server. Press `r` in the terminal (or refresh the page) to reload.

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
npm test            # unit tests (Jest, offline)
npm run test:network  # one real end-to-end load of Porto from the live services (needs internet)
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
    streetRoutes.ts      Lays real street routes over the estimates (pure)
    scheduler.ts         Itinerary generator (priorities, hours, deadline, meal, NN + 2-opt)
  state/                 React context wiring core logic to the screens
  data/
    seed/                Bundled JSON: destinations.json and <city>/{attractions.json, neighborhoods.geo.json}
    sources/             AttractionSource / NeighborhoodSource / DestinationCatalog interfaces
                         seedSource (Lisbon, Key West), live/ (any city), wikivoyageSource (stub)
      live/              nominatim (city search), overpass (places, start points, areas),
                         wikipedia (descriptions + photos), liveCity (loads and saves a city)
    validateSeed.ts      Rules every destination's data must pass
    live.ts              Live mode: behind-schedule maths and skip suggestions
    googleMaps.ts        Multi-stop Google Maps links (no key)
    mapHtml.ts           The map page (MapLibre online, a saved-data drawing offline)
  services/              Device/network side: config (.env), weather (Open-Meteo), storage (on-device cache)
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
- Users can turn **Avoid flagged areas** on or off in setup (on by default). When it's on, places in `avoid` areas (and in `avoid-after-dark` areas once it's dark) are left out, and routes go around them. Either way, every card shows the area's caution badge so people can decide for themselves.
- `unknown` (status and caution level together) means no source has been checked. Live cities use it for every area. It is shown as a gray "Caution unknown" badge, is never treated as flagged, and is the only status allowed without a cited source.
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
- 5 likes unlock "Build my day" (you can tap it earlier once you have 1). Every liked place goes into the itinerary; ones that don't fit are shown as "didn't fit", never dropped silently.
- Swipes and trip settings are saved on the device, and undo replays the swipe log exactly.

## How "Build my day" works

1. **What goes in:** must-dos (super likes) first, then a meal stop if the window is over 4 hours (a liked café or market if possible, otherwise a suggested one near the middle of the day), then places you swapped in, then your other likes by score.
2. **Every like is accounted for.** A place is added only if the whole plan still works. Anything that can't be added goes on the **Didn't fit** list with a reason (not enough time, closed during your window, only reachable through a flagged area, or removed by you). Use "Swap in" or "Add back" to change the plan.
3. **Rules it respects:** opening hours (it waits for a place to open or reorders around it), your end time or deadline minus buffer (with a final leg back to the return point), and the meal near the middle of the window.
4. **Order:** nearest-neighbor from your start point, then 2-opt to remove backtracking. Walks through neighborhoods tagged *interesting* count slightly cheaper, so routes lean through them.
5. **Getting around:** the plan is first built with estimates: walking is straight-line x 1.3 at 4.5 km/h (street routes then replace them, see [Street routes](#street-routes)). If you allow transit, walks longer than your comfort distance (1.2 / 2 / 3 km for easy / moderate / lots) become "transit/taxi": 10 min overhead plus 18 km/h.
6. **Flagged areas:** with "Avoid flagged areas" on, walking legs detour around `avoid` areas, and around `avoid-after-dark` areas after the real sunset time from Open-Meteo (19:00 if offline). If there's no way around, it uses transit/taxi when allowed. If not, the place goes on Didn't fit with a clear message; it never routes through silently.
7. **Map:** the plan opens with a map of the route (MapLibre on the free OpenFreeMap basemap, built from OpenStreetMap data), numbered stops, and neighborhoods shaded by caution color. Tap an area to read what it's like. Walks follow streets once their routes load (until then, and for transit hops, lines are straight). Edits redraw the map in place, without reloading it.
8. **Caution on the route:** each walk lists the neighborhoods it passes through with their caution colors, and the plan warns if any are elevated.

9. **Editing:** each stop has ↑ / ↓ (your order is then kept as-is, and anything that no longer fits moves to Didn't fit), **Swap** (replaces it with the best liked place that didn't fit, or else the best unswiped place nearby, in the same slot), and **Remove**. "Reset to suggested order" hands the order back to the optimizer. The timeline and map update after every edit.

10. **Open in Google Maps:** a button under the map opens the route in Google Maps (walking, or transit if any leg needs it) with the stops in order. Google allows about 9 stops in between per link, so longer days get chained links ("Stops 1–10", "Stops 10–14"). Google doesn't know about flagged areas, so its route may differ.

Tunable constants are `SCHEDULER` in `src/core/scheduler.ts` and `ROUTING` in `src/core/routing.ts`.

## Street routes

Walks follow real streets, using an [OSRM](https://project-osrm.org) server with a **foot profile**. The default is the free FOSSGIS server (`https://routing.openstreetmap.de/routed-foot`), which needs no key and has a fair-use policy.

- **How it works:** the planner still builds the day instantly from estimates, so it works offline. Then the plan screen asks the routing server for each walk (3 at a time) and re-times the same day: real distance and walking time, the street path on the map, and the neighborhoods the street really passes through. The stop order is frozen to the estimate-based one, so stops don't reshuffle when routes arrive. If the real walking times mean a stop no longer fits, it moves to "Didn't fit" like any other (nothing is dropped silently).
- **Flagged areas:** a street route that crosses an area you chose to avoid is not used. The leg keeps its estimated detour, with a note.
- **Detours:** when a walk was detoured around a flagged area, the route is requested through the same detour points.
- **Offline and failures:** routes are saved on the device (the newest 400), so a plan keeps its street geometry offline. If the server can't be reached, the plan keeps its estimates and says so, with a "Try again" link.
- **Status line:** under the map: "Finding street routes… 2 of 5", "Walks follow streets (OpenStreetMap routing)", or the "not reachable" note. Walk rows say "via streets".
- **Settings:** `EXPO_PUBLIC_OSRM_BASE_URL` points at your own OSRM (or a compatible service) with a foot profile. `EXPO_PUBLIC_STREET_ROUTING=off` turns it off.
- **Transit rides:** each transit hop asks OpenStreetMap (Overpass) for bus, tram, metro, train and ferry lines with a stop within 650 m of both ends, and takes the quickest one going the right way. If none goes all the way, it looks for one change (stops at most 250 m apart), used only if it beats walking and saves over 6 minutes against a direct line. There are no timetables, so ride and wait times are estimates per vehicle type. Every transit hop also links to Google Maps transit directions for live times, which is the fallback when OSM has no line.

## Any city (live data)

The setup screen has a search box. Type a city and press **Search**, then pick a result. The first time, the app spends about 10 to 30 seconds loading it:

1. **City search:** [Nominatim](https://nominatim.org) (OpenStreetMap's geocoder, keyless). Per its usage policy the app searches only when you press Search, at most once a second.
2. **Time zone:** Open-Meteo (`timezone=auto`). Opening hours and trip times are local to the city.
3. **Places:** one [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) query within 3.5 km of the center (`EXPO_PUBLIC_LIVE_RADIUS_METERS`) for museums, galleries, viewpoints, castles, monuments, notable churches, parks, gardens, beaches, markets and malls. Restaurants, cafés and bars are searched closer in (about 1.6 km). OSM tags are mapped to the 11 interest categories, with visit lengths, cost and indoor flags estimated from the type of place (`classify` in `src/data/sources/live/overpass.ts`).
   - **Ranking:** places linked to Wikipedia or Wikidata rank first, then typical sights, then places with listed hours or a website. The app keeps at most 70 places, with no more than 10 per category, so one type (for example parks) can't fill the deck. The same place mapped twice is merged.
   - **Opening hours:** taken from OSM `opening_hours` where the app can read it (`src/core/osmHours.ts`: day ranges, split times, overnight, `off`, `24/7`; holiday rules are ignored). Anything else (seasons, "sunrise", comments) is never guessed. The card says "Hours not listed. Check before you go." and the planner treats the place as open. Squares, viewpoints, parks and beaches with no hours are open all the time.
   - **Start and return points:** the city center, plus nearby airports (with an IATA code), ferry or cruise terminals, train stations and a bus station.
4. **Neighborhoods:** OSM area outlines near the center. The app prefers mapped neighborhoods (`place=suburb|quarter|neighbourhood`), and otherwise uses the finest administrative level with 3 to 40 areas. Their caution level is **"Caution unknown"** (gray), with the note "No cited safety source for this area yet". Nothing is flagged, and no level is inferred, because no advisory has been checked for these areas. Areas with 3 or more sights count as "interesting" for route choice.
5. **Descriptions and photos:** Wikipedia intros and lead images for places that OSM links to Wikipedia or Wikidata. English is preferred (looked up through Wikidata); otherwise the article in the local language is used. Places with no article get a short generic line ("Museum in Porto. Listed on OpenStreetMap…").

**Loading in two parts:** the city becomes usable as soon as the *quick part* is done: sights, airports and stations, time zone, and Wikipedia text and photos (about 30 to 60 seconds on a busy server, loaded in parallel). **Restaurants, cafés, bars and neighborhoods** then load in the background. You can set up your trip and swipe meanwhile ("Still loading restaurants, bars and neighborhoods…"), and the deck and map update when they arrive. Places keep their ids, so nothing you swiped changes. If a background part fails, the city stays usable, the load note says what is missing, and only that part is retried the next time you open the city.

**Caching:** a loaded city is saved on the device and reused for 14 days. If a refresh fails, the older copy is used. Up to 5 cities are kept ("Your cities"); the oldest is dropped. Lisbon and Key West stay as curated examples and never use the network for places.

**Busy servers:** the public Overpass servers are often slow. The quick part asks for sights and for airports and stations at the same time (the sights are the only part a city can't do without); food and neighborhoods follow in the background. `npm run test:network -- overpassBench` times each query on each server, so slow ones can be tuned. If a server times out, errors or sends an error page, it tries the next one and remembers which one worked. It asks the free regional server for the city's continent first (ovp.dresel.systems, e.g. `/api/` for Europe, `/api-na/` for North America), then overpass.private.coffee, maps.vk.com and overpass-api.de. A regional server that fails is skipped for 5 minutes. `EXPO_PUBLIC_OVERPASS_URL` adds your own server. If all are busy you get a "try again in a few minutes" message, and any saved copy of the city still works.

**Fair use:** all the services are free and keyless, but the public Nominatim and Overpass servers have usage policies. For anything beyond personal use, point `EXPO_PUBLIC_NOMINATIM_URL` and `EXPO_PUBLIC_OVERPASS_URL` at your own instances or a paid provider.

## Offline use

Everything you need on the day is saved on the device as you go, with no account:

- **Plan and edits:** trip settings, swipes, pins, removals, your own order and the built itinerary. Reopening the app (even without signal) brings back the same plan.
- **Attraction and neighborhood details:** bundled with the app for the seed cities. Live cities are saved when they first load (see above), so they work offline after that.
- **Weather:** the last good forecast and sunset for the trip date. Without one, sunset falls back to 19:00.
- **Map:** online it uses MapLibre and OpenFreeMap; on phones the WebView keeps what it already downloaded. With no connection at all, the map switches to a simple drawing of your route, numbered stops and shaded neighborhoods from saved data (no streets), and tapping an area still shows its description and caution level. When signal returns, the street map comes back.
- The plan screen shows "Saved on this device" or an "Offline" note so you know where you stand.

## Live mode (countdown and falling behind)

On the trip date the plan screen shows a live card, using the destination's local time:

- A countdown to your deadline ("Flight in 3 h 05 min") and to the time you must be back (deadline minus buffer), or to the end of your day if there's no deadline.
- Tap **Done ✓** on each stop as you leave it. The first stop not done is highlighted as NOW.
- If the clock passes a stop's planned leave time, you're behind by that much. Waits built into the plan (for places that open later) absorb some of it. The card turns amber if you'd eat into your buffer and red if you'd miss the deadline itself.
- When behind, it suggests later stops to skip (never must-dos), and one tap skips them. Skipped stops go to Didn't fit, where you can add them back.
- Before the trip day, the plan screen only shows a one-line note that live mode starts on the trip date.

The logic is `liveStatus` in `src/core/live.ts`, with unit tests.

## Notes, budget, reservations and sharing

All of this is saved on the device per trip day (no accounts, works offline) and costs nothing.

- **Notes, links and a checklist** on every stop: tap *Notes* on a stop in "Your day". Only web links (http/https) are accepted.
- **Budget and expenses** (*Budget* button): add people, a total budget, and expenses with who paid and who shares. Amounts are kept in whole cents so splits always add up. The screen shows what is left, warns when you are close to or over budget, and lists who pays whom to settle up with the fewest payments.
- **Reservations** (*Reservations* button): a name, a time (local to the city), a length and an optional confirmation code. They appear on the timeline; the planner doesn't move your stops, it shows which ones a reservation overlaps.
- **Sharing**: on the web the button saves one self-contained page that opens in any browser, even offline. In Expo Go it opens the phone's share sheet with the plan as text. Nothing is uploaded. A live link that updates for other people would need a server, so it isn't included. "Who owes whom" is only shared if you tick the box.

## Cities that load instantly

Popular cities can ship inside the app so they don't depend on the free OpenStreetMap servers (which are often busy). Download them once, when the servers are healthy:

```
npm run prebuild:cities                       # the whole list in __tests__/prebuild.network.test.ts
PREBUILD_ONLY="Toronto,Porto" npm run prebuild:cities   # just some (use PowerShell: $env:PREBUILD_ONLY="Toronto"; npm run ...)
```

It writes `src/data/prebuilt/*.json` and updates `src/data/prebuilt/index.ts`; cities already downloaded are skipped (set `PREBUILD_FORCE=1` to redo). Commit those files. The app uses a shipped copy the first time you pick the city and saves it on the device; it only goes online for a city that isn't shipped, or if you ask for a refresh.

When live loading is needed, the app tries three free servers and waits and retries (4 s, then 10 s) before giving up.

## Shared city cache

Optional. Without it, each device loads a new city from the free map servers itself, which can take a minute or more. With it, the first person to open **any** city does that once, and everyone after them gets the saved copy in about a second.

**Setup (once, free):**

1. Create a project at [supabase.com](https://supabase.com).
2. In the project, open **SQL Editor > New query**, paste all of `supabase/shared-cities.sql` and press **Run**.
3. Press **Connect** at the top and copy the **Project URL** and the **publishable key** (`sb_publishable_...`). Put them in `.env` as `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, or as the defaults in `src/services/config.ts`. The publishable key is made to ship inside apps; never use the secret key here.
4. Restart the app. `npm run test:cache` checks it for real: it loads Ghent as two devices and times both.

**How it works:**

- **Order:** a recent copy on the device, then a city shipped with the app, then the shared copy, then a live load. If the cache is off, down or slow (6 s), the app loads live as before.
- **Freshness:** a shared copy is used for 90 days. After that the next person loads the city live and replaces it; if that fails, the old copy is still used.
- **Partial cities:** if restaurants or neighborhoods didn't load for the first person, the next person's app loads just those and adds them.
- **Trust:** any app can save a city, so nobody can overwrite a good copy, sizes and save rates are capped in the database, and each device rebuilds a shared copy field by field (`src/core/sharedCity.ts`). Links may only go to Wikimedia sites and OpenStreetMap, so places' own websites are missing from shared copies. **Safety ratings are never shared**; each device checks the cited sources itself. Made-up text about a place could still get in: delete that city's row in **Table Editor > shared_cities** and the next person reloads it.
- **Privacy:** only public place data is saved, nothing about who opened it.
- **Free plan limits:** 500 MB of storage (a city takes about 25 KB) and 5 GB of downloads a month. Projects with almost no use for a week are paused until you press restore in the dashboard; the app loads live meanwhile.

## Safety information: what is and isn't shown

- **Country level (every city):** the UK government's (FCDO) travel advice for the country, with the source link and update date. It is saved after the first load. It says nothing about neighborhoods.
- **Neighborhood level, curated cities (Lisbon, Key West):** cited sources only (see the data files).
- **Neighborhood level, searched cities in England, Wales and Northern Ireland:** a *relative* caution level from official police-reported crime (data.police.uk: violent crime, robbery and theft from the person, last two months), compared with the other areas of the same city. It can say "elevated" for the top quarter of areas that are also at least 1.5 times the city's median, and "low" otherwise. It never says "high" or "avoid", so it never changes routing, and busy areas record more crime simply because more people are there (the app says so). With too little data it stays "unknown".
- **Everywhere else:** "Caution unknown". More countries can be added as official open crime sources are verified (`src/data/sources/live/crime.ts`).
- Nothing is ever based on who lives in an area.

## Google Places photos (optional)

Off by default. In the app open **Google photos** on the setup screen, paste an API key and press *Check and save key*. The key is stored only on your device (never in the code, `.env` or logs). The screen has a step-by-step guide for creating and restricting the key and setting a daily quota in Google Cloud.

- **What it does:** fills in places that have no free photo (turn on "Prefer Google photos" to use it for every place). Each photo costs one search ("Text Search Pro", 5,000 free a month) and one photo request ("Place Details Photos", 1,000 free a month). Allowances and prices are constants in `src/core/googlePlaces.ts` (checked against Google's pricing page on 2026-12-15); edit them if Google changes them.
- **Usage meter:** every request is counted per product per calendar month (Pacific time, like Google's billing) and shown as a bar with a warning at 80% of the free amount. The app stops calling Google at a limit you can change (default 85% of the free amount) and falls back to the free photos. Counts are per device; Google's Billing reports are the official numbers.
- **Google's rules:** photos are never saved (memory for the session only; offline you see the free photos saved earlier), and each shows the author and a link to it on Google Maps.

## Local places, not just tourist sights

No settings to fiddle with; this is built in.

- **Chains are left out** of restaurants, cafés and bars (Caffè Nero, Starbucks, McDonald's and so on): anything with an OpenStreetMap brand that has a Wikidata id, a brand matching its name, or a name on the list in `src/core/chains.ts`. Cities saved or shipped before this filter get the name-list part applied when they are read.
- **A Wikipedia link counts for less** when picking which places to keep (it used to dominate, so only famous sights survived), and the deck gives lesser-known places a small bonus (`WEIGHTS.localLean` in `src/core/scoring.ts`).
- **More local finds** are searched for: independent bookshops, vintage, antiques, craft and record shops, and street art (murals, graffiti, sculptures). Prebuilt cities were downloaded before this change; run `PREBUILD_FORCE=1 npm run prebuild:cities` to refresh them.

## Add a new destination

Any city can be searched in the app (see [Any city](#any-city-live-data)). To add a **curated** city, with hand-checked places and cited neighborhood safety guidance like Lisbon and Key West:

1. Create `src/data/seed/<id>/attractions.json` and `src/data/seed/<id>/neighborhoods.geo.json`. Copy the Lisbon files as a template. Use ids of the form `<id>:<slug>`.
2. Add the destination to `src/data/seed/destinations.json` (time zone, center, bbox, preset points).
3. Register the two files in `src/data/seed/index.ts` (one import pair and one `SEED_FILES` entry; the bundler needs literal paths).
4. Run `npm test`. The validation test checks every destination automatically: ids, categories, hours format, visit-time ranges, coordinates inside the bbox, each attraction inside its neighborhood polygon, closed polygons, and cited sources for every neighborhood status.

GeoJSON coordinates are `[longitude, latitude]`; attraction locations are `{ lat, lng }`. [geojson.io](https://geojson.io) is handy for drawing neighborhood polygons.

Live cities use the same `AttractionSource` / `NeighborhoodSource` interfaces (`src/data/sources/live/`). Wikivoyage listings are a possible later addition (`wikivoyageSource.ts` is a stub).

## API keys

Keys go in `.env` (git-ignored); see `.env.example`. None are required:

| Variable | Used for | Without it |
| --- | --- | --- |
| `EXPO_PUBLIC_OSRM_BASE_URL` | OSRM server with a foot profile for street routes (default: free FOSSGIS server) | Keyless default |
| `EXPO_PUBLIC_STREET_ROUTING` | Set to `off` to skip street routes | On |
| Open-Meteo | Weather (rain boosts indoor places) | Keyless |
| `EXPO_PUBLIC_MAP_STYLE_URL` | Basemap style (default OpenFreeMap, keyless). Note that tile.openstreetmap.org blocks apps | Keyless default |
| `EXPO_PUBLIC_NOMINATIM_URL`, `EXPO_PUBLIC_OVERPASS_URL` | City search and live places (defaults: the public OSM servers) | Keyless defaults |
| `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | [Shared city cache](#shared-city-cache) | Each device loads cities itself |
| `EXPO_PUBLIC_LIVE_RADIUS_METERS` | How far from the center to look for places (default 3500) | Default |

Expo bundles `EXPO_PUBLIC_*` values into the app, so only use free or restricted keys.

## What is placeholder data

- **Live cities** are not placeholder data, but they are unverified. They are only as complete as OpenStreetMap is for that city. Visit lengths and costs are estimates by type of place, many places have no readable opening hours, and no neighborhood safety guidance exists for them ("Caution unknown").
- **Everything in `src/data/seed/`.** Lisbon (29 attractions, 6 neighborhoods) and Key West (27 attractions, 6 neighborhoods). Hours, prices and seasonal notes are from general knowledge, not checked against official sites. Some places change hours seasonally or close for works (for example Belém Tower has had restoration closures).
- **Neighborhood polygons** are rough hand-drawn shapes, good enough for "which area is this in?" but not exact boundaries.
- **Neighborhood statuses**: the cited pages were opened on 2026-12-09; "recommended" vs "fine" is a curator call based on how many sights an area has, since none of the sources rank areas.
- **Seed cities have no photos.** Their cards use category emoji and colors.
- **Travel times** are estimates (straight line x 1.3) until street routes load; transit rides are timed per vehicle type, not from timetables, and taxi hops are estimates. Street walking times come from the routing server's foot profile and don't allow for hills, crossings or crowds.
- **Destination preset points** (airports, cruise terminals, stations) are approximate coordinates.
- **Photos** exist only for live-city places with a Wikipedia lead image. The seed cities have none yet.

## Out of scope for the MVP

Accounts and cloud sync, booking/tickets, affiliate links, group sharing, multiple languages, post-visit ratings. The types and source interfaces leave room for these.
