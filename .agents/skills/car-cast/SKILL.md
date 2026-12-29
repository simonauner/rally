---
name: car-cast
description: Build or rebuild a rally-sim car from a dense Blender, Meshy, .blend or .glb model ("bygg en ny bil", "gjut bilen", "bygg om från källan"). Cast low-poly panels, integrate the model and automatically apply rally-car-review against real photos. Also handles finished cast parts and LEVERANS.md. For inspection or refinements to an existing game car, use rally-car-review directly.
---

# Cast a car from its high-resolution source

## Start every new build or rebuild with $rally-car-review

Load and follow `$rally-car-review` **before measuring the car**, even when the user only names
`$car-cast`. Read `.agents/skills/rally-car-review/SKILL.md` from the active rally-sim worktree.
Use the scripts beside that file and the matching `.agents/skills/car-cast/references/` in this
checkout, even when invoked through a user-level symlink. Follow the review throughout steps 1–9
without waiting for a second prompt. If this checkout lacks the review skill, locate the installed
`rally-car-review` skill. If unavailable, apply the checks below and report which checks could not run.

Use car-cast for source preparation, construction and game integration. Use rally-car-review for
reference matching, refinement and verification. For a build, iterate on mismatches within scope.
For an inspection request, only report findings. For an existing car, follow its current recipe,
including `delivered()` and `parts/`, before deciding which file owns a detail.

Resolve visual disagreements in this order:

1. The user's explicit choices and approved exceptions.
2. Photos of the correct year, market, trim and equipment from several angles.
3. Verified dimensions, wheelbase and track. Use these to calibrate scale and perspective.
4. Dense source geometry as measurement support. Record where it distorts the actual car.
5. Construction techniques from other cars. Derive this car's dimensions and materials separately.

Preserve a baseline before changing an existing car. For a new car, save the first playable export,
its rim and matching game views before refinement. Label them **Första spelversion**. Keep photos
and source renders separately labelled. Until a playable build exists, compare Blender views to
the photos and document any uncertainty. Never substitute a different car as the baseline.

## Casting method

The game's cars come from dense AI-generated meshes (Meshy: ~800,000 triangles, lumpy, grown together). Using
that mesh, even reduced and patched, gives a heavy model with lumps and ragged colour edges. This skill builds the
car anew instead: every panel is its own mesh of a few hundred triangles, measured off the source inside the
seams round it, with a rolled edge that closes against its neighbour. The first car built this way, the Ljung
1600 S, went from 42,512 triangles to 23,420 and looks closer to the source than the mesh converted from it.

**The worked example is `blender/ljung1600/cast_body.py`.** Read it before you start: it is the template for
every other car's recipe, and most of what this skill says is visible in it. The method itself is
`blender/cast.py`, whose docstring explains it. `blender/kvarn240/cast_body.py` is a second one: a four-door saloon
with a boot, cast from a source put together from two, its corners closed with `met()`, its bumpers swept as faces
with flat tops. Where this skill says "the Kvarn", look there. `blender/soraTurbo/cast_body.py` is a third: a
two-door with painted bumpers cast plainly, a textured source read for its colours, a frame set by hand, and a
wing and mirrors skinned over cuts through the source ("the Sora"). `blender/soraRally/cast_body.py` is a fourth: a
car the game did not have, with half more triangles spent on its front and its wheels, a headlamp taken from a model of the
unit alone, and held back from players until released ("the rally Sora").

Identify the body id and source path from the request and workspace. Ask only if still ambiguous. Blender is `/Applications/Blender.app/Contents/MacOS/Blender`, always run with `-b`. The shell is zsh,
which does not split a variable into words: put a long command in a small script in the scratchpad, not in a
variable. The system's `python3` has no numpy: do array work in Blender's Python.

**A finished part from another tool, or an instruction to one?** If the user hands over a part of a cast car that has
been worked over elsewhere (a delivery from Meshy: a folder with one .blend per part and a `LEVERANS.md`), or wants
something to send there, go to references/deliveries.md: the steps below are for casting a car, not for that.

## What you are making

- `blender/<carId>/cast_body.py`: the **recipe**. Every measurement, seam and part of the car as code. A revision
  is a change of a number here, never a hand edit of a mesh.
- `blender/<carId>/<carId>.blend`: the recipe's output, written by `--game`. Built, not edited.
- `src/render/models/<carId>.ts` and `src/render/models/rims/<carId>.ts`: the game export and separate rim. Check trim-specific rims too.
- Outside the repo: the prepared source and the built file with the source in it, for checking and review.

## Ground rules, and why

- **Preserve the original source.** Work on a copy in the scratchpad. Its file name carries
  the real car's name: keep that name, the real brand and the model out of the repo, the code, comments, commit
  messages and picture captions. The game's cars are fictional.
- Measure the seam where visible. For hidden seams, use adjacent sections, photos and any approved
  drawing. If evidence still leaves a consequential choice, offer a drawing sheet (references/measuring.md).
  Check both ends of a placed seam and its neighbours. A source-distance check can miss a panel
  extending into its neighbour's area.

- **Look at the pictures before you report.** Numbers passed while headlamps were buried in the grille and a
  panel had a flap hanging off its middle. Render after every round and actually look (references/method.md).
- **Report the check as it is.** `blender/cast_check.py` will fail lines on a good car (a flat grille over slats,
  a swept bumper). Say which lines fail and why; never present a filtered result as a pass.
- **One panel, one cast.** A panel that is one part on the car is one cast surface, also where it turns from the top onto
  the side. Pick a view that sees all of it (a tilted and turned one, `('tilt', 35, 40)`, did it for a rear wing) before
  reaching for a second piece: two that meet along a placed line read as a patch.
- **Add nothing the source lacks** (spot lamps, mud flaps) without asking.
- **A change must show** in the ordinary review pictures. A lower remark count is no reason by itself. Fair seams on all
  sheet metal were tried on seven cars and thrown away: next to no visible change, and more remarks.
- Spend triangles where they affect the silhouette, reflections, gaps or function. Keep subtle
  details simple at driving distance. Use step 6 for visible fittings and working lamps.

- **Change the car in the recipe.** For a cast car the recipe is the source of truth and the .blend is its
  product. (The repo's older rule, that a .blend is the source and scripts are one-off records, holds for cars not
  yet cast.)
- Code, comments, docs and commit messages are in English. Commit or push only when the user asks.

## The work, in order

Each step has a reference page with the detail. Do the steps in this order: later ones lean on earlier ones, and
the order is the one that found mistakes early on the Ljung.

### 1. Prepare the source (references/measuring.md, "The source")

Before fixing the frame or cutting seams, inspect the supplied photos, then the project's
references and any local sources identified in the user's instructions. Ask where to find missing
material only if its location is unknown. Confirm the exact variant, wheel centres, overhangs, roofline, glass, wing,
arches, grille and lamp layout. Compare matched profiles and three-quarter views. Resolve perspective
before changing proportions. Record which contours to keep and which to reconstruct. If a region is
wrong, use verified sections or a matching second source (references/measuring.md). Check for separate
models of the wheels, lamps or mirrors. Ask for missing evidence only where it changes the build.

Copy the source to the scratchpad, smooth it with `blender/smooth_panels.py` (twice: fine, then coarse) and move it
into the game's frame with `blender/align_source.py`. Write the exact commands and numbers into the recipe's
docstring as you run them. Keep the prepared copy outside the repo with the reference material.

### 2. Start the recipe from the template

For a rebuild, preserve the current recipe and approved parts. For a new car without a recipe,
copy `blender/ljung1600/cast_body.py` to `blender/<carId>/cast_body.py` (the folder's name is the car's id: the
recipe names the .blend it writes after it). Keep its structure: views and seams
(`MEASURED`, `WITHOUT`) above the line `bpy.ops.wm.read_factory_settings(...)`, then only `panel()` calls down to
`joined(made)`, then the parts laid on or hung under the finished body, then the loose parts' origins and the
save. The tools read a recipe by those two lines. Empty `MEASURED` and the build of everything you have not
measured yet, and fill it in as you go.

### 3. Measure the seam network (references/measuring.md)

Seams first, panels second. Measure each seam once, averaging only genuinely symmetric sides. Share it between the
panels on either side of it, so two neighbours can never disagree about where they meet. Draw maps
(`blender/cast_map.py`), follow grooves (`blender/seams.py`, and `blender/cast_follow.py` for faint ones, brinks and
views seams.py does not take), read sections (`blender/cast_sections.py`). Where the
source has no groove, read the edge off sections, or ask the user to draw it. A source with a texture also
shows where glass, lenses and black plastic end: draw its colours with `blender/cast_colours.py`.
The windows' edges, the belt line and every line a moulding follows are straight or evenly curved on the car:
name them in `FAIR` (references/measuring.md, "Lines that are straight on the car"). Measure every pillar, post
and limb with `banded()` and hold its widths against the photographs ("Bands", same page).

### 4. Cast three panels that meet, and close their corners

Derive both panel edges from the same seam curve. Preserve the real gap and rolled edges. If one
edge has more vertices, sample the same curve at the extra points. Check both ends, especially
where the A-pillar, front wing and door frame meet behind the mirror.

Bonnet, front wing, door: the first three panels prove the frame, the seams and the corners before thirty more
are built on them. Build with `blender/cast_subset.py` (seconds), check, render, look. Fix what the corner
between them shows before going on. A point where three or four panels meet (a pillar's foot) is closed with
`met()` after `joined(made)` (references/method.md, "Corners where panels meet").

### 5. Cast the rest of the body (references/parts.md)

Doors with their window openings and glass, windscreen, roof, quarter panels, tailgate with its glass and plate
recess, the panel under it, cowl, sills, then bumpers, grille, valance and apron, then arch flares and lamps.
references/parts.md says, part by part, which view and which treatment worked and what went wrong first.

Compare the assembled shell to the photos before detailing. Follow rally-car-review for continuous
surfaces, spline profiles, hood openings, flared arches and wings where applicable. Check the sill
and fender transitions under grazing light from both directions. Preserve good contours while fixing
local defects. Record intentional departures from the dense source for `cast_check`.

### 6. Lay the details and hang the rest (references/parts.md, "Not cast")

After `joined(made)`, use `laid()` for strips and mouldings, `skinned()` for measured housings,
and `blender/cast_wheel.py` and `blender/rim.py` for the wheel. Close the wheel houses and underside.
Check these details against photos and the corresponding sections of rally-car-review:

- Seat wiper pivots, joints, arms and blades against the finished glass. See `blender/wipers.py`
  and the Brenner recipe. Check the parked direction, blade count and any rear wiper.
- Distinguish clear glass over an amber bulb from amber glass. Separate the lens, bezel, reflector
  and lighting fields. Trace brake, centre stop and reverse materials into the game. Compare Nami
  and Mesa for optics, Sora Turbo for curved indicators. Preserve variant-specific differences.
- Match grille depth, slats, scoops, handles, mirrors, side markers, exhaust and visible fasteners.
  Check the wing mounts, wheel clearance and optional mud flaps against the finished arches.

### 7. Check and review, every round (references/method.md, "Checking")

```bash
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --factory-startup --disable-autoexec --python-exit-code 1 -P blender/<carId>/cast_body.py -- <source.blend> <out.blend> --game
$B -b --disable-autoexec <out.blend> --python-exit-code 1 -P blender/cast_check.py -- --selftest
$B -b --disable-autoexec <out.blend> -P blender/cast_review.py -- <folder> front34:40:22:4.6:0.2:0.2:0.0
$B -b --disable-autoexec <out.blend> -P blender/cast_review.py -- <folder> low:35:-25:4.6:0:-0.1:0 holes
```

The last one, once the underside is on, draws the car from below with a hole showing as sky: the user found
holes round the Kvarn's wheels that no number and no ordinary picture had shown.

Check the exit status, build log and output paths before exporting. A failed build can leave an old
game file in place. Compare reports by part and failure type. For inward-face warnings use
rally-car-review's `scripts/check_orientation.py` on the same revision of the full cast and export.
Keep the original warnings and explain the evidence.

From the first playable build, work one part at a time. Export with AO, save the intermediate result
and inspect matched in-game close-ups, the opposite angle and the whole car beside the previous
version and photos. Correct regressions or restore the best verified version before moving on.

### 8. Put it in the game and try it (references/game.md)

Follow references/game.md for registration, separate rims and AO export. For a new car, check the
body shape, wheel positions and mounts against the measured frame. Keep unrelated physics and shared
rendering unchanged. Scope any required material handling to the intended model and variants.

Run rally-car-review's autonomous whole-car review on the playable build. Check all sides, corners,
overhead, low front, chase view, normal and lined leak views. Test lamps off/on, brake and reverse
separately where supported. Inspect decals, steering and suspension clearance. Repeat after fixes.
Distinguish a stationary camera match from actual driving.

Rebuild from the saved recipe. Run the review skill's `scripts/check_mesh.py` separately on the body
and each rim, comparing with the saved baseline. Check the Blender geometry too. Re-export from
the saved game file in a separate directory and compare bytes. For model-only changes, run
`npm run typecheck`, `blender/cast_check.py` and the in-game checks above. If game logic also changed,
run the additional suites AGENTS.md specifies for that code. Investigate failures without changing
test expectations to conceal them.

### 9. Hand over

Show matched **Före** and **Efter** game images in Swedish, using **Första spelversion** for a new
car's baseline. Include whole-car views, close-ups, photo references and at least one pair inline.
Report unresolved mismatches, tests and missing views. For a new model omit the unavailable old
game model from source comparisons.

Include the recipe, game .blend, body and rim exports, unfiltered check reports and the locations
of prepared sources and full builds. Use `blender/cast_compare.py` for additional source comparisons.

## Working with the user

The user steers part by part, in Swedish, and looks closely at pictures. What has worked:

- Show each round as pictures with the source beside or over the cast (`cast_review.py` writes all four kinds from
  one camera). Close-ups when they ask about a part.
- When a part looks wrong, compare the photos, measured source and actual game export before changing it.
- When you chose something they did not ask for (a colour, a lamp 7 mm smaller so its hole fits, a seam placed
  where the source has none), say so in the report, in one line each.
- Offer the drawing sheet as soon as a seam is uncertain. "Jag ritar först" is the usual answer.
- When you ask whether a part should be swapped or built another way, build the other way first and show both
  in one picture with the question. Asked without one, the answer was "då får du ju visa hur den ser ut".
- Verify panel boundaries and finishes for the actual variant. Keep real ducts open with a recessed
  backing. Close gaps by constructing the missing surface. Avoid covering them with arbitrary shelves.

## Working beside other agents

Use the intended worktree and a separate server port. Check status and the current base for existing
work on this model. Limit edits to its recipe, parts, exports, documentation and required integration
points (references/game.md). Recheck shared files for other cars' changes before merging.

`blender/cast.py`, `cast_check.py`, `cast_review.py`, the `cast_*.py` tools, `patch.py`, `rim.py`, `seams.py` are
shared by every cast car. If one needs a change, keep it additive (a new keyword whose default leaves other cars'
calls as they are), make it its own commit, say so in your report, and say whether you could confirm that the
Ljung still builds to the same model (that needs its prepared source, which is not in the repo).

## Reference pages

- **references/method.md**: how casting works, the views, how a panel is written, the surface options, the edge
  kinds, reading the build's output, the check's lines, and the mistakes that cost time. Read before step 4.
- **references/measuring.md**: preparing the source, every measuring tool with an example, sheets for the user to
  draw on and reading them back. Read before step 3.
- **references/deliveries.md**: parts worked over in another tool: checking them, taking them in, and the instruction
  to send for one.
- **references/parts.md**: the car part by part, as built on the Ljung, with what the Kvarn added. Read each part's entry before building it.
- **references/game.md**: what the game expects of a model, exporting, physics and body shape, trying it in the
  game, repo housekeeping, committing and pushing. Read before step 8.
