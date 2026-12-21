---
name: car-cast
description: Build a car's game model from scratch out of its high-resolution source (a Meshy .blend/.glb or any dense mesh of the car) by casting every panel as a clean low-polygon surface measured off the source along its seams, then putting it in the game. Use this whenever the user hands over a 3D model of a car and wants it in the game, wants a car's model rebuilt, converted, made lighter, cleaner or less lumpy ("gjut", "bygg om bilen från källan", "gör som Ljungen", "konvertera modellen", "knölig", "färre polygoner", "lågpoly"), or asks for any panel, lamp, wheel, mirror or detail of a cast car to be changed. Use it too when parts of a cast car come back finished from another tool ("leverans från Meshy", "Meshy har uppdaterat delar", a folder with a LEVERANS.md) and when the user wants an instruction to send there. It replaces the older meshy-convert, meshy-patch and meshy-smooth ways of working - do not convert, decimate or patch the source's own mesh.
---

# Cast a car from its high-resolution source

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

Arguments: the car (its body id, e.g. `soraTurbo`) and the path to its high-resolution source. Ask for whichever
is missing. Blender is `/Applications/Blender.app/Contents/MacOS/Blender`, always run with `-b`. The shell is zsh,
which does not split a variable into words: put a long command in a small script in the scratchpad, not in a
variable. The system's `python3` has no numpy: do array work in Blender's Python.

**A finished part from another tool, or an instruction to one?** If the user hands over a part of a cast car that has
been worked over elsewhere (a delivery from Meshy: a folder with one .blend per part and a `LEVERANS.md`), or wants
something to send there, go to references/deliveries.md: the steps below are for casting a car, not for that.

## What you are making

- `blender/<carId>/cast_body.py`: the **recipe**. Every measurement, seam and part of the car as code. A revision
  is a change of a number here, never a hand edit of a mesh.
- `blender/<carId>/<carId>.blend`: the recipe's output, written by `--game`. Built, not edited.
- `src/render/models/<carId>.ts`: the game's model, exported from that .blend.
- Outside the repo: the prepared source and the built file with the source in it, for checking and review.

## Ground rules, and why

- **The source is the reference and is never changed.** Work on a copy in the scratchpad. Its file name carries
  the real car's name: keep that name, the real brand and the model out of the repo, the code, comments, commit
  messages and picture captions. The game's cars are fictional.
- **Measure, don't guess; where you can't measure, ask.** A seam that the source shows as a groove is measured. A
  seam it does not show (no groove, two edges side by side, hidden behind a part) is the user's to draw: give
  them a sheet and read their line back (references/measuring.md). The user has drawn bonnet edges, a windscreen's
  outline and both side windows this way, and it took them minutes. A guessed seam costs a rebuild later. A seam
  you place yourself is held against the photographs to its ends, and no other part ends along it: the check
  cannot see a panel that lies on the source over its neighbour's place.
- **Look at the pictures before you report.** Numbers passed while headlamps were buried in the grille and a
  panel had a flap hanging off its middle. Render after every round and actually look (references/method.md).
- **Report the check as it is.** `blender/cast_check.py` will fail lines on a good car (a flat grille over slats,
  a swept bumper). Say which lines fail and why; never present a filtered result as a pass.
- **Small things may be plain shapes.** The user has said that grille bars, handles, wipers, strips and mouldings
  can be boxes or half cylinders laid in the right place. Cast what has a form worth measuring (panels, glass,
  lamps); lay what does not.
- **Change the car in the recipe.** For a cast car the recipe is the source of truth and the .blend is its
  product. (The repo's older rule, that a .blend is the source and scripts are one-off records, holds for cars not
  yet cast.)
- Code, comments, docs and commit messages are in English. Commit or push only when the user asks.

## The work, in order

Each step has a reference page with the detail. Do the steps in this order: later ones lean on earlier ones, and
the order is the one that found mistakes early on the Ljung.

### 1. Prepare the source (references/measuring.md, "The source")

Copy the source to the scratchpad, smooth it with `blender/smooth_panels.py` (twice: fine, then coarse) and move it
into the game's frame with `blender/align_source.py`. Write the exact commands and numbers into the recipe's
docstring as you run them. Save the prepared source somewhere that survives a reboot (ask the user where; for the
Ljung it is beside the source in the user's reference folder): the scratchpad is cleared, and a source prepared
slightly differently puts every measurement a millimetre off.

If a part of the source is not the car's (another market's front face, the wrong lamps, an estate's rear), ask
the user for a second source that has it and put only that part on (references/measuring.md, "A part from a
second source"). Find this out now, from the photos or by asking: it changes every seam of that part.

Look at the user's reference photos of the real car if they have a folder of them. They settle what the source
cannot: which parts are black plastic, where a window really ends, what a lamp looks like.

Ask now for what an AI source never has right, and for a photo of each: how every lamp is divided and coloured,
whether the number plate sits in a recess, and which shapes are the car's signature (a wing, a scoop, the
mirrors) and must follow the source closely. On the Sora all of these came back as corrections to a finished car.

Ask now, too, whether the user can have the details made as models of their own: a headlamp unit, a wheel (rim,
tyre, disc and caliper), a mirror, a wing, a tail lamp. A whole car's source has a lamp only as a smooth lens and
a rim as lumps; a model of the part alone has its shape, and can be used as it is (references/measuring.md, "A
detail from a model of its own"). The rally Sora's headlamp was rebuilt three times by hand before one arrived.
What to ask of whoever makes the sources is in the same page ("What to ask of a source").

### 2. Start the recipe from the template

Copy `blender/ljung1600/cast_body.py` to `blender/<carId>/cast_body.py` (the folder's name is the car's id: the
recipe names the .blend it writes after it). Keep its structure: views and seams
(`MEASURED`, `WITHOUT`) above the line `bpy.ops.wm.read_factory_settings(...)`, then only `panel()` calls down to
`joined(made)`, then the parts laid on or hung under the finished body, then the loose parts' origins and the
save. The tools read a recipe by those two lines. Empty `MEASURED` and the build of everything you have not
measured yet, and fill it in as you go.

### 3. Measure the seam network (references/measuring.md)

Seams first, panels second. Every seam is measured once, as the mean of the car's two sides, and shared by the
panels on either side of it, so two neighbours can never disagree about where they meet. Draw maps
(`blender/cast_map.py`), follow grooves (`blender/seams.py`, and `blender/cast_follow.py` for faint ones, brinks and
views seams.py does not take), read sections (`blender/cast_sections.py`). Where the
source has no groove, read the edge off sections, or ask the user to draw it. A source with a texture also
shows where glass, lenses and black plastic end: draw its colours with `blender/cast_colours.py`.
The windows' edges, the belt line and every line a moulding follows are straight or evenly curved on the car:
name them in `FAIR` (references/measuring.md, "Lines that are straight on the car"). Measure every pillar, post
and limb with `banded()` and hold its widths against the photographs ("Bands", same page).

### 4. Cast three panels that meet, and close their corners

Bonnet, front wing, door: the first three panels prove the frame, the seams and the corners before thirty more
are built on them. Build with `blender/cast_subset.py` (seconds), check, render, look. Fix what the corner
between them shows before going on. A point where three or four panels meet (a pillar's foot) is closed with
`met()` after `joined(made)` (references/method.md, "Corners where panels meet").

### 5. Cast the rest of the body (references/parts.md)

Doors with their window openings and glass, windscreen, roof, quarter panels, tailgate with its glass and plate
recess, the panel under it, cowl, sills, then bumpers, grille, valance and apron, then arch flares and lamps.
references/parts.md says, part by part, which view and which treatment worked and what went wrong first.

### 6. Lay the details and hang the rest (references/parts.md, "Not cast")

After `joined(made)`: strips, handles, window mouldings, wipers, grille bars as bars laid on the panels
(`laid()`); mirrors as a skin over measured sections (`skinned()`); the wheel from `blender/cast_wheel.py`'s
numbers and `blender/rim.py`; the underside, wheel houses, bumper undersides and exhaust as boxes and rods laid
out for the car's drive.

### 7. Check and review, every round (references/method.md, "Checking")

```bash
B=/Applications/Blender.app/Contents/MacOS/Blender
$B -b --factory-startup --disable-autoexec -P blender/<carId>/cast_body.py -- <source.blend> <out.blend> --game
$B -b --disable-autoexec <out.blend> --python-exit-code 1 -P blender/cast_check.py -- --selftest
$B -b --disable-autoexec <out.blend> -P blender/cast_review.py -- <folder> front34:40:22:4.6:0.2:0.2:0.0
$B -b --disable-autoexec <out.blend> -P blender/cast_review.py -- <folder> low:35:-25:4.6:0:-0.1:0 holes
```

The last one, once the underside is on, draws the car from below with a hole showing as sky: the user found
holes round the Kvarn's wheels that no number and no ordinary picture had shown.

Blender exits 0 when the recipe stops on a Python error, and `--game` then leaves the old .blend in place: write
the build's output to a log and look for `Traceback` in it before you export or render.

A whole build takes about ten minutes: run it in the background and write while it runs. Keep the check's report
from the last round and diff the new one against it, so you see what a change did to panels you did not mean to
touch.

### 8. Put it in the game and try it (references/game.md)

`--game` writes `blender/<carId>/<carId>.blend`; `blender/export.py` writes the game's model from it. Fit the
physics and the body shape to the new car if its wheels or size moved. Then start the game and look: the car
chooser, a drive, night. Ask the user to crash it; that needs a person. Delete the old model's one-off scripts in
`blender/<carId>/` once the .blend is replaced, and fix what pointed at them.

### 9. Hand over

Per round: what was built, review pictures (send them, don't just mention them), the check's result with the
failing lines explained, what was chosen without being asked, and what is not done or not tried. At the end: the
recipe, the .blend, the game's model, the check's report, the prepared source's and built file's place
outside the repo, and the comparison picture (`blender/cast_compare.py`: the source, the game's model before and
the cast one, the same cameras), saved with them. The user has asked for it for both cars so far.

## Working with the user

The user steers part by part, in Swedish, and looks closely at pictures. What has worked:

- Show each round as pictures with the source beside or over the cast (`cast_review.py` writes all four kinds from
  one camera). Close-ups when they ask about a part.
- When they say a part looks wrong, find out on the source what it should be before changing it, and show both.
- When you chose something they did not ask for (a colour, a lamp 7 mm smaller so its hole fits, a seam placed
  where the source has none), say so in the report, in one line each.
- Offer the drawing sheet as soon as a seam is uncertain. "Jag ritar först" is the usual answer.
- When you ask whether a part should be swapped or built another way, build the other way first and show both
  in one picture with the question. Asked without one, the answer was "då får du ju visa hur den ser ut".
- Before splitting something into two panels along a line the source shows, ask whether it is two parts on the
  car. The Kvarn's boot lid and the panel under it were "nog egentligen samma del".
- Corrections so far, to save them repeating: arch flares are black plastic; the panel under a bumper is painted
  and a spoiler under it black; a panel that "ska vara slät" still keeps its rounded shoulder and its curvature;
  holes that are holes on the car (brake ducts) are cut, not painted on; a boot lid closes tight against the
  panel under it; the underside is closed round the wheels, so nobody sees in under the car or through it; a
  hole that is cut gets a back at its depth, so nobody sees through the panel either; a gap is closed by casting
  the surface that is there on the car, not by laying a shelf over it ("lappar"); of a headlamp unit only the
  headlamp itself is lit, and a corner lamp beside it is a clear lens.

## Working beside other agents

Each car is independent: touch only `blender/<carId>/`, `src/render/models/<carId>.ts`,
`src/render/bodies/<carId>.ts`, that car's entry in `src/physics/params.ts` and its sentences in `README.md`.
The one exception is words that point at scripts you deleted (references/game.md, "Housekeeping"). Start from
a freshly fetched main in your own worktree and give your dev server its own port.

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
