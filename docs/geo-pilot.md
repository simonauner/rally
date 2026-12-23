# GEO-01: the pilot stage for real distant terrain

**Decision: build GEO-02 on Stor-Jangen (and Stor-Jangen baklänges, the same road and ground), out to 2 km first and then
to 8 km. Leave out 10–30 km.** The stage runs along two lakes. Today both look like open sea, because the game draws
nothing of the land beyond them. The real far shores, a forest ridge 1.5 km ahead and a hill 250 m above the lake
should stand there. The gain is local: about 15 % of the road has a wide open view (13 of 89 points 50 m apart).
Elsewhere the forest closes it.

Base: `5d8a299`. *Measured* means from data already on disk: Lantmäteriet's 1 m laser ground, the forest maps and
OpenStreetMap. *Estimated* means it needs an assumption, which is given.

## What the game draws today

| Distance from the road | Ground | Source |
|---|---|---|
| 0–50 m | 5 m cells (1 m out to 13 m) | Real, `ground.py` |
| 50–260 m | 20 m cells | Real, `ground.py`; the plan's figure holds |
| 260–400 m | 10 m mesh (`RING`) | Made-up hills carried on from the real edge |
| 400–1600 m past the stage's extent | 50 m mesh (`OUTER`) | Made up |

Trees stand out to 240 m. **Clear day fog is complete at 520 m** (260 m at dusk, 320 m when overcast), and the camera's far
plane is at 1500 m. Distant terrain is therefore invisible until GEO-02 gives it a haze of its own.

## Stages compared

A point counts as open when at least 30° of its horizon has ground and trees under 1.5°, out to 240 m or more.

| Stage | Road height (RH 2000) | Open points | Best summit (OSM height) | Verdict |
|---|---|---|---|---|
| **Stor-Jangen**, lakes and slope | 190–217 m | 13 of 89 | Skallberget 448 m, 7.3 km, 1.98° | **Pilot**: highest summit, clearest fault today |
| Sundstorp, fields | 108–130 m | 52 of 116 | Klevberget 213 m, 4.8 km, 1.04° | Trees at 0.6 km already reach 0.7° |
| Håknäs, field, autumn | 79–134 m | 6 of 106 | Nörd-Långbergskullen 215 m, 3.9 km, 1.88° | Good hills, a very short view |
| Tybblenäs, **flat control** | 36–55 m | 40 of 68 | Spökbacken 76 m, 5.4 km, 0.32° (4 px) | Must stay flat |

Broby is the most open of those looked at (53 of 89), with a ridge of 1.2–1.4° 6 km to the side, but it is driven at
dusk. Consider it in GEO-03.

## Camera points

All: Hoshi, clear weather (`uppehåll`), day, 1280 × 720, vertical angle of view 55° (1° is about 12 px), camera about 2 m
above the road (1.5 m above the car's origin). Directions are from SWEREF 99 TM grid north. Prefix each address with
`http://localhost:5173/`.

| | Stage, metres (`at`) | Looks | Address |
|---|---|---|---|
| P1 | Stor-Jangen baklänges, 1410 | 57°, 53° right of the road, over Stor-Jangen | `?etapp=Stor-Jangen%20bakl%C3%A4nges&at=1410&car=Hoshi&vader=uppeh%C3%A5ll&ljus=day&cam=-2.8,1.5,2.1,-42.7,1.5,26.2,55` |
| P2 | Stor-Jangen, 220 | 231°, 10° right of the road, into the sun | `?etapp=Stor-Jangen&at=220&car=Hoshi&vader=uppeh%C3%A5ll&ljus=day&cam=-0.6,1.5,3.5,-7.6,1.5,43,55` |
| P3 | Stor-Jangen baklänges, 3960 | 325°, 12° left of the road, over Älgsjön | `?etapp=Stor-Jangen%20bakl%C3%A4nges&at=3960&car=Hoshi&vader=uppeh%C3%A5ll&ljus=day&cam=0.7,1.5,3.5,9,1.5,42.6,55` |
| Control | Tybblenäs–Ramsjöhult, 410 | 90° left of the road | `?etapp=Tybblen%C3%A4s%E2%80%93Ramsj%C3%B6hult&at=410&car=Hoshi&vader=uppeh%C3%A5ll&ljus=day&cam=3.5,1.5,0,43,1.5,0,55` |

`at` counts from the start of the built road; the start line is at 20 m.

## What should show

Angles are above the camera's level. They include the earth's curvature with refraction (k = 0.13), which lowers
Skallberget by 3.6 m and Bodåsbergen by 11.5 m.

| From | Direction | What | Distance | Angle | Status |
|---|---|---|---|---|---|
| P1 | 45–93° | Far shore of Stor-Jangen | 1.5–1.8 km | 0.4–0.6° | Shore measured; 15–20 m trees assumed |
| P1 | 57° | Skallberget, 448 m | 7.3 km | 1.98° | Clear to the last cached cell (0.9 km), then water to 1.7 km; **1.7–7.3 km unchecked** |
| P2 | 218–228° | Forest ridge ahead, ground 255–264 m | 1.4–1.6 km | 2.0–2.6° bare, 3.0–3.3° with trees | **Measured**, 82–100 % of each line cached |
| P2 | 248° | Unnamed hill, 286 m | 1.9 km | 2.57° | Trees at 0.5 km reach 1.9°; 0.6–1.9 km unchecked |
| P3 | 295–322° | Far shore of Älgsjön | 1.8 km | about 0° | Shore measured; 15–20 m trees assumed |
| P3 | 325° | Bodåsbergen, 323 m | 13.0 km | 0.49° (6 px) | 1–13 km unchecked |

- **Trees.** On the cached lines each 8 m ground cell carries the forest map's tree height (95th percentile, where crowns
  cover at least 30 %). A forest is treated as solid, so gaps between trunks are ignored.
- **Skallberget stays visible** if ground and trees keep under 256 m at 1.8 km, 319 m at 3.6 km and 383 m at 5.5 km.
- **From the driver's seat** Skallberget lies 53–71° off the road at 1350–1410 m (P1) and about 40° at 1520–1590 m, at the edge of the
  chase camera's picture. What the driver mostly sees is the far shore and P2's ridge, both within 2 km.
- Summits are only those with a height in OSM. A ridge without one is missed, so the full skyline beyond 2 km cannot be
  computed until the download.

## From the map to the stage

- A part's frame has x west, z north and its origin at the part's first road point, for Stor-Jangen SWEREF 99 TM
  E 405 783, N 6 656 160. Both directions use this frame with no offset.
- Its z axis points 1.5° east of grid north. One unit is 1.0076 m north–south and 1.0044 m east–west, because
  `pipeline.py` uses rounded metres per degree. At 7 km that is up to about 55 m. Sample the far grid through `fit_parts()`'s `back`, as
  `ground.py` does, and never by adding metres to the origin.
- Game height 0 is 192.55 m in RH 2000 (`road_base()`). Along the road the difference stays within about ±0.35 m for
  80 % of the points.
- The control is P1's picture: the headland at its right edge lies where the laser ground has it, 420–440 m away at 96–99°.

## Height sources

| | Lantmäteriet, Markhöjdmodell (in use) | Copernicus DEM GLO-30 |
|---|---|---|
| Coverage, resolution | Sweden, 1 m; the download service also stores 2, 4, 8, 16, 32 m and so on | Global, 1″ × 1.5–2″ here, about 31 × 24–31 m |
| Systems | SWEREF 99 TM, RH 2000 | WGS 84, EGM2008 |
| Surface | Bare ground | Surface **with** trees and houses, under 4 m error (90 %) |
| Licence | CC BY 4.0 | Free licence; adaptation and distribution allowed |
| In a public repo and site | Yes: name the product, "© Lantmäteriet", CC BY 4.0, and that it is processed | Yes: the "produced using Copernicus WorldDEM-30 …" notice and the liability sentence, passed on to later users |
| Access | Free order and login | Open, no account |

Lantmäteriet's 50 m grid also exists, but its terms and present availability could not be confirmed. Lantmäteriet's open data page still
says CC0; the terms for high-value datasets (2025-02-01) say CC BY 4.0, which the repo already follows. Use the stricter.
Sources: [product description](https://www.lantmateriet.se/globalassets/geodata/geodataprodukter/hojddata/pb_markhojdmodell_nedladdning_v1.0_1.7.pdf),
[Lantmäteriet's terms](https://www.lantmateriet.se/globalassets/geodata/geodataprodukter/anvandningsvillkor_for_vardefulla_datamangder.pdf),
[Copernicus DEM](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM),
[its licence](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf),
[its files](https://registry.opendata.aws/copernicus-dem/).

### On disk and to download

Cached round the middle of Stor-Jangen: 73 % within 1 km, 33 % at 1–2 km, 8 % at 2–5 km, under 1 % beyond.

| Need | Files | Size |
|---|---|---|
| Out to 2 km | 97 more 512 m blocks of Markhöjdmodell (36 of 133 are cached), with `lidar.py` as it is | About 50 MB (estimated: cached blocks recompress to 0.53 MB each) |
| 2–10 km, recommended | The same product at 32 m, tiles 664–666 × 39–41 (northing × easting, 10 km each) | About 3.5 MB uncompressed, *if* the files hold reduced copies; this needs the login to check. If not, use the download service |
| 2–10 km, without a login | Copernicus `N60_00_E013` and `N59_00_E013` | 22.2 + 22.5 MB (the server's figures) |

Prefer Lantmäteriet for both bands: one height system, no seam at 2 km, and no trees baked into the ground.

## Size in the game

| Band | Cells | Compressed (gzip) | Triangles |
|---|---|---|---|
| 240 m–2 km, 40 m cells | 16,900 | 14 KB | 34,000 |
| 2–10 km, 160 m cells | 14,300 | 19 KB | 29,000 |

Cells are counted; bytes per cell come from packing real cached ground at the same spacing in 0.5 m steps (only 421 cells
at 160 m, so that figure is rough). With tree
heights, expect 40–60 KB, against 242 KB for the stage's present ground file. Stopping at 8 km saves about a third of
the outer band.

## Recommendation for GEO-02

1. **Minimum distance: 2 km.** It holds the far shores and P2's ridge, the only distant height fully backed by data today.
2. **Then 8 km**, for Skallberget, after computing P1's line from the downloaded heights. If it is hidden, stop at 2 km.
3. **Not 10–30 km.** Bodåsbergen would be 6 px at best.
4. Raise the far surface by the forest's height (15–25 m) where it is wooded. At 1.5 km the trees are most of what
   shows, and individual trees end at 240 m.
5. Give the far terrain its own haze and keep the present fog on road and trees. Raise the far plane and check depth
   precision: the near plane is 0.1 m.
6. Replace the made-up ground beyond 260 m on this stage. Laid on top, its hills could hide or cut through the real ones.
