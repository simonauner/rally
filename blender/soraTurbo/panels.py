"""
Replaces the Sora 2.0 Turbo's roof panel, bonnet, nose, tail, bumpers, wings and the doors' skins with patches of few polygons bent to fit the car's
high-resolution source, and saves the file. Run once, after glass.py and before blender/reduce.py; the .blend is
the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/panels.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead. See blender/patch.py for the
method.

The roof panel lies between the screens' top edges (glass.py's) and the seams along its sides, measured on the
source. A door's skin lies between the door's seams as convert.py cut them, from the sill up to 15 mm under the
belt: the ledge the glass stands on stays, or a slit would open between the skin and the glass. The door handle
is found on the source and made as a black tray.

The bonnet lies between its shut lines along the wings, its front edge 12 mm behind the drop to the grille
and the headlamps (the rounded lip stays) and a line ahead of the cowl, which has no seam to end on. Its two vents
and its scoop are what the car is known by. The vents are black trays with dark louvres, as many as the source
has. The scoop gets a patch of its own on the source, between four sides measured there, with the opening sunk in
front of its mouth; the opening and the wall up to the scoop's lip are made black, for the mouth.

A bumper is one patch unrolled round the car's end (blender/patch.py's frame()), from the middle round the corner
to 3 cm ahead of the wheel arch's lip either side. The front one lies between the lip's lower edge and the beam's
upper one, with the intake either side of its bar as two black trays. The pocket at each corner is what the front
is known by: its upper edge, the shelf across it and the edge sweeping up from under it meet in a point out towards
the wheel. It is two trays drawn along those curves, one over the shelf and one under it, with the lamps as their
amber floors: the source's own surface there is too lumpy to follow. The rear one reaches down to the bumper's
lower edge, with the plate's recess as a tray with the plate on its floor and the exhaust pipes' cut-outs as black
trays; underbody.py puts the pipes in them.

The rear bumper as convert.py cut it is a box: behind its face lie a top the body stands on, a front wall and the
source's tunnels round the pipes, and under it a ragged valance, most of the part's triangles and none of them the
bumper's shape. A flat black floor on the patch's lower edge closes it, and what the floor and the patch hide is
taken out; of the old mesh the top is left, and the strip of the bumper's face beside the wheel arch. The front
bumper gets the same floor.

A front wing and a rear quarter are each a patch seen from the side, though a wheel arch cuts into them: the
lower edge runs along the sill, over the arch 2-4 cm outside its lip and on above the bumper. A front wing ends
4 cm under the crest where it rolls over to the bonnet, and at the headlamp's corner; a rear quarter at the doors'
upper edge, which it follows back to the recess behind the window, then down that recess's end and on under it,
and ahead of the tail lamp. The repeater on the wing is an amber
lid and the vent ahead of the rear wheel a black tray with dark louvres.

A front wing's crest, which its patch leaves, is a patch of its own seen from above: from the bonnet's shut line
out to the wing patch's upper edge as it was laid, read off the model, and as long as the two run side by side.
Against the bonnet it leaves a hairline, which is the shut line; against the wing blender/weld.py closes what
slivers of the old mesh are left between the two edges.

A rear shoulder, from the deck down to the quarter's patch, turns a quarter turn and is seen neither from above
nor from the side: it is a patch in the side view tipped up 45 degrees. It lies between the quarter patch's upper
edge, read off the model as far forwards as it runs level, a line from there up to the rear screen's corner (the
C-pillar's foot stands ahead of it) and the deck's edge, which runs along the foot of the wing's end plate. The
recess moulded into the source there, which the car it is modelled on does not have, is left out: the surface is
carried on across it.

A C-pillar is a patch in the same view, from the roof's corner down to the shoulder: between the rear screen's
side and the quarter window's rear edge, both read off the model, the line the shoulder's patch ends at and the
quarter patch's upper edge ahead of it.

An A-pillar and the roof's edge behind it are one long patch in that view too, from a third of the way up the
pillar to the C-pillar's top: between the windscreen's side and the roof panel's seam on one hand and the side
windows' edge on the other, all read off the model. The doors have no frames round their glass, so the patch
takes the band of old mesh convert.py gave the door there as well. The post between a door's glass and the quarter
window is a black patch of its own. Last of all the paint's patches are sealed to the glass: their edge points
within a centimetre or two of a glass's edge are moved onto it, and their edges get a point at each of the glass's corners, since
a pillar stands proud of the glass and a slit shows under its edge otherwise.

Along the side windows' feet, where a door's skin and the quarter's patch stop 15 mm under the glass, runs a
moulding: a bead laid between the two edges' own points, with a row between them that makes it an arc.

A mirror's mount, the sail in the corner between the door's glass, the A-pillar's foot and the belt, is not fitted
to the source, which has the mirror grown into a lump there: it is a new shape, a rounded pyramid on the points of
the edges round it, with its tip under the mirror's stalk. The mirror's cut edge, the ragged outline of where it
was grown to the door, is drawn together to an oval stalk and carried in into the mount.

A rear corner, above the tail lamp and beside the boot lid, turns three ways: it is a patch in the tipped view
turned 45 degrees towards the rear. It lies between the tail patch's upper edge and the shoulder patch's rear end,
both read off the model, a line down the rear face just outside the boot lid's side edge and a line 1 cm under
the foot of the wing's end plate.

The panel between the rear screen and the boot lid is a patch seen from above, across the car: between the
screen's lower edge and the shoulder patches' upper edges, both read off the model, and a line just ahead of the
lid's front edge. Its ends run under the front corners of the wing's end plates, which hide them.

The boot lid turns a quarter turn from its top to its rear face and is one patch seen from behind and above, in
the view tipped up 45 degrees: between a line just behind the deck patch's rear edge and the tail patch's upper
edge, both read off the model, and the lid's side edges. The source has the wing on it, which hides the lid from
there, so the lid is fitted to the source without the wing's triangles. The block between the wing's feet is a
wedge of six triangles that rises out of the lid, and the lump the source has for a badge on the lid's rear face
is left out.

The wing's feet and end plates, which the old body had the stumps of, are carried down into the body instead: the
wing's lower edge is moved down under all it stands on. Under an end plate the stump was all the old mesh there
was, between the lid, the deck, the shoulder and the corner: it is taken out, and the hole gets a lid on the points
of those patches' edges, which shows when the wing has fallen off.

A sill is a patch seen from the side, under the doors and as far as the wings' lower edges go along it either
way: from the doors' lower edge down to where it turns in under the car, a line measured on the source. Its ends
are upright, since an arch's opening does not follow its circle below the axle. What paint is left under that
line is made black, with the rest of the underside.

The nose between the bonnet's lip and the front bumper is one patch unrolled round the corners, as far back as the
corner lamps reach. The headlamps and the blinkers beside them, round the corners, are part of its surface: fields
in their colours, with no step, divided where the bonnet's shut line would run on down over them. The blinkers are
clear lenses, white, which do not glow with the headlamps. The grille is a black tray, with no mesh or badge in it.

The tail between the rear bumper and the boot lid is a patch unrolled round the corners like the nose, as far
forward as the lamps reach. The lamps are fields in its surface, as on the car it is modelled on: red above, and
below it amber with a clear reversing lamp at the inner end; only the red glows. Their outline is the source's,
with both upper corners rounded; the division, which the source does not have, is 40 % up, as on the car. The
panel sunk between them gets a patch of its own on the source.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from patch import fit, frame, inside, load, nearest  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

# Seen from above, car (x, z): the roof panel's front and rear edges (the screens' top edges in glass.py) and its
# side seam.
ROOF_FRONT = [(-0.455, -0.08), (0.0, -0.05), (0.455, -0.08)]
ROOF_REAR = [(0.47, -1.26), (0.0, -1.30), (-0.47, -1.26)]
ROOF_SIDE = [(0.455, -0.08), (0.462, -0.4), (0.462, -0.9), (0.47, -1.26)]
# The bonnet's left half: its rear edge from the middle out, the shut line along the wing forwards and the front
# edge from the middle out. The left vent's corners. The left half of the scoop: the front of the opening ahead
# of its mouth from the middle out, its side's foot rearwards, its rear edge from the side in, where it has faded
# into the bonnet, and its lip over the mouth from the middle out.
BONNET_REAR = [(0.0, 0.915), (0.2, 0.910), (0.4, 0.893), (0.55, 0.876), (0.688, 0.870)]
BONNET_SIDE = [(0.688, 0.870), (0.684, 0.95), (0.679, 1.06), (0.680, 1.16), (0.675, 1.27), (0.670, 1.375),
               (0.667, 1.48), (0.659, 1.59), (0.652, 1.69), (0.648, 1.786)]
BONNET_FRONT = [(0.0, 1.920), (0.1, 1.918), (0.2, 1.914), (0.3, 1.906), (0.33, 1.904), (0.36, 1.894), (0.4, 1.882),
                (0.45, 1.862), (0.5, 1.844), (0.55, 1.826), (0.6, 1.808), (0.648, 1.786)]
VENT = [(0.414, 1.49), (0.607, 1.468), (0.602, 1.31), (0.412, 1.334)]
SCOOP_FRONT = [(0.0, 1.3475), (0.1, 1.3475), (0.2, 1.3375), (0.24, 1.3175), (0.267, 1.28)]
SCOOP_SIDE = [(0.267, 1.28), (0.30, 1.24), (0.315, 1.2), (0.34, 1.12), (0.34, 1.06)]
SCOOP_REAR = [(0.34, 1.06), (0.25, 1.03), (0.0, 1.02)]
SCOOP_LIP = [(0.0, 1.3025), (0.1, 1.3025), (0.2, 1.2875), (0.24, 1.2825), (0.262, 1.277)]
# The bumpers unrolled: the guide lines 10-12 cm inside them, and in (distance along the guide from the middle, y)
# how far round each patch goes and its lower and upper edges. The intake's left half (convert.py's INTAKE_Y,
# INTAKE_BAR and INTAKE_SIDE), the left corner's pocket as its two halves (over the shelf: along the pocket's upper
# edge out to its point, down the outer edge to the shelf and back along it; under the shelf: along it outwards,
# then down and in along the edge that sweeps under the pocket), and the plate's recess (convert.py's PLATE_X and
# PLATE_Y), measured on unrolled seam maps.
FRONT_ROUND, REAR_ROUND = ('round', 0.68, 1.88, 0.10, 1), ('round', 0.68, 2.23, 0.10, -1)
FRONT_FACE = (1.14, (-0.32, 0.045))
INTAKE = [(0.016, -0.027), (0.38, -0.027), (0.325, -0.233), (0.016, -0.233)]
OVER_SHELF = [(0.62, -0.02), (0.72, -0.017), (0.82, -0.015), (0.90, -0.013), (0.935, -0.012), (0.925, -0.045),
              (0.905, -0.068), (0.80, -0.088), (0.70, -0.096), (0.63, -0.10)]
UNDER_SHELF = [(0.665, -0.115), (0.70, -0.111), (0.80, -0.103), (0.895, -0.083), (0.90, -0.10), (0.862, -0.15),
               (0.80, -0.188), (0.735, -0.21), (0.70, -0.212)]
REAR_FACE = (1.14, (-0.25, 0.065))
PIPE_CUT = [(0.475, -0.15), (0.625, -0.15), (0.625, -0.265), (0.475, -0.265)]  # the left pipe's cut-out, open below
PLATE = (0.095, (-0.1, 0.05))
# The nose unrolled: the guide line 6-13 cm inside it, how far round the patch goes and its lower and upper edges,
# the grille's left half from the middle of its upper edge round, the left headlamp from its inner lower corner up
# its slanted inner edge and along its upper edge to the line that divides it from the blinker, and the blinker
# from there, with a square outer end. Both run on past the patch's lower edge.
NOSE_ROUND = ('round', 0.55, 1.76, 0.20, 1)
NOSE = (0.805, (0.079, 0.232))  # down to convert.py's BUMPER_FRONT, the bumper's upper seam
GRILLE = [(0.0, 0.201), (0.30, 0.201), (0.318, 0.19), (0.322, 0.17), (0.31, 0.11), (0.297, 0.09), (0.275, 0.082),
          (0.0, 0.082)]
DIVIDE = 0.645  # 3 cm outside the groove in the source, as the user asked
HEADLAMP = [(0.345, 0.07), (0.35, 0.10), (0.36, 0.125), (0.37, 0.147), (0.38, 0.165), (0.395, 0.182), (0.41, 0.195),
            (0.43, 0.204), (0.45, 0.21), (0.475, 0.214), (0.50, 0.216), (DIVIDE, 0.224), (DIVIDE, 0.07)]
CORNER_LAMP = [(DIVIDE, 0.07), (DIVIDE, 0.224), (0.79, 0.226), (0.80, 0.07)]
# The tail unrolled: the guide line about 10 cm inside it, how far round the patch goes and its lower and upper
# edges (convert.py's BUMPER_REAR and BOOT, the bumper's upper seam and the boot lid's lower edge), the left lamp
# (its inner and outer edges; its lower and upper ones and where the red ends; its corners' radii, inner upper,
# outer upper and lower; and how wide the reversing lamp at its inner end is) and the panel sunk between the lamps
# (its half width, its lower and upper edges).
TAIL_ROUND = ('round', 0.55, 2.13, 0.20, -1)
TAIL = (0.781, (0.078, 0.33))
TAIL_LAMP = ((0.34, 0.777), (0.115, 0.197, 0.32), (0.10, 0.08, 0.015), 0.12)
TAIL_PANEL = (0.29, (0.115, 0.285))
# Seen from the side, car (z, y): the door's skin from the sill to under the belt, between the seam at its front
# and the one at its rear (DOOR_FRONT, DOOR_REAR and SILL_Y in convert.py), and a point in the handle.
SILL, TOP, FRONT = -0.256, 0.415, 0.587
REAR = [(-0.6508, TOP), (-0.6123, SILL)]
DOOR = [[REAR[1], (FRONT, SILL)], [(FRONT, SILL), (FRONT, TOP)], [(FRONT, TOP), REAR[0]], REAR]
HANDLE = (-0.39, 0.26)
# The wheel arches' middles (z, y) and the radii the wings end at, the lower edges ahead of and behind them (above
# the bumpers' upper seams), the front wing's upper edge from the headlamp's corner back to the door and the rear
# quarter's from ahead of the tail lamp forwards. The repeater (convert.py's REPEATER) and the vent ahead of the
# rear wheel, from its upper rear corner round.
ARCHES, OVER_BUMPER = ((1.083, -0.153, 0.385), (-1.442, -0.153, 0.40)), 0.085
WING_FRONT, WING_TOP = 1.62, [(1.62, 0.29), (1.5, 0.305), (1.4, 0.315), (1.3, 0.345), (1.2, 0.36), (1.1, 0.375),
                              (1.0, 0.39), (0.8, 0.405), (0.7, 0.41), (FRONT, TOP)]
QUARTER_END, QUARTER_TOP = -2.035, [(-2.035, 0.33), (-1.495, 0.33), (-1.495, TOP), REAR[0]]
REPEATER = [(0.69, 0.216), (0.77, 0.216), (0.77, 0.168), (0.69, 0.168)]
# The rear shoulder's upper edge in the view tipped up 45 degrees, (z, (y - x) / sqrt 2): from the rear screen's
# corner out to the deck's edge and back along it, 2 cm under the foot of the wing's end plate (the source has the
# wing on it, and a ray that lands on the plate is 3 cm off the shoulder). It has no step in it: a grid between
# four sides does not reach into a corner that turns inwards.
TIPPED = ('tilt', 45)
# A C-pillar's rear edge seen from above, (x, z), and its front edge seen from the side, (z, y): glass.py's
# REAR_SIDE and QUARTER_REAR.
PILLAR_REAR = [(0.624, -1.70), (0.67, -1.60), (0.647, -1.50), (0.591, -1.40), (0.53, -1.30), (0.47, -1.26)]
PILLAR_FRONT = [(-1.0, 0.86), (-1.07, 0.82), (-1.15, 0.70), (-1.25, 0.55), (-1.266, 0.49), (-1.25, 0.445)]
SHOULDER_TOP = [(-1.70, -0.066), (-1.80, -0.14), (-1.87, -0.17), (QUARTER_END, -0.17)]
# An A-pillar and the roof's edge behind it, as glass.py drew the glass round them: the windscreen's side seen
# from above, (x, z); the door glass's edge up the pillar seen from the side, (z, y), and the side windows' top
# edge and belt; the post between the door's glass and the quarter window, (z of its rear and front edges). The
# patch begins RAIL_FRONT up the pillar: its foot, with the sail the mirror stands on, is the door's.
SCREEN_SIDE = [(0.71, 0.53), (0.70, 0.5), (0.62, 0.3), (0.535, 0.1), (0.455, -0.08)]
A_PILLAR = [(0.30, 0.575), (0.2, 0.634), (0.1, 0.690), (0.0, 0.752), (-0.1, 0.809), (-0.19, 0.855)]
GLASS_BELT, GLASS_TOP, POST, RAIL_FRONT = 0.43, 0.86, (-0.69, -0.655), 0.30
# A mirror's mount: where the door glass's front edge meets the belt (glass.py's SAIL), the mount's tip as car
# (z, x counted outwards, y), under the mirror's stalk and 2 cm out of the door, how far its sides stand out of
# the straight lines to the tip, the x the mirror's foot is carried in to, inside the mount all over, and the
# stalk's half length and half height there.
SAIL, MOUNT_TIP, MOUNT_ROUND, MIRROR_FOOT, STALK = 0.38, (0.39, 0.80, 0.47), 0.008, 0.70, (0.035, 0.02)
# The moulding in the source, in the same view, 2 cm inside its walls: fit() leaves that much out round an outline,
# and the surface just outside the walls is the shoulder's own, which the patch should follow.
RECESS = [(-1.545, -0.245), (-1.855, -0.245), (-1.855, -0.33), (-1.545, -0.33)]
# A rear corner's view; up the rear face 4 mm outside the boot lid's side edge, car (z, x, y), to 1 cm under the
# wing's end plate (on the edge itself the patch's straight pieces would cut into the lid, which is a body part
# too); and from there forwards in the view, 1 cm under the plate's foot as the source shows it.
CORNER = ('tilt', 40, 45)
CORNER_LID = [(-2.229, 0.624, 0.33), (-2.228, 0.624, 0.348), (-2.225, 0.624, 0.375), (-2.22, 0.624, 0.394),
              (-2.213, 0.624, 0.411), (-2.203, 0.624, 0.43), (-2.188, 0.624, 0.452), (-2.168, 0.624, 0.478),
              (-2.156, 0.624, 0.489)]
CORNER_TOP = [(-1.08, -0.903), (-1.04, -0.92), (-1.00, -0.90), (-0.96, -0.88)]
# The panel between the rear screen and the boot lid, seen from above, car (x, z): its front edge (glass.py's
# REAR_BASE) and the left end of its rear edge, 4 mm ahead of the lid's front edge and at the lid's side edge.
DECK_FRONT = [(0.0, -1.877), (0.2, -1.87), (0.4, -1.827), (0.624, -1.70)]
DECK_REAR = (0.62, -1.886)
# The boot lid's view, from behind and tipped up 45 degrees: 2D (x, (y + z) / sqrt 2). Its front edge, lower edge
# and side edge (convert.py's BOOT), and the wing as convert.py takes it off the body (WING_Z, WING_Y, WING_PLATE_Z
# and WING_PLATE_X). The block between the wing's feet: its half width and, car (z, y), its top's front end, its
# top's rear end and the foot of its rear wall, the first and the last sunk into the lid. The height the wing's
# lower edge is carried down to, under the surface it stands on all the way. What an end plate stands on, seen from
# above: how far out and how far back it reaches, and the height its stump begins above.
LID = ('tilt', 45, 90)
BOOT = (-1.89, 0.33, 0.62)
REAR_WING = (-1.98, 0.56, -1.83, 0.60)
BLOCK = (0.165, [(-1.96, 0.534), (-2.185, 0.521), (-2.195, 0.48)])
WING_FOOT = 0.33
UNDER_PLATE = ((0.612, 0.74), (-2.21, -1.805), 0.47)
# The line a sill turns in under the car at, 5 mm above it: its heights at its rear and front ends, and the points
# between.
SILL_ENDS, SILL_LOW = (-0.365, -0.37), [(-0.9, -0.35), (-0.7, -0.333), (-0.2, -0.333), (0.1, -0.34), (0.5, -0.34),
                                         (0.65, -0.365)]
QUARTER_VENT = [(-0.99, 0.05), (-0.79, 0.05), (-0.795, -0.014), (-0.985, -0.014)]
# The bumpers' floors. From SHELF under a bumper's upper edge down, the old bumper is its underside and what lies
# behind its face; above that, its top, which the body stands on and which stays. A floor's inner edge on the left, car (x, z):
# from clear of the wheel house's barrel along its wall (underbody.py's HOUSE_WALL) to 6 cm in under the body's
# floor, whose ragged edge it covers (the bumpers begin at convert.py's BUMPER_REAR and BUMPER_FRONT).
SHELF = 0.015
REAR_FLOOR, FRONT_FLOOR = [(0.45, -1.845), (0.45, -1.72)], [(0.45, 1.46), (0.45, 1.37)]



def mirrored(half):
    """A line across the car from its left half, car (x, z) from the middle out."""
    return [(-x, z) for x, z in half[:0:-1]] + half


def right(line):
    """The right side's line from the left side's, run the other way."""
    return [(-x, z) for x, z in line[::-1]]


def eased(ring):
    """A closed outline with its corners cut once (Chaikin's method), so a curve measured at a few points bends
    evenly."""
    return [(a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])) for a, b in zip(ring, ring[1:] + ring[:1]) for f in (0.25, 0.75)]


def over_arch(arch, start, end):
    """A wing's lower edge: from `start` on the sill to the arch, over it and on at OVER_BUMPER to z = `end`."""
    z, y, r = arch
    way = 1 if end > start[0] else -1  # forwards for a front wing, rearwards for a rear quarter
    first = math.atan2(SILL - y, -way * math.sqrt(r * r - (SILL - y)**2))
    last = math.atan2(OVER_BUMPER - y, way * math.sqrt(r * r - (OVER_BUMPER - y)**2))
    if way > 0:
        first += 2 * math.pi if first < last else 0  # clockwise over the top
    else:
        last += 2 * math.pi if last < first else 0  # anticlockwise over the top
    turn = [first + (last - first) * k / 16 for k in range(17)]
    return [start] + [(z + r * math.cos(a), y + r * math.sin(a)) for a in turn] + [(end, OVER_BUMPER)]


def arc(a, b, radius, start, end, steps=6):
    """Points along a circle round (a, b) between two angles in degrees."""
    turn = [math.radians(start + (end - start) * k / steps) for k in range(steps + 1)]
    return [(a + radius * math.cos(t), b + radius * math.sin(t)) for t in turn]


def box(corners):
    """Four corners as four sides."""
    return [[a, b] for a, b in zip(corners, corners[1:] + corners[:1])]


def band(half, low, high):
    """A band across the car as four sides: the first coordinate under `half` either way, y from `low` to `high`."""
    return box([(-half, low), (half, low), (half, high), (-half, high)])


source = load(args[0])
fit(source, 'roof', 'body', 'paint', 'top',
    [ROOF_FRONT, ROOF_SIDE, ROOF_REAR, [(-x, z) for x, z in ROOF_SIDE[::-1]]], mirror=True, detail=0.015)
fit(source, 'bonnet', 'body', 'paint', 'top',
    [mirrored(BONNET_REAR), BONNET_SIDE, mirrored(BONNET_FRONT)[::-1], [(-x, z) for x, z in BONNET_SIDE[::-1]]],
    mirror=True, detail=0.015, limit=500,
    vents=[(box(VENT), 'black', 'dark'), (box(right(VENT)), 'black', 'dark')],
    recesses=[([mirrored(SCOOP_FRONT), SCOOP_SIDE, SCOOP_REAR + right(SCOOP_REAR)[1:], right(SCOOP_SIDE)], 300, 'paint')])
# The mouth: the scoop's faces in the opening, and those of the wall behind it, which face forwards.
body = bpy.data.objects['body'].data
black = [m.name for m in body.materials].index('black')
opening = np.array(mirrored(SCOOP_FRONT) + right(mirrored(SCOOP_LIP)))
wall = np.array(mirrored(SCOOP_FRONT) + right(mirrored([(x, z - 0.02) for x, z in SCOOP_LIP])))
at = np.array([(p.center.x, -p.center.y) for p in body.polygons])  # Blender X = x, Y = -z, Z = y
for p, patch, low, high in zip(body.polygons, body.attributes['patch'].data, inside(opening, at), inside(wall, at)):
    if patch.value and (low or (high and p.normal.y < -0.3)):
        p.material_index = black
fit(source, 'nose', 'body', 'paint', NOSE_ROUND, band(NOSE[0], *NOSE[1]), mirror=True, detail=0.015, limit=600,
    recesses=[(eased(GRILLE + right(GRILLE)[1:-1]), 0, 'black')],
    fields=[(HEADLAMP, 'lamp'), (right(HEADLAMP), 'lamp'), (CORNER_LAMP, 'white'), (right(CORNER_LAMP), 'white')])
(inner, outer), (low, split, high), (r_in, r_out, r_low), clear = TAIL_LAMP
TAIL_FIELDS = [
    ('tail', [(inner, split), *arc(inner + r_in, high - r_in, r_in, 180, 90), *arc(outer - r_out, high - r_out, r_out, 90, 0),
              (outer, split)]),
    ('reverse', [(inner, split), (inner + clear, split), (inner + clear, low), *arc(inner + r_low, low + r_low, r_low, 270, 180)]),
    ('amber', [(inner + clear, split), (outer, split), *arc(outer - r_low, low + r_low, r_low, 0, -90), (inner + clear, low)]),
]
fit(source, 'tail', 'body', 'paint', TAIL_ROUND, band(TAIL[0], *TAIL[1]), mirror=True, detail=0.015, limit=500,
    recesses=[(band(TAIL_PANEL[0], *TAIL_PANEL[1]), 240, 'paint')],
    fields=[(lamp, colour) for colour, half in TAIL_FIELDS for lamp in (half, right(half))])
fit(source, 'front bumper', 'body_bumper_front', 'paint', FRONT_ROUND, band(FRONT_FACE[0], *FRONT_FACE[1]),
    mirror=True, detail=0.015, limit=1400,
    recesses=[(INTAKE, 0, 'black'), (right(INTAKE), 0, 'black'),
              *[(eased(lamp), 0, ('amber', 'paint')) for half in (OVER_SHELF, UNDER_SHELF) for lamp in (half, right(half))]])
fit(source, 'rear bumper', 'body_bumper_rear', 'paint', REAR_ROUND, band(REAR_FACE[0], *REAR_FACE[1]), mirror=True,
    detail=0.015, limit=900,
    recesses=[([(-PLATE[0], PLATE[1][0]), (PLATE[0], PLATE[1][0]), (PLATE[0], PLATE[1][1]), (-PLATE[0], PLATE[1][1])],
               0, ('plate', 'paint')), (eased(PIPE_CUT), 0, 'black'), (eased(right(PIPE_CUT)), 0, 'black')])
WING = [over_arch(ARCHES[0], (FRONT, SILL), WING_FRONT), [(WING_FRONT, OVER_BUMPER), WING_TOP[0]], WING_TOP,
        [(FRONT, TOP), (FRONT, SILL)]]
QUARTER = [over_arch(ARCHES[1], REAR[1], QUARTER_END), [(QUARTER_END, OVER_BUMPER), QUARTER_TOP[0]], QUARTER_TOP, REAR]


def laid(side, keep, part='body'):
    """The points on the edges of the patches laid in the body (or another part) so far, on one side: (z, x counted
    outwards, y) from the rear forwards, for those keep(z, x, y) picks."""
    bm = bmesh.new()
    bm.from_mesh(bpy.data.objects[part].data)  # Blender X = x, Y = -z, Z = y
    patch = bm.faces.layers.int['patch']
    rim = {v for e in bm.edges if len(e.link_faces) == 1 and e.link_faces[0][patch] for v in e.verts}
    points = sorted(p for p in ((-v.co.y, side * v.co.x, v.co.z) for v in rim) if keep(*p))
    bm.free()
    return points


def upper_edge(side):
    """A wing patch's upper edge seen from above, the left side's (x, z) from the bonnet's rear end forwards."""
    top = list(zip(*WING_TOP[::-1]))
    line = laid(side, lambda z, x, y: x > BONNET_SIDE[0][0] + 0.005 and z < WING_FRONT + 0.001
                and abs(y - np.interp(z, *top)) < 0.004)
    rear = BONNET_SIDE[0][1]
    first = float(np.interp(rear, *zip(*[p[:2] for p in line])))
    return [(first, rear)] + [(x, z) for z, x, _ in line if z > rear + 0.01]


def beside(line, p, reach=0.012):
    """Whether a 2D point lies within `reach` of a line of points: on a patch's edge drawn along it, whose corners
    patch.py has rounded."""
    return nearest(np.array([p], float), np.array(line + line[-2:0:-1], float))[0][0] < reach


def begun(line, z):
    """A line of (z, x, y) points run from the front rearwards and begun at `z`, without the points within a
    centimetre of the one before (two patches' corners at the same place)."""
    line = sorted(line, reverse=True)
    first = tuple(float(np.interp(z, [p[0] for p in line][::-1], [p[k] for p in line][::-1])) for k in range(3))
    line = [first] + [p for p in line if p[0] < z - 0.01]
    return [p for p, q in zip(line, [None] + line[:-1]) if q is None or math.dist(p, q) > 0.01]


def sealed(reaches=(('body', 0.012), ('body_door', 0.025))):
    """Moves the points on the edges of the shell's paint patches that lie within reach of a glass's edge onto
    that edge, and gives a paint's edge a point at each corner of the glass's edge beside it. A pillar stands some
    millimetres proud of the glass beside it, and a patch that ends at its own height there leaves a slit under
    its edge, seen from across the car. The reach is longer to a door's glass, which the source has up to 2 cm
    inside the pillar; with that reach to the screens the patches at a screen's corner are drawn into each other.
    Under the belt nothing is moved: the ledge a side window stands on is not a slit."""
    me = bpy.data.objects['body'].data
    bm = bmesh.new()
    bm.from_mesh(me)
    patch = bm.faces.layers.int['patch']

    def edges():
        return [e for e in bm.edges if len(e.link_faces) == 1 and e.link_faces[0][patch]
                and me.materials[e.link_faces[0].material_index].name == 'paint'
                and min(v.co.z for v in e.verts) > GLASS_BELT]

    def onto(p, a, b):
        """The nearest point to p on each line from a to b, its share along the line and how far off it is."""
        share = np.clip(((p - a) * (b - a)).sum(axis=1) / np.maximum(((b - a)**2).sum(axis=1), 1e-12), 0, 1)
        on = a + share[:, None] * (b - a)
        return on, share, np.linalg.norm(on - p, axis=1)

    moved = added = 0
    for name, reach in reaches:
        ends = []
        for obj in [o for o in bpy.data.collections['Export'].objects
                    if o.name == name or (name != 'body' and o.name.startswith(name))]:
            part = bmesh.new()
            part.from_mesh(obj.data)
            done = part.faces.layers.int['patch']
            ends += [[v.co.copy() for v in e.verts] for e in part.edges if len(e.link_faces) == 1
                     and e.link_faces[0][done] and obj.data.materials[e.link_faces[0].material_index].name == 'glass']
            part.free()
        a, b = (np.array(x) for x in zip(*ends))
        for v in {v for e in edges() for v in e.verts}:
            on, _, off = onto(np.array(v.co), a, b)
            if 1e-5 < off.min() < reach:
                v.co = on[off.argmin()]
                moved += 1
        for corner in {tuple(p) for p in a}:
            rim = edges()
            _, share, off = onto(np.array(corner), *(np.array([e.verts[k].co for e in rim]) for k in (0, 1)))
            k = int(off.argmin())
            if 1e-4 < off[k] < reach and 0.02 < share[k] < 0.98:  # not at a point the edge has already
                bmesh.utils.edge_split(rim[k], rim[k].verts[0], share[k])[1].co = corner
                added += 1
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    # Two points moved onto the same place leave a triangle without area, which blender/reduce.py stops at.
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_area() < 1e-9], context='FACES')
    print(f'sealed: {moved} points of the paint moved onto the glass beside them, {added} added at its corners')
    bm.to_mesh(me)
    bm.free()


def beaded(part, side, low, high, bulge=0.004):
    """Lays a bead between two patches' edges that run side by side, `low` and `high` as (z, x counted outwards, y)
    points, and takes out the part's old mesh between them: the moulding along a side window's foot, a ledge
    15 mm high. It is as long as `high` and has a point for every point of either edge, so it meets both exactly,
    and a row between that stands `bulge` out of the straight line from one edge to the other, which makes it
    an arc. The old mesh stays a centimetre in under its ends, where it would leave a hole."""
    low, high = (np.array(sorted(line)) for line in (low, high))
    first, last = high[0, 0], high[-1, 0]  # as long as the upper edge; the lower one runs on past it
    at = sorted({first, last} | {z for z in list(low[:, 0]) + list(high[:, 0]) if first < z < last})
    at = np.array([z for z, before in zip(at, [None] + at[:-1]) if before is None or z - before > 0.005])
    low, high = (np.column_stack([np.interp(at, line[:, 0], line[:, k]) for k in range(3)]) for line in (low, high))
    across = (high - low)[:, 1:]  # in (x, y); the way out of it is a quarter turn on
    middle = (low + high) / 2
    middle[:, 1:] += bulge * np.column_stack([across[:, 1], -across[:, 0]]) / np.linalg.norm(across, axis=1)[:, None]
    me = bpy.data.objects[part].data
    bm = bmesh.new()
    bm.from_mesh(me)
    patch = bm.faces.layers.int['patch']
    old = [f for f in bm.faces for c in [f.calc_center_median()]  # Blender X = x, Y = -z, Z = y
           if not f[patch] and first + 0.01 < -c.y < last - 0.01 and side * c.x > 0.6
           and low[:, 2].min() - 0.004 < c.z < high[:, 2].max() + 0.004]
    bmesh.ops.delete(bm, geom=old, context='FACES')
    rows = [[bm.verts.new((side * x, -z, y)) for z, x, y in row] for row in (low, middle, high)]
    for under, over in zip(rows, rows[1:]):
        for k in range(len(at) - 1):
            for corners in ((under[k], under[k + 1], over[k + 1]), (under[k], over[k + 1], over[k])):
                face = bm.faces.new(corners)
                face.normal_update()
                if face.normal.x * side + face.normal.z < 0:
                    face.normal_flip()
                face.material_index = [m.name for m in me.materials].index('paint')
                face.smooth = True
                face[patch] = 1
    print(f'{part}: a bead of {4 * (len(at) - 1)} triangles for {len(old)} old ones')
    bm.to_mesh(me)
    bm.free()


def mounted(side, tag):
    """Builds a mirror's mount, the sail between the door glass's front edge, the A-pillar's foot and the belt,
    as a rounded pyramid: its foot is the points of the edges round it (the glass's front edge, the pillar
    patch's front end, the windscreen's side down to its corner, the wing's corner, the door skin's upper edge and
    the moulding's end), its tip MOUNT_TIP, and a ring between stands out of the straight lines to the tip. The old
    mesh inside the foot goes, from the door and the shell, and the mirror's cut edge is drawn together to a
    stalk and carried in into the mount. The source has the mirror grown into a lumpy foot there, which the mount is not fitted to."""
    door = f'body_door_{tag}'
    edge = [(SAIL, GLASS_BELT), (RAIL_FRONT, A_PILLAR[0][1])]  # the glass's front edge, car (z, y)
    ring = sorted(laid(side, lambda z, x, y: beside(edge, (z, y), 0.006), door), reverse=True)
    ring += sorted(laid(side, lambda z, x, y: x > 0.5 and abs(z - RAIL_FRONT) < 0.002 and y > 0.5), key=lambda p: -p[1])
    ring += laid(side, lambda z, x, y: RAIL_FRONT + 0.01 < z < SCREEN_SIDE[0][1] + 0.01 and beside(SCREEN_SIDE, (x, z)))
    ring += laid(side, lambda z, x, y: x > 0.7 and abs(z - FRONT) < 0.003 and abs(y - TOP) < 0.003)[:1]
    (z0, _, y0), (z1, _, y1) = ring[-2:]  # from the windscreen's corner to the wing's: the one side with old mesh beyond
    ring += sorted(laid(side, lambda z, x, y: abs(y - TOP) < 0.003 and SAIL - 0.001 < z < FRONT - 0.003, door), reverse=True)
    ring += laid(side, lambda z, x, y: abs(z - SAIL) < 0.002 and TOP + 0.003 < y < GLASS_BELT - 0.003, door)
    ring = [p for p, q in zip(ring, ring[-1:] + ring[:-1]) if math.dist(p, q) > 0.003]
    tip = np.array(MOUNT_TIP)
    middle = [tuple(np.array(p) + 0.55 * (tip - p) + (0, MOUNT_ROUND, 0)) for p in ring]
    outline = np.array([(z, y) for z, _, y in ring])
    old = 0
    for part in (door, 'body'):
        me = bpy.data.objects[part].data
        bm = bmesh.new()
        bm.from_mesh(me)
        patch = bm.faces.layers.int['patch']
        near = [f for f in bm.faces if not f[patch] and side * f.calc_center_median().x > 0.55
                and 0.2 < -f.calc_center_median().y < 0.7 and f.calc_center_median().z > 0.38]
        # Cut along that side first (Blender X = x, Y = -z, Z = y), or the old mesh ends in saw teeth over it.
        bmesh.ops.bisect_plane(bm, geom=list({x for f in near for x in [f, *f.edges, *f.verts]}),
                               plane_co=(0, -z0, y0), plane_no=(0, y1 - y0, z1 - z0))
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        gone = [f for f in bm.faces if not f[patch] and side * f.calc_center_median().x > 0.55]
        at = [f.calc_center_median() for f in gone]
        # In the door all the old mesh over the belt goes: what is left of the band it had round its glass.
        gone = [f for f, c, hit in zip(gone, at, inside(outline, np.array([(-c.y, c.z) for c in at])))
                if hit or (part == door and c.z > TOP and -c.y > POST[1] + 0.02)]
        old += len(gone)
        bmesh.ops.delete(bm, geom=gone, context='FACES')
        if part == door:
            foot, ring2, top = ([bm.verts.new((side * x, -z, y)) for z, x, y in row] for row in (ring, middle, [MOUNT_TIP]))
            n = len(ring)
            faces = [(foot[k], foot[(k + 1) % n], ring2[(k + 1) % n]) for k in range(n)]
            faces += [(foot[k], ring2[(k + 1) % n], ring2[k]) for k in range(n)]
            faces += [(ring2[k], ring2[(k + 1) % n], top[0]) for k in range(n)]
            for corners in faces:
                face = bm.faces.new(corners)
                face.normal_update()
                if face.normal.x * side < 0:
                    face.normal_flip()
                face.material_index = [m.name for m in me.materials].index('paint')
                face.smooth = True
                face[patch] = 1
        bm.to_mesh(me)
        bm.free()
    mirror = bpy.data.objects[f'mirror_{tag}']
    bm = bmesh.new()
    bm.from_mesh(mirror.data)
    foot = [v for v in bm.verts if v.is_boundary]
    middle = sum((mirror.matrix_world @ v.co for v in foot), Vector()) / len(foot)
    for v in foot:  # each the way it lies from the edge's middle, onto an oval round the mount's tip and in into the mount
        way = Vector(((mirror.matrix_world @ v.co - middle).y, (mirror.matrix_world @ v.co - middle).z)).normalized()
        p = Vector((side * MIRROR_FOOT, -MOUNT_TIP[0] + STALK[0] * way.x, MOUNT_TIP[2] + STALK[1] * way.y))
        v.co = mirror.matrix_world.inverted() @ p
    bm.to_mesh(mirror.data)
    bm.free()
    print(f'mirror mount {tag}: {3 * len(ring)} triangles on {len(ring)} points for {old} old ones')


def seen(view, points):
    """Points (z, x counted outwards, y) in a view's 2D."""
    return [tuple(p) for p in frame(view)[1](np.array([(x, -z, y) for z, x, y in points], float))[0]]


def tipped(points):
    """Points (z, x, y) in the view tipped up 45 degrees."""
    return seen(TIPPED, points)


def floored(part, view, low, high, inner):
    """Closes a bumper underneath with a flat black floor on its patch's lower edge, at the height `low`, and takes
    out the old mesh the floor and the patch hide: what lies over the floor from SHELF under the patch's upper edge
    `high` down, and the old black anywhere under that, which was a wheel house's. The bumper's top stays (a line
    of sight in between it and the body's lower edge lands on it), and so does the strip of its face beside the
    wheel arch, which the patch stops short of."""
    me = bpy.data.objects[part].data
    black = [m.name for m in me.materials].index('black')
    flat = frame(view)[1]
    bm = bmesh.new()
    bm.from_mesh(me)
    patch = bm.faces.layers.int['patch']
    rim = {tuple(v.co) for e in bm.edges if len(e.link_faces) == 1 and e.link_faces[0][patch] for v in e.verts
           if abs(v.co.z - low) < 0.002}  # Blender X = x, Y = -z, Z = y
    rim = sorted(rim, key=lambda p: flat(np.array([p]))[0][0][0])  # round the car, from the right
    rim = [p for p, q in zip(rim, [None] + rim[:-1]) if q is None or math.dist(p, q) > 0.005]
    rim += [(x, -z, low) for x, z in inner] + [(-x, -z, low) for x, z in inner[::-1]]
    old = [f for f in bm.faces if not f[patch]]
    at = np.array([f.calc_center_median() for f in old])
    under = (at[:, 2] < high - SHELF) & (inside(np.array(rim)[:, :2], at[:, :2])
                                         | np.array([f.material_index == black for f in old]))
    bmesh.ops.delete(bm, geom=[f for f, gone in zip(old, under) if gone], context='FACES')
    face = bm.faces.new([bm.verts.new(p) for p in rim])
    face.normal_update()
    if face.normal.z > 0:
        face.normal_flip()
    face.material_index = black
    face[patch] = 1
    bmesh.ops.triangulate(bm, faces=[face])
    print(f'{part}: a floor of {len(rim) - 2} triangles for {int(under.sum())} old ones over and under it')
    bm.to_mesh(me)
    bm.free()


CREST_INNER = [p for p in BONNET_SIDE if p[1] < WING_FRONT] + [
    (float(np.interp(WING_FRONT, *zip(*[(z, x) for x, z in BONNET_SIDE]))), WING_FRONT)]
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'wing {tag}', 'body', 'paint', 'side', WING, side=side, detail=0.015, limit=700,
        recesses=[(REPEATER, 0, 'amber')])
    outer = upper_edge(side)
    crest = [[CREST_INNER[0], outer[0]], outer, [outer[-1], CREST_INNER[-1]], CREST_INNER[::-1]]
    fit(source, f'wing crest {tag}', 'body', 'paint', 'top',
        crest if side > 0 else [right(line) for line in crest[::-1]], detail=0.015, limit=120)
    fit(source, f'quarter {tag}', 'body', 'paint', 'side', QUARTER, side=side, detail=0.015, limit=800,
        vents=[(box(QUARTER_VENT), 'black', 'dark')])
    under = tipped(laid(side, lambda z, x, y: x > 0.77 and 0.325 < y < 0.42 and QUARTER_END - 0.001 < z < -1.43))
    fit(source, f'rear shoulder {tag}', 'body', 'paint', TIPPED,
        [under, [under[-1], SHOULDER_TOP[0]], SHOULDER_TOP, [SHOULDER_TOP[-1], under[0]]], side=side, detail=0.015,
        without=[RECESS], limit=250)
    ahead = tipped(laid(side, lambda z, x, y: x > 0.77 and 0.325 < y < 0.42 and -1.43 <= z < -1.26))
    window = tipped(sorted(laid(side, lambda z, x, y: x > 0.55 and beside(PILLAR_FRONT, (z, y))), key=lambda p: p[2]))
    screen = tipped(laid(side, lambda z, x, y: z > SHOULDER_TOP[0][0] + 0.01 and beside(PILLAR_REAR, (x, z))))
    fit(source, f'C-pillar {tag}', 'body', 'paint', TIPPED,
        [[SHOULDER_TOP[0], under[-1]] + ahead + [window[0]], window, [window[-1], screen[-1]],
         screen[::-1] + [SHOULDER_TOP[0]]], side=side, detail=0.015, limit=300)
    low = seen(CORNER, [CORNER_LID[0]] + laid(side, lambda z, x, y: x > CORNER_LID[0][1] and abs(y - TAIL[1][1]) < 0.002
                                              and z < QUARTER_END + 0.001))
    end = seen(CORNER, sorted(laid(side, lambda z, x, y: abs(z - QUARTER_END) < 0.002 and y > TAIL[1][1] + 0.002
                                   and x > 0.7), key=lambda p: p[2]))
    lid = seen(CORNER, CORNER_LID)
    fit(source, f'rear corner {tag}', 'body', 'paint', CORNER,
        [low, [low[-1]] + end, [end[-1]] + CORNER_TOP[::-1] + [lid[-1]], lid[::-1]], side=side, detail=0.015, limit=100)
    inner = tipped(begun(laid(side, lambda z, x, y: (-0.07 < z < 0.45 and beside(SCREEN_SIDE, (x, z)))
                              or (z <= -0.07 and y > 0.8 and beside(ROOF_SIDE, (x, z)))), RAIL_FRONT))
    outer = laid(side, lambda z, x, y: beside(A_PILLAR, (z, y)) or (abs(y - GLASS_TOP) < 0.004 and z < -0.15),
                 f'body_door_{tag}')
    outer = tipped(begun(outer + laid(side, lambda z, x, y: x > 0.5 and abs(y - GLASS_TOP) < 0.004
                                      and PILLAR_FRONT[0][0] - 0.01 < z < POST[0] + 0.01), RAIL_FRONT))
    fit(source, f'pillar and rail {tag}', 'body', 'paint', TIPPED,
        [inner, [inner[-1], outer[-1]], outer[::-1], [outer[0], inner[0]]], side=side, detail=0.015, limit=150)
    fit(source, f'post {tag}', 'body', 'black', 'side',
        box([(POST[0], GLASS_BELT), (POST[1], GLASS_BELT), (POST[1], GLASS_TOP), (POST[0], GLASS_TOP)]), side=side,
        limit=12)
front = [(x, z) for z, x, _ in laid(1, lambda z, x, y: x > -0.001 and z < -1.699 and beside(DECK_FRONT, (x, z)))]
end = [DECK_REAR] + [(x, z) for z, x, _ in laid(1, lambda z, x, y: 0.63 < x < 0.72 and -1.83 < z < -1.70 and y > 0.5)]
end.append(front[-1])
fit(source, 'rear deck', 'body', 'paint', 'top',
    [[(-DECK_REAR[0], DECK_REAR[1]), DECK_REAR], end, mirrored(front)[::-1], right(end)], mirror=True, detail=0.015,
    limit=220)
at = source[0][source[1]].mean(axis=1)  # Blender X = x, Y = -z, Z = y
wing_z, wing_y, plate_z, plate_x = REAR_WING
on_wing = (at[:, 2] > wing_y) & ((-at[:, 1] < wing_z) | ((-at[:, 1] < plate_z) & (np.abs(at[:, 0]) > plate_x)))
low = sorted(laid(1, lambda z, x, y: abs(y - BOOT[1]) < 0.002 and x > -0.001 and z < -2.2), key=lambda p: p[1])
corner = float(np.interp(BOOT[2], *zip(*[(x, z) for z, x, _ in low])))
low = seen(LID, [p for p in low if p[1] < BOOT[2] - 0.01] + [(corner, BOOT[2], BOOT[1])])
front = seen(LID, sorted([(BOOT[0], x, y) for z, x, y in laid(
    1, lambda z, x, y: z < DECK_REAR[1] + 0.001 and -0.001 < x < BOOT[2] + 0.001 and y > 0.5)], key=lambda p: p[1]))
end = [low[-1], front[-1]]
(x, _), (_, rear) = block = seen(LID, [(z, BLOCK[0] + 0.01, y) for z, y in BLOCK[1][::2]])
fit((source[0], source[1][~on_wing]), 'boot lid', 'body_bootlid', 'paint', LID,
    [mirrored(low), end, mirrored(front)[::-1], right(end)], mirror=True, detail=0.015,
    without=[block + [(-x, rear), (-x, block[0][1])]], limit=300)
lid = bpy.data.objects['body_bootlid'].data
bm = bmesh.new()
bm.from_mesh(lid)
patch = bm.faces.layers.int['patch']
# What is left of the old lid: slivers along the patch's edges, and the tops of the stumps the wing stood on.
bmesh.ops.delete(bm, geom=[f for f in bm.faces if not f[patch]], context='FACES')
corners = [bm.verts.new((way * BLOCK[0], -z, y)) for way in (1, -1) for z, y in BLOCK[1]]
for face in ((0, 1, 4), (0, 4, 3), (1, 2, 5), (1, 5, 4), (0, 2, 1), (3, 4, 5)):  # its top, rear wall and sides
    face = bm.faces.new([corners[i] for i in face])
    face.material_index = [m.name for m in lid.materials].index('paint')
    face[patch] = 1
bm.to_mesh(lid)
bm.free()
wing = bpy.data.objects['wing']
bm = bmesh.new()
bm.from_mesh(wing.data)
# A point a millimetre above the cut would stay up there with a sliver's normal, and shade the wall as if a pin
# stood by it.
cut = [v for v in bm.verts if (wing.matrix_world @ v.co).z < REAR_WING[1] + 0.005]
bmesh.ops.remove_doubles(bm, verts=cut, dist=0.003)
for v in [v for v in bm.verts if v.is_boundary]:
    p = wing.matrix_world @ v.co
    p.z = WING_FOOT
    v.co = wing.matrix_world.inverted() @ p
bm.to_mesh(wing.data)
bm.free()
# Under an end plate: the stump goes, and the hole between the patches round it gets a lid on their edges' points.
(near, far), (rear, front), low = UNDER_PLATE
body = bpy.data.objects['body'].data
bm = bmesh.new()
bm.from_mesh(body)
patch = bm.faces.layers.int['patch']
stump = [f for f in bm.faces for c in [f.calc_center_median()]  # Blender X = x, Y = -z, Z = y
         if not f[patch] and near < abs(c.x) < far and rear < -c.y < front and c.z > low]
bmesh.ops.delete(bm, geom=stump, context='FACES')
for side in (1, -1):
    ring = laid(side, lambda z, x, y: near < x < far and rear < z < front and y > low)
    inner = min(ring, key=lambda p: p[1])[0]  # where the corner's patch meets the lid's edge
    ring += laid(side, lambda z, x, y: x > BOOT[2] - 0.001 and z > inner, 'body_bootlid')
    z, x = np.mean(ring, axis=0)[:2]
    ring.sort(key=lambda p: math.atan2(p[0] - z, p[1] - x))  # round the hole
    ring = [p for p, q in zip(ring, ring[-1:] + ring[:-1]) if math.dist(p, q) > 0.005]
    face = bm.faces.new([bm.verts.new((side * x, -z, y)) for z, x, y in ring])
    face.normal_update()
    if face.normal.z < 0:
        face.normal_flip()
    face.material_index = [m.name for m in body.materials].index('paint')
    face[patch] = 1
    face.smooth = True
    bmesh.ops.triangulate(bm, faces=[face])
bm.to_mesh(body)
bm.free()
floored('body_bumper_rear', REAR_ROUND, *REAR_FACE[1], REAR_FLOOR)
floored('body_bumper_front', FRONT_ROUND, *FRONT_FACE[1], FRONT_FLOOR)
# A sill ends where over_arch() takes the wings' lower edges off it.
rear, front = (z + way * math.sqrt(r * r - (SILL - y)**2) for (z, y, r), way in zip(ARCHES[::-1], (1, -1)))
low = [(rear, SILL_ENDS[0])] + SILL_LOW + [(front, SILL_ENDS[1])]
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'sill {tag}', 'body', 'paint', 'side',
        [low, [low[-1], (front, SILL)], [(front, SILL), (rear, SILL)], [(rear, SILL), low[0]]], side=side, detail=0.015,
        limit=120)
body = bpy.data.objects['body'].data
black = [m.name for m in body.materials].index('black')
paint = [m.name for m in body.materials].index('paint')
for p, patch in zip(body.polygons, body.attributes['patch'].data):  # Blender X = x, Y = -z, Z = y
    under = low[0][0] < -p.center.y < low[-1][0] and p.center.z < np.interp(-p.center.y, *zip(*low))
    if not patch.value and p.material_index == paint and abs(p.center.x) > 0.6 and under:
        p.material_index = black
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'door {tag}', f'body_door_{tag}', 'paint', 'side', DOOR, side=side, detail=0.015,
        recesses=[(HANDLE, 0.12, 'black')], limit=500)
    # The door skin's upper corners dip in towards the glass, where the source's ledge begins, and leave a notch at
    # either shut line: they are put level with the quarter's corner and the wing's across the lines.
    door = bpy.data.objects[f'body_door_{tag}'].data
    bm = bmesh.new()
    bm.from_mesh(door)
    for end in (REAR[0][0], FRONT):
        level = laid(side, lambda z, x, y: x > 0.6 and abs(y - TOP) < 0.003 and abs(z - end) < 0.003)[0][1]
        for v in bm.verts:  # Blender X = x, Y = -z, Z = y
            if abs(v.co.z - TOP) < 0.002 and abs(-v.co.y - end) < 0.003 and v.link_faces[0][bm.faces.layers.int['patch']]:
                v.co.x = side * level
    bm.to_mesh(door)
    bm.free()
    # The mouldings along the side windows' feet: a door's from its skin up to its glass, and the quarter's, which
    # runs on under the post to meet it.
    for part, front, rear in ((f'body_door_{tag}', 0.39, POST[1] - 0.001), ('body', REAR[0][0] + 0.001, -1.26)):
        beaded(part, side, laid(side, lambda z, x, y: x > 0.6 and abs(y - TOP) < 0.003, part),
               laid(side, lambda z, x, y: x > 0.6 and rear < z < front and -0.003 < y - GLASS_BELT < 0.02, part))
sealed()
for side, tag in ((1, 'L'), (-1, 'R')):
    mounted(side, tag)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
