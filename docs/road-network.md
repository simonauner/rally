# Roads first, the stage as a route over them

Design, December 2026. Phases 1 and 2 are built; phase 3 (own stages) is open.

## Why

Before this change the stage's spline is the world. Everything else hangs off it:

- the stage spline (`Stage` in `src/physics/stage.ts`) carries a width and a surface per point, and gives every point near it its
  height, ditch and terrain;
- every other road is a `spur`: the map way cut where the route meets it, as a stub of 80 m (`pipeline.py`, `parts` step), with a
  width and a surface from `ROADSIDE` (`roadside.py`);
- `ROADSIDE.roads` carry those stubs on out to 300 m, for graphics only;
- `ROADSIDE.behind` is one more spur behind the start;
- `spurThrough` lets the tarmac win where two paved spurs start at the same point.

So a main road that the stage leaves at a junction is cut in two. One half is the stage's stretch: stage widths, no markings. The
other half is a spur, with its own width, markings and barrier. Grinsbol shows the problem. In the map, S 668 is one way (OSM
715905126, tertiary, asphalt), and the gravel road (86572616, unclassified) ends at one of its nodes. In the game, the stage's
asphalt ends square at the gravel, and S 668 straight on is a separate marked stub behind a barrier. Each patch so far
(`spurThrough`, `behind`, paved spurs that carry on) has bent the map to fit the stage.

## Principle

1. **Roads come from the map, whole.** Every way within reach of the stage keeps its own width, surface and class. It is not cut
   where the route meets it, and it is not moved to meet the route.
2. **The higher road runs through a junction.** The lower road ends at its edge.
3. **The stage is a route over these roads.** It never shapes them.
4. **Closures follow from the two.** Wherever a road leaves the route's road, it is closed there.

## Model

### Data: `ways` per part

```ts
interface Way {
  points: { x: number; z: number }[]; // every map node, in the part's frame
  width: number;                      // m
  surface: 'a' | 'g';
  rank: number;                       // from highway=: trunk 6, primary 5, secondary 4, tertiary 3, unclassified/residential/road 2, service 1, track 0
}
```

- A part's `ways` are the map's roads within `ROAD_FAR` (300 m) of its route, and also the ways the route itself runs on.
- Like `ROADSIDE.roads` today, a way is chained straight on through junctions while the same `ref` or class carries on. That makes
  S 668 one way through Grinsbol's junction.
- `ways` replace `part.spurs`, `ROADSIDE.roads`, `behind`, `behindWidth`, `behindSurface`, `spurWidths` and `spurSurfaces`.
  Houses and turning places stay as they are.
- At load each way is smoothed (`smoothLine`): a moving average along its length, over ±25 m for asphalt (`WAY_SMOOTH_PAVED`) and
  ±8 m otherwise (`WAY_SMOOTH`), with a point every 2 m (`WAY_STEP`). The map's nodes zig-zag by a few metres where a road is
  straight, and a curve through them would keep that. The window shrinks toward the ends, which stay where the map has them.
- A way that the map ends within `WAY_REACH` m of the route's road is carried on to the route's centre line, so it meets it.

### The route

The route stays the stage's centre line (`road` in the stage files). It already runs over the map: `route.json` is a chain of OSM
nodes, except on the stretches redrawn from the laser scan where the map has no road ("traced" stretches).

- On a way, the route's surface and width per point are the way's, taken at load. A gap of up to 40 m (`WAY_TURN`) between two
  stretches along ways takes the surface of the road the route turns onto. The route still widens to 8 m in tight corners.
- **Where the route runs along a way, they are one road.** At load, each way point is classed against the route: off it, along it
  (on its road and heading the same way), or across it.
  - A point up to 8 m (`WAY_BESIDE`) outside the route's road and heading within 14° of it (`WAY_PARALLEL`) is along too, if it is
    part of a run of at least 40 m (`WAY_BESIDE_RUN`): the map and the route can lie a few metres apart on the same road.
  - A gap of up to 60 m (`WAY_GAP`) between along points, all within 16 m of the route (`WAY_GAP_OFF`), is along as well.
  - Along points are moved onto the route's centre line (`wayAlong` keeps the stretches). Where a way leaves the route, its end
    points are unsnapped back to the map while they lie further out than the run's usual offset plus 1.5 m (`WAY_SAME`), up to
    40 m in. Beyond each end the way is eased from the route back to the map over 40 m (`WAY_TURN`), so it does not step.
  - Physics leaves an along stretch to the route. Rendering draws it along the route's line, so there is never a second road
    beside the first.
- A traced stretch has no way under it. There, the route is the road, as it is today.

### Junctions

A junction is where two ways share a map node, or where the route turns from one way onto another.

- **The through road** is the one with the higher rank. A tie goes to paved over gravel, then to the wider road, then to the
  straighter one.
- On the through road's width, its surface wins. This generalises today's `spurThrough` from "two paved spurs at one point" to any
  way, and to the route.
- The lower road ends at the through road's edge. Its mouth flares with a corner radius about its own width, in its own surface.
  The flare covers the inside of the corner where the route's line rounds the turn (as today, every 5 m round the map's corner).
  The car therefore stays on road, and the main road's edge stays straight.

### Physics

- **Road lookup.** `withSpurs` becomes `withWays`: the same projection rule, with ways in place of spurs. The ways are indexed in
  `CELL`-sized grid cells (ways are long, so bounding boxes per way would not help). Ways beyond `STAGE_CORRIDOR` are left out of
  physics, because the corridor wall keeps the car off them.
- **Heights.** The route keeps its heights (`elev.json`, the capped gradient, the fine ground's lift and tilt). A way off the route
  has the ground under its middle, averaged over ±12 m along it (`WAY_BED_SMOOTH`): level across and smooth along, as a built
  road is, instead of every bump of the scan. It is eased into the ground beside it over 3 m (`WAY_BED_EDGE`), and from the
  route's road edge over as much, so the route keeps its own height. A test checks the step.
- **Ditches and banks** come from the nearest road, as they do now with spurs.

### Closures

Each stretch of a way that is off the route and touches the route's road gets one closure:

- a barrier where the stretch clears the route's road by 2 m and both of the barrier's ends lie off it, square to the route's edge;
- where the route turns more than 0.5 radians and the side road continues within 0.7 radians of the incoming direction,
  a barrier square across the side road with bales in front. The turn is measured from 15 m before to 15 m after the
  junction. The side road's direction is measured towards a point 80 m out or its end if shorter.

A stretch that touches the route at both ends and is shorter than 30 m (`WAY_LOOP`) is a stub of a road the route rounds a
corner on, and gets none. Nor does a stretch that never gets clear of the route's road.

This one rule covers every case:

- a T junction off the route;
- a crossing, which has two stretches and so two closures;
- the main road straight on where the stage turns off (Grinsbol);
- the road behind the start, so the `behind` special case goes away;
- the road on past the finish where the runout leaves it.

A way that the route leaves and later rejoins is closed at each end where it touches the route. A road that runs beside the route
inside the corridor without meeting it gets no closure (see open question 2).

### Rendering

- **Paved ways.** Inside the corridor `buildPavedWays` draws them with straight edges. Lines go by width: a dashed centre line
  through junctions, edge lines broken at mouths, and a gravel edge. Beyond the corridor `buildRibbons` carries the road on to
  the horizon, with the same lines, dashed in step with those inside.
  - The route's paved stretches are drawn by the same ribbon. S 668 therefore looks the same before and after the Grinsbol
    junction, and its centre line runs on past the mouth.
- **Gravel ways.** They are ground colour inside the corridor, through `roadAt` as spurs are now, and `buildRibbons` beyond it.
- **Winter.** Snow, as now.

### Data generation

- **`roadside.py`** writes `ways` per part, in place of `roads`, `behind`, `spurWidths` and `spurSurfaces`.
  - Width: by type, or for paved roads from the laser scan, as `spur_width` measures it now, but over the whole way.
  - Surface: by `widths.py`'s rules.
  - Rank: from `highway=`.
  - Chaining: as `roads` are chained now.
- **`pipeline.py`'s `parts` step** and `gen_ts.py` no longer write spurs.
- **Existing stage files.** Their `spurs:` arrays are removed. Everything else stays byte for byte: route lines, heights and
  lengths. The route's surface and width come from the ways at load instead.
- **Own stages (`src/custom/`).** For now `protocol.ts` turns a saved stage's spurs and onward roads into ways (`spursToWays`: two
  paved spurs from one point become one through way), so nothing saved breaks. Phase 3 has `make.ts` and `roadside.ts` write
  ways directly.

## Tests

1. **The route follows the network** (`tests/stageWorker.ts`). Over 60 % of each real stage runs along a way; the check lists the
   stretches of 100 m or more off them, so the traced stretches stay visible. Bäck, Bygdsiljum and Vännäs have long stretches
   redrawn from the laser scan where the map's road lies elsewhere.
2. **Ways are the map.** Every map point more than 40 m (`WAY_NEAR`) from the route's road lies within 5 m (`WAY_MOVED`) of its way
   in the game; nearer the route the way is snapped and eased onto it.
3. **Grinsbol.**
   - Along S 668's centre line through the junction, `surfaceAt` is asphalt all the way, the width stays the same, and the height
     has no step over 5 cm in 1 m.
   - The gravel road's surface starts at S 668's edge.
4. **Junction priority, on fixtures (`tests/stages.ts`):**
   - a paved through way with a gravel way ending at it;
   - a crossing;
   - a route that turns off a paved way.
5. **Closures.** Each closure lies off the route's road, and the closed road has its own surface beyond it.
6. **The old spur tests** are rewritten for ways: `physics.test.ts`, and `spursOf` in `custom.test.ts`.

## Versions and records

The route lines and lengths stay the same, except Grinsbol's (below). The physics changes at junction mouths, at closures and
in the widths and surfaces of paved roads, so every stage gets a minor version bump with `recordsSince` set to it: records start
again.

## Phases

Each phase is a commit series in reading order (refactor → data → behaviour → UI). Each is checked with pictures before the next
one starts.

1. **Värmskog as the pilot.**
   - `roadside.py` writes ways for Värmskog.
   - The model in `stage.ts`: ways, junction priority, closures, the spatial index.
   - Rendering.
   - Pictures of Grinsbol's junction from above and from the driver's seat.
2. **All stages.**
   - Regenerate `roadside.ts` for every stage, and remove `spurs` from the stage files.
   - Write the tests above, and run the full test set.
3. **Own stages.** The port, and conversion of stages saved in the old shape.

Spurs, `spurThrough`, `behind` and the 80 m cut are removed in phase 2, once no data uses them. No compatibility layer is kept.

## Grinsbol redrawn along the map

Grinsbol's 3.36–4.06 km had been traced from the laser scan, 5–9 m off the map's roads, which would draw each road twice. The
stretch was redrawn on the scan, and `route.json` there replaced with the shortest path over the map's nodes along that drawing
(at most 13.5 m from it). The part is now 4590 m long. The stage file splices the new stretch between the committed points, so
the rest of Grinsbol, Tollesrud and Åsterud stay unchanged; Grinsbol's forest and ground were regenerated.

## Alternative: the route as a path of way ids

The route could be stored as a path over the ways, with its line derived at load. That is purer, but:

- every stage's line would be regenerated, so lengths and versions change and records are reset;
- the traced stretches would first need ways of their own.

The route lines are already map nodes, and test 1 holds them to the network. This alternative can be built later on top of this
design.

## Decisions

1. Records are reset (`recordsSince` is the new version).
2. Roads that run beside the route inside the corridor without meeting it stay open.
3. Värmskog was the pilot, checked with pictures before the other stages.
4. The route stays the stage's spline, held to the map's roads by test 1; the path of way ids is left for later.
