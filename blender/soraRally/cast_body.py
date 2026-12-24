"""
Builds the Sora rally car as cast panels from its high-resolution source, into a new file (see blender/cast.py for
the method, and blender/soraTurbo/cast_body.py, the recipe this one is written after).

    blender -b --factory-startup -P blender/soraRally/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

Beside <source.blend> lies <source>-headlamp.blend, the headlamp's own model as it came (see where it is put in).

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/soraTurbo/soraTurbo.blend source.blend 2.3347 0 0.1842 0.4899 set

The last line sets the frame by hand (`set`): the game had no model of this car, so nothing could be fitted (the
other Sora's file is named only because the tool wants one). The scale gives the wheelbase of the car this one is
modelled on, 2.525 m; the shift puts the front axle at z = 1.136, so that 55 % of the wheelbase lies behind the
origin, the tyres' lower edge at y = -0.46 and the car's middle on x = 0. Measured that way
(blender/cast_wheel.py) the source's wheels have their middles at (0.7925, -0.122, 1.136) and
(0.7925, -0.129, -1.388) as fitted to their tyres, and at (0.7925, -0.131, 1.137) and (0.7925, -0.135, -1.387) as
fitted to their rims, which is where the wheel is built (AXLE, REAR_AXLE). At that scale the source is 4.44 m long and 1.82 m wide over the arches, a little longer
and wider than the car it is modelled on (4.405 and 1.77 m).
shortcut: the origin's place along the car (55 % of the weight on the front axle) and its height over the ground
(0.46 m) are estimates, no figure for either was found; move the frame's shift if one turns up.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. Check the result with blender/cast_check.py and render it with
blender/cast_review.py. To move a seam, change its points here and build again: both panels along it follow.

With --game the car is also saved as soraRally.blend next to this script: the same without the source. That file
is the game's model, exported with blender/export.py. It is built, not edited.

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
import rim as wheel_rim  # noqa: E402
from cast import (CHUNKS, GAP, Source, box, built, collection, crossing, joined, knit, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, skinned, solid, sunk, turned)
from cast_lamp import together, unit  # noqa: E402
from soraRally.bonnet import rebuild_bonnet  # noqa: E402
from soraRally.bootlid import rebuild_bootlid  # noqa: E402
from soraRally.bumper import rebuild_bumper  # noqa: E402
from soraRally.bumper_sides import rebuild_bumper_sides  # noqa: E402
from soraRally.front_bumper import join_front_lip, join_intake_walls, rebuild_front_bumper  # noqa: E402
from soraRally.front_ducts import rebuild_front_ducts  # noqa: E402
from soraRally.grille import rebuild_grille  # noqa: E402
from soraRally.indicators import rebuild_indicators  # noqa: E402
from soraRally.wings import rebuild_wings  # noqa: E402
from soraRally.outlet import rebuild_outlet  # noqa: E402
from soraRally.quarters import rebuild_quarters  # noqa: E402
from soraRally.rear_flares import rebuild_rear_flares  # noqa: E402
from soraRally.taillights import rebuild_taillights  # noqa: E402
from patch import frame, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the shoulder and the top beside the bonnet are all seen within some 30 degrees.
WING_VIEW = ('wrap', 0.52, 0.0, 0.3)
# The view the front end's seams were measured in: unrolled round the car's front corner (the way round a guide
# line seen from above, from the car's middle out along the front, round the corner and back along the flank; y).
FRONT_VIEW = ('round', 0.40, 1.92, 0.40, 1)


def circle(a, b, radius):
    """A closed circle as a seam's points, one every 20 degrees."""
    return [(round(a + radius * np.cos(t), 4), round(b + radius * np.sin(t), 4)) for t in np.radians(range(0, 361, 20))]


def slit(a, b, half, tall, lean=0.0):
    """A closed upright slot with pointed ends as a seam's points: its middle, half its width, half its height and
    how far its top leans along the first coordinate."""
    line = [(-half, half - tall), (0, -tall), (half, half - tall), (half, tall - half), (0, tall), (-half, tall - half)]
    return [(round(a + da + lean * db / tall, 4), round(b + db, 4)) for da, db in line + line[:1]]


# The view the side skirt's upper face is seen in: from the side and 30 degrees from above. Seen from the side
# alone that face lies edge on, and from above the doors hang out over it.
SKIRT_VIEW = ('tilt', 30, 0)
# The view the rear end's seams were measured in: unrolled round the car's rear corner, as FRONT_VIEW is round the
# front one. Its guide lies 2 to 14 cm inside the bumper and the tail lamp all the way round.
REAR_VIEW = ('round', 0.50, 2.20, 0.26, -1)
# The view a quarter panel is seen in: 30 degrees from above and 40 from behind, from which the flank, the C-pillar,
# the shoulder beside the boot lid and the corner round the tail lamp are all seen within some 50 degrees.
QUARTER_VIEW = ('tilt', 30, 40)
# The view the rear bumper's upper face is seen in: 45 degrees from above, 60 from behind.
REAR_TOP_VIEW = ('tilt', 45, 60)
# The view the C-pillar's edge against the rear door's window was measured in: the side view tipped 45 degrees up.
PILLAR_VIEW = ('tilt', 45)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). Every seam is the mean of the car's two sides. "Followed"
# means with blender/cast_follow.py (the lowest point of the height's short waves on lines across the seam, or for
# a brink the place the height steps most).
MEASURED = {
    # The front door's front edge and the wing's rear edge. The wing is a wide one and stands 1-3 cm out from the
    # door: its rear edge is a brink (the place the height steps most, followed from the side), with a wall down to
    # the door. The door's edge lies 4 mm behind the brink, at the wall's foot, and the wing's 4.5 mm in front of it,
    # on the wing. Both ends of each are run on.
    'door_front': ('side', [(0.6345, -0.235), (0.6345, -0.2), (0.6335, -0.18), (0.638, -0.16), (0.641, -0.14),
                            (0.6435, -0.12), (0.6465, -0.1), (0.648, -0.08), (0.65, -0.06), (0.6515, -0.04),
                            (0.6525, -0.02), (0.654, 0.0), (0.655, 0.02), (0.656, 0.04), (0.6565, 0.06),
                            (0.657, 0.08), (0.657, 0.1), (0.656, 0.12), (0.6555, 0.14), (0.6545, 0.16),
                            (0.6535, 0.18), (0.6525, 0.2), (0.651, 0.22), (0.6495, 0.24), (0.6475, 0.26),
                            (0.6455, 0.28), (0.643, 0.3), (0.6395, 0.32), (0.636, 0.34), (0.6315, 0.36),
                            (0.628, 0.38), (0.6185, 0.4), (0.609, 0.42), (0.604, 0.44), (0.598, 0.46)]),
    'wing_rear': ('side', [(0.643, -0.235), (0.643, -0.2), (0.642, -0.18), (0.6465, -0.16), (0.6495, -0.14),
                           (0.652, -0.12), (0.655, -0.1), (0.6565, -0.08), (0.6585, -0.06), (0.66, -0.04),
                           (0.661, -0.02), (0.6625, 0.0), (0.6635, 0.02), (0.6645, 0.04), (0.665, 0.06),
                           (0.6655, 0.08), (0.6655, 0.1), (0.6645, 0.12), (0.664, 0.14), (0.663, 0.16), (0.662, 0.18),
                           (0.661, 0.2), (0.6595, 0.22), (0.658, 0.24), (0.656, 0.26), (0.654, 0.28), (0.6515, 0.3),
                           (0.648, 0.32), (0.6445, 0.34), (0.64, 0.36), (0.6365, 0.38), (0.627, 0.4), (0.6175, 0.42),
                           (0.6125, 0.44), (0.607, 0.46)]),
    # The shut line between the two doors, a groove half a millimetre deep, followed; both ends are run on.
    'door_mid': ('side', [(-0.388, -0.235), (-0.387, -0.19), (-0.387, -0.17), (-0.386, -0.15), (-0.3845, -0.13),
                          (-0.384, -0.11), (-0.383, -0.09), (-0.382, -0.07), (-0.381, -0.05), (-0.38, -0.03),
                          (-0.38, -0.01), (-0.38, 0.01), (-0.3805, 0.03), (-0.3805, 0.05), (-0.3805, 0.07),
                          (-0.38, 0.09), (-0.3795, 0.11), (-0.3795, 0.13), (-0.38, 0.15), (-0.38, 0.17),
                          (-0.3805, 0.19), (-0.3825, 0.21), (-0.383, 0.23), (-0.3835, 0.25), (-0.384, 0.27),
                          (-0.387, 0.29), (-0.3885, 0.31), (-0.39, 0.33), (-0.3915, 0.35), (-0.393, 0.37),
                          (-0.396, 0.39), (-0.3985, 0.41), (-0.399, 0.43), (-0.403, 0.45), (-0.408, 0.5)]),
    # The front door's lower edge over the side skirt, which stands 6 cm out from it: 1 cm over the brink of the
    # skirt's upper face (the place the height steps most, followed), where the door's own surface starts. Run on at
    # both ends.
    'door_low': ('side', [(-0.42, -0.197), (-0.4, -0.1975), (-0.34, -0.1985), (-0.28, -0.1995), (-0.22, -0.2005),
                          (-0.16, -0.2015), (-0.1, -0.2025), (-0.04, -0.2035), (0.02, -0.204), (0.08, -0.2055),
                          (0.14, -0.2055), (0.2, -0.2065), (0.26, -0.207), (0.32, -0.208), (0.38, -0.2095),
                          (0.44, -0.2105), (0.5, -0.2115), (0.56, -0.212), (0.62, -0.211), (0.66, -0.209)]),
    # The gap between the wing and the skirt, a groove 1-4 mm deep, followed: from the wing's rear edge to the front
    # arch, where it ends on the arch's lip. Its first point is run on.
    'sill_wing': ('side', [(0.62, -0.2155), (0.643, -0.214), (0.66, -0.214), (0.68, -0.213), (0.7, -0.2125),
                           (0.72, -0.211), (0.741, -0.208)]),
    # The belt: the door's upper edge under its window, 4.5 mm under the brink there (the glass lies 15 mm in; the
    # place the height steps most, followed and moved down). Under the mirror's foot (z over 0.33) it is not seen and
    # runs on straight; both ends are run on.
    'belt': ('side', [(-0.44, 0.4765), (-0.36, 0.472), (-0.32, 0.47), (-0.28, 0.468), (-0.24, 0.4655),
                      (-0.2, 0.4635), (-0.16, 0.4615), (-0.12, 0.459), (-0.08, 0.4565), (-0.04, 0.454), (0.0, 0.4515),
                      (0.04, 0.449), (0.08, 0.447), (0.12, 0.445), (0.16, 0.4425), (0.2, 0.44), (0.24, 0.4375),
                      (0.28, 0.435), (0.32, 0.4335), (0.45, 0.426), (0.55, 0.42), (0.64, 0.415)]),
    # The bonnet's shut line on the wing's top, a dark line in the source's colours (blender/cast_colour_line.py),
    # from the foot of the A-pillar forwards to the headlamp; both ends are run on.
    'bonnet_side': ('top', [(0.7345, 0.69), (0.734, 0.74), (0.734, 0.781), (0.734, 0.822), (0.733, 0.863),
                            (0.732, 0.9035), (0.73, 0.944), (0.728, 0.985), (0.726, 1.026), (0.722, 1.067),
                            (0.721, 1.108), (0.719, 1.149), (0.718, 1.19), (0.714, 1.23), (0.712, 1.271),
                            (0.711, 1.312), (0.708, 1.353), (0.706, 1.394), (0.701, 1.435), (0.7, 1.476),
                            (0.696, 1.5165), (0.692, 1.557), (0.688, 1.598), (0.682, 1.639), (0.676, 1.68),
                            (0.668, 1.72)]),
    # The bonnet's rear edge, 4.5 mm in front of its brink over the cowl (a step of 2-36 mm; the place the height
    # steps most, followed and moved forwards). The first point starts it beyond the car's middle and the last two
    # run it on past the side's line.
    'bonnet_rear': ('top', [(-0.02, 0.897), (0.04, 0.897), (0.08, 0.896), (0.12, 0.895), (0.16, 0.893),
                            (0.2, 0.8905), (0.24, 0.8875), (0.28, 0.882), (0.32, 0.8765), (0.36, 0.87), (0.4, 0.862),
                            (0.44, 0.8525), (0.48, 0.8435), (0.52, 0.8295), (0.56, 0.813), (0.6, 0.7955),
                            (0.64, 0.7755), (0.68, 0.7565), (0.72, 0.739), (0.76, 0.721)]),
    # The bonnet's front edge. Over the grille it lies 4.5 mm above the brink of the opening (the place the height
    # steps most, followed and moved up); from the grille's corner out to the headlamp it is the shut line against
    # the bumper, a groove 1-2 mm deep, followed. The last point runs it on into the lamp.
    'bonnet_front': (FRONT_VIEW, [(-0.02, 0.1625), (0.0, 0.1625), (0.04, 0.1625), (0.08, 0.1615), (0.12, 0.1605),
                                  (0.16, 0.16), (0.2, 0.1585), (0.24, 0.1575), (0.28, 0.155), (0.32, 0.153),
                                  (0.36, 0.1545), (0.38, 0.158), (0.4, 0.167), (0.42, 0.171), (0.44, 0.1735),
                                  (0.46, 0.179), (0.48, 0.1825), (0.5, 0.183), (0.52, 0.187)]),
    # The headlamp's edge against the wing and the bonnet, a groove up to 3 mm deep along its top and under a
    # millimetre round its ends, followed and at the ends read off a map: from the bumper's seam up round the
    # lamp's rear end, forwards along its top and down its inner end.
    'lamp_edge': (FRONT_VIEW, [(0.78, 0.0745), (0.7975, 0.0925), (0.815, 0.115), (0.83, 0.135), (0.8425, 0.155),
                               (0.8525, 0.175), (0.86, 0.195), (0.864, 0.2125), (0.8625, 0.23), (0.855, 0.245),
                               (0.84, 0.2575), (0.82, 0.264), (0.8, 0.264), (0.78, 0.264), (0.76, 0.264),
                               (0.74, 0.263), (0.72, 0.261), (0.7, 0.2595), (0.68, 0.2545), (0.66, 0.2525),
                               (0.64, 0.2495), (0.62, 0.2455), (0.6, 0.237), (0.58, 0.223), (0.56, 0.2135),
                               (0.54, 0.205), (0.52, 0.196), (0.508, 0.189), (0.503, 0.18), (0.4955, 0.16)]),
    # The air scoop on the bonnet. Its mouth: the brink of its lip (a drop of 3-4 cm to the bonnet), followed from
    # the car's middle out, and round the front of the fairing its end runs out in. Its side: the foot of that
    # fairing's outer slope, read off sections across the car. From there back to the bonnet's rear edge the
    # scoop's top runs level into the bonnet: the line behind it is PLACED, only so that the scoop's top and the
    # bonnet under its mouth can be two pieces, and both end on it with no rolled edge, so that it does not show.
    'scoop_mouth': ('top', [(-0.02, 1.365), (0.0, 1.365), (0.04, 1.3625), (0.08, 1.36), (0.12, 1.3565),
                            (0.16, 1.352), (0.2, 1.3465), (0.24, 1.3425), (0.262, 1.343), (0.278, 1.346),
                            (0.29, 1.34), (0.3, 1.325), (0.31, 1.3)]),
    'scoop_side': ('top', [(0.335, 1.13), (0.333, 1.2), (0.325, 1.25), (0.31, 1.3)]),
    'scoop_back': ('top', [(0.335, 0.8), (0.335, 1.0), (0.335, 1.13)]),
    # The seam between the wing and the front bumper, a groove half a millimetre deep, in two: level along the
    # flank from the arch's lip (followed from the side), and rising under the headlamp's rear end to meet it (read
    # off a map unrolled round the corner; its last point runs it on into the lamp). Between the two it is straight.
    'wing_bumper': ('side', [(1.452, 0.048), (1.48, 0.0485), (1.5, 0.0485), (1.52, 0.048), (1.54, 0.047),
                             (1.56, 0.0465)]),
    'wing_bumper_front': (FRONT_VIEW, [(0.95, 0.0485), (0.9, 0.0525), (0.875, 0.0565), (0.85, 0.064),
                                       (0.825, 0.075), (0.7975, 0.0925), (0.785, 0.103)]),
    # The wing's rear upper edge round the foot of the A-pillar, from the top of the door's shut line forwards and
    # in to the bonnet's rear corner: a faint line in the source's colours, read off a map of them from above
    # within half a centimetre. The last point runs it on.
    'pillar_foot': ('top', [(0.765, 0.598), (0.763, 0.607), (0.755, 0.65), (0.747, 0.683), (0.738, 0.712),
                            (0.722, 0.76)]),
    # The front arch's opening: the crest of the lip round it, from blender/cast_wheel.py (the last place the
    # source steps out by over 25 mm along rays from the wheel's middle), from the bumper's seam over the wheel and
    # down to the gap over the skirt.
    'arch_front': ('side', [(1.452, 0.048), (1.441, 0.069), (1.411, 0.109), (1.377, 0.146), (1.338, 0.178),
                            (1.295, 0.204), (1.248, 0.224), (1.2, 0.239), (1.149, 0.244), (1.098, 0.242),
                            (1.048, 0.232), (0.999, 0.216), (0.954, 0.194), (0.91, 0.167), (0.871, 0.133),
                            (0.84, 0.093), (0.815, 0.049), (0.794, 0.002), (0.776, -0.046), (0.762, -0.096),
                            (0.75, -0.149), (0.741, -0.208)]),
    # The side skirt: a woven guard under the doors and the wing's lower end, from arch to arch, which stands 5 to
    # 6 cm out from the doors with a level upper face. The inner corner of that face, against the doors' wall
    # ('skirt_top'), and the crest of the rounding where it turns down into the skirt's face ('skirt_brink') are
    # followed in SKIRT_VIEW, every 82 mm (the corner as a groove, signal 1.3 to 2.9 mm; the crest as a ridge, 0.3
    # to 1.1 mm). Both ends of each are run on, the crest's forwards under the wing, where the face goes on flush.
    'skirt_top': (SKIRT_VIEW, [(-1.05, -0.565), (-1.02, -0.565), (-0.938, -0.5645), (-0.856, -0.564),
                               (-0.774, -0.5635), (-0.692, -0.563), (-0.61, -0.5615), (-0.528, -0.56),
                               (-0.446, -0.56), (-0.364, -0.558), (-0.282, -0.558), (-0.2, -0.56), (-0.118, -0.56),
                               (-0.036, -0.5615), (0.046, -0.5635), (0.128, -0.563), (0.21, -0.5625),
                               (0.292, -0.564), (0.374, -0.5675), (0.456, -0.5695), (0.538, -0.5685),
                               (0.62, -0.5695), (0.66, -0.5695)]),
    'skirt_brink': (SKIRT_VIEW, [(-1.05, -0.6085), (-1.02, -0.6085), (-0.938, -0.606), (-0.856, -0.6035),
                                 (-0.774, -0.6025), (-0.692, -0.601), (-0.61, -0.6025), (-0.528, -0.601),
                                 (-0.446, -0.602), (-0.364, -0.6005), (-0.282, -0.6035), (-0.2, -0.6015),
                                 (-0.118, -0.602), (-0.036, -0.604), (0.046, -0.6025), (0.128, -0.603),
                                 (0.21, -0.6055), (0.292, -0.6085), (0.374, -0.606), (0.456, -0.6095),
                                 (0.538, -0.6085), (0.62, -0.607), (0.66, -0.607)]),
    # The skirt's lower edge, seen from the side: level, where its face has rolled 15 mm in under the car (sections
    # across it every 30 cm, blender/cast_sections.py: y = -0.299 to -0.301 at each). The source's surface ends 3 to
    # 20 mm lower.
    'skirt_low': ('side', [(-1.06, -0.300), (0.76, -0.300)]),
    # The skirt's rear end, at the rear arch's opening: the source steps in from x = 0.875 to 0.584 between z = -1.025
    # and -1.030 (sections along the car at y = -0.25 and -0.29); the seam is 3 mm inside the step.
    'skirt_rear': ('side', [(-1.022, -0.18), (-1.022, -0.25), (-1.022, -0.33)]),
    # The skirt's front end, behind the front wheel. The mud flap hangs over it there, leaning back, and the skirt
    # is not seen under it: PLACED 3 mm behind the flap's rear edge (which sections along the car have at z = 0.725
    # at y = -0.25 and 0.715 at y = -0.29).
    'skirt_front': ('side', [(0.737, -0.19), (0.731, -0.213), (0.722, -0.25), (0.7095, -0.30), (0.702, -0.33)]),
    # The paint's edge under the door's window, where the black moulding along the belt starts: read off the
    # source's colours from the side (the upper end of the paint, 2 cm under the brink). Under the mirror's foot it
    # runs on straight; both ends are run on.
    'belt_paint': ('side', [(-0.44, 0.4595), (-0.4, 0.4565), (-0.3, 0.451), (-0.2, 0.446), (-0.15, 0.442),
                            (-0.1, 0.438), (-0.05, 0.4355), (0.0, 0.4315), (0.05, 0.4285), (0.1, 0.425),
                            (0.15, 0.422), (0.2, 0.419), (0.25, 0.4155), (0.3, 0.4135), (0.35, 0.4105),
                            (0.4, 0.4055), (0.45, 0.4025), (0.55, 0.3965), (0.64, 0.391)]),
    # The paint's edge over the side windows: up the A-pillar from the door's upper front corner and back along the
    # roof's rail to the top of the C-pillar. Read off the source's colours from the side (the lower end of the paint,
    # where the black band round the glass starts). The first point runs it on down past the belt; its last three
    # lead it down onto the corner the C-pillar's edge ('cwindow') turns in, 15 mm under the paint's edge there, and on.
    'cant_rail': ('side', [(0.645, 0.405), (0.62, 0.432), (0.6, 0.447), (0.55, 0.4905), (0.5, 0.531),
                           (0.45, 0.5685), (0.4, 0.6065), (0.35, 0.6415), (0.3, 0.6745), (0.25, 0.7085),
                           (0.2, 0.74), (0.15, 0.7725), (0.1, 0.8005), (0.05, 0.82), (0.0, 0.833), (-0.05, 0.844),
                           (-0.1, 0.852), (-0.15, 0.859), (-0.2, 0.865), (-0.3, 0.8755), (-0.4, 0.883),
                           (-0.5, 0.8875), (-0.6, 0.891), (-0.7, 0.893), (-0.8, 0.89), (-0.9, 0.8805),
                           (-0.96, 0.862), (-1.0, 0.838), (-1.05, 0.8)]),
    # The same on the rear door, from the front door's shut line back past its own: the readings to z = -1.1, and
    # on at their slope behind the C-pillar's foot, where the black ends.
    'belt_paint_rear': ('side', [(-0.36, 0.454), (-0.45, 0.46), (-0.5, 0.461), (-0.6, 0.468), (-0.7, 0.474),
                                 (-0.8, 0.481), (-0.9, 0.486), (-1.0, 0.492), (-1.1, 0.499), (-1.2, 0.5055),
                                 (-1.3, 0.512), (-1.36, 0.516)]),
    # The middle of the black post between the two side windows. PLACED: the source has the two windows and the
    # post in one surface.
    'bpost': ('side', [(-0.478, 0.92), (-0.403, 0.445)]),
    # The paint's edge round the windscreen: the roof's front edge from the middle out, round the screen's corner
    # and forwards down the inner side of the A-pillar to the bonnet's rear corner. Read off the source's colours from
    # above (where the black band round the glass ends). Under the scoop on the roof (x under 0.2) it is not seen and
    # runs on evenly; its last point runs it on past the cowl's front edge.
    'screen_edge': ('top', [(-0.02, 0.103), (0.0, 0.103), (0.1, 0.101), (0.2, 0.0955), (0.3, 0.087), (0.4, 0.075),
                            (0.5, 0.0605), (0.54, 0.052), (0.565, 0.047), (0.5775, 0.055), (0.5895, 0.1),
                            (0.5995, 0.15), (0.611, 0.2), (0.6215, 0.25), (0.632, 0.3), (0.643, 0.35),
                            (0.6535, 0.4), (0.666, 0.45), (0.6765, 0.5), (0.689, 0.55), (0.7045, 0.6),
                            (0.7135, 0.65), (0.7285, 0.7), (0.735, 0.73), (0.744, 0.77)]),
    # The windscreen's lower edge, where the black under it starts: read off the source's colours from above
    # within a centimetre (the wipers lie on it) and evened out across the middle, where the readings waver by
    # 15 mm; its last points run it on out past the A-pillar.
    'screen_lower': ('top', [(-0.02, 0.75), (0.0, 0.75), (0.1, 0.75), (0.2, 0.75), (0.3, 0.75), (0.4, 0.748),
                             (0.5, 0.742), (0.55, 0.733), (0.6, 0.7145), (0.65, 0.6775), (0.7, 0.635),
                             (0.73, 0.61)]),
    # The cowl's front edge under the bonnet's rear edge: 4 mm behind that brink, on the low side.
    'cowl_front': ('top', [(-0.02, 0.8885), (0.04, 0.8885), (0.08, 0.8875), (0.12, 0.8865), (0.16, 0.8845),
                           (0.2, 0.882), (0.24, 0.879), (0.28, 0.8735), (0.32, 0.868), (0.36, 0.8615),
                           (0.4, 0.8535), (0.44, 0.844), (0.48, 0.835), (0.52, 0.821), (0.56, 0.8045),
                           (0.6, 0.787), (0.64, 0.767), (0.68, 0.748), (0.72, 0.7305), (0.76, 0.7125)]),
    # Where the A-pillar's foot ends, 2 cm wide, 4 cm short of the point it runs out in at the bonnet's corner.
    # PLACED: a point that sharp cannot be cast.
    'pillar_tip': ('top', [(0.71, 0.68), (0.76, 0.68)]),
    # The front end. All of it in the bumper's unrolled view, or from the side where it says so.
    # The lamp's lower and inner outline, the rest of 'lamp_edge': the groove round the lens, read off a map and
    # along its lower edge (a groove of 2-5 mm). Its first three points are 'lamp_edge's last, so that the bonnet's
    # front edge crosses it, and it ends past the corner where the wing's seam meets 'lamp_edge', so that crosses it too.
    'lamp_low': (FRONT_VIEW, [(0.508, 0.189), (0.503, 0.18), (0.4955, 0.16), (0.4955, 0.14), (0.495, 0.12),
                              (0.498, 0.1), (0.505, 0.085), (0.517, 0.072), (0.53, 0.059), (0.55, 0.052),
                              (0.575, 0.046), (0.6, 0.043), (0.63, 0.0415), (0.66, 0.042), (0.69, 0.047),
                              (0.72, 0.0535), (0.745, 0.061), (0.765, 0.0715), (0.78, 0.083), (0.7975, 0.0925),
                              (0.806, 0.097)]),
    # The grille's opening under the bonnet's front edge: a brink (followed as the place the height steps most,
    # 32-55 mm), 4.5 mm back from it on the bumper. From above the bonnet's edge down its side and along its lower
    # edge to the car's middle, where the source has a badge on it: carried on level under that.
    'grille_edge': (FRONT_VIEW, [(0.341, 0.165), (0.3425, 0.15), (0.3445, 0.13), (0.3465, 0.11), (0.349, 0.1),
                                 (0.352, 0.08), (0.3535, 0.06), (0.353, 0.05), (0.35, 0.041), (0.343, 0.034),
                                 (0.33, 0.031), (0.3, 0.031), (0.1, 0.031), (0.0, 0.031), (-0.02, 0.031)]),
    # The air intake's opening in the bumper, the same way (a brink of 150-200 mm), from the car's middle along its
    # upper edge, down its side and back along its lower edge. The source's number plate hides the lower edge's
    # inner 13 cm: carried on level.
    'intake_edge': (FRONT_VIEW, [(-0.02, -0.0275), (0.0, -0.0275), (0.2, -0.0275), (0.24, -0.028), (0.28, -0.029),
                                 (0.3, -0.031), (0.32, -0.0325), (0.34, -0.0335), (0.355, -0.039), (0.364, -0.05),
                                 (0.3705, -0.06), (0.372, -0.08), (0.374, -0.11), (0.374, -0.14), (0.3735, -0.18),
                                 (0.372, -0.2), (0.367, -0.209), (0.36, -0.2155), (0.34, -0.218), (0.32, -0.219),
                                 (0.3, -0.219), (0.26, -0.2185), (0.2, -0.2175), (0.16, -0.217), (0.0, -0.217),
                                 (-0.02, -0.217)]),
    # The upright slot beside the intake (a brink of 18-50 mm all round), 4.5 mm out from it.
    'side_slot': (FRONT_VIEW, [(0.427, -0.215), (0.427, -0.048), (0.431, -0.0405), (0.439, -0.0395), (0.476, -0.0395),
                               (0.4835, -0.0415), (0.487, -0.048), (0.487, -0.215), (0.483, -0.222), (0.475, -0.223),
                               (0.439, -0.223), (0.431, -0.222), (0.427, -0.215)]),
    # The step out to the black lip under the bumper (followed: 9-18 mm): the bumper ends 4 mm above it, at its
    # foot, and the lip's face starts 4.5 mm under it. The lip's lower edge is the source's (followed, a brink),
    # 4.5 mm up on the lip.
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.259), (0.0, -0.259), (0.12, -0.2585), (0.2, -0.258), (0.32, -0.257),
                                (0.64, -0.257), (0.72, -0.255), (0.8, -0.253), (0.88, -0.2505), (0.96, -0.247),
                                (1.0, -0.2455), (1.04, -0.2445), (1.08, -0.2435)]),
    'lip_top': (FRONT_VIEW, [(-0.02, -0.2675), (0.0, -0.2675), (0.12, -0.267), (0.2, -0.2665), (0.32, -0.2655),
                             (0.64, -0.2655), (0.72, -0.2635), (0.8, -0.2615), (0.88, -0.259), (0.96, -0.2555),
                             (1.0, -0.254), (1.04, -0.253), (1.08, -0.252)]),
    'lip_low': (FRONT_VIEW, [(-0.02, -0.331), (0.0, -0.331), (0.4, -0.3305), (0.48, -0.3285), (0.6, -0.327),
                             (0.72, -0.325), (0.88, -0.324), (0.96, -0.3205), (1.0, -0.318), (1.04, -0.315),
                             (1.08, -0.3135)]),
    # The front arch's opening under the wing's seam, from the side: blender/cast_wheel.py's points down to
    # y = -0.176 and straight down from there, as the source has it. It ends where 'arch_front' starts.
    'arch_front_low': ('side', [(1.52, -0.345), (1.52, -0.25), (1.519, -0.176), (1.513, -0.122), (1.501, -0.071),
                                (1.485, -0.022), (1.464, 0.024), (1.452, 0.048)]),
    # What is let into the bumper, each a closed line 3-4.5 mm outside its brink, read off maps of the heights at
    # 0.25-0.4 mm a pixel: the round indicator, the three-cornered outlet in front of the wheel (the source has a bar
    # across it, which is laid in afterwards) and the three upright slots between the grille and the headlamp (faint
    # on the source, 12-15 mm wide on the car: placed where the source has them, as wide as on the photographs).
    'blinker': (FRONT_VIEW, circle(0.688, -0.045, 0.029)),
    'outlet': (FRONT_VIEW, [(0.9765, -0.074), (1.017, -0.074), (1.0215, -0.083), (1.0175, -0.2215), (0.955, -0.2235),
                            (0.8905, -0.2285), (0.9765, -0.074)]),
    'nose_slot_1': (FRONT_VIEW, slit(0.385, 0.098, 0.007, 0.032, -0.003)),
    'nose_slot_2': (FRONT_VIEW, slit(0.4255, 0.098, 0.007, 0.032, -0.003)),
    'nose_slot_3': (FRONT_VIEW, slit(0.466, 0.098, 0.007, 0.032, -0.003)),
    # --- The rear end -------------------------------------------------------------------------------------------
    # "Snapped" means: a rough line drawn over a picture of the source's heights in that view (blender/cast_map.py,
    # 1 mm a pixel) and each point of it moved across the line to the darkest pixel within 5 mm, which is the
    # groove's bottom; the result drawn over the picture and looked at.
    # The rear door's belt, from the front door's on back to the door's rear shut line: 4.5 mm under the brink the
    # paint ends on against the window, followed as that brink (a step of 16 to 19 mm back to the glass's rear
    # corner at z = -1.20, 3 mm behind it, where a black trim stands in the window's corner; the last two points
    # run it on at the slope it has). Its first two points lie on the front door's belt, so the two meet.
    'belt_rear': ('side', [(-0.38, 0.473), (-0.405, 0.4745), (-0.44, 0.477), (-0.48, 0.48), (-0.52, 0.4825),
                           (-0.56, 0.4845), (-0.6, 0.487), (-0.64, 0.49), (-0.68, 0.4925), (-0.72, 0.495),
                           (-0.76, 0.4975), (-0.8, 0.4995), (-0.84, 0.5015), (-0.88, 0.504), (-0.92, 0.507),
                           (-0.96, 0.51), (-1.0, 0.513), (-1.04, 0.516), (-1.08, 0.5185), (-1.12, 0.521),
                           (-1.16, 0.523), (-1.2, 0.524), (-1.24, 0.5255), (-1.28, 0.5285), (-1.32, 0.5315),
                           (-1.345, 0.5335)]),
    # The rear door's lower edge over the side skirt, on from the front door's: 1 cm over the brink of the skirt's
    # upper face, followed as that brink (a step of 23 to 70 mm). Run on at both ends.
    'door_low_rear': ('side', [(-1.06, -0.19), (-1.0, -0.19), (-0.92, -0.1905), (-0.84, -0.191), (-0.76, -0.1915),
                               (-0.68, -0.192), (-0.6, -0.193), (-0.52, -0.1945), (-0.44, -0.196), (-0.4, -0.1975),
                               (-0.36, -0.198)]),
    # The rear door's rear shut line, from the belt down to the rear arch's lip: a groove a millimetre deep that the
    # quarter panel lies flush with on both sides (the source's width is the same 2 cm before and behind it at every
    # height), followed from y = 0.53 down to 0.29 and snapped below that, where it turns forwards to the arch. The
    # first two points run it on over the belt, in the lean it has there.
    'door_rear': ('side', [(-1.313, 0.539), (-1.316, 0.534), (-1.3195, 0.527), (-1.321, 0.52), (-1.322, 0.51),
                           (-1.3225, 0.5), (-1.327, 0.49), (-1.327, 0.48), (-1.328, 0.47), (-1.328, 0.46),
                           (-1.328, 0.45), (-1.328, 0.44), (-1.3295, 0.43), (-1.33, 0.42), (-1.33, 0.41),
                           (-1.3285, 0.4), (-1.327, 0.39), (-1.3235, 0.38), (-1.323, 0.37), (-1.3205, 0.36),
                           (-1.3185, 0.35), (-1.317, 0.34), (-1.3165, 0.33), (-1.314, 0.32), (-1.312, 0.31),
                           (-1.3105, 0.3), (-1.3095, 0.29), (-1.304, 0.281), (-1.301, 0.2705), (-1.2957, 0.2615),
                           (-1.2907, 0.252)]),
    # The rear arch's opening: the crest of the lip round it, from blender/cast_wheel.py, from the skirt over the
    # wheel and down to the rear bumper's lower edge. The rear door, the quarter panel and the rear bumper each end
    # on a stretch of it. The first point and the last two run it on.
    'arch_rear': ('side', [(-1.018, -0.23), (-1.019, -0.181), (-1.021, -0.129), (-1.029, -0.078), (-1.04, -0.029),
                           (-1.056, 0.019), (-1.078, 0.065), (-1.105, 0.109), (-1.138, 0.148), (-1.178, 0.182),
                           (-1.223, 0.209), (-1.271, 0.229), (-1.322, 0.243), (-1.375, 0.248), (-1.427, 0.246),
                           (-1.479, 0.239), (-1.53, 0.223), (-1.577, 0.199), (-1.619, 0.166), (-1.654, 0.128),
                           (-1.684, 0.086), (-1.708, 0.041), (-1.727, -0.006), (-1.744, -0.053), (-1.756, -0.103),
                           (-1.765, -0.155), (-1.771, -0.205), (-1.774, -0.25)]),
    # The paint's edge behind and over the rear door's window: the groove the door's shut line runs on in from the
    # belt, up the C-pillar and forwards under the roof, 2 cm outside the brink the glass lies under at the
    # pillar's foot and right beside it from the turn on. Snapped in the view tipped 45 degrees; between z = -1.08
    # and -1.00, where the groove closes in on the brink and the picture shows two lines 1 cm apart, it is led from
    # the outer one over to the inner. It turns into the window's top edge at z = -1.01 (car x 0.636, y 0.83): from
    # there on it rises 8 degrees or less. The points beyond are the same groove along the top of the window.
    'cwindow': (PILLAR_VIEW, [(-1.3084, -0.1532), (-1.3047, -0.1438), (-1.2933, -0.1272), (-1.2832, -0.1099),
                              (-1.2699, -0.0948), (-1.2571, -0.0794), (-1.2454, -0.0632), (-1.2314, -0.0489),
                              (-1.2181, -0.0339), (-1.2051, -0.0187), (-1.192, -0.0036), (-1.177, 0.0097),
                              (-1.1641, 0.0251), (-1.149, 0.0383), (-1.1355, 0.0531), (-1.1211, 0.067),
                              (-1.106, 0.0801), (-1.0916, 0.0943), (-1.0761, 0.107), (-1.06, 0.1175),
                              (-1.042, 0.1265), (-1.0207, 0.134), (-1.0028, 0.1405), (-0.9854, 0.1485),
                              (-0.9663, 0.1544), (-0.9476, 0.1614), (-0.9279, 0.165), (-0.9083, 0.1692),
                              (-0.8884, 0.1714), (-0.8686, 0.1742), (-0.8487, 0.1763), (-0.8289, 0.1794),
                              (-0.809, 0.181)]),
    # Where the roof ends and the C-pillar begins. PLACED: the source has no line there. Straight, in the same view,
    # from just outside the turn of the edge above to the rear screen's upper corner (car x 0.537, z -1.163) and
    # 15 mm on.
    'cpillar_top': (PILLAR_VIEW, [(-0.998, 0.13), (-1.163, 0.2501), (-1.1754, 0.2591)]),
    # The roof's rear edge against the rear screen, from the car's middle out: a groove half a millimetre deep,
    # followed. The last point is on the ridge it runs out in beyond the screen's corner.
    'roof_rear': ('top', [(-0.02, -1.2435), (0.0, -1.2435), (0.04, -1.245), (0.08, -1.243), (0.12, -1.241),
                          (0.16, -1.2385), (0.2, -1.234), (0.24, -1.2285), (0.28, -1.2225), (0.32, -1.214),
                          (0.36, -1.206), (0.4, -1.2), (0.44, -1.1915), (0.48, -1.1785), (0.52, -1.1725),
                          (0.56, -1.1465)]),
    # The rear screen's side edge against the C-pillar, from its upper corner back to its lower one: a groove,
    # followed (0.2 to 1.3 mm deep). The first point runs it on forwards, along the groove beside the roof; the
    # last is where the boot lid's side seam starts.
    'rscreen_side': ('top', [(0.531, -1.14), (0.539, -1.18), (0.543, -1.22), (0.548, -1.26), (0.5535, -1.3),
                             (0.559, -1.34), (0.566, -1.38), (0.573, -1.42), (0.58, -1.46), (0.5865, -1.5),
                             (0.593, -1.54), (0.5975, -1.58), (0.604, -1.62), (0.612, -1.66), (0.615, -1.7),
                             (0.624, -1.725), (0.6305, -1.742)]),
    # The rear screen's lower edge against the boot lid, from the car's middle out: a groove 1 to 2 mm deep at the
    # rear of the black band along the glass's foot, followed.
    'rscreen_low': ('top', [(-0.02, -1.8265), (0.0, -1.8265), (0.04, -1.828), (0.08, -1.827), (0.12, -1.8245),
                            (0.16, -1.8215), (0.2, -1.819), (0.24, -1.8145), (0.28, -1.8085), (0.32, -1.803),
                            (0.36, -1.796), (0.4, -1.7885), (0.44, -1.7805), (0.48, -1.771), (0.52, -1.762),
                            (0.56, -1.744), (0.6, -1.7325), (0.64, -1.73)]),
    # The boot lid's side seam on the deck, from the rear screen's lower corner back to the toe of the wing's end
    # plate, which stands on it: a groove half a millimetre deep, followed, and the points it gave (within 1.5 mm
    # of these, to either side) drawn as the even line a lid's shut line is.
    'boot_side': ('top', [(0.6305, -1.742), (0.6305, -1.8), (0.6285, -1.88), (0.627, -1.96), (0.627, -2.02)]),
    # The same seam down the car's rear, from under the wing's base to the tail lamp's upper edge, seen from behind
    # with the wing taken off the source: a dotted groove, read off a picture of the heights within 2 mm. The
    # last point is the one the lamp's outline is divided at.
    'boot_rear_side': ('rear', [(0.616, 0.534), (0.61, 0.5175), (0.605, 0.4975),
                                (0.601, 0.48), (0.599, 0.464), (0.597, 0.45), (0.5958, 0.4354)]),
    # The front edge of the wing's base on the boot lid, seen from above: the brink of its step, followed (under a
    # millimetre high in the car's middle, 35 mm at the end plate's toe). The last two points lead it in under the
    # plate's toe.
    'slab_front': ('top', [(-0.02, -1.965), (0.0, -1.965), (0.08, -1.9655), (0.16, -1.9675), (0.24, -1.9675),
                           (0.32, -1.97), (0.4, -1.973), (0.48, -1.9755), (0.56, -1.9815), (0.6, -1.9845),
                           (0.64, -1.987), (0.645, -1.992), (0.648, -2.005)]),
    # Where the boot lid ends under the base's nose. PLACED: the line above, 2 cm further back.
    'slab_under': ('top', [(-0.02, -1.985), (0.0, -1.985), (0.08, -1.9855), (0.16, -1.9875), (0.24, -1.9875),
                           (0.32, -1.99), (0.4, -1.993), (0.48, -1.9955), (0.56, -2.0015), (0.64, -2.007),
                           (0.68, -2.01)]),
    # The rear edge of the wing's base, a lip that hangs 14 to 25 cm out over the boot lid's rounded rear edge: its
    # brink seen from above with the blade taken off the source, followed. The last point runs it on into the end
    # plate's heel.
    'slab_rear': ('top', [(-0.02, -2.336), (0.0, -2.336), (0.08, -2.3355), (0.16, -2.334), (0.2, -2.332),
                          (0.24, -2.3295), (0.28, -2.326), (0.32, -2.3215), (0.36, -2.3165), (0.4, -2.311),
                          (0.44, -2.305), (0.48, -2.299), (0.52, -2.2935), (0.56, -2.2885), (0.6, -2.2865),
                          (0.64, -2.2875)]),
    # Where the boot lid's rear face starts under that lip, seen from behind: the bottom of the slot between the
    # lip's underside and the lid, followed as the deepest place (to x = 0.44 and from 0.48 on it found two places
    # 14 mm apart; the points between are led from one to the other). The last two points lead it to the first of
    # the lid's side seam down the rear, under the end plate's foot.
    'lid_fold': ('rear', [(-0.02, 0.5275), (0.0, 0.5275), (0.08, 0.5275), (0.16, 0.5275), (0.24, 0.5265),
                          (0.32, 0.5255), (0.4, 0.525), (0.44, 0.527), (0.48, 0.532), (0.52, 0.5365),
                          (0.56, 0.5385), (0.6, 0.537), (0.616, 0.534)]),
    # The tail lamp's outline, unrolled round the rear corner: a groove half a millimetre deep all the way round,
    # snapped, in three stretches that share their end points. Against the boot lid, from its lower inner corner up
    # its inner edge and along its top to where the lid's side seam comes down on it:
    'lamp_lid': (REAR_VIEW, [(0.4008, 0.217), (0.4067, 0.2361), (0.4148, 0.2544), (0.4196, 0.274),
                             (0.4288, 0.2921), (0.4351, 0.311), (0.4407, 0.3297), (0.4506, 0.3471),
                             (0.4577, 0.3659), (0.4677, 0.3821), (0.4798, 0.398), (0.4871, 0.4033),
                             (0.4963, 0.4073), (0.5141, 0.4152), (0.5338, 0.4191), (0.553, 0.4242),
                             (0.5723, 0.4294), (0.5954, 0.4354)]),
    # against the quarter panel, on along its top, round its outer end and down to its lower outer corner:
    'lamp_outer': (REAR_VIEW, [(0.5954, 0.4354), (0.6106, 0.4386), (0.6303, 0.4421), (0.65, 0.4461),
                               (0.6695, 0.4502), (0.6894, 0.4522), (0.7091, 0.4543), (0.729, 0.4561),
                               (0.749, 0.4564), (0.7689, 0.4563), (0.7889, 0.4555), (0.7988, 0.453),
                               (0.8075, 0.4511), (0.8178, 0.4493), (0.8294, 0.444), (0.8333, 0.4348),
                               (0.835, 0.4251), (0.835, 0.4139), (0.835, 0.4039), (0.8331, 0.394), (0.832, 0.384),
                               (0.8292, 0.37), (0.8254, 0.3548), (0.8184, 0.3361), (0.8112, 0.3174),
                               (0.8033, 0.2998), (0.794, 0.2821), (0.7851, 0.2654), (0.7784, 0.2578),
                               (0.7712, 0.2509), (0.7623, 0.245), (0.7558, 0.239), (0.7469, 0.2338)]),
    # and against the rear bumper, back along its lower edge.
    'tail_low': (REAR_VIEW, [(0.7469, 0.2338), (0.7378, 0.2296), (0.7285, 0.2258), (0.7182, 0.2246), (0.7082, 0.2236), (0.6884, 0.2215),
                             (0.6684, 0.2197), (0.6485, 0.2182), (0.6285, 0.2176), (0.6085, 0.2172),
                             (0.5884, 0.2175), (0.5685, 0.2165), (0.5484, 0.2165), (0.5285, 0.2152),
                             (0.5085, 0.2152), (0.4885, 0.2155), (0.4685, 0.2148), (0.4485, 0.2148),
                             (0.4285, 0.2145), (0.4085, 0.215), (0.4008, 0.217)]),
    # The lamp's clear field (reversing lamp and indicator under one clear lens, after the photographs). PLACED on
    # a picture of the source's colours in the same view, within 3 mm: the source has no line round it. Along the
    # top, inside the lid's corner, it is 5 to 7 mm lower than the colours have it, which leave 4 mm of red there:
    # that near the lamp's own edge, knit() and the check take the two edges for one.
    'lamp_clear': (REAR_VIEW, [(0.466, 0.344), (0.476, 0.364), (0.492, 0.386), (0.516, 0.402), (0.556, 0.413),
                               (0.604, 0.4245), (0.66, 0.4335), (0.716, 0.4352), (0.732, 0.428), (0.736, 0.412),
                               (0.734, 0.38), (0.724, 0.356), (0.704, 0.344), (0.58, 0.338), (0.472, 0.338),
                               (0.466, 0.344)], True),
    # The seam between the boot lid and the rear bumper, from the car's middle out: the groove in the corner at the
    # foot of the lid's rear face, followed (8 to 11 mm deep), and on up round the lid's lower corner to the tail
    # lamp's lower inner one, read off the picture of the heights.
    'rear_bumper_top': (REAR_VIEW, [(-0.02, 0.168), (0.0, 0.168), (0.08, 0.168), (0.16, 0.1675), (0.24, 0.1675),
                                    (0.32, 0.167), (0.36, 0.1685), (0.378, 0.172), (0.389, 0.19), (0.396, 0.206),
                                    (0.4008, 0.217)]),
    # The seam between the quarter panel and the rear bumper, from the tail lamp to the rear arch: a groove on the
    # flank, snapped from the second point on. Its first point is the lamp's outline's, in the lamp's lower outer
    # corner (PLACED there: at the corner's start the quarter panel ran out in a point of 42 degrees): between the two the source has no line, and the seam is straight. It ends 2 cm short of the arch.
    'rear_bumper_side': (REAR_VIEW, [(0.7469, 0.2338), (0.7948, 0.2021), (0.8145, 0.1973), (0.8544, 0.1941),
                                     (0.8944, 0.1924), (0.9344, 0.1911), (0.9743, 0.188), (1.0143, 0.1874),
                                     (1.0542, 0.1833), (1.0942, 0.1822), (1.1343, 0.182), (1.1742, 0.181),
                                     (1.214, 0.1771)]),
    # The rear bumper's lower edge, from the car's middle out to the rear arch: the brink its face ends on over the
    # underside, followed (a step of 30 mm and more). It steps 3 cm down at 0.58. The last point runs it on.
    'rear_bumper_low': (REAR_VIEW, [(-0.02, -0.127), (0.0, -0.127), (0.04, -0.1295), (0.2, -0.129), (0.36, -0.131),
                                    (0.48, -0.13), (0.52, -0.133), (0.56, -0.137), (0.6, -0.166), (0.64, -0.1695),
                                    (0.68, -0.174), (0.72, -0.178), (0.76, -0.1815), (0.8, -0.1855),
                                    (0.84, -0.1915), (0.88, -0.198), (0.92, -0.2055), (0.96, -0.212),
                                    (1.0, -0.2225), (1.04, -0.226), (1.1, -0.23)]),
    # The same edge on the car's right, where it rises in an arch over the tail pipe (the pipe is 9 cm across with
    # its middle at x = 0.56, y = -0.10). PLACED after the source seen from behind: there the arch is 17 cm wide at
    # its feet and clears the pipe by a centimetre; its heights were not measured, the pipe's own lump fills it.
    'rear_bumper_low_cut': (REAR_VIEW, [(-0.02, -0.127), (0.0, -0.127), (0.04, -0.1295), (0.2, -0.129), (0.36, -0.131),
                                        (0.44, -0.1305), (0.468, -0.128), (0.48, -0.105), (0.495, -0.075),
                                        (0.52, -0.05), (0.56, -0.04), (0.6, -0.05), (0.625, -0.075), (0.64, -0.105),
                                        (0.652, -0.14), (0.66, -0.168), (0.68, -0.174), (0.72, -0.178),
                                        (0.76, -0.1815), (0.8, -0.1855), (0.84, -0.1915), (0.88, -0.198),
                                        (0.92, -0.2055), (0.96, -0.212), (1.0, -0.2225), (1.04, -0.226), (1.1, -0.23)]),
    # The car's middle on the rear bumper's face, where its two halves meet. PLACED.
    'rear_middle': (REAR_VIEW, [(0.0, 0.16), (0.0, 0.04)]),
    # The crest between the rear bumper's upper face and its rear face. PLACED: the two turn into each other in a
    # rounding of some 3 cm with no line; level at the height the rounding is half way round in cuts along the car.
    'rear_crest': (REAR_VIEW, [(-0.02, 0.125), (0.0, 0.125), (0.3, 0.125), (0.6, 0.125), (0.82, 0.125)]),
    # Where the upper face ends round the corner, and the bumper is one face from its seam down. PLACED.
    'rear_crest_end': (REAR_VIEW, [(0.8, 0.215), (0.8, 0.16), (0.8, 0.11)]),
    # The recess for the number plate in the bumper's rear face, 4 cm deep at its top and open at the bumper's
    # lower edge, where the source has a lip of 5 mm: its top edge, followed as a brink (21 to 24 mm), and its side,
    # straight down from the brink followed at the top (6 to 9 mm, fading: further down the follower left it for
    # the recess's floor, seen on the picture of the heights, where the side is a straight line), with the corner's
    # rounding of 15 mm read off that picture. Run on past the bumper's lower edge.
    'plate_recess': (REAR_VIEW, [(-0.02, 0.076), (0.0, 0.076), (0.276, 0.076), (0.2865, 0.0715), (0.291, 0.061),
                                 (0.291, -0.16)])
}
# The lens's whole outline: 'lamp_edge' from the corner the wing's seam meets it in, and 'lamp_low' back to there.
MEASURED['lamp_lens'] = (FRONT_VIEW, MEASURED['lamp_edge'][1][1:] + MEASURED['lamp_low'][1][3:-1])
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    'handle': ('side', [(-0.31, 0.31), (-0.06, 0.31), (-0.06, 0.425), (-0.31, 0.425), (-0.31, 0.31)]),
    'mirror': ('side', [(0.32, 0.4), (0.6, 0.4), (0.6, 0.62), (0.32, 0.62), (0.32, 0.4)]),
    'repeater': ('side', [(0.715, 0.172), (0.79, 0.172), (0.79, 0.247), (0.715, 0.247), (0.715, 0.172)]),
    # The source's number plate, on the bumper under the air intake and over that one's lower edge.
    'front_plate': (FRONT_VIEW, [(-0.14, -0.262), (0.14, -0.262), (0.14, -0.195), (-0.14, -0.195), (-0.14, -0.262)]),
    # The wipers, on the windscreen; the scoop and the antenna on the roof.
    'wipers': ('top', [(-0.01, 0.745), (0.62, 0.745), (0.62, 0.8), (0.45, 0.87), (-0.01, 0.9), (-0.01, 0.745)]),
    'roof_scoop': ('top', [(-0.01, -0.34), (0.2, -0.34), (0.2, 0.14), (-0.01, 0.14), (-0.01, -0.34)]),
    'antenna': ('top', [(-0.01, -0.88), (0.045, -0.88), (0.045, -0.66), (-0.01, -0.66), (-0.01, -0.88)]),
    # The mud flap behind the front wheel, seen from the side, from 2.5 mm behind its rear edge: a part of its own.
    'flap_front': ('side', [(0.7005, -0.34), (0.80, -0.34), (0.80, -0.12), (0.7545, -0.12), (0.7005, -0.34)]),
    'handle_rear': ('side', [(-1.27, 0.33), (-1.0, 0.33), (-1.0, 0.455), (-1.27, 0.455), (-1.27, 0.33)]),
    # The wing's base on the boot lid, from a centimetre in front of its step back, seen from above: the lid is
    # carried on under its nose.
    'slab': ('top', [(-0.02, -1.955), (0.2, -1.958), (0.4, -1.963), (0.56, -1.972), (0.66, -1.978), (0.66, -2.06),
                     (-0.02, -2.06), (-0.02, -1.955)]),
    # The foot of the wing's end plate on the quarter panel's shoulder, seen from above, a centimetre wider all round.
    'wing_foot': ('top', [(0.6, -1.985), (0.705, -1.985), (0.705, -2.34), (0.6, -2.34), (0.6, -1.985)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm. The
    bonnet is cast from it: the valleys beside its middle are up to 10 mm deeper on the source's right side than on
    its left, over their whole length, and neither side has a detail the other lacks."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


# The bonnet's front edge from the grille's corner out to the headlamp, where it is the shut line against the bumper:
# where it lies along the car (z) at each x, measured on the source from above as the brink the bonnet ends on (going
# forwards, the last place before the height falls by more than 6 mm within 2 mm; the mean of the car's two sides).
# The seam itself is followed from the front along the groove under that brink, 11 mm deep at the most, and a
# seam's place in depth is the groove's bottom: seen from above that is 1 to 2.5 cm in on the bonnet, which ended
# that much too high there, with its lip hanging down to the groove (the user, 2026-12-20).
NOSE_X = [0.32, 0.36, 0.38, 0.40, 0.42, 0.44, 0.46, 0.48, 0.50, 0.52]
NOSE_Z = [1.9485, 1.9360, 1.9245, 1.9100, 1.8960, 1.8850, 1.8720, 1.8600, 1.8400, 1.8115]


def nose_edge(x):
    """Where the bonnet's front edge lies along the car (z) at x: see the seam 'bonnet_front'."""
    x = np.abs(x)
    return np.where(x < 0.32, 1.969 - 0.2 * x ** 2, np.interp(x, NOSE_X, NOSE_Z))


class Nose(Even):
    """The same, with the bonnet's nose run on to its front edge. The nose rolls over into the grille's opening
    there, a drop of 14 cm in 5 mm seen from above (and into the shut line beside it), so the heights measured within NOSE of the edge
    are the nose at one point and the opening's wall at the next: the bonnet's rim came out a centimetre up and
    down along the edge, and its lip, which goes down along the surface's normal at the rim, leaned a different
    way at each point (the user, 2026-12-20). From NOSE behind the edge on, the surface runs on straight with the
    slope it has there."""

    def mean_height(self, view, uv, side=1):
        h = super().mean_height(view, uv, side)
        if view != 'top':
            return h
        z = nose_edge(uv[:, 0]) - NOSE
        at, slope = (Even.mean_height(self, view, np.column_stack([uv[:, 0], z - back]), side) for back in (0, NOSE))
        return np.where((np.abs(uv[:, 0]) <= NOSE_X[-1]) & (uv[:, 1] > z), at + (at - slope) / NOSE * (uv[:, 1] - z), h)


NOSE = 0.006


class Crowned(Even):
    """The roof's front edge where the scoop on the roof hangs out over it (within 0.21 m of the middle): the
    height there is the edge's own beside the scoop, run on across the middle as an even crown."""

    def mean_height(self, view, uv, side=1):
        h, x = super().mean_height(view, uv, side), np.abs(uv[:, 0])
        beside = (x > 0.21) & (x < 0.45) & ~np.isnan(h)
        return np.where(x <= 0.21, np.polyval(np.polyfit(x[beside]**2, h[beside], 1), x**2), h)


SEAM = 0.001
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, tolerance=SEAM) for name, line in MEASURED.items()}
# The bonnet's front edge. Over the grille the source's edge is even; the seam was not: it is drawn in the front
# view on the lip of the grille's opening, which that view sees edge on, so its place along the car came out up to
# 2 cm off from point to point, with a corner on the car's middle, and the bonnet's lip showed every bit of it (the
# user, 2026-12-20). Its place along the car is the source's edge as measured from above instead (where the surface
# breaks into the opening, every 4 cm): z = 1.969 on the middle to 1.949 at x = 0.32, which is 1.969 - 0.2 x^2
# within a millimetre, and from there out to the headlamp the brink over the shut line (nose_edge()).
_edge = seams['bonnet_front']
_edge[:, 1] = np.where(np.abs(_edge[:, 0]) <= NOSE_X[-1], -nose_edge(_edge[:, 0]), _edge[:, 1])  # Blender's Y is the car's -z
seams['screen_edge'] = seam(Crowned(source), *MEASURED['screen_edge'], corners=True, tolerance=SEAM)
seams.update({name: seam(source, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
# The same without the rear wing's blade and end plates (every triangle wholly above y = 0.60 behind z = -2.00, and
# above y = 0.545 outside x = 0.60, where the plates stand on the boot lid's side seams): what lies under them is
# cast and measured from this one.
deck = Source.__new__(Source)
deck.co = source.co
_wing = (source.co[:, 1] > 2.0) & ((source.co[:, 2] > 0.60) | ((source.co[:, 2] > 0.545) & (np.abs(source.co[:, 0]) > 0.60)))
deck.tris = source.tris[~_wing[source.tris].all(axis=1)]
deck.tree = BVHTree.FromPolygons(deck.co.tolist(), deck.tris.tolist())
# And without everything over the wing's base on the boot lid, whose top is cast from above: the blade, and the
# plates from y = 0.60 up.
bare = Source.__new__(Source)
bare.co = source.co
_over = (source.co[:, 1] > 1.93) & (source.co[:, 2] > 0.60) & (np.abs(source.co[:, 0]) < 0.75)
bare.tris = source.tris[~_over[source.tris].all(axis=1)]
bare.tree = BVHTree.FromPolygons(bare.co.tolist(), bare.tris.tolist())


class Own(Source):
    """A source whose height is each side's own: the rear bumper is its left half mirrored, and the source's right
    half has a cut-out for the tail pipe in its lower edge. The lower of the two sides would give both halves the
    cut-out."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        return self.height(view, uv, side)


rear = Own(deck)


class Left(Own):
    """A source whose height on the car's right is the left side's there: the rear bumper's right half is the left
    one's mirror image, but for its lower edge."""

    def mean_height(self, view, uv, side=1):
        return self.height(view, np.abs(uv) * [1, 0] + uv * [0, 1], side)


class Under(Even):
    """The boot lid's own height where the wing's base lies on it: the lid's at z = -1.95, in front of the base, at
    the same place across the car."""

    def mean_height(self, view, uv, side=1):
        return super().mean_height(view, np.column_stack([uv[:, 0], np.full(len(uv), -1.95)]), side)


# The seams the wing stands over are measured without it, the rear edge of its base without the blade over it, and
# the boot lid's edge under the base has the lid's own height.
for name in ('boot_side', 'boot_rear_side', 'lid_fold', 'lamp_lid', 'lamp_outer', 'tail_low', 'lamp_clear',
             'rear_bumper_top', 'rear_bumper_side'):
    seams[name] = seam(deck, *MEASURED[name][:2], corners=len(MEASURED[name]) > 2, tolerance=SEAM)
for name in ('slab_front', 'slab_rear'):
    seams[name] = seam(bare, *MEASURED[name], tolerance=SEAM)
seams['slab_under'] = seam(Under(deck), *MEASURED['slab_under'], tolerance=SEAM)


def run_on(name, length, start=False):
    """Runs a seam on straight in space, past its last point (or its first): past a lip or an overhang the source
    has nothing to lift a point onto, and one lifted there lands on the tyre or in the wheel arch."""
    line = seams[name][::-1] if start else seams[name]
    way = line[-1] - line[-2]
    line = np.vstack([line, line[-1] + length * way / np.linalg.norm(way)])
    seams[name] = line[::-1] if start else line


run_on('door_rear', 0.03)  # across the rear arch's lip
run_on('rear_bumper_side', 0.05)  # the same
# Seams that end in one point are given that point once: fairing a seam moves its ends a millimetre, two views put
# the same place a millimetre apart, and an edge that short between two seams makes a panel's rims cross.
for a, b in (('lamp_lid', 'lamp_outer'), ('lamp_outer', 'tail_low'), ('tail_low', 'lamp_lid'),
             ('boot_rear_side', 'lamp_outer'), ('lamp_outer', 'rear_bumper_side'), ('rear_bumper_top', 'lamp_lid'),
             ('rscreen_side', 'boot_side'), ('lid_fold', 'boot_rear_side')):
    seams[a][-1] = seams[b][0]  # the first seam's last point is the second's first
# The bonnet, seen from above: its left half, from its rear edge beside the scoop out to the wing, forwards to the
# headlamp, along the lamp's top to the bumper's shut line and in over the grille to the middle, back along the
# middle to the scoop's mouth, under the mouth, round the fairing the scoop's end runs out in and on along the
# placed line behind it, where it has no edge.
made = panel(Nose(source), seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', ('lamp_edge', 0.0, 0.012), ('-bonnet_front', 0.0, 0.02), [(0.0, 2.0), (0.0, 1.3)],
              'scoop_mouth',
              '-scoop_side', ('-scoop_back', 0.0, 0.0)], mirror=True, limit=1600)
# The scoop, in the same part: its top from the bonnet's rear edge forwards to the lip over its mouth, where its
# edge goes 4 cm down in black: the mouth, as a dark opening.
made += panel(Even(source), seams, 'body_bonnet', 'paint', 'top',
              ['bonnet_rear', ('scoop_back', 0.0, 0.0), 'scoop_side', '~-scoop_mouth', [(0.0, 1.4), (0.0, 0.85)]],
              mirror=True, sunk=0.04, limit=700)
# A front door from the gap over the skirt to the belt, seen from the side, in two pieces that meet without a seam:
# the paint, and the black moulding along the belt, 2 cm high, whose upper edge goes down to the glass. Its window
# in the same part, with the black band round it and the black plate the mirror stands on: from the belt up the
# A-pillar's edge, back under the roof's rail and down the middle of the post between the windows.
made += panel(source, seams, 'body_door_front', 'paint', 'side', ['door_low', 'door_front', '=-belt_paint', '-door_mid'],
              pair=True, without=['handle', 'mirror'], limit=800)
made += panel(source, seams, 'body_door_front', 'black', 'side', ['=belt_paint', 'door_front', '~-belt', '-door_mid'],
              pair=True, without=['mirror'], limit=80)
made += panel(source, seams, 'body_door_front', 'glass', 'side', ['belt', 'cant_rail', 'bpost'], pair=True,
              rolled=False, without=['mirror'], order=3, limit=200)
# A front wing, unrolled round an axis inside it: from its rear edge, which stands out from the door and goes 3 cm
# down to it, round the foot of the A-pillar, along
# the bonnet's shut line to the headlamp, round the lamp's rear end, back along the bumper's seam and over the
# arch, whose lip it ends on with a black edge rolled in, and back along the gap over the skirt.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              [('wing_rear', 0.0, 0.03), 'pillar_foot', 'bonnet_side', '-lamp_edge', '-wing_bumper_front', '-wing_bumper',
               '~arch_front', '-sill_wing'],
              pair=True, without=['repeater'], sunk=0.02, limit=900)
# The front bumper, unrolled round the car's corner, in one piece with the panel round the grille (the shut line
# between them is 0.2 mm deep on the source and is left out): its left half from the step out to the lip, up the
# arch's lip, along the wing's seam, round under the headlamp and up its inner end, in along the bonnet's front
# edge, down round the grille's opening, down the middle, round the air intake and down the middle again. Its edge
# into the intake goes 5 cm in, painted, and its edges into the grille and under the bonnet's front edge 14 mm: the
# bonnet's lip stands up to 2 cm over the panel's top there. The source's two sides differ here as on the bonnet.
made += panel(Even(source), seams, 'body_bumper_front', 'paint', FRONT_VIEW,
              ['bumper_low', '~arch_front_low', 'wing_bumper', 'wing_bumper_front', '-lamp_low',
               ('-bonnet_front', 0.0, 0.014), ('grille_edge', 0.0, 0.014), [(0.0, 0.06), (0.0, -0.06)], ('intake_edge', 0.0, 0.05),
               [(0.0, -0.19), (0.0, -0.29)]], mirror=True, without=['front_plate'],
              openings=[['side_slot'], ['outlet'], ['blinker'], ['nose_slot_1'], ['nose_slot_2'], ['nose_slot_3']],
              sunk=0.03, detail=0.003, tolerance=0.0007, limit=5000)
# The black lip under it, in the same part: it stands 1-2 cm forward of the bumper, and its upper edge goes down to
# the bumper's foot.
made += panel(Even(source), seams, 'body_bumper_front', 'black', FRONT_VIEW,
              ['lip_low', '~arch_front_low', ('-lip_top', 0.0, 0.015), [(0.0, -0.25), (0.0, -0.345)]], mirror=True,
              limit=300)
# The grille and the air intake: each a flat black floor at the depth of what the source has in the opening, under
# the bars laid on it afterwards. The grille's is between the bonnet's front edge and the bumper's opening.
made += panel(source, seams, 'body_grille', 'black', FRONT_VIEW, ['bonnet_front', 'grille_edge', [(0.0, 0.0), (0.0, 0.2)]],
              mirror=True, order=1, lowest=True, rolled=False, joins=False, limit=40)
made += panel(source, seams, 'body_intake', 'black', FRONT_VIEW, ['intake_edge', [(0.0, -0.3), (0.0, 0.05)]],
              mirror=True, order=1, lowest=True, rolled=False, without=['front_plate'], joins=False, limit=40)
# The round indicator in the bumper, with black sides.
made += panel(source, seams, 'blinker', 'amber', FRONT_VIEW, ['~blinker'], pair=True, sunk=0.012, joins=False,
              limit=60)
# A side skirt, between the arches, in two pieces that meet bare along the crest of its rounding: its upper face,
# seen from the side and 30 degrees from above, from the inner corner under the doors (3 mm short of it, its edge
# 12 mm down) out to the crest, from the wall at the wing's rear edge back to the rear arch; and its face, seen from
# the side, from the crest (and under the wing from the wing's lower seam, up a step at the wing's rear edge) down
# to where it rolls in under the car. The face's ends are rolled 3 cm in: the skirt's end faces, towards the wheels.
# Woven grey on the car this one is modelled on (the user's photos): the game's 'dark'.
made += panel(Even(source), seams, 'body_sill', 'dark', SKIRT_VIEW,
              [('skirt_top', 0.003, 0.012), [(0.637, -0.53), (0.637, -0.66)], ('-skirt_brink', 0.0, 0.0),
               [(-1.020, -0.66), (-1.020, -0.53)]],
              pair=True, joins=False, limit=160)
made += panel(Even(source), seams, 'body_sill', 'dark', 'side',
              [('skirt_brink', 0.0, 0.0), ('wing_rear', 0.0, 0.0), 'sill_wing', ('skirt_front', 0.002, 0.03),
               '-skirt_low', ('-skirt_rear', 0.002, 0.03)],
              pair=True, joins=False, without=['flap_front'], limit=360)
# A rear door from the gap over the skirt to the belt, seen from the side: from the front door's shut line back to
# its own, which runs down onto the rear arch, and forwards along the arch's lip, where its edge is rolled in black.
made += panel(source, seams, 'body_door_rear', 'paint', 'side',
              ['door_low_rear', 'door_mid', '=belt_paint_rear', 'door_rear', '~-arch_rear'],
              pair=True, without=['handle_rear'], sunk=0.02, limit=1000)
# The black moulding along its belt and its window, as the front door's: the glass from the belt up the C-pillar's
# edge, forwards under the roof's rail and down the middle of the post between the windows.
made += panel(source, seams, 'body_door_rear', 'black', 'side', ['=-belt_paint_rear', 'door_mid', '~belt_rear', 'door_rear'],
              pair=True, limit=80)
made += panel(source, seams, 'body_door_rear', 'glass', 'side', ['belt_rear', 'cwindow', '-cant_rail', 'bpost'], pair=True,
              rolled=False, order=3, limit=200)
# A quarter panel, seen 30 degrees from above and 40 from behind: up the rear door's shut line, up the C-pillar
# along the door's window, across to the rear screen's upper corner, down the screen's side and back along the boot
# lid's seam, down the car's rear to the tail lamp, round the lamp's outer end, forwards along the bumper's seam and
# over the rear arch. It lies flush with the door (no step, unlike the front wing), and is carried on under the
# foot of the wing's end plate, which stands on its shoulder.
made += panel(deck, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['-door_rear', '~cwindow', 'cpillar_top', '~rscreen_side', 'boot_side', 'boot_rear_side', 'lamp_outer',
               'rear_bumper_side', '~-arch_rear'], pair=True, without=['wing_foot'], sunk=0.02, limit=1500)
# The rear screen, seen from above. Glass only: the banner across its top is livery.
made += panel(deck, seams, 'body_backlight', 'glass', 'top',
              ['roof_rear', 'rscreen_side', '-rscreen_low', [(0.0, -1.86), (0.0, -1.21)]], mirror=True, rolled=False,
              limit=400)
# The boot lid's top, seen from above: from the rear screen back to where it ends under the nose of the wing's
# base.
made += panel(deck, seams, 'body_bootlid', 'paint', 'top',
              ['~rscreen_low', 'boot_side', '-slab_under', [(0.0, -2.03), (0.0, -1.8)]], mirror=True,
              without=['slab'], limit=500)
# Its rear face, seen from behind, in the same part: from where it starts under the base's lip down its rounded
# rear edge to the bumper, between the tail lamps.
made += panel(deck, seams, 'body_bootlid', 'paint', 'rear',
              ['rear_bumper_top', 'lamp_lid', '-boot_rear_side', '-lid_fold', [(0.0, 0.56), (0.0, 0.14)]],
              mirror=True, limit=1100)
# A tail lamp, unrolled round the corner: the red lens with an opening for the clear field, and the clear field.
made += panel(deck, seams, 'taillight', 'tail', REAR_VIEW, ['lamp_lid', 'lamp_outer', 'tail_low'],
              openings=[['lamp_clear']], pair=True, rolled=False, joins=False, tolerance=0.0007, limit=400)
made += panel(deck, seams, 'taillight', 'reverse', REAR_VIEW, ['lamp_clear'], pair=True, rolled=False, joins=False,
              tolerance=0.0007, limit=160)
# The rear bumper's face, unrolled round the corners: from its lower edge up the arch's lip, back along the quarter
# panel's seam to where its upper face begins, down to the crest and along it to the middle, and round the recess
# for the number plate, whose edge goes 4 cm in. The car's left half as the source has it (Own), and the right one
# as its mirror image (Left, on the left half's seams mirrored) but for its lower edge, which rises in an arch
# over the tail pipe. The two meet bare on the car's middle. It stands in the corner under the boot lid's rear face
# and does not join its neighbours.
BUMPER_FACE = ['rear_bumper_low', ('-arch_rear', 0.006, 0.02, True), '-rear_bumper_side', ('rear_crest_end', 0.0, 0.0),
               ('-rear_crest', 0.0, 0.0), ('rear_middle', 0.0, 0.0), ('plate_recess', 0.002, 0.04)]
right = {name: seams[name] * [-1, 1, 1] for name in ('arch_rear', 'rear_bumper_side', 'rear_crest_end', 'rear_crest',
                                                     'rear_middle', 'plate_recess')}
right['rear_bumper_low'] = seams['rear_bumper_low_cut'] * [-1, 1, 1]
made += panel(rear, seams, 'body_bumper_rear', 'paint', REAR_VIEW, BUMPER_FACE, sunk=0.02, joins=False,
              tolerance=0.001, limit=1000)
made += panel(Left(deck), right, 'body_bumper_rear', 'paint', REAR_VIEW, BUMPER_FACE, sunk=0.02, joins=False,
              tolerance=0.001, limit=1000)
# The recess's floor, in the same part.
made += panel(rear, seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['plate_recess', '-rear_bumper_low', [(0.0, -0.16), (0.0, 0.1)]], mirror=True, rolled=False, order=1,
              lowest=True, joins=False, limit=40)
# Its upper face, seen 45 degrees from above: from the crest up to the seam under the tail lamps and the boot lid.
made += panel(rear, seams, 'body_bumper_rear', 'paint', REAR_TOP_VIEW,
              [('rear_crest', 0.0, 0.0), ('-rear_crest_end', 0.0, 0.0), '-rear_bumper_side', 'tail_low', '-rear_bumper_top',
               [(-1.145, -1.274), (-1.2, -1.398)]], mirror=True, joins=False, limit=400)
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers, out to the paint's edge.
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_edge', '-screen_lower', [(0.0, 0.38), (0.0, 0.97)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=400)
# The roof with the A-pillars and the rails over the side windows, seen from above: its left half, from the middle
# of its rear edge forwards to the windscreen, round the screen's corner and down the pillar to its foot, across
# the foot and back along the wing's edge to the door, up the pillar along the door's window and back over both
# side windows, where its edge is black, and across the top of the C-pillar to the rear screen.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.3), (0.0, 0.15)], '~screen_edge', 'pillar_tip', '-pillar_foot', '~cant_rail', 'cpillar_top',
               '-roof_rear'], mirror=True, without=['roof_scoop', 'antenna'], tolerance=0.002, limit=1400)
# The cowl between the bonnet and the windscreen, seen from above: black, cast under the wipers, which lie
# differently on the car's two sides: one even sheet (a polynomial of order 2).
made += panel(source, seams, 'body_cowl', 'black', 'top',
              ['cowl_front', '-screen_edge', '-screen_lower', [(0.0, 0.7), (0.0, 0.92)]], mirror=True,
              order=2, limit=200)
# The bonnet's two pieces meet bare along the placed line behind the scoop, and each door's paint and the moulding
# along its belt likewise.
knit('body_bonnet')
# So do the rear bumper's faces along its crest, and a tail lamp's two fields.
knit('body_bumper_rear')
knit('taillight_L', 0.004)
knit('taillight_R', 0.004)
for _side in 'LR':
    knit(f'body_door_front_{_side}')
    knit(f'body_door_rear_{_side}')
# The skirt's two pieces meet bare along the crest of its rounding.
knit('body_sill_L')
knit('body_sill_R')
joined(made)
# The corners where three or four panels meet (car x, y, z, on the left): the bonnet's rear corner at the pillar's
# foot, the door's upper front corner under it, the rear door's upper rear corner and where its shut line comes down
# on the arch, the top of the C-pillar, the rear screen's two corners, the boot lid's corners under the wing's end
# plate and where its side seam comes down on the tail lamp, and the bumper's seam on the rear arch.
for point in ((0.734, 0.425, 0.732), (0.762, 0.415, 0.64), (0.762, 0.532, -1.318), (0.903, 0.232, -1.281),
              (0.633, 0.833, -1.000), (0.537, 0.891, -1.163), (0.631, 0.566, -1.742), (0.627, 0.548, -2.000),
              (0.616, 0.534, -2.055), (0.596, 0.435, -2.189), (0.877, 0.174, -1.608)):
    met(made, point)
# The screens' glass lies 4 mm under the roof and the pillars, which is what their mouldings stand against.
sunk(('body_screen', 'body_backlight'))

# What follows is not cast from the source as panels: parts that stand free and are measured as sections (the
# mirrors), shapes whose points are read off the source (the roof's scoop, the flaps, the antenna), the wheel, which
# is measured in its own way, and the car's underside, which is laid out. All of it is marked as standing off the
# source, and blender/cast_check.py measures only its mesh, but for the mirrors, which it holds to the source.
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


CAR = np.column_stack([source.co[:, 0], source.co[:, 2], -source.co[:, 1]])  # the source's points as car (x, y, z)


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


def shell(x, count, side=1):
    """The mirror's section in the upright cut along the car at `x` (on the car's left, or with `side` -1 the right
    mirror's, as if it were on the left): its loop there without the dish in its rear face (the loop's convex
    outline), as `count` points evenly along it from its foremost point, turning the same way every time, so that
    the sections of a row of cuts, and of the two sides, match point for point. With it the two ends, lower first, of
    the outline's longest straight stretch: the flat face it closes the dish with."""
    own = [r for r in loops((side * x, 0, 0), (1, 0, 0)) if np.all(r.mean(axis=0) * [side, 1, 1] >= (x - 0.01, 0.36, 0.25))
           and np.all(r.mean(axis=0) * [side, 1, 1] <= (x + 0.01, 0.62, 0.60))]
    assert own, f'the source has no loop of its own in the cut at x = {side * x} there'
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


# The rear wing, the game's loose part 'wing', in one piece as the source has it: the base that lies on the boot
# lid, whose ends rise into the end plates, the plates and the blade.
# The hoop, from the quarter panel's shoulder up its left plate, across the blade and down its right plate, is a
# skin over sections along it, each a loop of its own in a cut of the source: level cuts up the plate, cuts turned
# in steps round a line along the car through the hoop's inner corner, and upright cuts across the blade. All the
# cuts are parallel to the car's length, so each ring starts at its foremost point and they match. The lowest level
# cut is at FOOT, just over the base's top (lower, the plate is one with the base in a cut); it is there once more
# further down, on the line of the lip's underside (a straight line from where the lid's rear face starts under the
# lip, y = 0.535 at z = -2.06, to the foot of the nose, 0.555 at -2.29, read off cuts along the car), carried on
# forwards to the plate's toe: the source's plate stands on the quarter panel's shoulder with its toe only, and its
# lower edge hangs free over the body's rear corner, which falls away under it. (Taken down to the shoulder at each
# point's own place, the edge got teeth.)
CORNER, FAR = np.array([0.59, 0.735, 0.0]), ((0.55, 0.595, -2.45), (0.75, 0.86, -1.95))  # the left end only
FOOT, ROUND = 0.60, 36
hoop = [ring((0, y, 0), (0, 1, 0), *FAR, ROUND) for y in (FOOT, 0.62, 0.66, 0.70)]
# The base, seen from above with everything over it taken off the source, in the same part: from the car's middle
# out to the plate's own outline at FOOT, 2 mm inside it, so that the two surfaces meet where the source has them
# as one. It starts on a brink over the lid, its edge 35 mm down (the step is under a millimetre in the car's middle
# and 35 mm at the plate's toe: the edge goes down into the lid, which runs on 2 cm under it), and its rear is a
# lip that hangs 14 to 25 cm out over the lid's rear face: there it ends on a brink too, and its edge goes down
# the nose's rounding, 27 mm.
NOSE = 0.027
foot = hoop[0]  # the hoop's own points: with a finer line the base's edge would stand proud of the plate's toe
inner = foot[foot[:, 2].argmin():][::-1]  # the plate's inner side, from its toe back to its heel
inner = inner[(inner[:, 2] < -2.005) & (inner[:, 2] > -2.28)]  # between the base's two edges
inner = inner + 0.002 * (foot.mean(axis=0) - inner) / np.linalg.norm(foot.mean(axis=0) - inner, axis=1)[:, None]
seams['wing_inner'] = blender(inner)  # a seam and not loose points, which a mirrored panel puts on the car's middle
panel(bare, seams, 'wing', 'paint', 'top',
      [('slab_front', 0.002, 0.035), ('wing_inner', 0.0, 0.0), ('-slab_rear', 0.002, NOSE),
       [(0.0, -2.36), (0.0, -1.94)]], mirror=True, joins=False, limit=500)
# The lip's underside, which the source has rising from where the lid's rear face starts up to the nose: straight
# from the foot of the nose's edge to that line, across the car between the plates.
across = np.linspace(-0.63, 0.63, 25)  # 5 mm into each plate
fold, under = (seams[n][np.argsort(seams[n][:, 0])] for n in ('lid_fold', 'slab_under'))
# The nose's line at the base's own height 8 mm in from its brink: a point lifted on the brink itself can land on
# the bumper under it.
nose = np.array([p for p in MEASURED['slab_rear'][1] if 0 <= p[0] <= 0.6])
nose = np.column_stack([nose[:, 0], -nose[:, 1], Even(bare).mean_height('top', nose + [0, 0.008])])


def strip(one, other, drop=0.0):
    """The points of a strip across the car between two lines (Blender points, sorted by x), the first lowered by
    `drop`: at each place across, one point on each line."""
    return np.array([[x, np.interp(abs(x), line[:, 0], line[:, 1]), np.interp(abs(x), line[:, 0], line[:, 2]) - low]
                     for x in across for line, low in ((one, drop), (other, 0.0))])


QUADS = [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(len(across) - 1)]
below = strip(nose, fold, NOSE)
put('wing', 'paint', below, solid(below, QUADS, below.mean(axis=0) + (0, 0, 1)))
# The boot lid's top under the base, which shows when the wing has come off: straight from where the lid ends
# under the base's nose back to where its rear face starts under the lip.
lid = strip(under, fold)
put('body_bootlid', 'paint', lid, solid(lid, QUADS, lid.mean(axis=0) - (0, 0, 1)))
low = hoop[0].copy()
low[:, 1] = 0.535 + (-2.06 - low[:, 2]) * 0.02 / 0.23
hoop = [low] + hoop
hoop += [ring(CORNER, (-np.sin(a), np.cos(a), 0), *FAR, ROUND) for a in np.radians([0, 15, 30, 45, 60, 75, 90])]
hoop += [ring((x, 0, 0), (-1, 0, 0), (x - 0.01, 0.70, -2.45), (x + 0.01, 0.86, -2.0), ROUND) for x in (0.45, 0.30, 0.15, 0.0)]
hoop += [r * [-1, 1, 1] for r in hoop[-2::-1]]
points, bands, ends = skinned(blender(np.concatenate(hoop)).reshape(len(hoop), -1, 3))
# The skin has as many points round every section as the blade's leading edge needs, and most of its faces are
# flat: what lies within a degree of flat becomes one face. The wing does not dent, so it needs no points for that.
# Its left half is done and mirrored (it has a section on the car's middle), so the two halves stay each other's
# image.
flat = bmesh.new()
corners = [flat.verts.new(p) for p in points]
for face in [f for band in bands for f in band] + ends:
    flat.faces.new([corners[i] for i in face])
bmesh.ops.delete(flat, geom=[v for v in flat.verts if v.co.x < -1e-6], context='VERTS')
bmesh.ops.dissolve_limit(flat, angle_limit=math.radians(1), verts=flat.verts, edges=flat.edges, delimit={'MATERIAL', 'SHARP'})
bmesh.ops.triangulate(flat, faces=flat.faces)
bmesh.ops.mirror(flat, geom=flat.verts[:] + flat.edges[:] + flat.faces[:], axis='X', merge_dist=1e-6)
bmesh.ops.recalc_face_normals(flat, faces=flat.faces)
flat.verts.index_update()
put('wing', 'paint', [v.co[:] for v in flat.verts], [[v.index for v in f.verts] for f in flat.faces], measured=True)
flat.free()
# The door mirrors, loose parts, black as the carbon ones of the car this one is modelled on: each a skin over
# sections of the source from the door outwards to its tip, every one a loop of its own in an upright cut along the
# car (loops()), the mean of the source's two mirrors, which differ by 3 mm. The source's mirror is such a loop
# from x = 0.78 (nearer the door it runs into its foot) to 0.89, where it is 2 cm across. Its rear face is a dish
# 2 cm deep on the source: the sections are the loops' convex outlines, which close the dish with a flat face, and
# the glass is a strip of its own 1 mm behind that face, inside a frame 12 mm wide. What the source has not got is
# kept out of what the check holds to it: the flat face over the dish and its brink, the glass, and the root, the section at
# 0.78 once more at 0.735, inside the door's glass.
STATIONS, FRAME = (0.78, 0.79, 0.80, 0.81, 0.82, 0.83, 0.84, 0.85, 0.86, 0.87, 0.88, 0.89), 0.012
cuts = [[shell(x, 32, side) for side in (1, -1)] for x in STATIONS]
housing = np.array([(left[0] + right[0]) / 2 for left, right in cuts])
glazing = []  # per section inside the frame: the glass's lower and upper corner
for left, right in cuts:
    low, high = (left[1] + right[1]) / 2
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


# Those faces of the skin, by the section in the housing's middle, and the one next to them above and below: the
# source's dish goes 3 cm in under the housing's skin there, which the check would hold the skin to.
REAR = sorted({k % 32 for j in rear_face(housing[STATIONS.index(0.84)]) for k in (j - 1, j, j + 1)})
# The mirror's foot, on the door: a black plate in the front corner of the door's window, which the source has
# 10 to 15 mm proud of the glass, from under the mirror's root forwards to where the window's front edge meets the
# belt. Flat: a plane fitted to the source at seven places on the plate that the mirror does not hide from the side
# (read off a map of the source's colours seen from the side, where the plate is dark), 1 mm proud of it, with
# walls 2 cm in to the glass.
SAIL = np.array([(0.372, 0.576), (0.590, 0.421), (0.372, 0.433)])
ON_SAIL = np.array([(0.40, 0.58), (0.44, 0.56), (0.48, 0.54), (0.52, 0.50), (0.54, 0.46), (0.58, 0.44), (0.60, 0.44)])
sail_plane = np.linalg.lstsq(np.column_stack([ON_SAIL, np.ones(len(ON_SAIL))]), Even(source).mean_height('side', ON_SAIL), rcond=None)[0]
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(housing), -1, 3))
    # The tip's end face as a fan from the place that leaves no triangle without area (the section has straight
    # stretches, and a fan from a place on one has three points in a line).
    last = min(ends[30])
    fans = [[tuple(last + (a + j) % 32 for j in ((0, i, i + 1) if ends[30][0] == last else (i + 1, i, 0))) for i in range(1, 31)]
            for a in range(32)]
    tip = max(fans, key=lambda fan: min(np.linalg.norm(np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]])) for f in fan))
    put('mirror' + tag, None, points, {'black': [f for j, band in enumerate(bands) for f in band if j not in REAR] + tip,
                                       ('black', False): [f for j in REAR for f in bands[j]] + ends[:30]}, measured=True)
    pane = blender(glazing.reshape(-1, 3) * [side, 1, 1])
    put('mirror' + tag, 'glass', pane, [f[::side] for k in range(len(glazing) - 1)
                                        for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))])
    root = np.array([housing[0] - [0.045, 0, 0], housing[0]])
    points, bands, _ = skinned(blender(root.reshape(-1, 3) * [side, 1, 1]).reshape(2, -1, 3))
    put('mirror' + tag, 'black', points, [f for band in bands for f in band])
    out = np.column_stack([SAIL, np.ones(3)]) @ sail_plane + 0.001
    plate = np.vstack([frame('side', side)[0](SAIL, out), frame('side', side)[0](SAIL, out - 0.02)])
    put('body_door_front' + tag, 'black', plate, solid(plate, [(0, 1, 2), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)],
                                                       plate[3:].mean(axis=0) - (side * 0.02, 0, 0)))


# The scoop on the roof, in the roof's part (the roof is cast without it, see WITHOUT): a skin over rings read off
# the source from above, the mean of its two sides. Each ring is a rounded rectangle about the scoop: the first on
# the roof round its foot (and once more 12 mm under the roof), the next 3 cm in, on the brink of its wall, and
# three more over its crown. The foot was read off sections from above every 3 cm: the source steps down
# to the roof between x = 0.15 and 0.18, between z = 0.11 and 0.14 at the front and, by 3 cm only, between z = -0.31
# and -0.34 at the rear. Its mouth, the front wall between the straight part of its foot and its lip, is black.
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


SCOOP, AROUND = (0.178, 0.135, -0.335, 0.06), 40  # half its width, its front and rear, its corners' radius; points a ring
rings = []
for k, inset in enumerate((0.0, 0.0, 0.03, 0.055, 0.095, 0.14)):
    uv = rounded(SCOOP[0] - inset, SCOOP[1] - inset, SCOOP[2] + inset, max(SCOOP[3] - inset, 0.015), AROUND)
    rings.append(frame('top')[0](uv, Even(source).mean_height('top', uv) - (0.012 if k == 0 else 0)))
points, bands, ends = skinned(np.array(rings))
foot = rounded(*SCOOP, AROUND)
MOUTH = [j for j in range(AROUND) if all(abs(foot[i % AROUND, 0]) < SCOOP[0] - SCOOP[3] and foot[i % AROUND, 1] > SCOOP[1] - 1e-6
                                         for i in (j, j + 1))]
mouth = [f for j in MOUTH for f in bands[j][2:4]]
put('body_roof', None, points, {'paint': [f for j, band in enumerate(bands) for i, f in enumerate(band)
                                          if j not in MOUTH or not 2 <= i < 4] + ends, 'black': mouth})
# The antenna on the roof, a loose part: a rod as the source has it, from a foot on the car's middle at z = -0.696
# leaning 18 degrees back to its tip at y = 1.426 (read off the source from above every 2 cm): a thicker foot
# and a whip.
put('antenna', 'black', *rod(blender((0, 0.96, -0.6915))[0], blender((0, 1.05, -0.7205))[0], 0.009, 6))
put('antenna', 'black', *rod(blender((0, 1.05, -0.7205))[0], blender((0, 1.426, -0.842))[0], 0.004, 6))


def prism(name, colour, face, shift, quads=((0, 1, 2, 3),)):
    """A slab: the car points round one of its faces, the way to its other face, and the first face as quads."""
    face = np.asarray(face, float)
    n = len(face)
    points = blender(np.vstack([face, face + shift]))
    faces = list(quads) + [tuple(i + n for i in q) for q in quads] + [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)]
    put(name, colour, points, solid(points, faces, points.mean(axis=0)))


# The mud flaps, loose parts, black: plain slabs where the source's hang, read off the source with rays along the
# car at five heights and eight places across it. A front one hangs behind the wheel from 6 cm over the skirt's upper edge
# to 3.5 cm over the ground, leaning back, and stands 4 cm proud of the skirt. A rear one hangs under the bumper's
# corner behind the wheel, turned forwards at its outer end, in two straight pieces.
for side, tag in ((1, '_L'), (-1, '_R')):
    prism('flap_front' + tag, 'black', [(side * 0.64, y, z) for z, y in ((0.7565, -0.15), (0.7835, -0.15), (0.716, -0.425), (0.689, -0.425))],
          (side * 0.245, 0, 0))
    for (x0, z0), (x1, z1) in (((0.58, -1.905), (0.80, -1.815)), ((0.80, -1.815), (0.92, -1.786))):
        prism('flap_rear' + tag, 'black', [(side * x0, -0.345, z0), (side * x1, -0.345, z1), (side * x1, -0.345, z1 + 0.03),
                                           (side * x0, -0.345, z0 + 0.03)], (0, 0.155, 0))

# The wheel: the left front one, as the game takes it. AXLE and REAR_AXLE are the middles of the source's rims: a
# circle fitted to each rim's outer edge in a map of the source's colours seen from the side (120 places round it,
# within 1 mm), which has the rims 0.493 and 0.489 m across, an 18-inch rim's 0.492 over its flanges.
# (blender/cast_wheel.py's middles, of a circle through the tyre's lower edge, are 9 and 6 mm higher: the source's
# tyres are flattened on the ground.) The tyre is the 650 mm one the car this one is modelled on has in the user's
# photos (its size is on its sidewall), as a section (radius, x) turned round the axle from bead to bead; the
# source's own is 0.664 m across and 0.247 wide, and this one keeps its width. Its outer bead lies 4 mm behind the
# rim's lip and its sidewall starts at the flange's top, so that the lip shows. FRONT and BACK are where the
# wheels stand with that tyre on the ground the source stands on (y = -0.46).
AXLE, REAR_AXLE = (0.7925, -0.1306, 1.137), (0.7925, -0.1347, -1.3866)
BEAD, FLANGE, LIP, TREAD = 0.2286, 0.0175, 0.104, 0.325
FRONT, BACK = (AXLE[0], -0.46 + TREAD, AXLE[2]), (REAR_AXLE[0], -0.46 + TREAD, REAR_AXLE[2])
# The tyre's section from the sidewall's widest place to the tread's edge (radius, x from the wheel's middle): a
# shoulder rounded over 4 cm, as on the photographs (the first build's was three flat bands).
SHOULDER = [(0.288, 0.1205), (0.303, 0.118), (0.315, 0.110), (0.3225, 0.099), (TREAD, 0.088)]
HALF = [(BEAD + FLANGE, LIP), (0.262, 0.114), *SHOULDER]
# The tread is plain: two grooves cut round it (768 triangles) could not be seen in the game, black in a black arch.
TYRE = HALF + [(r, -x) for r, x in HALF[::-1]]  # from the outer bead to the inner
TYRE = [(BEAD, -LIP)] + TYRE[::-1] + [(BEAD, LIP), (BEAD - 0.004, LIP)]
TYRE = [(r, AXLE[0] + x, 'gold' if i == len(TYRE) - 2 else None if i == len(TYRE) - 1 else 'rubber') for i, (r, x) in enumerate(TYRE)]  # the last band only gives the wheel the rim's colour
_points, _faces = turned(TYRE, blender(AXLE)[0], 48)
put('wheel', None, _points, _faces)


def round_axle(r, turn, x):
    """A point of the left front wheel (car): `r` from the axle, `turn` round it from straight ahead upwards, `x`
    out from the wheel's middle."""
    return (AXLE[0] + x, AXLE[1] + r * np.sin(turn), AXLE[2] + r * np.cos(turn))


def swept(section, turns):
    """A section, (radius, x) points, swept round the axle through the angles `turns`: its points (Blender's) and
    its triangles. Point k of station i is i * len(section) + k."""
    n = len(section)
    faces = []
    for i in range(len(turns) - 1):
        for k in range(n - 1):
            a, b, c, d = i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k
            faces += [(a, b, c), (a, c, d)]
    return blender([round_axle(r, turn, x) for turn in turns for r, x in section]), faces


def out_from(points, faces, core):
    """The triangles turned so that each faces away from `core` (car)."""
    core = blender(core)[0]
    return [f if np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]]) @ (points[list(f)].mean(axis=0) - core) > 0 else f[::-1]
            for f in faces]


def put_round(name, colour, section, turns, core, ends=False, creases=()):
    """A swept section as a piece of the part `name`, facing away from `core`; with `ends` its two ends closed
    (the section's points as one face each). `creases` are the section's points along which the sweep has an edge."""
    points, faces = swept(section, turns)
    n = len(section)
    if ends:
        faces += [(i * n, i * n + k, i * n + k + 1) for i in (0, len(turns) - 1) for k in range(1, n - 1)]
    put(name, colour, points, out_from(points, faces, core),
        sharp=[(i * n + k, (i + 1) * n + k) for k in creases for i in range(len(turns) - 1)])


# The cuts across the outer shoulder, 48 round: each a black strip 5 mm wide lying half a millimetre out of the
# rubber, from the tread round the shoulder to the sidewall, leaning back as it goes. Strips and no cuts, after
# Strada's tyres (art/coachwork.py, MIT), whose 52 are made so: lugs 4 mm high with 4 cm between them, tried first,
# made it a tractor's tyre (the user, 2026-12-21).
# shortcut: the outer shoulder only, as the inner one is never seen; the tread is smooth.
SIPE = [(TREAD, 0.066), *SHOULDER[::-1][:-1]]
for cut in range(48):
    points = blender([round_axle(r + 0.0005, np.radians(7.5 * cut) + 0.016 * k + across / r, x + 0.0004 * k / 2)
                      for k, (r, x) in enumerate(SIPE) for across in (-0.0025, 0.0025)])
    faces = [f for k in range(len(SIPE) - 1) for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))]
    put('wheel', 'black', points, out_from(points, faces, round_axle(0.25, np.radians(7.5 * cut), 0.05)))

# The brake, behind the spokes. The disc's face is the rim tool's own (blender/rim.py: 0.1925 m from the axle, 40 mm
# out from the wheel's middle, as the source shows it through the windows); here it gets what the photographs show
# of a disc: its edge, 26 mm thick, the dark bell it is bolted to, and eight slots across the face, which show it
# turning, with holes between them: a rally car has the largest brakes there are from the start (the user,
# 2026-12-21), so its wheel has them as they are and no parts for career parts (src/render/variants.ts). The caliper is a part of its own, 'caliper', which the game stands still beside the wheel as it spins
# (the source has it as a lump in a window, and the rim tool's own would go round with the wheel): a block over
# the disc's edge, 60 degrees long, behind the axle and above it as on the photographs, with a dark slot for the
# pads across its middle. Grey, as on the photographs.
DISC, DEEP = 0.1925, 0.040
_axle = round_axle(0, 0, DEEP - 0.05)
_round = np.radians(np.arange(0, 361, 7.5))
put_round('wheel', 'chrome', [(DISC, DEEP), (DISC, DEEP - 0.026)], _round, _axle)
put_round('wheel', 'dark', [(0.122, DEEP + 0.001), (0.112, DEEP + 0.012), (0.03, DEEP + 0.014)], _round, _axle, creases=(1,))
for slot in range(8):
    turn = np.radians(45 * slot)
    points = blender([round_axle(r, turn + np.radians(lean) + across / r, DEEP + 0.001)
                      for r, lean in ((0.132, 0), (0.185, 16)) for across in (-0.003, 0.003)])
    put('wheel', 'dark', points, out_from(points, [(0, 1, 3), (0, 3, 2)], _axle))
    for k in range(3):  # drilled too: three holes 9 mm across between each two slots
        r, at = 0.132 + 0.053 * (0.2 + 0.3 * k), turn + np.radians(18 + 9 * k)
        points = blender([round_axle(r + dr, at + across / r, DEEP + 0.001) for dr in (-0.0045, 0.0045) for across in (-0.0045, 0.0045)])
        put('wheel', 'dark', points, out_from(points, [(0, 1, 3), (0, 3, 2)], _axle))
CALIPER_AT = np.radians(155)  # behind the axle, 25 degrees above it
_turns = CALIPER_AT + np.radians(np.linspace(-30, 30, 7))
_core = round_axle(0.165, CALIPER_AT, DEEP)
put_round('caliper', 'chrome', [(0.126, DEEP - 0.03), (0.126, DEEP + 0.021), (0.133, DEEP + 0.027), (0.197, DEEP + 0.027),
                                (0.204, DEEP + 0.021), (0.204, DEEP - 0.03)], _turns, _core, ends=True, creases=(1, 2, 3, 4))
points = blender([round_axle(r, CALIPER_AT + np.radians(turn), DEEP + 0.028) for r in (0.14, 0.19) for turn in (-5, 5)])
put('caliper', 'dark', points, out_from(points, [(0, 1, 3), (0, 3, 2)], _core))
# Five wheel nuts on the hub's floor, as in the user's photo of the wheel (the source has none): 50 mm from the
# axle, standing 2 cm out of the floor, which the source has 65 to 72 mm out from the wheel's middle there.
for turn in np.radians(90 + 72 * np.arange(5)):
    nut = [(AXLE[0] + x, AXLE[1] + 0.05 * np.sin(turn), AXLE[2] + 0.05 * np.cos(turn)) for x in (0.06, 0.088)]
    put('wheel', 'dark', *rod(blender(nut[0])[0], blender(nut[1])[0], 0.009, 6))

# The car's underside, laid out for four-wheel drive with a flat four ahead of the front axle: a flat black floor
# 6 cm above the skirts' lower edge; over each wheel half a barrel 7 cm clear of the tyre, from a wall at
# |x| = 0.45 out to 2 cm inside the arch's lip, which it follows round the wheel; under the floor the engine with
# the gearbox behind it, a cross member, a propeller shaft down the middle to the rear differential, drive shafts
# to all four hubs, lower arms, a fuel tank ahead of the rear axle and the exhaust down the right side to a
# silencer behind the right rear wheel. Nothing hangs lower than LOWEST, just above the skirts' lower edge, so
# none of it shows under the car from the side.
# It is closed all round, so that nobody sees in under the car or through it: the floor's sides reach down to the
# skirts' lower edges, the skirts' ends are walled off towards the wheels, a wall stands inside each skirt behind
# the gap under the doors, and the floor's ends reach out to the bumpers' lower edges (apron()).
# ARCH_FRONT and ARCH_REAR are how far out each arch's lip is, every 8 degrees round the wheel from 8 degrees under
# level ahead of it, over it, to 4 degrees under level behind it (blender/cast_wheel.py's arch openings).
FLOOR, LOWEST, HOUSE, WALL, EDGE = -0.240, -0.296, 0.395, 0.45, 0.74
ARCH_FRONT = [0.891, 0.896, 0.899, 0.902, 0.904, 0.907, 0.908, 0.909, 0.909, 0.909, 0.909, 0.908, 0.908, 0.908, 0.907,
              0.906, 0.904, 0.901, 0.897, 0.891, 0.884, 0.876, 0.869, 0.859, 0.847]
ARCH_REAR = [0.807, 0.839, 0.860, 0.874, 0.885, 0.893, 0.899, 0.903, 0.905, 0.905, 0.905, 0.903, 0.900, 0.898, 0.894,
             0.891, 0.884, 0.881, 0.893, 0.898, 0.902, 0.908, 0.912, 0.916, 0.919]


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


def apron(name, z, side):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out to the bumper's lower
    seam, 4 mm up it (where its rolled edge ends), and back along the end of the wheel house."""
    edge = seams[name][seams[name][:, 0] > 0]
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) * [side, 1, 1] + [0, 0, 0.004]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    put('body_floor', 'black', points, solid(points, fan, points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
SKIRT = (MEASURED['skirt_front'][1][-2][0] - 0.002, MEASURED['skirt_rear'][1][0][0] + 0.002)  # the skirt's ends at its lower edge
for side in (1, -1):
    for name, z in (('bumper_low', AHEAD), ('rear_bumper_low', BEHIND)):
        if name in seams:
            apron(name, z, side)
        else:
            print(f'body_floor: no seam {name!r}, so the floor is open under that bumper')
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * EDGE, FLOOR, BETWEEN[0]), (side * EDGE, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the skirt's lower edge, 4 mm up and in from its seam, with a wall across each of the skirt's ends,
    # facing the wheel, from the floor's edge up to the skirt's upper face.
    zs = np.linspace(*SKIRT, 7)
    xs = Even(source).mean_height('side', np.column_stack([zs, np.full(7, MEASURED['skirt_low'][1][0][1])])) - 0.004
    for k in range(6):
        plate([(side * EDGE, FLOOR, zs[k]), (side * xs[k], LOWEST, zs[k]), (side * xs[k + 1], LOWEST, zs[k + 1]),
               (side * EDGE, FLOOR, zs[k + 1])], (-side, 1, 0))
    for k, way in ((0, 1), (6, -1)):
        plate([(side * EDGE, FLOOR, zs[k]), (side * xs[k], LOWEST, zs[k]), (side * xs[k], -0.205, zs[k]),
               (side * EDGE, -0.205, zs[k])], (0, 0, -way))
    # Behind the front wheel the barrel ends 5 cm ahead of the skirt's end: the floor runs out under the wing there.
    plate([(side * EDGE, FLOOR, zs[0]), (side * 0.83, FLOOR, zs[0]), (side * 0.83, FLOOR, BETWEEN[0]), (side * EDGE, FLOOR, BETWEEN[0])])
    # The wall inside the skirt, from the floor's edge up behind the doors' lower edge: through the gap between a
    # door and the skirt's upper face one saw into the car.
    plate([(side * EDGE, FLOOR, BETWEEN[0]), (side * EDGE, -0.15, BETWEEN[0]), (side * EDGE, -0.15, BETWEEN[1]),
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
for colour, xs, ys, zs in (('dark', (-0.36, 0.36), (LOWEST, FLOOR), (1.17, AHEAD)),  # the flat four
                           ('chrome', (-0.14, 0.14), (-0.29, FLOOR), (0.60, 1.17)),  # gearbox and front differential
                           ('dark', (-0.50, 0.50), (-0.28, FLOOR), (0.90, 0.96)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.29, FLOOR), (-1.49, -1.29)),  # rear differential
                           ('dark', (-0.18, 0.40), (-0.28, FLOOR), (-1.15, -0.75)),  # fuel tank
                           ('dark', (-0.40, -0.22), (LOWEST, FLOOR), (-0.55, 0.05))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.266
RODS = [('dark', 0.03, 6, (0.0, -0.265, 0.60), (0.0, -0.265, -1.29)),  # propeller shaft
        ('chrome', 0.028, 6, (-0.31, PIPE, 1.17), (-0.31, PIPE, 0.05)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.028, 6, (-0.31, PIPE, -0.55), (-0.31, PIPE, -1.21)),  # past the tank
        ('chrome', 0.028, 6, (-0.31, PIPE, -1.21), (-0.40, PIPE, -1.87))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.14, -0.26, AXLE[2]), (side * 0.60, FRONT[1], AXLE[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.272, 0.94), (side * 0.62, -0.25, 1.11)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.26, REAR_AXLE[2]), (side * 0.60, BACK[1], REAR_AXLE[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.272, -1.15), (side * 0.62, -0.25, -1.37))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose rearmost point the game takes as the outlet: the rear silencer, across the car
# behind the right rear wheel, an elbow up from it and the tail pipe, which the source has 9 cm across with its end
# at (-0.56, -0.10, -2.392), on the car's right only, in a cut-out of the rear bumper's lower edge (read off the
# source with rays from behind every 2 cm), with a black bore.
EXHAUST = (-0.56, -0.10)
put('exhaust', 'dark', *box((-0.52, -0.28), (1.87, 2.19), (-0.27, -0.15), top=True))
# A black wall behind the arch in the bumper's lower edge, 7 cm in, so that nobody sees in over the pipe.
put('body_bumper_rear', 'black', *box((-0.655, -0.47), (2.27, 2.29), (-0.13, -0.02), top=True))
for colour, radius, sides, start, end in (('chrome', 0.04, 8, (-0.47, -0.19, -2.12), (*EXHAUST, -2.28)),
                                          ('chrome', 0.047, 16, (*EXHAUST, -2.26), (*EXHAUST, -2.392)),
                                          ('black', 0.038, 16, (*EXHAUST, -2.36), (*EXHAUST, -2.394))):
    put('exhaust', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))

# The front end: plain shapes laid on its panels or stood in their openings.
tree = rested(dict.fromkeys(o for o in made if o.name.startswith('body')))


def both(name, colour, points, faces, sharp=()):
    """Adds what was built on the car's left to the part `name`, and its mirror image."""
    put(name, colour, points, faces, sharp)
    put(name, colour, np.asarray(points) * [-1, 1, 1], [f[::-1] for f in faces], sharp)


EVEN = Even(source)
front_lift = frame(FRONT_VIEW, 1)[0]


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


# The openings in the front bumper. The air intake's and the grille's walls run from where the bumper's painted edge
# ends (the grille's from 1 cm in: its edge is 14 mm deep all round) to behind the floor each has; the slot beside the intake, the outlet in
# front of the wheel and the three slots beside the grille get a flat back.
well('body_bumper_front', typed('intake_edge'), 0.19, 0.045, back=False)
grille_top = [q for q in typed('bonnet_front') if q[0] <= 0.32]
well('body_bumper_front', grille_top + typed('grille_edge')[1:], 0.06, back=False)
well('body_bumper_front', MEASURED['side_slot'][1], 0.045)
well('body_bumper_front', MEASURED['outlet'][1], 0.05)
for name in ('nose_slot_1', 'nose_slot_2', 'nose_slot_3'):
    well('body_bumper_front', MEASURED[name][1], 0.025, 0.02)
# The painted bar across the outlet, where the source has it: from the middle of its upper edge down to its lower.
bar = np.array([(0.9985, -0.076), (0.949, -0.2225)])
both('body_bumper_front', 'paint', *rod(*front_lift(bar, EVEN.mean_height(FRONT_VIEW, bar) - 0.005), 0.005, 4))
# The fins of what stands in the grille (the car's intercooler: nine across it) and in the air intake (eight), laid
# on their floors: the source has a flat face with a picture of them. Each is laid from the car's middle outwards
# and mirrored, as all that is laid across the car here: one laid across is not the same on both sides.
# Each ends 4 mm short of its opening's wall: nearer, the rays that find the panel under it find the bumper's edge.
for name, edge, ys, half, proud in (('body_grille', 'grille_edge', np.linspace(0.045, 0.137, 9), 0.003, 0.008),
                                    ('body_intake', 'intake_edge', np.linspace(-0.197, -0.05, 8), 0.004, 0.01)):
    wall = np.array([q for q in typed(edge) if q[0] > 0.33 and ys[0] - 0.02 < q[1] < ys[-1] + 0.03])
    wall = wall[np.argsort(wall[:, 1])]
    for y in ys:
        end = np.interp([y - half, y, y + half], wall[:, 1], wall[:, 0]).min() - 0.004
        both(name, 'dark', *laid(tree, FRONT_VIEW, [(0.0, y), (end, y)], (-half, half), proud))

# A headlamp, the loose part. The car's source has only a smooth lens where the headlamp is; the lamp itself is a
# second source, a model of the unit alone (a black shell with two round lamps in it, each in its own tunnel,
# and a pocket over them; 3,000 triangles with a texture): <source>-headlamp.blend beside the source, as it came.
# It is used as it is, its own triangles, and not cast: it is light already and its tunnels are no surface a view
# sees. It is the car's left unit in the car's own frame, its lamps looking straight ahead, and is put in the
# opening the car has (the seam 'lamp_lens', which the wing, the bonnet and the bumper end on), in two steps seen
# from the front. First scaled, the same every way, and moved, so that its outline has the opening's area and
# middle. Then drawn out to the opening: the car's opening is narrower, taller and swept further back than the
# unit's outline (0.26 x 0.22 m and 0.21 m deep, against 0.29 x 0.20 and 0.13), so each point of the outline is
# moved to the opening's point in the same direction from the middle (2 mm inside it), and every other point by
# what the outline's points move, the nearer ones counting more (the even part of it, a plane, taken first). A
# point moves by where it lies seen from the front alone, so a tunnel's walls still run straight back; and each
# lamp moves as one piece, by what its middle moves, so it stays round and looks straight ahead.
# What the texture shows as the lamps (the bright triangles, two large groups) is left out and turned anew in the
# game's way (blender/cast_lamp.py), after the photographs: in the outer tunnel a lit bowl with a chrome ring round
# it and a chrome shield on its bulb, in the inner one a black sleeve with a lit lens on a chrome collar at its
# foot, and a glass over each ('lens', which the game draws as a clear cover; the user, 2026-12-20: only the
# lamps have glass, the rest is black). The shell's back and what lies behind the opening's edge are left out.
# The right lamp is the left's mirror image. 'lamp' is what is lit with the headlights.
def facing(points):
    """The way a flat ring or slab of 3-D points faces: the direction it is thinnest in, turned forwards."""
    normal = np.linalg.svd(points - points.mean(axis=0), full_matrices=False)[2][2]
    return -normal if normal[1] > 0 else normal  # Blender's -Y is forwards


def square_on(points, normal):
    """3-D points seen along `normal`: (to the right, up)."""
    up = np.array([0, 0, 1.0]) - normal[2] * normal
    up /= np.linalg.norm(up)
    return np.column_stack([points @ np.cross(up, normal), points @ up])


def middle_of(flat_loop):
    """The middle of a closed line's area, and the area."""
    x, y = flat_loop.T
    cross = x * np.roll(y, -1) - np.roll(x, -1) * y
    return np.array([((x + np.roll(x, -1)) * cross).sum(), ((y + np.roll(y, -1)) * cross).sum()]) / (3 * cross.sum()), abs(cross.sum()) / 2


def ring(loop, flat_loop, turns):
    """A closed line of 3-D points, which seen as `flat_loop` goes once round its middle, at each of the angles
    `turns` from that middle: the furthest point of it in that direction."""
    a = flat_loop - middle_of(flat_loop)[0]
    step, on = np.roll(a, -1, axis=0) - a, np.roll(loop, -1, axis=0) - loop
    found = []
    for turn in turns:
        d = np.array([np.cos(turn), np.sin(turn)])
        with np.errstate(divide='ignore', invalid='ignore'):
            reach = (a[:, 0] * step[:, 1] - a[:, 1] * step[:, 0]) / (d[0] * step[:, 1] - d[1] * step[:, 0])
            share = np.where(np.abs(step[:, 0]) > np.abs(step[:, 1]), (reach * d[0] - a[:, 0]) / step[:, 0],
                             (reach * d[1] - a[:, 1]) / step[:, 1])
        ok = (reach > 0) & (share >= 0) & (share <= 1)
        i = np.nonzero(ok)[0][np.argmax(reach[ok])]
        found.append(loop[i] + share[i] * on[i])
    return np.array(found)


def headlamp(path, opening):
    """The headlamp unit of the file `path` in the car's `opening` (a seam's points): its points and its triangles
    by colour, as put() takes them."""
    before = {kind: set(getattr(bpy.data, kind)) for kind in ('meshes', 'materials', 'images')}
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co = np.array([v.co for v in mesh.vertices])
    tris = np.array([q.vertices[:] for q in mesh.polygons])
    uv = np.array([d.uv[:] for d in mesh.uv_layers[0].data]).reshape(-1, 3, 2)
    image = next(n.image for n in mesh.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE'
                 and any(link.to_socket.name == 'Base Color' for link in n.outputs['Color'].links))
    side = 1024
    image.scale(side, side)
    pixels = np.empty(side * side * 4, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(side, side, 4)[..., :3] @ [0.2126, 0.7152, 0.0722]
    for kind, had in before.items():  # nothing of the file stays behind in the car's
        bpy.data.batch_remove([block for block in getattr(bpy.data, kind) if block not in had])
    bpy.data.orphans_purge(do_recursive=True)
    # How bright the texture is on each triangle (seven places on it), and the bright ones' groups: the two lamps.
    places = np.array([(1, 1, 1), (3, 1, 1), (1, 3, 1), (1, 1, 3), (4, 4, 1), (4, 1, 4), (1, 4, 4)], float)
    places /= places.sum(axis=1)[:, None]
    at = np.clip((np.einsum('pk,nkj->pnj', places, uv) * side).astype(int), 0, side - 1)
    bright = pixels[at[..., 1], at[..., 0]].mean(axis=0) > 0.2
    area = np.linalg.norm(np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]]), axis=1) / 2
    group = np.arange(len(co))

    def top(i):
        while group[i] != i:
            group[i] = group[group[i]]
            i = group[i]
        return i

    for tri in tris[bright]:
        for v in tri[1:]:
            group[top(v)] = top(tri[0])
    tops = np.array([top(tri[0]) for tri in tris])
    lamps = [tops == g for g in np.unique(tops[bright]) if area[bright & (tops == g)].sum() > 0.05 * area.sum()]
    assert len(lamps) == 2, f'the headlamp model shows {len(lamps)} lamps in its texture, not two'
    lamps = [is_lamp & bright for is_lamp in lamps]
    shell = ~(lamps[0] | lamps[1])
    # The unit's own edge: seen square on to its face, in each direction its outermost points (within 2 % of its
    # half width) and of those the one furthest forward, which is where its face turns into its side.
    opening = opening[:-1] if np.allclose(opening[0], opening[-1]) else opening
    turns = 2 * np.pi * np.arange(96) / 96
    face = facing(co)
    seen, forward = square_on(co, face), co @ face
    picked = []
    for turn in turns:
        reach = seen @ [np.cos(turn), np.sin(turn)]
        outer = np.nonzero(reach > reach.max() - 0.02 * np.ptp(seen[:, 0]) / 2)[0]
        picked.append(outer[np.argmax(forward[outer])])
    picked = np.array([i for i, j in zip(picked, np.roll(picked, 1)) if i != j])
    # Scaled, the same every way, so that the edge has the opening's area seen from the front, and moved so that
    # the two have the same middle.
    scale = np.sqrt(middle_of(opening[:, [0, 2]])[1] / middle_of(co[picked][:, [0, 2]])[1])
    lens = facing(opening)
    rim = ring(opening, square_on(opening, lens), turns)
    rim = rim.mean(axis=0) + (rim - rim.mean(axis=0)) * (1 - GAP / 2 / np.linalg.norm(rim - rim.mean(axis=0), axis=1))[:, None]
    edge = scale * ring(co[picked], square_on(co[picked], face), turns)
    co = scale * co + rim.mean(axis=0) - edge.mean(axis=0)
    edge += rim.mean(axis=0) - edge.mean(axis=0)
    # Drawn out to the opening.
    moved = rim - edge
    plane = np.column_stack([edge[:, [0, 2]], np.ones(len(edge))])
    even = np.linalg.lstsq(plane, moved, rcond=None)[0]
    rest = moved - plane @ even

    def drawn(points):
        flat_points = points[:, [0, 2]]
        weight = 1 / (np.linalg.norm(flat_points[:, None] - edge[None][..., [0, 2]], axis=2) ** 3 + 1e-9)
        return np.column_stack([flat_points, np.ones(len(points))]) @ even + weight @ rest / weight.sum(axis=1)[:, None]

    move = drawn(co)
    units = []
    for is_lamp, design in zip(sorted(lamps, key=lambda m: co[np.unique(tris[m])][:, 0].mean()), LAMPS):
        own = np.unique(tris[is_lamp])
        end = np.intersect1d(own, np.unique(tris[shell]))  # where the tunnel's wall ends on the lamp
        at = np.array([co[end][:, 0].mean(), np.median(co[end][:, 1]), co[end][:, 2].mean()])
        radius = np.linalg.norm((co[end] - at)[:, [0, 2]], axis=1).mean()
        move[own] = drawn(at[None])
        print(f'headlamp: a lamp of {radius * 2000:.0f} mm at {(at + move[own[0]]).round(3)} (Blender), moved {(move[own[0]] * 1000).round(0)} mm')
        units += [unit(at + move[own[0]], (0, -1, 0), (0, 0, 1), (k * radius, k * radius), sections, sides=sides)
                  for k, sections, sides in design]
    co = co + move
    # What is left out: the shell's back, and what lies outside the opening's edge or more than 2 cm behind it
    # beside it, seen from the front.
    normal = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]
    to = middle_of(rim[:, [0, 2]])[0]
    round_rim = np.arctan2(*(rim[:, [0, 2]] - to).T[::-1]) % (2 * np.pi)
    order = np.argsort(round_rim)
    off = co[:, [0, 2]] - to
    turn = np.arctan2(off[:, 1], off[:, 0]) % (2 * np.pi)
    out = np.linalg.norm(off, axis=1) / np.interp(turn, round_rim[order], np.linalg.norm(rim[:, [0, 2]] - to, axis=1)[order], period=2 * np.pi)
    behind = co[:, 1] - np.interp(turn, round_rim[order], rim[order, 1], period=2 * np.pi)  # Blender's Y is the car's -z
    hidden = ((out > 1.002) | ((out > 0.9) & (behind > 0.02)))[tris].all(axis=1)
    keep = shell & (normal[:, 1] < 0.25) & ~hidden
    used = np.unique(tris[keep])
    new = np.full(len(co), -1)
    new[used] = np.arange(len(used))
    yaw = lambda n: np.degrees(np.arctan2(n[0], -n[1]))  # noqa: E731
    print(f'headlamp: its face is turned {yaw(face):.0f} degrees out and the opening {yaw(lens):.0f}; scaled {scale:.4f}, its edge moved '
          f'{np.linalg.norm(moved, axis=1).mean() * 1000:.0f} mm on to the opening (at most {np.linalg.norm(moved, axis=1).max() * 1000:.0f}); '
          f'{keep.sum()} of its {len(tris)} triangles kept')
    # Two narrow facets under the outer bowl collapse at millimetre precision.
    # Shift their shared point inwards before reflecting the housing.
    lower = np.linalg.norm(co - [.6913, -1.7251, .0842], axis=1) < .0005
    co[lower, 0] -= .0008
    return together((co[used], {'black': [tuple(new[tri]) for tri in tris[keep]]}), *units)


# What stands in each tunnel, the inner lamp's first: (its size against the tunnel's end, its sections, its sides).
# A section is (its radius as a share, how far in front of the tunnel's end, the colour on to the next).
# The carbon shell has no common clear cover. Each projector has its own
# convex glass, rolled rim and a short sleeve overlapping the old tunnel.
LAMP_GLASS = (1.0, [(0.92, .020, 'lens'), (.66, .024, 'lens'), (0., .027, 'lens')], 32)
LAMP_RIM = [(1.08, -.008, 'black'), (1.04, .016, 'dark'), (.98, .020, 'chrome'),
            (.91, .020, 'chrome'), (.86, .016, 'dark'), (.84, .012, 'chrome')]
LAMPS = (
    ((1., LAMP_RIM + [(.72, .005, 'black'), (.66, .005, 'chrome'), (.61, .009, 'lamp'),
                      (.42, .015, 'lamp'), (0., .019, 'lamp')], 32), LAMP_GLASS),
    ((1., LAMP_RIM + [(.79, .010, 'lamp'), (.63, .000, 'lamp'), (.38, -.008, 'lamp'),
                      (0., -.012, 'lamp')], 32),
     (.18, [(1., -.009, 'dark'), (1., .004, 'chrome'), (.76, .007, 'chrome'), (0., .009, 'chrome')], 16),
     LAMP_GLASS),
)
lamp = headlamp(os.path.splitext(args[0])[0] + '-headlamp.blend', seams['lamp_lens'])
put('headlight_L', None, *lamp)
put('headlight_R', None, lamp[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in lamp[1].items()})

# On the bonnet, after the photographs. Five upright slats in the scoop's mouth, where the source has them: each
# from the bonnet under the lip up to the lip. (Nothing in front of the scoop's mouth, and no bonnet pins: a grating
# laid on the tray there and a pin on either side behind the grille's corner were taken away again, the user,
# 2026-12-20.)
mouth = np.array(typed('scoop_mouth')[:7])
for x in (0.0, 0.1, 0.2):
    z = np.interp(x, mouth[:, 0], mouth[:, 1])
    low, high = EVEN.mean_height('top', np.array([(x, z + 0.012), (x, z - 0.008)]))
    points, faces, edges = box((x - 0.003, x + 0.003), (-z - 0.008, -z + 0.001), (low - 0.002, high - 0.004), top=True)
    (both if x else put)('body_bonnet', 'paint', points, faces, edges)

# The side windows' seal, seen from the side: along the paint's edge from the A-pillar's foot to the post between the
# doors (z = -0.475 there), on to where that edge meets the glass's rear edge on the C-pillar, and down that edge
# to the belt.
side_view = frame('side', 1)[1]
rail, post, belt = np.array(MEASURED['cant_rail'][1]), side_view(seams['cwindow'])[0], side_view(seams['belt_rear'])[0]
post = post[np.argsort(-post[:, 1])]  # downwards
i, share, j, _ = crossing(rail, post)
corner = rail[i] + share * (rail[i + 1] - rail[i])
rail, post = np.vstack([rail[:i + 1], corner]), np.vstack([corner, post[j + 1:]])
post = post[post[:, 1] > belt[:, 1].max() - 0.002]  # the two meet in a corner and do not cross: down to the belt's height
split = (-0.475, np.interp(-0.475, rail[::-1, 0], rail[::-1, 1]))
SEAL = (np.vstack([rail[rail[:, 0] > -0.475], split]), np.vstack([split, rail[rail[:, 0] < -0.475]]), post)
# Small things laid on the panels as plain bars, where the source has them (each panel is carried on under its own).
for side, tag in ((1, '_L'), (-1, '_R')):
    # The door handles, black bars in the pockets the source's lie in.
    put('body_door_front' + tag, 'black', *laid(tree, 'side', [(-0.27, 0.372), (-0.10, 0.372)], (-0.015, 0.015), 0.01, side))
    put('body_door_rear' + tag, 'black', *laid(tree, 'side', [(-1.225, 0.412), (-1.045, 0.412)], (-0.015, 0.015), 0.01, side))
    # The indicator on the wing.
    put('body_wing' + tag, 'amber', *laid(tree, 'side', [(0.74, 0.21), (0.765, 0.21)], (-0.012, 0.012), 0.005, side))
    # The black post between the side windows, 7 cm wide on the photographs, on the front door, about the line
    # both doors' glass ends on.
    put('body_door_front' + tag, 'black', *laid(tree, 'side', [(-0.476, 0.885), (-0.407, 0.47)], (-0.035, 0.035), 0.006, side))
    # The doors have no frames: their glass ends on the paint's edge up the A-pillar and under the roof, with a
    # black seal on it there, 16 mm wide on the photographs, against the pillar and the roof and level with them
    # (laid()'s `level`). It goes on down the glass's rear edge on the C-pillar to the belt, 3 cm wide there.
    put('body_door_front' + tag, 'black', *laid(tree, 'side', SEAL[0], (-0.003, 0.016), 0.0, side, follow=0.002, level=-0.008))
    put('body_door_rear' + tag, 'black', *laid(tree, 'side', SEAL[1], (-0.003, 0.016), 0.0, side, follow=0.002, level=-0.008))
    put('body_door_rear' + tag, 'black', *laid(tree, 'side', SEAL[2], (-0.003, 0.030), 0.0, side, follow=0.002, level=-0.008))
    # The black strip in the roof's ditch, from the windscreen's corner back to the rear screen's: its middle where
    # the source's colours have it, seen from above (read every 10 cm to z = -0.6, and on at the same place).
    put('body_roof', 'black', *laid(tree, 'top', [(side * x, z) for x, z in ((0.558, 0.05), (0.545, 0.0), (0.532, -0.1),
                                                                           (0.5235, -0.2), (0.517, -0.3), (0.5125, -0.4),
                                                                           (0.5085, -0.5), (0.505, -0.6), (0.505, -1.1))],
                                    (-0.013, 0.013), 0.001))
# The black mouldings round the windscreen and the rear screen: a band on the glass along its edge, 18 mm wide,
# against the roof and the pillars and level with them, with its foot 7 mm on under the panel. Laid along the left
# half of the edge, from the car's middle, and mirrored. None along the windscreen's foot, where the glass goes down
# behind the cowl: its moulding runs 4 cm on past the lower corner and ends there.
MOULDING = ((-0.018, 0.007), 0.0)
top = frame('top', 1)[1]
for name, edge in (('body_screen', ('screen_edge', 'screen_lower')),
                   ('body_backlight', ('roof_rear', 'rscreen_side', 'rscreen_low'))):
    lines = [top(seams[n])[0] for n in edge]
    lines[-1] = lines[-1][np.argsort(-lines[-1][:, 0])]  # the lower edge back towards the middle
    lines[0] = lines[0][np.argsort(lines[0][:, 0])] if name == 'body_backlight' else lines[0]
    on = lines[0]
    for k in range(len(lines) - 1):  # each edge ends where it crosses the next: run on past it, the band made a knot
        i, share, j, _ = crossing(lines[k], lines[k + 1])
        corner = lines[k][i] + share * (lines[k][i + 1] - lines[k][i])
        on = lines[k][i + 1:]
        lines[k], lines[k + 1] = np.vstack([lines[k][:i + 1], corner]), np.vstack([corner, lines[k + 1][j + 1:]])
    if name == 'body_screen':
        line = np.vstack([lines[0], on[np.linalg.norm(on - lines[0][-1], axis=1) < 0.04]])
        line = line[line[:, 0] > 1e-6]
        points, faces, ends = laid(tree, 'top', np.vstack([(0.0, line[0][1]), line]), (-MOULDING[0][1], -MOULDING[0][0]),
                                   0.0, sink=0.003, follow=0.002, level=-0.006)
    else:
        line = np.vstack(lines)
        line = line[line[:, 0] > 1e-6]
        points, faces, ends = laid(tree, 'top', np.vstack([(0.0, line[0][1]), line, (0.0, line[-1][1])]), *MOULDING,
                                   half=True, sink=0.003, follow=0.002, level=0.006)
    put(name, 'black', points, faces, ends)
    put(name, 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
# The wipers, a loose part, seen from above, where the source has them (read off a map of its heights): both point
# to the car's right, the left one from a pivot under the left half of the screen, the right one from one near the
# middle out to the pillar's foot. Each an arm and, over its outer three fifths, a wider blade.
for pivot, tip in (((0.45, 0.825), (-0.245, 0.743)), ((-0.28, 0.87), (-0.70, 0.715))):
    pivot, tip = np.array(pivot), np.array(tip)
    put('wipers', 'black', *laid(tree, 'top', [pivot, tip], (-0.007, 0.007), 0.03))
    put('wipers', 'black', *laid(tree, 'top', [pivot + 0.4 * (tip - pivot), tip], (-0.014, 0.014), 0.022))
for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'wipers', 'exhaust', 'wheel', 'caliper'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them; the wheel's is on its axle.
wheel, caliper = bpy.data.objects['wheel'], bpy.data.objects['caliper']
for part in (wheel, caliper):
    part.data.transform(Matrix.Translation(-Vector(blender(AXLE)[0])))
    part.location = Vector(blender(AXLE)[0])
for name in ('headlight_L', 'headlight_R', 'blinker_L', 'blinker_R', 'taillight_L', 'taillight_R', 'wing', 'wipers', 'mirror_L', 'mirror_R', 'flap_front_L', 'flap_front_R', 'flap_rear_L', 'flap_rear_R', 'antenna', 'exhaust'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's from outside along the axle, about the rim's own middle: its
# face built whole with the source's ten windows cut in it (as one straight spoke repeated the spokes came out twice
# as wide as the source's), the hub sunk as a dish with the nuts on its floor, the brake disc and the caliper where the
# source shows them. Gold, as the source has it. It is turned in 48 steps, as the tyre is. The lip reaches a real
# rim's flange out over the bead, 17.5 mm, so that 492 mm of the wheel is rim, as the source has it.
# The source's hub has holes in the dish's floor, which rim.py reads as windows, and takes the hub to end at 10 mm:
# it measures a copy of the source with a disc laid in the dish, at the floor's own depth, 62 mm out, and finds the
# hub's edge where the spokes part.
co, tris = load(args[0])
# The source's windows end 195 mm from the axle, which leaves a lip 5 cm wide against the tyre; on the photographs
# the spokes run out to 2 cm from the rim's edge (the user, 2026-12-20: far too much rim against the tyre). The
# copy that is measured has its wheel stretched outwards between the hub (90 mm) and the bead, so that the windows
# end at 215 mm.
axle = np.array(blender(AXLE)[0])
out = np.hypot(*(co[:, 1:] - axle[1:]).T)
near = (co[:, 0] > 0.5) & (out > 1e-6) & (out < BEAD)
co[near, 1:] = axle[1:] + (co[near, 1:] - axle[1:]) * (np.interp(out[near], [0.0, 0.09, 0.195, BEAD], [0.0, 0.09, 0.215, BEAD]) / out[near])[:, None]
turn = 2 * np.pi * np.arange(12) / 12
disc = blender([(AXLE[0] + 0.062, *AXLE[1:])] + [(AXLE[0] + 0.062, AXLE[1] + 0.06 * np.sin(a), AXLE[2] + 0.06 * np.cos(a)) for a in turn])
tris = np.vstack([tris, [(len(co), len(co) + 1 + k, len(co) + 1 + (k + 1) % 12) for k in range(12)]])
wheel_rim.SEGS = 48
# With the disc's depth given, the rim tool builds its disc there and no caliper on it: the car's own stands still.
wheel_rim.replace((np.vstack([co, disc]), tris), 10, 'gold', BEAD, -LIP, deep=DEEP, dish=(0.068, 0.058), windows=True, flange=FLANGE)
for part in (wheel, caliper):
    part.location = Vector(blender(FRONT)[0])
    part.data.attributes['lip'].data.foreach_set('value', [True] * len(part.data.polygons))  # none of it is a cast surface
    part.data.attributes['bridged'].data.foreach_set('value', [True] * len(part.data.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    for part in (wheel, caliper):  # a rear caliper is ahead of its axle
        copy = bpy.data.objects.new(part.name + '_ref', part.data)
        copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, -1 if part is caliper and z < 0 else 1, 1)
        collection('Show').objects.link(copy)
shown = reference(source)
bpy.ops.wm.save_as_mainfile(filepath=args[1])
if GAME:  # the car's own file: without the source, which stays out of the repository
    rebuild_bonnet()
    rebuild_bootlid()
    rebuild_quarters()
    rebuild_rear_flares()
    rebuild_taillights()
    rebuild_bumper()
    rebuild_grille()
    rebuild_front_bumper()
    rebuild_front_ducts()
    join_front_lip()
    join_intake_walls()
    rebuild_indicators()
    rebuild_wings()
    rebuild_outlet()
    rebuild_bumper_sides()
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
