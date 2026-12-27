# How the graphics have changed

Fifteen pictures, one per significant change in how the game looks. All but the last are of the same place: each is the Sora 2.0 Turbo seen from
behind and to the left, 1500 m into Grinsbol, by day with no rain. Only the game changes between them; the stage, the car,
the weather, the camera and the window are the same. Dates are December 2026 unless stated.

## 1. Cel shading, 27 Nov (`03ef89c`)

![Cel shading](iterations/01-toon-sedan.jpg)

The first look of the real roads: toon materials with black outlines, flat colours and one cone per tree. Grinsbol has just
been drawn from a real road. The Sora is still the 240's sedan body in another paint; it gets a body of its own the same day.

## 2. A modelled Sora, 28 Nov (`cb06487`)

![A modelled Sora](iterations/02-blender-sora.jpg)

Same world, new car: the Sora is modelled in Blender from photographs, with its own front, rear, wing and wheels. The
forest and the ground have not moved.

## 3. The forest as tall as the real one, 30 Nov (`fd15a5b`)

![Tall forest](iterations/03-tall-forest.jpg)

The stand's density comes from Skogliga grunddata and the trees grow as tall as the real ones, so the forest turns from a few
cones into a wall that closes in on the road.

## 4. Cascaded shadows, 1 Dec (`c1bf158`)

![Cascaded shadows](iterations/04-cascaded-shadows.jpg)

Shadows in the race are cut into cascades, sharp near the car and coarser further away. The picture looks much like the
previous one, since the change is in how far and how sharply the shadows reach, not in what is drawn.

## 5. Laser heights, tree species and light, 5–11 Dec (`d00bd7f`)

![Laser heights and tree species](iterations/05-light-and-species.jpg)

Stage heights come from Lantmäteriet's laser-scanned terrain model (5 Dec), pines, birches and aspens stand where the
species map has them, each time of day and weather grades the whole picture, and a low sun shines in shafts between the
crowns (11 Dec). The first change that makes the forest look unlike the cones of the first pictures.

## 6. A dense forest on the real ground, 12 Dec (`7d2dc98`)

![Dense forest on real ground](iterations/06-dense-forest-real-ground.jpg)

The forest is as dense as the laser data's crown cover and starts 3 m from the road. Grinsbol gets its scanned ground at 1 m
out to 13 m from the road, with the real ditches and banks, which is the cut bank on the right. The trees are still
cones.

## 7. Boughs instead of cones, 12 Dec (`3d7bf4f`)

![Boughs](iterations/07-boughs.jpg)

Spruces and pines get boughs in tiers, a darker foot and a trunk that shows between them, instead of one cone each. The
road is the same as in the last picture; the whole change is in the trees.

## 8. Gravel fitted to a photograph, 14 Dec (`65d69cd`)

![Photo-fitted gravel](iterations/08-photo-fitted-gravel.jpg)

The road stops being brown: it is pale and stony with packed wheel tracks, fitted to a photograph of a forest road.

## 9. Relief lit by the sun, 18 Dec (`2c34cf6`)

![Road relief](iterations/09-road-relief.jpg)

Wheel tracks, the middle ridge, lumps and loose stones are lit by the sun, so the road has a surface with depth, and the
verge has stones lying in it.

## 10. A forest floor, 18 Dec (`f68735b`)

![Forest floor](iterations/10-forest-floor.jpg)

The floor under the trees is moss, needle litter, heather, lichen or grass by the trees above it, with blueberry and fern in
the first rows; birches and aspens get tall crowns of leafy clumps that glow with the sun behind them.

## 11. Today, 19 Dec (`4cea2a0`)

![Today](iterations/11-head.jpg)

The state of `main` when this page was written: the same road, the verge with mats of blueberry and tussocks, and the cars'
glass and paint mirroring the sky.

## 12. The photographic look, 19 Dec (`4cea2a0`)

![The real look](iterations/12-real-look.jpg)

A photographic look in place of the cel shading (see README): smooth light without outlines,
tone mapping, ambient occlusion, light shafts, temporal anti-aliasing, and trees as cards of needles with bark. It
was a trial behind `?real` at this commit (add `&real` to the address there), and took the cel shading's place the same day.

## 13. A photographed road, 20 Dec (`244732e`)

![A photographed road](iterations/13-photographed-road.jpg)

The road's grain comes from photographs instead of drawn stones: packed ground in the wheel tracks and stony ground on
the strips between them and along the edges. The tracks are lit a quarter as deep, as shallow as a real gravel road's, and
the scattered stones lie only along the edges.

## 14. A forest in groups, 22 Dec (GFX-03 and GFX-05)

![A forest in groups](iterations/14-grouped-forest.jpg)

The trees rise and sink in groups some tens of metres across and the spruces take one of five tones, so the treetops no longer
make an even edge. The shafts of sun stay among the trees and fade in front of the road, which keeps its edges and posts clear
into a bend against the sun. The trunks stand where they stood.

## 15. Farms with houses of their own, 23 Dec (MIL-02)

![Farms with houses of their own](iterations/15-farms.jpg)

The map's buildings were one red box with white corners. Now a house is red, yellow or plastered with a chimney, a door and
proper windows, and a farm building a timber barn or a sheet-metal hall, by its size and its place in the map. A farm's
buildings match, and a building looks the same on every stage. No farm stands by the usual place on Grinsbol, so this is
1440 m into Ytterkolksele, in autumn, with the same car and camera.

## 16. Real far shores on Stor-Jangen, 23 Dec (GEO-02)

![Real far shores on Stor-Jangen](iterations/16-far-shores.jpg)

The lakes along Stor-Jangen looked like open sea, because nothing was drawn beyond the fog. Now the far shores, headlands and
wooded ridges stand where Lantmäteriet's heights and the forest maps have them, out to 3.2 km, in a haze of their own. Only this
stage has it, both ways. Grinsbol looks as before, so this is 1410 m into Stor-Jangen baklänges:
`?webgl&etapp=Stor-Jangen%20baklänges&at=1410&car=Sora&vader=uppehåll&ljus=day&cam=3,1.7,-5,-20,1.5,15`.

## 17. The far shore at Grinsbol's start, 23 Dec (GEO-03)

![The far shore at Grinsbol's start](iterations/17-grinsbol-shore.jpg)

Grinsbol, the first stage of the first championship, opens along a lake that looked like open sea. The real shore and its
wooded ridge now stand across it, 500–650 m away, seconds after the start line. The usual place further on has no such view, so
this is 130 m in: `?webgl&etapp=Grinsbol&at=130&car=Sora&vader=uppehåll&ljus=day&cam=3,2,-6,-20,1.5,14`.

## 18. The ridges behind Önskanäs' fields, 23 Dec (GEO-03)

![The ridges behind Önskanäs' fields](iterations/18-onskanas-ridges.jpg)

Önskanäs runs through open fields that ended against an empty sky. The real wooded ridges now stand behind them. The far land of
every stage also keeps only what the road has a line of sight to. Grinsbol has no such fields, so this is 2778 m into
Önskanäs: `?webgl&etapp=Önskanäs&at=2778&car=Sora&vader=uppehåll&ljus=day&cam=-3,2,-6,20,1.5,10`.

## 19. The ridges round Ämten's fields, 23 Dec (GEO-03)

![The ridges round Ämten's fields](iterations/19-amten-ridges.jpg)

Halfway through, Ämten leaves the forest for wide fields, which ended against an empty sky. The real wooded ridges now stand
round them. Grinsbol has no such fields, so this is 1885 m into Ämten:
`?webgl&etapp=Ämten&at=1885&car=Sora&vader=uppehåll&ljus=day&cam=-3,2,-6,20,1.5,10`.

## 20. The lake at Västerbäck, 23 Dec (GEO-03)

![The lake at Västerbäck](iterations/20-vasterback-lake.jpg)

The lake early on Västerbäck looked like open sea, and the fields after it ended against an empty sky. The real shores and
wooded ridges now stand behind both. Grinsbol already has its lake (17), so this is 700 m into Västerbäck:
`?webgl&etapp=Västerbäck&at=700&car=Sora&vader=uppehåll&ljus=day&cam=3,2,-6,-20,1.5,10`.

## 21. The far bank of Umeälven at Ytterkolksele, 23 Dec (GEO-03)

![The far bank of Umeälven at Ytterkolksele](iterations/21-ytterkolksele-river.jpg)

Umeälven, wide above the dam, looked like open sea from Ytterkolksele. Its real wooded bank now stands across it, with the ridges
behind. Grinsbol has no river, so this is 2784 m into Ytterkolksele:
`?webgl&etapp=Ytterkolksele&at=2784&car=Sora&vader=uppehåll&ljus=day&cam=3,2,-6,-20,1.5,8`.

## 22. The wind farm at Sälsjön, 23 Dec (MIL-05)

![Wind turbines over the forest at Sälsjön](iterations/22-salsjon-turbines.jpg)

The real wind turbines round Sälsjön and Baksjön, 200 m high, rise over the forest with their blades turning. They fade into the sky
with distance and are gone in fog. Grinsbol has none, so this is 3000 m into Sälsjön, at dawn:
`?webgl&etapp=Sälsjön&at=3000&car=Sora&vader=uppehåll&ljus=dawn&cam=0,3,-7,4,4,20`.

## 23. The television mast at Granlundsberget, 23 Dec (MIL-05)

![Vännäsmasten over the fields at Granlundsberget](iterations/23-granlundsberget-mast.jpg)

Vännäsmasten, 323 m high and 454 m from the road, stands over the fields with its guys. Grinsbol has no mast, so this is 1960 m into
Granlundsberget: `?webgl&etapp=Granlundsberget&at=1960&car=Sora&vader=uppehåll&ljus=day&cam=2,2,-8,-8,7,20`.

## 24. Overcast days and wet roads, 23 Dec

![Wet road under an overcast sky](iterations/24-wet-overcast.jpg)

Outside winter a dry day is now sunny or overcast, and the road stays wet for a stage after rain: dark, with pools that mirror the sky,
but no drops falling. This is Grinsbol, overcast with wet roads (`&vader=wetOvercast&ljus=day`), taken with WebGPU, as the wet road's
mirror needs it.

## 25. Dirt that builds up over the stage, 23 Dec (D2-18)

![The Sora as dirty as at the finish of Grinsbol](iterations/25-stage-dirt.jpg)

Dust settles on the rear window, the boot lid and the wing, most of it in the second half of a stage, and the number plate, the
loose parts and the tailpipe get as dirty as the panels round them. In the wet the dirt builds up half as fast, so halfway no
longer looks like the finish, and a restart washes the car. The usual address with the dirt of a whole dry
Grinsbol, `&vader=soligt&dirt=1.92`.

## 26. Rain on the bodywork, 25 Dec

![Rain on the Sora's roof, rear screen and paint](iterations/26-car-rain.jpg)

Rain beads on the paint and glass, with larger patches on the roof and bonnet. At rest, water runs down the windows.
As speed builds it runs up the windscreen, diagonally back along the side windows and towards the tail over the roof.
The drops bend the car's reflection of its surroundings. The usual camera with `&vader=regn`, captured in WebGPU.

## 27. The forest shades the sky's light, 25 Dec

![A dark forest floor beside the lighter road](iterations/27-forest-sky-light.jpg)

The trees hide the sky from the ground under them, so the forest floor and the lowest boughs are darker than the road, which keeps
its light, and open ground is a little lighter. It shows most on an overcast day. Grinsbol 700 m in, captured in WebGPU:
`?etapp=Grinsbol&at=700&car=Sora&cam=-3,2.2,-7,6,1,6&ljus=day&vader=mulet`; `&himmel=av` shows it without.

## 28. Softer trees far off, 25 Dec

![Leafy crowns on the skyline](iterations/28-soft-far-trees.jpg)

Boughs far off are still cut out along their drawing instead of turning into solid cards, so the crowns on the
skyline are leafy and not jagged blocks (compare the horizon to the right in picture 27). The same address as picture 27.

## 29. Local fog banks and drifting ground mist, 25 Dec

![Sora on Grinsbol in the morning mist](iterations/29-fog-banks.jpg)

The bank in a hollow stays in place as the car approaches. A thinner layer follows the ground, with small wisps
carried by the wind. The photo uses the usual camera at dawn in WebGPU, at `fog.html?at=1500&camera=photo`
with the panel hidden.

## 30. Headlights and tail lights in fog, 25 Dec

![Sora on Grinsbol at night with light scattered in the fog](iterations/30-fog-lights.jpg)

The headlights reveal the bank across the road and the tail lights tint the mist behind the car.
Taken in WebGPU at `fog.html?at=1500&camera=photo&light=night&weather=fog` with the panel hidden.

## 31. Shadows in fog, 25 Dec

![Sora approaching a shaded fog bank at dawn](iterations/31-fog-shadows.jpg)

The trees shade the ground mist. At night the road posts and trees interrupt the beams from the car.
This 1280 × 720 WebGPU capture uses the chase camera at
`fog.html?at=1500&camera=chase&light=dawn&weather=clear&wind=0&depth=3&ground=1.5`.

## 32. Spray and dust that follow the tyre and the air, 25 Dec

![Dust drawn together behind the Sora](iterations/32-spray-and-wake.jpg)

The dust from the rear wheels is drawn in behind the car into one rolling cloud, where it used to lie in two stripes. Water in a ford goes
out to the sides, and mud flies in arcs off the tread. This 1280 × 720 WebGPU capture is a frame of the far chase camera on the test track,
as the autopilot drives `?testbana&autopilot&car=Sora`; a parked car throws no dust.

## 33. Wind in the trees, 25 Dec

![The forest leaning in the rain](iterations/33-wind.jpg)

The trees by the road bend in gusts that travel over the forest, their boughs tremble, and the bushes and the grass follow: a breeze in
the sun, more in the rain. It shows best standing still and at low speed; a still picture only shows them lean. This 1600 × 900
WebGPU capture uses the usual camera with `vader=regn`.

## 34. Water off a wet gravel road, 26 Dec

![Water thrown out beside the Sora](iterations/34-water-off-the-road.jpg)

Each wheel throws up what it stands on: water from the packed tracks, a splash to the sides from a pool, and dark grit from the
loose gravel beside them. The water is a thin veil the road shows through, with small sharp drops in it. Dry gravel and snow also
throw separate grains now, which shows little at speed. This 1280 × 720 WebGPU capture is a frame of the near chase camera, as the
autopilot drives `?autopilot&car=Sora&etapp=Granlundsberget&vader=regn&dpr=1`; on Grinsbol it keeps between the tracks and meets few pools.

## 35. Gravel and snow shovelled aside in a slide, 26 Dec

![The Sora sliding on snow](iterations/35-shovelled-snow.jpg)

A sliding tyre throws a dense, short-lived fan of grains out from the car, with a ragged veil among them: whiter than the driven
snow, and darker than the road on gravel. It used to go straight back under the bumper, in the road's own colour. Driven straight,
gravel throws little. This 1280 × 720 WebGPU capture is a frame of the near chase camera on Åsjön, with the autopilot
(`?autopilot&car=Sora&etapp=Åsjön&vader=mulet&dpr=1`) thrown into a slide by a script that pulled the handbrake.

## 36. Low beam, 27 Dec

![The Sora on low beam at dusk](iterations/36-low-beam.jpg)

Every car always has its low beam and tail lights on. The low beam lights the road for some 50 m and is cut off just under level,
so the trees and the road beyond stay dark; before, every lit lamp was a high beam. That one now comes on by itself only at night and
in rain at dusk and dawn, or with L. By day the tail lights glow too. This 1600 × 900 `?webgl` picture uses the usual camera with
`vader=soligt&ljus=dusk`.

## How the pictures were taken

Pictures 1–25 each show a checkout of the commit named above, run on the dev server and photographed in headless Chrome with
`?webgl` (WebGPU canvases do not show in headless screenshots) on a software renderer, at 1600 × 900 and with the HUD hidden:

```
?webgl&etapp=Grinsbol&at=1500&car=Sora&vader=uppehåll&cam=-3.5,1.6,-6.5,0,0.8,0
```

The camera sits 3.5 m to the left, 1.6 m up and 6.5 m behind the car and looks at a point 0.8 m above it. Since picture 24 dry weather is
`vader=soligt`, not `uppehåll`. The older commits have no
light picker (`?ljus` came on 19 Dec), so every picture shows the light the stage gets by default.

The parked-car mode (`?at`, `?cam`) was added on 5 Dec, so pictures 1–4 had it backported by hand, and nothing else was
changed in those commits. Pictures 1–3 are from before `?etapp`, so the patch also skips their stage, car and tyre menus.
Pictures 5–25 use the mode as it is.

To add a picture, check out the commit, run `npm run dev`, take the same address and add it here with its date, commit and
what changed.
