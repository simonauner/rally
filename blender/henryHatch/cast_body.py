"""
Builds the Henry works hatchback as cast panels from its high-resolution source, into a new file (see
blender/cast.py for the method, and blender/soraRally/cast_body.py, the recipe this one is written after).

    blender -b --factory-startup -P blender/henryHatch/cast_body.py -- <source.blend> <out.blend> [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/soraRally/soraRally.blend source.blend 2.2082 0.0260 0.0129 0.3001 set

The last line sets the frame by hand (`set`): the game had no model of this car, so nothing could be fitted (the
Sora's file is named only because the tool wants one). The scale gives the wheelbase of the car this one is modelled
on, 2.615 m; the shift puts the front axle at z = 1.255, so that 52 % of the weight lies on it (the figure found for
the original), the tyres' lower edge at y = -0.46 and the car's middle on x = 0: where the two flanks lie as far out (within
3 mm from the rear arch to the front one; the source lay 26 mm to one side, and its wheels' middle 3 mm from its
body's). Measured that way (blender/cast_wheel.py) the source's wheels
have their middles at z = 1.257 and -1.359. At that scale the source is 4.20 m long and 1.75 m wide over the sills,
1.81 over the front tyres: 5 cm longer than the car it is modelled on (4.152 m).
shortcut: the origin's height over the ground (0.46 m) is an estimate, no figure was found; move the frame's shift
if one turns up.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. Check the result with blender/cast_check.py and render it with
blender/cast_review.py. To move a seam, change its points here and build again: both panels along it follow.

What is built is then drawn in to the original's size, 4.152 x 1.770 x 1.420 m (SIZE and resize(), near the end):
every seam and measurement in this file is the source's, in the frame above.

With --game the car is also saved as henryHatch.blend next to this script: the same without the source. That file
is the game's model, exported with blender/export.py. It is built, not edited.

The headlamp's innards have a model of their own, which is read as it came from <source>-headlamp.blend beside the
source (headlamp(), below).

How the seams were found is said at each.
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
from door_mirrors import fit_mirrors  # noqa: E402
import rim as wheel_rim  # noqa: E402
from wipers import parked_wipers  # noqa: E402
from finish_mesh import finish  # noqa: E402
from henryHatch.details import front, rear, shoulders  # noqa: E402
from henryHatch.trim import refine  # noqa: E402
from cast import (CHUNKS, COLOURS, GAP, Source, box, built, collection, crossing, joined, knit, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, skinned, solid, sunk, turned)
import cast_lamp  # noqa: E402
import cast_part  # noqa: E402
from patch import frame  # noqa: E402

COLOURS['intercooler'] = (0.12, 0.13, 0.14, 1)

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The front wing is unrolled round an axis along the car inside it, under the bumper's upper edge (y = 0.17).
WING_VIEW = ('wrap', 0.55, 0.05, 0.3)
# The front is unrolled round a guide 4 to 9 cm inside the bumper: the nose is 0.45 m wide to where its corners
# begin and they turn back with a radius of about 0.48 m.
FRONT_VIEW = ('round', 0.38, 2.00, 0.44, 1)
# The rear is unrolled round a guide 3 to 11 cm inside the bumper and the corners of the body.
REAR_VIEW = ('round', 0.45, 2.00, 0.40, -1)
# The rear corner, seen turned 45 degrees towards the rear and tipped 20 up: the tail lamp, the pillar behind the
# side window and the tailgate's seam are all in sight there.
CORNER_VIEW = ('tilt', 20, 45)


def circle(a, b, radius):
    """A circle round (a, b) as a closed outline of 16 points."""
    return [(a + radius * math.cos(k * math.pi / 8), b + radius * math.sin(k * math.pi / 8)) for k in range(17)]


MEASURED = {
    # The door's front shut line, seen from the side (z, y), from under the sill's line up to the corner under the
    # A-pillar's foot: a groove 5 to 7 mm deep, followed with blender/cast_follow.py. The wing ends on it too.
    'door_front': ('side', [(0.7365, -0.19), (0.7365, -0.17), (0.749, -0.15), (0.7545, -0.13), (0.759, -0.11),
                            (0.763, -0.09), (0.7645, -0.07), (0.767, -0.05), (0.769, -0.03), (0.7715, -0.01),
                            (0.774, 0.01), (0.777, 0.03), (0.7795, 0.05), (0.7805, 0.07), (0.782, 0.09), (0.784, 0.12),
                            (0.7855, 0.14), (0.787, 0.16), (0.789, 0.18), (0.79, 0.2), (0.7905, 0.22), (0.7915, 0.24),
                            (0.7915, 0.26), (0.79, 0.28), (0.7895, 0.3), (0.7895, 0.34), (0.789, 0.36), (0.7885, 0.38),
                            (0.7875, 0.4), (0.7845, 0.42), (0.7825, 0.44), (0.7785, 0.46), (0.7675, 0.495)]),
    # The door's upper edge, from that corner up the A-pillar and back under the roof to the post behind the door: a
    # groove of 0.2 mm, read off a map of the side at 2 pixels a millimetre up the pillar and followed along the roof.
    'door_top': ('side', [(0.7675, 0.495), (0.75, 0.535), (0.725, 0.57), (0.70, 0.5925), (0.65, 0.629), (0.60, 0.661),
                          (0.55, 0.6915), (0.50, 0.719), (0.45, 0.749), (0.40, 0.779), (0.35, 0.8075), (0.30, 0.8365),
                          (0.25, 0.8615), (0.20, 0.884), (0.14, 0.904), (0.10, 0.9125), (0.06, 0.9195), (0.02, 0.9285),
                          (-0.02, 0.936), (-0.06, 0.942), (-0.1, 0.944), (-0.14, 0.9485), (-0.18, 0.9515),
                          (-0.22, 0.954), (-0.3, 0.9535), (-0.4, 0.954), (-0.5, 0.9525), (-0.579, 0.9515)]),
    # The door's rear shut line, from the sill's line up to the roof: bowed below the belt and straight up the post.
    # A groove of 1 to 4 mm above y = 0, followed; under that it is 0.1 mm and was read off a map.
    'door_rear': ('side', [(-0.462, -0.15), (-0.468, -0.135), (-0.48, -0.11), (-0.50, -0.06), (-0.518, -0.02),
                           (-0.5225, 0.0), (-0.5355, 0.03), (-0.5445, 0.06), (-0.554, 0.1), (-0.5615, 0.14),
                           (-0.564, 0.18), (-0.5665, 0.22), (-0.5645, 0.28), (-0.5635, 0.32), (-0.5605, 0.36),
                           (-0.558, 0.4), (-0.5535, 0.44), (-0.545, 0.47), (-0.532, 0.50), (-0.5245, 0.52),
                           (-0.525, 0.56), (-0.529, 0.6), (-0.533, 0.64), (-0.543, 0.68), (-0.5455, 0.72),
                           (-0.5485, 0.76), (-0.555, 0.8), (-0.5575, 0.84), (-0.568, 0.88), (-0.576, 0.92),
                           (-0.579, 0.9515)]),
    # The door's lower edge over the sill: a groove of 5 mm, followed.
    'door_low': ('side', [(-0.50, -0.133), (-0.46, -0.135), (-0.42, -0.137), (-0.38, -0.139), (-0.34, -0.1395),
                          (-0.3, -0.1415), (-0.26, -0.142), (-0.22, -0.1435), (-0.18, -0.1455), (-0.14, -0.1465),
                          (-0.1, -0.1475), (-0.06, -0.1495), (-0.02, -0.1495), (0.02, -0.1515), (0.06, -0.1535),
                          (0.1, -0.154), (0.14, -0.156), (0.18, -0.156), (0.22, -0.158), (0.26, -0.159),
                          (0.3, -0.1605), (0.34, -0.1625), (0.38, -0.164), (0.42, -0.165), (0.46, -0.167),
                          (0.5, -0.169), (0.54, -0.171), (0.58, -0.172), (0.62, -0.173), (0.66, -0.1735),
                          (0.7, -0.1755), (0.74, -0.1775), (0.78, -0.1775)]),
    # The same line on under the wing to the wheel arch.
    'sill_wing': ('side', [(0.7, -0.1795), (0.74, -0.1775), (0.78, -0.1775), (0.845, -0.178)]),
    # The door's window, all round, from its lower rear corner forwards: the brink the frame ends on over the glass
    # (followed as the place where the height falls fastest), and at the front the rear edge of the plate the
    # mirror stands on, closed straight down behind the mirror.
    'door_glass': ('side', [(-0.445, 0.547), (-0.4, 0.5425), (-0.32, 0.5385), (-0.24, 0.534), (-0.16, 0.529),
                            (-0.08, 0.524), (0.0, 0.519), (0.08, 0.5135), (0.16, 0.5075), (0.24, 0.502),
                            (0.32, 0.497), (0.4, 0.4925), (0.48, 0.488), (0.50, 0.4875), (0.48, 0.6125),
                            (0.4675, 0.70), (0.43, 0.7135), (0.40, 0.73), (0.37, 0.748), (0.34, 0.767), (0.31, 0.79),
                            (0.28, 0.8055), (0.25, 0.82), (0.22, 0.8275), (0.19, 0.843), (0.16, 0.853), (0.13, 0.866),
                            (0.1, 0.877), (0.07, 0.8825), (0.04, 0.8905), (0.01, 0.896), (-0.02, 0.9025),
                            (-0.05, 0.906), (-0.08, 0.9095), (-0.11, 0.9125), (-0.14, 0.915), (-0.17, 0.9175),
                            (-0.2, 0.922), (-0.26, 0.9235), (-0.32, 0.9245), (-0.38, 0.927), (-0.44, 0.9245),
                            (-0.5, 0.923), (-0.518, 0.925), (-0.512, 0.89), (-0.5055, 0.86), (-0.4995, 0.83),
                            (-0.4935, 0.8), (-0.487, 0.77), (-0.4815, 0.74), (-0.4755, 0.71), (-0.4695, 0.68),
                            (-0.465, 0.65), (-0.4585, 0.62), (-0.4525, 0.59), (-0.448, 0.56), (-0.445, 0.547)], True),
    # The bonnet's rear edge, seen from above (x, z): the middle of the floor of the gutter behind it, 15 mm wide and
    # 27 mm under the bonnet, read off sections every 6 to 8 cm across the car (the wipers lie over it in places).
    'bonnet_rear': ('top', [(-0.02, 1.05), (0.06, 1.05), (0.1, 1.047), (0.14, 1.041), (0.2, 1.036), (0.26, 1.03),
                            (0.3, 1.021), (0.34, 1.01), (0.38, 0.999), (0.42, 0.9875), (0.46, 0.975), (0.5, 0.9625),
                            (0.54, 0.949), (0.58, 0.935), (0.62, 0.919), (0.66, 0.9025), (0.7, 0.8855),
                            (0.749, 0.866)]),
    # The bonnet's shut line against the wing, from its rear corner forwards to the headlamp: a groove of 1 mm.
    'bonnet_side': ('top', [(0.749, 0.866), (0.7465, 0.91), (0.7425, 0.95), (0.7395, 0.99), (0.7375, 1.03),
                            (0.7355, 1.07), (0.735, 1.11), (0.7345, 1.19), (0.7335, 1.23), (0.7325, 1.27),
                            (0.7315, 1.35), (0.731, 1.39), (0.7275, 1.43), (0.726, 1.47), (0.724, 1.51),
                            (0.722, 1.55), (0.721, 1.59), (0.7185, 1.63), (0.7175, 1.66)]),
    # The wing's rear end over the door, from the door's corner in to the bonnet's: the foot of the A-pillar. A
    # faint edge on a map from above, read off it.
    'pillar_foot': ('top', [(0.793, 0.765), (0.769, 0.82), (0.749, 0.866)]),
    # The bonnet's edge along the headlamp, from the grille's corner back and out to the lamp's rear tip on the
    # wing: a groove of 1 mm that runs at 45 degrees, read off a map from above at 2 pixels a millimetre.
    'lamp_edge': ('top', [(0.399, 1.988), (0.4055, 1.98), (0.453, 1.9225), (0.503, 1.855), (0.553, 1.7925),
                          (0.603, 1.7375), (0.653, 1.6925), (0.703, 1.6525), (0.7355, 1.6275)]),
    # The wing's front edge down the headlamp's outer end, from that tip to the bumper, seen from the side: read
    # off a map at 4 pixels a millimetre.
    'lamp_rear': ('side', [(1.615, 0.358), (1.6275, 0.349), (1.65, 0.3325), (1.675, 0.314), (1.70, 0.294),
                           (1.725, 0.2675), (1.745, 0.24), (1.7625, 0.215), (1.7775, 0.195), (1.785, 0.183)]),
    # The bonnet's front edge over the grille: 5 mm behind the brink it ends on (the place where the height falls
    # fastest, 7 cm there), seen from above.
    'bonnet_front': ('top', [(-0.02, 2.001), (0.02, 2.0005), (0.06, 1.998), (0.1, 1.997), (0.14, 1.997),
                             (0.18, 1.996), (0.22, 1.994), (0.26, 1.9915), (0.3, 1.988), (0.34, 1.983),
                             (0.38, 1.98), (0.42, 1.9695)]),
    # The bumper's upper seam, unrolled round the front: under the headlamp and on under the wing to the wheel arch.
    # A groove of 4 mm, followed.
    'bumper_top': (FRONT_VIEW, [(0.38, 0.1705), (0.42, 0.1725), (0.46, 0.173), (0.5, 0.1745), (0.54, 0.177),
                                (0.58, 0.1785), (0.62, 0.1795), (0.66, 0.1815), (0.7, 0.183), (0.74, 0.185),
                                (0.78, 0.186), (0.82, 0.186), (0.84, 0.186), (0.86, 0.184), (0.88, 0.1805),
                                (0.9, 0.179), (0.92, 0.1765), (0.94, 0.1735), (0.96, 0.1715), (1, 0.1695),
                                (1.04, 0.169), (1.06, 0.169), (1.092, 0.1685)]),
    # The front wheel arch's lip, from the bumper's seam over the wheel and down behind it: 4 mm outside the opening's
    # edge (blender/cast_wheel.py, every 8 degrees round the wheel). Behind the wheel a mud flap stands across the
    # car on the lip, from y = -0.07 down and 4 cm thick: the wing ends on its upper edge and down its rear face
    # there (placed, from rows across the flap), and the flap, a part of its own, covers the lip.
    'arch_front': ('side', [(1.5358, 0.1708), (1.5237, 0.188), (1.4822, 0.2263), (1.4348, 0.2556),
                            (1.3822, 0.2788), (1.3277, 0.2939), (1.2711, 0.299), (1.2146, 0.297), (1.158, 0.2859),
                            (1.1045, 0.2687), (1.055, 0.2405), (1.0095, 0.2081), (0.9691, 0.1688),
                            (0.9358, 0.1243), (0.9095, 0.0759), (0.8912, 0.0244), (0.883, -0.02), (0.882, -0.055),
                            (0.836, -0.062), (0.836, -0.19)]),
    # The quarter panel's lower edge over the sill, from the rear arch forwards to the door: the groove the door's lower
    # edge runs on in, 5 mm deep, followed.
    'quarter_low': ('side', [(-1, -0.1065), (-0.96, -0.108), (-0.92, -0.1105), (-0.88, -0.113), (-0.84, -0.116),
                             (-0.8, -0.119), (-0.76, -0.1215), (-0.72, -0.1235), (-0.68, -0.1255), (-0.64, -0.128),
                             (-0.6, -0.1295), (-0.56, -0.1315), (-0.52, -0.133), (-0.48, -0.135), (-0.45, -0.1365)]),
    # The rear wheel arch's lip, from the bumper's seam forwards over the wheel and down in front of it: 4 mm outside
    # the opening's edge (blender/cast_wheel.py), down to where a mud flap stands across the car on the lip.
    'arch_rear': ('side', [(-1.6589, 0.1728), (-1.6245, 0.2231), (-1.576, 0.2595), (-1.5215, 0.2857),
                           (-1.464, 0.3049), (-1.4044, 0.315), (-1.3439, 0.317), (-1.2843, 0.3119),
                           (-1.2258, 0.2948), (-1.1722, 0.2676), (-1.1258, 0.2303), (-1.0883, 0.184),
                           (-1.0589, 0.1356), (-1.0386, 0.0841), (-1.0243, 0.0326), (-1.0172, -0.0179),
                           (-1.012, -0.0674), (-1.011, -0.0897)]),
    # The upper edge of the black frame round the side window behind the door, from the door's upper rear corner back to
    # where the tail lamp begins: the roof's edge. A groove of 0.5 mm, followed; where the follow lost it (behind z =
    # -1.3) it was read off a map of the side at 2 pixels a millimetre.
    'roof_side': ('side', [(-0.579, 0.9515), (-0.62, 0.9445), (-0.66, 0.94), (-0.7, 0.936), (-0.74, 0.932),
                           (-0.78, 0.9275), (-0.82, 0.923), (-0.86, 0.9185), (-0.9, 0.9155), (-0.94, 0.91),
                           (-0.98, 0.906), (-1.02, 0.902), (-1.06, 0.8955), (-1.1, 0.889), (-1.14, 0.881),
                           (-1.18, 0.873), (-1.22, 0.865), (-1.26, 0.8565), (-1.3, 0.8475), (-1.34, 0.836),
                           (-1.353, 0.832)]),
    # The same groove on down to the frame's rear tip: the tail lamp's edge against the frame. Read off a map at 3
    # pixels a millimetre.
    'lamp_frame': ('side', [(-1.353, 0.832), (-1.37, 0.8275), (-1.4, 0.819), (-1.45, 0.801), (-1.5, 0.7795),
                            (-1.55, 0.7605), (-1.6, 0.733), (-1.62, 0.722)]),
    # The frame's lower edge, from that tip round and forwards to the door, where it runs on as the groove under the
    # door's belt moulding: a groove of 1 mm, followed, and round the tip read off the same map.
    'frame_low': ('side', [(-1.62, 0.722), (-1.622, 0.71), (-1.618, 0.697), (-1.61, 0.68), (-1.597, 0.662),
                           (-1.577, 0.647), (-1.55, 0.637), (-1.5, 0.627), (-1.46, 0.623), (-1.42, 0.62),
                           (-1.38, 0.6135), (-1.34, 0.609), (-1.3, 0.602), (-1.26, 0.6), (-1.22, 0.5935),
                           (-1.18, 0.5875), (-1.14, 0.5835), (-1.1, 0.5805), (-1.06, 0.5765), (-1.02, 0.5735),
                           (-0.98, 0.568), (-0.94, 0.5635), (-0.9, 0.5595), (-0.86, 0.5545), (-0.82, 0.5505),
                           (-0.78, 0.5475), (-0.74, 0.5445), (-0.7, 0.541), (-0.66, 0.538), (-0.62, 0.533),
                           (-0.58, 0.531), (-0.54, 0.527), (-0.5, 0.523)]),
    # The side window behind the door, all round, from its rear tip forwards along its lower edge: the foot of the brink
    # the frame goes down to the glass on (2 to 3 cm wide, so the place where the height falls fastest lies up to 17 mm
    # out on the frame), read off a map at 2 pixels a millimetre.
    'quarter_glass': ('side', [(-1.523, 0.707), (-1.517, 0.687), (-1.497, 0.673), (-1.45, 0.664), (-1.35, 0.655),
                               (-1.25, 0.646), (-1.15, 0.6375), (-1.05, 0.6275), (-0.95, 0.6175), (-0.85, 0.6075),
                               (-0.75, 0.5975), (-0.65, 0.589), (-0.615, 0.5925), (-0.61, 0.61), (-0.6125, 0.65),
                               (-0.6175, 0.7), (-0.625, 0.75), (-0.6325, 0.82), (-0.64, 0.865), (-0.6475, 0.9),
                               (-0.66, 0.906), (-0.7, 0.905), (-0.8, 0.9), (-0.9, 0.89), (-1, 0.8775), (-1.1, 0.86),
                               (-1.2, 0.8425), (-1.25, 0.8325), (-1.3, 0.8175), (-1.35, 0.8), (-1.4, 0.78),
                               (-1.45, 0.7545), (-1.497, 0.735), (-1.517, 0.723), (-1.523, 0.707)], True),
    # The tail lamp's upper edge against the roof's rail, from the frame up to the roof spoiler's front corner: a faint
    # line read off the same map. Measured without the spoiler, as the three that follow.
    'lamp_roof': ('side', [(-1.353, 0.832), (-1.4, 0.855), (-1.45, 0.88), (-1.49, 0.9)]),
    # The lamp's inner edge, seen from the rear corner: the tailgate's seam, from the lamp's lower inner corner up to
    # the spoiler's foot. A groove of 0.4 mm, followed to two thirds of its height and read off a map above that.
    'lamp_inner': (CORNER_VIEW, [(-0.9325, -0.001), (-0.9305, 0.02), (-0.918, 0.04), (-0.91, 0.06), (-0.902, 0.08),
                                 (-0.893, 0.1), (-0.881, 0.12), (-0.8715, 0.14), (-0.86, 0.16), (-0.849, 0.18),
                                 (-0.8385, 0.2), (-0.827, 0.22), (-0.815, 0.24), (-0.8, 0.26), (-0.78, 0.29),
                                 (-0.76, 0.315), (-0.725, 0.3525)]),
    # The lamp's top, under the spoiler's end, seen from behind: placed between the spoiler's corner and the top of the
    # lamp's inner edge.
    'lamp_top': ('rear', [(0.575, 0.907), (0.545, 0.906), (0.513, 0.903)]),
    # The lamp's lower edge: its inner 7 cm, against the tailgate, out to where the tailgate's side seam goes down.
    'lamp_low_gate': (CORNER_VIEW, [(-0.9325, -0.001), (-0.9, -0.001), (-0.88, 0.001), (-0.861, 0.003)]),
    # And on against the quarter panel, up to the frame's tip: a groove of 0.2 mm, followed and held against a map.
    'lamp_low': (CORNER_VIEW, [(-0.861, 0.003), (-0.84, 0.011), (-0.82, 0.0185), (-0.8, 0.028), (-0.78, 0.038),
                               (-0.76, 0.05), (-0.74, 0.063), (-0.71, 0.088), (-0.69, 0.105), (-0.6675, 0.1225)]),
    # The tailgate's side seam, from the lamp down onto the bumper: a groove of 0.6 mm, followed.
    'tailgate_side': (CORNER_VIEW, [(-0.861, 0.003), (-0.864, -0.02), (-0.867, -0.04), (-0.87, -0.07),
                                    (-0.874, -0.1), (-0.875, -0.13), (-0.875, -0.16), (-0.875, -0.19),
                                    (-0.875, -0.22), (-0.874, -0.25), (-0.871, -0.28), (-0.8665, -0.31),
                                    (-0.864, -0.34), (-0.8595, -0.37), (-0.856, -0.4), (-0.8525, -0.43),
                                    (-0.849, -0.46)]),
    # The rear bumper's upper seam, unrolled round the rear: under the tailgate and on under the quarter panel to the
    # wheel arch. A groove of 8 mm, followed.
    'rbumper_top': (REAR_VIEW, [(-0.02, 0.2095), (0.06, 0.21), (0.14, 0.211), (0.22, 0.2115), (0.3, 0.2115),
                                (0.38, 0.212), (0.46, 0.212), (0.54, 0.2115), (0.62, 0.2125), (0.66, 0.213),
                                (0.7, 0.2145), (0.74, 0.2175), (0.82, 0.2175), (0.9, 0.217), (0.98, 0.216),
                                (1.02, 0.2155), (1.06, 0.2145)]),
    # The rear window's upper edge under the spoiler, seen from behind: the brink the glass begins under, followed, and
    # from the glass's corner on across the band beside it to the top of the lamp's inner edge.
    # The rear window's upper edge under the spoiler, seen from behind, from the middle out to where its corner begins:
    # the brink the glass begins under, followed.
    'rglass_top': ('rear', [(-0.02, 0.901), (0.06, 0.9), (0.14, 0.8985), (0.22, 0.897), (0.3, 0.893), (0.38, 0.883)]),
    # On round its upper corner, down its side and round its lower corner: the same brink.
    'rglass_side': ('rear', [(0.38, 0.883), (0.42, 0.8705), (0.4365, 0.86), (0.4455, 0.84), (0.446, 0.82),
                             (0.447, 0.8), (0.4495, 0.78), (0.455, 0.76), (0.459, 0.74), (0.46, 0.72), (0.46, 0.7),
                             (0.455, 0.68), (0.44, 0.665), (0.42, 0.6585)]),
    # Its lower edge, from the middle out to that corner: the brink the tailgate's paint ends on, 12 mm high.
    'rglass_low': ('rear', [(-0.02, 0.6365), (0.06, 0.636), (0.14, 0.637), (0.22, 0.6395), (0.3, 0.644),
                            (0.38, 0.652), (0.42, 0.6585)]),
    # The band beside the glass, between it and the tail lamp: its upper end, placed from the glass's corner to the top
    # of the lamp's inner edge, and its lower one, a faint line on the map from the glass's lower corner to the lamp's.
    'band_top': ('rear', [(0.38, 0.883), (0.45, 0.892), (0.513, 0.903)]),
    'band_low': ('rear', [(0.42, 0.6585), (0.47, 0.651), (0.52, 0.643), (0.5705, 0.633)]),
    # The ledge across the tailgate over the number plate, where its upper half hangs out up to 5 cm over the lower: the
    # foot of the drop, read off sections down the tailgate every 10 cm.
    'gate_ledge': ('rear', [(-0.02, 0.462), (0.08, 0.463), (0.15, 0.464), (0.25, 0.466), (0.33, 0.469), (0.4, 0.472),
                            (0.45, 0.476)]),
    # Beyond the ledge the two halves meet along the faint crease it runs out in, out to the tailgate's side seam.
    'gate_fold': ('rear', [(0.45, 0.476), (0.5, 0.478), (0.56, 0.479), (0.625, 0.479), (0.68, 0.479), (0.72, 0.479)]),
    # The windscreen's edge, seen from above: the roof's front edge from the middle out, a groove of 1 mm, followed (the
    # source has the banner across the screen's top as a band 6 mm proud of the glass, in one with the pillars: the
    # glass goes on under it to the roof, as on the car), round the corner and down the pillar's inner edge to the
    # screen's lower corner, a brink followed as the place where the height rises fastest. Under the scoop on the roof,
    # within 0.2 m of the middle, it is the same curve run on.
    'screen_edge': ('top', [(-0.02, 0.2237), (0.06, 0.223), (0.13, 0.22), (0.2, 0.215), (0.26, 0.209), (0.32, 0.201),
                            (0.38, 0.1935), (0.44, 0.1835), (0.5, 0.173), (0.54, 0.165), (0.56, 0.162),
                            (0.572, 0.172), (0.58, 0.19), (0.588, 0.22), (0.596, 0.26), (0.604, 0.3), (0.609, 0.33),
                            (0.617, 0.36), (0.6225, 0.39), (0.629, 0.42), (0.6345, 0.45), (0.642, 0.48),
                            (0.648, 0.51), (0.655, 0.54), (0.6595, 0.57), (0.6665, 0.6), (0.6725, 0.63),
                            (0.6805, 0.66), (0.685, 0.69), (0.6905, 0.72), (0.694, 0.75), (0.699, 0.78),
                            (0.7, 0.805)]),
    # The screen's lower edge over the cowl: a groove of 0.4 mm, followed out from x = 0.24; under the wipers it is
    # placed 1 cm behind the step the cowl ends on there, as it lies beside them.
    'screen_lower': ('top', [(-0.02, 0.957), (0.08, 0.957), (0.16, 0.956), (0.24, 0.9535), (0.3, 0.938),
                             (0.36, 0.924), (0.42, 0.907), (0.48, 0.893), (0.54, 0.88), (0.6, 0.8615),
                             (0.66, 0.8325), (0.685, 0.816), (0.7, 0.805)]),
    # Across the pillar's foot, from the screen's lower corner to the bonnet's rear corner: placed.
    'pillar_tip': ('top', [(0.7, 0.805), (0.725, 0.836), (0.749, 0.866)]),
    # The roof's rear edge against the spoiler, from the middle out to the spoiler's front corner: a groove of 4 to 16
    # mm, followed.
    'spoiler_front': ('top', [(-0.02, -1.459), (0.06, -1.459), (0.14, -1.46), (0.22, -1.458), (0.3, -1.4575),
                              (0.38, -1.4585), (0.42, -1.463), (0.46, -1.4645), (0.5, -1.468), (0.54, -1.475),
                              (0.565, -1.481), (0.58, -1.485)]),
    # The spoiler's edge, from that corner round its end and in along its trailing edge to the middle: 5 mm inside the
    # brink it ends on (followed as the place where the height rises fastest; round the end read off a map at 4 pixels a
    # millimetre).
    'spoiler_edge': ('top', [(0.58, -1.487), (0.586, -1.505), (0.586, -1.53), (0.578, -1.56), (0.565, -1.585),
                             (0.548, -1.615), (0.535, -1.6355), (0.495, -1.687), (0.455, -1.729), (0.415, -1.7645),
                             (0.375, -1.781), (0.335, -1.7965), (0.295, -1.8055), (0.255, -1.8105), (0.215, -1.814),
                             (0.175, -1.8165), (0.135, -1.8185), (0.095, -1.8195), (0.055, -1.8205),
                             (-0.02, -1.8205)]),
    # The front bumper, unrolled round the corner. Its top under the grille, from the middle out to where the headlamp
    # begins: the brink the grille's slot begins under, followed.
    'grille_low': (FRONT_VIEW, [(-0.02, 0.17), (0.1, 0.17), (0.22, 0.17), (0.3, 0.171), (0.34, 0.1715),
                                (0.38, 0.1705)]),
    # The air intake's edge, from the middle of its upper side out, down its outer side and back along its lower side to
    # the middle: the brink of the opening, followed side by side; its corners read off a map at 1.5 px/mm.
    'intake_edge': (FRONT_VIEW, [(-0.02, 0.066), (0.1, 0.066), (0.22, 0.066), (0.34, 0.0665), (0.395, 0.066),
                                 (0.414, 0.061), (0.42, 0.045), (0.4145, 0.03), (0.411, 0.01), (0.4085, -0.01),
                                 (0.404, -0.03), (0.399, -0.05), (0.393, -0.07), (0.381, -0.09), (0.3645, -0.11),
                                 (0.345, -0.123), (0.32, -0.129), (0.3, -0.1305), (0.26, -0.1315), (0.14, -0.132),
                                 (-0.02, -0.132)]),
    # The bumper's lower edge, from the middle out to the arch: the edge the source ends on, followed. Nothing hangs
    # under it: what the source has there lies 30 cm behind.
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.226), (0.1, -0.226), (0.22, -0.2265), (0.34, -0.2265), (0.46, -0.227),
                                (0.58, -0.2275), (0.64, -0.229), (0.7, -0.2315), (0.76, -0.2325), (0.82, -0.232),
                                (0.88, -0.232), (0.94, -0.2315), (0.985, -0.231)]),
    # The front arch's lip on the bumper, from the wing's seam down in front of the wheel: 4 mm outside the opening's
    # edge, as the wing's.
    'arch_front_low': ('side', [(1.5358, 0.1708), (1.5501, 0.1376), (1.5844, 0.0961),
                                (1.6067, 0.0476), (1.6208, -0.0039), (1.633, -0.0554), (1.643, -0.108),
                                (1.646, -0.1626), (1.646, -0.2), (1.646, -0.25)]),
    # The vent in the bonnet, which the source has as a trough with a level floor, 6 cm deep at its rear end and
    # running out to nothing at its front one: its brink, 5 mm outside the top of its walls, which were read off
    # sections across the bonnet every 4 to 10 cm (blender/cast_sections.py) and its ends off sections along it.
    'vent': ('top', [(0.397, 1.16), (0.392, 1.2), (0.38, 1.26), (0.37, 1.32), (0.36, 1.4), (0.35, 1.5), (0.345, 1.56),
                     (0.36, 1.595), (0.41, 1.605), (0.46, 1.595), (0.48, 1.56), (0.488, 1.5), (0.502, 1.4), (0.513, 1.32),
                     (0.52, 1.26), (0.527, 1.2), (0.532, 1.16), (0.522, 1.13), (0.465, 1.12), (0.407, 1.13),
                     (0.397, 1.16)], True),
    # The brake duct in the bumper, an oval hole under the headlamp: the middle of the brink round it, read off the same
    # map, its upper and lower sides followed.
    'duct': (FRONT_VIEW, [(0.59, -0.115), (0.6, -0.135), (0.63, -0.146), (0.67, -0.145), (0.7, -0.141),
                          (0.725, -0.13), (0.736, -0.11), (0.733, -0.085), (0.715, -0.072), (0.68, -0.0695),
                          (0.64, -0.0725), (0.61, -0.085), (0.595, -0.1), (0.59, -0.115)], True),
    # The sill's lower edge, from the rear arch forwards to the front one: the edge it rolls in under the car on,
    # followed.
    'sill_low': ('side', [(-1.03, -0.234), (-0.95, -0.234), (-0.88, -0.2325), (-0.81, -0.2325), (-0.74, -0.2315),
                          (-0.67, -0.231), (-0.6, -0.231), (-0.53, -0.2305), (-0.46, -0.2315), (-0.39, -0.2305),
                          (-0.32, -0.231), (-0.25, -0.233), (-0.18, -0.235), (-0.11, -0.2375), (-0.04, -0.2395),
                          (0.03, -0.241), (0.1, -0.244), (0.17, -0.2465), (0.24, -0.2495), (0.31, -0.2525),
                          (0.38, -0.2555), (0.45, -0.2575), (0.52, -0.2595), (0.59, -0.259), (0.66, -0.258),
                          (0.73, -0.258), (0.8, -0.2595), (0.87, -0.2595)]),
    # The rear bumper, unrolled round the corner. Its lower edge, from the middle out to the arch: 4 mm above the edge
    # the source ends on, which was followed (a rim on the edge itself has no surface under it and crosses itself).
    'rbumper_low': (REAR_VIEW, [(-0.02, -0.162), (0.08, -0.162), (0.14, -0.1625), (0.2, -0.1625), (0.26, -0.165),
                                (0.32, -0.1655), (0.38, -0.1635), (0.44, -0.165), (0.5, -0.164), (0.56, -0.1635),
                                (0.62, -0.1645), (0.68, -0.166), (0.74, -0.164), (0.8, -0.1645), (0.86, -0.1665),
                                (0.895, -0.174)]),
    # The same on the car's right (written as on the left), where it rises in an arch over the tail pipe: the arch read
    # off a map of that side at 1.5 px/mm, from 0.497 to 0.633 and up to -0.081. On the source the pipe is grown into
    # it and it is 10.5 cm wide on the car; on the photograph from behind it is about 15 by 9 cm with 3 cm of room
    # round the pipe. So it is written 1.31 times as wide, mostly towards the car's middle (the fog lamp's pocket is
    # 2 cm from its outer side), and 1.1 times as high (the user, 2026-12-21: room for the pipe).
    'rbumper_low_cut': (REAR_VIEW, [(-0.02, -0.162), (0.08, -0.162), (0.14, -0.1625), (0.2, -0.1625), (0.26, -0.165),
                                    (0.32, -0.1655), (0.38, -0.1635), (0.44, -0.165), (0.462, -0.164),
                                    (0.4646, -0.1332), (0.4738, -0.109), (0.4921, -0.0892), (0.5183, -0.0771),
                                    (0.5484, -0.0727), (0.5798, -0.0782), (0.606, -0.0925), (0.6256, -0.1145),
                                    (0.6361, -0.1387), (0.64, -0.1645), (0.68, -0.166), (0.74, -0.164),
                                    (0.8, -0.1645), (0.86, -0.1665), (0.895, -0.174)]),
    # The rear arch's lip on the bumper, from the quarter panel's seam down behind the wheel: 4 mm outside the opening's
    # edge, as the quarter panel's.
    'arch_rear_low': ('side', [(-1.6245, 0.2231), (-1.6589, 0.1728), (-1.6882, 0.1223), (-1.7095, 0.0699),
                               (-1.7248, 0.0164), (-1.7389, -0.0362), (-1.747, -0.0897), (-1.753, -0.1443)]),
    # The car's middle on the rear bumper, where its two halves meet.
    'rear_middle': (REAR_VIEW, [(0, 0.26), (0, 0.1), (0, -0.05), (0, -0.2)]),
    # The pocket in the rear bumper's corner with the fog lamp in it: the brink round it, read off the map of the car's
    # right side.
    'fog': (REAR_VIEW, [(0.621, -0.036), (0.7, -0.038), (0.8, -0.041), (0.795, -0.055), (0.773, -0.08),
                        (0.74, -0.108), (0.7, -0.122), (0.667, -0.12), (0.645, -0.105), (0.632, -0.07),
                        (0.621, -0.036)], True),
}

WITHOUT = {
    'handle': ('side', [(-0.48, 0.355), (-0.21, 0.355), (-0.21, 0.455), (-0.48, 0.455), (-0.48, 0.355)]),
    'mirror': ('side', [(0.44, 0.46), (0.66, 0.46), (0.66, 0.64), (0.44, 0.64), (0.44, 0.46)]),
    # On the bonnet: the round cap ahead of the vent and the two washer jets.
    'cap': ('top', circle(0.401, 1.754, 0.04)),
    'jets': ('top', [(0.113, 1.1), (0.263, 1.1), (0.263, 1.16), (0.113, 1.16), (0.113, 1.1)]),
    # The wipers, on the cowl and over the bonnet's rear edge; the scoop on the roof, which hangs out over the screen.
    'wipers': ('top', [(-0.01, 0.955), (0.4, 0.955), (0.4, 1.075), (-0.01, 1.075), (-0.01, 0.955)]),
    # On the tailgate: the number plate under the ledge, the badge's oval under the window and the catch out by the
    # side seam, which is left off the car as the bonnet's pins are.
    'rear_plate': ('rear', [(-0.01, 0.365), (0.19, 0.365), (0.19, 0.46), (-0.01, 0.46), (-0.01, 0.365)]),
    'badge': ('rear', [(-0.01, 0.585), (0.06, 0.585), (0.06, 0.635), (-0.01, 0.635), (-0.01, 0.585)]),
    'catch': ('rear', [(0.51, 0.3), (0.65, 0.3), (0.65, 0.37), (0.51, 0.37), (0.51, 0.3)]),
    # On the front bumper: the number plate under the intake and two bolts beside it.
    'front_plate': (FRONT_VIEW, [(-0.02, -0.215), (0.172, -0.215), (0.172, -0.134), (-0.02, -0.134), (-0.02, -0.215)]),
    'bolts': (FRONT_VIEW, [(0.375, -0.205), (0.46, -0.205), (0.46, -0.15), (0.375, -0.15), (0.375, -0.205)]),
    'roof_scoop': ('top', [(-0.01, -0.24), (0.19, -0.24), (0.19, 0.29), (-0.01, 0.29), (-0.01, -0.24)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm: for
    the panels across the car's middle, where neither side has a detail the other lacks."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


# A seam's points follow it within a millimetre: each is triangles in two panels' rolled edges.
class Own(Source):
    """A source whose height is each side's own: the rear bumper's right half has a cut-out for the tail pipe in its
    lower edge, and the lower of the two sides would give both halves the cut-out."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        return self.height(view, uv, side)


class Left(Own):
    """A source whose height on the car's right is the left side's there: the rear bumper's right half is the left
    one's mirror image, but for its lower edge."""

    def mean_height(self, view, uv, side=1):
        return self.height(view, np.abs(uv) * [1, 0] + uv * [0, 1], side)


SEAM = 0.001
# The lines that are straight or one even curve on the car, and how far each may leave what was measured to be
# that (cast.py's seam(fair=)): the windows' edges, the door's edge up the pillar and under the roof, and the
# black frame's edges behind it.
FAIR = dict.fromkeys(['door_glass', 'door_top', 'quarter_glass', 'roof_side', 'lamp_frame'], 0.004)
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, tolerance=SEAM, fair=FAIR.get(name))
         for name, line in MEASURED.items()}
seams.update({name: seam(source, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)


def evened(name, inside, outside):
    """A seam's height within `inside` of the car's middle, where something lies over it (the scoop on the roof, the
    wipers), as an even crown fitted to its own height from there out to `outside`."""
    line = seams[name]
    x = np.abs(line[:, 0])
    beside = (x > inside) & (x < outside)
    line[:, 2] = np.where(x <= inside, np.polyval(np.polyfit(x[beside]**2, line[beside, 2], 1), x**2), line[:, 2])


evened('screen_edge', 0.19, 0.45)
evened('screen_lower', 0.26, 0.5)
# The tailgate's lower half under the ledge, where the seam lies at the foot of a drop of up to 5 cm: how far back it
# lies there (z = -2.026 on the middle to -2.012 where the ledge ends), read off the same sections.
seams['gate_ledge'][:, 1] = np.interp(np.abs(seams['gate_ledge'][:, 0]), [0, 0.15, 0.25, 0.40, 0.45],
                                      [2.026, 2.021, 2.021, 2.018, 2.012])
# The gutter's floor behind the bonnet is level across the car, at y = 0.5205 within a millimetre on every section.
seams['bonnet_rear'][:, 2] = np.where(np.abs(seams['bonnet_rear'][:, 0]) < 0.68, 0.5205, seams['bonnet_rear'][:, 2])
# The same without the spoiler on the roof's rear edge (every triangle wholly behind z = -1.47 and above y = 0.915,
# within 0.592 m of the middle): its end hangs out over the tail lamp's top, which is cast and measured from this one.
bare = Source.__new__(Source)
bare.co = source.co
_spoiler = (source.co[:, 1] > 1.47) & (source.co[:, 2] > 0.915) & (np.abs(source.co[:, 0]) < 0.592)
bare.tris = source.tris[~_spoiler[source.tris].all(axis=1)]
bare.tree = BVHTree.FromPolygons(bare.co.tolist(), bare.tris.tolist())
for name in ('lamp_roof', 'lamp_inner', 'lamp_top'):
    seams[name] = seam(bare, *MEASURED[name], tolerance=SEAM)


def run_on(name, length, start=False):
    """Runs a seam on straight in space, past its last point (or its first): past a lip or an overhang the source
    has nothing to lift a point onto, and one lifted there lands on the tyre or in the wheel arch."""
    line = seams[name][::-1] if start else seams[name]
    way = line[-1] - line[-2]
    line = np.vstack([line, line[-1] + length * way / np.linalg.norm(way)])
    seams[name] = line[::-1] if start else line


# The rear bumper's lower edge on the right is measured on the left side, which has no cut-out.
seams['rbumper_low_cut'] = seam(Left(source), *MEASURED['rbumper_low_cut'], tolerance=SEAM)
# The sill's upper edge: the quarter panel's lower seam, the door's and the wing's, one after the other.
_top = [seams[n][(seams[n][:, 1] < -a) & (seams[n][:, 1] >= -b)]
        for n, a, b in (('sill_wing', 0.72, 9), ('door_low', -0.5, 0.72), ('quarter_low', -9, -0.5))]
seams['sill_top'] = np.vstack([part[np.argsort(part[:, 1])] for part in _top])
run_on('quarter_low', 0.03, start=True)  # across the rear arch's lip
run_on('rbumper_top', 0.03)  # the same
run_on('arch_rear_low', 0.04)  # down past the bumper's lower edge, where the source has only what lies inside the car
# Seams that end in one point are given that point once: fairing a seam moves its ends a millimetre, two views put
# the same place a millimetre apart, and an edge that short between two seams makes a panel's rims cross.
for a, i, b, j in (('door_top', -1, 'roof_side', 0), ('door_rear', -1, 'roof_side', 0), ('roof_side', -1, 'lamp_frame', 0),
                   ('lamp_roof', 0, 'lamp_frame', 0), ('lamp_frame', -1, 'frame_low', 0), ('lamp_low', -1, 'frame_low', 0),
                   ('lamp_low_gate', -1, 'lamp_low', 0), ('tailgate_side', 0, 'lamp_low', 0),
                   ('lamp_low_gate', 0, 'lamp_inner', 0), ('band_low', -1, 'lamp_inner', 0),
                   ('band_top', -1, 'lamp_inner', -1), ('lamp_top', -1, 'lamp_inner', -1),
                   ('lamp_top', 0, 'lamp_roof', -1), ('spoiler_front', -1, 'lamp_roof', -1),
                   ('spoiler_edge', 0, 'lamp_roof', -1), ('arch_front_low', 0, 'bumper_top', -1)):
    seams[a][i] = seams[b][j]

# The bonnet, seen from above: its left half, from the middle of its rear edge, which ends 12 mm before the gutter's
# floor and goes 3 cm down to it, out to the wing, forwards along the shut line to the headlamp, in along the lamp
# to the grille's corner and along the brink over the grille, where its edge goes 2 cm down, back to the middle.
# Its vent is an opening whose edge goes 2 cm down, and what is in it a recessed wire screen in the same part, at the
# depth of the source's trough: the mesh in the opening on the car this one is modelled on (the user's photos).
made = panel(Even(source), seams, 'body_bonnet', 'paint', 'top',
             [('bonnet_rear', 0.012, 0.03), 'bonnet_side', '-lamp_edge', ('-bonnet_front', 0.0, 0.02), [(0.0, 2.05), (0.0, 1.0)]],
             mirror=True, without=['cap', 'jets'], openings=[['vent']], sunk=0.02, tolerance=0.0008, limit=1800)
for side in (seams, {'vent': seams['vent'] * [-1, 1, 1]}):
    made += panel(Even(source), side, 'body_bonnet', 'intercooler', 'top', ['vent'], order=1, lowest=True, rolled=False,
                  joins=False, limit=30)
# A door from the sill's line to the roof, seen from the side, with the painted frame round its window and the
# glass in the opening, in the same part.
made += panel(source, seams, 'body_door', 'paint', 'side', ['door_low', 'door_front', 'door_top', '-door_rear'],
              pair=True, without=['handle', 'mirror'], openings=[['door_glass']], tolerance=0.001, limit=1200)
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=200)
# A front wing, unrolled round an axis inside it: up the door's shut line, in round the foot of the A-pillar,
# forwards along the bonnet's shut line and out along the headlamp to its rear tip, down the lamp's outer end, back
# along the bumper's seam and over the arch, whose lip it ends on with a black edge rolled in, and back along the
# sill's line.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', 'lamp_edge', 'lamp_rear', 'bumper_top', '~arch_front',
               '-sill_wing'], pair=True, sunk=0.02, tolerance=0.001, limit=900)
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3), from the roof's
# edge down the pillar's inner edge and in along the cowl. Glass up to the roof: the banner across its top is livery.
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_edge', '-screen_lower', [(0.0, 0.3), (0.0, 1.05)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=400)
# The roof with the A-pillars and the rails over the side windows, seen from above: its left half, from the middle
# of its rear edge forwards to the windscreen, round the screen's corner and down the pillar to its foot, across
# the foot and back along the wing's edge to the door, up the pillar along the door's edge and back over the door
# and the black frame behind it, up the tail lamp's edge to the spoiler's corner and in along the spoiler.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.55), (0.0, 0.3)], '~screen_edge', 'pillar_tip', '-pillar_foot', 'door_top', 'roof_side',
               'lamp_roof', '-spoiler_front'], mirror=True, without=['roof_scoop'], tolerance=0.001, limit=1400)
# The cowl between the bonnet and the windscreen, seen from above: black, cast under the wipers, which lie
# differently on the car's two sides: one even sheet (a polynomial of order 2).
made += panel(source, seams, 'body_cowl', 'black', 'top',
              ['bonnet_rear', '-pillar_tip', '-screen_lower', [(0.0, 0.93), (0.0, 1.09)]], mirror=True,
              order=2, limit=200)
# A quarter panel, seen from the rear corner: forwards along the sill's line, up the door's shut line to the black
# frame round the side window, back under the frame and round its tip, down the tail lamp's lower edge to the
# tailgate's seam and down that to the bumper, forwards along the bumper's seam and over the rear arch, whose lip
# it ends on with a black edge rolled in.
made += panel(source, seams, 'body_quarter', 'paint', CORNER_VIEW,
              ['quarter_low', 'door_rear', '-frame_low', '-lamp_low', 'tailgate_side', 'rbumper_top', '~arch_rear'],
              pair=True, sunk=0.02, tolerance=0.001, limit=1500)
# The black frame round the side window behind the door, seen from the side, in the same part, and the glass in
# its opening: an even sheet.
made += panel(source, seams, 'body_quarter', 'black', 'side', ['door_rear', 'roof_side', 'lamp_frame', 'frame_low'],
              pair=True, openings=[['quarter_glass']], limit=300)
made += panel(source, seams, 'body_quarter', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False, order=3,
              limit=150)
# A tail lamp, seen from the rear corner, up the pillar beside the rear window: the red lens over the amber one, which
# is its lower third. They meet along a placed line, as on the car this one is modelled on (the user's photos).
made += panel(bare, seams, 'taillight', 'tail', CORNER_VIEW,
              [[(-0.93, 0.094), (-0.62, 0.156)], '-lamp_frame', 'lamp_roof', 'lamp_top', '-lamp_inner'],
              pair=True, rolled=False, joins=False, tolerance=0.0007, limit=300)
made += panel(bare, seams, 'taillight', 'amber', CORNER_VIEW,
              ['lamp_low_gate', 'lamp_low', '-lamp_frame', [(-0.62, 0.156), (-0.93, 0.094)], '-lamp_inner'],
              pair=True, rolled=False, joins=False, tolerance=0.0007, limit=160)
# The rear window, seen from behind: its left half, one even sheet, within the brink round it.
made += panel(Even(source), seams, 'body_tailgate', 'glass', 'rear',
              [[(0.0, 0.6), (0.0, 0.94)], 'rglass_top', 'rglass_side', '-rglass_low'], mirror=True, rolled=False,
              order=3, limit=300)
# rear_window() uses this cast to fit a single pane including the ceramic border.
# The tailgate under the window, in the same part, in two pieces. The upper one: from the ledge over the number
# plate, where it ends 14 mm before the drop's foot and its edge goes 5 cm in to it, out along the crease, up
# the side seam to the lamp, in under the lamp and the band and along the window's lower edge.
made += panel(Even(source), seams, 'body_tailgate', 'paint', 'rear',
              [('gate_ledge', 0.014, 0.05), ('gate_fold', 0.0, 0.0), '-tailgate_side', '-lamp_low_gate', '-band_low', '~-rglass_low',
               [(0.0, 0.7), (0.0, 0.42)]], mirror=True, without=['badge'], tolerance=0.0008, limit=500)
# The lower one, from the bumper's seam up the side seam to the crease and in under the ledge.
made += panel(Even(source), seams, 'body_tailgate', 'paint', 'rear',
              ['rbumper_top', '-tailgate_side', ('-gate_fold', 0.0, 0.0), '-gate_ledge', [(0.0, 0.5), (0.0, 0.15)]],
              mirror=True, without=['rear_plate', 'catch'], tolerance=0.0008, limit=500)
# The spoiler on the roof's rear edge, a wedge that the roof runs out in over the rear window: its top, seen from
# above. Its underside is laid in afterwards.
made += panel(Even(source), seams, 'wing', 'paint', 'top',
              ['spoiler_front', 'spoiler_edge', [(0.0, -1.86), (0.0, -1.42)]], mirror=True, tolerance=0.0006, limit=400)
# The front bumper, unrolled round the corner: its left half from the middle of its lower edge out to the arch, up
# the arch's lip, back along the wing's seam and under the headlamp to the grille, in under the grille, where its
# edge goes 14 mm down, down the middle and round the air intake, whose edge goes 5 cm in. The brake duct is an
# opening with black sides.
made += panel(Even(source), seams, 'body_bumper_front', 'paint', FRONT_VIEW,
              ['bumper_low', '~-arch_front_low', '-bumper_top', ('-grille_low', 0.0, 0.014), [(0.0, 0.2), (0.0, 0.03)],
               ('intake_edge', 0.0, 0.05), [(0.0, -0.1), (0.0, -0.26)]], mirror=True, without=['front_plate', 'bolts'],
              openings=[['duct']], sunk=0.03, tolerance=0.0008, limit=2500)
# Recessed grille backing and lower intake screen at the depth of the source openings.
made += panel(source, seams, 'body_grille', 'black', FRONT_VIEW, ['bonnet_front', '-grille_low', [(0.0, 0.1), (0.0, 0.3)]],
              mirror=True, order=1, lowest=True, rolled=False, joins=False, limit=40)
made += panel(source, seams, 'body_intake', 'intercooler', FRONT_VIEW, ['intake_edge', [(0.0, -0.2), (0.0, 0.1)]],
              mirror=True, order=1, lowest=True, rolled=False, without=['front_plate'], joins=False, limit=40)
# A headlamp's clear lens, in the same view, in two pieces that meet bare along a placed line (the source's lens is
# one smooth skin, and one piece of it folds over at the corner): from the grille's corner out along the bonnet to
# 0.80 round the corner and back along the bumper, and its tip, which wraps on round the corner along the wing.
made += panel(source, seams, 'headlight', 'lens', FRONT_VIEW, ['lamp_edge', [(0.8, 0.42), (0.8, 0.12)], '-bumper_top'],
              pair=True, rolled=False, joins=False, tolerance=0.0007, limit=240)
made += panel(source, seams, 'headlight', 'lens', FRONT_VIEW,
              [[(0.8, 0.12), (0.8, 0.42)], 'lamp_edge', 'lamp_rear', '-bumper_top'], pair=True, rolled=False,
              joins=False, tolerance=0.0007, limit=120)
# A sill, seen from the side: painted, from its lower edge up its front end behind the front wheel's mud flap, back
# under the wing, the door and the quarter panel and down at the rear arch. It stands out from the panels over it,
# 1 cm under the door and 3 cm in front of the rear arch, and the seam is the foot of that step: the sill ends
# 12 mm before it, and its edge goes 3 cm in.
made += panel(Even(source), seams, 'body_sill', 'paint', 'side',
              ['sill_low', [(0.845, -0.3), (0.845, -0.15)], ('-sill_top', 0.012, 0.03), [(-1.012, -0.08), (-1.012, -0.3)]],
              pair=True, limit=300)
# The rear bumper, unrolled round the corners: from its lower edge up the arch's lip, where its edge is rolled in
# black, and in along the seam under the quarter panel and the tailgate, with an opening for the fog lamp's pocket.
# The car's left half as the source has it (Own), and the right one as its mirror image (Left, on the left half's
# seams mirrored) but for its lower edge, which rises in an arch over the tail pipe. The two meet bare on the car's
# middle.
BUMPER_FACE = ['rbumper_low', '~-arch_rear_low', '-rbumper_top', ('rear_middle', 0.0, 0.0)]
right = {name: seams[name] * [-1, 1, 1] for name in ('arch_rear_low', 'rbumper_top', 'rear_middle', 'fog')}
right['rbumper_low'] = seams['rbumper_low_cut'] * [-1, 1, 1]
made += panel(Own(source), seams, 'body_bumper_rear', 'paint', REAR_VIEW, BUMPER_FACE, openings=[['fog']], sunk=0.02,
              tolerance=0.001, limit=1000)
made += panel(Left(source), right, 'body_bumper_rear', 'paint', REAR_VIEW, BUMPER_FACE, openings=[['fog']], sunk=0.02,
              tolerance=0.001, limit=1000)
# The fog lamp in its pocket: a red lens on both sides (on the car this one is modelled on the right one's lower
# half is clear).
made += panel(source, seams, 'rearfog', 'fog', REAR_VIEW, ['fog'], pair=True, rolled=False, joins=False, limit=40)
# A tail lamp's two fields meet bare along the placed line, the tailgate's halves along the crease and the rear
# bumper's on the car's middle.
knit('body_tailgate')
knit('body_bumper_rear')
# The two lens fields meet 4.7 mm apart at the inboard corner.
knit('taillight_L', 0.006)
knit('taillight_R', 0.006)
knit('headlight_L', 0.004)
knit('headlight_R', 0.004)
joined(made)
# The corners where three or four panels meet, which joined() leaves open: the pillar's foot (roof, cowl and wing),
# the door's front upper corner (door, roof and wing), its two lower ones (with the sill, and the wing or the
# quarter), the tailgate's lower one (with the quarter and the bumper) and the spoiler's end on the roof.
for point in ((0.750, 0.518, 0.865), (0.790, 0.497, 0.768), (0.846, -0.035, 0.767), (0.824, -0.125, -0.472),
              (0.716, 0.222, -1.918), (0.541, 0.926, -1.475)):
    met(made, point)
# The screen's glass lies 4 mm under the roof and the pillars, which is what its moulding stands against.
sunk(('body_screen',))

# What follows is not cast from the source as panels: a part that stands free and is measured as sections (the
# mirror), shapes whose points are read off the source (the roof's scoop, the spoiler's underside), plain shapes laid
# where the source has small things, the wheel, which is measured in its own way, and the car's underside, which is
# laid out. All of it is marked as standing off the source, and blender/cast_check.py measures only its mesh, but
# for the mirror, which it holds to the source.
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


def both(name, colour, points, faces, sharp=()):
    """Adds what was built on the car's left to the part `name`, and its mirror image."""
    put(name, colour, points, faces, sharp)
    put(name, colour, np.asarray(points) * [-1, 1, 1], [f[::-1] for f in faces], sharp)


CAR = np.column_stack([source.co[:, 0], source.co[:, 2], -source.co[:, 1]])  # the source's points as car (x, y, z)
EVEN = Even(source)


def loops(point, normal):
    """The source cut by the plane through the car point `point` with the normal `normal`: its closed loops, each
    as car points in order round it. A part that stands free of the body (a mirror's housing) is a loop of its own
    in such a cut."""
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


def shell(x, count):
    """The mirror's section in the upright cut along the car at `x`: its loop there without the dish in its rear
    face (the loop's convex outline), as `count` points evenly along it from its foremost point, turning the same
    way every time, so that the sections of a row of cuts match point for point. With it the two ends, lower first,
    of the outline's longest straight stretch: the flat face it closes the dish with."""
    own = [r for r in loops((x, 0, 0), (1, 0, 0)) if np.all(r.mean(axis=0) >= (x - 0.01, 0.38, 0.30))
           and np.all(r.mean(axis=0) <= (x + 0.01, 0.70, 0.80))]
    assert own, f'the source has no loop of its own in the cut at x = {x} there'
    p = max(own, key=len)[:, [2, 1]]  # (z, y)
    p = p[np.lexsort((p[:, 1], p[:, 0]))]

    def half(points):
        out = []
        for q in points:
            while len(out) > 1 and (out[-1][0] - out[-2][0]) * (q[1] - out[-2][1]) <= (out[-1][1] - out[-2][1]) * (q[0] - out[-2][0]):
                out.pop()
            out.append(q)
        return out[:-1]

    r = np.array(half(p) + half(p[::-1]))
    r = np.roll(r, -int(r[:, 0].argmax()), axis=0)
    r = np.vstack([r, r[:1]])
    steps = np.linalg.norm(np.diff(r, axis=0), axis=1)
    d = np.concatenate([[0], np.cumsum(steps)])
    along = np.linspace(0, d[-1], count, endpoint=False)
    flat = r[[steps.argmax(), steps.argmax() + 1]]
    return (np.column_stack([np.full(count, x), np.interp(along, d, r[:, 1]), np.interp(along, d, r[:, 0])]),
            np.column_stack([np.full(2, x), flat[np.argsort(flat[:, 1])][:, ::-1]]))


# The door mirror, a loose part, painted as on the car this one is modelled on (the user's photos). The source has
# one on the car's left only, and so has that car: there is no right one. It is a skin over sections of the source
# from the door outwards to its tip, every one a loop of its own in an upright cut along the car (loops()): the
# source's mirror is such a loop from x = 0.83 (nearer the door it runs into its foot) to 0.99. Its rear face is a
# dish on the source: the sections are the loops' convex outlines, which close the dish with a flat face, and the
# glass is a strip of its own 1 mm behind that face, inside a frame 12 mm wide. What the source has not got is kept
# out of what the check holds to it: the flat face over the dish and its brink, the glass, and the root, the
# section at 0.84 once more at 0.775, inside the door.
STATIONS, FRAME = (0.84, 0.85, 0.86, 0.87, 0.88, 0.89, 0.90, 0.91, 0.92, 0.93, 0.94, 0.95, 0.96, 0.97, 0.978, 0.985), 0.012
cuts = [shell(x, 32) for x in STATIONS]
housing = np.array([c[0] for c in cuts])
glazing = []  # per section inside the frame: the glass's lower and upper corner
for _, (low, high) in cuts:
    if STATIONS[0] + FRAME <= low[0] <= STATIONS[-1] - FRAME and np.linalg.norm(high - low) > 4 * FRAME:
        inset = FRAME * (high - low) / np.linalg.norm(high - low)
        glazing.append([low + inset - (0, 0, 0.001), high - inset - (0, 0, 0.001)])
glazing = np.array(glazing)
assert len(glazing) > 3, 'the mirror has no flat rear face to put a glass on'


def rear_face(section):
    """The places in a mirror's section (x, y, z) whose edge to the next lies in its flat rear face."""
    edge = np.roll(section, -1, axis=0) - section
    return [j for j in range(len(section)) if abs(edge[j, 2]) < 0.5 * np.linalg.norm(edge[j])
            and max(section[j, 2], section[(j + 1) % len(section), 2]) < section[:, 2].mean()]


REAR = sorted({k % 32 for j in rear_face(housing[STATIONS.index(0.92)]) for k in (j - 1, j, j + 1)})
points, bands, ends = skinned(blender(housing.reshape(-1, 3)).reshape(len(housing), -1, 3))
# The tip's end face as a fan from the place that leaves no triangle without area.
last = min(ends[30])
fans = [[tuple(last + (a + j) % 32 for j in ((0, i, i + 1) if ends[30][0] == last else (i + 1, i, 0))) for i in range(1, 31)]
        for a in range(32)]
tip = max(fans, key=lambda fan: min(np.linalg.norm(np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]])) for f in fan))
put('mirror_L', None, points, {'paint': [f for j, band in enumerate(bands) for f in band if j not in REAR] + tip,
                               ('paint', False): [f for j in REAR for f in bands[j]] + ends[:30]}, measured=True)
pane = blender(glazing.reshape(-1, 3))
put('mirror_L', 'glass', pane, [f for k in range(len(glazing) - 1) for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))])
root = np.array([housing[0] - [0.065, 0, 0], housing[0]])
points, bands, _ = skinned(blender(root.reshape(-1, 3)).reshape(2, -1, 3))
put('mirror_L', 'paint', points, [f for band in bands for f in band])


# The scoop on the roof's front edge, in the roof's part (the roof is cast without it, see WITHOUT): a skin over
# rings read off the source from above, the mean of its two sides. Each ring is a rounded rectangle about the scoop:
# the first round its foot (and once more 12 mm under it), the next 2 cm in, on the brink of its wall, and three
# more over its crown. Its foot was read off the source from above: the scoop is 4 cm high, from z = 0.265, 4 cm out
# over the windscreen, back to -0.235, and steps down to the roof between x = 0.15 and 0.17. Its mouth, the front
# wall between the straight part of its foot and its lip, is black.
def rounded(half, front, rear, radius, count):
    """A rounded rectangle seen from above, as `count` points (x, z) evenly along it from the middle of its front
    edge round by the car's left."""
    turn = np.linspace(0, np.pi / 2, 9)
    corners = [((half - radius, front - radius), 0), ((half - radius, rear + radius), 1),
               ((-half + radius, rear + radius), 2), ((-half + radius, front - radius), 3)]
    line = [(0.0, front)] + [(x + radius * np.sin(a + q * np.pi / 2), z + radius * np.cos(a + q * np.pi / 2))
                             for (x, z), q in corners for a in turn] + [(0.0, front)]
    line = np.array(line)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    return np.column_stack([np.interp(np.linspace(0, d[-1], count, endpoint=False), d, line[:, i]) for i in (0, 1)])


SCOOP, AROUND = (0.168, 0.265, -0.235, 0.05), 40  # half its width, its front and rear, its corners' radius; points a ring
rings = []
for k, inset in enumerate((0.0, 0.0, 0.02, 0.04, 0.08, 0.12)):
    uv = rounded(SCOOP[0] - inset, SCOOP[1] - inset, SCOOP[2] + inset, max(SCOOP[3] - inset, 0.015), AROUND)
    rings.append(frame('top')[0](uv, EVEN.mean_height('top', uv) - (0.012 if k == 0 else 0)))
points, bands, ends = skinned(np.array(rings))
foot = rounded(*SCOOP, AROUND)
MOUTH = [j for j in range(AROUND) if all(abs(foot[i % AROUND, 0]) < SCOOP[0] - SCOOP[3] and foot[i % AROUND, 1] > SCOOP[1] - 1e-6
                                         for i in (j, j + 1))]
mouth = [f for j in MOUTH for f in bands[j][2:4]]
put('body_roof', None, points, {'paint': [f for j, band in enumerate(bands) for i, f in enumerate(band)
                                          if j not in MOUTH or not 2 <= i < 4] + ends, 'black': mouth})

# The roof spoiler's underside, which the source has rising from the rear window's upper edge to the trailing edge:
# straight from 12 mm under the trailing edge, where the top's edge ends, to the line along the top of the glass,
# the band beside it and the tail lamp.
_edge = seams['spoiler_edge'][seams['spoiler_edge'][:, 1] > 1.6]  # the trailing edge alone, without the spoiler's end
trail = _edge[np.argsort(_edge[:, 0])]
root = np.vstack([seams[n] for n in ('rglass_top', 'band_top', 'lamp_top')])
root = root[np.argsort(root[:, 0])]
across = np.linspace(-0.575, 0.575, 25)
QUADS = [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(len(across) - 1)]
below = np.array([[x, np.interp(abs(x), line[:, 0], line[:, 1]), np.interp(abs(x), line[:, 0], line[:, 2]) - low]
                  for x in across for line, low in ((trail, 0.012), (root, 0.0))])
put('wing', 'paint', below, solid(below, QUADS, below.mean(axis=0) + (0, 0, 1)))


def prism(name, colour, face, shift, quads=((0, 1, 2, 3),)):
    """A slab: the car points round one of its faces, the way to its other face, and the first face as quads."""
    face = np.asarray(face, float)
    n = len(face)
    points = blender(np.vstack([face, face + shift]))
    faces = list(quads) + [tuple(i + n for i in q) for q in quads] + [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
    put(name, colour, points, solid(points, faces, points.mean(axis=0)))


# The mud flaps, loose parts, black: plain slabs where the source's hang. PLACED after the source seen from the side
# and the user's photos: a front one behind the wheel, against the sill's front end, from the wing's lower edge down
# to 4 cm over the ground, leaning back; a rear one behind the wheel, under the bumper's corner. (The source has a
# slab ahead of the rear wheel too, at the sill's end: the car has none there, the user, 2026-12-21.)
for side, tag in ((1, '_L'), (-1, '_R')):
    prism('flap_front' + tag, 'black', [(side * 0.64, y, z) for z, y in ((0.845, -0.07), (0.875, -0.07), (0.835, -0.42), (0.805, -0.42))],
          (side * 0.226, 0, 0))
    prism('flap_rear' + tag, 'black', [(side * 0.62, y, z) for z, y in ((-1.745, -0.17), (-1.715, -0.17), (-1.76, -0.42), (-1.79, -0.42))],
          (side * 0.23, 0, 0))

# The wheel: the left front one, as the game takes it. AXLE and REAR_AXLE are the middles of the source's wheels
# (blender/cast_wheel.py), which has the tyres 0.71 and 0.69 m across and 0.20 and 0.22 wide: 8 % larger than the
# wheels of the car this one is modelled on, whose length and wheelbase the source has right. The wheel is that
# car's (the user's photo of the wheel): a 15-inch gravel rim, white, with 24 slots round its edge and four nuts, in
# a 650 mm tyre, as a section (radius, x) turned round the axle from bead to bead, as wide as the source's front
# one (0.20 m). Its outer bead lies behind the rim's lip and its sidewall starts at the flange's top, so that the lip shows.
# FRONT and BACK are where the wheels stand with that tyre on the ground the source stands on (y = -0.46).
AXLE, REAR_AXLE = (0.8005, -0.108, 1.257), (0.814, -0.116, -1.359)
BEAD, FLANGE, LIP, TREAD = 0.1905, 0.0175, 0.085, 0.325
FRONT, BACK = (AXLE[0], -0.46 + TREAD, AXLE[2]), (REAR_AXLE[0], -0.46 + TREAD, REAR_AXLE[2])
# The tyre's section from the sidewall's widest place to the tread's edge (radius, x from the wheel's middle): a
# shoulder rounded over 4 cm.
SHOULDER = [(0.288, 0.1005), (0.303, 0.0985), (0.315, 0.092), (0.3225, 0.0825), (TREAD, 0.0735)]
HALF = [(BEAD + FLANGE, LIP), (0.262, 0.095), *SHOULDER]
TYRE = HALF + [(r, -x) for r, x in HALF[::-1]]  # from the outer bead to the inner
TYRE = [(BEAD, -LIP)] + TYRE[::-1] + [(BEAD, LIP), (BEAD - 0.004, LIP)]
TYRE = [(r, AXLE[0] + x, 'white' if i == len(TYRE) - 2 else None if i == len(TYRE) - 1 else 'rubber')
        for i, (r, x) in enumerate(TYRE)]  # the last band only gives the wheel the rim's colour
put('wheel', None, *turned(TYRE, blender(AXLE)[0], 48))


def round_axle(r, turn, x):
    """A point of the left front wheel (car): `r` from the axle, `turn` round it from straight ahead upwards, `x`
    out from the wheel's middle."""
    return (AXLE[0] + x, AXLE[1] + r * np.sin(turn), AXLE[2] + r * np.cos(turn))


# The cuts across the outer shoulder, 48 round, as on the Sora II (blender/soraRally/cast_body.py): each a black
# strip 5 mm wide lying half a millimetre out of the rubber, from the tread round the shoulder to the sidewall,
# leaning back as it goes.
# shortcut: the outer shoulder only, as the inner one is never seen; the tread is smooth.
SIPE = [(TREAD, 0.055), *SHOULDER[::-1][:-1]]
for cut in range(48):
    points = blender([round_axle(r + 0.0005, np.radians(7.5 * cut) + 0.016 * k + across / r, x + 0.0004 * k / 2)
                      for k, (r, x) in enumerate(SIPE) for across in (-0.0025, 0.0025)])
    faces = [f for k in range(len(SIPE) - 1) for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))]
    put('wheel', 'black', points, solid(points, faces, blender(round_axle(0.25, np.radians(7.5 * cut), 0.05))[0]))
# Four wheel nuts on the hub, as in the user's photo of the wheel: 50 mm from the axle, standing 18 mm out of the
# rim's face (FACE, below), and in the middle the hub's end, which is gold on the photo.
for turn in np.radians(45 + 90 * np.arange(4)):
    nut = [(AXLE[0] + x, AXLE[1] + 0.05 * np.sin(turn), AXLE[2] + 0.05 * np.cos(turn)) for x in (0.07, 0.098)]
    put('wheel', 'dark', *rod(blender(nut[0])[0], blender(nut[1])[0], 0.009, 6))
put('wheel', 'gold', *rod(blender((AXLE[0] + 0.07, *AXLE[1:]))[0], blender((AXLE[0] + 0.084, *AXLE[1:]))[0], 0.028, 12))

# The car's underside, laid out for four-wheel drive with the engine across the car between the front wheels: a
# flat black floor 4 cm above the sills' lower edge; over each wheel half a barrel 6 cm clear of the tyre, from a
# wall at |x| = 0.45 out to 2 cm inside the arch's lip, which it follows round the wheel; under the floor the engine
# and gearbox, a cross member, a propeller shaft down the middle to the rear differential, drive shafts to all four
# hubs, lower arms, a fuel tank ahead of the rear axle and the exhaust down the right side to a silencer behind the
# right rear wheel. Nothing hangs lower than LOWEST, just above the sills' lower edge, so none of it shows under the
# car from the side.
# It is closed all round, so that nobody sees in under the car or through it: the floor's sides reach down to the
# sills' lower edges, the sills' ends are walled off towards the wheels, a wall stands inside each sill behind the
# gap under the doors, and the floor's ends reach out to the bumpers' lower edges (apron()).
# ARCH_FRONT and ARCH_REAR are how far out each arch's lip is, every 8 degrees round the wheel from 8 degrees under
# level ahead of it, over it, to 8 degrees under level behind it (blender/cast_wheel.py's arch openings).
FLOOR, LOWEST, HOUSE, WALL, EDGE = -0.19, -0.232, 0.41, 0.45, 0.74
ARCH_FRONT = [0.846, 0.852, 0.861, 0.869, 0.875, 0.882, 0.876, 0.882, 0.886, 0.890, 0.893, 0.893, 0.893, 0.893, 0.892,
              0.892, 0.892, 0.891, 0.889, 0.885, 0.880, 0.871, 0.859, 0.862, 0.847]
ARCH_REAR = [0.876, 0.871, 0.868, 0.885, 0.898, 0.907, 0.912, 0.912, 0.915, 0.915, 0.913, 0.913, 0.911, 0.909, 0.906,
             0.901, 0.897, 0.891, 0.906, 0.908, 0.901, 0.891, 0.876, 0.858, 0.832]


def reach(axle):
    """From an axle to where its barrel ends, level with the floor, and the angle under the axle's level there."""
    dip = np.arcsin((FLOOR - axle[1]) / HOUSE)
    return HOUSE * np.cos(dip), dip


AHEAD, BEHIND = AXLE[2] + reach(AXLE)[0], REAR_AXLE[2] - reach(REAR_AXLE)[0]
BETWEEN = (AXLE[2] - reach(AXLE)[0], REAR_AXLE[2] + reach(REAR_AXLE)[0])


def plate(corners, inside=(0, 1, 0)):
    """A flat black face of the underside through car points, turned away from what lies `inside` of it (a car
    vector from its middle: up, for a face seen from below)."""
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + blender(inside)[0]))


def apron(name, view, z, side, up):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out to the bumper's face
    `up` above its lower seam as it is written in MEASURED (on the seam itself the source has nothing under the
    points and they land inside the car), and back along the end of the wheel house."""
    line = np.array([q for q in MEASURED[name][1] if q[0] > 0]) + [0, up]
    edge = frame(view, 1)[0](line, EVEN.mean_height(view, line))
    edge = edge[(-edge[:, 1] - z) * np.sign(z) > 0]  # no further round the corner than the floor's own end
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) * [side, 1, 1]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    put('body_floor', 'black', points, solid(points, fan, points.mean(axis=0) + (0, 0, 5)))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
SILL = (0.843, -1.010)  # the sill's ends
_low = np.array(MEASURED['sill_low'][1])
for side in (1, -1):
    apron('bumper_low', FRONT_VIEW, AHEAD, side, 0.006)
    apron('rbumper_low', REAR_VIEW, BEHIND, side, 0.002)  # on the right as well: it is the floor of the tail pipe's arch
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * EDGE, FLOOR, BETWEEN[0]), (side * EDGE, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the sill's lower edge, 6 mm up and 4 mm in from its seam, with a wall across each of the sill's ends,
    # facing the wheel, from the floor's edge up to the sill's upper edge.
    zs = np.linspace(*SILL, 7)
    ys = np.interp(zs, _low[:, 0], _low[:, 1]) + 0.006
    xs = EVEN.mean_height('side', np.column_stack([zs, ys])) - 0.004
    for k in range(6):
        plate([(side * EDGE, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k + 1], ys[k + 1], zs[k + 1]),
               (side * EDGE, FLOOR, zs[k + 1])])
    for k, way in ((0, 1), (6, -1)):
        plate([(side * EDGE, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k], -0.12, zs[k]),
               (side * EDGE, -0.12, zs[k])], (0, 0, -way))
    # Where a sill runs on past its barrel's end, the floor runs out under it.
    for end, k in ((BETWEEN[0], 0), (BETWEEN[1], 6)):
        plate([(side * EDGE, FLOOR, zs[k]), (side * 0.83, FLOOR, zs[k]), (side * 0.83, FLOOR, end), (side * EDGE, FLOOR, end)])
    # The wall inside the sill, from the floor's edge up behind the doors' lower edge: through the gap between a
    # door and the sill's upper face one saw into the car.
    plate([(side * EDGE, FLOOR, BETWEEN[0]), (side * EDGE, -0.10, BETWEEN[0]), (side * EDGE, -0.10, BETWEEN[1]),
           (side * EDGE, FLOOR, BETWEEN[1])], (-side, 0, 0))
    for axle, lip in ((AXLE, ARCH_FRONT), (REAR_AXLE, ARCH_REAR)):
        _, y, z = axle
        turn = np.linspace(reach(axle)[1], np.pi - reach(axle)[1], 17)
        out = np.interp(np.degrees(turn), -8 + 8 * np.arange(25), lip) - 0.02
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a, x in zip(turn, across)]
               for across in (np.full(17, WALL), out)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 18 + k, 17 + k) for k in range(16)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(17))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.33, 0.33), (LOWEST, FLOOR), (1.15, 1.55)),  # engine and gearbox
                           ('dark', (-0.50, 0.50), (-0.225, FLOOR), (0.95, 1.01)),  # front cross member
                           ('dark', (-0.11, 0.11), (LOWEST, FLOOR), (-1.46, -1.26)),  # rear differential
                           ('dark', (-0.20, 0.38), (-0.225, FLOOR), (-1.10, -0.72)),  # fuel tank
                           ('dark', (-0.42, -0.24), (LOWEST, FLOOR), (-0.55, 0.05))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.205
RODS = [('dark', 0.028, 6, (0.0, -0.2, 1.15), (0.0, -0.2, -1.26)),  # propeller shaft
        ('chrome', 0.025, 6, (-0.33, PIPE, 1.15), (-0.33, PIPE, 0.05)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.025, 6, (-0.33, PIPE, -0.55), (-0.33, PIPE, -1.15)),  # past the tank
        ('chrome', 0.025, 6, (-0.33, PIPE, -1.15), (-0.45, PIPE, -1.80))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.12, -0.2, AXLE[2]), (side * 0.60, FRONT[1], AXLE[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.21, 1.0), (side * 0.62, -0.2, 1.2)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.2, REAR_AXLE[2]), (side * 0.60, BACK[1], REAR_AXLE[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.21, -1.10), (side * 0.62, -0.2, -1.34))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose rearmost point the game takes as the outlet: the rear silencer, across the car
# behind the right rear wheel, an elbow from it and the tail pipe, which the source has 7 cm across with its end at
# (-0.548, -0.125, -1.975), on the car's right only, in the arch in the rear bumper's lower edge, with a black bore.
# There it is grown into the arch. On the photograph from behind it hangs in the middle of the arch with its middle
# 2 cm above the bumper's lower edge and room round it, and so it does here in the arch as it is widened
# ('rbumper_low_cut'; the user, 2026-12-21). It ends 4 cm further in than on the source, at the bumper's lower edge
# as on the photographs: at the source's length it stood 6 cm out under the bumper and hid the arch.
EXHAUST = (-0.541, -0.145)
put('exhaust', 'dark', *box((-0.60, -0.32), (1.79, 1.9), (-0.21, -0.1), top=True))
# A black wall behind the arch in the bumper's lower edge, 4 cm in, so that nobody sees in over the pipe.
put('body_bumper_rear', 'black', *box((-0.645, -0.44), (1.88, 1.895), (-0.175, -0.05), top=True))
for colour, radius, sides, start, end in (('chrome', 0.03, 8, (-0.47, -0.155, -1.84), (*EXHAUST, -1.9)),
                                          ('chrome', 0.035, 16, (*EXHAUST, -1.88), (*EXHAUST, -1.935)),
                                          ('black', 0.028, 16, (*EXHAUST, -1.91), (*EXHAUST, -1.937))):
    put('exhaust', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))

# A sill's rear end, which faces the rear wheel with no flap before it: closed with a painted cap, from the sill's
# own end edge in to the wall inside it.
for side, tag in ((1, '_L'), (-1, '_R')):
    end = np.array([v.co for v in bpy.data.objects['body_sill' + tag].data.vertices])
    end = end[np.abs(end[:, 1] + SILL[1]) < 0.002]
    end = end[np.argsort(end[:, 2])]
    assert len(end) > 3, 'the sill has no end edge at SILL[1]'
    cap = np.vstack([end[:1] * [0, 1, 1] + [side * 0.76, 0, 0], end, end[-1:] * [0, 1, 1] + [side * 0.76, 0, 0]])
    put('body_sill' + tag, 'paint', cap, solid(cap, [tuple(range(len(cap)))], cap.mean(axis=0) - (0, 1, 0)))

# The front end: plain shapes laid on its panels or stood in their openings.
tree = rested(dict.fromkeys(o for o in made if o.name.startswith('body')))
front_lift, front_flat = frame(FRONT_VIEW, 1)[:2]


def well(part, line, deep, under=0.01, back=True, colour='black'):
    """Walls into an opening of the front end, on both sides of the car: from `under` behind its rim (the source's
    height at each of `line`'s points, which are the bumper's view's and on the car's left) straight in to `deep`
    under the rim's lowest point, and with `back` a flat floor there. A line that is not closed is an opening
    across the car's middle, from the middle and back to it."""
    line = np.array(line, float)
    n, rim = len(line), EVEN.mean_height(FRONT_VIEW, line)
    points = np.vstack([front_lift(line, rim - under), front_lift(line, np.full(n, rim.min() - deep))])
    closed = np.allclose(line[0], line[-1])
    inside = points.mean(axis=0) * [1 if closed else 0, 1, 1]
    faces = [f[::-1] for f in solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], inside)]
    if back:  # it faces out of the opening
        faces += [f[::-1] for f in solid(points, [tuple(range(n, 2 * n - 1))], points[:n].mean(axis=0))]
    both(part, colour, points, faces)


def typed(name, first=0.0):
    """A seam's points as they are written in MEASURED, from the car's middle outwards."""
    return [q for q in MEASURED[name][1] if q[0] >= first]


# The openings in the front bumper. The air intake's walls run from where the bumper's painted edge ends to behind
# its floor; the brake duct gets a flat back.
well('body_intake', typed('intake_edge'), 0.12, 0.045, back=False)
well('body_bumper_front', MEASURED['duct'][1], 0.05)
# The fins of what stands in the air intake (six) and the bars of the grille (two), laid on their floors from the
# car's middle outwards and mirrored. Each ends 4 mm short of its opening's wall.
wall = np.array([q for q in typed('intake_edge') if q[0] > 0.33 and -0.13 < q[1] < 0.06])
wall = wall[np.argsort(wall[:, 1])]
for y in np.linspace(-0.105, 0.04, 6):
    end = np.interp([y - 0.004, y, y + 0.004], wall[:, 1], wall[:, 0]).min() - 0.004
    both('body_intake', 'dark', *laid(tree, FRONT_VIEW, [(0.0, y), (end, y)], (-0.004, 0.004), 0.01))
for y in (0.188, 0.206):
    both('body_grille', 'dark', *laid(tree, FRONT_VIEW, [(0.0, y), (0.32, y)], (-0.003, 0.003), 0.008))
# The upper diamond mesh sits at the mouth, just behind the bonnet lip.
# The deep cast recess alone exposes the engine bay when viewed from above.
# Extend the mesh under both returns and close its ends behind the headlamps.
def grille_screen():
    xs = np.linspace(-0.41, 0.41, 23)
    profile = np.array(MEASURED['bonnet_front'][1])
    top = np.interp(abs(xs), *profile.T) - 0.012
    lower = 2.003 - 0.155 * xs**2
    rings = [[(x, -z, y) for z, y in ((back, 0.265), (front, 0.157),
                                      (front - 0.012, 0.157), (back - 0.012, 0.265))]
             for x, back, front in zip(xs, top, lower)]
    points, bands, ends = skinned(rings)
    edges = [(i, i + 4) for i in range(len(points) - 4)]
    put('body_grille', None, points, {'intercooler': bands[0], 'black': sum(bands[1:], ends)}, edges)


grille_screen()
# The number plates, loose parts: blank plates (no text: the car is fictional) where the source has them, under the
# air intake and on the tailgate under its ledge.
for name, view, at, end in (('plate_rear', 'rear', (0.0, 0.415), -1), ('plate_front', 'front', (0.0, -0.1745), 1)):
    if end > 0:  # on the source's own
        depth = float(np.nanmax(source.height(view, np.array([(x, at[1]) for x in (-0.12, 0.0, 0.12)]))))
    else:  # on the tailgate as cast
        depth = max(-end * tree.ray_cast(Vector((x, end * -3, at[1])), Vector((0, end, 0)))[0].y for x in (-0.12, 0.0, 0.12))
    corners = blender([(x, y, end * (depth + out)) for out in (-0.02, 0.006) for x in (-0.17, 0.17) for y in (at[1] - 0.04, at[1] + 0.04)])
    faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
    put(name, 'plate', corners, solid(corners, faces, corners.mean(axis=0)))


# What is inside a headlamp has a model of its own, <source>-headlamp.blend beside the source, as it came (the user,
# 2026-12-21): the left unit's housing, facing forwards, with a large bowl at its outer end, a smaller one beside it,
# the dome of the indicator's bulb at its inner end and a shelf under them, 2,000 triangles with neither colours nor a
# texture, and brackets round it as loose pieces, which are left out. It keeps its own triangles, fitted in the opening
# the cast lens leaves (blender/cast_part.py): scaled the same every way to the opening's area, moved to its middle,
# and its edge drawn out to the lens's. The model's face is flat and the car's lens sweeps back round the corner,
# 32 degrees out on the whole: the unit is turned to face the way the opening does, bowls and all. (Laid facing
# straight ahead, as the Sora II's is, its edge would be drawn 20 cm back at the outer end, and a bowl, which moves
# as one piece, would stand 6 cm out of the housing round it: tried, and the housing hid the bowl.) Each bowl and
# the dome moves as one piece, by what its middle moves, so it stays round. The unit's own edge is the frame under
# the real lamp's domed lens, and what stands in front of it would come through the car's: the whole unit is set
# back in one piece until nothing is nearer the lens than CLEAR (point by point, as first tried, the housing came
# out lumpy), inside a black frame from the opening's edge back.
# After the user's photos and a picture of the unit the housing is chrome, the two bowls are what lights with the
# headlamps ('lamp'), each with a shield on its bulb and a chrome ring round its mouth, which the model has not
# got, and the dome is amber. The housing came out in grey blotches over the bowls (the user, 2026-12-21): it is
# lumpy on the model, so its points between the bowls are evened out, and it stands deep in its frame, where the
# game's baked shading darkened it unevenly, so the part asks for none ('occlusion_floor', blender/export.py; as
# the chrome of a reflector's plate, 'diffuser', the whole housing glowed with the lamps: tried). LAMP_PARTS says where they are on the model, in its own frame,
# seen from the front: (x, z, radius, colour), read off a picture of its depth. The right lamp is the left's mirror
# image.
LAMP_PARTS = ((0.175, 0.008, 0.15, 'lamp'), (-0.108, -0.035, 0.08, 'lamp'), (-0.272, -0.11, 0.065, 'amber'))
CLEAR = 0.01


def outer_line(points, faces):
    """The closed line round faces that lie in two pieces meeting bare along a line (the lens's): each piece's own
    edge without the stretch that runs along the other's, one after the other."""
    group = {}

    def top(i):
        while group.setdefault(i, i) != i:
            i = group[i]
        return i

    for f in faces:
        for v in f[1:]:
            group[top(v)] = top(f[0])
    pieces = {}
    for f in faces:
        pieces.setdefault(top(f[0]), []).append(f)
    assert len(pieces) == 2, f'the lens is in {len(pieces)} pieces, not two'
    one, other = (points[cast_lamp.edge(piece)] for piece in pieces.values())

    def alone(line, beside):
        """The stretch of the closed `line` that does not run within 5 mm of the closed line `beside`."""
        a, b = beside, np.roll(beside, -1, axis=0)
        along = np.clip(np.einsum('pnk,nk->pn', line[:, None] - a[None], b - a) / np.maximum(((b - a) ** 2).sum(axis=1), 1e-12), 0, 1)
        far = np.linalg.norm(line[:, None] - (a[None] + along[..., None] * (b - a)[None]), axis=2).min(axis=1) > 0.005
        first = next(i for i in range(len(line)) if far[i] and not far[i - 1])
        run = np.roll(line, -first, axis=0)[:np.roll(far, -first).tolist().index(False)]
        return run

    one, other = alone(one, other), alone(other, one)
    if np.linalg.norm(one[-1] - other[0]) > np.linalg.norm(one[-1] - other[-1]):
        other = other[::-1]
    return np.vstack([one, other])


def headlamp(path, name):
    lens = bpy.data.objects[name]
    glass = [tuple(p.vertices) for p in lens.data.polygons]
    lens_points = np.array([lens.matrix_world @ v.co for v in lens.data.vertices])
    # Turned about the upright so that the opening faces straight ahead, for the fitting; turned back at the end.
    line = outer_line(lens_points, glass)
    out = cast_part.facing(line)
    yaw = np.arctan2(out[0], -out[1])
    turn = np.array([[np.cos(yaw), np.sin(yaw), 0], [-np.sin(yaw), np.cos(yaw), 0], [0, 0, 1]])
    lens_points, line = lens_points @ turn.T, line @ turn.T
    print(f'headlamp: the opening faces {np.degrees(yaw):.0f} degrees out, and the unit is turned with it')
    before = {kind: set(getattr(bpy.data, kind)) for kind in ('objects', 'meshes', 'materials', 'images')}
    with bpy.data.libraries.load(path) as (found, taken):
        taken.objects = found.objects
    model = max((o for o in taken.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
    co = np.array([model.matrix_basis @ v.co for v in model.data.vertices])
    tris = np.array([(q.vertices[0], q.vertices[k], q.vertices[k + 1]) for q in model.data.polygons for k in range(1, len(q.vertices) - 1)])
    for kind, had in before.items():  # nothing of the file stays behind in the car's
        bpy.data.batch_remove([block for block in getattr(bpy.data, kind) if block not in had])
    bpy.data.orphans_purge(do_recursive=True)
    # The housing is the largest connected piece.
    group = np.arange(len(co))

    def top(i):
        while group[i] != i:
            group[i] = group[group[i]]
            i = group[i]
        return i

    for tri in tris:
        for v in tri[1:]:
            group[top(v)] = top(tri[0])
    tops = np.array([top(i) for i in range(len(co))])
    tris = tris[tops[tris[:, 0]] == np.bincount(tops[tris[:, 0]]).argmax()]
    used, tris = np.unique(tris, return_inverse=True)
    co, tris = co[used], tris.reshape(-1, 3)
    # A bowl's or the dome's triangles: from the one that faces forwards nearest its middle, on over every edge the
    # surface turns less than 32 degrees at, to those no further out than 1.15 radii that lean towards the middle (a
    # bowl's) or away from it (the dome's), and then every triangle between three of its points.
    normal = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]
    mid = co[tris].mean(axis=1)
    beside = {}
    for i, tri in enumerate(tris):
        for edge in zip(tri, np.roll(tri, -1)):
            beside.setdefault(tuple(sorted(edge)), []).append(i)
    pieces, own = [], []
    for x, z, r, shade in LAMP_PARTS:
        out = np.linalg.norm(mid[:, [0, 2]] - (x, z), axis=1)
        lean = (normal[:, [0, 2]] * (mid[:, [0, 2]] - (x, z))).sum(axis=1) / np.maximum(out, 1e-9) * (-1 if shade == 'lamp' else 1)
        fits = ((lean > 0.1) | (out < 0.3 * r)) & (out < 1.15 * r) & (normal[:, 1] < 0.2)
        first = int(np.argmin(np.where((normal[:, 1] < -0.3) & (mid[:, 1] < co[:, 1].max() - 0.02), out, np.inf)))
        piece, todo = {first}, [first]
        while todo:
            i = todo.pop()
            for edge in zip(tris[i], np.roll(tris[i], -1)):
                for j in beside[tuple(sorted(edge))]:
                    if j not in piece and fits[j] and normal[i] @ normal[j] > 0.85:
                        piece.add(j)
                        todo.append(j)
        own.append(np.isin(np.arange(len(co)), tris[list(piece)]))
        pieces.append(own[-1][tris].all(axis=1))
        print(f'headlamp: the {shade} piece is {pieces[-1].sum()} triangles, out to {out[pieces[-1]].max() / r:.2f} radii')
    # The housing between and above them, evened out: each point half-way to the mean of its neighbours, six times.
    # The bowls', the dome's and the unit's own edge stay, and so does the shelf under the two bowls, which has a step.
    still = np.any(own, axis=0) | ((co[:, 2] < -0.13) & (co[:, 0] > -0.19))
    still[np.unique([edge for edge, at in beside.items() if len(at) == 1])] = True
    pairs = np.array(list(beside))
    pairs = np.vstack([pairs, pairs[:, ::-1]])
    for _ in range(6):
        total = np.zeros_like(co)
        np.add.at(total, pairs[:, 0], co[pairs[:, 1]])
        mean = total / np.bincount(pairs[:, 0], minlength=len(co))[:, None]
        co[~still] += 0.5 * (mean - co)[~still]
    co, drawn, rim, scale = cast_part.fitted(co, line, GAP / 2)
    move = drawn(co)
    middles = [(co[inside].min(axis=0) + co[inside].max(axis=0)) / 2 for inside in own]
    for inside, at in zip(own, middles):
        move[inside] = drawn(at[None])
    co = co + move
    keep = cast_part.shown(co, tris, rim)  # judged with the unit's edge on the opening's, before it is set back
    seen = np.unique(tris[keep])
    # Set back behind the lens in one piece, so that it keeps its shape: by a plane over (x, z), the one that sets it
    # back least on the whole and leaves every point CLEAR behind the lens.
    cover = BVHTree.FromPolygons([Vector(q) for q in lens_points], glass)
    hits = [cover.ray_cast(Vector((q[0], -5, q[2])), Vector((0, 1, 0)))[0] for q in co[seen]]
    need = np.array([max(0.0, hit.y + CLEAR - q[1]) if hit is not None else 0.0 for hit, q in zip(hits, co[seen])])
    flat = co[seen][:, [0, 2]] - rim[:, [0, 2]].mean(axis=0)
    _, level, lean = min(((need - flat @ lean).max() + (flat @ lean).mean(), (need - flat @ lean).max(), lean)
                         for lean in ((b, c) for b in np.linspace(-0.6, 0.6, 25) for c in np.linspace(-0.6, 0.6, 25)))

    def back(points):
        return np.maximum(level + (points[:, [0, 2]] - rim[:, [0, 2]].mean(axis=0)) @ lean, 0)

    co[:, 1] += back(co)
    print(f'headlamp: set {back(co[seen]).min() * 1000:.0f} to {back(co[seen]).max() * 1000:.0f} mm back behind the lens')
    colour = np.full(len(tris), 'chrome', dtype=object)
    for piece, (*_, shade) in zip(pieces, LAMP_PARTS):
        colour[piece] = shade
    new = np.full(len(co), -1)
    new[seen] = np.arange(len(seen))
    units = [(co[seen], {shade: [tuple(new[tri]) for tri in tris[keep & (colour == shade)]] for shade in set(colour[keep])})]
    # The black frame the unit sits in: from the opening's edge straight back to 3 cm behind the unit's own.
    wall = np.vstack([rim, rim + np.column_stack([np.zeros(len(rim)), back(rim) + 0.03, np.zeros(len(rim))])])
    count = len(rim)
    faces = [f for i in range(count) for f in ((i, (i + 1) % count, count + (i + 1) % count), (i, count + (i + 1) % count, count + i))]
    units.append((wall, {'black': [f if np.cross(wall[f[1]] - wall[f[0]], wall[f[2]] - wall[f[0]]) @ (wall.mean(axis=0) - wall[list(f)].mean(axis=0)) > 0
                                   else f[::-1] for f in faces]}))
    for piece, inside, at, (_, _, r, shade) in zip(pieces, own, middles, LAMP_PARTS):
        if shade == 'lamp':
            # The shield on its bulb, 12 mm proud of the bowl's floor at its middle.
            floor = co[inside][np.argmin(np.linalg.norm(co[inside][:, [0, 2]] - at[[0, 2]] - move[inside][0][[0, 2]], axis=1))]
            units.append(cast_lamp.unit(floor, (0, -1, 0), (0, 0, 1), (0.2 * r * scale,) * 2,
                                        [(1.0, 0.006, 'chrome'), (0.7, 0.012, 'chrome'), (0.0, 0.012, 'chrome')], sides=12))
            # The chrome ring round its mouth, after the reference: on the plane through the points the bowl shares
            # with the housing, 5 mm proud of it.
            mouth = co[np.intersect1d(np.unique(tris[piece]), np.unique(tris[~piece]))]
            aim = np.linalg.svd(mouth - mouth.mean(axis=0), full_matrices=False)[2][2]
            aim = aim if aim[1] < 0 else -aim
            radius = np.linalg.norm(np.cross(mouth - mouth.mean(axis=0), aim), axis=1).mean()
            print(f'headlamp: a ring of {2000 * radius:.0f} mm; the bowl\'s mouth lies {((mouth - mouth.mean(axis=0)) @ aim).min() * 1000:.0f} to '
                  f'{((mouth - mouth.mean(axis=0)) @ aim).max() * 1000:.0f} mm off its plane')
            units.append(cast_lamp.unit(mouth.mean(axis=0), aim, (0, 0, 1), (radius, radius),
                                        [(1.16, -0.008, 'chrome'), (1.12, 0.005, 'chrome'), (0.99, 0.005, 'chrome'), (0.96, -0.008, 'chrome')], sides=32))
    print(f'headlamp: {keep.sum()} of the housing\'s {len(tris)} triangles kept')
    made = cast_lamp.together(*units)
    made = (made[0] @ turn, made[1])
    put(name, None, *made)
    put(name[:-1] + 'R', None, made[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in made[1].items()})


headlamp(os.path.splitext(args[0])[0] + '-headlamp.blend', 'headlight_L')

# The paired bonnet catches and washer jets in the front detail photo. Use
# the cast skin for both height and slope so the bases sit flush on the crown.
def bonnet_hardware(x, z, jet=False):
    at, normal, _, _ = tree.ray_cast(Vector((x, -z, 2)), Vector((0, 0, -1)))
    axis = np.array(normal)
    along = np.cross(axis, [1, 0, 0])
    along /= np.linalg.norm(along)
    across = np.cross(along, axis)

    def pin(start, end, radius, colour, sides=8):
        both('body_bonnet', colour, *rod(np.asarray(at) + start, np.asarray(at) + end, radius, sides))

    if jet:
        pin(-0.003 * axis, 0.008 * axis, 0.009, 'black')
        return
    pin(-0.004 * axis, 0.003 * axis, 0.024, 'black', 12)
    pin(0.002 * axis, 0.006 * axis, 0.019, 'chrome', 12)
    pin(0.005 * axis, 0.021 * axis, 0.007, 'dark')
    # A bent retaining clip through the pin, with a finger loop to the inside.
    loop = [(14, 0), (-31, 0), (-40, 6), (-35, 13), (-21, 12), (-8, 6), (9, 6)]
    path = [0.015 * axis + (u * across + v * along) * 0.001 for u, v in loop]
    # Sweep one continuous wire through the bends, without end caps at each joint.
    steps = np.diff(path, axis=0)
    steps /= np.linalg.norm(steps, axis=1)[:, None]
    tangent = np.vstack([steps[0], steps[:-1] + steps[1:], steps[-1]])
    tangent /= np.linalg.norm(tangent, axis=1)[:, None]
    turn = np.arange(6) * math.pi / 3
    rings = np.array([q + 0.002 * (np.cos(turn)[:, None] * axis + np.sin(turn)[:, None] * np.cross(t, axis))
                      for q, t in zip(path, tangent)])
    points, bands, ends = skinned(rings)
    both('body_bonnet', 'chrome', points, sum(bands, ends))


bonnet_hardware(0.401, 1.754)
bonnet_hardware(0.19, 1.13, jet=True)

# Small things laid on the panels as plain bars, where the source has them (each panel is carried on under its own).
for side, tag in ((1, '_L'), (-1, '_R')):
    # The door handle, a painted bar in the pocket the source's lies in.
    put('body_door' + tag, 'paint', *laid(tree, 'side', [(-0.455, 0.412), (-0.235, 0.412)], (-0.016, 0.016), 0.012, side))
    # The black seal round the door's glass, on the glass against the painted frame and level with it, 14 mm wide
    # on the photographs.
    put('body_door' + tag, 'black', *laid(tree, 'side', MEASURED['door_glass'][1][:-1], (-0.014, 0.004), 0.0, side, closed=True,
                                         follow=0.002, level=0.006))
# The black moulding round the windscreen: a band on the glass along its edge, 18 mm wide, against the roof and the
# pillars and level with them, with its foot 7 mm on under the panel. Laid along the left half of the edge, from the
# car's middle, and mirrored. None along the windscreen's foot, where the glass goes down behind the cowl.
line = np.array([q for q in MEASURED['screen_edge'][1] if q[0] > 1e-6])
points, faces, ends = laid(tree, 'top', np.vstack([(0.0, line[0][1]), line]), (-0.007, 0.018), 0.0, sink=0.003, follow=0.002, level=-0.006)
both('body_screen', 'black', points, faces, ends)
for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('headlight_L', 'headlight_R'):
    bpy.data.objects[name]['occlusion_floor'] = 1.0  # lit through its clear lens: no baked shading (headlamp(), above)
for name in ('body_floor', 'exhaust', 'wheel', 'mirror_L', 'body_bumper_rear'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it

# The car in the size of the car it is modelled on, 4.152 x 1.770 x 1.420 m (the user, 2026-12-21). The source has
# that car's wheelbase, which its frame was set by, but is 5 cm longer, 7 cm wider and 9 cm taller: what is built is
# drawn in. Across the car about its middle; upwards from the ground the tyres stand on; and along it only ahead of
# the front axle and behind the rear one, which keeps the wheelbase and shortens the overhangs by 3 %. The wheel is
# not drawn in (it has its real size already, and would not stay round): it moves in with the body. The source's
# surface that the check holds the car against is drawn in the same way, below.
SIZE = (1.770, 1.420, 4.152)  # the original's width, height and length
BUILT = (1.836, 1.505, 4.201)  # the car as built: over the rear arches, to the roof beside its scoop, over the bumpers
_body = np.vstack([[v.co for v in part.data.vertices] for part in collection('Export').objects if part.name.startswith('body')])
assert abs(2 * np.abs(_body[:, 0]).max() - BUILT[0]) < 0.003 and abs(np.ptp(_body[:, 1]) - BUILT[2]) < 0.003, \
    f'the car is built {2 * np.abs(_body[:, 0]).max():.3f} m wide and {np.ptp(_body[:, 1]):.3f} long: BUILT says otherwise'
OVERHANG = (SIZE[2] - (AXLE[2] - REAR_AXLE[2])) / (BUILT[2] - (AXLE[2] - REAR_AXLE[2]))


def resize(part):
    """Draws a built part in to the original's size."""
    p = np.array([v.co for v in part.data.vertices])
    z = -p[:, 1]
    z = np.where(z > AXLE[2], AXLE[2] + (z - AXLE[2]) * OVERHANG,
                 np.where(z < REAR_AXLE[2], REAR_AXLE[2] + (z - REAR_AXLE[2]) * OVERHANG, z))
    part.data.vertices.foreach_set('co', np.column_stack([p[:, 0] * SIZE[0] / BUILT[0], -z,
                                                          -0.46 + (p[:, 2] + 0.46) * SIZE[1] / BUILT[1]]).ravel())
    part.data.update()


for part in collection('Export').objects:
    if part.name != 'wheel':
        resize(part)
FRONT, BACK = ((FRONT[0] * SIZE[0] / BUILT[0], *FRONT[1:]), (BACK[0] * SIZE[0] / BUILT[0], *BACK[1:]))
# The loose parts have their origins in their middles, as the game wants them; the wheel's is on its axle.
wheel = bpy.data.objects['wheel']
wheel.data.transform(Matrix.Translation(-Vector(blender(AXLE)[0])))
wheel.location = Vector(blender(AXLE)[0])
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'rearfog_L', 'rearfog_R', 'wing', 'mirror_L',
             'flap_front_L', 'flap_front_R', 'flap_rear_L', 'flap_rear_R', 'exhaust', 'plate_front', 'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, built by blender/rim.py: 24 spokes with a slot between each two, a flat hub and the brake disc dark behind
# the slots. The source has the wheel of the car this one is modelled on (24 slots round its edge, four nuts), but
# its slots are dents that rim.py does not read as windows, and its rim is larger than a 15-inch one. So rim.py
# measures a drawing of that wheel instead, with the proportions of the user's photo of it: a flat face 8 cm out
# from the wheel's middle, the slots from 0.65 to 0.88 of the rim's radius and as wide as the bars between them, and
# the disc 35 mm behind the face. White, as on the photo; turned in 48 steps, as the tyre is; its lip reaches a
# real rim's flange out over the bead, 17.5 mm.
HUB, SLOTS, FACE = 0.1375, 0.1825, 0.08  # the slots' inner and outer ends (m from the axle); the face (m out)


def sector(inner, outer, first, last, out):
    """A piece of a flat ring about the wheel's axle, `out` from its middle, as Blender points and triangles."""
    turn = np.linspace(first, last, max(2, round((last - first) / math.radians(5)) + 1))
    points = blender(AXLE)[0] + [(out, r * np.cos(a), r * np.sin(a)) for a in turn for r in (inner, outer)]
    return points, [f for k in range(len(turn) - 1) for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))]


drawing = [sector(0.001, 0.26, 0, 2 * np.pi, FACE - 0.035), sector(0.001, HUB, 0, 2 * np.pi, FACE),
           sector(SLOTS, 0.26, 0, 2 * np.pi, LIP + 0.004)]  # the lip, 4 mm proud of the tyre's bead
drawing += [sector(HUB, SLOTS, a - np.pi / 48, a + np.pi / 48, FACE) for a in 2 * np.pi * np.arange(24) / 24]
starts = np.cumsum([0] + [len(p) for p, _ in drawing])
wheel_rim.SEGS = 48
wheel_rim.replace((np.vstack([p for p, _ in drawing]), np.vstack([np.array(f) + s for (_, f), s in zip(drawing, starts)])),
                  24, 'white', BEAD, -LIP, flange=FLANGE, brake='dark')
wheel.location = Vector(blender(FRONT)[0])
wheel.data.attributes['lip'].data.foreach_set('value', [True] * len(wheel.data.polygons))  # none of it is a cast surface
wheel.data.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.data.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    copy = bpy.data.objects.new('wheel_ref', wheel.data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
# The finished spoiler in parts/ closes the gap between the cast top and the underside.
cast_part.delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))
shown = reference(source)
resize(shown)
parked_wipers(((290, 519), (215, 544), (-216, 548)), ((-206, 523), (-249, 549), (-602, 547)))
finish('body_screen', 'body_grille', 'body_intake', 'headlight_L', 'headlight_R', 'wheel')
shoulders()
rear()
front()
refine()


def fit_a_posts():
    """Seat the panel returns around the lower corners of the windscreen."""
    roof = bpy.data.objects['body_roof'].data
    cowl = bpy.data.objects['body_cowl'].data
    screen = bpy.data.objects['body_screen'].data
    bonnet = bpy.data.objects['body_bonnet'].data
    for side, suffix in ((1, 'L'), (-1, 'R')):
        def point(x, d, h):
            return Vector((side*x, -d, h)) / 1000

        door = bpy.data.objects['body_door_'+suffix].data
        wing = bpy.data.objects['body_wing_'+suffix].data
        d, w = door.vertices, wing.vertices
        r = roof.vertices
        offset = 0 if side == 1 else 445
        # The door and wing sample the recessed edge at different heights.
        # Keep the extra samples collinear even after millimetre rounding.
        joint = point(760, 766, 440)
        waist = point(778, 781, 404)
        lower = point(796, 790, 335)
        w[433].co = d[679].co = r[435+offset].co = joint
        r[433+offset].co = d[680].co = point(750, 756, 465)
        r[434+offset].co = joint.lerp(r[433+offset].co, .2)
        r[38+(467 if side == -1 else 0)].co = point(760, 765, 448)
        w[434].co = joint.lerp(waist, 2/3)
        w[435].co = d[678].co = waist
        d[677].co = waist.lerp(lower, 1/3)
        w[436].co = d[676].co = lower
        w[71].co = point(774, 779, 420)
        w[72].co = point(781, 782, 405)
        d[25].co = point(781, 779, 405)
        d[24].co = point(788, 782, 387)
        r[431+offset].co = d[682].co = point(730, 707, 521)
        r[430+offset].co = d[683].co = point(724, 684, 539)
        r[429+offset].co = d[684].co = point(683, 507, 653)
        d[29].co = point(734, 704, 522)
        d[30].co = point(728, 681, 540)
        d[31].co = point(688, 505, 653)

        # The black seal and scuttle meet at the foot of the glass.
        c = cowl.vertices
        outer, inner = (0, 0) if side == 1 else (91, 89)
        c[19+outer].co = point(674, 807, 520)
        c[77+inner].co = r[442+offset].co
        c[78+inner].co = r[441+offset].co
        screen.vertices[262 if side == 1 else 334].co = point(676, 805, 520)
        # Close the return under the rear corner of the bonnet.
        corner = 342 if side == 1 else 719
        bonnet.vertices[corner].co = w[428].co
        bonnet.vertices[corner+1].co = w[427].co
        door.update()
        wing.update()
    bonnet.update()
    roof.update()
    cowl.update()
    screen.update()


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
    fit_mirrors('henryHatch')
    fit_front_wipers('henryHatch')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
