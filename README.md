# Rallysim

Browser game in early development. The goal is a rally simulator with a Colin McRae 2005 feel:
realistic car physics, a career with money and upgrades, fictional cars and brands.
This prototype proves only one thing: **does the car feel right to drive?**

## Running

```sh
npm install
npm run dev          # http://localhost:5173
npm run test:physics # physics tests without a browser
npm run build        # typecheck + production build in dist/
npm run build:single # a single HTML file in dist-single/
```

Requires WebGPU: Chrome/Edge, Firefox 141+ (Windows, ARM Mac) or Safari 26.
`?webgl` in the address forces the WebGL2 backend and is only meant for debugging.

Settings → Resolution renders at 100, 75, 50 or 25 % of the screen's resolution. While driving, Auto targets 60 fps
in 1.2 s windows and caps the scene at one rendered pixel per CSS pixel (50% on a 2× display).
On desktop, Auto uses full resolution in the garage, dealership and service tent without changing the driving budget.
On desktop the initial budget is 3.6 million pixels with 5% tolerance. Lite starts at the cap.
Later loads use the learned pixel budget (`rally.autoPixels`) within the same cap.
Auto steps down under GPU pressure and tries a higher scale after six calm seconds.
It keeps full effects at the cap. Below it, Auto reduces secondary effects at or below 56% on large
desktop canvases and 51.2% elsewhere. This spreads distant shadows and reflections
over more frames, with fewer light shaft samples and a smaller ambient occlusion buffer.
Manual and fixed resolutions keep full effects. See the [earlier Retina comparison](docs/rendering/07-retina.md).

On a computer the picture keeps the screen's size down to 50 %: only the scene is drawn smaller, and gathered over the
frames into the full size (`src/render/gathered.ts`, `docs/rendering/03-upscaling.md`). Phones and tablets still shrink the
whole picture. `?taau` gathers there too and `?taau=0` shrinks the picture on a computer, to compare.
`?at=1500&effekter` (dev server only, `src/effectTimes.ts`) times each of the picture's effects.
On a slow Windows start screen a notice explains how to give the browser a laptop's discrete GPU (`src/gpuNotice.ts`).

Phones and tablets get lighter graphics (`src/quality.ts`): two shadow cascades instead of three with half-size maps, no
bloom around the lamps, half the dust and rain, and at most 1.5 rendered pixels per screen point. `?lite` turns it on
on a computer and `?lite=0` off on a touch screen.

Slow on some computer? `?perf` in the address shows a panel with the graphics card the browser picked, the frame time
split into CPU steps and GPU time, and the draw calls. A click copies it. The GPU figure samples the interval between
WebGPU timestamp markers around the frame every nineteenth draw, including reflections and gaps between submissions.
Overlapping passes count once. With the panel closed, only auto requests samples, and only while checking GPU pressure.
The percentage is relative to the game's full pixel ratio. Each of `?noshadows` and `?dpr=0.5`
(render at half resolution) switches off one cost, to see how much it was. The menus drop these on the way back from a
stage, so add them again. Example: `?perf&testbana&noshadows`.

The game is drawn in a photographic look (`src/render/realLook.ts`): smooth light with no outlines, tone mapping, ambient occlusion, light shafts through the shadow map, glare round what
is bright, and temporal anti-aliasing. The sky deepens upwards under drifting clouds and the air hazes towards the sun
(`src/render/lighting.ts`). Its day has a low, warm sun, so the forest shades most of the road, and the air among the
trees is lit more than in the open. The trees are cards of needles and leaves cut out along a drawing, with bark on
the wood, and stand in each other's shade; their crowns are dark inside and their boughs hang; bushes, saplings and
young spruces grow under them, and the saplings and young spruces fall when the car drives into them; the ground beside the road has moss, needles and twigs, tussocks drawn blade by blade
and rounded stones (`src/render/foliage.ts`, `trees.ts`, `stage.ts`). The stones' faces are a drawn picture of mineral
blotches, grains and cracks, laid on by their place in the world from three sides; those that have lain long carry
lichen and patches of moss on top (`stoned` in `src/render/stones.ts`). Paint, glass and the wet road mirror the clouded
sky over a treeline that rises where forest stands round the car, with the sun's glare; on a stage they mirror
what really stands round the car instead, drawn from its middle into a cube one side a frame (`mirrorSurroundings`):
the pools sharp, the film of water between them a little out of focus. In
rain and thaw the wet road also mirrors what is on the screen: the trees and the car. Lakes and rivers mirror the
far shore that is on the screen, read once a pixel from the picture as if the shore stood far off (`realPicture`). In speed the road and verges
near the camera streak past while the car and the rain stay sharp (`speedBlurred`), not in the lite mode. Where broadleaved
trees stand by the road, fallen leaves lie in drifts along its edges and whirl up behind the car (`src/render/roadLeaves.ts`). Dust and exhaust are soft and see-through
(`src/render/dust.ts`). The grain of the gravel road and the asphalt is photographed (three CC0 texture sets from Poly Haven,
`src/render/photoSurfaces.ts`, not in the lite mode); every other picture in it is drawn at startup, none is a file.

## Controls

| Key | Function |
| --- | --- |
| W / S or ↑ / ↓ | Throttle / brake (brake reverses when stopped) |
| A / D or ← / → | Steer |
| Space | Handbrake |
| R | Back on the road where the car is, held there for 5 s (the clock keeps running; on the test track: to the start) |
| G | Ghost on/off |
| L | High beam, high beam with the light bar (if it is fitted), low beam |
| P | Freeze the picture as it is, without the pause menu, for screenshots; P again drives on (not in a party) |
| Esc | Pause menu (continue, restart, controls, main menu) |
| C | Change camera (chase near and far, bonnet, driver view, top-down, side view for damage); the choice is saved |
| V / B / N | Look left / behind / right while held (every camera but top-down and the damage view) |
| X | Sound on/off |
| M, E / Q | Manual gearbox |
| F1 | Debug on/off: telemetry, damage, g-force and, in Fri körning and on the test track, the tuning panel (hidden at start) |
| F3 | Force vectors on/off (red = tyre force, blue = wheel load, green = direction of travel) |
| H | Show every key, or hide them (a first drive shows only the basic keys, which fold away two seconds after you have used both throttle and steering; the hint about H then fades after ten seconds of driving) |

These are the defaults. Every key but Esc and F1 (left out of the list, like the debug tools) can be rebound under Controls in the menus (`src/controlsMenu.ts`,
`src/keybinds.ts`): Edit, click the field and press the keys (up to four), then Save. The bindings are saved in the
browser (`rally.keys`); a key bound to another action moves over.

Gamepad: left stick, RT/LT, A = handbrake, Back = help. The help on screen, also under the menus, shows the buttons of what you last used, keyboard or gamepad, with PlayStation's own names on a controller the browser says is one. A hit kicks it, and shakes the view for half a second (not with the system's reduced motion on).

Touch (phones and tablets, `src/touch.ts`): asked once when a stage has loaded on a touch screen, and switched in
Settings. Held in landscape, the left thumb steers on a sideways slider, the right thumb pushes up for throttle and down
to brake (each slider centres where the thumb lands), and a hold in the middle of the screen is the handbrake. Instead of the
slider, the phone can steer like a steering wheel: turned in the plane of the screen, straight ahead within 6° of level
and full lock at 32°; the whole left of the screen is then the handbrake (iOS asks for the motion sensors with a tap).
Buttons at
the top open the menu, change the camera and put the car back on the road. Held upright, a prompt asks to turn the phone;
the countdown waits for it, and turning it upright mid-run opens the pause menu. The tuning panel (F1) tunes the car while you drive; it is left out of the career, the weekly challenge and Party.

## Menus

The game starts in a main menu: drive the stage, the test track, or view the controls. The world is built only
once you have chosen. Esc opens the pause menu; "Huvudmeny" reloads the page, since switching worlds while
driving is not supported. From the menu, the cars you own have their career parts on the test track. `?testbana`
skips the menu and goes straight there in the first car, as it left the factory:
to the right a loop with every surface, to the left bumps, dips and jumps to test the suspension on (`TEST_OBSTACLES`).
`?etapp=<name>` (e.g. `?etapp=Trollberget`, the night stage) goes straight to free driving on that stage, even if
its championship is still locked in the career; for testing. `?bygg` opens the stage builder and `?egen=<id>` an
own stage (see "Own stages").

To take pictures anywhere on a stage without driving there (dev server only): `?etapp=Grinsbol&at=1500` parks the
car 1500 m along the stage, with no car or tyre menu, opening pan or countdown. `&car=Hoshi` picks the car by part
of its name, `&vader=regn` the weather, `&ljus=day|dawn|dusk|night` the time of day, `&fjarrland=av` draws a stage without its real distant land, `&himmel=av` lights the forest as open ground, `&lampor` lights the lamps by day too. `&cam=3,1.5,5` fixes the camera at that offset from the car (x left, y up,
z forward, in metres) and hides the HUD; three more numbers say where it looks (default `0,0.5,0`, the car), so
`&cam=0,40,0` is straight down and `&cam=0,3,0,0,2,50` looks down the road; a seventh is the angle of view in degrees
(default 55). The stage takes a while to build, so
for several pictures call `__photo(2200, [3, 1.5, 5])` in the console instead of reloading (`__photo(2200)` gives
the driving camera and the HUD back). The car stays parked until you touch a pedal.

For frame pacing on the local dev server, open `?perflogs&etapp=Grinsbol&ljus=day&vader=clear`.
Each drive writes `drive-logs/perf-<UTC time>.ndjson` in batches of 90 frames. Pause to flush the last batch.
Run `node tools/perfLogs.mjs` to summarize the newest file by 100 m section, or pass a log path.
The report requires timed driving. Use `--until=1700` for a common cutoff and `--json` for details.
See [repeatable WebGPU drives](docs/rendering/07-baseline.md#repeat) for `?autopilot=steady` and the optional Chrome runner.
Frame times follow the animation clock. CPU phases measure callback work, and GPU samples refer to the original
frame by timestamp. The logger keeps the normal sampling policy. F1 requests extra samples and can affect timing.
Only some browsers expose heap size and long tasks. A heap drop is a clue, not a GC duration. Use a Chrome
Performance trace to confirm GC pauses.

To read back how a change drives (dev server only): `?log` writes the drive to `drive-logs/<start time>.ndjson`
(`src/driveLog.ts`, git-ignored). The first line says which car, parts, tyres, stage, weather and commit, and names the
columns; each line after it is a batch of rows, 40 a second: the inputs, slide angle, yaw rate, speed, gear, position
and distance along the stage, the caster and spin limit in use, and per wheel the slip angle, slip ratio, load and
surface. A new file starts with each page load; the tab keeps logging through the menus until it is closed.

The menus draw nothing in 3D: behind them is one of the championships' and classes' pictures, picked at random when
the page loads and shown from the first moment, in a vignette (`#menu-picture` in `index.html`; the
`menuPictures` plugin in `vite.config.ts` writes the list in). Only the car screens and the stage draw the 3D scene:
the car stands in the player's workshop, at the car dealer or in the service tent (`src/render/workshop.ts`).

A page about a stage lies over the land around it as seen from an aeroplane, with the stage's line on it. A worker
(`src/aerialWorker.ts`) paints it in the stage's season from `src/assets/map-*.json` (OpenStreetMap, made by
`tools/stages/maps.py`) in some tenths of a second, under a bank of mist that then clears; `src/aerial.ts` keeps the
latest pictures and paints the stages one step away ahead. The weather and the time of day are CSS over the same
picture (`.stagemap.real` in `index.html`). A step to another stage flies there over the two maps (`src/mapFlight.ts`),
through mist where neither reaches. `src/mapWeather.ts` puts dark
clouds clear of the stage on a rainy map and light ones on a foggy one, lets rain fall past the camera (`src/mapRain.ts`) and fades from one weather to the next. A stage without a map file shows its photo and its own outline map.

The stages' and championships' pictures (`src/assets/stage-*.webp` and `champ-*.webp`, 2560 × 1440, cropped by the menus)
show what sets each stage apart: a bridge, a farm, a lake, a view. `tools/stagePhotos.html` (run `npm run photos` and
open the address it prints in Chrome) drives
the real game to each place in its list and saves the view, so they are all retaken in one go when the look of the
stages changes; `?only=Grinsbol,Botten` takes just those stages', `?champs` the championships' only. A new stage gets
a line in that list. The classes' pictures (`src/assets/class-*.webp`), one car of each class at dusk with its
lamps lit (the Ljung on Åsterud, the Kaze on Broby, the Sora on Valsfäboda and the Volpe on Holmbäck), are taken in
the same run, or alone with `?classes`; retake a class's picture when its car's model changes. Each class picture is also
saved at 3840 × 2160 (`class-*-4k.webp`), rendered at that size, for screens of 3200 physical pixels (width × pixel ratio)
and up: `index.html` sets `data-picture-size="4k"` on them, which `classImage` and the menu backdrop (`menuPictures`
in `vite.config.ts`) follow, so smaller screens never load the big files.
The class page (Klasser, `ladder` in `src/career/menus.ts`) shows a picture of the highlighted car itself instead
(`src/assets/car-<name>.webp` and `-4k`, `carImage` in `src/images.ts`): the car on a stage by day, in dry weather, with its lamps lit (`&lampor`),
in the right of the frame so the page's text panels (top left and along the bottom) leave it clear. `?cars` takes just
those, `?cars&only=Kaze 1.8 R` just that car's; a new car gets a line in `CARS` in `tools/stagePhotos.html`, and its picture is retaken when its model changes.
The night cup's own picture (`src/assets/cup-midnight.webp`) is taken in the same run, or alone with `?cups`.

## The stages

All stages are real roads (`src/physics/real/`): special stages from Rally Sweden (snow, and three driven as
autumn gravel), Royal Rally of Scandinavia (gravel) and Midnattssolsrallyt in Södermanland (gravel), split into stages of 2.7–6 km and named after places along
the road. Each championship ends with one of its stages driven backwards ("baklänges"). The geometry comes from OpenStreetMap and the elevation from the road surface in
Lantmäteriet's laser-scanned terrain model (see `tools/stages/README.md`). Beyond 260 m from the road the hills are made up, except on
Önskanäs, Västerbäck, Ytterkolksele and the whole of Grinsbol–Åsterud, Larssäter–Stor-Jangen and Södra Hulteby–Lungsund, also when their parts are driven
as short stages: the real land and its forest out to 3.2 km, in a haze of its own (`src/render/farLand.ts`). The wind turbines over the forest on Sälsjön and Baksjön and the television mast at Granlundsberget are the real ones (`src/render/turbines.ts`).

| Championship | Special stage | Stages |
|---|---|---|
| Skogsrallyt | Värmskog (gravel) | Grinsbol, Tollesrud, Åsterud at dusk, Åsterud baklänges at dusk |
| Tallmoklassikern | Royal Forest (gravel) | Södra Hulteby, Ämten, Lindås, Lungsund, Lindås baklänges |
| Myrkullarallyt | Gårdsjö and Colins (gravel) | Botten at dawn, Rannsjön, Larssäter, Stor-Jangen, Stor-Jangen baklänges |
| Ljunghedsrallyt | Ängebäckstorp and Ölme (gravel) | Sundstorp, Bäckelid, Niklasdamm, Broby at dusk, Broby baklänges at dusk |
| Vinterrallyt | Bygdsiljum (snow) | Åsjön, Altarliden, Bergtjärnen, Torpet, Trollberget at night, Trollberget baklänges at night |
| Forsrallyt | Bäck (snow) | Näs, Rickleån, Valsfäboda at dusk, Valsfäboda baklänges at dusk |
| Sommarrallyt | Kåretorp and Stocktorp, Midnattssolsrallyt 2025 (gravel) | Kärrsätter at dawn, Stora-Åsa, Vikmanstorp, Vinsätter at dusk, Vinsätter baklänges at dusk |
| Israllyt | Andersvattnet (snow) | Storberget, Hösjöälven, Röjmyrberget, Flarkån at dusk, Flarkån baklänges at dusk |
| Sjörallyt | Stensjön and Lövhöjden (gravel) | Sälsjön at dawn, Baksjön, Gräsjön, Svartåna, Västana, Göranstorp at dusk, Göranstorp baklänges at dusk |
| Kustrallyt | Västervik (snow) | Lustigkulla at dawn, Högforsen, Grubberget, Rönnäs, Ristråsk at dusk, Ristråsk baklänges at dusk |
| Höstrallyt | Vännäs, Sarsjöliden and Kolksele (autumn gravel) | Håknäs, Granlundsberget, Västerbäck, Önskanäs, Ytterkolksele, Holmbäck at dusk, Holmbäck baklänges at dusk |
| Sörmlandsrallyt | Dremo and Älgsjötorp, Midnattssolsrallyt 2025 (gravel) | Kråksten at dawn, Fålludden, Stocksjö, Olofslund, Svenstorp, Samuelstorp at dusk, Samuelstorp baklänges at dusk |
| Värmlandsrallyt (long) | Grönlund, Värmskog, Gårdsjö, Colins and Bjurerud, Royal Rally of Scandinavia 2025 (gravel) | Grönlund–Backarna, Grinsbol–Åsterud, Botten–Rannsjön, Larssäter–Stor-Jangen, Berget–Bjurerud |
| Vänerrallyt (long) | The Träfors shakedown, Stensjön, Bäckelid, Ängebäckstorp and Lövhöjden, Royal Rally of Scandinavia 2026 (gravel) | Sanda–Ölmskog, Sälsjön–Svartåna, Norenberg–Sten, Gräsås–Östra Hult, Västana–Göranstorp |
| Mälardalsrallyt (long) | Rally Bergslagen 2026 in Västmanland, all eight special stages (gravel), only here | Hemlinge, Lisjö–Färna, Staffas–Tarmansbo, Bockhammar–Rönningen, Godkärra, Ormkärret–Trummelsberg, Botvidstorp–Gullarsbo, Trugsbo–Djupebo |
| Västerbottensrallyt (long) | Bygdsiljum, Andersvattnet, Bäck, Vännäs, Sarsjöliden, Kolksele and Västervik, Rally Sweden 2026 without the Umeå stages (snow) | Åsjön–Trollberget, Storberget–Flarkån, Näs–Valsfäboda, Hössjö–Kallhöge, Sarsjön–Fällfors, Pengfors–Mjösjö, Lustigkulla–Ristråsk |
| Dalarnarallyt (long) | Nattkröken 2024 in Dalarna, all five special stages (gravel), only here | Dalvik–Nysveden, Nya Larsbo, Saxrönningen–Matsbo, Vibberbo–Larsbo, Tunkarlsbo–Lexsjöbo |
| Midsommarrallyt (long) | Midnattssolsrallyt 2025 in its running order, all eleven specials with each road once (gravel) | Kråksten–Olofslund, Kärrsätter–Stora-Åsa, Vikmanstorp–Vinsätter, Öknaby–Solberga, Klickesta, Tybblenäs–Ramsjöhult, Stubbetorp–Jutstugan, Svenstorp–Samuelstorp, Knutsberg |

Every championship can be driven in every car class; the table is in the career's order. The long championships run
one real rally's special stages whole (`long` in `CHAMPIONSHIPS`), listed after the short ones. Some long stages are driven only whole, so their parts are no stages of their own. They pay per stage, as if each were a
7.5 km part (5 km plus a 50 % bonus), not per km: repairs cost the same per service however long the stage was.

Rally Sweden's stage maps have GPS points (Vännäs, Sarsjöliden, Kolksele and Västervik were fitted by matching the map's
red line against the road network in OpenStreetMap instead); Royal Rally's stages are traced from the rally's
overview map (about 26 m per pixel) and can be off by ±50 m. Midnattssolsrallyt's stages follow the organiser's GPS
line from the rally's tracking map (tulospalvelu.fi), routed over OpenStreetMap to within 10 m of it. Where a forest road is missing from OpenStreetMap it is
traced from the map, or drawn by hand on Lantmäteriet's laser scan where the scan shows the map's line runs where
there is no road. Where the stage turns at a junction, the corner is the map's, on a 10 m arc through the junction's mouth,
and the road straight on is closed with bales in front of its barrier; barriers facing the driver there are taller, with a board of red and white arrows the way the stage turns; other tight corners are eased so the car gets
round and widened. The gradient is capped at 12 %,
and after the finish there are 240 m to stop in. Beyond the road edge the terrain follows an average of
the surrounding road, so there are no ledges on the inside of tight corners. Road data © OpenStreetMap
contributors, ODbL 1.0; the derived data in `src/physics/real/` is shared under the same licence.
Along the road stands what the map shows: fields with fences and bales, farms, lakes and
ponds, power lines and bridges over streams (`src/physics/real/landmarks.ts`). The buildings stand where the map has them, as large
and turned as there, but it hardly ever says what they look like: `src/render/houses.ts` makes that up from a building's size
and its id in OpenStreetMap (`src/physics/real/houseIds.ts`, made by `tools/stages/house_ids.py` after `roadside.py`), so it looks
the same on every stage and in both directions, and a farm's buildings match. One without an id is a plain red house. Buildings the
map lacks come from Microsoft's Global ML Building Footprints (CDLA Permissive 2.0), through `tools/stages/<stage>/houses.json`:
`tools/stages/footprints.py` writes it for every stage but Bygdsiljum's and Andersvattnet's, where Microsoft has no data. The farm at
Bockhammar is put in by hand, with the walls and roofs photos show. Ebba
Brahe's pavilion there is drawn as it really looks (`src/render/lusthus.ts`), from photos on Wikimedia Commons, and the
ironworks' ruins at Trummelsberg stand as a museum has measured them (`src/physics/real/ruins.ts`, `src/render/ruins.ts`). Spectators stand behind tape at Colin's
Crest, where boards show how far a car jumps (`src/render/testSigns.ts`), at starts and finishes and on the inside of the approach to some corners, wherever a driver can see them past the
trees, and cheer as you pass (`src/physics/crowdSpots.ts`, `src/render/crowd.ts`). They are graphics only.
A stream under a bridge runs where the map has it, also along the road, at the water's level in the laser scan
(`Stage.courses`); without that data (own stages, made-up ground) it runs straight off to both sides.
The forest is as dense and as tall as the laser-scanned crown cover and tree height in Skogliga grunddata
(Skogsstyrelsen/SLU, `src/physics/real/forest.ts`), clear-cuts and all, with as many birches, aspens and pines among the
spruces as SLU Skogskarta gives: birches green in summer and bare in winter, pines with a tall stem, dead boughs up it and a ragged
crown, spruces with boughs drooping to the ground and out over the roadside, with snow along their backs in winter
(`src/render/trees.ts`). The trees more than 12 m from the road have fewer boughs (`FINE_TREES` in `src/render/stage.ts`).
The scripts that generate the stages, including where on the map each special stage lies, are in
`tools/stages/` (see the README there).
The tests also run two fictional stages with known junctions and surfaces (`tests/stages.ts`).

Autumn stages (`autumn` on the stage) turn the birches and aspens yellow, orange and red (45 % of the trees on
stages without forest data)
(graphics only: the trunks are the same in the physics), with withered ground, stubble fields and more rain
and fog.

Rocks, big stumps and silage bales stand where cutting a corner would pay, drawn by hand per stage part in
`src/physics/real/hazards.ts`. Rocks and stumps hit like a tree trunk, but a car flying over passes; a bale is shoved
aside like the fields' bales. The co-driver doesn't warn of them. The obstacle editor draws them: `?webgl&etapp=<part>&hinder` on the dev server flies a camera over the stage
(drag to look, WASD, E/Q up and down, Shift fast), a click places a rock, a stump or a bale (T switches), a right click removes
one, a click on the map beside it jumps there, and Enter saves the file and reloads the page where the camera was. A stage whose obstacles change goes up a minor
version; its records still apply.

Winter roads are ploughed narrower than the mapped width, with room at junctions and timber landings.
Studded and friction tyres grip the packed snow better and bite harder under the foot brake. A short handbrake
tap on the keyboard builds up to full force over half a second. A wheel skimming the soft edge of a bank loses
little speed. Drag increases with depth until the hard core resists the impact and can dent the car. Every car always has its low beam and tail lights on. High beam is on from the start at night, dusk and
dawn, with the light bar if it is on the roof, or at the front at night and in rain; L switches (`src/beams.ts`). The beams light the road at dusk, dawn and night (`light` on
the stage), in rain and fog, and with a light bar fitted; on other days only the lenses are lit. A hard frontal hit breaks the lamp on that side,
and a broken lamp gives no light (`Car.lamps`). A lamp's glass is drawn from where in its field each point sits
(`addLens` in `src/render/carMesh.ts`): ribbed glass over a reflector when it is off, hot round the bulb when it is lit,
the same in every light. The reversing lamps light up in reverse gear. The tail lights brighten under
braking; where the beams light the road they also cast a red glow on the ground behind the car (much stronger
under braking), and the lit snow throws a faint light back onto the body. On a dry winter night grains of snow
glitter in the beams and become streaks with speed (`glitter` in `src/render/weather.ts`). In the dark the lamps' lenses
bloom (only emissive surfaces, through an MRT pass; `bloom` in `LIGHTS`, none by day). In Fri körning you first choose a championship and then a stage, on Enstaka lopp's screen (see Stage leaderboards).
The long championships' stages are whole special stages with all the parts in one run (`FULL_STAGES` in
`src/physics/stage.ts`, named after the first and last part, e.g. Åsjön–Trollberget, 25.6 km); Fri körning and
Enstaka lopp list them under their long championship, not under the ordinary ones that drive their parts. The parts overlap by 100 m, so they are joined where the next part's
first points fit; the medal times are the parts' added up.

The `water` surface (fords where the road dips into a stream: the water slows the car, grips
worse and sprays to the sides) is still there, but no stage has fords right now.

The weather is randomized per stage (`src/physics/weather.ts`): sunny or overcast, sometimes rain, fog or roads still wet after rain,
and on winter stages snowfall, fog or thaw (about one winter stage in six: wet slush on the packed snow).
Overcast changes only the light: faint shadows under a grey sky, white over snow (half the dry winter days).
In a championship (`championshipWeather` in `src/career/championship.ts`) the stage before rain is overcast, it never rains on more than two stages
in a row, and the stage after rain has wet roads under sun or cloud, with grip halfway between dry and rain (`WET_ROAD`).
Rain makes tarmac, gravel and mud more slippery. Studded tyres lose grip in thaw, while friction tyres
grip the slush better than frozen snow.
On wet roads the ground darkens and its wheel tracks and pools mirror the sky, as does the cars' wet paint while it rains; in thaw the same water turns the snow road
to grey slush, most in the wheel tracks (`WetMaterial` in `src/render/stage.ts`); while rain falls, rings spread in the pools;
lakes and streams always mirror the sky over a made-up treeline, in winter as black ice with snow drifts and cracks (`WaterMaterial` in `src/render/landmarks.ts`);
fog and snowfall only shorten the view distance. The wheels leave marks that fade (`src/render/tyreMarks.ts`): rubber where
they slide on tarmac, prints that close in seconds on a wet road, scraped gravel and snow, and tracks of soil in the grass.
On winter stages the body presses the drawn snowbanks down (`src/render/snowDents.ts`), and the holes lie until a restart; the physics' bank stays whole.
The body throws sparks (`src/render/sparks.ts`) where the underbody strikes a gravel or tarmac road, as after a jump, and where it hits a bridge's rail. Nothing else it hits does.
The tyre menu shows the weather and the grip with the weather included, and
the championship's opponents drive slower in bad weather. `?vader=soligt|mulet|wetClear|wetOvercast|regn|dimma|snöfall|tö` forces
a weather for debugging; half of foggy stages have the fog thicker in the dips (below the road's mean height within 300 m) and
a little thinner above, and three dawns in ten have mist in the dips whatever the weather; `&dimma=sänkor|jämn` forces it, in any weather, or not. One rainy stage in seven has a thunderstorm with 2–4 lightning flashes; `?vader=åska` forces it.
On stages with fog in the dips, `src/render/fogBanks.ts` maps the banks to the road profile and a lower layer of
drifting mist to the ground nearby. The two are sampled up to 180 m ahead before temporal anti-aliasing.
On the dev server, `fog.html` opens Grinsbol at dawn. The stage, light and weather selectors reload the stage.
The position, camera and fog controls update live. Jump to the next dip or compare with the previous single layer.
The copy button saves the current setup as a link. Set both densities to zero to see the base weather alone.
Try `fog.html?at=1500&camera=low&light=night&weather=fog` for the headlights or `camera=photo` for the tail lights.
The lamps are on in every preview. Beam strength and width, tail light strength and reach affect only light
scattered in the air. Set both strengths to zero to compare with the same fog and road lighting.
Beam pitch and upward spread affect the main headlamps only. Try the bales at
`fog.html?at=139&light=night&weather=fog&wind=0` and add `&pitch=3.8&upward=1` for the previous beam profile.

Volumetric shadows use the middle sun cascade and two depth views shared by each pair of lamps.
In `fog.html`, the three shadow sliders control sunlight, headlights and tail lights independently.
The sunlight's shadow is also scaled by how much sun the weather lets through (`sunlit`), so it is faint in fog.
A zero lamp shadow strength skips its depth pass. Both lamp shadows start off in lite mode.
Use `?noFogShadows` on the stage to omit all volumetric shadows while keeping the fog and surface shadows.
Use `fog.html?perf&light=night&weather=fog&at=1500` to compare frame times and pass counts live.

Before each start you choose tyres; the menu shows the stage's surfaces and weather and preselects the tyre with the
best average grip in that weather (`bestTyre` in `src/physics/stage.ts`, grip from `gripOf` in `src/physics/weather.ts`):

| Tyre | id | Best on | Weak on |
|---|---|---|---|
| Tarmac (Asfaltsdäck) | `tarmac` | dry asphalt | anything loose |
| Gravel (Grusdäck) | `gravel` | gravel, mud | snow |
| Friction (Friktionsdäck) | `snow` | snow in thaw; copes everywhere | nothing badly, best nowhere dry |
| Studded (Dubbdäck) | `studded` | packed snow | asphalt (studs slide), thaw slush |

Besides its grip (`TYRE_GRIP`), a tyre can shape its own grip curve per surface (`TYRE_SHAPE` in
`src/physics/surfaces.ts`, factors on the surface's peak slip angle and curve factor, 1 where unset). The studded
tyre uses it on snow: the studs bite, so the peak comes at a larger slip angle and the grip falls off less past it,
which makes it more forgiving in a slide. In thaw, friction tyres on the snow road use the same slush model
(common F) for every drivetrain and input device. It sets the peak slip angle, braking and lateral grip
per wheel and boosts traction on driven wheels only. Snowbanks keep their own surface. The RWD keyboard
throttle cap is separate from the tyre model.
The road is a spline through control points, and each point has elevation, width and surface
(the surface applies until the next point). On the real stages the width follows the road's type in OpenStreetMap:
forest tracks 6 m, small roads 7 m, larger ones 8 m, and at least 8 m in tight corners. Off the road there is a
ditch and then mud.

The clock starts when the car passes the start gate and stops at the finish gate, with two splits; a line up the right edge
is the stage, with a tick at each split and a dot where the car is.
After the finish time slows down to a standstill within about a second, freezing the car a few metres past the
line while the camera circles it, and a finish screen shows the time, splits and comparison with the record, with the choices Kör igen and Huvudmeny.
The finish screen has a top-down map of the stage where each 25 m piece is coloured green or red by how
much time the run gained or lost against the previous record's ghost, plus where you lost and gained the most.
The best time is kept per stage and car class, so a class 2 time is never the one to beat in a class 1 car
(the stage menu shows the best in each class). It is saved in the browser (localStorage), together with
a ghost: the best run recorded at 20 Hz, which is driven as a translucent car beside you. The ghosts are in
IndexedDB, since localStorage is too small for one per stage (`src/records.ts`).

The sound follows the camera (`src/soundView.ts`): each view has its own levels for the exhaust, intake, tyres, body, crowd and crashes,
and left, right, nose and tail are heard where they are in the picture. Everything is tuned from the near chase camera, which changes nothing.
`sound.html` (dev server only) plays each view. At the output a ceiling bends what would clip, and the rest
steps back for a hard knock from the suspension (`src/soundMix.ts`). Snow against the underbody and wheel kicks are handled in
`src/bodySound.ts`. Bumps and landings share a compression sound (`src/suspensionSound.ts`).
The whole sound is built behind the loading screen and waits, suspended, for the first key press or click, as browsers demand:
building it takes tenths of a second, which is not to happen as the driver presses the throttle.

The co-driver reads pace notes with the browser's speech synthesis in the UI language (Swedish or English), except on the test track, where the driver picks the way.
Calls normally start at least three seconds ahead (five for tight corners). The co-driver allows extra time for queued speech, approach distances, pauses and linked instructions, aiming to finish each instruction 1.5 seconds before braking or reaching the feature.
The notes are computed from the spline: corners 1–6 (1 tightest) and "lätt"/"slight" (gentle bends that matter at speed) with direction and "lång", "chikan"/"chicane" (two tight corners in opposite directions within 70 m, called by the first), crests, surface changes,
finish and distance between the notes. They are also shown at the top of the screen as a row of up to three signs (`src/noteSigns.ts`),
the next one largest: the arrow bends with the grade, hooks when the corner tightens and makes a U for a hairpin (a turn of at least 135°).

## Own stages (`?bygg`, `?egen=<id>`)

Not in the menus: open `?bygg` (or `?bygg=lat,lon` to start the map there; "Börja där jag är" moves it to the
browser's position, and it opens there by itself once the page may see it), click a start and a finish on the map,
and the page routes along OSM roads between them (Dijkstra over the Overpass ways, preferring tracks and small roads).
The flags can be dragged; the route snaps to roads within 300 m. Give it a name (suggested from the places along
it), a season and a light, and "Bygg sträckan" builds it in the browser, from the same data as the real stages:

- **Road**: the OSM ways, resampled every 20 m, smoothed, with corners eased to at least 30 m radius except where the
  route turns at a junction, which keeps the map's corner on a 10 m arc; width and
  surface from the tags (`widths.py`), spurs at junctions (from the start's own junction on, each as wide and paved
  as its road on the map, a paved one as wide as the laser scan measures it, so a tarmac main road at the start or
  the finish is drawn as one), landmarks (fields,
  farms, bridges) from a second Overpass query, and from it the real buildings within 220 m and the roads that carry
  on from the crossing roads (`roadside.py`). Past the finish the route carries on 160 m along the straightest road
  on the map, through the finish's junction, as the road to stop on; where the roads end first, a made-up straight.
- **Heights**: Lantmäteriet's laser model (Markhöjdmodell) read in range requests from its 10 km tiles, levelled
  across the road (`lidar.py`); if that is not configured or covers less than 90 % of the road, the elevation tiles.
  Grades are capped at 12 % (`cap_grade.py`).
- **Ground**: with laser heights, the real ground beside the road from the same model, on the real stages' three
  grids (`ground.py`): every 5 m out to 50 m, every 20 m out to 260 m, and the road and its ditches every metre out
  to 13 m. It about doubles the laser data a build reads. Without it (no laser heights, the model lacks more than
  5 % of the cells, or the fetch fails) the ground is made up. A stage over 8 km wide east to west, or with more
  than 160 m between its lowest and highest ground, gets no metre grid.
- **Forest**: SLU Skogskarta (species shares) and Skogliga grunddata (density, height), 3 × 3 means encoded like
  `forest.py`. A stage without forest data still builds.

Limits: 1–10 km along the road; one stage per account a day, and 10 a day for all players together, so when
the day's stages are gone the page says to come back tomorrow. A build first takes a ticket that reserves one of
the day's stages for an hour and limits the area it may read. The stage is saved on the sync server and gets a
link, `?egen=<id>`, which anyone can open to drive it freely as a single stage, with your own best time and ghost
for it (records under `egen <id>`; there is no leaderboard). It opens on the same stage page as the game's stages, with
its map from the air: `land.ts` (a port of `maps.py`) fetches the land around it from Overpass the first time and keeps
it in the browser; until then, or if the map server does not answer, the road lies over mist. "Dina sträckor" under the panel lists the account's
own stages, to drive again, copy their links or delete them (`POST /v1/stages/mine` and `/v1/stages/delete`; a
deleted stage's link stops working within the 5 minutes it may be cached, and the day's build stays used). A stage is stored as built: heights, ground, houses
and forest don't change when the builder gets better, and a stage built before the ground was read keeps its made-up ground. Needs the sync server (`VITE_SYNC_URL`).

- Browser: `src/custom/` — `builder.ts` (map page, Leaflet), `make.ts` (fetching and building), `build.ts`,
  `roadside.ts`, `ground.ts` and `land.ts` (port `tools/stages`' scripts; keep them in step), `rasters.ts` and `geo.ts` (TIFF tiles in range requests),
  `protocol.ts` (the stage format and its checks, shared with `sync/`), `client.ts` (server calls).
- Server: `sync/src/stages.ts` — the `CustomStages` Durable Object (stages, their ground in a table of its own,
  tickets, daily counts) and a proxy for
  the SLU and Lantmäteriet files (they send no CORS headers), which reads only ranges, only within the ticket's
  area, rate-limited by the `DATA` binding. The laser heights need Lantmäteriet's login as secrets:
  `wrangler secret put LM_USER` and `wrangler secret put LM_PASS` in `sync/`.
- Tests: `npm run test:custom` (routing, profile, forest encoding, the ground grids, the TIFF readers, a car driving a built stage)
  and the "Own stages" part of `npm run test:sync`.

## Architecture

```
src/physics/   pure TypeScript, no browser code (also runs in Node)
  car.ts         rigid body (6 degrees of freedom), suspension per wheel, wheel spin, assists
  tires.ts       "Pacejka-lite": normalized slip vector gives a friction ellipse
  surfaces.ts    surfaces and tyre types as plain data (grip per combination)
  drivetrain.ts  engine curve, turbo boost, clutch, gearbox (auto/manual), differential
  collision.ts   sequential impulses against static boxes and the ground
  params.ts      the cars (fictional), in four classes
  world.ts       base world; its playground (washboard, jump, wall) is a physics-test fixture
  stage.ts       stage as a spline with elevation, width and surface per control point
src/account/   account: protocol (shared with sync/), recovery key, sync in the browser
src/custom/    own stages: map page, building from OSM, laser and forest data (see "Own stages")
sync/          the sync server (Cloudflare Worker, Durable Objects)
src/render/    Three.js (WebGPU), clay look, deformable body, terrain, dust and tyre marks per surface, sparks, debug
  bodies/        each car's dimensions for decals, dents and tail lights
  models/        cars modelled in Blender (generated files, see below)
blender/       Blender sources: a build script and a .blend per modelled car
src/main.ts    game loop: fixed physics step at 240 Hz, rendering decoupled
tests/         physics tests with expected ranges
```

### Cars from Blender

Every car is modelled in Blender (Kvarn 240 GL and Turbo share a model); `src/render/bodies/` only gives each car's
dimensions for the decals, the dents and the tail lights. `blender/<car>/<car>.blend` is the source (e.g. `blender/brenner5t/brenner5t.blend`): edit it in Blender and transfer it to the game with

```sh
blender -b blender/brenner5t/brenner5t.blend -P blender/export.py -- ao   # writes src/render/models/brenner5t.ts and rims/brenner5t.ts
blender -b blender/brenner5t/brenner5t.blend -P blender/render.py -- /tmp/brenner   # the whole car and close-ups of the parts
```

The model is in the car's coordinates (origin at the centre of mass, the ground at y = −0.486) with Blender's
X = x, Y = −z, Z = y, so the car points towards −Y. The objects in the *Export* collection become the car's parts:
`body` and `body_…` (a car's doors, bumpers, bonnet and tailgate) are panels that dent separately, get their own
outline (so their seams show as lines) and have their origin at the car's; `blender/bonnet_panel.py` cuts the bonnet out
of a finished model; the others are loose details that fall off (`flap…` = mud flaps, `pod…` = auxiliary lights, only
class 2). The object `wheel` is a whole wheel with the outside towards +x, mirrored on the right side. The export
splits it: the rim goes to a file of its own (`src/render/models/rims/`), the rest stays with the car as the part `tyre`. So any car
can wear any car's rims (`CarModel.rim`), drawn in its own rims' size and seated by where the rubber takes over from the rim (`lip`);
`crash.html?webgl&car=Sora&rim=Kaze` shows them. The colour is chosen per face by the material's name
(`paint`, `shade`, `glass`, `black`, `dark`, `chrome`, `lamp`, `amber`, `tail`, `reverse`, `plate`, `white`,
`gold`, `rubber`); `paint` and `shade` follow the car's paint. The
*Reference* collection (wheels and ground) is not exported. `blender/<car>/build.py` builds a new .blend from
scratch and overwrites the old one. The build scripts decimate the body after colouring with `blender/simplify.py`
(colour edges and sharp edges are locked), so the mesh stays close to the shape with a third of the triangles.
A converted car's paint can be thinned out with `blender/reduce.py` to the fewest triangles that keep each panel within
3 mm, leaving lamps, grilles, glass and trim at full resolution.
The Kvarn 240 is built from scratch as cast panels, as the Ljung 1600 S below (`blender/kvarn240/cast_body.py`): four doors,
wings, bonnet, boot lid and roof that dent separately, black bumpers over a painted valance, black window frames, the square
lamps and the grille cast in the front face and the tail lamps round the rear corners. The Turbo's own parts are named
`<part>@turbo` and shown on the car whose body shape says `trim: 'turbo'`: five-spoke alloy wheels on lower tyres, a black
grid grille and a lip spoiler on the boot lid. `kvarn240.blend` is that recipe's output and is not edited.
Its front wings, valance, bumpers, both grilles, the headlamps, the indicators, the tail lamps, the boot lid, the deck, the rear wings, the tail panel, the rear window and the roof are then worked over by hand: the finished parts lie in
`blender/kvarn240/parts/`, and the recipe puts them in the places of its own (`delivered()` in `blender/cast_part.py`).
The recipe works in its source's size, and the game's file is saved 6.8 % larger, at the car's real wheelbase of 2.645
m. Behind the Turbo's alloys the brake is parts of its own, a disc that spins and a caliper that stands still
(`disc@turbo`, `caliper@turbo`), with a part for Borrade bromsskivor and for Större bromsskivor (`disc+drilled@turbo`
and the like); the GL's closed wheels show none.
The Volpe is built from scratch as cast panels the same way (`blender/volpeTurbo/cast_body.py`): four doors, wings, bonnet,
tailgate and roof that dent separately, painted bumpers, the four round headlamps in their black surround, indicators, fog
lamps and tail lamps as units, the raised roof spoiler as the part `wing` and white multi-spoke rims. Its source has no seam
between the bonnet and the wings or round the tailgate: those were drawn by hand on sheets of the source and are in the
recipe. `volpeTurbo.blend` is that recipe's
output and is not edited. Its front wings, doors, rear wings, sills, grille, indicators, fog lamps, tailgate, tail and reversing lamps and
rear bumper are then worked over by hand: the finished parts lie in `blender/volpeTurbo/parts/`, and the recipe puts them in the places of its own. Behind the rims a slotted and drilled disc (`disc`) spins past a long red caliper (`caliper`)
that stands still: a works car has its large brakes from the start.
The Brenner is cast the same way as the Ljung 1600 S below (`blender/brenner5t/cast_body.py`), from a source without
colours, so its colours follow photographs: doors, wings, bonnet, roof and a boot lid whose top is the spoiler, all
denting separately, painted bumpers, a ribbed grille, the small and the large headlamp in one lens with its clear end, the
indicators and the clear lamps in the bumper, the black panel between the smoked tail lamps and white multi-spoke rims. The source
is scaled to the car's real length, and the physics follows its wheelbase, its track and its wheels' size. `brenner5t.blend` is that recipe's output
and is not edited. Behind the rims a slotted and drilled disc (`disc`) spins past a long red caliper (`caliper`) that
stands still: a works car has its large brakes from the start.
The Henry Mesa 2.0 Turbo 4x4 is cast the same way as the Ljung 1600 S below (`blender/henryTurbo4x4/cast_body.py`): four doors,
wings, bonnet, boot lid and roof that dent separately, painted bumpers, the lamps cast in the front face and round the
rear corners, the deep front bumper with its fog lamps and its slot, the side skirts, the wing on the boot lid (`wing`)
and lattice rims, which are drawn from photographs: the source's have no lattice. Where the source shows no shut line
the recipe places one and says so.
`henryTurbo4x4.blend` is that recipe's output and is not edited. Its brake is parts of its own, a disc (`disc`) that
spins and a caliper (`caliper`) that stands still, with the larger, slotted and drilled disc and the long red caliper
that Fyrkolvsok puts on. The rally car comes with them.
The Ljung 1600 S is built from scratch as panels cast from its high-resolution AI-generated source
(`blender/ljung1600/cast_body.py`, with the method in `blender/cast.py`): every panel of the body, the glass, the bumpers
and the lamps are meshes of their own, measured on the source inside its seams, and the strip, the mouldings, the
wipers and the underside are plain shapes laid on them. `ljung1600.blend` is that script's output and is built, not
edited.
Its front bumper, grille, headlamps, indicators, valance, intake, spoiler, front wings, doors, sills, rear quarters,
rear flares, boot lid, the panel under it, rear bumper, apron and tail lamps are then worked over by hand: the
finished parts lie in `blender/ljung1600/parts/`, and the recipe puts them in the places of its own (`delivered()` in
`blender/cast_part.py`).
The model also has a roof wing ('roofwing': a curved blade between two small endplates, each with a tab bolted to the
tailgate's frame, plain sheets laid out after photographs), which the game puts on only when the garage part Takvinge
is fitted (`roofWing` in the car's parameters).
It presses the rear axle down with the square of the speed (`aero.rearClA`, about 10 kg at 100 km/h) and adds a little
drag. Its brake is parts of its own, a plain disc (`disc`) that spins and a grey caliper (`caliper`) that stands still:
Borrade bromsskivor drills the disc, and Större bromsskivor puts a larger one on, with the caliper moved out over its
edge.
The Corbeau 5 1.6 GTi is cast the same way as the 1600 (`blender/corbeauGt/cast_body.py`), with its frame set by hand
from the real wheelbase, as the car had no model before: the door and rear side windows' glass and their black frames
drawn by hand, the roof cast smooth over the source's sunroof, a black bumper bar with a red stripe over a painted
valance with fog lamps, the tail lamps divided as on photographs, black arch flares and a black rubbing strip with a
red stripe (the palette's `red`). `corbeauGt.blend` is built, not edited.
Its front (bumper, grille, valance and intake, headlamps, indicators, fog lamps), rear (bumper, tail lamps and the
ribbed panel between them), bonnet, black cowl, front wings, sills, doors, rear quarters, tailgate (with its black
spoiler) and rims (twelve round holes, four nuts) are then worked over by hand: the finished parts lie in
`blender/corbeauGt/parts/`, and the recipe puts them in the places of its own.
The Nami 1.6 Roadster is cast the same way (`blender/nami16/cast_body.py`), from a textured source with its frame
set by hand from the real wheelbase: a hardtop cast as one panel with the rear window's black ring in it, painted
bumpers (the front one in an upper and a lower half that meet on its crease, with the air intake cut through), the
pop-up headlamps raised as plain wedges with a round lamp in a black face, smoked oval tail lamps divided as on
photographs and cast from the source's right lamp for both sides, the side windows as flat glass with a black
quarter-light frame, mirrors as skins over sections, an underside for rear-wheel drive and seven-spoke rims in the
original's size. `nami16.blend` is built, not edited.
Its model also has a boot lid wing ('roofwing': a painted blade with the Hoshi's section and free tips, on two
flared legs a third of the way in), which the game puts on only when the garage part Bakluckevinge is fitted: about 6 kg of
downforce over the rear axle at 100 km/h, for 4 km/h of top speed. Its brake is parts of its own, a plain disc (`disc`)
that spins and a grey caliper (`caliper`) that stands still: Borrade bromsskivor drills the disc, and Större bromsskivor
puts a larger one on, with the caliper moved out over its edge.
The Sora 2.0 Turbo is cast the same way as the 1600 (`blender/soraTurbo/cast_body.py`), from a textured source whose
colours show where glass, lamps and black plastic end: painted bumpers (the front one, with the grille's frame, a model of its own swept to the car's seams, with covers over the fog lamps), a bonnet scoop with a black mouth, the wing
and the mirrors as skins over sections cut through the source, and gold rims with five wheel nuts on the hub, in tyres
with a rounded shoulder and thin cuts across it; `soraTurbo.blend` is built, not edited. Its two bumpers, bonnet, sides, mirrors, wing, boot lid and rims
are then worked over by hand: the finished parts lie in `blender/soraTurbo/parts/`, and the recipe puts them in the
places of its own (`delivered()` in `blender/cast_part.py`). Its brake is parts of its
own: a disc (`disc`) that spins with the wheel and a caliper (`caliper`) that stands still beside it, a plain disc and
a small grey caliper as the car comes. A model's part named `<part>+<id>` is for a car with that career part fitted
(`fitted` in the car's parameters, `worn()` in `src/render/variants.ts`), where it takes the plain part's place: the
Sora's `disc+calipers` and `caliper+calipers` are the larger, slotted and drilled disc and the long red caliper that
Fyrkolvsok puts on. The other cars' wheels that show their brakes have them laid the same way, by
`blender/brakes.py`.
The Sora II 2.0 Rally, the class 4 works car, is cast the same way (`blender/soraRally/cast_body.py`) with about a
half more triangles than the others (33,100), spent where the car is looked at: a front bumper with its grille,
intake, brake ducts and slots cut and given backs and bars, headlamps from a model of the unit alone, drawn out
to the car's opening (a black shell with two lamps deep in it, each in its own tunnel behind its own glass,
looking straight ahead), a bonnet with a scoop and slats in its mouth, a roof scoop, mirrors and a wing on tall
end plates as skins over sections cut through the source, black mouldings round both screens and a seal along
the frameless doors' glass, a boot lid and tail lamps cast on their own seams, a rear bumper whose right half has
an arch over the tail pipe, and ten-spoke gold rims with the source's own windows, stretched out to a thin lip, 48
segments round, in a tyre with a rounded shoulder and thin cuts across it, over a slotted and drilled brake disc with a
caliper (`caliper`) that stands still as the wheel spins. `soraRally.blend` is built, not edited.
Every cast car has that tyre, in its own size (`blender/cast_tyre.py`; the two Soras' and the Henry Lens's recipes have
their own copies).
The Henry Lens 2.0 Rally, the class 4 works hatchback, is cast the same way (`blender/henryHatch/cast_body.py`), at
31,800 triangles: a bonnet with two vents cut in it and a dark floor in each, a front bumper with its intake and
brake ducts cut and given backs and bars, headlamps as a clear lens over a model of the unit's own (a chrome housing
with two bowls that light, a chrome ring round each, and the indicator's amber dome, set back in a black frame and
turned to face the way the lens does), a
roof scoop, a spoiler on the roof's rear edge, a tailgate in two painted halves either side of its ledge with a
black band round its glass, a rear bumper with fog lamps in pockets and an arch over the tail pipe on the right, a
mirror on the left only, as the car it is modelled on has, and white rims with 24 slots and four nuts, drawn after a
photograph, since the source's slots are dents the rim tool does not read. The source is 5 cm longer, 7 cm wider and
9 cm taller than the car it is modelled on, so what is built is drawn in to that car's size, 4.152 x 1.77 x 1.42 m,
with the wheelbase kept. `henryHatch.blend` is built, not edited.
The Corbeau 6 2.0 Rally, the third class 4 works car, is cast the same way (`blender/corbeauRally/cast_body.py`)
at 33,600 triangles: a front bumper from a model of its own, bent to the car's seams and then worked over and delivered
finished with the wings' front corners (5,700 triangles: the bar between the grille's two slots, a deep black intake, a
tall brake duct at each side, cover plates, fasteners and the black lip), a bonnet cast from in front and above with the lip over the grille, clear headlamp lenses over a unit delivered
finished (`blender/corbeauRally/parts/`: a round reflector, one in twelve facets and an indicator), a
roof scoop, tail lamps that stand out of the body as pods, round reversing lamps, a wing from a model of the wing
alone (3,800 triangles, drawn out to the car's own), and a wheel from a model of the wheel alone: a white
twelve-spoke rim and a gold caliper (`caliper`) in a tyre turned anew. `corbeauRally.blend` is built, not edited.
The Arashi III 2.0 Turbo is cast the same way (`blender/arashiTurbo/cast_body.py`), from a textured source: a painted
front bumper taken from a model of the bumper alone and bent to the car's seams, with a raised frame round the grille,
the large intake (an intercooler behind the number plate, set back behind the opening), the side intakes in painted
recesses and a lip under a step with a slot at each end; a bonnet cast whole, with the air duct sunk in its right half and two fields of louvres laid
level with it; the wing's blade, end plates and strut as skins over sections cut through the source, the strut
flaring into the blade and into its foot, with the gap under the blade open and the high-level brake lamp in the
lip it stands on; head and tail lamps in black gaskets, the tail lamps with an amber end round the corner, the
reversing lamp low in the red lens and a black panel for the plate between them; an oval pocket with its flap on each door;
twin tail pipes out of a dark oval silencer, and white five-spoke rims taken from a model of the wheel alone.
`arashiTurbo.blend` is built, not edited. Its brake is parts of its own, a disc (`disc`) that spins and a caliper
(`caliper`) that stands still, with the larger, slotted and drilled disc and the long red caliper that Fyrkolvsok
puts on.
The Bayern 3 Sport is cast the same way (`blender/bayern3/cast_body.py`), from a textured source: both bumpers
unrolled round their corners, the front one's face as one section swept round it and the rear one in an upper face,
a bar, an apron and a lip, with the cut-out for the twin tail pipes on the left only (the panels and seams there
have each side's own height, not the lower of the two); the grille's band as one black surface with two bright
kidney frames and four round lamps in it; the wing as a hoop of sections cut through the source, standing on a rail
along each side of the boot lid; mirrors as skins over sections, the number plate's recess with walls down to its
floor, an underside for rear-wheel drive, and silver spoked rims in the original's size. `bayern3.blend` is built,
not edited. Its brake is parts of its own, a disc (`disc`) that spins and a caliper (`caliper`) that stands still, with
the larger, slotted and drilled disc and the long red caliper that Fyrkolvsok puts on.
The Hoshi 2.0 4WD is cast the same way (`blender/hoshi4wd/cast_body.py`), from an untextured source, so its colours
follow photographs: a painted front bumper from a model of its own, bent to the car's seams, with the rounded nose, the
grille, a ribbed slot, the intake and the round headlamps in it, the tail lamps cast as the source has them, the hatch with its glass, and
the wing on it as a skin over sections of the source (`wing`), with white six-spoke rims taken from a model of the
wheel alone; `hoshi4wd.blend` is built, not edited. Its brake is parts of its own, a disc (`disc`) that spins and a caliper (`caliper`) that stands still, with the
larger, slotted and drilled disc and the long red caliper that Fyrkolvsok puts on. The rally car comes with them.
The Kaze 1.8 R is cast the same way (`blender/kaze18r/cast_body.py`), from a textured source: a painted front
bumper from a model of its own, bent to the car's seams, with the four round headlamps, the indicators,
the air intake with its grille bars and two round driving lamps, and the lip in it; the windscreen in its black band;
the roof's sides one
with the quarter panels; the long hatch with its glass, and the wing on it cast from above with an underside
(`wing`); a painted rear bumper with the plate's recess, a slit across it and a bar under the slit; side skirts,
mud flaps (`flap…`), one tail pipe and white ten-spoke rims. `kaze18r.blend` is built, not edited. Its brake is parts of
its own, a disc (`disc`) that spins and a caliper (`caliper`) that stands still, with the larger, slotted and drilled
disc and the long red caliper that Fyrkolvsok puts on.

### The physics' key choices

- **Fixed step at 240 Hz**, fully separate from rendering.
- **The wheel is solved semi-implicitly** (Rosenbrock). Otherwise the tyre force becomes unstable at low speed.
- The tyre force depends on longitudinal and lateral slip, wheel load (load sensitivity) and surface × tyre type.
- Bulldozing on gravel, mud and snow (`bulldoze` in `surfaces.ts`): past the grip peak a sliding tyre pushes the surface
  ahead of it and gets force back against its slip, so a slide leans on the gravel and a locked car stops sooner.
- Suspension: spring, separate bump/rebound damping, anti-roll bars, bump stops.
- Drivetrain: the clutch slips at launch, the engine's inertia is reflected to the wheels, differential with lock and preload.
- Air: drag with the square of the speed, from each car's own drag area (`aero.cdA`: the original's published drag
  coefficient times its frontal area), and on a car with a wing a downforce over the rear axle with the square of
  its forward speed (`aero.rearClA`, estimated from the wing's size on the model), gone once the wing has fallen off.
- Damage: collisions give impulses per contact point. The panels dent (vertex displacement on the body)
  until they meet the rigid roll cage and then lie over its tubes (`src/render/cageHold.ts`), and the damage affects power, wheel alignment and grip.

### Measured values (see `npm run test:physics`)

| Measure | Result |
| --- | --- |
| 0–100 km/h tarmac, tarmac tyres | ~9.1 s |
| 0–100 km/h gravel, gravel tyres | ~10.9 s |
| Braking 100–0 tarmac / gravel | ~41 m / ~50 m |
| Lateral grip tarmac / gravel | ~0.87 g / ~0.68 g |

The figures are reasonable for a 1250 kg rear-wheel-drive hobby car, but are **not calibrated against real data**.
What remains is to drive and feel.

## Next steps

1. Drive, tune. The feel decides the parameters, not the other way round.
2. More stages and championships (`STAGES` in `src/physics/stage.ts`, `CHAMPIONSHIPS` in `src/career/championship.ts`).
3. What is left from earlier plans: [docs/backlog.md](docs/backlog.md).

## Career

Karriär in the main menu has a wallet that is synced with the account. Money comes from:

- **Daily bonus:** 2 000 kr the first time you open Karriär each day. With a sync server it is paid only after a
  successful sync (so is the weekly challenge's payout), so an old career is never saved over a newer one.
- **Single races:** prize money by time (gold, silver, bronze, otherwise a finishing fee). The car is repaired
  for free afterwards, so the cars in the garage never take damage.
- **Championships** (Skogsrallyt, Myrkullarallyt, Vinterrallyt, Forsrallyt, Sjörallyt and Sommarrallyt, four to seven stages each, and the long Värmlandsrallyt, Vänerrallyt, Midsommarrallyt, Västerbottensrallyt, Mälardalsrallyt and Dalarnarallyt on whole special stages, some at dusk, dawn or night; the prize money grows with the number of stages): you race against seven
  randomized fictional drivers, and the standings are shown after each stage. The placing decides
  the prize money, which is larger than for single races and scales with difficulty (easy ×0.75, hard ×1.25, `DIFFICULTY_PRIZE`); a championship already won on the same difficulty pays 40 % (`REPEAT_PRIZE`). Wins are kept per difficulty (`wonOn`) and shown as trophies: bronze = easy, silver = medium, gold = hard; a win on any difficulty counts towards unlocking (see Classes). The field's best drives at gold time; if you have
  your own records on the stages, the two fastest are placed close to your pace, and if you are faster than the whole
  field, one or two of them find the same speed for the next stage (`src/career/rivals.ts`). Damage carries over between stages, including the parts that have come off; at service you repair with your own
  money or drive on damaged. There is no restart. If you retire, the car is repaired for free
  but you get no prize money. Progress is saved in the browser, since the page reloads between
  stages (`?mastarskap=<tyre>` loads the next stage with the tyres chosen before the reload).
  Back in the career menu, notices in a column down from the top right corner (`src/toast.ts`, three at
  a time, the rest queued) tell what the win unlocked (`newUnlocks`) and the prize money; Visa opens
  the new championship, the classes or the dealer on the new car, and Esc closes the oldest notice
  before it does anything else. A championship unlocked but not opened yet has a Ny badge on its
  picture (not one that was already open in another class), and a car not looked at yet has one after its name at the dealer; both are kept in this
  browser only (`rally.new.championships`, `rally.new.cars`).
  A strip along the foot of a championship's tab has a field per class, 1 to 4 from the left: yellow is
  won, grey open, faint locked (`wonStrip` in `src/career/menus.ts`).
- **Classes** (`Tier` in `src/career/career.ts`, Klasser in the career menu): four, by drive and power, and every
  championship can be driven in each. Class 1, Standard 2WD: front- or rear-wheel drive, 100–155 hp (Ljung 1600 S,
  Corbeau 5 1.6 GTi, Nami 1.6 Roadster, Kvarn 240 GL). Class 2, Sport 2WD: front- or rear-wheel drive, about 200 hp (Kaze
  1.8 R, a front-wheel-drive road car whose engine changes to a wilder cam at 6,000 rpm; Bayern 3 Sport; Kvarn 240
  Turbo). Class 3, Turbo 4WD: four-wheel-drive road cars with the figures of their road-going originals, 220–280 hp
  (Henry Mesa 2.0 Turbo 4x4, Hoshi 2.0 4WD, Arashi III 2.0 Turbo, Sora 2.0 Turbo). Class 4, Rally 4WD: rally-built cars
  with the figures of their originals in rally trim, about 300 hp (Henry Mesa 2.0 4x4 Rally, Hoshi 2.0 4WD Rally, Volpe
  2.0 Turbo 16V Rally, Brenner 5T Coupé Rally, Sora II 2.0 Rally, Henry Lens 2.0 Rally, Corbeau 6 2.0 Rally; the last three are not released yet, so only the dev server has them, see `CARS`). Class 1 is open from the start; three championships won in a class
  open the next one and its cars at the dealer (`TIER_WINS`). Championships unlock per class, in the career's order
  and separately for the short and the long ones: the first three of each are open, and number N (from 4) opens
  once N − 3 of the championships before it are won in that class, so the fourth needs any one of the first three
  and the fifth any two of the first four (`championshipUnlocked`). The long ones open only once every short one is
  open in the class. Wins, trophies, finishes and the best time are kept per championship and class (`resultKey`,
  `championship:class`). The championship list shows each championship once: locked when it is open in no class,
  otherwise with the classes it is open in. Picking one opens a card per class with its cars, prize and trophies or
  what unlocks it (a class without an owned car goes to the dealer's cars of the class first); the championship's
  page then shows that class's prize money and results, and the car is picked among the owned cars of the class.
  A car competes in the class it is built for, never lower than the one it is sold in (`carClass`), and one built up to a class can
  enter it before the wins have opened it. The car is frozen at entry: class, parts and settings stay the same to the end of the championship, and results stay in the class
  they were driven in. The garage can keep a car in a class and suggests the smallest change down to one; see [docs/garage/05.md](docs/garage/05.md).
  A rally-built car is a works car: it wears its works livery (`livery` in `CARS`), cannot be repainted, and comes
  with its competition parts fitted for free (`BUILT_IN`: four-piston calipers, dog box, centre diff, launch control,
  coilovers, anti-roll bars, light bar, sump guard, competition tyres and strengthened rims, but no engine parts); the adjustable ones are
  set in the garage. The others have their own parts in the garage: class 1 cars and the Kvarn 240 Turbo the first
  set, the rest a second set by drivetrain and engine (`set` in `UPGRADES`: centre diff for four-wheel drive, boost
  and anti-lag for turbo, throttle bodies for naturally aspirated engines, some parts for a single car); fully built,
  a road car gets close to its rally version. The medal thresholds and the field get faster and the prize money
  larger with the class (`TIER_PACE` and `TIER_PRIZE` in `src/career/career.ts`).

- **Weekly challenge** (Veckans utmaning in the main menu, `src/career/weekly.ts`): the week number (Monday to
  Monday, UTC) picks a stage, a factory car of any class and the weather, the same for everyone. A new stage or car
  goes in `JOINED` there with the week after its release, so that releasing it leaves the week under way as it was. Restarts are free and the
  best time counts on a shared leaderboard (the `Weekly` Durable Object in `sync/`, one per week, keyed by account
  with a public driver name). After the week the placing pays out once to the career: 10 000 / 7 000 / 5 000 kr for
  the podium, 3 000 kr for the top ten and 1 500 kr for taking part; taking part and the podium also count towards
  achievements (see below). Needs the sync server.
  The main menu shows the player's place beside it, as a green laurel wreath when they lead, and tells once when a
  lead seen there is lost to someone the same week (`weeklyLeadLost`, the week led kept in `rally.board.weekly`).
  Each run is sent with a trace (`traceOf`: x and z in decimetres at 4 Hz as differences, about 5 kB, from the ghost
  frames nearest each sample's time, so a 10 Hz ghost gives the same rate), which the
  server checks before it counts (`checkRun`): no faster than 50 % of the class's gold time (`MIN_SHARE`), a trace as long as the
  time that stays by the road from start to finish without advancing faster than 70 m/s, and at most one run per
  account every 20 s. A made-up trace at a believable pace still passes; replaying the inputs would be next.

- **Stage leaderboards** (`src/career/board.ts`, `src/board.ts`, `src/boardMenu.ts`): every game stage has a
  leaderboard per car class, under the same key as the stage record (`recordKey`), in the `Board` Durable Object in
  `sync/` (one per key, a row per account with its best time, car, when it was set, splits and ghost). Enstaka lopp
  picks a championship and then shows its stages one at a time as Se etapper does, with arrows between them, the
  stage's own bests, medal times and map; in a panel beside the card the top five of each unlocked class (each row
  with the car and the day the time was set, and the player's own place and time under them when further down), and
  the menu under it. The
  class is the car's as it is built, not the stage's: a class 2 car goes on the stage's class 2 board, and races a ghost from it.
  The server works it out from the parts sent with the run, and trusts no class from the game.
  There the player picks the driver name the leaderboards show (the same as the weekly challenge's and Party's) and
  which ghost to race (Ghost: their own best, the run just faster than theirs on the leaderboard, the fastest, or
  none), kept in this browser, and the weather (random, or one the stage can have). Fri körning picks its stage on the
  same screen, without the leaderboards and the driver name. A leaderboard ghost is fetched while the stage loads, drawn in the shape of its own car, and
  the splits are compared with its; after a run that beats it, Kör igen fetches the next one up.
  Every finished run in the career counts (single stages, championship stages, the weekly challenge and Party), but
  never free drive, whose tuning panel changes the car. A run is sent with its ghost (`checkBoardRun`: the name, a car
  of the board's class, the splits, then `checkRun` on the ghost's own path, so the ghost others race is the run that
  was checked), at most one per account and board every 20 s, and only if faster than the account's time there. A
  record that cannot go yet (no driver name, the server unreachable, a reload in the middle) waits in this browser
  (`rally.board.pending`) and goes once a name is picked or a stage screen opens, if it is still the stage's record;
  records set before the leaderboards existed are not sent, since some may be from free drive. Needs the sync server.
  Who leads each board is kept in one `Leaders` Durable Object, which each `Board` tells when its leader changes (a
  board from before it tells it on its next read), so `/v1/board/leads` gives the boards an account leads in one call.
  The game fetches them while it loads and keeps them in this browser (`rally.board.leads`, also updated whenever a
  board is read): Enstaka lopp's championship cards show a green laurel wreath with how many of their stages the player
  leads, in any class, and the first main menu tells of the leads lost since they were last seen here, once.

- **Party**: friends drive the same stage or championship at the same time and see each other as
  ghosts. A room is the `Room` Durable Object in `sync/`, one per five-letter code, reached as a WebSocket on
  `/v1/party/<code>` (the origin is checked like the API's CORS). The rules are in `src/party/room.ts` and the
  messages in `src/party/protocol.ts`; the server only stores the room's state and passes messages on. A player is
  known by a token kept for the session, so a reload between stages reconnects to the same place. An empty room is
  forgotten after an hour. Needs the sync server.
  Party in the main menu (`src/party/menus.ts`) creates a room or joins one by code; the link `?party=<code>` joins
  directly, and the address bar keeps it while in a room. In the lobby the host picks a championship or a single
  stage (from what the host's career has unlocked) and the car everyone drives, and starts; then everyone picks
  tyres and the stage loads. The weather comes from the room's seed, so it is the same for all.
  On the stage (`src/party/race.ts`) each car tells the room it is on the start line once its first frame is
  drawn and is held there until the room's countdown is over; the others show as ghosts, drawn 200 ms behind their
  latest position (sent ten times a second) so they move smoothly. Esc opens a menu without pausing, since the
  clock is shared: there is no restart, only giving up the stage or leaving the room. The finish screen fills in
  the others' times as they come in, with a countdown once the first car is in, or once the only ones still driving
  have lost their connection.
  A line up the right edge is the stage, start at the bottom and finish at the top, with every driver's name
  where they are (from the distance sent with each position), so it shows who leads.
  When the stage is over the result shows with the championship standings beside it (a DNF counts as the
  stage's slowest time plus 60 s, `standings` in `src/party/room.ts`); after 10 s the host can start the next stage,
  which reloads the page with `?party=<code>` for everyone. After the last stage come the final standings, with
  confetti for the winner; from there anyone can take the room back to its lobby (those who left are dropped and
  the seed changes), where the host sets up the next round. Party gives no money; its stages add to the car's
  experience and a party championship driven to the end counts towards an achievement (see below).

- **Experience and achievements** (`src/career/achievements.ts`, `src/career/levels.ts`): long-term goals for a
  career that has most things unlocked. Rewards are money and looks only, never performance, and nothing here touches
  records, gold times or leaderboards.
  - *Experience per car:* every stage finished in a single race, a championship, the weekly challenge or Party adds
    to its car's stats in `CareerState.cars` (`recordRun`): the stage's length (not the distance actually driven, which
    is simpler and harder to cheat), the stage, its medal time in the car's class, and whether it was clean, which
    means no new damage costing money to repair (`addedDamage`, compared with the damage at the start, since a
    championship carries it between stages). Championships finished and won count per car too. Free driving never
    counts (it has the tuning panel), and neither does `?unlock`. A renamed car's stats move to its new name
    (`migrateCareer`), and a car need not be owned: the weekly challenge's and Party's cars gain experience as well.
  - *Levels:* a car's level follows from its distance (`LEVEL_KM`: 0, 20, 60, 120, 200, 300, 500 and 1 000 km for levels 1–8; a works car stops at 6) and
    is never saved. Each level pays 500 kr × the level, times the class's prize factor (`levelPrize`). The garage shows a plaque
    with the level, a bar to the next one, the distance, stages, medals and clean stages. Levels 2, 3, 4 and 7 earn
    a paint of the car's own (`CAR_PAINTS`), 6 and 8 one for every car (`LEVEL_PAINTS`), free in the garage's Lack menu, and 3–6 open
    things for sale (`LEVEL_SALES`, [docs/garage/13.md](docs/garage/13.md)); a works car can't be repainted. Levels 2 and 5 earn
    white and black rims on every car (`LEVEL_RIMS`, `fitRims`), free in the Fälgar menu: `CarModel.rims` recolours
    the wheel's commonest material besides the tyre's (`rimFace` in `src/render/carMesh.ts`). Every level also earns a road
    car something to wear that is not sold ([docs/garage/11.md](docs/garage/11.md)).
  - *Achievements:* 26 goals in `ACHIEVEMENTS` (distance, gold times, clean stages and championships, championship
    wins per class and on hard, cars owned, a championship with each drivetrain, a car at level 6, weekly
    challenges and their podium, a party championship, class 2 won with front-wheel drive and hard won with a class 1
    car without upgrades). Each pays 1 000–5 000 kr once, well below a championship's prize, and is kept in
    `CareerState.achievements` with when it unlocked. Most are counted from the career's state, so a goal met before
    they existed unlocks when the career is loaded (`catchUp`, saved only once synced, like the daily bonus); a career
    from before the stats gets them from its history (`statsFromHistory`, a lower bound, since the history keeps 200
    rows) and is paid for the levels it reached. A few can only be met as a championship ends (`ChampionshipEvent`:
    all gold, no new damage on any stage, no repairs, a stock class 1 car on hard). Counters that aren't per car
    (weekly challenges taken part in and on the podium, party championships) are in `CareerState.counts`. Prestationer
    in the career menu lists them, with a bar towards those that can be counted and a Ny badge on those not seen yet
    (`rally.new.achievements`, this browser only).
  - *Notices:* a level reached or an achievement unlocked is a toast (`src/toast.ts`), shown with the finish screen
    rather than over the clock, and in the career menu for what was earned on loading, where several achievements at
    once share one notice ("You have unlocked 7 achievements") and Visa opens the list or the car in the garage. In the
    history, levels are rows named `Nivå <n>` and achievements `Prestation: <name>` (or `Prestationer` for several),
    logged as `upgrade` rows so older clients still accept the career.

The car picker, the garage and the dealer show the car on the same card, as bars: acceleration, top speed, brakes, stability, steering
and traction, each 0–100 and test-driven in the physics (`carSpecs` and `score` in `src/physics/specs.ts`), on one scale for every class.
In the garage and at the dealer Jämför outlines the bars of a car the player owns under them, and pressed again steps on to the next one;
the car stays until the player leaves. With no other car there is no Jämför. Specifikationer has all the values and the same scores as a
star plot, whose dashed outline is the car before its upgrades.

In the garage the car turns on a turntable in the player's workshop. At service it stands still in the team's tent, and the
player drags to look around from inside it. The road outside is a small stage of its own (`Park`), built and drawn like
the real ones, in snow in a winter rally (`src/render/workshop.ts`), and the tent opens in the light of the stage just
driven, so it is night after a night stage. A broken engine or front wheels put the front on jack stands, broken rear
wheels the rear; once the parts holding an end up are repaired its stands are pulled out and the car's own physics drops
it onto its springs (`showroom` in `src/carSelect.ts`). In the garage and at the dealer it is always day and the car's lamps are off; the
switch at the top right lights the low beam, the high beam or the light bar. At service the car shows the lamps it will start the next stage with.

Championship wins bring sponsors, whose names on the car cut the price of parts, paint, service and repairs. They call after
most wins, the small ones first, and can later offer to extend their deals. At 15 wins the driver chooses a main sponsor, which dresses the
car in its livery and adds 15% to the prize money. The rules, rates and balance are in [docs/sponsors.md](docs/sponsors.md)
(`src/career/sponsors.ts`, `deals.ts`).

The money buys upgrades in the garage (engine, drivetrain, brakes, suspension, body and tyres, once per car) and
cars at the car dealer. A bought part stays owned when another takes its place, and is put back for free; how parts, looks and
builds are saved is in [docs/garage/02.md](docs/garage/02.md), and how the garage's pages are built in [docs/garage/06.md](docs/garage/06.md). What the parts do, measured, is in [docs/garage/07.md](docs/garage/07.md), the carbon fibre panels in [docs/garage/09b.md](docs/garage/09b.md), start numbers, names, finishes, stripes and details in [docs/garage/10.md](docs/garage/10.md), and the class in competitions in [docs/garage/05.md](docs/garage/05.md). The garage also sells paint, a money sink for late in the career (Lack): the
colours the car's real counterpart was sold in (`CAR_PAINTS` in `src/career/paints.ts`, [docs/garage/13.md](docs/garage/13.md)), of which one is free and the others 2 000 kr, and from level 5 six
more from 2 500 to 5 000 kr (`PAINTS`), times the class's prize factor. It is purely cosmetic and shown in the game and on the
turntable; the factory paint is free, and so is one already bought for the car. Liveries are not sold: only the works cars have one (bands and crescents
along the sides, stripes over the top and a title sponsor, in the spirit of the car's era but with fictional
sponsors), and one bought while they were sold is refunded when the career is loaded (`migrateCareer`). You start with the Kvarn 240 GL or the Ljung 1600 S; the Kvarn 240
Turbo, the Corbeau 5 1.6 GTi and the Nami 1.6 Roadster are sold once the first championship is won (`FIRST_WIN_CARS`). Rules and prices are in
`src/career/career.ts`. Fri körning is still there with all cars and without money.

## Deployment

`.github/workflows/deploy.yml` builds and tests on every push and pull request. On push to
main the game is deployed to GitHub Pages (https://www.auner.se/rally/) and the sync server
to Cloudflare Workers. This requires, once:

- Settings → Pages → Source: GitHub Actions.
- Secret `CLOUDFLARE_API_TOKEN` (the Cloudflare template "Edit Cloudflare Workers").
- Variable `SYNC_URL` with the sync server's address, which is shown after the first `npm run deploy` in `sync/`.

Which origins may call the sync server is set in `ALLOWED_ORIGINS` in `sync/wrangler.jsonc`.

## Account and sync

The design comes from season-o-meter. The account is created automatically on the first visit: a
128-bit secret in the browser. The server (`sync/`, a Cloudflare Worker with one Durable Object
per account) stores the account under the SHA-256 of the secret and never stores the secret itself, though
every request sends it, over HTTPS.
Under Konto in the main menu are the recovery key (Crockford base32 with a checksum, so a
mistyped key is rejected) and "Återställ med nyckel", which switches account and brings the records along.
It switches only once the server has answered for that account.

What is synced is the career (a key per save format, so an older game can't overwrite a newer one's) and the best time, splits and ghost per track and car class. The key contains the
track's version epoch, and the server always keeps the lowest time, so a record is never overwritten by a
worse run from another device. The browser remembers what the server has and sends only what differs;
a new or restored account sends everything once. Large uploads and answers go in parts of about 8 MB.
An account holds at most 64 MB, and the server takes 120 requests a minute from one IP address (`ratelimits` in
`sync/wrangler.jsonc`).
Without `VITE_SYNC_URL` the account exists only locally.

```sh
cd sync && npm install
npm run dev                                        # the sync server on :8787, allows :5173
VITE_SYNC_URL=http://localhost:8787 npm run dev    # the game against the local server (in the root)
npm run test:sync                                  # tests against the real server, run locally (in the root)
```

## License

The code is MIT-licensed (`LICENSE`). The map data derived from OpenStreetMap in `src/physics/real/` stays under ODbL 1.0 (see above); the building
footprints from Microsoft there are under [CDLA Permissive 2.0](https://cdla.dev/permissive-2-0/).
