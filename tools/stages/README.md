# The stage generator

The scripts that build `src/physics/real/*.ts` from the rally's stage maps or GPS tracking lines, OpenStreetMap and
Lantmäteriet's laser-scanned terrain model.
Python 3 without extra packages; `sips` (macOS) reads the map images.

The OpenStreetMap data comes from a local extract of Sweden, not from Overpass (overpass-api.de has banned us) or the
OSM API: download `sweden-latest.osm.pbf` (about 1.1 GB) from https://download.geofabrik.de/europe/sweden.html into the
geodata folder (`$RALLY_GEO`, which must be set; `$RALLY_OSM` names another file) and install
osmium-tool (`brew install osmium-tool`). `osm.py` cuts each area out of the newest `sweden-*.osm.pbf` there, about
half a minute a time; `python3 -I tools/stages/osm.py <stage>` checks it against the stage's saved `features.json`.
`src/custom/build.ts` ports the route, `widths.py`, `cap_grade.py`, `lidar.py`, `forest.py` and `landmarks.py` steps, and
`src/custom/roadside.ts` ports `roadside.py` and `src/custom/ground.ts` ports `ground.py`, for players' own stages (see
"Own stages" in the main README): change them with these scripts.

A long championship follows one real rally of one year: never fill it up with stages from another. Each road is driven once,
with no repeat passes, but a stretch the rally also drives the other way is driven that way too.

Each special stage has a folder with:

- `config.json`: map image (relative to the folder), anchor points `[px, py, lat, lon]`, start, finish,
  optional `via` points, `bbox` and `pixel_gap`, the parts `[name, from_m, to_m]` and `max_grade`.
- `route.json`: the finished route in lat/lon, where on Earth the stage lies. The `route` step cuts out any detour up a
  side road and back to the junction it left (a GPS point beside the road can pull the route there).
- `affine.json`: the transform map pixel → metres.
- `elev.json`: the height at each of the road's points (every 20 m along the route, every 5 m round a corner at a
  junction), saved so it is not fetched again: the road surface in Lantmäteriet's terrain model. Until December 2026
  the stages had EU-DEM (25 m, via OpenTopoData) here.

`maps/` (the rally's maps), `map.osm` and intermediate files are not checked in; see `.gitignore`.

## The rally's maps

Put them in `maps/` before running the `red` and `route` steps:

| Folder | File | Source |
|---|---|---|
| `maps/byg/p1.png` | page 1 as PNG | rallysweden.com, `rally-sweden-2026-ss-*.pdf` for Bygdsiljum |
| `maps/back/p1.png` | page 1 as PNG | rallysweden.com, `rally-sweden-2026-ss-*.pdf` for Bäck |
| `maps/kolksele/p1.png`, `maps/sarsjoliden/p1.png`, `maps/vannas/p1.png`, `maps/vastervik/p1.png` | page 1 as PNG, 2400 px high (`sips -Z 2400`) | rallysweden.com, `ss-11-14-kolksele-1.pdf`, `ss-10-13-sarsjoliden-1.pdf`, `ss-9-12-vannas-1.pdf`, `ss-16-17-vastervik-1.pdf` (2026) |
| `maps/royal26/stensjon.png`, `maps/royal26/lovhojden.png`, `maps/royal26/trafors.png` | crops of the 2026 overview map rendered 6000 px high (`sips -Z 6000`): 472×1244 at (86, 1801), 345×601 at (3088, 3774) and 200×430 at (3420, 4530) | https://ercroyalrally.com/wp-content/uploads/2026/04/RR26-Oversikt-200426-komprimerad.pdf |
| `maps/royal/overview2025.jpg` | the overview map | https://ercroyalrally.com/wp-content/uploads/2025/05/RROS2025_Oversiktskarta_250505-High-Res-3052x4316.jpg |

## Regenerating a stage

Rally Sweden (stage maps with GPS points), e.g. Bygdsiljum:

```sh
python3 -I tools/stages/pipeline.py tools/stages/bygdsiljum/config.json red osm fit route parts
python3 -I tools/stages/gen_ts.py tools/stages/bygdsiljum/parts.json BYGDSILJUM '<description>' > src/physics/real/bygdsiljum.ts
python3 -I tools/stages/cap_grade.py src/physics/real/bygdsiljum.ts 0.12   # snow stages: 12 %, 5 % for the first 60 m
```

Kolksele, Sarsjöliden, Vännäs and Västervik have no GPS points: their anchors are four corners of the red line,
placed by searching the shift and turn (at the 1:50 000 maps' 8.68 m per pixel; Västervik's larger page gives 12.3) that puts the most red pixels on
OSM roads, so `fit` starts close. `via` forces the route through the loop where a shorter road runs beside it,
and `pixel_gap` lets the traced gaps jump the markers drawn over the line. Stensjön, Lövhöjden and Träfors (Royal Rally
2026) are fitted the same way on crops of the 2026 overview map (about 17 m per pixel), with `line: "orange"`
for the overview map's orange stage lines.

Midnattssolsrallyt 2025 (Dremo and Älgsjötorp) have no map: `"gps": [event id, line]` in the config names the
organiser's line of the special stage on the rally's tracking map, `https://www.tulospalvelu.fi/gps/<event id>/`
(linked from raceconsulting.se's "Tracking kartor"), whose `extrafile1.txt` holds each line as dense GPS points. The `gps`
step makes that line `red.json` (1 px = 1 m) with an identity `affine.json`, start and finish are its ends, and
`bbox` replaces the anchors. The specials are the lines between the "Start SS" and "Finish SS" points; the longer lines
are the transport legs. E.g. Dremo, special stage 1 (line 1 of event 1604F):

```sh
python3 -I tools/stages/pipeline.py tools/stages/dremo/config.json gps osm route parts
python3 -I tools/stages/gen_ts.py tools/stages/dremo/parts.json DREMO '<description>' > src/physics/real/dremo.ts
```

Royal Rally (overview map without GPS points), e.g. Värmskog:

```sh
python3 -I tools/stages/royal_overview.py          # once: the colours and place names → global transform
python3 -I tools/stages/overview_local.py tools/stages/varmskog/config.json   # map.osm, affine.json, red.json
python3 -I tools/stages/pipeline.py tools/stages/varmskog/config.json route parts
python3 -I tools/stages/gen_ts.py tools/stages/varmskog/parts.json VARMSKOG '<description>' > src/physics/real/varmskog.ts
```

Running only `parts` (a new split or smoothing) needs just `route.json` and `elev.json` plus an
OSM extract for the junctions: run the `osm` step with a `bbox` around the route, or `overview_local.py`.

### Andersvattnet pilot

`andersvattnet/parts.py` predates the shared pipeline. It reads the 1 m Lantmäteriet road survey in
`elev_1m.json` (regenerated by `lidar.py` when absent). It also uses the original 20 m survey in
`elev_full.json` as a reference where the scan follows a roadside bank or goes under a bridge.
Distances in `config.json` are on the original OSM route, before smoothing. The junctions are nodes
with at least three road neighbours in the OSM tiles. Bridge positions come from the two crossings
in `landmarks.ts`, mapped back to that route. Recheck both lists if the route changes.

The generator uses 2, 5, 10 or 20 m spacing according to changes of slope and direction, proximity to
crossings and the two previously surveyed crests. The 100 m overlaps have a minimum spacing of 5 m
to keep the joins within the search window in `joint`. The stage still uses the existing 1 m terrain
for crossfall and 2 m side road sampling. It keeps the original 6 m road width.

```sh
python3 -I tools/stages/andersvattnet/parts.py
python3 -I tools/stages/gen_ts.py tools/stages/andersvattnet/parts.json ANDERSVATTNET 'Andersvattnet from Rally Sweden in four parts. The gradient is capped at 12 %, and at 5 % for the first 60 m.' > src/physics/real/andersvattnet.ts
python3 -I tools/stages/cap_grade.py src/physics/real/andersvattnet.ts 0.12
node --import tsx tools/driveAndersvattnet.ts
node --import tsx tools/driveAndersvattnet.ts --crest
```

The full run uses a Kvarn 240 GL on studs. The separate `--crest` run starts an Arashi at 8 m/s,
155 m before the crest at 3.335 km on Hösjöälven, and holds full throttle. It measures the last
20 m of approach and 42 m after the crest and rejects runs too close to the snowbank.

### Other built-in stages

After rebuilding a route or its fine ground, regenerate the metre survey from the cached terrain.
Run from the root with the original profiles file present (an empty ROAD_PROFILES object works
for a first build). The survey disables old corrections and checks the list of routes before writing.

```sh
node --import tsx tools/stages/survey.ts | python3 -I tools/stages/profiles.py
```

Each variant uses its own driven distances, including joins and reversed starts. Average five
samples across the scanned road every metre. Use the existing road as the reference for
`profile_filter.py`, retaining detail around predicted takeoffs. Use the same spacing thresholds
as Andersvattnet. Freeze starts, bridge decks, missing samples and finishes. Store only vertical
corrections in `real/profiles.ts` so they cannot move bends or change timed distances.
`roadProfile.ts` interpolates them before terrain blending and limits grades to 12% or the
original grade where already steeper. Require a sustained change of grade in both profiles
for a crest call. Predict jumps from the driven heights alone. Bump affected stage versions
to invalidate cached scenery.

### Updating generated stages

`<description>` is the first paragraph of the file's comment; take it from the existing file. After a changed
road: update `src/physics/real/lengths.ts` (the physics test prints the right value) and bump the stage's version.

## Road width

The `parts` step (and `andersvattnet/parts.py`) gives each point the width of the nearest OSM road within 8 m
(`widths.py`): tracks 6 m, unclassified and residential roads 7 m, tertiary and larger 8 m, the most common within
40 m so a crossing road doesn't widen one point, and at least 8 m in tight corners and 20 m either side of them. The
laser scan measures the real roads narrower (tracks about 5 m, the others about 6 m), so the types only set the order.

## Laser heights and redrawing a route

`lidar.py` reads Lantmäteriet's terrain model (Markhöjdmodell: laser-scanned ground on a 1 m grid, CC BY 4.0), which
needs a free order of the product on Geotorget and its login as `LM_USER` and `LM_PASS` in the environment. The
`parts` step uses it when `elev.json` is missing or doesn't match the route: at each point it looks for the road
surface within 10 m of the line (the flattest, most level 5 m, raised over the ditches) and takes its height.

To check a stage against the road the scan shows, and redraw it where it is wrong:

```sh
python3 -I tools/stages/lidar.py tools/stages/bygdsiljum/config.json sheet sheet.png    # one crop per km
python3 -I tools/stages/lidar.py tools/stages/bygdsiljum/config.json box S W N E box.png  # 1 m hillshade to draw on
python3 -I tools/stages/lidar.py tools/stages/bygdsiljum/config.json trace box.png S W N E # the drawn line into route.json
```

The user marks the roads they can see, not the route: they need not know the rally's map. The one who redraws picks which of
the marked roads the stage takes, keeps its shape and length as close as they allow, and never takes a shortcut that cuts out
part of it. Show the result, and ask only about a real choice between roads.

Draw the new road on the box picture in bright green, from where it leaves the route to where it joins it again
(a box that holds both). `trace` follows the shortest green path between those two places and replaces the route
there: dead ends and loose pieces are left out, gaps of up to 3 px are bridged, and OSM road nodes within 6 m of the
line join it so the junctions are found. Several green pieces that each meet the route twice are ambiguous; then
keep only the one that is meant. Then run `parts` (with the `osm` step first if there is no `map.osm`), re-split
`parts` in the config if the length changed, `gen_ts.py`, `cap_grade.py` where the stage has a cap, `forest.py` and
`landmarks.py` for the stage. Only the parts whose road changed need their forest and landmarks replaced in the
generated files. Redrawn this way, where the route traced from the rally's map ran where the scan shows no road:
Bygdsiljum's last 2.3 km (along new forest roads), and Bäck's stretches over a lake and fields (along the roads beside
them; the rally may have used winter roads there), and Vännäs's stretch through the forest at the start (along the
track beside it).

## Landmarks

`landmarks.py` takes the OSM objects around each route (fields, farms and houses, lakes, power lines,
streams and named crests) into `<stage>/features.json` in the geodata folder, once, and writes them as spans along
the road. The file has hand edits, such as the lake on Kärrsätter that ends before the corner beside it, so compare
the output with it and keep them:

```sh
python3 -I tools/stages/landmarks.py > src/physics/real/landmarks.ts
```

## Maps from the air

`maps.py` cuts the land around each stage out of the extract of Sweden into `src/assets/map-<stage>.json`, and writes
where each map lies to `src/stageMaps.ts`. Run it for a new stage, or one whose road has moved (a stage's name or its
folder; all of them without either):

```sh
python3 -I tools/stages/maps.py "Södra Hulteby"
```

## Houses and the roads beyond the wall

`footprints.py [stages...]` finds the buildings OpenStreetMap lacks, in Microsoft's open footprints, and writes them to
`<stage>/houses.json`, which `roadside.py` and `house_ids.py` add to the map's. Bump the minor `version` of the stages that
change, keeping `recordsSince`, and drive them (`npm run test:stages`): a house near the road can be hit.

`roadside.py` places the real buildings beside each part, out to 220 m, as their smallest rectangles: where they stand,
which way they face and how big they are. A part without buildings on the map keeps the made-up farm houses. Where a
crossing road ends, it also takes the road on the map that carries on from there, out to 300 m, straight on through
junctions but not into driveways; the renderer draws these beyond the corridor's wall, so the crossing roads seem to
go on. The turning places on the map (`highway=turning_circle` or `turning_loop`) that lie on the part's road become
`turns`, where the game widens the road into a round pad. Each crossing road (spur) gets the width and surface of
the map road it runs along (`widths.py`), a paved one as wide as the laser scan's flat top plus 1 m where that is
wider (`lidar.py`'s `road_width`, with the Lantmäteriet login as `lidar.py`), so a tarmac main road across a stage is
drawn as one. Each part's objects
are placed by fitting `route.json` onto the part's road in `src/physics/real/`.

```sh
python3 -I tools/stages/roadside.py > src/physics/real/roadside.ts
```

It reads the map data from the geodata folder (`$RALLY_GEO`), not from the stage
folders: `<stage>/map.osm` where the `osm` step left one, else what was saved there before (`roadside.json`, or
`tile_*.osm` from the OSM API), else the buildings and roads around the route from the extract, saved as
`roadside.json`. Keep the saved files, so the houses keep coming from the same data.

## The ground beside the road

`ground.py` takes the real ground from Lantmäteriet's terrain model for each part, in the part's frame (fitted as for
the houses): every 5 m out to 50 m from the road, where the cars drive, and every 20 m out to 260 m, as far as one
sees, each value the mean of the 1 m pixels over the cell. It also takes every 1 m out to 13 m, in 2 cm steps, so the
real ditches and banks show: the game lays the road on it as a smooth plane, moves it across where the map's road runs a
few metres off the scanned one (up to 5 m; more needs the stage redrawn), and draws its edges sharp (`buildFineEdge` in
`src/render/stage.ts`). On the winter stages the snowbanks lie on top, and the ground under them is filled up to the
road's height, as a plough fills the ditch. Beyond 260 m, and on parts without the data, the game makes up banks and
hills, and a ditch.

It also follows each river and named stream that crosses the road (the bridges of `landmarks.py`, from the same
`features.json`) along the map's line, on through the ways it is split into, out to 260 m from the road, and takes the
water's level from the model: the lowest pixel within 3 m of the line, never rising downstream. The game digs the
channel along it and lays the water in it (`Stage.courses`), and moves the bridge to where the line crosses its road.

```sh
LM_USER=… LM_PASS=… python3 -I tools/stages/ground.py [stages...]
python3 -I tools/stages/ground.py --streams [stages...]   # only the streams, into the files as they are (seconds, not minutes)
```

It writes `src/physics/real/ground/<stage>.ts`, one per stage folder, which the game fetches when it builds a stage
with those parts, and `src/physics/real/ground.ts`, which says which file holds each part.

The model's blocks are kept in `$RALLY_GEO/dtm`, about 1 MB each; without the login it
uses only the blocks already there, and leaves out a grid that lacks more than 5 % of its cells.

### Far land

`farland.py` makes the land beyond that ground, out to 3.2 km from the road, for the stages in its `FAR`: those whose skyline shows (Stor-Jangen,
Grinsbol, Önskanäs, Ämten, Västerbäck and Ytterkolksele; why Stor-Jangen first: `docs/geo-pilot.md`) and the other parts of the long stages through them (Tollesrud, Åsterud, Larssäter, Södra Hulteby, Lindås and Lungsund): the ground's height and the forest's on it every 40 m,
from the same model, the forest maps on disk and OpenStreetMap. Only the cells the road has a line of sight to are kept. It writes `src/render/farland/<file>.ts`, which only
the stages through that part load, and which is looks only: nothing in `src/physics/` reads it.

```sh
python3 -I tools/stages/farland.py    # from the geodata folder; with --fetch, LM_USER and LM_PASS it fetches the 32 m tiles that are missing
```

Name the parts to make only those. A new part's file also goes into `FILES` in `src/render/farLand.ts`.

A long stage has the far land of the parts it is made of, each in its place, but only if all of them have it: the thin haze over far land would show an
empty edge round a part without. Each file holds what is seen from its own part's road, and `npm run test:farland` checks that no holes show from the others'.

### Wind turbines and masts

`turbines.py` places the real wind turbines (OpenStreetMap, with their hub height and rotor diameter) and masts (with their height) within 2.5 km of the road on
the stages in its `STAGES`, for looks only. It writes `src/render/turbineSites.ts`, which `src/render/turbines.ts` draws. So far
Stensjön has turbines and Vännäs a mast: on the other stages the nearest turbines stand 3 km off, and the masts have no height on the map
or stand as far.

```sh
python3 -I tools/stages/turbines.py    # from the geodata folder, no network
```

## Forest density

`forest.py` samples the crown cover (the vegetation ratio in Skogsstyrelsen's and SLU's Skogliga grunddata, from
Lantmäteriet's laser scanning, 10 m cells) every 40 m along each route, out to 250 m on both sides, and the height
of the tallest trees on each side (P95, the 95th percentile of the laser returns' heights). It reads only
the tiles it needs from SLU's national GeoTIFF with HTTP range requests and keeps them in `<stage>/sgd/`. A part
with more than a fifth of its samples outside the scanned area is left out and gets the game's noise instead.
From SLU Skogskarta 2018 (each species' share of the timber volume, 12.5 m cells) it also takes the shares of
broadleaved trees (birch, other broadleaves, oak, beech) and of pines (Scots and lodgepole) on each side; the rest are
spruces; those maps
are stored in 20-row strips across all of Sweden, so a stage downloads a few hundred MB once.

```sh
python3 -I tools/stages/forest.py > src/physics/real/forest.ts
```

For all built-in routes tree placement and rendering share a finer strip of the same rasters. Every 20 m it stores
cover, P95, broadleaf and pine shares at 10, 30, 50 and 70 m on each side. Missing cells fall back to
the regular forest data. Reversed routes mirror the distance and swap sides. Whole stages reuse the
individual strips at the same offsets as the road joins. When regenerating, bump affected stage versions for collisions and the stands key in
`src/render/groundCache.ts` when regenerating it.

```sh
python3 -I tools/stages/forest.py --stands > src/physics/real/standData.ts
```

For the roadside strip, set `RALLY_GEO` to the populated geodata cache. Regenerate with

```sh
python3 -I tools/stages/forest.py --roadside > src/physics/real/forestRoadside.ts
```

The 10 m rows sample the native SGD2 cells at 10, 20, 30 and 40 m on each side. Each pair
encodes Vegkvot in steps of two percentage points and P95 in steps of 0.6 m, capped at 30 m.
Both characters start at ASCII 40. A missing pair (`!!`) retains the broader stand estimate.
Zero cover is valid. Weight height by cover to keep tall trees beside openings. Species and the
50–90 m transition to the outer forest still use the 20 m strip. Bump stage versions and the
stands cache key together when replacing collision data.

To inspect stand boundaries, set `RALLY_GEO` to the geodata cache and run
`python3 -I tools/stages/forest.py --audit varmskog back > forest.csv` outside the data generation
pipeline. Omit the route names for all routes. This mode only reads existing SGD2 tiles. It samples
every 10 m at signed distances of 10, 20, 30 and 40 m from the road centre (positive on the left).
Each row compares a native cell with the 3 × 3 mean before quantization and interpolation. Empty
fields indicate missing values. Zero is retained. A missing tile layout requires populating the cache
first. Consecutive samples may share a pixel, and parts can overlap. Do not interpret the rows as
independent trees or as a measurement of visibility at driver height.

### Roadside crown patches

Use [Skogsstyrelsen's distribution service](https://www.skogsstyrelsen.se/e-tjanster-och-kartor/karttjanster/geodatatjanster/ftp/)
for the 1 m Laserdata skog tree-height raster. Keep the second survey's metadata in
`$RALLY_GEO/tradhojd/TradhojdMetadata_Omdrev2.gpkg` and the MRF, IDX and LRC files together under
`$RALLY_GEO/tradhojd/<year>/<grid>/`. The loader checks the grid bounds and block ID. The flight
date in the metadata takes precedence over the year in the filename. The generator needs the
route map caches, the existing species strips, Node 24 and the offline LERC decoder (4.3.2).
Install the decoder outside the game and expose its node_modules through NODE_PATH.

```sh
node tools/stages/canopy.test.cjs
node tools/stages/canopy.cjs > canopy.tmp && mv canopy.tmp src/physics/real/canopy.ts
```

The Python step projects the route into SWEREF 99 TM, retaining game distances, and bounds
the mapped roofs. The compiler reads only the needed full-resolution pages. It takes 3 × 3
neighbourhoods every 2 m at offsets of 6, 8, 10, 12 and 14 m on either side. The outer strip
uses 5 × 5 neighbourhoods every 5 m at 17.5 through 37.5 m. The road clearance and other
exclusion zones still apply. The model estimates crown patches, not the coordinates of surveyed trunks.

Zero can indicate a missing return. With too few positive returns the game uses the older
10 m survey. With enough returns but no group at least 1.2 m above ground, the cell stays open.
For groups, the upper sample quantile gives the crown height. The growth estimate counts
seasons through 2026, interpolating the flight season from May through August. The assumed
peak annual increments are 0.32 m for spruce, 0.36 m for pine and 0.45 m for broadleaves,
mixed by local volume share. They taper for very young or tall trees. Total growth is capped
at 4 m. These are visual approximations. The model cannot infer later felling or planting.

Each strip row contains five cells left and five right. `!` means insufficient data and `$`
means a gap. Subtract 40 from any other character code. The quotient by 21 gives the cover
class and the remainder indexes the height in metres (2–12 in unit steps, then 14–32 in
steps of two). The transition back to the 10 m survey spans 35–40 m. Only these compact
strings ship in the game. Update stage versions and the ground cache key when regenerating them.



With the current `route.json`, `elev.json` and the OSM extracts from November 2026 the scripts produce exactly the
checked-in files. A new OSM extract can give different junctions or a different route.
