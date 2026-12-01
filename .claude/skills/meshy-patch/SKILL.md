---
name: meshy-patch
description: Rebuild panels of a car converted from an AI-generated (Meshy) mesh as patches of few polygons bent to fit the car's smoothed high-resolution source - glass, roof, bonnet and sunk details such as an air vent - to get rid of lumps and cut the triangle count for the browser. Use whenever the user wants a converted car's model lighter or cleaner panel by panel ("färre polygoner", "lågpoly", "byt ut rutorna/taket/huven", "passa in lappar", "gör som på Hoshi"), hands over a car's high-resolution Meshy .blend for this, or asks for another car to get the treatment the Hoshi 2.0 4WD got. One agent per car; several can run side by side.
---

# Rebuild a converted car's panels as fitted patches

Arguments: the car (body id, e.g. `soraTurbo`) and the path to its high-resolution source: the Meshy .blend with one
dense mesh (hundreds of thousands of vertices) of the same generation the game model was converted from. Ask for
whichever is missing. Without that source there is nothing to fit to; say so and stop.

Why this exists: the converted models are lumpy and heavy (the Hoshi was ~49k triangles), and the game loads in a
browser. Smoothing the decimated mesh in place (the meshy-smooth skill) fights its uneven triangles and trades away
detail. Here each panel is instead replaced by a simple grid that starts as two triangles and is refined only until
it lies within tolerance of the smoothed source. The aim is a shape that resembles the car with as few polygons as
possible, not a copy of the source's every wobble. Details in a panel are made the same way, from the source, never
kept from the old mesh.

The worked example is the Sora 2.0 Turbo (blender/soraTurbo/: the whole game model rebuilt from its source, then
the glass). Read its scripts and blender/patch.py's docstring before starting; write the new car's scripts after
them. The Hoshi 2.0 4WD was rebuilt the same way (blender/hoshi4wd/), but its scripts call a module of their own,
blender/hoshi4wd/hoshi_patch.py, whose arguments differ: read them for what was done, not for how to call fit().

Blender: /Applications/Blender.app/Contents/MacOS/Blender, run with `-b --disable-autoexec`. Coordinates are the
car's (x left, y up, z forward); Blender X = x, Y = -z, Z = y.

## What is proven, and what is not

Glass works on every car tried: windscreen, rear screen, door and quarter windows (no `detail`; `seal=True` where
the old glass was coloured wider than the new).

A door's skin works too (the Sora's, blender/soraTurbo/panels.py): from the sill to 15 mm under the belt, between
the door's seams, with the handle as a recess. Stop under the belt: the ledge the glass stands on must stay, or a
slit opens between skin and glass.

A painted panel works only when the source gives it an edge to end on. On the Hoshi the roof has seams along its
sides and the bonnet has shut lines all round, and both came out well (`detail=0.015`; the bonnet as a part of its
own with `whole=True`; its air vent with `recesses`). On a first source tried for the Sora neither held: the roof
rounded straight down into frameless glass and the bonnet ran into the wings without a line. Draw the seam map
(step 2) before promising a panel. Without a seam on the source, stop and report; do not draw the outline
somewhere convenient.

A bonnet with what the car is known by on it works (the Sora's, blender/soraTurbo/panels.py). Its front edge is
no seam but a drop to the grille and the lamps: end the patch 12 mm behind the drop (find it per x on the source;
at the drop itself the hole takes the lip's wall with it and the lamp's black shows). The details then come in
three forms, in rising cost, all with their outlines measured on the source and given to fit(), because a point
to search from finds nothing in louvres or in a shape that fades into the panel:

- an outline as one polygon in `recesses`: a tray, or for what stands up, a lid lying on the source;
- four sides and a limit of triangles in `recesses`: a patch of its own grown on the source as it is, for a scoop
  with its mouth (the Sora's, 280 triangles); colour its mouth afterwards, from the lines you measured;
- `vents`: a tray with slats, for a louvred vent. The source's louvres are ripples of a few millimetres, so only
  their number comes from it; the slats get the palette's 'dark' against the tray's 'black', or nothing shows.

Ask the user which details are the car's marks before spending triangles on them; the Sora's vents and scoop got
36 and 280 triangles on request, after 12 and 60 looked too plain.

A bumper works as one patch unrolled round the car's end, corners and returns to the wheel arches included (the
Sora's; view `('round', half, length, radius, end)`, see frame() in blender/patch.py). The 2D is the distance along
a guide line seen from above and y, so in the straight middle the first coordinate is the car's x:

- Put the guide 5-12 cm inside the bumper all the way round, with a corner radius near the bumper's own. Read the
  bumper's outline from above off a probe or a top map first.
- Draw the bumper unrolled with `seam_map.py -- round:<half>:<length>:<radius>:<end> ...` and measure every
  outline there: the band from the lip to the beam, the intake, the lamps.
- End the band 3 cm ahead of the wheel arch's lip, and above the exhaust pipes' cut-outs at the rear.
- A lamp in the bumper belongs to the patch: do not cut it out as a unit in convert.py. The Sora's corner pocket
  is two trays drawn along the pocket's own curves (its upper edge, the shelf across it, the edge sweeping under
  it), a strip of the bumper's surface left between them for the shelf, with the lamps as the trays' amber floors
  (`('amber', 'paint')`). Draw such curves with ten points or so and cut their corners once before passing them.
  A patch of its own grown on the source was tried there first and came out crumpled, at eight times the
  triangles: the source is lumpy where a lamp sits. Ask the user to mark the curves they mean on a render.
- Give the front 1,400 triangles and the rear 700. The round covers beside the intake fade below that.

The patch has no seam to end on, and its edge shows as a line in a close render; in the game it reads as a shut
line. The plainer views 'front' and 'rear' (car (x, y)) take only the face, out to where the bumper turns.

A front wing and a rear quarter work seen from the side, though a wheel arch cuts into them (the Sora's): the
lower edge is one side that runs along the sill, over the arch and on above the bumper (over_arch() in
blender/soraTurbo/panels.py). Put the arch 2-4 cm outside the lip, which stays the old mesh. Upwards a wing has no
seam: end it 4 cm under the crest where the side rolls over to the bonnet (find the crest per z on the source; the
side leans 50-55 degrees just under it, about what the view takes), and a rear quarter at the doors' upper edge.
Let an edge with no seam follow something that is there (the belt line, a recess's end) rather than cross the
flank. Give them 700-800 triangles for round arches: that is more than the thinned old mesh had, so the car's
total goes up a little; they are there for the even flanks.

The nose between the bonnet's lip and the bumper works as a patch unrolled round the corners too (the Sora's).
The headlamps are part of its surface, not details: fitted with the rest, then cut out as `fields` in the lamp's
colour, with no step, so the patch has a surface to be fitted to (what is left between a grille and two lamps is
too little). The grille is a black tray; ask whether it needs a mesh or a badge (the Sora's has neither). Do not
cut the headlamps out as units in convert.py. Put the patch's lower edge on the bumper's upper seam exactly: an
8 mm strip of the old lamp left under it cost the Sora 700 triangles.

The tail between the rear bumper and the boot lid works the same way (the Sora's): the tail lamps are fields, red
above, amber below with a clear reversing lamp at the inner end. A lamp's outline is the source's, but its
division and colours are not in an untextured source: take them from a photo the user calls original, and draw
the proposal on the unrolled map before building it. Only what should glow gets a glowing colour: 'tail' glows
red, 'lamp' glows with the headlamps, so a clear lens that is not a headlamp is 'white' or 'reverse'. With the lamps all laid in by patches, convert.py
colours no lamp and cuts out no lamp unit: what it coloured outside a patch stayed as a strip of the old mesh.

What nobody sees comes before more patches, when triangles are the aim. On the Sora the paint under the car and
inside the wheel houses was thinned as carefully as the paint that shows; made black in convert.py and with the
wheel houses rebuilt it took the car from 50,300 to 44,300 triangles:

- In convert.py, make black what faces down under the car and what lies inside the body near a wheel.
- The source's wheel houses are lumpy bowls that will not thin: blender/soraTurbo/underbody.py takes their faces
  out and puts half a barrel over each wheel, with a wall behind it and a rim out to the arch's lip (17,000
  triangles before thinning became 240). Take out only what lies outside the wall, or the floor between the
  wheels goes with it, and render from below without the ground to see holes.
- The same script hangs the car's works under the floor as boxes and rods (engine, gearbox, shafts, differential,
  tank, exhaust; 530 triangles), in 'dark' and 'chrome' against the black floor: the user wants a car on its roof to
  show an underside, not a black plate. Keep it above the sills' lower edge.
- The game builds an underside of its own in code for every car (buildUnderbody in src/render/carMesh.ts). A car
  with one in its model must set `modelUnderbody: true` in src/render/bodies/<car>.ts, or it gets both, one inside
  the other. The user means every car to get an underbody of its own in time, after the Sora's.
- The tail pipes are part of it: clean tubes with a black plug for the bore, in cut-outs that the bumper's patch
  made as black trays. All of a car's tail pipes are the loose part 'exhaust' (the user's rule), with its origin
  between them: the game lets that part fall off, and takes the exhaust's outlet from its rearmost points, at
  one pipe when there are two.

The rim is rebuilt too (blender/soraTurbo/rim.py, after the car's tyre.py): the wheel is drawn four times, so
its triangles count four times. A source's rim has every spoke of its own lumpy shape and torn pieces behind them.
Measure it from outside along the axle, on circles round it: the face's distance out at each radius, how much of
each circle is spoke, the windows' depth. Build one spoke from that and repeat it; add the hub, a lip that reaches
a little out over the tyre's bead (a ring of few sides inside the bead leaves gaps), the barrel and a plate that
closes the wheel's back. The Sora's went from 1,610 triangles to 358.

- Let a spoke's straight end reach the lip's ring at its middle, with its corners under the ring, and start the
  ring where the windows begin to close, or crescents open between the spokes and the lip.
- The brake behind the spokes is the source's too: a steel disc ('chrome') only as large as the windows show it,
  found going outwards from the hub (further out the source shows the barrel again), and a caliper ('dark') where
  the source has a lump in a window. The user wants a gap between the disc and the barrel, and the caliper.
- The game turns the whole wheel, so the caliper goes round with it. Say so.

The arches' lips are rebuilt as bands swept round each arch (blender/soraTurbo/arches.py, after the panels and
the wheel houses): the wings' patches stop outside the lip, and the ring left between them and the opening was a
tenth of the Sora's triangles. The old mesh is cut along a circle round the wheel's middle (outline.py's cut())
and taken out, and a band goes from 2 mm under the surface outside the circle in to the opening's edge, with a wall
from there in to the wheel house's rim; 92 triangles an arch.

- Measure the opening on the source along lines out from the wheel's middle: it is not a circle (the Sora's is 34 cm
  from the middle at the top, 39 at its lower ends).
- Take the surface the band starts under from the model, not the source, so it lies under a patch's edge; but
  where the model has a hole there (a gap between old strips), take the source's, or the band dives into the car.
- Take out the old lip's inner wall too, which lies hidden behind the new one.

Where two patches' edges run side by side within 3 cm, blender/weld.py closes the strip between them (run it
after the last patch and before the thinning): a new surface is laid straight from one edge to the other with the
patches' own points, closed like a zip, and the old triangles under it are taken away. On the Sora that removed
the line between the quarter's patch and the tail's. It lays a triangle only where the old mesh lies within 8 mm
of it, so it does not close a vent or cut a corner. Two things were tried first and do not work:

- Joining the old strip's points to the patches' (so the two share points and shade as one): the strip's lumps
  then spread into the patches' edges, and the long triangles it makes stop reduce.py from thinning the part at
  all, since no ratio keeps within 1 mm.
- Closing wider strips the same way (the 7 cm between the Sora's bonnet and its wings): most of such a strip is
  the panel's own surface, not a gap, and the flat band cuts under it and leaves holes and flaps.

So a wide strip gets a patch of its own, in the view it faces. The Sora's front wings are seen from the side and
end 4 cm under their crest; the crest, 7 cm wide and nearly flat from above, is a patch seen from above between
the bonnet's shut line (the bonnet's own drawn side) and the wing patch's upper edge, read off the model once the
wing is laid (panels.py's upper_edge()): 54 triangles for 350 a side. Two patches drawn to the same line each
take their own points and height along it. Seen from the view they share that is a hairline, which is right for
a shut line; where the views differ (crest against wing) slivers of old mesh are left between the edges, and
weld.py closes them. Do not join patches that merely touch: a detail's patch (the bonnet's scoop) then shares
its points with the panel round it and loses its sharp edges.

A shoulder that turns a quarter turn (the Sora's rear deck's side, from the deck down to the quarter's patch) is
seen neither from above nor from the side. Draw it in the view `('tilt', 45)`, the side view tipped up 45
degrees: 2D (z, (y - x) / sqrt 2), which sees the whole turn within 25 degrees. Map the source in that view first
(rays along the view on a 3 cm grid, heights printed as a table); it shows at once what the next three points
are about.

- A moulding the source has and the car should not (Meshy gave the Sora a recess there) goes in `without`, as an
  outline in the same view: the surface is fitted without it and carried on across it. Draw the outline 2 cm
  inside the moulding's walls, since fit() leaves that much out round it, and no further: across what is left
  out the surface is a guess, and beside a neighbouring patch a guess stands a centimetre proud of its edge.
- The source has the wing on it. A ray that lands on an end plate's foot is centimetres off the shoulder, and
  fit() reports it as a few per cent that stand off. Keep the patch's edge 2 cm clear of the foot.
- The grid is four sides. Give none of them a corner that turns inwards (the grid does not reach into it, and
  columns pile up there without the distance shrinking), and make no side much shorter than the one opposite:
  rows are not divided under 2 cm measured on the second side, so a patch 9 cm high at one end and 30 cm at
  the other gets four rows and stripes. If a patch ends at its `limit` far outside its tolerance, with many
  columns and few rows, it is one of these two.

A C-pillar is a patch in the same tipped view, between two windows' edges. Read those off the model: the glass
patches' edge points that lie beside the lines the glass was drawn along (panels.py's laid() and beside(), with
12 mm of reach, since fit() rounds the corners of what is drawn). Its foot ends on the line the shoulder's patch
ends at, so the two share that line in the view they share.

A corner that turns three ways (the Sora's rear corners above the tail lamps: from the flank to the rear face
and up to the deck) is drawn in `('tilt', 40, 45)`, the tipped view turned 45 degrees towards the rear as well
(a negative turn for a front corner). Find the view as the middle of the ways the corner's ends face, map the
source in it, and take the patch's sides from what is there already: the neighbouring patches' edges read off
the model and put into the view with panels.py's seen(), and lines drawn in the view where there is no patch.

- Where the corner ends on another body part that is not a patch (the boot lid), draw the side 4 mm outside
  that part's edge. A patch cuts its hole in every body part, and its straight pieces along a curved edge nick
  the neighbour, whose edge then crumples.
- A small corner needs few triangles. With `limit=200` the Sora's took 196 each to come within 2.4 mm, more
  than the thinned old mesh had; with `limit=100` it lies within 4 mm and looks the same.

The panel between the rear screen and the boot lid is plain from above: one patch across the car, between the
screen's lower edge and the shoulders' upper edges read off the model, and a line 4 mm ahead of the lid's front
edge. Two things it showed:

- A patch may run a little way under a part that hides it (its ends lie under the front corners of the wing's
  end plates), which spares the outline a corner that turns inwards. What the rays hit there is a small piece
  that stands off and is left out; fit() reports it (the Sora's deck: 20 % standing off by up to 52 mm, the
  plates and the groove along the screen's foot). Print where the stand-offs are before believing that.
- A side that follows a curved edge of another patch needs columns enough to stay on it: with `limit=120` the
  patch's straight pieces lay 4.7 mm off the screen's edge. What is left between is old mesh, so raise the
  limit until the outline's distance, which fit() prints apart from the surface's, is small enough.

**A part in the way: take it off, fit under it, put it back.** A wing on a boot lid, a pod or a scoop on a
bonnet, a mirror on a door: the rays that measure the panel land on the part, and the old panel carries the
part's stumps. Do not draw the patch round the part and do not keep the old mesh under it. Three moves, as for
the Sora's boot lid and what its wing's end plates stand on (blender/soraTurbo/panels.py):

1. **Take the part off the source, for this fit only.** fit() takes the source as (points, triangles): pass it
   the points with only the triangles that are not the part's, picked by the rule convert.py takes the part off
   the body with (panels.py's on_wing). Nothing is saved, and the next panel gets the whole source again. What
   is left of the part under the cut (the stumps of its feet) is small, stands off the surface and is left out;
   fit() reports it.
2. **Fit the panel as if the part were not there.** The patch runs on under where the part stood. The Sora's
   lid turns a quarter turn from its top to its rear face and is one patch in `('tilt', 45, 90)`, the tipped
   view turned all the way to the rear: 2D (x, (y + z) / sqrt 2), with `mirror=True`. Its front and lower sides
   are the neighbouring patches' edges read off the model, the other two the lid's side edges: 286 triangles
   with the block below, for 1,083, within 2.2 mm.
3. **Put the part back by carrying it down to the new surface.** The patch has taken the stumps away, so the
   loose part would hang in the air. Move the points of its open edge (where convert.py cut it off) straight
   down to one height under everything the part stands on. That adds no triangle, and the part leaves a clean
   panel when it falls off in the game. Render the car with the part hidden as well (set its `hide_render` in a
   one-line script run before blender/render.py): that is what the player sees then.

What the three moves showed on the Sora:

- Measure the surface straight under each point of the part's edge before choosing the height. The Sora's
  lowest lies 20 cm under the cut, at an end plate's rear outer corner, which overhangs the body's corner; a
  wall that stops short hangs in the air there.
- Before moving the edge, join the part's points within 3 mm of each other at the cut: one left a millimetre
  above it stays up there with a sliver's normal, and the wall shades as if a pin stood by it.
- Where a foot covers old mesh altogether (under the Sora's end plates all of it is the plates' own stumps,
  between four patches), the source has no surface to fit at all. Delete the old faces there and close the hole
  with one face on the points of the patches' edges round it, put in order by their angle round the hole's
  middle and triangulated; laid() reads another part's edge too (the lid's).
- A raised detail between the feet (the Sora has a block there) is left out of the fit with `without` and built
  by hand from points measured on the source: a wedge of six triangles, sunk into the patch at its front and
  under its rear wall, so it rises out of the surface with no seam to close. A recess with a lid does not work
  in a tipped view: it tells the lid's edge by height, and there the panel's own slope is height.
- A part that is all patch keeps slivers of its old mesh along the patch's edges, and the tops of stumps more
  than 6 cm high. Delete what is not a patch in it afterwards (the Sora's lid had 236 such triangles left).

An A-pillar and the roof's edge behind it are one long patch a side in the tipped view, between the glass on
either hand: the windscreen's side and the roof panel's seam, and the side windows' edge, read off the model
(panels.py's begun() starts both lines at the same place and drops the doubled points where two patches' corners
meet). On a car whose doors have no frames the patch takes the band convert.py gave the door round its glass as
well. Begin it where both edges exist, a third of the way up the pillar: the foot, with the mirror's sail, is
the door's. 150 triangles for 940 a side. The post between two side windows is a black patch of 4 to 12.

- Seal the paint to the glass afterwards (panels.py's sealed()). A pillar stands some millimetres proud of the
  glass beside it; a patch that ends at its own height leaves a slit under its edge, which shows from across
  the car and not from its own side, so look at each pillar over the roof. The patch's edge points within reach
  of a glass's edge are moved onto it, and the paint's edge gets a point at each corner of the glass's, or
  dashes of the slit are left at the bends. A centimetre's reach does for the screens; the door glass may lie
  2 cm inside the pillar. With 2 cm to the screens too, the three patches at a screen's corner were drawn into
  each other.
- blender/weld.py leaves windows out: a triangle laid on a window's edge points shares them, and the window, a
  few large smooth triangles, shades as if dented beside it (the Sora's windscreen got a pale smear over its
  base). The ledge a side window stands on is therefore not welded either.
- The cowl was tried as a patch between the bonnet's rear edge and the windscreen's base and taken out again:
  40 % of it stood off the fitted surface (the wipers and their trough), and its ends, which are on no seam,
  stood as flaps beside the pillars' feet.

A narrow strip between two edges that are there already is not fitted to the source at all: it is laid as a
bead on the neighbours' own edge points (panels.py's beaded()). The moulding along a side window's foot, where
the skin stops 15 mm under the glass, is such a strip: a point for every point of either edge, so it meets both
exactly, and one row between that stands 4 mm out of the straight line across, which makes it an arc. 60 to 80
triangles a window for 130 to 190 old ones, and it reads as the moulding a car has there, where a fitted patch
of that width would chase the source's lumps. A whole tube would spend half its triangles where nobody looks.

- Make the bead as long as the shorter edge (the glass's) and let the other run on past it, or it stops at the
  longer edge's last point and leaves the old mesh beside a gap.
- Where two beads meet under a post, run one on under the post's foot: the old mesh left between two ends is
  an island the weld and the thinning take apart.
- A bead follows its edges, dents and all. The Sora's door skin dipped 13 mm in at its upper rear corner, which
  the old ledge had hidden and the bead showed as a notch at the shut line; the corner was put level with the
  quarter's across the line first.
- In Blender a smooth patch shades as if dented where a neighbour's triangles share its edge points (a black
  post goes grey towards its foot). The game splits points by colour and does not show it; look there before
  chasing it.

Where the source has no shape worth following, make one. A mirror grows out of a lump in the corner between the
door's glass, the A-pillar's foot and the belt, and taking the mirror off the source leaves a crater. The Sora's
mount is a new shape instead (panels.py's mounted()): a rounded pyramid whose foot is the points of the edges
round it (the glass's front edge, the pillar patch's front end, the windscreen's side, the wing's corner, the
door skin's upper edge, the moulding's end), with its tip under the mirror's stalk, 2 cm out of the door, and
one ring between that stands 8 mm out of the straight lines to the tip. 63 triangles for 460 old ones a side.

- Read the foot's points off one side only. A test like `abs(z - 0.30) < 0.002` takes the other side's points
  too; the outline then folds back on itself, the old mesh in the fold is not taken out and stands as saw teeth.
- Where the foot's outline crosses old mesh that stays (here from the windscreen's corner to the wing's), cut the
  old mesh along it before taking out what lies inside. Picked by their middles, whole triangles leave teeth.
- The mirror's cut edge is the ragged outline of where it was grown to the door, 25 cm long. Carried straight in
  it stands as fins. Put each of its points onto a small oval round the mount's tip, the way it lies from the
  edge's middle, and inside the mount: the mirror then ends in a stalk.
- Build it after the seal to the glass, which moves the pillar patch's front end.

**Look behind the patches.** A part cut out of the shell by planes (a bumper: all that lies beyond one line and
under another) takes the car's inside along, and a patch replaces only its face. The Sora's rear bumper kept a
top the body stands on, a front wall, the source's tunnels round the exhaust pipes and a ragged valance: 5,439 of
its 6,458 triangles, none of them its shape. Render the part alone with its patch faces deleted, and print a
section (the faces a ray meets on its way through the part, patch or old), to see such a box.

- Close it underneath with one flat black face on the points of the patch's lower edge (panels.py's floored()),
  run a few centimetres in under the body's floor, whose edge is ragged, and kept clear of the wheel houses.
  Then take out the old faces over the floor, and the old black under the bumper's top. Floors of 57 and 45
  triangles replaced 8,448 and 3,661 old ones (before thinning), and the car went from 33,106 to 27,208.
- Keep the part's top, though most of it lies under the body: a line of sight in between the bumper's upper edge
  and the body's lower one lands on it, and without it that slit is dark. Keep the strip of the bumper's face
  beside the wheel arch too, where the patch stops short.
- A test of what can be seen from outside (lines from every old face, all round, against the shell) was tried
  and found little: a car is open underneath, so all that lies over the opening can be seen from below until
  the floor is there, and after that there is nothing left for the test to find.

Where a zone's triangles go down and the part's total does not, that is reduce.py: it finds one ratio for the
whole part, and with less old mesh left it thins the rest a little less. One place can stop a whole part: a
triangle without width left between two patches collapses first, whatever is locked, and moves a point by more
than the tolerance at any ratio. reduce.py then prints how many points give way at the lightest thinning, leaves
those places out of its measure and thins the rest; fit() takes out the triangles its own cut leaves without
area. If a part still prints `ratio 1.00, all within 0.0 mm`, thin it by 1 % the way reduce.py does and list the
points furthest from the other surface. The same build can give two totals a thousand triangles apart while
this happens (the weld and the seal walk sets, whose order changes), so run the chain twice before believing a
number.

When a flap stands across a patch in the finished model, find the step that made it before changing the patch:
render the model after each step of the chain (keep a copy of the .blend after each). The Sora's C-pillar got
one from blender/slivers.py, which turned diagonals over inside patches; it leaves patches alone now. Two
things that looked guilty and were not: the weld, and the thinning, which moves no point of a patch (count the
patch points that changed place between two stages to prove it).

A sill is such a strip too, seen from the side: from the doors' lower edge down to where it turns in under the
car, between the wings' lower edges' ends. Measure that lower line on the source, not on the game model, and
stay 5 mm above it: a ray that passes under the sill hits the car's far side, and fit() then reports a patch
tens of centimetres off. Give it upright ends: below the axle an arch's opening does not follow its circle, and
a patch drawn along the circle ends in the opening. What paint is left under the line is made black.

Not built yet. Do not improvise these in the middle of a car; report them as the next step instead:

- A panel with no seam to end on (above), and a panel that turns more than ~45 degrees away from its view before it
  ends. A patch is a height field seen from 'top' or 'side'. (A shoulder that rolls in at a panel's edge is kept
  now: a large piece that stands off the fitted surface counts as the panel's own shape. Check the rim from a low
  angle all the same; fit() measures against the fitted surface, not the source.)
- The other wide strips the patches leave between them (the cowl with its ends beside the mirrors' mounts,
  the corners where three patches meet): thinning crumples a narrow strip, and it shows in a close render.
- Wipers that lie inside the windscreen's outline go with the old glass; tell the user.

## When the source is another generation than the game model

Then nothing can be patched onto the old game model, however good the source: a patch would lie centimetres from
its neighbours. If the user wants that source anyway, the whole game model is rebuilt from it, as the Sora's was.
It replaces the car's look and measurements, so it is the user's decision, never a way round a failed alignment.

- blender/soraTurbo/base.py: the smoothed source at real size in the game's frame, the wheels cut loose (Meshy's
  dense meshes have them grown into the body), the arches closed, the body thinned to about 90,000 triangles.
  Read the wheel centres off a side seam map first and refine them on the tread's lower arc; a blind circle fit
  catches the arch.
- convert.py after the Sora's: the colour fields bounded by planes measured on seam maps from four sides ('front'
  and 'rear' too). On a dense mesh cut only the faces that lie on a colour or part edge, or every plane splits
  thousands of faces. Leave the cabin as paint; glass.py lays the glass in, and a face-by-face glass colour only
  leaves a ragged fringe round the patches.
- tyre.py (blender/tyre.py) for a clean tyre, then glass.py. align_source.py still places the source for the
  patches: it finds base.py's scale and shift again, to a tenth of a millimetre.
- The physics and src/render/bodies/<carId>.ts follow the new model, as step 5 of the meshy-convert skill says,
  and the old model's one-off scripts in blender/<carId>/ are deleted.
- The Sora came out at about 113,000 triangles and a 1.6 MB model file, three times the older cars. Say so.

## Working side by side with other agents

Each car is independent, which is what makes this parallel: touch only `blender/<carId>/` and
`src/render/models/<carId>.ts`. blender/patch.py, smooth_panels.py, align_source.py, seams.py and seam_map.py are
shared by every car. If one of them needs a change, keep it additive (a new keyword with a default that leaves the
other cars' calls as they are), make it its own commit, and say so in the report, so the branches merge. Start
from a freshly fetched main in your own worktree, and give your dev server a port of its own.

## Steps

1. **Prepare the source.** Copy the user's file to a new folder in the scratchpad; never modify it. Smooth it in two
   passes, then move it into the game model's frame:

   ```sh
   blender -b --disable-autoexec <copy.blend> -P blender/smooth_panels.py -- <fine.blend> 0.015 16 950
   blender -b --disable-autoexec <fine.blend> -P blender/smooth_panels.py -- <smooth.blend>
   blender -b --disable-autoexec <smooth.blend> -P blender/align_source.py -- blender/<carId>/<carId>.blend <source.blend>
   ```

   align_source.py prints how far the game model lies from the source (median, and the distance 90 % are within).
   It stops above 5 mm: then the game model is another generation; tell the user rather than loosening the check.
   The Hoshi gave 0.7 mm. A few millimetres with a long tail (the Sora: 2.7 mm, 90 % within 14 mm) means later
   scripts reshaped parts of the car, usually the sides, bumpers and tail. That is fine for the panels that still
   lie on the source; fit()'s first line for each panel shows whether they do. align_source.py also assumes the
   source's front points to -X with +Z up.

2. **Look before measuring.** Draw seam maps of the source, from above and from each side:

   ```sh
   blender -b --disable-autoexec <source.blend> -P blender/seam_map.py -- top -0.9 0.9 0.4 2.0 <bonnet.png>
   ```

   A shut line is a thin dark line with coordinates to read off the grid. The maps answer most outline questions
   at once: where the real panels end (often not where the game model's parts were cut), which panels have a seam
   at all, and where to point seams.py. Render the game model too, with blender/render.py (it takes close-ups as
   `name:yaw:pitch:distance:x:y:z`), for the "before".

3. **Draw each panel's outline** as four sides in order round it, each a list of points in the panel's view: 'top'
   as car (x, z), 'side' as car (z, y).
   - Glass: if the car's own scripts drew the glass along outlines in a view (the Hoshi's screens.py and
     side_windows.py), reuse them, split into four sides. An older conversion coloured its glass by planes and
     straight zone lines instead; then draw the opening from the seam map. Either way the outline should lie on
     the source's opening within a centimetre or two.
   - Paint: measure the seams with blender/seams.py (see its docstring), every 5-10 cm. Put an outline on a real
     seam: the patch is not welded to its neighbours, so its rim shows as a crease, which is right on a seam and
     wrong in the middle of a surface.
   - The patches are the same on both sides of the car, so take the mean of the two sides' measurements. On a good
     source they agree within millimetres; where they differ by a centimetre the source is lopsided, and the
     report should say so.
   - Do not take an outline from the old mesh's faces. They are ragged and lopsided (wipers eat into the glass).
   - A panel across the car is given as one half mirrored (copy `mirrored()` from the Hoshi's panels.py). Where the
     two halves' measurements meet in a point in the middle, add a point or two so the edge is round there.
   - Corners go where the outline really turns. A three-sided window gets its fourth corner on the long curve.

4. **Write the car's scripts** after the examples: `blender/<carId>/glass.py` and, if the car has panels to do,
   `panels.py`, each a list of `fit(...)` calls with a docstring saying how to run it and where the outlines come
   from. They take `-- <source.blend> [out.blend]`.

5. **Run on a copy first** (`cp` the car's .blend to the scratchpad and pass an out.blend). Read what fit() prints
   for each panel:
   - "within N mm (rms) of the source": for glass 1-2 mm is normal and wanted, the patch is smoother than the
     source; never give glass `detail` (it turns wavy and takes twice the triangles). A painted panel gets
     `detail=0.015` and should then read well under a millimetre.
   - "without the N % that stands off it": the wipers, a mirror in front of the glass, a vent. A part that
     stands on the panel (a wing, a pod) is not left to this: see "A part in the way" above. On glass, a large
     share (a quarter) means the outline runs outside the opening. On a painted panel, more than a few per cent
     that no detail explains means the surface dropped part of the panel itself: stop, see "not built yet".
   - the triangles and "mm off at most": the tolerance is 2 mm and the limit 300 triangles. A panel that stops at
     the limit short of the tolerance may get a higher limit (the Hoshi's bonnet has 500) if the budget allows.

   Then render before and after with close-ups of every panel and, above all, its rim from a low angle: the
   printed numbers do not show a patch that floats above its neighbours. Look for that, for holes, slits that
   show the background, leftovers of the old panel beside the new one, damage to a patch made earlier, and a
   detail that came out as the wrong shape. Apply only what looks right.

6. **Apply to the real .blend**, export and check:

   ```sh
   blender -b --disable-autoexec blender/<carId>/<carId>.blend -P blender/<carId>/glass.py -- <source.blend>
   blender -b --disable-autoexec blender/<carId>/<carId>.blend -P blender/<carId>/panels.py -- <source.blend>
   blender -b --disable-autoexec blender/<carId>/<carId>.blend -P blender/export.py
   ```

   Each script runs once: a second run cuts the new patches again. To redo, `git checkout` the .blend first (or
   keep a copy of it from before the step). The .blend should come out about the size it was: if it grew by
   megabytes, something of the source was saved into it (its textures carry the real car's badges); do not keep
   that file. Then run the checks in CLAUDE.md and look at the car in the game: `npx vite --port <a free port>
   --strictPort`, open `/?webgl`, and go Karriär -> Bilhandlare, where every car turns on a turntable whether it
   is owned or not (a fresh browser profile first shows two onboarding dialogs, and the button reads
   "Bilhandlare: köp din första bil"). The car is small there, so this catches gross faults only.

7. **Weld and thin**: blender/weld.py first (above), then thin what is not a patch with blender/reduce.py, which leaves the patches alone: the paint to within 1 mm
   (`-- 1`; at 1.5 mm and more the Sora's panels creased again, which is what this work is there to remove), and
   the colours whose shape hardly shows much harder (`-- 15 black` for underbody, arch insides and grille meshes,
   which were 42 % of the Sora's triangles; then the rim's and the lamps' colours at 2-3 mm). What lies right
   under a loose part stays as it is: the black under a lamp, thinned, shows through the lens as specks. Then
   blender/slivers.py, and export. After thinning the paint a patch saves little in triangles (the Sora's bonnet,
   7,000 before thinning, took the total down by only 800); what it gives is the even surface.

8. **Deliver**: a table per panel with triangles before and after and the largest deviation, the car's total before
   and after, before/after renders (stack them with `ffmpeg -i a.png -i b.png -filter_complex vstack out.png` and
   say which is which), what changed besides the surface (wipers gone, an outline that moved to the real shut
   line, a detail simplified), and the panels you stopped at and why. Commit when the user asks, the car's
   scripts, .blend and exported .ts together.

## Pitfalls

- The game model's bonnet part is usually cut by straight planes inside the real shut lines. Follow the source's
  shut lines and pass `whole=True`: what the old part had outside the new one goes back to the shell 'body'.
- The total drops less than the panels' sum, because cutting the old mesh along a patch's rim splits its triangles.
- A recess's outline is found from a point inside it. If fit() prints a recess of four points or a depth near
  zero, the point lies on the surface (a bar across the vent); move it.
- Glass that stops short of its opening leaves paint where glass should be, most visibly along the A-pillar. A
  windscreen's lower corners turn back round the cowl's end to the pillar's foot, and a door glass's front edge
  runs higher than a straight line from belt to roof. These edges are 0-0.2 mm deep on the source, too faint for
  seams.py: read them off a seam map zoomed on the pillar (a narrow range gives a large picture), from above and
  from the side, and look at the pillar in the after-render.
- seams.py prints the deepest dip in its range, whatever it is: pointed at the wrong place it returns the car's
  silhouette or a wiper, tens of millimetres "deep". Take the range from the seam map.
- The source's file name carries the real car's name. Keep it out of the repo, the scripts' comments and the
  captions; the cars are fictional.
- In zsh, pass render.py's views as an array (`V=(a:... b:...)`), or they arrive as one argument.
- Scratch .py files that read the downloaded source run with Blender's own Python; keep them in a folder apart
  from the source.

## Rules

- English in code, comments and commits; chat may be Swedish.
- A script in the repo for every change to the .blend, so it can be reviewed and redone. After it has run, the
  .blend is the source: never rebuild it from the scripts over later hand edits.
- Stop other processes only by PID or port, never by name: other checkouts run the same commands.
