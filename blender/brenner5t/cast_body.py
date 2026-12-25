"""
Builds the Brenner 5T Coupé as cast panels from its high-resolution source, into a new file: the whole car. Every
panel of the body, the glass, the bumpers, the grille and the lamps are cast from the source along measured seams
(see blender/cast.py for the method, and blender/ljung1600/cast_body.py and blender/soraTurbo/cast_body.py, the
recipes this one is written after); the small details, the mirrors, the wheel and the underside are plain or
sectioned shapes laid on or hung under them, at the end of this file.

    blender -b --factory-startup -P blender/brenner5t/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/brenner5t/brenner5t.blend source.blend 2.3149 0 0.2049 0.2040 set

The last line sets the frame by hand (`set`): this source (3 million triangles, without a texture) is the car's
second, of other proportions than the first, which the model before this one was cast from and lay 2.4 cm from it
(median). The scale gives the car its real length, 4.40 m bumper to bumper (asked for 2026-12-04); the shift puts
the tyres' lower edge at y = -0.53, the car's middle on x = 0 and the front axle 42 % of the wheelbase ahead of
the origin. Measured that way (blender/cast_wheel.py) the source's wheels have their middles at z = 1.035 and
-1.430, a wheelbase of 2.465 m, which the physics in src/physics/params.ts follows, with the body's box and
shape. Its wheels are 0.636 m across and their middles 0.769 m from the car's middle; the physics has them so
too (asked for).

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. With a sheets folder, a map of what each of the larger panels' surfaces
leaves of the source is drawn there (blender/cast.py's fitted()). Check the result with blender/cast_check.py and
render it with blender/cast_review.py. To move a seam, change its points here and build again: both panels along
it follow.

With --game the car is also saved as brenner5t.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The first model was a reduced copy of an earlier source's own mesh,
recoloured and split by a script that is gone with it; it is in the repository's history.

How the seams were found is said at each. "Followed" means with blender/cast_follow.py (the lowest point of the
height's short waves on lines across the seam, or for a brink the place the height steps most), on the mean of the
car's two sides. This source's shut lines are 0.1-0.2 mm deep after smoothing, so they are followed in narrow
ranges read off maps (blender/cast_map.py). Some are PLACED and say so: lines the source does not have.

The source has no colours: they follow photographs of the car. The bonnet's nose and the spoiler, which stands above the boot
lid, are painted, the headlamp's lens is clear all the way round the corner and the indicator sits in the
bumper beside a clear lamp, the panel between the tail lamps is black with the number plate in its recess and the
lamps at its ends are smoked, with one red field that is lit and the reversing lamp over it, the window frames, the door handles and the mirrors
are black, and a thin black line runs along the flank.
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
from antennas import fit_antennas  # noqa: E402
from rear_wipers import fit_rear_wiper  # noqa: E402
from front_wipers import fit_front_wipers  # noqa: E402
from cast import (CHUNKS, Source, banded, box, built, chained, collection, crossing, joined, laid, met, panel,  # noqa: E402
                  reference, rested, rod, seam, skinned, solid, sunk, turned)
import cast_lamp  # noqa: E402
from door_handles import Door  # noqa: E402
from wipers import parked_wipers  # noqa: E402
from cast_part import delivered  # noqa: E402
from patch import frame, load  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from rim import replace as rim  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the rounded shoulder and the top beside the bonnet are all seen. The axis lies under the bumper's upper edge.
WING_VIEW = ('wrap', 0.60, 0.03, 0.24)
# The view the lamps and the grille are seen in: unrolled round the car's front corner. The front face bows 9 cm
# from the car's middle to the lamps' ends, so the guide lies 5 cm inside it there and 15 cm at the middle.
FRONT_VIEW = ('round', 0.62, 1.76, 0.16, 1)
# The same for the front bumper, which stands 9 cm further out.
BUMPER_VIEW = ('round', 0.66, 1.82, 0.16, 1)
# The view the rear end is seen in: unrolled round the car's rear corner, car (the way round a guide line seen from
# above, from the car's middle out along the rear face, round the corner and forwards along the flank; y). The
# tail lamps and the panel under them are cast in it.
REAR_VIEW = ('round', 0.62, 2.22, 0.18, -1)
# The same for the rear bumper, which stands 7 cm further out.
REAR_BUMPER_VIEW = ('round', 0.64, 2.26, 0.18, -1)
# The view the quarter panels are seen in: from the side, tipped 30 degrees up and turned 40 degrees towards the
# rear. A quarter panel has a flank, a shoulder, a C-pillar and a part round the corner on the rear face, and this
# is the one direction all four are seen from.
QUARTER_VIEW = ('tilt', 30, 40)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). Every seam is the mean of the source's two sides.
# No seam runs on below the body's lower edge (y = -0.285) or into a wheel's opening: seen from the side the source
# there is the car's inside or a tyre, far behind the panels, and the line comes back somewhere else in another
# view.
MEASURED = {
    # The door's front shut line, 0.1-0.2 mm deep, followed from the skirt up to the belt. Under the sill's line it
    # is the skirt's end, run on straight; the last points run it on past the belt.
    'door_front': ('side', [(0.540, -0.272), (0.540, -0.24), (0.540, -0.19), (0.541, -0.15), (0.548, -0.11),
                            (0.5545, -0.07), (0.5565, -0.03), (0.562, 0.01), (0.5625, 0.05), (0.562, 0.09),
                            (0.562, 0.13), (0.5605, 0.17), (0.557, 0.21), (0.5505, 0.25), (0.5445, 0.29),
                            (0.5365, 0.33), (0.5245, 0.37), (0.512, 0.41), (0.505, 0.435)]),
    # The door's rear shut line, under 0.1 mm deep but in the same place from line to line, as the front one.
    'door_rear': ('side', [(-0.519, -0.272), (-0.519, -0.24), (-0.519, -0.19), (-0.533, -0.15), (-0.5375, -0.11),
                           (-0.5495, -0.07), (-0.555, -0.03), (-0.56, 0.01), (-0.562, 0.05), (-0.5655, 0.09),
                           (-0.568, 0.13), (-0.5715, 0.17), (-0.5755, 0.21), (-0.5785, 0.25), (-0.579, 0.29),
                           (-0.577, 0.33), (-0.5745, 0.37), (-0.572, 0.41), (-0.571, 0.44)]),
    # The gap between the door and the skirt under it, 0.6-1.7 mm deep and level, followed. The first and last
    # points run it on past the door's shut lines.
    'sill': ('side', [(-0.58, -0.2005), (-0.52, -0.2005), (-0.436, -0.2015), (-0.352, -0.2015), (-0.268, -0.2035),
                      (-0.184, -0.2025), (-0.10, -0.202), (-0.016, -0.203), (0.068, -0.203), (0.152, -0.204),
                      (0.236, -0.204), (0.32, -0.204), (0.404, -0.2045), (0.488, -0.206), (0.60, -0.206)]),
    # The belt: the brink at the doors' and the quarter panels' upper edge, where the surface steps 25 mm in to the
    # side glass. Followed as the place the height drops most, from behind the quarter window forwards; under the
    # mirror (z > 0.2) it runs on straight.
    'belt': ('side', [(-1.70, 0.428), (-1.60, 0.4265), (-1.52, 0.4265), (-1.44, 0.4255), (-1.36, 0.4235),
                      (-1.28, 0.4225), (-1.20, 0.422), (-1.12, 0.4205), (-1.04, 0.4195), (-0.96, 0.4185),
                      (-0.88, 0.418), (-0.80, 0.416), (-0.72, 0.4155), (-0.64, 0.414), (-0.56, 0.4125),
                      (-0.48, 0.411), (-0.40, 0.4095), (-0.32, 0.409), (-0.24, 0.4085), (-0.16, 0.4075),
                      (-0.08, 0.4065), (0.0, 0.405), (0.08, 0.404), (0.16, 0.4025), (0.24, 0.4015), (0.32, 0.4005),
                      (0.40, 0.3995), (0.48, 0.3985), (0.56, 0.3975)]),
    # The bonnet's shut line on the wing's top, a groove up to 3 mm deep behind z = 1.35 (followed) and faint ahead
    # of it (read off a map at half a millimetre a pixel), from the windscreen's corner to the bonnet's front edge.
    # It ends 4 mm short of the brink there: run on past it, its last 4 cm lay up to 5 cm too low (a line's height
    # is evened out along it), and the bonnet's and the wing's corners with it.
    'bonnet_side': ('top', [(0.722, 0.495), (0.7215, 0.56), (0.721, 0.62), (0.720, 0.70), (0.719, 0.80),
                            (0.718, 0.90), (0.720, 1.00), (0.7205, 1.10), (0.7195, 1.20), (0.7195, 1.30),
                            (0.719, 1.40), (0.718, 1.50), (0.717, 1.60), (0.716, 1.70), (0.7155, 1.80),
                            (0.7155, 1.8118)]),
    # The bonnet's rear edge: PLACED 2 cm ahead of the wipers. The source's surface runs on level from the
    # scuttle under the wipers into the bonnet, with a faint line under the blades, where a seam's height is the
    # wipers'. The last points run it on past the side's line.
    'bonnet_rear': ('top', [(-0.02, 0.703), (0.0, 0.703), (0.30, 0.703), (0.475, 0.702), (0.56, 0.692),
                            (0.64, 0.668), (0.70, 0.632), (0.76, 0.595)]),
    # The bonnet's front edge: the brink over the front face (a drop of 8-19 cm), followed; beside the badge's
    # place (x < 0.18) it runs on even. The bonnet ends 4 mm behind it and its edge goes down the lip under it.
    'bonnet_front': ('top', [(-0.02, 1.917), (0.0, 1.917), (0.10, 1.914), (0.18, 1.909), (0.22, 1.9065),
                             (0.26, 1.9025), (0.30, 1.899), (0.34, 1.895), (0.38, 1.8905), (0.42, 1.8845),
                             (0.46, 1.8785), (0.50, 1.8715), (0.54, 1.8645), (0.58, 1.856), (0.62, 1.845),
                             (0.66, 1.833), (0.70, 1.818), (0.74, 1.800)]),
    # The wing's front edge on its top: 4 mm behind the same brink, from the bonnet's shut line out to the corner
    # over the lamp's rear end (read off heights seen from above, a centimetre apart). It stops there: further
    # round, a point seen from above lies down the flank. The wing's top ends on it, and the lip under it, down to
    # the lens, is laid between it and the lens's upper edge, further down this file. (Read off a map the line lay
    # up to 14 mm behind the brink, and the wing's nose was that much short; on the brink itself its end fell
    # off it, and the lip's end stood out as a spike.)
    'wing_nose': ('top', [(0.7155, 1.8118), (0.72, 1.8115), (0.74, 1.801), (0.75, 1.798), (0.76, 1.791),
                          (0.768, 1.784)]),
    # The wing's rear upper edge round the foot of the A-pillar, from the top of the door's shut line in to the
    # bonnet's: read off a map from above at half a millimetre a pixel.
    'pillar_foot': ('top', [(0.815, 0.498), (0.80, 0.504), (0.775, 0.510), (0.75, 0.516), (0.735, 0.520),
                            (0.712, 0.527)]),
    # The wing's front edge: 6 mm behind the rear end of the headlamp's lens on the flank (a groove 3-6 mm deep,
    # followed, at the foot of the step into the lamp's pocket), from under the bumper's seam up to the lens's
    # upper corner. On the groove itself the line lies on the lens, 10 cm deep, and comes back elsewhere. It
    # starts on the lens's lower edge and ends on the brink over the lamp, where the wing's nose ends.
    'wing_front': ('side', [(1.7605, 0.052), (1.7605, 0.066), (1.761, 0.08), (1.763, 0.116), (1.765, 0.152),
                            (1.768, 0.188), (1.770, 0.215), (1.772, 0.235), (1.772, 0.247)]),
    # The seam between the wing and the front bumper on the flank, at the foot of the step the bumper stands
    # 16 mm out in, followed from the arch's lip forwards to 9 cm short of the lens. From there on the bumper and
    # the wing part, with a notch 2 cm high between them that deepens to 8 cm under the lamp: the wing's lower
    # edge runs on along the notch's upper brink to the lens (read off heights seen from the side, half a
    # centimetre apart), and the bumper's is its own brink, further down this list.
    'wing_bumper': ('side', [(1.272, 0.052), (1.30, 0.0515), (1.34, 0.0505), (1.378, 0.048), (1.416, 0.048),
                             (1.454, 0.0465), (1.492, 0.0455), (1.53, 0.045), (1.568, 0.0445), (1.606, 0.043),
                             (1.644, 0.0425), (1.67, 0.0445)]),
    'wing_low': ('side', [(1.67, 0.0445), (1.69, 0.048), (1.71, 0.0505), (1.74, 0.0515), (1.7605, 0.052)]),
    # The front arch's opening: the crest of its lip, from blender/cast_wheel.py, from the bumper's seam over the
    # wheel and down behind it to the wing's lower edge; and the bumper's part of it below that seam, in two
    # lines, the chin's and the face's, which meet where the hollow over the chin ends on the lip.
    'arch_front': ('side', [(1.272, 0.052), (1.265, 0.058), (1.227, 0.087), (1.185, 0.110), (1.140, 0.127),
                            (1.095, 0.139), (1.047, 0.146), (0.999, 0.148), (0.950, 0.146), (0.900, 0.138),
                            (0.850, 0.123), (0.804, 0.099), (0.762, 0.067), (0.727, 0.027), (0.697, -0.017),
                            (0.672, -0.065), (0.655, -0.116), (0.643, -0.169), (0.637, -0.225), (0.636, -0.255),
                            (0.636, -0.272)]),
    'arch_front_chin': ('side', [(1.4095, -0.28), (1.409, -0.268), (1.408, -0.249), (1.4063, -0.238)]),
    'arch_front_low': ('side', [(1.4063, -0.238), (1.400, -0.197), (1.387, -0.147), (1.371, -0.101),
                                (1.352, -0.056), (1.328, -0.014), (1.298, 0.024), (1.272, 0.052)]),
    # The lower edge of the wings, the skirts and the quarter panels, 15 mm above the body's lower edge, which
    # rolls in under the car. PLACED, not measured.
    'body_low': ('side', [(-1.082, -0.268), (-0.60, -0.268), (0.0, -0.268), (0.642, -0.268)]),
    # The side windows' glass. The door's: along the belt, 6 mm over its brink (the glass comes out of the step
    # there); up its front edge, a groove 0.5-8 mm deep (followed; behind the mirror it runs on straight to the
    # belt); back along its upper edge, a groove 1-4 mm deep; and down the front edge of the post behind the door,
    # which stands 17 mm proud of the glass (followed as a brink).
    'door_glass': ('side', [(-0.512, 0.4175), (-0.40, 0.4155), (-0.24, 0.4145), (-0.08, 0.4125), (0.08, 0.410),
                            (0.24, 0.4075), (0.36, 0.406), (0.425, 0.4055), (0.372, 0.46), (0.317, 0.50),
                            (0.262, 0.54), (0.216, 0.58), (0.1505, 0.62), (0.0915, 0.66), (0.027, 0.70),
                            (-0.018, 0.74), (-0.060, 0.774), (-0.10, 0.7945), (-0.18, 0.8055), (-0.26, 0.8095),
                            (-0.34, 0.8155), (-0.42, 0.816), (-0.50, 0.8175), (-0.580, 0.817), (-0.5725, 0.75),
                            (-0.5605, 0.69), (-0.549, 0.63), (-0.5375, 0.57), (-0.5255, 0.51), (-0.5155, 0.45),
                            (-0.512, 0.4175)], True),
    # The quarter window's: the rear edge of that post (a brink, followed), its upper edge (a groove 2 mm deep), its
    # rear edge down the C-pillar (a brink of 1-5 mm, followed) and the belt.
    'quarter_glass': ('side', [(-0.636, 0.4205), (-0.637, 0.45), (-0.638, 0.51), (-0.6435, 0.57), (-0.6505, 0.63),
                               (-0.656, 0.69), (-0.6605, 0.75), (-0.666, 0.817), (-0.70, 0.820), (-0.78, 0.8185),
                               (-0.86, 0.817), (-0.94, 0.8155), (-1.02, 0.816), (-1.10, 0.8135), (-1.16, 0.806),
                               (-1.18, 0.80), (-1.215, 0.76), (-1.2565, 0.72), (-1.292, 0.68), (-1.3525, 0.64),
                               (-1.395, 0.60), (-1.4515, 0.56), (-1.4995, 0.52), (-1.542, 0.48), (-1.572, 0.45),
                               (-1.585, 0.433), (-1.50, 0.432), (-1.36, 0.4295), (-1.20, 0.428), (-1.04, 0.4255),
                               (-0.88, 0.424), (-0.72, 0.4215), (-0.636, 0.4205)], True),
    # The two edges of the black post between the side windows, run on past the belt and the roof's edge, and the
    # quarter window's rear edge up the C-pillar, run on past the belt: the same lines as the glass has.
    'post_front': ('side', [(-0.509, 0.39), (-0.5155, 0.45), (-0.5255, 0.51), (-0.5375, 0.57), (-0.549, 0.63),
                            (-0.5605, 0.69), (-0.5725, 0.75), (-0.582, 0.80), (-0.588, 0.835)]),
    'post_rear': ('side', [(-0.636, 0.39), (-0.637, 0.45), (-0.638, 0.51), (-0.6435, 0.57), (-0.6505, 0.63),
                           (-0.656, 0.69), (-0.6605, 0.75), (-0.665, 0.80), (-0.668, 0.835)]),
    'cpillar_glass': ('side', [(-1.61, 0.405), (-1.572, 0.45), (-1.542, 0.48), (-1.4995, 0.52), (-1.4515, 0.56),
                               (-1.395, 0.60), (-1.3525, 0.64), (-1.292, 0.68), (-1.2565, 0.72), (-1.215, 0.76),
                               (-1.18, 0.80)]),
    # The roof's edge over the side windows: the groove along the glass's upper edge, 1-4 mm deep, followed seen
    # from the side, from the top of the A-pillar back to the quarter window's upper rear corner. The roof ends on
    # it with a black edge rolled in, which is the window frame.
    'cant_rail': ('side', [(-0.02, 0.776), (-0.06, 0.789), (-0.10, 0.7985), (-0.18, 0.8095), (-0.26, 0.8135),
                           (-0.34, 0.8195), (-0.42, 0.820), (-0.50, 0.8215), (-0.60, 0.822), (-0.70, 0.824),
                           (-0.78, 0.8225), (-0.86, 0.821), (-0.94, 0.8195), (-1.02, 0.820), (-1.10, 0.8175),
                           (-1.16, 0.810), (-1.18, 0.805)]),
    # The front edge of the door's glass again, run on at both ends: the black strip between it and the A-pillar
    # ends on it.
    'glass_front': ('side', [(0.455, 0.385), (0.372, 0.46), (0.317, 0.50), (0.262, 0.54), (0.216, 0.58),
                             (0.1505, 0.62), (0.0915, 0.66), (0.027, 0.70), (-0.018, 0.74), (-0.060, 0.774),
                             (-0.085, 0.795)]),
    # The A-pillar's two edges, as the user drew them on a picture of the source (2026-12-04, kept with the car's
    # reference pictures as astolpe_ritad_av_simon.png) and read back onto the source along the picture's rays: the
    # pillar is the painted band between the windscreen and the door's window frame, 5 to 7 cm wide, in one piece
    # with the roof. Its outer edge, the corner where the surface falls away to the door's frame, from where it
    # meets the roof's edge over the door (run on 3 cm past it) down to the pillar's foot. (Read off sections it
    # was the same line down to z = 0.30, and under that turned 2 cm in beside the mirror's foot, where it is
    # faint: the black limb beside the pillar then swelled to a wedge at the foot.)
    'pillar_edge': ('top', [(0.553, -0.115), (0.570, -0.08), (0.585, -0.05), (0.602, 0.0), (0.625, 0.0485),
                            (0.6426, 0.0901), (0.660, 0.13), (0.6777, 0.1706), (0.6922, 0.2225), (0.7077, 0.2568),
                            (0.7229, 0.304), (0.7354, 0.3508), (0.7471, 0.4001), (0.7569, 0.4517), (0.766, 0.50),
                            (0.772, 0.535)]),
    # The windscreen's glass, seen from above. Its side is the pillar's other edge as drawn, the outer edge of
    # the rubber round the glass: 13 to 30 mm outside the inner of the source's two grooves there, which was
    # taken first and left the rubber's width painted as pillar. Its upper edge was a groove 0.1-0.3 mm deep,
    # followed, and is PLACED 22 mm further back, where the user drew it over the corner (four points between
    # x = 0.34 and 0.49, each within 2 mm of that): the rubber's outer edge again, taken as that wide all the
    # way across. Its lower edge is 4 cm up the glass from where sections along the car show it end under the
    # wipers, clear of the blades (on them the line took the blades' height and the glass a ragged edge): the
    # black scuttle runs that much further up.
    'screen_top': ('top', [(-0.02, -0.008), (0.02, -0.008), (0.076, -0.008), (0.132, -0.0105), (0.188, -0.013),
                           (0.244, -0.020), (0.30, -0.0265), (0.356, -0.0365), (0.412, -0.045), (0.46, -0.052),
                           (0.50, -0.058), (0.54, -0.062)]),
    'screen_side': ('top', [(0.509, -0.076), (0.5221, -0.0509), (0.5435, -0.0097), (0.5654, 0.0315),
                            (0.5861, 0.0731), (0.6051, 0.1151), (0.6232, 0.1594), (0.6402, 0.2022),
                            (0.6572, 0.2456), (0.6731, 0.2895), (0.6873, 0.3339), (0.6996, 0.3783),
                            (0.7109, 0.4257), (0.722, 0.47), (0.733, 0.52), (0.740, 0.55)]),
    'screen_lower': ('top', [(-0.02, 0.612), (0.0, 0.612), (0.15, 0.607), (0.30, 0.597), (0.45, 0.574),
                             (0.55, 0.552), (0.62, 0.530), (0.69, 0.505), (0.735, 0.488)]),
    # The rear screen's glass, seen from above: its upper edge (a groove 0.5-1 mm deep, followed), its side (read
    # off a map; the groove is too faint to follow) and its lower edge against the boot lid (4-13 mm deep).
    'back_top': ('top', [(-0.02, -1.3615), (0.02, -1.3615), (0.08, -1.359), (0.14, -1.355), (0.20, -1.3525),
                         (0.26, -1.349), (0.32, -1.3455), (0.38, -1.341), (0.44, -1.3355), (0.50, -1.330)]),
    'back_side': ('top', [(0.474, -1.30), (0.484, -1.34), (0.534, -1.54), (0.584, -1.74), (0.634, -1.94),
                          (0.672, -2.095)]),
    'back_low': ('top', [(-0.02, -2.1785), (0.02, -2.1785), (0.09, -2.177), (0.16, -2.1745), (0.23, -2.171),
                         (0.30, -2.1665), (0.37, -2.1595), (0.44, -2.151), (0.51, -2.1405), (0.58, -2.128),
                         (0.64, -2.117), (0.70, -2.105)]),
    # Where the roof ends over the C-pillar, from the quarter window's upper rear corner to the rear screen's.
    # PLACED, not measured: the source has a faint line across the roof 19 cm ahead of the rear screen, which is
    # not used; the roof runs back to the glass. It starts on the quarter window's corner, where the lines along
    # the glass's upper and rear edges end (started 4 cm out on the glass, the roof and the quarter panel had a
    # tooth each there).
    'cpillar_top': ('top', [(0.548, -1.185), (0.535, -1.22), (0.52, -1.26), (0.50, -1.31), (0.48, -1.35)]),
    # The outer foot of the spoiler and the rear face of the boot lid.
    'lid_side': ('top', [(0.698, -2.10), (0.710, -2.14), (0.716, -2.20), (0.718, -2.25)]),
    'lid_fold': ('rear', [(-0.02, 0.482), (0.0, 0.482), (0.30, 0.481), (0.55, 0.479), (0.664, 0.474)]),
    'lid_rear_side': ('rear', [(0.664, 0.474), (0.6635, 0.44), (0.665, 0.38), (0.6605, 0.32), (0.6575, 0.26),
                               (0.651, 0.20), (0.6495, 0.14), (0.649, 0.10), (0.649, 0.065)]),
    # The number plate's recess in the lid's rear face: its side and upper edge are brinks of 1-2 cm, its lower
    # edge a rise of 3 mm, followed seen from behind.
    'plate_recess': ('rear', [(-0.02, 0.201), (0.0, 0.201), (0.30, 0.2015), (0.302, 0.345), (0.0, 0.345),
                              (-0.02, 0.345)], True),
    # The tail lamps, flush in the rear face outside the lid's side seam: their upper and lower edges (grooves of
    # 0.4-3 mm, followed seen from behind and from the side) run on from the car's middle round the corner, and
    # their end on the flank, 0.1-0.4 mm deep, followed, run on down to the bumper.
    'lamp_top': (REAR_VIEW, [(-0.02, 0.3605), (0.0, 0.3605), (0.33, 0.361), (0.61, 0.3605), (0.72, 0.3635),
                             (0.7536, 0.3665), (0.782, 0.362), (0.8076, 0.3535), (0.835, 0.348)]),
    'lamp_low': (REAR_VIEW, [(-0.02, 0.140), (0.0, 0.140), (0.60, 0.140), (0.75, 0.140), (0.8076, 0.1395),
                             (0.835, 0.139)]),
    'lamp_end': ('side', [(-2.203, 0.385), (-2.1955, 0.336), (-2.181, 0.292), (-2.1745, 0.248), (-2.166, 0.204),
                          (-2.165, 0.16), (-2.165, 0.14), (-2.165, 0.10), (-2.165, 0.06)]),
    # The rear bumper's upper edge: the foot of the step it stands out in, 5 cm on the rear face and 3 cm on the
    # flank (followed seen from behind and from the side), from the car's middle round the corner to the arch's
    # lip; and its lower edge, to the lip. Neither runs on into the wheel's opening.
    'rear_bumper_top': (REAR_BUMPER_VIEW, [(-0.02, 0.0845), (0.0, 0.0845), (0.33, 0.084), (0.61, 0.084),
                                           (0.75, 0.0835), (0.83, 0.0845), (0.90, 0.0855), (1.00, 0.086),
                                           (1.10, 0.0855), (1.20, 0.0845), (1.295, 0.0835)]),
    'rear_bumper_low': (REAR_BUMPER_VIEW, [(-0.02, -0.22), (0.0, -0.22), (0.60, -0.22), (0.90, -0.22),
                                           (1.10, -0.22), (1.19, -0.22)]),
    # The two lines the rear bumper's face turns along, read off sections of it 12 cm apart: the crease under its
    # upright band, level all the way round, and the hollow over the lip along its lower edge, which fades out on
    # the flank. The bumper is cast in three surfaces between them. Both end on the arch's lip.
    'rear_bumper_crease': (REAR_BUMPER_VIEW, [(-0.02, -0.032), (0.0, -0.032), (0.50, -0.032), (0.90, -0.032),
                                              (1.10, -0.032), (1.2585, -0.032)]),
    'rear_bumper_hollow': (REAR_BUMPER_VIEW, [(-0.02, -0.175), (0.0, -0.175), (0.60, -0.175), (1.00, -0.175),
                                              (1.2045, -0.175)]),
    # The rear arch's opening, as the front one's: the quarter panel's part, from its lower edge ahead of the wheel
    # over it to the bumper's seam, and the bumper's part below that, in three lines: one for each of the bumper's
    # surfaces, each ending where the line between two of them meets the lip.
    'arch_rear': ('side', [(-1.074, -0.272), (-1.074, -0.241), (-1.078, -0.191), (-1.086, -0.143), (-1.100, -0.097),
                           (-1.119, -0.053), (-1.141, -0.010), (-1.168, 0.029), (-1.198, 0.067), (-1.235, 0.098),
                           (-1.278, 0.122), (-1.324, 0.137), (-1.371, 0.146), (-1.419, 0.149), (-1.466, 0.147),
                           (-1.513, 0.141), (-1.559, 0.128), (-1.603, 0.108), (-1.637, 0.085), (-1.652, 0.072)]),
    'arch_rear_band': ('side', [(-1.622, 0.097), (-1.637, 0.085), (-1.680, 0.049), (-1.713, 0.014), (-1.742, -0.026),
                                (-1.745, -0.032)]),
    'arch_rear_slope': ('side', [(-1.745, -0.032), (-1.764, -0.070), (-1.783, -0.116), (-1.797, -0.166),
                                 (-1.799, -0.175)]),
    'arch_rear_lip': ('side', [(-1.799, -0.175), (-1.808, -0.218), (-1.809, -0.232)]),
    # The lamps' and the grille's lower edge: the upper brink of the notch between them and the front bumper,
    # 2-8 cm deep, followed seen from the front and run on round the corner to the lens's rear end; and their
    # upper edge under the bonnet's and the wings' lip, a groove 1-4 mm deep on the front and 5-20 mm on the
    # flank, run on past the lens's rear end.
    'face_low': (FRONT_VIEW, [(-0.02, 0.049), (0.0, 0.049), (0.19, 0.049), (0.33, 0.048), (0.47, 0.048),
                              (0.61, 0.048), (0.70, 0.049), (0.73, 0.051), (0.754, 0.052)]),
    'face_top': (FRONT_VIEW, [(-0.02, 0.227), (0.0, 0.227), (0.30, 0.227), (0.45, 0.227), (0.55, 0.225),
                              (0.65, 0.226), (0.72, 0.228), (0.76, 0.231)]),
    # The grille's end beside the headlamp (a groove 2-6 mm deep), followed seen from the front, and the line across
    # the headlamp's lens between it and the clear corner. PLACED off a photograph from straight ahead: the source has
    # one line, halfway across. The two headlamps (the small round inner one and the large one) are in one housing
    # under one glass, with no line between them.
    'grille_end': (FRONT_VIEW, [(0.3575, 0.03), (0.3575, 0.09), (0.3545, 0.13), (0.3585, 0.17), (0.3585, 0.21),
                                (0.3585, 0.245)]),
    'lamp_corner': (FRONT_VIEW, [(0.690, 0.03), (0.690, 0.14), (0.690, 0.245)]),
    # The front bumper's lower edge, a centimetre above the chin's own (lower, a point lies off it), to the
    # arch's lip; and its upper edge, the brink of its face under the lamps and the grille, round the corner to
    # where the wing's seam starts (both read off sections of the bumper, 2 to 4 cm apart).
    'bumper_low': (BUMPER_VIEW, [(-0.02, -0.28), (0.0, -0.28), (0.40, -0.28), (0.80, -0.28), (1.00, -0.28),
                                 (1.16, -0.28)]),
    'bumper_brink': (BUMPER_VIEW, [(-0.02, 0.036), (0.0, 0.036), (0.30, 0.036), (0.56, 0.036), (0.68, 0.036),
                                   (0.76, 0.036), (0.84, 0.037), (0.88, 0.039), (0.90, 0.041)]),
    # The slots across the front bumper's lower half: two rows in a recess 5 cm deep, with a bar between the rows
    # and posts across them. The recess is one opening, whose outline this is (read off sections 2 cm apart), in
    # one piece for its black back and in two for the bumper's two surfaces, over and under it; the bar and the
    # posts are put back in it further down this file.
    'intake_edge': (BUMPER_VIEW, [(-0.02, -0.222), (0.0, -0.222), (0.30, -0.222), (0.645, -0.222), (0.660, -0.2215),
                                  (0.672, -0.214), (0.678, -0.185), (0.672, -0.156), (0.645, -0.148),
                                  (0.30, -0.148), (0.0, -0.148), (-0.02, -0.148)], True),
    'intake_top': (BUMPER_VIEW, [(-0.02, -0.148), (0.0, -0.148), (0.30, -0.148), (0.645, -0.148), (0.672, -0.156),
                                 (0.678, -0.185), (0.672, -0.214), (0.660, -0.2215)], True),
    'intake_low': (BUMPER_VIEW, [(-0.02, -0.222), (0.0, -0.222), (0.30, -0.222), (0.645, -0.222),
                                 (0.660, -0.2215)]),
    # The hollow over the chin, which the bumper's face turns along: from the recess's outer end round the corner
    # to the arch's lip. The bumper is cast in two surfaces along it and the recess's lower edge.
    'chin_line': (BUMPER_VIEW, [(0.660, -0.2215), (0.70, -0.228), (0.80, -0.235), (1.00, -0.238),
                                (1.1657, -0.238)]),
    # Original lamp pocket, now split between the intake and the amber lens.
    'fog': (BUMPER_VIEW, [(0.531, -0.096), (0.81, -0.096), (0.81, -0.021), (0.531, -0.021), (0.531, -0.096)], True),
    'fog_amber': (BUMPER_VIEW, [(0.6703, -0.096), (0.81, -0.096), (0.81, -0.021), (0.6703, -0.021),
                                (0.6703, -0.096)], True),
    # The tail lamp's lit field: the lower half of its rear face, 2 cm in from the lens's edges, where photographs
    # of a car with its lamps on have the red glow. PLACED: the source's lens is plain.
    'tail_field': (REAR_VIEW, [(0.662, 0.157), (0.738, 0.157), (0.738, 0.245), (0.662, 0.245), (0.662, 0.157)], True),
    # The reversing lamp over it, clear behind the same smoked glass, across the rear face (PLACED, off a photograph).
    'reverse_field': (REAR_VIEW, [(0.662, 0.254), (0.738, 0.254), (0.738, 0.298), (0.662, 0.298), (0.662, 0.254)], True),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The door handle, seen from the side, with the hollows over and under it, up to 15 mm deep.
    'handle': ('side', [(-0.54, 0.268), (-0.28, 0.268), (-0.28, 0.356), (-0.54, 0.356), (-0.54, 0.268)]),
    # The door mirror and its foot, in the front corner of the door's glass.
    'mirror': ('side', [(0.18, 0.37), (0.40, 0.37), (0.40, 0.54), (0.18, 0.54), (0.18, 0.37)]),
    # The wipers along the windscreen's foot, seen from above.
    'wipers': ('top', [(-0.01, 0.59), (0.68, 0.56), (0.68, 0.70), (-0.01, 0.70), (-0.01, 0.59)]),
    # The bonnet's vents, seen from above: the louvred grille, the row of slots behind it and the sunk tray beside
    # the slots, 2 cm deep at its front edge. The bonnet is cast even under them, and under the boss that stands
    # 3 cm high on the car's middle between the two rows of slots.
    'vent': ('top', [(0.195, 0.885), (0.415, 0.885), (0.415, 1.06), (0.195, 1.06), (0.195, 0.885)]),
    'slots': ('top', [(-0.04, 0.765), (0.475, 0.765), (0.475, 0.885), (-0.04, 0.885), (-0.04, 0.765)]),
    'tray': ('top', [(0.455, 0.69), (0.635, 0.69), (0.635, 0.85), (0.455, 0.85), (0.455, 0.69)]),
    # The row of vent slots along the quarter panel's shoulder.
    'louvres': ('side', [(-2.20, 0.395), (-1.61, 0.395), (-1.61, 0.43), (-2.20, 0.43), (-2.20, 0.395)]),
    # The cut-out for the tail pipes in the rear bumper's lower edge, seen in the bumper's own view.
    'pipes': (REAR_BUMPER_VIEW, [(0.33, -0.30), (0.62, -0.30), (0.62, -0.185), (0.33, -0.185), (0.33, -0.30)]),
    # The slot for the reflector in the rear bumper's corner, 2 cm deep, seen in the bumper's own view (read off
    # heights a centimetre apart): the bumper is cast across it and the reflector laid on.
    'reflector': (REAR_BUMPER_VIEW, [(0.765, -0.072), (0.815, -0.072), (0.815, 0.058), (0.765, 0.058),
                                     (0.765, -0.072)]),
    # The badge's place on the lid's rear face and the wiper on the rear screen: left off or laid on later.
    'badge': ('rear', [(-0.02, 0.385), (0.16, 0.385), (0.16, 0.46), (-0.02, 0.46), (-0.02, 0.385)]),
    'rear_wiper': ('top', [(-0.05, -2.17), (0.42, -2.17), (0.42, -1.93), (-0.05, -1.93), (-0.05, -2.17)]),
    # Omit the source's roof aerial. The rally car carries one on the right rear quarter.
    'aerial': ('top', [(-0.02, -1.63), (0.06, -1.63), (0.06, -1.13), (-0.02, -1.13), (-0.02, -1.63)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm: the
    bumpers are cast from it, as the Sora's are (blender/soraTurbo/cast_body.py)."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


# A seam's points follow it within a millimetre: each is triangles in two panels' rolled edges.
SEAM = 0.001
# The lines that are straight or one even curve on the car, and how far each may leave what was measured to be
# that (cast.py's seam(fair=)): the windows' edges and the lines the panels beside the glass end on.
FAIR = dict.fromkeys(['door_glass', 'quarter_glass', 'belt', 'cant_rail', 'glass_front', 'post_front', 'post_rear',
                      'cpillar_glass', 'screen_top', 'screen_side', 'screen_lower', 'back_top', 'back_side',
                      'back_low', 'pillar_edge'], 0.004)
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, tolerance=SEAM, fair=FAIR.get(name))
         for name, line in MEASURED.items()}
# The bands that have one width on the car, each between two seams (cast.py's banded()): the painted A-pillar
# and the black post between the side windows.
banded(seams, 'the A-pillar', 'screen_side', 'pillar_edge')
banded(seams, 'the post between the side windows', 'post_front', 'post_rear')
seams.update({name: seam(source, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
# The rear bumper's lower edge runs across the cut-out for the tail pipes, where the source has no bumper and the
# line lies 17 cm further in: there its height in the bumper's view is the edge's on either side of the cut-out
# (as on the Kvarn, blender/kvarn240/cast_body.py).
lift, flat, _ = frame(REAR_BUMPER_VIEW, 1)
uv, h = flat(seams['rear_bumper_low'])
notch = (uv[:, 0] > 0.32) & (uv[:, 0] < 0.63)
order = np.argsort(uv[~notch, 0])
h[notch] = np.interp(uv[notch, 0], uv[~notch, 0][order], h[~notch][order])
seams['rear_bumper_low'][:] = lift(uv, h)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from the middle of its rear edge out to its shut line and forwards to
# its front edge, where it ends on the brink and its edge goes 2 cm down the lip over the grille and the lamps.
# The vents are laid on it later.
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', ('-bonnet_front', 0.004, 0.022), [(0.0, 1.93), (0.0, 0.66)]],
             mirror=True, without=['vent', 'slots', 'tray'], limit=900, picture=picture('bonnet'))
# A door from the skirt to the belt, seen from the side, and its glass in the same part. One section swept along
# the car (it lies 1.6 mm from the source, rms): cast plainly, the door kept the source's ripples, and the game's
# shading drew a ragged line along it where the light turns.
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', '-belt', '-door_rear'],
              pair=True, without=['handle', 'mirror'], swept='curved', limit=600, picture=picture('door'))
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False, without=['mirror'],
              order=3, limit=160)
# The black strip between the door's glass and the A-pillar, in the same part: the window frame's front limb,
# 11 to 16 mm wide along the pillar, which widens under 50 cm to the triangle the mirror stands on at the belt.
# It is cut off level at 70.5 cm, 9 mm wide: over that the glass's edge runs in to the pillar's and crosses it
# 3 cm further up, and the limb's point there was a sliver whose rim crossed itself.
made += panel(source, seams, 'body_door', 'black', 'side',
              ['-belt', 'glass_front', [(0.010, 0.705), (0.060, 0.705)], 'pillar_edge'], pair=True,
              without=['mirror'], limit=200)
# A front wing, unrolled round an axis inside it: from the door's shut line round the foot of the A-pillar,
# forwards along the bonnet's shut line, out along the brink over the lamp, down the lamp's rear end, where its
# end goes 5 cm in behind the lens, back along the notch under the lamp and the bumper's seam and over the arch,
# whose lip it ends on with an edge rolled 5 cm in, and along its lower edge to the skirt's front end.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', 'wing_nose', ('-wing_front', 0.003, 0.05),
               '-wing_low', '-wing_bumper', ('arch_front', 0.002, 0.05), '-body_low'], pair=True, limit=800,
              picture=picture('wing'))
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers.
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_top', 'screen_side', '-screen_lower', [(0.0, 0.40), (0.0, 0.92)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=300)
# The scuttle under the wipers, between the bonnet and the windscreen, seen from above: black, one gentle dome
# (a sheet of order 3 fitted through the wipers stood up through the glass in peaks).
made += panel(source, seams, 'body_cowl', 'black', 'top',
              ['bonnet_rear', '-bonnet_side', '-screen_lower', [(0.0, 0.64), (0.0, 0.69)]], mirror=True, order=2,
              rolled=False, joins=False, limit=160)
# The roof and the A-pillars, seen from above, in one piece as they are on the car: its left half, from the
# middle of its rear edge on the rear screen forwards to the windscreen, out along its upper edge and down its
# side to the pillar's foot, out round the foot and back up the pillar's outer edge, back along both side
# windows, where its edge is the black window frame, and across the top of the C-pillar to the rear screen. (The
# pillars were cast apart, from ahead, and met the roof along a placed line that showed as a knob at their top.)
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.38), (0.0, 0.03)], '~screen_top', '~screen_side', '-pillar_foot', '-pillar_edge', '~cant_rail',
               'cpillar_top', '~-back_top'], mirror=True, without=['aerial'], tolerance=0.002, limit=950,
              picture=picture('roof'))
# The rear screen, seen from above: one even sheet under its wiper.
made += panel(source, seams, 'body_backlight', 'glass', 'top',
              ['back_top', 'back_side', '-back_low', [(0.0, -2.20), (0.0, -1.34)]], mirror=True, rolled=False, order=3,
              without=['rear_wiper', 'aerial'], limit=240)
# A quarter panel: from the door's rear shut line back along the belt, up the quarter window's rear edge, over the
# C-pillar and down the rear screen's side, along the boot lid's edge to the rear corner and down the rear face
# to the tail lamp, round the lamp, down to the bumper and forwards along it to the arch, over the arch and along
# the body's lower edge. (Evened out over more than the usual 5 mm, as tried for the ripples the door had, the
# ledge along its skirt, which runs on from the gap under the door, was bridged as a detail, and its edge at the
# tail lamp lay 5 to 26 mm off the source.)
made += panel(source, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear', '-belt', '~cpillar_glass', 'cpillar_top', '~back_side', 'lid_side', 'lid_rear_side',
               'lamp_top', 'lamp_end', 'rear_bumper_top', ('-arch_rear', 0.002, 0.05), 'body_low'],
              pair=True, sunk=0.015, without=['louvres'], limit=1300, picture=picture('quarter'))
# The black post between the side windows, which stands 17 mm proud of the glass, and the quarter window's glass,
# in the same part.
made += panel(source, seams, 'body_quarter', 'black', 'side', ['belt', 'post_front', '-cant_rail', '-post_rear'],
              pair=True, limit=120)
made += panel(source, seams, 'body_quarter', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False, order=3,
              limit=100)
# The boot lid. The blade and deck between this face and the rear glass
# are sectioned separately below to keep the opening under the blade.
# Its rear face, seen from behind, in three surfaces along the two grooves the source has across it, level with
# the tail lamps' upper and lower edges: from the slot under the lip down to the upper one, painted; between the
# two, black, as on photographs (the ribbed panel between the lamps), with the number plate's recess, whose edge
# is a brink 15 mm deep; and from the lower one down to the bumper, painted.
made += panel(source, seams, 'body_bootlid', 'paint', 'rear',
              ['lid_fold', 'lid_rear_side', '-lamp_top', [(0.0, 0.34), (0.0, 0.49)]], mirror=True, without=['badge'],
              swept='curved', limit=200)
made += panel(source, seams, 'body_bootlid', 'black', 'rear',
              ['lamp_top', 'lid_rear_side', '-lamp_low', [(0.0, 0.13), (0.0, 0.21)], ('plate_recess', 0.002, 0.015),
               [(0.0, 0.335), (0.0, 0.37)]], mirror=True, limit=300)
made += panel(source, seams, 'body_bootlid', 'paint', 'rear',
              ['lamp_low', 'lid_rear_side', '-rear_bumper_top', [(0.0, 0.07), (0.0, 0.15)]], mirror=True, limit=100)
# The recess's floor: flat and black, as the panel round it is on photographs.
made += panel(source, seams, 'body_bootlid', 'black', 'rear', ['plate_recess', [(0.0, 0.36), (0.0, 0.19)]],
              mirror=True, rolled=False, order=1, lowest=True, limit=40)
# The strip of the rear face under each tail lamp, outside the lid's side seam and round the corner to the lamp's
# end on the flank: a part of its own on each side.
made += panel(source, seams, 'body_rear', 'paint', REAR_VIEW,
              ['lamp_low', 'lamp_end', '-rear_bumper_top', '-lid_rear_side'], pair=True, limit=80)
# The tail lamps, unrolled round the rear corner: each one lens from the lid's side seam round the corner to its
# end on the flank, smoked nearly black as on photographs (the facelifted car's lamps), with the one red
# field that glows and the reversing lamp over it, flush in it.
made += panel(source, seams, 'taillight', 'smoked', REAR_VIEW, ['lamp_low', '-lamp_end', '-lamp_top', 'lid_rear_side'],
              pair=True, rolled=False, joins=False, openings=[['tail_field'], ['reverse_field']], limit=200)
made += panel(source, seams, 'taillight', 'tail', REAR_VIEW, ['tail_field'], pair=True, rolled=False, joins=False,
              limit=24)
made += panel(source, seams, 'taillight', 'smoked_reverse', REAR_VIEW, ['reverse_field'], pair=True, rolled=False,
              joins=False, limit=16)
# The rear bumper, unrolled round its corner: its left half, from the car's middle round to the arch, whose lip
# it ends on with an edge rolled 5 cm in. Painted, in three surfaces along the two lines its face turns along
# (cast as one it was lumpy and had neither line): the upright band, from the crease up to the brink of its face,
# where its edge goes 6 cm in, the shelf it stands out on; the slope under the crease down to the hollow; and the
# lip along its lower edge, cast across the cut-out for the tail pipes.
made += panel(Even(source), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rear_bumper_crease', ('-arch_rear_band', 0.002, 0.05), ('-rear_bumper_top', 0.004, 0.065),
               [(0.0, 0.10), (0.0, -0.05)]], mirror=True, without=['reflector'], limit=900, picture=picture('bumper_rear'))
made += panel(Even(source), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rear_bumper_hollow', ('-arch_rear_slope', 0.002, 0.05), '-rear_bumper_crease',
               [(0.0, -0.02), (0.0, -0.19)]], mirror=True, without=['reflector'], limit=500)
made += panel(Even(source), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rear_bumper_low', ('-arch_rear_lip', 0.002, 0.05), '-rear_bumper_hollow',
               [(0.0, -0.16), (0.0, -0.24)]], mirror=True, without=['pipes'], limit=300)
# The front bumper, unrolled round its corner: its left half, painted, in two surfaces. Its face: from the recess's
# outer end along the hollow over the chin to the arch, up the arch's lip, forwards along the wing's seam and on
# along its own brink round the corner and under the lamps and the grille, where its edge goes 10 cm in (the shelf
# under them); then down the middle and round the recess, whose edge is sunk and black. The lamps sit in an
# opening. And the chin: from the middle of its lower edge round to the arch and back along the hollow and the
# recess's lower edge. (Cast as one surface up to the wing's seam's end in the notch under the lamp, the corner
# was crumpled.)
made += panel(Even(source), seams, 'body_bumper_front', 'paint', BUMPER_VIEW,
              ['chin_line', ('arch_front_low', 0.002, 0.05), 'wing_bumper', ('-bumper_brink', 0.004, 0.10),
               [(0.0, 0.06), (0.0, -0.16)], '~intake_top'], mirror=True,
              openings=[['fog']], sunk=0.04, tolerance=0.0025, limit=1300, picture=picture('bumper_front'))
made += panel(Even(source), seams, 'body_bumper_front', 'paint', BUMPER_VIEW,
              ['bumper_low', ('arch_front_chin', 0.002, 0.05), '-chin_line', '~-intake_low',
               [(0.0, -0.21), (0.0, -0.29)]], mirror=True, sunk=0.04, limit=300)
# The slots' back: one flat black panel at its depth.
made += panel(source, seams, 'body_intake', 'black', BUMPER_VIEW, ['intake_edge', [(0.0, -0.13), (0.0, -0.24)]],
              mirror=True, order=1, lowest=True, rolled=False, joins=False, limit=40)
# The outer end of each pocket carries the indicator.
made += panel(source, seams, 'blinker', 'amber', BUMPER_VIEW, ['~fog_amber'], pair=True, sunk=0.012, joins=False,
              limit=40)
# The grille: one flat black panel behind its ribs, between the headlamps. The ribs are laid on it later.
made += panel(source, seams, 'body_grille', 'black', FRONT_VIEW,
              ['face_low', 'grille_end', '-face_top', [(0.0, 0.25), (0.0, 0.03)]], mirror=True, order=1, lowest=True,
              rolled=False, joins=False, limit=40)
# The headlamps: one part, with the one clear glass over the two headlamps (a small round one at the inner end, which
# are lit; the game draws the glass as its cover, 'lens', over what is laid inside it, further down), and the clear
# end of the glass outside them and round the corner to the wing, which is not lit.
for colour, inner, outer, limit in (('lens', 'grille_end', 'lamp_corner', 140), ('reverse', 'lamp_corner', 'wing_front', 120)):
    made += panel(source, seams, 'headlight', colour, FRONT_VIEW, ['face_low', outer, '-face_top', '-' + inner],
                  pair=True, rolled=False, joins=False, limit=limit)
# A skirt under the door, seen from the side: from the gap under the door down to the body's lower edge, between
# the doors' shut lines run on.
made += panel(source, seams, 'body_sill', 'paint', 'side', ['sill', '-door_front', '-body_low', 'door_rear'],
              pair=True, limit=200)
joined(made)
# Where three or four panels meet, their rolled edges' ends are put in one place: the door's lower rear corner on
# the skirt and its upper one on the belt, the foot and the top of the A-pillar, the boot lid's corner on the quarter panel and the quarter
# panel's on the rear bumper at the arch.
for point in ((0.776, -0.200, -0.520), (0.786, 0.412, -0.573), (0.744, 0.419, 0.517), (0.589, 0.738, -0.014),
              (0.662, 0.452, -2.254), (0.882, 0.070, -1.650)):
    met(made, point)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (handles, wipers, the vents, the grille's ribs), parts that stand free and are measured as sections (the
# mirrors), the wheel, which is measured in its own way, and the car's underside. All of it but the
# mirrors is marked as standing off the source, and blender/cast_check.py measures only its mesh.
# The screens' glass lies lower than the roof and the pillars round it, by the height of the rubber that sits on
# its edge against them. The source has glass and panels in one surface, so each glass, cast on it, is moved 4 mm
# in along its own normals here (cast.py's sunk()), before its frame is laid over its edge. The panels' black edges round it are a
# centimetre deep and close the step.

def spline(points, count):
    """Clamped cubic B-spline through the two end stations."""
    a = np.asarray(points, float)
    a = np.vstack([a[0], a[0], a, a[-1], a[-1]])
    u = np.linspace(0, len(a)-3, count)
    i = np.minimum(u.astype(int), len(a)-4)
    t = (u-i)[:, None]
    return ((1-t)**3*a[i] + (4-6*t*t+3*t**3)*a[i+1] +
            (1+3*t+3*t*t-3*t**3)*a[i+2] + t**3*a[i+3])/6


def refresh(name):
    """Use the revised stations for the ray casts that locate the trim too."""
    mesh = bpy.data.objects[name].data
    mesh.vertices.foreach_set('co', np.vstack([row[0] for row in CHUNKS[name]]).ravel())
    mesh.update()


def wing_shoulder(name):
    co, groups, sharp, _, _, shade = CHUNKS[name][0]
    # At the start of the notch the two rolled sections are only 0.02 mm apart.
    # Run the second section a little farther towards the lamp, along the existing lip.
    for a, b in ((30, 31), (420, 421)):
        assert np.linalg.norm(co[b]-co[a]) < 0.0004 and abs(co[a, 1]+1.67) < 0.003
        co[b] += 0.084*(co[b+1]-co[b])
    skin = np.unique(groups[0][0])
    fixed = np.unique(sharp)
    old, normals = co.copy(), shade.copy()
    # Follow the crown into the flatter panel beside the lamp. Fit locally in
    # height and length, keeping the arch and the lamp's measured border.
    curve = spline([(0.65, 0), (0.82, 0.63), (1.20, 0.82), (1.58, 1), (1.76, 0.76)], 80)
    for i in skin:
        x, y, h = old[i]
        weight = np.interp(-y, *curve.T) * np.clip(min(h-0.034, 0.293-h)/0.052, 0, 1)
        if not weight or abs(x) < 0.77:
            continue
        u, v = ((old[skin, 1:] - old[i, 1:]) / [0.105, 0.040]).T
        w = np.exp(-0.5*(u*u+v*v)) * np.clip((normals[skin]@normals[i]-0.64)/0.32, 0, 1)
        basis = np.column_stack([np.ones_like(u), u, v, u*u, v*v, u*v])
        data = np.column_stack([old[skin, 0], normals[skin]])
        fit = np.linalg.lstsq(basis*w[:, None], data*w[:, None], rcond=0.001)[0][0]
        if i not in fixed:
            co[i, 0] += weight*np.clip(fit[0]-x, -0.0015, 0.0015)
        vec = normals[i] + weight*(fit[1:]-normals[i])
        shade[i] = vec/np.linalg.norm(vec)
    refresh(name)


for suffix in ('_L', '_R'):
    wing_shoulder('body_wing' + suffix)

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


def rocker(side, tag):
    """Continue the lower fold past the door to the rear wheel opening."""
    name = 'body_sill' + tag
    co, groups, _, _, _, shade = CHUNKS[name][0]
    skin = np.unique(groups[0][0])
    x, back, up = co[skin].T
    # Spline stations in mm, from the door seal to the return under the floor.
    h, width = spline([(200, 779), (208, 780), (220, 786), (238, 796),
                       (246, 798), (253, 798), (260, 795), (267, 785)], 96).T
    fade = np.clip((-up-0.207)/0.025, 0, 1)
    # Keep both measured shut lines fixed, easing into the new profile.
    fade *= np.clip((0.505 - abs(back))/0.15, 0, 1)
    target = np.interp(-1000*up, h, width)/1000 - 0.004*back
    move = np.clip(target-abs(x), -0.0015, 0.0015)
    co[skin, 0] += side * fade * move
    slope = np.interp(-1000*up, [200, 245, 267], [0.50, 0.18, -0.34])
    tangent = np.column_stack([np.full(len(x), side), np.full(len(x), 0.004), slope])
    shade[skin] = tangent / np.linalg.norm(tangent, axis=1, keepdims=True)
    refresh(name)

    # The quarter ends higher than the door. Close the exposed step with a
    # tapered painted return, starting inside the existing folded edge.
    sections = []
    stations = spline([(-0.519, 0.792, -0.225), (-0.536, 0.794, -0.237),
                                 (-0.69, 0.791, -0.239), (-0.94, 0.790, -0.236),
                                 (-1.048, 0.793, -0.233)], 80)
    for z in np.linspace(stations[0, 0], stations[-1, 0], 14):
        outer, top = [np.interp(-z, -stations[:, 0], axis) for axis in stations.T[1:]]
        sections.append(blender([(side*x, y, z) for x, y in
                                 [(outer-0.009, top), (outer-0.001, -0.245),
                                  (outer-0.002, -0.253), (outer-0.011, -0.265),
                                  (outer-0.024, -0.267), (outer-0.025, top)]]))
    points, bands, ends = skinned(sections)
    put('body_quarter'+tag, 'paint', points, [f for band in bands[:4] for f in band] + ends)


for side, tag in ((1, '_L'), (-1, '_R')):
    rocker(side, tag)


def sectioned_part(name, rings, colours, creases, measured=False, end_colour=None):
    """Loft sections in mm, closing both ends around their own centres.
    A fan from a corner collapses along a flat edge after mm rounding."""
    points, bands, _ = skinned(np.array(rings)/1000)
    n = len(bands)
    faces = {}
    for band in bands:
        for i, colour in enumerate(colours):
            faces.setdefault(colour, []).extend(band[2*i:2*i+2])
    edges = [(i*n+j, i*n+(j+1)%n) for i in creases for j in range(n)]
    for i, colour in [(0, colours[0]), (len(rings)-1, end_colour or colours[-1])]:
        cap = len(points)
        points = np.vstack([points, points[i*n:i*n+n].mean(axis=0)])
        for j, band in enumerate(bands):
            a, b = i*n+j, i*n+(j+1)%n
            tri = band[0 if not i else -1]
            faces.setdefault(colour, []).append((b, a, cap) if tri[(tri.index(a)+1)%3] == b else (a, b, cap))
    put(name, None, points, faces, edges, measured=measured)


def fuel_cap():
    """quattro-side-2 and quattro-tail-light-detail. The cap sits just below
    the aft end of the right vent bank, on the sloping upper quarter."""
    name = 'body_fuel_cap'
    # Local frame in mm. The panel narrows towards the rear and the glass.
    centre = np.array([-802, 2086, 329])
    normal = np.array([-1., .08, .235])
    normal /= np.linalg.norm(normal)
    forward = np.cross((0, 0, 1), normal)
    forward /= np.linalg.norm(forward)
    up = np.cross(normal, forward)

    def disc(x, z, profile, colours, steps, creases, end=None):
        turn = np.arange(steps)*2*np.pi/steps
        axis = centre + forward*x + up*z
        radial = np.outer(np.cos(turn), forward) + np.outer(np.sin(turn), up)
        rings = [axis + radial*r + normal*d for r, d in profile]
        sectioned_part(name, rings, colours, creases, end_colour=end)

    # Thin seal, chamfered flange and the inset circular door.
    disc(0, 0, [(56, -9), (56, 3), (54, 5), (37, 5), (35, 3), (33, 4)],
         ['dark', 'chrome', 'chrome', 'chrome', 'dark'], 32, (0, 1, 2, 3, 4, 5), 'chrome')
    for a in np.arange(8)*np.pi/4 + np.pi/8:
        disc(46*np.cos(a), 46*np.sin(a), [(4.5, 4), (2.1, 6)],
             ['chrome'], 6, (0, 1), 'dark')

    # Short lift tab, with the key barrel immediately ahead of it.
    disc(17, 1, [(7, 3), (7, 6), (5, 8), (2.5, 8)],
         ['dark', 'chrome', 'chrome'], 10, (0, 1, 2, 3), 'black')
    rings = []
    for depth, w, h in [(3, 10, 11), (11, 10, 11), (13, 8, 9)]:
        outline = [(-w, -h+3), (-w+3, -h), (w-3, -h), (w, -h+3),
                   (w, h-3), (w-3, h), (-w+3, h), (-w, h-3)]
        rings.append([centre + forward*(x-3) + up*z + normal*depth for x, z in outline])
    sectioned_part(name, rings, ['dark', 'chrome'], (0, 1, 2))
    return Vector(normal)


cap_normal = fuel_cap()


def door_mirror(side, tag):
    """quattro-mirror and quattro-front-fender: broad wedge at the belt,
    rolled black casing, narrow return and recessed plane of the glass."""
    def rounded(w, h, r):
        for i, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
            for a in np.linspace(i*np.pi/2, (i+1)*np.pi/2, 5):
                yield sx*(w-r)+r*np.cos(a), sz*(h-r)+r*np.sin(a)

    # Reach from the lip, half width/height and corner radius. The door
    # edge is squarer than the outer end. Both glasses toe inwards.
    rings = []
    for depth, w, h, r in [(96, 49, 32, 13), (91, 63, 45, 16), (78, 71, 52, 18),
                           (57, 76, 57, 18), (17, 79, 59, 16), (11, 79, 59, 16),
                           (8, 78, 58, 15), (6, 79, 59, 16), (2, 78, 58, 15),
                           (0, 76, 56, 14), (0, 71, 52, 13), (3, 69, 50, 12),
                           (12, 67, 48, 11), (13, 65, 46, 10), (12, 63, 44, 9)]:
        rings.append([(side*(905+x-.15*depth), -230+.22*x-depth, 475+z-.02*x)
                      for x, z in rounded(w, h, r)])
    sectioned_part('mirror'+tag, rings, ['black']*14, (5, 6, 7, 10, 13, 14),
                   measured=True, end_colour='glass')

    # Incline the footprint with the side glass. Its lower edge seats
    # on the window seal and its outer end enters the back of the case.
    pad = []
    for x, y, z, w, h, rake in [(751, -314, 458, 42, 44, .47),
                                (767, -314, 458, 43, 45, .43),
                                (779, -311, 459, 42, 46, .32),
                                (811, -303, 465, 39, 49, .12),
                                (840, -296, 472, 37, 51, 0)]:
        pad.append([(side*(x-rake*v), y+u+.14*v, z+v) for u, v in rounded(w, h, 9)])
    sectioned_part('mirror'+tag, pad, ['black']*4, (0, 1, 4))


for side, tag in ((1, '_L'), (-1, '_R')):
    door_mirror(side, tag)


def paired(name, colour, geometry):
    points, faces, edges = geometry
    put(name, colour, points, faces, edges)
    put(name, colour, points*[-1, 1, 1], [f[::-1] for f in faces], edges)


for side, tag in ((1, '_L'), (-1, '_R')):
    # Three rows of narrow pressed slots behind the quarter glass. Leave painted
    # bridges between the six groups and rake their ends with the C-pillar.
    quarter = rested([bpy.data.objects['body_quarter' + tag]])
    for row in range(3):
        y = 0.398 + row*0.012
        path = spline([(-2.166, y-0.002), (-2.03, y), (-1.84, y+0.001),
                       (-1.64-row*0.011, y+0.002)], 61)
        stations = np.linspace(path[0, 0], path[-1, 0], 7)
        for start, end in zip(stations[:-1], stations[1:]):
            z = np.linspace(start+0.003, end-0.003, 4)
            segment = np.column_stack([z, np.interp(z, *path.T)])
            put('body_quarter' + tag, 'black', *laid(quarter, 'side', segment,
                                                      (-0.0045, 0.0045), 0.0025, side, follow=0.0007))
    # Small washer jets cap the forward end of the fifth slot from the centre.
    jet, normal, _, _ = tree.ray_cast(Vector((side*.366, -.859, 1)), Vector((0, 0, -1)))
    points, fields = cast_lamp.unit(jet, normal, (0, 1, 0), (.011, .013),
                                    [(1, -.004, 'black'), (1, .003, 'black'),
                                     (.8, .007, 'dark'), (0, .008, 'dark')], sides=10, power=3)
    put('body_bonnet', None, points, fields)
    # The thin black line along the flank, on the crease level with the bumpers' upper edges: one piece a panel,
    # 4 mm short of each shut line, from the front arch to the rear shut line. Its height is the crease's, a groove 0.2 mm
    # deep, followed.
    for name, start, end in (('body_wing', 0.765, 0.567), ('body_door', 0.558, -0.558)):
        zs = np.linspace(start, end, 5)
        line = np.column_stack([zs, np.interp(zs, [-1.2, -0.5, 0.1, 0.4, 0.8], [0.082, 0.0865, 0.081, 0.077, 0.073])])
        put(name + tag, 'black', *laid(tree, 'side', line, (-0.004, 0.004), 0.002, side, sink=0.003, follow=0.002))
# A narrow black bead turns the corner under the rear shelf. Fit the
# rectangular reflectors on the rear face, below the two outer lamp fields.
rear_shell = rested([bpy.data.objects['body_bumper_rear']])
line = spline([(0, 0.058), (0.54, 0.058), (0.78, 0.057), (0.95, 0.055), (1.21, 0.053)], 32)
paired('body_bumper_rear', 'black', laid(rear_shell, REAR_BUMPER_VIEW, line, (-0.006, 0.006),
                                         0.0035, half=True, follow=0.0007))
# A single bevelled section keeps the red face clear of its own bezel.
hit, normal, _, _ = rear_shell.ray_cast(Vector((0.623, 3, 0.011)), Vector((0, -1, 0)))
reflector_frame = [(1, -0.007, 'dark'), (1, 0.003, 'black'),
                   ((0.94, 0.80), 0.006, 'fog'), ((0.91, 0.70), 0.009, 'fog'), (0, 0.010, 'fog')]
points, fields = cast_lamp.unit(hit, normal, (0, 0, 1), (0.062, 0.021), reflector_frame, sides=20, power=7)
put('body_bumper_rear', None, points, fields)
put('body_bumper_rear', None, points*[-1, 1, 1],
    {colour: [f[::-1] for f in faces] for colour, faces in fields.items()})

# The windows' black frames, as on photographs: a band over each glass's edge, against the panel beside the glass
# and level with it (laid()'s `level`: the frame is anchored on the sheet metal, the user 2026-12-04; laid on
# the glass, 1.5 mm proud of it, it was out of sight along the belt, where the glass lies 2 cm deep). 22 mm wide
# round the side windows, 25 mm round the rear screen and 12 mm round the windscreen; each runs 7 or 8 mm on
# under the panel's edge.
flat = frame('side', 1)[1]
for side, tag in ((1, '_L'), (-1, '_R')):
    for name, line in (('body_door', 'door_glass'), ('body_quarter', 'quarter_glass')):
        put(name + tag, 'black', *laid(tree, 'side', flat(seams[line])[0], (-0.022, 0.008), 0.0, side, closed=True,
                                       sink=0.003, follow=0.002, level=0.010))
# The screens' are each the left half of the band round the glass, seen from above, and its mirror image. The
# windscreen has none along its foot, where the glass goes down behind the bonnet's edge (the user, 2026-12-04:
# "behövs ingen list nedtill i framrutan, ser konstigt ut"): its band runs from the pillar's foot up the side
# and along the roof.
flat = frame('top', 1)[1]
SCREENS = (('body_screen', 0.012, ('-screen_side', '-screen_top')),
           ('body_backlight', 0.025, ('back_top', 'back_side', '-back_low', [(0.0, -2.20), (0.0, -1.34)])))
for name, wide, lines in SCREENS:
    whole = isinstance(lines[-1], list)  # all round the glass, or open at its foot
    round_it = [(np.array(line, float), 0) if isinstance(line, list) else
                (flat(seams[line.lstrip('-')])[0][::-1 if line.startswith('-') else 1], 1) for line in lines]
    if whole:
        path = chained(round_it)[0]
    else:  # up the side to where it crosses the upper edge, and along that
        (up, _), (along, _) = round_it
        i, t, j, _ = crossing(up, along)
        path = np.vstack([up[:i + 1], up[i] + t * (up[i + 1] - up[i]), along[j + 1:]])
    path = path[path[:, 0] > 1e-6]
    path = np.vstack([path[:1] * [0, 1]] * whole + [path, path[-1:] * [0, 1]])
    points, faces, edges = laid(tree, 'top', path, (-wide, 0.007), 0.0, half=whole, sink=0.003, follow=0.002, level=0.006)
    if not whole:
        # The two windscreen mouldings touch along the centre plane.
        # Keep the lower end cap only, leaving no coincident interior faces.
        points[-4:, 0] = 0
        faces = [f for f in faces if min(f) < len(points)-4]
        edges = [e for e in edges if min(e) < len(points)-4]
    put(name, 'black', points, faces, edges)
    put(name, 'black', points * [-1, 1, 1], [f[::-1] for f in faces], edges)
# The notch between the front bumper's top and the lamps, the grille and the wings' front ends over it, 2 cm high
# and up to 10 cm deep on the source: a black wall along its upper brink, 4 mm in, from under the bumper's shelf
# up to the lenses' and the wings' lower edge, so that nobody sees in over the bumper.
lift, flat, _ = frame(FRONT_VIEW, 1)
uv, h = flat(np.vstack([seams['face_low'][seams['face_low'][:, 0] > 0], seams['wing_low']]))
order = np.argsort(uv[:, 0])
uv, h = np.vstack([uv[order][:1] * [0, 1], uv[order]]), np.concatenate([h[order][:1], h[order]])
for side in (1, -1):
    points = np.vstack([lift(uv - [0, 0.035], h - 0.004), lift(uv - [0, 0.001], h - 0.004)]) * [side, 1, 1]
    n = len(uv)
    wall = solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], points.mean(axis=0) + (0, 1, 0))
    put('body_grille', 'black', points, wall)
# The bumpers' shelves. A bumper's cast face ends 3 mm under the seam along its upper edge, some 6 cm out from the
# panels over it, with its own edge turned down and in, which leaves a slot one sees in through from above.
def shelf(name, view, line, over, middle):
    """A level shelf in the bumper `name`, painted: from the upper edge of its face, the rim of its first panel
    along the seam `line`, in under what the source has `over` above that rim and 3 cm on behind it, where it
    turns 2 cm up. Each station is a point of the panel's own rim. `middle` is a point inside the car."""
    lift, flat, _ = frame(view, 1)
    seam_uv = flat(seams[line])[0]
    uv, h = flat(CHUNKS[name][0][0])
    drop = np.interp(uv[:, 0], seam_uv[:, 0], seam_uv[:, 1]) - uv[:, 1]
    edge = np.nonzero((uv[:, 0] > -1e-6) & (uv[:, 0] < seam_uv[-1, 0] + 0.001) & (drop > 0.001) & (drop < 0.006))[0]
    edge = edge[np.lexsort((-h[edge], uv[edge, 0]))]  # of two at one place the outer: the other is an edge's end
    edge = edge[np.concatenate([[True], np.diff(uv[edge, 0]) > 0.002])]
    uv, h = uv[edge], h[edge]
    assert len(uv) > 10 and uv[0, 0] < 0.001 and uv[-1, 0] > seam_uv[-1, 0] - 0.05, f'{name} has no rim along {line}'
    inner = source.mean_height(view, uv + [0, over]) - 0.03
    assert not np.isnan(inner).any() and (h - inner).min() > 0.02, f'what is over {name} was not found'
    points = np.vstack([lift(uv, h), lift(uv, inner), lift(uv + [0, 0.02], inner)])
    n = len(uv)
    faces = solid(points, [(r * n + k, r * n + k + 1, (r + 1) * n + k + 1, (r + 1) * n + k)
                           for r in range(2) for k in range(n - 1)], blender([middle])[0])
    put(name, 'paint', points, faces)
    put(name, 'paint', points * [-1, 1, 1], [f[::-1] for f in faces])


# The rear one runs in under the rear face's and the flanks' lower edges, round to the arches; the front one in
# under the lamps, the grille and the wings' front ends, through the black wall of the notch over it.
shelf('body_bumper_rear', REAR_BUMPER_VIEW, 'rear_bumper_top', 0.016, (0, -0.5, -1.0))
shelf('body_bumper_front', BUMPER_VIEW, 'bumper_brink', 0.03, (0, -0.5, 1.0))
# The wings' lips over the lenses, in the wings' parts: each a strip from the wing's front edge on its top down to
# the lens's upper edge, both measured (the seams the wing and the lens end on), from the bonnet's shut line out
# and round the corner to the top of the lens's rear end. (As an edge of the wing's own, turned down, it had a
# torn end at the corner: seen in the wing's view, round an axis along the car, the lip is edge-on.)
def evenly(line, count):
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    return np.stack([np.interp(np.linspace(0, d[-1], count), d, line[:, k]) for k in range(3)], axis=1)


SHUT = 0.7155  # the bonnet's shut line at the nose
end, nose, lens = seams['wing_front'], seams['wing_nose'], seams['face_top']
nose = nose[nose[:, 0] >= SHUT]
along = frame(FRONT_VIEW, 1)[1](lens)[0][:, 0]
lens, along = lens[(lens[:, 0] >= SHUT) & (along <= 0.742)], along[(lens[:, 0] >= SHUT) & (along <= 0.742)]
rows = [evenly(np.vstack([nose[np.argsort(nose[:, 0])], end[end[:, 2].argmax()]]), 6),
        evenly(np.vstack([lens[np.argsort(along)], end[np.abs(end[:, 2] - 0.231).argmin()]]), 6)]
for side, tag in ((1, '_L'), (-1, '_R')):
    points = np.vstack(rows) * [side, 1, 1]
    lip = solid(points, [(k, k + 1, 7 + k, 6 + k) for k in range(5)], points.mean(axis=0) + (0, 0.05, -0.03))
    put('body_wing' + tag, 'paint', points, lip, measured=True)
def rear_wing():
    """Retain the deck under the taller, black-lined rally wing."""
    def loft(rings, hard):
        points, bands, ends = skinned(np.array(rings)/1000)
        n = len(rings[0])
        last = len(points)-n
        edges = [(i+j, i+(j+1)%n) for i in (0, last) for j in range(n)]
        edges += [(i+j, i+j+n) for i in range(0, last, n) for j in hard]
        put('body_bootlid', 'paint', points, [f for row in bands for f in row]+ends,
            edges, measured=True)

    # Per section: end of glass, start of the cast rear face. Keep the
    # underside of the deck inside the body at both ends of each section.
    deck = []
    stations = [(0, 2176, 506, 2242, 481), (140, 2173, 508, 2241, 481),
                (260, 2167, 509, 2237, 480), (348, 2158, 509, 2233, 480),
                (435, 2147, 510, 2228, 479), (525, 2134, 512, 2222, 477),
                (612, 2118, 520, 2217, 475), (650, 2107, 523, 2216, 474),
                (664, 2099, 526, 2216, 473), (683, 2096, 525, 2249, 452),
                (700, 2100, 515, 2247, 448), (713, 2145, 490, 2224, 454)]
    for x, y, z, end, h in [(-x, *row) for x, *row in stations[:0:-1]] + stations:
        deck.append([(x, y-7, z-2), (x, y, z), (x, end, h),
                     (x, end+4, h-9), (x, y-7, z-19)])
    loft(deck, range(5))

    # quattro-wing, quattro-wing-detail and quattro-side. Sweep a single
    # closed section from foot to foot. Outer and inner contours turn at
    # different radii so the lip stays narrow around the opening.
    # Each station gives outer x, rear y/z, leading y/z, inner x, rear/leading z.
    stations = [
        (0,   2332, 687, 2042, 618,   0, 636, 585),
        (200, 2331, 687, 2041, 618, 200, 636, 585),
        (400, 2328, 686, 2038, 617, 400, 635, 584),
        (550, 2324, 685, 2036, 615, 550, 634, 582),
        (610, 2320, 684, 2036, 613, 594, 633, 580),
        (650, 2317, 683, 2037, 611, 619, 630, 578),
        (666, 2316, 681, 2039, 610, 631, 625, 575),
        (675, 2315, 675, 2041, 606, 638, 616, 570),
        (680, 2314, 663, 2044, 599, 641, 602, 565),
        (684, 2312, 641, 2050, 586, 643, 581, 557),
        (689, 2300, 603, 2064, 566, 646, 550, 548),
        (694, 2281, 545, 2089, 549, 648, 514, 544),
        (696, 2260, 485, 2119, 528, 650, 486, 530),
        (696, 2246, 444, 2128, 498, 650, 459, 504),
    ]
    rings = []
    for x, back, high, front, low, inner, bottom, nose in stations:
        def point(t, across):
            y = back + (front-back)*t
            z = high + (low-high)*t
            inside = bottom + (nose-bottom)*t
            return (x + (inner-x)*across, y, z + (inside-z)*across)

        rings.append([point(t, fraction) for t, fraction in [
            (0, .14), (.015, .04), (.045, 0), (.48, 0), (.94, .03),
            (.985, .15), (1, .41), (.99, .72), (.955, .93), (.9, 1),
            (.48, 1), (.05, 1), (.012, .96), (0, .86)]])
    rings = [np.array(r)*[-1, 1, 1] for r in rings[:0:-1]] + rings
    points, bands, ends = skinned(np.array(rings)/1000)
    fields = {'paint': ends, 'black': []}
    for i, faces in enumerate(bands):
        fields['black' if 7 <= i <= 11 else 'paint'].extend(faces)
    n = len(bands)
    edges = [(i+j, i+j+n) for i in range(0, len(points)-n, n) for j in (7, 12)]
    put('body_bootlid', None, points, fields, edges)


rear_wing()


def indicator_bowl():
    """Follow the curved cover all the way around the front bumper."""
    lift, flat, _ = frame(BUMPER_VIEW, 1)
    co, groups, *_ = CHUNKS['blinker_L'][0]
    for name in ('blinker_L', 'blinker_R'):
        surfaces = CHUNKS[name][0][1]
        faces, _, lip = surfaces[0]
        surfaces[0] = (faces, 'lens', lip)
    edge = co[cast_lamp.edge([tuple(f) for f in groups[0][0]])]
    uv, depth = flat(edge)
    centre = (uv.min(0) + uv.max(0))/2
    if np.sum(uv[:, 0]*np.roll(uv[:, 1], -1)-uv[:, 1]*np.roll(uv[:, 0], -1)) < 0:
        uv, depth = uv[::-1], depth[::-1]
    n = len(uv)
    rings = [lift(centre + scale*(uv-centre), depth-offset) for scale, offset in
             [(1, 0.001), (0.945, 0.004), (0.84, 0.008), (0.53, 0.019), (0.30, 0.023)]]
    vertices = np.vstack([*rings, lift(centre[None], np.array([depth.mean()-0.012]))])
    fields = {}
    for j, tint in enumerate(('black', 'amber', 'amber', 'amber')):
        for i in range(n):
            a, b = j*n+i, j*n+(i+1)%n
            fields.setdefault(tint, []).extend([(a, b, b+n), (a, b+n, a+n)])
    fields['amber'].extend((4*n+i, 4*n+(i+1)%n, 5*n) for i in range(n))
    put('blinker_L', None, vertices, fields)
    put('blinker_R', None, vertices*[-1, 1, 1], {k: [f[::-1] for f in fs] for k, fs in fields.items()})


indicator_bowl()


# REC12759-1_29 and _40. Only the panels flanking the plate are fluted
# horizontally. Their bottom edge meets the shelf for the plate lights.
deck = rested([bpy.data.objects['body_bootlid']])
for height in np.linspace(0.223, 0.350, 15):
    line = [(x, height) for x in np.linspace(.311, .643, 9)]
    paired('body_bootlid', 'dark', laid(deck, 'rear', line, (-.0025, .0025), .003, follow=.0007))


def rear_garnish():
    # A shallow tinted strip across the full lid. Follow the plan curvature
    # of the panel, including where the plate recess cuts into its centre.
    sections = []
    for x in np.linspace(-644, 644, 29):
        y = 2329 - 36*(x/644)**2
        inner = min(1, max(0, (340-abs(x))/45))
        sections.append(np.array([(x, y+dy, z) for dy, z in
                                  [(-7, 144), (-1, 144), (0, 147), (0, 209), (-1, 213),
                                   (-4, 215), (-9-34*inner, 215), (-9-34*inner, 192)]])/1000)
    points, bands, ends = skinned(sections)
    put('body_bootlid', 'black', points, [f for row in bands for f in row]+ends)
    # Fine vertical facets share one skin. Recess every other station to
    # catch light without a forest of separate bars across the lower strip.
    points, faces = [], []
    for i, x in enumerate(np.linspace(-640, 640, 321)):
        y = 2330.5 - 36*(x/644)**2 + (i % 2)*1.5
        points.extend([(x, y, 150), (x, y, 206)])
        if i:
            a = 2*i
            faces.extend([(a-2, a-1, a), (a, a-1, a+1)])
    put('body_bootlid', 'dark', np.array(points)/1000, faces)
    # Bridge the gap under the painted upper edge, above the number plate.
    top = np.array([(x, y, z) for x in (-346, 346) for y in (2256, 2310)
                    for z in (344, 363)])/1000
    put('body_bootlid', 'black', top, solid(top, BOX, top.mean(axis=0)))
    # Returns close the sides of the recess behind the plate. Two small
    # rectangular lenses face upwards from the shelf underneath it.
    for side in (-1, 1):
        for colour, xs, ys, zs in [
                ('black', (284, 308), (2258, 2310), (210, 348)),
                ('dark', (100, 182), (2297, 2320), (213, 217)),
                ('chrome', (108, 174), (2301, 2316), (216, 219))]:
            corners = np.array([(side*x, y, z) for x in xs for y in ys for z in zs])/1000
            put('body_bootlid', colour, corners, solid(corners, BOX, corners.mean(axis=0)))


# Continuous narrow horizontal ribs with a small reveal behind each lip.
grille = rested([bpy.data.objects['body_grille']])
for height in np.linspace(0.062, 0.214, 13):
    ends = 0.351 if height < 0.2 else 0.346
    path = [(x, height) for x in np.linspace(0, ends, 6)]
    points, faces, edges = laid(grille, 'front', path, (-0.003, 0.003),
                               0.010, half=True, follow=0.00055)
    # Close only the exposed end. The inner end meets its mirror.
    tip = len(points)-4
    cap = solid(points, [tuple(range(tip, tip+4))], points[:4].mean(axis=0))
    paired('body_grille', 'dark', (points, faces+cap, edges))
front_shell = rested([bpy.data.objects['body_bumper_front']])

# The rear wiper is a separate loose part.
put('wiper_rear', 'black', *laid(tree, 'top', [(0.02, -2.07), (-0.36, -2.03)], (-0.012, 0.012), 0.02))
# The front plate sits directly over the bumper crease.
depth = 1.998
corners = blender([(x, y, depth + out) for out in (-0.02, 0.006) for x in (-0.25, 0.25) for y in (-0.123, -0.013)])
BOX = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
put('plate_front', 'plate', corners, solid(corners, BOX, corners.mean(axis=0)))
rear_garnish()
# Seat the full plate clear of the tilted recess floor.
corners = np.array([(x, 2300 - .17*(z-225) + out, z)
                    for out in (-9, 0) for x in (-270, 270) for z in (225, 337)])/1000
put('plate_rear', 'plate', corners, solid(corners, BOX, corners.mean(axis=0)))

# The wheel: the left front one, as the game takes it. The source's wheels have their middles at z = 1.035 and
# -1.431 and y = -0.211, taken from the rims (the middle of their windows and of the circle the windows end on,
# on all four wheels within 3 mm), their outer faces at x = 0.879 and tyres 0.636 m across, measured from that
# middle down to the ground and along seven more rays. (blender/cast_wheel.py's circle through the tyres' lower
# edges had its middle 15 mm higher and was 0.67 m across; round that middle the rim came out as a fan of
# wedges.) The tyre's inner side is
# grown into the wheel house, so its width, 0.22 m, is a guess from its outer half. The tyre is that section
# (radius, x) turned round the axle from bead to bead and the rim is measured on the source (below), both at the
# source's size about SOURCE. The game puts its copies of the wheel where the physics has the wheels, which is
# where the source has them (asked for 2026-12-04): 0.769 m from the car's middle, a radius of 0.318 m over the
# ground.
SOURCE, BEAD, TREAD = (0.769, -0.211, 1.035), 0.21, 0.318
FRONT, BACK = (0.769, -0.212, 1.0353), (0.769, -0.212, -1.4297)
WHEEL, REAR = (0.7785, -0.20, FRONT[2]), (0.7785, -0.20, BACK[2])  # where the wheel houses are hung
TYRE = [(BEAD, -0.100, 'rubber'), *tyre_section([(0.230, 0.105), (0.260, 0.11)], TREAD),  # the Sora II's shoulder (blender/cast_tyre.py)
        (BEAD, 0.100, 'white'), (BEAD - 0.004, 0.100, None)]  # the last band only gives the wheel the rim's colour
TYRE = [(r, SOURCE[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(SOURCE)[0], TYRE_STEPS))
tyre_cuts(put, blender, SOURCE, 0.11, TREAD)

# The slots in the front bumper. The opening's edge goes 4 cm in, and its back lies deeper, so from below one
# would see past the edge into the bumper. Black walls run from 1 cm under the slot's rim straight in to behind its back (as the
# Sora's well() does).
lift, flat, _ = frame(BUMPER_VIEW, 1)
outline = np.array([q for q in MEASURED['intake_edge'][1] if q[0] >= 0])
uv, h = flat(np.array([v.co for v in bpy.data.objects['body_bumper_front'].data.vertices]))
away = np.linalg.norm(uv[None] - outline[:, None], axis=2)  # the bumper's face at each point: the highest of
rim_at = np.array([h[d <= max(0.012, np.sort(d)[2])].max() for d in away])  # what lies by it, its rim among them
back_at = flat(np.array([v.co for v in bpy.data.objects['body_intake'].data.vertices]))[1].min() - 0.01
for side in (1, -1):
    n = len(outline)
    points = np.vstack([lift(outline, rim_at - 0.01), lift(outline, np.full(n, back_at))]) * [side, 1, 1]
    walls = solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], points.mean(axis=0) * [0, 1, 1])
    put('body_bumper_front', 'black', points, [f[::-1] for f in walls])


def intake_dividers():
    """quattro-front: split both rows at the centreline and either side.
    Loft their common face first so the crossings have no internal caps."""
    stations = [0, 19, 100, 200, 300, 354, 392, 480, 560, 610, 656]
    xs = [-x for x in stations[:0:-1]] + stations
    levels = [-226, -192, -178, -145]
    points, faces, rim = [], [], {}
    for z in levels:
        for x in xs:
            # Follow the upper and lower edges independently. The lower
            # aperture leans further inboard as it turns around the chin.
            top = np.interp(abs(x), stations, [128, 128, 121, 117, 112, 108, 104, 96, 82, 71, 58])
            bottom = np.interp(abs(x), stations, [72, 72, 70, 67, 57, 50, 44, 27, 9, -5, -16])
            reach = np.interp(z, [-224, -148], [bottom, top])
            points.append((x, -(1820 + reach), z))

    n = len(xs)
    for j in range(3):
        for i, x in enumerate(xs[:-1]):
            if j != 1 and min(abs(x), abs(xs[i+1])) not in (0, 354):
                continue
            k = j*n+i
            quad = [k, k+1, k+n+1, k+n]
            faces.extend([(k, k+1, k+n+1), (k, k+n+1, k+n)])
            for a, b in zip(quad, quad[1:]+quad[:1]):
                if (b, a) in rim:
                    del rim[b, a]
                else:
                    rim[a, b] = True
    # Return the cut edges into the black air duct.
    inside = {}
    for a, b in rim:
        for i in (a, b):
            if i not in inside:
                inside[i] = len(points)
                x, y, z = points[i]
                points.append((x, y+37, z))
        faces.extend([(b, a, inside[a]), (b, inside[a], inside[b])])
    used = sorted({i for face in faces for i in face})
    remap = {i: k for k, i in enumerate(used)}
    put('body_bumper_front', 'paint', np.array(points)[used]/1000,
        [tuple(remap[i] for i in f) for f in faces],
        [(remap[a], remap[b]) for a, b in rim])


intake_dividers()

def bumper_vents():
    """quattro-front-detail: two throats and a painted bridge inboard of each indicator."""
    # Follow the bend of the bumper and the step below its belt.
    def point(x, z, inset=0):
        reach = np.interp(x, [525, 580, 630, 675], [1953, 1943, 1932, 1921])
        setback = np.interp(z, [-101, -75, -67, -16], [15, 9, 2, 2])
        return (x, -reach + setback + inset, z)

    for low, high in [(-100, -59), (-59, -16)]:
        points, fields, sharp = [], {'paint': [], 'black': []}, []
        for j, (left, right, bottom, top, radius, depth) in enumerate([
                (527, 677, low, high, 2, -4),
                (532, 648, low+5, high-5, 5, 0),
                (535, 645, low+8, high-8, 3, 4),
                (536, 644, low+9, high-9, 2, 36)]):
            for x, z in [(left, bottom+radius), (left+radius, bottom),
                         (right-radius, bottom), (right, bottom+radius),
                         (right, top-radius), (right-radius, top),
                         (left+radius, top), (left, top-radius)]:
                points.append(point(x, z, depth))
            if j:
                for i in range(8):
                    a, b = 8*(j-1)+i, 8*(j-1)+(i+1)%8
                    faces = fields['paint' if j < 3 else 'black']
                    faces.append((a, b, b+8))
                    faces.append((a, b+8, a+8))
                    if j > 1:
                        sharp.append((a, b))
        points.append(point(590, (low+high)/2, 38))
        fields['black'].extend((24+i, 24+(i+1)%8, 32) for i in range(8))
        for sign in (-1, 1):
            put('body_bumper_front', None, np.array(points)*[sign, 1, 1]/1000,
                {k: [f[::sign] for f in faces] for k, faces in fields.items()}, sharp)


bumper_vents()


# The pale towing eye emerges from the upper slot on the car's left.
# It is horizontal in the oblique view (_36).
def towing_eye():
    points, faces = [], []
    for i in range(20):
        a = i*math.tau/20
        for j in range(8):
            b = j*math.tau/8
            radius = .021 + .006*math.cos(b)
            points.append((.475 + radius*math.cos(a), -1.921 + radius*math.sin(a), -.161 + .006*math.sin(b)))
            k, l = 8*i, 8*((i+1) % 20)
            t = (j+1) % 8
            faces.extend([(k+j, l+j, l+t), (k+j, l+t, k+t)])
    put('body_bumper_front', 'paint', points, faces)
    put('body_bumper_front', 'paint', *rod((.475, -1.901, -.161), (.475, -1.897, -.136), .007, 10))


towing_eye()


# Continue the two black throats round the chin. Sample the painted shell in
# unrolled coordinates, then loft the recessed backs and the three raised lips
# together. Each return closes into the bumper just before the arch.
def chin_returns():
    lift, flat, facing = frame(BUMPER_VIEW, 1)
    profile = [(-140, -3), (-144, 9), (-148, 12), (-151, 6), (-174, 6),
               (-178, 15), (-192, 15), (-196, 4), (-218, 4), (-222, 11),
               (-225, 7), (-230, -4)]
    controls = []
    for u in np.linspace(0.682, 1.014, 18):
        uv = np.array([(u, y/1000) for y, _ in profile])
        hits = [front_shell.ray_cast(Vector(p), Vector(-n))[0] for p, n in zip(lift(uv, 1), facing(uv))]
        valid = [j for j, hit in enumerate(hits) if hit is not None]
        assert len(valid) >= 8, (u, valid)
        depth = flat(np.array([hits[j] for j in valid]))[1]
        controls.append([u, *np.interp(uv[:, 1][::-1], uv[valid, 1][::-1], depth[::-1])[::-1]])
    curve = spline(controls, 160).T
    rings = []
    for u in np.linspace(0.644, 0.961, 23):
        taper = np.clip((0.961-u)/0.024, 0, 1)
        uv = np.array([(u, (-185 + (y+185)*(0.89+0.11*taper))/1000) for y, _ in profile])
        at = np.array([np.interp(u, curve[0], row) for row in curve[1:]])
        at = np.interp(uv[:, 1], np.array(profile[::-1])[:, 0]/1000, at[::-1])
        depth = at + np.array(profile)[:, 1]*0.001*taper - 0.008*(1-taper)
        # Clear the rounded lip at the old end of the opening.
        depth[1:4] += np.array([0.004, 0.008, 0.009]) * np.clip((0.71-u)/0.045, 0, 1)
        # A painted upright separates the long slots from the short corner pair.
        web = np.clip((.036-abs(u-.687))/.018, 0, 1)
        depth[2:10] += web*(np.interp(np.arange(2, 10), [2, 5, 6, 9], depth[[2, 5, 6, 9]])-depth[2:10])
        rings.append(lift(uv, depth))
    points, bands, _ = skinned(rings)
    fields = {'black': [], 'paint': []}
    for i, faces in enumerate(bands[:-1]):
        for face in faces:
            span = min(face)//len(profile)
            dark = i in (2, 3, 4, 6, 7, 8) and span not in (2, 3)
            fields['black' if dark else 'paint'].append(face)
    put('body_bumper_front', None, points, fields)
    put('body_bumper_front', None, points*[-1, 1, 1],
        {colour: [f[::-1] for f in faces] for colour, faces in fields.items()})


chin_returns()
# quattro-side, quattro-side-2 and quattro-front-fender. The small smoked
# repeater sits level with the headlamp. Seat the gasket on each wing and
# roll the projecting lens back to a narrow highlight around its face.
for side, tag in ((1, '_L'), (-1, '_R')):
    name = 'body_wing' + tag
    wing_shell = rested([bpy.data.objects[name]])
    seat, axis, _, _ = wing_shell.ray_cast(Vector((side*1.1, -1.55, .13)), Vector((-side, 0, 0)))
    repeater = [(0, -.003, 'black'), (1, -.003, 'black'), (1, .002, 'black'),
                ((.94, .92), .004, 'black'), ((.91, .88), .012, 'dark'),
                ((.81, .73), .015, 'black'), (0, .016, 'black')]
    put(name, None, *cast_lamp.unit(seat, axis, (0, 0, 1), (.024, .015), repeater, sides=16, power=6))

# The car's underside, laid out for four-wheel drive with a five-cylinder engine lengthwise ahead of the front
# axle: a flat black floor 6 cm above the body's lower edge; over each wheel half a barrel 5 cm clear of the tyre,
# from a wall at |x| = 0.45 out to 0.82, which is inside the wings; under the floor the engine with the gearbox
# behind it, a cross member, a propeller shaft down the middle to the rear differential, drive shafts to all four
# hubs, lower arms, a fuel tank ahead of the rear axle and the exhaust down the left side. Nothing but the rear
# silencer hangs lower than LOWEST, the body's lower edge, so none of it shows under the car from the side. It is
# closed all round, so that nobody sees in under the car or through it: the floor's ends reach out to the
# bumpers' lower edges, its sides down to the body's, and the skirts' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.21, -0.268, 0.36, 0.45, 0.82
END = HOUSE * np.cos(np.radians(15))  # from an axle to where its barrel ends, level with the floor
AHEAD, BEHIND, BETWEEN = WHEEL[2] + END, REAR[2] - END, (WHEEL[2] - END, REAR[2] + END)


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
    if name == 'rear_bumper_low':
        # Raise the boot floor above the can, keeping the wheel-house seam.
        n = len(points)
        points = np.vstack([points, (0, 2.08, -.065), (side*.305, 2.08, -.075)])
        outline = [0, n, *range(1, n)]
        fan = [(n+1, a, b) for a, b in zip(outline, outline[1:]+outline[:1])]
    put('body_floor', 'black', points, solid(points, fan, points.mean(axis=0) + (0, 0, 1)))


low = seams['body_low'][np.argsort(-seams['body_low'][:, 1])]  # Blender's Y is -z: from the rear forwards
plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
for side in (1, -1):
    apron('bumper_low', AHEAD, side)
    apron('rear_bumper_low', BEHIND, side)
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the body's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    zs = np.linspace(*BETWEEN, 7)
    xs = np.interp(zs, -low[:, 1], low[:, 0]) - 0.004
    for k in range(6):
        plate([(side * 0.74, FLOOR, zs[k]), (side * xs[k], LOWEST + 0.004, zs[k]),
               (side * xs[k + 1], LOWEST + 0.004, zs[k + 1]), (side * 0.74, FLOOR, zs[k + 1])])
    for k, wheel in ((0, WHEEL), (6, REAR)):
        points = blender([(side * 0.74, FLOOR, zs[k]), (side * xs[k], LOWEST + 0.004, zs[k]), (side * xs[k], FLOOR, zs[k])])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2)], blender((side * 0.76, FLOOR, 2 * zs[k] - wheel[2]))[0]))
    for _, y, z in (WHEEL, REAR):
        turn = np.radians(np.linspace(-15, 195, 13))
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.16, 0.16), (LOWEST, FLOOR), (1.10, 1.42)),  # the five-cylinder engine
                           ('chrome', (-0.14, 0.14), (-0.262, FLOOR), (0.53, 1.10)),  # gearbox and centre differential
                           ('dark', (-0.50, 0.50), (-0.255, FLOOR), (0.84, 0.90)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.262, FLOOR), (-1.53, -1.33)),  # rear differential
                           ('dark', (-0.40, 0.18), (-0.255, FLOOR), (-1.18, -0.78)),  # fuel tank
                           ('dark', (0.22, 0.40), (LOWEST, FLOOR), (-0.60, 0.00))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.24
RODS = [('dark', 0.025, 6, (0.0, -0.238, 0.53), (0.0, -0.238, -1.33)),  # propeller shaft
        ('chrome', 0.025, 6, (0.31, PIPE, 1.10), (0.31, PIPE, 0.00)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.025, 6, (0.31, PIPE, -0.60), (0.31, PIPE, -1.24)),  # past the tank
        ('chrome', 0.025, 6, (0.31, PIPE, -1.24), (0.40, PIPE, -1.95))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.14, -0.235, FRONT[2]), (side * 0.62, FRONT[1], FRONT[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.245, 0.87), (side * 0.64, -0.24, 1.02)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.235, BACK[2]), (side * 0.62, BACK[1], BACK[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.245, -1.18), (side * 0.64, -0.24, -1.41))]  # rear lower arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))


# quattro-rear and quattro-boot. Transverse oval can with folded end seams,
# a short collector on the left and two thin rolled rims with dark bores.
def rear_exhaust():
    angle = np.arange(24)*np.pi/12
    rings = []
    for x, scale in [(-286, .89), (-282, 1), (-278, 1.03), (-274, 1),
                     (183, 1), (187, 1.03), (191, 1), (195, .89)]:
        rings.append([(x, 2085+scale*101*np.cos(t), -213+scale*75*np.sin(t)) for t in angle])
    sectioned_part('exhaust', rings, ['dark', 'chrome', 'chrome', 'chrome',
                                      'chrome', 'chrome', 'dark'], (0, 2, 5, 7))

    # Feed the can from the existing pipe under the axle.
    put('exhaust', 'dark', *rod((.400, 1.95, -.24), (.158, 2.035, -.235), .026, 12))
    put('exhaust', 'dark', *rod((.172, 2.10, -.242), (.402, 2.10, -.242), .044, 16))
    for x in (299, 401):
        rings = []
        for y, r in [(2090, 33), (2130, 40), (2180, 46), (2363, 46), (2368, 47),
                     (2371, 46), (2372, 44), (2370, 42), (2365, 41), (2220, 41)]:
            rings.append([(x+r*np.cos(t), y, -253+r*np.sin(t)) for t in angle])
        sectioned_part('exhaust', rings, ['dark']+['chrome']*6+['black']*2, (0, 2, 7, 9))


rear_exhaust()

# What is inside the headlamp (blender/cast_lamp.py): one black housing under the glass, in it a small round lamp at the
# inner end and a large rounded-box one beside it, each a reflector bowl that lights with the headlights and a shield on
# its bulb, over a plate that glows a little too ('diffuser'), as on the Kvarn. The glass is measured as a plane fitted to the left lamp's points, its outline
# is the edge of its faces; the rim stands just behind its farthest-back point. The right lamp is the left's mirror image.
# The top and bottom rails run from the grille round the corner glass.
# Shrink the actual panes first so the bowls below are fitted to the new aperture.
for tag in ('_L', '_R'):
    name = 'headlight' + tag
    for co, groups, _, _, _, normals in CHUNKS[name]:
        pane_edge = cast_lamp.edge([tuple(f) for f in groups[0][0]])
        old = co.copy()
        co[:, 2] = 0.137 + (co[:, 2]-0.137)*0.835
        normals[:, 2] /= 0.835
        normals /= np.maximum(1e-10, np.linalg.norm(normals, axis=1, keepdims=True))
        for upper in (False, True):
            rail = [i for i in pane_edge if (old[i, 2] > 0.221 if upper else old[i, 2] < 0.055)]
            rail.sort(key=lambda i: abs(co[i, 0]))
            outside = old[rail].copy()
            outside[:, 2] += 0.002 if upper else -0.002
            offset = outside.copy()
            offset[:, 2] = 0
            offset[:, 1] += 1.65
            offset[:, 0] = np.sign(outside[:, 0])*np.maximum(0.008, abs(outside[:, 0])-0.69)
            offset /= np.linalg.norm(offset, axis=1, keepdims=True)
            points = np.vstack([outside + offset*0.003, co[rail]+offset*0.005,
                                co[rail]-offset*0.009, outside-offset*0.009])
            n = len(rail)
            faces = []
            for j in range(3):
                for i in range(n-1):
                    a = j*n+i
                    quad = (a, a+1, a+n+1, a+n)
                    faces += solid(points, [quad], points[[i, i+n, i+2*n, i+3*n]].mean(axis=0))
            put(name, 'black', points, faces, [(i, i+1) for i in range(n, 2*n-1)])
    # Black divider between the clear front panel and the return round the wing.
    sign = 1 if tag == '_L' else -1
    put(name, 'black', *box((sign*0.718, sign*0.722), (-1.815, -1.798), (0.063, 0.212), top=True))
    refresh(name)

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
width, height = np.ptp(shape, axis=0)
right = np.cross((0, 0, 1), aim)
right /= np.linalg.norm(right)  # outwards on the left lamp: the glass's inner end is its negative side
# REC12759-1_33 and _39: the inner round bowl almost touches the
# rectangular one. Both polished rims sit close to the glass.
round_r = 0.471 * height
round_at = -width/2 + round_r + .009
big_from = round_at + round_r + .004
big_half = ((width/2 - .007 - big_from)/2, .469 * height)
big_at = big_from + big_half[0]


def reflector(at, half, power):
    centre = mid + at * right
    return (cast_lamp.unit(centre, aim, (0, 0, 1), half,
                           [(1, behind-.010, 'chrome'), (.978, behind-.007, 'chrome'),
                            (.943, behind-.009, 'lamp'), (.81, behind-.026, 'lamp'),
                            (.46, behind-.048, 'lamp'), (0, behind-.055, 'lamp')], power=power),
            cast_lamp.unit(centre, aim, (0, 0, 1), (.019, .014) if power > 2 else (.012, .012),
                           [(1, behind-.046, 'chrome'), (.94, behind-.038, 'diffuser'),
                            (0, behind-.034, 'diffuser')], power=power, sides=20))


innards = cast_lamp.together(
    cast_lamp.unit(mid, aim, (0, 0, 1), None, [(1.0, behind, 'black'), (1.0, behind - 0.08, 'black'), (0.0, behind - 0.08, 'black')],
                   outline=shape),
    # The reflector plate the whole glass has, behind the bowls ('diffuser': chrome that glows when the lamp is lit).
    cast_lamp.unit(mid, aim, (0, 0, 1), None,
                   [(1.0, behind, 'black'), (0.984, behind, 'chrome'), (0.975, behind - 0.070, 'diffuser'),
                    (0.0, behind - 0.072, 'diffuser')], outline=shape),
    *reflector(round_at, (round_r, round_r), 2.0),
    *reflector(big_at, big_half, 3.5),
)
put('headlight_L', None, *innards)
put('headlight_R', None, innards[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in innards[1].items()})
# The brake, behind the spokes, as parts of their own (blender/brakes.py): 'disc', which the game spins with the
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). A rally car has the largest from the
# start (BUILT_IN in src/career/career.ts): a slotted and drilled 320 mm disc and a long red caliper. DEEP is where
# the rim tool measured the source's disc. The photographs do not show the caliper: it is behind the front axle.
DEEP = 0.042
BRAKE = lay_brakes(put, blender, SOURCE, DEEP, 0.160, 0.160, 180, 'works', front=0.075)

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam

# Preserve the planar facets of the flange, centre and tab through the
# millimetre export. Leave the rounded edges with their own shading.
cap = bpy.data.objects['body_fuel_cap'].data
for face in cap.polygons:
    if face.normal.dot(cap_normal) > .9999:
        cap.attributes['lip'].data[face.index].value = False
        for i in face.vertices:
            cap.attributes['shade'].data[i].vector = cap_normal
cap.update()

# Keep the reflecting plane flat after millimetre rounding. Averaging the
# normals of the rounded rim triangles otherwise creases the reflection.
for tag in ('_L', '_R'):
    mesh = bpy.data.objects['mirror'+tag].data
    glass = mesh.materials.find('glass')
    pane = [face for face in mesh.polygons if face.material_index == glass]
    normal = sum((face.normal*face.area for face in pane), Vector()).normalized()
    for i in {i for face in pane for i in face.vertices}:
        mesh.attributes['shade'].data[i].vector = normal
    mesh.update()

for name in ('body_floor', 'body_bumper_front', 'body_fuel_cap', 'wiper_rear', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it

def bumper_crease():
    """Stamp the belt behind the plate and from each lamp pocket to the arch."""
    from mathutils.geometry import delaunay_2d_cdt

    mesh = bpy.data.objects['body_bumper_front'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lift, flat, _ = frame(BUMPER_VIEW, 1)
    uv = flat(np.array([v.co for v in bm.verts]))[0]*1000
    # Cut a band out of the painted skin only. Keep the lamp walls, folded
    # edges, upper moulding and the lip of the cooling slots in place.
    patch = {f for f in bm.faces if not mesh.attributes['lip'].data[f.index].value
             and min(v.co.z for v in f.verts) < -0.035 and max(v.co.z for v in f.verts) > -0.123}
    boundary = [e for e in {e for f in patch for e in f.edges}
                if sum(f in patch for f in e.link_faces) == 1]
    verts = sorted({v for e in boundary for v in e.verts}, key=lambda v: v.index)
    index = {v: i for i, v in enumerate(verts)}
    edges = [(index[e.verts[0]], index[e.verts[1]]) for e in boundary]
    coords = [Vector(uv[v.index]) for v in verts]
    footprint = BVHTree.FromPolygons([(*p, 0) for p in uv], [[v.index for v in f.verts] for f in patch])
    mat = next(iter(patch)).material_index
    bmesh.ops.delete(bm, geom=list(patch), context='FACES')

    # Unrolled distance, depth above the bumper guide at the top and bottom
    # of the band (mm). The break runs between the lamps and resumes beyond.
    centre = [(0, 178, 154), (140, 176, 152), (240, 172, 146),
              (330, 160, 137), (440, 145, 123), (529, 132, 112)]
    flank = [(812, 36, 16), (839, 22, 6), (884, 13, 1),
             (934, 18, 5), (1020, 31, 14), (1120, 41, 24), (1210, 48, 34)]
    for stations, run in ((centre, np.linspace(-523, 523, 29)),
                          (flank, np.linspace(816, 1196, 15)),
                          (flank, np.linspace(-1196, -816, 15))):
        curve = spline(stations, 160).T

        def section(s):
            upper, lower = [np.interp(abs(s), curve[0], row) for row in curve[1:]]
            fade = np.clip((1210-abs(s))/45, 0, 1)
            belt = upper-2
            step = belt-8*fade
            return [(-38, upper), (-66, belt+0.6*fade), (-69, belt),
                    (-73, belt-6.5*fade), (-76, step), (-100, step*0.68+lower*0.32),
                    (-118, lower)]

        def point(s, i):
            y, depth = section(s)[i]
            return Vector(lift(np.array([[s, y]])/1000, depth/1000)[0])

        prev = {}
        for s in run:
            for i, (y, _) in enumerate(section(s)):
                if footprint.ray_cast((s, y, 1), (0, 0, -1))[0] is None:
                    continue
                v = bm.verts.new(point(s, i))
                along = point(s+1, i)-point(s-1, i)
                lo, hi = max(0, i-1), min(6, i+1)
                down = point(s, hi)-point(s, lo)
                if i == 4:
                    down = point(s, 5)-point(s, 4)
                v[shade] = down.cross(along).normalized()
                if i in prev and 1 <= i <= 4:
                    edges.append((prev[i], len(verts)))
                prev[i] = len(verts)
                verts.append(v)
                coords.append(Vector((s, y)))
    out = delaunay_2d_cdt(coords, sorted(edges), [], 0, 1e-5)
    assert len(out[0]) == len(verts)
    mapped = [verts[ids[0]] for ids in out[3]]
    for tri in out[2]:
        c = sum((out[0][i] for i in tri), Vector((0, 0)))/3
        if footprint.ray_cast((*c, 1), (0, 0, -1))[0] is not None:
            f = bm.faces.new([mapped[i] for i in tri])
            f.material_index = mat
            f.smooth = True
    bm.normal_update()
    assert all(v.link_faces and all(e.is_contiguous for e in v.link_edges) for v in verts[len(index):])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


bumper_crease()


def rear_apron():
    """REC12759-1, views 32 and 40. Recess the slope below the reflectors,
    raise its lower crease and roll the valance around the left exhaust."""
    from mathutils.geometry import delaunay_2d_cdt

    obj = bpy.data.objects['body_bumper_rear']
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lift, flat, _ = frame(REAR_BUMPER_VIEW, 1)
    uv, depth = flat(np.array([v.co for v in bm.verts]))
    uv *= 1000
    depth *= 1000

    def relief(x):
        # The opening crosses the centreline above the transverse can.
        return np.interp(abs(x), [0, 440, 455, 470, 480, 490], [50, 50, 48, 41, 28, 0])

    # The floor fan ends on the inside of the rolled edge.
    for v in bpy.data.objects['body_floor'].data.vertices:
        if v.co.y > 2.24 and abs(v.co.z + .216) < .001:
            v.co.z += relief(v.co.x * 1000) / 1000

    skin = {f for f in bm.faces if not mesh.attributes['lip'].data[f.index].value}
    skirt = {f for f in skin if f.calc_center_median().z < -.175}
    boundary = [e for e in {e for f in skirt for e in f.edges}
                if sum(f in skirt for f in e.link_faces) == 1]
    loop = [min((v for e in boundary for v in e.verts), key=lambda v: v.index)]
    for _ in range(len(boundary)-1):
        loop.append(next(e.other_vert(loop[-1]) for e in loop[-1].link_edges
                         if e in boundary and e.other_vert(loop[-1]) not in loop))

    # Keep both sides of each folded join together and fade out at the arch.
    for v in bm.verts:
        u, z = uv[v.index]
        if z > -31:
            continue
        fade = np.clip((1140-abs(u))/200, 0, 1)
        slope = np.clip((-z-34)/139, 0, 1)
        lip = np.clip((-z-177)/41, 0, 1)
        inset = np.clip((823-abs(u))/68, 0, 1)
        h = depth[v.index] + fade*(9*slope*(1-lip) - 8*inset*(1-slope))
        z += 30*fade*slope*(1-lip) + lip*relief(u)
        v.co = lift(np.array([[u, z]])/1000, h/1000)[0]

    # Re-triangulate the skirt inside its rolled perimeter. Two constrained
    # lines form the narrow black trim, interrupted at the pipe opening.
    uv, depth = flat(np.array([v.co for v in loop]))
    coords = [Vector(p*1000) for p in uv]
    lower = sorted((p.x, d) for p, d in zip(coords, depth) if abs(p.y+218)<1)
    xs, heights = zip(*lower)
    skin -= skirt
    bmesh.ops.delete(bm, geom=list(skirt), context='FACES')
    edges = []
    trim = set()
    outline = list(range(len(loop)))
    for start, end in [(-1160, -498), (498, 1160)]:
        prev = None
        for u in np.linspace(start, end, round((end-start)/25)+1):
            i = len(loop)
            for z in (-213, -209):
                coords.append(Vector((u, z)))
                h = np.interp(u, xs, heights)
                loop.append(bm.verts.new(lift(np.array([[u, z]])/1000, h+.002)[0]))
            trim.update((i, i+1))
            edges.append((i, i+1))
            if prev is not None:
                edges.extend([(prev, i), (prev+1, i+1)])
            prev = i
    out = delaunay_2d_cdt(coords, edges, [outline], 2, 1e-5)
    assert len(out[0]) == len(loop)
    for tri in out[2]:
        ids = [out[3][i][0] for i in tri]
        f = bm.faces.new([loop[i] for i in reversed(ids)])
        f.material_index = mesh.materials.find('black' if trim.issuperset(ids) else 'paint')
        f.smooth = True
        skin.add(f)
    bm.normal_update()
    for v in bm.verts:
        if v.co.z < -.033:
            ns = [f.normal for f in v.link_faces if f in skin]
            if ns:
                v[shade] = sum(ns, Vector()).normalized()
    assert all(e.is_contiguous for v in loop for e in v.link_edges if len(e.link_faces) == 2)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj['lopsided'] = 1  # exhaust opening


rear_apron()


# REC12759-1_30, _32, _36 and _41. The crease meets the door at
# belt height, then tapers into each lamp. Stations in mm along the car,
# inner and outer tangencies given as (half width, height).
FRONT_SHELF = [(578, 859, 242, 865, 236), (705, 855, 246, 879, 235),
               (870, 849, 249, 890, 236), (1035, 841, 248, 893, 234),
               (1260, 830, 242, 881, 228), (1450, 819, 232, 856, 219),
               (1600, 809, 218, 838, 207), (1705, 800, 200, 820, 191),
               (1730, 797, 194, 811, 187)]

REAR_SHELF = [(597, 860, 247, 866, 241), (735, 857, 253, 873, 245),
              (950, 855, 266, 881, 255), (1200, 851, 276, 892, 263),
              (1430, 845, 281, 895, 267), (1630, 838, 282, 885, 268),
              (1840, 826, 276, 866, 262), (2040, 813, 270, 840, 259),
              (2145, 806, 262, 818, 255)]


def resurface(name, side, fore, inside, stations, *, grid_edges=False):
    """Replace only the selected skin. Keep its non-convex outline and
    constrain the longitudinal creases between successive sections."""
    from mathutils.geometry import delaunay_2d_cdt

    mesh = bpy.data.objects[name].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    skin = {f for f in bm.faces if not mesh.attributes['lip'].data[f.index].value}

    def uv(v):
        return Vector((-fore*v.co.y*1000, v.co.z*1000))

    remove = {v for v in bm.verts if inside(v) and all(f in skin for f in v.link_faces)}
    patch = {f for v in remove for f in v.link_faces}
    border = sorted({v for f in patch for v in f.verts} - remove, key=lambda v: v.index)
    idx = {v: i for i, v in enumerate(border)}
    edges = [(idx[e.verts[0]], idx[e.verts[1]]) for e in {e for f in patch for e in f.edges}
             if sum(f in patch for f in e.link_faces) == 1]
    # The projection of the old triangles defines the exact extent, including concave ends.
    footprint = BVHTree.FromPolygons([(*uv(v), 0) for v in bm.verts],
                                      [[v.index for v in f.verts] for f in patch])
    mat = next(iter(patch)).material_index
    bmesh.ops.delete(bm, geom=list(remove), context='VERTS')
    verts = border[:]
    prev = {}
    for j, point, normal, constrain in stations:
        if footprint.ray_cast((point[1]*-fore, point[2], 1), (0, 0, -1))[0] is None:
            prev.pop(j, None)
            continue
        v = bm.verts.new(Vector(point)*.001)
        v[shade] = normal
        if constrain and j in prev:
            edges.append((prev[j], len(verts)))
        # Keep steep, raked grille edges from being cut across by a diagonal.
        if grid_edges and j and prev.get(j-1) == len(verts)-1:
            edges.append((len(verts)-1, len(verts)))
        prev[j] = len(verts)
        verts.append(v)
    out = delaunay_2d_cdt([uv(v) for v in verts], sorted(edges), [], 0, 1e-5)
    assert len(out[0]) == len(verts), name
    mapped = [verts[ids[0]] for ids in out[3]]
    for tri in out[2]:
        c = sum((out[0][i] for i in tri), Vector((0, 0)))/3
        if footprint.ray_cast((*c, 1), (0, 0, -1))[0] is not None:
            f = bm.faces.new([mapped[i] for i in (tri[::-1] if side*fore > 0 else tri)])
            f.material_index = mat
            f.smooth = True
    bm.normal_update()
    assert all(v.link_faces and all(e.is_contiguous for e in v.link_edges) for v in verts[len(border):])
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def pressing(name, side, sections, fore):
    """Retriangulate only the shoulder between the original perimeter and wheel lip."""
    samples = spline(sections, 301).T
    start, stop = samples[0, 0], samples[0, -1]

    def profile(d):
        a, h, b, k = [np.interp(d, samples[0], row) for row in samples[1:]]
        r = min(7, (b-a)*0.30)
        return [(a-3, h+15), (a, h+4), (a+r, h-1), (b-r, k+2),
                (b, k-2), (b+2, k-10), (b+3, k-28),
                (b+4, k-46), (b+4.5, k-62)]

    def inside(v):
        d, z = -fore*v.co.y*1000, v.co.z*1000
        if v.co.x*side < 0.72 or not start-12 < d < stop+12:
            return False
        row = profile(d)
        return row[-1][1]-16 < z < row[0][1]+23

    def stations():
        for d in np.linspace(start, stop, round((stop-start)/48)+1):
            row = profile(d)
            for j, (x, z) in enumerate(row):
                along = np.subtract(profile(d+1)[j], profile(d-1)[j])
                across = np.subtract(row[min(j+1, len(row)-1)], row[max(0, j-1)])
                if j in (2, 3):
                    across = np.subtract(row[3], row[2])
                dx, dz = across
                n = Vector((-side*dz, fore*(dx*along[1]-dz*along[0])/2, dx)).normalized()
                yield j, (side*x, -fore*d, z), n, j < 6

    resurface(name, side, fore, inside, stations())


def rocker_fold(name, side, rear):
    """REC12759-1_30 and _41: continue the lip under the door to the arch.
    Keep the cast perimeter and folded edges, including the door gaps."""
    def inside(v):
        return not rear or (v.co.z < -.191 and .519 < v.co.y < 1.074)

    def stations():
        # Upper crease, sloping face and small radius where it turns under.
        run = np.linspace(529, 1060, 13) if rear else np.linspace(-527, 507, 17)
        for y in run:
            rise = np.clip((y-525)/530, 0, 1)
            if rear:
                profile = [(198, 785, -.43), (203, 783, -.19), (206, 783, .36),
                           (213, 784, .43), (234, 790, .32)]
            else:
                profile = [(211, 780, .33), (219, 785, .46), (239, 795, .42),
                           (249, 798, .23), (256, 798, .08), (261, 796, -.63)]
            for j, (h, x, slope) in enumerate(profile):
                h += 2*rise
                x += rise*(7 if j < 3 else 4) + np.clip((-y-420)/106, 0, 1)*4
                n = Vector((side, -.01*rise, slope)).normalized()
                yield j, (side*x, y, -h), n, True

    resurface(name, side, -1, inside, stations())


def quarter_ducts(name, side):
    """quattro-rear-fender-detail: two tapered pressings ending in narrow grilles."""
    # The upper pocket is shorter vertically. Both rear edges rake forward
    # towards the sill, leaving the crown and wheel opening untouched.
    pockets = [(-176, 54), (81, 224)]
    levels = [-191, 68, 234]
    for bottom, top in pockets:
        levels.extend([bottom, bottom+4, bottom+16, bottom+21,
                       (bottom+top)/2, top-21, top-16, top-4, top])
    levels.sort()

    def inside(v):
        x, y, z = v.co*1000
        return side*x > 740 and 583 < y < 1020 and -193 < z < 235

    def section(z):
        edge = 941 + .22*z
        width = np.interp(z, [-191, -160, -120, -80, -40, 0, 60, 120, 180, 234],
                          [790, 805, 825, 841, 853, 861, 864, 866, 871, 869])
        lip = max(min(z-bottom, top-z) for bottom, top in pockets)
        amount = np.interp(lip, [0, 4, 16, 21], [0, .08, .93, 1])
        for y, depth in [(590, 0), (641, 3), (749, 13), (edge-47, 29),
                         (edge-34, 32), (edge-7, 32), (edge-3, 5), (edge, 0), (1010, 0)]:
            outside = width + (y-590)*np.interp(z, [-190, 0, 234], [.014, .022, .047])
            # Ease into the door skin before the quarter starts to flare.
            outside -= np.interp(y, [590, 641], [1, 0])*np.interp(z, [100, 180, 234], [0, 4, 4])
            yield side*(outside-depth*amount), y, z

    grid = np.array([list(section(z)) for z in levels])

    def stations():
        for i, column in enumerate(grid.transpose(1, 0, 2)):
            for j, p in enumerate(column):
                along = grid[j, min(i+1, grid.shape[1]-1)]-grid[j, max(i-1, 0)]
                up = column[min(j+1, len(column)-1)]-column[max(j-1, 0)]
                yield j, p, Vector(np.cross(along, up)*side).normalized(), True

    resurface(name, side, -1, inside, stations(), grid_edges=True)
    mesh = bpy.data.objects[name].data
    black = mesh.materials.find('black')
    for face in mesh.polygons:
        x, y, z = face.center*1000
        if side*x > 730 and any(b+21 < z < t-21 for b, t in pockets):
            if 7 < 941 + .22*z - y < 34:
                face.material_index = black


for side, tag in ((1, '_L'), (-1, '_R')):
    pressing('body_wing' + tag, side, FRONT_SHELF, 1)
    pressing('body_quarter' + tag, side, REAR_SHELF, -1)
    rocker_fold('body_sill' + tag, side, False)
    rocker_fold('body_quarter' + tag, side, True)
    quarter_ducts('body_quarter' + tag, side)


def bonnet_slots():
    """quattro-bonnet: cut two banks of fourteen slots into the painted skin."""
    from mathutils.geometry import delaunay_2d_cdt

    mesh = bpy.data.objects['body_bonnet'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    patch = {f for f in bm.faces if not mesh.attributes['lip'].data[f.index].value
             and max(v.co.y for v in f.verts) > -.96}
    boundary = [e for e in {e for f in patch for e in f.edges}
                if sum(f in patch for f in e.link_faces) == 1]
    border = {v for e in boundary for v in e.verts}
    uv = [Vector((v.co.x*1000, v.co.y*1000)) for v in bm.verts]
    footprint = BVHTree.FromPolygons([(*p, 0) for p in uv],
                                      [[v.index for v in f.verts] for f in patch])
    surface = BVHTree.FromPolygons([v.co for v in bm.verts],
                                   [[v.index for v in f.verts] for f in patch])
    paint = mesh.materials.find('paint')
    black = mesh.materials.find('black')
    assert min(black, paint) >= 0
    slots = [(sign*(246+30*i), -829+13*(i/13)**2) for sign in (-1, 1) for i in range(14)]
    verts = sorted(border, key=lambda v: v.index)
    idx = {v: i for i, v in enumerate(verts)}
    edges = [(idx[e.verts[0]], idx[e.verts[1]]) for e in boundary]
    # Retain the original curvature outside the narrow punched strip.
    keep = [uv[v.index] for v in sorted({v for f in patch for v in f.verts}-border, key=lambda v: v.index)
            if not (225 < abs(uv[v.index].x) < 660 and -892 < uv[v.index].y < -753)]
    coords = [uv[v.index] for v in verts]
    bmesh.ops.delete(bm, geom=list(patch), context='FACES')

    def vertex(p, sink=0):
        pos, normal, _, _ = surface.ray_cast(Vector((p.x*.001, p.y*.001, 1)), Vector((0, 0, -1)))
        v = bm.verts.new(pos-Vector((0, 0, sink)))
        v[shade] = normal
        return v

    returns = []

    def face(loop, colour):
        f = bm.faces.new(loop)
        f.material_index = colour
        f.smooth = True
        if colour == black:
            returns.append(f)
            for e in f.edges:
                e.smooth = False

    for p in keep:
        verts.append(vertex(p))
        coords.append(p)
    openings = []
    for x, y in slots:
        start = len(verts)
        outline = [Vector((x+dx, y+dy)) for dx, dy in
                   [(-9, -42), (-5, -46), (5, -46), (9, -42),
                    (9, 42), (5, 46), (-5, 46), (-9, 42)]]
        rim = [vertex(p) for p in outline]
        floor = [vertex(p, .012) for p in outline]
        verts.extend(rim)
        coords.extend(outline)
        openings.append(set(range(start, start+8)))
        for j in range(8):
            k = (j+1)%8
            edges.append((start+j, start+k))
            face([rim[j], rim[k], floor[k], floor[j]], black)
        for j in range(1, 7):
            face([floor[0], floor[j], floor[j+1]], black)

    out = delaunay_2d_cdt(coords, sorted(edges), [], 0, 1e-5)
    assert len(out[0]) == len(verts)
    for tri in out[2]:
        ids = [out[3][i][0] for i in tri]
        if any(opening.issuperset(ids) for opening in openings):
            continue
        c = sum((coords[i] for i in ids), Vector((0, 0)))/3
        if footprint.ray_cast((*c, 1), (0, 0, -1))[0] is not None:
            face([verts[i] for i in ids], paint)
    bm.normal_update()
    assert all(v.link_faces and all(e.is_contiguous for e in v.link_edges) for v in verts[len(border):])
    # The pressed returns turn perpendicular to the bonnet. Give their
    # walls and recessed backs their own normals, independent of the paint.
    bm.faces.index_update()
    folded = [f.index for f in returns]
    bm.to_mesh(mesh)
    bm.free()
    for i in folded:
        mesh.attributes['lip'].data[i].value = True
    mesh.update()


bonnet_slots()


def rear_lens(name, side):
    """Join the three casts along the optical windows and return the outer
    edge into its black seal. Work in the same unrolled view as the cast."""
    mesh = bpy.data.objects[name].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    glass = mesh.materials.find('smoked')
    _, flat, facing = frame(REAR_VIEW, side)
    uv, _ = flat(np.array([v.co for v in bm.verts]))
    # Each opening and its insert share the same stations in projection,
    # even where their independently fitted depths differed slightly.
    shell = [v for v in bm.verts if v.is_boundary and v.link_faces[0].material_index == glass]
    inserts = [v for v in bm.verts if v.is_boundary and v.link_faces[0].material_index != glass]
    pairs = {}
    for v in inserts:
        w = min(shell, key=lambda a: (v.co-a.co).length)
        assert np.linalg.norm(uv[v.index]-uv[w.index]) < .001 and (v.co-w.co).length < .002
        w.co = (v.co+w.co)/2
        w[shade] = (v[shade]+w[shade]).normalized()
        pairs[v] = w
    bmesh.ops.weld_verts(bm, targetmap=pairs)
    bm.verts.index_update()
    rim = [e.link_loops[0] for e in bm.edges if e.is_boundary]
    border = sorted({loop.vert for loop in rim}, key=lambda v: v.index)
    uv, _ = flat(np.array([v.co for v in border]))
    black = mesh.materials.find('black')
    if black < 0:
        black = len(mesh.materials)
        mesh.materials.append(bpy.data.materials['black'])
    back = {}
    for v, n in zip(border, facing(uv)):
        back[v] = bm.verts.new(v.co - Vector(n)*.008)
    for loop in rim:
        a, b = loop.vert, loop.link_loop_next.vert
        loop.edge.smooth = False
        for tri in ((b, a, back[a]), (b, back[a], back[b])):
            bm.faces.new(tri).material_index = black
    bm.normal_update()
    assert all(e.is_contiguous or e.is_boundary for e in bm.edges)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    for f in mesh.polygons:
        if f.material_index == black:
            mesh.attributes['lip'].data[f.index].value = True


rear_lens('taillight_L', 1)
rear_lens('taillight_R', -1)


# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is on its axle.
for name, middle in (('wheel', SOURCE), ('exhaust', (0.35, -0.253, -2.1))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R',
             'wiper_rear', 'mirror_L', 'mirror_R', 'plate_front', 'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's on circles round the axle: its face at each radius, how much of
# each circle is spoke, and from that one spoke repeated, with the hub, the lip, the barrel and a plate behind.
# The source's rim has 20 thin spokes from a hub 6 cm in radius out to the lip, 16 to 20 degrees apart about
# that middle and joined in pairs at the hub. They are built as 20 alike, 6 mm deep: the windows between them
# are that shallow at their inner ends, and with deeper spokes the hub came out as a disc 11 cm in radius with
# stubs round it (at 15 mm), or the windows half closed (at the usual 30 mm). Cut as the source's own windows
# (windows=True, 10 repeats) the hub was as large, and at this depth two windows crossed. It is measured where
# the source's wheel is. White, as on photographs.
wheel = bpy.data.objects['wheel']
rim(load(args[0]), 20, 'white', BEAD, TYRE[0][1] - SOURCE[0], thick=0.006, deep=DEEP, brake='dark')
wheel.location = Vector(blender(FRONT)[0])
wheel.data.attributes['lip'].data.foreach_set('value', [True] * len(wheel.data.polygons))  # none of it is a cast surface
wheel.data.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.data.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))


def finger_cup(door):
    """Press a 15 mm pocket in the painted skin. Keep the existing perimeter
    and interpolate its shade across the rolled edge of the recess."""
    from mathutils.geometry import delaunay_2d_cdt, barycentric_transform
    bm = door.bm
    shade = bm.verts.layers.float_vector['shade']
    paint = door.mesh.materials.find('paint')
    remove = {v for v in bm.verts if abs(v.co.y-.400) < .068 and abs(v.co.z-.317) < .054}
    patch = {f for v in remove for f in v.link_faces}
    assert all(f.material_index == paint for f in patch)
    border = sorted({v for f in patch for v in f.verts} - remove, key=lambda v: v.index)
    idx = {v: i for i, v in enumerate(border)}
    edges = [(idx[e.verts[0]], idx[e.verts[1]]) for e in {e for f in patch for e in f.edges}
             if sum(f in patch for f in e.link_faces) == 1]
    footprint = BVHTree.FromPolygons([v.co for v in bm.verts], [[v.index for v in f.verts] for f in patch])
    verts = border[:]
    bm.faces.ensure_lookup_table()
    skin = [f for f in bm.faces if f.material_index == paint]
    for r in (1, .9, .74, .57, .45, .23):
        start = len(verts)
        for j in range(24):
            a = math.tau*j/24
            u, h = [math.copysign(math.sqrt(abs(c)), c)*r for c in (math.cos(a), math.sin(a))]
            y, z = .400+.055*u, .317+.045*h
            p, _, index, _ = door.skin.ray_cast((door.side, y, z), (-door.side, 0, 0))
            tri = skin[index].verts
            n = barycentric_transform(p, *(v.co for v in tri), *(v[shade] for v in tri)).normalized()
            t = min(1, (1-r)/.55)
            p.x -= door.side*.015*t*t*(3-2*t)
            slope = .015*6*t*(1-t)/(.55*r**3)
            n.y -= abs(n.x)*slope*u**3/.055
            n.z -= abs(n.x)*slope*h**3/.045
            v = bm.verts.new(p)
            v[shade] = n.normalized()
            verts.append(v)
            edges.append((start+j, start+(j+1)%24))
    bmesh.ops.delete(bm, geom=list(remove), context='VERTS')
    out = delaunay_2d_cdt([v.co.yz for v in verts], sorted(edges), [], 0, 1e-6)
    assert len(out[0]) == len(verts)
    mapped = [verts[ids[0]] for ids in out[3]]
    for tri in out[2]:
        y, z = sum((out[0][i] for i in tri), Vector((0, 0)))/3
        if footprint.ray_cast((door.side, y, z), (-door.side, 0, 0))[0] is not None:
            f = bm.faces.new([mapped[i] for i in (tri if door.side > 0 else tri[::-1])])
            f.material_index = paint
            f.smooth = True
    assert all(v.link_faces and all(e.is_contiguous for e in v.link_edges) for v in verts[len(border):])


def brenner_handles():
    """quattro-rear-fender-detail and both side views. A free-standing
    pull over a pressed pocket, with the key in the larger rear foot."""
    for side, suffix in ((1, '_L'), (-1, '_R')):
        mesh = bpy.data.objects['body_door'+suffix].data
        door = Door(mesh, side, 410, 317)
        door.sample_skin()
        bm = door.bm
        finger_cup(door)

        # Stepped feet, slim bridge, face insert and the lever underneath.
        first = len(bm.faces)
        first_vertex = len(bm.verts)
        door.shell(75, 0, [(29, 16, -3, 'black'), (29, 16, 5, 'black'),
                           (27, 14, 24, 'dark')], .45)
        door.shell(-84, 0, [(19, 13, -3, 'black'), (19, 13, 5, 'black'),
                            (17, 11, 24, 'dark')], .48)
        door.shell(0, 1, [(101, 10, 21, 'black'), (102, 11, 29, 'black'),
                          (99, 9, 33, 'dark')], .29, .16, 24)
        door.shell(-12, 2, [(79, 7, 32, 'black'), (78, 6, 35, 'dark')], .32)
        door.shell(20, -7, [(31, 5, 15, 'black'), (33, 6, 23, 'dark')], .48)
        door.shell(84, 1, [(10, 10, 31, 'black'), (10, 10, 34, 'black'),
                           (8, 8, 36, 'chrome')], 1, n=16)
        door.shell(84, 1, [(5, 2, 35, 'dark'), (5, 2, 37, 'black')], .45, n=8)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        door.save()
        for i in range(first, len(mesh.polygons)):
            mesh.attributes['lip'].data[i].value = True
        for i in range(first_vertex, len(mesh.vertices)):
            mesh.attributes['bridged'].data[i].value = True


brenner_handles()

def pillar_feet():
    """Seat the screen rubber and mirror sail inside the painted wing returns."""
    roof = bpy.data.objects['body_roof'].data.vertices
    cowl = bpy.data.objects['body_cowl'].data
    screen = bpy.data.objects['body_screen'].data
    bonnet = bpy.data.objects['body_bonnet'].data.vertices
    for side, suffix, scuttle, seal in ((1, 'L', 12, 125), (-1, 'R', 43, 193)):
        def mirrored(v):
            x, y, z = v.co
            return Vector((side*x, y, z))

        def point(x, d, h):
            return Vector((side*x, -d, h)) / 1000

        wing = bpy.data.objects['body_wing_'+suffix].data
        edge = wing.vertices
        edge[442].co = mirrored(roof[222])
        # Bring the rear edge of the scuttle up to the lower glass edge.
        corner = 19 if side == 1 else 76
        screen.vertices[corner].co = mirrored(roof[223])
        screen.vertices[corner+1].co = mirrored(roof[224])
        for i in range(4):
            cowl.vertices[scuttle-i].co = screen.vertices[corner-i].co
        cowl.vertices[scuttle+1].co = edge[442].co
        cowl.vertices[scuttle+2].co = edge[441].co
        cowl.vertices[scuttle+3].co = edge[440].co
        cowl.vertices[scuttle+4].co = mirrored(bonnet[216])
        cowl.vertices[scuttle+5].co = mirrored(bonnet[215])

        # Turn the end of the windscreen seal down before it reaches the wing.
        for i, p in enumerate(((711, 517, 428), (717, 517, 432), (725, 517, 429), (730, 517, 422),
                               (715, 503, 436), (720, 503, 437), (726, 501, 432), (730, 500, 424))):
            screen.vertices[seal+i].co = point(*p)

        # The black mirror base stops at the door cut (quattro-mirror.webp).
        door = bpy.data.objects['body_door_'+suffix].data
        trim = door.vertices
        for i, p in {477: (770, 507, 412), 478: (765, 483, 423),
                     509: (785, 484, 400), 510: (782, 498, 400), 511: (779, 509, 400),
                     512: (775, 457, 411)}.items():
            trim[i].co = point(*p)
        trim[513].co = edge[445].co
        trim[514].co = mirrored(roof[218])

        # The folded edges meet behind the shut line.
        edge[446].co = trim[357].co
        trim[356].co = trim[357].co.lerp(trim[355].co, .5)
        trim[546].co = trim[357].co
        trim[545].co = trim[357].co.lerp(trim[358].co, .5)
        trim[544].co = trim[358].co
        trim[543].co = trim[359].co.lerp(trim[360].co, .35)
        wing.update()
        door.update()
    screen.update()
    cowl.update()


pillar_feet()

# Two parallel arms, as on the white coupe. The outer blade follows
# the fall of the lower moulding towards the pillar.
parked_wipers(((-535, 457), (-515, 481), (23, 512)), ((48, 486), (63, 508), (655, 470)))
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    copy = bpy.data.objects.new('wheel_ref', bpy.data.objects['wheel'].data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
place_brakes(blender, BRAKE, SOURCE, bpy.data.objects['wheel'])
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
    fit_front_wipers('brenner5t')
    fit_rear_wiper('brenner5t')
    fit_antennas('brenner5t')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
