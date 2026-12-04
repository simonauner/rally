"""
Builds the Sora 2.0 Turbo as cast panels from its high-resolution source, into a new file: the whole car. Every
panel of the body, the glass, the bumpers, the grille and the lamps are cast from the source along measured seams
(see blender/cast.py for the method, and blender/ljung1600/cast_body.py, the recipe this one is written after);
the small details, the wing, the mirrors, the wheel and the underside are plain or sectioned shapes laid on or
hung under them, at the end of this file.

    blender -b --factory-startup -P blender/soraTurbo/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/soraTurbo/soraTurbo.blend source.blend 2.2596 0 0.1798 0.2094 set

The last line sets the frame by hand (`set`): this source is of another generation than the model it replaced
(that model lay 5 cm from it, median), so nothing could be fitted. The scale gives the wheelbase the game has,
2.525 m; the shift puts the front axle at z = 1.083, the tyres' lower edge at y = -0.4855 and the car's middle on
x = 0. Measured that way (blender/cast_wheel.py) the source's wheels have their middles at (0.705, -0.162, 1.083)
and (0.7055, -0.163, -1.442). The body's box and shape in src/physics/params.ts and
src/render/bodies/soraTurbo.ts follow the model; the wheels' size and track follow the car it is modelled on
(see the wheel below).

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. With a sheets folder, a map of what each of the larger panels' surfaces
leaves of the source is drawn there (blender/cast.py's fitted()). Check the result with blender/cast_check.py and
render it with blender/cast_review.py. To move a seam, change its points here and build again: both panels along
it follow.

With --game the car is also saved as soraTurbo.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The model it replaced was an earlier source's own mesh, converted and
patched by scripts that are gone with it; it is in the repository's history, as they are.

How the seams were found is said at each. Most are grooves or brinks followed on lines across them, on both sides
of the car, in the view named (blender/seams.py's method, also in the unrolled views). Where the source's height
shows nothing (glass that lies flush, black plastic, a lamp's lens) the edge is read off the source's own colours,
its texture drawn as a map in the same view. A few are PLACED and say so: lines this source does not have. The
boot lid's edges on the rear face and the tail lamps' division are among them; they follow a second model of the
same car, whose rear end was fitted to this source's (scale 2.3938, 12.6 mm apart, median), and a photograph.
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
from cast import (Source, banded, box, built, collection, crossing, joined, laid, met, panel,  # noqa: E402
                  reference, rested, rod, seam, sheet, skinned, solid, sunk, turned)
from patch import frame, load  # noqa: E402
from rim import replace as rim  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the shoulder and the top beside the bonnet are all seen within some 30 degrees.
WING_VIEW = ('wrap', 0.52, 0.0, 0.3)
# The view the front end is seen in, and its seams were measured in: unrolled round the car's front corner, the
# guide 5-10 cm inside the bumper's face all the way to the arch.
FRONT_VIEW = ('round', 0.45, 1.87, 0.30, 1)
# The views the bumpers' upper faces are seen in: from the side, tipped 45 degrees up and turned 60 degrees towards
# the car's end. A bumper's face is cast unrolled round its corner, a view its upper face lies edge on in; the
# upper face, which runs back in under the lamps or the panel over the bumper, is cast from above in the same part
# (asked for 2026-12-03: laid on afterwards as a strip it was a patch).
FRONT_TOP_VIEW, REAR_TOP_VIEW = ('tilt', 45, -60), ('tilt', 45, 60)
# The view the rear end is seen in: unrolled round the car's rear corner, car (the way round a guide line seen from
# above, from the car's middle out along the rear face, round the corner and forwards along the flank; y). The
# guide lies 8-12 cm inside the body all the way. The quarter panels and the tail lamps are cast in it, and the
# seams round the corner were measured in it.
REAR_VIEW = ('round', 0.50, 2.10, 0.24, -1)
# The view the quarter panels are seen in: from the side, tipped 30 degrees up and turned 40 degrees towards the
# rear. A quarter panel has a flank, a top beside the boot lid, a C-pillar and a part round the corner on the rear
# face, and this is the one direction all four are seen from (each at 50 to 60 degrees: the panel's rims stand
# further from its seams than elsewhere, by up to twice).
QUARTER_VIEW = ('tilt', 30, 40)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). The source's two sides agree within 1-2 mm nearly everywhere,
# and every seam is their mean. "Followed" means with blender/seams.py's method (the lowest point of the height's
# short waves on lines across the seam, or for a brink the place the height steps most).
MEASURED = {
    # The door's front shut line, 0.5-2 mm deep, followed from the sill's line up to the belt, where it meets the
    # wing's edge round the foot of the A-pillar. The first point runs it on past the sill's line.
    'door_front': ('side', [(0.6560, -0.23), (0.6562, -0.20), (0.6592, -0.18), (0.6592, -0.16), (0.6607, -0.14),
                            (0.6620, -0.12), (0.6625, -0.10), (0.6632, -0.08), (0.6627, -0.06), (0.6625, -0.04),
                            (0.6632, -0.02), (0.6625, 0.0), (0.6595, 0.02), (0.6587, 0.04), (0.6567, 0.06),
                            (0.6557, 0.08), (0.6575, 0.10), (0.6577, 0.12), (0.6517, 0.14), (0.6500, 0.16),
                            (0.6502, 0.18), (0.6487, 0.20), (0.6460, 0.22), (0.6442, 0.24), (0.6425, 0.26),
                            (0.6390, 0.28), (0.6305, 0.30), (0.6205, 0.32), (0.6117, 0.34), (0.6012, 0.36),
                            (0.5892, 0.38), (0.5825, 0.40), (0.5750, 0.42)]),
    # The door's rear shut line, 0.4-1.1 mm deep, from the sill's line (where it sweeps forwards) up to the belt.
    # At y = 0 a crease along the flank crosses it and it is not found: the point there is between its neighbours.
    'door_rear': ('side', [(-0.6270, -0.23), (-0.6285, -0.20), (-0.6298, -0.18), (-0.6408, -0.16), (-0.6513, -0.14),
                           (-0.6603, -0.12), (-0.6675, -0.10), (-0.6730, -0.08), (-0.6768, -0.06), (-0.6818, -0.04),
                           (-0.6850, -0.02), (-0.6875, 0.0), (-0.6895, 0.02), (-0.6910, 0.04), (-0.6933, 0.06),
                           (-0.6953, 0.08), (-0.6953, 0.10), (-0.6963, 0.12), (-0.6975, 0.14), (-0.6985, 0.16),
                           (-0.6993, 0.18), (-0.6988, 0.20), (-0.6988, 0.22), (-0.6963, 0.24), (-0.6950, 0.26),
                           (-0.6935, 0.28), (-0.6910, 0.30), (-0.6883, 0.32), (-0.6820, 0.34), (-0.6745, 0.36),
                           (-0.6638, 0.38), (-0.6535, 0.40), (-0.6420, 0.42), (-0.6360, 0.445)]),
    # The gap between the doors' lower edge and the side skirt, 4-6 mm deep and level: from the rear arch to the
    # front one, under the quarter panel, the door and the wing. It starts and ends on the arches' lips: a seam's
    # height is the source's, and inside an arch that is the tyre.
    'sill': ('side', [(-1.088, -0.2135), (-1.00, -0.2135), (-0.80, -0.2135), (-0.60, -0.2132), (-0.50, -0.2165),
                      (-0.40, -0.2165), (-0.30, -0.2162), (-0.20, -0.2152), (-0.10, -0.2177), (0.0, -0.2175),
                      (0.10, -0.2175), (0.20, -0.2175), (0.30, -0.2175), (0.40, -0.2152), (0.50, -0.2155),
                      (0.60, -0.2162), (0.68, -0.2162), (0.716, -0.2162)]),
    # The belt: the brink at the doors' upper edge, where the surface steps 3 cm in to the side glass. Followed as
    # the place the height drops most. Under the mirror's foot (z > 0.3) it is not seen and runs on straight.
    'belt': ('side', [(-0.70, 0.4395), (-0.66, 0.4380), (-0.58, 0.4360), (-0.50, 0.4338), (-0.42, 0.4323),
                      (-0.34, 0.4300), (-0.26, 0.4278), (-0.18, 0.4258), (-0.10, 0.4235), (-0.02, 0.4208),
                      (0.06, 0.4183), (0.14, 0.4155), (0.22, 0.4123), (0.30, 0.4095), (0.38, 0.4065),
                      (0.46, 0.4040), (0.54, 0.4015), (0.61, 0.3990)]),
    # The door's glass, all round: along the belt, up the edge of the A-pillar and back along the roof's edge (both
    # followed as the place the height rises most, 1-3 mm; the tip behind the mirror's foot is that edge run on
    # straight to the belt) and down the front edge of the black post between the two side windows (a step of
    # 3 mm).
    'door_glass': ('side', [(-0.6300, 0.4390), (-0.58, 0.4380), (-0.50, 0.4358), (-0.42, 0.4343), (-0.34, 0.4320),
                            (-0.26, 0.4298), (-0.18, 0.4278), (-0.10, 0.4255), (-0.02, 0.4228), (0.06, 0.4203),
                            (0.14, 0.4175), (0.22, 0.4143), (0.30, 0.4115), (0.38, 0.4085), (0.46, 0.4060),
                            (0.54, 0.4035), (0.58, 0.4025), (0.56, 0.4190), (0.52, 0.4430), (0.46, 0.4780),
                            (0.40, 0.5140), (0.34, 0.5490), (0.28, 0.5845), (0.22, 0.6210), (0.16, 0.6555),
                            (0.10, 0.6888), (0.04, 0.7190), (-0.02, 0.7475), (-0.08, 0.7690), (-0.14, 0.7835),
                            (-0.20, 0.7933), (-0.26, 0.8023), (-0.32, 0.8073), (-0.38, 0.8113), (-0.44, 0.8150),
                            (-0.50, 0.8183), (-0.56, 0.8215), (-0.61, 0.8225), (-0.6245, 0.8150), (-0.6258, 0.76),
                            (-0.6268, 0.72), (-0.6278, 0.68), (-0.6285, 0.64), (-0.6290, 0.60), (-0.6293, 0.56),
                            (-0.6298, 0.52), (-0.6305, 0.48), (-0.6300, 0.4390)], True),
    # The bonnet's shut line on the wing's top, 0.4-1.1 mm deep, and on behind the bonnet's rear corner (z = 0.70)
    # as the brink at the end of the cowl and the windscreen (3.5 mm deep), to the foot of the A-pillar: the wing's
    # inner edge all the way.
    'bonnet_side': ('top', [(0.6670, 0.60), (0.6687, 0.62), (0.6695, 0.64), (0.6712, 0.66), (0.6747, 0.68),
                            (0.6790, 0.70), (0.6855, 0.72), (0.6860, 0.74), (0.6857, 0.76), (0.6827, 0.83),
                            (0.6802, 0.90), (0.6782, 0.97), (0.6747, 1.04), (0.6725, 1.11), (0.6695, 1.18),
                            (0.6647, 1.25), (0.6632, 1.32), (0.6595, 1.39), (0.6557, 1.46), (0.6525, 1.53),
                            (0.6462, 1.60), (0.6387, 1.67), (0.6280, 1.74)]),
    # The bonnet's rear edge against the cowl, 0.3-1 mm deep out to x = 0.44. From there to the corner it is under
    # 0.1 mm deep and read off a map at half a millimetre a pixel. The last point runs it on past the side's line.
    'bonnet_rear': ('top', [(0.0, 0.8500), (0.04, 0.8502), (0.08, 0.8492), (0.12, 0.8492), (0.16, 0.8457),
                            (0.20, 0.8420), (0.24, 0.8385), (0.28, 0.8307), (0.32, 0.8255), (0.36, 0.8177),
                            (0.40, 0.8082), (0.44, 0.7985), (0.48, 0.7850), (0.52, 0.7690), (0.56, 0.7520),
                            (0.60, 0.7350), (0.64, 0.7170), (0.66, 0.7080), (0.675, 0.7030), (0.70, 0.6950)]),
    # The bonnet's front edge, 4-5 mm behind its brink: over the grille (a drop of 12 cm) out to x = 0.33, then
    # along the headlamp's upper edge, where the lens starts to fall away, read off sections along the car.
    'bonnet_front': ('top', [(0.635, 1.733), (0.62, 1.742), (0.60, 1.752), (0.55, 1.772), (0.50, 1.787),
                             (0.45, 1.802), (0.40, 1.823), (0.36, 1.838), (0.33, 1.853), (0.27, 1.861),
                             (0.2325, 1.865), (0.1938, 1.868), (0.155, 1.870), (0.1162, 1.872), (0.0775, 1.8735),
                             (0.0387, 1.8745), (0.0, 1.875)]),
    # The air scoop on the bonnet. Its mouth: the brink of its upper lip (a drop of 4-5 cm to the bonnet) from the
    # car's middle out, and round the horn its side wall ends in ahead of the mouth. Its side: the foot of that
    # wall, which is a fold only beside the mouth and fades out half way back, at z = 1.04. From there to the
    # bonnet's rear edge the scoop's top runs level into the bonnet, on the source and on photographs: the line
    # behind it is PLACED, only so that the scoop's top and the bonnet under its mouth can be two pieces, and both
    # end on it with no rolled edge, so that it does not show. (It was the side's line run on, with a rolled edge
    # on either side: two dark lines down the bonnet that the car has not got. blender/cast_check.py's `split`.)
    'scoop_mouth': ('top', [(-0.02, 1.2105), (0.0, 1.2105), (0.08, 1.2102), (0.16, 1.2090), (0.24, 1.2057),
                            (0.262, 1.2090), (0.2683, 1.2150), (0.2728, 1.2330), (0.2753, 1.2510), (0.279, 1.262),
                            (0.290, 1.268), (0.312, 1.255)]),
    'scoop_side': ('top', [(0.3005, 1.04), (0.301, 1.10), (0.302, 1.20), (0.302, 1.285)]),
    'scoop_back': ('top', [(0.300, 0.80), (0.300, 0.90), (0.300, 1.00), (0.3005, 1.04)]),
    # The wing's front edge round the rear end of the headlamp, a groove 1.5-3 mm deep: from the bumper's seam up
    # the lamp's end and forwards along its upper edge to the bonnet's front corner.
    'wing_front': ('side', [(1.6300, 0.065), (1.6175, 0.09), (1.6075, 0.11), (1.5975, 0.13), (1.5920, 0.15),
                            (1.5915, 0.17), (1.5990, 0.185), (1.6200, 0.1908), (1.6400, 0.1945), (1.6600, 0.1945),
                            (1.6800, 0.1985), (1.7000, 0.1988), (1.7200, 0.1998), (1.7400, 0.1988)]),
    # The seam between the wing and the front bumper on the flank, 0.7-1 mm deep, from the arch forwards to the
    # headlamp's lower rear corner. It starts on the arch's lip: a seam's height is the source's, and inside the
    # arch that is the tyre.
    'wing_bumper': ('side', [(1.3110, 0.0772), (1.34, 0.0770), (1.36, 0.0763), (1.38, 0.0778), (1.40, 0.0780),
                             (1.42, 0.0795), (1.44, 0.0778), (1.46, 0.0778), (1.48, 0.0775), (1.50, 0.0773),
                             (1.52, 0.0758), (1.54, 0.0755), (1.56, 0.0748), (1.58, 0.0755), (1.60, 0.0740),
                             (1.62, 0.0740), (1.64, 0.0733)]),
    # The wing's rear upper edge round the foot of the A-pillar, 0.7-2.7 mm deep: from the top of the door's shut
    # line in to the end of the windscreen.
    'pillar_foot': ('top', [(0.7230, 0.5825), (0.7120, 0.5905), (0.7010, 0.5937),
                            (0.6900, 0.5942), (0.6750, 0.5945), (0.6550, 0.5950)]),
    # The arches' openings: the crest of the lip round each, from blender/cast_wheel.py (the last place the source
    # steps out by over 25 mm along rays from the wheel's middle). From the bumper over the wheel and down to the
    # skirt. Each is in two at the bumper's seam: the wing's or quarter panel's part, and the bumper's below it,
    # which is run on straight down the bumper's end to its lower edge.
    'arch_front_low': ('side', [(1.434, -0.300), (1.433, -0.26), (1.431, -0.211), (1.425, -0.162), (1.415, -0.115), (1.402, -0.070), (1.383, -0.028),
                                (1.361, 0.013), (1.334, 0.050), (1.3095, 0.0772)]),
    'arch_front': ('side', [(1.3095, 0.0772), (1.303, 0.084), (1.266, 0.112), (1.226, 0.135),
                            (1.184, 0.153), (1.139, 0.166), (1.093, 0.174), (1.046, 0.177), (0.998, 0.171),
                            (0.952, 0.158), (0.907, 0.140), (0.865, 0.114), (0.827, 0.084), (0.793, 0.048),
                            (0.765, 0.006), (0.745, -0.040), (0.731, -0.088), (0.723, -0.137), (0.720, -0.187),
                            (0.7195, -0.2145)]),
    'arch_rear_low': ('side', [(-1.656, 0.1175), (-1.659, 0.115), (-1.695, 0.082), (-1.724, 0.042), (-1.748, 0.0),
                               (-1.766, -0.045), (-1.780, -0.091), (-1.789, -0.138), (-1.796, -0.187),
                               (-1.798, -0.23), (-1.800, -0.262)]),
    'arch_rear': ('side', [(-1.656, 0.1175), (-1.619, 0.143), (-1.574, 0.163), (-1.527, 0.176), (-1.479, 0.182),
                           (-1.430, 0.183), (-1.383, 0.177), (-1.336, 0.164), (-1.292, 0.146), (-1.251, 0.121),
                           (-1.214, 0.091), (-1.182, 0.056), (-1.155, 0.017), (-1.134, -0.025), (-1.118, -0.069),
                           (-1.107, -0.115), (-1.101, -0.162), (-1.094, -0.2115)]),
    # The windscreen's glass, from the middle of its upper edge out, round its upper corner and down its side to
    # the end of the cowl. The upper edge is a groove 0.2-0.5 mm deep; the side shows only as the change from
    # glass to paint in the source's colours (the glass lies flush), read off a map of them from above.
    'screen_upper': ('top', [(0.0, 0.0245), (0.11, 0.0245), (0.22, 0.0173), (0.33, 0.0063), (0.44, -0.0077),
                             (0.49, -0.0120), (0.515, 0.0), (0.5275, 0.04), (0.5455, 0.10), (0.5755, 0.20),
                             (0.6055, 0.30), (0.6315, 0.40), (0.6565, 0.50), (0.6620, 0.55), (0.6660, 0.60),
                             (0.6680, 0.625)]),
    # The windscreen's lower edge against the black cowl, where the wipers lie: the first change from dark to light
    # in the source's colours going forwards, which is not a sure sign under the wipers. Within a centimetre.
    'screen_lower': ('top', [(0.0, 0.7315), (0.15, 0.7275), (0.30, 0.7055), (0.45, 0.6665), (0.55, 0.6500),
                             (0.62, 0.6335), (0.655, 0.6120), (0.672, 0.5980)]),
    # The A-pillar's outer edge beside the door's glass, seen from above: a brink of 3 cm from the mirror up to
    # z = 0.26 (from the side the mirror hides it). Beside the mirror's foot it is that line run on straight.
    'pillar_edge': ('top', [(0.742, 0.565), (0.725, 0.51), (0.7095, 0.46), (0.694, 0.41), (0.6782, 0.36),
                            (0.6627, 0.31), (0.647, 0.26)]),
    # The upper edge of the side windows, both of them, where the roof starts: from there on up the A-pillar and
    # back along the roof to where the quarter window's edge turns down. A step of 1-3 mm, followed as the place
    # the height rises most, seen from the side.
    'cant_rail': ('side', [(0.22, 0.6210), (0.16, 0.6555), (0.10, 0.6888),
                           (0.04, 0.7190), (-0.02, 0.7475), (-0.08, 0.7690), (-0.14, 0.7835), (-0.20, 0.7933),
                           (-0.26, 0.8023), (-0.32, 0.8073), (-0.38, 0.8113), (-0.44, 0.8150), (-0.50, 0.8183),
                           (-0.56, 0.8215), (-0.62, 0.8225), (-0.70, 0.8230), (-0.7387, 0.8227), (-0.7773, 0.8222),
                           (-0.8160, 0.8207), (-0.8547, 0.8180), (-0.8933, 0.8130), (-0.9320, 0.8070),
                           (-0.9707, 0.7950), (-1.0093, 0.7775)]),
    # Where the roof ends over the C-pillar, from the quarter window to the rear screen's upper corner. PLACED,
    # not measured: the source has no seam there (the car's roof is joined to its sides along the rails).
    'cpillar_top': ('top', [(0.535, -1.01), (0.51, -1.09), (0.487, -1.145), (0.480, -1.165)]),
    # The roof's rear edge over the rear screen, 1-2 mm deep. The last points run it on.
    'roof_rear': ('top', [(0.0, -1.1990), (0.04, -1.1985), (0.08, -1.1973), (0.12, -1.1940), (0.16, -1.1920),
                          (0.20, -1.1908), (0.24, -1.1860), (0.28, -1.1830), (0.32, -1.1780), (0.36, -1.1720),
                          (0.40, -1.1655), (0.44, -1.1563), (0.47, -1.150), (0.495, -1.143)]),
    # The rear screen's side and lower edges: the change from glass to paint in the source's colours, seen from
    # above (the glass lies flush and the height shows nothing).
    'rscreen_side': ('top', [(0.482, -1.13), (0.487, -1.16), (0.4985, -1.20), (0.5285, -1.28), (0.5605, -1.36),
                             (0.5915, -1.44), (0.6185, -1.52), (0.6225, -1.575)]),
    'rscreen_low': ('top', [(0.6225, -1.590), (0.615, -1.600), (0.56, -1.6455), (0.50, -1.6845), (0.40, -1.7285),
                            (0.30, -1.7565), (0.20, -1.7775), (0.10, -1.7885), (0.0, -1.7915)]),
    # The quarter window. Its lower edge is the belt run on (the same brink as the door's); its rear end is where
    # the glass starts, the inner of two edges the source has there (a second lies 7 cm further back).
    'qbelt': ('side', [(-0.62, 0.4375), (-0.70, 0.4387), (-0.76, 0.4397), (-0.82, 0.4405), (-0.88, 0.4415),
                       (-0.94, 0.4425), (-1.00, 0.4435), (-1.06, 0.4445), (-1.12, 0.4460), (-1.18, 0.4470),
                       (-1.24, 0.4490), (-1.306, 0.4550)]),
    'qglass_rear': ('side', [(-1.314, 0.46), (-1.325, 0.48), (-1.321, 0.50), (-1.309, 0.52),
                             (-1.294, 0.54), (-1.277, 0.56), (-1.2413, 0.5967), (-1.2027, 0.6332),
                             (-1.1640, 0.6672), (-1.1253, 0.7000), (-1.0867, 0.7292), (-1.0480, 0.7550),
                             (-1.0093, 0.7775)]),
    'quarter_glass': ('side', [(-0.6478, 0.4400), (-0.70, 0.4407), (-0.76, 0.4417), (-0.82, 0.4425),
                               (-0.88, 0.4435), (-0.94, 0.4445), (-1.00, 0.4455), (-1.06, 0.4465), (-1.12, 0.4480),
                               (-1.18, 0.4490), (-1.24, 0.4510), (-1.29, 0.4550), (-1.314, 0.46), (-1.325, 0.48),
                               (-1.321, 0.50), (-1.309, 0.52), (-1.294, 0.54), (-1.277, 0.56), (-1.2413, 0.5967),
                               (-1.2027, 0.6332), (-1.1640, 0.6672), (-1.1253, 0.7000), (-1.0867, 0.7292),
                               (-1.0480, 0.7550), (-1.0093, 0.7775), (-0.9707, 0.7950), (-0.9320, 0.8070),
                               (-0.8933, 0.8130), (-0.8547, 0.8180), (-0.8160, 0.8207), (-0.7773, 0.8222),
                               (-0.7387, 0.8227), (-0.70, 0.8230), (-0.66, 0.8230), (-0.6408, 0.8150),
                               (-0.6433, 0.72), (-0.6455, 0.64), (-0.6473, 0.56), (-0.6478, 0.48),
                               (-0.6478, 0.4400)], True),
    # The boot lid's side seam on the rear deck, 0.4-1 mm deep, from the rear screen's lower corner back to where
    # the wing's foot starts; and on from there along the side of that foot, a slab 4-5 cm high that lies on the
    # lid under the wing and is cast as the lid's own top: the seam is 2 mm outside the slab's edge.
    'boot_side': ('top', [(0.6232, -1.595), (0.6235, -1.60), (0.6242, -1.64), (0.6215, -1.68), (0.6180, -1.72),
                          (0.6175, -1.76), (0.6127, -1.80), (0.6090, -1.83)]),
    'slab_side': ('top', [(0.6090, -1.83), (0.6060, -1.90), (0.6060, -1.96), (0.6045, -2.02), (0.6030, -2.08),
                          (0.6005, -2.14), (0.6000, -2.165)]),
    # The rear edge of that slab, a brink with a drop of 5 cm, from the corner in to the car's middle.
    'slab_rear': ('top', [(0.58, -2.170), (0.56, -2.163), (0.52, -2.158), (0.45, -2.156),
                          (0.36, -2.158), (0.27, -2.161), (0.18, -2.1637), (0.09, -2.165), (0.0, -2.1665),
                          (-0.02, -2.1665)]),
    # Where the boot lid's rear face starts under the slab's overhang, seen from behind, car (x, y).
    'lid_fold': ('rear', [(-0.02, 0.5085), (0.0, 0.5085), (0.08, 0.5078), (0.16, 0.5065), (0.24, 0.5050),
                          (0.32, 0.5025), (0.40, 0.4988), (0.48, 0.4933), (0.56, 0.4830), (0.62, 0.4720)]),
    # The boot lid's side edge down the rear face, to the tail lamp's upper edge, and its edge down the lamp's
    # inner end. PLACED, not measured: this source shows neither (its rear face is one piece, with a band across
    # it where the lamps are); they are laid as a second model of the same car and a photograph have them: the
    # lid's edge comes down from the deck's seam, turns in along the lamp's upper edge and down its inner end.
    'boot_rear_side': ('rear', [(0.60, 0.50), (0.60, 0.42), (0.60, 0.36), (0.60, 0.325)]),
    'lamp_inner': ('rear', [(0.437, 0.345), (0.435, 0.334), (0.425, 0.25), (0.415, 0.177), (0.414, 0.165)]),
    # The band the tail lamps lie in: its upper edge (0.5-1 mm deep) from the lamp's inner end out, round the
    # corner and down the lamp's rounded end on the flank; and its lower edge from the car's middle out to there.
    'lamp_top': (REAR_VIEW, [(0.40, 0.3340), (0.44, 0.3340), (0.48, 0.3340), (0.52, 0.3343), (0.56, 0.3353),
                             (0.60, 0.3335), (0.64, 0.3330), (0.68, 0.3307), (0.72, 0.3277), (0.76, 0.3220),
                             (0.79, 0.3000), (0.804, 0.28), (0.813, 0.26), (0.823, 0.24), (0.829, 0.22),
                             (0.829, 0.20), (0.822, 0.186), (0.800, 0.1775), (0.785, 0.1745)]),
    'lamp_low': (REAR_VIEW, [(-0.02, 0.1755), (0.0, 0.1755), (0.15, 0.1783), (0.30, 0.1780), (0.40, 0.1763),
                             (0.48, 0.1773), (0.56, 0.1768), (0.64, 0.1763), (0.72, 0.1763), (0.76, 0.1763),
                             (0.81, 0.1795)]),
    # The short seam down from the lamp's lower outer corner to the bumper, 3-5 mm deep, seen from behind.
    'rear_vert': ('rear', [(0.7672, 0.185), (0.7657, 0.17), (0.7650, 0.15), (0.7647, 0.14), (0.7645, 0.12),
                           (0.7645, 0.10)]),
    # Where the rear bumper's face ends and its upper face starts, 2 cm under the brink: PLACED, as the front one's.
    # With it the bumper's edge down the corner under the short seam above, where its upper face ends on the flank.
    'rear_crest': (REAR_VIEW, [(-0.02, 0.085), (0.0, 0.085), (0.30, 0.085), (0.60, 0.085), (0.75, 0.085), (0.82, 0.085)]),
    'rear_crest_end': (REAR_VIEW, [(0.797, 0.140), (0.797, 0.110), (0.797, 0.075)]),
    # The recess for the number plate in the rear bumper: a rectangle with sharp edges and a flat floor (asked for
    # 2026-12-03). On the source it is a shallow hollow with ramps 25 mm wide at its sides and upper edge and none
    # below; its floor is 3 cm behind the bumper's face at the upper edge.
    'plate_recess': ('rear', [(-0.02, -0.115), (0.0, -0.115), (0.185, -0.115), (0.185, 0.030), (0.0, 0.030),
                              (-0.02, 0.030)], True),
    # The lower edge of the panel over the rear bumper, in the fillet it ends in, 1 cm above the brink of the
    # bumper's upper face (y = 0.1065, a step of 8 cm); and the groove (1 mm) between the quarter panel and the
    # bumper on the flank, from the short seam forwards to the arch's lip.
    'rear_bumper_top': ('rear', [(-0.02, 0.118), (0.0, 0.118), (0.16, 0.118), (0.32, 0.118), (0.48, 0.118),
                                 (0.56, 0.118), (0.64, 0.118), (0.72, 0.118), (0.78, 0.118)]),
    'quarter_bumper': (REAR_VIEW, [(0.785, 0.1350), (0.80, 0.1343), (0.84, 0.1300), (0.88, 0.1278), (0.92, 0.1268),
                                   (0.96, 0.1263), (1.00, 0.1243), (1.04, 0.1198), (1.079, 0.1175)]),
    # The lower edge of the lens of the headlamp, a groove 1 cm behind the brink of the front bumper's upper face,
    # and on in under the grille (there the brink itself, a drop of 10 cm): the bumper's upper edge from the car's
    # middle round to the lamp's outer corner, where the seam to the wing takes over.
    'bumper_brow': (FRONT_VIEW, [(-0.02, 0.0720), (0.0, 0.0720), (0.14, 0.0723), (0.28, 0.0715), (0.34, 0.0710),
                                 (0.44, 0.0703), (0.50, 0.0685), (0.56, 0.0695), (0.62, 0.0698), (0.68, 0.0713),
                                 (0.74, 0.0713), (0.80, 0.0723), (0.85, 0.0750)]),
    # Where the front bumper's face ends and its upper face starts, 35 mm under that line: no seam, the bumper is one
    # piece, but its face is cast seen from the front and its upper face from above, and here both views see the
    # surface well (it leans 40 degrees). PLACED. With it the short line down from the headlamp's outer corner,
    # where the upper face ends on the flank, and the upper face's rear edge: the foot of the grille's mesh, 5 cm
    # behind the bumper's face, out to the bar beside it, and on along the groove under the lens.
    'bumper_crest': (FRONT_VIEW, [(-0.02, 0.0370), (0.0, 0.0370), (0.14, 0.0373), (0.28, 0.0365), (0.34, 0.0360),
                                  (0.44, 0.0353), (0.50, 0.0335), (0.56, 0.0345), (0.62, 0.0348), (0.68, 0.0363),
                                  (0.74, 0.0363), (0.80, 0.0373), (0.85, 0.0400), (0.88, 0.0420)]),
    'crest_end': (FRONT_VIEW, [(0.861, 0.028), (0.864, 0.060), (0.866, 0.086)]),
    'bumper_shelf': (FRONT_VIEW, [(-0.02, 0.080), (0.0, 0.080), (0.14, 0.080), (0.265, 0.080), (0.30, 0.078),
                                  (0.335, 0.0745), (0.38, 0.0725), (0.44, 0.0703), (0.50, 0.0685), (0.56, 0.0695),
                                  (0.62, 0.0698), (0.68, 0.0713), (0.74, 0.0713), (0.80, 0.0723), (0.85, 0.0750),
                                  (0.88, 0.0770)]),
    # The front bumper's lower edge, the underside of its lip, read off sections; it ends on the arch's lip.
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.274), (0.0, -0.274), (0.30, -0.274), (0.45, -0.283), (0.60, -0.296),
                                (0.75, -0.300), (0.90, -0.302), (1.05, -0.302)]),
    # The air intake in the bumper, a black mesh 10 cm behind its face: from the middle of its lower edge out, up
    # its slanted end and back along its upper edge. Read off the source's colours and sections.
    'intake_edge': (FRONT_VIEW, [(-0.02, -0.212), (0.0, -0.212), (0.18, -0.212), (0.30, -0.214), (0.335, -0.210),
                                 (0.345, -0.195), (0.3495, -0.16), (0.3685, -0.10), (0.3915, -0.04), (0.391, -0.030),
                                 (0.380, -0.024), (0.30, -0.024), (0.18, -0.024), (0.0, -0.024), (-0.02, -0.024)],
                    True),
    # The brake duct beside it and the indicator over that: read off the source's colours.
    'duct': (FRONT_VIEW, [(0.607, -0.100), (0.70, -0.096), (0.775, -0.098), (0.787, -0.106), (0.778, -0.121),
                          (0.752, -0.141), (0.716, -0.161), (0.68, -0.175), (0.64, -0.184), (0.612, -0.187),
                          (0.603, -0.170), (0.603, -0.12), (0.607, -0.100)], True),
    'blinker': (FRONT_VIEW, [(0.567, -0.021), (0.68, -0.0195), (0.79, -0.022), (0.805, -0.035), (0.806, -0.065),
                             (0.796, -0.0795), (0.68, -0.0805), (0.62, -0.0775), (0.588, -0.064), (0.572, -0.04),
                             (0.567, -0.021)], True),
    # The headlamp's lens all round, a groove 1.5-5 mm deep: along its lower edge, up its outer end on the flank,
    # back along its upper edge under the wing and the bonnet, and down its inner end beside the grille. In two
    # halves: the car has the headlamp inside the bonnet's shut line and a clear corner lamp outside it (asked for
    # 2026-12-03), which the source's lens does not show. The line between them is PLACED, straight down from the
    # bonnet's front corner.
    'lamp_main': (FRONT_VIEW, [(0.335, 0.0745), (0.38, 0.0725), (0.44, 0.0703), (0.50, 0.0685), (0.56, 0.0695),
                               (0.62, 0.0698), (0.68, 0.0713), (0.70, 0.0713), (0.70, 0.1993), (0.68, 0.1990),
                               (0.64, 0.1958), (0.60, 0.1930), (0.56, 0.1913), (0.52, 0.1900), (0.48, 0.1865),
                               (0.44, 0.1813), (0.40, 0.1718), (0.378, 0.165), (0.3698, 0.15), (0.3578, 0.13),
                               (0.3475, 0.11), (0.3385, 0.09), (0.335, 0.0745)], True),
    'lamp_corner': (FRONT_VIEW, [(0.70, 0.0713), (0.74, 0.0713), (0.80, 0.0723), (0.85, 0.0750), (0.8717, 0.09),
                                 (0.8832, 0.11), (0.8940, 0.13), (0.8985, 0.15), (0.8982, 0.17), (0.890, 0.185),
                                 (0.88, 0.1873), (0.84, 0.1945), (0.80, 0.1963), (0.76, 0.1988), (0.72, 0.1995),
                                 (0.70, 0.1993), (0.70, 0.0713)], True),
    # The bonnet's nose, which has the grille in it (asked for 2026-12-03): the opening for the grille's mesh, from
    # the middle of its upper edge out and down its slanted end to the bumper (the mesh has no bar under it), and
    # the nose's end against the lamp. Read off sections: the face stands 5 cm proud of the mesh, and its side bars
    # are 4 cm wide between the mesh and the lamp. The nose's upper edge is the bonnet's front edge, on the crest.
    'grille_mesh': (FRONT_VIEW, [(-0.02, 0.166), (0.0, 0.166), (0.15, 0.166), (0.28, 0.165), (0.312, 0.160),
                                 (0.318, 0.155), (0.305, 0.13), (0.289, 0.10), (0.278, 0.082), (0.275, 0.066),
                                 (0.273, 0.055)]),
    'lamp_in': (FRONT_VIEW, [(0.332, 0.060), (0.3385, 0.09), (0.3475, 0.11), (0.3578, 0.13), (0.3698, 0.15),
                             (0.378, 0.165), (0.384, 0.175)]),
    # The bonnet's lip over the headlamp: the bonnet's front edge above is on its brink, and under the brink the
    # bonnet folds 1 to 2 cm down the front to the lens. The lip's lower edge is the lens's upper edge ('lamp_main',
    # the same points, run on at both ends), and its outer end the bonnet's corner, PLACED: from the lens up to
    # where the bonnet's front edge starts.
    'lamp_brow': (FRONT_VIEW, [(0.372, 0.1625), (0.378, 0.165), (0.40, 0.1718), (0.44, 0.1813), (0.48, 0.1865),
                               (0.52, 0.1900), (0.56, 0.1913), (0.60, 0.1930), (0.64, 0.1958), (0.68, 0.1990),
                               (0.70, 0.1993), (0.72, 0.1995)]),
    'lip_end': (FRONT_VIEW, [(0.699, 0.190), (0.700, 0.199), (0.7046, 0.2101)]),
    # The rear bumper's lower edge, read off sections; it ends on the arch's lip.
    'rear_bumper_low': (REAR_VIEW, [(-0.02, -0.222), (0.0, -0.222), (0.30, -0.222), (0.45, -0.228), (0.60, -0.243),
                                    (0.70, -0.255), (0.80, -0.262), (0.93, -0.262)]),
    # The side skirt: its upper edge, the same gap as 'sill' run on to the skirt's own ends, which reach a
    # centimetre past the arches' lips; its ends; and its lower edge, 7 mm above the body's (it rolls in under
    # the car).
    'skirt_top': ('side', [(-1.105, -0.2135), (-1.00, -0.2135), (-0.80, -0.2135), (-0.60, -0.2132), (-0.50, -0.2165),
                           (-0.30, -0.2162), (-0.10, -0.2177), (0.10, -0.2175), (0.30, -0.2175), (0.40, -0.2152),
                           (0.60, -0.2162), (0.729, -0.2162)]),
    'skirt_front': ('side', [(0.727, -0.200), (0.727, -0.26), (0.727, -0.33)]),
    'skirt_rear': ('side', [(-1.101, -0.200), (-1.101, -0.26), (-1.101, -0.33)]),
    'skirt_low': ('side', [(-1.11, -0.318), (0.735, -0.318)]),
    # The lid's edge round the foot of the wing's post, which stands on the slab's outer end: the post is a part
    # of its own and covers what lies between this edge and the quarter panel.
    'post_notch': ('top', [(0.609, -1.845), (0.585, -1.852), (0.560, -1.858), (0.553, -1.875), (0.553, -2.00),
                           (0.553, -2.12), (0.553, -2.175)]),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The door handle in its pocket, seen from the side.
    'handle': ('side', [(-0.64, 0.245), (-0.40, 0.245), (-0.40, 0.335), (-0.64, 0.335), (-0.64, 0.245)]),
    # The door mirror and the black foot it stands on, in the front corner of the door's glass.
    'mirror': ('side', [(0.25, 0.37), (0.61, 0.37), (0.61, 0.60), (0.25, 0.60), (0.25, 0.37)]),
    # The indicator repeater and the round marker on the wing.
    'repeater': ('side', [(0.69, 0.205), (0.81, 0.205), (0.81, 0.26), (0.69, 0.26), (0.69, 0.205)]),
    'marker': ('side', [(0.67, -0.005), (0.725, -0.005), (0.725, 0.05), (0.67, 0.05), (0.67, -0.005)]),
    # The two washer nozzles on the scoop's rear half, seen from above (the car's left half).
    'nozzle_inner': ('top', [(0.03, 0.91), (0.08, 0.91), (0.08, 0.96), (0.03, 0.96), (0.03, 0.91)]),
    'nozzle_outer': ('top', [(0.235, 0.895), (0.29, 0.895), (0.29, 0.95), (0.235, 0.95), (0.235, 0.895)]),
    # The vent on either side of the bonnet: a raised frame round a dark slot.
    'vent': ('top', [(0.335, 1.30), (0.60, 1.30), (0.60, 1.53), (0.335, 1.53), (0.335, 1.30)]),
    # The wipers along the windscreen's foot, seen from above.
    'wipers': ('top', [(-0.01, 0.60), (0.67, 0.60), (0.67, 0.70), (0.40, 0.80), (-0.01, 0.86), (-0.01, 0.60)]),
    # The number plates: the front one's bracket hangs over the intake's upper edge, in the front end's view, and
    # the rear one lies in a shallow recess in the bumper, seen from behind. The bumpers are cast without them.
    'front_plate': (FRONT_VIEW, [(-0.02, -0.085), (0.17, -0.085), (0.17, -0.005), (-0.02, -0.005), (-0.02, -0.085)]),
    'rear_plate': ('rear', [(-0.02, -0.15), (0.21, -0.15), (0.21, 0.05), (-0.02, 0.05), (-0.02, -0.15)]),
    # The round cover over the fog lamp's place in the front bumper, with the groove round it: the bumper is cast
    # even under it.
    'fog_cover': (FRONT_VIEW, [(0.385, -0.225), (0.60, -0.225), (0.60, -0.005), (0.385, -0.005), (0.385, -0.225)]),
    # The bar of the bonnet's nose beside the grille, which stands on the bumper's upper face: seen from that
    # face's view it hides a patch of the face behind it, which is carried on even.
    'nose_bar': (FRONT_VIEW, [(0.255, 0.066), (0.35, 0.066), (0.40, 0.20), (0.29, 0.20), (0.255, 0.066)]),
    # The badge in the middle of the grille, whose foot stands on that face too: left off (the car is fictional).
    'grille_badge': (FRONT_VIEW, [(-0.09, 0.060), (0.09, 0.060), (0.09, 0.17), (-0.09, 0.17), (-0.09, 0.060)]),
    # The round badge on the boot lid's rear face.
    'badge': ('rear', [(-0.05, 0.36), (0.05, 0.36), (0.05, 0.46), (-0.05, 0.46), (-0.05, 0.36)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The same without the rear wing's blade and posts (every triangle wholly above y = 0.56 behind z = -1.80): what
# lies under them is cast and measured from this one.
deck = Source.__new__(Source)
deck.co = source.co
_wing = (source.co[:, 2] > 0.56) & (source.co[:, 1] > 1.80) & (np.abs(source.co[:, 0]) < 0.75)
deck.tris = source.tris[~_wing[source.tris].all(axis=1)]
deck.tree = BVHTree.FromPolygons(deck.co.tolist(), deck.tris.tolist())


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm. The
    bumpers are cast from it: the source's two sides differ by 2 to 5 mm all over them and neither has a detail
    the other lacks, so taking the lower side where they differ most gave a surface crumpled into patches."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


# A seam's points follow it within a millimetre: at cast.py's half millimetre a third more of them were kept,
# for the source's own ripples, and each is triangles in two panels' rolled edges. The two openings whose outlines
# lie on a brink, where the height along them is only noise, are held to their shape in their own view.
SEAM, BRINKS = 0.001, ('intake_edge', 'grille_mesh')
seams = {name: seam(deck, line[0], line[1], corners=len(line) > 2, tolerance=0.003 if name in BRINKS else SEAM)
         for name, line in MEASURED.items()}
seams.update({name: seam(deck, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
# The bands that have one width on the car, each between two seams (cast.py's banded()), measured from the edge
# that ends with the band to the one that runs on round a corner: the painted A-pillar, and the post between the
# side windows.
banded(seams, 'the A-pillar', 'pillar_edge', 'screen_upper')
banded(seams, 'the post between the side windows', 'door_glass', 'quarter_glass')
MEASURED.update(WITHOUT)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from its rear edge beside the scoop round to the middle of its front
# and back along the middle to the scoop's mouth, under the mouth, down the scoop's side and on along the placed
# line behind it, where it has no edge. The vents are parts
# of their own later.
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', 'bonnet_front', [(0.0, 1.875), (0.0, 1.19)], 'scoop_mouth', '-scoop_side',
              ('-scoop_back', 0.0, 0.0)], mirror=True, without=['vent'], limit=700, picture=picture('bonnet'))
# The scoop, in the same part: its top from the bonnet's rear edge forwards to the lip over its mouth, where its
# edge goes 4 cm down in black: the mouth, as a dark opening.
made += panel(source, seams, 'body_bonnet', 'paint', 'top',
              ['bonnet_rear', ('scoop_back', 0.0, 0.0), 'scoop_side', '~-scoop_mouth', [(0.0, 1.2105), (0.0, 0.85)]],
              mirror=True,
              without=['nozzle_inner', 'nozzle_outer'], sunk=0.04, limit=200)
# A door from the skirt to the belt, seen from the side, and its glass in the same part: the door has no frame
# round its window. At the belt the door ends on a brink and its edge goes 25 mm in, to the glass.
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', ('-belt', 0.002, 0.025), '-door_rear'],
              pair=True, without=['handle', 'mirror'], limit=800, picture=picture('door'))
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=160)
# A front wing, unrolled round an axis inside it: from the door's shut line round the foot of the A-pillar, along
# the bonnet's shut line to the headlamp, round the lamp's rear end, back along the bumper's seam and over the
# arch, whose lip it ends on with a black edge rolled in.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', '-wing_front', '-wing_bumper', '~arch_front', '-sill'],
              pair=True, without=['repeater', 'marker'], sunk=0.02, limit=700, picture=picture('wing'))
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers.
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_upper', '-screen_lower', [(0.0, 0.42), (0.0, 0.84)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=300)
# The roof with the A-pillars and the rails over the side windows, seen from above: its left half, from the middle
# of its rear edge forwards to the windscreen, round the screen's corner and down its side to the pillar's foot,
# back up the pillar along the door's glass and along both side windows, where its edge is the black seal, and
# across the top of the C-pillar to the rear screen.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.21), (0.0, 0.035)], '~screen_upper', '-pillar_foot', '~pillar_edge', '~cant_rail',
               'cpillar_top', '-roof_rear'], mirror=True, tolerance=0.002, limit=900, picture=picture('roof'))
# The cowl between the bonnet and the windscreen, seen from above: black plastic, cast under the wipers, which
# lie differently on the car's two sides (the lower side is taken).
made += panel(source, seams, 'body_cowl', 'black', 'top',
              ['bonnet_rear', '-bonnet_side', '-screen_lower', [(0.0, 0.72), (0.0, 0.86)]], mirror=True, limit=400)
# The rear screen, seen from above, as the source has it: nothing lies on it, and one polynomial sheet stood up
# to 15 mm off at its lower corners.
made += panel(deck, seams, 'body_backlight', 'glass', 'top',
              ['roof_rear', 'rscreen_side', 'rscreen_low', [(0.0, -1.80), (0.0, -1.19)]], mirror=True, rolled=False,
              limit=240)
# A quarter panel: from the door's rear shut line back along the belt and up the quarter window's rear edge, over
# the C-pillar and down the rear screen's side, along the boot lid's seam to the rear corner and down the rear face
# to the tail lamp, round the lamp, down to the bumper and forwards along it to the arch, over the arch and along
# the skirt. The quarter window's glass is in the same part.
made += panel(deck, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear', ('qbelt', 0.002, 0.025), '~qglass_rear', 'cpillar_top', '~rscreen_side', 'boot_side',
               'slab_side', 'boot_rear_side', 'lamp_top', 'rear_vert', 'quarter_bumper', '~arch_rear', 'sill'],
              pair=True, sunk=0.015, limit=1000, picture=picture('quarter'))
made += panel(source, seams, 'body_quarter', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False, order=3,
              limit=100)
# The boot lid. Its top, seen from above: from the rear screen back to the rear edge of the slab the wing stands
# on, which is cast as the lid's own top; round the post's foot and along the slab's rear the lid ends on a brink
# and its edge goes 45 mm down, the slab's own height.
made += panel(deck, seams, 'body_bootlid', 'paint', 'top',
              ['~-rscreen_low', 'boot_side', ('post_notch', 0.002, 0.045), ('slab_rear', 0.002, 0.045),
               [(0.0, -2.18), (0.0, -1.78)]], mirror=True, limit=500, picture=picture('bootlid'))
# Its rear face, seen from behind, in the same part: from under the slab's overhang down between the tail lamps to
# the panel over the bumper, with a notch for each lamp.
made += panel(deck, seams, 'body_bootlid', 'paint', 'rear',
              ['lid_fold', 'boot_rear_side', '-lamp_top', 'lamp_inner', '-lamp_low', [(0.0, 0.16), (0.0, 0.52)]],
              mirror=True, without=['badge'], limit=400)
# The panel under the boot lid and the tail lamps, over the bumper, seen from behind. Cast as it is: it turns
# the corner at its ends, which one section swept across the car does not.
made += panel(deck, seams, 'body_rear', 'paint', 'rear',
              ['lamp_low', 'rear_vert', '-rear_bumper_top', [(0.0, 0.09), (0.0, 0.19)]], mirror=True, limit=200)
# The tail lamps, unrolled round the rear corner: one part in three colours, laid out as on a photograph of the
# car (red above, and below it the indicator on the corner and the reversing lamp at the inner end). The source's
# lamp has no such division: the line across lies half way up and the one down a third of the way out. PLACED.
across, down = [(0.39, 0.2555), (0.86, 0.2555)], [(0.555, 0.27), (0.555, 0.16)]
for colour, round_it in (('tail', [across, '-lamp_top', 'lamp_inner']),
                         ('amber', ['lamp_low', '-lamp_top', across[::-1], down]),
                         ('reverse', ['lamp_low', down[::-1], across[::-1], 'lamp_inner'])):
    made += panel(deck, seams, 'taillight', colour, REAR_VIEW, round_it, pair=True, rolled=False, joins=False,
                  limit=120)
# The front bumper, unrolled round its corner: its left half, from the middle of its lower edge round to the arch,
# up the arch's lip, forwards along the wing's seam to the headlamp's corner, down to where its face ends and
# back along that line, 35 mm under the headlamp and the grille; then down the middle and round the air intake.
# The brake duct is a hole in it, closed behind by well() below, and the indicator sits in another. Painted.
made += panel(Even(source), seams, 'body_bumper_front', 'paint', FRONT_VIEW,
              ['bumper_low', '~arch_front_low', 'wing_bumper', ('-crest_end', 0.0, 0.0), ('-bumper_crest', 0.0, 0.0),
               [(0.0, 0.05), (0.0, -0.035)], '~-intake_edge', [(0.0, -0.20), (0.0, -0.29)]], mirror=True,
              without=['front_plate', 'fog_cover'], openings=[['duct'], ['blinker']], sunk=0.04, tolerance=0.0025,
              limit=900, picture=picture('bumper_front'))
# Its upper face, in the same part, seen from ahead and above: from where the face ends back over the crest and
# in under the headlamp and the grille, to the foot of the mesh. Its edge towards the face is rolled in under the
# face's, which has none there, so the two close without a seam's gap.
made += panel(Even(source), seams, 'body_bumper_front', 'paint', FRONT_TOP_VIEW,
              ['bumper_crest', 'crest_end', '-bumper_shelf', [(0.895, -1.03), (0.99, -1.19)]], mirror=True,
              without=['nose_bar', 'grille_badge'], limit=260)
# The air intake's mesh: one flat black panel at its depth, without a rolled edge, which nobody sees behind the
# bumper's own.
made += panel(source, seams, 'body_intake', 'black', FRONT_VIEW, ['intake_edge', [(0.0, 0.0), (0.0, -0.23)]],
              mirror=True, order=1, lowest=True, rolled=False, without=['front_plate'], joins=False, limit=40)
# The bonnet's nose, in the bonnet's part: the front face round the grille, between the lamps, and the lip over
# each lamp out to the bonnet's corner, from the bumper and the lenses up over the crest to the seam the bonnet's
# top ends on, 5 mm behind the brink. It ends on that seam with no rolled edge, and the top's is rolled in under
# it, so the two close without a seam's gap (ended under the crest, and without the lips, it left a slit 1 to 2 cm
# wide along the bonnet's whole front). Its edge into the grille's opening goes 5 cm in, in black.
made += panel(Even(source), seams, 'body_bonnet', 'paint', FRONT_VIEW,
              ['lamp_in', 'lamp_brow', 'lip_end', ('bonnet_front', 0.0, 0.0), [(0.0, 0.19), (0.0, 0.15)],
               '~grille_mesh', 'bumper_brow'], mirror=True, sunk=0.05, limit=220)
# The grille's mesh: one flat black panel at its depth, without a rolled edge as the intake's.
made += panel(source, seams, 'body_grille', 'black', FRONT_VIEW,
              ['bumper_brow', '-grille_mesh', [(0.0, 0.19), (0.0, 0.06)]], mirror=True, order=1,
              lowest=True, rolled=False, joins=False, limit=60)
# The headlamps: each lens as the source has it, round the corner (one polynomial sheet lay up to 8 mm off). One
# part in two colours: the headlamp, which is lit, and the clear corner lamp outside it, which is not.
for colour, lens, limit in (('lamp', 'lamp_main', 100), ('reverse', 'lamp_corner', 60)):
    made += panel(source, seams, 'headlight', colour, FRONT_VIEW, [lens], pair=True, rolled=False, joins=False,
                  limit=limit)
# The indicators in the front bumper: an even amber face with black sides down into its hole.
made += panel(source, seams, 'blinker', 'amber', FRONT_VIEW, ['~blinker'], pair=True, order=2, sunk=0.012,
              joins=False, limit=24)
# The rear bumper, unrolled round its corner: its left half, from the middle of its lower edge round to the arch,
# up the arch's lip, back along the quarter panel's seam and down the corner to where its face ends, back
# along that line and down the middle, round the recess for the number plate, whose edge is a brink 3 cm deep.
# Painted.
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['rear_bumper_low', '~-arch_rear_low', '-quarter_bumper', 'rear_crest_end', ('-rear_crest', 0.0, 0.0),
               [(0.0, 0.10), (0.0, 0.02)], ('-plate_recess', 0.002, 0.03), [(0.0, -0.10), (0.0, -0.24)]], mirror=True,
              without=['rear_plate'], sunk=0.02, limit=700, picture=picture('bumper_rear'))
# The floor of the recess for the number plate, flat, and the bumper's upper face, seen from behind and above: from
# where the face ends over the crest and in to the foot of the panel over the bumper.
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW, ['plate_recess', [(0.0, 0.04), (0.0, -0.125)]],
              mirror=True, rolled=False, order=1, lowest=True, limit=40)
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_TOP_VIEW,
              ['rear_crest', '-rear_crest_end', '-rear_bumper_top', [(-1.105, -1.263), (-1.175, -1.386)]], mirror=True, limit=200)
# A side skirt, seen from the side: from the gap under the door down to 7 mm above the body's lower edge, between
# the arches. Cast as it is: one section swept along it left its ends 1-3 cm off.
made += panel(source, seams, 'body_sill', 'paint', 'side', ['skirt_top', 'skirt_front', '-skirt_low', '-skirt_rear'],
              pair=True, limit=260)
joined(made)
# Where three panels meet, their rolled edges' ends are put in one place: the door's lower corners on the skirt,
# the foot of the A-pillar, the bonnet's rear corner and the rear panel's end under the tail lamp.
for point in ((0.771, -0.214, 0.668), (0.772, -0.211, -0.629), (0.672, 0.449, 0.599), (0.680, 0.406, 0.699),
              (0.757, 0.133, -1.959)):
    met(made, point)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (handles, wipers, the posts between the side windows, the bonnet's vents, the plates), parts
# that stand free and are measured as sections (the mirrors, the wing), the wheel, which is measured in its own
# way, and the car's underside. All of it but the mirrors and the wing is marked as standing off the source, and
# blender/cast_check.py measures only its mesh.
# The screens' glass lies lower than the roof and the pillars round it, by the height of the rubber moulding that
# sits on its edge against them (the user, 2026-12-04: the moulding lay on top of the A-pillar). The source has
# glass and panels in one surface, so each glass, cast on it, is moved 4 mm in along its own normals here (cast.py's
# sunk()), before the mouldings are laid over its edge. The panels' black edges round it are 2 cm deep and close the step.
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


# The rear wing, the game's loose part 'wing': one hoop from the slab on the boot lid up its left end, across the
# blade and down its right end, as the source has it. It is a skin over sections along that hoop, each a loop of
# its own in a cut of the source: level cuts up the end (the lowest once more 5 cm down, into the lid's notch),
# cuts turned in steps round a line along the car through the hoop's inner corner, and upright cuts across the
# blade. All the cuts are parallel to the car's length, so each ring starts at its foremost point and they match.
CORNER, FAR = np.array([0.47, 0.64, 0.0]), ((0.40, 0.5, -2.32), (0.70, 0.82, -1.78))  # the left end only
hoop = [ring((0, y, 0), (0, 1, 0), *FAR, 24) for y in (0.54, 0.60)]
hoop = [hoop[0] - [0, 0.05, 0]] + hoop
hoop += [ring(CORNER, (-np.sin(a), np.cos(a), 0), *FAR, 24) for a in np.radians([0, 20, 40, 60, 75, 90])]
hoop += [ring((x, 0, 0), (-1, 0, 0), (x - 0.01, 0.66, -2.32), (x + 0.01, 0.82, -1.95), 24) for x in (0.32, 0.16, 0.0)]
hoop += [r * [-1, 1, 1] for r in hoop[-2::-1]]
points, bands, ends = skinned(blender(np.concatenate(hoop)).reshape(len(hoop), -1, 3))
put('wing', 'paint', points, [f for band in bands for f in band] + ends, measured=True)

# The door mirrors, loose parts: each a skin over sections of the source from its foot in the corner of the door's
# glass out to its tip, every one a loop of its own in an upright cut along the car. The glass is the part of the
# skin that looks backwards inside the frame round the housing's rear face (14 mm wide): the same places in every
# ring, read off the ring in the housing's middle, so that its edge runs along the skin's own edges.
STATIONS, FRAME = (0.75, 0.76, 0.77, 0.78, 0.79, 0.80, 0.82, 0.86, 0.90, 0.93, 0.95, 0.957), 0.014
housing = np.array([ring((x, 0, 0), (1, 0, 0), (x - 0.01, 0.36, 0.20), (x + 0.01, 0.62, 0.64), 28) for x in STATIONS])
central = housing[STATIONS.index(0.86)]
edge = np.roll(central, -1, axis=0) - central  # from each place in the ring to the next
rear = (np.abs(edge[:, 2]) < 0.5 * np.linalg.norm(edge, axis=1)) & (central[:, 2] < central[:, 2].mean())
PLACES = [j for j in range(len(central)) if rear[j] and min(central[j, 1], central[(j + 1) % len(central), 1]) > central[:, 1].min() + FRAME
          and max(central[j, 1], central[(j + 1) % len(central), 1]) < central[:, 1].max() - FRAME]
SPANS = [k for k in range(len(STATIONS) - 1) if STATIONS[k] >= 0.80 + FRAME and STATIONS[k + 1] <= 0.957 - FRAME]
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(STATIONS), -1, 3))
    glass = [f for j in PLACES for k in SPANS for f in bands[j][2 * k:2 * k + 2]]
    paint = [f for j, band in enumerate(bands) for k in range(len(STATIONS) - 1) for f in band[2 * k:2 * k + 2]
             if j not in PLACES or k not in SPANS]
    put('mirror' + tag, None, points, {'paint': paint + ends, 'glass': glass}, measured=True)

for side, tag in ((1, '_L'), (-1, '_R')):
    # The black post between the door's glass and the quarter window: a strip over the gap between the two, on
    # the source's own post.
    strip = np.array([(-0.652, 0.438), (-0.626, 0.438), (-0.626, 0.63), (-0.622, 0.822), (-0.645, 0.822), (-0.650, 0.63)])
    strip = frame('side', side)[0](strip, source.mean_height('side', strip, side) + 0.002)
    put('body_quarter' + tag, 'black', strip, solid(strip, [(0, 1, 2, 5), (5, 2, 3, 4)], strip.mean(axis=0) - (side, 0, 0)))
    # The door handle: a black bar in the pocket the source's handle lies in.
    put('body_door' + tag, 'black', *laid(tree, 'side', [(-0.605, 0.292), (-0.435, 0.292)], (-0.014, 0.014), 0.008, side))
    # The indicator repeater on the wing.
    put('body_wing' + tag, 'amber', *laid(tree, 'side', [(0.715, 0.232), (0.785, 0.232)], (-0.012, 0.012), 0.005, side))


def across_car(name, colour, view, line, bar):
    """A bar across the car, laid along the left half of its line and mirrored."""
    points, faces, edges = laid(tree, view, line, *bar)
    put(name, colour, points, faces, edges)
    put(name, colour, points * [-1, 1, 1], [f[::-1] for f in faces], edges)


# The side windows' black mouldings (asked for 2026-12-04): a band 15 mm wide over the edge of the door's glass and
# of the quarter window, all the way round each, against the panel beside the glass and level with it (laid()'s
# `level`). Along the belt, where the glass lies 25 mm in from the door's skin, it is the seal the glass runs in;
# between the two windows it lies under the black post.
side_view = frame('side', 1)[1]
for side, tag in ((1, '_L'), (-1, '_R')):
    for name, line in (('body_door', 'door_glass'), ('body_quarter', 'quarter_glass')):
        put(name + tag, 'black', *laid(tree, 'side', side_view(seams[line])[0], (-0.015, 0.008), 0.0, side, closed=True,
                                       sink=0.003, follow=0.002, level=0.010))
# The black mouldings round the windscreen and the rear screen (asked for 2026-12-03): a band on the glass along
# its edge, 18 mm wide, against the roof and the pillars and level with them: its top takes its height from the
# panel 6 mm outside the glass's edge (laid()'s `level`; the user, 2026-12-04: the moulding is anchored on the
# sheet metal), and its foot runs 7 mm on under the panel. (It was first laid on the panels, from 3 mm outside
# the glass, 4 mm proud of both: a band on top of the A-pillar.) Laid along the left half of the edge, from the
# car's middle and back to it, and mirrored. It follows the glass within 2 mm, with its foot 3 mm under it: at
# cast.py's millimetre it had a place at every edge of the panels' triangles, 1,400 triangles for the two.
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
        # None along the windscreen's foot, where the glass goes down behind the bonnet's edge (the user,
        # 2026-12-04: "behövs ingen list nedtill i framrutan, ser konstigt ut"): from the car's middle along
        # the roof and down the pillar to its foot, the glass on the path's left.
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
# The bonnet's two vents: a raised painted frame round a black slot, seen from above.
vent = [(0.36, 1.50), (0.565, 1.42), (0.565, 1.33), (0.36, 1.425)]
for side in (1, -1):
    outline = [(side * x, z) for x, z in vent]
    points, faces, _ = laid(tree, 'top', outline, (0.0, 0.014), 0.010, closed=True)
    put('body_bonnet', 'paint', points, faces)
    put('body_bonnet', 'black', *laid(tree, 'top', [(side * 0.385, 1.458), (side * 0.545, 1.381)], (-0.028, 0.028), 0.003))
# The wipers, seen from above, where the source has them: both point to the car's left, from pivots at the
# screen's foot. Each is a thin arm with a wider, lower blade along its outer three fifths.
for pivot, tip in (((0.30, 0.800), (0.65, 0.645)), ((-0.33, 0.805), (0.18, 0.775))):
    pivot, tip = np.array(pivot), np.array(tip)
    put('wipers', 'black', *laid(tree, 'top', [pivot, tip], (-0.007, 0.007), 0.03))
    put('wipers', 'black', *laid(tree, 'top', [pivot + 0.4 * (tip - pivot), tip], (-0.014, 0.014), 0.022))
# The number plates, loose parts: blank plates (no text: the car is fictional) on the rear bumper, where the
# source has one in a shallow recess, and under the front bumper's brow, where it has a bracket.
for name, view, at, end in (('plate_rear', 'rear', (0.0, -0.045), -1), ('plate_front', 'front', (0.0, -0.052), 1)):
    if end > 0:  # on the source's bracket
        depth = float(np.nanmax(source.height(view, np.array([(x, at[1]) for x in (-0.12, 0.0, 0.12)]))))
    else:  # on the bumper as cast, which has no recess
        depth = max(-end * tree.ray_cast(Vector((x, end * -3, at[1])), Vector((0, end, 0)))[0].y for x in (-0.12, 0.0, 0.12))
    corners = blender([(x, y, end * (depth + out)) for out in (-0.02, 0.006) for x in (-0.16, 0.16) for y in (at[1] - 0.057, at[1] + 0.057)])
    faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
    put(name, 'plate', corners, solid(corners, faces, corners.mean(axis=0)))

# The wheel: the left front one, as the game takes it. WHEEL and REAR are the middles of the source's wheels as
# blender/cast_wheel.py gave them (a circle through the tyre's lower edge), where the wheel houses are hung. That
# circle came out 15 mm too high and as much too large on both axles: the rims' spokes are evenly spaced about a
# point that far below, AXLE, and the rim is measured there. The tyre has the size the car this one is modelled on
# had (asked for 2026-12-03), 205/50 R16 on a 16 x 7 rim, so 0.611 m across, which is also the source's about its
# rim's middle within a centimetre, as a section (radius, x) turned round the axle from bead to bead. FRONT and
# BACK are where the game's physics puts the wheels, on that car's track with the tyres on the ground the source
# stands on: the wheel is moved there once its rim is measured.
WHEEL, REAR, BEAD, TREAD = (0.7045, -0.162, 1.083), (0.7055, -0.163, -1.442), 0.2032, 0.3057
FRONT, BACK = (0.735, -0.4855 + TREAD, 1.083), (0.730, -0.4855 + TREAD, -1.442)
AXLE = (WHEEL[0], WHEEL[1] - 0.015, WHEEL[2])
TYRE = [(BEAD, -0.089, 'rubber'), (0.245, -0.1025, 'rubber'), (0.285, -0.1025, 'rubber'), (0.300, -0.094, 'rubber'),
        (TREAD, -0.078, 'rubber'), (TREAD, 0.078, 'rubber'), (0.300, 0.094, 'rubber'), (0.285, 0.1025, 'rubber'),
        (0.245, 0.1025, 'rubber'), (BEAD, 0.089, 'gold'), (BEAD - 0.004, 0.089, None)]  # the last band only gives the wheel the rim's colour
TYRE = [(r, WHEEL[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], 32))

# The openings in the front bumper. Its edge into each goes 4 cm in, and what the source has behind lies 6 to 17 cm
# in, so from the side one saw past it into the car. Black walls run from 1 cm under the opening's rim straight
# in: round the air intake to behind its mesh, and into each brake duct to a flat back 7 cm under the guide.
def well(name, floor, back):
    lift, flat, _ = frame(FRONT_VIEW, 1)
    outline = np.array([q for q in MEASURED[name][1] if q[0] >= 0])
    uv, h = flat(np.array([v.co for v in bpy.data.objects['body_bumper_front'].data.vertices]))
    away = np.linalg.norm(uv[None] - outline[:, None], axis=2)  # the bumper's face at each point: the highest of
    rim = np.array([h[d <= max(0.012, np.sort(d)[2])].max() for d in away])  # what lies by it, its rim among them
    n = len(outline)
    for side in (1, -1):
        points = np.vstack([lift(outline, rim - 0.01), lift(outline, np.full(n, floor))]) * [side, 1, 1]
        middle = points.mean(axis=0) * [back, 1, 1]  # an outline that is closed on the car's middle faces that
        walls = solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], middle)
        put('body_bumper_front', 'black', points, [f[::-1] for f in walls])
        if back:
            flat_back = solid(points[n:], [tuple(range(n - 1))], points[:n].mean(axis=0))
            put('body_bumper_front', 'black', points[n:], [f[::-1] for f in flat_back])  # it faces out of the opening


well('intake_edge', -0.12, 0)
well('duct', -0.07, 1)

# The car's underside, laid out for four-wheel drive with a flat four ahead of the front axle: a flat black floor
# 6 cm above the skirts' lower edge; over each wheel half a barrel 5 cm clear of the tyre, from a wall at
# |x| = 0.45 out to 0.80, which is inside the wings; under the floor the engine with the gearbox behind it, a cross
# member, a propeller shaft down the middle to the rear differential, drive shafts to all four hubs, lower arms, a
# fuel tank ahead of the rear axle and the exhaust down the left side to a silencer behind the left rear wheel.
# Nothing hangs lower than LOWEST, just above the skirts' lower edge, so none of it shows under the car from the side.
# It is closed all round, so that nobody sees in under the car or through it: the floor's ends reach out to the
# bumpers' lower edges, its sides down to the skirts', and the skirts' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.262, -0.318, 0.375, 0.45, 0.80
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
    put('body_floor', 'black', points, solid(points, fan, points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
for side in (1, -1):
    apron('bumper_low', AHEAD, side)
    apron('rear_bumper_low', BEHIND, side)
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the skirt's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    low = seams['skirt_low'][np.argsort(-seams['skirt_low'][:, 1])]  # Blender's Y is -z: from the rear forwards
    zs = np.linspace(*BETWEEN, 7)
    xs = np.interp(-zs, low[:, 1][::-1], low[:, 0][::-1]) - 0.004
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
for colour, xs, ys, zs in (('dark', (-0.36, 0.36), (LOWEST, FLOOR), (1.12, 1.50)),  # the flat four
                           ('chrome', (-0.14, 0.14), (-0.31, FLOOR), (0.55, 1.12)),  # gearbox and front differential
                           ('dark', (-0.50, 0.50), (-0.30, FLOOR), (0.86, 0.92)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.31, FLOOR), (-1.54, -1.34)),  # rear differential
                           ('dark', (-0.40, 0.18), (-0.30, FLOOR), (-1.20, -0.80)),  # fuel tank
                           ('dark', (0.22, 0.40), (LOWEST, FLOOR), (-0.60, 0.00))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.288
RODS = [('dark', 0.03, 6, (0.0, -0.285, 0.55), (0.0, -0.285, -1.34)),  # propeller shaft
        ('chrome', 0.028, 6, (0.31, PIPE, 1.12), (0.31, PIPE, 0.00)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.028, 6, (0.31, PIPE, -0.60), (0.31, PIPE, -1.26)),  # past the tank
        ('chrome', 0.028, 6, (0.31, PIPE, -1.26), (0.36, PIPE, -1.86))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.14, -0.28, 1.083), (side * 0.60, WHEEL[1], WHEEL[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.295, 0.89), (side * 0.62, -0.27, 1.06)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.28, REAR[2]), (side * 0.60, REAR[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.295, -1.20), (side * 0.62, -0.27, -1.42))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and a wide tail pipe that
# comes out under the rear bumper's lower edge on the left, with a black bore.
EXHAUST = (0.36, -0.272)
put('exhaust', 'dark', *box((0.24, 0.48), (1.86, 2.20), (LOWEST, FLOOR), top=True))
for colour, radius, sides, start, end in (('chrome', 0.045, 10, -2.18, -2.345), ('black', 0.036, 10, -2.31, -2.347)):
    put('exhaust', colour, *rod(blender((*EXHAUST, start))[0], blender((*EXHAUST, end))[0], radius, sides))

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
for name in ('body_floor', 'wipers', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('exhaust', (EXHAUST[0], -0.28, -2.05))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'wipers',
             'mirror_L', 'mirror_R', 'wing', 'plate_front', 'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's from outside along the axle, about the rim's own middle. The
# source's is a mesh of 8 spokes that each fork into two arms half way out, 16 where they meet the lip: its face
# is built whole with the source's windows cut in it, 8 between the spokes and 8 between each spoke's arms, each
# the mean of its eight places. One straight spoke repeated 16 times, about the tyre's measured middle, was what
# the car had first, and did not look like it. The brake disc and the caliper are where the source shows them.
# Gold, as the source has it. The lip reaches a real rim's flange out over the bead, 17.5 mm, so that 441 mm of
# the wheel is rim, as on a 16-inch wheel (asked for 2026-12-04): the source's own rim is 485 mm, with a broad lip
# outside its spokes, and beside it the car looked as if it stood on balloon tyres.
bpy.data.objects['wheel'].location = Vector(blender(AXLE)[0])
rim(load(args[0]), 8, 'gold', BEAD, TYRE[0][1] - WHEEL[0], windows=True, flange=0.0175)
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
