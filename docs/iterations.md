# How the graphics have changed

One picture per significant change in how the game is drawn; new features, stages and map content are left out. All
are taken with WebGPU. Unless a section says otherwise they are of the same place: the Sora 2.0 Turbo seen from behind and to the
left, 1500 m into Grinsbol, by day with no rain. Only the game changes between those; the stage, the car, the camera and the window
are the same. Dates are December 2026 unless stated.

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

## 14. A forest in groups, 22 Dec (`e910886`)

![A forest in groups](iterations/14-grouped-forest.jpg)

The trees rise and sink in groups some tens of metres across and the spruces take one of five tones, so the treetops no longer
make an even edge. The shafts of sun stay among the trees and fade in front of the road, which keeps its edges and posts clear
into a bend against the sun. The trunks stand where they stood.

## 15. Overcast days and wet roads, 23 Dec (`2bdc60b`)

![Wet road under an overcast sky](iterations/15-wet-overcast.jpg)

Outside winter a dry day is now sunny or overcast, and the road stays wet for a stage after rain: dark, with pools that mirror the sky,
but no drops falling. This is Grinsbol, overcast with wet roads (`&vader=wetOvercast&ljus=day`).

## 16. Dirt that builds up over the stage, 23 Dec (`2080ce0`)

![The Sora as dirty as at the finish of Grinsbol](iterations/16-stage-dirt.jpg)

Dust settles on the rear window, the boot lid and the wing, most of it in the second half of a stage, and the number plate, the
loose parts and the tailpipe get as dirty as the panels round them. In the wet the dirt builds up half as fast, so halfway no
longer looks like the finish, and a restart washes the car. The usual address with the dirt of a whole dry
Grinsbol, `&vader=soligt&dirt=1.92`.

## 17. Rain on the bodywork, 25 Dec

![Rain on the Sora's roof, rear screen and paint](iterations/17-car-rain.jpg)

Rain beads on the paint and glass, with larger patches on the roof and bonnet. At rest, water runs down the windows.
As speed builds it runs up the windscreen, diagonally back along the side windows and towards the tail over the roof.
The drops bend the car's reflection of its surroundings. The usual camera with `&vader=regn`.

## 18. The forest shades the sky's light, 25 Dec

![A dark forest floor beside the lighter road](iterations/18-forest-sky-light.jpg)

The trees hide the sky from the ground under them, so the forest floor and the lowest boughs are darker than the road, which keeps
its light, and open ground is a little lighter. It shows most on an overcast day. Grinsbol 700 m in:
`?etapp=Grinsbol&at=700&car=Sora&cam=-3,2.2,-7,6,1,6&ljus=day&vader=mulet`; `&himmel=av` shows it without.

## 19. Softer trees far off, 25 Dec

![Leafy crowns on the skyline](iterations/19-soft-far-trees.jpg)

Boughs far off are still cut out along their drawing instead of turning into solid cards, so the crowns on the
skyline are leafy and not jagged blocks (compare the horizon to the right in picture 18). The same address as picture 18.

## 20. Local fog banks and drifting ground mist, 25 Dec

![Sora on Grinsbol in the morning mist](iterations/20-fog-banks.jpg)

The bank in a hollow stays in place as the car approaches. A thinner layer follows the ground, with small wisps
carried by the wind. The photo uses the usual camera at dawn in WebGPU, at `fog.html?at=1500&camera=photo`
with the panel hidden.

## 21. Headlights and tail lights in fog, 25 Dec

![Sora on Grinsbol at night with light scattered in the fog](iterations/21-fog-lights.jpg)

The headlights reveal the bank across the road and the tail lights tint the mist behind the car.
Taken in WebGPU at `fog.html?at=1500&camera=photo&light=night&weather=fog` with the panel hidden.

## 22. Shadows in fog, 25 Dec

![Sora approaching a shaded fog bank at dawn](iterations/22-fog-shadows.jpg)

The trees shade the ground mist. At night the road posts and trees interrupt the beams from the car.
This 1280 × 720 WebGPU capture uses the chase camera at
`fog.html?at=1500&camera=chase&light=dawn&weather=clear&wind=0&depth=3&ground=1.5`.

## 23. Spray and dust that follow the tyre and the air, 25 Dec

![Dust drawn together behind the Sora](iterations/23-spray-and-wake.jpg)

The dust from the rear wheels is drawn in behind the car into one rolling cloud, where it used to lie in two stripes. Water in a ford goes
out to the sides, and mud flies in arcs off the tread. This 1280 × 720 WebGPU capture is a frame of the far chase camera on the test track,
as the autopilot drives `?testbana&autopilot&car=Sora`; a parked car throws no dust.

## 24. Water off a wet gravel road, 26 Dec

![Water thrown out beside the Sora](iterations/24-water-off-the-road.jpg)

Each wheel throws up what it stands on: water from the packed tracks, a splash to the sides from a pool, and dark grit from the
loose gravel beside them. The water is a thin veil the road shows through, with small sharp drops in it. Dry gravel and snow also
throw separate grains now, which shows little at speed. This 1280 × 720 WebGPU capture is a frame of the near chase camera, as the
autopilot drives `?autopilot&car=Sora&etapp=Granlundsberget&vader=regn&dpr=1`; on Grinsbol it keeps between the tracks and meets few pools.

## 25. Gravel and snow shovelled aside in a slide, 26 Dec

![The Sora sliding on snow](iterations/25-shovelled-snow.jpg)

A sliding tyre throws a dense, short-lived fan of grains out from the car, with a ragged veil among them: whiter than the driven
snow, and darker than the road on gravel. It used to go straight back under the bumper, in the road's own colour. Driven straight,
gravel throws little. This 1280 × 720 WebGPU capture is a frame of the near chase camera on Åsjön, with the autopilot
(`?autopilot&car=Sora&etapp=Åsjön&vader=mulet&dpr=1`) thrown into a slide by a script that pulled the handbrake.

## 26. Tyre tracks and winter forest, 30 Dec

![The Sora on the ploughed road at Näs](iterations/26-winter-tracks.jpg)

Narrow polished prints run inside the packed ruts. An older set wanders across them and fades in patches.
On wider roads each lane has its own pair. The plough leaves a rougher crest on the banks, with more bare
twigs beyond them. Darker spruce and pine bark picks up the warm sunlight against the cool snow.
The sun still comes from a different direction along each stage.

This is the regular Näs stage at 1500 m, with the same Sora, camera and window as Grinsbol below.

## 27. The forest in the headlights, 30 Dec

![The Sora on Grinsbol at night](iterations/27-night-forest.jpg)

The headlights light the needles, the grass and brush on the verges and the fallen leaves, which used to stand nearly black, since
they are shaded as facing up. Dark colours keep their light and their greys at night: bark was rust red and spruces emerald. Fitted to
photographs of a gravel road in low and high beam. The leaves, plants and trees are lit so at dawn and dusk too.
Taken with WebGPU drawn in software, at the address below with `&ljus=night&taau=0`.

## 28. Gravel under the light bar, 1 Jan 2027

![The Sora with a roof bar on Grinsbol at dusk](iterations/28-light-bar.jpg)

The narrow beam used to wash out the wheel tracks on rising ground. On stages without snow it now starts
at 35% strength and returns smoothly to full strength between 45 and 120 m. The wide beam and the 480 m
reach are unchanged. Taken at the address below with `&ljus=dusk&ramp&taau=0`.

## 29. A single pair of tracks on Grinsbol, 31 Dec

![The Sora on the narrower gravel road in Grinsbol](iterations/29-grinsbol.jpg)

The short stage has five metres of gravel between loose shoulders. The packed tracks run down the middle, with a thin
ridge of darker grit between them. The fine aggregate shows through the tracks and the larger stones gather at the edges.
The verge has smaller rocks and a narrower strip of bare soil. The long stage keeps the earlier road for comparison.
Captured with WebGPU at 1600 × 900 in sunny weather.

## 30. Roadside forest and field edges on Grinsbol, 31 Dec

![The Sora between the summer stands on Grinsbol](iterations/30-roadside.jpg)

The short stage uses smaller tree placement cells and slimmer stems near the road. Narrow belts of woods
break up the view into fields. Broken branches, rough bark and younger trees fill the space below mature
crowns. Close to the wheels, smaller stones and irregular patches of grass soften the boundary between
gravel and soil. Farther away, groups of mixed crowns vary the skyline over the valley.
Captured with WebGPU at 1600 × 900 in sunny weather.

## 31. Gravel shoulders and wooded shores, 1 Jan

![The Sora on Grinsbol with fine gravel and low roadside foliage](iterations/31-gravel.jpg)

The gravel surface now has a lighter strip of loose stone where it meets the grass.
Clusters of crossed leaf cards fill gaps under the trees. The same ground tiles
carry them without a separate shadow pass. Dry banks can support trees all the way
to the waterline. Grinsbol retains its five-metre lane. Other built-in gravel roads
use local estimates from the terrain cross-sections where available.
Captured with WebGPU at 1600 × 900 in sunny weather.

## 32. Patches of low growth on the forest floor, 1 Jan

![The Sora on Grinsbol between patches of grass and low scrub](iterations/32-forest-floor.jpg)

Moss, needle litter and dry soil follow the same patches as the low vegetation.
Grass and bilberry use crossed leaf cards, with shorter growth at the shoulder and
under pines. The plants extend farther between the trunks, spaced more widely
beyond the first nine metres. The ground colour carries the patches into the distance.
Captured with WebGPU at 1600 × 900 in sunny weather.

## 33. Roadside stands and distant crowns, 1 Jan

![The Sora between roadside stands on Grinsbol](iterations/33-forest-stands.jpg)

On roads with forest surveys, dense cover now puts more slender stems near the road than sparse cover does.
Farther back the sampling keeps the previous expected number per hectare. Each tree's position seeds its species
choice within the local mix. Outside winter, spruces have irregular boughs and textured bark, and narrower crowns
leave more light between the pines. The distant tree line mixes pointed and broad tops at full detail.
Grass grows in uneven tufts close to the verge and the shading of mapped fields follows shallow furrows.

## 34. Woodland edges, fields and roadside structures, 1 Jan

![The Sora on the surveyed gravel road through Grinsbol](iterations/34-woodland-edges.jpg)

Outside winter, low shrubs cluster at the feet of trees, with more gaps beneath pines. Fallen twigs also
collect on cut banks. Ground shading varies more across patches while the small-scale relief is softer.
Rows of cut grass follow mapped field boundaries across terrain tiles. The paved sections use lighter,
weathered asphalt. Older buildings show faded wood and rust on metal sheets. Wire fences follow the slope
and paired timber poles carry the power lines. Grinsbol now uses the same road width survey as other stages.

## 35. Roots, moss and woodland plants, 2 Jan 2027

![Sora on Grinsbol with moss on the bank, exposed roots and ferns](iterations/35-forest-floor.jpg)

At the foot of the pine on the left, exposed roots break through darker soil beside cushions of moss.
The bank carries fallen wood, bark, cones and low stumps. Different heights in the scans of leaf litter,
soil and lichen break up the boundaries between them. The plants bend in the wind and let sunlight
through from behind. They lose shoots at distance and sink into the ground colour before their tile
disappears. [Grinsbol measurements and material credits](rendering/09-forest-floor.md).

## 36. Local forest stands, 2 Jan 2027

![Sora on Grinsbol with tree heights and spacing from the roadside strips](iterations/36-local-stands.jpg)

The same 20 m samples now guide both trunk placement and drawing. Where the laser returns show
short trees, more slender stems can share the same crown cover. Tall pine stands leave more room
between trunks and fewer clumps of ground plants. A surveyed strip of trees can stand between a
field fence and the road. These are estimates of stand structure. The samples do not locate individual
trees. The [forest data notes](../tools/stages/README.md) describe the two grids.

With the [Grinsbol daytime drive](rendering/09-forest-floor.md) and GPU timing enabled, both
versions held 60 fps with a 16.8 ms p99 callback interval. The average rose from 587.53 to 587.74
draws and from 3,340,002 to 3,340,973 triangles. CPU p95 went from 10.7 to 7.1 ms and the mean of
236 GPU samples per drive from 15.72 to 13.61 ms. The previous version had also averaged 13.61 ms
in an earlier drive. One pair of drives does not establish a speedup.

## 37. Clearings at the road edge, 2 Jan 2027

![Sora on Grinsbol with a clearer opening on the left](iterations/37-roadside-forest.jpg)

The first 40 m on either side use individual 10 m cells from the laser survey. The gap on the left
opens up and shows more of the distant trees. A neighbouring patch of bare ground reduces the chance
of a tree without shortening the crowns at the edge. Height and cover revert to the broader stand
samples between 40 and 50 m. The tree species still come from the coarser inventory.

## 38. Crown patches and growth, 2 Jan 2027

![Sora on Grinsbol with the stand on the left following individual gaps in the scan](iterations/38-canopy.jpg)

Behind the car on the left, the 1 m height raster puts a patch of tall trees in front of the
distant canopy. The compiler excludes mapped roofs, looks for groups of laser returns and
estimates growth through the 2026 growing season. It keeps short gaps in the first 15 m and
groups the canopy farther away. The forest and collision code share the same stem positions.
[Data and growth assumptions](../tools/stages/README.md#roadside-crown-patches).

## 39. Pine crowns and hanging spruce shoots, 2 Jan 2027

![Sora on Grinsbol with the new conifer branches](iterations/39-conifers.jpg)

Look past the car at the gaps between branches. Mature pines carry forked fans of needles
above a copper-coloured upper stem. Young pines keep live branches close to the ground.
Height and competition in the surrounding stand help choose between the two shapes.
Spruce branches bend under their own weight and carry uneven rows of hanging shoots.
The stem positions and collision shapes are unchanged.

Both species share an extra 512 × 1024 column in the foliage atlas (about 2.7 MiB with
mipmaps). Young pines use a separate instance batch. The detailed pine went from 358
triangles to 324 for a mature tree and 244 for a young one. Distant trees drop the
secondary forks while keeping the main branches visible from below.

## 40. Light between the needles, 2 Jan 2027

![Sora on Grinsbol with more open conifer crowns](iterations/40-crowns.jpg)

The difference is easiest to see against the sky at 1,670 m. Pine shoots leave gaps
between the inner and outer tufts. The woody base stays thick enough to survive texture
filtering. Shorter needles also break up the hanging sprays on spruce branches.

On nearby conifers the vertex shader uses the stem position to shorten branches on
one side and vary the angle of the tips. The same shape follows the tree through
shadows and motion vectors. The trunk stays in place and the crown stays within its
original horizontal reach. This reuses the existing instance batches and texture atlas.

## 41. Forked birch and aspen crowns, 2 Jan 2027

![Sora on Grinsbol with gaps in the leafy crowns beside the road](iterations/41-broadleaf.jpg)

Look up from this spot to see the branch forks against the sky. Each bough has four
leaf sprays along its main axis, two at the outer tip and one on a side shoot.
The branch sockets sit at staggered heights. A leaning leader breaks up the top,
and individual trees vary in width across the two horizontal axes.

The three detailed crowns still use 194, 286 and 418 triangles. The simpler model
spreads its ten leaf cards over three groups. Both use the existing leaf texture
and instance batches. The bare winter branches are unchanged.

## 42. Sunlight through leaves and at forest edges, 2 Jan 2027

![Sora on Grinsbol with daylight filtering through the forest](iterations/42-forest-light.jpg)

Look at the ground cover to the left of the car. When the stage loads, the existing
sky rays give the direction of openings in the canopy. An opening towards the sun
adds a warmer fill to the verge. Deep in a stand the diffuse light is cooler and
weaker. The effect fades towards the treetops. The sky map stores brightness and
tint in its existing channels after metering the road.

Look up at the birches from the same spot. Backlit leaves and shrubs use the sun's
shadow maps for transmission, so a branch in shade keeps only a soft rim. These
changes apply in clear and clearing daylight outside winter. The distant solid
tree line keeps its simpler shading.

## 43. Contact shadows on the forest floor, 2 Jan 2027

![Sora on Grinsbol with contact shadows beneath the roadside plants](iterations/43-contacts.jpg)

Look under the shrubs beside the car. For a closer view of the stones and fallen
wood at 2,950 m, use `cam=4.4,2.1,5.4,7.2,0.35,6.6,46`. The stage builder traces
roots and fallen branches along their segments and places soft footprints under
fixed trunks, rocks, moss and bushes. Overlaps take the strongest shade.
Low plants pick up some of that shade in their existing instance colours.

The terrain and ditch share a single-channel map of occupied 12 m squares with
a small page table. The map fades out between 23 and 45 m. It adds no geometry
or shadow pass. Grinsbol used 15.4 MiB of texture data in this comparison.
Winter and the lightweight renderer skip the map.

## How the pictures were taken

Pictures 1–16 each show a checkout of the commit named above, run on the dev server and photographed in headless Chrome with
WebGPU, at 1600 × 900 and with the HUD hidden:

```
?etapp=Grinsbol&at=1500&car=Sora&vader=uppehåll&cam=-3.5,1.6,-6.5,0,0.8,0
```

The camera sits 3.5 m to the left, 1.6 m up and 6.5 m behind the car and looks at a point 0.8 m above it. Since picture 15 dry weather is
`vader=soligt`, not `uppehåll`. The older commits have no
light picker (`?ljus` came on 19 Dec), so every picture shows the light the stage gets by default.

Headless Chrome shows a WebGPU canvas when Playwright starts the installed Chrome (`channel: 'chrome'`) with
`--use-angle=metal --ignore-gpu-blocklist --enable-unsafe-webgpu` (on a Mac). Do not use `?webgl`: it leaves out the car's
reflections. Wait about 30 s after the loading screen: until its surroundings have been drawn into them, the paint and the pools
mirror only a pale sky.

The parked-car mode (`?at`, `?cam`) was added on 5 Dec, so pictures 1–4 had it backported by hand, and nothing else was
changed in those commits. Pictures 1–3 are from before `?etapp`, so the patch also skips their stage, car and tyre menus.
Pictures 5–16 use the mode as it is.

To add a picture, check out the commit, run `npm run dev`, take the same address and add it here with its date, commit and
what changed.
