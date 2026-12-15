# galli (prototype)

**Work from a café. Not alone.** See which cafés in east Bengaluru (AECS Layout, Marathahalli, Brookefield, Whitefield, plus Indiranagar) people are working from right now, what each table is talking about, and walk over in 3D to pull up a chair.

How it differs from People of Bengaluru (also shown on the intro screen):

| | People of Bengaluru | galli |
|---|---|---|
| You find | People who've signed up | Cafés with people working there now |
| It lasts | A profile stays up | A check-in ends in a few hours |
| You choose by | Who someone is | Who's at the table: which companies, what they're talking about |
| Then you | Say hi on the map | Walk over and pull up a chair |
| Where | Koramangala, HSR, Whitefield | AECS Layout, Marathahalli, Brookefield, Whitefield, on their real streets |

- **Streets and buildings** come from OpenStreetMap: lane counts, one-ways, traffic signals, zebra crossings and bus stops where they're mapped. Main-road junctions get working signals (traffic stops on red, India drives on the left), plus raised footpaths, street lamps (lit after dark, along with a random mix of windows and open shopfronts, vehicles' headlights and tail lights, and phones (a third of walkers look at one as they go, and people at cafés pick theirs up now and then), the laptops most people open on café tables, and the festoon bulbs strung along each café's awning, which light the people at its tables: day and night follow the time in Bengaluru, or add `?hour=21` to the address to see another time), cars, autos, buses, and shop signboards with the real names.
- **Cafés** are OpenStreetMap cafés, coworking spaces, bakeries, and tea and coffee shops. Each gets an awning and outdoor tables.
- **On my way.** From a café's sheet, tell the table you're coming and roughly when (5–30 min). Your name shows under "On the way" in the sheet, and the café's pin counts you. It clears when you check in, or 15 minutes after the time you gave. Everyone on the way also appears in 3D, walking along the footpath towards the café from as far out as their arrival time puts them, and takes a free stool at one of its tables when they get there (or stands by the front if every stool is taken). After a while they stand up and walk off down the street, and new people drop by now and then, so cafés fill and empty. Checked-in people sit at the tables and leave when their check-in ends. People on foot don't walk through each other: they step aside (keeping left for someone coming the other way), fall in behind someone slower, and walk round you. You can't walk through them either. They walk on the café's side of the street, and cross a main road on the zebra at the signals (walking along the kerb to it if their way crosses nearby), waiting at the kerb for the green man: every road leaving a signalled junction has a zebra crossing, a stop line that drivers wait behind, and a pedestrian light on each kerb (red standing man, green walking man that flashes for its last 5 seconds), in step with the traffic lights. Where OpenStreetMap maps one big junction as several signals close together (like Whitefield's main junction), it's treated as one junction: zebras sit on every road leaving it, lined up across both halves of a divided road, and people walk round its corners and over its zebras instead of cutting through the middle. Divided roads have a raised median between their two halves, planted with shrubs, pink bougainvillea and slim young trees, with double-armed street lamps down the middle (kept low near the crossings so drivers and people waiting can see each other), with a paved island where the zebras cross it: people who can't get all the way over before the green man ends wait on the island for the next one. Drivers wait behind a zebra while anyone is still on it, even after their light turns green, and people who are still crossing when the light changes hurry. At other roads they wait for a gap in the traffic, then cross briskly; drivers stop for anyone in the road, you included. Press E near someone to say hi: you turn to each other, they wave back, then their card opens.
- **People** are realistic, motion-captured humans from Microsoft Rocketbox (MIT licence). They idle, look around, talk with their hands, turn to face you, and wave.
- **Accounts and profiles** use Supabase. Until it's connected, galli runs in demo mode.

## Run it

```
python3 tools/serve.py
```

Then open http://localhost:5180. You need internet for Three.js and the Supabase library, which load from a CDN.

**Controls:**
- WASD or the arrow keys to walk, Shift to jog, drag to look around.
- **F** for the café list, click a ☕ pin for who's there, **E** to say hi, **M** to switch area.
- On a phone you get a joystick instead.

## Go live with real accounts

Follow [SUPABASE_SETUP.md](SUPABASE_SETUP.md). It takes about 10 minutes:
1. Create a project.
2. Run `supabase/schema.sql`.
3. Paste the project URL and anon key into `public/config.js`.

## Files

| Path | What it is |
|---|---|
| `public/main.js` | 3D world, movement, camera, people, café pins and sheets, check-in, login and profile UI |
| `public/street.js` | Footpaths, medians and crossing islands, lane markings, zebra crossings, traffic signals, lamps, bus stops, signboards, café fronts, traffic |
| `public/look.js` | galli's house style: painted sky, one colour palette, flat drawn surfaces, Bengaluru facades (sunshades, balconies, shutters, glass), round low-poly trees, soil |
| `public/vehicles.js` | Cars, autos, BMTC buses, parked scooters |
| `public/examples.js` | Example check-ins (invented names, companies and topics, always labelled EXAMPLE) |
| `public/humans.js` | Loads Rocketbox avatars, applies textures, blends idle/walk/run, plays gestures |
| `public/db.js` | Supabase (login, profiles, check-ins, waves, live updates), with a demo-mode fallback |
| `public/areas.js` | The list of areas |
| `public/areas/*.json` | Generated map data, one file per area |
| `public/humans/` | 22 avatars (`f1`–`f10`, `m1`–`m12`) with shrunk textures, plus 6 animations each for men and women. `f6`–`f10` and `m6`–`m12` were picked to look like a Bengaluru crowd and appear most often |
| `supabase/schema.sql` | Profiles, check-ins, waves: row-level security, expiry, rate limit, realtime |
| `tools/fetch_area.sh` | Downloads an area from OpenStreetMap |
| `tools/build_map.py` | Turns that download into `public/areas/<id>.json` |
| `tools/pack_avatars.sh` | Rebuilds `public/humans` from a Rocketbox download |
| `tools/serve.py` | Dev server that never serves stale files |

`raw/` holds the original downloads (about 830 MB). The app doesn't need it, so don't deploy it.

## Add another area or city

```
tools/fetch_area.sh koramangala 12.9352 77.6245
python3 tools/build_map.py raw/v2/koramangala.json public/areas/koramangala.json "Koramangala" 12.9352 77.6245
```

Then:
1. Add the area to `AREAS` in `public/areas.js`.
2. Add its id to both `area in (...)` checks (profiles and checkins) in `supabase/schema.sql`, and re-run that SQL.

Other cities work the same way. Each area is about 1.2 km square.

## Credits and licences

- galli's own code: MIT licence (see `LICENSE`). Reuse it freely; keep the copyright notice. The third-party material below keeps its own licence.
- Map data © OpenStreetMap contributors, ODbL. Keep the on-screen credit.
- Avatars and animations: Microsoft Rocketbox, MIT licence © Microsoft. Keep the credit. Its licence text is in `public/humans/LICENSE-Rocketbox.txt`.
- Look: galli's own hand-made style. Every surface, the sky and the trees are drawn in code; no photo textures. People are cel-shaded to match.

## Known gaps

- The animations are 26 MB of FBX. Converting them to compact glTF would make the first load much faster on phones.
- There are 22 body models, most recoloured into many outfits. Rocketbox's faces still lean Western; a few more South Asian faces would need custom head textures.
- The 3D buildings are generic boxes. Real landmarks would need modelling.
- OpenStreetMap lists few cafés out east (Marathahalli has one true café), so bakeries and chai shops count too. Letting people add a missing café would fix that.
- Traffic follows single roads; it doesn't turn at junctions.

## Deploying

The live site is https://galli-blr.netlify.app. Netlify publishes `public/` from this repository's `main` branch: push to `main` and it goes live in under a minute. Nothing needs building.
