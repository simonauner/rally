# Rallysim – notes for all coding agents

Browser game: rally simulator with a Colin McRae 2005 feel (realistic physics, forgiving assists),
a career with money/upgrades, fictional cars and brands. See README.md for architecture and controls.

## Commands

A new worktree has no `node_modules`. `npm run dev` installs them first (its `predev` script), so start the dev
server through `npm run dev`, never `npx vite` directly. Run `npm ci` before the tests.

```sh
npm install
npm run dev           # Vite on :5173
npm run typecheck
npm run test:physics  # runs in Node, must always be green; test:physics:core + test:stages
npm run test:geometry # every stage as drawn has only finite numbers in its geometry (a NaN blackens the car's paint); run after a change to render/stage.ts or the stages
npm run test:account  # account: key, sanitizing, merging
npm run test:career   # career: purchases, daily bonus, prizes, upgrades; a new career's first stages, old full builds and class change (docs/garage/12.md)
npm run test:garage   # garage: the save format's migration, fitting and removing parts, looks, builds (docs/garage/02.md); the competition class (docs/garage/04a.md), staying in one and the car frozen at entry (docs/garage/05.md); what its pages offer and show (docs/garage/06.md); carbon fibre panels (docs/garage/09b.md); start numbers, names, finishes, stripes and details (docs/garage/10.md); what a car's level earns (docs/garage/11.md); its paints (docs/garage/13.md)
npm run test:parts    # each newer part before and after, on every car it fits; the automatic gearbox with every engine; the 240 GL's turbo kit (docs/garage/07.md)
npm run test:windows  # car windows: their shading survives a dent
npm run test:cages    # roll cages: clear of the whole car's body and crew, and no dent lets the cage through the body, on every car (CI runs it)
npm run test:decals   # sponsors, start numbers and a main sponsor's name lie on paint, clear of handles, locks, lamps and vents, on every car (CI runs it)
npm run test:custom   # own stages (?bygg): routing, profile, forest encoding, TIFF readers
npm run test:party    # party rooms: joining, start, finish window, DNFs, standings
npm run test:houses   # the map's buildings: ids in step with the houses, the same look on every stage and both ways
npm run test:farland  # the real land far beyond the road (Stor-Jangen, Grinsbol, Önskanäs, Ämten, Västerbäck, Ytterkolksele, and the long stages through them, without holes or steps): summits and skyline in their place, both ways; the wind turbines round Sälsjön and the mast at Granlundsberget
npm run test:sky      # the sky's light under the trees: little in dense forest, more on the road, all of it on open ground
npm run test:road     # what a wheel stands on (packed, loose, a pool), in step with the ground's shader; run after a change to the road's relief
npm run test:snow     # a snowbank gives way under the car as drawn, and is whole after a restart
npm run test:hints    # loading tips, the loading notice and the key help while driving; the pace notes' signs
(cd sync && npm run typecheck)  # the sync server; first generates its types from wrangler.jsonc (not committed)
npm run test:sync     # the real sync server under wrangler dev (needs npm ci in sync/), about half a minute
npm run build:single  # a single HTML file in dist-single/
```

Before committing a change to the physics, stages, career, garage, account or party code, run `typecheck`, `test:physics`, `test:account`,
`test:career`, `test:garage`, `test:parts`, `test:custom` and `test:party` (and the sync server's typecheck and `test:sync` if `sync/` or
`src/account/protocol.ts` changed).

A cosmetic change in career or garage code (names, flags, paint, decor: nothing that changes how a car drives, its class or
the money) needs only `typecheck`, `test:career` and `test:garage`, never the physics or stage tests.

For purely visual changes (menus, texts, materials, shaders, rendering or car models), run
`npm run typecheck` and inspect the result in game. For car models also run `blender/cast_check.py`.
CI runs `test:cages` and `test:decals` before deployment. Skip the full suites unless the user
explicitly requests them. When `test:geometry` applies, run it once per change. Avoid repeating it
after every tweak. It takes minutes and uses all processor cores.

If you change the physics, check that the tests' ranges (0–100, braking distance, lateral grip, crash) still hold, and only
adjust them deliberately.

## Working with the user

- Commit finished work freely, but never push without asking first, every time. On a yes: fetch, rebase onto `origin/main` and push straight
  to `main` with `git push origin HEAD:main`, without a pull request or merge commit. A push deploys the game. Confirm that deployment succeeds.
- After checking a change in the browser, leave the dev server running and give its address, so the user can look too.
- When asking for a review, say in plain words what changed, where to look and what to judge, also in a reminder. A ticket number goes last,
  if anywhere.
- Ask only for decisions the user can make, not whether a measurement is right: check that against the photos or the data yourself. One picture
  at a time, saying exactly what to answer or draw.
- Before saying that a tool can't do something, try the features it has for it.

## Rules

- Use supplied locations and local instructions to find reference material. Ask only if a needed location is unknown.
- The repository is public. Never write a path on the user's computer, or anything else about it, in code, docs, skills or commit messages.
- `src/physics/` is pure TypeScript. Import only `three` (math), never `three/webgpu`, the DOM or `window`.
- Fixed physics step at 240 Hz, decoupled from rendering.
- Coordinates: the car's local x = left, y = up, z = forward. Positive steering angle = left.
- Cars and brands are fictional. Never use real brand or model names.
- Stages are real roads from open map data (OpenStreetMap, ODbL, in `src/physics/real/`) that
  give the source in `StageDef.credit`. Use place names, never a rally's trademark, as stage names.
  The tests have two fictional stages as fixtures (`tests/stages.ts`).
- Language: the UI is in Swedish and English. Write both where the text is used, with `t('svenska', 'english')`
  (`src/i18n.ts`). Names that are also identifiers (championships, parts, paints, saved history) stay Swedish in
  the data and get an entry in `EN_NAMES`; show them through `tn()`. Never store the result of `t()` or `tn()`.
  Everything else in the repo — code, comments, identifiers, docs including Markdown files, test output, commit
  messages — in English.
- A significant change in how the game looks (new lighting, shading, trees, ground, road surface, a new rendering path) gets a new picture and
  section in `docs/iterations.md`, taken with WebGPU the way it describes (Sora on Grinsbol, same camera), in the same change or right after it.
  New features, stages and map content get none.
- Use WebGPU for the game and final visual comparisons. Reserve `?webgl` for debugging.

## Tips

- A WebGPU canvas does not show up in headless Chrome's `--screenshot`: use Playwright with
  the flags in `docs/iterations.md` for a picture with WebGPU (`?webgl` leaves out the car's reflections and hides shader errors).
- The following `webgl` URLs are debug examples. Omit the `webgl` parameter for final images.
- For a picture of a place on a stage, don't drive there: `?webgl&etapp=Grinsbol&at=1500&car=Hoshi&cam=3,1.5,5` (dev server only) parks the car 1500 m along the stage with a fixed camera and no menus, pan, countdown or HUD; `__photo(at, [x, y, z])` in the page moves both without rebuilding the stage. `&dirt=1.92` starts the car as dirty as after that much driving (1 is about 2.5 km of dry gravel, 2 km of wet). See "Menus" in README.md.
- To see how a car dents and what falls off, don't drive into something: `crash.html?webgl` (dev server only, `src/crashTest.ts`) shows a car you turn with the mouse, and a click on it hits it there from the camera's direction. `&car=Sora&cam=1.6,0.8,5.6,24` picks the car and fixes the camera (x, y, z, angle of view), for before/after pictures of a model; headless Chrome's `--screenshot` takes them. `&rim=Kaze` puts another car's rims on it, `&pose=1,0` turns the front wheels to full left lock (-1 = right) and presses the suspension in (m it hangs down; 0.25 = out), `&panel` keeps the car picker on screen with a fixed camera, `&dirt=1.5,gravel,wet` dirties the car, `&hit=…&t=0.1` stops the sparks of those hits 0.1 s after them (every hit sparks here, as one against tarmac), and `&lamps` lights the headlights, and `&decals` (or `&decals=pads,turbo`) puts on the sponsors of every part (or of those parts; the model then also wears the parts made for them, such as `&decals=calipers`), and `&main=Nordolja` puts the car in that main sponsor's livery, `&carbon=bonnet,roof,lid` gives it those panels in carbon fibre, `&paint=c8141c` paints it (`&metallic` as a metallic), and `&decor={"number":"007"}` puts the player's decor on it (`Decor` in `src/physics/params.ts`, as JSON).
- To see where the road shows through a car, don't look for it while driving: `crash.html?webgl&car=Henry&cam=0,2.05,-4.7,32&leak` (the near chase camera's place) draws the car against a magenta sky with no floor, so magenta inside its outline is a line of sight through it. `&leak=lined` draws every face from both sides: what is still magenta is a hole in the model. `&hit=0,0.55,-2.1,0,0,1,2200;…` hits the car first (car coordinates: where, which way, Ns).
- To see the dust and spray off the wheels, don't drive: `dust.html` (dev server only, `src/dustTest.ts`) drives a car straight on with the game's own `Dust`, at a speed, slide angle, steering angle, wheelspin, surface and weather set in the panel (and in the address, e.g. `?surface=mud&weather=rain&kmh=70&slide=20&steer=-10&spin=4`); on gravel and asphalt `road` picks what the wheels stand on (`packat spår`, `spår med pölar`, `bredvid spåren`, `löst grus`, `pöl`); the camera follows and turns with the mouse, and `slow` runs it in slow motion. The right panel edits that surface's `DustStyle` live and lists the changes with the scene they were set at, for the user to paste back as values to put in `src/render/dust.ts`. `&cam=-6,0.9,-1,40&t=3&slow=0` fixes the camera, hides the panel and freezes the spray after three seconds, for pictures.
- To see how something drives, have the user drive with `?log` (dev server only, `src/driveLog.ts`) and read the newest
  `drive-logs/*.ndjson`: per row the inputs, slide angle, yaw rate and each tyre's slip, load and surface; the first line
  names the car, parts and columns. Replay logged inputs in a test (`tests/physics.test.ts` has several) to try a fix.
- To put rocks and stumps where drivers would cut corners, have the user draw them: `?webgl&etapp=<part>&hinder` (dev server only, `src/hazardEditor.ts`) writes `src/physics/real/hazards.ts`. Bump the minor `version` of the stages that change, keeping `recordsSince`.
- `http://localhost:5173/?unlock` (dev server only, `src/dev.ts`) opens every car and championship and makes cars and parts free, to test-drive a change in any class. Nothing is saved to the career.
- `http://localhost:5173/?nyheter=2` (dev server only, `src/dev.ts`) shows the two latest news as unread in the main menu, whatever has been read; nothing is saved.
- To try something at a certain point of a career, don't play there: `?profil=8-segrar` (dev server only, `src/devProfiles.ts`; also Profiler in the career menu) starts a ready-made career, from no car to everything won. It restarts each time it is picked, is saved beside the browser's own career and never synced; `?profil` with no value goes back to the own one.
- To see whether a build is driveable, and not only how fast it is, use `npx tsx tools/buildDrives.ts <set>`: whole stages with a driver who makes mistakes, on keys or a trigger. Without a set it prints the last measured tables (docs/garage/12.md).
- On slow computers the frame time is capped at 50 ms, so the simulation then runs in slow motion.

## Next steps

What is left to do, and what was decided against, is in [docs/backlog.md](docs/backlog.md).
