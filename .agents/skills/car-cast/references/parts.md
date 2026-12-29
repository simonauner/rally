# The car, part by part

How each part was built on the Ljung 1600 (`blender/ljung1600/cast_body.py`), and what went wrong first. Another
car has other seams and may need other views, but the treatments carry over. Parts the Ljung lacks, and what a
second car taught, are from the Kvarn 240 (`blender/kvarn240/cast_body.py`) and say so. Triangle counts are a part's surface
plus its rolled edges, for one side.

Contents: Order · Body panels · Glass · Front · Rear · Arches · Lamps · Not cast: laid, skinned, turned, hung ·
Colours

## Order

1. Bonnet, front wing, door: three panels that meet, to prove the frame and close a corner.
2. Windscreen, roof with the A-pillars, quarter panel with its glass, tailgate with glass and plate recess, the
   panel under it, cowl.
3. Sills, bumpers, grille, valance, spoiler, intake, apron.
4. Arch flares, headlamps, indicators, tail lamps.
5. After `joined(made)`: strip, handles, mouldings, wipers, grille bars, mirrors, wheel, underside, exhaust.

A car without a part (no flares, no spoiler) skips it; a car with a part the Ljung lacks (a wing on the boot, a
bonnet scoop, a light pod) gets a panel or a skin of its own. The part names the game treats specially (`wing`,
`pod…`, `flap…`) are in references/game.md.

## Body panels

**Bonnet** — `'top'`, `mirror=True`: rear edge, side shut line, front edge, the middle line. The rear edge and
the front corner were drawn by the user (the source has a faint arc and two sides a centimetre apart). The front
edge is a brink over the grille: seam 5 mm behind it. Where it runs round an opening for the grille and the
lamps, it and the wings' front ends are one line measured from ahead (references/measuring.md, "Edges that are
not grooves").

**Front wing** — `('wrap', x, y, radius)`, `pair=True`. A wing turns over 100 degrees from its foot under the strip,
over its crest, onto the top where the bonnet's shut line is: no flat view takes that. Put the axis inside the
wing and **below the bumper's upper edge**, or the bumper hides the wing's lower edge. `without` the strip and the
indicator repeater. Keep the default `detail` on its top: the rounding from the bonnet's level down to the flank
is the wing's shape. A flared wing is three pieces of one part (top, shelf, face) that meet bare and are knitted
(references/method.md, "Pieces of one part").

**Door** — `'side'`, `pair=True`: sill line, front shut line, the A-pillar's edge, the roof gutter, rear shut line,
with the window as an **opening** and the glass cast in it. First built as a C-shape that stopped at the glass's
lower edge with the glass out to the gutter; the user's drawing showed a painted frame all round the glass.
`without` strip, handle and the mirror's foot.

**Roof** — `'top'`, `mirror=True`, with the A-pillars' upper faces. An A-pillar is the painted band between the
windscreen and the door's window frame, a few centimetres wide and in one piece with the roof: its inner edge
is the outer edge of the rubber round the windscreen (which is also the glass's seam; the moulding laid inside
it is the rubber), its outer edge the corner where the surface falls away to the door's frame, straight on down
to its foot. The Brenner's was first cast apart from the roof, from ahead, between the inner of the windscreen's
two grooves and an edge that turned in beside the mirror: it met the roof in a knob and tapered to a point at
its foot, beside a black wedge, until the user drew the pillar on a picture of the source. The gutter is a 15 mm step: the roof ends on
its brink with a deep edge, `('roof_gutter', 0.008, 0.016)`. Measure the gutter as one line from the pillar's foot
to the rear and cut it after lifting, at the roof's front corner. Aerial stubs go in `without` (the user had them
removed). `tolerance=0.002`: a roof is large and nearly flat.

**Quarter panel** — `('round', 0.25, length, 0.25, -1)`, `pair=True`: a wide curve round the rear corner, the guide
inside the gutter. It **wraps round the corner and ends on the rear face** under the tail lamp, by a seam the user
placed with a photo. The side window is an opening with its glass.

**Tailgate** — `('tilt', 30, 65)`, `mirror=True`: it leans and reaches round onto the flank. Its edge round the
number plate's recess is a brink `('plate', 0.002, 0.025)`, its edge round the rear glass `'~-hatch_glass'`, and
the middle is three `'=...'` lines between them. The recess's floor is a second panel in the same object:
`order=1, lowest=True, rolled=False`. 900 triangles.

**Boot lid of a saloon** (the Kvarn) — `('tilt', 45, 90)`, `mirror=True`: one panel from the deck's rear edge over
the lid's fold and down its rear face to the tail lamps' upper edge. The lid and the painted panel under it are
one part on the car; cast as two they never closed against each other. The lock's block and the notch in its
lip sit on the panel's edge, where `without` gives a crease: the surface is measured beside them
(references/method.md, "Surface options"). The seam along the tail lamps' upper edge is levelled across the
notch. 500 triangles.

**Deck** between a saloon's rear window and its boot lid (the Kvarn) — `'top'`, `mirror=True`, plain, out to the
C-pillars' feet and the rear wings' shoulders. Its corners at the C-pillars' feet are four-panel corners
(references/method.md, "Corners where panels meet").

**Panel under the tailgate** — `'rear'`, `mirror=True`, `swept='curved'`: one section swept across the car. Cast
plainly it came out lumpy; the sweep keeps its rounded shoulder towards the gap and the car's bow.

**Cowl** — `'top'`, `mirror=True`, plain. The wipers lie on it differently on the two sides, so taking the lower
side removes them; naming them in `without` covered most of the cowl and left nothing to carry on from.

**Sill** — `'side'`, `pair=True`, `swept='curved'`, between the arches, from the sill's line to 7 mm above the
body's lower edge (placed: it rolls in under the car).

## Glass

Every glass is `order=3`, `rolled=False`, in the object of the panel it sits in, cast to the same seam as that
panel's opening or glass edge. The panel's edge towards it is rolled 1 cm deep in black, which is the seal.

- The windscreen is cast on **under** its drawn lower edge to a `screen_tuck` line, so it disappears under the
  cowl instead of ending in a visible rim; the wipers' whole area is in `without`.
- Which of the two edges the source shows round a window is its outline is decided by where the paint ends on
  the photographs (references/measuring.md, "Edges that are not grooves"): a door's painted frame belongs to the
  door, and the outline is the inner edge; a screen's rubber belongs to the glass, and the outline is the outer.
- A corner hidden behind a mirror is closed straight across.

## Front

**Bumpers** — `('round', ...)` with the guide 7 to 10 cm inside, `mirror=True`, `swept='path'`, `joins=False`,
black. One section pulled round the corner to the arch; overriders, plate and lamps are not in it because the
section is each height's median along the bumper. A lamp in the bumper gets an opening.

On the Kvarn the bumpers came out lumpy, and stayed so with more triangles. What made them smooth:

- A view of the bumper's own with the guide close inside it and a small radius (`('round', 0.63, 1.84, 0.075, 1)`),
  not the one the grille or the valance uses, so the guide follows the bumper round the corner.
- `even=0.06`: the source's bumper waves along its length, and the path follows the waves unless it is
  smoothed over more than the default 2 cm.
- **The face only is swept.** The top of a bumper is a flat shelf with a small lip behind it, edge-on in the
  view: swept, it is a zigzag. The panel starts at a seam on the face's upper brink (`front_bumper_brink`,
  found with `blender/cast_follow.py`'s `drop`, placed 8 mm down the face), and the top is two flat strips
  between three lines along the bumper (`top()` in the Kvarn's recipe).
- The lower seam is measured in the bumper's own view. Measured in another, its depth's noise made the rim cross.
- A cut-out in the lower edge (for an exhaust) is named in `without` and the seam's depth is carried level
  across it.

A light model of the bumper alone, with real recesses where the car's source has lumps, beats casting it: the Sora's
front bumper is one, moved whole onto the car's own seams with a biharmonic spline (`swept()` and `front_bumper()` in
its recipe). Placing such a model rigidly does not fit; pin its open edge to the seams, bit by bit between shared
corners. Colour it by its folds, not by its texture, which gives ragged edges.

A painted bumper with a shape of its own is not swept (the Sora): it is cast plainly from `Even(source)`
(references/method.md, "Surface options") in its `('round', ...)` view, from its lower seam up to the brink of
its upper face, with `tolerance=0.0025`. Its upper face is a second piece of the same part, cast in a view tilted
45 degrees up and turned 60 towards the end (`('tilt', 45, -60)` in front, `('tilt', 45, 60)` behind), from the
brink over the crest to the seam under the lamps; the face's edge towards it is left unrolled and the top's is
rolled in under it, so the two close without a gap (the check counts the unrolled edge as open edges: by
design). A brake duct is an opening with a back (references/method.md, "Mistakes"); fog lamp covers are named
in `without`. The number plate's recess in the rear bumper is a brink `('-plate_recess', 0.002, 0.03)` round a
floor of its own, as on a tailgate: the user asked for it sharp and rectangular.

A painted bumper that is to be plain where the source has things let into it (the Volpe's rear one: a number
plate's recess, sunk panels) is neither: `plain_bumper()` in the Volpe's recipe builds it as one skin on a net of
rows along it and columns across it, from the lower seam over the brink to the seam of the upper face. It measures
only what is whole all along the bumper (two belts, above and below what is let in) and the section where nothing
is let in, and stretches the section between the belts, since a bumper leans in more behind the car than along
its flank. Two things went wrong before that, and both look like a lumpy bumper:

- A smooth surface in panel()'s net, which grows where it is furthest off, comes out mottled: neighbouring
  points' normals stood 2-5 degrees apart at one height. A surface with one section needs rows and columns.
- One section all along, hung on the brink's seam, stood up to 9 cm off the source at the lower edge, and its
  face and upper face, two pieces from two sources, stood 2-13 mm apart along the brink.

**Grille** — `'front'`, `mirror=True`, `order=1`, `joins=False`, black, with an opening for each lamp and
`sunk=0.06` (lamps stand upright in a grille that leans, up to 6 cm behind it at their lower edges). With the
lamps out of it a grille is slats and gaps, and a plane is all that can be told of it. The outer lamp's opening
was made 7 mm smaller and 3.5 mm lower than the source's lens, which runs in under the bonnet's lip, so that it
fits inside the grille; the recipe says so.

**Valance, spoiler, intake** — `('round', ...)` with a wide radius and its own guide (the valance lies 15 to 20 cm
behind the bumper's face). Three parts: the painted valance from the bumper's shadow down to the fold, with a
black edge 5 cm deep into the intake; the black spoiler from the fold down, with the brake duct as an opening;
the intake as a flat black panel at the slats' middle depth. Its seams were read off sections (the bumper hides
them on a map).

**Apron** under the rear bumper — the same again at the rear, painted, with the foot of the arch's flare in it.

## Arches

**Flares** — `'side'`, `pair=True`, black plastic: between the flare's outer edge on the panels (shared with wing,
sill and quarter) and the arch's opening from `cast_wheel.py`, where the edge is a brink rolled 25 mm in,
`('arch_front', 0.002, 0.025)`. On the Ljung the outer seam runs on down the bumper's end, so the flare covers the
strip between the bumper and the wheel. Not every car's does: the Corbeau's flares stop at the bumpers, and the
bumpers and the valance reach to the arch's lip. Look at the photographs for where a flare ends before running it
down. A flare's outer edge often has no groove: find it on rays from the wheel's middle, where the fall from the
flare's crown into the panel ends (the Corbeau's: 6.6 cm outside the lip at the front, 7.2 at the rear). A flare rises out of the panel in a fillet, so its seam is never flush: the
check fails `flush` there by 2 to 5 mm, by design.

## Lamps

Lamps are the game's loose parts `headlight_L/R`, `blinker_L/R`, `taillight_L/R` (`pair=True` on the names
`headlight`, `blinker`, `taillight`), all `joins=False`.

- **A headlamp from a model of its own** (the rally Sora): where the user has a model of the unit alone, use it
  in place of a cast lens and hand-turned innards (references/measuring.md, "A detail from a model of its own").
  The neighbours still end on the lens's seam; no lens panel is cast. Glass (`lens`) goes over the lamps only when
  the rest of the unit is open on the car, and the shell is `black` as the mouldings are.
- **Clear or ribbed headlamp glass**: the game draws ribs on every `lamp`. Where the car's photos show clear glass
  over a shaped reflector, set `clearLamps: true` in `src/render/bodies/<carId>.ts`: `lamp` and `chrome` are then
  mirrors, and only what the model has as geometry (bowls, facets, the bulb) shows. Set it for a delivered headlamp too.

- **Headlamps**: each lens `order=2`, `rolled=False`, in its opening in the grille. Circles are written out as
  points every 20 degrees; middle and radius come from sections along four directions. A lens that wraps round
  the corner (the Sora) is cast as the source has it, in the bumper's unrolled view. The game lights what has
  the colour `lamp` and nothing else: a unit with a corner lamp beside the headlamp is two closed outlines in
  the one part, `lamp` and `reverse` (a clear lens), sharing a placed line. The source does not show that line;
  on the Sora it runs straight down from the bonnet's shut line, after a photo.
- **A headlamp's innards** (every cast car has them; the Nami's pop-up lamp is a hand-built dome, so it uses its known size and plane instead of a fitted one, and the Corbeau fits its plane to the forward-facing faces only, since its glass rolls back under the bonnet): the source has none, so
  they are turned rings (`blender/cast_lamp.py`'s `unit()`, the recipe's block after the wing's brake lamp): a
  black housing behind the lens's rim, a bezel (black lip, chrome ring, a step to a shadow line), the reflector's
  bowl in `lamp` (it is what lights with the headlights) and the bulb's round shield in chrome and black. The
  lens itself is cast as before but in the colour `lens`: the game draws it only as its clear cover, so what is
  behind it shows. Measure the lens as a plane through its points (centre, normal, the way along it) and size
  the unit on it; take the layout from the user's photos (the Sora: one wide reflector with a round shield
  a little out of the middle, and the corner lamp outside it). Size a unit on the lens's own outline, not an oval: `outline()` takes it from the seam the
  lens is cast along, and `unit(..., outline=...)` turns the rings along it. The corner lamp is the same: a plane
  fitted to its own points, its housing's rim and wall behind the lens's farthest-back point, so nothing of it stands out of the bodywork.
  `middle()` finds the middle of the outline's extent to turn the rings round. The Hoshi's two round lenses are
  done in one loop, each on a plane fitted to its own points (the recipe's block before the parts are built).
  The Kvarn's lens is one panel cast along four seams, so no one seam is its outline: `edge()` chains the lens's own
  faces' edge into one closed line to give `outline()`. Its lamp is a big round bowl on a flat plate behind a
  rectangular lens, after the photos: the plate must lie behind the bowl, since a sheet in front of it hides it. The plate is the material `diffuser`
  (chrome that glows when the lamp is lit, nearly as bright as the bowl), so the whole rectangle glows round the bowl, as an old lamp's
  fluted glass scatters the light.
  That recipe has variables named `outline`, `edge` and `unit`, so it calls `cast_lamp.` by its module name.
  The Volpe's four round lenses are one lens field each (faces that share a point), done in one loop on the field's own
  plane and `edge()`; it too calls `cast_lamp.` by its module name.
  The Brenner's two headlamps are one housing under one glass (no bar between them, as on the car): one lens panel, one
  housing, and the two reflectors (a round one at the inner end, a rounded box beside it) laid in it by hand from the
  lens's width and height. Check that a lens the source splits really is two on the car before casting it in two.
  Its reflectors lie over a `diffuser` plate, as the Kvarn's, so lit it is one glowing rectangle.
  The Henry Mesa does a lamp in one function (`fit_lamp`) for the headlamp and the fog lamps. A model with a 'lens'
  colour draws a front lamp's cover only over 'lens', so every lit front lens of such a model must be 'lens' too.
  `unit()` writes bands to
  the right of its profile; a band the wrong way round draws dark. In `export.py` the lens shades nothing.
- **Indicator** standing proud of a bumper: `'~blinker'` with `sunk=0.012` for black sides, in an opening in the
  bumper.
- **Tail lamp**: one part in three colours, three panels with `rolled=False` in the unrolled corner view, divided
  by two plain lines (lists of points). The source has no colour, so the layout follows the game's earlier model
  (`tail` below, `amber` above on the corner, `reverse` above on the rear face). Confirm against photos. Where the lamp
  rolls in over the bumper under its lens, end the lens on a seam above the roll and close the part down to the
  bumper with an even black strip (`order=2`): a lens cast over the roll turns its lowest faces over.

## Not cast: laid, skinned, turned, hung

All of it comes after `joined(made)`, is added with the recipe's `put()`, and is marked so the check measures
only its mesh (`put(..., measured=True)` holds a part to the source after all, as the mirrors are). A part of
its own that is not the same on the car's two sides (wipers, exhaust, the floor with its tank, the wheel) gets
the object property `lopsided`, in the recipe's loop for that, or the check fails its `mirror` line.

**Bars laid on panels** (`laid(tree, view, path, across, proud, side)`): the foot sinks 2 mm into the panels found
by rays in the view, the top is half as wide.

| Part | View | Width × proud | Notes |
|---|---|---|---|
| Rubbing strip | side | 74 × 17 mm | one piece per panel it crosses, 4 mm short of each door seam, so the door has its own |
| Waist line | side | 8 × 3 mm, painted | a pressed line under 2 mm deep is smoothed away by casting: follow its groove with `seams.py` and lay a ridge there, one piece per panel |
| Door handle | side | 28 × 20 mm | where `cast_proud.py` finds the source's |
| Window moulding | the glass's | 18 mm in over the glass, 7 mm on under the panel; `proud=0`, `level=0.006` (0.010 on a side window) | closed path; across the car as a mirrored half (`half=True`), or the two sides differ. See below |
| Wiper | front | arm 14 × 30, blade 28 × 22 mm | as the source has them, both pointing the same way |
| Grille bars | (a plane) | 18 × 12 mm | five, stopped short of each lamp's circle |

**Mirrors** (`skinned(rings)`): sections along the mirror from the door outwards. Each section is the front face
from the front view, flat top and bottom, and from behind a frame with the glass sunk in it; the sections are as
high as the outline from `cast_outline.py`. The glass starts and ends between two sections 3 mm apart. The ball
joint is a rod into the door. Casting it as two panels with deep edges gave ragged rims and no frame; the user
asked for it again. The housing's end towards the door is not on the source, where it runs into its foot: held
to the source it fails as "facing in". The Kvarn's `put()` takes a colour as `(colour, False)` for such faces,
which keeps them out of what `measured=True` holds to the source.

**Wing on the boot lid** (the Sora), the loose part `wing`: one closed hoop, blade and posts in one, skinned
over cuts through the source: level cuts through the posts, cuts turned round the corner where a post becomes
the blade, upright cuts along the blade, mirrored. The recipe's `loops()` cuts the source with a plane and
`ring()` takes the loop wanted and resamples it; choose the loop by where it lies (the Sora's by x over 0.40),
or the skin twists where a cut also meets the other post. Everything under the wing (the lid, its foot) is
cast from a copy of the source without the wing's triangles (`deck`). A wing drawn as a slab on posts was
turned down: its shape is the car's signature. The mirrors were skinned the same way, over cuts along x.

**Wheel**: only the left front wheel is a part (`wheel`, origin on its axle); the game copies it. The tyre is the
source's section turned round the axle from bead to bead (`turned()`); the rim is `blender/rim.py`'s `replace()`,
which measures spokes, hub, lip and windows on the source and prints what it found. If the windows are open
right through and show no brake, pass `deep=`: the brake disc's face as an x in the wheel's own frame (metres
out from the wheel's middle), 2 cm behind the spokes' backs. On the Ljung the spokes' face is 0.07 to 0.09 out
and 3 cm deep, so `deep=0.02`; work it out from `cast_wheel.py`'s section for another wheel. The other three
wheels are copies in the collection 'Show', to look at.

The rim tool's own caliper is part of the wheel and goes round with it. Both Soras have a part of their own,
`caliper`, which the game stands still beside the wheel (`modelWheel` in `src/render/carMesh.ts`): pass the
measured depth back as `deep=`, so that the tool builds its disc there and no caliper, and lay the caliper with
`put_round()` in that recipe, with the disc's edge, its bell and slots across its face, which show it turning.
Give it a colour that stands out from the rim: the road Sora's gold one could not be told from its gold rim.
A car whose brakes can be bought larger has them twice (the road Sora's `disc()` and `caliper()`): the plain
`disc` and `caliper` as it comes, and `disc+<id>` and `caliper+<id>` for the career part that changes them, which
the game puts on in their place. The rim tool then gets `brake='dark'`, so that it leaves a dark plate where it
measured the disc and the discs lie in front of it. A rally car has the largest from the start, as its plain
parts or in its wheel (the rally Sora).
A new recipe lays them with `blender/brakes.py` (`build()` before the parts are built, `place()` once the wheel is
where it goes), which holds the road Sora's shapes; only that Sora has its own copy. Its `deep` is the rim tool's
measured disc, unless the calipers would then stand through the spokes or the disc is so far in that nothing of it
shows: then choose a depth, and say so in the recipe (`front` also keeps the caliper behind the spokes).
On a tyre, thin cuts across the outer shoulder show: 48 black strips 5 mm wide, lying half a millimetre out of
the rubber. Lugs 4 mm high with 4 cm between them made it a tractor's tyre, and grooves round the tread could not
be seen, black in a black arch; both were taken out again. A new recipe takes
the rounded shoulder and the cuts from `blender/cast_tyre.py`. The cuts are `black`, which the game counts to the
tyre and never to the rim (`rimFace` in `src/render/carMesh.ts`): no rim's face may be black.
Look at the wheel turning on `dust.html?webgl&car=<name>&kmh=6&slow=0.3&cam=3,0,3.6,16`.

Check the wheel's middle before measuring the rim: look at the source's wheel along its axle, the hub must be in
the middle. `cast_wheel.py` fits a circle to the tyre's lower edge, and on a source whose tyres are flattened on
the ground that circle is too large and too high (the Volpe: 6 cm). A rim measured round a wrong middle comes
out as a fan of wedges whatever the spoke count. Take the middle from the rim then (the circle its windows end
on) and keep `cast_wheel.py`'s only for the arch. A lattice rim, with a ring that joins the spokes part of the
way out, takes `ring=(inner, outer)`; a hub sunk as a dish takes `dish=(the brink of its wall, its foot)`.

A rim whose spokes fork or cross (a mesh rim) does not look like one straight spoke repeated, however many are
given: `windows=True` builds the rim's face whole and cuts the source's own windows in it, with `spokes` as the
number of times the pattern repeats (the Sora: 8 forked spokes, 16 windows). The Sora's middle was only 15 mm
too high, on both axles, and that was enough: its spokes came out 38 to 51 degrees apart where 45 was meant, and
the rim was first built as 16 thin spokes that the user said did not look like the source's. Where a rim has no
clear circle to take, its middle is the point its spokes are most evenly spaced about.

`replace()` draws the lip 6 mm out over the tyre's bead. A real rim's flange is 17 mm, so a wheel built to a real
size shows 2 cm less rim across than that size does on a car, and the tyre looks fat: `flange=0.0175` gives the
real one (the Sora, where the user saw "ballongdäck" beside a source with a 19-inch rim, and chose the real
16-inch one). When a source's wheel is another size than the car's real one, show both and ask which.
The flange only shows if the tyre's sidewall stays behind its face up to its top: the Kaze's tyre bulged out
from a bead 1 mm in front of the lip and hid all 17.5 mm of it. Keep the tyre's outer bead a few mm inside the
lip's face and add a point at bead + flange before the sidewall bulges.

**Underside**: nothing of it is on the source. A flat black floor 6 cm above the sills' lower edge, a tray up
from the spoiler and a slope to the apron; half a barrel over each wheel, 5 to 6 cm clear of the tyre and inside
the wings; engine, gearbox, cross member, shafts, arms, tank and axle as boxes and rods **laid out for the car's
drive**. Front-wheel drive, as the Ljung: engine across the car with the gearbox beside it, drive shafts to the
front hubs, a beam axle on trailing arms behind. Rear-wheel drive: engine lengthwise, gearbox behind it, a
propeller shaft down the middle to a differential between the rear wheels, drive shafts from it, the tank over
or beside the shaft. Four-wheel drive: both, with the front differential in the gearbox. The exhaust runs from
the engine past the tank on the side the tank leaves free. Nothing hangs below the sills' lower edge, or it
shows under the car from the side. Set `modelUnderbody` in the car's body shape (references/game.md).

The Sora's floor is closed from the seams themselves (`apron()` in its recipe): a fan from the floor's edge at
each wheel house's end out to the bumper's lower seam, 4 mm up it, and a strip from the floor's sides down to the
skirts' lower seam with a cap at each end. Nothing was measured for it, and it follows a seam that is moved.

Close it. The barrels end level with the sills' lower edge, and a floor that lies only between the wheel
houses leaves a way in under the car, and through it, ahead of and behind every wheel. On the Kvarn: a wall
across each end of each wheel house, from the house's inner wall out to the inside of the sill or the wing
(`wall()`); the floor out to the wings' lower edges ahead of the front wheels and behind the rear ones; and a
painted skirt under each rear wing where the wing's own lower edge stops short. Then take the `holes` picture
from below (references/method.md, "Review pictures").

**Exhaust**: the loose part `exhaust`, whose rearmost point the game takes as the outlet: the rear silencer and
a tail pipe sized for the car (4 cm on a small old car), ending just under the apron's lower edge.

**Bumper undersides**: a black shelf from each bumper's lower seam in under the car (`shelf()` in the recipe).
Under a swept bumper, start it on the face's own lower edge as built, not on the seam: the bumper's underside
lies edge-on in the view, so the swept face ends some centimetres ahead of the seam's line on the source (5 cm
on the Kvarn), and from below one sees up between the two. The Kvarn's `brim()` reads where the built panel's
rolled edge ends along a seam, and its `shelf(..., view=)` starts there. A bumper is also a shell open at its
ends: `cap()` puts a wall across each, facing the wheel, or from behind the wheel one sees in at the end and out
through the face. The game draws only the faces that look at the camera, so each of these is a hole in it.

**A window's moulding is anchored on the sheet metal**: it sits on the glass's edge, against the panel beside
the glass, and its top is level with that panel. `laid(..., level=)` takes the top's height from the panel
outside the path and not from the glass under it, whatever the glass does there: along a belt the glass lies
2 cm deep, and a moulding laid on it was out of sight; a screen cast a little high pushed one up over the
pillar. Laid on the panels instead, from 3 mm outside the glass and proud of both, it was a band on top of the
A-pillar with a line of paint between it and the glass (the Sora, until the user saw it).

Level is counted from the glass's own plane, not in the view: the top lies as far over that plane, all its
width, as the panel stands over it beside the path, and at least 3 mm. So the moulding is the same in any view
its path is given in. (Level in the view, the Kvarn's windscreen, laid in the front view, lost its moulding along
the roof and the pillars, in under the glass, and kept it only along the bonnet.) Render every glass from
straight on and from a low angle after building: a moulding that is gone along one edge shows in neither check.
What the user has asked for on built cars (2026-12-04), so do it from the start:

- **None along the windscreen's foot.** The glass goes down behind the bonnet's edge there, and a moulding along
  it looked odd on the Brenner and the Sora: lay the windscreen's as an open path, from the pillar's foot up the
  side and along the roof. Where a path ends at the glass's lower corner, run it 4 cm on down behind the bonnet,
  or its end stands open over the cowl (the Hoshi).
- **A moulding shows every ripple of the glass's edge.** Give the windows' seams `fair=` (references/measuring.md)
  before laying mouldings on them; on the Kvarn the rear door's and the rear screen's lower edges were asked
  for again as uneven.
- **Wipers lie on the mouldings.** Lay them after the mouldings, on `rested(panels, more=[(points, faces), ...])`
  with the windscreen's mouldings in `more`, 12 mm proud, from 12 mm over the glass's lower edge at the pivot to
  28 mm at the tip. A bright strip in the moulding comes through a bar that crosses it this flat: start the
  wiper over the strip's upper side instead (the Henry 1800, from 20 mm).
- **A door without a frame** has a seal between its glass and the roof, one centimetre of black on photographs
  of the Hoshi. Put the glass's edge 5 mm inside the pillar's crest and the roof's brink (the Hoshi's recipe
  derives it from those two seams, `under_the_seal()`), roll the pillar's and the roof's edges there in black
  (`'~seam'`, or `(seam, 0.0, depth, True)` where a gap would knot the rim), and lay the seal from 2 mm in under
  that edge to 5 mm in over the glass. With the glass 12 to 17 mm short of the brink, the gap was a black slot
  ("the door does not reach the roof"), and a band over it and on over the glass was 4 cm wide ("heavy"). Take
  the band down the post behind the glass too.
- **A black surround round a glass** (a hatch's screen in a recess painted black, 3 to 5 cm wide on the Ljung)
  is its own piece, cast in black between the paint's edge and the glass: a seam along the recess's outer edge,
  the paint's opening on that seam, and a ring `[recess, middle, '~-glass', middle]`. Without it the glass has
  only its moulding round it, and "too little black". The source has two or three faint lines there: identify them from
  sections and photos. If a design choice remains, show the lines and photos in one picture.
- **A lamp's frame** is laid as a window's moulding, smaller: `(-0.006, 0.004)` about the lens's outline with
  `level=0.006`, on a tree that has the lamp and the panels round it.

`laid()` prints each moulding's step over the glass. Where the median is 3 mm or under, the glass is flush with
its panels and there is nothing to stand against (the Hoshi's side windows): end the moulding 2 mm outside the
glass, not 7 mm on under a panel that is not over it, or its outer side shows as a ragged second edge.

A windscreen and a rear screen lie lower than the roof and the pillars round them by the moulding's height, and
the source has glass and panels in one surface: after `joined(made)` and before `rested()`, `sunk(('body_screen', 'body_backlight'))`
moves each screen's glass 4 mm in along its own normals; in a part that has more than the glass (a hatch with
its glass in it) only the glass moves. The check's `fit` and `back` then fail for those parts by 4 mm, and where
the source's glass has an inside face, `mesh` counts the glass as facing in: all three by design. A side
window's glass already lies deep.

## Colours

A source without texture says nothing about colour. Use the user's photos of the real car, then the car's earlier
game model, then ask. A source with one is read with `blender/cast_colours.py` (references/measuring.md,
"Colours"); its colours say where a part ends, not what the game's colour for it is. Material names are the game's palette (references/game.md). Decided for the Ljung: flares,
bumpers, grille, spoiler, strip, mouldings, wipers, mirror housings black; valance and apron painted.
