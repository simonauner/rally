"""
Builds the Volpe 2.0 Turbo 16V as cast panels from its high-resolution source, into a new file: the whole car. Every
panel of the body, the glass, the bumpers, the grille and the lamps are cast from the source along seams (see
blender/cast.py for the method, and blender/ljung1600/cast_body.py, the recipe this one is written after); the small
details, the roof spoiler's blade, the mirrors, the wheel and the underside are plain or sectioned shapes laid on or
hung under them, at the end of this file.

    blender -b --factory-startup -P blender/volpeTurbo/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- <the model this one replaced> source.blend 2.0574 0.001 0.1363 0.1662 set

The last line's numbers set the source's frame by hand from its wheels (the fit to the model this one replaced, the
cast of an earlier source, did not settle): scaled so that the wheels' middles, read off the source's colour maps,
lie at z = 1.066 and -1.414, 2.48 m apart as the game's wheelbase, at y = -0.219, and shifted across the car so
that its middle lies on x = 0: the panels are the mean of the car's two sides. The model it replaced is then 7.9
mm from it, median, and the game's numbers for the car still fit it.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. With a sheets folder, a map of what each of the larger panels' surfaces
leaves of the source is drawn there (blender/cast.py's fitted()). Check the result with blender/cast_check.py and
render it with blender/cast_review.py. To move a seam, change its points here and build again: both panels along
it follow.

With --game the car is also saved as volpeTurbo.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The model it replaced was an earlier source's own mesh, converted and
patched by scripts that are gone with it; it is in the repository's history, as they are.

How the seams were found is said at each. This source has most of its seams in its colours (the shut lines, the
lamps, the grille, the windows' seals) and as grooves or brinks in its surface (blender/cast_follow.py); where it has
neither, a seam is PLACED and says so.
Where rays pass through the source (the gap between a wing and a bumper, a mesh, the torn rear screen) a seam is
put beside the gap, or on a copy of the source with the holes closed: a seam's points lie on the source, and a
point in a hole lies somewhere inside the car.

The source's check (blender/cast_check.py) fails `back` for nearly every panel: this source has an interior and an
engine bay under its skin, which lie a few millimetres to centimetres under the panels and are taken for what the
panels lack.

In parts/, next to this script, lie the front wings, the doors, the rear wings and the sills (the left side's; the right
side's are their mirror images), the tailgate, the tail lamps, the reversing lamps, both bumpers, the grille, the fog
lamps and the front indicators as they were worked over from this recipe's own. They take the places of the recipe's own
at the end (delivered() in blender/cast_part.py). To change one, work on that file; what is changed here in those parts
does not show. The front wing's paint carries the
normals ('shade') of the recipe's own wing, evened out over the panel: with those it was delivered with, the sky's
reflection in it was ragged. The points along its shelf's crease are double, one with each side's normal. The rear wing's
and the tailgate's paint were given the normals of the part before them the same way, where the surface is the same.
"""

import os
import sys
import warnings

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cast import (DEPTH, GAP, OVER, Source, box, built, collection, joined, knit, laid, met, panel, reference, rested, rod,  # noqa: E402
                  seam, skinned, solid, sunk, thinned, turned)
from volpeTurbo.headlights import fit_headlights  # noqa: E402
from volpeTurbo.rear import rebuild_rear  # noqa: E402
from volpeTurbo.refine import refine  # noqa: E402
from volpeTurbo.wings import rebuild_wings  # noqa: E402
from volpeTurbo.handles import door_handles  # noqa: E402
from volpeTurbo.mirrors import door_mirrors  # noqa: E402
from volpeTurbo.bonnet import rebuild_bonnet  # noqa: E402
import cast_lamp  # noqa: E402
from cast_part import delivered  # noqa: E402
from patch import frame  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from volpeTurbo.lattice import build_rim  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing and low, from which
# the flank, the widened arch's upper face, the shoulder and the strip of the top beside the bonnet are all seen
# (from an axis level with the arch its upper face lay edge on, and the wing came out torn along it).
WING_VIEW = ('wrap', 0.40, -0.20, 0.3)
# The views the two ends are seen in: unrolled round the car's corner, car (the way round a guide line seen from
# above, from the car's middle out along the end's face, round the corner and along the flank; y). The front one's
# guide lies 8-10 cm inside the grille's and the headlamps' faces and 16 cm inside the bumper's; the rear one's
# 9 cm inside the tailgate and 13 cm inside the bumper.
FRONT_VIEW = ('round', 0.45, 1.66, 0.30, 1)
REAR_VIEW = ('round', 0.46, 1.96, 0.24, -1)
# The view the rear wings are seen in: from the side, tipped 30 degrees up and turned 40 degrees towards the rear,
# the one direction a rear wing's flank, its C-pillar and its end round the corner are all seen from.
QUARTER_VIEW = ('tilt', 30, 40)
# The view the rear screen is seen in: from behind, tipped 45 degrees up (it leans 30 degrees).
GATE_VIEW = ('tilt', 45, 90)
def circle(x, y, radius, count=18):
    """A closed circle of points round (x, y), from its right-hand end."""
    turn = np.linspace(0, 2 * np.pi, count + 1)
    return [(round(x + radius * np.cos(t), 4), round(y + radius * np.sin(t), 4)) for t in turn]


# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). Every seam is the mean of the source's two sides. "Followed"
# means with blender/cast_follow.py (the lowest point of the height's short waves on lines across the seam, or for
# a brink the place the height steps most); "the colours" means the change between two colours in the source's
# texture (blender/cast_colours.py), where its geometry has no groove: this source's shut lines are faint in its
# shape on one side of the car and clear in its colours on both.
MEASURED = {
    # The front door's front shut line, followed on the car's right side and in the colours: from under the sill up
    # to the body's crease at y = 0.035, where it steps 2 cm forwards along the crease, and on up the wing's rear
    # edge to the black triangle at the mirror's foot.
    'door_front': ('side', [(0.6125, -0.27), (0.6185, -0.24), (0.6245, -0.209), (0.631, -0.179), (0.6385, -0.148),
                            (0.6465, -0.118), (0.6525, -0.087), (0.659, -0.057), (0.6665, -0.026), (0.6705, 0.004),
                            (0.672, 0.025), (0.662, 0.036), (0.650, 0.042), (0.648, 0.06), (0.6465, 0.08),
                            (0.6445, 0.10), (0.642, 0.12), (0.6385, 0.14), (0.637, 0.16), (0.6355, 0.18),
                            (0.632, 0.20), (0.629, 0.22), (0.6275, 0.24), (0.625, 0.26), (0.617, 0.28),
                            (0.611, 0.30), (0.600, 0.325)]),
    # The front wing's rear end, where its flank stops sharp 1.5-2 cm proud of the door, read off sections: just
    # ahead of the shut line below the crease, and 3 cm ahead of it over the crease, where the brake vent opens
    # behind it; at the top it bends back into the flare's crest.
    'flare_end': ('side', [(0.618, -0.27), (0.624, -0.25), (0.634, -0.20), (0.645, -0.15), (0.656, -0.10),
                           (0.667, -0.05), (0.677, 0.0), (0.681, 0.02), (0.682, 0.04), (0.680, 0.07), (0.678, 0.10),
                           (0.674, 0.115), (0.668, 0.13), (0.660, 0.15), (0.652, 0.17)]),
    # The shut line between the front door and the rear one, followed on the car's right side (1-2 mm deep, and in
    # the colours on both) up to the belt, and up the black post between the windows to the roof's edge in the
    # colours.
    'door_mid': ('side', [(-0.423, -0.27), (-0.421, -0.21), (-0.4185, -0.172), (-0.4155, -0.134), (-0.4125, -0.095),
                          (-0.408, -0.056), (-0.4045, -0.018), (-0.4015, 0.021), (-0.4035, 0.06), (-0.406, 0.099),
                          (-0.4105, 0.138), (-0.4115, 0.176), (-0.417, 0.215), (-0.4205, 0.254), (-0.4235, 0.292),
                          (-0.4255, 0.331), (-0.4275, 0.35), (-0.4375, 0.45), (-0.4475, 0.55), (-0.4575, 0.65),
                          (-0.4675, 0.75), (-0.469, 0.79)]),
    # The gap between the doors' lower edge and the side skirt, 2-5 mm deep, read off sections across it: from the
    # rear arch to the front one, under the doors and the wing. It starts and ends on the arches' lips.
    'sill': ('side', [(-1.075, -0.224), (-0.90, -0.225), (-0.70, -0.227), (-0.50, -0.230), (-0.30, -0.232),
                      (-0.10, -0.235), (0.0, -0.236), (0.20, -0.239), (0.40, -0.243), (0.60, -0.241), (0.73, -0.240)]),
    # The upper outer edge of the doors' window frames: from the front door's shut line up the edge of the black
    # triangle at the mirror's foot (in the colours), up the A-pillar and back along the roof 3 mm over the brink
    # the pillar and the roof end on over the gutter (sections along the car: the roof, seen from above, reaches
    # out to it; in the gutter's floor, where the colours have the line, it left a slit 3 cm high), and down the
    # rear door's sloping rear edge to the belt and along the belt to the top of the rear door's shut line (in the
    # colours). Within half a centimetre.
    'cant_rail': ('side', [(0.625, 0.305), (0.5755, 0.332), (0.553, 0.35), (0.524, 0.38), (0.486, 0.42),
                           (0.4365, 0.46), (0.392, 0.50), (0.3335, 0.556), (0.30, 0.585), (0.271, 0.610),
                           (0.2105, 0.659), (0.146, 0.707), (0.10, 0.740), (0.05, 0.749), (0.0, 0.754),
                           (-0.20, 0.763), (-0.43, 0.771), (-0.60, 0.773), (-0.90, 0.771), (-1.06, 0.767),
                           (-1.09, 0.760), (-1.1095, 0.745), (-1.1275, 0.72), (-1.1435, 0.70), (-1.185, 0.65),
                           (-1.2225, 0.60), (-1.2605, 0.55), (-1.2985, 0.50), (-1.3355, 0.45), (-1.356, 0.42),
                           (-1.369, 0.40), (-1.384, 0.38), (-1.41, 0.377), (-1.44, 0.377)]),
    # The front door's glass, all round, in the colours: along the belt where the glass starts over the black strip
    # under it, up a line behind the mirror (PLACED: the mirror hides the corner), up the A-pillar's frame, along
    # the upper frame and down the post's frame.
    'front_glass': ('side', [(-0.347, 0.369), (-0.20, 0.364), (0.0, 0.359), (0.20, 0.351), (0.30, 0.348),
                             (0.40, 0.345), (0.46, 0.343), (0.46, 0.40), (0.3925, 0.46), (0.3475, 0.50),
                             (0.2875, 0.55), (0.2255, 0.60), (0.1585, 0.65), (0.115, 0.683), (0.086, 0.698),
                             (0.059, 0.704), (-0.068, 0.706), (-0.19, 0.72), (-0.36, 0.724), (-0.405, 0.727),
                             (-0.408, 0.711), (-0.399, 0.676), (-0.391, 0.631), (-0.38, 0.572), (-0.369, 0.508),
                             (-0.359, 0.432), (-0.352, 0.40), (-0.347, 0.369)], True),
    # The rear door's rear shut line, in the colours (the geometry has it under 0.3 mm deep): from the arch's lip up
    # to the belt, where the door's frame turns up along the C-pillar.
    'door_rear': ('side', [(-1.390, 0.095), (-1.395, 0.13), (-1.402, 0.18), (-1.412, 0.24), (-1.420, 0.29),
                           (-1.428, 0.33), (-1.433, 0.36), (-1.435, 0.385)]),
    # The rear arch's opening, the edge of the paint along rays from the wheel's middle, in the colours. In two at
    # the rear door's shut line: the door's part, forwards and down to the skirt, and the rear wing's, back and
    # down to the bumper's seam.
    'arch_rear_door': ('side', [(-1.44, 0.122), (-1.414, 0.1235), (-1.3544, 0.1188), (-1.2951, 0.1075),
                                (-1.2362, 0.0889), (-1.1832, 0.056), (-1.139, 0.0118), (-1.1048, -0.0405),
                                (-1.0842, -0.099), (-1.0733, -0.1589), (-1.066, -0.219), (-1.0634, -0.2808)]),
    # The rear door's glass and the fixed quarter light behind the bar in its frame, in the colours: along the belt
    # as the front door's, up the post's frame, along the upper frame and down the bar; the quarter light from the
    # bar back along the belt and up the frame's sloping edge.
    'rear_glass': ('side', [(-1.058, 0.384), (-0.90, 0.382), (-0.75, 0.378), (-0.60, 0.374), (-0.473, 0.371),
                            (-0.4725, 0.40), (-0.48, 0.48), (-0.49, 0.56), (-0.50, 0.64), (-0.509, 0.70),
                            (-0.513, 0.727), (-0.60, 0.727), (-0.80, 0.727), (-1.00, 0.727), (-1.058, 0.727),
                            (-1.058, 0.60), (-1.058, 0.50), (-1.058, 0.384)], True),
    'quarter_glass': ('side', [(-1.329, 0.390), (-1.24, 0.388), (-1.16, 0.387), (-1.081, 0.386), (-1.081, 0.45),
                               (-1.082, 0.50), (-1.083, 0.55), (-1.084, 0.60), (-1.087, 0.65), (-1.089, 0.70),
                               (-1.093, 0.716), (-1.110, 0.70), (-1.1515, 0.65), (-1.189, 0.60), (-1.225, 0.55),
                               (-1.263, 0.50), (-1.299, 0.45), (-1.317, 0.42), (-1.3305, 0.40), (-1.329, 0.390)],
                      True),
    # The windscreen, all round its left half, the outer edge of the black seal round the glass in the colours seen
    # from above: from the middle of its upper edge out, round its upper corner, down its side, round its lower
    # corner and back along its lower edge to the middle. The glass is cast out to it; the black is laid on it. The
    # recipe cuts the line in two at the foot of the A-pillar, 'screen_upper' and 'screen_lower'.
    'screen': ('top', [(-0.02, 0.1785), (0.0, 0.1785), (0.10, 0.176), (0.20, 0.1715), (0.30, 0.1625),
                       (0.40, 0.151), (0.45, 0.1435), (0.50, 0.1335), (0.525, 0.138), (0.545, 0.150),
                       (0.554, 0.16), (0.563, 0.18), (0.572, 0.20), (0.590, 0.24), (0.605, 0.28), (0.623, 0.32),
                       (0.6295, 0.34), (0.6485, 0.38), (0.657, 0.42), (0.6685, 0.46), (0.684, 0.50), (0.692, 0.52),
                       (0.698, 0.54), (0.705, 0.56), (0.708, 0.58), (0.710, 0.60), (0.705, 0.62), (0.690, 0.64),
                       (0.665, 0.665), (0.640, 0.690), (0.620, 0.710), (0.600, 0.7335), (0.58, 0.7365),
                       (0.56, 0.7415), (0.50, 0.759), (0.45, 0.7705), (0.40, 0.7795), (0.30, 0.7945),
                       (0.20, 0.794), (0.10, 0.797), (0.0, 0.799), (-0.02, 0.799)]),
    # Where the roof ends over the C-pillar, from the top of the doors' frames back along the roof's edge (a brink
    # 1-7 cm high, read off sections across the car) beside the spoiler's end to the tailgate's edge. PLACED behind
    # z = -1.35, where the roof rounds off into the C-pillar with no edge. The recipe starts it on the point the
    # doors' frames' edge turns down on.
    'cpillar_top': ('top', [(0.574, -1.06), (0.570, -1.15), (0.566, -1.25), (0.562, -1.32), (0.556, -1.40),
                            (0.548, -1.47), (0.540, -1.52), (0.530, -1.56), (0.520, -1.60)]),
    # The roof's rear edge: the front of the groove the roof spoiler's foot lies in (5 mm deep), read off sections
    # along the car. The spoiler stands on what lies behind this line, back to its lip over the rear screen.
    'roof_rear': ('top', [(-0.02, -1.352), (0.0, -1.352), (0.20, -1.345), (0.40, -1.334), (0.48, -1.325),
                          (0.55, -1.318), (0.60, -1.315)]),
    # The rear screen's glass, seen from behind, the outer edge of the black seal round it in the colours: its lower
    # edge from the car's middle out (run on past the glass's corner to the tailgate's edge), its side up to the
    # spoiler's lip, and its upper edge, under the lip, which hides it.
    'gate_glass_low': ('rear', [(-0.02, 0.456), (0.0, 0.456), (0.20, 0.456), (0.40, 0.456), (0.58, 0.456),
                                (0.62, 0.456), (0.66, 0.456)]),
    'gate_glass_side': ('rear', [(0.588, 0.440), (0.585, 0.456), (0.5835, 0.48), (0.5835, 0.50), (0.5765, 0.52),
                                 (0.563, 0.56), (0.5465, 0.60), (0.5295, 0.64), (0.516, 0.68), (0.505, 0.71),
                                 (0.498, 0.73), (0.495, 0.745)]),
    'gate_glass_top': ('rear', [(0.51, 0.736), (0.498, 0.736), (0.45, 0.737), (0.30, 0.739), (0.0, 0.742),
                                (-0.02, 0.742)]),
    # The tailgate's lower edge over the rear bumper, 4 mm above the gap between the two (followed, 10-15 mm deep):
    # from the car's middle out past the tail lamp's inner end.
    'gate_low': (REAR_VIEW, [(-0.02, 0.071), (0.0, 0.071), (0.30, 0.071), (0.50, 0.071), (0.60, 0.071)]),
    # The sharp fold across the tailgate, where its upright rear face turns to slope up to the rear screen,
    # 5 mm over the place the face turns 45 degrees (followed), on its brink. The tailgate is two panels, one either
    # side of it.
    'gate_crease': (REAR_VIEW, [(-0.02, 0.390), (0.0, 0.390), (0.24, 0.388), (0.42, 0.384), (0.54, 0.380),
                                (0.62, 0.379), (0.70, 0.378)]),
    # The tailgate's side edge, seen from behind, in the colours (a faint line; the geometry has it under 0.3 mm
    # deep): up the tail lamp's inner end, from its upper corner out and up to the C-pillar, and up the C-pillar
    # beside the rear screen, 3-4 cm outside the glass's seal, to the spoiler's end.
    'gate_side': ('rear', [(0.553, 0.060), (0.553, 0.08), (0.553, 0.10), (0.555, 0.14), (0.568, 0.20),
                           (0.583, 0.26), (0.593, 0.30), (0.598, 0.32), (0.600, 0.335), (0.62, 0.36), (0.64, 0.38),
                           (0.655, 0.40), (0.651, 0.42), (0.644, 0.44), (0.638, 0.46), (0.629, 0.48), (0.615, 0.50),
                           (0.605, 0.53), (0.596, 0.56), (0.585, 0.60), (0.575, 0.62), (0.564, 0.64), (0.554, 0.66),
                           (0.545, 0.68), (0.537, 0.70), (0.529, 0.72), (0.522, 0.735)]),
    # The tail lamp, a block round the rear corner with level edges and a leaning inner end, in the colours: from
    # the bumper's gap up to y = 0.335, and from the tailgate's edge round the corner to 7.5 cm along the flank.
    'lamp_top': (REAR_VIEW, [(0.52, 0.336), (0.60, 0.336), (0.66, 0.336), (0.70, 0.336), (0.72, 0.336)]),
    'lamp_low': (REAR_VIEW, [(0.52, 0.073), (0.60, 0.073), (0.66, 0.073), (0.70, 0.073), (0.72, 0.073)]),
    'lamp_outer': (REAR_VIEW, [(0.675, 0.35), (0.675, 0.336), (0.675, 0.20), (0.675, 0.06)]),
    'lamp_in': ('rear', [(0.553, 0.060), (0.553, 0.08), (0.553, 0.10), (0.555, 0.14), (0.568, 0.20), (0.583, 0.26),
                         (0.593, 0.30), (0.598, 0.32), (0.600, 0.335), (0.604, 0.345)]),
    # The rear wing's lower edge over the rear bumper, 4 mm above the gap (followed, 1-6 mm deep): from the tail
    # lamp round the corner and forwards to the arch.
    'quarter_bumper': (REAR_VIEW, [(0.66, 0.070), (0.74, 0.0705), (0.80, 0.069), (0.86, 0.0685), (0.94, 0.068),
                                   (1.00, 0.068)]),
    'arch_rear': ('side', [(-1.385, 0.122), (-1.414, 0.1235), (-1.4732, 0.1168), (-1.5305, 0.101),
                           (-1.5852, 0.0776), (-1.6309, 0.0395), (-1.66, 0.012)]),
    # The side skirt under the doors: its ends on the arches' lips and its lower edge, 7 mm above the body's (it
    # rolls in under the car), read off sections. Its upper edge is the gap 'sill'.
    'skirt_front': ('side', [(0.716, -0.23), (0.716, -0.29), (0.716, -0.36)]),
    'skirt_rear': ('side', [(-1.058, -0.215), (-1.058, -0.29), (-1.058, -0.36)]),
    'skirt_low': ('side', [(-1.09, -0.309), (-0.90, -0.309), (-0.50, -0.309), (0.0, -0.314), (0.40, -0.323),
                           (0.62, -0.333), (0.75, -0.337)]),
    # The front bumper, in the front end's unrolled view. Its lower edge, 4 mm above the underside of its lip, read
    # off sections. The brink of its upper face (followed as the place the face turns 45 degrees): the face is cast
    # up to it and the upper face from it, back to 'bumper_shelf'. Its end on the front arch's lip, the edge of the
    # paint along rays from the wheel's middle, run on straight down.
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.300), (0.0, -0.300), (0.30, -0.300), (0.50, -0.301), (0.60, -0.302),
                                (0.64, -0.305), (0.68, -0.314), (0.72, -0.316), (0.76, -0.320), (0.80, -0.325),
                                (0.84, -0.329), (0.88, -0.331)]),
    'bumper_crest': (FRONT_VIEW, [(-0.02, 0.020), (0.0, 0.020), (0.12, 0.0195), (0.24, 0.0185), (0.32, 0.018),
                                  (0.40, 0.016), (0.48, 0.015), (0.56, 0.0145), (0.60, 0.015), (0.68, 0.016),
                                  (0.72, 0.0175), (0.80, 0.0195), (0.84, 0.021), (0.88, 0.023), (0.92, 0.025),
                                  (1.00, 0.027)]),
    'arch_front_low': ('side', [(1.285, 0.058), (1.2923, 0.0506), (1.3307, 0.0031), (1.3635, -0.0473),
                                (1.3878, -0.1019), (1.4048, -0.1593), (1.414, -0.219), (1.4166, -0.2808),
                                (1.417, -0.335)]),
    # The rear edge of the front bumper's upper face, seen from above: the foot of the grille's lower frame, of the
    # headlamps' black surround, and round the corner 4 mm outside the wing's flank, which the bumper stands 3-4 cm
    # proud of, to the arch. Read off sections.
    'bumper_shelf': ('top', [(-0.02, 1.789), (0.0, 1.789), (0.10, 1.789), (0.20, 1.783), (0.30, 1.776),
                             (0.37, 1.771), (0.385, 1.745), (0.40, 1.737), (0.50, 1.717), (0.60, 1.709),
                             (0.66, 1.700), (0.70, 1.688), (0.725, 1.672), (0.739, 1.65), (0.762, 1.60),
                             (0.784, 1.55), (0.805, 1.50), (0.824, 1.45), (0.843, 1.40), (0.859, 1.35),
                             (0.868, 1.30)]),
    # A black back behind the whole front face, on the guide (8-10 cm behind the grille and the surround) and on
    # round the corner inside the wing's front end: what shows between the grille, the lamps, the bonnet's lip, the
    # wing and the bumper is dark, as on the car, and not a way in.
    'face_back': (FRONT_VIEW, [(-0.02, -0.15), (0.0, -0.15), (0.74, -0.15), (0.74, 0.22), (0.0, 0.22),
                               (-0.02, 0.22)], True),
    # The openings in the front bumper, read off the unrolled maps of the source's height and colours: the intake
    # round the number plate; the wide intake under it, with bars across; the indicator unit, an amber lens beside
    # a dark one; and the square fog lamp.
    'intake_up': (FRONT_VIEW, [(-0.02, -0.010), (0.0, -0.010), (0.335, -0.010), (0.345, -0.020), (0.345, -0.130),
                               (0.335, -0.140), (0.0, -0.140), (-0.02, -0.140)], True),
    'intake_low': (FRONT_VIEW, [(-0.02, -0.163), (0.0, -0.163), (0.42, -0.163), (0.43, -0.173), (0.43, -0.238),
                                (0.42, -0.248), (0.0, -0.248), (-0.02, -0.248)], True),
    'blinker': (FRONT_VIEW, [(0.381, -0.010), (0.665, -0.010), (0.665, -0.085), (0.381, -0.085), (0.381, -0.010)],
                True),
    'blinker_dark': (FRONT_VIEW, [(0.381, -0.010), (0.575, -0.010), (0.575, -0.085), (0.381, -0.085),
                                  (0.381, -0.010)], True),
    'blinker_amber': (FRONT_VIEW, [(0.579, -0.010), (0.665, -0.010), (0.665, -0.085), (0.579, -0.085),
                                   (0.579, -0.010)], True),
    'fog': (FRONT_VIEW, [(0.443, -0.145), (0.562, -0.145), (0.562, -0.247), (0.443, -0.247), (0.443, -0.145)], True),
    # The grille between the headlamps, a bright frame round a black mesh, read off the unrolled maps. Its upper
    # edge is PLACED 8 mm above the source's, in under the bonnet's lip, so that no slot shows over it. The bar
    # down its middle is 32 mm wide and swells at the top into the round boss the badge sits on, 64 mm across, as
    # the photographs have it (the source has a shield there, as wide).
    'grille_top': (FRONT_VIEW, [(-0.02, 0.214), (0.0, 0.214), (0.36, 0.214), (0.39, 0.214)]),
    'grille_end': (FRONT_VIEW, [(0.381, 0.225), (0.381, 0.214), (0.381, 0.040), (0.381, 0.030)]),
    'grille_low': (FRONT_VIEW, [(-0.02, 0.040), (0.0, 0.040), (0.36, 0.040), (0.39, 0.040)]),
    'grille_mesh': (FRONT_VIEW, [(0.016, 0.065), (0.360, 0.065), (0.360, 0.190)]
                                + [(float(np.sqrt(0.032 ** 2 - (y - 0.172) ** 2)), y)
                                   for y in (0.19, 0.182, 0.172, 0.162, 0.152, 0.145)]
                                + [(0.016, 0.140), (0.016, 0.065)], True),
    # The headlamps' black surround, seen from straight ahead, car (x, y): from the grille's end out to the wing's
    # front end and from the bumper's upper face up in under the bonnet's lip, its outer upper corner round as the
    # opening's (see 'nose_edge'), 7 mm outside it, read off maps of the source's height
    # and colours in that view. Its inner and lower edges run on 1 cm in behind the grille's frame and 5 mm down
    # behind the bumper, so that the inner lamp, which reaches the grille, has a rim round it.
    'housing': ('front', [(0.372, 0.026), (0.712, 0.026), (0.712, 0.162)]
                         + [(0.652 + 0.060 * np.cos(a), 0.162 + 0.060 * np.sin(a)) for a in np.radians(range(15, 90, 15))]
                         + [(0.652, 0.222), (0.372, 0.222), (0.372, 0.026)], True),
    # The four round headlamps, as circles written out in the same view, two a side and of two sizes, as the car has
    # them: the inner one 132 mm across, the outer 158 mm, their middles 158 mm apart and the outer one 4 mm
    # higher, read off the lenses in the source's colours (140 and 165 mm across, which the rings round them take a
    # little off). They sit in round holes in the surround.
    'head_inner': ('front', circle(0.4476, 0.112, 0.066), True),
    'head_outer': ('front', circle(0.6056, 0.1165, 0.079), True),
    # The rear bumper, in the rear end's unrolled view, as the front one: its lower edge and its end on the rear
    # arch's lip; and, seen from above, the rear edge of its upper face: the foot of the tailgate (a ledge 3 cm
    # deep) and round the corner 4 mm outside the rear wing's flank.
    'rear_bumper_low': (REAR_VIEW, [(-0.02, -0.218), (0.0, -0.218), (0.30, -0.219), (0.50, -0.221), (0.60, -0.223),
                                    (0.70, -0.225), (0.80, -0.226), (0.86, -0.226)]),
    'arch_rear_low': ('side', [(-1.5852, 0.0776), (-1.6309, 0.0395), (-1.6756, 0.0005), (-1.7106, -0.0478),
                               (-1.7377, -0.1012), (-1.7597, -0.158), (-1.7725, -0.219), (-1.774, -0.26)]),
    'rear_shelf': ('top', [(-0.02, -2.057), (0.0, -2.057), (0.30, -2.057), (0.50, -2.052), (0.60, -2.043),
                           (0.66, -2.030), (0.70, -2.017), (0.725, -1.995), (0.755, -1.95), (0.784, -1.90),
                           (0.808, -1.85), (0.831, -1.80), (0.845, -1.75), (0.855, -1.70), (0.862, -1.65),
                           (0.865, -1.60)]),
    # The bonnet's edge beside the wing, followed (a groove 0.1-0.3 mm deep, which the colours have as a dark line
    # too), from the bonnet's rear corner to the front corner; behind the rear corner it is run on straight to the
    # foot of the A-pillar, as the wing's edge against the scuttle (PLACED).
    'bonnet_side': ('top', [(0.698, 0.60), (0.696, 0.64), (0.694, 0.68), (0.6935, 0.70), (0.694, 0.78),
                            (0.6935, 0.82), (0.6945, 0.86), (0.694, 0.90), (0.6935, 0.94), (0.6925, 0.98),
                            (0.6925, 1.06), (0.6905, 1.10), (0.688, 1.14), (0.686, 1.18), (0.6845, 1.22),
                            (0.6845, 1.26), (0.6835, 1.30), (0.6795, 1.34), (0.6765, 1.38), (0.6745, 1.42),
                            (0.674, 1.46), (0.672, 1.50), (0.6685, 1.54), (0.6655, 1.58), (0.664, 1.62),
                            (0.660, 1.66), (0.657, 1.70)]),
    # The bonnet's rear edge, 4 mm ahead of the brink it ends on over a black trough 4 cm wide and 3.5 cm deep
    # between it and the scuttle (in the colours and in sections), curving back to its rear corner on the wing.
    'bonnet_rear': ('top', [(-0.02, 0.931), (0.0, 0.931), (0.10, 0.929), (0.20, 0.924), (0.30, 0.916),
                            (0.40, 0.904), (0.45, 0.896), (0.50, 0.884), (0.56, 0.852), (0.58, 0.839),
                            (0.60, 0.821), (0.62, 0.793), (0.64, 0.761), (0.66, 0.722), (0.68, 0.695),
                            (0.70, 0.678), (0.72, 0.668)]),
    # The edge of the opening round the grille and the headlamps, seen from straight ahead, car (x, y): the bonnet's
    # lip along its top and the wing's front end down its side, with a rounded corner between them, as the user drew
    # it on the source. Read off the front view, where the lip's lower edge (where a ray from ahead stops meeting
    # the grille or the lamps behind and meets the lip) lies level within 4 mm, at y = 0.215 in the middle and 0.211
    # beside the lamps, and the wing's front end stands upright at x = 0.702; the corner is round (0.652, 0.162),
    # 5 cm across. The line is 3 mm on the panels' side of that edge, so that each point's depth is the lip's or the
    # wing's. (From above, the bonnet's front edge fell off the brink onto the lamps in places and drooped; from the
    # side, the wing's corner was not seen at all.)
    'nose_edge': ('front', [(-0.02, 0.218), (0.0, 0.218), (0.10, 0.218), (0.20, 0.216), (0.30, 0.216), (0.40, 0.216),
                            (0.50, 0.214), (0.60, 0.214)]
                           + [(0.652 + 0.053 * np.cos(a), 0.162 + 0.053 * np.sin(a)) for a in np.radians(range(90, -1, -15))]
                           + [(0.705, 0.12), (0.705, 0.08), (0.705, 0.05), (0.705, 0.035)]),
    # The wing's lower edge over the front bumper on the flank, from the arch forwards to the corner: 4 mm above the
    # gap between the two (followed, 4-9 mm deep). The bumper's upper face stands 3-4 cm proud of the wing below it.
    'wing_bumper': ('side', [(1.30, 0.039), (1.36, 0.0365), (1.44, 0.0345), (1.52, 0.0325), (1.60, 0.031),
                             (1.64, 0.031), (1.68, 0.034), (1.71, 0.035)]),
    # The front flare's crest, the brink where its upright face turns in to the shelf over it (a fall of 10 cm
    # inwards over 3 cm up at the top), found along rays from the wheel's middle and along lines across it: from
    # the wing's front end beside the headlamps, where the crest has faded into the wing's front corner, back over
    # the wheel nearly level to the door's shut line, where the fall is down to 1 cm.
    'wing_crest': ('side', [(1.705, 0.121), (1.66, 0.126), (1.62, 0.131), (1.575, 0.136), (1.525, 0.141),
                            (1.4365, 0.1515), (1.3835, 0.1594), (1.3344, 0.1644), (1.29, 0.169), (1.2486, 0.1725),
                            (1.209, 0.1738), (1.1721, 0.177), (1.1362, 0.1789), (1.1009, 0.1795), (1.066, 0.181),
                            (1.031, 0.1815), (0.9955, 0.1808), (0.9588, 0.1809), (0.921, 0.1794), (0.8809, 0.178),
                            (0.838, 0.1759), (0.80, 0.172), (0.76, 0.168), (0.72, 0.165), (0.68, 0.162),
                            (0.62, 0.158)]),
    # The shelf's foot, where it turns up into the wing's top, 2-3 cm above the crest and 10 cm in from it (the
    # shelf leans 17 degrees), found as the crest. It runs on, ever closer to the crest, to the door, but the
    # shelf is cast only where it is over 2 cm wide: its foot runs out into the crest at the front and ends
    # square across it at the rear.
    'shelf_foot': ('side', [(1.53, 0.150), (1.4507, 0.1657), (1.3977, 0.1763), (1.3482, 0.184), (1.302, 0.1898),
                            (1.2587, 0.1943), (1.2179, 0.1982), (1.1788, 0.2021), (1.141, 0.2064), (1.1033, 0.2074),
                            (1.066, 0.209), (1.0285, 0.2094), (0.9903, 0.2104), (0.9516, 0.2079), (0.9114, 0.2057),
                            (0.8699, 0.2015), (0.827, 0.195), (0.80, 0.191)]),
    # The rear flare's crest, the brink where its upright face turns in to the sloping shoulder over it, found
    # along lines up the side: a body line from the rear door's front edge, where it falls 2 cm, back over the
    # wheel, where it falls 6 cm over 5 cm up, round the rear corner to the tail lamp.
    'rear_crest': ('side', [(-0.40, 0.165), (-0.50, 0.165), (-0.60, 0.166), (-0.70, 0.171), (-0.80, 0.174),
                            (-0.90, 0.176), (-1.00, 0.178), (-1.10, 0.180), (-1.20, 0.181), (-1.30, 0.183),
                            (-1.40, 0.184), (-1.50, 0.184), (-1.60, 0.183), (-1.70, 0.182), (-1.80, 0.180),
                            (-1.85, 0.179), (-1.90, 0.177), (-1.95, 0.176), (-2.00, 0.175), (-2.05, 0.175)]),
    # The doors' crease, where their lower half stands out as a shelf like the front flare's: the brink, where the
    # lower half's face turns in, found as the top of the fall along lines up the side. From the front door's shut
    # line, where the shelf stands 2 cm out, back along both doors, 2.5 cm out, to the rear flare, where the upper
    # half swells out to it and the fall is gone by z = -0.96.
    'door_brink': ('side', [(0.70, 0.020), (0.66, 0.020), (0.60, 0.023), (0.54, 0.024), (0.48, 0.026), (0.42, 0.027),
                            (0.36, 0.028), (0.30, 0.029), (0.24, 0.030), (0.18, 0.032), (0.12, 0.033), (0.06, 0.033),
                            (0.0, 0.033), (-0.06, 0.034), (-0.12, 0.035), (-0.18, 0.036), (-0.24, 0.036),
                            (-0.30, 0.037), (-0.36, 0.039), (-0.42, 0.040), (-0.48, 0.041), (-0.54, 0.042),
                            (-0.60, 0.044), (-0.66, 0.045), (-0.72, 0.046), (-0.78, 0.047), (-0.84, 0.049),
                            (-0.90, 0.051), (-0.96, 0.054)]),
    # The shelf's foot, where the fall from the brink ends on the upper half, 1.5 cm over the brink, along the same
    # lines; it runs into the brink where the fall is gone.
    'door_foot': ('side', [(0.70, 0.036), (0.66, 0.036), (0.60, 0.038), (0.54, 0.038), (0.48, 0.040), (0.42, 0.043),
                           (0.36, 0.044), (0.30, 0.046), (0.24, 0.048), (0.18, 0.048), (0.12, 0.049), (0.06, 0.050),
                           (0.0, 0.051), (-0.06, 0.051), (-0.12, 0.052), (-0.18, 0.052), (-0.24, 0.053),
                           (-0.30, 0.054), (-0.36, 0.055), (-0.42, 0.056), (-0.48, 0.058), (-0.54, 0.059),
                           (-0.60, 0.060), (-0.66, 0.059), (-0.72, 0.059), (-0.78, 0.059), (-0.84, 0.059),
                           (-0.90, 0.058)]),
    # The wing's rear upper edge round the foot of the A-pillar, from the door's shut line in past the bonnet's
    # line to the windscreen. PLACED: the source's wing, scuttle and pillar are one surface there.
    'pillar_foot': ('top', [(0.830, 0.600), (0.80, 0.6097), (0.77, 0.6194), (0.74, 0.6291), (0.72, 0.6356),
                            (0.698, 0.6427), (0.685, 0.6469), (0.67, 0.6518), (0.66, 0.655)]),
    # The front arch's opening, the edge of the paint along rays from the wheel's middle (the flared arch's lip):
    # from the skirt over the wheel and down to the bumper's seam.
    'arch_front': ('side', [(0.7193, -0.2801), (0.7215, -0.219), (0.7272, -0.1593), (0.7413, -0.1008),
                            (0.7633, -0.0443), (0.7944, 0.0089), (0.8375, 0.0533), (0.8878, 0.0897), (0.943, 0.1188),
                            (1.0037, 0.1345), (1.066, 0.1395), (1.1273, 0.1286), (1.1855, 0.1094), (1.2443, 0.0897),
                            (1.2923, 0.0506), (1.3307, 0.0031), (1.35, -0.02)]),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The door handles in their pockets, seen from the side.
    'front_handle': ('side', [(-0.39, 0.24), (-0.18, 0.24), (-0.18, 0.315), (-0.39, 0.315), (-0.39, 0.24)]),
    'rear_handle': ('side', [(-1.345, 0.265), (-1.14, 0.265), (-1.14, 0.345), (-1.345, 0.345), (-1.345, 0.265)]),
    # The wipers at the windscreen's foot, seen from above: the glass is one even sheet under them.
    'wipers': ('top', [(-0.01, 0.66), (0.72, 0.56), (0.72, 0.81), (-0.01, 0.81), (-0.01, 0.66)]),
    # The washer nozzle in the middle of the scuttle.
    'nozzle': ('top', [(-0.01, 0.805), (0.05, 0.805), (0.05, 0.88), (-0.01, 0.88), (-0.01, 0.805)]),
    # A rib or slot across the bonnet's bulge that the source has (and the car's colours do not): carried across.
    'bonnet_slot': ('top', [(-0.01, 1.395), (0.45, 1.395), (0.45, 1.46), (-0.01, 1.46), (-0.01, 1.395)]),
    # The number plate's well in the tailgate, seen from behind, its left half from the car's middle and back to it:
    # 4.5 cm deep in the source, read off sections. Its floor and the plate are laid in it later.
    'plate_well': ('rear', [(-0.02, 0.313), (0.0, 0.313), (0.296, 0.313), (0.296, 0.186), (0.0, 0.186),
                            (-0.02, 0.186)]),
    # The tailgate's handle under the well, and the badge over it (left off: the car is fictional).
    'gate_handle': ('rear', [(-0.09, 0.085), (0.09, 0.085), (0.09, 0.165), (-0.09, 0.165), (-0.09, 0.085)]),
    'gate_badge': ('rear', [(-0.05, 0.395), (0.05, 0.395), (0.05, 0.455), (-0.05, 0.455), (-0.05, 0.395)]),
    # The source's front number plate, which stands in front of the upper intake.
    'front_plate': (FRONT_VIEW, [(-0.02, -0.135), (0.27, -0.135), (0.27, -0.015), (-0.02, -0.015), (-0.02, -0.135)]),
    # The indicator repeater on the wing, and the badge over it (left off: the car is fictional).
    'repeater': ('side', [(0.725, 0.08), (0.795, 0.08), (0.795, 0.125), (0.725, 0.125), (0.725, 0.08)]),
    'wing_badge': ('side', [(0.72, 0.21), (0.80, 0.21), (0.80, 0.27), (0.72, 0.27), (0.72, 0.21)]),
    # The round badge on the rear wing (left off).
    'quarter_badge': ('side', [(-1.795, 0.245), (-1.70, 0.245), (-1.70, 0.34), (-1.795, 0.34), (-1.795, 0.245)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): between the two only panel() is called, and plain_bumper()
# for the rear bumper, which a subset therefore always has.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The same without what stands free of the body and hides it from a view: the roof spoiler's lip (every triangle
# wholly above its lower edge behind the roof's rear edge, inside its end plates), which the rear screen runs in
# under, and the door mirrors' housings (wholly outside |x| = 0.785 in the box round each, above the belt), which
# hide the A-pillar's foot and the front corner of the door's window from the side. Every seam is put on this one
# and the body is cast from it.
shell = Source.__new__(Source)
shell.co = source.co
_x, _z, _y = np.abs(source.co[:, 0]), -source.co[:, 1], source.co[:, 2]
_lip = ((_y > np.interp(_x, (0.0, 0.30, 0.45, 0.50), (0.747, 0.742, 0.733, 0.731)))
        & (_z < np.interp(_x, (0.0, 0.20, 0.40, 0.48), (-1.357, -1.350, -1.339, -1.330))) & (_x < 0.50))
_off = _lip | ((_x > 0.785) & (_z > 0.35) & (_z < 0.53) & (_y > 0.32) & (_y < 0.47))
shell.tris = source.tris[~_off[source.tris].all(axis=1)]
shell.tree = BVHTree.FromPolygons(shell.co.tolist(), shell.tris.tolist())



class Whole(Source):
    """A source whose height at a place is the highest within 8 mm of it. The rear screen is cast from it, and its
    edges put on it: the source's rear screen is a torn surface with holes through it, which rays pass into the
    car by, and this one has them closed."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def height(self, view, uv, side=1):
        uv = np.asarray(uv, float)
        near = [Source.height(self, view, uv + (a, b), side) for a in (-0.008, 0, 0.008) for b in (-0.008, 0, 0.008)]
        return np.fmax.reduce(near)


whole = Whole(shell)


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm. The
    bumpers are cast from it: the source's two sides differ by millimetres all over them and neither has a detail
    the other lacks, so taking the lower side where they differ most gave a surface crumpled into patches."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


class Sunk(Source):
    """A source lying `by` under another: the floor of a well in a panel, where the source has the well's outline
    and no depth."""

    def __init__(self, like, by):
        self.like, self.by = like, by

    def mean_height(self, view, uv, side=1):
        return self.like.mean_height(view, uv, side) - self.by

    def height(self, view, uv, side=1):
        return self.like.height(view, uv, side) - self.by


class Carried(Source):
    """A source whose height nearer the car's middle than `edge` is its height at `edge`: the headlamps' surround
    carried on level in under the grille's frame. (The source has the frame's own end there, and cast from it the
    surround's inner edge rose in front of the chrome.)"""

    def __init__(self, like, edge):
        self.like, self.edge = like, edge

    def carried(self, uv):
        uv = np.array(uv, float)
        uv[:, 0] = np.where(np.abs(uv[:, 0]) < self.edge, np.copysign(self.edge, uv[:, 0]), uv[:, 0])
        return uv

    def mean_height(self, view, uv, side=1):
        return self.like.mean_height(view, self.carried(uv), side)

    def height(self, view, uv, side=1):
        return self.like.height(view, self.carried(uv), side)


class Level(Source):
    """A source's height a set distance behind a line seen from the side, carried forwards level: the strip behind
    the front wing's flare, at the door's level. (Cast from the source, which has the brake vent's slot 7 cm deep
    there, the strip sank in towards the flare and opened.)"""

    def __init__(self, like, line, back):
        line = np.asarray(line, float)
        self.like, self.line, self.back = like, line[np.argsort(line[:, 1])], back

    def behind(self, uv):
        uv = np.array(uv, float)
        uv[:, 0] = np.interp(uv[:, 1], self.line[:, 1], self.line[:, 0]) - self.back
        return uv

    def mean_height(self, view, uv, side=1):
        return self.like.mean_height(view, self.behind(uv), side)

    def height(self, view, uv, side=1):
        return self.like.height(view, self.behind(uv), side)


def plain_bumper(name, view, low, shelf, arch, along, stations, rows=(13, 5), belts=(-0.055, -0.235), brow=0.0775):
    """The rear bumper as one plain skin, from its lower seam `low` up its face, over its brink and in along its
    upper face to the seam `shelf`, and round the car to the seam `arch`; in its unrolled `view`, mirrored into
    one part. The source has a number plate's recess, a sunk panel and a black mesh at either end in it, so only
    what is plain on it is measured: two belts that are whole all along it (at the heights `belts`: under the
    plate's recess and under the sunk panels), each evened over 2 cm of its length, and the section between the
    places `along`, where nothing is let into it. Above the upper belt the section stands as it is on that belt;
    between the belts it is stretched from one to the other, since the face leans in more behind the car than
    along its flank; under the lower belt it is the lip, sized by its own height. Past `brow` the section is read
    from above (the brink and the upper face).

    The net is rows along the bumper and columns across it, at `stations` and three more out to the arch:
    `rows` below and above the brow, spaced by the section's length and by how much it turns (10 cm a radian).
    Cast as a panel, in a net grown where it was furthest off, the same surface came out mottled: the normals
    of neighbouring points at one height stood 2-5 degrees apart. Its face and its upper face were two pieces
    then, and stood 2-13 mm apart along the brink."""
    lift, flat, _ = frame(view, 1)
    like, over = Even(shell), Even(tail)
    arch = flat(seams[arch])[0]
    arch = arch[np.argsort(arch[:, 1])]
    low = flat(seams[low])[0]
    low = low[np.argsort(low[:, 0])]
    inner, inner_out = flat(seams[shelf])  # a seam seen from above: only its place along and out counts here
    inner_out = inner_out[np.argsort(inner[:, 0])]
    inner = np.sort(inner[:, 0])

    def evened(y, sigma, mirrored=False):
        n = int(3 * sigma)
        k = np.exp(-0.5 * (np.arange(-n, n + 1) / sigma)**2)
        y = np.concatenate([y[n:0:-1] if mirrored else np.full(n, y[0]), y, np.full(n, y[-1])])
        return np.convolve(y, k / k.sum(), mode='valid')

    def held(y):  # what is missing: between its neighbours inside, as the last one past the ends
        there = ~np.isnan(y)
        return np.interp(np.arange(len(y)), np.nonzero(there)[0], y[there])

    us, vs = np.arange(0.0, 0.951, 0.01), np.arange(-0.30, brow + 1e-9, 0.0025)
    H = np.array([like.mean_height(view, np.column_stack([us, np.full(len(us), v)])) for v in vs])
    with np.errstate(invalid='ignore'):  # in the wheel arch, or past the lip under the car
        H[(us[None] > np.interp(vs, arch[:, 1], arch[:, 0])[:, None] - 0.01) | (H < -0.05)] = np.nan
    upper, lower = (evened(held(H[np.abs(vs - v) < 0.0051].mean(axis=0)), 2, True) for v in belts)
    i1, i2 = (int(np.argmin(np.abs(vs - v))) for v in belts)
    k = np.nonzero((us > along[0] - 1e-9) & (us < along[1] + 1e-9))[0]
    ts = np.linspace(0, 1, 9)
    feet = np.interp(us[k], low[:, 0], low[:, 1])
    with np.errstate(all='ignore'), warnings.catch_warnings():
        warnings.simplefilter('ignore', RuntimeWarning)
        stands = held(np.nanmedian(H[:, k] - upper[k], axis=1))
        share = held(np.nanmedian((H[:, k] - upper[k]) / (lower[k] - upper[k]), axis=1))
        lip = held(np.nanmedian([[(np.interp(f + t * (belts[1] - f), vs, H[:, j]) - lower[j]) / (belts[1] - f)
                                  for t in ts] for j, f in zip(k, feet)], axis=0))
        # From above: the height at each distance in from the upper belt's line, along the whole bumper.
        ins = np.arange(stands[-1] - 0.004, -0.14, -0.0025)
        wide = us < along[1] + 1e-9
        Y = np.array([over.mean_height('top', frame('top')[1](lift(np.column_stack([us[wide], np.zeros(wide.sum())]),
                                                                    upper[wide] + d))[0]) for d in ins])
        Y[(Y < brow - 0.01) | (Y > 0.075)] = np.nan
        ledge = np.where((~np.isnan(Y)).sum(axis=1) >= 5, np.nanmedian(Y, axis=1), np.nan)
    ledge = evened(held(ledge), 2)
    lip -= lip[-1]
    print(f'{name}: its section stands {np.ptp(stands[i1:]) * 1000:.0f} mm deep above the upper belt, the lower belt '
          f'{(lower - upper)[0] * 1000:.0f} mm inside the upper behind the car and {(lower - upper)[k].mean() * 1000:.0f} mm '
          f'at the corner; its upper face lies at {ledge.min() * 1000:.0f}-{ledge.max() * 1000:.0f} mm')

    def section(u):
        """The section at a place along the bumper, as (height, distance out) at each row."""
        b1, b2, f = np.interp(u, us, upper), np.interp(u, us, lower), np.interp(u, low[:, 0], low[:, 1])
        foot = np.linspace(f + GAP / 2, belts[1], 9)[:-1]
        end = min(np.interp(u, inner, inner_out) + GAP / 2 - b1, ins[0] - 0.006)
        deep = ins[ins > end + 0.001]
        line = np.vstack([
            np.column_stack([foot, b2 + (belts[1] - f) * np.interp((foot - f) / (belts[1] - f), ts, lip)]),
            np.column_stack([vs[i2:i1 + 1], b1 + (b2 - b1) * share[i2:i1 + 1]]),
            np.column_stack([vs[i1 + 1:], b1 + stands[i1 + 1:]]),
            np.column_stack([np.interp(deep, ins[::-1], ledge[::-1]), b1 + deep]),
            [[np.interp(end, ins[::-1], ledge[::-1]), b1 + end]]])
        # Evened over 4 mm of its length, where its pieces meet at a slight angle; then the rows.
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        at = np.append(np.arange(0, s[-1], 0.002), s[-1])
        fine = np.column_stack([evened(np.interp(at, s, line[:, c]), 2) for c in (0, 1)])
        fine[0], fine[-1] = line[0], line[-1]
        d = np.diff(fine, axis=0)
        turn = np.abs(np.diff(np.unwrap(np.arctan2(d[:, 1], d[:, 0]))))
        m = np.concatenate([[0], np.cumsum(np.linalg.norm(d, axis=1) + 0.10 * np.append(turn, 0))])
        split = np.interp(s[len(foot) + len(vs) - i2 - 1], at, m)  # the brow
        want = np.concatenate([np.linspace(0, split, rows[0] + 1), np.linspace(split, m[-1], rows[1] + 1)[1:]])
        return np.column_stack([np.interp(want, m, fine[:, c]) for c in (0, 1)])

    def placed(u, row=None):
        r = section(u) if row is None else section(u)[row:row + 1]
        return np.column_stack([np.full(len(r), u), r])

    # Each row's own end on the arch's lip, and three columns from the last station out to it.
    n, last = sum(rows) + 1, stations[-1]
    ends = np.full(n, last + 0.05)
    for _ in range(3):
        ends = np.array([np.interp(section(e)[i, 0], arch[:, 1], arch[:, 0]) - GAP / 2 for i, e in enumerate(ends)])
    assert ends.min() > last + 0.01, f'{name}: the last station lies in the arch'
    seen = np.array([placed(u) for u in stations] + [np.vstack([placed(last + part * (e - last), i) for i, e in enumerate(ends)])
                                                     for part in (1 / 3, 2 / 3, 1)])  # [column, row]: along, height, out
    cols = len(seen)
    grid = lift(seen.reshape(-1, 3)[:, :2], seen.reshape(-1, 3)[:, 2]).reshape(cols, n, 3)
    skin = grid.reshape(-1, 3)
    middle = np.array([0.0, 1.75, -0.08])  # a point inside the bumper, in Blender's coordinates
    quads = [(c * n + r, (c + 1) * n + r, (c + 1) * n + r + 1, c * n + r + 1) for c in range(cols - 1) for r in range(n - 1)]
    faces = solid(skin, quads, middle)
    # The rolled edges, as a panel's: from each rim point out past the seam and down under the surface, 4 mm deep
    # along the lower seam and the upper face's, and 6 cm in black into the wheel arch. The lip's goes by the
    # surface's own normal; the other two by the view's ways, since the upper face narrows to nothing at the arch
    # and its rows give no normal there.
    def unit(v):
        return v / np.linalg.norm(v)

    rim = [(c, 0) for c in range(cols)] + [(cols - 1, r) for r in range(1, n)] + [(c, n - 1) for c in range(cols - 2, -1, -1)]
    under = []
    for c, r in rim:
        if r == 0:
            along_it = unit(grid[min(c + 1, cols - 1), r] - grid[max(c - 1, 0), r])
            up_it = unit(grid[c, 1] - grid[c, 0])
            normal = unit(np.cross(along_it, up_it))
            normal *= np.sign(normal @ (grid[c, r] - middle))
            under.append(grid[c, r] + (GAP / 2 + OVER) * ((c == cols - 1) * along_it - up_it) - DEPTH * normal)
        else:
            u, v, h = seen[c, r]
            top, end = r == n - 1, c == cols - 1
            under.append(lift(np.array([[u + end * (GAP / 2 + OVER), v - top * DEPTH]]),
                              h - (GAP / 2 + OVER if top else 0.06))[0])
    under = np.array(under)
    under[[0, -1], 0] = 0  # on the car's middle
    verts = np.vstack([skin, under])
    ways = {(f[i], f[(i + 1) % 3]) for f in faces for i in range(3)}
    lips, trims, sharp = [], [], []
    for i in range(len(rim) - 1):
        a, b = (rim[i][0] * n + rim[i][1], rim[i + 1][0] * n + rim[i + 1][1])
        ua, ub = len(skin) + i, len(skin) + i + 1
        if (a, b) not in ways:
            a, b, ua, ub = b, a, ub, ua
        (trims if rim[i][0] == rim[i + 1][0] == cols - 1 else lips).extend([(b, a, ua), (b, ua, ub)])
        sharp.append((a, b))
    on_middle = np.abs(verts[:, 0]) < 1e-9
    twin = np.where(on_middle, np.arange(len(verts)), len(verts) + np.cumsum(~on_middle) - 1)
    verts = np.vstack([verts, (verts * [-1, 1, 1])[~on_middle]])
    faces, lips, trims = (group + [tuple(int(twin[i]) for i in f)[::-1] for f in group] for group in (faces, lips, trims))
    sharp += [(twin[a], twin[b]) for a, b in sharp]
    part = built(name, verts, [(faces, 'paint', False), (lips, 'paint', True), (trims, 'black', True)], sharp,
                 np.zeros(len(verts), bool), False)
    part['joins'] = 1
    print(f'{name}: {len(faces)} triangles in {n - 1} rows and {2 * (cols - 1)} columns, and {len(lips) + len(trims)} in its rolled edges')
    return [part]


class Back(Source):
    """A flat surface at one height in whatever view it is asked in: the back of an opening the source has nothing
    whole in."""

    def __init__(self, at):
        self.at = at

    def mean_height(self, view, uv, side=1):
        return np.full(len(uv), self.at)

    height = mean_height


def below(top, ahead=None, behind=None):
    """The source without what lies wholly above the height `top`, ahead of or behind a place along the car: a
    bumper's upper face is cast from above, under the grille, the lamps or the tailgate that overhang it."""
    off = (_y > top) & ((_z > ahead) if ahead is not None else (_z < behind))
    part = Source.__new__(Source)
    part.co, part.tris = source.co, source.tris[~off[source.tris].all(axis=1)]
    part.tree = BVHTree.FromPolygons(part.co.tolist(), part.tris.tolist())
    return part


nose, tail = below(0.038, ahead=1.30), below(0.066, behind=-1.60)
# A seam's points are thinned to follow it within a millimetre: each point of a seam is two triangles of rolled edge
# on either side of it, and at the default half millimetre a third more were kept, for the source's own ripples.
seams = {name: seam(whole if name.startswith('gate_glass') else shell, line[0], line[1], corners=len(line) > 2,
                    tolerance=0.001) for name, line in MEASURED.items()}
seams.update({name: seam(shell, view, points, corners=True, tolerance=0.001)
              for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
# The arches' edges lie where the flared lips turn under, and a ray from the side there passes under the lip into
# the wheel house, 20-30 cm in: such a point is put out on the lip, as wide as the source is 2 cm further out from
# the wheel's middle. So are the ends of the seams over the bumpers that start on the lip.
for _name, _middle in (('arch_front', 1.066), ('arch_front_low', 1.066), ('wing_bumper', 1.066),
                       ('arch_rear_door', -1.414), ('arch_rear', -1.414), ('arch_rear_low', -1.414),
                       ('quarter_bumper', -1.414)):
    _zy = np.column_stack([-seams[_name][:, 1], seams[_name][:, 2]]) - (_middle, -0.219)
    _out = shell.height('side', (_middle, -0.219) + _zy * (1 + 0.02 / np.linalg.norm(_zy, axis=1))[:, None])
    _under = (_out > seams[_name][:, 0] + 0.03) & (np.linalg.norm(_zy, axis=1) < 0.42)
    seams[_name][_under, 0] = _out[_under]


def cut(name, *at):
    """A seam in pieces, cut at its points nearest the car points (y, z) given, seen from the side, each piece
    ending on the point the next starts on."""
    line, pieces = seams[name], []
    for y, z in at:
        k = int(np.hypot(line[:, 1] + z, line[:, 2] - y).argmin())
        pieces.append(line[:k + 1])
        line = line[k:]
    return pieces + [line]


# The doors' frames' upper edge in three: up the A-pillar, along the roof and down the rear door's sloping rear
# edge beside the C-pillar.
seams['pillar_edge'], seams['roof_rail'], seams['c_edge'] = cut('cant_rail', (0.729, 0.118), (0.767, -1.06))
seams['cpillar_top'] = np.vstack([seams['roof_rail'][-1:], seams['cpillar_top'][seams['cpillar_top'][:, 1] > 1.08]])
# The crest's ends lie past the wing's front edge and the door's shut line, where a ray from the side meets the
# headlamps' surround and the gap: they are put out level with the crest's points before them, or the crest and the
# edge it ends on cross at a different place in each view they are seen in.
# The wing's three pieces meet flush on the crest, so its points are put on the source (the measured line lay up to
# 1.5 cm inside it ahead of the shelf, pulled in by its first point on the surround, and 4-6 mm inside it in places).
seams['wing_crest'][1:-1, 0] = shell.height('side', np.column_stack([-seams['wing_crest'][1:-1, 1],
                                                                     seams['wing_crest'][1:-1, 2]]))
seams['wing_crest'][0, 0], seams['wing_crest'][-1, 0] = seams['wing_crest'][1, 0], seams['wing_crest'][-2, 0]
seams['rear_crest'][0, 0] = seams['rear_crest'][1, 0]
# The front flare's crest in three where the shelf is: from where its foot runs out into it to where it ends
# square across, and the foot started and ended on those points.
seams['crest_front'], seams['crest_shelf'], seams['crest_rear'] = cut('wing_crest', (0.134, 1.60), (0.172, 0.80))
seams['shelf_foot'] = np.vstack([seams['crest_shelf'][:1], seams['shelf_foot'], seams['crest_shelf'][-1:]])
# The doors' crease and its foot start in front of the front door's shut line, where a ray from the side meets the
# wing: those ends are put out level with the points after them. The foot ends on the crease's end.
for _name in ('door_brink', 'door_foot'):
    seams[_name][0, 0] = seams[_name][1, 0]
seams['door_foot'] = np.vstack([seams['door_foot'], seams['door_brink'][-1:]])
# The opening's edge in two where the bonnet's side meets it: the bonnet's front edge, from there in to the middle,
# and the wing's front end, from the bumper up round the corner to there; the bonnet's side is ended on that point
# (its last 2.5 cm, measured from above, fell off the brink onto the lamps).
_k = int(np.argmin(np.where(seams['nose_edge'][:, 2] > 0.2, np.abs(seams['nose_edge'][:, 0] - 0.657), 9)))
seams['bonnet_front'], seams['wing_front'] = seams['nose_edge'][:_k + 1][::-1], seams['nose_edge'][_k:][::-1]
seams['bonnet_side'] = np.vstack([seams['bonnet_side'][-seams['bonnet_side'][:, 1] < 1.675], seams['nose_edge'][_k:_k + 1]])
# The wing's lower edge is ended on the foot of its front end, level with it: from the side its last 3 cm lie past
# the wing's end (at 1.695), where a ray meets the lamps' surround 10-20 cm in.
seams['wing_bumper'] = np.vstack([seams['wing_bumper'][-seams['wing_bumper'][:, 1] < 1.67], seams['wing_front'][:1]])
# The windscreen's lower edge lies under the wipers, and a seam's height is the source's: there it is put at the
# glass's own height instead, a surface of order 2 through the clear glass above the wipers, run on down.
_clear = np.array([(x, z) for x in np.arange(0.0, 0.50, 0.03) for z in np.arange(0.22, 0.67, 0.03)])
_at = shell.height('top', _clear)


def _terms(q):
    return np.column_stack([np.ones(len(q)), q[:, 0], q[:, 1], q[:, 0]**2, q[:, 0] * q[:, 1], q[:, 1]**2])


_glass = np.linalg.lstsq(_terms(_clear[~np.isnan(_at)]), _at[~np.isnan(_at)], rcond=None)[0]
_low = (-seams['screen'][:, 1] > 0.70) & (np.abs(seams['screen'][:, 0]) < 0.63)
seams['screen'][_low, 2] = _terms(seams['screen'][_low][:, :2] * [1, -1]) @ _glass
# The rear screen's lower edge runs across the source's wiper and the lower end of its glass, and a line's height
# is the source's, steps and all. Out to the glass's corner less 15 cm it is put on an even curve instead (order 4
# along the line) through the source's own surface there, without the places that stand over 8 mm off the curve
# (the wiper, holes); from there it goes over evenly, in 12 cm, to the height it has as the other edges of the
# glass have theirs, which it meets at the corner.
_lift, _flat, _ = frame('rear', 1)
_uv, _h = _flat(seams['gate_glass_low'])
_x = np.arange(-0.02, 0.6601, 0.01)
_line = np.column_stack([_x, np.full(len(_x), 0.456)])
_true = shell.height('rear', _line)
_kept = np.abs(np.nan_to_num(_true, nan=9.0) - np.nanmedian(_true)) < 0.15
for _ in range(3):
    _curve = np.polyfit(_x[_kept], _true[_kept], 4)
    _kept &= np.abs(_true - np.polyval(_curve, _x)) < 0.008
_share = np.clip((_x - 0.44) / 0.12, 0, 1)
_even = (1 - _share) * np.polyval(_curve, _x) + _share * np.interp(_x, _uv[:, 0], _h)
print(f'gate_glass_low: an even curve through {_kept.sum()} of {len(_x)} places, '
      f'{1000 * np.abs(_true - np.polyval(_curve, _x))[_kept].max():.1f} mm off them at most; the line moved by up '
      f'to {1000 * np.abs(_even - np.interp(_x, _uv[:, 0], _h)).max():.1f} mm')
seams['gate_glass_low'] = thinned(_lift(_line, _even), 0.001)
# The windscreen's line in two where the A-pillar's foot crosses it, each run on a point past the cut so that it
# crosses the foot's seam: the upper edge and the side for the roof, the lower edge for the scuttle.
_foot = int(np.hypot(seams['screen'][:, 0] - 0.683, seams['screen'][:, 1] + 0.647).argmin())
seams['screen_upper'], seams['screen_lower'] = seams['screen'][:_foot + 2], seams['screen'][_foot - 1:][::-1]


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from its rear edge round its side to the middle of its front edge.
# The bulge down its middle is its own shape; the shallow slot across it is carried over.
made = panel(shell, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', 'bonnet_front', [(0.0, 1.80), (0.0, 0.90)]],
             mirror=True, without=['bonnet_slot'], detail=0.02, limit=1000, picture=picture('bonnet'))
# A front wing, unrolled round an axis inside it: from the door's shut line round the foot of the A-pillar, along
# the bonnet's line to the front corner and down beside the headlamps to the flare's crest, back along the shelf's
# foot and on along the crest to the door: the wing's top. The flare is two more pieces of the same part, split from it along its two folds,
# which one smoothed surface took for details and rounded away: the shelf over it, seen from above, and its upright
# face, seen from the side, from the crest down to the bumper's seam and over the arch, whose lip it ends on with
# an edge 8 cm deep, in to the wheel house. The three are one panel, and on the source its folds are soft: they meet
# flush, every edge between them bare (a rolled edge closing under its neighbour showed as a slit where the shelf
# runs out narrow, and as a dark line along its foot). The top is smoothed only finely: at 2 cm its rounded shoulder, from the
# bonnet's level down to the face, became a flat bevel up to 1 cm inside the source.
made += panel(shell, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', '-wing_front', ('-crest_front', 0.0, 0.0), ('shelf_foot', 0.0, 0.0),
               ('crest_rear', 0.0, 0.0)],
              pair=True, without=['wing_badge'], limit=700, picture=picture('wing'))
made += panel(shell, seams, 'body_wing', 'paint', 'top', [('crest_shelf', 0.0, 0.0), ('-shelf_foot', 0.0, 0.0)],
              pair=True, detail=0.02, limit=160, picture=picture('wing_shelf'))
made += panel(shell, seams, 'body_wing', 'paint', 'side',
              [('flare_end', 0.0, 0.03), ('-crest_rear', 0.0, 0.0), ('-crest_shelf', 0.0, 0.0), ('crest_front', 0.0, 0.0),
               '-wing_front', '-wing_bumper',
               ('-arch_front', 0.002, 0.08), '-sill'], pair=True, without=['repeater'], detail=0.02, limit=500,
              picture=picture('wing_face'))
# The face ends sharp on the flare's end, its edge turned straight in 3 cm: the wing stands that proud of the door
# there, and ended on the shut line, smoothed, it rounded down to the door. Behind it, a fourth piece at the door's
# level (1.2 cm behind the shut line, on the door's face) fills in to the shut line: narrow below the crease, and
# over it the strip the brake vent opens in.
made += panel(Level(shell, MEASURED['door_front'][1], 0.012), seams, 'body_wing', 'paint', 'side',
              ['door_front', ('-crest_rear', 0.0, 0.0), ('-flare_end', 0.0, 0.0), '-sill'], pair=True,
              limit=80, picture=picture('wing_end'))
# A front door, seen from the side: from the skirt up its front shut line, up the A-pillar and back along the
# roof's edge to the post, and down the shut line to the rear door, with its window as an opening and the glass in
# the same part. The window's frame is the door's own, painted; its black is laid on it later.
# In three along the doors' crease, as the front wing along its flare's: the upper half down to the shelf's foot,
# whose rolled edge closes under the shelf; the shelf, seen tipped up square to it (from the side it lies nearly
# edge on, and from above the shoulder hides its inner half), its edge bare on the foot; and the lower face, ending
# sharp on the brink, under which the shelf's rolled edge closes.
DOOR_SHELF_VIEW = ('tilt', 55, 0)
made += panel(shell, seams, 'body_door_front', 'paint', 'side', ['-door_foot', 'door_front', 'pillar_edge', 'roof_rail', '-door_mid'],
              pair=True, without=['front_handle'], openings=[['~front_glass']], sunk=0.016, detail=0.02, limit=700,
              picture=picture('door_front'))
made += panel(shell, seams, 'body_door_front', 'paint', DOOR_SHELF_VIEW,
              ['door_brink', 'door_mid', ('-door_foot', 0.0, 0.0), '-door_front'], pair=True, detail=0.02, limit=120,
              picture=picture('door_front_shelf'))
made += panel(shell, seams, 'body_door_front', 'paint', 'side', ['sill', 'door_front', ('door_brink', 0.0, 0.0), '-door_mid'],
              pair=True, detail=0.02, limit=200, picture=picture('door_front_face'))
made += panel(shell, seams, 'body_door_front', 'glass', 'side', ['front_glass'], pair=True, rolled=False,
              order=3, limit=160)
# A rear door, as the front one: from the skirt up the shut line to the front door, back along the roof's edge
# and down its sloping rear edge beside the C-pillar, down its rear shut line and forwards along the arch's lip,
# which it ends on with an edge 8 cm deep. Its glass and the fixed quarter light are in the same part.
# In two along the rear flare's crest, which runs the door's length: the face under it ends sharp on it, and the
# upper piece's rolled edge closes under it.
made += panel(shell, seams, 'body_door_rear', 'paint', 'side',
              ['door_mid', 'roof_rail', 'c_edge', '-door_rear', '-rear_crest'], pair=True,
              without=['rear_handle'], openings=[['~rear_glass'], ['~quarter_glass']], sunk=0.016, detail=0.02, limit=700,
              picture=picture('door_rear'))
# Under the crest, the doors' shelf as on the front door, which runs out into its crease before the rear arch, where
# the door's upper half has swelled out to its lower one: the face round it is one piece, ending sharp on the
# crease, along which the shelf's rolled edge closes under it, and rolled along the foot, under the shelf's edge.
made += panel(shell, seams, 'body_door_rear', 'paint', DOOR_SHELF_VIEW,
              ['door_brink', ('-door_foot', 0.0, 0.0), '-door_mid'], pair=True, detail=0.02, limit=80,
              picture=picture('door_rear_shelf'))
made += panel(shell, seams, 'body_door_rear', 'paint', 'side',
              ['sill', 'door_mid', ('door_brink', 0.0, 0.0), '-door_foot', 'door_mid', ('rear_crest', 0.0, 0.0),
               '-door_rear', ('arch_rear_door', 0.002, 0.08)], pair=True, detail=0.02, limit=400,
              picture=picture('door_rear_face'))
for glass in ('rear_glass', 'quarter_glass'):
    made += panel(shell, seams, 'body_door_rear', 'glass', 'side', [glass], pair=True, rolled=False, order=3,
                  limit=80)
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers and the black field at its foot.
made += panel(shell, seams, 'body_screen', 'glass', 'front',
              ['screen', [(0.0, 0.30), (0.0, 0.86)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=300)
# The roof with the A-pillars, seen from above: its left half, from the middle of its rear edge forwards to the
# windscreen, round the screen's corner and down its side to the pillar's foot, out along the foot, back up the
# pillar along the door's frame and along the doors' frames, and across the top of the C-pillar to the rear
# screen. Over the C-pillar the roof ends on a brink with a gutter under it, where the rear wing ends: its edge
# there goes 2 cm down, so that one does not see in between the two. The spoiler stands on its rear edge.
made += panel(shell, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.36), (0.0, 0.16)], '~screen_upper', '-pillar_foot', 'pillar_edge',
               'roof_rail', ('cpillar_top', GAP / 2, 0.02), '-roof_rear'], mirror=True,
              tolerance=0.002, detail=0.02, limit=900, picture=picture('roof'))
# The scuttle between the bonnet and the windscreen, seen from above: painted, as the source has it, with the trough
# along its front edge under the bonnet's rear edge as its own shape (it is laid black later).
made += panel(shell, seams, 'body_cowl', 'paint', 'top',
              ['bonnet_rear', '-bonnet_side', 'pillar_foot', '-screen_lower', [(0.0, 0.76), (0.0, 0.94)]],
              mirror=True, without=['nozzle'], detail=0.02, limit=400)
# A rear wing: from the rear door's shut line up its frame's sloping edge to the roof, back along the roof's
# edge to the spoiler's end, down the tailgate's edge beside the rear screen to the tail lamp, round the lamp, forwards along the bumper and over the arch, whose lip it ends on with an edge 8 cm deep.
# The widened arch is its own shape.
# The flare's face under its crest is a second piece of the same part, seen from the side turned towards the
# rear, as the rear door's is.
made += panel(shell, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear', '-c_edge', 'cpillar_top', '-gate_side', 'lamp_top', 'lamp_outer', '-rear_crest'],
              pair=True, without=['quarter_badge'], sunk=0.02, detail=0.02, limit=800, picture=picture('quarter'))
made += panel(shell, seams, 'body_quarter', 'paint', ('tilt', 0, 30),
              ['door_rear', ('rear_crest', 0.0, 0.0), 'lamp_outer', 'quarter_bumper', ('-arch_rear', 0.002, 0.08)],
              pair=True, detail=0.02, limit=400, picture=picture('quarter_face'))
# The tailgate. Its rear face, unrolled round the corner, in two either side of its sharp fold: the upright lower
# part from the bumper up between the tail lamps to the fold, and the sloping upper part from the fold to the rear
# screen. The number plate's well is cut out of the lower part, with its walls painted, 4.5 cm deep, as the
# source's is (so the edge against the rear screen is painted too, down in the gap under the moulding), and the
# well's floor is a flat panel that deep. The plate and its lamps are laid in it later.
made += panel(shell, seams, 'body_tailgate', 'paint', REAR_VIEW,
              ['gate_low', 'gate_side', '-gate_crease', [(0.0, 0.40), (0.0, 0.30)], '~plate_well',
               [(0.0, 0.20), (0.0, 0.05)]], mirror=True,
              without=['gate_handle'], sunk=0.045, trim='paint', tolerance=0.003,
              detail=0.02, limit=400, picture=picture('tailgate'))
made += panel(shell, seams, 'body_tailgate', 'paint', REAR_VIEW,
              ['gate_crease', 'gate_side', '~-gate_glass_low', [(0.0, 0.50), (0.0, 0.37)]], mirror=True,
              without=['gate_badge'], sunk=0.015, trim='paint', detail=0.02, limit=200)
made += panel(Back(0.048), seams, 'body_tailgate', 'paint', REAR_VIEW,
              ['-plate_well', [(0.0, 0.33), (0.0, 0.17)]], mirror=True, rolled=False, order=1, lowest=True,
              limit=40)
# Its frame beside the rear screen, in the same part, seen from behind and above: the strip between the glass and
# the tailgate's edge, from the fold over the rear face up to the spoiler's end.
made += panel(shell, seams, 'body_tailgate', 'paint', GATE_VIEW, ['gate_glass_low', 'gate_side', '~-gate_glass_side'],
              mirror=True, detail=0.02, limit=120)
# The rear screen, in the same part, seen from behind and above: one even sheet (a polynomial of order 3) through
# what the source's torn glass has most of.
made += panel(whole, seams, 'body_tailgate', 'glass', GATE_VIEW,
              ['gate_glass_low', 'gate_glass_side', 'gate_glass_top', [(0.0, -0.42), (0.0, -1.10)]], mirror=True,
              rolled=False, order=3, limit=200)
# The tail lamps, unrolled round the rear corner: one part in two colours, an amber band across a red lens, as
# the source's colours have it. Only the red below the band lights up, as on the photographs.
lower, upper = [(0.50, 0.17), (0.74, 0.17)], [(0.50, 0.26), (0.74, 0.26)]
for colour, round_it in (('tail', ['lamp_low', '-lamp_outer', lower[::-1], '-lamp_in']),
                         ('amber', [lower, '-lamp_outer', upper[::-1], '-lamp_in']),
                         ('reflector', [upper, '-lamp_outer', '-lamp_top', '-lamp_in'])):
    made += panel(shell, seams, 'taillight', colour, REAR_VIEW, round_it, pair=True, rolled=False, joins=False,
                  limit=60)
# A side skirt, seen from the side: from the gap under the doors down to 7 mm above the body's lower edge, between
# the arches. Its surface is smoothed only finely: its face is a narrow strip that leans out 3 cm over its 7 cm
# and rounds in to the gap at its top, and smoothed over 2 cm the face was taken for a detail in places and the
# skirt came out with a dent every 20 cm, where the source is even along its length. (Cast as one section swept
# along it, it was even, but the skirt rises 1.5 cm towards the rear and the section missed the source by 1 cm.)
made += panel(shell, seams, 'body_sill', 'paint', 'side', ['sill', 'skirt_front', '-skirt_low', '-skirt_rear'],
              pair=True, limit=260, picture=picture('sill'))
# The front bumper, unrolled round its corner: its left half, from the middle of its lower edge round to the arch,
# up the arch's lip and back along the brink of its upper face, then down the middle round the two intakes, whose
# edges go 8 cm in, in black. The indicator and the fog lamp sit in holes of their own. Painted.
made += panel(Even(shell), seams, 'body_bumper_front', 'paint', FRONT_VIEW,
              ['bumper_low', '~-arch_front_low', ('-bumper_crest', 0.0, 0.0), [(0.0, 0.03), (0.0, -0.02)],
               '~intake_up', [(0.0, -0.13), (0.0, -0.17)], '~intake_low', [(0.0, -0.24), (0.0, -0.31)]],
              mirror=True, without=['front_plate'], openings=[['~blinker'], ['~fog']], sunk=0.08,
              tolerance=0.0025,
              detail=0.02, limit=900, picture=picture('bumper_front'))
# Its upper face, in the same part, seen from above without what overhangs it: from the brink back under the
# grille and the headlamps and along the wing. Its edge towards the face is rolled in under the face's, which has
# none there, so the two close without a seam's gap.
made += panel(Even(nose), seams, 'body_bumper_front', 'paint', 'top',
              ['bumper_crest', '-bumper_shelf', [(0.0, 1.78), (0.0, 1.90)]], mirror=True, detail=0.02, limit=260)
# The two intakes' backs: flat black panels behind the bumper's face, where the source has a mesh behind the plate
# and the slots between the bars (PLACED 5 and 8 cm behind the face: rays pass through both into the car).
for name, depth in (('intake_up', 0.080), ('intake_low', 0.045)):
    made += panel(Back(depth), seams, 'body_intake', 'black', FRONT_VIEW, [name, [(0.0, -0.27), (0.0, 0.0)]],
                  mirror=True, order=1, lowest=True, joins=False, limit=40)
class Fitted(Source):
    """A smooth surface fitted to another at some places in one view, the same on the car's two sides: a + b u² + c v
    + d v² + e u² v + f u⁴ + g u⁴ v, fitted once more without the places over 4 mm off it. The grille's bright frame is cast from
    it: the source's frame is lumpy, its slats are grown onto it, and cast from it the chrome came out crumpled."""

    def __init__(self, like, view, uv):
        uv = np.asarray(uv, float)
        h = like.mean_height(view, uv)
        keep = ~np.isnan(h)
        for _ in range(2):
            self.c = np.linalg.lstsq(self.terms(uv[keep]), h[keep], rcond=None)[0]
            keep &= np.abs(self.terms(uv) @ self.c - np.nan_to_num(h)) < 0.004
        self.view = view

    @staticmethod
    def terms(uv):
        u2, v = uv[:, 0] ** 2, uv[:, 1]
        return np.column_stack([np.ones(len(uv)), u2, v, v * v, u2 * v, u2 * u2, u2 * u2 * v])

    def mean_height(self, view, uv, side=1):
        assert view == self.view
        return self.terms(np.atleast_2d(np.asarray(uv, float))) @ self.c

    height = mean_height


# The grille: a bright frame, whose edge into the mesh goes 2 cm in, in black, the mesh as a flat black panel,
# and the black back behind the whole front face. The frame is cast from a smooth surface fitted to the source's
# frame: along its upper and lower bars (the lower short of its rounded outer corners), its ends and the bar down
# its middle. It stands 1.5-2 cm proud of the headlamps' surround, as on the car.
_frame = ([(x, y) for x in np.linspace(0.0, 0.33, 12) for y in (0.048, 0.056)]
          + [(x, y) for x in np.linspace(0.0, 0.36, 19) for y in (0.198, 0.206)]
          + [(x, y) for x in (0.0, 0.008, 0.362, 0.368, 0.374) for y in np.linspace(0.07, 0.195, 10)])
made += panel(Fitted(shell, FRONT_VIEW, _frame), seams, 'body_grille', 'chrome', FRONT_VIEW,
              ['grille_low', '-grille_end', '-grille_top', [(0.0, 0.225), (0.0, 0.03)]], mirror=True,
              openings=[['~grille_mesh']], sunk=0.02, joins=False, limit=160)
made += panel(whole, seams, 'body_grille', 'black', FRONT_VIEW, ['grille_mesh'], mirror=True, rolled=False,
              order=1, joins=False, limit=40)
made += panel(Back(0.0), seams, 'body_grille', 'black', FRONT_VIEW, ['face_back', [(0.0, 0.23), (0.0, -0.16)]],
              mirror=True, rolled=False, order=1, lowest=True, joins=False, limit=24)
# The headlamps, loose parts, seen from straight ahead: the black surround with a round hole for each lamp, and
# each lens as an even dome, nearly flush with the surround as the source's are, and clear ('lens'): the game draws it
# as its cover, over what is laid inside each lamp (further down), which is what is lit with the headlights. The surround is
# level in under the grille's frame, behind its chrome.
made += panel(Carried(shell, 0.386), seams, 'headlight', 'black', 'front', ['housing'], pair=True,
              openings=[['~head_inner'], ['~head_outer']], sunk=0.02, joins=False, limit=160)
for lens in ('head_inner', 'head_outer'):
    made += panel(shell, seams, 'headlight', 'lens', 'front', [lens], pair=True, rolled=False, order=2,
                  joins=False, limit=60)
# The indicators and the fog lamps in the front bumper, loose parts. An indicator is an amber lens with a dark one
# inside it, as the source's colours have it, with black sides down into its hole.
for colour, lens in (('dark', '~blinker_dark'), ('amber', '~blinker_amber')):
    made += panel(shell, seams, 'blinker', colour, FRONT_VIEW, [lens], pair=True, order=2, sunk=0.012,
                  joins=False, limit=24)
made += panel(shell, seams, 'foglight', 'reverse', FRONT_VIEW, ['~fog'], pair=True, order=2, sunk=0.012,
              joins=False, limit=24)
# The rear bumper, unrolled round its corner: one plain skin, as the car's is (Simon, 2026-12-03: even the bumper out,
# its holes may go). Its section is the source's own at the corner, where nothing is let into it (the exhaust's
# cut-out ends at 0.64); behind the car it has columns every 7.5 cm, round the corner every 4.
made += plain_bumper('body_bumper_rear', REAR_VIEW, 'rear_bumper_low', 'rear_shelf', 'arch_rear_low', (0.66, 0.76),
                     [*np.linspace(0, 0.45, 7), *np.linspace(0.45, 0.76, 9)[1:]], belts=(-0.02, -0.12), brow=0.04)


# Pieces that meet bare are brought together: the front wings' three along the flare's crest and the shelf's foot,
# and the tail lamps' fields. (Not the rear doors: where their crease's shelf runs out, its bare tip lies against the
# face's rolled edge, and brought together the two opened a slit.)
for _side in 'LR':
    for _name in ('body_wing', 'taillight'):
        knit(f'{_name}_{_side}')
joined(made)
# Where three or four panels meet, their rolled edges' ends are put in one place: the foot of the A-pillar (wing,
# scuttle, roof), the bonnet's rear corner (bonnet, wing, scuttle), the front door's lower front corner on the
# skirt, the roof's rear corner over the C-pillar (roof, rear door, rear wing) and the door's upper front corner
# at the mirror's foot (wing, front door, roof), where a hole of 3 cm was left between the three.
def on_top(x, z):
    return (x, float(shell.height('top', np.array([(x, z)]))[0]), z)


def on_side(z, y):
    return (float(shell.height('side', np.array([(z, y)]))[0]), y, z)


for point in (on_top(0.698, 0.643), on_top(0.694, 0.684), on_side(0.6175, -0.240), on_side(-1.06, 0.767)):
    met(made, point, reach=0.02)
met(made, on_side(0.612, 0.315), reach=0.03)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (mouldings, handles, wipers, plates), parts that stand free and are measured as sections
# (the mirrors, the roof spoiler's blade), the wheel, which is measured in its own way, and the car's underside.
# All of it but the mirrors and the blade is marked as standing off the source, and blender/cast_check.py measures
# only its mesh.
# The screens' glass lies lower than the panels round it, by the height of the moulding that sits on its edge
# against them; the source has glass and panels in one surface (cast.py's sunk()).
sunk(('body_screen', 'body_tailgate'))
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
    as car points in order round it. A part that stands free of the body (a mirror's housing) is a loop of its own
    in such a cut."""
    d = ((CAR - np.asarray(point, float)) @ np.asarray(normal, float))[source.tris]
    cut_by = (d.min(axis=1) < 0) & (d.max(axis=1) >= 0)
    place, ends = {}, {}
    for t, dd in zip(source.tris[cut_by], d[cut_by]):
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


# The roof spoiler, the game's loose part 'wing': the lip the roof runs on into behind its groove, as the source
# has it. It is a skin over sections along the car, each read off the source at one place across it: the foot of
# its ramp in the groove, four places back along it to 8 mm short of its rear face (seen from above), the upper
# and lower edges of its upright rear face (seen from behind; the lower edge is where one starts to see in under
# the lip, read off sections), and from there forwards under it to the rear screen, which runs up under the lip,
# where nothing is seen: the source's lip is hollow behind, and this one is closed there, in black. Its rear face
# is painted. Its foot runs on 15 cm forwards, 18 mm under the roof, and its ends out to the rear wings' upper edges
# over the C-pillars, where the lip slopes down into them, and 12 mm on under those: one saw into the car past both.
def section(x):
    low = float(np.interp(x, (0.0, 0.30, 0.48, 0.52, 0.55), (0.748, 0.743, 0.733, 0.733, 0.700)))
    end = -float(source.height('rear', np.array([(x, low + 0.01)]))[0])  # the rear face, which curves forwards outwards
    ramp = np.linspace(-1.352, end + 0.008, 5)
    up = source.height('top', np.column_stack([np.full(5, x), ramp]))
    foot = float(source.height('top', np.array([(x, -1.20)]))[0]) - 0.018
    back = -source.height('rear', np.array([(x, up[-1] - 0.012), (x, low + 0.006)]))
    return [(x, foot, -1.20)] + [(x, y, z) for y, z in zip(up, ramp)] + \
        [(x, up[-1] - 0.006, back[0]), (x, low, back[1]), (x, low + 0.004, -1.43)]


blade = [section(x) for x in (0.55, 0.535, 0.52, 0.50, 0.48, 0.40, 0.28, 0.14, 0.0)]
blade.insert(0, [(x + 0.012, y - 0.025, z) for x, y, z in blade[0]])
blade += [[(-x, y, z) for x, y, z in r] for r in blade[-2::-1]]
points, bands, ends = skinned(blender(np.concatenate(blade)).reshape(len(blade), -1, 3))
put('wing', None, points, {'paint': [f for band in bands[:7] for f in band] + ends,
                           'black': [f for band in bands[7:] for f in band]}, measured=True)

# The door mirrors, loose parts: each a skin over sections of the source from beside its foot out to its tip,
# every one a loop of its own in an upright cut along the car. The glass is the part of the skin that looks
# backwards inside the frame round the housing's rear face (12 mm wide): the same places in every ring, read off
# the ring in the housing's middle, so that its edge runs along the skin's own edges. The foot is a black block
# from the door's corner out to the first section.
STATIONS, FRAME = [], 0.012
housing = []
for x in (0.79, 0.80, 0.82, 0.85, 0.88, 0.91, 0.93, 0.945, 0.955):
    try:  # the source's housing is not a whole loop in every cut: its foot runs into the door, its tip is torn
        housing.append(ring((x, 0, 0), (1, 0, 0), (x - 0.01, 0.30, 0.34), (x + 0.01, 0.48, 0.54), 28))
        STATIONS.append(x)
    except AssertionError:
        print(f'mirror: no section at x = {x}')
tip = housing[-1].mean(axis=0) + 0.5 * (housing[-1] - housing[-1].mean(axis=0)) + (0.008, 0, 0)  # the rounded tip
housing, STATIONS = np.array(housing + [tip]), STATIONS + [STATIONS[-1] + 0.008]
print('mirror: sections at', STATIONS)
central = housing[len(STATIONS) // 2]
edge = np.roll(central, -1, axis=0) - central  # from each place in the ring to the next
rear = (np.abs(edge[:, 2]) < 0.5 * np.linalg.norm(edge, axis=1)) & (central[:, 2] < central[:, 2].mean())
PLACES = [j for j in range(len(central)) if rear[j] and min(central[j, 1], central[(j + 1) % len(central), 1]) > central[:, 1].min() + FRAME
          and max(central[j, 1], central[(j + 1) % len(central), 1]) < central[:, 1].max() - FRAME]
SPANS = [k for k in range(len(STATIONS) - 1) if STATIONS[k] >= STATIONS[0] + FRAME and STATIONS[k + 1] <= STATIONS[-1] - FRAME]
foot = housing[0].min(axis=0), housing[0].max(axis=0)
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(STATIONS), -1, 3))
    glass = [f for j in PLACES for k in SPANS for f in bands[j][2 * k:2 * k + 2]]
    paint = [f for j, band in enumerate(bands) for k in range(len(STATIONS) - 1) for f in band[2 * k:2 * k + 2]
             if j not in PLACES or k not in SPANS]
    put('mirror' + tag, None, points, {'paint': paint + ends, 'glass': glass}, measured=True)
    xs = sorted((side * 0.76, side * STATIONS[0]))
    put('mirror' + tag, 'black', *box(xs, (-foot[1][2] + 0.02, -foot[0][2] - 0.02), (foot[0][1] + 0.02, foot[1][1] - 0.03), top=True))

# A window's black moulding: 18 mm wide over the glass's edge, against the panel beside the glass and level with it
# (laid()'s `level`: a moulding is anchored on the sheet metal), its foot 7 mm on under that panel. (It lay on
# the panels, from 3 mm outside the glass and 4 mm proud of both.) The side windows' frames are black as well, as
# the car's are: their band goes on 28 mm over the frame round the glass, short of the roof's gutter.
MOULDING, FRAMED = ((-0.018, 0.007), 0.0), ((-0.018, 0.028), 0.0)
side_view = frame('side', 1)[1]
for side, tag in ((1, '_L'), (-1, '_R')):
    # The black frames round the side windows: a band over each glass's edge, against the door.
    for door, glass in (('body_door_front', 'front_glass'), ('body_door_rear', 'rear_glass'), ('body_door_rear', 'quarter_glass')):
        put(door + tag, 'black', *laid(tree, 'side', side_view(seams[glass])[0], *FRAMED, side, closed=True, level=0.010)[:2])
    # The black post between the doors' windows, on either door from its glass's band to the shut line, and the
    # bar between the rear door's glass and its quarter light.
    for door, strip in (('body_door_front', [(-0.4245, 0.36), (-0.4355, 0.47), (-0.4485, 0.60), (-0.4615, 0.735),
                                             (-0.410, 0.735), (-0.388, 0.60), (-0.367, 0.47), (-0.350, 0.36)]),
                        ('body_door_rear', [(-0.4755, 0.36), (-0.482, 0.47), (-0.498, 0.60), (-0.517, 0.735),
                                            (-0.4655, 0.735), (-0.4565, 0.60), (-0.4435, 0.47), (-0.4325, 0.36)]),
                        ('body_door_rear', [(-1.081, 0.384), (-1.082, 0.50), (-1.084, 0.62), (-1.090, 0.727),
                                            (-1.058, 0.727), (-1.058, 0.62), (-1.058, 0.50), (-1.058, 0.384)])):
        strip = np.array(strip)
        strip = frame('side', side)[0](strip, shell.mean_height('side', strip, side) + 0.008)
        put(door + tag, 'black', strip, solid(strip, [(0, 1, 6, 7), (1, 2, 5, 6), (2, 3, 4, 5)], strip.mean(axis=0) - (side, 0, 0)))
    # The door handles: a black bar where the source has each handle in its pocket.
    put('body_door_front' + tag, 'black', *laid(tree, 'side', [(-0.37, 0.2775), (-0.20, 0.2775)], (-0.025, 0.025), 0.010, side))
    put('body_door_rear' + tag, 'black', *laid(tree, 'side', [(-1.325, 0.305), (-1.16, 0.305)], (-0.025, 0.025), 0.010, side))
    # The indicator repeater on the wing, and the brake vent behind the flare's end: black, flush with the strip it opens in.
    put('body_wing' + tag, 'amber', *laid(tree, 'side', [(0.738, 0.1025), (0.783, 0.1025)], (-0.015, 0.015), 0.006, side))
    put('body_wing' + tag, 'black', *laid(tree, 'side', [(0.673, 0.04), (0.6715, 0.128)], (-0.006, 0.006), 0.001, side))
    # The small lamp at each end of the number plate's well, a loose part: a clear upright reversing lamp.
    put('reverse' + tag, 'reverse', *laid(tree, 'rear', [(side * 0.318, 0.195), (side * 0.318, 0.305)], (-0.017, 0.017), 0.006))
# The louvres in the bonnet: the field across its bulge (where the source has its ridges) and a small one ahead
# of it near each side, which the source lacks and the photographs have. Each is a black floor with bars in the
# car's colour across it, 13.5 mm apart: the slots between them read dark, as on the car.
# Laid on the left and mirrored, as the bonnet is; the field from the car's middle out.
for xs, zs, bars in (((0.0, 0.40), (1.392, 1.462), 5), ((0.48, 0.64), (1.468, 1.530), 5)):
    middle, half = sum(zs) / 2, (zs[1] - zs[0]) / 2
    louvres = [('black', laid(tree, 'top', [(xs[0], middle), (xs[1], middle)], (-half, half), 0.0015))]
    for z in middle + 0.0135 * (np.arange(bars) - (bars - 1) / 2):
        louvres.append(('paint', laid(tree, 'top', [(xs[0] + (0.005 if xs[0] else 0.0), z), (xs[1] - 0.005, z)],
                                      (-0.004, 0.004), 0.005)))
    for colour, (points, faces, _) in louvres:
        put('body_bonnet', colour, points, faces)
        put('body_bonnet', colour, points * [-1, 1, 1], [f[::-1] for f in faces])
# The tailgate's handle under the plate's well: a black bar.
put('body_tailgate', 'black', *laid(tree, 'rear', [(-0.07, 0.125), (0.07, 0.125)], (-0.03, 0.03), 0.006))

# The black round the windscreen: the same band over the glass's edge, whose line is the seal's outer edge, laid along
# the left half of the line, from the car's middle and back to it, and mirrored. The black field at its foot,
# where the wipers lie, is a wider band inside its lower edge.
top_view = frame('top', 1)[1]
line = top_view(seams['screen'])[0]
line = line[line[:, 0] > 1e-6]
points, faces, _ = laid(tree, 'top', np.vstack([(0.0, line[0][1]), line, (0.0, line[-1][1])]), *MOULDING, half=True,
                        level=0.006)
put('body_screen', 'black', points, faces)
put('body_screen', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
low = top_view(seams['screen_lower'])[0]
low = low[np.argsort(-low[:, 0])]
low = np.vstack([low[(low[:, 0] > 1e-6) & (low[:, 0] < 0.64)], (0.0, low[:, 1].max())])
points, faces, _ = laid(tree, 'top', low, (0.0, 0.05), 0.003, half=True)
put('body_screen', 'black', points, faces)
put('body_screen', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
# The black moulding round the rear screen: the same band, against the roof and the tailgate's frame, along its
# upper edge and down its side, laid as seen from above, and one along its lower edge, laid as the tailgate is
# seen there, from behind and above. Laid from above, the lower one was as wide again at the corners as at the
# car's middle, where the tailgate slopes less, and looked bowed from behind over a straight edge.
lines = [top_view(seams[n])[0] for n in ('gate_glass_top', 'gate_glass_side')]
lines[0] = lines[0][np.argsort(lines[0][:, 0])]  # the upper edge from the middle out
lines[1] = lines[1][::-1]  # the side from its upper corner down, past the lower one
line = np.vstack(lines)
line = line[line[:, 0] > 1e-6]
low = frame(GATE_VIEW, 1)[1](seams['gate_glass_low'])[0]
low = low[np.argsort(low[:, 0])]
across = np.linspace(0.615, 0.0, 42)  # the lower edge from the glass's corner to the middle (the seam has few points)
low = np.column_stack([across, np.interp(across, low[:, 0], low[:, 1])])
for view, path in (('top', np.vstack([(0.0, line[0][1]), line])), (GATE_VIEW, low)):
    points, faces, ends = laid(tree, view, path, *MOULDING, level=0.006)
    put('body_tailgate', 'black', points, faces, ends)
    put('body_tailgate', 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
# The trough across the scuttle under the bonnet's rear edge, black as the source's colours have it: a band 4 cm
# wide behind the bonnet's seam, out to where the seam turns forwards along the wing.
low = top_view(seams['bonnet_rear'])[0]
low = low[(low[:, 0] > 1e-6) & (low[:, 0] < 0.60)]
low = np.vstack([(0.0, low[np.argmin(low[:, 0]), 1]), low[np.argsort(low[:, 0])]])
points, faces, _ = laid(tree, 'top', low, (-0.046, -0.004), 0.002, half=True)
put('body_cowl', 'black', points, faces)
put('body_cowl', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
# The wipers, seen from above, PLACED on the glass along the windscreen's foot, 2 cm inside its drawn edge, as the
# source's lie (it has them as lumps that cannot be told apart): each a thin arm with a wider, lower blade along
# its outer three fifths.
for pivot, tip in (((0.55, 0.715), (0.08, 0.778)), ((0.0, 0.778), (-0.48, 0.735))):
    pivot, tip = np.array(pivot), np.array(tip)
    put('wipers', 'black', *laid(tree, 'top', [pivot, tip], (-0.007, 0.007), 0.03))
    put('wipers', 'black', *laid(tree, 'top', [pivot + 0.4 * (tip - pivot), tip], (-0.014, 0.014), 0.022))
# The gap over each bumper's upper face, under the lower edge of the panel over it (on the source an open slit along
# the wings): a black wall behind it, from under the upper face to just behind the panel's edge (higher, it came
# out through the widened arch). Along the flanks it stands 8 mm inside the wing's surface; the rear one runs on
# across the car, 6 mm inside the tailgate's and the tail lamps' foot, where one saw in over the bumper from behind.
for name, part, low, high, across in (('bumper_shelf', 'body_bumper_front', 0.015, 0.040, False),
                                      ('rear_shelf', 'body_bumper_rear', 0.050, 0.075, True)):
    edge = seams[name][seams[name][:, 0] > (0.0 if across else 0.69)]
    edge = edge[np.argsort(edge[:, 1])] if not across else edge[np.argsort(edge[:, 0] - edge[:, 1])]
    flank = (edge[:, 0] > 0.69)[:, None]
    edge = edge + np.where(flank, [-0.012, 0, 0], [0, -0.006, 0])
    if across:
        edge = np.vstack([edge[:1] * [0, 1, 1], edge])  # from the car's middle
    for side in (1, -1):
        points = np.vstack([edge * [side, 1, 0] + [0, 0, y] for y in (low, high)])
        n = len(edge)
        put(part, 'black', points, solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], points.mean(axis=0) * [0, 1, 1]))
# The grille in the lower intake in the front bumper, painted as the car's: two bars across it just behind the
# bumper's face, from end to end as the photographs have them (the source's stop at the posts), a post halfway out
# and one at the end of the plate's intake over it, and one in the middle between the two bars.
for y in (-0.181, -0.218):
    put('body_bumper_front', 'paint', *box((-0.428, 0.428), (-1.768, -1.745), (y - 0.008, y + 0.008), top=True))
for side in (1, -1):
    for xs in ((0.16, 0.17), (0.325, 0.337)):
        put('body_bumper_front', 'paint', *box(sorted((side * xs[0], side * xs[1])), (-1.768, -1.745), (-0.240, -0.165)))
put('body_bumper_front', 'paint', *box((-0.005, 0.005), (-1.768, -1.745), (-0.211, -0.188)))
# The number plates, loose parts: blank plates (no text: the car is fictional), the front one where the source has
# it, in front of the upper intake, and the rear one in its well in the tailgate.
for name, view, at, half, end in (('plate_rear', 'rear', (0.0, 0.2495), 0.26, -1), ('plate_front', 'front', (0.0, -0.075), 0.26, 1)):
    if end > 0:  # where the source's plate is
        depth = float(np.nanmax(source.height(view, np.array([(x, at[1]) for x in (-0.12, 0.0, 0.12)]))))
    else:  # on the well's floor as cast
        depth = max(-end * tree.ray_cast(Vector((x, end * -3, at[1])), Vector((0, end, 0)))[0].y for x in (-0.12, 0.0, 0.12))
    corners = blender([(x, y, end * (depth + out)) for out in (-0.02, 0.006) for x in (-half, half) for y in (at[1] - 0.05, at[1] + 0.05)])
    faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
    put(name, 'plate', corners, solid(corners, faces, corners.mean(axis=0)))

# The wheel: the left front one, as the game takes it. The source's front wheels are steered, so the wheel is
# measured on the left rear one. WHEEL and REAR are the front and rear wheels' middles as the wheel houses are hung
# on them. HUB is the rear wheel's true middle, read off the source's colour maps: the tyre's outer face at x =
# 0.871 and its tread 0.296 m round the axle, the rim's edge at about 0.205. The wheel is built in that size, the
# tyre as a section (radius, x) turned round the axle from bead to bead, and then brought to the radius the game's physics has, 0.30 m. FRONT and BACK are where the physics puts the
# wheels: on the track it has, with the tyres on the ground the source's stand on.
WHEEL, REAR, HUB, BEAD, TREAD, RADIUS = (0.75, -0.20, 1.066), (0.76, -0.20, -1.414), (0.761, -0.219, -1.414), 0.205, 0.296, 0.30
FRONT, BACK = (0.69, -0.519 + RADIUS, 1.066), (0.70, -0.519 + RADIUS, -1.414)
TYRE = [(BEAD, -0.108, 'rubber'), *tyre_section([(0.241, 0.11)], TREAD),  # the Sora II's shoulder (blender/cast_tyre.py)
        (BEAD, 0.108, 'white'), (BEAD - 0.004, 0.108, None)]  # the last band only gives the wheel the rim's colour
TYRE = [(r, HUB[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(HUB)[0], TYRE_STEPS))
tyre_cuts(put, blender, HUB, 0.11, TREAD)

# The car's underside, laid out for four-wheel drive with the engine across the car ahead of the front axle: a flat
# black floor 6 cm above the skirts' lower edge; over each wheel half a barrel, from a wall at |x| = 0.45 out to
# 0.74, which is inside the wings everywhere (the arches' lips reach in to it with their deep edges); under the floor the engine with the gearbox beside it, a cross member, a
# propeller shaft down the middle to the rear differential, drive shafts to all four hubs, lower arms, a fuel tank
# ahead of the rear axle and the exhaust down the left side to a silencer behind the left rear wheel. Nothing hangs
# lower than LOWEST, just above the skirts' lower edge, so none of it shows under the car from the side. It is
# closed all round, so that nobody sees in under the car or through it: the floor's ends reach out to the bumpers'
# lower edges, its sides down to the skirts', and the skirts' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.265, -0.305, 0.375, 0.45, 0.74
END = HOUSE * np.cos(np.radians(15))  # from an axle to where its barrel ends, level with the floor
AHEAD, BEHIND, BETWEEN = WHEEL[2] + END, REAR[2] - END, (WHEEL[2] - END, REAR[2] + END)


def facing_down(points, faces):
    """Triangles all wound the one way, the way that makes the first of them face down: a fan or a twisted quad
    has triangles on edge, which solid() would turn each for itself."""
    first = solid(points, faces[:1], points.mean(axis=0) + (0, 0, 1))[0]
    return faces if tuple(first) == tuple(faces[0]) else [f[::-1] for f in faces]


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, facing_down(points, [(0, k, k + 1) for k in range(1, len(points) - 1)]))


def apron(name, view, z, side):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out to the bumper's lower
    seam and back along the end of the wheel house. The seam's own points lie on the source, which has nothing
    whole under a bumper's lip, so the edge is put on the bumper as cast: at the seam's places in the bumper's
    view, as deep as the panel is 8 mm above them."""
    lift, flat, facing = frame(view, 1)
    uv = flat(seams[name])[0]
    uv = uv[uv[:, 0] > 0]
    uv = uv[np.argsort(uv[:, 0])]
    above = uv + (0, 0.008)
    hits = [tree.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(above, 3), facing(above))]
    deep = np.array([np.nan if x is None else flat(np.array([x]))[1][0] for x in hits])
    deep = np.interp(np.arange(len(deep)), np.nonzero(~np.isnan(deep))[0], deep[~np.isnan(deep)])
    edge = lift(uv, deep - 0.004)
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) * [side, 1, 1]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    put('body_floor', 'black', points, facing_down(points, fan))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
for side in (1, -1):
    apron('bumper_low', FRONT_VIEW, AHEAD, side)
    apron('rear_bumper_low', REAR_VIEW, BEHIND, side)
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the skirt's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    low = seams['skirt_low']
    low = low[(low[:, 1] > -0.70) & (low[:, 1] < 1.04)]  # without its ends, which run on past the skirt's
    low = low[np.argsort(-low[:, 1])]  # Blender's Y is -z: from the rear forwards
    zs = np.linspace(*BETWEEN, 7)
    xs = np.interp(-zs, low[:, 1][::-1], low[:, 0][::-1]) - 0.004
    ys = np.interp(-zs, low[:, 1][::-1], low[:, 2][::-1]) + 0.001
    for k in range(6):
        plate([(side * 0.74, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]),
               (side * xs[k + 1], ys[k + 1], zs[k + 1]), (side * 0.74, FLOOR, zs[k + 1])])
    for k, wheel in ((0, WHEEL), (6, REAR)):
        points = blender([(side * 0.74, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k], FLOOR, zs[k])])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2)], blender((side * 0.76, FLOOR, 2 * zs[k] - wheel[2]))[0]))
    for _, y, z in (WHEEL, REAR):
        turn = np.radians(np.linspace(-15, 195, 13))
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.34, 0.20), (LOWEST, FLOOR), (1.12, 1.46)),  # the engine, across the car
                           ('chrome', (0.205, 0.42), (-0.30, FLOOR), (1.13, 1.42)),  # gearbox and front differential
                           ('dark', (-0.50, 0.50), (-0.30, FLOOR), (0.86, 0.92)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.30, FLOOR), (-1.52, -1.32)),  # rear differential
                           ('dark', (-0.40, 0.16), (-0.30, FLOOR), (-1.18, -0.78)),  # fuel tank
                           ('dark', (0.22, 0.40), (LOWEST, FLOOR), (-0.60, 0.00))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.275
RODS = [('dark', 0.025, 8, (0.0, -0.28, 1.12), (0.0, -0.28, -1.32)),  # propeller shaft
        ('chrome', 0.028, 8, (0.31, PIPE, 1.12), (0.31, PIPE, 0.00)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.028, 8, (0.31, PIPE, -0.60), (0.31, PIPE, -1.24)),  # past the tank
        ('chrome', 0.028, 8, (0.31, PIPE, -1.24), (0.31, PIPE, -1.82))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 8, (side * 0.20, -0.28, WHEEL[2]), (side * 0.60, FRONT[1], WHEEL[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.28, 0.89), (side * 0.62, -0.27, 1.04)),  # front lower arm
             ('dark', 0.02, 8, (side * 0.11, -0.28, REAR[2]), (side * 0.60, BACK[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.28, -1.18), (side * 0.62, -0.27, -1.40))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and one wide tail pipe that
# comes out under the rear bumper's cut-out at its left corner, with a black bore.
EXHAUST = (0.55, -0.218)
# A shallow oval silencer with inset end plates behind the left rear wheel.
def silencer():
    count = 16
    sections = [(1.79, .84), (1.805, 1), (1.92, 1), (1.94, .84)]
    points = [(.43 + .18 * r * np.cos(t), y, -.242 + .046 * r * np.sin(t))
              for y, r in sections for t in np.arange(count) * (2 * np.pi / count)]
    end = len(points) - count
    points.extend([(.43, y, -.242) for y in (sections[0][0], sections[-1][0])])
    faces = []
    sharp = []
    for i in range(count):
        j = (i + 1) % count
        for k in range(len(sections) - 1):
            a, b = k * count + i, k * count + j
            faces.extend([(a, a + count, b), (b, a + count, b + count)])
        faces.extend([(end + count, i, j), (end + count + 1, end + j, end + i)])
        sharp.extend([(i, j), (end + i, end + j)])
    put('exhaust', 'dark', points, faces, sharp)


silencer()


def outlet():
    # The oval rolls into a dark bore. Keep complete rings at the lip: the game
    # averages the last 20 mm of vertices to locate the flame and career tips.
    count = 24
    angle = np.arange(count) * (2 * np.pi / count)
    sections = [(1.925, .052, .034), (2.052, .052, .034), (2.056, .050, .032),
                (2.054, .047, .029), (1.958, .047, .029)]
    points = [(EXHAUST[0] + w*np.cos(t), y, EXHAUST[1] + h*np.sin(t))
              for y, w, h in sections for t in angle]
    centre = len(points)
    points.append((EXHAUST[0], sections[-1][0], EXHAUST[1]))
    faces = {'chrome': [], 'black': []}
    for i in range(count):
        j = (i+1) % count
        for k in range(len(sections)-1):
            a, b = k*count+i, k*count+j
            faces['chrome' if k < 3 else 'black'].extend([(a, a+count, b), (b, a+count, b+count)])
        faces['black'].append((centre, centre-count+j, centre-count+i))
    put('exhaust', None, points, faces)


outlet()

# What is inside each of the four headlamps (blender/cast_lamp.py): a black housing, a bezel with a chrome ring, a reflector
# bowl that lights with the headlights and a shield on the bulb. Each lens is a field of the left lamp's lens faces (faces
# that share a point), measured as a plane fitted to its points and an outline of its own edge; the rim stands just behind
# its farthest-back point. The right lamp is the left's mirror image.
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
innards = []
for first in sorted({field_of(f[0]) for f in glass}):
    field = [f for f in glass if field_of(f[0]) == first]
    points = head_points[sorted({i for f in field for i in f})]
    mid = points.mean(axis=0)
    aim = np.linalg.svd(points - mid)[2][2]
    aim = aim if aim[1] < 0 else -aim  # the way the lens faces, forwards (Blender's -y)
    behind = ((points - mid) @ aim).min() - 0.003
    line = head_points[cast_lamp.edge(field)]
    mid = cast_lamp.middle(line, mid, aim, (0, 0, 1))
    shape = cast_lamp.outline(line, mid, aim, (0, 0, 1))
    shield = 0.2 * np.ptp(line, axis=0).max() / 2
    innards.append(cast_lamp.together(
        cast_lamp.unit(mid, aim, (0, 0, 1), None, [(1.0, behind, 'black'), (1.0, behind - 0.06, 'black'), (0.0, behind - 0.06, 'black')],
                       outline=shape),
        cast_lamp.unit(mid, aim, (0, 0, 1), None,
                       [(1.0, behind, 'black'), (0.95, behind, 'chrome'), (0.90, behind, 'dark'), (0.88, behind - 0.010, 'lamp'),
                        (0.5, behind - 0.040, 'lamp'), (0.0, behind - 0.046, 'lamp')], outline=shape),
        cast_lamp.unit(mid, aim, (0, 0, 1), (shield, shield),
                       [(1.0, behind - 0.030, 'chrome'), (0.78, behind - 0.036, 'lamp'), (0.0, behind - 0.036, 'lamp')]),
    ))
innards = cast_lamp.together(*innards)
put('headlight_L', None, *innards)
put('headlight_R', None, innards[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in innards[1].items()})
# The brake, behind the spokes, as parts of their own (blender/brakes.py): 'disc', which the game spins with the
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). A rally car has the largest from the
# start (BUILT_IN in src/career/career.ts): a slotted and drilled 334 mm disc and a long red caliper. DEEP is where
# the rim tool measured the source's disc. The caliper is behind the front axle, where the source has its lump.
DEEP = 0.003
BRAKE = lay_brakes(put, blender, HUB, DEEP, 0.165, 0.165, 178, 'works', front=0.048)

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'wipers', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle.
for name, middle in (('wheel', HUB), ('exhaust', (EXHAUST[0], -0.27, -1.93))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'foglight_L',
             'foglight_R', 'reverse_L', 'reverse_R', 'wipers', 'mirror_L', 'mirror_R', 'wing', 'plate_front',
             'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# Scale the tyre first. The lattice rim is dimensioned at the finished size.
wheel = bpy.data.objects['wheel']
wheel.data.transform(Matrix.Scale(RADIUS / TREAD, 4))
wheel.location = Vector(blender(FRONT)[0])
build_rim(backing=(BEAD, TYRE[0][1] - HUB[0], DEEP, 1000 * RADIUS / TREAD))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    copy = bpy.data.objects.new('wheel_ref', wheel.data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
place_brakes(blender, BRAKE, HUB, bpy.data.objects['wheel'], RADIUS / TREAD)
delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))
bpy.data.objects['body_bumper_rear']['lopsided'] = 1  # cut out round the exhaust, on one side only
bpy.data.objects['body_tailgate']['lopsided'] = 1  # the same surface on both sides (within 1.4 mm), its triangles laid differently
shown = reference(source)
bpy.ops.wm.save_as_mainfile(filepath=args[1])
if GAME:  # the car's own file: without the source, which stays out of the repository
    refine()
    rebuild_wings()
    door_handles()
    door_mirrors()
    rebuild_bonnet()
    rebuild_rear()
    bpy.context.view_layer.update()
    fit_headlights()
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
