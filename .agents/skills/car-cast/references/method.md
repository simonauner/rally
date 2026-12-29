# The method: casting panels

Read `blender/cast.py`'s docstring first; this page is what it does not say: how to choose, how to read what the
build prints, and what went wrong on the first car.

Contents: Frame and views · Writing a panel · Surface options · Edge kinds · Corners where panels meet ·
Pieces of one part · Choosing a treatment · Reading the build's output · Checking · Review pictures · Gloss ·
A lighter car · Mistakes that cost time

## Frame and views

Car coordinates: x left, y up, z forward. Blender: X = x, Y = -z, Z = y. A panel is cast in a **view**: two
coordinates across and a height, so the panel must be a height field in its view, with its faces within about 30
degrees of facing the viewer. `blender/patch.py`'s `frame()` documents them:

| View | Its two coordinates | Height | Use |
|---|---|---|---|
| `'top'` | x, z | y | bonnet, roof, cowl |
| `'side'` | z, y | x outwards | doors, sills, flares, side glass |
| `'front'`, `'rear'` | x, y | z out of the end | windscreen, rear panel, glass, lamps, mirror faces |
| `('tilt', up, turn)` | the side view tipped | | a tailgate that leans and turns onto the flank |
| `('wrap', x, y, radius)` | z, the way round an axis along the car | out from the radius | a wing, from its foot over its crest to the bonnet |
| `('round', half, length, radius, end)` | the way along a guide round a corner, y | out from the guide | bumpers, valance, apron, quarter panel round the rear corner, tail lamps |

For `'round'`, the guide is a line seen from above: straight across at |z| = `length` out to |x| = `half`, a quarter
circle of `radius`, then straight back along the flank at |x| = `half + radius`. Put it 3 to 10 cm **inside** the
part all the way round. Check with `cast_sections.py` in that view: heights should be small, positive and smooth.
Heights of -180 mm, or the same number repeated along a row, mean the rays pass the part and hit something behind
it: the guide is wrong. Different parts at one corner need different guides (the Ljung has five).

Seams are lines in space, so a seam measured in one view can bound a panel cast in another.

## Writing a panel

```python
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', '-wing_front', 'front_bumper_top', 'flare', '-sill'],
              pair=True, without=['strip', 'repeater'], limit=700)
```

The list is the seams round the panel, in order. Where one seam crosses the next, both end there; where they do
not meet, a straight edge joins them. A piece is:

| Piece | Meaning |
|---|---|
| `'name'` | the seam, as measured; a rolled edge against a neighbour |
| `'-name'` | the same, run backwards |
| `'~name'` | a seam against glass or into a hole: the edge is rolled `sunk` deep, in the colour `trim` |
| `'=name'` | a line that is no seam (the car's middle in a view where it is not straight): no edge |
| `(name, inset, depth)` | a brink: the panel ends `inset` inside the seam and its edge goes `depth` down (a roof's gutter, a recess's wall) |
| a list of 2D points | a line in the panel's own view that is no seam: the middle of a half panel |

`mirror=True` builds the left half and mirrors it into one part (bonnet, roof, bumper). `pair=True` builds the
left part as `name_L` and its mirror image as `name_R` (doors, wings). `openings=[[...]]` cuts holes, each given as
a list of pieces: the panel ends round each and rolls an edge into it. A panel cast under a name that exists is
added to that object: a door's glass goes in its door.

Things that are easy to get wrong:

- **A seam is given in the direction the outline runs.** `'name'` runs as the seam was measured, `'-name'`
  backwards. Given the wrong way round, a seam is not refused: it is silently replaced by a straight edge between
  its crossings with its two neighbours. The build passes, and so does the check (`fit` measures the panel's
  points, and a panel cut short has none where it is missing). The Corbeau's bonnet lost 3 cm over its grille
  that way, and showed as a front edge that dipped to a point; the user saw it in the game. After a panel's first
  build, read its `rim of N points` line (blender/cast_subset.py prints it): a long seam that comes out as two
  points is one given backwards.
- **In a mirrored panel a plain list of points is the middle, whatever it was meant as.** `panel(mirror=True)`
  puts every point of such an edge at x = 0, so a list given for an edge out at the car's side (the Corbeau's
  pillar foot, placed where the source has no groove) folds the panel in to the middle, and the hole it was to
  close stays. Give a placed edge as a seam of its own in the car's `MEASURED`, marked PLACED, and name it.
- **A lens that leans back under a lip needs an edge there.** Cast with `rolled=False`, a headlamp ends in the air
  under the bonnet's lip and one sees through between the two from in front. Roll the edges under the lip and
  beside the grille deep, `('grille_top', 0.0, 0.025)`, and keep `'='` on the lines it shares with the next lens.
- **A half panel's middle line overshoots both ends** (`[(0.0, -0.44), (0.0, -0.22)]`), so it crosses the seams it
  meets. Lines that only touch at their ends are not reliably found to cross.
- **No measured point exactly on the car's middle.** Start a seam that runs from the middle at -0.02 and let the
  middle line cut it.
- **Two lines that lie on each other cross nowhere.** If a panel's edge follows one seam and then another that
  overlaps it, give the second stretch as a list of its points (the Ljung's tail lamp does).
- **An opening needs room.** Its rim stands 2 mm outside its seam and the panel's rim 2 mm inside its own: closer
  than about 5 mm in all and the build stops with "a rim crosses itself or another". Move or shrink the opening, and
  say in the report that you did.
- **A sharp corner crosses itself too.** Rims stand 2 mm inside their seams, and where two seams meet at under
  about 45 degrees the rims cross before the seams do: the same "a rim crosses itself". Run both lines on past
  the corner so they cross cleanly, or place the seam where it meets the other more squarely in the panel's own
  view (the Kvarn's `wing_low` is level in the wing's unrolled view; seen from the side it met the arch's lip at
  40 degrees). Do not run an arch's seam on into the wheel's opening: its points there have no surface and the
  panel grows a spike.
- **Seams that meet in a corner end on the same point.** Type the shared point into each of them (the Kvarn's
  pillar feet). Ends a centimetre apart leave a hole that `met()` cannot reach.
- **A part joins or it does not, as a whole.** `joins=False` on any one `panel()` call switches the joining
  off for the whole object it adds to: a black back given `joins=False` in the Sora's front bumper left the
  bumper's seams against the bonnet and the wings unjoined, and their lines gone from the check. Leave `joins`
  alone on a piece added to a part that joins.
- **A seam has a depth as well as a line.** It lies on the source where it was measured. Seen in another view,
  noise in that depth moves the line by millimetres, and across a notch or a cut-out the seam dips in: the
  panel cast there gets faces turned over ("facing in" in the check) or a rim that crosses. Measure the seam in
  the view of the panel that sees it most edge-on, or level its depth across the notch in the recipe after
  `seam()` (the Kvarn's `tail_lamp_top` and `rear_bumper_low`).

## Surface options

The surface is the source inside the outline. By default it is lightly smoothed, what stands 2 mm off it is taken
for a detail and bridged, and the mesh is refined until it is within `tolerance` (1.5 mm) or reaches `limit`
triangles.

| Option | The surface becomes | Use |
|---|---|---|
| (none) | the source, smoothed | every ordinary panel |
| `order=3` | one polynomial of that order | glass: no dents, runs on under wipers |
| `order=2` | a gentle dome | a lamp's lens |
| `order=1` | a plane | a grille behind slats, an intake, a recess's floor |
| `lowest=True` (with `order`) | moved down to where the source's lowest tenth lies | a recess's floor under what stands in it |
| `swept='curved'` | one section, following an even bow along the panel | the panel under a tailgate, a sill |
| `swept='straight'` | one section, dead straight | (the user turned this down for the rear panel: it lost the car's curvature) |
| `swept='path'` | one section, following any even path | a bumper unrolled round its corners |
| `even=` (with `swept='path'`) | the path smoothed over that length, 2 cm unless given | 6 cm for a bumper that is lumpy along its length |
| `calm=(short, long)` | the source's as it is; only its normals are evened out, over 5 cm across a shape and 10 cm along it unless given | `(0.05, 0.05)` for a panel whose shapes run askew in its view ("Gloss") |
| `without=[...]` | carried on under the named outlines | a handle, a strip, a badge, a mirror's foot |
| `detail=` | what counts as a detail's width | rarely changed, and never coarser on a panel that rounds over |

Where the source's two sides differ, a panel takes their mean, and the lower side where they differ by over
3 mm (a one-sided detail). On a part whose two sides differ by that much all over (the Sora's bumpers, 2 to 5 mm)
that rule picks a side patch by patch and the surface comes out crumpled. The Sora's `Even` wraps the source so
that the height is always the plain mean; pass `Even(source)` to `panel()` for such a part.

A coarser `detail` smooths a rounded shoulder away. At 2 cm the Volpe's wing top turned its rounding, 4 to 5 cm
across from the bonnet's level down to the flank, into a flat bevel up to 1 cm inside the source, and the user saw
it at once; the default (5 mm) followed it within a millimetre. The check had said so ("fit": 95 % within 8 mm),
among failures put down to the flares.

How `without` carries the surface on depends on how much of the outline's border has surface round it. With 70 %
or more, the surface is blurred straight across, which is what you want under a handle or a strip. With less (a
detail on the panel's own edge: a lock's block in a boot lid's lip, a wing's foot at a rim) it is run on from
each side, and the two runs meet in a crease. Measure beside such a detail instead: the Kvarn's `Beside` wraps
the source so that inside the detail's outline the panel takes the height at a first coordinate next to it,
and the recipe marks those points `bridged` afterwards so the check measures them apart.

## Edge kinds

Sheet metal ends in a rolled edge, one row of faces from the rim down `DEPTH` (4 mm), and the rolled edges are
what close the body: `joined(made)` runs once after every `panel()` and brings neighbours' rims level and their
edges' ends together.

- `rolled=False`: no edge at all. Glass, lenses, a recess's floor, tail-lamp zones.
- `joins=False`: the part stands proud of its neighbours or back from them (bumpers, grille, intake, apron,
  lamps), so `joined()` leaves it alone and the check asks for no flush seam round it. Without it, `joined()` pulls
  a bumper's rim and a wing's rim together and breaks both. Two such parts that share a seam with each other
  (the Ljung's valance and spoiler) are left joining, so that seam is closed and checked.
- `sunk=`, `trim=`: how deep and what colour the edges against glass and into openings are. 1 cm black round a
  window; 6 cm round lamps that stand upright in a leaning grille; 3 cm into a brake duct.

## Corners where panels meet

`joined()` pairs the ends of two panels' rolled edges where each is the other's nearest. At a point where three
or four panels meet (the foot of an A-pillar: door, wing and roof; the foot of a C-pillar: door, roof, deck and
rear wing; a windscreen's lower corner) that leaves each panel's end on its own, and the corner open by up to a
centimetre. `met(made, point)` closes it: run it after `joined(made)` for each such point, given in car
coordinates on the left side, and it puts one end of every panel within 12 mm of the point in one place, on
both sides of the car.

```python
joined(made)
for point in ((0.781, 0.326, 0.496), (0.7095, 0.398, 0.4636), (0.7655, 0.36, -1.579)):
    met(made, point)
```

What it needs to work:

- The seams round the corner end on the one point (above). Read the point off the recipe's seams, not off a
  picture.
- No sliver between two of the panels. The Kvarn's roof first ran down the A-pillar as a strip a few
  millimetres wide between door and wing; its end could not be put anywhere without a face of no area. End
  the roof's outline at the pillar's foot along a seam of its own (`pillar_foot`) so three panels meet, not a
  strip and two panels.
- A look afterwards, in a close-up half a metre wide. The build prints how many panels it put together at each
  point and side: fewer than you expect means an end is over 12 mm away, and the seams are wrong, not `reach`.

It closes a T as well, where two panels' corners meet on the edge of a third (the Sora's door and wing on its
skirt): the third panel's nearest edge point is taken. On the Sora five points, taken from where the check
printed `closed`, moved five failing seams to passing.

The check may still give the seams beside the point as 2 to 5 mm from `closed` over a centimetre of their
length, where the ends were pulled sideways. Report the numbers as printed, with the close-up.

## Pieces of one part

Pieces cast under one name (a wing's top, the shelf over its flare and the flare's face; a bonnet and the fold
down its front) are one object, and `joined()` brings only different objects together: each piece's rim stands
at its own smoothed surface, millimetres off its neighbour's. How they meet depends on the fold between them:

- **A real brink**, a step the source shows (the Sora's bonnet fold): the one piece ends on the brink's seam
  bare, `(name, 0.0, 0.0)`, and the other's rolled edge closes under it.
- **A soft fold, or one that fades out** (a flare's crest running out into the wing beside the lamps, a shelf
  narrowing to nothing): a rolled edge closing under its neighbour shows as a slit where the fold flattens and as
  a dark line along it. Give both pieces bare edges there, put the seam's points on the source
  (references/measuring.md, "A seam's ends"), and run `knit(name)` for each side's object before
  `joined(made)`. It puts each pair of the pieces' rim points in the middle between them, and a point without a
  partner on the other piece's edge; it prints how many and how far (on the Volpe's wings 52 a side, 1.2 mm each,
  at most 4.8). Where two pieces' rolled edges end on one such point (the Volpe's wing top and the strip behind its
  flare, both rolled along the door's shut line), it puts those edges' ends together too, and `joined()` then
  moves the points it put in one place as one: left apart, only one end was paired across the seam and the other
  stood 2.3 mm open. The check's `meet` line measures what is left ("Checking"), and counts those bare edges as open
  edges in the surface: they share their points but are not one mesh. Knit only pieces that meet bare on both
  sides: where a bare tip lies against a rolled edge (the Volpe's rear doors, where the crease's shelf runs out),
  bringing the two together opened a slit. A lamp's fields cast side by side are such pieces too.

Look at such a fold in a close-up 35 cm wide, from where the light falls along it: a slit a millimetre wide is
dark there and invisible in a picture of the whole car.

## Choosing a treatment

1. Is it sheet metal with a shape of its own? Cast it plainly.
2. Is it glass, a lens or a flat floor? `order` 3, 2 or 1, `rolled=False`.
3. Is it one section pulled along a line (bumper, sill, the panel under the tailgate)? `swept`. A swept part
   cannot have a shape that changes along it: if the section at the front differs from the section at the side
   (a valance whose ledge fades), cast it plainly instead. Its section must also be a height field in the
   view: a bumper's flat top, seen edge-on from the front, comes out as a zigzag of triangles. Sweep the face
   only, from a seam on its brink, and lay the top as flat strips (references/parts.md, "Bumpers").
4. Does it have a sharp fold across it? **Split it along the fold into two panels.** One smoothed surface across
   a fold takes the fold for a detail and leaves a row of dents (the Ljung's valance and spoiler).
5. Is it too small or uneven to follow, or not on the source? Not cast: see references/parts.md, "Not cast".

## Reading the build's output

```
body_door: the surface is within 0.17 mm (rms) of the source, without the 0 % that stands off it by up to 4 mm
body_door: 631 triangles, 1.5 mm off the surface at most (1.5 mm within 7 mm of a rim, at [0.467 0.192] in its view)
body_door_L and body_quarter_L: 62 points brought together, moved 0.5 mm each (at most 2.3)
```

- rms over about 0.6 mm, or "without the 20 %": the panel holds something that is not its surface. Look for a
  detail to name in `without`, a neighbour inside the outline, or a fold.
- "N mm off the surface at most" well above 1.5 with the triangle count at `limit`: raise `limit`. The user's
  ceilings were about 300 triangles for a windscreen and 500 for a door; a tailgate with its recess took 900.
- "within 7 mm of a rim" much larger than the first number: the outline includes a step at its edge (a seam
  measured on the wrong side of a brink).
- "brought together, moved 2 mm each": the two panels' surfaces disagree at their seam. Look at the seam.
- `the surface, one section swept along it, is within 10 mm`: expected for a bumper with lamps and overriders on
  it, a warning for a panel that should be plain.

## Checking

```bash
$B -b --disable-autoexec <out.blend> --python-exit-code 1 -P blender/cast_check.py -- --selftest > check.txt
```

Without `--python-exit-code 1` a crash in the check looks like a pass. Per panel it prints:

| Line | Measures | Fails when |
|---|---|---|
| fit | the panel's points against the source | 95 % are not within 2.5 mm, or any point is over 30 mm off |
| back | the source's points near the panel against it | 95 % are not within 2.5 mm: the panel lacks something the source has there |
| bridged | how far the bridged parts leave the source | never: it is the detail's height |
| mesh | no triangle without area, no edge with three faces, no two neighbours turned against each other, no hole, faces the way the source does | any of them |
| mirror | the same on both sides | not (a part with the object property `lopsided` is not asked) |
| laid on | (parts that are not cast) | never: only their mesh is checked |
| fair | a rim's points along a seam made fair (`seam(fair=)`): how far to one side of that line each is, across the seam | a point is over 1.5 mm off the even run of the others beside the line: the rim wanders where the line does not |
| split | a part whose surface is in pieces: two pieces of one colour with rims side by side | they turn by under 8 degrees across that seam (median): one surface cast in two, such as a pillar apart from its roof |
| meet | a part whose pieces meet with bare edges on both (no rolled edge under either): how far each such rim point lies from the other piece's rim, where the two run side by side within 6 mm | a point is over 1 mm off: a slit along the fold, dark in pictures |
| band | the width of each band the recipe named with `banded()` (a pillar, a post, a limb), along it | its widest place is over half as wide again as its narrowest |

and per pair of neighbours that join: `seam`, with the gap (about 4 mm), `flush` (within 2 mm) and `closed`
(within 2 mm).

On the finished Ljung 73 of 221 lines fail. Know which kind a failure is:

- **By design**, say so and move on: fit and back of a swept bumper, a flat grille or intake, a lamp cast as one
  dome; `back` of a flare (the tyre beside it), of a panel beside slats; `flush` of two panels that meet at a fold
  (valance and spoiler, a flare rising out of a wing), or at a right angle (a roof's edge against the doors'
  frames, 3 to 4 mm on the Kvarn); "facing in" on a flat panel over slats.
- **Real**, fix or report as a defect: `closed` over 2 mm (a corner that does not shut: the Ljung's A-pillar foot
  is open by up to 10 mm), "edges with three faces" or "turned against each other" (a wall on the middle line, a
  flipped part), `mirror` differing, `fit` of an ordinary panel. "Facing in" on anything but a flat panel over
  slats has a cause, and it was a different one each time on the Kvarn: a seam dipping into a notch (above), a
  lamp with no seam along its lower edge, an end cap the source has not got (references/parts.md, "Mirrors"),
  a second source's part standing inside the car's own (references/measuring.md), and once the shared rim tool.
- **The source's own**: the right side failing where the left passes. Meshy's two sides differ; the panels are the
  mean.

A shape the panel lost (a shoulder bevelled, a ridge at a seam, an edge drooping) shows best on sections. Cast
rays at a few stations along the panel, inwards from a half circle round an axis inside it, into the source and
into the cast panels, and print the two side by side: on the Volpe's wing that showed the bevel in millimetres,
and the next build showed it gone.

The self-test breaks a panel four ways and must say "caught" four times; five with a fair seam in the file, and
once more each for `split` and `meet`, on two squares it makes itself.
`fair` is printed for a rim with six points along a stretch, on the car's left side: a straight rim of three
points has nothing to wander with, and `mirror` holds the right side to the left.

## Review pictures

```bash
$B -b --disable-autoexec <out.blend> -P blender/cast_review.py -- <folder> name:yaw:pitch:width:x:y:z ...
```

Yaw 0 is straight from the front, 90 the left side; width is the picture's width in metres; x y z the point looked
at, in car coordinates. For each view it writes `_source`, `_both` (the source half transparent over the panels),
`_cast` and `_wire`, all from one camera. Stack them with ffmpeg (`hstack`, `vstack=inputs=3`). A set that has
served: `front34:40:22:4.6:0.2:0.2:0.0`, `rear34:140:22:4.6:0.2:0.2:-0.6`, `side:90:0:4.6:0:0.25:-0.25`, a low
`low:35:-8:2.6:0.3:-0.05:1.3`, and close-ups 0.5 to 1.5 m wide of whatever the round changed. Black parts on a
black background need `eq=gamma=2` in ffmpeg to be seen.

What to look for: parts buried in other parts, flaps and spikes, a see-through slit under a bumper, a rim that
zigzags, a surface with dents along a line, a lamp or window the wrong size against the source.

Add the word `holes` and each view gets a fifth picture, `_holes`, with only the faces that look at the camera
drawn against a bright sky: a hole, or a face turned the wrong way, is sky. Take it from below
(`low:35:-25:4.6:0:-0.1:0`) and low from each end through the arches once the underside is on, and of each end
close up, from above and from below (`front:50:15:1.6:0.2:-0.1:1.8`, `front:30:-20:...`), into every opening. Sky
under an overhanging edge (a bonnet's lip seen from below) is the panel's own back, and no hole. In the ordinary
pictures a hole under the car shows the inside of the roof, dark on dark, and is not seen.

## Gloss

The game's paint mirrors the sky in two flat tones, and the edge between them shows every degree a normal is
off: an uneven panel looks blotchy ("flammig"), most where the sheet metal folds or bows. Three things cause it,
and they have different cures.

- **The triangles.** A panel has few of them, laid as the mesh grew, and the normals the game would compute from
  them turn by degrees from point to point across a fold, and along every rim, where a point has triangles on
  one side only. So a cast panel carries its surface's own normals instead: `panel()` takes them from the surface
  evened out (`calm`: over 10 cm along whatever runs along either of the view's two coordinates, a crease, a
  shoulder, a rolled edge, and over 5 cm across it, so a lump goes and a fold stays; the panel's points stay
  where they are), `built()` keeps them as the point attribute 'shade', `blender/export.py` writes them as the
  part's `nor`, and the game shades the panel's faces with them, dented or not (`src/render/models/model.ts`).
  The 5 cm is about what lies between a panel's points: between two points the game turns the normal evenly, so
  normals that follow a fold more closely than the points do (2.5 cm was tried) put the tones' edge where the
  triangles happen to lie, a scalloped line along every shoulder. Nothing to do in a recipe, unless a panel's
  shapes run askew in its view (a pillar slanting across a roof seen from above is evened out across its width):
  give that panel a shorter long length, `calm=(0.05, 0.05)`. A part put together by hand (`built()` without
  `shade`, a skinned mirror, a wheel) is shaded from its triangles as before.
- **The source's own lumps.** An AI source's bumper wanders by a millimetre or two over 5 to 20 cm. The normals'
  evening takes that out of the shading, and the points stay on the source. Evening the surface itself out as
  well (over 4 to 16 cm along a bumper) was tried and thrown away: the pictures were the same, and the bumper,
  which bows along its length, stood 2 to 10 mm (rms) off the source for it. A part that is one section all
  along is `swept`, and a flat or evenly domed one `order`.
- **The mirrored treeline itself.** What the paint mirrors is the sky over a ragged line of trees
  (`GlazedMaterial` in `src/render/carMesh.ts`): on an upright face that line is drawn across the panel as
  jagged as it is, and on a corner that bows two ways it is squeezed into patches. No panel is to blame for
  those, and no option takes them away. To tell them from the two above, set the noise in `height` there to
  nothing for one picture: what is still uneven without it is the panel's.

Judge matched WebGPU views as described in AGENTS.md. For a quick geometry debug capture
with headless Chrome, set `CHROME` to its executable and substitute your dev server port below.

```bash
"$CHROME" --headless=new --window-size=1600,900 \
  --virtual-time-budget=15000 --screenshot=front.png "http://localhost:5173/crash.html?webgl&car=Sora&cam=1.6,0.8,5.6,24"
```

`cam` is the camera's place in car coordinates (x left, y up, z forward) and its angle of view; it looks at the
car's middle. A set that has served: `3.2,1.5,5.2,28`, `3.2,1.5,-5.6,28`, `6.8,1.1,-0.2,28`, `1.6,0.8,5.6,24`,
`-1.6,0.9,-6.0,24`, `2.2,5.0,2.6,30`.

## A lighter car

A third of a cast car's triangles are rolled edges, two for every point of every seam on either side of it. On
the Sora these took 14 % off (24,108 to 20,776) with no difference to be seen in pictures before and after, and
no panel further from the source:

- `seam(..., tolerance=0.001)` for every seam in the recipe: at the default half millimetre a third more points
  are kept, for the source's own ripples. A seam that lies on a brink (an intake's or a grille's outline) has
  only noise for a height: 3 mm there.
- `rolled=False` on a flat black panel behind an opening (an intake's or a grille's mesh): its rolled edge is
  behind the opening's own.
- `laid(..., follow=0.002, sink=0.003)` for a long moulding: at the default it has a place at every edge of the
  triangles under it.
- A loose part that does not dent (a wing) has its faces within a degree of flat made one, in the recipe after
  the parts are built, a half at a time so the halves stay mirror images.

Leave the panels' own surfaces: the game dents a panel by moving its points, and a door with fewer of them dents
coarser. Leave what is round because it should be (a wheel, a mirror). After the change, a corner closed with
`met()` may find fewer panels within its reach: read the build's lines for it again. Compare with pictures from
the same cameras before and after, and with the check's `fit` lines.

## Mistakes that cost time

- **Blotchy paint taken for a lumpy panel.** With gloss on the paint every cast car looked crumpled, and most of
  it was not the surface: the game computed each point's normal from the few triangles round it. Panels now
  carry their surface's normals, evened out ("Gloss"); what is still ragged after that is the treeline the paint
  mirrors, which is drawn so.

- **A placed edge taken further than the part goes.** The Corbeau's flares had no groove, so their edges were
  placed round the whole arch and the bumpers were ended along them. Every check passed (the panels lay on the
  source's surface; it was only the wrong part's) and the seams were compared with the source where it had lines;
  the user saw it on a photograph. Hold every placed edge against the photographs to its ends
  (references/measuring.md, "Edges that are not grooves").
- **Filtering the check and calling it a pass.** I once reported the glass as passing after leaving the right
  side's lines out. Report the lines as printed.
- **A swept section where the shape changes.** The panel under the tailgate came out dead smooth and lost its
  rounded shoulder; then dead straight and lost its curvature. `swept='curved'` kept both.
- **A recess bridged as a detail.** The tailgate went lumpy when the plate's recess was named in `without`. A
  recess is a brink edge `(name, inset, depth)` round a flat floor (`order=1, lowest=True, rolled=False`).
- **A recess whose brinks do not reach its floor.** The Arashi's plate recess lies 3 to 12 cm in; its brinks were
  5 and 4 cm deep (4 mm at an end beside a seam against a neighbour), and its sides were lamps cast with
  `rolled=False`, with no edge at all: in the game one saw into the car beside the plate. Measure the floor's depth
  under each brink, and where the brinks fall short run walls from the floor's rim to the rims over it
  (`recess_walls()` in the Arashi's recipe). Take the `holes` picture from the side, from above and from below.
- **A panel ending where it does not.** The quarter panel was first ended on the flank; on the car it wraps round
  the corner and ends on the rear face under the tail lamp. Ask, or look at a photo, before closing a panel at the
  first convenient line.
- **One-sided details.** A rod along one C-pillar, wipers that lie differently on the two sides: the mean of the
  sides would put half of each on both. The surface takes the lower side where they differ by over 3 mm; name the
  detail in `WITHOUT` anyway so the check counts it as one.
- **Two seams measured apart that should be one line.** A gutter measured as two seams ended 1 cm apart in height.
  Measure a line once and cut it after it is lifted (the Ljung's `gutter` becomes `pillar_edge` and `roof_gutter`).
- **A lamp buried in the panel behind it.** A grille fitted with the lamps inside it runs through the lamps. Cut
  an opening for every lamp and cast the lens in it.
- **A part laid on a swept surface.** An indicator standing 7 mm proud of the source's bumper was half under the
  swept bumper, which is up to 15 mm off the source. It needed its own opening in the bumper.
- **A detail on a panel's edge named in `without`.** The Kvarn's boot lid has a block in its lip. Named in
  `without` it gave a V-shaped crease; with only the wing's foot named, a crumpled boss; swept, ends a
  centimetre off. Measuring beside the block was the answer ("Surface options").
- **Two panels where the car has one part.** The same lid was first cast as a lid and a panel under it, along
  a line the source shows. They never closed, and the user said they are one part. Check photos and sections before splitting it.
- **A swept bumper that stays lumpy.** More triangles did nothing. The two causes were the path following
  the source's bumps (`even=0.06`) and the top lying edge-on in the view (references/parts.md, "Bumpers").
- **Holes nobody looked for.** The floor lay between the wheel houses only, and one saw through the car
  behind each wheel. It passed the check and every picture taken from eye height. Take the `holes` picture.
- **A hole with nothing behind it.** The Sora's brake ducts were cut as openings with black sides 4 cm deep, and
  one saw the tyre through them. A floor cast at the source's depth (`lowest=True`) lay 6 to 15 cm in, far
  behind those sides, and from the side one still saw past it; so did the intake's mesh, 17 cm in. An opening
  whose back lies deeper than its panel's `sunk` gets walls: `well()` in the Sora's recipe runs black walls from
  just under the rim straight in, to a flat back or to behind the mesh. Only the `holes` picture showed it: in
  an ordinary one the inside of the car is as dark as the walls.
- **A shelf laid over a gap.** The Sora's bumpers were first cast as faces, and the gap above each closed with a
  laid shelf. The user called them patches. The top is a surface on the car: cast it (references/parts.md,
  "Bumpers").
- **One view for a part that turns under itself.** Seen from 45 degrees above, a bumper's brake duct lay behind
  the indicator over it and the nose's bars shadowed the top face: rays meet whatever is in front. Cast each
  face in the view that sees it, as pieces of one part.
- **Rebasing over a change to the shared tools.** Another car's branch had changed `blender/cast.py` three times
  in a day. After each rebase, build again and compare the exported model's checksum with the committed one's
  (the .blend itself is not the same byte for byte from one build to the next, the export is).
- **A fold nobody was given.** The Sora's bonnet folds 1 to 2 cm down its front, to the grille's frame and the
  lenses. The top was cast from above and ended 5 mm behind the brink; the frame was cast from the front and
  ended under it; the lenses ended on their own groove. The fold between them was a slit along the whole
  front, dark in every picture and sky in the `holes` one. A seam measured on a brink ends one view's panel,
  not the part: cast the fold in the view that sees it, as a piece of the same part, from the brink's seam
  (ended on it with `(name, 0.0, 0.0)`, so the other piece's rolled edge closes under it) down to the next
  real seam. Project the brink's seam into that view to see how far apart the two lie.
- **A fit failure put down to the wrong cause.** The Volpe's wings failed "fit" with 95 % within 8 mm, and it was
  taken for the flares, which the source rounds away. Half of it was the wing's top, smoothed at 2 cm into a
  bevel ("Surface options"). Cut sections before calling a failure by design.
- **An edge measured in a view that sees it edge-on.** The bonnet's front edge from above and the wings' front
  ends from the side drooped onto the lamps and lost the corner between them (references/measuring.md, "Edges
  that are not grooves").
- **Calling the source uneven.** The rally Sora's bonnet edge came out wavy and I told the user the source's edge
  was; it was my seam (references/measuring.md, "Edges that are not grooves"). Draw the source alone, from the
  camera the user looks from, before saying what it has.
- **A build that failed without saying so.** Blender exits 0 on a Python error in the recipe, and the old .blend
  stays, so the export and the pictures show the round before. Look for `Traceback` in the build's log every time.
- **Guessing why the check fails.** When a part came out with a wall on its middle line, the cause was in the
  shared code (edge kinds shifting when an outline's first point was thinned away). "Edges with three faces" on a
  mirrored part is that kind of fault: list the points on x = 0 before changing the recipe.
