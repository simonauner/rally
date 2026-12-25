"""
Builds the Bayern 3 Sport as cast panels from its high-resolution source, into a new file (see blender/cast.py for
the method, and blender/soraTurbo/cast_body.py, the recipe this one is written after).

    blender -b --factory-startup -P blender/bayern3/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/ljung1600/ljung1600.blend source.blend 2.3312 0.0014 0.1783 0.2726 set

The car had no game model before this one, so the last line sets the frame by hand (`set`; the Ljung's model is
named only because the tool wants one). The scale gives the wheelbase 2.56 m; the shifts put the front axle at
z = 1.23, the tyres' lower edge at y = -0.50 and the body's middle on x = 0.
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
from finish_mesh import finish  # noqa: E402
from cast import (Source, banded, box, built, collection, crossing, joined, laid, met, panel,  # noqa: E402
                  reference, rested, rod, seam, sheet, skinned, solid, sunk, turned)
from patch import frame  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402
import cast_lamp  # noqa: E402
from bayern3.panels import refine  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']


def circle(middle, radius):
    """A round headlamp or aperture, sampled every 9 degrees."""
    return [(round(middle[0] + radius * math.cos(math.radians(a)), 4),
             round(middle[1] + radius * math.sin(math.radians(a)), 4)) for a in range(0, 360, 9)]


def both(half):
    """A line across the whole car from its left half, which starts on the car's middle: from the right to the left."""
    return [(-a, b) for a, b in half[:0:-1]] + half


def slot(left, right, low, high, radius=0.009):
    """A slot with rounded corners as a closed line, from its left end's middle round it."""
    turn = [(radius * (1 - math.cos(math.radians(a))), radius * (1 - math.sin(math.radians(a)))) for a in (0, 45, 90)]
    return ([(left + a, low + b) for a, b in turn] + [(right - a, low + b) for a, b in turn[::-1]]
            + [(right - a, high - b) for a, b in turn] + [(left + a, high - b) for a, b in turn[::-1]])


# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the shoulder and the top beside the bonnet are all seen within some 30 degrees.
WING_VIEW = ('wrap', 0.48, 0.02, 0.20)
# The upper edge of the rear bumper's face in the rear end's view, from the car's middle to the left arch.
RBAR = [(0.0, 0.062), (0.5, 0.062), (0.69, 0.061), (0.76, 0.057), (0.80, 0.052), (0.90, 0.048), (1.00, 0.045),
        (1.10, 0.042), (1.20, 0.038), (1.30, 0.033), (1.318, 0.032)]
HOLLOW = [(0.0, -0.155), (0.75, -0.155), (0.80, -0.162), (0.85, -0.1665), (0.90, -0.1715), (0.95, -0.176),
          (1.00, -0.183), (1.05, -0.188), (1.10, -0.192), (1.15, -0.197), (1.20, -0.1995), (1.245, -0.2005)]
RSTRIP = [(0.0, 0.0225), (0.71, 0.0225), (0.90, 0.0175), (1.075, 0.011), (1.245, 0.0065), (1.302, 0.005)]
# The view the rear end is seen in: unrolled round the car's rear corner, car (the way round a guide line seen from
# above, from the car's middle out along the rear face, round the corner and forwards along the flank; y). The
# guide lies 5-13 cm inside the body all the way; the corner is nearly square.
REAR_VIEW = ('round', 0.69, 2.22, 0.06, -1)
# The rear bumper's own view: its guide lies 2 to 5 cm inside the bumper's bar across the car and turns where the
# bar does, a corner of some 6 cm. Seen in REAR_VIEW, whose guide lies 17 cm inside it, the corner came out creased.
REAR_BUMPER_VIEW = ('round', 0.69, 2.345, 0.05, -1)
# The view the front end is seen in, the same way round the front corner, which is rounder: the guide's corner is
# a quarter circle of 20 cm.
FRONT_VIEW = ('round', 0.55, 1.80, 0.20, 1)
# The view the quarter panels are seen in: from the side, tipped 30 degrees up and turned 40 degrees towards the
# rear, the one direction the flank, the ledge beside the boot lid, the C-pillar and the corner are all seen from.
QUARTER_VIEW = ('tilt', 30, 40)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). "Followed in the height" means with blender/cast_follow.py
# (the mean of the car's two sides); "followed in the colours" means as the darkest place across a thin dark line of
# the source's texture, drawn as a map in the view named (blender/cast_colours.py), on the car's left side: this
# source draws its shut lines more than it sinks them.
MEASURED = {
    # The door's front shut line, 0.2-0.7 mm deep and a dark line in the colours, followed in both from the sill's
    # line up to the belt, where it leans back to the foot of the A-pillar. The first and last points run it on.
    'door_front': ('side', [(0.661, -0.22), (0.663, -0.20), (0.665, -0.18), (0.667, -0.16), (0.669, -0.14),
                            (0.6705, -0.12), (0.672, -0.10), (0.674, -0.08), (0.6755, -0.06), (0.6775, -0.04),
                            (0.6785, -0.02), (0.6795, 0.0), (0.6805, 0.02), (0.681, 0.04), (0.683, 0.06),
                            (0.6825, 0.08), (0.684, 0.10), (0.6855, 0.12), (0.685, 0.14), (0.6855, 0.16),
                            (0.686, 0.18), (0.6855, 0.20), (0.684, 0.22), (0.6805, 0.24), (0.6785, 0.26),
                            (0.676, 0.28), (0.672, 0.30), (0.664, 0.32), (0.652, 0.335), (0.642, 0.35),
                            (0.635, 0.3625)]),
    # The door's rear shut line, followed in the colours (0.1-0.2 mm deep in the height, at the same place): it
    # leans back from the sill up to y = 0.26 and turns forwards again to the belt. The ends run it on.
    'door_rear': ('side', [(-0.485, -0.22), (-0.489, -0.20), (-0.493, -0.18), (-0.4965, -0.16), (-0.5005, -0.14),
                           (-0.504, -0.12), (-0.507, -0.10), (-0.511, -0.08), (-0.5145, -0.06), (-0.5165, -0.04),
                           (-0.5205, -0.02), (-0.5235, 0.0), (-0.524, 0.02), (-0.528, 0.04), (-0.530, 0.06),
                           (-0.5325, 0.08), (-0.5335, 0.10), (-0.536, 0.12), (-0.5375, 0.14), (-0.5385, 0.16),
                           (-0.540, 0.18), (-0.5425, 0.20), (-0.542, 0.22), (-0.5435, 0.24), (-0.543, 0.26),
                           (-0.543, 0.28), (-0.5425, 0.30), (-0.541, 0.32), (-0.537, 0.34), (-0.5335, 0.36),
                           (-0.5295, 0.38), (-0.5255, 0.40), (-0.5245, 0.42)]),
    # The gap between the doors' lower edge and the side skirt, 2-8 mm deep, followed in the height from the rear
    # arch to the front one, under the quarter panel, the door and the wing.
    'sill': ('side', [(-0.990, -0.1765), (-0.982, -0.1765), (-0.95, -0.177), (-0.90, -0.180), (-0.85, -0.1805), (-0.80, -0.1815), (-0.75, -0.182),
                      (-0.70, -0.1815), (-0.65, -0.1815), (-0.60, -0.182), (-0.55, -0.1825), (-0.50, -0.182),
                      (-0.45, -0.1815), (-0.40, -0.1845), (-0.35, -0.1845), (-0.30, -0.1845), (-0.25, -0.1845),
                      (-0.20, -0.1855), (-0.15, -0.186), (-0.10, -0.1865), (-0.05, -0.1865), (0.0, -0.187),
                      (0.05, -0.1885), (0.10, -0.1885), (0.15, -0.189), (0.20, -0.1885), (0.25, -0.1885),
                      (0.30, -0.1885), (0.35, -0.190), (0.40, -0.1905), (0.45, -0.191), (0.50, -0.191),
                      (0.55, -0.191), (0.60, -0.192), (0.65, -0.192), (0.70, -0.194), (0.75, -0.193),
                      (0.80, -0.1935), (0.85, -0.192), (0.90, -0.1895)]),
    # The belt: the brink at the upper edge of the doors and the quarter panels, where the surface steps in to the
    # black frames round the side windows, followed in the height as the place it drops most (4-6 mm over 4 mm),
    # from the quarter window's rear corner to the foot of the A-pillar. The paint ends 5-8 mm above it.
    'belt': ('side', [(-1.44, 0.418), (-1.40, 0.417), (-1.36, 0.4145), (-1.32, 0.4115), (-1.28, 0.4095), (-1.24, 0.409),
                      (-1.20, 0.4075), (-1.16, 0.4065), (-1.12, 0.405), (-1.08, 0.404), (-1.04, 0.4025),
                      (-1.00, 0.4015), (-0.96, 0.400), (-0.92, 0.3995), (-0.88, 0.398), (-0.84, 0.396),
                      (-0.80, 0.396), (-0.76, 0.3945), (-0.72, 0.3935), (-0.68, 0.3925), (-0.64, 0.3915),
                      (-0.60, 0.391), (-0.56, 0.3895), (-0.52, 0.388), (-0.48, 0.388), (-0.44, 0.3865),
                      (-0.40, 0.3855), (-0.36, 0.3845), (-0.32, 0.3825), (-0.28, 0.3815), (-0.24, 0.3805),
                      (-0.20, 0.380), (-0.16, 0.379), (-0.12, 0.377), (-0.08, 0.376), (-0.04, 0.375), (0.0, 0.374),
                      (0.04, 0.3725), (0.08, 0.371), (0.12, 0.3705), (0.16, 0.369), (0.20, 0.367), (0.24, 0.366),
                      (0.28, 0.365), (0.32, 0.364), (0.36, 0.3625), (0.40, 0.361), (0.44, 0.360), (0.48, 0.3575),
                      (0.52, 0.3565), (0.56, 0.355), (0.60, 0.354), (0.64, 0.3515), (0.68, 0.349)]),
    # Where the paint ends over the side windows and the black frames start, read off the source's colours seen
    # from the side: from the foot of the A-pillar (its first three points are the door's shut line run on) up the
    # pillar, round the corner and back along the roof's edge over both windows to the quarter window's upper
    # rear corner. The roof and the A-pillar end on it, and the frames of the door and of the quarter window.
    'cant_rail': ('side', [(0.652, 0.335), (0.642, 0.350), (0.635, 0.3625), (0.611, 0.392), (0.587, 0.42),
                           (0.560, 0.45), (0.532, 0.48), (0.503, 0.51), (0.471, 0.54), (0.442, 0.57), (0.408, 0.60),
                           (0.375, 0.63), (0.340, 0.66), (0.302, 0.69), (0.271, 0.72), (0.234, 0.75), (0.194, 0.78),
                           (0.149, 0.81), (0.115, 0.828), (0.085, 0.836), (0.05, 0.839), (0.02, 0.8405),
                           (-0.02, 0.843), (-0.06, 0.846), (-0.10, 0.849), (-0.14, 0.851), (-0.18, 0.853),
                           (-0.22, 0.855), (-0.26, 0.857), (-0.30, 0.859), (-0.34, 0.861), (-0.38, 0.862),
                           (-0.42, 0.864), (-0.46, 0.866), (-0.50, 0.867), (-0.54, 0.868), (-0.58, 0.869),
                           (-0.62, 0.870), (-0.66, 0.871), (-0.74, 0.871), (-0.78, 0.872), (-0.90, 0.872),
                           (-0.98, 0.872), (-1.02, 0.869), (-1.05, 0.862)]),
    # The same edge on down the quarter window's slanted rear side and round its lower rear corner to the belt:
    # the front edge of the C-pillar. The last point runs it on past the belt.
    'qframe_rear': ('side', [(-1.05, 0.862), (-1.075, 0.843), (-1.10, 0.821), (-1.12, 0.804), (-1.14, 0.785),
                             (-1.16, 0.769), (-1.18, 0.752), (-1.20, 0.731), (-1.22, 0.714), (-1.24, 0.694),
                             (-1.26, 0.677), (-1.28, 0.657), (-1.30, 0.642), (-1.32, 0.619), (-1.34, 0.599),
                             (-1.36, 0.576), (-1.38, 0.560), (-1.39, 0.54), (-1.405, 0.50), (-1.403, 0.463),
                             (-1.385, 0.4217), (-1.375, 0.405)]),
    # The door's shut line on up the black post between the side windows, 0.1-0.3 mm deep, followed in the height
    # and laid straight through its points (they lie within 3 mm of it): the post's front part is the door's frame,
    # wider at the belt than under the roof, and its rear part the body's. Both ends run it on.
    'door_post': ('side', [(-0.5242, 0.36), (-0.5275, 0.389), (-0.531, 0.42), (-0.5537, 0.62), (-0.5765, 0.82),
                           (-0.5833, 0.88)]),
    # The glass of the door, all round, read off the source's colours seen from the side: along its lower edge,
    # up its front edge (hidden by the mirror under y = 0.60, and there run on beside the frame's own edge), back
    # along its upper edge and down its rear edge, which leans.
    'door_glass': ('side', [(-0.423, 0.417), (-0.38, 0.415), (-0.30, 0.414), (-0.22, 0.413), (-0.14, 0.410),
                            (-0.06, 0.407), (0.02, 0.406), (0.10, 0.403), (0.18, 0.401), (0.26, 0.397),
                            (0.34, 0.395), (0.42, 0.393), (0.50, 0.391), (0.539, 0.3905), (0.512, 0.42),
                            (0.485, 0.45), (0.457, 0.48), (0.428, 0.51), (0.396, 0.54), (0.367, 0.57),
                            (0.331, 0.60), (0.289, 0.64), (0.2415, 0.68), (0.2005, 0.72), (0.152, 0.76),
                            (0.112, 0.797), (0.06, 0.7995), (0.02, 0.8005), (-0.02, 0.8025), (-0.06, 0.8045),
                            (-0.10, 0.8065), (-0.14, 0.8085), (-0.18, 0.8105), (-0.22, 0.8125), (-0.26, 0.815),
                            (-0.30, 0.8175), (-0.34, 0.819), (-0.38, 0.821), (-0.42, 0.8225), (-0.46, 0.824),
                            (-0.50, 0.8255), (-0.522, 0.826), (-0.5175, 0.80), (-0.5045, 0.76), (-0.495, 0.72),
                            (-0.486, 0.68), (-0.477, 0.64), (-0.4665, 0.60), (-0.4575, 0.56), (-0.449, 0.52),
                            (-0.44, 0.48), (-0.429, 0.44), (-0.423, 0.417)], True),
    # The quarter window's glass, the same way: its lower edge, its front edge, its upper edge, its slanted rear
    # edge and the rounded corner under that.
    'quarter_glass': ('side', [(-1.327, 0.45), (-1.25, 0.441), (-1.10, 0.4385), (-0.95, 0.433), (-0.80, 0.4285),
                               (-0.64, 0.4245), (-0.602, 0.4235), (-0.604, 0.46), (-0.6065, 0.50), (-0.6095, 0.54),
                               (-0.6115, 0.58), (-0.6145, 0.62), (-0.617, 0.66), (-0.619, 0.70), (-0.6215, 0.74),
                               (-0.624, 0.78), (-0.626, 0.82), (-0.6265, 0.8275), (-0.80, 0.8275),
                               (-1.004, 0.8275), (-1.02, 0.814), (-1.04, 0.803), (-1.06, 0.788), (-1.08, 0.772),
                               (-1.10, 0.757), (-1.12, 0.739), (-1.14, 0.723), (-1.16, 0.706), (-1.18, 0.689),
                               (-1.20, 0.671), (-1.22, 0.652), (-1.24, 0.634), (-1.26, 0.615), (-1.28, 0.597),
                               (-1.30, 0.576), (-1.32, 0.558), (-1.34, 0.535), (-1.355, 0.50), (-1.35, 0.47),
                               (-1.327, 0.45)], True),
    # The windscreen with its rubber, read off the source's colours seen from above (the outer edge of the
    # rubber, where the paint starts): from the middle of its upper edge out, round its upper corner and down its
    # side to the foot of the A-pillar; and its lower edge against the black cowl, where the glass turns dark
    # (under the wipers within a centimetre), run on round the lower corner.
    'screen_upper': ('top', [(-0.02, 0.234), (0.0, 0.234), (0.08, 0.234), (0.16, 0.233), (0.20, 0.232), (0.24, 0.230),
                             (0.28, 0.227), (0.32, 0.224), (0.36, 0.220), (0.40, 0.2175), (0.44, 0.214),
                             (0.48, 0.211), (0.52, 0.206), (0.56, 0.203), (0.575, 0.206), (0.59, 0.216),
                             (0.604, 0.24), (0.625, 0.28), (0.643, 0.32), (0.658, 0.36), (0.674, 0.40),
                             (0.688, 0.44), (0.701, 0.48), (0.714, 0.52), (0.726, 0.56), (0.738, 0.60),
                             (0.745, 0.64), (0.749, 0.67)]),
    'screen_lower': ('top', [(-0.02, 0.768), (0.0, 0.768), (0.10, 0.768), (0.20, 0.767), (0.30, 0.765), (0.40, 0.760),
                             (0.50, 0.752), (0.60, 0.7405), (0.66, 0.7265), (0.70, 0.7015), (0.725, 0.682),
                             (0.75, 0.655), (0.765, 0.635)]),
    # The rear screen with its rubber, the same way: its upper edge from the car's middle out to the corner, its
    # side down to the lower corner and its lower edge back to the middle.
    'roof_rear': ('top', [(-0.02, -1.266), (0.0, -1.266), (0.10, -1.265), (0.20, -1.2635), (0.30, -1.259),
                          (0.40, -1.2515), (0.50, -1.2465), (0.52, -1.251), (0.537, -1.260), (0.555, -1.272)]),
    'rscreen_side': ('top', [(0.527, -1.235), (0.537, -1.260), (0.545, -1.278), (0.554, -1.30), (0.567, -1.34),
                             (0.580, -1.38), (0.592, -1.42), (0.603, -1.46), (0.615, -1.50), (0.626, -1.54),
                             (0.635, -1.58), (0.645, -1.62), (0.655, -1.66), (0.664, -1.70), (0.674, -1.74),
                             (0.680, -1.77), (0.684, -1.79)]),
    'rscreen_low': ('top', [(0.686, -1.76), (0.672, -1.785), (0.655, -1.796), (0.63, -1.808), (0.60, -1.824),
                            (0.56, -1.833), (0.52, -1.841), (0.48, -1.846), (0.44, -1.852), (0.40, -1.856),
                            (0.36, -1.860), (0.32, -1.863), (0.28, -1.867), (0.24, -1.871), (0.20, -1.873),
                            (0.16, -1.875), (0.08, -1.876), (0.0, -1.876), (-0.02, -1.876)]),
    # Where the roof ends over the C-pillar, from the quarter window's upper rear corner to the rear screen's
    # upper corner. PLACED, not measured: the source has no seam there, and the car has none.
    'cpillar_top': ('top', [(0.5763, -1.05), (0.566, -1.10), (0.555, -1.16), (0.545, -1.22), (0.537, -1.260),
                            (0.533, -1.28)]),
    # The bonnet's shut line on the wing's top, a dark line in the colours seen from above with next to no depth,
    # followed there from the bonnet's front corner back to its rear one (z = 0.78). Behind that corner the line is
    # PLACED: run on straight past the end of the cowl to the windscreen's lower corner, the wing's inner edge all
    # the way. It ends just past the bonnet's front edge and short of the brink on both sides of the car: a point
    # beyond the brink lies on the bumper, 25 cm down, and a seam's height is evened out along it.
    'bonnet_side': ('top', [(0.7440, 0.645), (0.7440, 0.70), (0.7440, 0.76), (0.7430, 0.80), (0.7405, 0.84),
                            (0.7380, 0.88), (0.7370, 0.92), (0.7330, 0.96), (0.7305, 1.00), (0.7285, 1.04),
                            (0.7265, 1.08), (0.7245, 1.12), (0.7210, 1.16), (0.7195, 1.20), (0.7155, 1.24),
                            (0.7140, 1.28), (0.7100, 1.32), (0.7075, 1.36), (0.7035, 1.40), (0.7020, 1.44),
                            (0.6980, 1.48), (0.6940, 1.52), (0.6920, 1.56), (0.6895, 1.60), (0.6855, 1.64),
                            (0.6830, 1.68), (0.6795, 1.72), (0.6755, 1.76), (0.6725, 1.80), (0.6690, 1.84),
                            (0.6670, 1.88), (0.6665, 1.893)]),
    # The bonnet's rear edge against the cowl, 0.3-3 mm deep, followed in the height out to x = 0.72. The last
    # points run it on past the side's line.
    'bonnet_rear': ('top', [(-0.02, 0.877), (0.0, 0.877), (0.04, 0.876), (0.08, 0.8735), (0.12, 0.8735), (0.16, 0.872),
                            (0.20, 0.870), (0.24, 0.866), (0.28, 0.8615), (0.32, 0.858), (0.36, 0.8525),
                            (0.40, 0.8475), (0.44, 0.8405), (0.48, 0.833), (0.52, 0.825), (0.56, 0.814),
                            (0.60, 0.802), (0.64, 0.7885), (0.68, 0.771), (0.72, 0.755), (0.74, 0.746),
                            (0.76, 0.737)]),
    # The bonnet's front edge, 1 cm behind its brink over the grille and the lamps (a drop of 8-24 cm), followed in
    # the height as the place it drops most; and on outwards round the car's front corner (read off sections along
    # the car), where the same brink is the front end of the wing's top. A centimetre, not the usual half: the
    # source's right side has the brink 5 mm further back than its left at the corner, and a seam's height is the
    # lower side's where they differ.
    'bonnet_front': ('top', [(0.70, 1.878), (0.68, 1.886), (0.66, 1.890), (0.62, 1.898),
                             (0.60, 1.905), (0.55, 1.915), (0.50, 1.9255), (0.45, 1.9365), (0.40, 1.945),
                             (0.35, 1.955), (0.30, 1.963), (0.25, 1.9705), (0.20, 1.976), (0.15, 1.9865),
                             (0.10, 1.9895), (0.05, 1.992), (0.0, 1.9925), (-0.02, 1.9925)]),
    # The front bumper's upper seam: the fold at the foot of its upper face under the lamps, and on round the
    # corner the seam between the bumper and the wing on the flank, 4-8 mm deep all the way, followed in the height
    # in the front's view from the car's middle to the arch's lip.
    'bumper_top': (FRONT_VIEW, [(-0.02, 0.0075), (0.0, 0.0075), (0.08, 0.007), (0.16, 0.0075), (0.24, 0.0075),
                                (0.32, 0.0085), (0.40, 0.009), (0.48, 0.008), (0.56, 0.009), (0.64, 0.0085),
                                (0.72, 0.010), (0.80, 0.010), (0.88, 0.012), (0.92, 0.0125), (0.934, 0.0125)]),
    # The upper edge of the bumper's face, PLACED 5 mm under the brink of its upper face (at y = -0.011 all the way
    # round, from sections), from the car's middle to the arch's lip.
    'bar_top': (FRONT_VIEW, [(-0.02, -0.016), (0.0, -0.016), (0.3, -0.016), (0.6, -0.016), (0.8, -0.016),
                             (0.918, -0.016)]),
    # Its lower edge, 5 mm above the brink it ends on (followed as the place the height rises most): the valance
    # under it starts there and has the bumper's underside.
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.1225), (0.0, -0.1225), (0.30, -0.1225), (0.48, -0.1215), (0.52, -0.1235),
                                (0.68, -0.1245), (0.72, -0.122), (0.84, -0.122), (0.878, -0.122)]),
    # The valance's lower edge, PLACED 7 mm under the crest of its lip, where it turns in under the car. It ends on
    # the arch's last point.
    'valance_low': (FRONT_VIEW, [(-0.02, -0.312), (0.0, -0.312), (0.3, -0.312), (0.6, -0.312), (0.8, -0.312),
                                 (0.8634, -0.312)]),
    # The upper edge of the grille's band under the bonnet's lip, 4 mm under the lip's lower edge (followed as the
    # place the height rises most out to x = 0.57, and run on from there to the wing's front end), and its lower
    # one, the groove over the painted strip under the lamps, 4-17 mm deep.
    'grille_top': ('front', [(-0.02, 0.217), (0.0, 0.217), (0.17, 0.216), (0.25, 0.213), (0.33, 0.211),
                             (0.41, 0.211), (0.49, 0.208), (0.57, 0.204), (0.63, 0.199), (0.68, 0.192),
                             (0.72, 0.184)]),
    'grille_low': ('front', [(-0.02, 0.0385), (0.0, 0.0385), (0.15, 0.0385), (0.30, 0.039), (0.45, 0.0385),
                             (0.60, 0.0385), (0.70, 0.0385), (0.74, 0.0385)]),
    # The band's outer end, PLACED 1 cm inside the wing's front end, behind the wing's edge; and the outline of the
    # black face behind the valance's air slots. (A line given as points in a mirrored panel is put on the car's
    # middle, so these are seams.)
    'grille_end': ('front', [(0.705, 0.20), (0.705, 0.03)]),
    'intake': (FRONT_VIEW, [(-0.02, -0.28), (0.25, -0.28), (0.25, -0.14), (-0.02, -0.14)]),
    # The headlamps, seen from the front: the openings they stand in, each a circle 3 mm outside the lens's edge
    # (which is at 73 and 69.5 mm from its middle, from sections across and along; the lens lies 1 to 3 cm behind
    # the crest of the rim round it), and the lenses, 1.5 mm inside the openings.
    'lamp_inner_hole': ('front', circle((0.424, 0.123), 0.076), True),
    'lamp_outer_hole': ('front', circle((0.600, 0.121), 0.0725), True),
    'lamp_inner': ('front', circle((0.424, 0.123), 0.0745), True),
    'lamp_outer': ('front', circle((0.600, 0.121), 0.071), True),
    # The indicator in the bumper, its lens and the opening it stands in, and the fog lamp in the valance, the same
    # two; read off the map of the height and the colours.
    'blinker_hole': (FRONT_VIEW, slot(0.496, 0.612, -0.104, -0.043), True),
    'foglamp_hole': (FRONT_VIEW, slot(0.507, 0.682, -0.213, -0.134), True),
    # The air slots in the valance, two rows of a slot across the car's middle and one beside it: the outer ones
    # whole, the inner ones' left halves from the middle of their lower edge round to the middle of their upper.
    'slot_high': (FRONT_VIEW, slot(0.090, 0.231, -0.184, -0.154, 0.012), True),
    'slot_low': (FRONT_VIEW, slot(0.091, 0.230, -0.267, -0.235, 0.012), True),
    'slot_high_mid': (FRONT_VIEW, [(-0.01, -0.184), (0.060, -0.184), (0.069, -0.180), (0.073, -0.169),
                                   (0.069, -0.158), (0.060, -0.154), (-0.01, -0.154)]),
    'slot_low_mid': (FRONT_VIEW, [(-0.01, -0.267), (0.060, -0.267), (0.069, -0.263), (0.073, -0.251),
                                  (0.069, -0.239), (0.060, -0.235), (-0.01, -0.235)]),
    # The wing's front end on the flank, beside the lamps: the first brink there (a step of 4-6 cm; the lamps'
    # panel lies another 10 cm in), which leans forwards 2 cm a decimetre. Read off sections along the car and put
    # 5 mm back from the brink. It ends 3 cm short of where 'bonnet_front' starts on the top: the two are one brink
    # round the corner, and run on into each other they lay side by side and crossed twice.
    'wing_front': ('side', [(1.853, -0.01), (1.8545, 0.02), (1.857, 0.04), (1.859, 0.06), (1.863, 0.08),
                            (1.867, 0.10), (1.871, 0.12), (1.875, 0.14), (1.879, 0.16)]),
    # The foot of the A-pillar: the wing's rear upper edge, from the top of the door's shut line in to the
    # windscreen's lower corner. PLACED, not measured: the source has no groove there.
    'pillar_foot': ('top', [(0.805, 0.632), (0.787, 0.6415), (0.770, 0.650), (0.757, 0.655), (0.744, 0.658),
                            (0.735, 0.660)]),
    # The rear arch's opening, the same way, in two at the bumper's seam: the quarter panel's part from there over
    # the wheel to the sill's line, and the bumper's below it, run on straight down the bumper's end.
    'arch_rear': ('side', [(-1.607, 0.059), (-1.591, 0.076), (-1.549, 0.105), (-1.504, 0.127), (-1.458, 0.142),
                           (-1.410, 0.150), (-1.364, 0.154), (-1.317, 0.155), (-1.271, 0.151), (-1.225, 0.143),
                           (-1.179, 0.131), (-1.134, 0.112), (-1.093, 0.085), (-1.059, 0.051), (-1.031, 0.010),
                           (-1.011, -0.035), (-0.997, -0.081), (-0.987, -0.128), (-0.982, -0.1765),
                           (-0.981, -0.20), (-0.981, -0.25), (-0.981, -0.284)]),
    'arch_rear_low': ('side', [(-1.607, 0.059), (-1.626, 0.039), (-1.652, -0.005), (-1.673, -0.051),
                               (-1.687, -0.100), (-1.697, -0.151), (-1.704, -0.203), (-1.706, -0.238)]),
    # The boot lid's side seam on the deck. PLACED on a fold: the lid has a raised rail along its side, which the
    # rear wing's end stands on, and this is the foot of the rail's outer side, where the level ledge of the quarter
    # panel starts (on photographs the lid's seam runs just outside the wing's end). The source has no groove
    # there. From the rear screen's lower corner, where it turns out round the rail's front end, back to the top of
    # the rear face.
    'boot_side': ('top', [(0.672, -1.768), (0.690, -1.777), (0.700, -1.787), (0.701, -1.82), (0.701, -2.15),
                          (0.700, -2.22), (0.700, -2.272)]),
    # The upper edge of the boot lid's rear face, 8-10 mm under the brink of its top, seen from behind, followed
    # in the height as the place it drops most: from the car's middle out to the lid's side seam.
    'lid_fold': ('rear', [(-0.02, 0.4825), (0.0, 0.4825), (0.20, 0.4825), (0.32, 0.4815), (0.40, 0.480),
                          (0.48, 0.476), (0.56, 0.472), (0.64, 0.4675), (0.68, 0.462), (0.70, 0.458)]),
    # The lid's edge down the rear face: 5 mm inside the car's rear corner, which is nearly square, read off
    # sections across the car, from the top of the rear face down to the tail lamp's upper edge. PLACED on the
    # corner (the source draws a dark line 1-4 cm further round it, on the flank).
    'lid_corner': ('rear', [(0.70, 0.458), (0.715, 0.457), (0.726, 0.452), (0.733, 0.435), (0.740, 0.41),
                            (0.747, 0.38), (0.754, 0.35), (0.760, 0.33), (0.765, 0.31)]),
    # The tail lamp, a groove 0.3-2.5 mm deep all round, followed in the height in the rear end's view: its upper
    # edge from its inner end out round the corner, its lower edge the same way, its inner end, which is the side
    # of the number plate's recess, and its rounded outer end on the flank.
    'lamp_top': (REAR_VIEW, [(0.303, 0.3235), (0.33, 0.323), (0.39, 0.3225), (0.45, 0.323), (0.51, 0.322),
                             (0.57, 0.323), (0.63, 0.322), (0.69, 0.3205), (0.72, 0.3205), (0.745, 0.320),
                             (0.77, 0.319)]),
    'lamp_low': (REAR_VIEW, [(0.303, 0.170), (0.33, 0.170), (0.39, 0.171), (0.45, 0.168), (0.51, 0.1705),
                             (0.57, 0.168), (0.63, 0.1695), (0.69, 0.1675), (0.72, 0.1675), (0.745, 0.1675),
                             (0.77, 0.167)]),
    'lamp_in': (REAR_VIEW, [(0.303, 0.3235), (0.303, 0.29), (0.303, 0.25), (0.303, 0.21), (0.303, 0.170)], True),
    'lamp_out': (REAR_VIEW, [(0.728, 0.326), (0.738, 0.318), (0.7445, 0.31), (0.748, 0.29), (0.7545, 0.27),
                             (0.756, 0.25), (0.757, 0.23), (0.7575, 0.21), (0.758, 0.19), (0.757, 0.178),
                             (0.752, 0.166), (0.748, 0.160)]),
    # The recess the rear number plate stands in, between the lamps: its upper brink (the lid's face stands 6.5 cm
    # proud of its floor there) and its lower one (2 cm) with the rounded corner up to the lamp, read off sections.
    'recess_top': (REAR_VIEW, [(-0.02, 0.325), (0.0, 0.325), (0.15, 0.325), (0.303, 0.3235)]),
    'recess_low': (REAR_VIEW, [(-0.02, 0.122), (0.0, 0.122), (0.20, 0.122), (0.26, 0.123), (0.285, 0.135),
                               (0.298, 0.155), (0.303, 0.170)]),
    # The short seam down from the lamp's lower outer corner to the bumper, a dark line in the colours and
    # 0.15 mm deep.
    'rear_vert': (REAR_VIEW, [(0.7045, 0.180), (0.707, 0.16), (0.708, 0.12), (0.709, 0.09), (0.7095, 0.075)]),
    # The rear bumper's upper seam: the foot of the panel over it, in the fold above the bumper's upper face (a
    # step of 10 cm), and on round the corner the seam between the quarter panel and the bumper on the flank, a dark
    # line in the colours and a step of 5-10 mm, forwards to the arch's lip.
    'rear_bumper_top': (REAR_VIEW, [(-0.02, 0.090), (0.0, 0.090), (0.35, 0.090), (0.66, 0.090), (0.70, 0.0875),
                                    (0.72, 0.084), (0.76, 0.081), (0.80, 0.079), (0.84, 0.0775), (0.88, 0.0755),
                                    (0.92, 0.075), (0.96, 0.073), (1.00, 0.072), (1.04, 0.071), (1.08, 0.070),
                                    (1.12, 0.068), (1.16, 0.067), (1.20, 0.065), (1.24, 0.064), (1.28, 0.063),
                                    (1.32, 0.060), (1.3372, 0.059)]),
    # The upper edge of the rear bumper's face, PLACED 5-8 mm under the brink of its upper face, from sections
    # (the brink is at y = 0.07 behind the car and comes down to 0.04 at the arch): its left half for the upper
    # face, and right across the car for the face, which is one panel, since the exhaust's cut-out is on the left
    # only. It ends on the arches' lips.
    'rbar_top': (REAR_VIEW, [(-0.02, 0.062)] + RBAR),
    # The middle of the groove the bumper's black strip lies in (2 cm high, to u = 1.25), and on to the arch: where
    # the bumper's bar, seen in its own view, meets the apron under it, under the strip.
    'rstrip': (REAR_VIEW, [(-0.02, 0.0225)] + RSTRIP),
    'rstrip_full': (REAR_VIEW, both(RSTRIP)),
    # The apron under the strip ends in a lip that flares out 3-4 cm, a shelf seen nearly edge on from behind: cast
    # in one piece with the apron its foot came out lumpy, so the two are cast apart, along the crease between them
    # (measured, blender/cast_follow.py's groove), which comes down 5 cm along the flank as the lip does. On the car's
    # left the exhaust's cut-out goes through the lip and 3 cm up into the apron (read off a map of the height).
    'hollow_left': (REAR_VIEW, HOLLOW[:0:-1] + [(0.54, -0.155)]),
    'hollow_right': (REAR_VIEW, [(0.36, -0.155)] + [(-a, b) for a, b in HOLLOW[1:]]),
    'notch_top': (REAR_VIEW, [(0.553, -0.17), (0.548, -0.16), (0.533, -0.14), (0.512, -0.129), (0.388, -0.129),
                              (0.367, -0.14), (0.352, -0.16), (0.347, -0.17)]),
    'notch_left': (REAR_VIEW, [(0.557, -0.195), (0.5505, -0.165), (0.548, -0.16), (0.546, -0.15)]),
    'notch_right': (REAR_VIEW, [(0.354, -0.15), (0.352, -0.16), (0.343, -0.195)]),
    # The lip's lower edge, PLACED 6 mm above its crest: from the left arch in to the exhaust's cut-out, and from
    # there to the right arch.
    'rear_low_left': (REAR_VIEW, [(1.2382, -0.238), (1.20, -0.234), (1.10, -0.224), (1.00, -0.214), (0.90, -0.204),
                                  (0.80, -0.194), (0.72, -0.190), (0.60, -0.189), (0.555, -0.189)]),
    'rear_low_right': (REAR_VIEW, [(0.345, -0.189), (0.0, -0.189), (-0.60, -0.189), (-0.72, -0.190), (-0.80, -0.194),
                                   (-0.90, -0.204), (-1.00, -0.214), (-1.10, -0.224), (-1.20, -0.234),
                                   (-1.2382, -0.238)]),
    # The arch's opening ahead of the wheel, the bumper's and the valance's end: from just above the bumper's seam down
    # to the valance's lower edge.
    'arch_front_low': ('side', [(1.5255, 0.030), (1.5395, 0.010), (1.563, -0.036), (1.583, -0.083), (1.596, -0.133),
                                (1.601, -0.184), (1.601, -0.236), (1.601, -0.312)]),
    # The front arch's opening: the crest of the lip round it, from blender/cast_wheel.py. From the bumper's seam
    # over the wheel and down to the sill's line.
    'arch_front': ('side', [(1.5395, 0.010), (1.510, 0.049), (1.472, 0.084), (1.431, 0.112), (1.385, 0.132),
                            (1.339, 0.147), (1.292, 0.157), (1.243, 0.160), (1.196, 0.157), (1.149, 0.148),
                            (1.103, 0.133), (1.060, 0.112), (1.021, 0.086), (0.986, 0.053), (0.957, 0.015),
                            (0.935, -0.026), (0.919, -0.070), (0.909, -0.115), (0.901, -0.161), (0.8985, -0.190),
                            (0.897, -0.207), (0.896, -0.25), (0.896, -0.284)]),
    # The side skirt's lower edge, PLACED 1 cm above the body's lower edge, where the skirt rolls in under the car,
    # between the arches' openings (both run on down to it).
    'sill_low': ('side', [(-0.981, -0.284), (-0.9, -0.284), (-0.5, -0.284), (0.0, -0.284), (0.5, -0.284),
                          (0.896, -0.284)]),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The door mirror and the black foot it stands on, in the front corner of the door's glass.
    'mirror': ('side', [(0.31, 0.385), (0.60, 0.385), (0.60, 0.44), (0.49, 0.57), (0.31, 0.57), (0.31, 0.385)]),
    # The door's handle, a flap that stands 9 mm proud at its foot over a slot 14 mm deep, and the lock under its
    # rear end, seen from the side: the handle is built separately below.
    'handle': ('side', [(-0.50, 0.255), (-0.33, 0.255), (-0.33, 0.33), (-0.50, 0.33), (-0.50, 0.255)]),
    'lock': ('side', [(-0.505, 0.21), (-0.455, 0.21), (-0.455, 0.255), (-0.505, 0.255), (-0.505, 0.21)]),
    # The aerial's foot in the middle of the roof's front, and the round badge on the boot lid's rear face with the
    # lock's button under it, on the brink of the plate's recess.
    'aerial': ('top', [(-0.01, -0.10), (0.05, -0.10), (0.05, 0.01), (-0.01, 0.01), (-0.01, -0.10)]),
    'badge': ('rear', [(-0.06, 0.30), (0.06, 0.30), (0.06, 0.47), (-0.06, 0.47), (-0.06, 0.30)]),
    # The rail along the boot lid's side, seen from above: laid on the lid afterwards as a bar of its own section.
    'rail': ('top', [(0.655, -1.775), (0.705, -1.775), (0.705, -2.30), (0.640, -2.30), (0.640, -2.0), (0.655, -1.95),
                     (0.655, -1.775)]),
    # The kidney grille in the middle of the band, which stands 4 cm proud of it, and the front number plate.
    'kidney': ('front', [(-0.01, 0.03), (0.16, 0.03), (0.16, 0.235), (-0.01, 0.235), (-0.01, 0.03)]),
    'front_plate': (FRONT_VIEW, [(-0.02, -0.140), (0.270, -0.140), (0.270, -0.006), (-0.02, -0.006), (-0.02, -0.140)]),
    # The groove of the black strip round the rear bumper, which comes down along the flank.
    'rear_strip': (REAR_VIEW, [(-1.32, -0.012), (-1.10, -0.008), (-0.90, 0.002), (-0.70, 0.012), (0.70, 0.012),
                               (0.90, 0.002), (1.10, -0.008), (1.32, -0.012), (1.32, 0.018), (1.10, 0.024),
                               (0.90, 0.034), (0.70, 0.044), (-0.70, 0.044), (-0.90, 0.034), (-1.10, 0.024),
                               (-1.32, 0.018), (-1.32, -0.012)]),
    # Round the exhaust's cut-out in the rear bumper's apron, on the car's left side only.
    'exhaust_cut': (REAR_VIEW, [(0.325, -0.215), (0.575, -0.215), (0.575, -0.09), (0.325, -0.09), (0.325, -0.215)]),
    # The towing eye's opening in the apron, on the right side only: 12 cm wide and 10 cm deep in the source, and
    # cast shut, as it is with its cover on.
    'tow_cover': (REAR_VIEW, [(-0.41, -0.15), (-0.58, -0.15), (-0.58, -0.06), (-0.41, -0.06), (-0.41, -0.15)]),
    # The wipers along the windscreen's foot, seen from above.
    'wipers': ('top', [(-0.01, 0.66), (0.72, 0.66), (0.72, 0.72), (0.45, 0.80), (-0.01, 0.82), (-0.01, 0.66)]),
}
# The lines that are straight or evenly curved on the car, and how far each may leave its measured points to be so
# (cast.py's seam(fair=)): the belt and the edges of the windows.
FAIR = dict.fromkeys(['belt', 'cant_rail', 'door_post', 'screen_upper', 'screen_lower', 'roof_rear', 'rscreen_side',
                      'rscreen_low'], 0.003)

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The same without the rear wing's blade and its ends (every triangle wholly above y = 0.52 behind z = -1.97): what
# lies under them is cast and measured from this one.
deck = Source.__new__(Source)
deck.co = source.co
_wing = (source.co[:, 2] > 0.52) & (source.co[:, 1] > 1.97) & (np.abs(source.co[:, 0]) < 0.72)
deck.tris = source.tris[~_wing[source.tris].all(axis=1)]
deck.tree = BVHTree.FromPolygons(deck.co.tolist(), deck.tris.tolist())

# A seam's points follow it within a millimetre (blender/soraTurbo/cast_body.py says why).

class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm (as the
    Arashi's): the bumpers are cast from it. Neither side has a detail the other lacks, and taking the lower side
    where they differ most crumples the surface into patches."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        other = self.height(view, uv * [-1, 1], side)  # a bumper's views all have the car's middle in them
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


class Own(Source):
    """A source whose height is each side's own: for the rear bumper's apron and lip, whose left half has a cut-out
    for the tail pipes and whose right half has the towing eye's cover. The lower of the two sides would give both
    halves the cut-out."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        return self.height(view, uv, side)


SEAM = 0.001
seams = {name: seam(deck, line[0], line[1], corners=len(line) > 2, tolerance=SEAM, fair=FAIR.get(name))
         for name, line in MEASURED.items()}
seams.update({name: seam(deck, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
seams['arch_rear_low_right'] = seam(deck, 'side', MEASURED['arch_rear_low'][1], side=-1, tolerance=SEAM)
# The seams of the rear bumper's apron and lip have each side's own height, as those panels have: the exhaust's
# cut-out is on the left only, and with the lower of the two sides the right had a bite as deep in its lower edge.
for name in ('rstrip_full', 'hollow_left', 'hollow_right', 'notch_top', 'notch_left', 'notch_right', 'rear_low_left',
             'rear_low_right'):
    seams[name] = seam(Own(deck), *MEASURED[name][:2], corners=len(MEASURED[name]) > 2, tolerance=SEAM,
                       fair=FAIR.get(name))
MEASURED.update(WITHOUT)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from the middle of its rear edge out, forwards along its shut line
# on the wing, back along its front edge over the lamps and the grille, and down the middle.
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', ('bonnet_front', 0.0, 0.02), [(0.0, 2.02), (0.0, 0.86)]], mirror=True, limit=1100,
             picture=picture('bonnet'))
# A door, seen from the side, in three pieces: its skin from the sill's line to the belt; the black frame round its
# window, from the belt up the A-pillar's edge, back under the roof's and down the door's own line on the post
# between the windows, with the window as an opening; and the glass in it, one even sheet.
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', '-belt', '-door_rear'],
              pair=True, without=['handle', 'lock'], limit=800, picture=picture('door'))
made += panel(source, seams, 'body_door', 'black', 'side', ['belt', 'cant_rail', '-door_post'], pair=True,
              openings=[['door_glass']], without=['mirror'], limit=300)
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=160)
# A front wing, unrolled round an axis inside it: from the door's shut line round the foot of the A-pillar, along
# the bonnet's shut line to its front end, out along the brink over the lamps and down it on the flank, back along the bumper's seam and over
# the arch, whose lip it ends on with a black edge rolled in.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', '-bonnet_front', '-wing_front', 'bumper_top', '~arch_front',
               '-sill'],
              pair=True, sunk=0.02, limit=700, picture=picture('wing'))
# The windscreen, seen from above: its left half, one even sheet (a polynomial of order 3) that runs on under the
# wipers.
made += panel(source, seams, 'body_screen', 'glass', 'top',
              ['screen_upper', '-screen_lower', [(0.0, 0.80), (0.0, 0.20)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=300)
# The roof with the A-pillars, seen from above: its left half, from the middle of its rear edge forwards to the
# windscreen, round the screen's corner and down its side to the pillar's foot, back up the pillar's outer edge
# and along the roof's over both side windows, and across the top of the C-pillar to the rear screen.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.30), (0.0, 0.26)], '~screen_upper', '-pillar_foot', 'cant_rail', 'cpillar_top', '-roof_rear'],
              mirror=True, without=['aerial'], tolerance=0.002, limit=900, picture=picture('roof'))
# The cowl between the bonnet and the windscreen, seen from above: black, cast under the wipers, which lie
# differently on the car's two sides (the lower side is taken).
made += panel(source, seams, 'body_cowl', 'black', 'top',
              ['bonnet_rear', '-bonnet_side', '-screen_lower', [(0.0, 0.74), (0.0, 0.90)]], mirror=True, limit=400)
# The rear screen, seen from above.
made += panel(source, seams, 'body_backlight', 'glass', 'top',
              ['roof_rear', 'rscreen_side', 'rscreen_low', [(0.0, -1.90), (0.0, -1.24)]], mirror=True, rolled=False,
              order=3, limit=240)
# A quarter panel: from the door's rear shut line back along the belt and up the front edge of the C-pillar, over
# the pillar and down the rear screen's side, back along the boot lid's seam to the rear corner and down it to the
# tail lamp, round the lamp's end, down to the bumper and forwards along it to the arch, over the arch and along
# the sill. The quarter window's black frame and its glass are in the same part, seen from the side.
made += panel(deck, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear', '-belt', '-qframe_rear', 'cpillar_top', '~rscreen_side', 'boot_side', 'lid_corner',
               'lamp_top', 'lamp_out', '-lamp_low', 'rear_vert', 'rear_bumper_top', '~arch_rear', 'sill'],
              pair=True, sunk=0.02, limit=1000, picture=picture('quarter'))
made += panel(source, seams, 'body_quarter', 'black', 'side', ['belt', 'door_post', 'cant_rail', 'qframe_rear'],
              pair=True, openings=[['quarter_glass']], limit=300)
made += panel(source, seams, 'body_quarter', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False, order=3,
              limit=100)
# The boot lid. Its top, seen from above, without the wing over it: from the rear screen back to the brink of its
# rear face, where its edge goes 12 mm down to that face's own, and out to its side seam; the rail along its side
# is laid on it afterwards.
made += panel(deck, seams, 'body_bootlid', 'paint', 'top',
              ['~-rscreen_low', 'boot_side', ('-lid_fold', 0.0, 0.012), [(0.0, -2.36), (0.0, -1.85)]], mirror=True,
              without=['rail'], limit=500, picture=picture('bootlid'))
# Its rear face, seen from behind, in the same part: from its upper edge down the car's corner to the tail lamp,
# in along the lamp's upper edge and along the upper brink of the number plate's recess, where its edge goes 6.5 cm
# in to the recess's floor.
made += panel(deck, seams, 'body_bootlid', 'paint', 'rear',
              [('lid_fold', 0.0, 0.0), 'lid_corner', '-lamp_top', ('-recess_top', 0.002, 0.065),
               [(0.0, 0.30), (0.0, 0.50)]], mirror=True, without=['badge'], limit=300)
# The floor of the recess, in the same part: flat, at the depth the source has round the number plate.
made += panel(deck, seams, 'body_bootlid', 'paint', 'rear',
              ['recess_top', 'lamp_in', '-recess_low', [(0.0, 0.10), (0.0, 0.35)]], mirror=True, rolled=False,
              order=1, lowest=True, limit=40)
# The panel under the recess and the tail lamps, over the bumper, seen from behind: its edge along the recess's
# lower brink goes 2 cm in.
made += panel(deck, seams, 'body_rear', 'paint', REAR_VIEW,
              [('recess_low', 0.002, 0.02), 'lamp_low', 'rear_vert', '-rear_bumper_top', [(0.0, 0.07), (0.0, 0.14)]],
              mirror=True, limit=200)


# The red E30 reference (REC14995-11_23 and _4): a black surround, amber round the
# corner, three red fields and a clear reversing pane beside the number plate.
def rear_lamps():
    # Coordinates in mm on the unrolled rear corner. Narrow columns at
    # the lens joints form the dividers. Only the centre red pane lights.
    # REC14995-11_23: the white pane is narrower than either adjoining
    # red pane. The amber starts just before the turn around the corner.
    cuts = [380, 493, 602, 684]
    columns = [302, 307, 311, 317] + [x + d for x in cuts for d in (-1, 1)]
    columns += [695, 707, 718, 730, 741, 750, 755, 758]
    levels = [0, 5, 9, 15, 40, 72, 75, 78, 81, 120, 138, 144, 148, 153]
    tilts = [-0.5, -0.4, -0.22, -0.08, -0.08, -0.08, 0.10, -0.15, -0.06, -0.06, -0.06, 0.12, 0.32, 0.45]
    colours = ['reverse', 'reflector', 'tail', 'reflector', 'amber']
    uv, depth, groups = [], [], {}
    n = len(columns)
    for j, v in enumerate(levels):
        t = v / 153
        for i, u in enumerate(columns):
            wrap = max(0, (u - 695) / 62)
            s = u - wrap * np.interp(v, [0, 14, 75, 115, 139, 153], [5, 0, 1, 4, 10, 21])
            base = 170 - 3 * (u - 303) / 454
            edge = min(u - 302, 758 - u, v, 153 - v)
            joint = min(abs(u - x) for x in cuts)
            # Radiused gasket, convex glass and a moulded horizontal flute.
            h = 75 - 0.066 * (min(u, 695) - 303) + (11 - 8 * wrap) * t
            h += 5 * wrap + 3 * (1 - (2 * t - 1)**2)
            h += np.interp(edge, [0, 4, 8, 14], [-1, 3, 5, 7])
            h -= 1.0 * (joint == 1) + 0.8 * (v in (75, 78))
            uv.append((s, base + v))
            depth.append(h)
            if not i or not j:
                continue
            mid = (columns[i - 1] + u) / 2
            colour = colours[sum(mid > x for x in cuts)]
            if i in (1, n - 1) or j in (1, len(levels) - 1):
                colour = 'black'
            elif mid in cuts:
                colour = 'smoked'
            k = j * n + i
            groups.setdefault(colour, []).extend([(k - n - 1, k - 1, k), (k - n - 1, k, k - n)])
    lift, _, facing = frame(REAR_VIEW)
    points = lift(np.array(uv) / 1000, np.array(depth) / 1000)
    # Shade the broad panes independently of the steep steps at the joints.
    # Each row has a vertical slope, including both sides of the centre flute.
    normals = facing(np.array(uv) / 1000)
    for k, (s, _) in enumerate(uv):
        j = k // n
        if s <= 695:
            normals[k, :2] = (0.066, 1)
        normals[k, 2] = tilts[j]
    # Tuck the upper seal behind the boot lip. At the inboard end the
    # lens sits slightly below the lip, visible looking up past reverse.
    # The straight backing extends past the inboard corner and down
    # behind the lens, following the slope of the number plate recess.
    first = len(points)
    backing = np.array([(296, 2297, 315), (296, 2296, 329),
                        (422, 2288, 314), (422, 2287, 328)]) / 1000
    points = np.vstack((points, backing))
    normals = np.vstack((normals, np.tile((0.071, 1, 0.071), (4, 1))))
    groups['black'].extend([(first, first + 1, first + 3), (first, first + 3, first + 2)])
    normals /= np.linalg.norm(normals, axis=1)[:, None]
    for side, sign in [('L', 1), ('R', -1)]:
        flip = [sign, 1, 1]
        panels = [(faces if sign == 1 else [f[::-1] for f in faces], colour, False)
                  for colour, faces in groups.items()]
        lamp = built('taillight_' + side, points * flip, panels, [], np.zeros(len(points), bool), True, normals * flip)
        lamp['joins'] = 0


rear_lamps()

# The grille's band between the bonnet's lip, the wings' front ends and the painted strip under the lamps, seen
# from the front: its left half, one even black surface (order 2) through the bars, the gaps between them and the
# lamps' rims, with an opening for each headlamp, whose edge goes 35 mm in to the lens.
made += panel(source, seams, 'body_grille', 'black', 'front',
              [[(0.0, 0.03), (0.0, 0.23)], 'grille_top', 'grille_end', '-grille_low'], mirror=True,
              openings=[['lamp_inner_hole'], ['lamp_outer_hole']], without=['kidney'], order=2, sunk=0.035,
              joins=False, limit=160)
# The headlamps, two round lenses a side in one part: each an even dome (order 2) in its opening.
for lens in ('lamp_inner', 'lamp_outer'):
    made += panel(source, seams, 'headlight', 'lens', 'front', [lens], pair=True, rolled=False, order=2,
                  joins=False, limit=56)
# The front bumper, unrolled round the front corner, in two pieces. Its upper face with the painted strip under
# the lamps, as the source has them: from the grille's lower edge, where its edge goes 2 cm in, down the wing's
# front end and back along the wing's lower seam to the arch's lip, and forwards along the upper edge of the
# bumper's face.
made += panel(Even(source), seams, 'body_bumper_front', 'paint', FRONT_VIEW,
              [('grille_low', 0.0, 0.02), '-wing_front', 'bumper_top', ('arch_front_low', 0.002, 0.025), '-bar_top',
               [(0.0, -0.02), (0.0, 0.05)]], mirror=True, detail=0.002, limit=400, picture=picture('bumper_top'))
# Its face, from there down to its lower edge: one section swept round the corner, with an opening for the
# indicator (cast as it is, the sunk panels in it and the number plate's plinth made it lumpy).
made += panel(Even(source), seams, 'body_bumper_front', 'paint', FRONT_VIEW,
              ['bar_top', ('arch_front_low', 0.002, 0.025), '-bumper_low', [(0.0, -0.13), (0.0, -0.01)]], mirror=True,
              openings=[['blinker_hole']], without=['front_plate', 'blinker_hole'], swept='path', even=0.06,
              sunk=0.03, limit=500, picture=picture('bumper_front'))
made += panel(source, seams, 'blinker', 'amber', FRONT_VIEW, ['blinker_hole'], pair=True, rolled=False, order=1,
              joins=False, limit=10)
# The valance under it, with the bumper's underside: down to where its lip turns in under the car, round the
# corner to the arch's lip, with the fog lamp's opening and the air slots', whose edges go 5 cm in, black.
made += panel(Even(source), seams, 'body_valance', 'paint', FRONT_VIEW,
              ['bumper_low', ('arch_front_low', 0.002, 0.025), ('-valance_low', 0.0, 0.02),
               [(0.0, -0.32), (0.0, -0.26)], '~slot_low_mid', [(0.0, -0.24), (0.0, -0.18)], '~slot_high_mid',
               [(0.0, -0.16), (0.0, -0.11)]], mirror=True,
              openings=[['~foglamp_hole'], ['~slot_high'], ['~slot_low']], without=['front_plate'], sunk=0.05,
              limit=700, picture=picture('valance'))
# The fog lamp is not lit: a photograph with the headlamps on has it dark (the user, 2026-12-13).
made += panel(source, seams, 'foglight', 'reverse', FRONT_VIEW, ['foglamp_hole'], pair=True, rolled=False, order=1,
              joins=False, limit=10)
# What shows through the slots: one flat black face 5 cm behind the valance's.
made += panel(source, seams, 'body_intake', 'black', FRONT_VIEW,
              ['intake', [(0.0, -0.14), (0.0, -0.28)]], mirror=True,
              order=1, lowest=True, rolled=False, joins=False, limit=10)
# The rear bumper, unrolled round the rear corner, in two pieces as the front one: its upper face, from the panel
# over it and the quarter panel's lower seam down to the upper edge of its face; and its face with the apron under
# it, down to the lip it ends in, as the source has it but for the groove of its black strip, which is laid on it
# afterwards, and the exhaust's cut-out. (One section swept round the corner, as the front bumper's, came out
# mottled: this bumper comes down 3 cm along the flank, and its lip 5.)
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['rear_bumper_top', ('arch_rear_low', 0.002, 0.025), '-rbar_top', [(0.0, 0.05), (0.0, 0.10)]], mirror=True,
              detail=0.002, limit=400, picture=picture('bumper_rear_top'))
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rbar_top', ('arch_rear_low', 0.002, 0.025), '-rstrip', [(0.0, 0.01), (0.0, 0.07)]], mirror=True,
              without=['rear_strip'], detail=0.002, limit=300, picture=picture('bumper_rear_bar'))
made += panel(Own(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['rstrip_full', ('arch_rear_low', 0.002, 0.025), '=hollow_left', '~notch_top', '=hollow_right',
               ('-arch_rear_low_right', 0.002, 0.025)],
              without=['exhaust_cut', 'tow_cover', 'rear_strip'], sunk=0.03, detail=0.002, tolerance=0.002, limit=500,
              picture=picture('bumper_rear'))
made += panel(Own(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['=-hollow_left', ('arch_rear_low', 0.002, 0.025), ('rear_low_left', 0.0, 0.02), '~notch_left'],
              without=['exhaust_cut'], sunk=0.03, detail=0.002, limit=120)
made += panel(Own(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['=-hollow_right', '~notch_right', ('rear_low_right', 0.0, 0.02), ('-arch_rear_low_right', 0.002, 0.025)],
              without=['exhaust_cut'], sunk=0.03, detail=0.002, limit=240)
# A side skirt, seen from the side: from the sill's line under the doors down to where it rolls in under the car,
# between the lips round the arches' openings, where its edge goes 25 mm in. One section swept along the car.
made += panel(source, seams, 'body_sill', 'paint', 'side',
              ['sill', ('arch_front', 0.002, 0.025), '-sill_low', ('-arch_rear', 0.002, 0.025)], pair=True,
              swept='curved', limit=200)
joined(made)

# Where three panels meet, their rolled edges' ends are put in one place: the door's rear lower corner on the
# skirt, the quarter's on the skirt at the arch, the foot of the A-pillar, the top of the C-pillar, the boot lid's
# front corner, the rear panel's end over the bumper (two places) and the front bumper's top under the grille's end.
for point in ((0.800, -0.172, -0.492), (0.836, -0.176, -0.953), (0.786, 0.350, 0.640), (0.576, 0.858, -1.047),
              (0.692, 0.494, -1.783), (0.717, 0.093, -2.254), (0.739, 0.085, -2.250), (0.706, 0.030, 1.852)):
    met(made, point)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow, parts that stand free and are measured as sections (the wing, the mirrors), the wheel, which
# is measured in its own way, and the car's underside. All of it but the wing, the mirrors and the boot lid's rails
# is marked as standing off the source, and blender/cast_check.py measures only its mesh.
# The screens' glass lies 4 mm lower than the roof and the pillars round it, by the height of the rubber moulding
# that sits on its edge against them (as the Sora's, where the user asked for it).
sunk(('body_screen', 'body_backlight'))
tree = rested(dict.fromkeys(o for o in made if o.name.startswith('body')))
parts = {}


def put(name, colour, points, faces, sharp=(), measured=False):
    """Adds triangles to the part `name`: in `colour`, or, with no colour, `faces` as triangles by colour.
    `measured` is for a shape whose points are measured on the source: the check then holds it to the source."""
    kept, by_colour, edges = parts.setdefault(name, ([], {}, []))
    first = sum(len(p) for p, _ in kept)
    kept.append((np.asarray(points, float), measured))
    for shade, group in (faces.items() if colour is None else [(colour, faces)]):
        by_colour.setdefault((shade, measured), []).extend(tuple(int(i) + first for i in f) for f in group)
    edges.extend((int(a) + first, int(b) + first) for a, b in sharp)


def blender(points):
    """Car points (x left, y up, z forward) as Blender's."""
    p = np.atleast_2d(np.asarray(points, float))
    return np.column_stack([p[:, 0], -p[:, 2], p[:, 1]])


CAR = np.column_stack([source.co[:, 0], source.co[:, 2], -source.co[:, 1]])  # the source's points as car (x, y, z)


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


def ring(point, normal, low, high, count):
    """The loop of such a cut whose middle lies between the car points `low` and `high`, as `count` points evenly
    along it: turning the same way round the normal every time and starting from its foremost point, so that the
    rings of a row of cuts match point for point."""
    normal = np.asarray(normal, float)
    inside = [r for r in loops(point, normal) if np.all(r.mean(axis=0) >= low) and np.all(r.mean(axis=0) <= high)]
    assert inside, f'the source has no loop of its own in the cut at {point} there'
    r = max(inside, key=len)
    if np.cross(r, np.roll(r, -1, axis=0)).sum(axis=0) @ normal < 0:
        r = r[::-1]
    r = np.roll(r, -int(r[:, 2].argmax()), axis=0)
    r = np.vstack([r, r[:1]])
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(r, axis=0), axis=1))])
    return np.stack([np.interp(np.linspace(0, d[-1], count, endpoint=False), d, r[:, i]) for i in range(3)], axis=1)


# The rear wing, a loose part: a blade across the car that turns down at each end into a fin on the boot lid's rail.
# A skin over sections of the source, each a loop of its own in its cut: level through the left fin from its foot
# (the lowest once more 5 cm further down, into the rail), then turned in steps of 10 degrees about a line
# along the car in the corner where the fin meets the blade, upright across the blade to the car's middle, and the
# same mirrored down the right fin.
CORNER, FAR = np.array([0.58, 0.56, 0.0]), ((0.40, 0.50, -2.36), (0.72, 0.62, -1.95))
hoop = [ring((0, y, 0), (0, 1, 0), *FAR, 32) for y in (0.52, 0.54)]
hoop = [hoop[0] - [0, 0.05, 0]] + hoop
hoop += [ring(CORNER, (-np.sin(a), np.cos(a), 0), *FAR, 32) for a in np.radians(np.arange(0, 91, 10))]
hoop += [ring((x, 0, 0), (-1, 0, 0), (x - 0.01, 0.55, -2.37), (x + 0.01, 0.62, -2.10), 32) for x in (0.40, 0.20, 0.0)]
# Fair the bend without moving either mounting foot or the flat blade.
bend = np.array(hoop[2:13])
hoop[3:12] = (bend[:-2] + 4 * bend[1:-1] + bend[2:]) / 6
hoop += [r * [-1, 1, 1] for r in hoop[-2::-1]]
points, bands, ends = skinned(blender(np.concatenate(hoop)).reshape(len(hoop), -1, 3))
put('wing', 'paint', points, [f for band in bands for f in band] + ends, measured=True)

# The rail along each side of the boot lid, which the wing's fin stands on: the lid is cast without it (the lid's
# top, seen from above, would get its inner side as a cliff), and it is put on as a plain shape: the section the
# source has ahead of the fin (at z = -1.90: its two feet, 5 mm under the lid and the ledge beside it, its two
# shoulders and its crest), at that height over the lid as cast, from the rear screen's corner to the lid's end.
RAIL_X, RAIL_Z = (0.659, 0.664, 0.674, 0.686, 0.701), np.linspace(-1.78, -2.27, 15)


def lid(z):
    """The boot lid's height as cast, beside the rail."""
    y = tree.ray_cast(Vector((0.64, -z, 3)), Vector((0, 0, -1)))[0].z
    assert y > 0.4, f'no boot lid under the rail at z = {z}'  # past the lid's end the ray falls on the bumper
    return y


section = deck.height('top', np.array([(x, -1.90) for x in RAIL_X])) - lid(-1.90)
section[[0, 4]] -= 0.005
for side in (1, -1):
    # Ramp the rail up from the glass seal instead of ending in a square step.
    height = np.interp(RAIL_Z, [-2.27, -2.23, -1.92, -1.85, -1.78], [0.72, 1, 1, 0.62, 0.08])
    points = blender([(side * x, lid(z) + min(h, h * scale), z)
                      for z, scale in zip(RAIL_Z, height) for x, h in zip(RAIL_X, section)])
    faces = [(5 * k + j, 5 * k + j + 1, 5 * k + j + 6, 5 * k + j + 5) for k in range(len(RAIL_Z) - 1) for j in range(4)]
    # Wind the curved strip by section order. A common interior point
    # can lie outside the tapered end and turn a flank inside out.
    faces += [(4, 3, 2, 1, 0), tuple(range(len(points) - 5, len(points)))]
    triangles = [(f[0], f[i], f[i+1]) for f in faces for i in range(1, len(f) - 1)]
    put('body_bootlid', 'paint', points, triangles if side > 0 else [t[::-1] for t in triangles])

def rounded(w, h, radius, steps=4):
    """Rounded rectangle in mm, counterclockwise, starting on the right."""
    return [(sx * (w - radius) + radius * math.cos(t), sy * (h - radius) + radius * math.sin(t))
            for k, (sx, sy) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1)))
            for t in np.linspace(k * math.pi / 2, (k + 1) * math.pi / 2, steps)]


def surround(name, rows, colours, reverse=False):
    """Join nested outlines in car coordinates. Last colour caps the centre."""
    n = len(rows[0])
    points = np.vstack(rows)
    groups = {}
    for k, colour in enumerate(colours[:-1]):
        for i in range(n):
            a, b = k * n + i, k * n + (i + 1) % n
            groups.setdefault(colour, []).extend([(a, b, b+n), (a, b+n, a+n)])
    start = len(points) - n
    centre = len(points)
    points = np.vstack([points, points[start:].mean(axis=0)])
    groups.setdefault(colours[-1], []).extend((start+i, start+(i+1) % n, centre) for i in range(n))
    if reverse:
        groups = {c: [f[::-1] for f in faces] for c, faces in groups.items()}
    put(name, None, blender(points / 1000), groups)


# The mirror face sweeps rearwards 64 mm across its width. Carry the
# tilt through the shell, rolled perimeter and inset glass.
for side, tag in ((1, '_L'), (-1, '_R')):
    def shell(w, h, radius, depth):
        return [(side * (878 + u), 480 + v + 0.13*u, 374 - 0.4*u + depth)
                for u, v in rounded(w, h, radius, 6)]

    # Both sides of the housing share the broadest section.
    rim_row = shell(84, 65, 24, 21)
    surround('mirror' + tag, [rim_row, shell(82, 63, 23, 41), shell(74, 56, 20, 58),
                              shell(57, 42, 18, 68), shell(34, 24, 14, 72)],
             ['paint'] * 5, side < 0)
    surround('mirror' + tag, [rim_row, shell(82, 63, 22, 6), shell(78, 59, 20, 0),
                              shell(71, 52, 16, 0), shell(69, 50, 15, 6)],
             ['paint', 'paint', 'dark', 'black', 'glass'], side > 0)
    # Taper the original triangular door mount into the housing.
    mount = [[(side*x, 446 + v, 481 + u - (x - 760)*0.78) for u, v in rounded(w, h, r)]
             for x, w, h, r in [(757, 64, 54, 15), (777, 51, 42, 14), (794, 25, 23, 10), (827, 19, 17, 8)]]
    points, bands, _ = skinned(blender(np.vstack(mount) / 1000).reshape(len(mount), -1, 3))
    # Cap the mount at the glass with a fan from its centre.
    n = len(mount[0])
    cap = [(i, len(points), (i + 1) % n) for i in range(n)]
    if bands[0][0][0] != 0:
        cap = [f[::-1] for f in cap]
    put('mirror' + tag, 'paint', np.vstack([points, points[:n].mean(axis=0)]),
        [f for band in bands for f in band] + cap)

    # Sample the door skin under the bezel. The flap projects above a
    # dark finger recess, without cutting the door or moving its seams.
    def grip(w, h, radius, depth, offset=0):
        points = []
        for u, v in rounded(w, h, radius):
            y, z = 296 + v + offset, -415 + u
            hit = tree.ray_cast(Vector((side * 2, -z / 1000, y / 1000)), Vector((-side, 0, 0)))[0]
            points.append((hit.x * 1000 + side * depth, y, z))
        # Keep the grip planar even where the underlying door curves.
        row = np.array(points)
        plane = np.column_stack([row[:, 1:], np.ones(len(row))])
        row[:, 0] = plane @ np.linalg.lstsq(plane, row[:, 0], rcond=None)[0]
        return row

    surround('body_door' + tag, [grip(73, 25, 8, -3), grip(72, 24, 8, 4),
                                 grip(67, 20, 6, 6), grip(62, 16, 5, 2)],
             ['black', 'dark', 'black', 'black'], side > 0)
    surround('body_door' + tag, [grip(64, 13, 5, 3, 8), grip(63, 12, 5, 11, 8),
                                 grip(59, 9, 4, 14, 8)],
             ['black', 'dark', 'dark'], side > 0)


def across_car(name, colour, view, line, bar):
    """A bar across the car, laid along the left half of its line and mirrored."""
    points, faces, edges = laid(tree, view, line, *bar)
    put(name, colour, points, faces, edges)
    put(name, colour, points * [-1, 1, 1], [f[::-1] for f in faces], edges)


# The black mouldings round the windscreen and the rear screen: a band on the glass along its edge, 18 mm wide,
# against the roof and the pillars and level with them, with its foot 7 mm in under the panel (as the Sora's, where
# the user asked for them so: none along the windscreen's foot, where the glass goes down behind the bonnet's
# edge). Laid along the left half of the edge, from the car's middle and back to it, and mirrored.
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
    put(name, 'black', points, faces, ends)
    put(name, 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
# The wipers, seen from above, where the source has them: both point to the car's right, from pivots at the
# screen's foot. Each is a thin arm with a wider, lower blade along its outer three fifths.
for pivot, tip in (((0.07, 0.868), (-0.655, 0.687)), ((0.54, 0.812), (-0.09, 0.805))):
    pivot, tip = np.array(pivot), np.array(tip)
    # The arm ends at the carrier, leaving the blade free on both sides.
    delta = tip - pivot
    joint = pivot + 0.70 * delta
    base = pivot + 0.4 * delta
    put('wipers', 'black', *laid(tree, 'top', [base, tip], (-0.006, 0.006), 0.012))
    put('wipers', 'dark', *laid(tree, 'top', [base + 0.05*delta, tip - 0.05*delta],
                                (-0.004, 0.004), 0.019, sink=-0.009))
    put('wipers', 'black', *laid(tree, 'top', [joint - 0.03*delta, joint + 0.03*delta],
                                 (-0.009, 0.009), 0.029))

    def arm_point(uv, lift):
        hit = tree.ray_cast(Vector((uv[0], -uv[1], 2)), Vector((0, 0, -1)))[0]
        return np.array(hit) + [0, 0, lift]

    elbow = pivot + delta * 0.26 + [0, -0.024]
    put('wipers', 'black', *rod(arm_point(pivot, -0.004), arm_point(pivot, 0.034), 0.013, 12))
    put('wipers', 'dark', *rod(arm_point(pivot, 0.026), arm_point(elbow, 0.036), 0.006, 8))
    put('wipers', 'dark', *rod(arm_point(elbow, 0.036), arm_point(joint, 0.025), 0.005, 8))

# The black face behind the valance's air slots is as large as the slots need seen from the front. Seen from below
# one looked past its edge into the car: a black plate at its depth carries it on, 30 cm to either side of the
# car's middle and from the valance's lower edge up behind the bumper.
_lift, _flat, _ = frame(FRONT_VIEW, 1)
deep = float(np.mean(_flat(np.array([v.co for v in bpy.data.objects['body_intake'].data.vertices]))[1])) - 0.002
points = _lift(np.array([(-0.30, -0.33), (0.30, -0.33), (0.30, -0.06), (-0.30, -0.06)]), deep)
put('body_intake', 'black', points, solid(points, [(0, 1, 2, 3)], blender((0, -0.2, 1.0))[0]))


def row(name, view, line, reach=0.03):
    """A part's rim along a seam, in a view: its height at each of the seam's points."""
    flat = frame(view, 1)[1]
    part = bpy.data.objects[name]
    uv, h = flat(np.array([part.matrix_world @ v.co for v in part.data.vertices]))
    out = []
    for p in line:
        far = np.linalg.norm(uv - p, axis=1)
        assert far.min() < reach, f"{name} has no points along the seam"
        out.append(h[far < far.min() + 0.002].max())
    return np.array(out)


# The front bumper's underside. The source has it as a shelf from the lower edge of the bumper's face in to the
# valance, 2 cm deep in the car's middle and 8 cm over the fog lamps, seen edge-on in the view both are cast in:
# neither panel has it, and from below one looked between them into the car. A painted ribbon from the one's rim
# to the other's is that shelf.
line = _flat(seams['bumper_low'])[0]
line = line[line[:, 0] > 0.0]
line = np.vstack([line[::-1] * [-1, 1], line])
outer, inner = row('body_bumper_front', FRONT_VIEW, line), row('body_valance', FRONT_VIEW, line)
shelf, n = np.vstack([_lift(line, outer), _lift(line, np.minimum(inner, outer))]), len(line)
put('body_bumper_front', 'paint', shelf,
    solid(shelf, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1) if min(outer[k] - inner[k], outer[k + 1] - inner[k + 1]) > 0.001],
          blender((0, 0.3, 1.5))[0]))
# The indicators' lenses lie deeper at their upper edges than the edges of their openings go in, so one saw over
# them from below: a black plate behind each, 2 cm larger all round.
for name in ('blinker_L', 'blinker_R'):
    uv, h = _flat(np.array([v.co for v in bpy.data.objects[name].data.vertices]))
    (u0, v0), (u1, v1) = uv.min(axis=0) - 0.02, uv.max(axis=0) + 0.02
    points = _lift(np.array([(u0, v0), (u1, v0), (u1, v1), (u0, v1)]), h.min() - 0.002)
    put('body_bumper_front', 'black', points, solid(points, [(0, 1, 2, 3)], blender((0, -0.05, 1.0))[0]))

    # Seat a convex lens in the bumper recess, following its rake.
    side = 1 if name.endswith('_L') else -1

    def lens(w, h, radius, depth):
        return [(side * (578 + u), -74 + v, 1964 - 0.23*u + 0.24*v + depth)
                for u, v in rounded(w, h, radius)]

    surround(name, [lens(81, 32, 10, -20), lens(79, 31, 10, -4),
                    lens(74, 27, 8, -2), lens(71, 24, 7, -4),
                    lens(66, 20, 6, 1), lens(58, 15, 5, 3)],
             ['black', 'dark', 'black', 'amber', 'amber', 'amber'], side < 0)


def grille_details():
    # Match the quadratic cast of the black backing. Work in front view,
    # millimetres, with depth measured out from the backing towards the viewer.
    band = bpy.data.objects['body_grille'].data
    points = np.array([v.co for v in band.vertices if v.co.x >= 0 and band.attributes['shade'].data[v.index].vector.length]) * 1000
    x, y, z = points.T
    fit = np.linalg.lstsq(np.stack([x*0 + 1, x, z, x*x, z*z, x*z], axis=1), -y, rcond=None)[0]

    def point(x, z, depth):
        a = abs(x)
        reach = np.dot([1, a, z, a*a, z*z, a*z], fit)
        return (x, -reach - depth, z)

    def skin(rows, colours, closed=False, mirror=False):
        n = len(rows[0])
        verts = np.array(rows).reshape(-1, 3) / 1000
        faces = {}
        for j, colour in enumerate(colours):
            for i in range(n if closed else n - 1):
                a, b = j * n + i, j * n + (i + 1) % n
                faces.setdefault(colour, []).extend([(a, b, b+n), (a, b+n, a+n)])
        put('body_grille', None, verts, faces)
        if mirror:
            put('body_grille', None, verts * [-1, 1, 1], {c: [f[::-1] for f in fs] for c, fs in faces.items()})

    def rib(a, b, level, vertical=False):
        if b - a < 4:
            return
        steps = np.linspace(a, b, 1 + math.ceil((b - a) / 85))
        depth = 14 if vertical else 9
        profile = [(-3, -2), (-2, depth), (1, depth), (3, depth - 3), (3, -2)]
        if vertical:
            profile = [(-3, -2), (-2, depth), (2, depth), (3, -2)]
        if vertical and level == 0:
            # Build half the middle blade so its bevels also mirror exactly.
            profile = [(-3, -2), (-2, depth), (0, depth)]
        rows = [[point(level - d, u, h) if vertical else point(u, level + d, h) for u in steps] for d, h in profile]
        colours = ['black', 'dark', 'black'] if vertical else ['black', 'dark', 'dark', 'black']
        skin(rows, colours[:len(profile)-1], mirror=True)

    # The horizontal blades finish inside the raised surrounds of the four lamps.
    lamps = [(424, 123, 81), (600, 121, 77)]
    for level in range(54, 199, 18):
        start = 180 if 65 <= level <= 191 else 0
        for cx, cz, r in lamps:
            dx = math.sqrt(max(0, r*r - (level - cz)**2))
            rib(start, cx - dx, level)
            start = cx + dx
        rib(start, 700 if level < 180 else 685, level)

    # Single chamfered centre frame with vertical blades.
    for x in range(0, 151, 25):
        rib(68, 188, x, True)

    def surround(d, depth):
        w = 182 - d
        return [point(x, z, depth) for x, z in
                [(0, 61 + d), (w - 16, 61 + d), (w - 6, 70 + d), (w, 181 - d),
                 (w - 10, 192 - d), (0, 192 - d)]]

    skin([surround(0, -2), surround(0, 17), surround(3, 21), surround(9, 21), surround(11, 17), surround(11, -2)],
         ['black', 'dark', 'chrome', 'dark', 'black'], mirror=True)

    for cx, cz, radius in lamps:
        rows = []
        for dr, depth in [(2, -2), (2, 8), (0, 12), (-3, 12), (-6, 8), (-6, -8)]:
            rows.append([point(cx + (radius + dr)*math.cos(t), cz + (radius + dr)*math.sin(t), depth)
                         for t in np.arange(48) * math.tau / 48])
        skin(rows, ['black', 'dark', 'dark', 'black', 'black'], closed=True, mirror=True)

    # Close sight lines through the lamp clearances behind the reflector bowls.
    skin([[point(x, z, -115) for x in (260, 400, 550, 690)] for z in (50, 205)], ['black'], mirror=True)

    # Follow the bonnet return up to the shared wing corner, then turn
    # down behind the wing. Keep the lip recessed so the shut line survives.
    lip = [(0, 238, 1952), (58, 237, 1952), (136, 234, 1950), (166, 228, 1948),
           (184, 227, 1947), (341, 224, 1932), (457, 220, 1913), (543, 216, 1896),
           (570, 210, 1890), (592, 209, 1887), (639, 206, 1876),
           (665, 216, 1878), (672, 213, 1876), (695, 202, 1867), (704, 197, 1863)]
    skin([[(x, -reach, 203 if x < 550 else 198 if x <= 639 else 180) for x, z, reach in lip],
          [(x, -reach, z) for x, z, reach in lip]], ['black'], mirror=True)

    # A continuous bottom rail bridges the gap above the painted bumper shelf.
    steps = np.linspace(0, 704, 17)
    skin([[point(x, z, h) for x in steps] for z, h in [(37, -20), (37, 6), (44, 6), (44, -3)]],
         ['black', 'black', 'dark'], mirror=True)


grille_details()


# The walls of the recess the rear number plate stands in. Its floor lies up to 6 cm in and the lid's edge along
# its upper brink is rolled in along the lid's own slope, not down to the floor: seen from below one looked past
# it into the car. A wall goes from each edge of the floor's rim straight out to the rim over it: the lid's, the
# rear panel's or the lamp's.
def recess_walls():
    flat = frame('rear', 1)[1]
    lid = bpy.data.objects['body_bootlid'].data
    loose = [value.value for value in lid.attributes['loose'].data]
    floor = [tuple(face.vertices) for face in lid.polygons if loose[face.index]]
    edges = [frozenset(edge) for face in floor for edge in zip(face, face[1:] + face[:1])]
    open_edges = [tuple(edge) for edge in set(edges) if edges.count(edge) == 1]
    ids = sorted({i for edge in open_edges for i in edge})
    at = np.array([v.co for v in lid.vertices])
    inside = sorted({i for face in floor for i in face})
    rims = np.vstack([np.delete(at, inside, axis=0)] + [np.array([v.co for v in bpy.data.objects[name].data.vertices])
                                                        for name in ('body_rear', 'taillight_L', 'taillight_R')])
    (uv, h), (rim_uv, rim_h), over = flat(at), flat(rims), {}
    for i in ids:
        beside = np.linalg.norm(rim_uv - uv[i], axis=1) < 0.008
        if beside.any() and rim_h[beside].max() > h[i] + 0.003:
            over[i] = rims[beside][rim_h[beside].argmax()]
    print(f"the recess's walls: {len(over)} of the {len(ids)} points of its floor's rim have a rim over them")
    assert len(over) > 0.8 * len(ids), "the recess's floor has no rim over it"
    order = sorted(over)
    points, n = np.vstack([at[order], [over[i] for i in order]]), len(order)
    walls = [(order.index(a), order.index(b), n + order.index(b), n + order.index(a))
             for a, b in open_edges if a in over and b in over]
    # Two adjacent floor points can meet the same corner on the rim.
    # The wall there ends in one triangle, not a quad with a zero-length edge.
    mm = np.rint(points * 1000).astype(int)
    faces = [f[::-1] for f in solid(points, walls, points.mean(axis=0)) if len({tuple(mm[i]) for i in f}) == 3]
    put('body_bootlid', 'paint', points, faces)


recess_walls()
# The bumpers' black rubbing strips, 18 mm high, where the source has them in its colours: on the front bumper's
# face from the number plate to the indicator and on round the flank to the arch, with an amber side marker in
# it; on the rear bumper in the groove between the bar and the apron, from the car's middle round to 5 cm short
# of the arch, with a red reflector in it on the flank.
STRIP = ((-0.009, 0.009), 0.004)
for colour, start, end in (('black', 0.269, 0.456), ('black', 0.636, 0.716), ('amber', 0.718, 0.845), ('black', 0.847, 0.877)):
    across_car('body_bumper_front', colour, FRONT_VIEW, [(start, -0.0455 if end < 0.5 else -0.049), (end, -0.0455 if end < 0.5 else -0.049)], STRIP)
for colour, start, end in (('black', 0.0, 0.905), ('reflector', 0.907, 1.078), ('black', 1.08, 1.245)):
    # Its path lies 6 mm over the groove's middle, on the bar: straight over the middle a ray falls between the
    # bar and the apron, which meet there, and finds nothing to lay it on.
    line = [(u, float(np.interp(u, *np.array(RSTRIP).T)) + 0.006) for u in sorted({start, end} | {u for u, _ in RSTRIP if start < u < end})]
    across_car('body_bumper_rear', colour, REAR_VIEW, line, ((-0.015, 0.003), STRIP[1]))
# The number plates, loose parts: blank plates (no text: the car is fictional), as large as the source's. The front
# one where the source's stands on the bumper's face, 3 cm proud of it; the rear one in the recess between the
# tail lamps, on the recess's floor as cast.
PLATE = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
EDGES = sorted({tuple(sorted((f[i], f[(i + 1) % 4]))) for f in PLATE for i in range(4)})  # a plate is flat: all sharp
for name, view, at, end, thick in (('plate_rear', 'rear', (0.0, 0.2235), -1, (-0.02, 0.006)), ('plate_front', 'front', (0.0, -0.072), 1, (-0.04, 0.0))):
    if end > 0:  # on the source's plate
        depth = float(np.nanmax(source.height(view, np.array([(x, at[1]) for x in (-0.12, 0.0, 0.12)]))))
    else:  # on the recess's floor as cast
        depth = max(-end * tree.ray_cast(Vector((x, end * -3, at[1])), Vector((0, end, 0)))[0].y for x in (-0.12, 0.0, 0.12))
    corners = blender([(x, y, end * (depth + out)) for out in thick for x in (-0.26, 0.26) for y in (at[1] - 0.0555, at[1] + 0.0555)])
    put(name, 'plate', corners, solid(corners, PLATE, corners.mean(axis=0)), EDGES)

# The wheel: the left front one, as the game takes it. WHEEL and REAR are the middles of the source's wheels as
# blender/cast_wheel.py gave them, where the wheel houses are hung and the rim is measured (the hub's middle is
# within 5 mm of it in a picture along the axle). The source's tyre is 25 cm wide and fills the arch; the wheel
# has the size the car this one is modelled on had, 205/55 R15 on a 15 x 7 rim, 0.607 m across, as a section
# (radius, x) turned round the axle from bead to bead. FRONT and BACK are where the game's physics puts the
# wheels, on that car's track (1.412 m and 1.424 m) with the tyres on the ground the source stands on: the wheel
# is moved there once its rim is built.
WHEEL, REAR, BEAD, TREAD = (0.7355, -0.184, 1.231), (0.7355, -0.176, -1.329), 0.1905, 0.3033
FRONT, BACK = (0.706, -0.498 + TREAD, 1.231), (0.712, -0.498 + TREAD, -1.329)
TYRE = [(BEAD, -0.089, 'rubber'), *tyre_section([(0.21, 0.098), (0.224, 0.101), (0.245, 0.1025)], TREAD),  # the Sora II's shoulder (blender/cast_tyre.py)
        (BEAD, 0.089, None)]
TYRE = [(r, WHEEL[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
tyre_cuts(put, blender, WHEEL, 0.1025, TREAD)

# The car's underside, laid out for rear-wheel drive with an in-line four over the front axle: a flat black floor
# 6 cm above the skirts' lower edge; over each wheel half a barrel 5 cm clear of the tyre, from a wall at
# |x| = 0.45 out to 0.80, which is inside the wings; under the floor the engine's sump with the gearbox behind it,
# a cross member, a propeller shaft down the middle to the rear differential, drive shafts to the rear hubs, lower
# arms, a fuel tank ahead of the rear axle and the exhaust down the left side to a silencer behind the left rear
# wheel. Nothing hangs lower than LOWEST, the skirts' lower edge, so none of it shows under the car from the side.
# It is closed all round, so that nobody sees in under the car or through it: the floor's ends reach out to the
# bumpers' lower edges, its sides down to the skirts', and the skirts' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.224, -0.284, 0.36, 0.45, 0.80
END = HOUSE * np.cos(np.radians(15))  # from an axle to where its barrel ends, level with the floor
AHEAD, BEHIND, BETWEEN = WHEEL[2] + END, REAR[2] - END, (WHEEL[2] - END, REAR[2] + END)
# The rear bumper's lower edge from the car's middle to the arch, on either side as on the right, which has no
# cut-out for the exhaust: the floor's end closes the car behind the cut-out too.
seams['rear_low'] = seams['rear_low_right'][seams['rear_low_right'][:, 0] < 0] * [-1, 1, 1]


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


def apron(name, z, side):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out to the bumper's lower
    seam, 4 mm up it (where its rolled edge ends), and back along the end of the wheel house."""
    edge = seams[name][seams[name][:, 0] > 0]
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) * [side, 1, 1] + [0, 0, 0.004]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    put('body_floor', 'black', points, solid(points, fan, points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
for side in (1, -1):
    apron('valance_low', AHEAD, side)
    apron('rear_low', BEHIND, side)
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the skirt's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    low = seams['sill_low'][np.argsort(-seams['sill_low'][:, 1])]  # Blender's Y is -z: from the rear forwards
    zs = np.linspace(*BETWEEN, 7)
    xs = np.interp(-zs, low[:, 1][::-1], low[:, 0][::-1]) - 0.004
    for k in range(6):
        plate([(side * 0.74, FLOOR, zs[k]), (side * xs[k], LOWEST + 0.004, zs[k]),
               (side * xs[k + 1], LOWEST + 0.004, zs[k + 1]), (side * 0.74, FLOOR, zs[k + 1])])
    for k, wheel in ((0, WHEEL), (6, REAR)):
        points = blender([(side * 0.74, FLOOR, zs[k]), (side * xs[k], LOWEST + 0.004, zs[k]), (side * xs[k], FLOOR, zs[k])])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2)], blender((side * 0.76, FLOOR, 2 * zs[k] - wheel[2]))[0]))
    for (_, y, z), lips in ((WHEEL, ('arch_front_low', 'arch_front')), (REAR, ('arch_rear', 'arch_rear_low'))):
        edges = np.linspace(-15, 195, 25)
        turn = np.radians(edges)
        count = len(turn)
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, count + k + 1, count + k) for k in range(count - 1)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(count))], blender((side * 0.2, y, z))[0]))
        # A flange from the barrel's outer end to the arch's lip, each of the lip's points to the barrel's end at
        # its own angle round the axle: nobody sees past the lip into the car (as the Arashi's). It starts behind
        # the panels' skin, 3 mm under the lip's seams and 3 mm further from the axle, so no slit shows between a
        # rolled edge and it. Under the barrel's ends it is a fan from the end down the lip.
        lip = np.vstack([seams[name] for name in lips])
        lip = np.column_stack([lip[:, 0] - 0.003, lip[:, 2], -lip[:, 1]])  # the left side's, as car points
        angle = (np.degrees(np.arctan2(lip[:, 1] - y, lip[:, 2] - z)) + 90) % 360 - 90
        lip[:, 1:] += 0.003 * np.column_stack([np.sin(np.radians(angle)), np.cos(np.radians(angle))])
        lip, angle = lip[np.argsort(angle)], np.sort(angle)
        keep = np.append(True, np.diff(angle) > 0.5)  # the seams share their end points
        lip, angle = lip[keep], angle[keep]
        # The barrel is 24 flat faces: the flange ends on them, with a point at each of their edges, not on
        # the circle through those (1.1 mm further out in a face's middle, a slit of light).
        step = edges[1] - edges[0]
        edges = edges[(edges > angle[0] + 0.5) & (edges < angle[-1] - 0.5)]
        lip = np.vstack([lip, np.column_stack([np.interp(edges, angle, lip[:, k]) for k in range(3)])])
        angle = np.concatenate([angle, edges])
        lip, angle = lip[np.argsort(angle)], np.clip(np.sort(angle), -15, 195)
        middle = -15 + step * (np.clip((angle + 15) // step, 0, count - 2) + 0.5)  # of the face each angle lies on
        reach = HOUSE * np.cos(np.radians(step / 2)) / np.cos(np.radians(angle - middle))
        angle = np.radians(angle)
        end = np.column_stack([np.full(len(lip), RIM), y + reach * np.sin(angle), z + reach * np.cos(angle)])
        points, n, faces = blender(np.vstack([lip, end]) * [side, 1, 1]), len(lip), []
        for k in range(n - 1):
            for t in ((k, k + 1, n + k), (k + 1, n + k + 1, n + k)):
                a, b, c = points[list(t)]
                out = (a + b + c) / 3 - blender((0, y, z))[0]
                out[0] = 0  # from the axle to the triangle
                u, v, w = np.rint(points[list(t)] * 1000)
                if np.any(np.cross(v - u, w - u)):  # sections can meet after export rounding
                    faces.append(t if np.cross(b - a, c - a) @ out < 0 else t[::-1])
        put('body_floor', 'black', points, faces)
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.16, 0.16), (LOWEST, FLOOR), (0.95, 1.45)),  # the engine's sump
                           ('chrome', (-0.10, 0.10), (-0.27, FLOOR), (0.35, 0.95)),  # gearbox
                           ('dark', (-0.50, 0.50), (-0.26, FLOOR), (1.19, 1.27)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.275, FLOOR), (-1.43, -1.23)),  # rear differential
                           ('dark', (-0.40, 0.20), (-0.26, FLOOR), (-1.15, -0.80)),  # fuel tank
                           ('dark', (0.22, 0.40), (LOWEST, FLOOR), (-0.50, 0.10))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.254
RODS = [('dark', 0.03, 6, (0.0, -0.25, 0.35), (0.0, -0.25, -1.23)),  # propeller shaft
        ('chrome', 0.028, 6, (0.20, PIPE, 0.95), (0.31, PIPE, 0.10)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.028, 6, (0.31, PIPE, -0.50), (0.31, PIPE, -1.15)),  # past the tank
        ('chrome', 0.028, 6, (0.31, PIPE, -1.15), (0.44, PIPE, -1.86))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.30, -0.25, 1.23), (side * 0.62, -0.23, WHEEL[2])),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.24, REAR[2]), (side * 0.60, REAR[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.25, -0.95), (side * 0.62, -0.24, -1.31))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and the two tail pipes that come
# out side by side through the cut-out in the rear bumper's lip on the left, where the source has them, each with
# a black bore.
EXHAUST = (0.4415, -0.182)
put('exhaust', 'dark', *box((0.24, 0.62), (1.86, 2.18), (-0.265, -0.20), top=True))
for x in (0.403, 0.48):
    # Turn a thin rolled lip back into a recessed, closed bore. Rotate
    # the lathe axis from Blender X to Y (towards the rear of the car).
    profile = [(0.033, 2.15, 'chrome'), (0.033, 2.393, 'chrome'),
               (0.031, 2.397, 'chrome'), (0.028, 2.397, 'dark'),
               (0.028, 2.389, 'black'), (0.028, 2.29, 'black'), (0, 2.29, None)]
    pipe, groups = turned(profile, (0, EXHAUST[1], x), 24)
    put('exhaust', None, pipe[:, [2, 0, 1]], groups)


# What is inside each of the four headlamps (blender/cast_lamp.py), as in the user's photos of the car: four round lamps,
# each behind a glass of its own: a black housing, a bezel with a chrome ring, a reflector bowl that lights with the
# headlights and either a projector or a bulb shield. Each lens is a field of the left lamp's lens faces (faces that share a point),
# measured as a plane fitted to its points and an outline of its own edge; the rim stands just behind its farthest-back
# point. The right lamp is the left's mirror image.
def lamp_innards():
    head = bpy.data.objects['headlight_L']
    glass = [tuple(p.vertices) for p in head.data.polygons if p.material_index == head.data.materials.find('lens')]
    head_points = np.array([head.matrix_world @ v.co for v in head.data.vertices])
    owner = {}

    def field_of(i):
        while owner.setdefault(i, i) != i:
            owner[i] = owner[owner[i]]
            i = owner[i]
        return i

    for f in glass:
        for i in f[1:]:
            owner[field_of(i)] = field_of(f[0])
    units = []
    for first in sorted({field_of(f[0]) for f in glass}):
        field = [f for f in glass if field_of(f[0]) == first]
        pts = head_points[sorted({i for f in field for i in f})]
        mid = pts.mean(axis=0)
        aim = np.linalg.svd(pts - mid)[2][2]
        aim = aim if aim[1] < 0 else -aim  # the way the lens faces, forwards (Blender's -y)
        behind = ((pts - mid) @ aim).min() - 0.003
        ring = head_points[cast_lamp.edge(field)]
        mid = cast_lamp.middle(ring, mid, aim, (0, 0, 1))
        # Turn the bezel on a true circle. The cast glass has unevenly
        # spaced rim points and small deviations from the round aperture.
        radius = np.median(np.linalg.norm(ring - mid, axis=1))
        shape = (radius, radius)
        # REC14995-11_11 and _12. The outboard projector occupies a little
        # under half the diameter. The inboard driving lamp has a deeper
        # silver bowl. Turn each as one surface so the centres meet the rim
        # without an overlapping disc. Depth is relative to the glass edge.
        bezel = [(1, 0, 'black'), (.96, 1, 'chrome'), (.92, 1.5, 'dark')]
        if mid[0] > .51:
            optics = [(.89, -2, 'lamp'), (.55, -10, 'lamp'), (.48, -12, 'dark'),
                      (.44, -15, 'lamp'), (.32, -10, 'lamp'), (0, -7, 'lamp')]
        else:
            optics = [(.89, -4, 'lamp'), (.62, -24, 'lamp'), (.43, -31, 'lamp'),
                      (.36, -34, 'lamp'), (.30, -27, 'lamp'), (0, -25, 'lamp')]
        # Start on the back of the housing and turn outwards to the rim.
        # This gives the wall and bezel a shared edge with opposite winding.
        housing = [(0, -60, 'black'), (1, -60, 'black')]
        profile = [(r, behind + mm / 1000, colour) for r, mm, colour in housing + bezel + optics]
        units.append(cast_lamp.unit(mid, aim, (0, 0, 1), shape, profile, sides=48))
    return cast_lamp.together(*units)


innards = lamp_innards()
put('headlight_L', None, *innards)
put('headlight_R', None, innards[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in innards[1].items()})

# The brake, behind the spokes, as parts of their own (blender/brakes.py): 'disc', which the game spins with the
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). As it comes a plain 276 mm disc and a
# small grey caliper; with Fyrkolvsok ('calipers', src/career/career.ts) a 316 mm one, slotted and drilled, and a
# longer red caliper. The rim tool measures the source's disc 67 mm out, just behind the lattice, where no caliper
# fits in front of it: DEEP puts it 47 mm further in. The photographs show too little of the brake to place the
# caliper: it is behind the front axle.
DEEP = 0.02
BRAKE = lay_brakes(put, blender, WHEEL, DEEP, 0.138, 0.158, 180, 'calipers', front=0.060)

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
# The wing's skin has as many points round every section as its leading edge needs, and most of its faces are flat:
# what lies within a degree of flat becomes one face. The wing does not dent, so it needs no points for that. Its
# left half is done and mirrored (it has a section on the car's middle), so the two halves stay each other's image.
flat = bmesh.new()
flat.from_mesh(bpy.data.objects['wing'].data)
bmesh.ops.delete(flat, geom=[v for v in flat.verts if v.co.x < -1e-6], context='VERTS')
bmesh.ops.dissolve_limit(flat, angle_limit=math.radians(1), verts=flat.verts, edges=flat.edges, delimit={'MATERIAL', 'SHARP'})
bmesh.ops.triangulate(flat, faces=flat.faces)
bmesh.ops.mirror(flat, geom=flat.verts[:] + flat.edges[:] + flat.faces[:], axis='X', merge_dist=1e-6)
bmesh.ops.recalc_face_normals(flat, faces=flat.faces)
flat.to_mesh(bpy.data.objects['wing'].data)
flat.free()
for name in ('body_floor', 'body_bumper_rear', 'wipers', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('exhaust', (EXHAUST[0], -0.24, -2.10))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'foglight_L', 'foglight_R', 'taillight_L', 'taillight_R', 'blinker_L',
             'blinker_R', 'wipers', 'mirror_L', 'mirror_R', 'wing', 'plate_front', 'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at


def cross_spoke_wheel(mesh):
    """The photographed wheel (REC14995-11_5 and _12), in axle-local mm.

    Each opening owns half of its surrounding spokes. Adjacent openings
    share the ridge and the intersections, including at the sector seam.
    """
    bm = bmesh.new()
    bm.from_mesh(mesh)
    for colour in ('chrome', 'dark', 'black'):
        if mesh.materials.find(colour) < 0:
            mesh.materials.append(bpy.data.materials[colour])

    def vertex(depth, yz):
        return bm.verts.new((depth / 1000, yz[0] / 1000, yz[1] / 1000))

    def face(vertices, colour='chrome'):
        f = bm.faces.new(vertices)
        f.material_index = mesh.materials.find(colour)
        f.smooth = True

    def polar(radius, angle):
        return radius * np.array([math.cos(angle), math.sin(angle)])

    def profile(rows, count):
        # Outer to inner on the visible face. The barrel therefore faces in.
        rings = []
        for r, x, _ in rows:
            rings.append([vertex(x, polar(r, math.tau*i/count)) for i in range(count if r else 1)])
        for first, second, (_, _, colour) in zip(rings, rings[1:], rows):
            for i in range(count):
                j = (i + 1) % count
                if len(second) == 1:
                    face([first[i], first[j], second[0]], colour)
                else:
                    face([first[i], first[j], second[j], second[i]], colour)

    # Keep the existing back wall and the dark plate behind the brakes.
    face([vertex(-89, polar(BEAD*1000, -math.tau*i/48)) for i in range(48)], 'black')
    profile([(155, DEEP*1000, 'dark'), (30, DEEP*1000, None)], 48)

    # Rolled flange, stepped polished lip and barrel. Same seating plane
    # as the old wheel, outside the swept radius of the larger caliper.
    profile([(208, 109.7, 'chrome'), (204, 109.7, 'chrome'), (201, 106, 'chrome'),
             (199, 100, 'chrome'), (186, 98, 'chrome'), (181, 94, 'chrome'),
             (180, 90, 'chrome'), (180, 0, None)], 60)
    # Plain, slightly convex cap with a thin recessed trim ring.
    profile([(62, 92, 'chrome'), (59, 100, 'chrome'), (53, 101, 'dark'),
             (50, 99, 'chrome'), (46, 105, 'chrome'), (38, 105, 'dark'),
             (35, 102, 'chrome'), (31, 104, 'chrome'), (27, 105, 'dark'), (0, 105, None)], 45)

    # Recessed hub behind the two small rows of diamonds.
    profile([(97, 72, 'chrome'), (56, 83, None)], 45)
    repeats = 15
    pitch = math.tau / repeats
    stations = [(56, 95), (73, 92), (93, 88), (120, 84), (162, 85), (184, 88)]
    nodes = {}

    def node(row, step):
        key = row, step % (2 * repeats)
        if key not in nodes:
            radius, depth = stations[row]
            yz = polar(radius, key[1] * pitch / 2)
            nodes[key] = (vertex(depth, yz), yz, depth)
        return nodes[key]

    def window(corners, width):
        # Offset each side into the opening, intersect neighbouring offsets
        # at a mitre, then continue back 10 mm to give the spoke its depth.
        ridge, outline, depths = zip(*corners)
        edges = np.roll(outline, -1, axis=0) - outline
        normals = np.column_stack([-edges[:, 1], edges[:, 0]]) / np.linalg.norm(edges, axis=1)[:, None]
        inner, back = [], []
        for i, (p, x) in enumerate(zip(outline, depths)):
            inset = width * (normals[i-1] + normals[i]) / (1 + normals[i-1] @ normals[i])
            inner.append(vertex(x - 1, p + inset))
            back.append(vertex(x - 11, p + inset))
        for i in range(len(ridge)):
            j = (i + 1) % len(ridge)
            face([ridge[i], ridge[j], inner[j], inner[i]])
            face([inner[i], inner[j], back[j], back[i]])
            bm.edges.get((inner[i], inner[j])).smooth = False

    for k in range(repeats):
        i = 2*k
        window([node(0, i), node(1, i+1), node(0, i+2)], 3)
        for row in (1, 2, 3):
            j = i + (row - 1) % 2
            window([node(row-1, j), node(row, j-1), node(row+1, j), node(row, j+1)], 3)
        # Split each outer crossing into two feet at the lip.
        window([node(3, i+1), node(4, i), node(5, i+0.25), node(5, i+1.75), node(4, i+2)], 3)
        window([node(4, i), node(5, i-0.25), node(5, i+0.25)], 2.5)

    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(mesh)
    bm.free()


cross_spoke_wheel(bpy.data.objects['wheel'].data)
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


def finish_skirts_and_valance():
    # The skirt is only 10 cm high. The cast's broad smoothing spans both the
    # outward flare and the return underneath. Fit the tilt in sections instead.
    for name in ('body_sill_L', 'body_sill_R', 'body_valance'):
        mesh = bpy.data.objects[name].data
        if name.startswith('body_sill'):
            # Two diagonals run from the door seam past the crease to the
            # underside. Turn them to join the two points on the crease.
            bm = bmesh.new()
            bm.from_mesh(mesh)
            for edge in list(bm.edges):
                low, high = sorted(v.co.z for v in edge.verts)
                if not edge.is_manifold or low > -0.27 or high < -0.20:
                    continue
                opposite = [v for f in edge.link_faces for v in f.verts if v not in edge.verts]
                if all(abs(v.co.z + 0.263) < 0.002 for v in opposite):
                    bmesh.ops.rotate_edges(bm, edges=[edge])
            bm.to_mesh(mesh)
            bm.free()
        for vertex, normal in zip(mesh.vertices, mesh.attributes['shade'].data):
            x, back, height = vertex.co
            nx, ny, nz = normal.vector
            if not (nx or ny):
                continue  # rolled edges
            depth = -1000 * height
            if name.startswith('body_sill'):
                # Cubic Hermite ramp from the door to the wider rear arch.
                t = np.clip((back - 0.65) / 0.32, 0, 1)
                flare = t * t * (3 - 2 * t)
                # Only the inset row below the seam, short of the arch lip.
                if 191 < depth < 262 and 0.65 < back < 0.975:
                    vertex.co.x += math.copysign(0.028 * flare * (262 - depth) / 70, x)
                angle = np.interp(depth, [180, 262, 272, 282], [28, 12, -38, -62])
                angle -= 13 * flare * np.interp(depth, [195, 262, 272], [1, 0.22, 0])
            else:
                # Keep the cast's azimuth round the corner. Blend only the
                # tilt below the fog lamps, fading out before the arch.
                angle = math.degrees(math.asin(nz))
                weight = np.interp(depth, [210, 265], [0, 1]) * np.interp(abs(x), [0.27, 0.48, 0.69, 0.83], [0, 1, 1, 0])
                if not weight:
                    continue
                angle += weight * (np.interp(depth, [210, 235, 265, 292, 312], [-6, 8, 32, 41, 5]) - angle)
            tilt = math.radians(angle)
            scale = math.cos(tilt) / math.hypot(nx, ny)
            normal.vector = (nx * scale, ny * scale, math.sin(tilt))


def bezier_basis(t):
    s = 1 - t
    return np.array([s**3, 3 * s * s * t, 3 * s * t * t, t**3])


def bezier_slope(t):
    s = 1 - t
    return 3 * np.array([-s * s, s * s - 2 * s * t, 2 * s * t - t * t, t * t])


def fair_quarters():
    for name in ('body_quarter_L', 'body_quarter_R'):
        mesh = bpy.data.objects[name].data
        shade = mesh.attributes['shade'].data
        lip = mesh.attributes['lip'].data
        # Lock both sides of each rolled seam, including the arch and sill.
        fixed = {i for face in mesh.polygons if lip[face.index].value for i in face.vertices}
        samples = []
        for v in mesh.vertices:
            _, back, height = v.co
            if shade[v.index].vector.length and back < 1.04 and -0.19 < height < 0.065:
                samples.append((v, (back - 0.49) / 0.55, (height + 0.18) / 0.245))
        rows = [np.outer(bezier_basis(u), bezier_basis(t)).ravel() for _, u, t in samples]
        control = np.linalg.lstsq(rows, [abs(v.co.x) for v, _, _ in samples], rcond=None)[0].reshape(4, 4)
        # Start the flare nearly tangent to the door and carry the crown
        # back towards the wheel, below the shoulder.
        control[1, :3] -= 0.009
        control[2, :3] += 0.003
        for v, u, t in samples:
            x, back, height = v.co
            weight = np.interp(height, [-0.18, -0.155, -0.04, 0.055], [0, 1, 1, 0])
            weight *= np.interp(back, [0.52, 0.61, 0.935, 1.0], [0, 1, 1, 0])
            if not weight or v.index in fixed:
                continue
            width = bezier_basis(u) @ control @ bezier_basis(t)
            v.co.x += math.copysign(1, x) * weight * (width - abs(x))
            along = bezier_slope(u) @ control @ bezier_basis(t) / 0.55
            up = bezier_basis(u) @ control @ bezier_slope(t) / 0.245
            normal = Vector((math.copysign(1, x), -along, -up)).normalized()
            old = shade[v.index].vector
            shade[v.index].vector = old.lerp(normal, weight).normalized()


def fair_corners(mesh, shade):
    # Look down the corner bisector. Along this diagonal the sheet stays
    # single-valued even where the front turns almost parallel to the car.
    samples = []
    for v in mesh.vertices:
        x, y, z = v.co
        u = abs(x) + y + 1.20
        if shade[v.index].vector.length and -0.08 < u < 0.43 and 0.208 < -z < 0.315:
            samples.append((v, u, -z, abs(x) - y))

    def patch(u, depth):
        return np.outer(bezier_basis((u + 0.08) / 0.51), bezier_basis((depth - 0.208) / 0.107)).ravel()

    rows = [patch(u, depth) for _, u, depth, _ in samples]
    control = np.linalg.lstsq(rows, [h for _, _, _, h in samples], rcond=None)[0]
    for v, u, depth, h in samples:
        w = np.interp(u, [-0.06, 0.09, 0.30, 0.405], [0, 1, 1, 0])
        w *= np.interp(depth, [0.216, 0.235], [0, 1])
        if not w:
            continue
        sign = math.copysign(1, v.co.x)
        # Stop short of the arch and keep the bottom fold in place.
        move = w * np.interp(depth, [0.293, 0.310], [1, 0])
        offset = move * (patch(u, depth) @ control - h) / 2
        v.co.x += sign * offset
        v.co.y -= offset
        # Use the middle section's azimuth through the roll. Following
        # each row separately kinks the reflection just above the fold.
        tangent = np.outer(bezier_slope((u + 0.08) / 0.51), bezier_basis((0.258 - 0.208) / 0.107)).ravel() @ control / 0.51
        normal = Vector((sign * (1 - tangent), -1 - tangent, 0)).normalized()
        t = np.clip((u - 0.08) / 0.36, 0, 1)
        tilt = np.interp(depth, [0.216, 0.292, 0.312], [0, 40, 6])
        normal.z = math.tan(math.radians(tilt * (1 - 0.68 * t * t * (3 - 2 * t))))
        old = shade[v.index].vector
        shade[v.index].vector = old.lerp(normal.normalized(), w).normalized()


def fair_valance():
    mesh = bpy.data.objects['body_valance'].data
    shade = mesh.attributes['shade'].data

    # Fit a bicubic Bezier patch across the lower intake surround. Both
    # sides use the same section. Leave the slot and the wheel arch clear.
    samples = []
    for v in mesh.vertices:
        x, _, z = v.co
        if not shade[v.index].vector.length or not (0.30 < abs(x) < 0.77 and 0.21 < -z < 0.315):
            continue
        samples.append((v, (abs(x) - 0.30) / 0.47, (-z - 0.21) / 0.105))
    rows = [np.outer(bezier_basis(u), bezier_basis(t)).ravel() for _, u, t in samples]
    control = np.linalg.lstsq(rows, [-v.co.y for v, _, _ in samples], rcond=None)[0].reshape(4, 4)
    for v, u, t in samples:
        x, y, z = v.co
        # Fade out before the lamp opening and the folded bottom edge.
        w = np.interp(abs(x), [0.30, 0.44, 0.69, 0.77], [0, 1, 1, 0])
        w *= np.interp(-z, [0.216, 0.232, 0.293, 0.310], [0, 1, 1, 0])
        if not w:
            continue
        v.co.y -= w * (bezier_basis(u) @ control @ bezier_basis(t) + y)
        dx = bezier_slope(u) @ control @ bezier_basis(t) / 0.47
        dt = bezier_basis(u) @ control @ bezier_slope(t) / 0.105
        # Soften the crest into the return without spreading a slope
        # from a single row across the full height of the reflection.
        dt *= np.interp(-z, [0.216, 0.245, 0.275, 0.293, 0.302], [0.25, 0.46, 0.68, 0.9, 1])
        normal = Vector((-dx if x > 0 else dx, -1, dt)).normalized()
        old = shade[v.index].vector
        blend = w * np.interp(-z, [0.27, 0.292], [1, 0.12])
        shade[v.index].vector = old.lerp(normal, blend).normalized()

    fair_corners(mesh, shade)


def fair_bumper():
    # Cubic Hermite spline in plan, in mm. Along the corner diagonal
    # u = x - y + 1650 the outer rail has height x + y.
    stations = [-200, -35, 10, 62, 106, 149, 240, 440]
    heights = [2905, 3046, 3085, 3108, 3104, 3085, 3026, 2882]
    slopes = [0.87, 0.84, 0.76, 0.23, -0.35, -0.59, -0.71, -0.75]

    def rail(u):
        i = np.clip(np.searchsorted(stations, u) - 1, 0, len(stations) - 2)
        span = stations[i + 1] - stations[i]
        t = (u - stations[i]) / span
        p = [heights[i], heights[i] + span * slopes[i] / 3,
             heights[i + 1] - span * slopes[i + 1] / 3, heights[i + 1]]
        return bezier_basis(t) @ p, bezier_slope(t) @ p / span

    for name in ('body_bumper_rear', 'body_quarter_L', 'body_quarter_R'):
        mesh = bpy.data.objects[name].data
        strip = {i for f in mesh.polygons if mesh.materials[f.material_index].name == 'black' for i in f.vertices}
        for v, shade in zip(mesh.vertices, mesh.attributes['shade'].data):
            x, y, z = v.co * 1000
            sign, x = math.copysign(1, x), abs(x)
            u = x - y + 1650
            w = np.interp(u, [-160, -35, 265, 410], [0, 1, 1, 0])
            if not w or y < 2000 or x < 495 or z < 12 or z > 106:
                continue
            if name != 'body_bumper_rear':
                # Level the high spot at the foot of the quarter.
                if 82 < z < 95 and x > 740 and 2130 < y < 2260:
                    # Extend the hidden return past the shelf so the seam
                    # stays closed after rounding the points to millimetres.
                    limit = 87.5 if shade.vector.length else 81
                    v.co.z = min(limit, z) / 1000
                continue
            h, slope = rail(u)
            normal = Vector((sign * (1 - slope), 1 + slope, 0)).normalized()
            gap = x + y - h
            # The straight segments of the black moulding cut across the
            # curved bar. Allow extra clearance at the tightest turn.
            if v.index in strip:
                if z > 15:
                    proud = np.interp(u, [-50, 0, 110, 160, 300], [10, 16, 16, 10, 8])
                    offset = ((proud if z < 28 else -2) - gap) * w / 2
                    v.co.x += sign * offset / 1000
                    v.co.y += offset / 1000
                continue
            # Take the inner edge of the shelf just under the quarter.
            # Keep its rolled lip and leave the lower apron alone.
            if z > 76:
                lift = np.interp(y, [2100, 2190, 2240, 2260], [0, 4, 5, 3])
                v.co.z += w * max(0, min(86 - z, lift)) / 1000
                if x > 735:
                    tuck = np.interp(x, [735, 765, 781, 790], [0, 15, 8, 0])
                    v.co.y -= tuck / 1000
            if 22 <= z < 62 and abs(gap) < 24 and shade.vector.length:
                offset = w * ((60 - z) * 0.15 - gap) / 2
                v.co.x += sign * offset / 1000
                v.co.y += offset / 1000
            if not shade.vector.length:
                continue
            if z > 49 and shade.vector.z > 0.45:
                tilt = np.interp(u, [0, 100, 210, 330], [0.24, 0.31, 0.44, 0.76])
                normal *= tilt
                normal.z = 1
            elif 21 < z < 62:
                # A shallow roll across the face breaks up the vertical
                # reflection of the trees on the otherwise upright bar.
                normal.z = np.interp(z, [23, 58], [-0.12, 0.07])
            else:
                continue
            shade.vector = shade.vector.lerp(normal.normalized(), w).normalized()


def fair_lid():
    # Continue the crown across the area where the source had a badge.
    mesh = bpy.data.objects['body_bootlid'].data
    for v, shade in zip(mesh.vertices, mesh.attributes['shade'].data):
        x, y, z = v.co
        if y < 2.30 or z < 0.32 or shade.vector.y < 0.95:
            continue
        w = np.interp(abs(x), [0.18, 0.32], [1, 0])
        normal = Vector((0.16 * x, 1, 0.35 * (z - 0.48))).normalized()
        shade.vector = shade.vector.lerp(normal, w).normalized()


fair_lid()
finish_skirts_and_valance()
fair_valance()
fair_quarters()
fair_bumper()
refine()
shown = reference(source)
finish('body_screen', 'body_roof', 'body_bumper_rear')


def fit_a_posts():
    """Fit the front door and wing returns to the painted windscreen posts."""
    roof = bpy.data.objects['body_roof'].data
    cowl = bpy.data.objects['body_cowl'].data
    screen = bpy.data.objects['body_screen'].data
    glass = screen.vertices
    for side, suffix, skin, fold in ((1, 'L', 0, 0), (-1, 'R', 329, 291)):
        def point(x, d, h):
            return Vector((side*x, -d, h)) / 1000

        door = bpy.data.objects['body_door_'+suffix].data
        wing = bpy.data.objects['body_wing_'+suffix].data
        r, d, w = roof.vertices, door.vertices, wing.vertices

        # A cubic from the straight rail to the wing. Keep the door seal
        # parallel and use one common line for the two recessed edges.
        a, b = r[34+skin].co.copy(), point(790, 640, 353)
        handle = a + (a-r[33+skin].co)/3
        toe = point(781, 612, 400)
        for i, t in enumerate((0, .32, .68, 1)):
            u = 1-t
            p = a*u**3 + handle*(3*t*u*u) + toe*(3*u*t*t) + b*t**3
            r[34+skin+i].co = p
            d[260-i].co = p + point(2, -3, -3)
            r[302+fold+i].co = d[364-i].co = p + point(-3, -1, -5)

        joint = point(789, 641, 347)
        d[235].co = d[361].co = w[321].co = r[305+fold].co = joint
        d[360].co = d[236].co
        r[38+skin].co = point(785, 642, 365)
        r[306+fold].co = w[320].co = point(781, 643, 362)
        w[69].co = point(786, 646, 364)
        w[70].co = point(791, 644, 353)

        # The lower glass edge was sunk after casting. Bring the black
        # scuttle's return up to it, retaining the exposed trim width.
        corner = 18 if side == 1 else 89
        glass[corner].co = r[309+fold].co
        for i in range(19, 31):
            cowl.vertices[102-i+(91 if side < 0 else 0)].co = glass[i+(71 if side < 0 else 0)].co
        # Mitre the side moulding into the scuttle along the glass edge.
        end = 192 if side == 1 else 248
        for i, coords in enumerate(((744, 654, 423), (746, 656, 428),
                                    (733, 668, 428), (730, 668, 424))):
            glass[end+i].co = point(*coords)
        # Run the inner belt seal up behind the mirror to the side glass.
        for i in range(289, 294):
            edge = d[i+153].co
            d[i+104].co = edge + point(1, -2 if i >= 292 else 0, 1)
            d[i].co.z = edge.z + .002
        door.update()
        wing.update()
    cowl.vertices[71].co = glass[31].co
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
    fit_front_wipers('bayern3')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
