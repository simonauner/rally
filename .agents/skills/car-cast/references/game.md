# Into the game

Contents: What the game expects of a model · Building the car's .blend and exporting · Physics and body shape ·
Trying it in the game · Housekeeping in the repo · Committing and pushing · A car the game does not have yet ·
Kept outside the repo

## What the game expects of a model

`blender/export.py` turns the collection 'Export' of `blender/<carId>/<carId>.blend` into
`src/render/models/<carId>.ts`; `src/render/carMesh.ts` (`buildModel`) reads it. Each object is a part, and its
name decides what it is:

| Name | The game treats it as | Origin |
|---|---|---|
| `body`, `body_…` | a panel that dents on its own and carries the decals | the car's origin, or the game throws |
| `wheel` | the whole left front wheel, outside towards +x; copied to the other corners. The export splits it: the rim to `src/render/models/rims/<carId>.ts`, which any car can wear (`CarModel.rim`), the rest to the car's part `tyre`. Keep the tyre `rubber` and whatever lies behind the spokes less than 6 cm out from the wheel's middle (`rim_faces` in `blender/export.py`) | on its axle |
| `caliper` | the left front wheel's brake caliper: it steers with the wheel and stands still as it spins; copied to the other corners, turned round to lie ahead of the rear axle | on the wheel's axle |
| `exhaust` | the pipe; its rearmost point is the outlet for smoke | in its middle |
| `headlight_L/R`, `taillight_L/R`, `blinker_L/R`, `mirror_L/R`, `plate_front`, anything else | a loose detail that falls off in a crash | in its middle |
| `wing`, `pod…`, `flap…` | a wing, a light pod (class 2 only), mud flaps that swing | in its middle |
| `disc` | the left front wheel's brake disc, as a part of its own: it spins with the wheel; copied to the other corners | on the wheel's axle |
| `<part>+<id>` | a part only for a car with that career part fitted (`Upgrade.id` in `src/career/career.ts`, several as `+<id>+<id>`); it takes the plain `<part>`'s place there, as larger discs do. The exporter does not let it and the plain part shade each other | as the part |
| `<part>@<trim>` | a part only for the cars whose body shape says that `trim` (a model shared by two cars); it replaces the plain `<part>` there | as the part |

- A cast car's thirty-odd `body_…` panels all dent separately. That is fine: the user crashed the Ljung and it
  looked right.
- A lamp glows on the side its **origin** lies on, so a lamp's origin must be in its middle, not at the car's.
  The recipe moves the loose parts' origins at its end; add every loose part you make to that loop.
- Material names are the game's palette: `paint` (the car's colour, with decals), `glass`, `black`, `dark`,
  `chrome`, `lamp` (glows with the headlights), `amber`, `tail` (glows, brighter under braking), `parking` (a tail light that is
  not a brake light too: glows the same under braking; in a model that has it, `tail` lights only under braking), `reverse` (clear glass: in a front lamp never lit, in a `taillight` or `reverse_L/R` the reversing lamp), `smoked_reverse` (the reversing lamp behind smoked glass),
  `fog` (a rear fog lamp's red lens, which does not glow), `reflector` (the part of a tail lamp's red lens that
  does not glow, in `tail`'s red), `smoked` (a smoked tail lamp's lens round its `tail`
  field), `lens` (a front lamp's clear lens over innards laid behind it: not drawn itself, only its cover, so the reflector shows; keep the lit parts `lamp`), `tinted` (a clear lens tinted faintly red, such as an indicator's in a red tail lamp), `plate`, `rubber`, `gold`, `white`, `red` (a red trim line that does not glow, such as a bumper's stripe). An unknown name throws when the car loads. `blender/cast.py`'s `COLOURS` must
  have every name a recipe uses.
- The game computes normals per vertex; edges marked sharp in the mesh become creases. Panels' rims are sharp
  already. A cast panel's faces are shaded with its surface's own normals instead (the part's `nor`, from the
  point attribute 'shade' that `blender/cast.py` gives every panel: references/method.md, "Gloss").
- No real brand, badge, plate text or logo may be in the model. Leave a badge's place bridged.

## Building the car's .blend and exporting

```bash
$B -b --factory-startup --disable-autoexec -P blender/<carId>/cast_body.py -- <source.blend> <out.blend> --game
$B -b --disable-autoexec blender/<carId>/<carId>.blend -P blender/export.py -- ao
```

`--game` saves the car a second time as `blender/<carId>/<carId>.blend` (named after the recipe's folder): without the source (which stays out of
the repository), with the other three wheels in the collection 'Reference', where `blender/render.py` looks for
them. `<out.blend>` keeps the source for the check and the review pictures and stays outside the repo.

`-- ao` bakes ambient occlusion into the model (one byte per point: gaps between panels, lamp openings, arches
go dark, which the screen-space occlusion is too coarse for). Every car's model has it: export without it and the
car loses its occlusion and the diff shows the `occ` fields gone. A part that stands deep under a clear lens comes
out in dark blotches (a chrome housing set back in its frame, on the Henry Lens): its recipe sets the object's
`occlusion_floor` to how dark it may get at most, 1.0 for none at all.

After any change to the recipe, build with `--game` and export, and commit recipe, .blend and .ts together: the
three must always be one build. Before committing, confirm it: a fresh build's export should be the file you
are committing, byte for byte.

## Physics and body shape

The physics and the damage zones have their own numbers for the car. A cast car is built in the frame of the
model it replaces, so they usually still fit, but check them against what you measured:

- `src/physics/params.ts`, the car's function: `wheelbase`, `trackFront`, `wheelRadius`, and `wheelsAt(y, half
  track front, half track rear, front axle z, rear axle z)` against `cast_wheel.py`'s wheel middles; the `body` box
  (`halfX`, `halfZ`, `centerZ`, `bottomY`, `topY`) against the car's extremes. On the Ljung everything agreed to a
  few millimetres and nothing was changed.
- `src/render/bodies/<carId>.ts` (`BodyShape`): `halfX`, `nose`, `tail`, `belt`, `roof`, `screen`, `backlight`,
  `cabinHalfX`, `archY`, `archR`, `doorSeams`, `tailY`, `tailX`. They place the decals, the damage zones and the
  lamps' glow.
  **Set `modelUnderbody: true`** when the recipe hangs an underside under the car, or the game builds its own
  floor, engine and shafts under it as well (the Ljung shipped with both for a day). `hiddenExhaust` is for a
  car whose pipes are inside its bumper.
- A sister car (the Kvarn 240 Turbo) has a body shape of its own: changing one car's does not touch it.

When the user names the real car the model is after, look its figures up (a subagent with web search): mass,
length, width, height, wheelbase, tracks, tyre size, power and torque with their revs, the limiter, the gear
ratios and the final drive. Use the tyre's real size for the wheel, and take a measured size that differs from it
by centimetres as a reason to measure again (the Sora's tyres came out 2 cm too tall because `cast_wheel.py` had
put their middle 15 mm too high: references/parts.md, "Wheel"). Say which figures had one source only or none
(centre of gravity, the torque curve). If the new figures push a shared test's bound (the Sora's top speed), ask before moving the bound.

Where the model and these numbers disagree, change the numbers to fit the model, not the model, and keep
`npm run test:physics` green. If a number would move by centimetres, tell the user before changing it: it changes
how the car drives.

## Trying it in the game

1. Start `npm run dev -- --host 127.0.0.1 --port <free port> --strictPort` in the intended
   worktree. Check the car name, variant, wheels and options after loading.

2. Open `http://localhost:<port>/?webgl&unlock`. A WebGPU canvas does not show in a headless screenshot; `?webgl`
   does. `?unlock` opens every car.
3. Testbana → step to the car with the arrows in the chooser. The car turns slowly: take a few screenshots
   to see it all round. Then the radio "Natt": headlamps and tail lamps must glow, on the right sides.
4. Kör, and take a screenshot from the driver's view.
5. Read the console for errors. "Unknown material", "the panel's origin must be at the car's origin" and "has
   no tyre" are the model's; WebGPU errors about a texture of size 0 come from the pane being
   hidden at load and are not.
6. If testing damage, use the crash page on a separate fresh load. Check WebGPU when available.

Say in the report which of these you did.

For a round that changes how a part looks, the crash page is quicker than the chooser and gives the same camera
every time (`crash.html`, dev server only; the camera looks at the car's middle, so zoom in the screenshot):

- `crash.html?webgl&car=<name>&cam=0,0.9,5.4,24&lamps`: the front, lit.
- `...&cam=2.4,0.8,3.6,22`: a front corner; `...&cam=-2.4,0.9,-4.2,22` a rear one.
- the same with `&leak`: magenta inside the car's outline is a line of sight through it.

Wait for the car to load and render at least two complete update/render frames after each load or
car change. In `CarMesh.update()` the first frame draws the sockets to compile their shaders, which
can hide lit reflectors. Confirm the image is stable. Compare `&leak` with `&leak=lined` from the
same angle and distinguish silhouette changes from interior openings. Verify actual lighting and
camera settings in the current crash page. The lamps switch alone does not establish a night scene.

Keep each round's pictures: the next round's are held against them, and the user gets before and after side by side.

## Housekeeping in the repo

When the car's .blend becomes the cast one:

- Delete the old model's one-off scripts in `blender/<carId>/` (`convert.py`, `tyre.py`, `taillights.py` and the
  like). They do not run on the new file, and one run by mistake overwrites part of it. They stay in the history.
  First grep for who else uses them: a script that another car's script imports from, or runs on, is not yours
  to delete. Leave it, say so, and tell the user.
- Grep for what pointed at the deleted ones (`README.md`, comments in other cars' scripts, this skill) and
  correct the words. That is the one edit outside your car's files that needs no asking: text only, its own
  commit. `README.md` has a paragraph on how each car's model was made: rewrite the car's sentences.
- A car built from this one by a script (none now; the Ljung 2000 was, from the Ljung 1600, by a `kit.py`) is
  built again and exported when this car's .blend changes, and looked at: the script leans on this car's part
  names and measurements. If it ran on the old model and does not run on the new one, say so in that script and
  tell the user the sister car still has the old model.
- `.claude/launch.json` stays uncommitted.

## Committing and pushing

Only when the user asks. Then, as the repo's rules say:

- For a change to the model only: `npm run typecheck`, `blender/cast_check.py` and pictures in the game. If physics, career or
  other game logic changed too, also the tests AGENTS.md asks for.
- Self-contained commits in the order a reviewer reads them: shared tools if you changed any (each change its own
  commit), the recipe, the car's .blend and the game's model, physics or body shape if they moved, housekeeping.
  English, no real car names, the co-author line the session asks for.
- The user usually wants a first commit **without** a push, as a place to come back to.
- Before a push: fetch, rebase onto `origin/main`, run the checks again, look at the car in the game once more.
  A push to `main` runs "Build and deploy" and puts the car in front of players, so it needs the user's explicit
  word, and say what you have not tried. Push with `git push origin HEAD:main`, then confirm the deploy succeeded.
- Before the first commit of a model from a new Meshy source, ask which Meshy plan it came from: a free-plan model
  is CC BY 4.0 and needs a credit line.

## A car the game does not have yet

Done once, for the rally Sora. Besides everything above it needs the car added to the game: its entry and
the `body` union in `src/physics/params.ts`, a `src/render/bodies/<carId>.ts`, its lines in `BODIES` and
`MODEL_LOADERS` and `RIM_LOADERS` in `src/render/carMesh.ts`, its price and class in `src/career/career.ts`, its week in `JOINED`
(`src/career/weekly.ts`), its engine's sound in `src/audio.ts`, and the lists in `tests/career.test.ts` and
`tests/physics.test.ts` that name or count the cars. There is no model to align the source to, so its frame is
set by hand (references/measuring.md, "The source") and the physics follows the model. Research the original's
figures first (power and torque with their revs, weight, gears, drive, wheelbase, track) and give the car
gearing of its own: a rally car is not the road car with more power. Agree the car's name, class and dimensions
with the user before starting.

**Held back from players.** The user may want a car pushed but not shown until more are ready. Put its entry in
`CARS` inside the `UNRELEASED` condition (false in a build of the game; the dev server and the tests have the
car) and give it `Infinity` in `JOINED`, so that the builds and the sync server, which sees every car, draw the
same weekly challenge. To release it, take it out of the condition and give it the week after its release.

## Kept outside the repo

Outside the repo, keep four files where the user keeps the car's reference material, named without the real
car's name: the prepared source (the joined one, if a part came from a second source), the built file with the
source in it, the check's report, and the comparison picture. Keep the matched game images and review reports beside them. Update them when the build changes, and tell the
user where they are.

```bash
# Only for a rebuild with an existing game model.
git show <commit before the cast>:blender/<carId>/<carId>.blend > $S/old.blend
$B -b --factory-startup --disable-autoexec -P blender/cast_compare.py -- <folder>/<carId>_comparison.png \
   "<Car>: tre modeller, samma kameror i varje kolumn" \
   <source.blend> source "Högupplösta källan från Meshy  ·  {} trianglar" \
   $S/old.blend game "Förra spelmodellen  ·  {} trianglar" \
   blender/<carId>/<carId>.blend game "Nya spelmodellen, gjuten panel för panel från källan  ·  {} trianglar"
```

The captions are the user's to read, so in Swedish, with the game's name for the car.

A tool you wrote in the scratchpad and used more than once belongs in `blender/` as a `cast_*.py` of its own,
in its own commit, before the scratchpad is cleared: the seam follower and the comparison picture both lived
there for a whole car first.
