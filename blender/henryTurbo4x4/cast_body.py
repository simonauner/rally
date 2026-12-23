"""
Builds the Henry Mesa 2.0 Turbo 4x4 as cast panels from its high-resolution source, into a new file. Every panel of the
body, the glass, the bumpers and the lamps are cast from the source along measured seams (see blender/cast.py for
the method, and blender/ljung1600/cast_body.py and blender/kvarn240/cast_body.py, the recipes this one is written
after); the small details, the wheel and the underside are plain shapes laid on or hung under them, at the end of
this file.

    blender -b --factory-startup -P blender/henryTurbo4x4/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/henryTurbo4x4/henryTurbo4x4.blend source.blend \
        2.3285 0.0012 0.3063 0.1127 set

The last line sets the frame by hand (`set`): the source is another generation than the one the car was cast from
before (that model lies 25 mm from it, median), so nothing could be fitted. The scale gives the wheelbase the game
has, 2.608 m; the shift puts the front axle at z = 1.095, the tyres' lower edge on the ground the game's car stands
on, y = -0.58, and the car's middle on x = 0. Measured that way (blender/cast_wheel.py) the source's wheels have
their middles at z = 1.094 and -1.513 and are 0.313 and 0.318 m in radius. The body's box in src/physics/params.ts
and the shape in src/render/bodies/henryTurbo4x4.ts follow the model.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. With a sheets folder, the seams are drawn there over maps of the source.
Check the result with blender/cast_check.py and render it with blender/cast_review.py. To move a seam, change its
points here and build again: both panels along it follow.

With --game the car is also saved as henryTurbo4x4.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here.

How the seams were found is said at each: most are grooves the source shows, followed with blender/cast_follow.py.
A seam marked PLACED is a line the source does not show. The source is the road car with its deep front bumper, its
side skirts and its wing on the boot lid, and the model follows it. Left off are its badges, the engraved line across
the rear pillar, the fuel cap and the mould marks its glass and lamps have.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cast import (Source, box, built, collection, crossing, fitted, joined, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, sheet, skinned, solid, turned)
import cast_lamp  # noqa: E402
from cast_part import delivered  # noqa: E402
from patch import frame, load  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from rim import replace as rim  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, level with the bumper's
# upper edge. Its 2D is (z, the way round the axis from level as an arc at 0.30 m): the bumper's upper edge is at
# 0.01, the bonnet's shut line at 0.30 to 0.35.
WING_VIEW = ('wrap', 0.50, -0.10, 0.30)
# The view the windscreen is seen in: from the front and above, 45 degrees down. Its 2D is (-x on the car's left, up
# the tipped plane: 0.707 (y - z)).
SCREEN_VIEW = ('tilt', 45, -90)
# The view the boot lid is seen in: from behind and above, 45 degrees down, so that its top and its rear face are
# one surface over the edge between them. Its 2D is (x, 0.707 (y + z)).
LID_VIEW = ('tilt', 45, 90)
# The view the rear wings are seen in: from the side, tipped 35 degrees up and turned 40 degrees towards the rear,
# so that a wing's top beside the boot lid, its flank and its end round the rear corner are one surface.
QUARTER_VIEW = ('tilt', 35, 40)
# The view the car's front face is seen in, and the seams round the grille and the lamps were measured in: unrolled
# round the front corner, the guide 5 to 15 cm inside the face (the nose is swept back all the way out from the
# middle). Along the front face its first coordinate is the car's x; the corner is 0.48 to 0.857, and behind it
# z = 2.177 - the coordinate.
NOSE_VIEW = ('round', 0.48, 1.56, 0.24, 1)
# The view the car's rear end is seen in: unrolled round the rear corner, which is sharp. Along the rear face its
# first coordinate is the car's x; the corner is 0.64 to 0.797, and ahead of it z = the coordinate - 3.057.
TAIL_VIEW = ('round', 0.64, 2.36, 0.10, -1)
# The views the bumpers are seen in: unrolled round the corner as the faces behind them are, with the guide 4 to
# 13 cm inside the bumper all the way. The front one's corner is 0.52 to 0.928 (behind it z = 2.388 - the
# coordinate), the rear one's 0.62 to 0.840 (ahead of it z = the coordinate - 3.14).
FRONT_BUMPER_VIEW = ('round', 0.52, 1.72, 0.26, 1)
REAR_BUMPER_VIEW = ('round', 0.62, 2.44, 0.14, -1)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). A seam runs on a little past the seams it meets, so that
# they cross, but not off the surface it lies on: its height is taken from the source at every point.
MEASURED = {
    # The front door's front shut line, a groove 0.2 to 0.9 mm deep (blender/cast_follow.py), from the skirt over the
    # shoulder to the foot of the A-pillar, where it runs on up the pillar as the doors' upper edge.
    'door_front': ('side', [(0.499, -0.275), (0.5035, -0.256), (0.514, -0.21), (0.523, -0.18), (0.533, -0.15),
                            (0.5395, -0.12), (0.542, -0.09), (0.544, -0.06), (0.5455, -0.03), (0.546, 0.0),
                            (0.5465, 0.03), (0.546, 0.06), (0.545, 0.09), (0.5435, 0.12), (0.5395, 0.15),
                            (0.5345, 0.18), (0.5285, 0.21), (0.5215, 0.24), (0.5125, 0.27), (0.5005, 0.30),
                            (0.4925, 0.322), (0.490, 0.3285), (0.486, 0.338)]),
    # The shut line between the doors, from the skirt up the B-pillar to the roof: a groove 0.3 to 0.9 mm deep.
    'door_mid': ('side', [(-0.5085, -0.26), (-0.5065, -0.23), (-0.503, -0.20), (-0.4995, -0.17), (-0.4965, -0.14),
                          (-0.4945, -0.11), (-0.4925, -0.08), (-0.4905, -0.05), (-0.4905, -0.02), (-0.49, 0.01),
                          (-0.4885, 0.04), (-0.4885, 0.13), (-0.489, 0.16), (-0.4905, 0.19), (-0.493, 0.22),
                          (-0.495, 0.25), (-0.4975, 0.28), (-0.5015, 0.31), (-0.506, 0.34), (-0.509, 0.37),
                          (-0.512, 0.40), (-0.5155, 0.43), (-0.5185, 0.46), (-0.521, 0.49), (-0.5245, 0.52),
                          (-0.5275, 0.55), (-0.5305, 0.58), (-0.534, 0.61), (-0.538, 0.64), (-0.5405, 0.67),
                          (-0.5425, 0.70), (-0.545, 0.73), (-0.547, 0.75)]),
    # The skirt's upper edge: the foot of the step it stands out by, a groove 1 to 3.5 mm deep under the doors, which
    # turns up at both ends in a sweep to the arches (read off maps from the side). PLACED over its last 3 cm at the
    # rear and 5 cm at the front, where the step fades out before the arch's lip.
    'sill': ('side', [(-1.1955, -0.0783), (-1.167, -0.0805), (-1.131, -0.1015), (-1.117, -0.1135), (-1.096, -0.1365),
                      (-1.068, -0.161), (-1.033, -0.1805), (-0.991, -0.1975), (-0.949, -0.2085), (-0.90, -0.2185),
                      (-0.851, -0.2275), (-0.80, -0.2345), (-0.75, -0.2395), (-0.65, -0.243), (-0.55, -0.2455),
                      (-0.45, -0.248), (-0.35, -0.249), (-0.25, -0.2505), (-0.15, -0.253), (-0.05, -0.2545),
                      (0.05, -0.2565), (0.15, -0.2585), (0.25, -0.2595), (0.45, -0.2595), (0.57, -0.2585),
                      (0.619, -0.2506), (0.647, -0.238), (0.675, -0.2135), (0.703, -0.175), (0.731, -0.140),
                      (0.755, -0.126), (0.80, -0.117)]),
    # The doors' upper edge, seen from above: up the A-pillar and along the roof's edge over the doors to the corner
    # over the C-pillar, a groove 0.05 to 1 mm deep, followed all the way.
    'door_top': ('top', [(0.752, 0.492), (0.746, 0.48), (0.7375, 0.45), (0.7325, 0.42), (0.726, 0.39), (0.717, 0.36),
                         (0.708, 0.33), (0.7015, 0.30), (0.6945, 0.27), (0.6875, 0.24), (0.677, 0.21), (0.672, 0.18),
                         (0.6625, 0.15), (0.6555, 0.12), (0.6445, 0.09), (0.6375, 0.06), (0.6285, 0.03), (0.617, 0.0),
                         (0.6095, -0.03), (0.601, -0.06), (0.5895, -0.09), (0.583, -0.12), (0.58, -0.15),
                         (0.5765, -0.18), (0.5735, -0.21), (0.573, -0.24), (0.5705, -0.27), (0.569, -0.30),
                         (0.5665, -0.33), (0.5655, -0.36), (0.564, -0.39), (0.5625, -0.42), (0.562, -0.45),
                         (0.5585, -0.53), (0.558, -0.63), (0.5585, -0.68), (0.5575, -0.73), (0.558, -0.83),
                         (0.5575, -0.93), (0.5575, -1.03), (0.560, -1.06), (0.5625, -1.08), (0.5655, -1.094), (0.567, -1.104)]),
    # The bonnet's rear edge, seen from above. PLACED along the front edge of the black field ahead of the windscreen,
    # which the source shows in its colours from x = 0.13 to 0.60 (it has no groove there: the bonnet runs on to the
    # glass), and run on from there to the car's middle and to the bonnet's side line.
    'bonnet_rear': ('top', [(-0.02, 0.703), (0.02, 0.703), (0.13, 0.701), (0.25, 0.695), (0.35, 0.686), (0.45, 0.669),
                            (0.55, 0.647), (0.62, 0.622), (0.66, 0.602), (0.71, 0.572)]),
    # The bonnet's side shut line, seen from above: a groove 0.2 to 0.3 mm deep from the windscreen's lower corner
    # forwards to the groove between the headlamp and the lamp on the corner.
    'bonnet_side': ('top', [(0.698, 0.49), (0.6975, 0.504), (0.6955, 0.54), (0.6945, 0.58), (0.6945, 0.66), (0.6925, 0.74),
                            (0.6905, 0.82), (0.689, 0.90), (0.687, 0.98), (0.684, 1.06), (0.682, 1.14), (0.678, 1.22),
                            (0.6755, 1.30), (0.6715, 1.38), (0.667, 1.46), (0.6625, 1.54), (0.6615, 1.60),
                            (0.662, 1.63), (0.663, 1.65)]),
    # The bonnet's front edge over the headlamp, seen from above: 3 mm behind the brink of its lip, which falls 13 mm
    # straight down to the lens (sections every 5 to 10 cm).
    'bonnet_lamp': ('top', [(0.245, 1.80), (0.262, 1.784), (0.272, 1.772), (0.285, 1.757), (0.30, 1.742), (0.315, 1.731),
                            (0.33, 1.721), (0.36, 1.711), (0.40, 1.6995), (0.45, 1.681), (0.50, 1.667), (0.55, 1.653),
                            (0.60, 1.637), (0.63, 1.625), (0.66, 1.617), (0.70, 1.605)]),
    # The groove between the bonnet and the frame round the grille, in the front face's view, 1.4 to 1.9 mm deep.
    'grille_top': (NOSE_VIEW, [(-0.02, 0.0825), (0.02, 0.0825), (0.10, 0.083), (0.18, 0.083), (0.26, 0.0825),
                               (0.29, 0.0825)]),
    # The lamp on the corner, round three sides: a groove 0.2 to 1.6 mm deep, from the groove between it and the
    # headlamp outwards, round its end and back in. The wing ends on it.
    'corner_lamp_edge': (NOSE_VIEW, [(0.592, 0.125), (0.606, 0.1255), (0.64, 0.1255), (0.655, 0.1234), (0.676, 0.1185),
                                     (0.690, 0.1066), (0.6984, 0.087), (0.7015, 0.059), (0.7005, 0.024), (0.697, -0.001),
                                     (0.687, -0.018), (0.669, -0.025), (0.648, -0.0262), (0.60, -0.0265),
                                     (0.575, -0.0268)]),
    # The end of the wing under the lamps, straight down from the groove between them to the bumper. PLACED: the
    # strip under the lamps runs on from the wing to the grille without a line.
    'strip_end': (NOSE_VIEW, [(0.590, -0.01), (0.590, -0.04), (0.590, -0.08)]),
    # The groove between the front face and the bumper's sloping top, 1 to 2 mm deep, from the car's middle round to
    # the arch's lip: the wing's lower edge as well, and the bumper's upper one.
    'front_low': (NOSE_VIEW, [(-0.02, -0.0575), (0.02, -0.0575), (0.07, -0.0568), (0.28, -0.0565), (0.42, -0.058),
                              (0.56, -0.059), (0.70, -0.0600), (0.77, -0.0600), (0.842, -0.0605)]),
    # The arches' openings: the crest of the lip each wing ends on (blender/cast_wheel.py), from the front
    # bumper's upper edge over the wheel to the skirt's edge.
    'arch_front': ('side', [(1.360, -0.078), (1.345, -0.057), (1.314, -0.024), (1.277, 0.004), (1.237, 0.025),
                            (1.194, 0.041), (1.150, 0.050), (1.106, 0.055), (1.060, 0.055), (1.015, 0.049),
                            (0.971, 0.037), (0.929, 0.019), (0.888, -0.004), (0.851, -0.033), (0.820, -0.068),
                            (0.792, -0.106), (0.778, -0.135)]),
    # The wing's rear upper edge across the foot of the A-pillar, seen from above, from where the door's shut line
    # comes over the shoulder in to the windscreen's lower corner. PLACED: the pillar runs into the wing without a line.
    'pillar_foot': ('top', [(0.765, 0.485), (0.7505, 0.491), (0.735, 0.4965), (0.715, 0.5015), (0.6975, 0.504),
                            (0.685, 0.505)]),
    # The front door's window, all round: the outer edge of its black frame, where the paint ends, read off the
    # source's colours. The black field at the mirror's foot is in it. Straight on behind the mirror.
    'door_glass': ('side', [(-0.4593, 0.707), (-0.488, 0.7055), (-0.5000, 0.6948), (-0.4561, 0.3478), (-0.4419, 0.3089),
                            (-0.4304, 0.2991), (-0.4113, 0.2939), (0.193, 0.2717), (0.345, 0.2688), (0.419, 0.2683),
                            (0.4337, 0.2823), (0.4345, 0.305), (0.427, 0.340), (0.413, 0.366), (0.380, 0.3995),
                            (0.335, 0.429), (0.275, 0.4665), (0.1569, 0.5379), (0.1303, 0.555), (0.0599, 0.596),
                            (0.037, 0.6094), (-0.0732, 0.6659), (-0.1494, 0.6837), (-0.4593, 0.707)], True),
    # The rear door's rear edge: down its frame on the C-pillar (0.02 to 0.05 mm deep, followed), its shut line down the
    # flank (0.2 to 0.4 mm at the belt, read off a map below it) and on round the arch, 4 cm outside its lip, to the
    # skirt's end.
    'door_rear': ('side', [(-1.052, 0.758), (-1.075, 0.740), (-1.119, 0.70), (-1.155, 0.66), (-1.186, 0.62),
                           (-1.218, 0.58), (-1.254, 0.54), (-1.287, 0.50), (-1.317, 0.46), (-1.350, 0.42),
                           (-1.3825, 0.38), (-1.4025, 0.345), (-1.4125, 0.31), (-1.4105, 0.28), (-1.4065, 0.25),
                           (-1.4000, 0.22), (-1.3935, 0.19), (-1.386, 0.155), (-1.379, 0.125), (-1.368, 0.10),
                           (-1.350, 0.078), (-1.32, 0.052), (-1.28, 0.028), (-1.242, 0.004), (-1.215, -0.017),
                           (-1.194, -0.037), (-1.178, -0.060), (-1.167, -0.0805), (-1.160, -0.100)]),
    # The rear arch's opening: the crest of its lip (blender/cast_wheel.py), from the bumper over the wheel to the
    # skirt's end.
    'arch_rear': ('side', [(-1.783, -0.034), (-1.768, -0.019), (-1.728, 0.011), (-1.685, 0.037), (-1.641, 0.055),
                           (-1.595, 0.069), (-1.548, 0.076), (-1.501, 0.080), (-1.453, 0.077), (-1.406, 0.070),
                           (-1.359, 0.055), (-1.314, 0.034), (-1.271, 0.008), (-1.234, -0.027), (-1.1970, -0.067),
                           (-1.1850, -0.088)]),
    # The rear door's window with the black field behind it, all round, as the front one.
    'rear_glass': ('side', [(-0.5623, 0.47), (-0.5759, 0.6691), (-0.5819, 0.695), (-0.6018, 0.7097), (-0.85, 0.7157),
                            (-1.0383, 0.7111), (-1.0708, 0.6986), (-1.0883, 0.6845), (-1.2446, 0.4838),
                            (-1.3211, 0.3699), (-1.3268, 0.3511), (-1.315, 0.3367), (-1.2814, 0.3298),
                            (-1.1107, 0.3195), (-0.5805, 0.3016), (-0.5595, 0.3155), (-0.5568, 0.327),
                            (-0.5623, 0.47)], True),
    # The windscreen, seen from above. Its side edge from its lower corner up the A-pillar, its upper edge along the
    # roof (0.7 to 1 mm deep) and its lower edge, where the bonnet meets the glass (under the wipers from x = 0.2 to
    # 0.35, where the line is carried straight on): all grooves, followed.
    'screen_side': ('top', [(0.6995, 0.515), (0.6975, 0.504), (0.6905, 0.48), (0.6805, 0.44), (0.670, 0.40),
                            (0.661, 0.36), (0.6515, 0.32), (0.640, 0.28), (0.629, 0.24), (0.6195, 0.20), (0.608, 0.16),
                            (0.5965, 0.12), (0.585, 0.08), (0.5715, 0.04), (0.5535, 0.0), (0.541, -0.04),
                            (0.533, -0.065)]),
    'screen_upper': ('top', [(-0.02, -0.0275), (0.02, -0.0275), (0.06, -0.0275), (0.12, -0.028), (0.18, -0.031),
                             (0.24, -0.035), (0.30, -0.0395), (0.36, -0.044), (0.42, -0.0495), (0.48, -0.053),
                             (0.56, -0.056)]),
    'screen_lower': ('top', [(0.715, 0.5025), (0.6975, 0.504), (0.65, 0.510), (0.60, 0.5195), (0.50, 0.542),
                             (0.40, 0.5625), (0.30, 0.574), (0.20, 0.5805), (0.15, 0.585), (0.05, 0.590),
                             (0.02, 0.5905), (-0.02, 0.5905)]),
    # The rear screen, seen from above: its upper edge, its side down the C-pillar and its lower edge, all grooves (0.4
    # to 1.5 mm), run on past the glass's corner to the boot lid's: the lid begins at the glass. (The source has the
    # lid's own front edge 2 cm behind it, a groove of half a millimetre, which is left out.)
    'backlight_upper': ('top', [(-0.02, -1.3785), (0.02, -1.3785), (0.06, -1.3785), (0.12, -1.3765), (0.18, -1.373),
                                (0.24, -1.3685), (0.30, -1.3635), (0.36, -1.3565), (0.42, -1.345), (0.48, -1.3335),
                                (0.52, -1.326), (0.545, -1.321)]),
    'backlight_side': ('top', [(0.5135, -1.30), (0.520, -1.32), (0.5315, -1.36), (0.541, -1.40), (0.5545, -1.44),
                               (0.570, -1.48), (0.581, -1.52), (0.5925, -1.56), (0.602, -1.60), (0.611, -1.64),
                               (0.6205, -1.68), (0.6315, -1.72), (0.6385, -1.76), (0.6435, -1.7765), (0.648, -1.79)]),
    'backlight_lower': ('top', [(-0.02, -1.846), (0.02, -1.846), (0.06, -1.846), (0.12, -1.8435), (0.18, -1.8405),
                                (0.24, -1.8370), (0.30, -1.8315), (0.36, -1.8270), (0.42, -1.8210), (0.48, -1.8110),
                                (0.54, -1.8015), (0.60, -1.787), (0.6435, -1.7765), (0.655, -1.779), (0.668, -1.7815)]),
    # The foot of the C-pillar, seen from above, from the rear door's edge at the belt back to the boot lid's front
    # corner. PLACED along the shoulder down to z = -1.67; from there it is the line the source shows round the foot
    # of the pillar (a groove 0.1 to 0.3 mm deep; its upper part, up the pillar to the roof, is left out).
    'c_foot': ('top', [(0.797, -1.392), (0.780, -1.43), (0.768, -1.50), (0.753, -1.58), (0.732, -1.645),
                       (0.718, -1.675), (0.712, -1.705), (0.698, -1.74), (0.680, -1.767), (0.667, -1.7785),
                       (0.655, -1.779), (0.6435, -1.7765), (0.636, -1.7748)]),
    # The boot lid's side shut line, in the lid's view: along the deck and, from under the wing's end, down the rear
    # face to the tail lamp, a groove 0.1 to 0.5 mm deep. Between -1.28 and -1.49 the wing lies over it: PLACED there.
    'lid_side': (LID_VIEW, [(0.6555, -0.955), (0.6555, -0.98), (0.654, -1.01), (0.652, -1.04), (0.6495, -1.07),
                            (0.6475, -1.10), (0.644, -1.13), (0.6395, -1.16), (0.6365, -1.19), (0.635, -1.22),
                            (0.6345, -1.28), (0.6345, -1.34), (0.635, -1.40), (0.637, -1.44), (0.641, -1.475),
                            (0.6455, -1.49), (0.653, -1.5235), (0.6590, -1.553), (0.6645, -1.583), (0.668, -1.61)]),
    # The line across the rear face at the tail lamps' upper edge: the boot lid's lower edge over the number
    # plate's recess (a step) and over the lamps (a groove of half a millimetre).
    'lamp_line': (TAIL_VIEW, [(-0.02, 0.1925), (0.02, 0.1925), (0.20, 0.1935), (0.36, 0.1957), (0.48, 0.1965),
                              (0.60, 0.1957), (0.66, 0.1957), (0.70, 0.196)]),
    # The tail lamp's outline where the rear wing meets it: from the boot lid's side line out along its upper
    # edge, round its end on the corner (1 to 1.6 mm deep) and back in along its lower edge (0.4 mm).
    'tail_lamp_edge': (TAIL_VIEW, [(0.63, 0.1957), (0.66, 0.1957), (0.72, 0.196), (0.753, 0.194), (0.772, 0.187),
                                   (0.782, 0.176), (0.787, 0.164), (0.7895, 0.134), (0.792, 0.10), (0.7905, 0.075),
                                   (0.786, 0.065), (0.775, 0.061), (0.72, 0.058), (0.66, 0.0575), (0.63, 0.0575)]),
    # The end of the rear wing under the lamp, straight down from the boot lid's side line to the bumper. PLACED.
    'tail_strip_end': (TAIL_VIEW, [(0.655, 0.08), (0.655, 0.02), (0.655, -0.03)]),
    # The upper edge of the panel under the number plate's recess and the tail lamps: 3 mm under the recess's brink
    # and along the groove under the lamps.
    'tail_low': (TAIL_VIEW, [(-0.02, 0.042), (0.02, 0.042), (0.26, 0.042), (0.28, 0.0435), (0.30, 0.0505), (0.32, 0.0565),
                             (0.40, 0.057), (0.52, 0.0568), (0.62, 0.0575), (0.69, 0.0577)]),
    # The groove between the rear face and the bumper's sloping top, 0.5 to 2.7 mm deep, from the car's middle round
    # the corner to the arch: the rear wing's lower edge as well, and the bumper's upper one.
    'rear_low': (TAIL_VIEW, [(-0.02, -0.0075), (0.02, -0.0075), (0.16, -0.0065), (0.72, -0.0065), (0.90, -0.006),
                             (1.10, -0.0065), (1.20, -0.007), (1.27, -0.0085), (1.285, -0.0115), (1.306, -0.0165)]),
    # The grille's opening in the frame between the headlamps, 3 mm outside its brinks (sections).
    'grille_edge': (NOSE_VIEW, [(-0.02, 0.056), (0.02, 0.056), (0.198, 0.056), (0.212, 0.052), (0.219, 0.042),
                                (0.219, 0.008), (0.212, -0.002), (0.198, -0.006), (0.02, -0.006), (-0.02, -0.006)]),
    # The headlamp's inner edge (a groove 0.5 to 3 mm deep) and the lamps' lower edge (0.4 to 1.3 mm; the wiper
    # lies across it), where the frame round the grille and the strip under the lamps end.
    'lamp_inner': (NOSE_VIEW, [(0.281, 0.092), (0.2735, 0.0825), (0.2665, 0.066), (0.2605, 0.044), (0.2555, 0.024),
                               (0.253, 0.0), (0.2525, -0.02), (0.2525, -0.045)]),
    'lamp_low': (NOSE_VIEW, [(0.235, -0.0285), (0.30, -0.028), (0.42, -0.0275), (0.55, -0.027), (0.61, -0.0265)]),
    # The front bumper with its spoiler, in its own view. Its lower edge, the blade's (it has the same height all the
    # way), and its end on the arch's lip, 3 mm inside the lip (blender/cast_wheel.py).
    'bumper_low': (FRONT_BUMPER_VIEW, [(-0.02, -0.4445), (0.40, -0.4445), (0.75, -0.4445), (0.90, -0.4445),
                                       (0.975, -0.4445)]),
    'bumper_end': ('side', [(1.440, -0.465), (1.439, -0.42), (1.436, -0.36), (1.432, -0.314), (1.426, -0.267),
                            (1.418, -0.222), (1.408, -0.178), (1.396, -0.134), (1.374, -0.094), (1.352, -0.063),
                            (1.342, -0.050)]),
    # The two air intakes across the bumper, each from the middle of its upper edge round its end to the middle of its
    # lower edge, 3 mm outside its brinks: the one behind the number plate, which hides its upper edge (level with
    # what shows beside the plate), and the slot along the spoiler, with the posts that divide it set back in it.
    'intake_edge': (FRONT_BUMPER_VIEW, [(-0.02, -0.168), (0.02, -0.168), (0.330, -0.168), (0.348, -0.173),
                                        (0.357, -0.188), (0.357, -0.245), (0.350, -0.261), (0.332, -0.269),
                                        (0.02, -0.269), (-0.02, -0.269)]),
    'slot_edge': (FRONT_BUMPER_VIEW, [(-0.02, -0.302), (0.02, -0.302), (0.35, -0.302), (0.70, -0.302), (0.745, -0.306),
                                      (0.760, -0.317), (0.760, -0.332), (0.745, -0.342), (0.70, -0.3475),
                                      (0.35, -0.3475), (0.02, -0.3475), (-0.02, -0.3475)]),
    # The fog lamp's recess in the bumper, all round, 3 mm outside its brinks, and the lens at its bottom.
    'fog': (FRONT_BUMPER_VIEW, [(0.514, -0.113), (0.677, -0.113), (0.689, -0.124), (0.689, -0.216), (0.677, -0.228),
                                (0.514, -0.228), (0.501, -0.216), (0.501, -0.124), (0.514, -0.113)], True),
    'fog_lens': (FRONT_BUMPER_VIEW, [(0.521, -0.127), (0.664, -0.127), (0.670, -0.133), (0.670, -0.208), (0.664, -0.214),
                                     (0.521, -0.214), (0.515, -0.208), (0.515, -0.133), (0.521, -0.127)], True),
    # The rear bumper, in its own view: its lower edge, 6 mm above the body's, without the notch the source has round
    # the tail pipe (the panel is the same on both sides of the car, which has one pipe), and its end on the arch's
    # lip, 3 mm inside the lip.
    'rear_bumper_low': (REAR_BUMPER_VIEW, [(-0.02, -0.274), (0.45, -0.274), (0.66, -0.274), (0.80, -0.279), (0.90, -0.292),
                                           (1.00, -0.313), (1.10, -0.331), (1.20, -0.3405), (1.236, -0.3405)]),
    'rear_bumper_end': ('side', [(-1.9095, -0.346), (-1.904, -0.335), (-1.899, -0.325), (-1.891, -0.287), (-1.876, -0.236),
                                 (-1.863, -0.187), (-1.844, -0.141), (-1.822, -0.098), (-1.796, -0.057),
                                 (-1.766, -0.021), (-1.750, -0.004)]),
    # The skirt under the doors: its ends on the arches' lips and its lower edge, 8 mm above the body's
    # (PLACED: it is rolled in under the car; sections every 40 cm).
    'sill_end_front': ('side', [(0.806, -0.086), (0.792, -0.106), (0.771, -0.150), (0.752, -0.195), (0.740, -0.243),
                                (0.733, -0.293), (0.729, -0.34), (0.727, -0.42)]),
    'sill_end_rear': ('side', [(-1.2100, -0.048), (-1.1970, -0.067), (-1.1745, -0.111), (-1.158, -0.159), (-1.144, -0.209),
                               (-1.137, -0.261), (-1.133, -0.314), (-1.131, -0.35), (-1.130, -0.41)]),
    'sill_low': ('side', [(0.76, -0.405), (0.68, -0.404), (0.40, -0.393), (0.0, -0.382), (-0.50, -0.373), (-0.90, -0.374),
                          (-1.08, -0.380), (-1.16, -0.383)]),
    # The headlamp's lens and the corner lamp's, each all round, 4 mm inside the grooves round them.
    'headlamp': (NOSE_VIEW, [(0.2565, -0.024), (0.586, -0.024), (0.587, 0.0), (0.5885, 0.04), (0.5925, 0.08),
                             (0.597, 0.10), (0.6015, 0.1195), (0.56, 0.1195), (0.34, 0.1195), (0.3195, 0.1155),
                             (0.296, 0.0985), (0.279, 0.078), (0.271, 0.064), (0.265, 0.044), (0.260, 0.024),
                             (0.2575, 0.0), (0.2565, -0.024)], True),
    'corner_lamp': (NOSE_VIEW, [(0.594, -0.0225), (0.648, -0.022), (0.667, -0.021), (0.683, -0.015), (0.692, 0.0),
                                (0.6965, 0.024), (0.6975, 0.059), (0.6945, 0.086), (0.687, 0.1035), (0.674, 0.1148),
                                (0.655, 0.1195), (0.64, 0.1213), (0.6105, 0.1213), (0.605, 0.10), (0.6005, 0.08),
                                (0.5965, 0.04), (0.595, 0.0), (0.594, -0.0225)], True),
    # The tail lamp's lens, 4 mm inside the grooves round it: its upper edge from its inner end outwards and on
    # round its end on the corner, its lower edge, and its inner end, on the brink of the number plate's recess.
    'lens_top': (TAIL_VIEW, [(0.29, 0.1915), (0.3085, 0.192), (0.66, 0.1917), (0.72, 0.192), (0.751, 0.190),
                             (0.769, 0.183), (0.778, 0.174), (0.783, 0.163), (0.7855, 0.134), (0.788, 0.10),
                             (0.7865, 0.076), (0.783, 0.069), (0.776, 0.060)]),
    'lens_low': (TAIL_VIEW, [(0.29, 0.061), (0.3085, 0.061), (0.52, 0.0608), (0.66, 0.0615), (0.72, 0.062),
                             (0.775, 0.065), (0.80, 0.067)]),
    'lens_inner': (TAIL_VIEW, [(0.3085, 0.21), (0.3085, 0.12), (0.3085, 0.045)]),
}
# How far each line that is straight or evenly curved on the car may leave its measured points (cast.seam()).
FAIR = {name: 0.003 for name in ('door_top', 'door_mid', 'screen_side', 'screen_upper', 'screen_lower', 'backlight_upper',
                                 'backlight_side', 'bonnet_side', 'door_glass', 'rear_glass', 'front_low', 'rear_low',
                                 'grille_top')}
# What a panel's surface is carried on under, as outlines: parts of their own later, or left off.
WITHOUT = {
    # The door handles, the lock under the front one, and the mirror, which stands in the front corner of the window.
    'handle_front': ('side', [(-0.43, 0.175), (-0.215, 0.175), (-0.215, 0.258), (-0.43, 0.258), (-0.43, 0.175)]),
    'lock': ('side', [(-0.42, 0.12), (-0.375, 0.12), (-0.375, 0.165), (-0.42, 0.165), (-0.42, 0.12)]),
    'handle_rear': ('side', [(-1.31, 0.20), (-1.10, 0.20), (-1.10, 0.287), (-1.31, 0.287), (-1.31, 0.20)]),
    # The black strip along the flank, 4 to 5 cm high and 2 to 4 mm proud, from the front wing to the rear arch.
    'flank_strip': ('side', [(0.82, -0.132), (0.60, -0.129), (0.15, -0.118), (-0.45, -0.106), (-1.20, -0.093),
                             (-1.20, -0.027), (-0.45, -0.040), (0.15, -0.052), (0.60, -0.063), (0.82, -0.066),
                             (0.82, -0.132)]),
    'mirror': ('side', [(0.225, 0.245), (0.45, 0.245), (0.45, 0.44), (0.225, 0.44), (0.225, 0.245)]),
    # The badges on the front wing.
    'wing_badges': ('side', [(0.565, -0.055), (0.645, -0.055), (0.645, 0.045), (0.565, 0.045), (0.565, -0.055)]),
    # The wipers on the windscreen and ahead of it, seen from above: they lie differently on the car's two sides.
    'wipers': ('top', [(-0.02, 0.46), (0.665, 0.46), (0.665, 0.67), (-0.02, 0.67), (-0.02, 0.46)]),
    # The headlamp's wiper, in the front face's view.
    'lamp_wiper': (NOSE_VIEW, [(0.355, -0.048), (0.50, -0.046), (0.53, -0.062), (0.545, -0.080), (0.58, -0.080), (0.58, -0.03), (0.53, 0.004), (0.48, 0.016), (0.355, -0.008), (0.355, -0.048)]),
    # The badge in the grille, which stands out over its frame.
    'badge': (NOSE_VIEW, [(-0.02, -0.02), (0.085, -0.02), (0.085, 0.07), (-0.02, 0.07), (-0.02, -0.02)]),
    # A pimple in the middle of the front spoiler, and the boot lid's lock, seen from behind.
    'lip_middle': (FRONT_BUMPER_VIEW, [(-0.02, -0.405), (0.03, -0.405), (0.03, -0.360), (-0.02, -0.360), (-0.02, -0.405)]),
    'lid_lock': ('rear', [(-0.02, 0.207), (0.042, 0.207), (0.042, 0.297), (-0.02, 0.297), (-0.02, 0.207)]),
    # The deck under the wing, whose blade all but touches it, and what is left of the wing's ends beside it once the
    # wing is taken off, seen from above.
    'under_wing': ('top', [(-0.02, -2.43), (0.30, -2.42), (0.60, -2.37), (0.60, -2.23), (-0.02, -2.23), (-0.02, -2.43)]),
    'wing_foot': ('top', [(0.55, -2.365), (0.66, -2.36), (0.73, -2.34), (0.765, -2.27), (0.768, -2.07),
                          (0.55, -2.07), (0.55, -2.365)]),
    # The same place on the rear wing, in that panel's own view: where the wing's end stands on it.
    'wing_end': (QUARTER_VIEW, [(-1.2, -0.724), (-1.426, -0.839), (-1.384, -0.877), (-1.324, -0.919), (-1.149, -0.81),
                                (-1.2, -0.724)]),
    # The notch in the rear bumper round the tail pipe.
    'pipe_notch': (REAR_BUMPER_VIEW, [(0.44, -0.33), (0.76, -0.33), (0.76, -0.213), (0.44, -0.213), (0.44, -0.33)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.
bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The same without the wing on the boot lid (the part `wing`): every triangle with a point behind z = -2.15 that
# is more than a centimetre over the lid and the deck where the wing's blade is, or has a face of the car that
# looks upwards between 3 mm and 11 cm straight under it (the wing's ends, which come down to the deck: their
# undersides are only millimetres over it). The lid's own rear edge has the rear face under it, which looks
# backwards, and stays. What lies under the wing is measured and cast from this one.
bare = Source.__new__(Source)
_x, _y, _z = np.abs(source.co[:, 0]), source.co[:, 2], -source.co[:, 1]
_zone = (_z < -2.15) & (_x < 0.76)
_over = np.interp(_x, [0, 0.3, 0.55, 0.65, 0.69, 0.74], [0.403, 0.398, 0.384, 0.377, 0.362, 0.345])
_wing = _zone & (_y > _over)
_blade = _wing.copy()
for _i in np.nonzero(_zone & (_y > 0.28) & ~_wing)[0]:
    _from, _left = Vector(source.co[_i]) - Vector((0, 0, 0.003)), 0.107
    while _left > 0:
        _at, _normal, _, _far = source.tree.ray_cast(_from, Vector((0, 0, -1)), _left)
        if _at is None:
            break
        if _normal.z > 0.5:
            _wing[_i] = True
            break
        _from, _left = _at - Vector((0, 0, 0.001)), _left - _far - 0.001
_gone = _wing[source.tris].any(axis=1)
# Where the wing stood on the car (its stalk and the feet of its ends) that leaves holes: each is closed with a fan
# of triangles from the middle of its rim, so that nothing cast or measured there falls through into the boot.
_edges = np.sort(np.concatenate([source.tris[:, [0, 1]], source.tris[:, [1, 2]], source.tris[:, [2, 0]]]), axis=1)
_of_gone = np.concatenate([_gone] * 3)
_kept, _cut = (set(map(tuple, _edges[m])) for m in (~_of_gone, _of_gone))
_rim = np.array(sorted(_kept & _cut))
_group = np.arange(len(source.co))  # the rims' points, grouped into rims: joined along the rims' edges
for _ in range(200):
    _low = np.minimum(_group[_rim[:, 0]], _group[_rim[:, 1]])
    if (_group[_rim[:, 0]] == _low).all() and (_group[_rim[:, 1]] == _low).all():
        break
    np.minimum.at(_group, _rim[:, 0], _low)
    np.minimum.at(_group, _rim[:, 1], _low)
    _group = _group[_group]
_caps, _middles = [], []
for _g in np.unique(_group[_rim[:, 0]]):
    _mine = _rim[_group[_rim[:, 0]] == _g]
    _middles.append(source.co[np.unique(_mine)].mean(axis=0))
    _caps += [(a, b, len(source.co) + len(_middles) - 1) for a, b in _mine]
bare.co = np.vstack([source.co, _middles])
bare.tris = np.vstack([source.tris[~_gone], np.array(_caps, dtype=source.tris.dtype).reshape(-1, 3)])
bare.tree = BVHTree.FromPolygons(bare.co.tolist(), bare.tris.tolist())
print(f'the wing: {_gone.sum()} triangles taken off, {len(_middles)} holes closed with {len(_caps)} triangles')


class Flat:
    """A source that is a plane in one view: the height `at` everywhere. The grille's field is cast from it: bars
    with gaps right through between them have no surface to fit a plane to."""

    def __init__(self, source, view, at):
        self.source, self.view, self.at = source, view, at

    def mean_height(self, view, uv, side=1):
        return np.full(len(uv), self.at) if view == self.view else self.source.mean_height(view, uv, side)

    def height(self, view, uv, side=1):
        return np.full(len(uv), self.at) if view == self.view else self.source.height(view, uv, side)

    def __getattr__(self, name):
        return getattr(self.source, name)


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm. The
    bumpers are cast from it: neither side has a detail the other lacks, and taking the lower side where they
    differ most gives a surface crumpled into patches (as on the Sora)."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


class Unplated(Even):
    """The front bumper without its number plate: in the bumper's view, where the plate stands, the height is what the
    bumper has at the same level just beside it, moved with the bumper's bow across the car as it is over the plate."""

    FIELD = (0.290, -0.264, -0.098)  # |u| under, v from and to

    def height(self, view, uv, side=1):
        h = np.array(super().height(view, uv, side), float)
        if view == FRONT_BUMPER_VIEW:
            wide, low, high = self.FIELD
            k = (np.abs(uv[:, 0]) < wide) & (uv[:, 1] > low) & (uv[:, 1] < high)
            if k.any():
                u, v = uv[k].T
                at = lambda a, b: super(Unplated, self).height(view, np.column_stack([a, np.broadcast_to(b, a.shape)]), side)
                h[k] = at(np.full(len(u), wide), v) + at(u, high) - at(np.full(len(u), wide), high)
        return h


SEAM = 0.001  # a seam's points follow it within a millimetre: each is triangles in two panels' rolled edges
seams = {name: seam(Unplated(bare) if name in ('intake_edge', 'front_low') else bare, line[0], line[1], corners=len(line) > 2, tolerance=SEAM, fair=FAIR.get(name))
         for name, line in MEASURED.items()}
seams.update({name: seam(bare, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
# The windscreen's lower edge lies under the wipers, and its height with them: it is put on the glass, an even sheet
# (order 3) fitted without them.
_lift, _flat, _ = frame('top', 1)
_glass = fitted(bare, 'the glass at its foot', 'top', 1, np.array([(-0.50, 0.0), (0.50, 0.0), (0.60, 0.50), (-0.60, 0.50)]),
                without=[_flat(seams['wipers'])[0], _flat(seams['wipers'] * [-1, 1, 1])[0]], order=3)
_foot = _flat(seams['screen_lower'])[0]
seams['screen_lower'] = _lift(_foot, _glass(_foot))
# So do the headlamp's lower edge and the bumper's under its wiper: the height there is the curve through what lies
# on either side of it.
_lift, _flat, _ = frame(NOSE_VIEW, 1)
for _name in ('lamp_low', 'front_low'):
    _foot, _high = _flat(seams[_name])
    _wiper = (_foot[:, 0] > 0.33) & (_foot[:, 0] < 0.58)
    _by = ~_wiper & (_foot[:, 0] > 0.10) & (_foot[:, 0] < 0.68)
    _high[_wiper] = np.polyval(np.polyfit(_foot[_by, 0], _high[_by], 3), _foot[_wiper, 0])
    seams[_name] = _lift(_foot, _high)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from the middle of its rear edge out to its side line, forwards along
# that to the lamps, in along the brink of its lip over the headlamp and on along the grille's frame.
made = panel(bare, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', ('-bonnet_lamp', 0.002, 0.018), '-grille_top', [(0.0, 1.86), (0.0, 0.60)]], mirror=True,
             limit=1400, picture=picture('bonnet'))
# A front door from the skirt to its shut line on the A-pillar and the roof, seen from the side: its skin and the
# frame round its window, with the glass in the window's opening, in the same part.
made += panel(bare, seams, 'body_door_front', 'paint', 'side', ['sill', 'door_front', 'door_top', '-door_mid'],
              pair=True, without=['handle_front', 'lock', 'mirror', 'flank_strip'], openings=[['door_glass']], limit=800,
              picture=picture('door_front'))
made += panel(bare, seams, 'body_door_front', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=100)
# A front wing turns from the flank over its shoulder onto the top, where the bonnet's shut line is, and round the
# lamp on the corner to the strip under the lamps. It is unrolled round an axis inside it. It ends on the lip of
# the arch's opening, where its edge is rolled 25 mm in.
made += panel(bare, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', ('corner_lamp_edge', 0.002, 0.012), 'strip_end', 'front_low',
               ('arch_front', 0.002, 0.025), '-sill'], pair=True, without=['wing_badges', 'flank_strip'], limit=900,
              picture=picture('wing'))
# A rear door, as the front one: its skin from the skirt up to the frame's upper edge, down its frame's edge on the
# C-pillar and on round the arch, with one opening for its glass and the black field behind it.
made += panel(bare, seams, 'body_door_rear', 'paint', 'side', ['sill', 'door_mid', 'door_top', 'door_rear'],
              pair=True, without=['handle_rear', 'flank_strip'], openings=[['rear_glass']], limit=800, picture=picture('door_rear'))
made += panel(bare, seams, 'body_door_rear', 'glass', 'side', ['rear_glass'], pair=True, rolled=False, order=3,
              limit=100)
# The windscreen, seen from the front and above: its left half, mirrored. Like every glass it is one even sheet (a
# polynomial of order 3).
made += panel(bare, seams, 'body_screen', 'glass', SCREEN_VIEW,
              ['screen_upper', '-screen_side', 'screen_lower', [(0.0, -0.25), (0.0, 0.60)]], mirror=True,
              rolled=False, without=['wipers'], order=3, limit=260)
# The roof with the A-pillars and the C-pillars, seen from above: its left half, from the middle of the rear
# screen's upper edge forwards to the windscreen, down the windscreen's side to the foot of the A-pillar, back
# along the doors' frames, down the rear door's frame on the C-pillar to the belt, back along the pillar's foot to
# the boot lid's corner, and up the rear screen's side.
made += panel(bare, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.42), (0.0, 0.0)], 'screen_upper', '-screen_side', '-pillar_foot', 'door_top', 'door_rear',
               'c_foot', '-backlight_side', '-backlight_upper'], mirror=True,
              tolerance=0.002, limit=2200, picture=picture('roof'))
# The rear screen, seen from above.
made += panel(bare, seams, 'body_backlight', 'glass', 'top',
              ['backlight_upper', 'backlight_side', '-backlight_lower', [(0.0, -1.88), (0.0, -1.32)]], mirror=True,
              rolled=False, order=3, limit=200)
# The cowl between the bonnet and the windscreen, seen from above: its left half, black plastic, cast under the
# wipers (the lower of the car's two sides is taken).
made += panel(bare, seams, 'body_cowl', 'black', 'top',
              ['bonnet_rear', '-bonnet_side', 'screen_lower', [(0.0, 0.56), (0.0, 0.73)]], mirror=True,
              without=['wipers'], limit=300, picture=picture('cowl'))
# The boot lid, seen from behind and above with the wing taken off: its left half, from the rear screen back along
# its side line, over its rear edge and down the rear face to the line over the number plate's recess and the tail
# lamps, without its lock. Where the wing's ends stood, the lid is carried on under what is left of them.
made += panel(bare, seams, 'body_bootlid', 'paint', LID_VIEW,
              ['backlight_lower', 'lid_side', '-lamp_line', [(0.0, -1.70), (0.0, -0.98)]], mirror=True,
              without=['wing_foot', 'under_wing', 'lid_lock'], limit=1100, picture=picture('bootlid'))
# A rear wing, in one piece, seen from the side, above and behind at once: its top beside the boot lid from the
# C-pillar's foot back, its flank from the rear door back, and its end round the rear corner onto the rear face as
# far as the lid's side line, down to the lip of the arch and the bumper, and round the outer end of the tail lamp.
made += panel(bare, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['-door_rear', 'c_foot', 'lid_side', 'tail_lamp_edge', 'tail_strip_end', 'rear_low',
               ('arch_rear', 0.002, 0.025), 'sill'], pair=True, without=['wing_end'], limit=1200,
              picture=picture('quarter'))
# The panel under the number plate's recess, and the strip under each lamp in to the rear wing's end, unrolled round
# the corner.
made += panel(bare, seams, 'body_tail', 'paint', TAIL_VIEW,
              ['tail_low', 'tail_strip_end', '-rear_low', [(0.0, -0.07), (0.0, 0.10)]], mirror=True, limit=160)
# The tail lamp, unrolled round the rear corner: one part in five fields, smoked as on the car in the photographs:
# the inner end, the reversing lamp, the rear fog lamp's dark red, the brake lamp and the indicator on the corner. The
# lines between them are the ones the source shows, in its colours or as grooves, but the fog lamp's, which is PLACED.
TAIL_FIELDS = [('smoked', 0.3085), ('smoked_reverse', 0.48), ('fog', 0.555), ('tail', 0.61), ('smoked', 0.71)]
for k, (colour, start) in enumerate(TAIL_FIELDS):
    first = 'lens_inner' if k == 0 else [(start, 0.21), (start, 0.04)]
    last = [[(TAIL_FIELDS[k + 1][1], 0.04), (TAIL_FIELDS[k + 1][1], 0.21)]] if k + 1 < len(TAIL_FIELDS) else []
    made += panel(bare, seams, 'taillight', colour, TAIL_VIEW, [first, 'lens_low', *last, '-lens_top'], pair=True,
                  rolled=False, joins=False, limit=60)
# The car's front face between the headlamps, with the strip under them out to the wings' ends, unrolled round the
# corner: its left half, from the bonnet's front edge down to the bumper. The grille is a hole in it.
made += panel(bare, seams, 'body_grille', 'paint', NOSE_VIEW,
              [[(0.0, 0.11), (0.0, 0.03)], '~grille_edge', [(0.0, 0.02), (0.0, -0.10)], 'front_low', '-strip_end',
               '-lamp_low', '-lamp_inner', '-grille_top'], mirror=True, without=['lamp_wiper', 'badge'], sunk=0.045,
              limit=300, picture=picture('grille'))
# The grille's field, in the same part: a black plane where the source has its floor.
made += panel(Flat(bare, NOSE_VIEW, 0.20), seams, 'body_grille', 'black', NOSE_VIEW,
              ['grille_edge', [(0.0, -0.03), (0.0, 0.08)]], mirror=True, order=1, rolled=False, joins=False,
              limit=40)
# The headlamp's lens, which is clear ('lens': the game draws it as its cover, over what is laid inside the lamp,
# further down), and the lens of the lamp on the corner beside it, clear too, as on the car in the photographs, with an
# amber bulb behind it; each as the source has it in its hole.
made += panel(bare, seams, 'headlight', 'lens', NOSE_VIEW, ['headlamp'], pair=True, rolled=False, joins=False,
              without=['lamp_wiper'], limit=80)
made += panel(bare, seams, 'blinker', 'lens', NOSE_VIEW, ['corner_lamp'], pair=True, rolled=False, joins=False,
              limit=80)
# The front bumper with its spoiler, unrolled round its corner: its left half, from the middle of its lower edge
# round to the arch, up the arch's lip and back along the groove under the front face to the car's middle; then
# down the middle and round the two air intakes. The fog lamp is a hole in it; the intakes are closed behind by
# well() below. Painted, and cast from the mean of the car's two sides.
made += panel(Unplated(bare), seams, 'body_bumper_front', 'paint', FRONT_BUMPER_VIEW,
              ['bumper_low', 'bumper_end', '-front_low', [(0.0, -0.02), (0.0, -0.21)], '~intake_edge',
               [(0.0, -0.23), (0.0, -0.32)], '~slot_edge', [(0.0, -0.33), (0.0, -0.47)]], mirror=True,
              without=['lip_middle'], openings=[['fog']], sunk=0.008, tolerance=0.001, limit=4000,
              picture=picture('bumper_front'))
# The fog lamps: each lens at the bottom of its recess, clear like the headlamp's.
made += panel(bare, seams, 'foglight', 'lens', FRONT_BUMPER_VIEW, ['fog_lens'], pair=True, rolled=False, order=2,
              joins=False, limit=60)
# The rear bumper, unrolled round its corner: its left half, from the groove under the rear face down to where it
# curls in under the car, from the car's middle round to the arch. Painted.
made += panel(Even(bare), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rear_low', '-rear_bumper_end', '-rear_bumper_low', [(0.0, -0.31), (0.0, 0.03)]],
              mirror=True, without=['pipe_notch'], tolerance=0.002, limit=2200, picture=picture('bumper_rear'))
# The skirt under the doors, seen from the side: from the foot of its step down to 8 mm above the body's lower edge,
# between the arches.
made += panel(bare, seams, 'body_sill', 'paint', 'side', ['sill', 'sill_end_front', 'sill_low', '-sill_end_rear'],
              pair=True, limit=500)
joined(made)
# Where three or four panels meet, their rolled edges' ends are put in one place: the windscreen's lower corner
# (bonnet, wing, cowl and roof), the foot of the A-pillar (wing, door and roof), the rear door frame's lower corner
# at the belt (door, roof and rear wing) and the boot lid's front corner (lid, rear wing and roof).
for x, z in ((0.6975, 0.504), (0.7505, 0.491), (0.785, -1.4125), (0.650, -1.778)):
    met(made, (x, float(bare.mean_height('top', np.array([(x, z)]))[0]), z))

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (the grille's bars, handles, the seals round the side windows, the bonnet's vents), parts
# that stand free and are measured as sections (the mirrors, the wing), the spot lamps, the wheel, and the car's
# underside, of which the source has nothing to measure. All of it but the mirrors is marked as standing off the
# source, and blender/cast_check.py measures only its mesh.
tree = rested(dict.fromkeys(o for o in made if o.name.startswith('body')))
parts = {}


def put(name, colour, points, faces, sharp=(), measured=False):
    """Adds triangles to the part `name`: in `colour`, or, with no colour, `faces` as triangles by colour.
    `measured` is for a shape whose points are measured on the source: the check then holds it to the source. A
    colour given as (colour, False) keeps its triangles out of that."""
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


def cuboid(name, colour, xs, ys, zs, top=True):
    """A box given in car coordinates: x from and to, y from and to, z from and to."""
    put(name, colour, *box(xs, (-zs[1], -zs[0]), ys, top=top))


# The grille's bars: three across the car, laid on the grille's flat field as their left halves and mirrored.
face = rested([bpy.data.objects['body_grille']])
for y in (0.012, 0.025, 0.038):
    points, faces, _ = laid(face, 'front', [(0.0, y), (0.205, y)], (-0.004, 0.004), 0.022, half=True)
    put('body_grille', 'dark', points, faces)
    put('body_grille', 'dark', points * [-1, 1, 1], [f[::-1] for f in faces])
side_view, top = (frame(view, 1)[1] for view in ('side', 'top'))
# The black strip along the flank, one piece on each panel it crosses, as high as the source's and 4 mm proud.
STRIP_Z, STRIP_Y = [-1.17, -1.05, -0.45, 0.0, 0.15, 0.60, 0.77], [-0.060, -0.062, -0.073, -0.082, -0.085, -0.096, -0.0985]
for side, tag in ((1, '_L'), (-1, '_R')):
    # A door handle on each door, one black bar where the source has it.
    for name, front, rear, y in (('body_door_front', -0.262, -0.392, 0.220), ('body_door_rear', -1.140, -1.268, 0.246)):
        put(name + tag, 'black', *laid(tree, 'side', [(front, y), (rear, y)], (-0.013, 0.013), 0.012, side))
    for name, front, rear in (('body_wing', 0.772, 0.550), ('body_door_front', 0.541, -0.488), ('body_door_rear', -0.496, -1.166)):
        z = np.linspace(front, rear, 6)
        put(name + tag, 'black', *laid(tree, 'side', np.column_stack([z, np.interp(z, STRIP_Z, STRIP_Y)]), (-0.022, 0.022),
                                       0.004, side))
    # The black band round each side window: laid on the glass along the paint's edge, against the frame beside it
    # and level with it (laid()'s `level`), and the black post in the rear window, ahead of the field behind the glass.
    for name, line in (('body_door_front', 'door_glass'), ('body_door_rear', 'rear_glass')):
        put(name + tag, 'black', *laid(tree, 'side', side_view(seams[line])[0], (-0.018, 0.004), 0.0, side, closed=True,
                                       sink=0.003, follow=0.002, level=0.010))
    put('body_door_rear' + tag, 'black', *laid(tree, 'side', [(-1.186, 0.335), (-1.193, 0.545)], (-0.0145, 0.0145), 0.003, side))
# The black strips on the bumpers: one along the top of each, where the source has a raised one just outside the
# groove under the front and rear faces, and a thin one along the rear bumper's face, in the source's groove there.
for name, view, line, across, proud in (
        ('body_bumper_front', NOSE_VIEW, [(0.0, -0.0672), (0.42, -0.0672), (0.56, -0.0695), (0.70, -0.0705), (0.826, -0.0705)], 0.0085, 0.004),
        ('body_bumper_rear', TAIL_VIEW, [(0.0, -0.0205), (0.90, -0.0205), (1.29, -0.0225)], 0.0065, 0.004),
        ('body_bumper_rear', REAR_BUMPER_VIEW, [(0.0, -0.1035), (0.62, -0.1045), (1.0, -0.107), (1.295, -0.110)], 0.0045, 0.002)):
    # On the bumper alone: a foot beside its edge would otherwise go in through the groove, to the car's other end.
    own = bpy.data.objects[name].data
    own = BVHTree.FromPolygons([v.co for v in own.vertices], [p.vertices for p in own.polygons])
    points, faces, ends = laid(own, view, line, (-across, across), proud, half=True)
    put(name, 'black', points, faces, ends)
    put(name, 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
# The boot lid's lock, a small black one.
put('body_bootlid', 'black', *laid(tree, 'rear', [(0.0, 0.232), (0.0, 0.276)], (-0.016, 0.016), 0.008))

# The door mirrors, loose parts as in the game, measured on the source as sections along the mirror, from the
# door outwards (as the Ljung's and the Kvarn's). A section is the housing's front face seen from the front, its
# flat top and bottom, and behind it the frame with the glass sunk in it, seen from behind. The foot it stands on
# is a short rod from the door's frame into the housing. Painted, as the source's.
FRAME, LEDGE = 0.012, 0.003


def mirror_section(x, glazed):
    ys = np.arange(0.25, 0.43, 0.002)
    at = np.column_stack([np.full(len(ys), x), ys])
    faces = np.column_stack([source.mean_height('front', at, 1), -source.mean_height('rear', at, 1)])
    there = ys[((faces > 0.23) & (faces < 0.44)).all(axis=1)]
    low, high = there.min() + 0.004, there.max() - 0.004

    def front(y):
        return float(source.mean_height('front', np.array([(x, y)]), 1)[0])

    def rear(y):
        return -float(source.mean_height('rear', np.array([(x, y)]), 1)[0])

    ring = [(front(y), y) for y in low + (high - low) * np.array([0, 0.06, 0.25, 0.5, 0.75, 0.94, 1])]
    upper, lower, glass = rear(high - FRAME / 2), rear(low + FRAME / 2), rear((low + high) / 2)
    sunk = (glass, glass) if glazed else (upper, lower)
    ring += [(rear(high), high), (upper, high - LEDGE), (upper, high - FRAME), (sunk[0], high - FRAME - LEDGE),
             (sunk[1], low + FRAME + LEDGE), (lower, low + FRAME), (lower, low + LEDGE), (rear(low), low)]
    assert not np.isnan(ring).any(), f'the mirror has no source at x = {x}'
    return [(x, y, z) for z, y in ring]


# The sections' x, and whether the glass is in them: it starts and ends between two sections 3 mm apart.
stations = [(0.800, False), (0.812, False), (0.815, True), (0.85, True), (0.90, True), (0.94, True),
            (0.943, False), (0.960, False), (0.970, False)]
rings = np.array([mirror_section(x, glazed) for x, glazed in stations])
GLASS = 10  # the place in a section where the glass starts
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender((rings * [side, 1, 1]).reshape(-1, 3)).reshape(len(stations), -1, 3))
    span = len(bands[GLASS]) // (len(stations) - 1)  # triangles a band has between two sections
    glazed = [f for k in range(len(stations) - 1) if stations[k][1] and stations[k + 1][1]
              for f in bands[GLASS][k * span:(k + 1) * span]]
    inner = [f for f in ends if all(abs(abs(points[i][0]) - stations[0][0]) < 1e-6 for i in f)]  # towards the door
    shell = [f for j, band in enumerate(bands) for f in band if j != GLASS or f not in glazed]
    shell += [f for f in ends if f not in inner]
    put('mirror' + tag, None, points, {'paint': shell, 'glass': glazed, ('paint', False): inner}, measured=True)
    put('mirror' + tag, 'paint', *rod(blender((side * 0.735, 0.325, 0.355))[0], blender((side * 0.812, 0.340, 0.345))[0],
                                      0.028, 8))

# The wing on the boot lid, the loose part `wing`: a blade that stands free over the lid's rear edge on three
# feet, with its ends turned down onto the rear wings. Its sections along the car, at stations across it,
# are taken from the source's own points (those taken out of `bare`, without what stands under the blade): at each
# station the point furthest out in each of sixteen sectors round their middle. Painted.
_wing_at = np.column_stack([_x, _y, _z])[_blade | (_wing & (_x > 0.56))]  # the blade, and all of its ends


def wing_section(x):
    near = _wing_at[np.abs(_wing_at[:, 0] - max(x, 0.03)) < 0.01][:, 1:]  # (y, z); the middle foot is at x = 0
    assert len(near) > 20, f'the wing has no points at x = {x}'
    middle = (near.min(axis=0) + near.max(axis=0)) / 2
    off = (near - middle) / (near.max(axis=0) - near.min(axis=0))  # evened out, to turn round it
    way, far = np.arctan2(off[:, 0], off[:, 1]), np.linalg.norm(off, axis=1)
    ring = []
    for a in 2 * np.pi * np.arange(16) / 16 - np.pi:
        turn = np.abs((way - a + np.pi) % (2 * np.pi) - np.pi)
        ring.append(near[np.argmax(far - 4 * np.maximum(turn - np.pi / 16, 0))])  # the furthest out that way
    for k in range(16):  # a point taken twice is put between its neighbours
        if np.allclose(ring[k], ring[k - 1]):
            ring[k] = (ring[k - 1] + ring[(k + 1) % 16]) / 2
    if x >= 0.60:  # its end stands on the deck: what is low in it goes down into that, 6 mm under it
        deck = np.interp(x, [0.55, 0.65, 0.69, 0.74], [0.372, 0.366, 0.350, 0.330]) - 0.006
        ring = [(deck + 0.2 * (y - middle[0]), z) if y < middle[0] else (y, z) for y, z in ring]
    return [(x, y, z) for y, z in ring]


across = [0.0, 0.10, 0.20, 0.30, 0.40, 0.48, 0.55, 0.60, 0.64, 0.67, 0.685]
rings = np.array([wing_section(x) for x in across])
tip = rings[-1].mean(axis=0) + (0, -0.008, 0)  # and a smaller one that rounds its end off
rings = np.concatenate([rings, (tip + (rings[-1] - tip) * 0.6 + (0.013, 0, 0))[None]])
rings = np.concatenate([(rings * [-1, 1, 1])[:0:-1], rings])  # from the right end to the left
points, bands, ends = skinned(blender(rings.reshape(-1, 3)).reshape(len(rings), -1, 3))
put('wing', 'paint', points, [f for band in bands for f in band] + ends, measured=True)
for x in (-0.50, 0.0, 0.50):  # its feet
    cuboid('wing', 'paint', (x - 0.022, x + 0.022), (0.36, 0.415), (-2.395, -2.32))

# Under the wing's ends, where the rear wing's surface is carried on without the source, its edge runs up to 2 cm out from
# the boot lid's: a black plane under the gap, or one sees in through it.
for side in (1, -1):
    points = blender([(side * x, y, z) for x, y, z in ((0.628, 0.353, -2.335), (0.668, 0.353, -2.335), (0.668, 0.356, -2.10), (0.628, 0.356, -2.10))])
    put('body_quarter' + ('_L' if side > 0 else '_R'), 'black', points, solid(points, [(0, 1, 2, 3)], points.mean(axis=0) - (0, 0, 1)))

# The black mouldings round the windscreen and the rear screen: a band on the glass along its edge, 18 mm wide,
# against the sheet metal and level with it, its foot running on 7 mm under the panel (as on the Sora). Laid along the
# left half of the edge and mirrored. None along the windscreen's foot, where the glass meets the cowl.
def edge_of(*names):
    """The seams `names` one after the other as one line seen from above, each ending where it crosses the next."""
    lines = [top(seams[n.lstrip('-')])[0][::-1 if n.startswith('-') else 1] for n in names]
    for k in range(len(lines) - 1):
        i, t, j, _ = crossing(lines[k], lines[k + 1])
        corner = lines[k][i] + t * (lines[k][i + 1] - lines[k][i])
        lines[k], lines[k + 1] = np.vstack([lines[k][:i + 1], corner]), np.vstack([corner, lines[k + 1][j + 1:]])
    line = np.vstack(lines)
    line = line[line[:, 0] > 1e-6]
    return line


line = edge_of('screen_upper', '-screen_side', 'screen_lower')
line = line[:line[:, 0].argmax() + 1]  # down to its foot
points, faces, ends = laid(tree, 'top', np.vstack([(0.0, line[0, 1]), line]), (-0.007, 0.018), 0.0, sink=0.003,
                           follow=0.002, level=-0.006)
put('body_screen', 'black', points, faces, ends)
put('body_screen', 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
line = edge_of('backlight_upper', 'backlight_side', '-backlight_lower')
points, faces, ends = laid(tree, 'top', np.vstack([(0.0, line[0, 1]), line, (0.0, line[-1, 1])]), (-0.018, 0.007), 0.0,
                           half=True, sink=0.003, follow=0.002, level=0.006)
put('body_backlight', 'black', points, faces, ends)
put('body_backlight', 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
# The wipers, seen from above: plain bars PLACED where the source has its two (lumps that cannot be told apart, one
# pivoting at the car's middle and one at its left, both lying to the right along the windscreen's foot). Each is
# a blade 40 cm long and a thinner, higher arm from its pivot to the blade's middle.
for pivot, blade in (((0.60, 0.560), ((0.56, 0.507), (0.16, 0.545))), ((0.042, 0.625), ((0.02, 0.572), (-0.36, 0.542)))):
    put('wipers', 'black', *laid(tree, 'top', blade, (-0.014, 0.014), 0.022))
    put('wipers', 'black', *laid(tree, 'top', [pivot, np.mean(blade, axis=0)], (-0.007, 0.007), 0.03))

# The number plates, loose parts as in the game: blank, on the front bumper's face and in the recess between the
# tail lamps.
cuboid('plate_front', 'plate', (-0.26, 0.26), (-0.236, -0.118), (1.886, 1.9075))
cuboid('plate_rear', 'plate', (-0.255, 0.255), (0.062, 0.172), (-2.449, -2.425))


# The wheel: the left front one, as the game takes it, measured on the source's (blender/cast_wheel.py): its middle
# and radius the circle through the tyre's lower edge, and the tyre its section (radius, x) turned round the axle,
# from bead to bead (its outer face as measured; its width, which no view shows, taken as 195 mm). The rim is
# built further down by blender/rim.py. The source's wheels are 0.313 and 0.318 m in radius and stand 2 cm further out
# than the game's, with their tyres level with the arches' lips: the finished wheel is made 0.30 m and stands where
# the game's does. REAR is where the rear wheel is shown.
WHEEL, REAR, BEAD, SHRINK = (0.7145, -0.2685, 1.095), (0.7145, -0.2685, -1.512), 0.205, 0.30 / 0.310
TYRE = [(BEAD, 0.6235, 'rubber'), *tyre_section([(0.25, 0.0975)], 0.310, WHEEL[0]), (BEAD, 0.8055, None)]  # the Sora II's shoulder (blender/cast_tyre.py)
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
for a in np.radians([45, 135, 225, 315]):  # the wheel nuts
    y, z = WHEEL[1] + 0.040 * np.sin(a), WHEEL[2] + 0.040 * np.cos(a)
    put('wheel', 'dark', *rod(blender((WHEEL[0] + 0.070, y, z))[0], blender((WHEEL[0] + 0.082, y, z))[0], 0.0075, 6))
tyre_cuts(put, blender, WHEEL, 0.0975, 0.310)

# The car's underside, laid out for four-wheel drive: none of it is on the source. A flat black floor 6 cm above
# the sills' lower edge (y = -0.36 as cast), with a tray down behind the front bumper's lip and a slope up to the rear
# bumper; over each wheel half a barrel clear of the tyre, from a wall at |x| = 0.48 out to 0.79, which is inside
# the wings, closed at its ends; under the floor an engine lengthwise with the gearbox and the transfer box behind
# it, a cross member, propeller shafts forwards and backwards to a differential on each axle, drive shafts, a fuel
# tank ahead of the rear axle's line on the right, and the exhaust down the left to a silencer under the boot.
# Nothing hangs lower than LOWEST, just above the sills' lower edge, so none of it shows under the car from the side.
FLOOR, LOWEST, HOUSE, WALL, RIM, AXLE = -0.30, -0.352, 0.36, 0.48, 0.79, -0.28


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


def wall(side, z, wheel_z, outer):
    """A wall across the end of a wheel house, facing the wheel: from the house's inner wall out to the inside of
    the body there, `outer` as (x, y) up its outer edge."""
    points = blender([(side * WALL, -0.37, z)] + [(side * x, y, z) for x, y in outer] + [(side * WALL, -0.18, z)])
    behind = blender((side * 0.6, -0.27, z + np.sign(z - wheel_z)))[0]
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], behind))


plate([(-WALL, FLOOR, 1.44), (WALL, FLOOR, 1.44), (WALL, FLOOR, -1.88), (-WALL, FLOOR, -1.88)])
plate([(-WALL, -0.37, 1.60), (WALL, -0.37, 1.60), (WALL, FLOOR, 1.44), (-WALL, FLOOR, 1.44)])  # down to the bumper
plate([(-WALL, FLOOR, -1.88), (WALL, FLOOR, -1.88), (WALL, -0.255, -2.44), (-WALL, -0.255, -2.44)])  # to the bumper
BODY_END = [(0.74, -0.37), (0.79, -0.30), (0.80, -0.18)]
for side in (1, -1):
    plate([(side * WALL, FLOOR, 0.72), (side * 0.75, FLOOR, 0.72), (side * 0.75, FLOOR, -1.15), (side * WALL, FLOOR, -1.15)])
    for z, wheel_z in ((1.44, WHEEL[2]), (0.72, WHEEL[2]), (-1.15, REAR[2]), (-1.88, REAR[2])):
        wall(side, z, wheel_z, BODY_END)
    plate([(side * WALL, -0.37, 1.60), (side * 0.66, -0.37, 1.54), (side * 0.78, FLOOR, 1.44), (side * WALL, FLOOR, 1.44)])
    plate([(side * WALL, FLOOR, -1.88), (side * 0.78, FLOOR, -1.88), (side * 0.72, -0.255, -2.40), (side * WALL, -0.255, -2.44)])
    for z in (WHEEL[2], REAR[2]):
        turn = np.radians(np.linspace(-15, 195, 13))
        ring = [[(side * x, AXLE + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(ring[0] + ring[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.65, AXLE, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, AXLE, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.20, 0.20), (LOWEST, FLOOR), (0.95, 1.42)),  # engine
                           ('chrome', (-0.13, 0.13), (-0.345, FLOOR), (0.45, 0.95)),  # gearbox
                           ('dark', (-0.16, 0.16), (-0.345, FLOOR), (0.25, 0.45)),  # transfer box
                           ('dark', (-0.47, 0.47), (-0.34, FLOOR), (1.03, 1.10)),  # front cross member
                           ('dark', (-0.10, 0.10), (LOWEST, FLOOR), (1.04, 1.16)),  # front differential
                           ('dark', (-0.11, 0.11), (LOWEST, FLOOR), (-1.61, -1.41)),  # rear differential
                           ('dark', (-0.42, -0.05), (-0.345, FLOOR), (-1.10, -0.60)),  # fuel tank
                           ('dark', (0.20, 0.40), (LOWEST, FLOOR), (-0.60, -0.05))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    cuboid('body_floor', colour, xs, ys, zs, top=False)
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.327
RODS = [('chrome', 0.022, 8, (0.30, PIPE, 0.95), (0.30, PIPE, -0.05)),  # exhaust: down pipe to the middle silencer,
        ('chrome', 0.022, 8, (0.30, PIPE, -0.60), (0.36, PIPE, -1.30)),
        ('chrome', 0.022, 8, (0.36, PIPE, -1.30), (0.42, PIPE, -1.92)),  # over the axle
        ('chrome', 0.022, 8, (0.42, PIPE, -1.92), (0.59, -0.296, -2.02)),  # and out to the rear silencer
        ('dark', 0.028, 8, (0.0, -0.322, 0.25), (0.0, -0.322, -1.41)),  # the propeller shaft to the rear,
        ('dark', 0.022, 8, (0.13, -0.328, 0.45), (0.09, -0.328, 1.04)),  # and the one forwards beside the gearbox
        ('dark', 0.022, 8, (-0.62, -0.31, WHEEL[2]), (0.62, -0.31, WHEEL[2])),  # drive shafts
        ('dark', 0.022, 8, (-0.62, -0.31, REAR[2]), (0.62, -0.31, REAR[2]))]
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.30, -0.33, 0.95), (side * 0.62, -0.32, 1.07)),  # front lower arm
             ('dark', 0.022, 6, (side * 0.47, -0.33, -1.05), (side * 0.58, -0.32, -1.49))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and the tail pipe, which
# comes out in the notch under the rear bumper on the left as the source's does, with a black bore.
EXHAUST = (0.592, -0.302)
cuboid('exhaust', 'dark', (0.50, 0.68), (-0.330, -0.255), (-2.16, -1.96))
for colour, radius, sides, start, end in (('chrome', 0.040, 12, -2.15, -2.425), ('black', 0.033, 12, -2.40, -2.427)):
    put('exhaust', colour, *rod(blender((*EXHAUST, start))[0], blender((*EXHAUST, end))[0], radius, sides))


def brim(name, along, view):
    """Where the rolled edge of the built panel `name` ends along the seam `along`, on the car's left side: the
    points, and their places in `view`, the view the panel was cast in."""
    line = seams[along][seams[along][:, 0] > 0]
    me = bpy.data.objects[name].data
    lip = np.array([f.value for f in me.attributes['lip'].data])
    faces = np.array([f.vertices[:] for f in me.polygons])
    ends = np.array([v.co for v in me.vertices])[np.setdiff1d(faces[lip], faces[~lip])]
    flat = frame(view, 1)[1]
    at = flat(ends)[0]
    on = (at[:, 0] > 0) & (np.linalg.norm(at[:, None] - flat(line)[0][None], axis=2).min(axis=1) < 0.008)
    return ends[on], at[on]


def shelf(name, colour, low, middle, share, view):
    """A shelf from an edge of a bumper as built (where its rolled edge ends along the seam `low`, in the view it
    was cast in) in under the car: each point a share of the way towards the point `middle` on the car's length."""
    line, at = brim(name, low, view)
    line = line[np.argsort(at[:, 0])]
    line = np.vstack([(0, *line[0, 1:]), line])  # from the car's middle
    for side in (1, -1):
        outer = line * [side, 1, 1]
        inner = np.column_stack([share * outer[:, 0], -middle + share * (outer[:, 1] + middle), outer[:, 2]])
        points = np.vstack([outer, inner])
        faces = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, colour, points, solid(points, faces, points.mean(axis=0) + (0, 0, 1)))


def cap(name, end, view, faces_z):
    """A bumper's end beside the wheel: a black wall from the end of its face in to x = 0.70, inside the body,
    facing the wheel (`faces_z` is the way along the car it faces). The bumper is a shell, and from behind the
    wheel one would see in at its end and out through its face."""
    line, at = brim(name, end, view)
    line = line[np.argsort(at[:, 1])]
    for side in (1, -1):
        outer = line * [side, 1, 1]
        points = np.vstack([outer, np.column_stack([np.full(len(line), side * 0.70), outer[:, 1:]])])
        quads = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, 'black', points, solid(points, quads, points.mean(axis=0) + (0, faces_z, 0)))


def well(outline, view, panels, floor):
    """Black walls from 5 mm under the rim of an opening straight in, in `view`, to the height `floor` over its guide,
    and a flat back there. `outline` is the opening's left half, from the car's middle round to it again, and
    `panels` the parts round it. A panel's rolled edge goes in along the surface's normal: from below one saw past
    it and through the bumper (as on the Sora)."""
    lift, flat, _ = frame(view, 1)
    outline = np.array(list(dict.fromkeys((x if x > 0.03 else 0.0, y) for x, y in outline)))  # from the very middle
    uv, h = flat(np.vstack([[v.co for v in bpy.data.objects[name].data.vertices] for name in panels]))
    away = np.linalg.norm(uv[None] - outline[:, None], axis=2)  # the face at each point: the highest of what lies by
    rim = np.array([h[d <= max(0.012, np.sort(d)[2])].max() for d in away])  # it, its rim among them
    n = len(outline)
    for side in (1, -1):
        points = np.vstack([lift(outline, rim - 0.005), lift(outline, np.full(n, floor))]) * [side, 1, 1]
        middle = points.mean(axis=0) * [0, 1, 1]
        walls = solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], middle)
        put(panels[0], 'black', points, [f[::-1] for f in walls])
        flat_back = solid(points[n:], [tuple(range(n))], points[:n].mean(axis=0))
        put(panels[0], 'black', points[n:], [f[::-1] for f in flat_back])  # it faces out of the opening


for name in ('intake_edge', 'slot_edge'):
    well(MEASURED[name][1], FRONT_BUMPER_VIEW, ['body_bumper_front'], -0.12)
well([(0.0, 0.1905), (0.306, 0.1925), (0.306, 0.054), (0.28, 0.0455), (0.26, 0.044), (0.0, 0.044)], TAIL_VIEW,
     ['body_tail', 'body_bootlid'], 0.068)
# The posts that divide the slot along the spoiler, set back in it as the source's: their faces only, painted.
for corners in (((0.312, 1.748), (0.50, 1.712)), ((-0.50, 1.712), (-0.312, 1.748))):
    points = blender([(x, y, z) for y in (-0.356, -0.294) for x, z in (corners if y < -0.3 else corners[::-1])])
    put('body_bumper_front', 'paint', points, solid(points, [(0, 1, 2, 3)], points.mean(axis=0) + (0, 0.5, 0)))
# The fog lamp's recess, painted: from the end of the bumper's rolled edge round it in to the edge of its lens.
_lift, _flat, _ = frame(FRONT_BUMPER_VIEW, 1)
lens = bpy.data.objects['foglight_L'].data
_uv, _h = _flat(np.array([v.co for v in lens.vertices]))
_inner = np.array(MEASURED['fog_lens'][1][:-1])
_inner = _lift(_inner, np.array([_h[np.linalg.norm(_uv - q, axis=1).argmin()] for q in _inner]) - 0.001)
_uv, _h = _flat(np.array([v.co for v in bpy.data.objects['body_bumper_front'].data.vertices]))
_outer = np.array(MEASURED['fog'][1][:-1])
_outer = _lift(_outer, np.array([_h[np.linalg.norm(_uv - q, axis=1) < 0.012].max() for q in _outer]) - 0.006)
for side in (1, -1):
    points = np.vstack([_outer, _inner]) * [side, 1, 1]
    walls = solid(points, [(k, (k + 1) % 8, 8 + (k + 1) % 8, 8 + k) for k in range(8)], points.mean(axis=0) + (0, -0.02, 0))
    put('body_bumper_front', 'paint', points, [f[::-1] for f in walls])
shelf('body_bumper_front', 'black', 'bumper_low', 1.45, 0.86, FRONT_BUMPER_VIEW)
shelf('body_bumper_rear', 'black', 'rear_bumper_low', -1.90, 0.80, REAR_BUMPER_VIEW)
cap('body_bumper_front', 'bumper_end', FRONT_BUMPER_VIEW, -1)
cap('body_bumper_rear', 'rear_bumper_end', REAR_BUMPER_VIEW, 1)
# The skirts' ends beside the wheels are closed the same way: a black wall 4 mm inside each, facing the wheel.
for name, faces_z in (('sill_end_front', -1), ('sill_end_rear', 1)):
    line = seams[name][seams[name][:, 0] > 0] - (0.004, 0, 0)
    for side, tag in ((1, '_L'), (-1, '_R')):
        outer = line * [side, 1, 1]
        points = np.vstack([outer, np.column_stack([np.full(len(line), side * 0.66), outer[:, 1:]])])
        quads = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put('body_sill' + tag, 'black', points, solid(points, quads, points.mean(axis=0) + (0, -10 * faces_z, 0)))
# The headlamp's wiper, a thin black arm at its foot, as the source's: a rod just outside the lens.
_lift, _flat, _ = frame(NOSE_VIEW, 1)
_ends = np.array([(0.37, -0.040), (0.53, -0.012)])
_ends = _lift(_ends, bare.mean_height(NOSE_VIEW, np.array([(0.30, -0.040), (0.57, -0.012)])).min() + np.array([0.012, -0.028]))
for side in (1, -1):
    put('body_grille', 'black', *rod(_ends[0] * [side, 1, 1], _ends[1] * [side, 1, 1], 0.005, 6))

# What is inside the headlamps and the fog lamps (blender/cast_lamp.py): a black housing, a bezel with a chrome ring, a
# reflector bowl that lights with the lamp and a shield on the bulb, on a plane fitted to the left lens's points and on
# the edge of its faces; the rim stands just behind its farthest-back point. `shift` moves the bulb along the lens, in
# its half lengths, outwards when positive; `bowl` and `light` are the bowl's and the bulb's colours. The right lamp is the left's mirror image.
def fit_lamp(name, deep, shift, bowl='lamp', light='lamp', size=0.3):
    lamp = bpy.data.objects[name]
    glass = [tuple(p.vertices) for p in lamp.data.polygons if p.material_index == lamp.data.materials.find('lens')]
    lamp_points = np.array([lamp.matrix_world @ v.co for v in lamp.data.vertices])
    points = lamp_points[sorted({i for f in glass for i in f})]
    mid = points.mean(axis=0)
    aim = np.linalg.svd(points - mid)[2][2]
    aim = aim if aim[1] < 0 else -aim  # the way the lens faces, forwards (Blender's -y)
    behind = ((points - mid) @ aim).min() - 0.003
    line = lamp_points[cast_lamp.edge(glass)]
    mid = cast_lamp.middle(line, mid, aim, (0, 0, 1))
    shape = cast_lamp.outline(line, mid, aim, (0, 0, 1))
    half = np.ptp(shape, axis=0) / 2
    right = np.cross((0, 0, 1), aim)
    right /= np.linalg.norm(right)
    bulb = size * half.min()
    glow = cast_lamp.together(
        cast_lamp.unit(mid, aim, (0, 0, 1), None, [(1.0, behind, 'black'), (1.0, behind - 0.06, 'black'), (0.0, behind - 0.06, 'black')],
                       outline=shape),
        cast_lamp.unit(mid, aim, (0, 0, 1), None,
                       [(1.0, behind, 'black'), (0.95, behind, 'chrome'), (0.90, behind, 'dark'), (0.88, behind - 0.010, bowl),
                        (0.5, behind - deep + 0.006, bowl), (0.0, behind - deep, 'lamp')], outline=shape),
        cast_lamp.unit(mid + shift * half[0] * right, aim, (0, 0, 1), (bulb, bulb),
                       [(1.0, behind - deep + 0.014, 'chrome'), (0.78, behind - deep + 0.008, light),
                        (0.0, behind - deep + 0.008, light)]),
    )
    put(name, None, *glow)
    put(name[:-1] + 'R', None, glow[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in glow[1].items()})


fit_lamp('headlight_L', 0.050, -0.4)
fit_lamp('foglight_L', 0.035, 0.0)
fit_lamp('blinker_L', 0.035, 0.0, bowl='chrome', light='amber', size=0.55)  # unlit: an amber bulb in a bright bowl
# The brake, behind the spokes, as parts of their own (blender/brakes.py): 'disc', which the game spins with the
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). As it comes a plain 213 mm disc and a
# small grey caliper; with Fyrkolvsok ('calipers', src/career/career.ts) a 242 mm one, slotted and drilled, and a
# longer red caliper. The rim tool measures the source's disc 47 mm behind the wheel's middle, where nothing of it
# shows between the spokes: DEEP puts it 57 mm further out. Both discs keep inside the windows' outer edge, 140 mm
# from the axle. The photographs do not show the caliper: it is behind the front axle, as the Sora's.
DEEP = 0.01
BRAKE = lay_brakes(put, blender, WHEEL, DEEP, 0.110, 0.125, 167, 'calipers')

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ['body_floor', 'wipers', 'exhaust', 'wheel']:
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them; the wheel's is its own middle. A
# lamp glows on the side its origin lies on.
bpy.data.objects['wheel'].data.transform(Matrix.Translation(-Vector(blender(WHEEL)[0])))
bpy.data.objects['wheel'].location = Vector(blender(WHEEL)[0])
LOOSE = ['headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'foglight_L',
         'foglight_R', 'wipers', 'mirror_L', 'mirror_R', 'wing', 'plate_front', 'plate_rear', 'exhaust']
for name in LOOSE:
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim. The source's has some eighteen uneven stubs round a large plate, which no photograph shows: the car's is a
# lattice, of spokes that leave the hub on either side of it and cross twice on their way out. So blender/rim.py is given
# a plain one drawn here from the photographs instead of the source: twelve straight spokes each way, 9.5 mm wide, passing
# the axle at 41 mm, on a hub of 56 mm, with a face that is dished half a centimetre between the hub and the lip. What
# it measures on that it builds as it does every car's.
def lattice(count=12, past=0.041, wide=0.0095, hub=0.056, lip=0.186):
    def out(r):
        return np.interp(r, [0, 0.03, hub, 0.12, lip, 0.197, 0.25], [0.080, 0.080, 0.076, 0.076, 0.081, 0.091, 0.091])

    points, faces = [], []

    def strip(edges):  # rows of (y, z) round the axle, two points to a row
        first = len(points)
        points.extend((out(np.hypot(*q)), *q) for row in edges for q in row)
        for k in range(len(edges) - 1):
            a = first + 2 * k
            faces.extend([(a, a + 1, a + 3), (a, a + 3, a + 2)])

    turn = np.linspace(0, 2 * np.pi, 73)
    for near, far in ((0.0, 0.03), (0.03, hub), (lip, 0.197), (0.197, 0.25)):
        strip([[(r * np.cos(a), r * np.sin(a)) for r in (near, far)] for a in turn])
    for k in range(count):
        for way in (1, -1):
            a = 2 * np.pi * k / count
            along, across = np.array([np.cos(a), np.sin(a)]), way * np.array([-np.sin(a), np.cos(a)])
            strip([[along * d + across * (past + e) for e in (-wide / 2, wide / 2)] for d in np.linspace(0.0, 0.195, 14)])
    return np.array(points) + blender(WHEEL)[0], np.array(faces)


rim(lattice(), 12, 'chrome', BEAD, TYRE[0][1] - WHEEL[0], thick=0.012, deep=DEEP, brake='dark', windows=True, flange=0.012)
wheel = bpy.data.objects['wheel'].data
wheel.transform(Matrix.Scale(SHRINK, 4))
wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'. All four stand where the game's do, their middles 0.30 m
# over the ground.
bpy.data.objects['wheel'].location.z = -0.28
delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))
for x, z in ((-WHEEL[0], WHEEL[2]), (REAR[0], REAR[2]), (-REAR[0], REAR[2])):
    copy = bpy.data.objects.new('wheel_ref', bpy.data.objects['wheel'].data)
    copy.location, copy.scale = Vector(blender((x, -0.28, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
place_brakes(blender, BRAKE, WHEEL, bpy.data.objects['wheel'], SHRINK)
shown = reference(source)
bpy.ops.wm.save_as_mainfile(filepath=args[1])
if GAME:  # the car's own file: without the source, which stays out of the repository
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
