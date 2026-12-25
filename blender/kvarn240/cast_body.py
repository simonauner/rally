"""
Builds the Kvarn 240 as cast panels from its high-resolution source, into a new file. Every panel of the body, the
glass, the bumpers and the lamps are cast from the source along measured seams (see blender/cast.py for the
method, and blender/ljung1600/cast_body.py, the first car built this way and this recipe's template); the small
details, the wheel and the underside are plain shapes laid on or hung under them, at the end of this file.

    blender -b --factory-startup -P blender/kvarn240/cast_body.py -- <source.blend> <out.blend> [sheets folder] \
        --rim=<rim-source.blend> [--game]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py:

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/kvarn240/kvarn240.blend source.blend \
        2.26481 0.0043 0.32424 0.12648 set

The frame is set by hand from the wheels ('set'): the hub caps' middles on the axles of the game's earlier model
(z = 1.073 and -1.404, y = -0.2545). That model's wheelbase, 2.477 m, was short of the car's 2.645 m, so everything
here is 6.4 % under the car's size, and --game saves the car in its real size (SIZE, at the end). A fit to the car's earlier model lands 43 mm off, since that model was built from another source with
other proportions: this one is 4.5 cm narrower over the shoulders and has the late front with square lamps.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out
of the repository while the source is in it. With a sheets folder, the seams are drawn there over maps of the
source, their measured points numbered. Then check the result with blender/cast_check.py and render it with
blender/cast_review.py.

<rim-source.blend> is the wheel the Turbo's rim is measured on, from another source of the car, as
blender/kvarn240/rim_source.py prepares it.

To move a seam, change its points here and build again: both panels along it follow.

With --game the car is also saved as kvarn240.blend next to this script: the same in the car's real size, without
the source, with the other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The Kvarn 240 GL and the Kvarn 240 Turbo share it. The parts named
`<part>@turbo` are the Turbo's (its body shape says `trim: 'turbo'`): its black grille and its alloy wheel, which
take the place of the GL's chrome-framed grille and steel wheel, and the wing on the boot lid, which the GL lacks.

In parts/, next to this script, lie the bonnet, the front wings, the valance, the bumpers, both grilles, the headlamps, the indicators, the tail lamps,
the boot lid, the deck, the rear wings, the tail panel, the rear window, the roof, the front panel, the doors, the sills, the windscreen with its wipers, the mirrors, the floor and the exhaust as they were worked over from this recipe's own, in the car's real size: --game puts them in the places of the recipe's (see
delivered() in blender/cast_part.py). <out.blend>, which is in the source's size, keeps the recipe's own.
"""

import os
import sys
import warnings

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from antennas import fit_antennas  # noqa: E402
from front_wipers import fit_front_wipers  # noqa: E402
from side_repeaters import fit_repeaters  # noqa: E402
from door_handles import fit_handles  # noqa: E402
from cast import (Source, banded, box, built, collection, joined, knit, laid, met, panel, reference, rested, rod,  # noqa: E402
                  seam, skinned, solid, sunk, turned)
import cast_lamp  # noqa: E402
from cast_part import delivered  # noqa: E402
from patch import frame, load  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from rim import replace as rim  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
RIM = next((a[6:] for a in args if a.startswith('--rim=')), None)
args = [a for a in args if not a.startswith('--')]
SIZE = 2.645 / 2.477  # how much larger the game's car is than the source as prepared: see the end

# The view the bonnet is seen in: from the front and above, 45 degrees down, which takes its top and the lip that
# rolls down the nose to the grille. Its 2D is (-x on the car's left, up the tipped plane: 0.707 (y - z)).
BONNET_VIEW = ('tilt', 45, -90)
# The view the front wings are seen in: unrolled round an axis along the car inside the wing, under the bumper's
# upper edge, so that the bumper, which stands proud, does not hide the wing's lower edge.
WING_VIEW = ('wrap', 0.50, -0.10, 0.30)
# The view the car's front face is seen in, and the seams round the grille, the lamps and the front bumper were
# measured in: unrolled round the front corner, the guide 3-6 cm inside the face all the way. Along the front
# face its first coordinate is the car's x; the corner is 0.62 to 0.808, and behind it z = 2.488 - the coordinate.
NOSE_VIEW = ('round', 0.62, 1.80, 0.12, 1)
# The same round the rear corner, the guide 9-15 cm inside the rear face: behind the corner (0.62 to 0.808)
# z = the coordinate - 3.078.
TAIL_VIEW = ('round', 0.62, 2.39, 0.12, -1)
# The views the bumpers are seen in: unrolled round the corner as the faces behind them are, but with the guide
# 10 to 14 cm inside the bumper all the way.
FRONT_BUMPER_VIEW = ('round', 0.63, 1.84, 0.075, 1)
REAR_BUMPER_VIEW = ('round', 0.63, 2.43, 0.075, -1)
# The view the boot lid is seen in: from behind and above, 45 degrees down, which takes its top and the lip that
# goes down the rear face to the tail lamps. Its 2D is (x, up the tipped plane: 0.707 (y + z)).
BOOT_VIEW = ('tilt', 45, 90)
# The points where three or four panels meet: the A-pillar's foot (front door, front wing, roof), the windscreen's
# lower corner (roof, cowl, wing and the screen), the C-pillar's foot (rear door frame, roof, deck, rear wing) and
# the bonnet's rear corner (bonnet, wing, cowl). The seams that meet there end on them or cross there.
A_FOOT, SCREEN_CORNER, C_FOOT = (0.741, 0.334, 0.41), (0.708, 0.370, 0.43), (0.724, 0.36, -1.56)
BONNET_CORNER = (0.7045, 0.330, 0.5915)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). A seam runs on a little past the seams it meets, so that
# they cross, but not off the surface it lies on: its height is taken from the source at every point.
MEASURED = {
    # The shut lines were followed as blender/seams.py does (cast_follow.py), each side of the car on its own
    # where the two might differ (they agree within 2 mm), and checked against maps. Lines with no groove on
    # the source are PLACED and say so.
    #
    # The front door's front shut line, from below the door's lower edge up. At the top it turns back over the
    # shoulder to the A-pillar's foot, where the wing's rear upper edge and the pillar's outer edge end.
    'door_front': ('side', [(0.400, -0.27), (0.4105, -0.23), (0.413, -0.20), (0.415, -0.17), (0.4235, -0.14),
                            (0.4275, -0.10), (0.433, -0.06), (0.4395, -0.02), (0.4415, 0.02), (0.445, 0.06),
                            (0.4475, 0.10), (0.4485, 0.14), (0.4505, 0.18), (0.4485, 0.22), (0.4455, 0.26),
                            (0.439, 0.30), (0.425, 0.325), (A_FOOT[2], A_FOOT[1])]),
    # The shut line between the doors, run on up the B-pillar between the frames, which lean back as the
    # windows' edges do.
    'door_mid': ('side', [(-0.412, -0.27), (-0.4095, -0.22), (-0.409, -0.18), (-0.407, -0.14), (-0.4055, -0.10),
                          (-0.405, -0.06), (-0.4025, -0.02), (-0.4025, 0.02), (-0.4015, 0.06), (-0.4005, 0.10),
                          (-0.4025, 0.14), (-0.4035, 0.18), (-0.4025, 0.22), (-0.405, 0.26), (-0.407, 0.30),
                          (-0.408, 0.34), (-0.411, 0.38), (-0.413, 0.42), (-0.418, 0.50), (-0.425, 0.60),
                          (-0.432, 0.68), (-0.436, 0.74), (-0.438, 0.76)]),
    # The rear door's rear shut line: straight down from the belt, then forwards round the arch to the door's
    # lower edge.
    'door_rear': ('side', [(-1.195, 0.40), (-1.195, 0.30), (-1.193, 0.20), (-1.1865, 0.10), (-1.1835, 0.06),
                           (-1.157, 0.03), (-1.132, 0.0), (-1.11, -0.06), (-1.0975, -0.09), (-1.087, -0.12),
                           (-1.0765, -0.15), (-1.066, -0.18), (-1.0565, -0.21), (-1.053, -0.235), (-1.052, -0.26)]),
    # The doors' lower edge, 1-2.5 mm deep, from arch to arch: under it the sill rolls in under the car.
    'sill': ('side', [(-1.10, -0.229), (-1.06, -0.230), (-0.98, -0.2325), (-0.90, -0.233), (-0.82, -0.2335),
                      (-0.74, -0.234), (-0.66, -0.235), (-0.58, -0.236), (-0.50, -0.237), (-0.42, -0.2375),
                      (-0.34, -0.238), (-0.18, -0.2385), (-0.02, -0.239), (0.14, -0.2395), (0.30, -0.2395),
                      (0.38, -0.241), (0.46, -0.241), (0.54, -0.2385), (0.60, -0.239), (0.66, -0.239)]),
    # The upper edge of the black band along the car's lower flank, from arch to arch: paint only, no seam (the
    # panels it crosses are split along it, with no gap).
    'band_top': ('side', [(-1.12, -0.156), (-1.0, -0.156), (-0.8, -0.156), (-0.6, -0.160), (-0.4, -0.161),
                          (-0.2, -0.162), (0.0, -0.1625), (0.2, -0.161), (0.4, -0.1605), (0.6, -0.163),
                          (0.70, -0.155)]),
    # Its end over the rear wing, between the rear arch and the door, on its own: seen round the rear corner the
    # whole line folds back on itself ahead of the C-pillar and crosses the door's edge a second time.
    'band_rear': ('side', [(-1.14, -0.156), (-1.0, -0.156)]),
    # The belt: the step up from the doors' skin to the windows' black frames, 1 cm out at the glass's foot. In
    # two lines that overlap over the B-pillar, since each is crossed by the roof's edge at both its ends: the
    # front door's, and the rear door's on back to the C-pillar's foot, where it is the rear wing's upper edge.
    'belt_front': ('side', [(-0.48, 0.357), (-0.20, 0.356), (0.20, 0.355), (0.45, 0.355)]),
    'belt_rear': ('side', [(-1.60, 0.358), (-1.30, 0.358), (-0.80, 0.357), (-0.35, 0.357)]),
    # The roof's edge, seen from above, 4 mm inside the brink where the roof and the pillars drop to the
    # windows' frames: from the A-pillar's foot up the pillar's outer edge, along the roof and down the
    # C-pillar's outer edge to its foot on the belt. Beside the mirror (z = 0.22 to 0.36) the mirror hides the
    # pillar from above: there the line runs straight on between the stretches either side of the mirror (followed
    # under the mirror's foot it bulged a centimetre out, and the pillar was 30 mm wide above the mirror and 42
    # beside it), and its height is the pillar's, carried between the points either side (below).
    'gutter': ('top', [(x - 0.004, z) for x, z in [
        (A_FOOT[0] + 0.004, A_FOOT[2]), (0.7475, 0.38), (0.746, 0.35), (0.734, 0.32), (0.722, 0.29),
        (0.710, 0.26), (0.698, 0.23), (0.686, 0.20), (0.6735, 0.17), (0.660, 0.14), (0.648, 0.11), (0.638, 0.08),
        (0.628, 0.05), (0.618, 0.02), (0.613, 0.0), (0.613, -0.10), (0.6135, -0.15), (0.614, -0.20), (0.615, -0.30),
        (0.6165, -0.40), (0.6175, -0.50), (0.6185, -0.60), (0.6185, -0.75), (0.6195, -0.85), (0.6205, -1.0),
        (0.621, -1.15), (0.622, -1.22), (0.625, -1.268), (0.6335, -1.292), (0.643, -1.316), (0.6505, -1.34),
        (0.659, -1.364), (0.668, -1.388), (0.6755, -1.412), (0.685, -1.436), (0.692, -1.46), (0.697, -1.484),
        (0.7055, -1.508), (0.7155, -1.532), (C_FOOT[0] + 0.004, C_FOOT[2]), (0.730, -1.58)]]),
    # The bonnet's side shut line, in the bonnet's own view (each side of the car read on its own; they agree
    # within 2 mm): along the wing's top and down the nose to the head lamp's upper outer corner.
    'bonnet_edge': (BONNET_VIEW, [(-0.7045, -0.12), (-0.7045, -0.15), (-0.7035, -0.30), (-0.6925, -0.45),
                                  (-0.686, -0.60), (-0.680, -0.70), (-0.6745, -0.80), (-0.6655, -0.90),
                                  (-0.661, -1.00), (-0.658, -1.05), (-0.6565, -1.10), (-0.6555, -1.15)]),
    # The bonnet's rear edge, seen from above, 0.1 mm deep in to x = 0.46, and its corner sweeping back to the
    # side shut line (PLACED: the source has no line there).
    'bonnet_rear': ('top', [(-0.02, 0.751), (0.06, 0.750), (0.14, 0.7465), (0.22, 0.742), (0.30, 0.7335),
                            (0.38, 0.727), (0.46, 0.716), (0.50, 0.709), (0.54, 0.699), (0.58, 0.683), (0.62, 0.656),
                            (0.65, 0.628), (0.675, 0.607), (0.695, 0.595), (0.712, 0.589)]),
    # The foot of the A-pillar, which the wing reaches up to: across from the pillar's foot on the door to the
    # windscreen's lower corner, and from there forwards past the bonnet's corner, where it crosses the bonnet's
    # rear edge and its side shut line (PLACED: the source has no lines between the cowl, the pillar and the
    # wing). The roof's panel ends on the first; the wing would otherwise leave it a sliver 17 degrees wide
    # down to the bonnet's corner, too narrow to have a rolled edge.
    'pillar_top': ('top', [(SCREEN_CORNER[0], SCREEN_CORNER[2]), (A_FOOT[0], A_FOOT[2])]),
    'pillar_low': ('top', [(SCREEN_CORNER[0], SCREEN_CORNER[2]), (0.709, 0.50), (0.708, 0.56), (0.7025, 0.61),
                           (0.700, 0.63)]),
    # The car's front face, unrolled round the corner: the bonnet's lip over it, the grille's side against the
    # head lamp, the line between the head lamp and the corner lamp, the corner lamp's rear edge on the flank
    # (the wing's front edge), and the lamps' and the grille's lower edge over the painted strip on the bumper.
    'face_top': (NOSE_VIEW, [(-0.02, 0.219), (0.04, 0.2185), (0.12, 0.2185), (0.20, 0.219), (0.28, 0.216),
                             (0.32, 0.213), (0.40, 0.2135), (0.52, 0.213), (0.60, 0.2105), (0.68, 0.209),
                             (0.76, 0.2105), (0.80, 0.2075), (0.84, 0.2025), (0.88, 0.198)]),
    'grille_side': (NOSE_VIEW, [(0.3055, 0.23), (0.305, 0.17), (0.3045, 0.14), (0.3045, 0.11), (0.306, 0.08),
                                (0.306, 0.05), (0.3055, 0.02), (0.3055, -0.01)]),
    'lamp_split': (NOSE_VIEW, [(0.662, 0.23), (0.662, 0.20), (0.6615, 0.17), (0.656, 0.14), (0.6545, 0.11),
                               (0.653, 0.08), (0.6505, 0.05), (0.6505, 0.02), (0.6505, -0.01)]),
    'lamp_rear': (NOSE_VIEW, [(0.868, 0.23), (0.868, 0.20), (0.8665, 0.17), (0.8665, 0.14), (0.867, 0.11),
                              (0.873, 0.08), (0.873, 0.05), (0.8565, 0.02), (0.855, -0.01), (0.855, -0.035)]),
    'lamp_low': (NOSE_VIEW, [(-0.02, 0.004), (0.20, 0.004), (0.28, 0.0025), (0.40, 0.0025), (0.52, 0.0015),
                             (0.60, 0.002), (0.64, 0.001), (0.72, -0.001), (0.76, 0.001), (0.80, 0.005),
                             (0.86, 0.008), (0.90, 0.008)]),
    # The front bumper: the gap along its upper edge, its end towards the arch and its lower edge, where the
    # painted valance under it begins.
    'front_bumper_top': (NOSE_VIEW, [(-0.02, -0.022), (0.30, -0.0215), (0.50, -0.022), (0.70, -0.023),
                                     (0.80, -0.0215), (0.90, -0.021), (1.0, -0.021), (1.04, -0.021)]),
    'front_bumper_end': (NOSE_VIEW, [(1.02, -0.005), (1.0215, -0.04), (1.0235, -0.06), (1.0235, -0.08),
                                     (1.0225, -0.10), (1.0195, -0.12), (1.017, -0.14), (1.011, -0.16),
                                     (1.005, -0.19)]),
    'front_bumper_low': (NOSE_VIEW, [(-0.02, -0.1775), (0.15, -0.177), (0.25, -0.176), (0.40, -0.1775),
                                     (0.50, -0.179), (0.70, -0.1785), (0.80, -0.181), (0.90, -0.1805),
                                     (1.0, -0.1785), (1.04, -0.178)]),
    # The front edge of each bumper's top, where its face starts to roll over, in the bumper's own view: the
    # swept face ends there, and the top is laid on as two flat strips (see the bumpers' tops).
    'front_bumper_brink': (FRONT_BUMPER_VIEW, [(-0.02, -0.03), (0.5, -0.03), (1.06, -0.03)]),
    'rear_bumper_brink': (REAR_BUMPER_VIEW, [(-0.02, -0.03), (0.5, -0.03), (1.06, -0.03)]),
    # The valance's upper edge, 8 mm under the bumper's lower edge: rays from the front at the bumper's own
    # edge meet its rounded underside, 6 cm ahead of the valance.
    'valance_top': (NOSE_VIEW, [(-0.02, -0.185), (0.50, -0.186), (0.90, -0.188), (1.04, -0.194)]),
    # The valance under the front bumper: its outer end, where it turns into the wing in front of the arch, and
    # its lower edge, 3 mm above where it rolls in under the car seen from the front and, round the corner, from
    # the side. The end is PLACED, read off a map.
    'valance_end': (NOSE_VIEW, [(0.995, -0.163), (1.018, -0.176), (1.022, -0.186), (1.01, -0.20), (0.99, -0.22),
                                (0.965, -0.245), (0.95, -0.26)]),
    'dam_low': (NOSE_VIEW, [(-0.02, -0.300), (0.30, -0.298), (0.60, -0.296), (0.70, -0.292), (0.78, -0.284),
                            (0.848, -0.272), (0.888, -0.262), (0.928, -0.252), (0.968, -0.242), (0.99, -0.237)]),
    # The wing's lower edge between the valance and the arch, 3 to 5 mm above where its skin ends seen from the
    # side (it rolls in under the car there).
    'wing_low': ('side', [(1.55, -0.239), (1.50, -0.232), (1.47, -0.229), (1.44, -0.227), (1.42, -0.225)]),
    # The arches' openings: the crest of the lip each wing ends on, from the front over the wheel and down to the
    # door's lower edge (blender/cast_wheel.py). The rear one's top (z = -1.30 to -1.60) showed no step and is
    # read off a map.
    'arch_front': ('side', [(1.432, -0.238), (1.427, -0.212), (1.416, -0.165), (1.401, -0.117),
                            (1.384, -0.072), (1.362, -0.030), (1.332, 0.007), (1.295, 0.037), (1.255, 0.061),
                            (1.213, 0.079), (1.170, 0.093), (1.126, 0.102), (1.082, 0.108), (1.037, 0.109),
                            (0.992, 0.105), (0.947, 0.095), (0.902, 0.081), (0.859, 0.060), (0.819, 0.032),
                            (0.782, -0.002), (0.752, -0.042), (0.725, -0.086), (0.701, -0.133), (0.675, -0.184),
                            (0.641, -0.242), (0.625, -0.27)]),
    'arch_rear': ('side', [(-1.775, -0.25), (-1.771, -0.228), (-1.748, -0.180), (-1.716, -0.138), (-1.688, -0.102),
                           (-1.660, -0.071), (-1.631, -0.042), (-1.60, -0.018), (-1.55, 0.010), (-1.50, 0.030),
                           (-1.45, 0.041), (-1.40, 0.045), (-1.35, 0.043), (-1.30, 0.036), (-1.256, 0.025),
                           (-1.218, 0.010), (-1.182, -0.012), (-1.154, -0.043), (-1.132, -0.079), (-1.115, -0.118),
                           (-1.100, -0.160), (-1.090, -0.203), (-1.082, -0.249), (-1.078, -0.27)]),
    # The windows' glass, each all round, where it meets its black frame (sections across the frames): the
    # front door's, the rear door's and the fixed quarter light behind it. The front door's glass ends ahead on
    # a line parallel to the A-pillar's edge, 4 mm behind where it was measured to leave the frame there room for
    # its two rims, and, under the mirror, on its foot.
    'door_glass': ('side', [(-0.3645, 0.40), (-0.3675, 0.44), (-0.371, 0.48), (-0.374, 0.52), (-0.3775, 0.56),
                            (-0.3815, 0.60), (-0.385, 0.64), (-0.388, 0.672), (-0.38, 0.682), (-0.36, 0.684),
                            (-0.20, 0.684), (-0.05, 0.684), (0.007, 0.683), (0.026, 0.678), (0.056, 0.65),
                            (0.096, 0.606), (0.136, 0.562), (0.176, 0.518), (0.196, 0.495), (0.203, 0.48), (0.205, 0.40),
                            (0.205, 0.372), (0.20, 0.366), (0.10, 0.366), (-0.10, 0.366), (-0.30, 0.366),
                            (-0.355, 0.367), (-0.362, 0.372), (-0.3645, 0.38), (-0.3645, 0.40)], True),
    'rear_glass': ('side', [(-0.4585, 0.40), (-0.461, 0.44), (-0.4635, 0.48), (-0.4665, 0.52), (-0.4685, 0.56),
                            (-0.469, 0.60), (-0.4715, 0.64), (-0.473, 0.672), (-0.48, 0.684), (-0.50, 0.687),
                            (-0.70, 0.688), (-0.90, 0.688), (-1.00, 0.688), (-1.015, 0.684), (-1.022, 0.672),
                            (-1.04, 0.60), (-1.06, 0.52), (-1.08, 0.44), (-1.095, 0.38), (-1.09, 0.37), (-1.08, 0.366),
                            (-0.90, 0.366), (-0.70, 0.367), (-0.50, 0.366), (-0.465, 0.368), (-0.459, 0.375),
                            (-0.4585, 0.40)], True),
    'tri_glass': ('side', [(-1.152, 0.38), (-1.145, 0.42), (-1.128, 0.50), (-1.111, 0.58), (-1.094, 0.66),
                           (-1.088, 0.676), (-1.095, 0.684), (-1.13, 0.686), (-1.20, 0.688), (-1.225, 0.688),
                           (-1.235, 0.68), (-1.30, 0.59), (-1.37, 0.50), (-1.43, 0.415), (-1.445, 0.385),
                           (-1.44, 0.37), (-1.42, 0.366), (-1.30, 0.366), (-1.17, 0.366), (-1.155, 0.37),
                           (-1.152, 0.38)], True),
    # The windscreen with its rubber, seen from above, car (x, z): where the paint ends round it on the source's
    # colours (blender/cast_colour_edge.py), which is the rubber's outer edge. From the middle of its upper edge
    # out, round its upper corner and down its side to its lower corner; and its lower edge from that corner back
    # to the middle. The two end on the corner itself. Up the side the A-pillar's paint is the 3 cm, seen from
    # above, between this line and the roof's edge; the height's own lines there are the rubber's lips, and a
    # side taken along one of them lay 2 cm inside the paint's edge at the pillar's foot and 2.5 cm outside it
    # half way up, which left the pillar a centimetre wide.
    'screen_upper': ('top', [(-0.02, 0.1005), (0.10, 0.0993), (0.20, 0.0963), (0.30, 0.0918), (0.40, 0.0853),
                             (0.45, 0.0808), (0.50, 0.0758), (0.54, 0.0703), (0.558, 0.0665), (0.572, 0.066),
                             (0.585, 0.0685), (0.596, 0.0745), (0.6045, 0.084), (0.6132, 0.10), (0.6212, 0.12),
                             (0.6307, 0.14), (0.6377, 0.16), (0.6457, 0.18), (0.6537, 0.20), (0.6617, 0.22),
                             (0.6687, 0.24), (0.6752, 0.26), (0.682, 0.28), (0.689, 0.30), (0.6962, 0.32),
                             (0.7017, 0.34), (0.7067, 0.36), (0.7112, 0.38), (0.7132, 0.40), (0.7102, 0.42),
                             (SCREEN_CORNER[0], SCREEN_CORNER[2])]),
    'screen_lower': ('top', [(SCREEN_CORNER[0], SCREEN_CORNER[2]), (0.70, 0.4483), (0.68, 0.4773), (0.66, 0.4978),
                             (0.64, 0.5133), (0.60, 0.5368), (0.55, 0.5578), (0.50, 0.5718), (0.40, 0.594),
                             (0.30, 0.601), (0.20, 0.604), (0.10, 0.607), (-0.02, 0.608)]),
    # The rear screen's glass seen from above, car (x, z), as the windscreen's: its upper edge, corner and side
    # down to its lower corner, inside the moulding that stands a few millimetres proud round it; and its lower
    # edge back to the middle (a box for a brake lamp stands on the glass's foot in the middle, z > -1.71).
    'backlight_upper': ('top', [(-0.02, -1.3405), (0.10, -1.3405), (0.20, -1.341), (0.30, -1.341), (0.40, -1.343),
                                (0.48, -1.3465), (0.52, -1.351), (0.54, -1.36), (0.556, -1.38), (0.568, -1.40),
                                (0.580, -1.45), (0.590, -1.50), (0.605, -1.55), (0.617, -1.60), (0.624, -1.65),
                                (0.622, -1.68), (0.615, -1.703)]),
    'backlight_lower': ('top', [(0.615, -1.703), (0.58, -1.708), (0.50, -1.712), (0.40, -1.73), (0.30, -1.74),
                                (0.20, -1.744), (0.10, -1.746), (-0.02, -1.746)]),
    # The foot of the C-pillar, from its foot on the belt in across the pillar's foot to the rear screen's lower
    # corner. No seam on the car (PLACED; the roof and the deck meet on it without a gap): it runs a centimetre
    # outside the foot of the moulding round the rear screen, which stands 2 cm proud, and crosses the moulding
    # square at the screen's corner. Run along the moulding's flank, the deck could not follow it and lay 17 mm
    # under the roof there.
    'c_foot': ('top', [(C_FOOT[0], C_FOOT[2]), (0.70, -1.595), (0.680, -1.625), (0.666, -1.650), (0.658, -1.672),
                       (0.648, -1.688), (0.636, -1.701), (0.624, -1.712), (0.615, -1.703)]),
    # The boot lid's side line on the deck and its front edge, a step 2 cm down from the strip under the rear
    # screen. The side line is PLACED: the deck has no line, and this one is the line down the rear face
    # ('lid_side_rear') carried straight forwards.
    'boot_side': ('top', [(0.625, -1.74), (0.625, -1.85), (0.625, -2.0), (0.625, -2.2), (0.625, -2.40),
                          (0.625, -2.56)]),
    'boot_front': ('top', [(-0.02, -1.777), (0.10, -1.776), (0.30, -1.767), (0.50, -1.757), (0.62, -1.75),
                           (0.66, -1.748)]),
    # The upper edge of the car's rear corner and of its flank: the line where the surface leans 45 degrees, on
    # the roll from the rear face and from the flank onto the deck. From inside the boot lid's side line out,
    # round the corner and forwards to the C-pillar's foot, where it rises to cross the belt. No seam (PLACED):
    # the rear wing turns onto the deck in one piece, and this divides what is seen from the side from what is
    # seen from above. The deck and the rear wing meet on it without a gap.
    'tail_top': (TAIL_VIEW, [(0.56, 0.3045), (0.64, 0.299), (0.72, 0.2955), (0.80, 0.30), (0.88, 0.3015),
                             (0.96, 0.303), (1.04, 0.305), (1.12, 0.3075), (1.20, 0.3095), (1.28, 0.312),
                             (1.36, 0.313), (1.44, 0.3175), (1.49, 0.326), (1.51, 0.334), (1.525, 0.368)]),
    # The boot lid's side shut line in the lid's own view, from ahead of its front edge back along the deck, over
    # the roll at its rear edge and down the rear face past its lower edge; and the same down the rear face, in
    # the rear face's view.
    'lid_side': (BOOT_VIEW, [(0.625, -0.95), (0.625, -1.10), (0.625, -1.30), (0.625, -1.45), (0.625, -1.52),
                             (0.627, -1.58), (0.632, -1.64), (0.632, -1.70)]),
    'lid_side_rear': (TAIL_VIEW, [(0.62, 0.39), (0.62, 0.36), (0.62, 0.33), (0.62, 0.30), (0.625, 0.27),
                                  (0.625, 0.24), (0.632, 0.21), (0.632, 0.18), (0.632, 0.16)]),
    # The tail lamp: its upper edge (run on to the car's middle, where it is the boot lid's lower edge), its
    # inner edge, its outer edge (run on down to the bumper) and its lower edge.
    'tail_lamp_top': (TAIL_VIEW, [(-0.02, 0.172), (0.30, 0.172), (0.45, 0.172), (0.60, 0.171), (0.68, 0.168),
                                  (0.72, 0.167), (0.78, 0.167)]),
    'tail_lamp_inner': (TAIL_VIEW, [(0.324, 0.19), (0.324, 0.15), (0.324, 0.09), (0.324, 0.03), (0.324, -0.012)]),
    'tail_lamp_outer': (TAIL_VIEW, [(0.70, 0.19), (0.70, 0.15), (0.7065, 0.12), (0.7105, 0.09), (0.711, 0.06),
                                    (0.71, 0.03), (0.71, 0.0), (0.71, -0.035)]),
    'tail_lamp_low': (TAIL_VIEW, [(0.30, 0.002), (0.36, 0.003), (0.44, 0.0005), (0.52, 0.0), (0.60, 0.0),
                                  (0.68, 0.0025), (0.73, 0.0025)]),
    # The rear bumper: the gap along its upper edge, its end towards the arch and its lower edge, where its
    # face starts to roll in under the car (in the bumper's own view).
    'rear_bumper_top': (TAIL_VIEW, [(-0.02, -0.021), (0.30, -0.021), (0.40, -0.0215), (0.50, -0.022),
                                    (0.60, -0.022), (0.70, -0.0225), (0.80, -0.0235), (0.90, -0.0235),
                                    (0.95, -0.0245), (0.99, -0.03), (1.02, -0.035)]),
    'rear_bumper_end': (TAIL_VIEW, [(0.961, -0.005), (0.9635, -0.04), (0.9715, -0.06), (0.974, -0.08),
                                    (0.976, -0.10), (0.976, -0.12), (0.9755, -0.14), (0.9735, -0.16),
                                    (0.970, -0.19), (0.962, -0.23)]),
    'rear_bumper_low': (REAR_BUMPER_VIEW, [(-0.02, -0.19), (0.40, -0.19), (0.70, -0.187), (0.90, -0.187),
                                           (1.0, -0.186), (1.05, -0.186)]),
    # The rear wing's lower edge between the bumper's end and the arch. PLACED, where it starts to roll in.
    'quarter_low': (TAIL_VIEW, [(0.94, -0.21), (1.34, -0.21)]),
    # The sill's lower edge, where it has rolled in under the car (PLACED), and its ends at the arches.
    'sill_low': ('side', [(0.70, -0.278), (-1.12, -0.278)]),
    'sill_end_front': ('side', [(0.648, -0.21), (0.642, -0.23), (0.636, -0.25), (0.626, -0.27), (0.616, -0.285),
                                (0.61, -0.30)]),
    'sill_end_rear': ('side', [(-1.088, -0.21), (-1.084, -0.25), (-1.08, -0.31)]),
    # The door mirror's outline seen from the front, car (x, y): where rays from the front meet it, 2 mm inside
    # (blender/cast_outline.py), without its foot, which runs into the door.
    'mirror_rim': ('front', [(0.898, 0.384), (0.907, 0.409), (0.907, 0.438), (0.898, 0.468), (0.871, 0.482),
                             (0.840, 0.483), (0.814, 0.482), (0.788, 0.483), (0.758, 0.481), (0.740, 0.470),
                             (0.735, 0.440), (0.735, 0.410), (0.745, 0.380), (0.770, 0.365), (0.808, 0.361),
                             (0.845, 0.366), (0.869, 0.369), (0.898, 0.384)], True),
}


def strip_y(z):
    """The middle of the moulding along the flank at z: level over the doors and the rear wing, drooping
    towards the front lamp (sections of the flank: it stands 9 mm proud and is 25 mm high)."""
    return float(np.interp(z, [-2.5, -0.8, 0.0, 0.6, 1.2, 1.6, 1.66], [0.193, 0.195, 0.192, 0.183, 0.168, 0.148, 0.145]))


# What a panel's surface is carried on under, as outlines: parts of their own later.
ALONG = np.linspace(-2.56, 1.68, 30)
WITHOUT = {
    # The moulding along the flank, from the front lamp to the tail.
    'strip': ('side', [(z, strip_y(z) - 0.016) for z in ALONG] + [(z, strip_y(z) + 0.016) for z in ALONG[::-1]]
              + [(ALONG[0], strip_y(ALONG[0]) - 0.016)]),
    # The doors' handles, and the side marker and the badge on the wing.
    'handle_front': ('side', [(-0.35, 0.235), (-0.20, 0.235), (-0.20, 0.29), (-0.35, 0.29), (-0.35, 0.235)]),
    'handle_rear': ('side', [(-1.15, 0.235), (-1.00, 0.235), (-1.00, 0.29), (-1.15, 0.29), (-1.15, 0.235)]),
    'marker': ('side', [(0.48, 0.11), (0.72, 0.11), (0.72, 0.165), (0.48, 0.165), (0.48, 0.11)]),
    # The slots in the valance under the front bumper, holes 16 cm deep, in the front face's view: black bars
    # are laid over them later.
    'slots': (NOSE_VIEW, [(-0.02, -0.25), (0.285, -0.25), (0.285, -0.192), (-0.02, -0.192), (-0.02, -0.25)]),
    # The number plate's recess between the tail lamps, 1.2 cm deep: the plate covers it.
    'plate_recess': (TAIL_VIEW, [(-0.02, 0.0175), (0.254, 0.0175), (0.254, 0.1375), (-0.02, 0.1375), (-0.02, 0.0175)]),
    # The door mirror, which stands on the front door's shoulder in the front corner of its glass.
    'mirror': ('side', [(0.19, 0.33), (0.345, 0.33), (0.345, 0.50), (0.19, 0.50), (0.19, 0.33)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.
bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The windows' edges are straight or evenly curved on the car, and measured on the source they wander by
# millimetres. Each is the smoothest line within 4 mm of its measured points (cast.py's seam(fair=)).
FAIR = dict.fromkeys(['door_glass', 'rear_glass', 'tri_glass', 'screen_upper', 'screen_lower', 'backlight_upper',
                      'backlight_lower'], 0.004)
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, fair=FAIR.get(name)) for name, line in MEASURED.items()}
seams.update({name: seam(source, view, points, corners=True) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
# Up the A-pillar the roof's edge seen from above lies on the pillar's sloping face, and the height read there
# from above is that face's, 3 to 7 cm under the edge; beside the mirror (z = 0.215 to 0.365) it took the
# mirror's. There its height is the edge's as seen from the side, where the pillar's face steps 1 to 2 cm in
# from the frame, and carried on straight past the mirror to the pillar's foot.
# (Seams are in Blender's axes: the car's z is -y there, its height z.)
SIDE_EDGE = [(0.02, 0.707), (0.05, 0.687), (0.08, 0.657), (0.11, 0.627), (0.14, 0.602), (0.17, 0.567), (0.20, 0.54)]
edge = seams['gutter']
along = -edge[:, 1]
hidden = (along > -0.008) & (along < 0.365)
z, y = np.array([(a, h) for a, h in zip(along[~hidden], edge[~hidden, 2])] + SIDE_EDGE).T
order = np.argsort(z)
edge[hidden, 2] = np.interp(along[hidden], z[order], y[order])
# The band that has one width on the car, between two seams (cast.py's banded()): the painted A-pillar, 29 to 33 mm
# wide down to the mirror and up to 48 at its foot, where its outer edge drops to the belt under the mirror's foot.
banded(seams, 'the A-pillar', 'gutter', 'screen_upper', limit=1.7)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from the front and above: its left half, from the middle of its rear edge out, forwards along
# its shut line on the wing and down the nose, and back along the grille's and the lamps' upper edge.
made = panel(source, seams, 'body_bonnet', 'paint', BONNET_VIEW,
             ['bonnet_rear', 'bonnet_edge', '-face_top', [(0.0, -1.20), (0.0, -0.24)]], mirror=True, limit=1000,
             picture=picture('bonnet'))
# A front door from its lower edge to the roof's edge, seen from the side, in three pieces of one part: the black
# band along its foot, its painted skin up to the belt, and the black frame round its window, with the glass in
# the window's opening.
made += panel(source, seams, 'body_door_front', 'black', 'side', ['sill', 'door_front', '=-band_top', '-door_mid'],
              pair=True, limit=200, picture=picture('door_front_band'))
made += panel(source, seams, 'body_door_front', 'paint', 'side', ['=band_top', 'door_front', 'gutter', '-belt_front',
                                                                  '-door_mid'],
              pair=True, without=['strip', 'handle_front', 'mirror'], limit=700, picture=picture('door_front'))
made += panel(source, seams, 'body_door_front', 'black', 'side', ['belt_front', 'gutter', '-door_mid'], pair=True,
              without=['mirror'], openings=[['door_glass']], limit=400, picture=picture('door_front_frame'))
made += panel(source, seams, 'body_door_front', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=100)
# A front wing turns from the flank over its shoulder onto the top, where the bonnet's shut line is, and rolls
# down the nose to the corner lamp, and at its rear end up the A-pillar's foot to the windscreen's corner. It is
# unrolled round an axis inside it. It ends on the lip of the arch's
# opening, where its edge is rolled 25 mm in: this car has no flares. Behind the arch, under the band's upper edge,
# a black piece of it.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', '-pillar_top', 'pillar_low', 'bonnet_edge', 'face_top', 'lamp_rear', 'front_bumper_top',
               'front_bumper_end', 'valance_end', 'wing_low', ('arch_front', 0.002, 0.025), '=-band_top'], pair=True,
              without=['strip', 'marker'], limit=900, picture=picture('wing'))
made += panel(source, seams, 'body_wing', 'black', 'side', ['sill', ('-arch_front', 0.002, 0.025), '=-band_top',
                                                            '-door_front'], pair=True, limit=100)
# A rear door, as the front one: the band, the skin up to the belt, and the frame, which reaches back over the
# rear wing to the C-pillar, with the door's glass and the fixed quarter light.
made += panel(source, seams, 'body_door_rear', 'black', 'side', ['sill', 'door_mid', '=-band_top', 'door_rear'],
              pair=True, limit=200)
made += panel(source, seams, 'body_door_rear', 'paint', 'side', ['=band_top', 'door_mid', '-belt_rear', 'door_rear'],
              pair=True, without=['strip', 'handle_rear'], limit=700, picture=picture('door_rear'))
made += panel(source, seams, 'body_door_rear', 'black', 'side', ['belt_rear', 'door_mid', 'gutter'], pair=True,
              openings=[['rear_glass'], ['tri_glass']], limit=500, picture=picture('door_rear_frame'))
for glass in ('rear_glass', 'tri_glass'):
    made += panel(source, seams, 'body_door_rear', 'glass', 'side', [glass], pair=True, rolled=False, order=3,
                  limit=80)
# The windscreen, seen from the front: its left half, mirrored. Like every glass it is one even sheet (a
# polynomial of order 3).
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_upper', 'screen_lower', [(0.0, 0.36), (0.0, 0.76)]], mirror=True, rolled=False, order=3,
              limit=200)
# The roof with the pillars' faces, seen from above: its left half, from the middle of the rear screen's upper
# edge forwards to the windscreen, round the screen's corner and down its side, across the A-pillar's foot to
# the door, along the roof's edge over the doors, down the C-pillar's outer edge to its foot, across that and up
# round the rear screen.
class Pillar:
    """A source whose A-pillars are one even face each: seen from above, the height at a point between the
    windscreen's side and the roof's edge is on the straight line across from the one seam to the other, at the
    point's z. The source's pillar is that flat face, but it stands 45 degrees on edge seen from above, where a
    millimetre across is a millimetre of height, and beside the mirror the mirror hides it: cast, it came out in
    folds. From the roof's corner the face is blended in over 6 cm. (The Henry 1800's pillars are strips between
    their two edges for the same reason.)"""

    def __init__(self, source, inner, outer, top=0.10, blend=0.06):
        self.source, self.top, self.blend = source, top, blend
        self.inner, self.outer = (line[np.argsort(-line[:, 1])] for line in (inner[-inner[:, 1] > top - 0.01], outer))

    def ruled(self, view, uv, read, side):
        h = read(view, uv, side)
        if view != 'top':
            return h
        x, z = np.abs(uv[:, 0]), uv[:, 1]
        (xi, yi), (xo, yo) = ([np.interp(z, -line[:, 1], line[:, k]) for k in (0, 2)] for line in (self.inner, self.outer))
        across = (x - xi) / np.maximum(xo - xi, 1e-6)
        w = np.clip((z - self.top) / self.blend, 0, 1) * ((across > -0.3) & (across < 1.3))
        flat = yi + np.clip(across, -0.3, 1.3) * (yo - yi)
        return np.where(w > 0, np.where(np.isnan(h), flat, h) * (1 - w) + flat * w, h)

    def mean_height(self, view, uv, side=1):
        return self.ruled(view, uv, self.source.mean_height, side)

    def height(self, view, uv, side=1):
        return self.ruled(view, uv, self.source.height, side)

    def __getattr__(self, name):
        return getattr(self.source, name)


made += panel(Pillar(source, seams['screen_upper'], seams['gutter']), seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.40), (0.0, 0.30)], 'screen_upper', 'pillar_top', 'gutter', ('c_foot', 0.0, 0.004), '-backlight_upper'], mirror=True,
              tolerance=0.002, limit=1300, picture=picture('roof'))
# The rear screen, seen from above (it leans 40 degrees).
made += panel(source, seams, 'body_backlight', 'glass', 'top',
              ['backlight_upper', 'backlight_lower', [(0.0, -1.78), (0.0, -1.30)]], mirror=True, rolled=False,
              order=3, limit=200)
# The cowl between the bonnet and the windscreen, seen from above: its left half.
made += panel(source, seams, 'body_cowl', 'paint', 'top',
              ['bonnet_rear', '-pillar_low', 'screen_lower', [(0.0, 0.58), (0.0, 0.78)]], mirror=True, limit=300,
              picture=picture('cowl'))
# The deck round the boot lid, seen from above: its left half, the strip between the rear screen and the lid
# and the rear wing's top from the C-pillar's foot to the tail, out to where it rolls over to the flank.
made += panel(source, seams, 'body_deck', 'paint', 'top',
              [[(0.0, -1.80), (0.0, -1.70)], '-backlight_lower', ('-c_foot', 0.0, 0.004), ('-tail_top', 0.0, 0.004), '-boot_side',
               ('-boot_front', 0.002, 0.025)], mirror=True, limit=700, picture=picture('deck'))
# The boot lid, seen from behind and above: its left half, one part from its front edge on the deck over the roll
# at its rear edge and down the rear face to the tail lamps. Its lower edge is a lip that stands 4 cm proud of the
# lamps, 2 cm over them, and its rear face stands as proud of the wings' ends: its edges there are rolled 3 cm
# deep, or one sees in under the lip and past the lid's end. The deck's edge over the lid's front edge likewise.
# Cast from the source as it is, the lid was lumpy over the roll, the rear face and the lip, which the car has even
# from side to side; one section swept across it left the lip 5 to 8 mm high over the lamps, where its shape turns
# towards the lid's ends. So the source is evened across the car only (Across), over 12 cm either side, and the
# lid is meshed finer than its tolerance needs: with the default, the roll's irregular triangles showed as facets.
class Across:
    """A source evened along the view's first coordinate, across the car (a mirrored panel's left half): the height
    at a point is the mean over `reach` either side of it, between `inner` and `outer` (beyond them the source is
    another panel's). A lumpy panel that runs across the car comes out even along it and keeps its section's shape
    as it changes towards its ends."""

    def __init__(self, source, reach, inner, outer, count=17):
        self.source, self.inner, self.outer = source, inner, outer
        self.offsets = np.linspace(-reach, reach, count)

    def evened(self, view, uv, read, side):
        uv = np.asarray(uv, float)
        hs = [read(view, np.stack([np.clip(uv[:, 0] + d, self.inner, self.outer), uv[:, 1]], axis=1), side)
              for d in self.offsets]
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', RuntimeWarning)  # all NaN off the source
            mean = np.nanmean(hs, axis=0)
        return np.where(np.isnan(read(view, uv, side)), np.nan, mean)

    def mean_height(self, view, uv, side=1):
        return self.evened(view, uv, self.source.mean_height, side)

    def height(self, view, uv, side=1):
        return self.evened(view, uv, self.source.height, side)

    def __getattr__(self, name):
        return getattr(self.source, name)


made += panel(Across(source, 0.12, 0.0, 0.62), seams, 'body_bootlid', 'paint', BOOT_VIEW,
              ['boot_front', ('lid_side', 0.002, 0.03), ('-tail_lamp_top', 0.002, 0.03), [(0.0, -1.70), (0.0, -0.95)]], mirror=True,
              tolerance=0.0008, limit=1000, picture=picture('bootlid'))
# A rear wing, unrolled round the rear corner: the flank from the rear door back, round the corner and onto the
# rear face as far as the boot lid's side line, from the roll onto the deck down to the lip of the arch, the
# bumper and the tail lamp. The black band's end between the door and the arch is a piece of it.
made += panel(source, seams, 'body_quarter', 'paint', TAIL_VIEW,
              ['-door_rear', '-belt_rear', ('-tail_top', 0.0, 0.004), ('lid_side_rear', 0.002, 0.03), ('tail_lamp_top', 0.002, 0.03),
               'tail_lamp_outer', 'rear_bumper_top', 'rear_bumper_end', 'quarter_low', ('arch_rear', 0.002, 0.025),
               '=band_rear'], pair=True, without=['strip'], limit=900, picture=picture('quarter'))
made += panel(source, seams, 'body_quarter', 'black', 'side', ['door_rear', '-sill', ('-arch_rear', 0.002, 0.025),
                                                               '=band_rear'], pair=True, limit=60)
# The panel between the tail lamps, seen from behind: its left half, from the boot lid's lower edge down to the
# bumper, and on under the lamp as a painted strip. The plate covers its recess.
made += panel(source, seams, 'body_tail', 'paint', TAIL_VIEW,
              ['tail_lamp_top', 'tail_lamp_inner', 'tail_lamp_low', 'tail_lamp_outer', '-rear_bumper_top',
               [(0.0, -0.03), (0.0, 0.18)]], mirror=True, without=['plate_recess'], limit=300,
              picture=picture('tail'))
# A sill, seen from the side: black, from the doors' lower edge down to where it has rolled in under the car,
# between the arches. One section swept along the car.
made += panel(source, seams, 'body_sill', 'black', 'side',
              ['sill', 'sill_end_front', 'sill_low', '-sill_end_rear'], pair=True, swept='curved', limit=200)
# The bumpers' faces, each unrolled round its corners: its left half, one section swept from the car's middle
# round the corner to the arch, from the front edge of the bumper's top down. The source's bumpers are lumpy
# along their length, and a sweep that follows its path within 2 cm takes the lumps with it: here the path is
# smoothed over 6 cm (even), in a view whose guide follows the bumper closely enough for that not to cut its
# corner. A bumper stands proud of the panels round it, so it is not brought together with them (joins=False).
made += panel(source, seams, 'body_bumper_front', 'black', FRONT_BUMPER_VIEW,
              ['front_bumper_brink', 'front_bumper_end', '-front_bumper_low', [(0.0, -0.19), (0.0, -0.02)]],
              mirror=True, swept='path', even=0.06, joins=False, limit=600)
made += panel(source, seams, 'body_bumper_rear', 'black', REAR_BUMPER_VIEW,
              ['rear_bumper_brink', 'rear_bumper_end', '-rear_bumper_low', [(0.0, -0.20), (0.0, -0.02)]],
              mirror=True, swept='path', even=0.06, joins=False, limit=600)
# The painted valance under the front bumper, unrolled round the corner: its left half, with the slots' place
# carried over.
made += panel(source, seams, 'body_valance', 'paint', NOSE_VIEW,
              ['valance_top', 'valance_end', '-dam_low', [(0.0, -0.33), (0.0, -0.17)]], mirror=True,
              without=['slots'], limit=400, picture=picture('valance'))
# The car's front face under the lamps and the grille: a painted strip down to the bumper.
made += panel(source, seams, 'body_front', 'paint', NOSE_VIEW,
              ['lamp_low', 'lamp_rear', '-front_bumper_top', [(0.0, -0.03), (0.0, 0.012)]], mirror=True, limit=120)
# The grille: bars 8 cm deep with gaps right through. Its field here is a black plane at the bars' middle depth
# (the bars come later), its edges rolled 4 cm back as the box's walls.
made += panel(source, seams, 'body_grille', 'black', NOSE_VIEW,
              [[(0.0, 0.0), (0.0, 0.23)], '~face_top', '~grille_side', '~-lamp_low'], mirror=True, order=1,
              sunk=0.04, joins=False, limit=40)
made += panel(source, seams, 'body_grille@turbo', 'black', NOSE_VIEW,  # the same field under the Turbo's grille
              [[(0.0, 0.0), (0.0, 0.23)], '~face_top', '~grille_side', '~-lamp_low'], mirror=True, order=1,
              sunk=0.04, joins=False, limit=40)
# The head lamp: one even lens (order 2, clear: the game draws it as its cover, over what is laid inside it further
# down) between the grille and the corner lamp. The corner lamp: a clear
# parking lamp, which is not lit with the head lamp, over an amber indicator, its line across at y = 0.105.
CORNER = [(0.64, 0.105), (0.90, 0.105)]
made += panel(source, seams, 'headlight', 'lens', NOSE_VIEW, ['face_top', 'lamp_split', '-lamp_low', '-grille_side'],
              pair=True, rolled=False, order=2, joins=False, limit=60)
made += panel(source, seams, 'headlight', 'reverse', NOSE_VIEW, ['face_top', 'lamp_rear', CORNER[::-1], '-lamp_split'],
              pair=True, rolled=False, order=2, joins=False, limit=60)
made += panel(source, seams, 'blinker', 'amber', NOSE_VIEW, [CORNER, 'lamp_rear', '-lamp_low', '-lamp_split'],
              pair=True, rolled=False, order=2, joins=False, limit=60)
# The tail lamp, unrolled round the rear corner: one part in two rows (the line between them at y = 0.092) of three
# cells (lines at x = 0.466 and 0.582, the second off a photograph from straight behind: the source has it 26 mm
# further in). Above, from the middle of the car: the rear fog lamp, the reversing lamp and the indicator. Below: a
# tail light, a plain reflector and the tail light that is also the brake light.
SPLIT, V1, V2 = [(0.30, 0.092), (0.74, 0.092)], [(0.466, 0.19), (0.466, -0.01)], [(0.582, 0.19), (0.582, -0.01)]
# The lamp stands 3 to 4 cm proud of the panel between the lamps and of the wing's end: its edges all round it
# are rolled 45 mm deep, or one sees in behind it from the car's other side.
for colour, round_it in (('parking', ['tail_lamp_inner', 'tail_lamp_low', V1[::-1], SPLIT[::-1]]),
                         ('reflector', [V1, 'tail_lamp_low', V2[::-1], SPLIT[::-1]]),
                         ('tail', [V2, 'tail_lamp_low', '-tail_lamp_outer', SPLIT[::-1]]),
                         ('reflector', [SPLIT, V1[::-1], '-tail_lamp_top', 'tail_lamp_inner']),
                         ('reverse', [SPLIT, V2[::-1], '-tail_lamp_top', V1]),
                         ('amber', [SPLIT, '-tail_lamp_outer', '-tail_lamp_top', V2])):
    made += panel(source, seams, 'taillight', colour, TAIL_VIEW,
                  [(edge, 0.0, 0.045) if isinstance(edge, str) else edge for edge in round_it], pair=True, order=2,
                  joins=False, limit=60)
# The tail lamp's cells meet bare: brought together, or each stands at its own surface and the lines between them
# show as dark gaps.
for side in 'LR':
    knit(f'taillight_{side}')
joined(made)

for point in (A_FOOT, SCREEN_CORNER, BONNET_CORNER):
    met(made, point)
# At the C-pillar's foot the deck's and the rear wing's corners end 15 and 23 mm off, on the drop from the belt to
# the flank, which neither panel's view takes well: within the usual reach the corner stayed open.
met(made, C_FOOT, reach=0.026)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (mouldings, handles, the grille's bars), and where it has nothing to measure (the car's
# underside); the mirrors, the wheel and the Turbo's wing are measured on the source in their own ways. All of it
# is marked as standing off the source, and blender/cast_check.py measures only its mesh.
# The screens' glass lies lower than the panels round it, by the height of the moulding that sits on its edge
# against them; the source has glass and panels in one surface (cast.py's sunk()).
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


def cuboid(name, colour, xs, ys, zs, top=True):
    """A box given in car coordinates: x from and to, y from and to, z from and to."""
    put(name, colour, *box(xs, (-zs[1], -zs[0]), ys, top=top))


# The grille's bars, as the source has them: bright upright bars 22 mm apart in a bright frame, laid on the
# grille's flat field. Not cast: bars 8 mm wide with gaps right through between them are a part each, not a
# surface. Each is laid as its left half and mirrored, so that the halves are the same.
face = rested([bpy.data.objects['body_grille']])
PROUD = 0.035  # the field lies 4 cm behind the face: the bars' faces are 5 mm behind it
BARS = [((x, 0.012), (x, 0.205), 0.004) for x in 0.011 + 0.022 * np.arange(13)]
BARS += [((0.0, 0.207), (0.293, 0.207), 0.006), ((0.293, 0.010), (0.293, 0.207), 0.006),
         ((0.0, 0.010), (0.293, 0.010), 0.006)]
for start, end, half_width in BARS:
    points, faces, _ = laid(face, 'front', [start, end], (-half_width, half_width), PROUD, half=start[0] == 0)
    put('body_grille', 'chrome', points, faces)
    put('body_grille', 'chrome', points * [-1, 1, 1], [f[::-1] for f in faces])
# The Turbo's grille: a black grid of 14 by 6 cells in a black frame, as the car's sports model had (PLACED: the
# source has the bright one). Its bars are a shade lighter than the field behind them, or the grid would not show.
# The real car's diagonal bar and badge are a trademark and are left out.
GRID = [((x, 0.012), (x, 0.205), 0.003) for x in 0.293 / 7 * np.arange(8)]
GRID += [((0.0, y), (0.293, y), 0.003) for y in 0.010 + 0.197 / 6 * np.arange(1, 6)] + BARS[-3:]
for start, end, half_width in GRID:
    points, faces, _ = laid(face, 'front', [start, end], (-half_width, half_width), PROUD, half=start[0] == 0)
    put('body_grille@turbo', 'rubber', points, faces)
    put('body_grille@turbo', 'rubber', points * [-1, 1, 1], [f[::-1] for f in faces])

# The moulding along the flank, from the front lamp to the tail: 25 mm high and 9 mm proud on the source, in a
# piece for each panel it crosses, 4 mm short of the doors' seams. A door handle on each door: one bar where the
# source's handle stands 15 mm proud of the door. And the amber side marker on the wing behind the arch.
for side, tag in ((1, '_L'), (-1, '_R')):
    for name, front, rear in (('body_wing', 1.61, 0.462), ('body_door_front', 0.43, -0.39),
                              ('body_door_rear', -0.42, -1.18), ('body_quarter', -1.21, -2.40)):
        path = [(z, strip_y(z)) for z in np.linspace(front, rear, max(2, int((front - rear) / 0.15) + 1))]
        put(name + tag, 'black', *laid(tree, 'side', path, (-0.0125, 0.0125), 0.009, side))
    for name, front, rear in (('body_door_front', -0.21, -0.34), ('body_door_rear', -1.01, -1.14)):
        put(name + tag, 'black', *laid(tree, 'side', [(front, 0.262), (rear, 0.262)], (-0.014, 0.014), 0.015, side))
    put('body_wing' + tag, 'amber', *laid(tree, 'side', [(0.555, 0.136), (0.50, 0.136)], (-0.012, 0.012), 0.004,
                                          side))


def across_car(name, view, line):
    """A moulding round a glass across the car: laid along the left half of its edge, from the car's middle and
    back to it, and mirrored, so that the two halves are the same."""
    line = np.array([p for p in line if p[0] > 1e-6])
    points, faces, _ = laid(tree, view, np.vstack([(0.0, line[0][1]), line, (0.0, line[-1][1])]), *MOULDING, half=True,
                            level=0.006)
    put(name, 'black', points, faces)
    put(name, 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
    return [(points, faces), (points * [-1, 1, 1], [f[::-1] for f in faces])]


# The mouldings round the screens: a black band 18 mm wide over each glass's edge, against the panel beside the
# glass and level with it (laid()'s `level`: a moulding is anchored on the sheet metal), with its foot 7 mm on
# under that panel. Laid from above, where both screens' edges are seen all round. The side windows' frames are
# black panels of their own and have none.
MOULDING = ((-0.018, 0.007), 0.0)
flat = {view: frame(view, 1)[1] for view in ('front', 'top', 'side')}
round_screen = across_car('body_screen', 'top', np.vstack([flat['top'](seams['screen_upper'])[0],
                                                           flat['top'](seams['screen_lower'])[0][1:]]))
# The wipers (the source has one): a blade each, parked along the windscreen's foot and pointing the same way.
# Plain bars laid from above on the glass and on the moulding along its foot, from 15 mm behind the glass's
# lower edge at the pivot to 35 mm at the tip.
foot = rested(dict.fromkeys(o for o in made if o.name.startswith('body')), round_screen)
lower = flat['top'](seams['screen_lower'])[0]
lower = lower[np.argsort(lower[:, 0])]
for pivot, tip in ((0.50, 0.15), (-0.08, -0.43)):
    ends = [(x, np.interp(abs(x), lower[:, 0], lower[:, 1]) - back) for x, back in ((pivot, 0.015), (tip, 0.035))]
    put('body_screen', 'black', *laid(foot, 'top', ends, (-0.008, 0.008), 0.012))
across_car('body_backlight', 'top', np.vstack([flat['top'](seams['backlight_upper'])[0],
                                               flat['top'](seams['backlight_lower'])[0][1:]]))

# The door mirrors, loose parts as in the game, measured on the source as sections along the mirror, from the
# door outwards (as the Ljung's). A section is the housing's front face seen from the front, its flat top and
# bottom, and behind it the frame with the glass sunk in it, seen from behind; the sections are as high as the
# housing at their x. The foot it stands on is a short rod from the door's shoulder into the housing.
outline = np.array(MEASURED['mirror_rim'][1])
FRAME, LEDGE = 0.012, 0.003


def mirror_section(x, glazed):
    # The housing's height at x: where rays from the front and from behind both meet it (z = 0.15 to 0.40). The
    # outline's own height there takes in the foot under the housing's inner end.
    ys = np.arange(outline[:, 1].min(), outline[:, 1].max(), 0.002)
    at = np.column_stack([np.full(len(ys), x), ys])
    faces = np.column_stack([source.mean_height('front', at, 1), -source.mean_height('rear', at, 1)])
    there = ys[((faces > 0.15) & (faces < 0.40)).all(axis=1)]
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
stations = [(0.745, False), (0.757, False), (0.760, True), (0.79, True), (0.82, True), (0.85, True), (0.88, True),
            (0.883, False), (0.895, False), (0.903, False)]
rings = np.array([mirror_section(x, glazed) for x, glazed in stations])
GLASS = 10  # the place in a section where the glass starts
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender((rings * [side, 1, 1]).reshape(-1, 3)).reshape(len(stations), -1, 3))
    span = len(bands[GLASS]) // (len(stations) - 1)  # triangles a band has between two sections
    glazed = [f for k in range(len(stations) - 1) if stations[k][1] and stations[k + 1][1]
              for f in bands[GLASS][k * span:(k + 1) * span]]
    inner = [f for f in ends if all(abs(abs(points[i][0]) - stations[0][0]) < 1e-6 for i in f)]  # towards the door
    black = [f for j, band in enumerate(bands) for f in band if j != GLASS or f not in glazed]
    black += [f for f in ends if f not in inner]
    put('mirror' + tag, None, points, {'black': black, 'glass': glazed, ('black', False): inner}, measured=True)
    put('mirror' + tag, 'black', *rod(blender((side * 0.72, 0.37, 0.265))[0], blender((side * 0.765, 0.38, 0.265))[0],
                                      0.018, 8))

# The Turbo's wing (the GL's body shape leaves it off): a lip spoiler that lies on the boot lid's rear edge, a
# wedge from its front edge on the lid up to a rear face 25 mm high. Its section (z, y) is the source's across
# the car, the same out to x = 0.52, 12 mm lower at 0.58 where the lid starts to fall away, and drawn in to a
# tip at 0.60. Black rubber.
WEDGE = np.array([(-2.264, 0.343), (-2.272, 0.365), (-2.470, 0.380), (-2.474, 0.355), (-2.40, 0.336), (-2.33, 0.339)])
TIP = WEDGE - [0, 0.012]
rings = []
for x, section in ((0.0, WEDGE), (0.52, WEDGE), (0.58, TIP), (0.60, TIP.mean(axis=0) + 0.4 * (TIP - TIP.mean(axis=0)))):
    rings.append([(x, y, z) for z, y in section])
rings = [[(-x, y, z) for x, y, z in ring] for ring in rings[:0:-1]] + rings
points, bands, ends = skinned(blender(np.array(rings).reshape(-1, 3)).reshape(len(rings), -1, 3))
put('wing@turbo', 'black', points, [f for band in bands for f in band] + ends)

# The number plates, loose parts as in the game: blank, on the front bumper's face and on the panel between the
# tail lamps.
cuboid('plate_front', 'plate', (-0.25, 0.25), (-0.17, -0.06), (1.93, 1.952))
cuboid('plate_rear', 'plate', (-0.245, 0.245), (0.022, 0.132), (-2.488, -2.472))

# The wheel: the left front one, as the game takes it, its middle on the source's hub cap. It is the car's real
# size and not the source's, whose tyre is 3 % larger and half as wide again with a round shoulder (the user:
# "ballongdäck"): 185/70 R14 on a 5.5 inch rim, in the source's size (SIZE): 0.2875 to the tread, 0.173 wide,
# the rim's flange out to 0.183. One section (radius, x from the wheel's middle) turned round the axle: a plate
# behind, the tyre from bead to bead, and the hub cap, which covers the rim out to its flange as the source's
# does: a little dished, with a boss in the middle. The cap's 18 slots, as the source has them, are black
# fields laid on its face near its edge.
WHEEL, REAR, BEAD, FLANGE = (0.6725, -0.2545, 1.073), (0.6735, -0.2545, -1.404), 0.1665, 0.183
TYRE = [(0, -0.0655, 'dark'), (BEAD, -0.0655, 'rubber'), *tyre_section([(0.20, 0.085), (0.245, 0.0866)], 0.2875),  # the Sora II's shoulder (blender/cast_tyre.py)
        (FLANGE, 0.075, 'chrome'), (FLANGE, 0.079, 'chrome'), (0.172, 0.081, 'chrome'), (0.13, 0.077, 'chrome'),
        (0.038, 0.081, 'chrome'), (0.030, 0.087, 'chrome'), (0, 0.087, None)]
hub = blender(WHEEL)[0]
put('wheel', None, *turned([(r, WHEEL[0] + x, colour) for r, x, colour in TYRE], hub, TYRE_STEPS))
tyre_cuts(put, blender, WHEEL, 0.0866, 0.2875)
SLOT = (0.142, 0.166, 0.004)  # from and to this radius, half this wide
points = [(hub[0] + 0.077 + (r - 0.13) * 0.0952 + 0.0015, hub[1] + r * np.cos(a + side * SLOT[2] / r),
           hub[2] + r * np.sin(a + side * SLOT[2] / r))
          for a in 2 * np.pi * np.arange(18) / 18 for r, side in ((SLOT[0], -1), (SLOT[1], -1), (SLOT[1], 1), (SLOT[0], 1))]
put('wheel', 'black', points, [f for k in range(18) for f in ((4 * k, 4 * k + 1, 4 * k + 2), (4 * k, 4 * k + 2, 4 * k + 3))])

# The Turbo's wheel: the same size outside, as 195/60 R15, with the tyre's section and the five-spoke alloy rim of
# another source of the car (blender/kvarn240/rim_source.py; the rim is built after the parts, at the end).
# (radius, x from the wheel's middle) from bead to bead; the rim's lip reaches 16 mm out over the bead.
ALLOY = 0.1784
LOW = [(ALLOY, 0.060), (0.1993, 0.0709), (0.2085, 0.0783), (0.2268, 0.0874), (0.2543, 0.0913)]  # to its widest place
put('wheel@turbo', None, *turned(tyre_section(LOW, 0.2875, WHEEL[0]), hub, TYRE_STEPS))
tyre_cuts(put, blender, WHEEL, 0.0913, 0.2875, 'wheel@turbo')

# The car's underside, laid out for rear-wheel drive: none of it is on the source. A flat black floor 4 cm above
# the sills' lower edge, with a tray up from the valance and a slope up to the rear bumper; over each wheel half a
# barrel clear of the tyre, from a wall at |x| = 0.46 out to behind the arch's lip, closed at its ends
# (see below); under the floor an engine lengthwise with the gearbox behind it, a cross member, a propeller shaft
# to the differential on a live rear axle, lower arms, trailing arms, a fuel tank behind the axle, and the exhaust
# from the engine through a silencer under the floor and over the axle to a silencer behind the left rear wheel.
# Nothing hangs lower than LOWEST, the sills' lower edge, so none of it shows under the car from the side.
FLOOR, LOWEST, HOUSE, WALL = -0.245, -0.29, 0.355, 0.46


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, 1.45), (WALL, FLOOR, 1.45), (WALL, FLOOR, -1.80), (-WALL, FLOOR, -1.80)])
plate([(-WALL, -0.30, 1.78), (WALL, -0.30, 1.78), (WALL, FLOOR, 1.45), (-WALL, FLOOR, 1.45)])  # up from the valance
plate([(-WALL, FLOOR, -1.80), (WALL, FLOOR, -1.80), (WALL, -0.285, -2.13), (-WALL, -0.285, -2.13)])
plate([(-0.68, -0.285, -2.13), (0.68, -0.285, -2.13), (0.68, -0.215, -2.44), (-0.68, -0.215, -2.44)])  # to the bumper


def wall(side, z, wheel_z, outer):
    """A wall across the end of a wheel house, facing the wheel: from the house's inner wall out to the inside of
    the body there, `outer` as (x, y) up its outer edge."""
    points = blender([(side * WALL, -0.29, z)] + [(side * x, y, z) for x, y in outer] + [(side * WALL, -0.20, z)])
    behind = blender((side * 0.6, -0.25, z + np.sign(z - wheel_z)))[0]
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], behind))


# A wall closes each end of a wheel house, at the sills' ends inside the sill's section and at the car's ends
# inside the wing's lower edge; and the floor goes out to the wings' lower edges ahead of the front wheels and
# behind the rear ones, so that one does not see in under the car and through it beside the wheels.
# A wheel house's barrel is HOUSE from the hub, and wider where the arch's lip is: there it is a centimetre outside
# the lip's crest, and it reaches out to 2 cm inside the wing's skin on that crest, behind the lip's rolled edge.
# (A barrel of one radius out to |x| = 0.745 left sky between it and the front arch's lip, which stands up to 39 cm from
# the hub and 81 cm from the car's middle.)
TURN, HOUSES = np.radians(np.linspace(-5, 185, 20)), []  # down to the floor's height either side
for name, (_, y, z) in (('arch_front', WHEEL), ('arch_rear', REAR)):
    lip = np.array(MEASURED[name][1])
    at = np.arctan2(lip[:, 1] - y, lip[:, 0] - z)
    at = np.where(at < -np.pi / 2, at + 2 * np.pi, at)
    skin, order = source.height('side', lip), np.argsort(at)
    HOUSES.append((np.maximum(HOUSE, np.interp(TURN, at[order], np.hypot(lip[:, 0] - z, lip[:, 1] - y)[order]) + 0.01),
                   np.clip(np.interp(TURN, at[order], np.nan_to_num(skin)[order]) - 0.02, 0.72, 0.80)))
SILL_END = [(0.63, -0.30), (0.70, -0.285), (0.75, -0.26), (0.76, -0.20)]
WING_END = [(0.62, -0.30), (0.68, -0.28), (0.73, -0.25), (0.74, -0.20)]
for side in (1, -1):
    plate([(side * WALL, FLOOR, 0.65), (side * 0.70, FLOOR, 0.65), (side * 0.70, FLOOR, -1.075), (side * WALL, FLOOR, -1.075)])
    for z, wheel_z, outer in ((1.43, WHEEL[2], WING_END), (0.65, WHEEL[2], SILL_END), (-1.075, REAR[2], SILL_END),
                              (-1.76, REAR[2], WING_END)):
        wall(side, z, wheel_z, outer)
    plate([(side * WALL, FLOOR, 1.45), (side * 0.70, -0.25, 1.45), (side * 0.70, -0.25, 1.43), (side * WALL, FLOOR, 1.43)])
    plate([(side * WALL, -0.30, 1.78), (side * 0.66, -0.30, 1.78), (side * 0.70, -0.25, 1.45), (side * WALL, FLOOR, 1.45)])
    plate([(side * WALL, FLOOR, -1.76), (side * 0.67, -0.285, -1.76), (side * 0.67, -0.285, -1.80), (side * WALL, FLOOR, -1.80)])
    plate([(side * WALL, FLOOR, -1.80), (side * 0.67, -0.285, -1.80), (side * 0.67, -0.285, -2.13), (side * WALL, -0.285, -2.13)])
    # Behind the rear wheel the wing is cast down to where it starts to roll in under the car (y = -0.21). A
    # plain painted skirt takes it on down and in, from the wheel house's end to the bumper's.
    upper = seams['quarter_low'] * [side, 1, 1]
    skirt = np.vstack([upper, upper + [-0.05 * side, 0, -0.06]])
    quads = [(k, k + 1, len(upper) + k + 1, len(upper) + k) for k in range(len(upper) - 1)]
    put('body_quarter' + ('_L' if side > 0 else '_R'), 'paint', skirt, solid(skirt, quads, skirt.mean(axis=0) + [-0.3 * side, 0, 0.3]))
    for (_, y, z), (reach, out) in zip((WHEEL, REAR), HOUSES):
        ring = [[(side * x, y + r * np.sin(a), z + r * np.cos(a)) for a, r, x in zip(TURN, reach, xs)]
                for xs in (np.full(len(TURN), WALL), out)]
        points, n = blender(ring[0] + ring[1]), len(TURN)
        barrel = solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], blender((side * 0.62, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(n))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.22, 0.22), (LOWEST, FLOOR), (1.05, 1.62)),  # engine
                           ('chrome', (-0.13, 0.13), (-0.285, FLOOR), (0.50, 1.05)),  # gearbox
                           ('dark', (-0.50, 0.50), (-0.28, FLOOR), (1.03, 1.10)),  # front cross member
                           ('dark', (0.20, 0.40), (LOWEST, FLOOR), (-0.60, -0.05)),  # middle silencer
                           ('dark', (-0.11, 0.11), (LOWEST, FLOOR), (-1.50, -1.30)),  # differential
                           ('dark', (-0.42, 0.30), (-0.285, FLOOR), (-2.05, -1.62))):  # fuel tank
    assert ys[0] >= LOWEST, (colour, ys)
    cuboid('body_floor', colour, xs, ys, zs, top=False)
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.265
RODS = [('chrome', 0.022, 8, (0.30, PIPE, 1.05), (0.30, PIPE, -0.05)),  # exhaust: down pipe to the middle silencer,
        ('chrome', 0.022, 8, (0.30, PIPE, -0.60), (0.36, PIPE, -1.20)),
        ('chrome', 0.022, 8, (0.36, PIPE, -1.20), (0.45, PIPE, -1.95)),  # and past the tank to the rear silencer
        ('dark', 0.03, 8, (0.0, -0.257, 0.50), (0.0, -0.257, -1.30)),  # the propeller shaft
        ('dark', 0.035, 8, (-0.60, -0.245, REAR[2]), (0.60, -0.245, REAR[2]))]  # the live rear axle
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.30, -0.265, 0.95), (side * 0.58, -0.255, 1.07)),  # front lower arm
             ('dark', 0.022, 6, (side * 0.50, -0.265, -0.95), (side * 0.54, -0.255, -1.38))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and the tail pipe, which
# comes out under the rear bumper on the left as the source's does, with a black bore.
EXHAUST = (0.45, -0.25)
cuboid('exhaust', 'dark', (0.35, 0.55), (-0.29, -0.22), (-2.25, -1.95))
for colour, radius, sides, start, end in (('chrome', 0.03, 10, -2.23, -2.55), ('black', 0.022, 10, -2.51, -2.552)):
    put('exhaust', colour, *rod(blender((*EXHAUST, start))[0], blender((*EXHAUST, end))[0], radius, sides))


def brim(name, along, view):
    """Where the rolled edge of the built panel `name` ends along the seam `along`, on the car's left side: the
    points, and their places in `view`, the view the panel was cast in. A swept face ends where its section
    does, not on the seam's line on the source, so what closes the part behind it starts here."""
    line = seams[along][seams[along][:, 0] > 0]
    me = bpy.data.objects[name].data
    lip = np.array([f.value for f in me.attributes['lip'].data])
    faces = np.array([f.vertices[:] for f in me.polygons])
    ends = np.array([v.co for v in me.vertices])[np.setdiff1d(faces[lip], faces[~lip])]
    flat = frame(view, 1)[1]
    at = flat(ends)[0]
    on = (at[:, 0] > 0) & (np.linalg.norm(at[:, None] - flat(line)[0][None], axis=2).min(axis=1) < 0.008)
    return ends[on], at[on]


def shelf(name, low, middle, share, up=False, ahead=None, view=None):
    """A bumper's underside: a black shelf from its lower edge, the seam `low`, in under the car, each point a
    share of the way towards the point `middle` on the car's length. With `up` it is a shelf that faces up, from
    a bumper's upper edge in to the face behind it; `ahead` keeps only the seam's points ahead of that z.

    With `view`, the view the bumper's swept face was cast in, the shelf starts on the face's own lower edge as
    built: where its rolled edge ends along the seam in that view. The bumper's underside lies edge on in the
    view, so the swept face ends 5 cm ahead of the seam on the source, and from below one saw up between the
    face and a shelf that started on the seam (said 2026-12-03)."""
    line = seams[low][seams[low][:, 0] > 0]
    if view:
        line, at = brim(name, low, view)
        line = line[np.argsort(at[:, 0])]
    line = np.vstack([(0, *line[0, 1:]), line])  # from the car's middle
    if ahead is not None:
        line = line[-line[:, 1] > ahead]
    for side in (1, -1):
        outer = line * [side, 1, 1]
        inner = np.column_stack([share * outer[:, 0], -middle + share * (outer[:, 1] + middle), outer[:, 2]])
        points = np.vstack([outer, inner])
        faces = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, 'black', points, solid(points, faces, points.mean(axis=0) + (0, 0, -1 if up else 1)))


shelf('body_bumper_rear', 'rear_bumper_low', -1.90, 0.80, view=REAR_BUMPER_VIEW)  # in to the slope up from the floor


def top(name, view, rows, end, inside):
    """A bumper's top, from its face's upper edge back to the gap along the body: across the car a level shelf
    6 cm deep and behind it an upstand 3 cm high, which run out into a rounded top along the flanks. Cast with
    the face, in a view from the front, the shelf lies edge on, and a face of 700 triangles a side was still a
    centimetre off it, with its triangles in a zigzag. So it is two flat strips between three lines along the
    bumper: each line (y, the height the source's depth is taken at, the one beside it if that has none) with
    the depth evened out over 6 cm; and a third strip down from the first line (below)."""
    lift, along = frame(view, 1)[0], np.append(np.arange(0.0, end, 0.03), end)
    lines = []
    for y, at in rows:
        h = source.mean_height(view, np.column_stack([along, np.full(len(along), at)]), 1)
        h = np.interp(along, along[~np.isnan(h)], h[~np.isnan(h)])
        k = np.exp(-0.5 * (np.arange(-6, 7) / 2)**2)
        lines.append(lift(np.column_stack([along, np.full(len(along), y)]), np.convolve(np.pad(h, 6, mode='edge'), k / k.sum(), mode='valid')))
    n, points = len(along), np.vstack(lines)
    quads = [(r * n + k, r * n + k + 1, (r + 1) * n + k + 1, (r + 1) * n + k) for r in range(len(rows) - 1) for k in range(n - 1)]
    for side in (1, -1):
        strips = points * [side, 1, 1]
        put(name, 'black', strips, solid(strips, quads, strips.mean(axis=0) + [0, inside, -0.3]))


# The first strip hangs a centimetre down behind the face's upper edge: the two do not meet to the millimetre,
# and a slit along a bumper's crest shows the sky.
ROWS = [(-0.040, -0.030), (-0.030, -0.030), (-0.018, -0.022), (-0.018, -0.008)]
top('body_bumper_front', FRONT_BUMPER_VIEW, ROWS, 1.02, 0.3)
top('body_bumper_rear', REAR_BUMPER_VIEW, ROWS, 0.97, -0.3)
shelf('body_bumper_front', 'front_bumper_low', 1.45, 0.79, view=FRONT_BUMPER_VIEW)  # in behind the valance's face


def cap(name, end, view, faces_z):
    """A bumper's end beside the wheel: a black wall from the end of its swept face in to x = 0.66, inside the
    body, facing the wheel (`faces_z` is the way along the car it faces). The bumper is a shell, and from behind
    the wheel one saw in at its end and out through its face."""
    line, at = brim(name, end, view)
    line = line[np.argsort(at[:, 1])]
    for side in (1, -1):
        outer = line * [side, 1, 1]
        points = np.vstack([outer, np.column_stack([np.full(len(line), side * 0.66), outer[:, 1:]])])
        quads = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, 'black', points, solid(points, quads, points.mean(axis=0) + (0, faces_z, 0)))


cap('body_bumper_front', 'front_bumper_end', FRONT_BUMPER_VIEW, -1)
cap('body_bumper_rear', 'rear_bumper_end', REAR_BUMPER_VIEW, 1)

# What is inside the head lamp (blender/cast_lamp.py): a black housing, a chrome reflector plate, a big round bowl in it that
# lights with the headlights and a shield on the bulb, on the lens's own outline (the edge of its faces) and on a plane
# fitted to its points, the rim just behind its farthest-back point. The right lamp is the left's mirror image. The
# corner lamp's clear lens stays as it was.
head = bpy.data.objects['headlight_L']
lens = head.data.materials.find('lens')
glass = [tuple(p.vertices) for p in head.data.polygons if p.material_index == lens]
head_points = np.array([head.matrix_world @ v.co for v in head.data.vertices])
points = head_points[sorted({i for f in glass for i in f})]
mid = points.mean(axis=0)
aim = np.linalg.svd(points - mid)[2][2]
aim = aim if aim[1] < 0 else -aim  # the way the lens faces, forwards (Blender's -y)
behind = ((points - mid) @ aim).min() - 0.003
line = head_points[cast_lamp.edge(glass)]
mid = cast_lamp.middle(line, mid, aim, (0, 0, 1))
shape = cast_lamp.outline(line, mid, aim, (0, 0, 1))
lamp = cast_lamp.together(
    cast_lamp.unit(mid, aim, (0, 0, 1), None, [(1.0, behind, 'black'), (1.0, behind - 0.08, 'black'), (0.0, behind - 0.08, 'black')],
         outline=shape),
    # The flat reflector plate the lens's whole outline has, as in the photographs of the car: a black lip, a thin chrome
    # edge and a plate well behind, which the bowl stands in front of. The plate ('diffuser') is chrome that glows
    # little when the lamp is lit: the old fluted glass scatters the bowl's light over the whole rectangle.
    cast_lamp.unit(mid, aim, (0, 0, 1), None,
         [(1.0, behind, 'black'), (0.96, behind, 'chrome'), (0.94, behind - 0.070, 'diffuser'), (0.0, behind - 0.072, 'diffuser')],
         outline=shape),
    # The big round reflector bowl in its middle, lit with the headlights, with the bulb's shield in the middle of it.
    cast_lamp.unit(mid, aim, (0, 0, 1), (0.100, 0.100),
         [(1.0, behind - 0.025, 'diffuser'), (0.93, behind - 0.027, 'lamp'), (0.5, behind - 0.060, 'lamp'), (0.0, behind - 0.066, 'lamp')]),
    cast_lamp.unit(mid, aim, (0, 0, 1), (0.030, 0.030),
         [(1.0, behind - 0.052, 'chrome'), (0.78, behind - 0.058, 'lamp'), (0.0, behind - 0.058, 'lamp')]),
)
put('headlight_L', None, *lamp)
put('headlight_R', None, lamp[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in lamp[1].items()})
# The brake, behind the spokes, as parts of their own (blender/brakes.py): 'disc', which the game spins with the
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). Only the Turbo's wheel has them: the
# plain car's cap is closed. As it comes a plain 295 mm disc and a small grey caliper; Borrade bromsskivor ('drilled')
# drills the disc, Större bromsskivor ('bigdiscs') makes it 346 mm and moves the caliper out over its edge
# (src/career/career.ts). DEEP is where the rim tool measured the disc on the Turbo's own rim source. The caliper is
# behind the front axle, as on a photograph.
DEEP = 0.009
BRAKE = lay_brakes(put, blender, WHEEL, DEEP, 0.138, 0.162, 175, 'drilled', front=0.048, trim='turbo')

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'exhaust', 'wheel', 'wheel@turbo'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them; the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('wheel@turbo', WHEEL), ('exhaust', (EXHAUST[0], -0.255, -2.2)), ('mirror_L', (0.83, 0.42, 0.265)),
                     ('mirror_R', (-0.83, 0.42, 0.265))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# So have the lamps, the wing and the plates, which the game takes as loose parts too: a lamp glows on the side
# its origin lies on.
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'wing@turbo',
             'plate_front', 'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The Turbo's rim (blender/rim.py), measured on its own source: five slim spokes with the windows cut as the
# source has them (one straight spoke repeated came out broader), and the brake disc behind them.
rim(load(RIM), 5, 'chrome', ALLOY, -LOW[0][1], deep=DEEP, brake='dark', windows=True, flange=0.0164, name='wheel@turbo')
for name in ('wheel', 'wheel@turbo'):
    wheel = bpy.data.objects[name].data
    wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
    wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-WHEEL[0], *WHEEL[1:]), REAR, (-REAR[0], *REAR[1:])):
    copy = bpy.data.objects.new('wheel_ref', bpy.data.objects['wheel'].data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
place_brakes(blender, BRAKE, WHEEL, bpy.data.objects['wheel@turbo'])
shown = reference(source)
bpy.ops.wm.save_as_mainfile(filepath=args[1])


def fit_a_posts():
    """Fit the windscreen corners and front door frames at game scale."""
    roof = bpy.data.objects['body_roof'].data
    screen = bpy.data.objects['body_screen'].data
    cowl = bpy.data.objects['body_cowl'].data
    bonnet = bpy.data.objects['body_bonnet'].data
    for side, suffix in ((1, 'L'), (-1, 'R')):
        def p(x, d, h):
            return Vector((side*x, -d, h)) / 1000

        door = bpy.data.objects['body_door_front_'+suffix].data
        wing = bpy.data.objects['body_wing_'+suffix].data
        r, g, c, d, w = roof.vertices, screen.vertices, cowl.vertices, door.vertices, wing.vertices
        skin, fold, lip, glass, seal = (0, 0, 0, 0, 0) if side == 1 else (508, 487, 97, 68, 152)

        # The post ends above the door-to-wing seam. All three returns
        # must meet here, not down at the next station on the door.
        r[478+fold].co = w[634].co = d[277].co = p(788, 437, 394)
        r[477+fold].co = d[465].co = p(790, 415, 404)
        r[94+skin].co = p(792, 414, 411)
        r[95+skin].co = p(791, 436, 399)
        d[69].co = p(793, 434, 395)
        d[333].co = p(794, 405, 412)
        r[480+fold].co = c[79+lip].co = p(754, 459, 422)
        d[278].co = p(789, 426, 399)
        for i in range(5):
            d[460+i].co = d[284-i].co + p(0, 0, -1)

        # The glass was cast past the seal. Follow the cowl's folded
        # edge, including the two extra samples at the rounded corner.
        for i in range(18, 25):
            g[glass+i].co = c[lip+54+i].co
        g[27+glass].co = r[480+fold].co
        g[25+glass].co = p(744, 483, 416)
        g[26+glass].co = p(751, 471, 419)
        g[28+glass].co = p(753, 437, 439)
        g[29+glass].co = p(754, 412, 457)
        for i, coords in enumerate(((739, 435, 450), (745, 436, 452), (757, 437, 444), (759, 437, 431),
                                    (737, 446, 445), (743, 448, 446), (755, 451, 435), (757, 451, 425),
                                    (732, 457, 440), (738, 460, 442), (748, 466, 428), (751, 467, 419))):
            g[228+seal+i].co = p(*coords)

        # Narrow the rear of the bonnet, fading the change into its original
        # side line ahead of the wheel. Both returns follow the same taper.
        scuttle = 0 if side == 1 else 99
        b = bonnet.vertices
        for mesh, vertices in ((bonnet, b), (wing, [w[j] for j in (*range(103, 109), *range(619, 621))])):
            for v in vertices:
                x, y, z = v.co
                x *= 1000*side
                if x < 565 or not -1.548 < y < -.630 or z < .305:
                    continue
                t = min(1., (1.548+y)/.91)
                shift = 44*t*t*(3-2*t)
                if mesh == bonnet:
                    shift *= min(1., (x-565)/185)
                v.co += p(-shift, 0, shift*.15)

        # Keep the returns seated after rounding to whole millimetres.
        w[618].co = p(718, 1484, 321)
        w[621].co = p(711, 1047, 356)
        w[622].co = p(708, 835, 371)
        w[623].co = p(707, 750, 376)
        b[527 if side == 1 else 557].co = p(707, 750, 376)
        b[528 if side == 1 else 556].co = p(707, 682, 382)

        # The rear shut line continues out to the wing. Each row gives
        # the bonnet edge, the scuttle edge and the shared bottom of the gap.
        for i, (hood, surround, joint) in enumerate((
            ((706, 608, 394), (705, 602, 394), (707, 605, 389)),
            ((679, 620, 397), (679, 614, 397), (679, 617, 392)),
            ((647, 648, 400), (647, 642, 400), (647, 645, 395)),
            ((612, 687, 404), (612, 681, 404), (612, 684, 399)),
            ((579, 723, 407), (579, 717, 407), (579, 720, 402)),
        )):
            b[485-i if side == 1 else 459+i].co = p(*hood)
            b[529+i if side == 1 else 555-i].co = p(*joint)
            c[29+scuttle+2*i+(i == 4)].co = p(*surround)
            c[86+lip+2*i+(i == 4)].co = p(*joint)
        for j, t in ((30, .5), (32, .5), (34, .5), (36, 1/3), (37, 2/3)):
            start = min(j-1, 35)
            end = 38 if start == 35 else j+1
            for offset in (scuttle, 57+lip):
                c[j+offset].co = c[start+offset].co.lerp(c[end+offset].co, t)
        c[30+scuttle].co = p(692, 604, 396)
        # Blend the shoulder into the central pressing. Keep the two
        # returns on the same line across the extra scuttle samples.
        b[480 if side == 1 else 464].co.y += .012
        b[534 if side == 1 else 550].co.y += .012
        for j, shift in ((39, .019), (40, .013), (41, .004)):
            c[j+scuttle].co.y += shift
            c[j+57+lip].co.y += shift
        c[56+98*(side < 0)].co = p(689, 588, 402)
        c[57+98*(side < 0)].co = p(634, 622, 410)
        c[60+98*(side < 0)].co = p(733, 552, 399)

        # Cubic Bezier from the door shut to the bonnet corner. Approach
        # the bonnet transversely, tangent to the scuttle's front edge.
        def seam(t):
            u = 1-t
            return (p(788, 437, 394)*u**3 + p(790, 535, 390)*(3*t*u*u)
                    + p(777, 599, 386)*(3*t*t*u) + c[86+lip].co*t**3)

        for i, t in enumerate((.13, .32, .48, .63, .76, .89)):
            j = 118 if i == 0 else 115-i
            base = seam(t)
            c[80+lip+i].co = w[j+515].co = base
            offset = p(2*(1-t), 3*t, 0)
            w[j].co = base + offset + p(1, 0, 4)
            c[23+scuttle+i].co = base - offset + p(0, 0, 5)
        # The wing samples this span four times. Keep all four steps
        # integral so the game export retains the single straight cowl edge.
        w[633].co = c[80+lip].co = p(787, 471, 393)
        w[629].co = c[81+lip].co = p(783, 515, 389)
        for i in range(1, 4):
            w[633-i].co = w[633].co.lerp(w[629].co, i/4)
            w[118-i].co = w[118].co.lerp(w[114].co, i/4) - p(.55*i*(4-i), 0, .45*i*(4-i))
        w[394].co = p(799, 465, 384)
        w[219].co = p(803, 502, 371)
        w[109].co = p(711, 608, 393)
        w[624].co = c[86+lip].co
        r[479+fold].co = c[80+lip].co
        c[22+scuttle].co = p(758, 458, 424)
        for i in range(2):
            a, b_index = 96+skin+i, 23+scuttle-i
            r[a].co = c[b_index].co
            normal = Vector((side*.50, -.29, .82)).normalized()
            roof.attributes['shade'].data[a].vector = normal
            cowl.attributes['shade'].data[b_index].vector = normal
        roof.attributes['shade'].data[95+skin].vector = Vector((side*.60, -.26, .76)).normalized()
        cowl.attributes['shade'].data[24+scuttle].vector = Vector((side*.42, -.24, .87)).normalized()
        roof.attributes['shade'].data[98+skin].vector = Vector((side*.56, -.33, .76)).normalized()
        door.update()
        wing.update()
    for mesh in (roof, screen, cowl, bonnet):
        mesh.update()

    fit_windscreen_sill()
    fit_c_pillars(roof)


def fit_windscreen_sill():
    """Match the two edges of the painted strip in the head-on view."""
    def ramp(x, low, high):
        t = min(1., max(0., (x-low)/(high-low)))
        return t*t*(3-2*t)

    for name in ('screen', 'cowl', 'roof', 'bonnet', 'wing_L', 'wing_R'):
        mesh = bpy.data.objects['body_'+name].data
        for v in mesh.vertices:
            x, d, h = (round(value*1000) for value in v.co)
            x, d = abs(x), -d
            # Bring the lower corners of the seal inboard with their painted
            # edges. Leave the outside of each pillar and the door shut fixed.
            if name in ('screen', 'roof', 'cowl'):
                corner = ramp(x, 595, 744) * (1-ramp(x, 766, 770))
                corner *= ramp(d, 312, 405) * (1-ramp(d, 490, 558))
                v.co.x -= (1 if v.co.x > 0 else -1)*round(14*corner)/1000
                if name == 'roof':
                    continue
            # The glass and seal sit behind the raised edge of the scuttle.
            # Reduce its crown, keeping the outer corners on the posts.
            rear = (16 - 4*ramp(x, 100, 580)) * (1-ramp(x, 600, 735))
            rear *= 1-ramp(h, 465, 650)
            # Drop the bonnet shoulders outside the raised central pressing.
            # Fade the same profile into the wing without moving the door.
            front = (12 + 6*ramp(x, 535, 690))*ramp(x, 502, 534)
            front *= (1-ramp(d, 796, 1280))*ramp(h, 285, 380)
            front *= 1-ramp(x, 708, 789)
            blend = ramp(d, max(475, 648-.00025*x*x), max(596, 793-.00032*x*x))
            drop = rear if name == 'screen' else rear*(1-blend)+front*blend
            if name.startswith('wing'):
                drop = front*blend
            v.co.z -= round(drop)/1000
        mesh.update()

    fit_cowl_intake(bpy.data.objects['body_cowl'].data)


def fit_cowl_intake(mesh):
    """Press a single bank of longitudinal slots into the shared scuttle."""
    import bmesh

    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.verts.ensure_lookup_table()
    vertices = list(bm.verts)
    shade = bm.verts.layers.float_vector['shade']
    black = mesh.materials.find('black')
    assert black >= 0

    # Retain the perimeter of the centre patch, including both shut lines.
    rear = [vertices[i] for i in (109, 108, 107, 106, 105, 5, 6, 7, 8, 9, 10)]
    front = [vertices[i] for i in (141, 142, 143, 144, 145, 47, 46, 45, 44, 43, 42)]
    left = [vertices[i] for i in (109, 150, 141)]
    right = [vertices[i] for i in (10, 52, 42)]
    inside = (0, 1, 2, 3, 4, 50, 51, 54, 55, 148, 149, 152, 153)
    bmesh.ops.delete(bm, geom=[vertices[i] for i in inside], context='VERTS')

    border = set(rear + front + left + right)
    corners = [f for f in bm.faces if all(v in border for v in f.verts)]
    bmesh.ops.delete(bm, geom=corners, context='FACES')

    def face(points, dark=False):
        f = bm.faces.new(points)
        if dark:
            f.material_index = black

    # The slot bottoms sit below the painted ribs. The outer slots on
    # either side are progressively shorter to round off the opening.
    rows = []
    slots, pitch = 54, 14  # millimetres between slot centres
    for i in range(slots):
        for dx in (-5, 0, 5):
            x = pitch*(i-(slots-1)/2)+dx
            u = x/376
            centre = 731-9*u*u
            crown = 433-7*u*u
            half = 34*(1-max(0, (abs(x)-342)/36)**2)**.5
            # A painted strip spans the gap between adjacent slot edges.
            # Form the shallow arch of each strip and sink the slot centre.
            row = []
            for t in (1, .78, .42, 0, -.42, -.78, -1):
                d = round(centre-t*half)
                h = round(crown+.075*t*half+5*(1-t*t))
                if dx == 0:
                    h -= round(7*(1-t*t)**.5)
                v = bm.verts.new(Vector((x, -d, h))/1000)
                slope = -.075-.31*t if abs(t) < 1 else .27*t
                v[shade] = Vector((.04*u, slope, 1)).normalized()
                row.append(v)
            rows.append(row)
            if len(rows) > 1:
                prev = rows[-2]
                for j in range(len(row)-1):
                    face((prev[j], prev[j+1], row[j+1], row[j]), dx != -5)

    def stitch(a, b, axis):
        """Join two ordered boundaries without splitting their edges."""
        i = j = 0
        while i+1 < len(a) or j+1 < len(b):
            if j+1 == len(b) or (i+1 < len(a) and
                                 abs(a[i+1].co[axis]-b[j].co[axis]) <= abs(b[j+1].co[axis]-a[i].co[axis])):
                face((a[i], b[j], a[i+1]))
                i += 1
            else:
                face((a[i], b[j], b[j+1]))
                j += 1

    # A narrow stamped rim follows the curved opening. Its outer edge
    # uses fewer samples than the slot tips so it blends into the scuttle.
    for sign, edge, boundary in ((1, 0, rear), (-1, -1, front)):
        rim = []
        for x in (-380, -374, -364, -350, -336, *range(-308, 309, 44), 336, 350, 364, 374, 380):
            u = x/376
            half = 40*(1-max(0, (abs(x)-342)/40)**2)**.5
            d = round(731-9*u*u-sign*half)
            h = round(436-7*u*u+.075*sign*half)
            v = bm.verts.new(Vector((x, -d, h))/1000)
            v[shade] = Vector((.04*u, -.075-.24*sign, 1)).normalized()
            rim.append(v)
        tips = [r[edge] for r in rows]
        if sign == 1:
            stitch(boundary, rim, 0)
            stitch(rim, tips, 0)
        else:
            stitch(tips, rim, 0)
            stitch(rim, boundary, 0)
        for row, end in ((rows[0], rim[0]), (rows[-1], rim[-1])):
            row.insert(0 if sign == 1 else len(row), end)
    stitch(rows[0], left, 1)
    stitch(right, rows[-1], 1)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def fit_c_pillars(roof):
    """Cut the shallow joint between the rear side glass and the backlight."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(roof)
    bm.verts.ensure_lookup_table()
    vertices = list(bm.verts)
    shade = bm.verts.layers.float_vector['shade']
    first_joint = len(roof.polygons)
    for side in (1, -1):
        def index(i):
            return i if side == 1 else i + (508 if i < 128 else 487)

        path = [vertices[index(i)] for i in (435, 52, 159, 329, 150, 223, 14, 397)]
        for v, (x, y, z) in zip(path[2:6], ((662, 1400, 733), (644, 1412, 744),
                                                 (622, 1430, 751), (604, 1446, 753))):
            v.co = Vector((side*x, y, z)) / 1000
        # Split the long central span so the seam rounds into the rear seal.
        a, b = path[3:5]
        _, middle = bmesh.utils.edge_split(bm.edges.get((a, b)), a, .5)
        middle.co = Vector((side*633, 1421, 749)) / 1000
        middle[shade] = (a[shade]+b[shade]).normalized()
        path.insert(4, middle)
        edges = [bm.edges.get(pair) for pair in zip(path, path[1:])]
        lower = {vertices[index(i)] for i in (51, 434, 163, 283, 339, 167, 15, 398)}
        faces = {f for e in edges for f in e.link_faces if lower.intersection(f.verts)}
        bmesh.ops.split_edges(bm, edges=edges)
        # Identify each half by the adjacent faces below the joint.
        pairs = []
        for v in path:
            pair = sorted((w for w in bm.verts if (w.co-v.co).length < .00001),
                          key=lambda w: bool(faces.intersection(w.link_faces)))
            a, b = pair
            delta = Vector((0, .0015, -.001))
            a.co -= delta
            b.co += delta
            mid = bm.verts.new((a.co+b.co)/2 - a[shade]*.002)
            pairs.append((b, mid, a))
        for first, last in zip(pairs, pairs[1:]):
            for j in (0, 1):
                quad = (first[j], last[j], last[j+1], first[j+1])
                bm.faces.new(quad if side == 1 else quad[::-1])
    bm.to_mesh(roof)
    bm.free()
    for i in range(first_joint, len(roof.polygons)):
        roof.attributes['lip'].data[i].value = True
    roof.update()


if GAME:  # the car's own file: without the source, which stays out of the repository
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    # The game's car in its real size. The source was fitted to the game's old model, whose wheelbase was 2.477 m;
    # the car's is 2.645 m, and at that size its width, height and front track are the real car's to a centimetre.
    # It grows from the ground under its origin, so the origin stays 0.55 m up, the centre of gravity's height.
    # Everything above is in the source's size, the check's file too.
    ground = WHEEL[1] - max(r for r, _, _ in TYRE)
    grow = Matrix.Translation((0, 0, -0.55)) @ Matrix.Scale(SIZE, 4) @ Matrix.Translation((0, 0, -ground))
    for mesh in bpy.data.meshes:
        placed = [o for o in bpy.data.objects if o.data == mesh]
        if not placed:
            continue
        mesh.transform(Matrix.Scale(SIZE, 4) if placed[0].location.length else grow)
        for part in placed:
            if part.location.length:
                part.location = grow @ part.location
    del bpy.context.scene['fair'], bpy.context.scene['bands']  # the check's lines, which are in the source's size
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    # The GL wheel is shared by the three display copies. Relink them
    # when the finished wheel replaces the cast mesh at game scale.
    copies = [o for o in bpy.data.objects if o.name.startswith('wheel_ref')]
    original = bpy.data.objects['wheel'].data
    bpy.data.objects['wheel'].data = original.copy()  # delivered removes the replaced mesh and all its users
    delivered(os.path.join(here, 'parts'))  # after the scaling: they are in the car's real size
    for copy in copies:
        copy.data = bpy.data.objects['wheel'].data
    if not original.users:
        bpy.data.meshes.remove(original)
    bpy.data.objects['body_grille@turbo']['occlusion_floor'] = 1.0  # or its black grid, set back in the frame, does not show
    fit_a_posts()
    fit_handles('kvarn240')
    fit_repeaters('kvarn240')
    fit_front_wipers('kvarn240')
    fit_antennas('kvarn240')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
