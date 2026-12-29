# Map inventory: farms, fields and forest (MIL-01)

What the map says about the land beside the stages, what of it reaches the game, and what MIL-02 to MIL-05 can build
on. Decision document, December 2026, taken at `5d8a299`. No code was changed.

## Decisions

1. **Pilot: Ytterkolksele** (autumn), with **Pengfors–Mjösjö** as its winter twin: the same road and 29 buildings, at the
   same distance along it for the first 5.3 km. Beyond 2150 m the twin lacks fields the pilot has (see Faults found).
   No mapped building is on both a summer and a winter stage, so the summer check is Södra Hulteby.
2. **The key is the OpenStreetMap object**, `way/<id>` or `relation/<id>`. It is not in the stage files, and no key made
   from what they hold today recognises a place across stages. Add it in a file beside them (below), without regenerating them.
3. **The map does not say what a building looks like.** No building near a stage has a roof shape, material, colour or
   height. Facades and roofs in MIL-02 are interpretation, chosen from size and key.
4. **The map supports no combine harvester.** Four field stretches have a crop, and it is grass or forage. MIL-03 can
   place a tractor or neutral equipment.
5. **For the user to decide:** hay meadow or harvested field is a coin toss today, and changes with the driving
   direction. Putting it right moves bales, which the car can hit. MIL-04 may not do that on its own.

## What the map has

116 stage parts, 58 of them with buildings. An object in two parts is counted once.

| Tag | On how many | Values |
|---|---|---|
| `building` | 646 of 646 drawn buildings | `yes` 596, `house` 39, `residential` 5, `garage` 3, `barn` 1, `farm_auxiliary` 1, `greenhouse` 1 |
| `building:levels` | 2 | `2` |
| `roof:shape`, `roof:material`, `roof:colour`, `building:material`, `building:colour`, `height` | 0 | |
| Footprint | 646 | 105 fill less than 90 % of their rectangle (L-shaped and the like) |
| Field stretches (`LANDMARKS`, kind `field`) | 309; 301 lie on a mapped field | `farmland` 280, `meadow` 16, `grassland` 3, `grass` 2 |
| `crop` | 4 stretches, all on Sanda | `forage` 3, `grass` 1 |
| Forest areas by the road | 258 | `leaf_type` on 8 (`mixed` 6, `needleleaved` 2) |

Forest needs no more tags: density, tree height and the shares of pine and broadleaved trees come from laser and
satellite data (`forest.ts`).

## What survives, and what is drawn

| | Kept in the stage files | Lost | Drawn now |
|---|---|---|---|
| Building | `ROADSIDE.houses`: centre, turn, half length and depth of the smallest rectangle, kind | id, tags, true outline | One red box with white corners and a gable roof. Kind 0: windows and a door. 1: barn door, grey roof. 2: low shed |
| Farm | `LANDMARKS` `farm`: a stretch on one side, from farmyards, residential land or a house within 45 m | id, outline, which houses belong together | Mown grass colour, no trees |
| Field | `LANDMARKS` `field`: a stretch on one side | id, outline, farmland or meadow, crop | Fence along the whole stretch; bales, or tall grass (`isMeadow`) |
| Forest | `FOREST` every 40 m | area ids | Spruce, pine and birch by those shares |

- **The kind is mostly a guess.** 171 of the 193 "barns" are `building=yes`, made barns by being over 260 m² or more than
  2.3 times as long as deep. Treat it as size, not use.
- **Outlines of fields exist only in `src/assets/map-*.json`**, for the menu's aerial picture, rounded to 1/2000 of the
  stage's length. Farmland there has a number from its OSM id (`crops`); meadows have none.
- **Already there, so do not add again:** fences on every field stretch, bales on the harvested ones (also in snow),
  hand-placed bales, rocks and stumps (`hazards.ts`), bales across closed roads, and nearly all mapped houses within 220 m
  (44 are left out, nearly all because they would stand in the road or its verge).
  Ytterkolksele has 29 buildings, 1025 fence sections and 71 bales.

### Collisions

- Buildings: hidden posts every metre round the rectangle, only where a corner is within 46 m of the road. They follow
  `x, z, yaw, hl, hd`. The look can change freely inside that rectangle; an L-shape would leave invisible walls.
- Fences have a post per section; bales are pushed. Both are placed by `Stage.placeProps` from `LANDMARKS`, the bales
  with one random sequence for the whole stage. One more draw from it moves every later bale, so new objects must
  never use it.

## The pilot

| Place on Ytterkolksele | What is there |
|---|---|
| Farm A, 1418–1582 m, both sides | 11 buildings around the road, 20–111 m from it, plus one at 92 m. Largest 41 × 37 m |
| Farm B, 1713–1727 m, right | 2 buildings, 35–46 m |
| Farm C, 1955–1986 m, both sides | 5 buildings, 34–97 m |
| Meadows, 1570–2140 m | Five hay meadows between the farms |
| Field, 30–500 m, right | `way/660796754`, farmland, 3.9 ha. Use this one: it is a field on the winter twin too |
| Largest field, 4910–5270 m, right | `relation/22426478`, farmland, 8.2 ha. Autumn only: the twin has forest rules there |
| Forest, about 3000 m, both sides | `relation/21841388`, no leaf type |

That is three farm groups within 100 m of the road. Grouping is by distance between buildings; the map draws no
farmyard round them.

Other places to check against: **Södra Hulteby** is the same road as Norenberg–Sten the other way (18 shared
buildings, both summer). **Klickesta** and **Knutsberg** pass the same large farm in opposite directions (15 shared).
**Broby** and Broby baklänges show the field fault best, but have no farm group within 80 m.

### Objects

Views: prefix `http://localhost:5173/?webgl&car=Hoshi&`. The weather is drawn at random, so add the same `vader` to both pictures
of a comparison. The pictures were looked at in WebGPU (without `webgl`), except farm B's.

| Object | Now | Safe improvement | Fallback | Reference view |
|---|---|---|---|---|
| `way/969865685`, `686`, `688`, `689` (farm A, `yes`, 12–15 × 10–12 m) | Red house, identical | One of three house looks by key, shared colours in the farm | Today's red house | `etapp=Ytterkolksele&at=1440&cam=0,3,-8,0,2,60` |
| `way/969865692` (farm A, `yes`, 41 × 37 m, fills 66 %) | Red barn on the whole rectangle | Sheet-metal hall by size, on the same rectangle | Today's barn | `etapp=Ytterkolksele&at=1600&cam=0,3,8,0,2,-60` |
| `way/969865696` (farm B, `yes`, 26 × 16 m) | Red barn | Timber barn with doors by width | Today's barn | `etapp=Ytterkolksele&at=1680&cam=0,3,-8,0,2,60` |
| `way/969867725`–`729` (farm C, `yes`) | Three barns, two houses | As farm A, own colours | Today's look | `etapp=Ytterkolksele&at=1920&cam=0,3,-8,0,2,60` |
| The same farms in snow | Same boxes, white roofs | Same look per key, snow on top | Today's look | `etapp=Pengfors–Mjösjö&at=1440&cam=0,3,-8,0,2,60` and `at=1920` |
| `way/969867733` (`meadow`, 2.0 ha, 1570–1760 m left) | Tall grass, fence | Mown or uncut hay by season | Today's meadow | `etapp=Ytterkolksele&at=1600&cam=0,3,8,0,2,-60` |
| `way/660796754` (`farmland`, 3.9 ha) | Fence, bales, one flat colour | Stubble or ley colour, tracks along the field; a tractor clear of fence and bales | Today's field, left empty | `at=250&cam=0,4,-8,-30,1,15` on both `etapp=Ytterkolksele` and `etapp=Pengfors–Mjösjö` |
| `relation/22426478` (`farmland`, 8.2 ha) | Fence, bales | As above, autumn only | Today's field | `etapp=Ytterkolksele&at=5000&cam=0,4,-8,-30,1,15` |
| `relation/21841388` (`forest`) | Trees by the forest data | None needed | | `etapp=Ytterkolksele&at=3000&cam=0,3,-8,0,2,60` |

## The key

```
key(object, purpose) = hashText(`${type}/${id}:${purpose}`)     // hashText and rng: src/physics/rng.ts
random sequence      = rng(key(object, purpose))
```

- `purpose` names what is drawn: `house-look`, `wear`, `tractor`, `field-season`. Each has its own sequence, so a new
  tractor changes no house.
- A farm's shared colours use the lowest id in its group, purpose `farm`. A group must be made once by the tool from all
  the map's buildings, not at load from those a stage happens to have.
- Never put these in it: distance along the stage, index, side, part name, or a position in the stage's frame.

**Why not a position.** `STAGE_MAPS` places each stage's frame on the earth, so a rounded latitude and longitude was
tried. The frames are fitted to each road, and that is not exact enough: the same building lands a median of 28 m and at
most 81 m apart in two stages, while different buildings stand down to 6 m apart. Of 392 buildings in several
stages, rounding to 5 m gives 269 of them different keys, and rounding to 50 m still 195, while 130 different buildings collide.

**Without the ids**, the part's name and the house's index give the same result in both directions, but 164 of the 393
buildings in several stages change look between them. Good enough for a prototype on the pilot alone, not to ship.

**Checked** on all 108 stage definitions (1292 placed buildings, 646 different): each was traced to its OSM way; no two
share a key for any of four purposes; all 158 buildings on the reversed stages keep theirs; two purposes are unrelated
(correlation 0.06). For fields, the seven stretches the pilot shares with its twin find the same main field in both.

### Getting the ids in

Add a generated file beside the stage files, such as `src/physics/real/mapIds.ts`, written by a small new tool:

- per part, one entry per building in the order of `ROADSIDE.houses`: way id, farm group, and any tag beyond `yes`;
- per part, one entry per field stretch in the order of `LANDMARKS`: the id of the field it mostly lies on, `farmland` or
  `meadow`, crop. Eight stretches find no field and keep today's look.

`houses()` and `realStages`/`fullStage` in `stage.ts` pass them on to the props and landmarks; `reversed` copies them as
it is. Nothing moves, so records and ghosts hold: no change of `recordsSince`, at most a patch `version`.

- **Buildings are ready for it.** Running `roadside.py`'s house step on the saved map data gives today's `houses` for all
  116 parts, character for character, so the order is known. It needs neither laser data nor a login.
- **Do not regenerate `landmarks.ts` for this.** `landmarks.py` today gives another result for 58 of 103 parts: 42 with
  stretches moved up to 20 m, 16 with larger changes. That moves fences and bales.

Two things the id does not fix, for MIL-02 to handle:

- **The front.** The door is on the rectangle's local −z side. For 29 of the 167 repeats of a building in another part,
  the rectangle is turned a quarter or half turn, or more than 10°, so the door changes wall. Choose the front by compass direction.
- **Kind and size.** 6 buildings have different kinds in different parts, as they lie on a size limit. Take the
  look from one kind per id, kept in the new file.

## Faults found

Reported, not changed.

- **Fields change with direction.** `isMeadow` draws from the distance along the stage. 21 of 47 fields on the
  reversed stages switch between tall grass and bales; Broby and Broby baklänges have no bale in the same place
  (161 and 202). Compare `etapp=Broby&ljus=day&at=1750&cam=0,3,-8,-15,2,40` with
  `etapp=Broby baklänges&ljus=day&at=2650&cam=0,3,8,15,2,-40`.
- **It ignores the map.** On the single-part stages, 93 of 198 farmland stretches are drawn as tall meadows,
  and 3 of 7 meadows as harvested.
- **The same land is field on one stage and not on another.** In 28 of the 45 saved `features.json`, no area made of several
  ways (a relation) has its shape, so `landmarks.py` passes it by. Ytterkolksele has 16 field stretches, Pengfors, on the same road,
  has 7: at 5000 m one shows a fenced field and the other open snow with trees. The extract has the shapes, but regenerating changes fences, bales and trees, and so collisions.
- **Doubled buildings.** Where parts overlap in a whole stage, a building over 2 m off its twin is kept twice. The ids
  would find them, but removing one changes collisions.

## What each task can do

| Task | On today's data | Not possible, or needs more |
|---|---|---|
| MIL-02 | Looks by footprint, size and key, inside the same rectangle | "Known tags first" applies to about 50 buildings, and only house or not. Real colours and roofs are unknown |
| MIL-03 | A tractor in a farm or field stretch, tested against road, water, houses, fences and bales with `Stage`'s own functions | A combine. Outlines beyond 35 m from the road, so keep machines inside the first 45 m. It must have no collision, so place it out of reach |
| MIL-04 | Colours, stubble and tracks per season; farmland or meadow with the new file | True crops. Moving or removing bales (decision 5). The field's own direction needs its outline; until then follow the road. Fields the stage lacks (Faults found) |
| MIL-05 | Bridges, see below | Churches, fuel stations and boathouses: none within 250 m of any stage |

### Landmarks near the roads (MIL-05)

| Type | Within 250 m | Drawn now |
|---|---|---|
| Church, chapel | 0. Nearest: Mellösa 0.8 km, Värmskog 0.8 km | No |
| Fuel station | 0. Nearest 1.3 km | No |
| Boathouse | 0 | No |
| Pier | 2, at 94 m (Dalvik) and 188 m (Stor-Jangen) | No |
| Bridge (`bridge=yes`) | 27, of which 13 carry the stage's road | 5 of the 13 as a concrete deck with rails. The game has 23 decks in all, most placed where a stream crosses the road |
| Mast, storage tank, bunker silo, charcoal ruin | 1 each | No |
| Railway | 3 lines, 1 under the road | That one, with bridge and track |

The eight mapped bridges on the road with no deck: Rickleån 3126 m, Gräsjön 3824, Svartåna 1035, Vinsätter 280,
Bockhammar 1475, Trummelsberg 357, Trugsbo 1683, Djupebo 2933. They are the best category to start MIL-05 with, but a
deck also digs the stream and adds rails that collide, so it is not a purely visual change. The best visual-only
candidates are the tank and silo at Stubbetorp (`way/1373368063`, 35 m from the road, and `way/1373368060`, 102 m).

## Sources

Map data © OpenStreetMap contributors, ODbL 1.0. Buildings and their tags: the saved data in the geodata folder (`$RALLY_GEO`) that `roadside.py`
reads. Fields, forest and landmarks: the extract `sweden-261209.osm.pbf` there. Distances are to the object's
nearest edge for landmarks and to the centre for buildings.
