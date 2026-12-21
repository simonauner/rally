# Measuring the source

Everything in a recipe is a number read off the source. This page is the tools, with the commands that were used
on the Ljung. `B` is `/Applications/Blender.app/Contents/MacOS/Blender`, `S` your scratchpad, and coordinates are
the car's: x left, y up, z forward, in metres.

Contents: The source · A part from a second source · Maps · Following a groove · Sections · Edges that are not
grooves · Colours · Sheets for the user to draw on · Wheels and arches · What stands proud · A part that stands
free · Recording a measurement

## The source

1. Copy the user's file to the scratchpad. Never write to the original, and keep scripts in another folder than
   the copy. Meshy exports a .blend beside its .glb: use the .blend. With only a .glb, import it in Blender
   (`bpy.ops.import_scene.gltf`), join it to one mesh and save that as the copy.
2. Smooth it, twice, as `blender/smooth_panels.py`'s docstring says (fine for the crumples, then coarse for the
   waves). The details stay; the panels lose Meshy's lumps:

   ```bash
   $B -b $S/source/raw.blend -P blender/smooth_panels.py -- $S/source/fine.blend 0.015 16 950
   $B -b $S/source/fine.blend -P blender/smooth_panels.py -- $S/source/smooth.blend
   ```
3. Move it into the game's frame, real size, front towards +z:

   ```bash
   $B -b $S/source/smooth.blend -P blender/align_source.py -- blender/<carId>/<carId>.blend $S/source/source.blend
   ```

   It fits the source to the car's current game model and prints how close they lie (the Ljung: 0.6 mm median).
   It stops without saving when the fit is worse than 5 mm. Its first guess comes from the two models' extremes,
   which fails when one has a part the other lacks; the Ljung needed a start, `... <out.blend> 2.116879 0
   0.243244 0.200777` (scale, then the shift x y z). Get a start from the wheels: the scale is the game's
   wheelbase (`src/physics/params.ts`) over the source's, read off a side map of the raw source; the shift puts
   the front axle and the ground where the game has them, and x = 0 on the car's middle. If the game's model
   was converted from this same source, its old conversion script has the numbers already (the Kvarn's were
   `REF_TO_CAR` in the deleted `blender/kvarn240/onto_reference.py`, in the history): with them the fit was 0.5 mm.

   If it still lies centimetres off, the game's model is of another generation than this source. Stop and ask
   the user: rebuilding from a different source changes the car's size and look. With their yes, or for a car
   with no model at all, set the frame by hand with the same four numbers: real size from the car's wheelbase,
   x = 0 on its middle, the axles and the ground where `src/physics/params.ts` has them, and afterwards fit the
   physics and the body shape to the model, never the reverse (references/game.md). The word `set` after the
   four numbers (`... <out.blend> 2.2596 0 0.1798 0.2094 set`, the Sora's) applies them without fitting; the
   tool still prints how far the old model lies from the source.
4. Write the three commands, with every number, into the recipe's docstring.
5. Copy `source.blend` to where the user keeps the car's reference material, under a name without the real car's.

Blender prints a lot; pipe a tool's output through `grep` for the lines you want.

## A part from a second source

Meshy rarely gives a whole car right. The Kvarn's first source had the wrong market's front face, with lamps
that were only vague fields, and no source had the right front, rear and number of doors at once. The user
pointed at a second source (an estate) for the front alone, and `blender/kvarn240/front_source.py` put that
part on the prepared source. The recipe was then run on the result, and every seam of that part measured on it.
The script is deleted, since the Kvarn is now cast from one better source: copy it from the history for another
car. What it does and what to watch:

1. Prepare the car's own source as above. The second source needs no smoothing if only flat faces, lamps and
   a grille are taken from it.
2. Bring the second source into the same frame: turn it, scale it (two bodies of one car are as long, so the
   own source's scale is a start) and shift it until what the two share lies together. Compare sections of
   both across the cut (`blender/cast_sections.py`): widths and heights beside the part should agree within
   millimetres. If they do not, the part will not fit and nothing may be stretched to make it: say so.
3. Take the own source's triangles out inside a box round the part, and keep the second source's inside the
   same box, widened where the part has returns onto the flanks (a corner indicator).
4. **Keep nothing of the second source where the car's own part stays.** The estate's bumper is deeper than
   the saloon's, and its top stood inside the own bumper: the swept bumper curled over along its upper edge
   and 63 faces turned in. The cut ends 3 mm under the own bumper's upper edge.
5. Write the numbers and the reasons into the script's docstring and the command into the recipe's, and keep
   the joined source with the car's reference material.

Show the user the two fronts side by side, own and grafted, before measuring on. If a neighbouring part could
come from the second source as well (its bumper), build that too and show both: the user chose to keep the
Kvarn's own bumper, from a picture. Ask which Meshy plan the second source came from, as for the first
(references/game.md).

## A detail from a model of its own

A model of one part alone (a headlamp unit with its tunnels, a wheel) has what the car's source lacks. If it is
light already, a few thousand triangles, its own triangles are used: it is not cast, since what makes it worth
having (a tunnel's walls, an undercut) is no surface a view sees. `headlamp()` in `blender/soraRally/cast_body.py`
is the worked example, and `blender/cast_part.py` has its fitting as a tool (`fitted()`, `shown()`), which the Henry
Lens's `headlamp()` uses (`blender/henryHatch/cast_body.py`).

1. Keep the model as it came beside the prepared source, as `<source>-<part>.blend`, and read it from there. Its
   name carries the real car's: a copy under a neutral name goes with the reference material.
2. Find out how it lies: which way its face looks (the direction it is thinnest in), which side of the car it
   is, and where its pieces are. A textured model's pieces are told apart by colour: the rally Sora's two lamps
   are the triangles whose texture is bright, in two connected groups.
3. Scale it the same every way, so that its outline has the area of the opening the car's panels leave (a seam
   the neighbours already end on), and move it to the opening's middle. Never scale it unevenly.
4. Draw its edge out to the opening: each point of the model's own edge moves to the opening's point in the same
   direction from the middle, and every other point by what the edge's points near it move. Move a point by where
   it lies seen from the front only, so that walls running straight back stay straight.
5. **What is round or flat on the car moves as one piece.** Each lamp took the one move of its middle, so it
   stayed round and looked straight ahead; drawn out with the shell it would have become an oval aimed sideways.
6. Leave out what the car hides (the back, what lies behind the opening's edge) and what the game builds itself
   (the lamps' faces: turned anew with `cast_lamp.unit()`, so that they light as every other car's).
7. Print the scale and how far the edge was moved. A few centimetres is a model of the same part in other
   proportions; much more is another part, and the user should hear it.

Hold the result against the photographs for where the part looks: laid square on to its opening, the rally
Sora's lamps would have aimed 58 degrees out, as the cast housing before it did. That holds for a unit with tunnels,
whose walls run straight back however far the edge is drawn. A unit with open bowls in a flat face (the Henry Lens's)
does not stand it: under a lens that sweeps 32 degrees back its edge was drawn 20 cm, and the housing hid the bowls.
Such a unit is turned about the upright to face the way its opening does, and fitted there.

## A part delivered finished

The user may have a part of the game's own model worked over in another tool (the Sora's front bumper and bonnet).
Such a part is not measured or fitted: it is kept as `blender/<carId>/parts/<part>.blend` and `delivered()` in
`blender/cast_part.py` puts it in the place of the recipe's own as the last thing before the save. Ask for one file
per part with that one object, made from the .blend on main: the same name, origin and materials, no modifiers, and
no custom normals, which the game does not read (it shades from the triangles and the edges marked sharp).

Before it goes in, check that it is on its place, mirrored, with no open or crossing faces the old part lacked, and
render it and the old one from the same cameras. Then look for what the recipe hangs on the part's edge: the Sora's
floor ended on the bumper's old lip and showed as a black strip under the new, higher one (`lower_edge()`).

## What to ask of a source

The user has the sources made, and has asked what would make them easier to cast. What has cost time:

- **Parts grown together.** Mirrors with the door, the wing with the boot lid, wheels with the arches. Ask for
  the details as models of their own (above), light and textured; the body in the highest resolution, since it
  is cast anyway.
- **No line where the car has a seam.** Every recipe has seams marked PLACED: roof to pillar, cowl, a bumper's
  ends. Ask for clear shut lines round doors, bonnet, boot lid and bumpers.
- **The two sides differing.** Ask for a symmetric model, the wheels straight ahead, everything shut.
- **Decals in the texture.** The colours are read to find glass and black plastic (`cast_colours.py`), and a
  livery hides both. Ask for plain paint with the trim and the glass in their own colours.
- **The size.** Nothing in a source says how large the car is: the wheelbase comes from the car it is modelled on.

## Maps

A map shows where seams are before anything is measured.

```bash
$B -b --factory-startup -P blender/cast_map.py -- blender/<carId>/cast_body.py $S/source/source.blend \
   $S/out/maps/side.png side -2.3 1.75 -0.33 0.9 0.001 all
```

The picture is the height's short waves: a shut line is a thin dark line, a brink is a white line beside a dark
one, a proud part has a white rim. One millimetre a pixel for a whole side; half a millimetre and a narrow range
for a faint edge. The tool prints how a pixel becomes a coordinate. Give a seam's name (or `all`) to see the
recipe's seams over the source, each with its points numbered: do this after measuring, every time, because a
point typed wrong shows at once.

A map can be drawn in any view, also the unrolled ones, by the name the recipe gives the view (`WING_VIEW`).
Seams round a corner are read off a map unrolled round that corner.

## Following a groove

`blender/seams.py` finds the lowest point of the short waves along lines across a seam, on both sides of the car:

```bash
$B -b $S/source/source.blend -P blender/seams.py -- side z 0.40 0.52 y -0.25 0.37 0.04 0.01
```

looks for a seam's z between 0.40 and 0.52 on the lines y = -0.25, -0.21 ... 0.37, following it within 1 cm from
line to line. Take the range from a map. It prints the place and the depth on each side: use the mean of the two
sides. A depth under 0.3 mm is noise; where the sides differ by a centimetre the source is lopsided there, and the
seam is a candidate for the user to draw. Pointed at the wrong place it returns the silhouette or a wiper, tens of
millimetres "deep". It knows only the views `top` and `side`: a seam on the front or rear face, or round a corner,
is read off a map and sections in that view.

`blender/cast_follow.py` is for what seams.py loses: a groove under 0.3 mm, a seam in any view (also an
unrolled one), and edges that are not grooves. It reads the mean of the two sides and averages 1.5 cm along
the seam, and takes several seams from a file in one run, since loading a source of two million triangles is
the slow part. A line of the file is `name view first|second from to start end step
[window|-] [groove|ridge|drop|rise|slope45] [guess]`, a view with numbers written without spaces:

```bash
echo "front_bumper_brink ('round',0.63,1.84,0.075,1) second -0.12 -0.055 0.02 1.0 0.07 0.008 drop -0.09" > $S/q.txt
$B -b --factory-startup -P blender/cast_follow.py -- $S/source/source.blend $S/q.txt | grep -E "^##|^  "
```

A seam on a part that turns a corner (a lamp unit's split, a bumper's joint) is followed in a plain view that sees
it square (`front`, `side`), not only in the unrolled one, and its seam is drawn over a map in that plain view
before it is used. The Corbeau's lamp split was followed in the front's unrolled view as a 5-7 mm `rise`, which was
the indicator lens's own proud edge; seen from 35 degrees it looked right, and straight from the front it lay up
to 1.8 cm off the groove and leaned the other way. Compare with the source from the directions a player sees the
car: straight from the front, the side and behind, as well as from the corners.

It prints each point with the signal there, and the points as a list for `MEASURED`. A signal that falls to a
tenth of its neighbours' (here from 25 mm to 2 mm past 0.72, where the bumper turns the corner and its top
fades) is where the seam was lost: use the points before it and read the rest off a map.

## Sections

```bash
$B -b --factory-startup -P blender/cast_sections.py -- $S/source/source.blend side second -0.14 0 0.004 -1.0 -0.4 0.4
```

prints the flank's x (in mm) every 4 mm of height on three lines along the car. Use sections for what a map does
not tell: a strip's height and width, where a flare starts to rise, how deep a glass sits in its frame, where a
valance folds. `left` or `right` as a last word gives one side alone, to see what only one side has.

In an unrolled view, sections are also the test of the view itself (references/method.md). `cast_sections.py`,
`cast_proud.py` and `cast_outline.py` do not read the recipe, so they take such a view written out in quotes,
`"('round', 0.47, 1.50, 0.25, 1)"`, not by its name.

## Edges that are not grooves

- **A brink** (a bonnet's front edge over a grille, a wing's edge beside the lamps, a roof's gutter): read where
  the height drops on sections across it, or follow it with `cast_follow.py`'s `drop` or `rise`, and put the
  seam 4 to 5 mm back from the brink, on the panel.
  A brink followed in a view that sees it end-on (a bonnet's front edge seen from the front) has the right line in
  that view and the wrong depth: the seam's point lands in the groove's bottom, up to a centimetre down, which
  from above is 1 to 2.5 cm in on the panel. The rally Sora's bonnet ended too high with a hanging lip, and its
  edge wandered, which I first put down to the source; the user's picture showed the source's edge straight. Take
  the edge's place along the panel from the view that looks down on the panel: per section, the last point before
  the height falls more than 6 mm within 2 mm (`NOSE_X`, `NOSE_Z` in that recipe), and set the seam's depth from it.
  And a panel's rim takes its height, and its rolled edge its direction, from the surface at the rim: on a brink
  that is the cliff, and the edge comes out in waves with a peak on the middle. Cast the panel from a surface
  that runs straight on for its last 6 mm (`Nose` in the same recipe).
- **The edge of an opening** (a bonnet's lip and the wings' front ends round the grille and the headlamps):
  measure it in the view that looks into the opening, as one line with its corners, and cut it into the panels'
  edges after lifting (the Volpe's `nose_edge`, split into `bonnet_front` and `wing_front`). Seen from above or
  from the side the edge lies on a brink: rays slip off it onto the lamps behind, so the line droops in places,
  and a corner seen edge-on is not seen at all. The Volpe's bonnet front was measured from above and its wings'
  front ends from the side; the user drew the line they should have followed on a picture. Put the line 3 mm on
  the panels' side of the edge, so that each point's height is the panel's.
- **A fold** (where a spoiler starts under a valance): the place where straight lines fitted to the section above
  and below a point meet at the widest angle. Read it on sections 1 mm apart.
- **An edge with no mark at all** (a sill rolled in under the car, the place a panel is said to end): it is placed,
  not measured. Say so in the seam's comment (`# PLACED, not measured: ...`) and in the report. Hold a placed edge
  against the photographs along its whole length, its ends too: where does the part stop, and which part lies
  beyond it? The check cannot tell: a panel cast over a neighbour's surface still lies on the source, and passes.
  And end no other panel on a placed edge: end it on the source's own line there. (The Corbeau's flares were
  placed all round the arches, down past the bumpers, and the bumpers' ends were drawn along them; on the source
  and the photographs the flares stop at the bumpers, which reach to the arch's lip.)
- **An edge the source shows as two lines** (a window with a frame inside a frame, a screen with its rubber): the
  seam is where the paint ends on the photographs. Rubber, frame and moulding are on the glass's side of it and
  are laid on as a moulding. Round a windscreen or a rear screen that is the outer line, the rubber's outer
  edge; round a door's window it is the outer line if the frame is black or chrome on the photographs and the
  inner one if the frame is painted. Ask only if the photographs do not show it. (The Brenner's windscreen was
  taken on the inner line, which left the rubber's width, 13 to 30 mm, painted as A-pillar.)
- **An edge that turns or fades beside something mounted on it** (a mirror's foot, a hinge, a wiper's spindle):
  a pillar's or a post's edge runs its whole length without turning. Follow the stretch that is clear and carry
  it straight on past the part, and name the seam in `FAIR` (below). (The Brenner's A-pillar edge was followed
  2 cm in beside the mirror's foot, and the black limb beside it swelled to a wedge there.)

## A seam's ends

`seam()` evens a seam's heights out along it (over about six points each way), so an end that runs past its
panel onto something else (the lamps' surround, the wheel house, the bumper's gap) drags its neighbours' heights
with it, and every panel ending on that stretch drops inside the source. The Volpe's flare crest lay 1.5 cm
inside the source 3 cm from its end, and the seam over its front bumper ran its last 3 cm onto the lamps'
surround, 16 cm in, which left a flap. After lifting, print a seam's points near each end against the source's
height there (`shell.height(view, ...)`); end the seam where its panel ends, on the point of the seam it meets
(`np.vstack([seams[a][...], seams[b][:1]])`), and put points that must lie on the surface back on it.

## Lines that are straight on the car

A window's edge, a moulding, a belt line and a roof's edge over the doors are straight or evenly curved on a
car. Measured on a source they wander: the points of the Brenner's window seams lay 2 to 8 mm off an even curve,
and a moulding 2 cm wide laid along such a seam shows every millimetre of it (the user: "de ser ofta ganska
ojämna ut på våra spelmodeller men i verkligheten är de ju alltid raka, eller följer en kurva").

Name those seams in the recipe's `FAIR`, each with how far it may leave what was measured (4 mm on the Brenner),
and pass `fair=FAIR.get(name)` to `seam()`. Between each two corners the seam is then the smoothest line that
stays within that of every measured point, and of the source's height along it: straight if that fits, else one
even bow, else the line whose bend changes least from place to place. Both panels along the seam and every bar
laid along it follow, and so does the edge of a panel cast in another view, which is the seam's height.

- A corner is a point the measured line turns by more than 15 degrees at. It stays where it was measured, and
  nothing is smoothed across it: give a corner that must stay sharp a point of its own.
- Not for a line that is meant to follow the source round a tight turn of its own (an arch's lip, a lamp's
  outline): there the measured points are the shape.
- A placed line that starts on a fair seam must run on a centimetre or two past it: the seam moves by up to its
  tolerance, and a line that only touched it no longer crosses it (the Brenner's roof: "a rim crosses itself").
- `blender/cast_check.py` prints a `fair` line for each panel's rim along such a seam (references/method.md,
  "Checking"). It holds the built rim to the fair line; it cannot tell that a seam should have been named, so
  still look at the panels' edges in the review pictures, from above and along the car.

## Bands: pillars, posts and limbs

A pillar, a post between two windows and a frame's limb each have one width on the car, or one that changes
evenly and little. Before casting, measure each with `banded(seams, name, one seam, the other)` in the recipe,
right after the seams: it prints the band's width along its length, and `blender/cast_check.py` fails a band
whose widest place is over half as wide again as its narrowest (`band`). Give the edge that ends with the band first
(a pillar's outer edge) and the one that runs on round a corner second (a windscreen's edge that is one seam
with its upper edge): measured the other way the Sora's A-pillar came out 191 mm wide at the screen's corner,
where it is 74 to 91. Hold the printed widths against the
photographs at three heights: a band that tapers to a point, or swells, where the photographs show an even one
has an edge that was measured wrong, and the two entries under "Edges that are not grooves" say which.

A band that is in one piece with its neighbour on the car is cast with it: the A-pillars with the roof, from
above (references/parts.md, "Roof"). The check's `split` line fails a part whose surface is in two pieces of one
colour that meet level, which is what a pillar cast apart from its roof is.

## Colours

A source with a texture (Meshy's "texture" exports) shows what its height does not: where glass that lies flush
ends, a lamp's lenses, what is black plastic. Draw its colours as a map, in the same pixels as `cast_map.py`'s,
and read an edge off it as the place the colour turns from dark to light:

```bash
$B -b $S/source/source.blend -P blender/cast_colours.py -- $S/out/col/side.png side -1.75 0.60 0.28 0.90 0.001
$B -b --factory-startup -P blender/cast_colour_edge.py -- $S/out/col/side.png.npy -1.75 0.90 0.001 \
   second 0.40 0.60 -1.20 -1.00 -0.80
```

The second command looks along the second coordinate between 0.40 and 0.60 on the lines -1.20, -1.00 and -0.80
of the first, and prints each crossing and which way it turns: a window's lower edge is "to dark" as the height
grows. It always finds a darker and a lighter half, so read the two levels it prints and look at the map: on a
line with no edge they lie close together. `w=1,0,-1` tells an amber lens from a white one. `cast_colours.py`
takes a view by its numbers in quotes, not by the recipe's name, and loads the source with its texture, so it is
run with the source as Blender's file, not with `--factory-startup`.

A shut line whose groove has faded in the height is often still drawn in the texture, as a thin dark line with
paint on both sides (a moulding as a light one). That is no edge between two colours: follow it with
`blender/cast_colour_line.py`, which takes the same map and a file of queries like `cast_follow.py`'s, and prints
each point's contrast, which falls where the line is lost.

The Sora's side windows, rear window, lamps and black intake were read this way. What a texture does not show is
how a lamp is divided: the lens of an AI source is one field. Ask for a photo (references/parts.md, "Lamps").

## Sheets for the user to draw on

When a seam cannot be measured, or the user says a part ends in the wrong place, give them the source to draw on.

1. Draw a map of the area with the seams that are there now, half a millimetre a pixel, wide enough to show
   what surrounds the seam (the user asked for the whole side when given one door):

   ```bash
   $B -b --factory-startup -P blender/cast_map.py -- blender/<carId>/cast_body.py $S/source/source.blend \
      $S/out/sheets/draw_side_windows.png side -1.75 0.60 0.28 0.90 0.0005 door_glass quarter_glass
   ```
2. Send the file and say which way the car faces, what the coloured lines are, and to draw in **pure green or
   pure blue**. Then stop and wait: the answer is usually "nu har jag ritat".
3. They draw on the file itself. Copy it to another name before anything else, then read it:

   ```bash
   $B -b --factory-startup -P blender/cast_drawn.py -- $S/out/drawn_side_windows.png blue -1.75 0.90 0.0005 loops 2150
   $B -b --factory-startup -P blender/cast_drawn.py -- $S/out/drawn_bonnet.png green 0.0 1.75 0.001 line first 20
   ```

   `loops` reads closed lines, one each side of the columns given; `line` reads an open stroke as so many points.
   The three numbers are the sheet's first-coordinate start, second-coordinate end and scale.
4. Put the points in `MEASURED` with a comment that the line was drawn by hand and when. A closed outline takes
   `True` as its third element, so its corners are kept as drawn.
5. Build, and show the result with the source over it.

What the user draws is what they want, even where it differs from what you expected. On the Ljung the door's
window was drawn with its lower edge where it already was; the complaint was the frame, not the height.

## Wheels and arches

```bash
$B -b --factory-startup -P blender/cast_wheel.py -- $S/source/source.blend 0.95 -1.53
```

Give each axle's z roughly (from a side map). For the left wheel it prints the middle and radius (a circle through
the tyre's lower edge, the only part no arch hides), the tyre's width, the outer face's x by radius, how much of
each circle round the axle is rim, the spoke counts that fit best, and the arch's opening as points round the
wheel. The recipe's `WHEEL`, `REAR`, `BEAD`, the tyre's section, `blender/rim.py`'s arguments and the seams
`arch_front` and `arch_rear` all come from these lines.

Read the section with care: the rim's lip is where the face stops rising and the tyre's bulge begins (`BEAD`); a
"lowest" of 550 between hub and lip means the windows are open right through. The tyre is looked for under
y = -0.33; on a car whose body or sills reach lower than that, the width and the circle take in bodywork. Give
a lower height as a last argument, `low=-0.40`, and check the width against a map.

## What stands proud

Once the panels under a part are built, the built file tells where the part is:

```bash
$B -b $S/out/cast.blend -P blender/cast_proud.py -- side -0.70 -0.36 0.20 0.33 4
```

prints where the source stands over 4 mm proud of the panels in that range of the side view: the box, the line
through it, its width and height. That is a handle's bar, a strip's path and width, a wiper's line. One part to a
range, one side at a time (`right` for the other).

## A part that stands free

A mirror's housing has no panel under it. Its outline is where rays meet it at all:

```bash
$B -b --factory-startup -P blender/cast_outline.py -- $S/source/source.blend front 0.74 0.97 0.32 0.53 0.2 0.34
```

In the front view, in that range, everything whose z lies between 0.2 and 0.34 is the mirror; the outline comes
out 2 mm inside, so rays cast at its points still hit. Then sections through the part, from the front and from
behind, give its faces (references/parts.md, "Mirrors").

## Recording a measurement

In `MEASURED`, every seam has a comment saying what it is, how it was found (a groove so deep, sections, a map
unrolled round the corner, drawn by hand, placed) and anything a later reader would trip on. Those comments are
the only record of a day's measuring: a recipe whose seams say only their names cannot be revised.
