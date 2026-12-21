"""
Builds the Henry 2.0 Turbo 4x4 as cast panels from its high-resolution source, into a new file. Every panel of the
body, the glass, the bumpers and the lamps are cast from the source along measured seams (see blender/cast.py for
the method, and blender/ljung1600/cast_body.py and blender/kvarn240/cast_body.py, the recipes this one is written
after); the small details, the wheel and the underside are plain shapes laid on or hung under them, at the end of
this file.

    blender -b --factory-startup -P blender/henryTurbo4x4/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/henryTurbo4x4/henryTurbo4x4.blend source.blend \
        2.3133 0.001 0.3383 0.1133 set

The last line sets the frame by hand (`set`): the source is another generation than the model the car had before
(which lay 43 mm from it, median), so nothing could be fitted. The scale gives the wheelbase the game has, 2.608 m;
the shift puts the front axle at z = 1.095, the tyres' lower edge on the ground the game's car stands on,
y = -0.58, and the car's middle on x = 0. Measured that way (blender/cast_wheel.py) the source's wheels have their
middles at z = 1.095 and -1.512 and are 0.31 m in radius. The body's box, the track and the wheels' size in
src/physics/params.ts and the shape in src/render/bodies/henryTurbo4x4.ts follow the model.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. With a sheets folder, the seams are drawn there over maps of the source.
Check the result with blender/cast_check.py and render it with blender/cast_review.py. To move a seam, change its
points here and build again: both panels along it follow.

With --game the car is also saved as henryTurbo4x4.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here.

How the seams were found is said at each: most are grooves the source shows, followed with blender/cast_follow.py.
A seam marked PLACED is a line the source does not show. The source is the road car, without a texture, and the
model follows it: no light pod and no mud flaps. Its sunroof is left off.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cast import (Source, box, built, collection, crossing, joined, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, sheet, skinned, solid, turned)
import cast_lamp  # noqa: E402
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
    # The front door's front shut line, 0.1 to 0.5 mm deep (blender/cast_follow.py). It leans back over the
    # shoulder to the foot of the A-pillar, where it meets the bonnet's side line under the mirror's foot.
    'door_front': ('side', [(0.4945, -0.35), (0.498, -0.32), (0.5025, -0.29), (0.5045, -0.26), (0.5125, -0.23),
                            (0.5305, -0.20), (0.537, -0.17), (0.540, -0.14), (0.5445, -0.11), (0.551, -0.08),
                            (0.555, -0.05), (0.5585, -0.02), (0.559, 0.01), (0.560, 0.04), (0.5595, 0.07),
                            (0.556, 0.10), (0.5545, 0.13), (0.5495, 0.16), (0.543, 0.19), (0.535, 0.22),
                            (0.522, 0.25), (0.506, 0.28), (0.492, 0.291), (0.48, 0.298)]),
    # The shut line between the doors. Up the B-pillar it is a groove 0.1 to 0.2 mm deep. PLACED below the belt,
    # straight down from there: the source shows it only under the strip along the flank (z = -0.451 on a map).
    'door_mid': ('side', [(-0.452, -0.35), (-0.452, -0.20), (-0.452, 0.0), (-0.452, 0.17), (-0.454, 0.21),
                          (-0.4575, 0.24), (-0.46, 0.26), (-0.467, 0.29), (-0.4745, 0.32), (-0.481, 0.35),
                          (-0.487, 0.38), (-0.495, 0.41), (-0.5025, 0.44), (-0.5065, 0.47), (-0.514, 0.50),
                          (-0.5195, 0.53), (-0.524, 0.56), (-0.5295, 0.59), (-0.535, 0.62), (-0.541, 0.65),
                          (-0.547, 0.68), (-0.5515, 0.70), (-0.556, 0.725)]),
    # The groove under the doors, where the sill's cover begins: 0.2 to 2 mm deep, from arch to arch.
    'sill': ('side', [(-1.1515, -0.271), (-1.10, -0.271), (-1.00, -0.271), (-0.90, -0.2735), (-0.80, -0.272),
                      (-0.70, -0.276), (-0.60, -0.2755), (-0.50, -0.274), (-0.40, -0.2735), (-0.30, -0.275),
                      (-0.20, -0.275), (-0.10, -0.2755), (0.0, -0.275), (0.10, -0.2765), (0.20, -0.2765),
                      (0.30, -0.2765), (0.40, -0.2765), (0.50, -0.2765), (0.60, -0.2765), (0.70, -0.278),
                      (0.7275, -0.278)]),
    # The doors' upper edge, seen from above, from the foot of the A-pillar back to the C-pillar. Along the roof it
    # is the doors' shut line on the roof's shoulder, a groove 0.5 to 1.4 mm deep (followed), 2 cm inside the brink
    # where the roof turns down to the glass. PLACED up the A-pillar, 25 mm inside that brink: the source shows no
    # line there.
    'door_top': ('top', [(0.722, 0.48), (0.712, 0.45), (0.70, 0.42), (0.6945, 0.39), (0.691, 0.36), (0.684, 0.33),
                         (0.6775, 0.30), (0.6715, 0.27), (0.664, 0.24), (0.653, 0.21), (0.646, 0.18),
                         (0.6365, 0.15), (0.6275, 0.12), (0.618, 0.09), (0.6125, 0.06), (0.602, 0.03),
                         (0.594, 0.0), (0.5855, -0.02), (0.5805, -0.05), (0.5735, -0.08), (0.57, -0.11),
                         (0.5675, -0.14), (0.565, -0.17), (0.5625, -0.20), (0.5585, -0.26), (0.556, -0.32),
                         (0.5545, -0.38), (0.5535, -0.44), (0.5525, -0.50), (0.553, -0.56), (0.55, -0.62),
                         (0.551, -0.68), (0.5515, -0.74), (0.5545, -0.80), (0.556, -0.86), (0.559, -0.92),
                         (0.5605, -0.98), (0.5635, -1.04), (0.568, -1.10), (0.571, -1.13), (0.574, -1.16)]),
    # The bonnet's rear edge, seen from above: a groove 0.6 to 3 mm deep between it and the cowl, out to x = 0.54;
    # PLACED from there out to the bonnet's side line, on the curve a map shows.
    'bonnet_rear': ('top', [(-0.02, 0.6335), (0.02, 0.6335), (0.06, 0.6335), (0.12, 0.6345), (0.18, 0.6345),
                            (0.24, 0.6335), (0.30, 0.6295), (0.36, 0.6225), (0.42, 0.615), (0.48, 0.604),
                            (0.54, 0.5885), (0.60, 0.572), (0.65, 0.557), (0.70, 0.542)]),
    # The bonnet's side shut line, seen from above: a groove 0.3 to 0.5 mm deep along the wing's shoulder, from the
    # foot of the A-pillar (where it is the wing's edge against the cowl's end, and meets the door's shut line)
    # forwards to the groove between the headlamp and the lamp on the corner.
    'bonnet_side': ('top', [(0.678, 0.47), (0.677, 0.50), (0.6755, 0.56), (0.6765, 0.62), (0.675, 0.68),
                            (0.6745, 0.74), (0.6705, 0.80), (0.669, 0.86), (0.6665, 0.92), (0.664, 0.98),
                            (0.66, 1.04), (0.6585, 1.10), (0.6565, 1.16), (0.654, 1.22), (0.651, 1.28),
                            (0.648, 1.34), (0.6455, 1.40), (0.644, 1.46), (0.642, 1.52), (0.640, 1.58), (0.639, 1.61)]),
    # The bonnet's front edge over the grille, seen from above: 3 to 4 mm behind the brink where its top turns down
    # into a lip a centimetre high (a fall of 2 cm, followed), run on to the headlamp's corner.
    'bonnet_front': ('top', [(-0.02, 1.7105), (0.02, 1.7105), (0.08, 1.7105), (0.12, 1.710), (0.16, 1.707),
                             (0.20, 1.704), (0.24, 1.702), (0.262, 1.7005), (0.28, 1.699)]),
    # The groove under that lip, in the front face's view, 5 to 9 mm deep: the upper edge of the panel between the
    # headlamps.
    'grille_top': (NOSE_VIEW, [(-0.02, 0.0595), (0.02, 0.0595), (0.04, 0.0585), (0.08, 0.0585), (0.12, 0.057),
                                 (0.16, 0.0565), (0.20, 0.057), (0.24, 0.0565), (0.275, 0.0565)]),
    # The lamps' upper edge, the bonnet's front edge over the headlamp and the wing's over the lamp on the corner:
    # a groove 1 to 2 mm deep.
    'lamp_top': (NOSE_VIEW, [(0.243, -0.03), (0.2465, 0.01), (0.257, 0.03), (0.2635, 0.05), (0.268, 0.066), (0.28, 0.08), (0.30, 0.088),
                             (0.34, 0.094), (0.38, 0.0985), (0.42, 0.1005), (0.46, 0.1005), (0.50, 0.1005),
                             (0.54, 0.097), (0.58, 0.095), (0.62, 0.0945), (0.64, 0.0945)]),
    # The lamp on the corner, round three sides: its upper edge from the groove between it and the headlamp
    # outwards, its rounded rear edge on the flank (0.1 to 0.5 mm deep, and read off a map of the nose unrolled) and
    # its lower edge back in to that groove. The wing ends on it.
    'corner_lamp_edge': (NOSE_VIEW, [(0.60, 0.094), (0.6165, 0.0945), (0.66, 0.095), (0.69, 0.0945),
                                     (0.705, 0.091), (0.7145, 0.084), (0.7195, 0.07), (0.718, 0.05), (0.716, 0.03),
                                     (0.713, 0.01), (0.7085, -0.01), (0.7005, -0.03), (0.693, -0.045),
                                     (0.684, -0.055), (0.672, -0.060), (0.66, -0.0615), (0.62, -0.0615),
                                     (0.585, -0.0625)]),
    # The end of the wing under the lamps, straight down from the groove between them to the bumper. PLACED: the
    # strip under the lamps runs on from the wing to the grille without a line.
    'strip_end': (NOSE_VIEW, [(0.60, -0.04), (0.60, -0.075), (0.60, -0.11)]),
    # The lower edge of the wing and of the car's front face over the bumper, which stands 2 cm proud with a slot
    # 2 to 6 cm deep over it: 4 mm above the slot's brink, from the car's middle round to the arch's lip.
    'front_low': (NOSE_VIEW, [(-0.02, -0.087), (0.02, -0.087), (0.20, -0.087), (0.40, -0.087), (0.55, -0.087),
                              (0.65, -0.087), (0.72, -0.087), (0.78, -0.087), (0.806, -0.087)]),
    # The arches' openings: the crest of the lip each wing ends on (blender/cast_wheel.py), from the front
    # bumper's upper edge over the wheel to the sill's groove.
    'arch_front': ('side', [(1.395, -0.093), (1.387, -0.083), (1.365, -0.070), (1.343, -0.057), (1.309, -0.028),
                            (1.271, -0.004), (1.232, 0.015), (1.191, 0.030), (1.149, 0.041), (1.106, 0.048),
                            (1.062, 0.047), (1.019, 0.040), (0.976, 0.028), (0.935, 0.012), (0.895, -0.009),
                            (0.857, -0.036), (0.825, -0.069), (0.795, -0.106), (0.770, -0.147), (0.751, -0.192),
                            (0.735, -0.240), (0.7285, -0.270), (0.7275, -0.2775)]),
    # The wing's rear upper edge across the foot of the A-pillar, seen from above: a groove from where the door's
    # shut line comes over the shoulder in to the bonnet's side line. Read off a map.
    'pillar_foot': ('top', [(0.722, 0.48), (0.70, 0.488), (0.678, 0.495), (0.664, 0.50), (0.65, 0.505)]),
    # The front door's glass, all round: the glass's edge inside its seal. Drawn by hand on a sheet 2026-12-03 (the
    # placed outline it replaces stopped short of the roof and the A-pillar). Its front lower corner is behind the
    # mirror.
    'door_glass': ('side', [(-0.4765, 0.4630), (-0.4561, 0.3751), (-0.4329, 0.2879), (-0.4235, 0.2783),
                            (-0.4080, 0.2727), (-0.3692, 0.2700), (-0.0069, 0.2650), (0.2818, 0.2581),
                            (0.2872, 0.2724), (0.3021, 0.3768), (0.2889, 0.3938), (0.2508, 0.4258),
                            (0.1754, 0.4825), (0.0805, 0.5449), (0.0290, 0.5742), (-0.0139, 0.5959),
                            (-0.0544, 0.6140), (-0.0977, 0.6305), (-0.2025, 0.6493), (-0.3245, 0.6620),
                            (-0.4046, 0.6661), (-0.4873, 0.6671), (-0.5063, 0.6594), (-0.5080, 0.6431),
                            (-0.5074, 0.6262), (-0.4791, 0.4761), (-0.4765, 0.4630)], True),
    # The rear door's rear edge, from the roof to the arch: its frame's edge down the C-pillar (a line read off a
    # map from the side: it runs askew, and the follower loses it), then its shut line from the belt down to the
    # arch's lip (a groove 0.1 to 0.5 mm deep, followed).
    'door_rear': ('side', [(-1.06, 0.71), (-1.09, 0.698), (-1.108, 0.693), (-1.126, 0.682), (-1.14, 0.668),
                           (-1.157, 0.648), (-1.18, 0.622), (-1.21, 0.589),
                           (-1.246, 0.547), (-1.288, 0.496), (-1.33, 0.439), (-1.372, 0.382), (-1.402, 0.34),
                           (-1.42, 0.31), (-1.4245, 0.286), (-1.4225, 0.27), (-1.4205, 0.25), (-1.4155, 0.23),
                           (-1.4095, 0.21), (-1.403, 0.19), (-1.397, 0.17), (-1.391, 0.15), (-1.384, 0.13),
                           (-1.378, 0.11), (-1.372, 0.09), (-1.366, 0.07), (-1.362, 0.05), (-1.358, 0.03),
                           (-1.353, 0.012)]),
    # The rear arch's opening: the crest of its lip (blender/cast_wheel.py). The rear door ends on its front
    # quarter, from its shut line down to the sill, and the rear wing on the rest, back to the bumper.
    'arch_rear_door': ('side', [(-1.353, 0.012), (-1.322, 0.0), (-1.280, -0.024),
                                (-1.245, -0.058), (-1.215, -0.097), (-1.190, -0.139), (-1.171, -0.184),
                                (-1.156, -0.232), (-1.152, -0.262), (-1.1515, -0.271)]),
    'arch_rear': ('side', [(-1.751, -0.042), (-1.714, -0.023), (-1.674, -0.001),
                           (-1.631, 0.015), (-1.589, 0.027), (-1.545, 0.033), (-1.500, 0.038), (-1.456, 0.035),
                           (-1.411, 0.029), (-1.366, 0.016), (-1.353, 0.012)]),
    # The rear door's glass and the fixed light behind it, each all round: the glass's edge inside its seal. Drawn
    # by hand on a sheet 2026-12-03 (the fixed light's stroke was open at its upper corner and is closed there).
    'rear_glass': ('side', [(-1.2035, 0.4762), (-1.2032, 0.4335), (-1.1941, 0.3059), (-1.1906, 0.2940),
                            (-1.1719, 0.2921), (-1.0671, 0.2896), (-0.6322, 0.2824), (-0.6121, 0.2828),
                            (-0.5967, 0.2874), (-0.5959, 0.3013), (-0.5982, 0.3296), (-0.6251, 0.6219),
                            (-0.6225, 0.6359), (-0.6234, 0.6485), (-0.6294, 0.6581), (-0.6400, 0.6644),
                            (-0.6548, 0.6670), (-0.7369, 0.6694), (-0.8719, 0.6691), (-0.9819, 0.6626),
                            (-1.0393, 0.6559), (-1.0674, 0.6506), (-1.0842, 0.6430), (-1.0904, 0.6369),
                            (-1.1990, 0.4867), (-1.2035, 0.4762)], True),
    'tri_glass': ('side', [(-1.2275, 0.4515), (-1.2356, 0.4413), (-1.2677, 0.3875), (-1.3063, 0.3233),
                           (-1.3136, 0.3076), (-1.2915, 0.2997), (-1.2691, 0.2966), (-1.2436, 0.2973),
                           (-1.2146, 0.3032), (-1.2137, 0.3144), (-1.2246, 0.4294), (-1.2262, 0.447),
                           (-1.2275, 0.4515)], True),
    # The windscreen. Its side edge, seen from above, from its lower corner up the A-pillar to the roof: a ridge
    # 0.2 to 0.5 mm high (the seal). Its upper edge, PLACED on the fold where the roof turns down into the glass
    # (sections every 6 mm: the source has no line there). Its lower edge, PLACED 3 cm behind the bonnet's rear
    # edge, where sections show the glass begin under the wipers.
    'screen_side': ('top', [(0.679, 0.51), (0.675, 0.495), (0.667, 0.44), (0.6605, 0.40), (0.647, 0.36),
                            (0.6365, 0.32), (0.6245, 0.28), (0.616, 0.24), (0.6025, 0.20), (0.591, 0.16),
                            (0.5795, 0.12), (0.5655, 0.08), (0.5525, 0.04), (0.534, 0.0), (0.52, -0.03),
                            (0.51, -0.05)]),
    'screen_upper': ('top', [(-0.02, 0.012), (0.02, 0.012), (0.15, 0.008), (0.30, -0.002), (0.40, -0.012),
                             (0.50, -0.024), (0.56, -0.034)]),
    'screen_lower': ('top', [(0.695, 0.483), (0.672, 0.497), (0.65, 0.512), (0.60, 0.538), (0.54, 0.562),
                             (0.42, 0.583), (0.30, 0.597), (0.20, 0.603), (0.02, 0.605), (-0.02, 0.605)]),
    # The rear screen, seen from above: its upper edge (the fold, with a groove of 0.2 to 0.4 mm outside x = 0.2),
    # its side down the C-pillar (a groove 0.2 to 0.9 mm deep) and its lower edge, a centimetre ahead of the
    # steepest place of the step of 4 cm down to the boot lid, on the step's upper brink.
    'backlight_upper': ('top', [(-0.02, -1.356), (0.02, -1.356), (0.12, -1.352), (0.18, -1.3505), (0.24, -1.3475),
                                (0.30, -1.342), (0.36, -1.337), (0.42, -1.328), (0.48, -1.3235), (0.52, -1.320)]),
    'backlight_side': ('top', [(0.482, -1.31), (0.489, -1.34), (0.499, -1.38), (0.5105, -1.42), (0.5225, -1.46),
                               (0.536, -1.50), (0.548, -1.54), (0.558, -1.58), (0.575, -1.62), (0.5845, -1.66),
                               (0.5965, -1.70), (0.6045, -1.74), (0.612, -1.78)]),
    'backlight_lower': ('top', [(-0.02, -1.8425), (0.06, -1.8425), (0.12, -1.8425), (0.18, -1.8415),
                                (0.24, -1.8365), (0.30, -1.829), (0.36, -1.8205), (0.42, -1.809), (0.48, -1.7965),
                                (0.54, -1.783), (0.60, -1.770), (0.66, -1.757)]),
    # The boot lid's front edge, at the foot of that step: 12 mm behind its steepest place.
    'lid_front': ('top', [(-0.02, -1.8645), (0.06, -1.8645), (0.12, -1.8645), (0.18, -1.8635), (0.24, -1.8585),
                          (0.30, -1.851), (0.36, -1.8425), (0.42, -1.831), (0.48, -1.8185), (0.54, -1.805),
                          (0.60, -1.792), (0.66, -1.779)]),
    # The foot of the C-pillar, seen from above: from the rear door's frame at the belt back along the shoulder to
    # the boot lid's front corner. Behind z = -1.66 it is a groove 0.5 to 2 mm deep, followed; PLACED ahead of
    # that, where the pillar runs into the shoulder (sections every 15 cm).
    'c_foot': ('top', [(0.80, -1.39), (0.775, -1.45), (0.757, -1.52), (0.742, -1.60), (0.722, -1.66),
                       (0.7075, -1.70), (0.7065, -1.74), (0.70, -1.77), (0.68, -1.79), (0.655, -1.80),
                       (0.632, -1.80), (0.61, -1.80)]),
    # The boot lid's side shut line, in the lid's view: along the deck (a groove 0.1 to 0.5 mm deep, measured from
    # above with the wing taken off), over the rear edge and down the rear face to the tail lamp (0.2 to 0.5 mm
    # deep, measured from behind). Its first coordinate is the measured x; the second only says how far along.
    'lid_side': (LID_VIEW, [(0.630, -0.978), (0.6345, -1.045), (0.637, -1.092), (0.637, -1.140), (0.6345, -1.187),
                            (0.6335, -1.231), (0.6355, -1.275), (0.6365, -1.319), (0.6345, -1.362),
                            (0.635, -1.406), (0.635, -1.464), (0.636, -1.504), (0.6415, -1.520), (0.6465, -1.545),
                            (0.6505, -1.568), (0.653, -1.591), (0.6545, -1.613), (0.6555, -1.635)]),
    # The line across the rear face at the tail lamps' upper edge: the boot lid's lower edge over the number
    # plate's recess (a step, 3 mm) and over the lamps (a groove, 1 to 2 mm).
    'lamp_line': (TAIL_VIEW, [(-0.02, 0.1535), (0.06, 0.153), (0.12, 0.154), (0.18, 0.153), (0.24, 0.1525),
                              (0.30, 0.1535), (0.36, 0.1555), (0.44, 0.156), (0.52, 0.156), (0.60, 0.1565),
                              (0.68, 0.158)]),
    # The tail lamp's outline where the rear wing meets it: from the boot lid's side line out along its upper
    # edge, round its end on the corner (0.8 to 1 mm deep) and back in along its lower edge (0.3 to 0.6 mm).
    'tail_lamp_edge': (TAIL_VIEW, [(0.63, 0.157), (0.66, 0.158), (0.70, 0.158), (0.745, 0.156), (0.758, 0.148),
                                   (0.766, 0.13), (0.7725, 0.10), (0.776, 0.07), (0.7785, 0.04), (0.776, 0.025),
                                   (0.768, 0.015), (0.75, 0.0115), (0.70, 0.0115), (0.66, 0.0115),
                                   (0.635, 0.0115)]),
    # The end of the rear wing under the lamp, straight down from the boot lid's side line to the bumper. PLACED.
    'tail_strip_end': (TAIL_VIEW, [(0.655, 0.03), (0.655, -0.02), (0.655, -0.07)]),
    'tail_lamp_inner': (TAIL_VIEW, [(0.3245, 0.17), (0.3245, 0.12), (0.3245, 0.09), (0.324, 0.06), (0.323, 0.03),
                                    (0.323, -0.005)]),
    'tail_lamp_low': (TAIL_VIEW, [(0.30, 0.0135), (0.36, 0.0135), (0.44, 0.0115), (0.52, 0.012), (0.60, 0.0125),
                                  (0.68, 0.0115)]),
    # The lower edge of the rear face and of the rear wing over the bumper, 5 mm above the brink of the slot along
    # its top (8 to 9 cm deep across the car), from the car's middle round the corner to the arch.
    'rear_low': (TAIL_VIEW, [(-0.02, -0.042), (0.02, -0.042), (0.30, -0.042), (0.60, -0.042), (0.80, -0.042),
                             (1.00, -0.042), (1.20, -0.042), (1.306, -0.042)]),
    # The grille's opening in the panel between the headlamps, from the middle of its upper edge round to the
    # middle of its lower edge: a brink, read off a map of the nose.
    'grille_edge': (NOSE_VIEW, [(-0.02, 0.032), (0.02, 0.032), (0.17, 0.032), (0.19, 0.026), (0.198, 0.012),
                                (0.198, -0.035), (0.19, -0.05), (0.17, -0.058), (0.02, -0.058), (-0.02, -0.058)]),
    # The headlamp's inner edge (a groove 1 to 5 mm deep) and the lamps' lower edge (2 to 4 mm deep; the wiper
    # lies across it), where the panel between the headlamps and the strip under them end.
    'lamp_inner': (NOSE_VIEW, [(0.264, 0.075), (0.2635, 0.05), (0.257, 0.03), (0.2465, 0.01), (0.245, -0.01),
                               (0.2425, -0.03), (0.241, -0.05), (0.2405, -0.075)]),
    'lamp_low': (NOSE_VIEW, [(0.225, -0.062), (0.26, -0.062), (0.30, -0.0615), (0.42, -0.062), (0.50, -0.062),
                             (0.58, -0.063), (0.615, -0.0625)]),
    # The front bumper, in its own view. Its upper edge: 4 mm under the slot between it and the body, above the
    # sloping top its face turns over into (sections), from the car's middle round to the arch. Its lower edge,
    # 8 mm above the body's (PLACED: the lip under the intake rolls in under the car), and its end on the arch's
    # lip, 3 mm inside the lip (blender/cast_wheel.py).
    'bumper_top': (FRONT_BUMPER_VIEW, [(-0.02, -0.106), (0.02, -0.106), (0.30, -0.106), (0.60, -0.106),
                                       (0.80, -0.106), (0.90, -0.106), (0.99, -0.106)]),
    'bumper_low': (FRONT_BUMPER_VIEW, [(-0.02, -0.434), (0.20, -0.434), (0.40, -0.426), (0.75, -0.422),
                                       (0.90, -0.42), (0.975, -0.42)]),
    'bumper_end': ('side', [(1.440, -0.43), (1.440, -0.36), (1.438, -0.313), (1.432, -0.265), (1.425, -0.219),
                            (1.412, -0.175), (1.404, -0.145), (1.398, -0.12), (1.394, -0.098)]),
    # The air intake across the bumper, from the middle of its upper edge round its end under the fog lamp to the
    # middle of its lower edge, 3 to 4 mm outside its brinks: one opening (the source divides it with two posts a
    # centimetre wide, which are left out). Read off a map of the bumper unrolled.
    'intake_edge': (FRONT_BUMPER_VIEW, [(-0.02, -0.337), (0.02, -0.337), (0.30, -0.337), (0.60, -0.337),
                                        (0.76, -0.338), (0.785, -0.345), (0.801, -0.363), (0.795, -0.381),
                                        (0.775, -0.390), (0.60, -0.390), (0.30, -0.390), (0.02, -0.390),
                                        (-0.02, -0.390)]),
    # The fog lamp in the bumper, all round: a rectangle with rounded corners, read off the same map.
    'fog': (FRONT_BUMPER_VIEW, [(0.532, -0.166), (0.676, -0.166), (0.684, -0.174), (0.684, -0.244), (0.676, -0.252),
                                (0.532, -0.252), (0.524, -0.244), (0.524, -0.174), (0.532, -0.166)], True),
    # The rear bumper, in its own view: its upper edge 4 mm under the slot between it and the body, above the
    # sloping top its face turns over into (sections), its
    # lower edge (PLACED 8 mm above the body's, with a notch for the tail pipe as the source has it) and its end on
    # the arch's lip, 3 mm inside the lip.
    'rear_bumper_crest': (REAR_BUMPER_VIEW, [(-0.02, -0.069), (0.02, -0.069), (0.30, -0.069), (0.60, -0.069),
                                             (0.80, -0.069), (1.00, -0.069), (1.20, -0.069), (1.37, -0.069)]),
    'rear_bumper_low': (REAR_BUMPER_VIEW, [(-0.02, -0.284), (0.30, -0.284), (0.535, -0.284), (0.545, -0.262),
                                           (0.565, -0.25), (0.62, -0.25), (0.64, -0.262), (0.65, -0.286),
                                           (0.90, -0.292), (1.10, -0.305), (1.20, -0.312), (1.275, -0.318)]),
    'rear_bumper_end': ('side', [(-1.887, -0.34), (-1.879, -0.307), (-1.863, -0.258), (-1.846, -0.211),
                                 (-1.828, -0.168), (-1.806, -0.127), (-1.788, -0.095), (-1.777, -0.075), (-1.771, -0.062)]),
    # The sill's cover under the doors: its ends on the arches' lips and its lower edge, 8 mm above the body's
    # (PLACED: it is rolled in under the car; sections every 40 cm).
    'sill_end_front': ('side', [(0.7285, -0.262), (0.7275, -0.2775), (0.724, -0.291), (0.720, -0.33),
                                (0.718, -0.39)]),
    'sill_end_rear': ('side', [(-1.152, -0.262), (-1.1515, -0.271), (-1.1505, -0.282), (-1.146, -0.333),
                               (-1.145, -0.395)]),
    'sill_low': ('side', [(0.74, -0.378), (0.40, -0.369), (0.0, -0.359), (-0.40, -0.369), (-0.80, -0.389),
                          (-1.10, -0.384), (-1.17, -0.384)]),
    # The headlamp's lens and the corner lamp's, each all round, 4 mm inside the grooves round them.
    'headlamp': (NOSE_VIEW, [(0.247, -0.058), (0.596, -0.058), (0.6125, 0.090), (0.54, 0.092), (0.50, 0.0965),
                             (0.42, 0.0965), (0.38, 0.0945), (0.34, 0.090), (0.30, 0.083), (0.283, 0.076),
                             (0.272, 0.064), (0.2675, 0.05), (0.261, 0.03), (0.2505, 0.01), (0.247, -0.03),
                             (0.247, -0.058)], True),
    'corner_lamp': (NOSE_VIEW, [(0.604, -0.058), (0.66, -0.0575), (0.672, -0.056), (0.682, -0.051),
                                (0.689, -0.043), (0.6965, -0.03), (0.7045, -0.01), (0.709, 0.01), (0.712, 0.03),
                                (0.714, 0.05), (0.7155, 0.07), (0.711, 0.082), (0.703, 0.0875), (0.69, 0.0905),
                                (0.66, 0.091), (0.6205, 0.0905), (0.6075, 0.01), (0.604, -0.058)], True),
    # The tail lamp's lens, 4 mm inside the grooves round it: its upper edge from its inner end outwards and on
    # round its end on the corner, its lower edge, and its inner end.
    'lens_top': (TAIL_VIEW, [(0.31, 0.152), (0.3285, 0.152), (0.60, 0.1525), (0.70, 0.154), (0.743, 0.152),
                             (0.754, 0.145), (0.762, 0.13), (0.7685, 0.10), (0.772, 0.07), (0.7745, 0.04),
                             (0.7735, 0.028), (0.770, 0.02), (0.766, 0.012)]),
    'lens_low': (TAIL_VIEW, [(0.31, 0.0175), (0.3285, 0.0175), (0.44, 0.0155), (0.60, 0.0165), (0.75, 0.0165),
                             (0.78, 0.0165)]),
    'lens_inner': (TAIL_VIEW, [(0.3285, 0.17), (0.3285, 0.10), (0.3285, 0.0)]),
}
# What a panel's surface is carried on under, as outlines: parts of their own later, or left off.
WITHOUT = {
    # The door handles with their pockets.
    'handle_front': ('side', [(-0.40, 0.14), (-0.22, 0.14), (-0.22, 0.22), (-0.40, 0.22), (-0.40, 0.14)]),
    'handle_rear': ('side', [(-1.31, 0.15), (-1.13, 0.15), (-1.13, 0.25), (-1.31, 0.25), (-1.31, 0.15)]),
    # The door mirror, which stands on the door's frame in the front corner of its glass.
    'mirror': ('side', [(0.26, 0.23), (0.42, 0.23), (0.42, 0.40), (0.26, 0.40), (0.26, 0.23)]),
    # The wipers on the windscreen and the cowl, seen from above: they lie differently on the car's two sides.
    'wipers': ('top', [(-0.02, 0.50), (0.63, 0.50), (0.63, 0.648), (-0.02, 0.648), (-0.02, 0.50)]),
    # The headlamp's wiper, in the front face's view.
    'lamp_wiper': (NOSE_VIEW, [(0.33, -0.105), (0.56, -0.105), (0.56, -0.02), (0.33, -0.02), (0.33, -0.105)]),
    # The two small openings beside the number plate on the front bumper, in the bumper's view.
    'tow_eye': (FRONT_BUMPER_VIEW, [(0.275, -0.31), (0.365, -0.31), (0.365, -0.23), (0.275, -0.23), (0.275, -0.31)]),
    # The number plate in its recess between the tail lamps, seen from behind.
    'plate_frame': ('rear', [(-0.02, 0.0), (0.30, 0.0), (0.30, 0.15), (-0.02, 0.15), (-0.02, 0.0)]),
    # What is left of the wing's feet on the deck and the lid once the wing is taken off, seen from above.
    'wing_foot': ('top', [(0.585, -2.36), (0.665, -2.36), (0.665, -2.23), (0.585, -2.23), (0.585, -2.36)]),
    'wing_stalk': ('top', [(-0.04, -2.45), (0.04, -2.45), (0.04, -2.35), (-0.04, -2.35), (-0.04, -2.45)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.
bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The same without the wing on the boot lid (the part `wing`): every triangle with a point behind z = -2.185 that
# is more than a centimetre over the lid and the deck where the wing's blade is, or has a face of the car that
# looks upwards between 3 mm and 11 cm straight under it (the wing's ends, which come down to the deck: their
# undersides are only millimetres over it). The lid's own rear edge has the rear face under it, which looks
# backwards, and stays. What lies under the wing is measured and cast from this one.
bare = Source.__new__(Source)
_x, _y, _z = np.abs(source.co[:, 0]), source.co[:, 2], -source.co[:, 1]
_zone = (_z < -2.185) & (_x < 0.76)
_over = np.interp(_x, [0, 0.3, 0.6, 0.7, 0.74], [0.343, 0.340, 0.326, 0.308, 0.298])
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


class Closed:
    """A source whose roof is closed where the source has its sunroof, which stands open: seen from above, inside
    that field the height is a smooth surface fitted to the roof round it (even across the car, of order 3 along
    it)."""

    FIELD = (0.47, -0.585, -0.225)  # |x| under, z from and to

    def __init__(self, source):
        self.source = source
        x, z = (g.ravel() for g in np.meshgrid(np.arange(0.0, 0.54, 0.02), np.arange(-0.90, 0.0, 0.02)))
        round_it = ~self.within(x, z)
        y = source.mean_height('top', np.column_stack([x, z])[round_it])
        ok = ~np.isnan(y)
        self.fit = np.linalg.lstsq(self.terms(x[round_it][ok], z[round_it][ok]), y[ok], rcond=None)[0]

    def within(self, x, z):
        return (np.abs(x) < self.FIELD[0]) & (z > self.FIELD[1]) & (z < self.FIELD[2])

    @staticmethod
    def terms(x, z):
        return np.column_stack([np.ones(len(x)), z, z**2, z**3, x**2, x**2 * z, x**2 * z**2, x**4])

    def closed(self, view, uv, h):
        if view != 'top':
            return h
        h, inside = np.array(h, float), self.within(uv[:, 0], uv[:, 1])
        h[inside] = self.terms(uv[inside, 0], uv[inside, 1]) @ self.fit
        return h

    def mean_height(self, view, uv, side=1):
        return self.closed(view, uv, self.source.mean_height(view, uv, side))

    def height(self, view, uv, side=1):
        return self.closed(view, uv, self.source.height(view, uv, side))

    def __getattr__(self, name):
        return getattr(self.source, name)


class Faced:
    """A source whose boot lid's rear face is smooth: in the lid's view, inside that field (from 2 cm under the
    lid's rear edge down past the tail lamps' line) the height is an even surface fitted to the face without its
    lock and its badges (even across the car, of order 2 down it). The source's face has them, and creases round
    the lock."""

    FIELD = (0.67, -1.67, -1.535)  # |x| under, the view's second coordinate from and to

    def __init__(self, source):
        self.source = source
        x, v = (g.ravel() for g in np.meshgrid(np.arange(0.0, 0.645, 0.015), np.arange(-1.625, -1.535, 0.006)))
        plain = (x > 0.07) & ~((x > 0.34) & (x < 0.62) & (v > -1.60) & (v < -1.545))  # not the lock, not a badge
        h = source.mean_height(LID_VIEW, np.column_stack([x, v])[plain])
        ok = ~np.isnan(h)
        self.fit = np.linalg.lstsq(self.terms(x[plain][ok], v[plain][ok]), h[ok], rcond=None)[0]

    def within(self, x, v):
        return (np.abs(x) < self.FIELD[0]) & (v > self.FIELD[1]) & (v < self.FIELD[2])

    @staticmethod
    def terms(x, v):
        return np.column_stack([np.ones(len(x)), v, v**2, x**2, x**2 * v, x**4])

    def faced(self, view, uv, h):
        if view != LID_VIEW:
            return h
        h, inside = np.array(h, float), self.within(uv[:, 0], uv[:, 1])
        h[inside] = self.terms(uv[inside, 0], uv[inside, 1]) @ self.fit
        return h

    def mean_height(self, view, uv, side=1):
        return self.faced(view, uv, self.source.mean_height(view, uv, side))

    def height(self, view, uv, side=1):
        return self.faced(view, uv, self.source.height(view, uv, side))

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


SEAM = 0.001  # a seam's points follow it within a millimetre: each is triangles in two panels' rolled edges
seams = {name: seam(bare, line[0], line[1], corners=len(line) > 2, tolerance=SEAM) for name, line in MEASURED.items()}
seams.update({name: seam(bare, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from the middle of its rear edge out to its side line, forwards along
# that to the lamps, in along the headlamp's upper edge and back along its front edge over the grille.
made = panel(bare, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', '-lamp_top', '-bonnet_front', [(0.0, 1.75), (0.0, 0.60)]], mirror=True,
             limit=1400, picture=picture('bonnet'))
# A front door from the sill's line to its shut line on the A-pillar and the roof, seen from the side: its skin and the frame
# round its window, with the glass in the window's opening, in the same part.
made += panel(bare, seams, 'body_door_front', 'paint', 'side', ['sill', 'door_front', 'door_top', '-door_mid'],
              pair=True, without=['handle_front', 'mirror'], openings=[['door_glass']], limit=800,
              picture=picture('door_front'))
made += panel(bare, seams, 'body_door_front', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=100)
# A front wing turns from the flank over its shoulder onto the top, where the bonnet's shut line is, and round the
# lamp on the corner to the strip under the lamps. It is unrolled round an axis inside it. It ends on the lip of
# the arch's opening, where its edge is rolled 25 mm in.
made += panel(bare, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', 'corner_lamp_edge', 'strip_end', 'front_low',
               ('arch_front', 0.002, 0.025), '-sill'], pair=True, limit=800, picture=picture('wing'))
# A rear door, as the front one: its skin from the sill's line up to the frame's upper edge and back to its frame's
# edge on the C-pillar, with the door's glass and the fixed light behind it. It ends on the front quarter of the
# rear arch's lip.
made += panel(bare, seams, 'body_door_rear', 'paint', 'side',
              ['sill', 'door_mid', 'door_top', 'door_rear', ('arch_rear_door', 0.002, 0.025)],
              pair=True, without=['handle_rear'], openings=[['rear_glass'], ['tri_glass']], limit=800,
              picture=picture('door_rear'))
for glass in ('rear_glass', 'tri_glass'):
    made += panel(bare, seams, 'body_door_rear', 'glass', 'side', [glass], pair=True, rolled=False, order=3,
                  limit=80)
# The windscreen, seen from the front and above: its left half, mirrored. Like every glass it is one even sheet (a
# polynomial of order 3).
made += panel(bare, seams, 'body_screen', 'glass', SCREEN_VIEW,
              ['screen_upper', '-screen_side', 'screen_lower', [(0.0, -0.10), (0.0, 0.56)]], mirror=True,
              rolled=False, without=['wipers'], order=3, limit=260)
# The roof with the A-pillars and the C-pillars, seen from above: its left half, from the middle of the rear
# screen's upper edge forwards to the windscreen, down the windscreen's side to the foot of the A-pillar, back
# along the doors' frames, down the rear door's frame on the C-pillar to the belt, back along the pillar's foot to
# the boot lid's corner, and up the rear screen's side. The source's sunroof is left off: the roof is cast closed.
made += panel(Closed(bare), seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.40), (0.0, 0.05)], 'screen_upper', '-screen_side', '-pillar_foot', 'door_top', 'door_rear',
               'c_foot', '-backlight_lower', '-backlight_side', '-backlight_upper'], mirror=True,
              tolerance=0.002, limit=2200, picture=picture('roof'))
# The rear screen, seen from above.
made += panel(bare, seams, 'body_backlight', 'glass', 'top',
              ['backlight_upper', 'backlight_side', '-backlight_lower', [(0.0, -1.88), (0.0, -1.32)]], mirror=True,
              rolled=False, order=3, limit=200)
# The cowl between the bonnet and the windscreen, seen from above: its left half, black plastic, cast under the
# wipers (the lower of the car's two sides is taken).
made += panel(bare, seams, 'body_cowl', 'black', 'top',
              ['bonnet_rear', '-bonnet_side', 'screen_lower', [(0.0, 0.58), (0.0, 0.66)]], mirror=True,
              without=['wipers'], limit=300, picture=picture('cowl'))
# The boot lid, seen from behind and above with the wing taken off: its left half, from its front edge at the foot
# of the step under the rear screen back along its side line, over its rear edge and down the rear face to the line
# over the number plate's recess and the tail lamps. Its rear face is smooth: the source's lock, badges and creases
# are left off (Faced, above). Where the wing's stalk and feet stood, the lid is carried on under what is left of
# them.
made += panel(Faced(bare), seams, 'body_bootlid', 'paint', LID_VIEW,
              ['lid_front', 'lid_side', '-lamp_line', [(0.0, -1.66), (0.0, -1.04)]], mirror=True,
              without=['wing_foot', 'wing_stalk'], limit=1100, picture=picture('bootlid'))
# A rear wing, in one piece, seen from the side, above and behind at once: its top beside the boot lid from the
# C-pillar's foot back, its flank from the rear door back, and its end round the rear corner onto the rear face as
# far as the lid's side line, down to the lip of the arch and the bumper, and round the outer end of the tail lamp.
made += panel(bare, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['-door_rear', 'c_foot', 'lid_side', 'tail_lamp_edge', 'tail_strip_end', 'rear_low',
               ('arch_rear', 0.002, 0.025)], pair=True, limit=1100, picture=picture('quarter'))
# The panel between the tail lamps with the number plate's recess (the plate is a part of its own), and the strip
# under each lamp in to the rear wing's end, unrolled round the corner.
made += panel(bare, seams, 'body_tail', 'paint', TAIL_VIEW,
              ['lamp_line', 'tail_lamp_inner', 'tail_lamp_low', 'tail_strip_end', '-rear_low',
               [(0.0, -0.07), (0.0, 0.18)]], mirror=True, without=['plate_frame'], joins=False, limit=160)
# The tail lamp, unrolled round the rear corner: one part in four fields, as on the car. From the corner in to the
# boot lid's side line the indicator; of the rest, the brake lamp over the outer two thirds, then the reversing
# lamp and innermost the rear fog lamp, a sixth each. The source's lens has ribs elsewhere: the lines between the
# fields are PLACED.
LID, INNER = 0.655, 0.3285
fields = [('fog', INNER), ('reverse', INNER + (LID - INNER) / 6), ('tail', INNER + (LID - INNER) / 3), ('amber', LID)]
for k, (colour, start) in enumerate(fields):
    first = 'lens_inner' if k == 0 else [(start, 0.17), (start, 0.0)]
    last = [[(fields[k + 1][1], 0.0), (fields[k + 1][1], 0.17)]] if k + 1 < len(fields) else []
    made += panel(bare, seams, 'taillight', colour, TAIL_VIEW, [first, 'lens_low', *last, '-lens_top'], pair=True,
                  rolled=False, joins=False, limit=60)
# The car's front face between the headlamps, with the strip under them out to the wings' ends, unrolled round the
# corner: its left half, from the bonnet's lip down to the slot over the bumper. The grille is a hole in it.
made += panel(bare, seams, 'body_grille', 'paint', NOSE_VIEW,
              [[(0.0, 0.075), (0.0, 0.03)], '~grille_edge', [(0.0, -0.05), (0.0, -0.10)], 'front_low', '-strip_end',
               '-lamp_low', '-lamp_inner', '-grille_top'], mirror=True, without=['lamp_wiper'], sunk=0.07,
              joins=False, limit=300, picture=picture('grille'))
# The grille's field, in the same part: a black plane 2 cm behind its bars' faces (the bars come later; bars with
# gaps right through between them have no surface to cast).
made += panel(Flat(bare, NOSE_VIEW, 0.14), seams, 'body_grille', 'black', NOSE_VIEW,
              ['grille_edge', [(0.0, -0.07), (0.0, 0.045)]], mirror=True, order=1, rolled=False, joins=False,
              limit=40)
# The headlamp's lens, which is clear ('lens': the game draws it as its cover, over what is laid inside the lamp,
# further down), and the lens of the lamp on the corner beside it, each as the source has it in its hole. The corner lamp is amber, as on the car in the photographs.
made += panel(bare, seams, 'headlight', 'lens', NOSE_VIEW, ['headlamp'], pair=True, rolled=False, joins=False,
              without=['lamp_wiper'], limit=80)
made += panel(bare, seams, 'blinker', 'amber', NOSE_VIEW, ['corner_lamp'], pair=True, rolled=False, joins=False,
              limit=60)
# The front bumper, unrolled round its corner: its left half, from the middle of its lower edge round to the arch,
# up the arch's lip and back along the brink of its top to the car's middle; then down the middle and round the air
# intake. The fog lamp is a hole in it; the intake is closed behind by well() below. Painted, and cast from the
# mean of the car's two sides.
made += panel(Even(bare), seams, 'body_bumper_front', 'paint', FRONT_BUMPER_VIEW,
              ['bumper_low', 'bumper_end', '-bumper_top', [(0.0, -0.09), (0.0, -0.33)], '~intake_edge',
               [(0.0, -0.395), (0.0, -0.45)]], mirror=True, without=['tow_eye'], openings=[['fog']], sunk=0.03,
              tolerance=0.0025,
              joins=False, limit=1300, picture=picture('bumper_front'))
# The fog lamps: each lens as the source has it, in its hole, clear like the headlamp's.
made += panel(bare, seams, 'foglight', 'lens', FRONT_BUMPER_VIEW, ['fog'], pair=True, rolled=False, order=2,
              joins=False, limit=60)
# The rear bumper's face, unrolled round its corner: its left half, from the brink of its top down to where it
# curls in under the car, from the car's middle round to the arch. Painted.
made += panel(Even(bare), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rear_bumper_crest', 'rear_bumper_end', '-rear_bumper_low', [(0.0, -0.30), (0.0, -0.055)]],
              mirror=True, tolerance=0.0025, joins=False, limit=1200, picture=picture('bumper_rear'))
# A sill's cover, seen from the side: from the groove under the doors down to 8 mm above the body's lower edge,
# between the arches.
made += panel(bare, seams, 'body_sill', 'paint', 'side', ['sill', 'sill_end_front', 'sill_low', '-sill_end_rear'],
              pair=True, limit=400)
joined(made)
# Where three or four panels meet, their rolled edges' ends are put in one place: the windscreen's lower corner
# (bonnet, wing, cowl and roof), the foot of the A-pillar (wing, door and roof), the rear door frame's lower corner
# at the belt (door, roof and rear wing) and the boot lid's front corner (lid, rear wing and roof).
for point in ((0.677, 0.312, 0.495), (0.722, 0.298, 0.48), (0.795, 0.286, -1.4245), (0.634, 0.34, -1.80)):
    met(made, point)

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


# The grille's bars: three across the car, as the source has them, laid on the grille's flat field as their left
# halves and mirrored. Not cast: bars with gaps right through between them are a part each, not a surface.
face = rested([bpy.data.objects['body_grille']])
for y in (-0.045, -0.015, 0.0175):
    points, faces, _ = laid(face, 'front', [(0.0, y), (0.196, y)], (-0.007, 0.007), 0.02, half=True)
    put('body_grille', 'dark', points, faces)
    put('body_grille', 'dark', points * [-1, 1, 1], [f[::-1] for f in faces])
# The slots in the bonnet ahead of the cowl: nine black slats laid on the bonnet, on its left half and mirrored.
for x in np.linspace(0.03, 0.27, 9):
    points, faces, _ = laid(tree, 'top', [(x, 0.682), (x, 0.722)], (-0.006, 0.006), 0.002)
    put('body_bonnet', 'black', points, faces)
    put('body_bonnet', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])  # the same on both sides
# A door handle on each door, one black bar where the source's handle has its grip, and the black seal round each
# side window: a band 13 mm wide and 3 mm proud on the door's frame, from 3 mm outside the glass's edge.
SEAL = ((0.003, 0.016), 0.003)
flat = {view: frame(view, 1)[1] for view in ('side',)}
for side, tag in ((1, '_L'), (-1, '_R')):
    for name, front, rear, y in (('body_door_front', -0.245, -0.385, 0.172), ('body_door_rear', -1.155, -1.285, 0.185)):
        put(name + tag, 'black', *laid(tree, 'side', [(front, y), (rear, y)], (-0.012, 0.012), 0.012, side))
    put('body_door_front' + tag, 'black', *laid(tree, 'side', flat['side'](seams['door_glass'])[0], *SEAL, side, closed=True))
    for glass in ('rear_glass', 'tri_glass'):
        put('body_door_rear' + tag, 'black', *laid(tree, 'side', flat['side'](seams[glass])[0], *SEAL, side, closed=True))

# The door mirrors, loose parts as in the game, measured on the source as sections along the mirror, from the
# door outwards (as the Ljung's and the Kvarn's). A section is the housing's front face seen from the front, its
# flat top and bottom, and behind it the frame with the glass sunk in it, seen from behind. The foot it stands on
# is a short rod from the door's frame into the housing. Painted, as the source's.
FRAME, LEDGE = 0.012, 0.003


def mirror_section(x, glazed):
    ys = np.arange(0.20, 0.40, 0.002)
    at = np.column_stack([np.full(len(ys), x), ys])
    faces = np.column_stack([source.mean_height('front', at, 1), -source.mean_height('rear', at, 1)])
    there = ys[((faces > 0.22) & (faces < 0.47)).all(axis=1)]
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
stations = [(0.812, False), (0.822, False), (0.825, True), (0.85, True), (0.88, True), (0.912, True),
            (0.915, False), (0.930, False), (0.941, False)]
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
    put('mirror' + tag, 'paint', *rod(blender((side * 0.745, 0.285, 0.415))[0], blender((side * 0.825, 0.31, 0.375))[0],
                                      0.022, 8))

# The wing on the boot lid, the loose part `wing`: a blade that stands free over the lid's rear edge on a stalk in
# the middle, with its ends turned down onto the rear wings. Its sections along the car, at stations across it,
# are taken from the source's own points (those taken out of `bare`, without what stands under the blade): at each
# station the point furthest out in each of sixteen sectors round their middle. Painted.
_wing_at = np.column_stack([_x, _y, _z])[_blade | (_wing & (_x > 0.56))]  # the blade, and all of its ends


def wing_section(x):
    near = _wing_at[np.abs(_wing_at[:, 0] - max(x, 0.03)) < 0.01][:, 1:]  # (y, z); the stalk is at x = 0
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
    return [(x, y, z) for y, z in ring]


across = [0.0, 0.10, 0.20, 0.30, 0.40, 0.50, 0.58, 0.63, 0.67, 0.70, 0.714]
rings = np.array([wing_section(x) for x in across])
rings = np.concatenate([(rings * [-1, 1, 1])[:0:-1], rings])  # from the right end to the left
points, bands, ends = skinned(blender(rings.reshape(-1, 3)).reshape(len(rings), -1, 3))
put('wing', 'paint', points, [f for band in bands for f in band] + ends, measured=True)
cuboid('wing', 'paint', (-0.018, 0.018), (0.32, 0.368), (-2.44, -2.38))  # its stalk

# The black seal round the rear screen: a band 16 mm wide and 3 mm proud laid over the glass's edge, half on the
# glass and half on the body, all round. Its path is the glass's outline seen from above: its left half, mirrored.
half = [(0.0, -1.356), (0.12, -1.352), (0.24, -1.3475), (0.36, -1.337), (0.44, -1.327), (0.478, -1.324),
        (0.489, -1.34), (0.499, -1.38), (0.5225, -1.46), (0.548, -1.54), (0.575, -1.62), (0.5965, -1.70),
        (0.607, -1.762), (0.60, -1.770), (0.54, -1.783), (0.42, -1.809), (0.30, -1.829), (0.18, -1.8415),
        (0.0, -1.8425)]
points, faces, _ = laid(tree, 'top', half, (-0.008, 0.008), 0.003, half=True)
put('body_backlight', 'black', points, faces)
put('body_backlight', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
# The same seal round the windscreen: its path is the glass's outline seen from above, its left half, from the middle
# of the lower edge out to the lower corner, up the A-pillar and back along the upper edge. The source shows the
# seal only up the A-pillar; along the upper and lower edges the band lies on the placed edges.
half = [(0.0, 0.605), (0.20, 0.603), (0.30, 0.597), (0.42, 0.583), (0.54, 0.562), (0.60, 0.538), (0.65, 0.512),
        (0.666, 0.501), (0.675, 0.490), (0.667, 0.44), (0.6605, 0.40), (0.647, 0.36), (0.6365, 0.32), (0.6245, 0.28),
        (0.616, 0.24), (0.6025, 0.20), (0.591, 0.16), (0.5795, 0.12), (0.5655, 0.08), (0.5525, 0.04), (0.534, 0.0),
        (0.523, -0.022), (0.50, -0.024), (0.40, -0.012), (0.30, -0.002), (0.15, 0.008), (0.0, 0.012)]
points, faces, _ = laid(tree, 'top', half, (-0.008, 0.008), 0.003, half=True)
put('body_screen', 'black', points, faces)
put('body_screen', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
# The wipers, seen from above: plain bars PLACED where the source has its two (lumps that cannot be told apart, one
# pivoting at the car's middle and one at its left, both lying to the right along the windscreen's foot). Each is
# a blade 40 cm long and a thinner, higher arm from its pivot to the blade's middle.
for pivot, blade in (((0.60, 0.530), ((0.56, 0.517), (0.16, 0.536))), ((0.042, 0.625), ((0.02, 0.602), (-0.36, 0.556)))):
    put('wipers', 'black', *laid(tree, 'top', blade, (-0.014, 0.014), 0.022))
    put('wipers', 'black', *laid(tree, 'top', [pivot, np.mean(blade, axis=0)], (-0.007, 0.007), 0.03))

# The step of 4 cm from the rear screen's lower edge down to the boot lid, in the roof's part: a plain strip between
# the two seams (it is too narrow to cast: seen from behind the lid hides its foot, and from above it is edge on).
upper, lower = (seams[name][seams[name][:, 0] >= 0] for name in ('backlight_lower', 'lid_front'))
upper, lower = upper[np.argsort(upper[:, 0])], lower[np.argsort(lower[:, 0])]
out = np.linspace(0.0, 0.632, 14)
for side in (1, -1):
    points = np.vstack([np.column_stack([side * out] + [np.interp(out, line[:, 0], line[:, k]) for k in (1, 2)])
                        for line in (upper, lower)])
    quads = [(k, k + 1, len(out) + k + 1, len(out) + k) for k in range(len(out) - 1)]
    put('body_roof', 'paint', points, solid(points, quads, points.mean(axis=0) + (0, -0.3, -0.3)))

# The number plates, loose parts as in the game: blank, on the front bumper's face and in the recess between the
# tail lamps.
cuboid('plate_front', 'plate', (-0.20, 0.20), (-0.29, -0.17), (1.847, 1.861))
cuboid('plate_rear', 'plate', (-0.21, 0.21), (0.03, 0.135), (-2.468, -2.447))


# The wheel: the left front one, as the game takes it, measured on the source's (blender/cast_wheel.py): its middle
# and radius the circle through the tyre's lower edge, and the tyre its section (radius, x) turned round the axle,
# from bead to bead (its outer face as measured; its width, which no view shows, taken as 195 mm). The rim is
# built further down by blender/rim.py. The source's wheels differ (0.310 m in radius at the front, 0.297 at the
# rear, where the game has one wheel for all four) and the front one all but fills its arch: the finished wheel is
# made 0.30 m, as the game's is. REAR is where the rear wheel is shown.
WHEEL, REAR, BEAD, SHRINK = (0.7145, -0.2685, 1.095), (0.7145, -0.2685, -1.512), 0.205, 0.30 / 0.310
TYRE = [(BEAD, 0.6235, 'rubber'), *tyre_section([(0.25, 0.0975)], 0.310, WHEEL[0]), (BEAD, 0.8055, None)]  # the Sora II's shoulder (blender/cast_tyre.py)
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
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
EXHAUST = (0.592, -0.284)
cuboid('exhaust', 'dark', (0.50, 0.68), (-0.318, -0.262), (-2.30, -2.00))
for colour, radius, sides, start, end in (('chrome', 0.033, 10, -2.28, -2.535), ('black', 0.025, 10, -2.50, -2.537)):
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


def shelf(name, colour, low, middle, share, view, up=False, ahead=None):
    """A shelf from an edge of a bumper as built (where its rolled edge ends along the seam `low`, in the view it
    was cast in) in under the car or, with `up`, in over its top to the face behind it: each point a share of the
    way towards the point `middle` on the car's length. `ahead` keeps only the points ahead of that z (or behind
    it, if negative: |z| counts). The source's bumpers have these faces edge on in the bumpers' views: the top of
    the front one under the grille and of the rear one are level ledges 6 to 7 cm deep."""
    line, at = brim(name, low, view)
    line = line[np.argsort(at[:, 0])]
    line = np.vstack([(0, *line[0, 1:]), line])  # from the car's middle
    if ahead is not None:
        line = line[np.abs(line[:, 1]) > abs(ahead)]
    for side in (1, -1):
        outer = line * [side, 1, 1]
        inner = np.column_stack([share * outer[:, 0], -middle + share * (outer[:, 1] + middle), outer[:, 2]])
        points = np.vstack([outer, inner])
        faces = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, colour, points, solid(points, faces, points.mean(axis=0) + (0, 0, -1 if up else 1)))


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


def well(name, floor):
    """Black walls from 1 cm under the rim of the opening `name` in the front bumper straight in, in the bumper's
    view, to the height `floor` over its guide, and a flat back there. The bumper's edge into its openings goes
    3 cm in along the surface's normal: from below one saw past the edge and through the bumper (as on the Sora).
    The outline is closed on the car's middle, so its walls face that."""
    lift, flat, _ = frame(FRONT_BUMPER_VIEW, 1)
    outline = np.array([q for q in MEASURED[name][1] if q[0] >= 0])
    uv, h = flat(np.array([v.co for v in bpy.data.objects['body_bumper_front'].data.vertices]))
    away = np.linalg.norm(uv[None] - outline[:, None], axis=2)  # the bumper's face at each point: the highest of
    rim = np.array([h[d <= max(0.012, np.sort(d)[2])].max() for d in away])  # what lies by it, its rim among them
    n = len(outline)
    for side in (1, -1):
        points = np.vstack([lift(outline, rim - 0.01), lift(outline, np.full(n, floor))]) * [side, 1, 1]
        middle = points.mean(axis=0) * [0, 1, 1]
        walls = solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], middle)
        put('body_bumper_front', 'black', points, [f[::-1] for f in walls])
        flat_back = solid(points[n:], [tuple(range(n))], points[:n].mean(axis=0))
        put('body_bumper_front', 'black', points[n:], [f[::-1] for f in flat_back])  # it faces out of the opening


well('intake_edge', -0.16)
shelf('body_bumper_front', 'paint', 'bumper_top', 1.45, 0.84, FRONT_BUMPER_VIEW, up=True)
shelf('body_bumper_front', 'black', 'bumper_low', 1.45, 0.86, FRONT_BUMPER_VIEW)
shelf('body_bumper_rear', 'paint', 'rear_bumper_crest', -1.90, 0.87, REAR_BUMPER_VIEW, up=True)
shelf('body_bumper_rear', 'black', 'rear_bumper_low', -1.90, 0.80, REAR_BUMPER_VIEW)
cap('body_bumper_front', 'bumper_end', FRONT_BUMPER_VIEW, -1)
cap('body_bumper_rear', 'rear_bumper_end', REAR_BUMPER_VIEW, 1)

# What is inside the headlamps and the fog lamps (blender/cast_lamp.py): a black housing, a bezel with a chrome ring, a
# reflector bowl that lights with the lamp and a shield on the bulb, on a plane fitted to the left lens's points and on
# the edge of its faces; the rim stands just behind its farthest-back point. `shift` moves the bulb along the lens, in
# its half lengths, outwards when positive. The right lamp is the left's mirror image.
def fit_lamp(name, deep, shift):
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
    bulb = 0.3 * half.min()
    glow = cast_lamp.together(
        cast_lamp.unit(mid, aim, (0, 0, 1), None, [(1.0, behind, 'black'), (1.0, behind - 0.06, 'black'), (0.0, behind - 0.06, 'black')],
                       outline=shape),
        cast_lamp.unit(mid, aim, (0, 0, 1), None,
                       [(1.0, behind, 'black'), (0.95, behind, 'chrome'), (0.90, behind, 'dark'), (0.88, behind - 0.010, 'lamp'),
                        (0.5, behind - deep + 0.006, 'lamp'), (0.0, behind - deep, 'lamp')], outline=shape),
        cast_lamp.unit(mid + shift * half[0] * right, aim, (0, 0, 1), (bulb, bulb),
                       [(1.0, behind - deep + 0.014, 'chrome'), (0.78, behind - deep + 0.008, 'lamp'),
                        (0.0, behind - deep + 0.008, 'lamp')]),
    )
    put(name, None, *glow)
    put(name[:-1] + 'R', None, glow[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in glow[1].items()})


fit_lamp('headlight_L', 0.050, -0.4)
fit_lamp('foglight_L', 0.035, 0.0)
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
# The rim, as blender/rim.py measures the source's on circles round the axle: its face at each radius, how much of
# each circle is spoke, and from that one spoke repeated, with the hub, the lip, the barrel and a plate behind.
# The source's rim is a lattice of thin spokes, uneven in number round the wheel: sixteen here.
rim(load(args[0]), 16, 'chrome', BEAD, TYRE[0][1] - WHEEL[0], deep=DEEP, brake='dark')
wheel = bpy.data.objects['wheel'].data
wheel.transform(Matrix.Scale(SHRINK, 4))
wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'. All four stand where the game's do, their middles 0.30 m
# over the ground.
bpy.data.objects['wheel'].location.z = -0.28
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
