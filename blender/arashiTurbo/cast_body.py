"""
Builds the Arashi III 2.0 Turbo as cast panels from its high-resolution source, into a new file: the whole car. Every
panel of the body, the glass, the rear bumper, the grille and the lamps are cast from the source along measured seams
(see blender/cast.py for the method, and blender/ljung1600/cast_body.py, the recipe this one is written after;
blender/soraTurbo/cast_body.py is the nearest in kind); the small details, the wing, the mirrors, the wheel and the
underside are plain or sectioned shapes laid on or hung under them, at the end of this file.

    blender -b --factory-startup -P blender/arashiTurbo/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

Beside <source.blend> lie <source>-wheel.blend and <source>-bumper.blend, models of the wheel and of the front bumper
alone, as they came (see where the rim and the front bumper are put on).

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/ljung1600/ljung1600.blend source.blend 2.1463 -0.0023 0.3000 0.1775 set

The car had no game model before this one, so the last line sets the frame by hand (`set`; the Ljung's model is
named only because the tool wants one). The scale gives the wheelbase 2.51 m (the source's tyres touch the ground
1.16945 of its units apart); the shifts put the front axle at z = 1.004, the ground at y = -0.52 and the body's
middle on x = 0 (the two flanks showed it 2.3 mm off the middle of the source's box). In that frame the source's
wheels have their middles (the middle of the circle the tread lies on, 0.30 m in radius) at z = 0.999, y = -0.221
and z = -1.508, y = -0.217, and tyres from x = 0.63 to 0.86; blender/cast_wheel.py's circle through the tyre's
lower edge alone put them 3 cm too high. The car is 4.29 m long, 1.755 m wide and 1.395 m high. The body's box in
src/physics/params.ts and the body shape in src/render/bodies/arashiTurbo.ts follow the model; the wheels stand
where the physics has them (the original's wheelbase and tracks), within 1 cm of the source's.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. Check the result with blender/cast_check.py and render it with
blender/cast_review.py. To move a seam, change its points here and build again: both panels along it follow.

With --game the car is also saved as arashiTurbo.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: change the car here.

How the seams were found is said at each. This source has a sharp groove for every shut line and a brink round
every opening, and they are followed in its height (blender/cast_follow.py); where the paint ends against black
(the windows' frames, the screens) the line is read off the source's own colours drawn as maps
(blender/cast_colours.py), as the place the colour turns. What neither shows is PLACED and says so.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from front_wipers import fit_front_wipers  # noqa: E402
from side_repeaters import fit_repeaters  # noqa: E402
from door_mirrors import fit_mirrors  # noqa: E402
from door_handles import fit_handles  # noqa: E402
from cast import (COLOURS, Source, banded, box, built, collection, crossing, joined, laid, met, panel,  # noqa: E402
                  reference, rested, rod, seam, skinned, solid, sunk, thinned, turned)
from patch import frame, inside  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402
import cast_lamp  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the bonnet is seen in: from the front and above, 65 degrees down, which takes its top and the nose that
# rolls down to its front edge over the grille and the lamps. Its 2D is (x on the car's left, up the tipped plane:
# 0.4226 y - 0.9063 z).
BONNET_VIEW = ('tilt', 65, -90)
# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the shoulder and the top beside the bonnet are all seen within some 30 degrees.
WING_VIEW = ('wrap', 0.55, 0.05, 0.30)
# The view the front bumper is seen in, and its seams were measured in: unrolled round the car's front corner, the
# guide 3-14 cm inside the bumper's face all the way to the arch. On the flank z = 2.3712 - the first coordinate.
FRONT_VIEW = ('round', 0.50, 1.70, 0.30, 1)
# The same for what lies over the bumper, the lamps and the bonnet's front edge, which stand 10 cm further back:
# on the flank z = 2.2212 - the first coordinate.
NOSE_VIEW = ('round', 0.45, 1.60, 0.30, 1)
# The view the rear end is seen in: unrolled round the car's rear corner, the guide 5-15 cm inside the body. On
# the flank z = the first coordinate - 2.908.
REAR_VIEW = ('round', 0.50, 2.26, 0.26, -1)
# The same for the rear bumper, which stands further out: on the flank z = the first coordinate - 3.0785.
REAR_BUMPER_VIEW = ('round', 0.62, 2.35, 0.19, -1)
# The view the quarter panels are seen in: from the side, tipped 30 degrees up and turned 40 degrees towards the
# rear. A quarter panel has a flank, a top beside the boot lid, a C-pillar and a part round the corner on the rear
# face, and this is the one direction all four are seen from.
QUARTER_VIEW = ('tilt', 30, 40)
# The view the boot lid is seen in: from behind and above, 45 degrees down, which takes its top and its rear face
# down to the tail lamps. Its 2D is (x, up the tipped plane: 0.707 (y + z)).
BOOT_VIEW = ('tilt', 45, 90)


def both(half):
    """A line measured on the car's left half from the middle out, as the whole line from the right to the left."""
    return [(-a, b) for a, b in half[:0:-1]] + list(half)


# The rear bumper's edges on the car's left half, from the middle out (see MEASURED below): its upper edge; its
# lower edge without the notch for the tail pipes, which only the left half has; the notch; and the line the
# bumper's face ends on over the spat under its corner.
_REAR_TOP = [(0.0, 0.13), (0.10, 0.13), (0.20, 0.131), (0.30, 0.1315), (0.42, 0.132), (0.44, 0.132), (0.56, 0.132),
             (0.60, 0.1315), (0.64, 0.1305), (0.68, 0.1305), (0.72, 0.1265), (0.76, 0.124), (0.80, 0.122),
             (0.84, 0.12), (0.88, 0.1195), (0.92, 0.117), (0.96, 0.116), (1.0, 0.1145), (1.04, 0.1125),
             (1.08, 0.11), (1.12, 0.1075), (1.16, 0.1055), (1.2, 0.1045), (1.229, 0.103)]
_REAR_LOW = [(0.0, -0.173), (0.04, -0.173), (0.08, -0.166), (0.12, -0.164), (0.36, -0.164)]
_NOTCH = [(0.372, -0.164), (0.394, -0.155), (0.403, -0.147), (0.405, -0.137), (0.416, -0.125), (0.44, -0.116),
          (0.50, -0.116), (0.54, -0.118), (0.58, -0.1215), (0.603, -0.132), (0.62, -0.147), (0.62, -0.164)]
_SPAT_TOP = [(0.66, -0.163), (0.70, -0.163), (0.7065, -0.158), (0.7065, -0.146), (0.74, -0.1425), (0.78, -0.143),
             (0.82, -0.1445), (0.86, -0.146), (0.90, -0.148), (0.94, -0.1505), (0.98, -0.1535), (1.02, -0.157),
             (1.06, -0.16), (1.10, -0.163), (1.14, -0.1665), (1.18, -0.169), (1.225, -0.172)]
def filleted(corners, radius, closed=True, steps=4):
    """The 2D outline through `corners` with each corner rounded to `radius` (one for all, or each its own; 0 keeps
    a corner): closed, back to its first point, unless closed=False, which keeps both ends."""
    corners = np.asarray(corners, float)
    out = []
    for k, (c, r) in enumerate(zip(corners, np.broadcast_to(np.asarray(radius, float), len(corners)))):
        if r == 0 or (not closed and k in (0, len(corners) - 1)):
            out.append(c)
            continue
        to = [(corners[j % len(corners)] - c) / np.linalg.norm(corners[j % len(corners)] - c) for j in (k - 1, k + 1)]
        reach = r / np.tan(np.arccos(np.clip(to[0] @ to[1], -1, 1)) / 2)
        t = np.linspace(0, 1, steps + 1)[:, None]
        out.extend((1 - t)**2 * (c + reach * to[0]) + 2 * t * (1 - t) * c + t**2 * (c + reach * to[1]))
    return [tuple(p) for p in (out + out[:1] if closed else out)]


def shrunk(outline, amount):
    """A closed counter-clockwise 2D outline with its edges moved inwards (outwards if negative): all by `amount`,
    or each by amount(its outward normal, its middle). Each point goes the least way that takes it that far inside
    both its edges."""
    p = np.asarray(outline, float)[:-1]
    edge = np.roll(p, -1, axis=0) - p
    out = np.column_stack([edge[:, 1], -edge[:, 0]]) / np.linalg.norm(edge, axis=1)[:, None]
    by = np.array([amount(n, m) for n, m in zip(out, p + edge / 2)]) if callable(amount) else np.full(len(p), amount)
    moved = [p[k] - np.linalg.lstsq(out[[k - 1, k]], by[[k - 1, k]], rcond=0.05)[0] for k in range(len(p))]
    return [tuple(m) for m in moved + moved[:1]]


def parted(outline, edge):
    """A closed 2D outline cut in two by the line whose first coordinate is edge(the second): the part of the
    outline inside that line and the part outside it, each from the upper crossing round to the lower, and the line
    between the crossings, from the upper down, a point a centimetre. The three share their ends."""
    p = np.asarray(outline, float)[:-1]
    n, off = len(p), p[:, 0] - edge(p[:, 1])
    cuts = [k for k in range(n) if off[k] * off[(k + 1) % n] < 0]
    assert len(cuts) == 2, f'the line crosses the outline {len(cuts)} times'
    at = {k: p[k] + off[k] / (off[k] - off[(k + 1) % n]) * (p[(k + 1) % n] - p[k]) for k in cuts}
    upper, lower = sorted(cuts, key=lambda k: -at[k][1])
    parts = {}
    for a, b in (cuts, cuts[::-1]):  # the outline's points after the crossing `a` up to the crossing `b`
        between = [p[k % n] for k in range(a + 1, b + 1 + (n if b < a else 0))]
        part = [at[a]] + between + [at[b]]
        parts[off[(a + 1) % n] < 0] = part if a == upper else part[::-1]
    ys = np.linspace(at[upper][1], at[lower][1], int(np.ceil((at[upper][1] - at[lower][1]) / 0.01)) + 1)[1:-1]
    line = [at[upper]] + list(np.column_stack([edge(ys), ys])) + [at[lower]]
    return tuple([tuple(q) for q in part] for part in (parts[True], parts[False], line))


# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). Every seam is the mean of the car's two sides. "Followed" is
# blender/cast_follow.py along the groove or the brink in the source's height; "read off the colours" is off a map
# of the source's texture in that view, as the place the colour turns.
MEASURED = {
    # The doors' shut lines, grooves 0.3-1 mm deep, followed. The front one from the sill up to the foot of the
    # A-pillar, (z, y) = (0.4875, 0.3665), where the belt and the wing's rear edge end too (its bend in under the
    # pillar read off a map, 4 pixels a millimetre). The middle one runs on up between the two windows to the
    # roof's edge. The rear one follows the rear arch 3 cm outside its lip (followed above y = 0.31, read off a
    # map below, within 3 mm), up to the belt.
    'door_front': ('side', [(0.531, -0.245), (0.5315, -0.2), (0.5385, -0.16), (0.542, -0.12), (0.55, -0.08),
                            (0.555, -0.04), (0.5585, 0.0), (0.5605, 0.04), (0.559, 0.08), (0.559, 0.12),
                            (0.562, 0.16), (0.5625, 0.2), (0.559, 0.24), (0.555, 0.28), (0.5475, 0.31),
                            (0.5375, 0.3275), (0.525, 0.3425), (0.5125, 0.354), (0.50, 0.36), (0.4875, 0.3665)]),
    'door_mid': ('side', [(-0.570, -0.245), (-0.564, -0.2), (-0.558, -0.16), (-0.553, -0.12), (-0.5485, -0.08),
                          (-0.544, -0.04), (-0.54, 0.0), (-0.5375, 0.04), (-0.5355, 0.08), (-0.535, 0.12),
                          (-0.534, 0.16), (-0.5345, 0.2), (-0.5355, 0.24), (-0.538, 0.28), (-0.542, 0.32),
                          (-0.547, 0.36), (-0.554, 0.40), (-0.5615, 0.44), (-0.566, 0.48), (-0.571, 0.52),
                          (-0.5775, 0.56), (-0.5835, 0.6), (-0.5885, 0.64), (-0.5945, 0.68), (-0.603, 0.72),
                          (-0.611, 0.76), (-0.616, 0.80), (-0.618, 0.8145), (-0.620, 0.83)]),
    'door_rear': ('side', [(-1.105, -0.215), (-1.11, -0.19), (-1.1175, -0.16), (-1.13, -0.115), (-1.145, -0.065),
                           (-1.165, -0.015), (-1.19, 0.03), (-1.22, 0.065), (-1.26, 0.10), (-1.30, 0.13),
                           (-1.345, 0.155), (-1.38, 0.175), (-1.41, 0.195), (-1.4325, 0.22), (-1.4475, 0.25),
                           (-1.4585, 0.285), (-1.4655, 0.31), (-1.4685, 0.33), (-1.473, 0.35), (-1.476, 0.37),
                           (-1.4805, 0.39), (-1.4815, 0.41), (-1.4815, 0.4255)]),
    # The doors' lower edge: the groove at their foot (0.5-2 mm), which is the upper edge of the side skirt, which
    # stands 15-20 mm proud of them. Followed between the arches, and run on to the arches' lips.
    'sill': ('side', [(-1.1435, -0.1955), (-1.12, -0.1955), (-1.02, -0.1985), (-0.92, -0.2005), (-0.82, -0.203),
                      (-0.72, -0.205), (-0.62, -0.2065), (-0.52, -0.208), (-0.42, -0.2095), (-0.32, -0.212),
                      (-0.22, -0.214), (-0.12, -0.2145), (-0.02, -0.216), (0.08, -0.221), (0.18, -0.2215),
                      (0.28, -0.2255), (0.38, -0.226), (0.48, -0.2285), (0.60, -0.232)]),
    # The belt: where the paint ends at the doors' upper edge, read off the colours. Over it the doors have black
    # frames round their windows: a ledge 15 mm wide, and then the glass, 2 cm in. From the C-pillar's foot to
    # the A-pillar's.
    'belt': ('side', [(-1.4815, 0.4255), (-1.44, 0.424), (-1.34, 0.4215), (-1.24, 0.4175), (-1.14, 0.4145),
                      (-1.04, 0.4115), (-0.94, 0.4075), (-0.84, 0.404), (-0.74, 0.402), (-0.64, 0.3985),
                      (-0.54, 0.3945), (-0.44, 0.3915), (-0.34, 0.389), (-0.24, 0.385), (-0.14, 0.3825),
                      (-0.04, 0.38), (0.06, 0.3765), (0.16, 0.3735), (0.26, 0.372), (0.36, 0.368),
                      (0.4875, 0.3665)]),
    # Where the paint ends against the doors' black frames, read off the colours on lines across it: up the
    # A-pillar from its foot (its lowest 10 cm, behind the mirror, off a map of the car's other views), along the
    # roof's edge over both doors, and down the C-pillar to its foot on the belt.
    'pillar_edge': ('side', [(0.4875, 0.3665), (0.46, 0.3875), (0.435, 0.405), (0.408, 0.43), (0.367, 0.463),
                             (0.315, 0.502), (0.263, 0.54), (0.231, 0.57), (0.1905, 0.60), (0.146, 0.63),
                             (0.097, 0.66), (0.046, 0.69), (-0.005, 0.72), (-0.06, 0.746), (-0.12, 0.768)]),
    'cant_rail': ('side', [(-0.12, 0.768), (-0.22, 0.7885), (-0.32, 0.80), (-0.42, 0.8065), (-0.52, 0.811),
                           (-0.62, 0.8145), (-0.72, 0.8155), (-0.82, 0.8155), (-0.92, 0.814), (-1.02, 0.811),
                           (-1.12, 0.8025)]),
    'cpillar_edge': ('side', [(-1.4815, 0.4255), (-1.478, 0.44), (-1.4705, 0.47), (-1.458, 0.50), (-1.4365, 0.53),
                              (-1.411, 0.56), (-1.3815, 0.59), (-1.3525, 0.62), (-1.3225, 0.65), (-1.292, 0.68),
                              (-1.26, 0.71), (-1.2285, 0.74), (-1.19, 0.77), (-1.134, 0.80), (-1.12, 0.8025)]),
    # The side windows' glass inside those frames, each all round: brinks 13-20 mm deep, followed as the place the
    # height steps most (the front door's glass ends behind the mirror's foot, where its edge is run on parallel
    # to the pillar's; the quarter light's top corner is where its two followed edges meet).
    'front_glass': ('side', [(-0.511, 0.4095), (-0.42, 0.4065), (-0.34, 0.404), (-0.26, 0.4015), (-0.18, 0.399),
                             (-0.1, 0.397), (-0.02, 0.3945), (0.06, 0.3915), (0.16, 0.3885), (0.26, 0.387),
                             (0.36, 0.383), (0.385, 0.385), (0.375, 0.405), (0.35, 0.425), (0.30, 0.4625),
                             (0.25, 0.50), (0.2, 0.5365), (0.17, 0.554), (0.14, 0.575), (0.11, 0.5935),
                             (0.08, 0.6115), (0.05, 0.6315), (0.02, 0.6485), (-0.01, 0.6655), (-0.04, 0.679),
                             (-0.1, 0.7065), (-0.15, 0.7205), (-0.2, 0.7305), (-0.25, 0.737), (-0.3, 0.7425),
                             (-0.35, 0.7465), (-0.4, 0.7495), (-0.45, 0.752), (-0.5, 0.754), (-0.567, 0.756),
                             (-0.5665, 0.74), (-0.561, 0.71), (-0.555, 0.68), (-0.5485, 0.65), (-0.5425, 0.62),
                             (-0.5365, 0.59), (-0.531, 0.56), (-0.5265, 0.53), (-0.52, 0.5), (-0.515, 0.47),
                             (-0.513, 0.44), (-0.511, 0.4095)], True),
    'rear_glass': ('side', [(-1.150, 0.4275), (-1.12, 0.4265), (-1.04, 0.4245), (-0.96, 0.4225), (-0.88, 0.42),
                            (-0.8, 0.418), (-0.72, 0.4155), (-0.64, 0.414), (-0.610, 0.4135), (-0.6115, 0.45),
                            (-0.6135, 0.48), (-0.617, 0.51), (-0.6205, 0.54), (-0.6245, 0.57), (-0.628, 0.6),
                            (-0.6315, 0.63), (-0.635, 0.66), (-0.638, 0.69), (-0.6415, 0.72), (-0.6455, 0.759),
                            (-0.66, 0.7595), (-0.76, 0.7595), (-0.86, 0.758), (-0.91, 0.7575), (-0.96, 0.756),
                            (-1.01, 0.754), (-1.06, 0.7525), (-1.11, 0.75), (-1.165, 0.748), (-1.1645, 0.72),
                            (-1.1645, 0.69), (-1.162, 0.63), (-1.1585, 0.57), (-1.155, 0.51), (-1.152, 0.45),
                            (-1.150, 0.4275)], True),
    'quarter_light': ('side', [(-1.455, 0.4345), (-1.36, 0.4325), (-1.28, 0.431), (-1.2, 0.4285), (-1.176, 0.428),
                               (-1.1775, 0.45), (-1.181, 0.51), (-1.1855, 0.57), (-1.188, 0.63), (-1.1905, 0.69),
                               (-1.191, 0.72), (-1.195, 0.735), (-1.207, 0.72), (-1.2495, 0.69), (-1.276, 0.66),
                               (-1.3095, 0.63), (-1.3355, 0.6), (-1.369, 0.57), (-1.3925, 0.54), (-1.424, 0.51),
                               (-1.4425, 0.48), (-1.4515, 0.45), (-1.455, 0.4345)], True),
    # The windscreen's glass, read off the colours seen from above: from the middle of its upper edge out, round
    # its upper corner and down its side to its lower corner, (x, z) = (0.733, 0.548); and its lower edge from the
    # middle out to that corner, which is the bonnet's rear edge as well: this source has no cowl between the two.
    # Four seams cross in that corner, and each runs on a little past it, so that every two of them do cross.
    'screen_upper': ('top', [(-0.02, -0.0255), (0.02, -0.0255), (0.07, -0.023), (0.12, -0.024), (0.17, -0.0255),
                             (0.22, -0.0275), (0.27, -0.0315), (0.32, -0.037), (0.37, -0.043), (0.42, -0.0515),
                             (0.47, -0.0645), (0.50, -0.066), (0.525, -0.055), (0.541, -0.03), (0.5545, 0.01),
                             (0.567, 0.05), (0.582, 0.09), (0.595, 0.13), (0.6085, 0.17), (0.622, 0.21),
                             (0.636, 0.25), (0.65, 0.29), (0.6675, 0.33), (0.676, 0.37), (0.6885, 0.41),
                             (0.7025, 0.45), (0.7155, 0.49), (0.729, 0.53), (0.733, 0.548), (0.737, 0.566)]),
    'screen_lower': ('top', [(-0.02, 0.711), (0.02, 0.711), (0.07, 0.71), (0.12, 0.709), (0.17, 0.7065),
                             (0.22, 0.703), (0.27, 0.699), (0.32, 0.6925), (0.37, 0.6865), (0.42, 0.677),
                             (0.47, 0.6665), (0.52, 0.6515), (0.57, 0.6365), (0.62, 0.618), (0.67, 0.5975),
                             (0.72, 0.5635), (0.733, 0.548), (0.745, 0.534)]),
    # The foot of the A-pillar, from the top of the door's shut line in to the windscreen's lower corner: the
    # wing's rear upper edge. PLACED, not measured: neither the height nor the texture has a line there.
    'pillar_foot': ('top', [(0.752, 0.4875), (0.743, 0.52), (0.733, 0.548), (0.727, 0.566)]),
    # The bonnet's shut line on the wing's top, a groove 0.3-0.6 mm deep, followed from the windscreen's corner
    # forwards to the headlamp's upper edge, which it runs past.
    'bonnet_side': ('top', [(0.7325, 0.52), (0.733, 0.548), (0.7335, 0.59), (0.733, 0.64), (0.734, 0.70), (0.7335, 0.76),
                            (0.733, 0.82), (0.7325, 0.88), (0.731, 0.94), (0.729, 1.0), (0.727, 1.06),
                            (0.725, 1.12), (0.7225, 1.18), (0.7185, 1.24), (0.714, 1.3), (0.71, 1.36),
                            (0.705, 1.42), (0.696, 1.48), (0.6865, 1.54), (0.683, 1.6), (0.679, 1.66)]),
    # The roof's rear edge over the rear screen, the screen's side and its lower edge, read off the colours seen
    # from above. The three end on the screen's corners, (0.494, -1.311) and (0.664, -1.759). The lower edge is
    # the boot lid's front edge as well: the source has no panel between the two.
    'roof_rear': ('top', [(-0.02, -1.3585), (0.02, -1.3585), (0.07, -1.358), (0.12, -1.357), (0.17, -1.356),
                          (0.22, -1.3535), (0.27, -1.3515), (0.32, -1.3485), (0.37, -1.3435), (0.42, -1.3335),
                          (0.47, -1.3185), (0.494, -1.311)]),
    'rscreen_side': ('top', [(0.494, -1.311), (0.5125, -1.33), (0.527, -1.36), (0.535, -1.39), (0.548, -1.42),
                             (0.56, -1.45), (0.572, -1.48), (0.5825, -1.51), (0.594, -1.54), (0.604, -1.57),
                             (0.613, -1.6), (0.624, -1.63), (0.6335, -1.66), (0.642, -1.69), (0.6485, -1.72),
                             (0.659, -1.75), (0.664, -1.759)]),
    'rscreen_low': ('top', [(0.664, -1.759), (0.62, -1.785), (0.57, -1.809), (0.52, -1.8265), (0.47, -1.8385),
                            (0.42, -1.851), (0.37, -1.86), (0.32, -1.8665), (0.27, -1.872), (0.22, -1.877),
                            (0.17, -1.8805), (0.12, -1.881), (0.07, -1.884), (0.02, -1.883), (-0.02, -1.883)]),
    # Where the roof ends over the C-pillar, from the end of the roof's edge over the rear door to the rear
    # screen's upper corner. PLACED, not measured: the source has no seam there (a car's roof is joined to its
    # sides along the rails), and it only divides what is cast from above from what is cast with the rear wing.
    'cpillar_top': ('top', [(0.541, -1.12), (0.528, -1.19), (0.510, -1.26), (0.494, -1.311)]),
    # The boot lid's side seam, a groove 0.4-0.7 mm deep on the deck, followed from the rear screen's lower corner
    # back to z = -1.96. Behind that the wing's end plate stands on it: PLACED straight on under the plate and
    # round the lid's rear corner to the seam on the rear face. That one is a groove (0.5-0.9 mm, followed) from
    # y = 0.44 down to the tail lamps' upper edge, where the three end on one point; over that, PLACED straight
    # in space up to the end of the lip the lid's top ends in, beside the end plate's foot (`lid_corner`).
    'lid_side': ('top', [(0.664, -1.759), (0.665, -1.78), (0.6665, -1.8), (0.666, -1.82), (0.6645, -1.84),
                         (0.6645, -1.86), (0.664, -1.88), (0.664, -1.9), (0.662, -1.92), (0.66, -1.94),
                         (0.6605, -1.96), (0.66, -2.05), (0.66, -2.15), (0.66, -2.26)]),
    'lid_rear_side': (REAR_VIEW, [(0.6055, 0.44), (0.6035, 0.43), (0.601, 0.42), (0.5995, 0.41),
                                  (0.599, 0.4), (0.599, 0.39), (0.598, 0.38), (0.5965, 0.37), (0.596, 0.36),
                                  (0.5955, 0.3445)]),
    # The crest the lid's top ends in at the rear, between the wing's end plates: the upper edge of the lip that
    # the slab under the wing ends in, 5 to 7 mm under its top, read off the heights seen from behind every 4 mm
    # (the first height that is the lip's own and not the rear screen's, and 3 mm under that: a line nearer the
    # top went over it between the points). Under it the lip's face stands upright for a centimetre and then
    # leans in under the slab, 4 to 6 cm, to the line where the lid's own rear face begins (`lip_root`: the
    # deepest height on each upright line, read off the same heights). On the textured source that line is the
    # joint between the wing's base and the lid. The lid's face comes out to meet it over a rounded shoulder, 1
    # to 3 cm proud of the root, whose lower end is `lip_shoulder` (where the height stops rising).
    # The lip can be read to 2 cm inside the end plate (s = 0.572, x = 0.596; in this view the corner is
    # unrolled); the three lines run on level from there to the top of the rear face's side seam (s = 0.6055),
    # inside the plate's foot, as the source's lip runs on to the plate.
    'lip': (REAR_VIEW, [(-0.02, 0.521), (0.0, 0.521), (0.1, 0.521), (0.2, 0.521), (0.3, 0.521), (0.4, 0.517),
                        (0.5, 0.513), (0.5423, 0.5125), (0.5563, 0.5115), (0.572, 0.509), (0.6055, 0.509)]),
    'lip_root': (REAR_VIEW, [(-0.02, 0.464), (0.0, 0.464), (0.2, 0.464), (0.3, 0.464),
                             (0.4, 0.462), (0.5, 0.456), (0.5423, 0.452), (0.572, 0.452), (0.6055, 0.452)]),
    'lip_shoulder': (REAR_VIEW, [(-0.02, 0.454), (0.0, 0.454), (0.2, 0.454),
                                 (0.3, 0.450), (0.4, 0.448), (0.5, 0.444), (0.5423, 0.439), (0.572, 0.438),
                                 (0.6055, 0.44)]),
    # The tail lamps, unrolled round the rear corner: two units a side, the inner one on the boot lid and the outer
    # one on the body, which wraps the corner. Their upper edge is a groove 1-1.5 mm deep, followed from the
    # recess between the lamps out to the lid's seam; from there round the outer unit's end on the corner and back
    # along its lower edge to the groove under it (followed, the end's rounding read off a map); the lower edge of
    # both from the recess out; and the inner unit's inner end, which the texture has 2 cm outside the recess's
    # side, with a black strip between the two.
    'tlamp_top': (REAR_VIEW, [(0.283, 0.328), (0.295, 0.342), (0.31, 0.3515), (0.34, 0.3515), (0.37, 0.3505),
                              (0.4, 0.35), (0.43, 0.35), (0.46, 0.349), (0.49, 0.349), (0.52, 0.3485),
                              (0.55, 0.347), (0.58, 0.3455), (0.5955, 0.3445)]),
    'tlamp_outer': (REAR_VIEW, [(0.5955, 0.3445), (0.61, 0.3435), (0.64, 0.3415), (0.67, 0.338), (0.70, 0.3315),
                                (0.73, 0.318), (0.755, 0.295), (0.768, 0.275), (0.772, 0.258), (0.770, 0.235),
                                (0.7625, 0.218), (0.7525, 0.208), (0.7393, 0.2005), (0.7194, 0.199),
                                (0.6996, 0.196), (0.6797, 0.1935), (0.6735, 0.1927)]),
    'tlamp_low': (REAR_VIEW, [(0.2735, 0.181), (0.305, 0.175), (0.31, 0.175), (0.38, 0.178), (0.447, 0.181),
                              (0.52, 0.185), (0.60, 0.1896), (0.64, 0.1905), (0.6599, 0.191), (0.6735, 0.1927)]),
    'tlamp_inner': (REAR_VIEW, [(0.305, 0.365), (0.305, 0.30), (0.305, 0.24), (0.305, 0.16)]),
    # The boot lid's edge on the rear face: the groove between the two lamp units and on down under them to the
    # bumper (followed), and the groove under the outer unit where the panel under it ends against the quarter
    # panel, from the lamp's lower edge down (followed).
    'lid_edge': (REAR_VIEW, [(0.451, 0.365), (0.4505, 0.33), (0.4505, 0.31), (0.4495, 0.29), (0.4495, 0.27),
                             (0.4485, 0.25), (0.4465, 0.23), (0.445, 0.21), (0.4435, 0.19), (0.4395, 0.18),
                             (0.439, 0.17), (0.4375, 0.16), (0.436, 0.15), (0.436, 0.14), (0.436, 0.12)]),
    'under_outer': (REAR_VIEW, [(0.6735, 0.1927), (0.6735, 0.18), (0.674, 0.17), (0.675, 0.16), (0.676, 0.15),
                                (0.6765, 0.14), (0.677, 0.12)]),
    # The groove along the rear bumper's upper edge (1-2 mm, followed): the lid's lower edge from the middle out,
    # and on under the outer lamp, round the corner and along the flank to the rear arch's lip. And the whole of
    # it from the right arch to the left, as the bumper takes it: the bumper is cast whole, for the notch that only
    # its left half has.
    'lid_low': (REAR_VIEW, [(-0.02, 0.13)] + _REAR_TOP[:5] + [(0.45, 0.132)]),
    'rear_bumper_top': (REAR_VIEW, _REAR_TOP[4:]),
    'rear_top_all': (REAR_VIEW, both(_REAR_TOP)),
    # The recess between the tail lamps that the rear number plate stands in, black on this source: a brink 4-9 cm
    # deep along its upper edge and its side and 2-7 cm along its lower edge, followed as the place the height
    # steps most.
    'recess_top': (REAR_VIEW, [(-0.02, 0.3295), (0.0, 0.3295), (0.13, 0.3295), (0.26, 0.3295), (0.283, 0.328)]),
    'recess_side': (REAR_VIEW, [(0.283, 0.328), (0.2865, 0.318), (0.2855, 0.31), (0.2845, 0.29), (0.283, 0.27),
                                (0.281, 0.25), (0.2795, 0.23), (0.2775, 0.21), (0.275, 0.19), (0.2735, 0.181)],
                    True),
    'recess_low': (REAR_VIEW, [(0.2735, 0.181), (0.26, 0.178), (0.22, 0.168), (0.18, 0.162), (0.14, 0.1535),
                               (0.0, 0.1535), (-0.02, 0.1535)], True),
    # What the texture has in the tail lamps, each all round, read off the colours seen from behind: a darker
    # square in the inner unit, and low in the outer unit the small reversing lamp with rounded corners, 5.8 by 5.2 cm.
    # (The lenses' own outlines and the amber end's follow the literal, drawn from the units' seams.)
    'tl_square': (REAR_VIEW, [(0.32, 0.20), (0.385, 0.20), (0.385, 0.30), (0.32, 0.30), (0.32, 0.20)], True),
    'tl_clear': (REAR_VIEW, filleted([(0.467, 0.214), (0.525, 0.214), (0.525, 0.266), (0.467, 0.266)], 0.018), True),
    # The rear bumper's lower edge, 7 mm above its brink (followed as the place the height steps most): level
    # across the car, with a notch for the two tail pipes in its left half only, and from s = 0.71 out the upper
    # edge of the spat that hangs under the bumper's corner and stands 3 cm proud of it (the line lies at the foot
    # of that step, on the bumper's face). From the right arch to the left.
    'rear_low_all': (REAR_BUMPER_VIEW, [(-a, b) for a, b in (_REAR_LOW + _SPAT_TOP)[:0:-1]]
                     + _REAR_LOW + _NOTCH + _SPAT_TOP, True),
    # The spat under the rear bumper's corner: its upper edge (the same line), its inner end and its lower edge,
    # 7 mm above its brink (followed); it ends on the arch's lip. Its inner end is a blunt face 3.5 cm high (the
    # source steps from the bumper's face to the spat's within a centimetre, at s = 0.7065 to 0.72): the spat ends
    # 12 mm outside that brink, on its own face, with its edge rolled down to the bumper's. On the brink itself
    # the rim took heights between the two and from under the car, a fold with needles 30 cm long.
    'spat_top': (REAR_BUMPER_VIEW, [(0.7185, -0.1447)] + _SPAT_TOP[4:]),
    'spat_in': (REAR_BUMPER_VIEW, [(0.7185, -0.1447), (0.7185, -0.158), (0.723, -0.17), (0.734, -0.1853)]),
    'spat_low': (REAR_BUMPER_VIEW, [(0.734, -0.1853), (0.78, -0.193), (0.82, -0.2055), (0.86, -0.22),
                                    (0.90, -0.2295), (0.94, -0.2405), (0.98, -0.248), (1.02, -0.2555),
                                    (1.06, -0.2625), (1.10, -0.269), (1.14, -0.2755), (1.18, -0.281),
                                    (1.2205, -0.286)]),
    # The bonnet's front edge, a groove 1-2.5 mm deep, followed unrolled round the front corner: level over the
    # grille from the middle out, then up and along the headlamp's upper edge to past the bonnet's shut line.
    'bonnet_front': (NOSE_VIEW, [(-0.02, 0.1735), (0.02, 0.1735), (0.06, 0.1735), (0.1, 0.1735), (0.14, 0.1735),
                                 (0.18, 0.1745), (0.22, 0.1745), (0.26, 0.1755), (0.3, 0.176), (0.34, 0.1765),
                                 (0.375, 0.186), (0.41, 0.189), (0.44, 0.1915), (0.47, 0.194), (0.5, 0.1955),
                                 (0.53, 0.1965), (0.56, 0.197), (0.59, 0.1975), (0.62, 0.1975), (0.65, 0.197),
                                 (0.67, 0.198), (0.69, 0.194)]),
    # The headlamp unit's outer part, as the wing takes it: along its upper edge from inside the bonnet's shut
    # line out, round its tip on the flank and down to the bumper (the groove followed, the tip read off the
    # colours as the amber's edge).
    'lamp_outer': (NOSE_VIEW, [(0.62, 0.1975), (0.65, 0.197), (0.67, 0.198), (0.69, 0.194), (0.71, 0.189),
                               (0.73, 0.1835), (0.75, 0.176), (0.77, 0.165), (0.79, 0.151), (0.80, 0.1405),
                               (0.8075, 0.13), (0.8125, 0.12), (0.816, 0.11), (0.818, 0.10), (0.818, 0.09),
                               (0.8155, 0.08), (0.813, 0.072), (0.812, 0.06)]),
    # Its inner end, a groove from the bumper up to the bonnet's front edge (followed).
    'lamp_in': (NOSE_VIEW, [(0.357, 0.060), (0.3585, 0.09), (0.359, 0.106), (0.3625, 0.122), (0.3655, 0.138),
                            (0.3675, 0.154), (0.370, 0.170), (0.374, 0.190), (0.376, 0.20)]),
    # The front bumper's upper edge: the groove under the headlamp (1-2 mm, followed) from the lamp's inner end
    # out to its tip, and on along the flank as the seam under the wing (0.3-0.9 mm, followed to 0.94 and run on
    # level to the arch's lip).
    'bumper_brow': (NOSE_VIEW, [(0.33, 0.073), (0.38, 0.0725), (0.50, 0.0715), (0.60, 0.071), (0.70, 0.0715),
                                (0.80, 0.072), (0.84, 0.069), (0.94, 0.069), (0.9647, 0.069)]),
    # The headlamp's two lenses, each all round: the clear lamp and the amber indicator on the corner, divided by
    # the line the texture has between them (read off the colours).
    'lamp_main': (NOSE_VIEW, [(0.3585, 0.0725), (0.38, 0.0725), (0.50, 0.0715), (0.60, 0.071), (0.633, 0.0712),
                              (0.633, 0.085), (0.6335, 0.10), (0.636, 0.12), (0.6385, 0.13), (0.642, 0.15),
                              (0.6485, 0.17), (0.6535, 0.18), (0.66, 0.197), (0.65, 0.197), (0.62, 0.1975),
                              (0.59, 0.1975), (0.56, 0.197), (0.53, 0.1965), (0.5, 0.1955), (0.47, 0.194),
                              (0.44, 0.1915), (0.41, 0.189), (0.395, 0.188), (0.38, 0.183), (0.372, 0.172),
                              (0.3675, 0.154), (0.3655, 0.138), (0.3625, 0.122), (0.359, 0.106), (0.3585, 0.09),
                              (0.3585, 0.0725)], True),
    'lamp_corner': (NOSE_VIEW, [(0.633, 0.0712), (0.70, 0.0715), (0.80, 0.072), (0.813, 0.072), (0.8155, 0.08),
                                (0.818, 0.09), (0.818, 0.10), (0.816, 0.11), (0.8125, 0.12), (0.8075, 0.13),
                                (0.80, 0.1405), (0.79, 0.151), (0.77, 0.165), (0.75, 0.176), (0.73, 0.1835),
                                (0.71, 0.189), (0.69, 0.194), (0.67, 0.198), (0.66, 0.197), (0.6535, 0.18),
                                (0.6485, 0.17), (0.642, 0.15), (0.6385, 0.13), (0.636, 0.12), (0.6335, 0.10),
                                (0.633, 0.085), (0.633, 0.0712)], True),
    # The grille's opening between the lamps, in the bumper's own surface: a brink 3-5 cm deep, from the middle of
    # its upper edge out, down its slanted end and back along its lower edge. Followed, and then DRAWN as the clean
    # slot it is on the texture: through what was followed or up to 1 mm outside it, on the bumper's face (a line
    # inside the opening lies on the roll into it, and the bumper's rim goes in and out there): an upper edge that
    # rises 4 mm outwards, an end that slants and bows out, a level lower edge, and both corners rounded to 12 mm.
    'grille': (FRONT_VIEW, filleted([(-0.02, 0.147), (0.0, 0.147), (0.08, 0.147), (0.16, 0.1475), (0.24, 0.149),
                                     (0.331, 0.1518), (0.330, 0.136), (0.327, 0.125), (0.3235, 0.115), (0.317, 0.105),
                                     (0.307, 0.095), (0.2985, 0.085), (0.286, 0.069), (0.0, 0.069), (-0.02, 0.069)],
                                    [0, 0, 0, 0, 0, 0.012, 0, 0, 0, 0, 0, 0, 0.012, 0, 0], closed=False), True),
    # The large air intake in the middle of the front bumper, a brink 5-7 cm deep, followed: from the middle of
    # its lower edge out, up its end and back along its upper edge (which the number plate hides inside
    # s = 0.18: run on straight there).
    'intake_edge': (FRONT_VIEW, [(-0.02, -0.223), (0.0, -0.223), (0.06, -0.2225), (0.14, -0.222), (0.22, -0.222),
                                 (0.26, -0.2175), (0.30, -0.2165), (0.34, -0.214), (0.3585, -0.2), (0.374, -0.18),
                                 (0.3765, -0.16), (0.378, -0.14), (0.379, -0.12), (0.3795, -0.1), (0.3795, -0.08),
                                 (0.3795, -0.06), (0.3775, -0.04), (0.372, -0.026), (0.36, -0.0215),
                                 (0.34, -0.0195), (0.32, -0.019), (0.30, -0.022), (0.26, -0.023), (0.20, -0.0225),
                                 (0.0, -0.0225), (-0.02, -0.0225)], True),
    # The intake beside it and the slot under that, each all round: brinks, followed, and then DRAWN as the clean
    # shapes they are on the texture, likewise through what was followed or just outside it: the intake has
    # straight ends, an upper edge that falls outwards and a lower one that rises outwards in a gentle curve, with
    # rounded corners; the slot is a rounded rectangle.
    'side_intake': (FRONT_VIEW, filleted([(0.459, -0.2035), (0.50, -0.2025), (0.54, -0.199), (0.58, -0.1935),
                                          (0.62, -0.1875), (0.65, -0.181), (0.688, -0.171), (0.6875, -0.0345),
                                          (0.459, -0.022)], [0.014, 0, 0, 0, 0, 0, 0.02, 0.014, 0.02]), True),
    'slot': (FRONT_VIEW, filleted([(0.3835, -0.3225), (0.5975, -0.3235), (0.5975, -0.2735), (0.3835, -0.2695)], 0.015),
             True),
    # The front bumper's lower edge, 7 mm above the underside of its lip (y = -0.356 all round, followed).
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.349), (0.0, -0.349), (0.3, -0.349), (0.6, -0.349), (0.9, -0.349),
                                (0.9815, -0.349)]),
    # The fold along the bumper over its lip, where the face that leans out over the lip starts (the place the
    # section's slope changes most, read off sections 5 cm apart: y = -0.264 to s = 0.35, -0.27 to -0.28 from
    # 0.6 out; over the slot, whose upper edge lies on it, PLACED 8 mm above that edge). No seam on the car:
    # the step over the lip of the bumper's own model is laid along it.
    'lip_crease': (FRONT_VIEW, [(-0.02, -0.264), (0.0, -0.264), (0.35, -0.264), (0.40, -0.262), (0.58, -0.264),
                                (0.62, -0.270), (0.70, -0.274), (0.85, -0.28), (0.9815, -0.28)]),
    # The arches' openings: the crest of the lip round each, from blender/cast_wheel.py. Each is in parts that end
    # on the seams that reach the lip, on the same points as those (a seam run on past the lip falls into the
    # arch): the bumper's part down its end, the wing's or quarter panel's part over the wheel, and at the rear
    # the spat's end under the bumper's.
    'arch_front_lip': ('side', [(1.3897, -0.349), (1.3895, -0.28)]),
    'arch_front_low': ('side', [(1.3895, -0.28), (1.389, -0.241), (1.384, -0.187), (1.375, -0.135),
                                (1.362, -0.085), (1.343, -0.036), (1.317, 0.008), (1.284, 0.047),
                                (1.2565, 0.069)]),
    'arch_front': ('side', [(1.2565, 0.069), (1.244, 0.079), (1.200, 0.104), (1.156, 0.124), (1.110, 0.139),
                            (1.064, 0.150), (1.016, 0.155), (0.969, 0.151), (0.922, 0.142), (0.876, 0.129),
                            (0.832, 0.110), (0.791, 0.085), (0.751, 0.057), (0.718, 0.021), (0.690, -0.020),
                            (0.666, -0.064), (0.6645, -0.076)]),
    'arch_rear': ('side', [(-1.1435, -0.1955), (-1.145, -0.147), (-1.157, -0.097),
                           (-1.175, -0.050), (-1.199, -0.005), (-1.230, 0.035), (-1.267, 0.069), (-1.308, 0.097),
                           (-1.354, 0.118), (-1.400, 0.133), (-1.448, 0.141), (-1.496, 0.144), (-1.543, 0.141),
                           (-1.590, 0.134), (-1.637, 0.121), (-1.679, 0.103)]),
    'arch_rear_low': ('side', [(-1.679, 0.103), (-1.721, 0.075), (-1.757, 0.042), (-1.789, 0.006),
                               (-1.814, -0.035), (-1.832, -0.080), (-1.842, -0.127), (-1.8535, -0.172)]),
    'arch_spat': ('side', [(-1.8535, -0.172), (-1.857, -0.222), (-1.858, -0.286)]),
    # The block the side skirt ends in behind the front wheel, which stands 3 cm proud of the wing: its upper
    # edge back from the arch's lip and its rear edge down to the sill, brinks, followed.
    'block': ('side', [(0.6645, -0.076), (0.65, -0.076), (0.62, -0.0765), (0.612, -0.082), (0.6065, -0.10),
                       (0.601, -0.12), (0.593, -0.14), (0.584, -0.16), (0.5785, -0.18), (0.5715, -0.20),
                       (0.565, -0.22), (0.560, -0.238), (0.555, -0.262)], True),
    # The side skirt's ends on the arches' lips, and its lower edge, 7 mm above its brink (read off sections).
    'skirt_front': ('side', [(0.6645, -0.076), (0.660, -0.114), (0.650, -0.163), (0.643, -0.213), (0.640, -0.28),
                             (0.640, -0.346)]),
    'skirt_rear': ('side', [(-1.1435, -0.1955), (-1.146, -0.249), (-1.1475, -0.305)]),
    'skirt_low': ('side', [(-1.1475, -0.305), (-1.0, -0.308), (-0.3, -0.328), (0.4, -0.338), (0.640, -0.346)]),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The door handles in their pockets, seen from the side.
    'handle_front': ('side', [(-0.51, 0.24), (-0.27, 0.24), (-0.27, 0.345), (-0.51, 0.345), (-0.51, 0.24)]),
    'handle_rear': ('side', [(-1.40, 0.265), (-1.16, 0.265), (-1.16, 0.37), (-1.40, 0.37), (-1.40, 0.265)]),
    # The door mirror and the black foot it stands on, in the front corner of the door's glass.
    'mirror': ('side', [(0.18, 0.355), (0.49, 0.355), (0.49, 0.55), (0.18, 0.55), (0.18, 0.355)]),
    # The small scoop on the bonnet, which only the car's right half has (a duct 2 cm deep, 12 cm wide): the
    # bonnet's surface is carried on even under it, on both halves, and the duct is a hole in the bonnet with a
    # ramp in it (`scoop_hole`).
    'scoop': ('top', [(0.49, 1.04), (0.64, 1.04), (0.64, 1.21), (0.49, 1.21), (0.49, 1.04)]),
    # The indicator repeater on the wing.
    'repeater': ('side', [(0.61, 0.085), (0.71, 0.085), (0.71, 0.145), (0.61, 0.145), (0.61, 0.085)]),
    # The wipers along the windscreen's foot, seen from the front.
    'wipers': ('front', [(-0.02, 0.30), (0.76, 0.30), (0.76, 0.50), (-0.02, 0.50), (-0.02, 0.30)]),
    # The front number plate, which stands on the bumper over the intake's upper edge: the grille's panel is
    # cast without it.
    'front_plate': (FRONT_VIEW, [(-0.02, -0.175), (0.195, -0.175), (0.195, 0.035), (-0.02, 0.035), (-0.02, -0.175)]),
    # The rear number plate, whose foot stands on the recess's lower brink, as proud as the lid's face under it.
    'rear_plate': (REAR_VIEW, [(-0.02, 0.1545), (0.19, 0.1545), (0.19, 0.34), (-0.02, 0.34), (-0.02, 0.1545)]),
    # The footprint of the wing's end plate on the quarter panel, seen from above: the quarter's top is carried on
    # under it from the top beside it, and the plate's foot is sunk in that.
    'plate_foot': ('top', [(0.62, -1.945), (0.685, -1.945), (0.685, -2.30), (0.62, -2.30), (0.62, -1.945)]),
}

# The tail lamps' lenses, DRAWN from the units' seams as the texture has them seen from behind: each unit has a
# black gasket all round its lens, 5 mm wide along its upper edge, 12 mm along its lower one and 7 mm at its ends
# (which makes the black divider between the two units 14 mm), and 3 mm against the black strip beside the
# recess. The outer lens is red with an amber end on the corner, and the line between the two bulges 2 cm towards
# the car's middle at half height.
_low, _outer, _top, _edge = (MEASURED[name][1] for name in ('tlamp_low', 'tlamp_outer', 'tlamp_top', 'lid_edge'))
_edge = [p for p in _edge if 0.195 < p[1] < 0.34]  # the seam between the units, downwards, between their corners:
_UNDER, _OVER = (0.44, 0.181), (0.4507, 0.349)  # where it meets the lamps' lower seam, and their upper one


def _gasket(normal, middle):
    if normal[0] < -0.9 and middle[0] < 0.31:
        return 0.003
    return 0.007 + 0.005 * min(normal[1], 0)**2 - 0.002 * max(normal[1], 0)**2


# (Without the seams' points within 2 cm of a corner: an edge shorter than it is moved turns over.)
_lens = shrunk([_UNDER] + [p for p in _low if p[0] > 0.46] + _outer[::-1][1:] + [p for p in _top[::-1][1:] if p[0] > 0.47]
               + [_OVER] + _edge + [_UNDER], _gasket)
_red, _amber, _line = parted(_lens, lambda y: 0.655 - 0.020 * np.clip(1 - ((y - 0.266) / 0.075)**2, 0, None))
MEASURED.update({
    'tl_inner_lens': (REAR_VIEW, shrunk([(0.305, 0.175)] + [p for p in _low if 0.325 < p[0] < 0.42] + [_UNDER] + _edge[::-1]
                                        + [_OVER] + [p for p in _top[::-1] if 0.325 < p[0] < 0.43]
                                        + [(0.305, 0.3483), (0.305, 0.175)], _gasket), True),
    'tl_red_edge': (REAR_VIEW, _red, True), 'tl_amber_edge': (REAR_VIEW, _amber, True), 'tl_divide': (REAR_VIEW, _line, True),
    # The headlamps' lenses: the texture has a thin dark rim round each unit and a dark divider between the clear
    # lens and the amber corner, 5 mm each.
    **{name + '_lens': (NOSE_VIEW, shrunk(MEASURED[name][1], lambda normal, middle: 0.0025 if abs(normal[0]) > 0.7
                                          and 0.63 < middle[0] < 0.662 else 0.005), True)
       for name in ('lamp_main', 'lamp_corner')}})
# The outlines that keep their own points (see drawn() below): those drawn here and not followed, and the air
# intake's, which was followed a point every few centimetres.
# The bonnet's duct: its own outline, DRAWN 2 mm outside its brink and given here on the left half, where the
# bonnet is even (the panel is mirrored, which gives the right half its hole): a ramp from the bonnet's surface at its front
# edge (z = 1.185) down to 2.2 cm under it at its rear edge (z = 1.075), between x = 0.505 and 0.625.
MEASURED['scoop_hole'] = ('top', filleted([(0.503, 1.073), (0.627, 1.073), (0.627, 1.187), (0.503, 1.187)], 0.008), True)
DRAWN = ('scoop_hole', 'grille', 'intake_edge', 'side_intake', 'slot', 'tl_clear', 'tl_inner_lens', 'tl_red_edge', 'tl_amber_edge',
         'tl_divide', 'lamp_main_lens', 'lamp_corner_lens')

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
CAR = np.column_stack([source.co[:, 0], source.co[:, 2], -source.co[:, 1]])  # the source's points as car (x, y, z)
# The same without the rear wing, which stands on a slab across the boot lid's rear part: its blade is left out
# (every triangle wholly above y = 0.535 behind z = -1.99), but for what stands in the columns over the end plates
# and the strut under its middle. That is pressed down onto the lid, the blade's top with it, which closes the
# holes the plates and the strut would leave: the plates, which stand on the lid's seam, to a slope from the
# slab's end to the quarter panel's top, and the strut to the slab's top. The slope lies inside the plate's foot
# (x = 0.632 to 0.674), outside the lip's end (x = 0.648) and on the lid's side of the seam under the foot
# (x = 0.66): the slab runs level into the plate, its lip with it, and the quarter panel is cast without the
# footprint (`plate_foot`), as if no plate stood on it.
# What lies under the wing is cast and measured from this one.
deck = Source.__new__(Source)
_x, _y, _z = np.abs(CAR[:, 0]), CAR[:, 1], CAR[:, 2]
_wing = (_y > 0.535) & (_z < -1.99) & (_x < 0.70)
_out = np.interp(_x, [0.651, 0.658], [0.0, 1.0])
_lid = (1 - _out) * np.interp(_z, [-2.40, -2.36, -2.10, -2.00, -1.98, -1.96],
                              [0.515, 0.515, 0.494, 0.482, 0.464, 0.453]) + _out * 0.441
_lid = np.where(_x < 0.03, np.interp(_z, [-2.40, -2.20], [0.527, 0.509]), _lid)
_foot = (((_x > 0.615) & (_x < 0.695) & (_z < -1.96)) | ((_x < 0.03) & (_z < -2.17) & (_z > -2.38))) & (_y > _lid) \
    & (_z > -2.45)
# Behind the quarter panel's top (z = -2.30) the plate's rear edge overhangs the car's rear face: pressed down to
# the quarter's height it would be a shelf in the air there, so those triangles are left out. Inside the slope
# (x < 0.651) they stay, as the slab's corner out to the lip's end: without them the lid's top dived 2.5 cm from
# the lip's crest there, a dark wedge beside the plate.
_over = (_x > 0.651) & (_x < 0.69) & (_z < -2.30) & (_y > 0.445)
deck.tris = source.tris[~((_wing[source.tris].all(axis=1) & ~_foot[source.tris].all(axis=1)) | _over[source.tris].all(axis=1))]
deck.co = source.co.copy()
deck.co[_foot, 2] = _lid[_foot]
deck.tree = BVHTree.FromPolygons(deck.co.tolist(), deck.tris.tolist())


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm. The
    bumpers are cast from it (as the Sora's): neither side has a detail the other lacks, and taking the lower
    side where they differ most crumples the surface into patches."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


class Own(Source):
    """A source whose height is each side's own: for the rear bumper, whose left half has a notch for the tail
    pipes that its right half lacks. The mean of the two sides would give both halves the notch."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        return self.height(view, uv, side)


class Bare(Even):
    """The front bumper's source without what stands on it: the number plate over the air intake's upper edge and
    the emblem on the grille's lower edge, which the car does not get. Under the plate the height is the bumper's
    just beside it (at s = 0.21) at that height, with the nose's curve across the car as it is just above the
    plate; under the emblem it is the height 6 cm from the middle."""

    def height(self, view, uv, side=1):
        uv = np.atleast_2d(np.asarray(uv, float))
        h = Source.height(self, view, uv, side)
        if view != FRONT_VIEW:
            return h
        s, y, sign = np.abs(uv[:, 0]), uv[:, 1], np.where(uv[:, 0] < 0, -1.0, 1.0)

        def at(first, second, where):
            return Source.height(self, view, np.column_stack([sign[where] * first, np.broadcast_to(second, where.sum())]), side)

        plate = (s < 0.2) & (y > -0.03) & (y < 0.04)
        if plate.any():
            h[plate] = at(0.21, y[plate], plate) + at(s[plate], 0.045, plate) - at(0.21, 0.045, plate)
        emblem = (s < 0.05) & (y > 0.05) & (y < 0.15)
        if emblem.any():
            h[emblem] = at(0.06, y[emblem], emblem)
        return h


# A seam's points follow it within a millimetre. The outlines that lie on a brink or round a hole, where the
# height along them is only noise, are held to their shape in their own view. The windows' edges and the lines the
# panels beside the glass end on are straight or evenly curved on a car: each is the smoothest line within 4 mm of
# what was measured (cast.py's seam(fair=)).
SEAM, BRINKS = 0.001, ('intake_edge', 'grille', 'side_intake', 'slot', 'recess_top', 'recess_side', 'recess_low',
                       'front_glass', 'rear_glass', 'quarter_light', 'block', 'rear_low_all', 'spat_top', 'spat_in',
                       'spat_low', 'tl_square')
FAIR = dict.fromkeys(['belt', 'pillar_edge', 'cant_rail', 'cpillar_edge', 'screen_upper', 'screen_lower', 'roof_rear',
                      'rscreen_side', 'rscreen_low'], 0.004)
seams = {name: seam(deck, line[0], line[1], corners=len(line) > 2, tolerance=0.003 if name in BRINKS else SEAM,
                    fair=FAIR.get(name)) for name, line in MEASURED.items()}
seams.update({name: seam(deck, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
# The lip's three lines end inside the end plate's foot (s = 0.6055), where the slab's corner is cut away under
# the plate and the source has nothing at their height: seen from behind, a ray there goes on 30 cm into the car,
# and the lines' ends lay that far forward (a notch across the slab's corner, and a crumple in the quarter panel
# beside it). Each is put on the source as far as the lip can be read (s = 0.572) and ends at the height it has
# there.
_rear = frame(REAR_VIEW, 1)
for name in ('lip', 'lip_root', 'lip_shoulder'):
    line = seam(deck, REAR_VIEW, MEASURED[name][1][:-1], tolerance=SEAM)
    seams[name] = np.vstack([line, _rear[0](np.array([MEASURED[name][1][-1]]), _rear[1](line[-1:])[1])])


def drawn(name):
    """An outline that was drawn (DRAWN), as a line in space with its own points and more between them, a
    centimetre apart at most, at the source's height evened out along it. seam() takes a point a centimetre whatever
    the outline does between two, which cuts a drawn corner off, and thins a brink's outline to 3 mm."""
    view, uv = MEASURED[name][0], np.asarray(MEASURED[name][1], float)
    counts = [int(np.ceil(np.linalg.norm(b - a) / 0.01)) for a, b in zip(uv, uv[1:])]
    uv = np.vstack([uv[:1]] + [a + (b - a) * np.arange(1, n + 1)[:, None] / n for a, b, n in zip(uv, uv[1:], counts)])
    h = deck.mean_height(view, uv)
    h = np.interp(np.arange(len(h)), np.nonzero(~np.isnan(h))[0], h[~np.isnan(h)])
    k = np.exp(-0.5 * (np.arange(-4, 5) / 1.5)**2)
    return frame(view, 1)[0](uv, np.convolve(np.pad(h, 4, mode='edge'), k / k.sum(), mode='valid'))


seams.update({name: drawn(name) for name in DRAWN})


def on_face(name, view, source, middle=None):
    """Puts a seam that lies on an opening's brink on the face beside the opening. On the brink the source's
    height is the face's at one point and the hole's at the next, and a panel hung on such a seam has a rim that
    goes in and out by centimetres. The seam keeps its place in its view and takes the height of the face 3 mm
    outside it (the higher of the car's two sides); a point that still stands off both its neighbours is put
    between them. Outside is away from `middle`, or for an outline that runs all round its opening (or round half
    of one that is closed on the car's middle) the side the outline turns away from."""
    lift, flat, _ = frame(view, 1)
    uv = flat(seams[name])[0]
    along = np.gradient(uv, axis=0)
    out = np.column_stack([along[:, 1], -along[:, 0]]) / np.linalg.norm(along, axis=1)[:, None]
    if middle is None:
        ahead = np.roll(uv, -1, axis=0)
        out *= np.sign((uv[:, 0] * ahead[:, 1] - ahead[:, 0] * uv[:, 1]).sum())
    else:
        out *= np.sign(((uv - middle) * out).sum(axis=1))[:, None]
    at = uv + 0.003 * out
    h = np.fmax(source.height(view, at), source.height(view, at * [-1, 1]))
    assert not np.isnan(h).any(), f'{name}: no face beside it at {uv[np.isnan(h)]}'
    closed = np.linalg.norm(uv[0] - uv[-1]) < 1e-6
    wide = np.concatenate([h[-2:-1], h, h[1:2]]) if closed else np.concatenate([h[:1], h, h[-1:]])
    seams[name] = lift(uv, np.median([wide[:-2], wide[1:-1], wide[2:]], axis=0))


for name in ('grille', 'intake_edge', 'side_intake', 'slot'):
    on_face(name, FRONT_VIEW, Bare(source))
for name in ('recess_top', 'recess_side', 'recess_low'):
    on_face(name, REAR_VIEW, deck, (0.0, 0.25))
for name in DRAWN:  # as few points as follow each within 0.4 mm, now that the brinks' are on the face
    seams[name] = thinned(seams[name], 0.0004)
# Behind the door mirror, whose foot stands in the front corner of the door's glass, a seam's height is the
# mirror's. There the glass's edge is put as far off the glass as it lies elsewhere (the median), the glass being
# the even sheet (of order 2) through the source inside that edge, where no mirror stands and without what lies
# over 2 mm off it (the frame's own edge); and the A-pillar's
# edge is put on the even line through its own points below and above the foot.
_ring = seams['front_glass']
_z, _y = -_ring[:, 1], _ring[:, 2]
_hidden = (_z > 0.19) & (_y < 0.56)
_grid = np.array([(z, y) for z in np.arange(-0.50, 0.19, 0.02) for y in np.arange(0.42, 0.74, 0.02)])
_grid = _grid[inside(np.column_stack([_z, _y]), _grid)]
_terms = lambda at: np.column_stack([np.ones(len(at)), at[:, 0], at[:, 1], at[:, 0] ** 2, at[:, 0] * at[:, 1],
                                     at[:, 1] ** 2])
_glass = source.height('side', _grid)
for _ in range(4):
    _sheet = np.linalg.lstsq(_terms(_grid), _glass, rcond=None)[0]
    _on = np.abs(_terms(_grid) @ _sheet - _glass) < 0.002
    _grid, _glass = _grid[_on], _glass[_on]
_off = _ring[:, 0] - _terms(np.column_stack([_z, _y])) @ _sheet
print(f'front_glass: the glass is within {1000 * np.abs(_terms(_grid) @ _sheet - _glass).max():.1f} mm of an even '
      f'sheet at {len(_grid)} points; its edge lies {1000 * np.median(_off[~_hidden]):.1f} mm off it, and the '
      f'{_hidden.sum()} points behind the mirror are put there')
_ring[_hidden, 0] -= _off[_hidden] - np.median(_off[~_hidden])
_edge = seams['pillar_edge']
_y = _edge[:, 2]
_hidden = (_y > 0.425) & (_y < 0.565)
_near = ~_hidden & (_y > 0.38) & (_y < 0.70)
_edge[_hidden, 0] = np.polyval(np.polyfit(_y[_near], _edge[_near, 0], 3), _y[_hidden])
# The windscreen has no lower edge to see: it goes down behind the bonnet's rear edge, into the trough the wipers
# lie in. Its glass is cast on down to `screen_tuck`, the line 45 mm under the bonnet's edge as seen from the
# front, which is 7 cm further forward on the glass and 2 cm in under the bonnet. Seen from the front that line
# lies on the bonnet, so its place in space is the glass's own: on the even sheet through the source's glass over
# the wipers (the glass lies within 2 mm of it at 800 points).
_front = frame('front', 1)
_ring = _front[1](np.vstack([seams['screen_upper'], seams['screen_lower'][::-1]]))[0]
_grid = np.array([(x, y) for x in np.arange(-0.60, 0.601, 0.02) for y in np.arange(0.47, 0.76, 0.02)])
_grid = _grid[inside(np.vstack([_ring, _ring[::-1] * [-1, 1]]), _grid)]
_glass = source.height('front', _grid)
_sheet_terms = lambda at: np.column_stack([np.ones(len(at)), at[:, 1], at[:, 1] ** 2, at[:, 1] ** 3, at[:, 0] ** 2,  # noqa: E731
                                     at[:, 0] ** 2 * at[:, 1], at[:, 0] ** 4])
for _ in range(4):
    SCREEN = np.linalg.lstsq(_sheet_terms(_grid), _glass, rcond=None)[0]
    _on = np.abs(_sheet_terms(_grid) @ SCREEN - _glass) < 0.002
    _grid, _glass = _grid[_on], _glass[_on]
print(f'body_screen: the glass is within {1000 * np.abs(_sheet_terms(_grid) @ SCREEN - _glass).max():.1f} mm of an even sheet '
      f'at {len(_grid)} points')


def on_screen(points):
    """Points of the front view (x, y) on the windscreen's even sheet, as Blender's."""
    points = np.atleast_2d(np.asarray(points, float))
    return _front[0](points, _sheet_terms(points) @ SCREEN)


seams['screen_tuck'] = on_screen(_front[1](seams['screen_lower'])[0][::-1] - [0, 0.045])
# Seams that end on one point were each measured in their own view, and each has its height evened out along its
# own line: their ends lie up to a millimetre apart in space, which a panel cast in a third view sees as an edge
# of its own between them, too short to move inwards, and its rim crosses itself. Each such corner is one point:
# the mean of the ends. (A seam, and which end: 0 its first point, -1 its last.)
for corner in ((('door_front', -1), ('belt', -1), ('pillar_edge', 0), ('pillar_foot', 0)),
               (('door_rear', -1), ('belt', 0), ('cpillar_edge', 0)),
               (('pillar_edge', -1), ('cant_rail', 0)),
               (('cant_rail', -1), ('cpillar_edge', -1), ('cpillar_top', 0)),
               (('roof_rear', -1), ('rscreen_side', 0), ('cpillar_top', -1)),
               (('rscreen_side', -1), ('rscreen_low', 0), ('lid_side', 0)),
               (('lip_shoulder', -1), ('lid_rear_side', 0)),
               (('lid_rear_side', -1), ('tlamp_top', -1), ('tlamp_outer', 0)),
               (('tlamp_outer', -1), ('tlamp_low', -1), ('under_outer', 0)),
               (('recess_top', -1), ('recess_side', 0), ('tlamp_top', 0)),
               (('recess_side', -1), ('recess_low', 0), ('tlamp_low', 0)),
               (('bumper_brow', -1), ('arch_front', 0), ('arch_front_low', -1)),
               (('bumper_low', -1), ('arch_front_lip', 0)),
               (('lip_crease', -1), ('arch_front_lip', -1), ('arch_front_low', 0)),
               (('arch_front', -1), ('block', 0), ('skirt_front', 0)),
               (('skirt_front', -1), ('skirt_low', -1)),
               (('skirt_low', 0), ('skirt_rear', -1)),
               (('sill', 0), ('skirt_rear', 0), ('arch_rear', 0)),
               (('arch_rear', -1), ('arch_rear_low', 0), ('rear_bumper_top', -1), ('rear_top_all', -1)),
               (('arch_rear_low', -1), ('arch_spat', 0), ('rear_low_all', -1), ('spat_top', -1)),
               (('arch_spat', -1), ('spat_low', -1)),
               (('spat_top', 0), ('spat_in', 0)),
               (('spat_in', -1), ('spat_low', 0))):
    at = np.mean([seams[name][end] for name, end in corner], axis=0)
    for name, end in corner:
        seams[name][end] = at
# The rear bumper is cast whole: its edges' right ends are the left ones' mirror images, and so is the right
# arch's lip.
for name in ('rear_top_all', 'rear_low_all'):
    seams[name][0] = seams[name][-1] * [-1, 1, 1]
seams['arch_rear_low_R'] = seams['arch_rear_low'] * [-1, 1, 1]
# The boot lid's edge round the lid's rear corner, under the wing's end plate: straight from the end of the seam
# on the deck to the end of the lip. PLACED: the plate stands on it.
seams['lid_roll'] = np.linspace(seams['lid_side'][-1], seams['lip'][-1], 4)
# The quarter panel does not go up to the lip's end with it: under the plate's foot it ends on a line from the
# end of the seam on the deck to the top of the one on the rear face, at the height of its own top, behind the
# foot's inner corner (Blender's x, -z, y). PLACED: the foot stands on it. Up beside the lip it met the lip's own
# end, which runs on into the foot, in a row of wedges, and its corner was a crumple.
seams['foot_cut'] = np.vstack([seams['lid_side'][-1], [(0.634, 2.275, 0.441)], seams['lid_rear_side'][0]])
# The band that has one width on the car, between two seams (cast.py's banded()): the painted A-pillar.
banded(seams, 'the A-pillar', 'pillar_edge', 'screen_upper')
MEASURED.update(WITHOUT)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from the front and above: its left half, from the windscreen forwards and down the nose to its
# front edge over the grille and the lamps. Its rear edge lies against the glass, over the wipers' trough. The
# air duct is a hole in it whose edge is rolled 2 cm in, in black. Only the car's right half has the duct, but
# the bonnet is a half mirrored, so that its rims, and the panels joined to them, are the same on both sides:
# the left half's hole is filled again at the end of this file.
made = panel(source, seams, 'body_bonnet', 'paint', BONNET_VIEW,
             ['~screen_lower', 'bonnet_side', '-bonnet_front', [(0.0, -1.53), (0.0, -0.44)]], mirror=True,
             without=['scoop'], openings=[['scoop_hole']], sunk=0.02, detail=0.02, limit=1000, picture=picture('bonnet'))
# A front wing, unrolled round an axis inside it: from the door's shut line round the foot of the A-pillar, along
# the bonnet's shut line to the headlamp, round the lamp's tip, back along the bumper's seam and over the arch,
# whose lip it ends on with a black edge rolled in, and down behind the block the side skirt ends in.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', 'lamp_outer', 'bumper_brow', '~arch_front', 'block', '-sill'],
              pair=True, without=['repeater'], sunk=0.02, limit=700, picture=picture('wing'))
# A front door, seen from the side. Its skin from the skirt to the belt; over it, in the same part, the black frame
# round its window, from the belt up the A-pillar's edge and along the roof's to the middle of the post between
# the doors, whose edge into the window goes 16 mm in, to the glass; and the glass, one even sheet.
made += panel(source, seams, 'body_door_front', 'paint', 'side', ['sill', 'door_front', '-belt', '-door_mid'],
              pair=True, without=['handle_front', 'mirror'], limit=600, picture=picture('door_front'))
made += panel(source, seams, 'body_door_front', 'black', 'side', ['belt', 'pillar_edge', 'cant_rail', '-door_mid'],
              pair=True, without=['mirror'], openings=[['front_glass']], sunk=0.016, limit=300)
made += panel(source, seams, 'body_door_front', 'glass', 'side', ['front_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=100)
# A rear door, as the front one: its frame reaches back over the rear wing to the C-pillar, with the door's glass
# and the fixed quarter light, and a bar between the two.
made += panel(source, seams, 'body_door_rear', 'paint', 'side', ['sill', 'door_mid', '-belt', '-door_rear'],
              pair=True, without=['handle_rear'], limit=600, picture=picture('door_rear'))
made += panel(source, seams, 'body_door_rear', 'black', 'side', ['belt', 'door_mid', 'cant_rail', '-cpillar_edge'],
              pair=True, openings=[['rear_glass'], ['quarter_light']], sunk=0.016, limit=360)
for glass, limit in (('rear_glass', 80), ('quarter_light', 40)):
    made += panel(source, seams, 'body_door_rear', 'glass', 'side', [glass], pair=True, rolled=False, order=3,
                  limit=limit)
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers and down behind the bonnet's edge.
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_upper', 'screen_tuck', [(0.0, 0.33), (0.0, 0.81)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=300)
# The roof with the A-pillars and the rails over the doors, seen from above: its left half, from the middle of its
# rear edge forwards to the windscreen, round the screen's corner and down its side to the pillar's foot, back up
# the pillar and along the roof's edge beside the doors' black frames, and across the top of the C-pillar to the
# rear screen.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.39), (0.0, 0.0)], '~screen_upper', '-pillar_foot', 'pillar_edge', 'cant_rail', 'cpillar_top',
               '~-roof_rear'], mirror=True, tolerance=0.002, limit=900, picture=picture('roof'))
# The rear screen, seen from above, as the source has it.
made += panel(deck, seams, 'body_backlight', 'glass', 'top',
              ['roof_rear', 'rscreen_side', 'rscreen_low', [(0.0, -1.91), (0.0, -1.33)]], mirror=True, rolled=False,
              limit=240)
# A quarter panel: from the door's rear shut line up the C-pillar's edge beside the door's frame, over the pillar
# and down the rear screen's side, along the boot lid's seam to the rear corner and down the rear face to the tail
# lamp, round the lamp's outer unit, down to the bumper and forwards along it to the arch, over the arch and along
# the skirt.
made += panel(deck, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear', 'cpillar_edge', 'cpillar_top', '~rscreen_side', 'lid_side', 'foot_cut', 'lid_rear_side',
               'tlamp_outer', 'under_outer', 'rear_bumper_top', '~-arch_rear', 'sill'],
              pair=True, without=['plate_foot'], sunk=0.015, limit=1000, picture=picture('quarter'))
# The boot lid's top, seen from behind and above: its left half, from the rear screen back over the slab the wing
# stands on (the wing's base on the source, cast as the lid's own top) to the crest of the lip it ends in.
made += panel(deck, seams, 'body_bootlid', 'paint', BOOT_VIEW,
              ['~-rscreen_low', 'lid_side', 'lid_roll', '-lip', [(0.0, -1.37), (0.0, -0.955)]], mirror=True,
              sunk=0.02, limit=900, picture=picture('bootlid'))
# Its rear face, in the same part, seen from behind: from the shoulder under the lip's root down to the tail lamps
# and the recess between them, on whose brink it ends with its edge 5 cm in.
made += panel(deck, seams, 'body_bootlid', 'paint', REAR_VIEW,
              ['lip_shoulder', 'lid_rear_side', '-tlamp_top', ('-recess_top', 0.002, 0.05, True),
               [(0.0, 0.30), (0.0, 0.50)]], mirror=True, detail=0.02, limit=240)


def creases(points, faces, degrees=20):
    """The edges of a skin across which its faces turn by more than `degrees`: they are drawn sharp, so that a
    flat face is shaded flat up to the fold and not rounded off towards it."""
    points, across = np.asarray(points, float), {}
    for f in faces:
        normal = np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]])
        if np.linalg.norm(normal) > 1e-12:
            for i in range(len(f)):
                across.setdefault(tuple(sorted((int(f[i]), int(f[(i + 1) % len(f)])))), []).append(normal / np.linalg.norm(normal))
    return [edge for edge, n in across.items() if len(n) == 2 and n[0] @ n[1] < np.cos(np.radians(degrees))]


def lip_strip():
    """The lip between the lid's top and its rear face, in the same part: five bands across the car, ruled between
    six lines measured on the source seen from behind (the mean of its two sides): the crest, the foot of the
    upright face 11 mm under it, two lines down the groove under the lip, the root, and the foot of the shoulder
    under it. A cast panel creased across those folds. The lid ends at s = 0.572, on the seam to the quarter
    panel, 3.6 cm inside the wing's end plate, and on the source the lip runs on to the plate's foot: the strip
    does too, to s = 0.605, inside the foot, with the heights it has at the lid's end (the source's own there
    are the plate's). In the groove's middle the source has the high-level brake
    lamp, a pod 33 cm wide that fills the groove out to the lip's face.
    Along each line inside the strip a height that stands off both its neighbours is put between them (the
    source's groove is ragged), the pod and the groove on each side of it apart. The strip's two ends are closed."""
    lift = frame(REAR_VIEW, 1)[0]
    at = np.array([0.0, 0.05, 0.10, 0.155, 0.165, 0.2, 0.3, 0.4, 0.5, 0.5423, 0.572, 0.6055])
    at = np.concatenate([-at[:0:-1], at])
    on_lid = np.abs(at) < 0.58
    crest, root, shoulder = (np.interp(np.abs(at), *np.array(MEASURED[name][1])[1:].T)
                             for name in ('lip', 'lip_root', 'lip_shoulder'))
    foot = crest - 0.011
    rows = [crest, foot, foot + (root - foot) / 3, foot + 2 * (root - foot) / 3, root, shoulder]
    n = len(at)
    uv = np.array([(s, y) for row in rows for s, y in zip(at, row)])
    h = Even(deck).mean_height(REAR_VIEW, uv).reshape(-1, n)
    for row in h[1:-1]:
        for zone in (on_lid & (at < -0.16), np.abs(at) < 0.16, on_lid & (at > 0.16)):
            wide = np.concatenate([row[zone][:1], row[zone], row[zone][-1:]])
            row[zone] = np.median([wide[:-2], wide[1:-1], wide[2:]], axis=0)
    h[:, 0], h[:, -1] = h[:, 1], h[:, -2]
    # Make the centre of the base a shallow pod. Its rolled edge blends into the groove beside it.
    centre = np.abs(at) <= 0.155
    # Match the horizontal stations to the ends of the lens so that the corner bands stay convex.
    stations = np.array([-155, -137, -80, 0, 80, 137, 155]) / 1000
    for j in (1, 2, 3):
        uv.reshape(-1, n, 2)[j, centre, 0] = stations
        h[j, centre] = np.interp(stations, at, h[0]) - 0.002*j
    points = lift(uv, h.ravel())
    quads = {(r, k): (r * n + k, r * n + k + 1, (r + 1) * n + k + 1, (r + 1) * n + k)
             for r in range(len(rows) - 1) for k in range(n - 1)}
    inside = points.mean(axis=0) - (0, 0.3, 0.05)
    paint = solid(points, [q for (r, k), q in quads.items()
                           if r not in (1, 2) or not (centre[k] and centre[k+1])], inside)

    # DSC03980: a thin dark gasket and a rounded high-level brake light. Connect its perimeter
    # directly to the opening, so only the lens lights up and there is no second face beneath it.
    cols = np.flatnonzero(centre)
    edge = [*(n+cols), 2*n+cols[-1], *(3*n+cols[::-1]), 2*n+cols[0]]
    top = [(-146, 8), (-137, 12), (-80, 12), (0, 12), (80, 12), (137, 12), (146, 8), (150, 0)]
    shape = np.array(top + [(-x, -y) for x, y in top]) / 1000
    seal = []
    for scale, depth, band in ((1, 0.003, paint), (0.82, 0.005, seal)):
        offset = shape * [1, scale]
        offset[:, 0] *= 1 - (1 - scale)*0.10
        x, y = offset.T
        z = np.interp(x, at, h[0]) - depth + y*0.13
        ring = np.arange(len(points), len(points) + len(edge))
        points = np.vstack([points, lift(np.column_stack([x, y + foot[n//2] + (root[n//2]-foot[n//2])/3]), z)])
        band.extend(solid(points, [(edge[i-1], edge[i], ring[i], ring[i-1]) for i in range(len(edge))], inside))
        edge = ring
    points = np.vstack([points, points[edge].mean(axis=0)])
    lamp = solid(points, [(edge[i-1], edge[i], len(points)-1) for i in range(len(edge))], inside)
    # Drop the old middle row inside the opening. The strip's end caps still use the original grid.
    used = np.unique(paint + seal + lamp)
    groups = [(np.searchsorted(used, faces).tolist(), colour, lip)
              for faces, colour, lip in ((paint, 'paint', False), (lamp, 'tail', False), (seal, 'dark', True))]
    built('body_bootlid', points[used], groups,
          creases(points[used], [f for faces, _, _ in groups for f in faces]), np.zeros(len(used), bool), True)
    # Each end is closed by a fan from the crest, a piece of its own with its own points and turned outwards as a
    # whole: the section is hollow (the groove), so its triangles one by one would face both ways.
    rows = len(rows)
    ends = points[[r * n + k for k in (0, n - 1) for r in range(rows)]]
    caps = []
    for e, k in enumerate((0, n - 1)):
        fan = [(e * rows, e * rows + r, e * rows + r + 1) for r in range(1, rows - 1)]
        out = sum(np.cross(ends[b] - ends[a], ends[c] - ends[a]) for a, b, c in fan)
        caps += fan if out[0] * at[k] > 0 else [t[::-1] for t in fan]
    return built('body_bootlid', ends, [(caps, 'paint', True)], [], np.ones(len(ends), bool), True)


made.append(lip_strip())
# The lid's lower edge, in the same part, seen from behind: the strip under the recess and the inner lamps, down
# to the bumper.
made += panel(deck, seams, 'body_bootlid', 'paint', REAR_VIEW,
              ['lid_low', '-lid_edge', '-tlamp_low', ('recess_low', 0.002, 0.04, True), [(0.0, 0.17), (0.0, 0.115)]],
              mirror=True, without=['rear_plate'], detail=0.02, limit=120)
# The floor of the recess, in the same part: flat and black, at the depth the source has round the number plate.
# (Its walls are recess_walls(), after joined().)
made += panel(deck, seams, 'body_bootlid', 'black', REAR_VIEW,
              ['recess_top', 'recess_side', 'recess_low', [(0.0, 0.14), (0.0, 0.345)]], mirror=True, rolled=False,
              order=1, lowest=True, limit=40)
# The panel under the outer tail lamp, between the boot lid and the quarter panel, over the bumper.
made += panel(deck, seams, 'body_rear', 'paint', REAR_VIEW, ['tlamp_low', 'under_outer', '-rear_bumper_top', '-lid_edge'],
              pair=True, detail=0.02, limit=100)
# The tail lamps, unrolled round the rear corner: one part a side, in the colours the texture has. The black strip
# between the recess and the inner unit; the inner unit, a black gasket round a red lens with a darker square; and
# the outer unit, a black gasket round a lens that is red, with the small reversing lamp low in it (clear on
# photographs, dark in the texture), and amber on the corner. Of the red only the outer unit's lens is lit, as on the car this one is modelled on: the inner unit's is a
# reflector. The pieces have no rolled edges and meet on their outlines.
for colour, round_it, holes, limit in (
        ('black', ['recess_side', 'tlamp_low', '-tlamp_inner', '-tlamp_top'], [], 16),
        ('black', ['tlamp_low', '-lid_edge', '-tlamp_top', 'tlamp_inner'], [['tl_inner_lens']], 60),
        ('reflector', ['tl_inner_lens'], [['tl_square']], 60),
        ('fog', ['tl_square'], [], 8),
        ('black', ['tlamp_low', '-tlamp_outer', '-tlamp_top', 'lid_edge'], [['tl_red_edge', '-tl_amber_edge']], 140),
        ('tail', ['tl_red_edge', '-tl_divide'], [['tl_clear']], 120),
        ('reverse', ['tl_clear'], [], 16),
        ('amber', ['-tl_amber_edge', 'tl_divide'], [], 60)):
    made += panel(deck, seams, 'taillight', colour, REAR_VIEW, round_it, pair=True, rolled=False, joins=False,
                  openings=holes, limit=limit)
COLOURS['intercooler'] = (0.12, 0.13, 0.14, 1)
# The intake screens follow the recesses. The game filters the fins and wire mesh with distance.
made += panel(Bare(source), seams, 'body_grille', 'intercooler', FRONT_VIEW, ['grille', [(0.0, 0.06), (0.0, 0.155)]],
              mirror=True, order=2, lowest=True, rolled=False, joins=False, limit=40)
made += panel(source, seams, 'body_intake', 'intercooler', FRONT_VIEW, ['intake_edge', [(0.0, -0.01), (0.0, -0.235)]],
              mirror=True, order=1, lowest=True, rolled=False, without=['front_plate'], joins=False, limit=40)
# The headlamps: each lens as the source has it, round the corner. One part: the headlamp, which is lit, and the
# amber indicator outside it, which is not, each in a black rim. The headlamp's glass is clear ('lens'): the game draws
# the lit lamp behind it (see 'What is inside the headlamp' below).
for colour, lens, holes, limit in (('black', 'lamp_main', [['lamp_main_lens']], 80), ('lens', 'lamp_main_lens', [], 100),
                                   ('black', 'lamp_corner', [['lamp_corner_lens']], 60), ('amber', 'lamp_corner_lens', [], 60)):
    made += panel(source, seams, 'headlight', colour, NOSE_VIEW, [lens], pair=True, rolled=False, joins=False,
                  openings=holes, limit=limit)
# The rear bumper, unrolled round its corner, whole: from the right arch along its lower edge, with the notch for
# the tail pipes in its left half, to the left arch, up the arch's lip, back along its upper edge under the lid
# and the lamps, and down the right arch's lip. Each side's own surface, not the mean of the two. Painted. It
# stands proud of the panels over it (on the source its face is 5 mm further out 6 mm under the seam than on it,
# and the lid's and the quarters' 0 to 3 mm over it), so it is left where it is cast: joins=False.
made += panel(Own(deck), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rear_low_all', '~-arch_rear_low', '-rear_top_all', '~arch_rear_low_R'], sunk=0.02, tolerance=0.0025,
              joins=False, detail=0.02, limit=1200, picture=picture('bumper_rear'))
# The spats under its corners, in the same part: each stands 3 cm proud of the bumper's face, on whose brink it
# ends along its upper edge.
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              [('spat_top', 0.003, 0.03), '~arch_spat', '-spat_low', ('-spat_in', 0.003, 0.035)], two_sides=True, sunk=0.02,
              joins=False, limit=240)
# A side skirt, seen from the side: from the groove under the doors, where it stands 2 cm proud of them, down to
# 7 mm above its lower edge, between the arches, with the block it ends in behind the front wheel.
made += panel(source, seams, 'body_sill', 'paint', 'side',
              [('sill', 0.002, 0.02), ('-block', 0.002, 0.03), 'skirt_front', '-skirt_low', '-skirt_rear'],
              pair=True, detail=0.03, limit=600)
joined(made)
# Where three panels meet, their rolled edges' ends are put in one place: the doors' lower corners on the skirt,
# the foot of the A-pillar, the bonnet's rear corner, the foot of the C-pillar, the boot lid's front corner, the
# tail lamp's ends, the headlamp's ends and the arches' ends.
for name, end in (('door_front', 0), ('door_mid', 0), ('door_rear', 0), ('door_front', -1), ('bonnet_side', 0),
                  ('belt', 0), ('lid_side', 0), ('tlamp_outer', 0), ('tlamp_outer', -1), ('lamp_outer', 0),
                  ('lamp_outer', -1), ('arch_front', -1), ('arch_rear', 0), ('arch_rear', -1), ('cant_rail', -1)):
    x, y, z = seams[name][end]
    met(made, (x, z, -y))

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (handles, wipers, the screens' mouldings, the bonnet's vents, the plates), parts that stand
# free and are measured as sections (the mirrors, the wing), the wheel, which is measured in its own way, and the
# car's underside. All of it but the mirrors and the wing is marked as standing off the source, and
# blender/cast_check.py measures only its mesh.
# The screens' glass lies lower than the roof and the pillars round it, by the height of the moulding that sits on
# its edge against them. The source has glass and panels in one surface, so each glass, cast on it, is moved 4 mm
# in along its own normals here (cast.py's sunk()), before the mouldings are laid over its edge.
sunk(('body_screen', 'body_backlight'))
tree = rested(dict.fromkeys(o for o in made if o.name.startswith('body')))
parts = {}


def put(name, colour, points, faces, sharp=(), measured=False):
    """Adds triangles to the part `name`: in `colour`, or, with no colour, `faces` as triangles by colour.
    `measured` is for a shape whose points are measured on the source: the check then holds it to the source. A
    colour given as (colour, False) keeps its triangles out of that: a face the source has not got (the end of
    a mirror's housing, which on the source runs into its foot)."""
    kept, by_colour, edges = parts.setdefault(name, ([], {}, []))
    first = sum(len(p) for p, _ in kept)
    kept.append((np.asarray(points, float), measured))
    for shade, group in (faces.items() if colour is None else [(colour, faces)]):
        key = shade if isinstance(shade, tuple) else (shade, measured)
        by_colour.setdefault(key, []).extend(tuple(int(i) + first for i in f) for f in group)
    edges.extend((int(a) + first, int(b) + first) for a, b in sharp)


def blender(points):
    """Car points (x left, y up, z forward) as Blender's."""
    p = np.atleast_2d(np.asarray(points, float))
    return np.column_stack([p[:, 0], -p[:, 2], p[:, 1]])


def loops(point, normal):
    """The source cut by the plane through the car point `point` with the normal `normal`: its closed loops, each
    as car points in order round it. A part that stands free of the body (a mirror's housing, a wing) is a loop
    of its own in such a cut."""
    d = ((CAR - np.asarray(point, float)) @ np.asarray(normal, float))[source.tris]
    cut = (d.min(axis=1) < 0) & (d.max(axis=1) >= 0)
    place, ends = {}, {}
    for t, dd in zip(source.tris[cut], d[cut]):
        nodes = []
        for i, j in ((0, 1), (1, 2), (2, 0)):
            if (dd[i] < 0) != (dd[j] < 0):
                key = (min(t[i], t[j]), max(t[i], t[j]))
                place[key] = CAR[t[i]] + dd[i] / (dd[i] - dd[j]) * (CAR[t[j]] - CAR[t[i]])
                nodes.append(key)
        if len(nodes) == 2:
            ends.setdefault(nodes[0], []).append(nodes[1])
            ends.setdefault(nodes[1], []).append(nodes[0])
    found, seen = [], set()
    for first in ends:
        if first in seen or len(ends[first]) != 2:
            continue
        ring, last, here = [first], None, first
        while True:
            seen.add(here)
            ahead = [n for n in ends[here] if n != last]
            if len(ends[here]) != 2 or not ahead:
                ring = None
                break
            last, here = here, ahead[0]
            if here == first:
                break
            if here in seen:
                ring = None
                break
            ring.append(here)
        if ring and len(ring) > 8:
            found.append(np.array([place[n] for n in ring]))
    return found


def cut(point, normal, low, high):
    """The loop of such a cut whose middle lies between the car points `low` and `high`, closed: turning the same
    way round the normal every time and starting from its foremost point, so that the loops of a row of cuts
    match."""
    normal = np.asarray(normal, float)
    inside_it = [r for r in loops(point, normal) if np.all(r.mean(axis=0) >= low) and np.all(r.mean(axis=0) <= high)]
    assert inside_it, f'the source has no loop of its own in the cut at {point} there'
    r = max(inside_it, key=len)
    if np.cross(r, np.roll(r, -1, axis=0)).sum(axis=0) @ normal < 0:
        r = r[::-1]
    r = np.roll(r, -int(r[:, 2].argmax()), axis=0)
    return np.vstack([r, r[:1]])


def along(loop, places):
    """A closed loop's points at `places`, each a share (0 to 1) of the way round it."""
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(loop, axis=0), axis=1))])
    return np.stack([np.interp(np.asarray(places) * d[-1], d, loop[:, i]) for i in range(3)], axis=1)


def ring(point, normal, low, high, count):
    """That loop as `count` points evenly along it, so that the rings of a row of cuts match point for point."""
    return along(cut(point, normal, low, high), np.linspace(0, 1, count, endpoint=False))


def rear_wing():
    """Sections in car mm. Keep the four shells separate at the three blade mounts (DSC02823, DSC02700)."""
    def skin(rings, pair=False):
        # A fan from a rim vertex can fold across the thin ends when rounded to mm. Give each cap
        # its own centre and retain the breaks in the profile instead of dissolving nearly flat faces.
        rings = np.asarray(rings, float) / 1000
        count, n = rings.shape[:2]
        points, bands, ends = skinned(blender(rings.reshape(-1, 3)).reshape(rings.shape))
        faces = [f for band in bands for f in band]
        for offset, cap in ((0, ends[0]), ((count - 1) * n, ends[n-2])):
            centre = len(points)
            points = np.vstack([points, points[offset:offset+n].mean(axis=0)])
            # Match the rim direction of skinned's original cap.
            forward = (offset, offset + 1) in zip(cap, cap[1:] + cap[:1])
            for j in range(n):
                a, b = offset + j, offset + (j + 1) % n
                faces.append((a, b, centre) if forward else (b, a, centre))
        sharp = creases(points, faces, 32)
        put('wing', 'paint', points, faces, sharp, measured=True)
        if pair:
            put('wing', 'paint', points * [-1, 1, 1], [f[::-1] for f in faces], sharp, measured=True)

    # Blade sections at the source's stations. A rounded nose and a thinner trailing lip than the cast.
    # Both the crown and sweep have a horizontal tangent at the centre.
    profile = [(0, 0), (3, 7), (11, 12), (31, 14), (85, 16), (148, 21), (185, 26),
               (192, 26), (195, 23), (195, 17), (192, 13), (164, 4), (118, -8),
               (62, -16), (29, -17), (12, -14), (4, -9)]
    stations = [0, 40, 100, 160, 230, 300, 360, 420, 485, 550, 595, 620, 648]
    blade = []
    for x in [-v for v in stations[:0:-1]] + stations:
        t = (x / 620)**2
        blade.append([(x, 674 - 17*t + y, -2200 + 29*t - d*(1 - 0.045*t)) for d, y in profile])
    skin(blade)

    def upright(levels):
        # Section along the car with radiused ends and long, slightly crowned flanks.
        for y, x, half, front, rear in levels:
            run = rear - front
            r = min(half, run / 4)
            flank = [(0, front), (0.66, front + 0.22*r), (0.94, front + 0.62*r),
                     (1, front + 1.3*r), (1.04, front + run/2), (1, rear - 1.3*r),
                     (0.94, rear - 0.62*r), (0.66, rear - 0.22*r), (0, rear)]
            yield [(x + k*half, y, -z) for k, z in flank + [(-k, z) for k, z in flank[-2:0:-1]]]

    # The foot flares inwards over the end of the base. The upper edge levels off before the rear corner.
    skin(list(upright([(437, 649, 16, 1955, 2297), (452, 646, 24, 1950, 2320),
                       (470, 645, 26, 1967, 2340), (490, 646, 25, 1991, 2357),
                       (508, 648, 22, 2012, 2363), (518, 650, 19, 2024, 2365),
                       (535, 652, 16, 2042, 2366), (570, 652, 15, 2078, 2368),
                       (610, 651, 14, 2116, 2370), (650, 650, 13, 2155, 2372),
                       (679, 650, 12, 2184, 2373), (695, 650, 11, 2204, 2373),
                       (703, 650, 10, 2225, 2372), (708, 650, 8, 2260, 2369),
                       (710, 650, 5, 2300, 2364)])), pair=True)
    # Centre post with short fillets at the pad and a wider saddle under the blade.
    skin(list(upright([(498, 0, 25, 2190, 2309), (517, 0, 25, 2193, 2313),
                       (524, 0, 21, 2196, 2316), (530, 0, 17, 2200, 2319),
                       (575, 0, 16, 2214, 2333), (630, 0, 17, 2231, 2350),
                       (643, 0, 18, 2235, 2350), (649, 0, 20, 2237, 2351),
                       (656, 0, 29, 2239, 2353), (662, 0, 36, 2241, 2354),
                       (680, 0, 39, 2245, 2356)])))


rear_wing()


# The door mirrors, loose parts: each a skin over sections of the source from its foot in the corner of the door's
# glass out to its tip, every one a loop of its own in an upright cut along the car; the first is used once more
# 3.5 cm in, inside the door, where the housing runs into its foot and has no loop of its own. The glass is the
# part of the skin that looks backwards inside the frame round the housing's rear face (12 mm wide): the same
# places in every ring, read off the ring in the housing's middle, so that its edge runs along the skin's own
# edges. Body colour, as the texture has them.
STATIONS, FRAME = (0.76, 0.775, 0.79, 0.805, 0.82, 0.84, 0.86, 0.88, 0.90, 0.912, 0.92), 0.012
housing = np.array([ring((x, 0, 0), (1, 0, 0), (x - 0.01, 0.30, 0.10), (x + 0.01, 0.62, 0.60), 24) for x in STATIONS])
central = housing[STATIONS.index(0.86)]
edge = np.roll(central, -1, axis=0) - central  # from each place in the ring to the next
rear = (np.abs(edge[:, 2]) < 0.5 * np.linalg.norm(edge, axis=1)) & (central[:, 2] < central[:, 2].mean())
PLACES = [j for j in range(len(central)) if rear[j] and min(central[j, 1], central[(j + 1) % len(central), 1]) > central[:, 1].min() + FRAME
          and max(central[j, 1], central[(j + 1) % len(central), 1]) < central[:, 1].max() - FRAME]
SPANS = [k + 1 for k in range(len(STATIONS) - 1) if STATIONS[k] >= 0.805 and STATIONS[k + 1] <= 0.90]
housing = np.concatenate([housing[:1] - [0.035, 0, 0], housing])
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(housing), -1, 3))
    glass = [f for j in PLACES for k in SPANS for f in bands[j][2 * k:2 * k + 2]]
    foot = [f for band in bands for f in band[:2]]
    paint = [f for j, band in enumerate(bands) for k in range(1, len(housing) - 1) for f in band[2 * k:2 * k + 2]
             if j not in PLACES or k not in SPANS]
    put('mirror' + tag, None, points, {'paint': paint, 'glass': glass, ('paint', False): foot + ends}, measured=True)


def on_panels(view, uv, side=1):
    """The built panels' height at 2D points of a view, as rays cast in the view find it."""
    lift, flat, facing = frame(view, side)
    hits = [tree.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(uv, 3), facing(uv))]
    assert all(hits), f'a part in the view {view} lies on nothing'
    return np.array([flat(np.array([x]))[1][0] for x in hits])


def stud(view, middle, radius, proud, side=1, sides=12, long=1.0):
    """An oval stud laid on the panels (a repeater lamp), `radius` high and `long` times that along the view's
    first axis: its points and its triangles. Its foot stands 2 mm under the panels' surface, its top, half as
    wide, `proud` above it."""
    turn = 2 * np.pi * np.arange(sides) / sides
    around = np.column_stack([long * np.cos(turn), np.sin(turn)])
    uv = np.vstack([[middle], middle + radius / 2 * around, middle + radius * around])
    h = on_panels(view, uv, side) + np.concatenate([np.full(sides + 1, proud), np.full(sides, -0.002)])
    lift = frame(view, side)[0]
    points = lift(uv, h)
    faces = [(0, 1 + k, 1 + (k + 1) % sides) for k in range(sides)]
    faces += [(1 + k, 1 + sides + k, 1 + sides + (k + 1) % sides, 1 + (k + 1) % sides) for k in range(sides)]
    return points, solid(points, faces, lift(np.array([middle]), h[:1] - proud - 0.05)[0])


for side, tag in ((1, '_L'), (-1, '_R')):
    # The handle sits in a shallow oval. A dark inner return under the painted pull
    # gives the pocket depth without cutting through the door skin.
    for name, oval in (('body_door_front', (-0.393, 0.292)), ('body_door_rear', (-1.2766, 0.3174))):
        turn = np.linspace(0, 2 * np.pi, 33)
        rim = oval + np.column_stack([0.097 * np.cos(turn), 0.039 * np.sin(turn)])
        put(name + tag, 'dark', *laid(tree, 'side', rim, (-0.002, 0.002), 0.0015, side, closed=True))
        put(name + tag, 'dark', *stud('side', oval, 0.021, 0.003, side, sides=16, long=3.45))
        pull = oval + np.array([(-0.066, -0.003), (-0.050, -0.010), (0.050, -0.010), (0.066, -0.003)])
        put(name + tag, 'paint', *laid(tree, 'side', pull, (-0.011, 0.011), 0.009, side))
    # Body-coloured rubbing strips, split along the door shut line (DSC02652).
    for name, start, end in (('body_door_front', -0.533, 0.536), ('body_door_rear', -1.14, -0.547)):
        # Close rounded ends at the wheel arches. Follow the panel across the
        # whole section so the upper edge cannot disappear into the curved door.
        stations = np.linspace(start + 0.018, end - 0.018, int((end - start) / 0.085))
        rings = []
        for z in [start, start + 0.005, *stations, end - 0.005, end]:
            scale = min(1, (min(z - start, end - z) / 0.018 + 0.08) ** 0.5)
            uv = np.array([(z, 0.038 - 0.019 * z + dy * scale) for dy in (-0.024, -0.018, 0.011, 0.020, 0.024)])
            h = on_panels('side', uv, side) + scale * np.array([-0.004, 0.009, 0.012, 0.008, -0.004])
            rings.append(frame('side', side)[0](uv, h))
        points, bands, caps = skinned(rings)
        put(name + tag, 'paint', points, [f for band in bands for f in band] + caps)
    # The indicator repeater on the wing, an amber oval 8.5 by 5 cm on the texture (read off the textured source
    # seen from the side): PLACED, the source's surface is smooth there.
    put('body_wing' + tag, 'amber', *stud('side', (0.683, 0.150), 0.025, 0.005, side, long=1.7))

# The right quarter carries the fuel flap. The small aerial base is on the other side.
flap = filleted([(-1.82, 0.245), (-1.655, 0.245), (-1.655, 0.385), (-1.82, 0.385)], 0.028)
put('body_quarter_R', 'dark', *laid(tree, 'side', flap, (-0.002, 0.002), 0.0015, -1, closed=True))
put('body_quarter_L', 'black', *stud('side', (-1.85, 0.402), 0.014, 0.007))

# The black mouldings round the windscreen and the rear screen, which the texture has as a black edge: a band on
# the glass along its edge, 18 mm wide, against the roof and the pillars and level with them (laid()'s `level`),
# with its foot 7 mm on under the panel. Laid along the left half of the edge, from the car's middle and back to
# it, and mirrored. None along the windscreen's foot, where the glass goes down behind the bonnet's edge.
MOULDING = ((-0.018, 0.007), 0.0)
top = frame('top', 1)[1]
for name, edge in (('body_screen', ('screen_upper', 'screen_lower')), ('body_backlight', ('roof_rear', 'rscreen_side', 'rscreen_low'))):
    lines = [top(seams[n])[0] for n in edge]
    lines[-1] = lines[-1][np.argsort(-lines[-1][:, 0])]  # the lower edge back towards the middle
    lines[0] = lines[0][np.argsort(lines[0][:, 0])] if name == 'body_backlight' else lines[0]
    for k in range(len(lines) - 1):  # each edge ends where it crosses the next: run on past it, the band made a knot
        hit = crossing(lines[k], lines[k + 1])
        if hit:
            i, t, j, _ = hit
            corner = lines[k][i] + t * (lines[k][i + 1] - lines[k][i])
            lines[k], lines[k + 1] = np.vstack([lines[k][:i + 1], corner]), np.vstack([corner, lines[k + 1][j + 1:]])
    if name == 'body_screen':
        line = lines[0][lines[0][:, 0] > 1e-6]
        points, faces, ends = laid(tree, 'top', np.vstack([(0.0, line[0][1]), line]), (-MOULDING[0][1], -MOULDING[0][0]),
                                   0.0, sink=0.003, follow=0.002, level=-0.006)
    else:
        line = np.vstack(lines)
        line = line[line[:, 0] > 1e-6]
        points, faces, ends = laid(tree, 'top', np.vstack([(0.0, line[0][1]), line, (0.0, line[-1][1])]), *MOULDING,
                                   half=True, sink=0.003, follow=0.002, level=0.006)
    # Omit the coincident end caps where the two windscreen trims meet.
    if name == 'body_screen':
        faces = [f for f in faces if max(f) >= 4]
        ends = [(i, j) for i, j in ends if i >= 4]
    put(name, 'black', points, faces, ends)
    put(name, 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
# The walls of the recess the rear number plate stands in. Its floor lies 3 to 12 cm in, the lid's edges along its
# upper and lower brinks are rolled 5 and 4 cm in (and 4 mm at their ends, beside the lamps), and the lamps' black
# strips at its sides have no edge at all: one saw past the plate into the car, from the side most of all. A black
# wall goes from each edge of the floor's rim straight up to the rim over it: the strip's, which has the floor's
# own points seen from behind, or the lid's, which has them 2 mm outside the brink.
def recess_walls():
    flat = frame(REAR_VIEW, 1)[1]
    lid = bpy.data.objects['body_bootlid'].data
    loose = [value.value for value in lid.attributes['loose'].data]
    floor = [tuple(face.vertices) for face in lid.polygons
             if loose[face.index] and lid.materials[face.material_index].name == 'black']
    edges = [frozenset(edge) for face in floor for edge in zip(face, face[1:] + face[:1])]
    open_edges = [tuple(edge) for edge in set(edges) if edges.count(edge) == 1]
    ids = sorted({i for edge in open_edges for i in edge})
    at = np.array([v.co for v in lid.vertices])
    lamps = np.array([v.co for side in 'LR' for v in bpy.data.objects['taillight_' + side].data.vertices])
    (uv, h), lamp_uv, over = flat(at), flat(lamps)[0], []
    for i in ids:
        strip = lamps[np.linalg.norm(lamp_uv - uv[i], axis=1) < 0.0005]
        beside = np.linalg.norm(uv - uv[i], axis=1) < 0.003
        over.append(strip[0] if len(strip) else at[beside][h[beside].argmax()])
    assert (flat(np.array(over))[1] - h[ids]).min() > 0.02, "a point of the recess's floor has no rim over it"
    points, n = np.vstack([at[ids], over]), len(ids)
    walls = [(ids.index(a), ids.index(b), n + ids.index(b), n + ids.index(a)) for a, b in open_edges]
    put('body_bootlid', 'black', points, [f[::-1] for f in solid(points, walls, points.mean(axis=0))])


recess_walls()
# The upper side of the black frame the texture has round the recess between the tail lamps (its sides are the
# black strips in the lamps' part): a black band 15 mm high on the lid's face along the recess's upper brink, as
# wide as the recess. PLACED: the source has a step of 1 mm along its upper edge. All of it
# must land on the lid's face: a point over the recess or the gap to the lamps would be laid on what lies behind.
band = laid(tree, REAR_VIEW, [(0.0, 0.3445), (0.284, 0.3445)], (-0.0075, 0.0075), 0.002, half=True)  # its left half
assert band[0][:, 1].min() > 2.35, 'the black band over the recess is not on the lid'
put('body_bootlid', 'black', band[0], band[1])
put('body_bootlid', 'black', band[0] * [-1, 1, 1], [f[::-1] for f in band[1]])
# The bonnet's vents, a field of louvres each side, which the source has as six shallow slats across the car in a
# field 32 by 20 cm that leans back towards the wing (read off its heights drawn as a map; under a millimetre
# deep, so the cast bonnet is smooth there, and in the body's colour on the texture): six painted slats, each
# 2 cm wide where it comes out of the bonnet and 2 mm over it at most, with a black strip 1 cm wide between each
# two, the gap, 1 mm over the bonnet. (One black field under all six stood over the slats where the bonnet curves.)
# PLACED after that map; the whole lies within z = 1.24 to 1.46.
for side in (1, -1):
    for k in range(11):
        z = 1.262 + (k + 1) * 0.1 / 6
        put('body_bonnet', *(('paint', *laid(tree, 'top', [(side * 0.066, z), (side * 0.366, z - 0.021)], (-0.0135, 0.0135), 0.002))
                             if k % 2 == 0 else
                             ('black', *laid(tree, 'top', [(side * 0.066, z), (side * 0.366, z - 0.021)], (-0.0065, 0.0065),
                                             0.001, sink=0.001))))
# The small air duct in the bonnet's right half (12 by 11 cm, black on the texture): its floor, a ramp from 2 mm
# under the bonnet's surface at the hole's front edge to 2.2 cm under it at its rear edge, 3 mm wider than the
# hole all round, behind the bonnet's rolled edge. The heights are the left half's there, where the bonnet is even.
ramp = np.array([(x, z, drop) for z, drop in ((1.190, 0.002), (1.070, 0.022)) for x in (0.500, 0.630)])
ramp = blender(np.column_stack([-ramp[:, 0], source.height('top', ramp[:, :2]) - ramp[:, 2], ramp[:, 1]]))
put('body_scoop', 'black', ramp, solid(ramp, [(0, 1, 3, 2)], ramp.mean(axis=0) - (0, 0, 1)))
# The wipers, where the source has them (what stands over the glass's even sheet seen from the front): both point
# to the car's left, one from a pivot near the car's middle and one from the right, each an arm up to the middle
# of its blade and the blade lying across the arm's end. Laid from above, where the bonnet's edge hides nothing
# of the glass.
for pivot, elbow, start, tip in (((-0.03, 0.404), (0.41, 0.444), (0.16, 0.420), (0.62, 0.428)),
                                 ((-0.54, 0.398), (-0.12, 0.444), (-0.37, 0.418), (0.13, 0.428))):
    arm, blade = (frame('top', 1)[1](on_screen(line))[0] for line in ((pivot, elbow), (start, elbow, tip)))
    put('wipers', 'black', *stud('top', arm[0], 0.016, 0.024))
    put('wipers', 'black', *laid(tree, 'top', arm, (-0.007, 0.007), 0.022))
    put('wipers', 'black', *laid(tree, 'top', blade, (-0.012, 0.012), 0.015))
# The rear wiper parks across the bottom of the glass, pointing right (DSC03980).
put('wipers', 'black', *stud('top', (0.29, -1.801), 0.022, 0.026))
arm = np.array([(0.29, -1.801), (0.19, -1.806), (-0.105, -1.824)])
pivot, bend, joint = frame('top')[0](arm, on_panels('top', arm) + [0.022, 0.029, 0.024])
put('wipers', 'black', *rod(pivot, bend, 0.009, 8))
put('wipers', 'black', *rod(bend, joint, 0.006, 8))
put('wipers', 'black', *stud('top', arm[-1], 0.011, 0.027))
put('wipers', 'black', *laid(tree, 'top', [(0.126, -1.826), (-0.105, -1.824), (-0.335, -1.792)],
                             (-0.008, 0.008), 0.013))

# The rear bumper is joined to nothing, so nothing brings the ends of its rolled edge and its neighbours' together,
# and seen straight along the seam over it one would look between them into the car. A black ribbon closes that:
# along the seam from arch to arch (2 cm short of each), 12 mm high, 4 mm under the seam's own height, which is
# the foot of the groove between the bumper and the panels over it.
_lift, _flat, _ = frame(REAR_VIEW, 1)
ribbon, deep = _flat(seams['rear_top_all'])
deep = deep[np.abs(ribbon[:, 0]) < np.abs(ribbon[:, 0]).max() - 0.02] - 0.004
ribbon = ribbon[np.abs(ribbon[:, 0]) < np.abs(ribbon[:, 0]).max() - 0.02]
ribbon = np.vstack([_lift(ribbon - [0, 0.006], deep), _lift(ribbon + [0, 0.006], deep)])
n = len(ribbon) // 2
put('body_bumper_rear', 'black', ribbon,
    solid(ribbon, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], blender((0, 0.15, -1.5))[0]))
# Under the end plate's foot the lid's top and the quarter panel end at different heights (the slab's end, and the
# quarter's top 6 cm under the lip): the slab's end is closed by a wall on the quarter's edge there, from under
# its top up to the lip's end. It stands inside the plate's foot but for its rear lower corner, which shows
# behind the foot's rear edge as the source's slab does.
for side in (1, -1):
    wall = blender([(side * x, y, z) for x, y, z in ((0.658, 0.425, -2.258), (0.632, 0.425, -2.309),
                                                      (0.647, 0.50, -2.332), (0.658, 0.50, -2.258))])
    put('body_bootlid', 'paint', wall, solid(wall, [(0, 1, 2, 3)], blender((side * 0.5, 0.45, -2.2))[0]))
# The number plates, loose parts: blank plates (no text: the car is fictional). The front one stands where the
# source's does, in front of the air intake's upper half with its top on the bumper, and 12 mm further out, clear
# of the bumper's own model; the rear one in the recess between the tail lamps, leaning out at its foot as the
# source's does (20 degrees: its top clear of the recess's floor).
corners = blender([(x, y, z) for z in (1.838, 1.854) for x in (-0.165, 0.165) for y in (-0.158, 0.012)])
PLATE = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
EDGES = sorted({tuple(sorted((f[i], f[(i + 1) % 4]))) for f in PLATE for i in range(4)})  # a plate is flat: all sharp
put('plate_front', 'plate', corners, solid(corners, PLATE, corners.mean(axis=0)), EDGES)
corners = blender([(x, y, z - out) for out in (-0.012, 0.0) for x in (-0.165, 0.165) for y, z in ((0.162, -2.377), (0.318, -2.321))])
put('plate_rear', 'plate', corners, solid(corners, PLATE, corners.mean(axis=0)), EDGES)

# The wheel: the left front one, as the game takes it. WHEEL is the middle of the source's front wheel: the middle
# of the circle its tread lies on (0.30 m, within 5 mm all round), which is where its hub is; blender/cast_wheel.py's
# circle through the tyre's lower edge alone came out 3 cm too large and as much too high. The rim is measured
# there. The tyre has the size the car this one is modelled on had and the physics has, 205/60 R15, so 0.627 m
# across where the source's is 0.60 to 0.61, as a section (radius, x) turned round the axle from bead to bead. FRONT
# and BACK are where the game's physics puts the wheels, on that car's track with the tyres on the ground the
# source stands on (y = -0.52): the wheel is moved there once its rim is measured.
WHEEL, BEAD, TREAD = (0.7415, -0.221, 0.999), 0.1905, 0.3135
FRONT, BACK = (0.7325, -0.52 + TREAD, 1.004), (0.735, -0.52 + TREAD, -1.506)
TYRE = [(BEAD, -0.089, 'rubber'), *tyre_section([(0.235, 0.1025)], TREAD),  # the Sora II's shoulder (blender/cast_tyre.py)
        (BEAD, 0.089, 'white'), (BEAD - 0.004, 0.089, None)]  # the last band only gives the wheel the rim's colour
TYRE = [(r, WHEEL[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
tyre_cuts(put, blender, WHEEL, 0.1025, TREAD)


# The rim: not cast, nor measured as blender/rim.py measures a source's, but the rim of a model of the wheel alone
# (the user's, 2026-12-20; the wheel with its tyre, 6,300 triangles), <source>-wheel.blend beside the source, whose
# own triangles are used, as the rally Sora's headlamp is: its five spokes are raised ribs that sweep from the hub
# out to a stepped lip, which rim.py's flat face with spokes cut in it does not show. Its mesh has its axle along z
# with the rim's face towards +z: it is turned so that the face looks out (+x), scaled so that its tread has the
# tyre's radius (its rim then ends at the bead, as the real wheel's 15 inches do in its tyre), and put with its
# middle on the wheel's. All measures here are in that radius. Used is what lies within 0.63 of the axle, but for
# the flat sheets that close two of the windows, a fault of the model's. White, with the cap dark, as the
# photographs have it; its texture is not read, as it carries the rim maker's badges.
def wheel_rim(path):
    """The rim of the wheel model of the file `path`, on the car's wheel: its points and its triangles by colour."""
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co = np.array([v.co for v in mesh.vertices])
    tris = np.array([(p.vertices[0], p.vertices[i], p.vertices[i + 1]) for p in mesh.polygons for i in range(1, len(p.vertices) - 1)])
    bpy.data.batch_remove(taken.meshes)
    bpy.data.orphans_purge(do_recursive=True)  # its material and texture go with it
    co = co[:, [2, 0, 1]] / np.hypot(co[:, 0], co[:, 1]).max()
    corner = co[tris]
    out, face = np.hypot(corner[..., 1], corner[..., 2]).max(axis=1), (corner[..., 0] > 0).all(axis=1)
    longest = np.linalg.norm(corner - np.roll(corner, 1, axis=1), axis=2).max(axis=1)
    sheet = face & (longest > 0.25)  # the rim's own triangles are shorter
    used = (out < 0.63) & ~sheet
    assert 20 < (sheet & (out < 0.63)).sum() < 35, "the sheets in the wheel model's windows are not where they were"
    dark = ~face | (out < 0.115)  # the wheel's back, and the cap
    # Two circular edges on the donor become flat or fold back at mm precision.
    # Seat the inner bead and the barrel shoulder on concentric circles.
    co *= TREAD
    radius = np.linalg.norm(co[:, 1:], axis=1)
    for depth, nominal, target in ((-0.083, 0.1905, 0.1907), (0.0433, 0.169, 0.16965)):
        ring = (abs(co[:, 0] - depth) < 0.0004) & (abs(radius - nominal) < 0.0007)
        co[ring, 1:] *= (target / radius[ring])[:, None]
    return co + blender(WHEEL)[0], {'dark': tris[used & dark], 'white': tris[used & ~dark]}


def on_wheel(section, sides, y=0.0, z=0.0):
    """turned() about the wheel's axle, or a line beside it: `section` in the tread's radius, from the wheel's middle."""
    return turned([(r * TREAD, WHEEL[0] + x * TREAD, colour) for r, x, colour in section],
                  blender(WHEEL)[0] + np.array([0, y, z]) * TREAD, sides)


put('wheel', None, *wheel_rim(os.path.splitext(args[0])[0] + '-wheel.blend'))
# Behind the spokes the model has only the wheel's back, which faces inwards. What one sees through the windows is
# turned: the barrel, just outside the model's own where that is whole, and a dark drum in to the brake's shield,
# which the disc lies in front of (see BRAKE). One looks into it, so its faces are turned round. DISC_DEEP is the
# shield's place, metres out from the wheel's middle, where the car's source has its brake disc.
DISC_DEEP = -0.039
drum, faces = on_wheel([(0.6, 0.214, 'white'), (0.575, 0.192, 'white'), (0.565, 0.138, 'dark'),
                        (0.565, DISC_DEEP / TREAD, 'dark'), (0, DISC_DEEP / TREAD, None)], 24)
put('wheel', None, drum, {colour: [f[::-1] for f in made_of] for colour, made_of in faces.items()})
# A continuous rolled rim edge and the plain dark centre cap of DSC03860.
put('wheel', None, *on_wheel([(0.628, 0.255, 'white'), (0.628, 0.291, 'white'),
                             (0.616, 0.305, 'white'), (0.599, 0.303, 'white'), (0.588, 0.274, None)], 48))
put('wheel', None, *on_wheel([(0.10, 0.240, 'white'), (0.10, 0.294, 'white'), (0.089, 0.301, 'dark'),
                             (0.077, 0.304, 'dark'), (0, 0.307, None)], 24))
# The four nuts, which the model has in its texture and only as splinters in its mesh: a dark well with the nut in
# it, where the texture shows them.
for turn in np.radians(31.9 + 90 * np.arange(4)):
    put('wheel', None, *on_wheel([(0.036, 0.16, 'dark'), (0.036, 0.294, 'dark'), (0.02, 0.294, 'chrome'), (0, 0.3, None)],
                                 8, 0.186 * np.cos(turn), 0.186 * np.sin(turn)))


# The front bumper: not cast but, like the rim, a model of the bumper alone (the user's, 2026-12-20),
# <source>-bumper.blend beside the source: its lip is a piece of its own under a step, its openings have painted
# recesses and the grille a raised frame, as the photographs show, all of which the car's source has run together.
# Its own triangles are used. It is 14 % too low for its width and its flanks reach 10 cm too far back, up to a horn
# where the car has its wing, so it is not scaled but bent: in the unrolled front view its edges are carried to the
# car's seams and its openings' dark edges to the openings as they were measured, by the thin plate through those
# points, and what lies between follows; its depth likewise, by what the edges and its open face (never an
# opening) lie from the car's. The model is the same on both sides. Its mesh is upright with its face towards -y in
# Blender, 1 m wide; the measures below are of it as wide as the car's (WIDE), its middle at 0.
WIDE, AHEAD_OF = 1.738, np.array([0, -1.51, 0])
# Each opening's dark edge on the model, read off its front view (x, y), in runs, and the same runs on the car,
# through the corners of the outlines in MEASURED: they are matched evenly along each run.
OPENINGS = {
    'grille': (([(0, 0.1975), (0.17, 0.2005), (0.345, 0.205)], [(0, 0.147), (0.331, 0.1518)]),
               ([(0.345, 0.205), (0.325, 0.16), (0.29, 0.131)], [(0.331, 0.1518), (0.327, 0.125), (0.317, 0.105), (0.286, 0.069)]),
               ([(0.29, 0.131), (0.15, 0.138), (0, 0.138)], [(0.286, 0.069), (0, 0.069)])),
    'intake_edge': (([(0, -0.112), (0.18, -0.112), (0.355, -0.111)], [(0, -0.2235), (0.34, -0.214)]),
                    ([(0.355, -0.111), (0.383, -0.085), (0.386, -0.02), (0.383, 0.035), (0.362, 0.054)],
                     [(0.34, -0.214), (0.3585, -0.2), (0.374, -0.18), (0.3795, -0.1), (0.3775, -0.04), (0.36, -0.0215)]),
                    ([(0.362, 0.054), (0.18, 0.052), (0, 0.052)], [(0.36, -0.0215), (0, -0.0225)])),
    'side_intake': (([(0.473, -0.097), (0.60, -0.083), (0.69, -0.065)], [(0.462, -0.2015), (0.54, -0.199), (0.62, -0.1875), (0.672, -0.175)]),
                    ([(0.69, -0.065), (0.709, -0.03), (0.707, 0.02), (0.683, 0.044)], [(0.672, -0.175), (0.688, -0.155), (0.6875, -0.0495), (0.672, -0.034)]),
                    ([(0.683, 0.044), (0.58, 0.044), (0.473, 0.042)], [(0.672, -0.034), (0.465, -0.023)]),
                    ([(0.473, 0.042), (0.4685, -0.03), (0.473, -0.097)], [(0.465, -0.023), (0.459, -0.1), (0.462, -0.2015)])),
    'slot': (([(0.414, -0.195), (0.50, -0.196), (0.585, -0.195)], [(0.39, -0.322), (0.59, -0.323)]),
             ([(0.585, -0.195), (0.597, -0.175), (0.585, -0.156)], [(0.59, -0.323), (0.5975, -0.298), (0.59, -0.273)]),
             ([(0.585, -0.156), (0.5, -0.154), (0.41, -0.153)], [(0.59, -0.273), (0.39, -0.2695)]),
             ([(0.41, -0.153), (0.398, -0.175), (0.414, -0.195)], [(0.39, -0.2695), (0.3835, -0.296), (0.39, -0.322)])),
}
# Places on the model's open face, clear of the openings: across its front (x, y) and along its flank (z, y).
FACE = ([(x, 0.10) for x in (0, 0.12, 0.24)] + [(x, 0.08) for x in (0, 0.15, 0.3)] + [(0.41, y) for y in (-0.09, 0, 0.06)]
        + [(x, y) for x in (0.46, 0.54, 0.62, 0.69) for y in (0.11, 0.085)] + [(x, -0.13) for x in (0, 0.15, 0.3, 0.42)]
        + [(0.55, -0.12), (0.68, -0.12), (0.76, 0), (0.76, -0.1), (0.77, 0.07), (0.66, -0.14), (0.7, -0.2), (0.5, -0.215)]
        + [(x, -0.19) for x in (0, 0.15, 0.3, 0.36)] + [(x, -0.143) for x in (0, 0.1, 0.2, 0.3, 0.37)])
FLANK = [(z, y) for z in (0.05, -0.05, -0.15, -0.25) for y in (-0.1, 0, 0.07)]
KNEE = 0.72  # as far across, the model and the car are alike; from there back a line is matched evenly to its end


def plate_through(p, q, soft, other):
    """The thin plate through the values `q` at the 2D points `p`, as a function of 2D points; `other` is what the
    values are times on the car's other side, and `soft` how little it is held to them."""
    twin = p[:, 0] > 1e-3
    p, q = np.vstack([p, p[twin] * [-1, 1]]), np.vstack([q, q[twin] * other])
    ones = lambda x: np.column_stack([np.ones(len(x)), x])

    def bend(a):
        d = ((a[:, None] - p[None])**2).sum(axis=2)
        return d * np.log(np.maximum(d, 1e-12)) / 2

    n = len(p)
    weights = np.linalg.solve(np.block([[bend(p) + soft * np.eye(n), ones(p)], [ones(p).T, np.zeros((3, 3))]]),
                              np.vstack([q, np.zeros((3, q.shape[1]))]))
    return lambda x: bend(x) @ weights[:n] + ones(x) @ weights[n:]


def front_bumper(path):
    """The front bumper from the model of it in the file `path`: its points, its triangles by colour, its sharp edges,
    and place(points across the model's front) -> the same on the car, in the unrolled front view."""
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co = np.array([v.co for v in mesh.vertices])
    tris = np.array([(p.vertices[0], p.vertices[i], p.vertices[i + 1]) for p in mesh.polygons for i in range(1, len(p.vertices) - 1)])
    bpy.data.batch_remove(taken.meshes)
    bpy.data.orphans_purge(do_recursive=True)  # its material and texture, with the maker's badge, go with it
    co = np.column_stack([co[:, 0], -co[:, 2], co[:, 1]]) * WIDE / np.ptp(co[:, 0])
    # The shell is its largest loose part. The rest is the badge, bolts, brackets and the cooler (the car has its
    # own), but for the two flat backs of the slots in the lip.
    part = np.arange(len(co))
    while True:
        low = part[tris].min(axis=1)
        new = part.copy()
        np.minimum.at(new, tris.ravel(), np.repeat(low, 3))
        if (new == part).all():
            break
        part = new
    part = part[tris[:, 0]]
    shell = part == np.bincount(part).argmax()
    x, y = np.abs(co[tris][..., 0]), co[tris][..., 2]
    slot_back = ~shell & ((x > 0.37) & (x < 0.62) & (y < -0.15)).all(axis=1)
    tris, slot_back = tris[shell | slot_back], slot_back[shell | slot_back]
    seen_by = BVHTree.FromPolygons(co.tolist(), tris[~slot_back].tolist())

    def ahead(x, y):
        return seen_by.ray_cast(Vector((x, -2, y)), Vector((0, 1, 0)))[0]

    def beside(z, y):
        return seen_by.ray_cast(Vector((2, -z, y)), Vector((-1, 0, 0)))[0]

    def first(shoot, values):
        return next(hit for hit in map(shoot, values) if hit)

    lift, flat, _ = frame(FRONT_VIEW, 1)

    def on_view(points):
        uv, h = flat(np.atleast_2d(np.asarray(points, float)))
        return np.column_stack([uv, h])

    def model(points):
        return on_view(np.array(points) + AHEAD_OF)

    def car(name):
        line = on_view(seams[name])
        return line[np.argsort(line[:, 0])]

    def across(line, s):
        return np.column_stack([s, np.interp(s, line[:, 0], line[:, 1]), np.interp(s, line[:, 0], line[:, 2])])

    def along(line, share):
        line = np.asarray(line, float)
        d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        return np.column_stack([np.interp(share * d[-1], d, line[:, k]) for k in range(line.shape[1])])

    def bow(front, flank, xs):  # a line of the model round its corner, in order across the view
        line = model([front(x) for x in xs] + [p for p in map(flank, np.arange(0.12, -0.3185, -0.0125)) if p and p.x > max(xs) - 0.005])
        return line[np.argsort(line[:, 0])]

    def round_corner(line, seam, start=0.0, seam_start=0.0):  # matched: across the front, then evenly to the arch
        s = np.linspace(start, KNEE, 12)
        s, t = (np.concatenate([a, np.linspace(KNEE, b[-1, 0], 10)[1:]])
                for a, b in ((s, line), (np.interp(s, [start, 0.60, KNEE], [seam_start, 0.60, KNEE]), seam)))
        return across(line, s), across(seam, t)

    falling, share = np.arange(0.24, -0.24, -0.001), np.linspace(0, 1, 9)
    up_lamp = car('lamp_in')
    up_lamp = np.array([[np.interp(y, up_lamp[:, 1], up_lamp[:, 0]), y, np.interp(y, up_lamp[:, 1], up_lamp[:, 2])]
                        for y in np.linspace(0.0725, 0.180, 12)])
    top = model([first(lambda y: ahead(x, y), falling) for x in np.arange(0, 0.4311, 0.01)])
    bonnet = car('bonnet_front')
    bonnet = np.vstack([bonnet[bonnet[:, 0] < up_lamp[-1, 0] - 0.004], up_lamp[-1:]])
    lamp = model([first(lambda x: ahead(x, y), np.arange(0.46, 0.3, -0.001)) for y in np.arange(0.142, 0.222, 0.005)])
    brow = bow(lambda x: first(lambda y: ahead(x, y), falling), lambda z: first(lambda y: beside(z, y), falling), np.arange(0.445, 0.76, 0.015))
    brow = np.vstack([model([ahead(0.418, 0.1355)]), brow])
    step = bow(lambda x: ahead(x, np.interp(x, [0, 0.37, 0.40, 0.60, 0.64], [-0.1505, -0.150, -0.153, -0.156, -0.170])),
               lambda z: beside(z, -0.171), np.arange(0, 0.76, 0.02))
    foot = bow(lambda x: ahead(x, -0.222), lambda z: beside(z, -0.219), np.arange(0, 0.76, 0.02))
    foot[:, 1] = -0.2275  # its lower edge, 5 to 8 mm under where its depth is read
    end = model([first(lambda z: beside(z, y), np.arange(-0.36, 0, 0.001)) for y in np.arange(-0.165, 0.206, 0.01)])
    over_step, under_lamp = round_corner(step, car('lip_crease')), round_corner(brow, car('bumper_brow'), 0.42, 0.366)
    over_slot = (over_step[0][:, 0] < 0.38) | (over_step[0][:, 0] > 0.63)  # there the slot's own edge is what is held
    # Matched in place and depth ...
    pairs = [(across(top, share * top[-1, 0]), across(bonnet, share * bonnet[-1, 0])), under_lamp,
             round_corner(foot, car('bumper_low')),
             (along(end, share[1:-1]), along(on_view(seams['arch_front_low']), share[1:-1]))]
    p, q = (np.vstack([pair[k] for pair in pairs]) for k in (0, 1))
    # ... and in place alone: what lies in a groove, on a brink or on the way in to the lamp.
    flat_pairs = [(along(lamp, share[:-1]), along(up_lamp, share[:-1])), tuple(line[over_slot] for line in over_step)]
    flat_pairs += [(model([ahead(*uv) for uv in along(a, np.array([0, 0.33, 0.67]))]), along(b, np.array([0, 0.33, 0.67])))
                   for runs in OPENINGS.values() for a, b in runs]
    place = plate_through(np.vstack([p[:, :2]] + [a[:, :2] for a, _ in flat_pairs]),
                          np.vstack([q[:, :2]] + [b[:, :2] for _, b in flat_pairs]), 1e-5, [-1, 1])
    face = model([ahead(*uv) for uv in FACE] + [beside(*zy) for zy in FLANK])
    away = Bare(source).height(FRONT_VIEW, place(face[:, :2])) - face[:, 2]
    there = ~np.isnan(away)
    deeper = plate_through(np.vstack([p[:, :2], face[there, :2]]), np.concatenate([q[:, 2] - p[:, 2], away[there]])[:, None], 3e-4, [1])
    grid = np.array([(s, y) for s in np.arange(0, 1.18, 0.02) for y in np.arange(-0.225, 0.135, 0.015)])
    turned_over = np.linalg.det(np.stack([(place(grid + d) - place(grid - d)) / 2e-4 for d in ([1e-4, 0], [0, 1e-4])], axis=2)) < 0.05
    print(f'front bumper: bent by {(q[:, 2] - p[:, 2]).min() * 1000:.0f} to {(q[:, 2] - p[:, 2]).max() * 1000:.0f} mm in depth at its '
          f'edges and {np.nanmin(away) * 1000:.0f} to {np.nanmax(away) * 1000:.0f} on its face; folded at {turned_over.sum()} of {len(grid)} places',
          grid[turned_over].round(2).tolist())

    side = np.where(co[:, :1] < 0, -1, 1) * [1, 0, 0] + [0, 1, 1]
    uvh = model(co * side)
    uv = place(uvh[:, :2])
    points = lift(uv, uvh[:, 2] + deeper(uvh[:, :2])[:, 0]) * side
    # Out goes what lies inside the grille's and the air intake's dark edges: the car has its own backs there. The
    # flat back of the intake beside that is inside its edge too, and is dark.
    middle = uv[tris].mean(axis=1)

    def within(name):
        return inside(np.array(MEASURED[name][1]), middle)

    out = within('grille') | within('intake_edge')
    normal = np.cross(points[tris[:, 1]] - points[tris[:, 0]], points[tris[:, 2]] - points[tris[:, 0]])
    normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]
    # The back's plane on the model: its triangles lie within 4 mm of it, and no others beside it within 15.
    x, ahead_by, y = (np.abs(co[tris][..., 0]), -co[tris][..., 1], co[tris][..., 2])
    on_back = (np.abs(ahead_by - (0.395 - 0.333 * x + 0.013 * y)) < 0.006).all(axis=1)
    m = np.column_stack([x.mean(axis=1), y.mean(axis=1)])
    dark = slot_back | (on_back & ((m > [0.4, -0.13]) & (m < [0.76, 0.07])).all(axis=1))
    # And what nobody sees: neither from in front, nor from the sides, nor from a little over or under.
    whole, seen = BVHTree.FromPolygons(points.tolist(), tris.tolist()), np.zeros(len(tris), bool)
    for turn in np.radians(np.arange(-90, 91, 18)):
        for rise in np.radians((-15, 0, 15)):
            to = Vector((np.sin(turn) * np.cos(rise), -np.cos(turn) * np.cos(rise), np.sin(rise)))
            for t in np.nonzero(~seen & ~out & (normal @ np.array(to) > 0.05))[0]:
                seen[t] = any(whole.ray_cast(Vector(np.array(w) @ points[tris[t]]) + to * 2e-4, to)[0] is None
                              for w in ((0.34, 0.33, 0.33), (0.6, 0.2, 0.2), (0.2, 0.6, 0.2), (0.2, 0.2, 0.6)))
    # The donor has two skins along the 4 mm fold above the splitter. Keep the one
    # connected to the lower apron. At the two vents the skins share the corner
    # but their vertices differ by about 1 mm. Weld only those pairs.
    x, depth, y = points.T
    fold = (y > -0.271) & (y < -0.263)
    inner = fold & (abs(abs(x) - 0.1264) < 0.0003)
    across = np.sort(x[tris], axis=1)
    other_diagonal = fold[tris].all(axis=1) & (abs(across - [0.1252, 0.2388, 0.2411]) < 0.0004).all(axis=1)
    keep = seen & ~inner[tris].any(axis=1) & ~other_diagonal
    tris, dark, slots = tris[keep], dark[keep], slot_back[keep]
    for side in (-1, 1):
        for centre in ((0.3618, -1.7944, -0.2692), (0.3596, -1.7924, -0.2644)):
            near = np.flatnonzero(np.linalg.norm(points - np.array(centre) * [side, 1, 1], axis=1) < 0.0009)
            if len(near) > 1:
                tris[np.isin(tris, near)] = near[0]
    _, ids = np.unique(np.sort(tris, axis=1), axis=0, return_index=True)
    ids = np.sort(ids)
    tris, dark, slots = tris[ids], dark[ids], slots[ids]
    # Fair the little peak either side of the missing badge at the base of the grille.
    edge = (abs(x) < 0.083) & (depth < -1.70) & (depth > -1.725) & (y > 0.06) & (y < 0.08)
    y[edge] = 0.069
    normal = np.cross(points[tris[:, 1]] - points[tris[:, 0]], points[tris[:, 2]] - points[tris[:, 0]])
    normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]
    used, tris = np.unique(tris, return_inverse=True)
    tris = tris.reshape(-1, 3)
    beside_edge = {}
    for t, (a, b, c) in enumerate(tris):
        for edge in ((a, b), (b, c), (c, a)):
            beside_edge.setdefault(tuple(sorted(edge)), []).append(t)
    sharp = [e for e, two in beside_edge.items() if len(two) == 2 and normal[two[0]] @ normal[two[1]] < math.cos(math.radians(35))]
    print(f'front bumper: {len(tris)} triangles')
    screen = dark & ~slots
    return points[used], {'paint': tris[~dark], 'black': tris[dark & ~screen], 'intercooler': tris[screen]}, sharp, place


BUMPER, faces, sharp, on_car = front_bumper(os.path.splitext(args[0])[0] + '-bumper.blend')
put('body_bumper_front', None, BUMPER, faces, sharp)
bumper = BVHTree.FromPolygons(BUMPER.tolist(), np.vstack(list(faces.values())).tolist())


def on_front_bumper(uv):
    """The front bumper's height at 2D points of the unrolled front view, taken from the points beside it where an
    opening's edge leaves one without."""
    lift, flat, facing = frame(FRONT_VIEW, 1)
    hits = [bumper.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(uv, 3), facing(uv))]
    there = [k for k, x in enumerate(hits) if x]
    assert len(there) > 0.7 * len(uv), 'too little of the front bumper behind a line on it'
    return np.interp(np.arange(len(uv)), there, [flat(np.array([hits[k]]))[1][0] for k in there])


# Black walls in the grille's opening and the air intake, from behind the painted recess round each in to its back,
# which is the car's own and lies deeper: from the side one would see past it into the car.
def well(name, floor):
    lift = frame(FRONT_VIEW, 1)[0]
    outline = np.array([q for q in MEASURED[name][1] if q[0] >= 0])
    way = np.gradient(outline, axis=0)
    outward = np.column_stack([way[:, 1], -way[:, 0]]) / np.linalg.norm(way, axis=1)[:, None]
    if ((outline - outline.mean(axis=0)) * outward).sum() < 0:
        outward = -outward
    # From under the deepest of the recess within 1 cm outside the opening, so that no wall stands proud of it.
    rim_h = np.min([on_front_bumper(np.maximum(outline + out * outward, [0, -1])) for out in (0.002, 0.005, 0.01)], axis=0) - 0.003
    outline = np.maximum(outline + 0.003 * outward, [0, -1])
    n = len(outline)
    for side in (1, -1):
        points = np.vstack([lift(outline, rim_h), lift(outline, np.minimum(floor, rim_h - 0.002))]) * [side, 1, 1]
        walls = solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], points.mean(axis=0) * [0, 1, 1])
        put('body_bumper_front', 'black', points, [f[::-1] for f in walls])


well('grille', 0.012)
well('intake_edge', 0.07)
# The slats in the middle of the lip, which the model has in its texture alone: three rows of three, laid on it.
for y in (-0.1615, -0.177, -0.1925):
    for x0, x1 in ((-0.125, -0.045), (-0.04, 0.04), (0.045, 0.125)):
        xs = np.linspace(x0, x1, 3)
        uv = on_car(np.array([(x, y + half) for half in (-0.003, 0.003) for x in xs]))
        points = frame(FRONT_VIEW, 1)[0](uv, on_front_bumper(uv) + 0.001)
        put('body_bumper_front', 'black', points, solid(points, [(k, k + 1, k + 4, k + 3) for k in range(2)], blender((0, -0.3, 1.0))[0]))


# The car's underside, laid out for four-wheel drive with the engine across the car ahead of the front axle: a
# flat black floor 5 cm above the skirts' lower edge; over each wheel half a barrel 6 cm clear of the tyre, from a
# wall at |x| = 0.45 out to 0.80, which is inside the wings; under the floor the engine with the gearbox beside it
# and the transfer box behind, a cross member, a propeller shaft down the middle to the rear differential, drive
# shafts to all four hubs, lower arms, a fuel tank ahead of the rear axle on the right and the exhaust down the
# left side to a silencer behind the left rear wheel. Nothing hangs lower than LOWEST, just above the skirts' lower
# edge, so none of it shows under the car from the side. It is closed all round, so that nobody sees in under the
# car or through it: the floor's ends reach out to the bumpers' lower edges, its sides down to the skirts', and the
# skirts' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.245, -0.300, 0.375, 0.45, 0.80
END = HOUSE * np.cos(np.radians(15))  # from an axle to where its barrel ends, level with the floor
AHEAD, BEHIND, BETWEEN = FRONT[2] + END, BACK[2] - END, (FRONT[2] - END, BACK[2] + END)


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


def apron(edge, z):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out along the bumper's lower
    seam `edge` (from the car's middle outwards), 4 mm up it (where its rolled edge ends), and back along the end
    of the wheel house."""
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) + [0, 0, 0.004]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    down = sum(np.cross(points[b] - points[a], points[c] - points[a])[2] for a, b, c in fan)
    put('body_floor', 'black', points, fan if down < 0 else [t[::-1] for t in fan])  # one way, all of it: down


def on_bumper(uv):
    """The built panels' height at 2D points of the rear bumper's view, -inf where a ray finds none."""
    hits = [tree.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(_bumper[0](uv, 3), _bumper[2](uv))]
    return np.array([_bumper[1](np.array([x]))[1][0] if x else -np.inf for x in hits])


_bumper = frame(REAR_BUMPER_VIEW, 1)
plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
for side in (1, -1):
    apron(seams['bumper_low'][seams['bumper_low'][:, 0] > 0] * [side, 1, 1], AHEAD)
    # Each side's own (the left has the notch), in the seam's order, which runs from the right arch to the left:
    # round the corner x turns back, so the order by x is not the order along the edge.
    # At the built bumper's own height just inside its edge: the seam is the left half's, measured and turned
    # over, and on the right half it lies off the source's brink at places, 7 cm further in.
    edge = _bumper[1](seams['rear_low_all'][side * seams['rear_low_all'][:, 0] > 0][::side])[0]
    height = np.max([on_bumper(edge + step) for step in ((0, 0.006), (0.006, 0.006), (-0.006, 0.006))], axis=0)
    assert np.isfinite(height).all(), 'the rear bumper has no face over its lower edge'
    apron(_bumper[0](edge, height), BEHIND)
    # The bumper's face ends on the spat's upper edge, and the spat's own edge starts 13 mm further out and goes
    # down and in under it: from above and behind one looked between the two, behind the spat and out under the
    # car. The bumper's face goes on 3 cm down behind the spat, as on a car whose spat is a piece laid on the
    # bumper: from 4 mm over the seam, 1 mm under the built face there (the seam itself, lifted on the source,
    # stands 5 mm proud of that face), and leaning in as the face over it does, through the spat's edge.
    behind = _bumper[1](seams['spat_top'] * [side, 1, 1])[0]
    deep = np.max([on_bumper(behind + step) for step in ((0, 0.006), (0.006, 0.006), (-0.006, 0.006))], axis=0)
    assert np.isfinite(deep).all(), 'the rear bumper has no face over the spat'
    face = np.vstack([_bumper[0](behind + [0, 0.004], deep - 0.001), _bumper[0](behind - [0, 0.03], deep - 0.006)])
    put('body_bumper_rear', 'paint', face, solid(face, [(k, k + 1, len(behind) + k + 1, len(behind) + k)
                                                        for k in range(len(behind) - 1)], blender((0, 0.15, -1.5))[0]))
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the skirt's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    low = seams['skirt_low'][np.argsort(seams['skirt_low'][:, 1])]  # Blender's Y is -z: from the front backwards
    zs = np.linspace(*BETWEEN, 7)
    xs = np.interp(-zs, low[:, 1], low[:, 0]) - 0.004
    ys = np.interp(-zs, low[:, 1], low[:, 2]) + 0.004
    for k in range(6):
        plate([(side * 0.74, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k + 1], ys[k + 1], zs[k + 1]),
               (side * 0.74, FLOOR, zs[k + 1])])
    for k, wheel in ((0, FRONT), (6, BACK)):
        points = blender([(side * 0.74, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k], FLOOR, zs[k])])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2)], blender((side * 0.76, FLOOR, 2 * zs[k] - wheel[2]))[0]))
    for (_, y, z), lips in ((FRONT, ('arch_front_lip', 'arch_front_low', 'arch_front', 'skirt_front')),
                            (BACK, ('skirt_rear', 'arch_rear', 'arch_rear_low', 'arch_spat'))):
        turn = np.radians(np.linspace(-15, 195, 13))
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
        # A flange from the barrel's outer end to the arch's lip, each of the lip's points to the barrel's end at
        # its own angle round the axle: nobody sees past the lip into the car. It starts behind the panels' skin,
        # 3 mm under the lip's seams and 3 mm further from the axle (a panel's rim lies 2 mm from its seam, and its
        # edge is rolled 4 mm in at least), so no slit shows between a rolled edge and it. Under the barrel's
        # ends it is a fan from the end down the lip.
        lip = np.vstack([seams[name] for name in lips])
        lip = np.column_stack([lip[:, 0] - 0.003, lip[:, 2], -lip[:, 1]])  # the left side's, as car points
        angle = (np.degrees(np.arctan2(lip[:, 1] - y, lip[:, 2] - z)) + 90) % 360 - 90
        lip[:, 1:] += 0.003 * np.column_stack([np.sin(np.radians(angle)), np.cos(np.radians(angle))])
        lip, angle = lip[np.argsort(angle)], np.sort(angle)
        keep = np.append(True, np.diff(angle) > 0.5)  # the seams share their end points
        lip, angle = lip[keep], angle[keep]
        # The barrel is twelve flat faces: the flange ends on them, with a point at each of their edges, not on
        # the circle through those (4 mm further out in a face's middle, a slit of light).
        edges = np.linspace(-15, 195, 13)
        edges = edges[(edges > angle[0] + 0.5) & (edges < angle[-1] - 0.5)]
        # Snap the seam to a nearby barrel edge instead of making a sub-mm flange there.
        for edge in edges:
            angle[abs(angle - edge) < 0.1] = edge
        edges = edges[~np.isin(edges, angle)]
        lip = np.vstack([lip, np.column_stack([np.interp(edges, angle, lip[:, k]) for k in range(3)])])
        angle = np.concatenate([angle, edges])
        lip, angle = lip[np.argsort(angle)], np.clip(np.sort(angle), -15, 195)
        middle = -15 + 17.5 * (np.clip((angle + 15) // 17.5, 0, 11) + 0.5)  # of the face each angle lies on
        reach = HOUSE * np.cos(np.radians(8.75)) / np.cos(np.radians(angle - middle))
        angle = np.radians(angle)
        end = np.column_stack([np.full(len(lip), RIM), y + reach * np.sin(angle), z + reach * np.cos(angle)])
        points, n, faces = blender(np.vstack([lip, end]) * [side, 1, 1]), len(lip), []
        for k in range(n - 1):
            for t in ((k, k + 1, n + k), (k + 1, n + k + 1, n + k)):
                a, b, c = points[list(t)]
                out = (a + b + c) / 3 - blender((0, y, z))[0]
                out[0] = 0  # from the axle to the triangle
                if np.linalg.norm(np.cross(b - a, c - a)) > 1e-9:  # under the barrel's ends its two points are one
                    faces.append(t if np.cross(b - a, c - a) @ out < 0 else t[::-1])
        put('body_floor', 'black', points, faces)
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.33, 0.25), (LOWEST, FLOOR), (1.06, 1.40)),  # the engine, across the car
                           ('chrome', (0.25, 0.44), (-0.295, FLOOR), (1.04, 1.36)),  # the gearbox beside it
                           ('chrome', (-0.10, 0.14), (-0.295, FLOOR), (0.70, 1.06)),  # transfer box and front differential
                           ('dark', (-0.44, 0.44), (-0.29, FLOOR), (0.58, 0.64)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.295, FLOOR), (-1.61, -1.41)),  # rear differential
                           ('dark', (-0.42, 0.16), (-0.29, FLOOR), (-1.12, -0.75)),  # fuel tank
                           ('dark', (0.20, 0.38), (LOWEST, FLOOR), (-0.55, 0.00))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.272
RODS = [('dark', 0.025, 6, (0.0, -0.275, 0.70), (0.0, -0.275, -1.41)),  # propeller shaft
        ('dark', 0.028, 6, (0.29, PIPE, 1.06), (0.29, PIPE, 0.00)),  # exhaust: from the engine to the silencer,
        ('dark', 0.028, 6, (0.29, PIPE, -0.55), (0.29, PIPE, -1.15)),  # beside the tank
        ('dark', 0.028, 6, (0.29, PIPE, -1.15), (0.50, PIPE, -1.95))]  # and under the axle into the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.14, -0.27, FRONT[2]), (side * 0.60, FRONT[1], FRONT[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.28, 0.62), (side * 0.62, -0.26, 0.98)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.27, BACK[2]), (side * 0.60, BACK[1], BACK[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.28, -1.20), (side * 0.62, -0.26, -1.42))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it, as level cuts across the source have it: the rear
# silencer, an oval can along the car (x = 0.41 to 0.62, y = -0.30 to -0.18, its rear end at z = -2.15), dark as
# the underside is, since it lies in shadow under the bumper, and the twin tail pipes that come out of it in the
# notch in the bumper's lower edge on the left: 9 cm apart, rising 2 cm on their way back to z = -2.43, dark too
# but for their last 10 cm, the bright tips, 9 cm across, with a rolled lip and a recessed bore.
EXHAUST = (0.464, 0.557)
can, faces, ends = rod(blender((0.515, -0.24, -1.90))[0], blender((0.515, -0.24, -2.15))[0], 0.06, 14)
can[:, 0] = 0.515 + 1.75 * (can[:, 0] - 0.515)  # an oval can, 21 cm wide and 12 high
put('exhaust', 'dark', can, faces, ends)
for pipe in EXHAUST:
    tip = blender((pipe, -0.193, -2.43))[0]
    axis = np.array([0, 1, 0.105])
    put('exhaust', 'dark', *rod(tip - 0.31 * axis, tip - 0.105 * axis, 0.039, 16))
    section = [(0, -0.116, 'dark'), (0.88, -0.116, 'dark'), (1, -0.10, 'dark'),
               (1, -0.046, 'chrome'), (1, -0.002, 'chrome'),
               (0.97, 0, 'chrome'), (0.90, 0, 'dark'), (0.88, -0.005, 'black'),
               (0.85, -0.095, 'black'), (0, -0.095, None)]
    put('exhaust', None, *cast_lamp.unit(tip, axis, (0, 0, 1), (0.044, 0.044), section, sides=20))

# What is inside the headlamp (blender/cast_lamp.py): the real car has one wide clear glass over one big faceted
# reflector, in a black rim. A black housing, a bezel with a chrome ring, a reflector bowl that lights with the
# headlights and a shield on the bulb, on a plane fitted to the left lens's points and on the edge of its faces; the
# rim stands just behind its farthest-back point. The right lamp is the left's mirror image. The amber indicator
# outside it is not lit with the headlights and stays as cast.
head = bpy.data.objects['headlight_L']
glass = [tuple(p.vertices) for p in head.data.polygons if p.material_index == head.data.materials.find('lens')]
head_points = np.array([head.matrix_world @ v.co for v in head.data.vertices])
points = head_points[sorted({i for f in glass for i in f})]
mid = points.mean(axis=0)
aim = np.linalg.svd(points - mid)[2][2]
aim = aim if aim[1] < 0 else -aim  # the way the glass faces, forwards (Blender's -y)
behind = ((points - mid) @ aim).min() - 0.003
line = head_points[cast_lamp.edge(glass)]
mid = cast_lamp.middle(line, mid, aim, (0, 0, 1))
shape = cast_lamp.outline(line, mid, aim, (0, 0, 1))
half = np.ptp(shape, axis=0) / 2
right = np.cross((0, 0, 1), aim)
right /= np.linalg.norm(right)
bulb = 0.20 * half.min()
DEEP = 0.060
innards = cast_lamp.together(
    cast_lamp.unit(mid, aim, (0, 0, 1), None, [(1.0, behind, 'black'), (1.0, behind - 0.06, 'black'), (0.0, behind - 0.06, 'black')],
                   outline=shape),
    cast_lamp.unit(mid, aim, (0, 0, 1), None,
                   [(1.0, behind, 'black'), (0.95, behind, 'chrome'), (0.90, behind, 'dark'), (0.88, behind - 0.010, 'lamp'),
                    (0.5, behind - DEEP + 0.006, 'lamp'), (0.0, behind - DEEP, 'lamp')], outline=shape),
    cast_lamp.unit(mid - 0.25 * half[0] * right, aim, (0, 0, 1), (bulb, bulb),
                   [(1.0, behind - DEEP + 0.014, 'chrome'), (0.78, behind - DEEP + 0.008, 'lamp'),
                    (0.0, behind - DEEP + 0.008, 'lamp')]),
)
put('headlight_L', None, *innards)
put('headlight_R', None, innards[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in innards[1].items()})


def tail_optics():
    """Keep the curved cast surface as the cover. Seat the two inserts behind it, following each rim's depth."""
    from cast import CHUNKS

    for name in ('taillight_L', 'taillight_R'):
        for co, groups, *_ in CHUNKS[name]:
            faces, colour, lip = groups[0]
            if colour not in ('reverse', 'fog'):
                continue
            groups[0] = (faces, 'lens', lip)
            if name.endswith('_R'):
                continue
            rim = co[cast_lamp.edge([tuple(f) for f in faces])]
            centre = rim.mean(axis=0)
            # Clockwise in X,Z gives an outward (+Y) normal on the back of the car.
            if np.cross(rim - centre, np.roll(rim, -1, axis=0) - centre).sum(axis=0)[1] < 0:
                rim = rim[::-1]
            n = len(rim)
            # The flange overlaps the aperture behind the lens, even after rounding to mm.
            rings = [centre + scale * (rim - centre) - [0, depth, 0]
                     for scale, depth in ((1.16, 0.004), (0.93, 0.005), (0.56, 0.014))]
            points = np.vstack([*rings, centre - [0, 0.016, 0]])
            if colour == 'fog':
                # The inner insert sits below the lock barrel and behind the bend in the boot lid.
                points[:, 1] -= 0.009
            shades = {}
            for j, tint in enumerate(('dark' if colour == 'reverse' else 'fog', colour)):
                for i in range(n):
                    a, b = j*n+i, j*n+(i+1) % n
                    shades.setdefault(tint, []).extend([(a, b, b+n), (a, b+n, a+n)])
            shades[colour].extend((2*n+i, 2*n+(i+1) % n, 3*n) for i in range(n))
            put(name, None, points, shades)
            put('taillight_R', None, points * [-1, 1, 1], {c: [f[::-1] for f in fs] for c, fs in shades.items()})

    # DSC02709: the barrel is in the right inner reflector only, just above the recessed square.
    right = rested([bpy.data.objects['taillight_R']])
    hit, normal, *_ = right.ray_cast(Vector((-0.334, 2.5, 0.313)), Vector((0, -1, 0)))
    assert hit is not None and normal.y > 0.8
    lock = cast_lamp.unit(hit, normal, (0, 0, 1), (0.013, 0.013),
                          [(1, -0.003, 'black'), (1, 0.005, 'black'), (0.78, 0.007, 'chrome'),
                           (0.60, 0.008, 'dark'), (0.51, 0.007, 'chrome'), (0, 0.007, 'chrome')], sides=16)
    slot = cast_lamp.unit(hit, normal, (0, 0, 1), (0.0015, 0.005),
                          [(1, 0.009, 'black'), (0, 0.009, 'black')], sides=8, power=4)
    put('taillight_R', None, *cast_lamp.together(lock, slot))


tail_optics()

# The brake, behind the spokes, as parts of their own (blender/brakes.py): 'disc', which the game spins with the
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). As it comes a plain 270 mm disc and a
# small grey caliper; with Fyrkolvsok ('calipers', src/career/career.ts) a 300 mm one, slotted and drilled, and a
# longer red caliper. DISC_DEEP is given with the wheel's rim. The caliper is ahead of the front axle and behind the
# rear one, as on the photographs (the source has a lump behind the front one).
BRAKE = lay_brakes(put, blender, WHEEL, DISC_DEEP, 0.135, 0.150, 10, 'calipers')

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
# The intake screen spans the recess in front of the cooler, off the source's surface everywhere: all
# of it is marked as carried on under a detail, as cast.py marks a floor cast with `lowest` and no `without`.
intake = bpy.data.objects['body_intake'].data
intake.attributes['bridged'].data.foreach_set('value', [True] * len(intake.vertices))
# The duct's hole in the bonnet's left half is filled again, between the hole's own rim points, and its rolled
# edge taken out: the car has the duct in its right half only.
fill = bmesh.new()
fill.from_mesh(bpy.data.objects['body_bonnet'].data)
is_lip = fill.faces.layers.bool['lip']
walls = [f for f in fill.faces if f[is_lip] and all(0.48 < v.co.x < 0.65 and 1.05 < -v.co.y < 1.21 for v in f.verts)]
hole = list(dict.fromkeys(e for f in walls for e in f.edges if any(not g[is_lip] for g in e.link_faces)))
assert walls and len(hole) > 3, 'the bonnet has no hole in its left half'
skin = next(g for g in hole[0].link_faces if not g[is_lip])
up, paint = skin.normal.copy(), skin.material_index
bmesh.ops.delete(fill, geom=walls, context='FACES')
for face in bmesh.ops.triangle_fill(fill, edges=hole, use_beauty=True)['geom']:
    if isinstance(face, bmesh.types.BMFace):
        face.normal_update()
        if face.normal @ up < 0:
            face.normal_flip()
        face.material_index, face.smooth = paint, True
for edge in hole:
    edge.smooth = True  # no longer a rim
fill.to_mesh(bpy.data.objects['body_bonnet'].data)
fill.free()
for name in ('body_floor', 'body_bumper_rear', 'body_bonnet', 'body_scoop', 'wipers', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('exhaust', (0.515, -0.22, -2.17))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'wipers', 'mirror_L', 'mirror_R', 'wing',
             'plate_front', 'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
bpy.data.objects['wheel'].location = Vector(blender(FRONT)[0])
wheel = bpy.data.objects['wheel'].data
wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    copy = bpy.data.objects.new('wheel_ref', bpy.data.objects['wheel'].data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
place_brakes(blender, BRAKE, WHEEL, bpy.data.objects['wheel'])
shown = reference(source)


def fit_a_posts():
    """Seat the front door frames on the A-post and belt returns."""
    roof = bpy.data.objects['body_roof'].data.vertices
    for side, suffix, foot, post in ((1, 'L', 228, 46), (-1, 'R', 458, 297)):
        # Fair the last two stations between the straight pillar and
        # the wing. Keep the corner and the windscreen edge fixed.
        a, b = roof[post-3].co, roof[post].co
        start = (a - roof[post-4].co) * 11
        end = Vector((side*28, -78, -74))/1000
        for i, t in ((2, .54), (1, .73)):
            p = a.lerp(b, t*t*(3-2*t)) + t*(1-t)*((1-t)*start-t*end)
            roof[post-i].co = p
            roof[foot-i].co = p - Vector((side*2, -1, 5))/1000

        door = bpy.data.objects['body_door_front_'+suffix].data
        v = door.vertices
        # Seat the original black seal directly against the pillar and belt.
        v[509].co = v[325].co
        v[347].co = Vector((side*771, -208, 377))/1000
        for i in range(16):
            v[510+i].co = roof[foot-i].co
        for i in range(12):
            v[348+i].co = v[510+i].co + Vector((side*3, 3, 2))/1000

        # Run the inner seal to the edge of the glass behind the mirror.
        for i in range(396, 401):
            v[i].co.x = v[i+196].co.x + side*.005
            v[i+162].co.x = v[i+196].co.x + side*.001
        for i in (396, 397, 398, 399):
            v[i].co.z += .004
            v[i+162].co.z += .004
        door.update()
    bpy.data.objects['body_roof'].data.update()


fit_a_posts()
bpy.ops.wm.save_as_mainfile(filepath=args[1])
if GAME:  # the car's own file: without the source, which stays out of the repository
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    fit_handles('arashiTurbo')
    fit_mirrors('arashiTurbo')
    fit_repeaters('arashiTurbo')
    fit_front_wipers('arashiTurbo')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
