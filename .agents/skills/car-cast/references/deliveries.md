# Parts delivered finished

The user has parts of the game's own models worked over in another tool, usually by the Meshy agent, one part at a
time, and hands over a folder `<carId>-<part>-v<n>/` with one .blend per part, a
note (`LEVERANS.md`) and before/after pictures. The first was the Sora 2.0 Turbo's front bumper and bonnet.

Such a part is finished: it is not measured, fitted or cast. It is kept as `blender/<carId>/parts/<part>.blend`, and
`delivered()` in `blender/cast_part.py` puts it in the place of the recipe's own as the last thing before the save, so
the next build keeps it. (A model of a detail made from a picture, in a frame and size of its own, is something else:
"A detail from a model of its own" in measuring.md.)

## Taking one in

The note and the pictures are the other tool's own account: check the files themselves.

1. **Check.** Start from a freshly fetched main. The first run proves the check, the second checks the delivery and
   saves the car with it to look at. Read every FAIL, and look at every place it names under 'look'.

   ```bash
   B=/Applications/Blender.app/Contents/MacOS/Blender; CAR=blender/<carId>/<carId>.blend
   $B -b --disable-autoexec $CAR --python-exit-code 1 -P blender/cast_part_check.py -- --selftest
   $B -b --disable-autoexec $CAR --python-exit-code 1 -P blender/cast_part_check.py -- <folder> <trial.blend>
   ```

   Read in the note which commit it was made from. If the part has changed on main since (`git log -- blender/<carId>`),
   the delivery takes that change back: keep main's piece of it (the Sora's boot lid is its rear face with our own top).
2. **Look.** Render the car as it is and the trial from the same cameras (`blender/cast_review.py`): the whole end of
   the car, the part close up, every seam round it, and from low down. Hold them against the photographs.
3. **Decide.** Take it in if it is better in the pictures and has no fault. A fault goes back to the user as a line
   they can paste to the other tool, not as a repair made here by hand. A whole reworked car is not taken in: say
   which parts of it are better and ask for those. (The Corbeau 6's came back lighter but dented.)
4. **Put it in.** Copy the .blend to `blender/<carId>/parts/`. In the recipe import `delivered` from `cast_part`, call
   it on that folder right before `shown = reference(source)`, and say in the docstring which parts are delivered.
   The Sora's recipe is the example. A new version of a part already there only replaces the file.
5. **Find what hangs on the part.** The recipe builds other things on the old part's seams. The Sora's floor ended on
   the bumper's old lip and showed as a black strip under the new, higher one, until `lower_edge()` hung it on that.
   The Sora's boot lid ended on the wing's old front edge the same way, and showed as a line in front of the new one.
6. **Build, check, export, look in the game** (SKILL.md, steps 7 and 8). Compare the exported model with main's part by
   part: only the delivered parts and what hangs on them may differ. Before applying a hit on
   the crash page, inspect the assembled car from both ends of each joint. Check the surrounding panels
   and mounts for gaps, overlaps and exposed edges in normal and lined leak views. Then hit the part.

## A surface study

A part may come first as a dense surface ("ytstudie"; the Sora's rear bumper had 89,000 triangles): a shape to look at,
not a part for the game. Ask for the light part built from it, with its triangle budget: thinned out here it took twice
the triangles and its crease was less even. A part without a fold along its edges lets one see in through the gaps:
`closed()` in `blender/cast_part.py` folds them in to the panels beside it.

## Ragged reflections

Hold the sky's reflection along the part in the game against the old part's. A light part built anew carries no normals
('shade') and is shaded by its few triangles, which shows as a ragged edge in the reflection (the Sora's sides).
`blender/cast_shade.py` gives it the car's own evened ones, and the dense surface's where a crease is new; without a dense
surface there is nothing to take the crease from, so ask for it. It also makes the right side's parts from the left's.

A part can also carry normals that are wrong along its edges: the fold's mixed into the surface's, with no face marked
`lip` (the Corbeau 5's bonnet, a row of dark teeth along the windscreen). The part check says so under 'look'. The shape is
right, so mark the folded faces `lip` and give the points they share with the surface the surface's own normal.

## Asking for one

When the user wants something to send to the other tool, fill this in and give it to them ready to paste, in the
language they write in. One part, or parts that share a seam that has to move. Read the numbers off the car's .blend
on main (triangles, materials, neighbours), and write the list of what to improve from the photographs held against a
render of the part, each line with what is wrong today.

```text
TASK: go over <the part in words> of <car> (car id <carId>, object <part>)

START FROM
Fetch the car from main into your own project folder. Write nothing in the game's repository.
  git -C <the game's repository> fetch origin
  git -C <the game's repository> show origin/main:blender/<carId>/<carId>.blend > baseline.blend
Note the commit: git -C <the game's repository> rev-parse origin/main
Photographs: <the car's reference folder and file names>

WHAT SHOULD GET BETTER (compare with the photographs)
1. <what it should look like>. Today <what is wrong>.

LIMITS
- Change only <part>. Every other object stays as it is.
- The outer edge towards <neighbours> stays on the same points, within 0.5 mm. If it has to move, say so in the note.
- <loose objects that sit in the part> are objects of their own and must still fit their places.
- Keep the object's name, origin, rotation and scale. Metres; X = the car's left, -Y = forwards, Z = up.
- Only the materials <materials>, by exactly those names.
- <for a headlamp or a fog lamp> The reflector is `diffuser`, the bowl or field in its middle `lamp`: only those light up. The
  bulb's shield and the trim round the glass are `chrome`.
- Mirrored about X = 0.
- At most <ceiling> triangles (<count> today). Spend them where the shape turns.
- The shape is in the geometry. No custom normals: the game works out its own and they are lost. Mark hard edges
  with Mark Sharp.
- If the part carries the point attribute `shade`, it is the outer surface's normal, also on the points along an edge, and the
  faces folded in there are marked in the face attribute `lip`.
- No modifiers, double points, faces without area or faces turned the wrong way.
- The game rounds to whole millimetres, so details under 2 mm are lost.
- No badges, emblems or lettering. The car is fictional.

DELIVER, in a new folder in the project: <carId>-<part>-v1/
- <part>.blend: that object alone, in its place on the car. It must open in Blender 5.3.
- before-after.jpg: the same camera and light, straight on, at an angle, close up and from below.
- LEVERANS.md: the commit you started from, triangles before and after, what you changed, what is uncertain.
No .ts file and no whole car.
```
