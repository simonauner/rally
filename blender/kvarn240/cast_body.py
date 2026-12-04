"""
Builds the Kvarn 240 as cast panels from its high-resolution source, into a new file. Every panel of the body, the
glass, the bumpers and the lamps are cast from the source along measured seams (see blender/cast.py for the
method, and blender/ljung1600/cast_body.py, the first car built this way and this recipe's template); the small
details, the wheel and the underside are plain shapes laid on or hung under them, at the end of this file.

    blender -b --factory-startup -P blender/kvarn240/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py:

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/kvarn240/kvarn240.blend source.blend \
        2.373228 0.000019 0.29891 0.141277

    blender -b source.blend -P blender/kvarn240/front_source.py -- <second source.blend> source.blend

The last puts the front face of a second source on the car's own, whose front is blank (see that script): the
grille, the head lamps and the indicators are measured on it. The start is the frame the car's earlier model was
converted in (its onto_reference.py, REF_TO_CAR); without it
the fit lands 9 mm off, since that model's roof, pillars and lamps were rebuilt away from the source. With it the
fit ends at the scale 2.3729 and the shift 0, 0.2992, 0.1412, the earlier model 0.5 mm from the source (median).

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out
of the repository while the source is in it. With a sheets folder, the seams are drawn there over maps of the
source, their measured points numbered. Then check the result with blender/cast_check.py and render it with
blender/cast_review.py.

To move a seam, change its points here and build again: both panels along it follow.

With --game the car is also saved as kvarn240.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The Kvarn 240 GL and the Kvarn 240 Turbo share it; the wing on the boot
lid is the Turbo's (the GL's body shape says `noWing`).
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cast import (Source, box, built, collection, crossing, joined, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, sheet, skinned, solid, sunk, turned)
from patch import frame, inside, load  # noqa: E402
from rim import replace as rim  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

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
# The same round the rear corner, the guide 4-7 cm inside the rear face: behind the corner (0.62 to 0.808)
# z = the coordinate - 3.078.
TAIL_VIEW = ('round', 0.62, 2.39, 0.12, -1)
# The views the bumpers are seen in: unrolled round the corner as the faces behind them are, but with the guide
# 8 to 12 cm inside the bumper all the way: it turns the corner on a radius of 7.5 cm, where the bumper's own is
# 15.5. Over the faces' guides a bumper's height changes 10 cm round the corner.
FRONT_BUMPER_VIEW = ('round', 0.63, 1.84, 0.075, 1)
REAR_BUMPER_VIEW = ('round', 0.63, 2.43, 0.075, -1)
# The view the boot lid is seen in: from behind and above, 45 degrees down, which takes its top and the lip that
# goes down the rear face to the tail lamps. Its 2D is (x, up the tipped plane: 0.707 (y + z)).
BOOT_VIEW = ('tilt', 45, 90)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). A seam runs on a little past the seams it meets, so that
# they cross, but not off the surface it lies on: its height is taken from the source at every point.
MEASURED = {
    # The seams on this source are faint: its shut lines are 0.05-0.3 mm deep after smoothing, under what
    # blender/seams.py tells from noise on one line. They were followed as that script does, with the short waves
    # averaged over the car's two sides and 1.5 cm along the seam first, and checked against maps.
    #
    # The front door's shut lines, from below the sill's line up. The front one ends on the shoulder at the foot
    # of the A-pillar, at (x, y, z) = (0.781, 0.326, 0.496), where the wing's rear edge ('pillar_foot') and the
    # pillar's outer edge ('gutter') start: the three panels there meet in one point. (The wing's edge first met
    # this line at y = 0.30 and ran a centimetre beside it up to here, which left the roof's panel a sliver
    # between the two, 4 cm long, that did not close.) The rear one runs on up the middle of the B-pillar, a
    # flat band 9.4 cm wide with no line in it (PLACED above y = 0.36: the band's middle).
    'door_front': ('side', [(0.470, -0.30), (0.475, -0.27), (0.479, -0.24), (0.484, -0.20), (0.489, -0.16),
                            (0.4935, -0.12), (0.4985, -0.08), (0.504, -0.04), (0.510, 0.0), (0.510, 0.04),
                            (0.5085, 0.08), (0.5135, 0.12), (0.513, 0.16), (0.512, 0.20), (0.5075, 0.24),
                            (0.503, 0.28), (0.501, 0.30), (0.4975, 0.32), (0.4965, 0.326)]),
    'door_mid': ('side', [(-0.393, -0.30), (-0.393, -0.24), (-0.388, -0.20), (-0.387, -0.16), (-0.3855, -0.12),
                          (-0.3825, -0.08), (-0.3795, -0.04), (-0.3795, 0.0), (-0.3745, 0.04), (-0.374, 0.08),
                          (-0.374, 0.12), (-0.375, 0.16), (-0.3745, 0.20), (-0.378, 0.24), (-0.383, 0.28),
                          (-0.392, 0.32), (-0.401, 0.36), (-0.405, 0.42), (-0.405, 0.60), (-0.405, 0.80)]),
    # The line along the sill under the doors, 0.5-2 mm deep, from arch to arch.
    'sill': ('side', [(-1.12, -0.262), (-1.06, -0.262), (-1.0, -0.258), (-0.88, -0.258), (-0.76, -0.2575),
                      (-0.64, -0.2565), (-0.58, -0.266), (-0.46, -0.2655), (-0.34, -0.2665), (-0.22, -0.266),
                      (-0.10, -0.266), (0.02, -0.2655), (0.14, -0.265), (0.26, -0.2645), (0.32, -0.2625),
                      (0.38, -0.271), (0.50, -0.271), (0.62, -0.2705), (0.68, -0.269), (0.70, -0.269)]),
    # The roof's edge, seen from above: from the A-pillar's foot up the pillar's outer edge, along the roof and
    # down the C-pillar's. No trough: the roof and the pillars end on a brink over the doors' frames, and this
    # line lies 4 mm inside the brink (the place the height drops fastest across it). It starts where the front
    # door's shut line ends, and between z = 0.44 and 0.38 it is evened out: the brink as found steps 12 mm in
    # there, beside the mirror's foot, and the door's and the pillar's edges ended 5 mm apart at the step. It
    # ends on the rear door frame's lower corner on the shoulder, (0.7655, 0.36, -1.579), where the line under
    # the frame ('dogleg') ends and the two lines across the C-pillar's foot start ('c_foot', 'c_shoulder'): the
    # door, the roof, the deck and the rear wing meet in that point.
    'gutter': ('top', [(x - 0.004, z) for x, z in [
        (0.785, 0.496), (0.783, 0.48), (0.7805, 0.46), (0.776, 0.44), (0.771, 0.42), (0.766, 0.40),
        (0.762, 0.38), (0.760, 0.36), (0.757, 0.34), (0.753, 0.32), (0.743, 0.30), (0.736, 0.28), (0.7305, 0.26),
        (0.725, 0.24), (0.7165, 0.22), (0.7085, 0.20), (0.7015, 0.18), (0.6945, 0.16), (0.6865, 0.14),
        (0.677, 0.12), (0.6705, 0.10), (0.666, 0.08), (0.6635, 0.06), (0.662, 0.04), (0.661, 0.02), (0.661, 0.0),
        (0.6595, -0.05), (0.6585, -0.15), (0.658, -0.25), (0.657, -0.35), (0.6575, -0.50), (0.657, -0.65),
        (0.658, -0.80), (0.6595, -0.95), (0.661, -1.05), (0.662, -1.10), (0.664, -1.15), (0.669, -1.20),
        (0.675, -1.25), (0.690, -1.30), (0.712, -1.35), (0.730, -1.40), (0.7435, -1.45), (0.7585, -1.50),
        (0.767, -1.54), (0.7695, -1.56), (0.7695, -1.579)]]),
    # The bonnet's side shut line, in the bonnet's own view: along the wing's top and down the nose to the
    # lamp's upper inner corner. Its first two points and its last run it on.
    'bonnet_edge': (BONNET_VIEW, [(-0.688, -0.13), (-0.685, -0.17), (-0.682, -0.21), (-0.680, -0.25), (-0.6745, -0.29), (-0.6725, -0.33),
                                  (-0.6675, -0.37), (-0.664, -0.41), (-0.663, -0.45), (-0.6585, -0.51),
                                  (-0.6535, -0.57), (-0.6495, -0.61), (-0.6445, -0.67), (-0.6395, -0.73),
                                  (-0.635, -0.77), (-0.631, -0.81), (-0.626, -0.85), (-0.6215, -0.89),
                                  (-0.6165, -0.93), (-0.612, -0.97), (-0.604, -1.01), (-0.598, -1.05),
                                  (-0.593, -1.09), (-0.588, -1.13), (-0.585, -1.17), (-0.5835, -1.21),
                                  (-0.5835, -1.24)]),
    # The bonnet's rear edge, seen from above, and where it sweeps back outside the cowl's vents towards the
    # A-pillar's foot. 0.1-0.3 mm deep in to x = 0.5; the sweep outside that is read off a map, 0.02 mm deep.
    'bonnet_rear': ('top', [(-0.02, 0.757), (0.02, 0.757), (0.14, 0.758), (0.26, 0.758), (0.32, 0.7485),
                            (0.38, 0.7385), (0.44, 0.734), (0.50, 0.727), (0.54, 0.706), (0.58, 0.685),
                            (0.62, 0.665), (0.66, 0.640), (0.70, 0.605), (0.72, 0.585), (0.74, 0.565),
                            (0.76, 0.545)]),
    # The same line on outwards: the wing's rear upper edge, over the shoulder to the end of the door's shut
    # line. In the wing's unrolled view, since it turns over the shoulder; read off the same map, but for its
    # first 3 cm, which are PLACED: on the map the line runs on to the flank at y = 0.30.
    'pillar_foot': (WING_VIEW, [(0.4965, 0.2964), (0.510, 0.2975), (0.525, 0.2982), (0.565, 0.3173), (0.605, 0.3399),
                                (0.64, 0.3642), (0.665, 0.39), (0.685, 0.41)]),
    # The upper edge of the car's front face, under the bonnet's lip and the wings' front ends: 3 mm above where
    # the second source's front face begins (y = 0.185), level across the car and round the corner.
    'face_top': (NOSE_VIEW, [(-0.02, 0.188), (0.02, 0.188), (0.20, 0.188), (0.41, 0.188), (0.55, 0.188),
                             (0.66, 0.188), (0.74, 0.188), (0.81, 0.188)]),
    # The wing's front edge on the flank, 6 mm behind the indicator's rear edge.
    'lamp_rear': (NOSE_VIEW, [(0.782, 0.21), (0.782, 0.10), (0.782, 0.0), (0.782, -0.08)]),
    # The grille's side, against the head lamp's surround.
    'grille_side': (NOSE_VIEW, [(0.4155, 0.21), (0.4155, 0.06), (0.4155, -0.08)]),
    # The gap along the front bumper's upper edge, its end towards the arch and its lower edge, where the
    # spoiler under it begins.
    'front_bumper_top': (NOSE_VIEW, [(-0.02, -0.051), (0.02, -0.051), (0.30, -0.0525), (0.65, -0.0525),
                                     (0.86, -0.0525), (1.0, -0.054), (1.04, -0.054)]),
    'front_bumper_end': (NOSE_VIEW, [(1.005, -0.03), (1.007, -0.07), (1.0095, -0.10), (1.013, -0.13),
                                     (1.011, -0.16), (0.996, -0.19), (0.9835, -0.22), (0.975, -0.26),
                                     (0.972, -0.32)]),
    'front_bumper_low': (NOSE_VIEW, [(-0.02, -0.2425), (0.02, -0.2425), (0.16, -0.242), (0.30, -0.2415),
                                     (0.44, -0.241), (0.58, -0.239), (0.65, -0.237), (0.72, -0.234),
                                     (0.79, -0.238), (0.86, -0.239), (0.93, -0.242), (1.02, -0.244)]),
    # The front edge of each bumper's top, where its face starts to roll over, in the bumper's own view: the
    # swept face ends there, and the top is laid on as two flat strips (see the bumpers' tops).
    'front_bumper_brink': (FRONT_BUMPER_VIEW, [(-0.02, -0.095), (0.5, -0.095), (1.06, -0.095)]),
    'rear_bumper_brink': (REAR_BUMPER_VIEW, [(-0.02, -0.079), (0.5, -0.079), (1.06, -0.079)]),
    # The wing's lower edge between the bumper's end and the arch. PLACED, not measured: the wing rolls in
    # under the car there, to y = -0.32, and this line lies where the roll begins, y = -0.26 to -0.28. In the
    # wing's unrolled view, level in it: seen from the side the same line meets the arch's lip at 40 degrees
    # there, and the two rims cross.
    'wing_low': (WING_VIEW, [(1.56, -0.200), (1.40, -0.200)]),
    # The arches' openings: the crest of the lip each wing ends on, from the front over the wheel and down to the
    # sill (blender/cast_wheel.py). Not run on: a point past the lip's end lies in the opening.
    'arch_front': ('side', [(1.435, -0.286), (1.427, -0.235), (1.415, -0.187), (1.401, -0.141),
                            (1.380, -0.098), (1.355, -0.058), (1.325, -0.023), (1.289, 0.006), (1.250, 0.029),
                            (1.210, 0.048), (1.167, 0.060), (1.125, 0.066), (1.082, 0.068), (1.040, 0.064),
                            (0.999, 0.057), (0.959, 0.043), (0.922, 0.025), (0.887, 0.001), (0.855, -0.026),
                            (0.826, -0.057), (0.802, -0.092), (0.778, -0.128), (0.756, -0.168), (0.731, -0.211),
                            (0.701, -0.261)]),
    # The front door's glass, all round: the foot of the step up to the frame. Its front edge is straight down
    # the A-pillar, as far as the mirror hides it (below y = 0.50).
    'door_glass': ('side', [(-0.3695, 0.45), (-0.3695, 0.65), (-0.366, 0.70), (-0.355, 0.714), (-0.33, 0.7215),
                            (-0.274, 0.7205), (-0.218, 0.717), (-0.162, 0.715), (-0.106, 0.715), (-0.05, 0.712),
                            (0.02, 0.710), (0.05, 0.705), (0.070, 0.695), (0.090, 0.68), (0.133, 0.63),
                            (0.176, 0.58), (0.219, 0.53), (0.262, 0.48), (0.305, 0.43), (0.335, 0.395),
                            (0.340, 0.384), (0.33, 0.3775), (0.30, 0.3765), (0.2, 0.3765), (0.02, 0.3765),
                            (-0.16, 0.376), (-0.28, 0.3755), (-0.34, 0.375), (-0.358, 0.379), (-0.366, 0.39),
                            (-0.3695, 0.41), (-0.3695, 0.45)], True),
    # The rear door's rear shut line, from the door's shoulder down and forwards along the arch to the sill; the
    # line along the shoulder that the door's upper part hangs back over (the frame with the fixed quarter
    # light reaches 39 cm further back than the skin under it), to the frame's rear lower corner.
    'door_rear': ('side', [(-1.1845, 0.38), (-1.1845, 0.31), (-1.188, 0.25), (-1.188, 0.16), (-1.188, 0.10),
                           (-1.186, 0.04), (-1.180, 0.01), (-1.168, -0.02), (-1.145, -0.05), (-1.122, -0.08),
                           (-1.107, -0.11), (-1.094, -0.14), (-1.084, -0.17), (-1.075, -0.20), (-1.068, -0.23),
                           (-1.062, -0.26), (-1.058, -0.29)]),
    'dogleg': ('side', [(-1.15, 0.3615), (-1.22, 0.3615), (-1.30, 0.361), (-1.38, 0.361), (-1.46, 0.362),
                        (-1.54, 0.36), (-1.579, 0.36)]),
    # The rear door's glass and the fixed quarter light behind it, each all round: the foot of the step up to
    # the frame. The quarter light's slanted rear edge is read off a map (followed, it came out 2-4 cm behind).
    'rear_glass': ('side', [(-0.4585, 0.50), (-0.4585, 0.63), (-0.458, 0.70), (-0.465, 0.725), (-0.49, 0.7375),
                            (-0.54, 0.7375), (-0.70, 0.7395), (-0.86, 0.7395), (-0.94, 0.7385), (-1.0, 0.733),
                            (-1.025, 0.722), (-1.0355, 0.70), (-1.044, 0.65), (-1.0615, 0.60), (-1.0765, 0.55),
                            (-1.0895, 0.50), (-1.1035, 0.45), (-1.1185, 0.40), (-1.117, 0.389), (-1.10, 0.3835),
                            (-1.02, 0.3855), (-0.94, 0.3855), (-0.86, 0.381), (-0.70, 0.38), (-0.54, 0.379),
                            (-0.48, 0.376), (-0.465, 0.381), (-0.46, 0.395), (-0.4585, 0.42), (-0.4585, 0.50)],
                   True),
    'tri_glass': ('side', [(-1.1895, 0.40), (-1.181, 0.44), (-1.1675, 0.48), (-1.158, 0.52), (-1.145, 0.56),
                           (-1.135, 0.60), (-1.125, 0.64), (-1.1115, 0.68), (-1.115, 0.692), (-1.14, 0.697),
                           (-1.20, 0.695), (-1.235, 0.688), (-1.265, 0.66), (-1.337, 0.56), (-1.409, 0.46),
                           (-1.445, 0.41), (-1.448, 0.393), (-1.435, 0.3865), (-1.39, 0.385), (-1.29, 0.3845),
                           (-1.22, 0.3845), (-1.195, 0.388), (-1.1895, 0.40)], True),
    # The windscreen's glass seen from the front, car (x, y): the inner of the lines its rubber shows. From the
    # middle of its upper edge out, round its upper corner and down its side to its lower corner; and its lower
    # edge from that corner back to the middle. The side is read off a map. The two end on the corner itself.
    'screen_upper': ('front', [(-0.02, 0.7505), (0.02, 0.7505), (0.18, 0.751), (0.34, 0.7505), (0.42, 0.747),
                               (0.50, 0.742), (0.56, 0.738), (0.59, 0.733), (0.607, 0.722), (0.617, 0.705),
                               (0.6225, 0.685), (0.6385, 0.635), (0.6545, 0.585), (0.6705, 0.535),
                               (0.6865, 0.485), (0.7025, 0.435), (0.708, 0.415), (0.7095, 0.398)]),
    'screen_lower': ('front', [(0.7095, 0.398), (0.706, 0.389), (0.69, 0.384), (0.66, 0.3825), (0.58, 0.387),
                               (0.50, 0.3925), (0.42, 0.393), (0.34, 0.396), (0.26, 0.3975), (0.18, 0.401),
                               (0.02, 0.4015), (-0.02, 0.4015)]),
    # The foot of the A-pillar, from the windscreen's lower corner (the point its two lines end on) out and
    # forwards to the wing's rear edge. PLACED, not measured: the source has no line between the cowl and the
    # pillar.
    'pillar_low': ('top', [(0.7095, 0.4636), (0.735, 0.515), (0.748, 0.55), (0.757, 0.575)]),
    # The rear screen's glass seen from above, car (x, z), as the windscreen's: its upper edge, corner and side
    # down to its lower corner, and its lower edge back to the middle.
    'backlight_upper': ('top', [(-0.02, -1.372), (0.02, -1.372), (0.10, -1.367), (0.18, -1.3635), (0.34, -1.363),
                                (0.42, -1.3535), (0.50, -1.349), (0.56, -1.352), (0.60, -1.37), (0.625, -1.40),
                                (0.6425, -1.45), (0.654, -1.50), (0.664, -1.55), (0.675, -1.60), (0.681, -1.65),
                                (0.681, -1.69), (0.678, -1.705)]),
    'backlight_lower': ('top', [(0.678, -1.705), (0.668, -1.713), (0.64, -1.715), (0.58, -1.7125), (0.50, -1.713),
                                (0.42, -1.7245), (0.34, -1.734), (0.26, -1.742), (0.18, -1.747), (0.10, -1.749),
                                (0.02, -1.75), (-0.02, -1.75)]),
    # The foot of the C-pillar, in two lines from the rear door frame's lower corner: 'c_foot' in across the
    # pillar's foot to the rear screen's lower corner, and 'c_shoulder' out over the shoulder to the roll onto
    # the deck, which it runs past. PLACED, not measured: the pillar runs into the rear wing without a line.
    'c_foot': ('top', [(0.7655, -1.579), (0.75, -1.5855), (0.73, -1.65), (0.71, -1.695), (0.685, -1.705)]),
    'c_shoulder': ('top', [(0.7655, -1.579), (0.797, -1.5655), (0.82, -1.556)]),
    # The boot lid's side shut line on the deck, 0.1-0.2 mm deep, run on backwards under the wing; and its front
    # edge. The front edge is PLACED, not measured: the source shows no line between the rear screen and the lid.
    'boot_side': ('top', [(0.690, -1.78), (0.6865, -1.85), (0.6875, -1.95), (0.6835, -2.05), (0.682, -2.15),
                          (0.682, -2.25), (0.680, -2.35), (0.678, -2.46)]),
    'boot_front': ('top', [(-0.02, -1.83), (0.30, -1.83), (0.50, -1.829), (0.62, -1.828), (0.72, -1.828)]),
    # The upper edge of the car's rear corner and of its flank: the line where the surface leans 45 degrees, on
    # the roll from the rear face and from the flank onto the deck. From inside the boot lid's side line out,
    # round the corner and forwards to the C-pillar's foot. No seam (PLACED): the rear wing turns onto the deck
    # in one piece, and this divides what is seen from the side from what is seen from above.
    'tail_top': (TAIL_VIEW, [(0.56, 0.2845), (0.62, 0.282), (0.68, 0.281), (0.74, 0.284), (0.78, 0.2865),
                             (0.86, 0.293), (0.94, 0.299), (1.02, 0.3045), (1.10, 0.308), (1.18, 0.3105),
                             (1.26, 0.3135), (1.34, 0.316), (1.42, 0.319), (1.506, 0.3265), (1.54, 0.329)]),
    # The boot lid's side shut line in the lid's own view, from ahead of its front edge back along the deck, over
    # the roll at its rear edge and down the rear face past the tail lamp's upper edge: the same line as
    # 'boot_side' and 'lid_side_rear', which the deck and the rear wing take. Followed on the deck and on the
    # rear face; between them (0.707 (y + z) from -1.33 to -1.51) the Turbo's wing hides it, and it runs straight.
    'lid_side': (BOOT_VIEW, [(0.690, -1.00), (0.6875, -1.06), (0.6865, -1.12), (0.684, -1.18), (0.683, -1.24),
                             (0.682, -1.30), (0.682, -1.33), (0.681, -1.40), (0.679, -1.47), (0.670, -1.50),
                             (0.664, -1.521), (0.6625, -1.541), (0.6605, -1.575), (0.658, -1.614), (0.660, -1.626),
                             (0.660, -1.66)]),
    # The boot lid's side shut line down the rear face, to the tail lamp's upper edge.
    'lid_side_rear': (TAIL_VIEW, [(0.672, 0.31), (0.664, 0.28), (0.6625, 0.26), (0.6605, 0.22), (0.658, 0.18),
                                  (0.660, 0.16), (0.660, 0.13)]),
    # The tail lamp: its upper edge (run on to the car's middle, where it is the boot lid's lower edge), its
    # inner edge and its outer edge on the corner.
    'tail_lamp_top': (TAIL_VIEW, [(-0.02, 0.1505), (0.33, 0.1505), (0.45, 0.1495), (0.57, 0.149), (0.65, 0.1505),
                                  (0.69, 0.148), (0.73, 0.148), (0.78, 0.148)]),
    'tail_lamp_inner': (TAIL_VIEW, [(0.314, 0.17), (0.314, 0.12), (0.311, 0.10), (0.3105, 0.06), (0.31, 0.0),
                                    (0.31, -0.06)]),
    'tail_lamp_outer': (TAIL_VIEW, [(0.7405, 0.17), (0.7405, 0.12), (0.744, 0.10), (0.747, 0.07), (0.75, 0.03),
                                    (0.7505, 0.0), (0.751, -0.03), (0.751, -0.07)]),
    # The tail lamp's lower edge, 6 mm above the foot of the roll under it: at the corner that is the bumper's
    # upper edge, towards the car's middle 2 cm over it.
    'tail_lamp_low': (TAIL_VIEW, [(0.28, -0.012), (0.32, -0.0155), (0.44, -0.0195), (0.56, -0.023), (0.68, -0.031),
                                  (0.72, -0.033), (0.79, -0.033)]),
    # The rear bumper: the gap along its upper edge, its end towards the arch and its lower edge (without the
    # cut-out over the exhaust).
    'rear_bumper_top': (TAIL_VIEW, [(-0.02, -0.0385), (0.30, -0.0385), (0.58, -0.0385), (0.79, -0.0395),
                                    (0.86, -0.0435), (0.93, -0.0435), (1.0, -0.0475), (1.04, -0.0475)]),
    'rear_bumper_end': (TAIL_VIEW, [(0.99, -0.02), (0.99, -0.07), (0.99, -0.10), (0.995, -0.13), (1.003, -0.16),
                                    (1.006, -0.19), (1.0, -0.22), (0.996, -0.30)]),
    # (The lower edge is measured in the bumper's own view: a line along the bumper's very edge takes its
    # depth from the bumper at one point and from what lies behind it at the next, and seen over another guide
    # than it was measured over, such a line steps back on itself round the corner.)
    'rear_bumper_low': (REAR_BUMPER_VIEW, [(-0.02, -0.2195), (0.38, -0.2195), (0.64, -0.2195), (0.70, -0.221),
                                           (0.76, -0.2245), (0.82, -0.2285), (0.88, -0.233), (0.94, -0.237),
                                           (1.0, -0.24), (1.05, -0.242)]),
    # The rear wing's lower edge between the bumper's end and the arch. PLACED, as the front wing's.
    'quarter_low': (TAIL_VIEW, [(0.96, -0.272), (1.30, -0.272)]),
    'arch_rear': ('side', [(-1.766, -0.251), (-1.738, -0.203), (-1.708, -0.162), (-1.682, -0.126),
                           (-1.655, -0.094), (-1.628, -0.065), (-1.597, -0.042), (-1.566, -0.022),
                           (-1.534, -0.006), (-1.49, 0.017), (-1.43, 0.025), (-1.37, 0.0195), (-1.328, 0.015),
                           (-1.293, 0.006), (-1.259, -0.008), (-1.226, -0.026), (-1.195, -0.049),
                           (-1.168, -0.077), (-1.143, -0.109), (-1.123, -0.145), (-1.108, -0.184),
                           (-1.096, -0.226), (-1.086, -0.271)]),
    # The sill's lower edge, 15 mm above the body's (PLACED: it is rolled in under the car), and its ends at
    # the arches.
    'sill_low': ('side', [(0.72, -0.35), (-1.10, -0.35)]),
    'sill_end_front': ('side', [(0.665, -0.25), (0.655, -0.30), (0.645, -0.36)]),
    'sill_end_rear': ('side', [(-1.040, -0.25), (-1.035, -0.36)]),
    # The head lamp's round lens in its square surround, seen from the front (x, y): a circle of 104 mm round
    # (0.544, 0.0605), read off a map of the front; it ends 9 mm above the bumper.
    'headlamp': (NOSE_VIEW, [(0.6480, 0.0605), (0.6417, 0.0961), (0.6237, 0.1273), (0.5960, 0.1506), (0.5621,
                             0.1629), (0.5259, 0.1629), (0.4920, 0.1506), (0.4643, 0.1273), (0.4463, 0.0961),
                             (0.4400, 0.0605), (0.4463, 0.0249), (0.4643, -0.0063), (0.4920, -0.0296), (0.5259,
                             -0.0419), (0.5621, -0.0419), (0.5960, -0.0296), (0.6237, -0.0063), (0.6417, 0.0249),
                             (0.6480, 0.0605)], True),
    # The indicator on the corner, all round: from beside the head lamp's surround round the corner onto the
    # flank, and from the bonnet's lip down to the bumper (it runs on 2 cm behind the bumper).
    'indicator': (NOSE_VIEW, [(0.664, 0.06), (0.664, 0.170), (0.670, 0.181), (0.69, 0.183), (0.75, 0.183),
                              (0.768, 0.180), (0.775, 0.168), (0.776, 0.06), (0.776, -0.036), (0.772, -0.044),
                              (0.76, -0.046), (0.68, -0.046), (0.668, -0.044), (0.664, -0.036), (0.664, 0.06)],
                  True),
    # The door mirror's outline seen from the front, car (x, y): where rays from the front meet it, 2 mm inside
    # (blender/cast_outline.py).
    'mirror_rim': ('front', [(0.962, 0.400), (0.962, 0.427), (0.958, 0.455), (0.938, 0.476), (0.908, 0.480),
                             (0.882, 0.474), (0.862, 0.474), (0.842, 0.473), (0.820, 0.472), (0.798, 0.464),
                             (0.781, 0.447), (0.762, 0.427), (0.762, 0.400), (0.762, 0.373), (0.778, 0.352),
                             (0.792, 0.330), (0.832, 0.348), (0.850, 0.354), (0.862, 0.358), (0.873, 0.357),
                             (0.885, 0.360), (0.902, 0.360), (0.921, 0.366), (0.949, 0.377), (0.962, 0.400)],
                   True),
    # The spoiler under the front bumper: its lower edge, 12 mm inside it, from the car's middle round the corner
    # to the bumper's end.
    'dam_low': (NOSE_VIEW, [(-0.02, -0.378), (0.1, -0.378), (0.4, -0.368), (0.6, -0.358), (0.7, -0.356),
                            (0.78, -0.354), (0.81, -0.335), (0.84, -0.308), (0.90, -0.290), (0.94, -0.280),
                            (1.0, -0.272)]),
}
# What a panel's surface is carried on under, as outlines: parts of their own later.
WITHOUT = {
    # The moulding along the flank, 8-10 mm proud and 3 cm high, from the front lamp to the tail: it droops
    # towards the front.
    'strip': ('side', [(-2.46, 0.153), (0.2, 0.150), (0.6, 0.140), (1.0, 0.130), (1.3, 0.110), (1.68, 0.075),
                       (1.68, 0.135), (1.3, 0.170), (1.0, 0.190), (0.6, 0.200), (0.2, 0.210), (-2.46, 0.213),
                       (-2.46, 0.153)]),
    # The front door's handle with its pocket.
    'handle_front': ('side', [(-0.345, 0.215), (-0.16, 0.215), (-0.16, 0.295), (-0.345, 0.295), (-0.345, 0.215)]),
    # The indicator repeater on the wing.
    'repeater': ('side', [(0.55, 0.085), (0.65, 0.085), (0.65, 0.138), (0.55, 0.138), (0.55, 0.085)]),
    # The row of slots along the top of the spoiler under the front bumper, in the front face's view: holes
    # right through, and parts of their own later.
    'slots': (NOSE_VIEW, [(-0.02, -0.292), (0.60, -0.292), (0.60, -0.247), (-0.02, -0.247), (-0.02, -0.292)]),
    # The cut-out in the rear bumper's lower edge over the exhaust, in the rear face's view: the bumper is cast
    # across it.
    'exhaust_notch': (TAIL_VIEW, [(0.39, -0.26), (0.64, -0.26), (0.64, -0.15), (0.39, -0.15), (0.39, -0.26)]),
    # The rear door's handle.
    'handle_rear': ('side', [(-1.16, 0.215), (-0.98, 0.215), (-0.98, 0.295), (-1.16, 0.295), (-1.16, 0.215)]),
    # The wing on the boot lid with the block under its middle, seen from above, car (x, z): the Turbo's, a part
    # of its own. The lid is cast on under it as it runs ahead of it.
    'wing_top': ('top', [(-0.02, -2.15), (0.17, -2.15), (0.17, -2.25), (0.58, -2.25), (0.62, -2.28), (0.68, -2.31),
                         (0.76, -2.32), (0.76, -2.50), (-0.02, -2.50), (-0.02, -2.15)]),
    # The same wing in the boot lid's view: all of the lid that the wing hides from behind and above, from 2 cm
    # ahead of the wing's front edge to under its rear edge, across the whole car. The wing's front edge sweeps
    # back towards its ends (z = -2.265 in to x = 0.58, -2.325 at 0.68), and both outlines follow it.
    'wing_tilt': (BOOT_VIEW, [(-0.02, -1.335), (0.56, -1.335), (0.60, -1.35), (0.64, -1.363), (0.68, -1.378),
                              (0.76, -1.40), (0.76, -1.515), (-0.02, -1.515), (-0.02, -1.335)]),
    # The block under the wing's middle and the notch under it, on the lid's lip, in the same view: the lid is
    # cast without them (see the lid).
    'boss': (BOOT_VIEW, [(-0.02, -1.50), (0.17, -1.50), (0.17, -1.68), (-0.02, -1.68), (-0.02, -1.50)]),
    # The door mirror, which stands on the door's shoulder in the front corner of its glass.
    'mirror': ('side', [(0.225, 0.335), (0.42, 0.335), (0.42, 0.505), (0.225, 0.505), (0.225, 0.335)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.
bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The windows' edges are straight or evenly curved on the car, and measured on the source they wander by
# millimetres, which a moulding laid along them shows (the user, 2026-12-04: uneven along the foot of the rear side
# windows and of the rear screen). Each is the smoothest line within 4 mm of its measured points (cast.py's
# seam(fair=)).
FAIR = dict.fromkeys(['door_glass', 'rear_glass', 'tri_glass', 'screen_upper', 'screen_lower', 'backlight_upper',
                      'backlight_lower'], 0.004)
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, fair=FAIR.get(name)) for name, line in MEASURED.items()}
seams.update({name: seam(source, view, points, corners=True) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
# The boot lid's lower edge runs across the notch in the middle of the lip, 2.5 cm deep, which the lid is cast
# without: there the line's depth is the lip's beside the notch.
edge = seams['tail_lamp_top']
edge[np.abs(edge[:, 0]) < 0.17, 1] = edge[np.abs(np.abs(edge[:, 0]) - 0.20).argmin(), 1]
# The rear bumper's lower edge runs across the cut-out over the exhaust, where the source has no bumper and the
# line lies 12 cm further in: there its depth is the edge's on either side of the cut-out.
edge = seams['rear_bumper_low']
across = np.abs(edge[:, 0])
notch, beside = (across > 0.39) & (across < 0.64), ((across <= 0.39) | (across >= 0.64)) & (across < 0.70)
order = np.argsort(across[beside])
edge[notch, 1] = np.interp(across[notch], across[beside][order], edge[beside, 1][order])

def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from the front and above: its left half, from the middle of its rear edge out, forwards along
# its shut line on the wing and down the nose, and back along the grille's upper edge.
made = panel(source, seams, 'body_bonnet', 'paint', BONNET_VIEW,
             ['bonnet_rear', 'bonnet_edge', '-face_top', [(0.0, -1.26), (0.0, -0.24)]], mirror=True, limit=1000,
             picture=picture('bonnet'))
# A front door from the sill's line to the roof's edge, seen from the side: its skin and the frame round its
# window, with the glass in the window's opening, in the same part.
made += panel(source, seams, 'body_door_front', 'paint', 'side', ['sill', 'door_front', 'gutter', '-door_mid'],
              pair=True, without=['strip', 'handle_front', 'mirror'], openings=[['door_glass']], limit=900,
              picture=picture('door_front'))
made += panel(source, seams, 'body_door_front', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=100)
# A front wing turns from the flank over its shoulder onto the top, where the bonnet's shut line is, and rolls
# down the nose to the lamp. It is unrolled round an axis inside it. It ends on the lip of the arch's opening,
# where its edge is rolled 25 mm in: this car has no flares.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_edge', 'face_top', 'lamp_rear', 'front_bumper_top',
               'front_bumper_end', 'wing_low', ('arch_front', 0.002, 0.025), '-sill'], pair=True,
              without=['strip', 'repeater'], limit=900, picture=picture('wing'))
# A rear door, as the front one: its skin from the sill's line to the shoulder, and over it the frame, which
# reaches back over the rear wing to the C-pillar, with the door's glass and the fixed quarter light.
made += panel(source, seams, 'body_door_rear', 'paint', 'side', ['sill', 'door_mid', 'gutter', '-dogleg', 'door_rear'],
              pair=True, without=['strip', 'handle_rear'], openings=[['rear_glass'], ['tri_glass']], limit=1000,
              picture=picture('door_rear'))
for glass in ('rear_glass', 'tri_glass'):
    made += panel(source, seams, 'body_door_rear', 'glass', 'side', [glass], pair=True, rolled=False, order=3,
                  limit=80)
# The windscreen, seen from the front: its left half, mirrored. Like every glass it is one even sheet (a
# polynomial of order 3).
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_upper', 'screen_lower', [(0.0, 0.37), (0.0, 0.78)]], mirror=True, rolled=False, order=3,
              limit=200)
# The roof with the pillars' faces, seen from above: its left half, from the middle of the rear screen's upper
# edge forwards to the windscreen, round the screen's corner and down its side, across the A-pillar's foot to
# the wing, back up the pillar's outer edge, along the roof's edge over the doors, down the C-pillar's outer
# edge to its foot, across that and up round the rear screen.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.40), (0.0, 0.30)], 'screen_upper', 'pillar_low', '-pillar_foot', 'gutter', 'c_foot',
               '-backlight_upper'], mirror=True, tolerance=0.002, limit=1300, picture=picture('roof'))
# The rear screen, seen from above (it leans 43 degrees).
made += panel(source, seams, 'body_backlight', 'glass', 'top',
              ['backlight_upper', 'backlight_lower', [(0.0, -1.78), (0.0, -1.34)]], mirror=True, rolled=False,
              order=3, limit=200)
# The cowl between the bonnet and the windscreen, seen from above: its left half.
made += panel(source, seams, 'body_cowl', 'paint', 'top',
              ['bonnet_rear', '-pillar_low', 'screen_lower', [(0.0, 0.60), (0.0, 0.78)]], mirror=True, limit=300,
              picture=picture('cowl'))
# The deck round the boot lid, seen from above: its left half, the strip between the rear screen and the lid
# and the rear wing's top from the C-pillar's foot to the tail, out to where it rolls over to the flank.
made += panel(source, seams, 'body_deck', 'paint', 'top',
              [[(0.0, -1.86), (0.0, -1.72)], '-backlight_lower', '-c_foot', 'c_shoulder', '-tail_top', '-boot_side',
               '-boot_front'], mirror=True, without=['wing_top'], limit=700, picture=picture('deck'))
# The boot lid, seen from behind and above: its left half, one part from its front edge on the deck over the roll
# at its rear edge and down the rear face to the tail lamps (asked for 2026-12-03: as two parts it showed a gap
# along the roll). The Turbo's wing lies on the roll and hides a band of the lid 17 cm wide right across: under
# it the lid is carried on straight, from the deck ahead of the wing to the lip under it.
#
# Under the wing's middle the lip has a block, up to 4 cm proud, with a notch 2.5 cm deep under it, 31 cm wide in
# all. They lie on the middle line, so a half panel has the lip on one side of them only, and the surface run on
# under them from there met the roll in a crease; cast with them, the lip had a crumpled boss; swept across the
# car as one section, the lid's ends stood a centimetre off the rear wings' (its top is crowned and the rear end
# bowed, and one section cannot follow both). So where the block and the notch are, the lid is measured on the
# lip just beside them instead (x = 0.185): the lip runs straight across the car there within a millimetre.


class Beside:
    """The source, measured beside a detail where the detail is: inside `ring` in `view`, at the first
    coordinate `at`."""

    def __init__(self, source, view, ring, at):
        self.source, self.view, self.ring, self.at = source, view, np.asarray(ring, float), at

    def mean_height(self, view, uv, side=1):
        uv = np.array(uv, float)
        if view == self.view:
            uv[inside(self.ring, uv), 0] = self.at
        return self.source.mean_height(view, uv, side)

    def __getattr__(self, name):
        return getattr(self.source, name)


made += panel(Beside(source, BOOT_VIEW, WITHOUT['boss'][1], 0.185), seams, 'body_bootlid', 'paint', BOOT_VIEW,
              ['boot_front', 'lid_side', '-tail_lamp_top', [(0.0, -1.68), (0.0, -0.99)]], mirror=True,
              without=['wing_tilt'], limit=500, picture=picture('bootlid'))
# A rear wing, unrolled round the rear corner: the flank from the rear door back, round the corner and onto the
# rear face as far as the boot lid's side line, from the roll onto the deck down to the lip of the arch, the
# bumper and the tail lamp.
made += panel(source, seams, 'body_quarter', 'paint', TAIL_VIEW,
              ['-door_rear', 'dogleg', 'c_shoulder', '-tail_top', 'lid_side_rear', 'tail_lamp_top', 'tail_lamp_outer',
               'rear_bumper_top', 'rear_bumper_end', 'quarter_low', ('arch_rear', 0.002, 0.025)], pair=True,
              without=['strip'], limit=900, picture=picture('quarter'))
# A sill, seen from the side: from the sill's line down to 15 mm above the body's lower edge, between the
# arches. One section swept along the car.
made += panel(source, seams, 'body_sill', 'paint', 'side',
              ['sill', 'sill_end_front', 'sill_low', '-sill_end_rear'], pair=True, swept='curved', limit=200)
# The bumpers' faces, each unrolled round its corners: its left half, one section swept from the car's middle
# round the corner to the arch, from the front edge of the bumper's top down. The source's bumpers are lumpy
# along their length, 2 to 4 mm over 3 to 8 cm, and a sweep that follows its path within 2 cm takes the lumps
# with it: here the path is smoothed over 6 cm (even), in a view whose guide follows the bumper closely enough
# for that not to cut its corner. A bumper stands proud of the panels round it, so it is not brought together
# with them (joins=False), and nor are the front face and the panel between the tail lamps, which lie back
# from them.
made += panel(source, seams, 'body_bumper_front', 'black', FRONT_BUMPER_VIEW,
              ['front_bumper_brink', 'front_bumper_end', '-front_bumper_low', [(0.0, -0.27), (0.0, -0.07)]],
              mirror=True, swept='path', even=0.06, joins=False, limit=600)
made += panel(source, seams, 'body_bumper_rear', 'black', REAR_BUMPER_VIEW,
              ['rear_bumper_brink', 'rear_bumper_end', '-rear_bumper_low', [(0.0, -0.25), (0.0, -0.06)]],
              mirror=True, swept='path', even=0.06, without=['exhaust_notch'], joins=False, limit=600)
# The spoiler under the front bumper, unrolled round the corner: its left half, black as the bumper.
made += panel(source, seams, 'body_spoiler', 'black', NOSE_VIEW,
              ['front_bumper_low', 'front_bumper_end', '-dam_low', [(0.0, -0.41), (0.0, -0.22)]], mirror=True,
              without=['slots'], joins=False, limit=400)
# The car's front face between the bonnet's lip, the wings and the bumper, unrolled round the corner, in two flat
# black pieces of one part. The grille is a box that stands 7 cm ahead of the lamps' surrounds, bars with gaps
# right through to a plate behind them: its field here is a plane at the bars' middle depth (the bars come
# later), with its edges under the bonnet's lip and beside the surrounds rolled 7 cm back as the box's walls. On
# either side the surround, with a hole for the round lamp, carried on under the indicator to the wing.
made += panel(source, seams, 'body_grille', 'black', NOSE_VIEW,
              [[(0.0, -0.08), (0.0, 0.21)], '~face_top', '~grille_side', '-front_bumper_top'], mirror=True, order=1,
              sunk=0.07, joins=False, limit=40)
made += panel(source, seams, 'body_grille', 'black', NOSE_VIEW,
              ['face_top', 'lamp_rear', '-front_bumper_top', '-grille_side'], mirror=True, order=1,
              openings=[['headlamp']], without=['indicator'], sunk=0.03, joins=False, limit=120)
# The head lamp: one even lens (order 2) in its hole. The indicator stands proud on the corner: an even amber
# face with black sides down to the surround's face behind it.
made += panel(source, seams, 'headlight', 'lamp', NOSE_VIEW, ['headlamp'], pair=True, rolled=False, order=2,
              joins=False, limit=60)
made += panel(source, seams, 'blinker', 'amber', NOSE_VIEW, ['~indicator'], pair=True, order=2, sunk=0.04,
              trim='black', joins=False, limit=60)
# The panel between the tail lamps, seen from behind: one flat black surface, where the source has slats.
made += panel(source, seams, 'body_tail', 'black', 'rear',
              ['tail_lamp_top', 'tail_lamp_inner', '-rear_bumper_top', [(0.0, -0.06), (0.0, 0.17)]], mirror=True,
              order=1, joins=False, limit=40)
# The tail lamp, unrolled round the rear corner: one part in three colours, laid out as the Ljung's (red below,
# the indicator above on the corner and the reversing lamp above on the rear face). The source's lamp has a
# line across it at y = 0.065, where the parts meet here. Under the lens the lamp rolls in over the bumper: the
# lens ends above the roll, and an even black strip (order 2) closes the part down to the bumper's upper edge.
across, down = [(0.28, 0.065), (0.78, 0.065)], [(0.62, 0.17), (0.62, 0.05)]
for colour, round_it, even in (('tail', ['tail_lamp_inner', 'tail_lamp_low', '-tail_lamp_outer', across[::-1]], None),
                               ('amber', [across, 'tail_lamp_outer', '-tail_lamp_top', down], None),
                               ('reverse', [across, down[::-1], '-tail_lamp_top', 'tail_lamp_inner'], None),
                               ('black', ['tail_lamp_inner', 'rear_bumper_top', '-tail_lamp_outer', '-tail_lamp_low'], 2)):
    made += panel(source, seams, 'taillight', colour, TAIL_VIEW, round_it, pair=True, rolled=False, order=even,
                  joins=False, limit=80)
joined(made)

# The foot of the A-pillar (door, wing and roof), the windscreen's lower corner (cowl and roof) and the foot of the
# C-pillar (door, roof, deck and rear wing).
for point in ((0.781, 0.326, 0.496), (0.7095, 0.398, 0.4636), (0.7655, 0.36, -1.579)):
    met(made, point)

# The boot lid's points where the block and the notch are leave the source by design: marked as carried on under
# a detail, so that blender/cast_check.py measures them apart.
lid = bpy.data.objects['body_bootlid'].data
at = frame(BOOT_VIEW, 1)[1](np.array([v.co for v in lid.vertices]) * [1, 1, 1])[0]
over = inside(np.asarray(WITHOUT['boss'][1], float), np.abs(at) * [1, 0] + at * [0, 1])
marks = np.empty(len(lid.vertices), dtype=bool)
lid.attributes['bridged'].data.foreach_get('value', marks)
lid.attributes['bridged'].data.foreach_set('value', marks | over)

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


# The grille's bars, as the second source has them: a frame bar along its upper edge, seven bars under it and
# two uprights a side, laid on the grille's flat field. Not cast: bars 13 mm high with gaps right through between
# them are a part each, not a surface. Each is laid as its left half and mirrored, so that the halves are the same.
face = rested([bpy.data.objects['body_grille']])
PROUD = 0.032  # the field lies at the bars' middle depth: their faces are 32 mm ahead of it
BARS = [((0.0, 0.176), (0.408, 0.176), 0.010)] + [((0.0, y), (0.408, y), 0.0065) for y in 0.142 - 0.0273 * np.arange(7)]
BARS += [((x, -0.045), (x, 0.170), 0.005) for x in (0.165, 0.290, 0.403)]
for start, end, half_width in BARS:
    points, faces, _ = laid(face, 'front', [start, end], (-half_width, half_width), PROUD, half=start[0] == 0)
    put('body_grille', 'dark', points, faces)
    put('body_grille', 'dark', points * [-1, 1, 1], [f[::-1] for f in faces])


def strip_y(z):
    """The middle of the moulding along the flank at z: level over the doors and the rear wing, drooping
    towards the front lamp."""
    return float(np.interp(z, [-2.5, 0.0, 0.2, 0.6, 1.0, 1.3, 1.5, 1.63], [0.183, 0.183, 0.18, 0.17, 0.16, 0.14, 0.125, 0.115]))


# The moulding along the flank, from the front lamp to the tail: 28 mm high and 9 mm proud on the source, in a
# piece for each panel it crosses, 4 mm short of the doors' seams. And a door handle on each door: one bar where
# the source's handle stands 15 mm proud of the door.
for side, tag in ((1, '_L'), (-1, '_R')):
    for name, front, rear in (('body_wing', 1.625, 0.516), ('body_door_front', 0.506, -0.371),
                              ('body_door_rear', -0.379, -1.183), ('body_quarter', -1.192, -2.37)):
        path = [(z, strip_y(z)) for z in np.linspace(front, rear, max(2, int((front - rear) / 0.15) + 1))]
        put(name + tag, 'black', *laid(tree, 'side', path, (-0.014, 0.014), 0.009, side))
    for name, front, rear in (('body_door_front', -0.185, -0.32), ('body_door_rear', -1.005, -1.133)):
        put(name + tag, 'black', *laid(tree, 'side', [(front, 0.256), (rear, 0.256)], (-0.014, 0.014), 0.018, side))


def across_car(name, view, line):
    """A moulding round a glass across the car: laid along the left half of its edge, from the car's middle and
    back to it, and mirrored, so that the two halves are the same."""
    line = np.array([p for p in line if p[0] > 1e-6])
    points, faces, _ = laid(tree, view, np.vstack([(0.0, line[0][1]), line, (0.0, line[-1][1])]), *MOULDING, half=True,
                            level=0.006)
    put(name, 'black', points, faces)
    put(name, 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
    return [(points, faces), (points * [-1, 1, 1], [f[::-1] for f in faces])]


# The mouldings round the windows: a black band 18 mm wide over each glass's edge, against the panel beside the
# glass and level with it (laid()'s `level`: a moulding is anchored on the sheet metal), with its foot 7 or 8 mm
# on under that panel. (It lay on the panels, from 3 mm outside the glass and 4 mm proud of both.)
MOULDING, SIDE = ((-0.018, 0.007), 0.0), ((-0.018, 0.008), 0.0)
flat = {view: frame(view, 1)[1] for view in ('front', 'top', 'side')}
round_screen = across_car('body_screen', 'front', np.vstack([flat['front'](seams['screen_upper'])[0],
                                                             flat['front'](seams['screen_lower'])[0][1:]]))
# The wipers (asked for 2026-12-04; the source has none): a blade each, parked along the windscreen's foot and
# pointing the same way, as the Henry 1800's. Plain bars laid on the glass and on the moulding along its foot,
# from 12 mm over the glass's lower edge at the pivot to 28 mm at the tip.
foot = rested(dict.fromkeys(o for o in made if o.name.startswith('body')), round_screen)
lower = flat['front'](seams['screen_lower'])[0]
lower = lower[np.argsort(lower[:, 0])]
for pivot, tip in ((0.52, 0.16), (-0.06, -0.42)):
    ends = [(x, np.interp(abs(x), lower[:, 0], lower[:, 1]) + up) for x, up in ((pivot, 0.012), (tip, 0.028))]
    put('body_screen', 'black', *laid(foot, 'front', ends, (-0.008, 0.008), 0.012))
across_car('body_backlight', 'top', np.vstack([flat['top'](seams['backlight_upper'])[0],
                                               flat['top'](seams['backlight_lower'])[0][1:]]))
for side, tag in ((1, '_L'), (-1, '_R')):
    put('body_door_front' + tag, 'black', *laid(tree, 'side', flat['side'](seams['door_glass'])[0], *SIDE, side, closed=True,
                                                level=0.010))
    for glass in ('rear_glass', 'tri_glass'):
        put('body_door_rear' + tag, 'black', *laid(tree, 'side', flat['side'](seams[glass])[0], *SIDE, side, closed=True,
                                                   level=0.010))

# The door mirrors, loose parts as in the game, measured on the source as sections along the mirror, from the
# door outwards (as the Ljung's). A section is the housing's front face seen from the front, its flat top and
# bottom, and behind it the frame with the glass sunk in it, seen from behind; the sections are as high as the
# housing at their x. The foot it stands on is a short rod from the door's shoulder into the housing.
outline = np.array(MEASURED['mirror_rim'][1])
FRAME, LEDGE = 0.012, 0.003


def mirror_section(x, glazed):
    # The housing's height at x: where rays from the front and from behind both meet it (z = 0.2 to 0.45). The
    # outline's own height there takes in the foot under the housing's inner end.
    ys = np.arange(outline[:, 1].min(), outline[:, 1].max(), 0.002)
    at = np.column_stack([np.full(len(ys), x), ys])
    faces = np.column_stack([source.mean_height('front', at, 1), -source.mean_height('rear', at, 1)])
    there = ys[((faces > 0.2) & (faces < 0.45)).all(axis=1)]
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
stations = [(0.800, False), (0.812, False), (0.815, True), (0.84, True), (0.87, True), (0.90, True), (0.930, True),
            (0.933, False), (0.945, False), (0.955, False)]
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
    put('mirror' + tag, 'black', *rod(blender((side * 0.745, 0.375, 0.31))[0], blender((side * 0.815, 0.385, 0.31))[0],
                                      0.018, 8))

# The Turbo's wing (the GL's body shape leaves it off): a lip spoiler that lies on the boot lid's rear edge, a
# wedge from its front edge on the lid up to a rear face 25 mm high, with a block under its middle down the
# lid's lip. Its section (z, y) is the source's at x = 0.3, the same out to x = 0.62 and drawn in towards the
# tip at 0.735 as the source's is at 0.70. Black rubber.
WEDGE = np.array([(-2.264, 0.326), (-2.272, 0.353), (-2.475, 0.382), (-2.479, 0.358), (-2.40, 0.333), (-2.33, 0.318)])
TIP = np.array([(-2.335, 0.318), (-2.337, 0.348), (-2.418, 0.362), (-2.42, 0.345), (-2.39, 0.330), (-2.36, 0.316)])
rings = []
for x, section in ((0.0, WEDGE), (0.62, WEDGE), (0.70, TIP), (0.735, TIP.mean(axis=0) + 0.4 * (TIP - TIP.mean(axis=0)))):
    rings.append([(x, y, z) for z, y in section])
rings = [[(-x, y, z) for x, y, z in ring] for ring in rings[:0:-1]] + rings
points, bands, ends = skinned(blender(np.array(rings).reshape(-1, 3)).reshape(len(rings), -1, 3))
put('wing', 'black', points, [f for band in bands for f in band] + ends)
cuboid('wing', 'black', (-0.155, 0.155), (0.22, 0.36), (-2.455, -2.40))

# The number plates, loose parts as in the game: blank, on the front bumper's face and on the panel between the
# tail lamps.
cuboid('plate_front', 'plate', (-0.26, 0.26), (-0.215, -0.105), (1.93, 1.966))
cuboid('plate_rear', 'plate', (-0.26, 0.26), (0.005, 0.115), (-2.456, -2.42))

# The wheel: the left front one, as the game takes it, measured on the source's. Its middle and radius are the
# circle its tread lies on (0.295-0.299 m from this middle all round; blender/cast_wheel.py's circle through the
# tyre's lower edge alone came out 2 cm too high and too large) and its width the tyre's on the source. The tyre
# is its section (radius, x) turned round the axle, from bead to bead. The rim is built further down by
# blender/rim.py. REAR is the rear wheel's middle.
WHEEL, REAR, BEAD = (0.7145, -0.2545, 1.0725), (0.711, -0.2545, -1.404), 0.195
TYRE = [(BEAD, 0.664, 'rubber'), (0.25, 0.616, 'rubber'), (0.285, 0.625, 'rubber'), (0.2965, 0.645, 'rubber'),
        (0.2965, 0.784, 'rubber'), (0.285, 0.804, 'rubber'), (0.25, 0.813, 'rubber'), (BEAD, 0.765, None)]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], 32))

# The car's underside, laid out for rear-wheel drive: none of it is on the source. A flat black floor 6 cm above
# the sills' lower edge (y = -0.35 as cast), with a tray up from the spoiler and a slope up to the rear bumper; over each wheel half
# a barrel 6 cm clear of the tyre, from a wall at |x| = 0.48 out to 0.83, which is inside the wings, closed at
# its ends (see below); under the
# floor an engine lengthwise with the gearbox behind it, a cross member, a propeller shaft to the differential
# on a live rear axle, lower arms, trailing arms, a fuel tank behind the axle, and the exhaust from the engine
# through a silencer under the floor and over the axle to a silencer behind the left rear wheel. Nothing hangs
# lower than LOWEST, just above the sills' lower edge, so none of it shows under the car from the side.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.29, -0.345, 0.355, 0.48, 0.83


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, 1.45), (WALL, FLOOR, 1.45), (WALL, FLOOR, -1.80), (-WALL, FLOOR, -1.80)])
plate([(-WALL, -0.36, 1.78), (WALL, -0.36, 1.78), (WALL, FLOOR, 1.45), (-WALL, FLOOR, 1.45)])  # up from the spoiler
plate([(-WALL, FLOOR, -1.80), (WALL, FLOOR, -1.80), (WALL, -0.34, -2.13), (-WALL, -0.34, -2.13)])
plate([(-0.70, -0.34, -2.13), (0.70, -0.34, -2.13), (0.70, -0.225, -2.42), (-0.70, -0.225, -2.42)])  # to the bumper


def wall(side, z, wheel_z, outer):
    """A wall across the end of a wheel house, facing the wheel: from the house's inner wall out to the inside of
    the body there, `outer` as (x, y) up its outer edge."""
    points = blender([(side * WALL, -0.35, z)] + [(side * x, y, z) for x, y in outer] + [(side * WALL, -0.20, z)])
    behind = blender((side * 0.6, -0.27, z + np.sign(z - wheel_z)))[0]
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], behind))


# The wheel houses' barrels end level with the sills' lower edge, and the floor lay only between the houses'
# inner walls and under the doors: behind and ahead of each wheel one saw in under the car and through it (said
# 2026-12-03). A wall closes each end of a house, at the sills' ends inside the sill's section and at the car's
# ends inside the wing's lower edge; and the floor goes out to the wings' lower edges ahead of the front wheels
# and behind the rear ones.
SILL_END, WING_END = [(0.72, -0.35), (0.79, -0.30), (0.81, -0.27), (0.81, -0.20)], [(0.70, -0.35), (0.74, -0.275), (0.78, -0.24), (0.78, -0.20)]
for side in (1, -1):
    plate([(side * WALL, FLOOR, 0.668), (side * 0.74, FLOOR, 0.668), (side * 0.74, FLOOR, -1.043), (side * WALL, FLOOR, -1.043)])
    for z, wheel_z, outer in ((1.43, WHEEL[2], WING_END), (0.668, WHEEL[2], SILL_END), (-1.043, REAR[2], SILL_END),
                              (-1.76, REAR[2], WING_END)):
        wall(side, z, wheel_z, outer)
    plate([(side * WALL, FLOOR, 1.45), (side * 0.74, -0.272, 1.45), (side * 0.74, -0.272, 1.43), (side * WALL, FLOOR, 1.43)])
    plate([(side * WALL, -0.36, 1.78), (side * 0.70, -0.36, 1.78), (side * 0.74, -0.272, 1.45), (side * WALL, FLOOR, 1.45)])
    plate([(side * WALL, FLOOR, -1.76), (side * 0.67, -0.34, -1.76), (side * 0.67, -0.34, -1.80), (side * WALL, FLOOR, -1.80)])
    plate([(side * WALL, FLOOR, -1.80), (side * 0.67, -0.34, -1.80), (side * 0.67, -0.34, -2.13), (side * WALL, -0.34, -2.13)])
    # Behind the rear wheel the wing is cast down to where it starts to roll in under the car (y = -0.272); on
    # the source it rolls on down to y = -0.34. A plain painted skirt takes it there, 6 cm in, from the wheel
    # house's end to the bumper's.
    upper = seams['quarter_low'] * [side, 1, 1]
    skirt = np.vstack([upper, upper + [-0.06 * side, 0, -0.068]])
    quads = [(k, k + 1, len(upper) + k + 1, len(upper) + k) for k in range(len(upper) - 1)]
    put('body_quarter' + ('_L' if side > 0 else '_R'), 'paint', skirt, solid(skirt, quads, skirt.mean(axis=0) + [-0.3 * side, 0, 0.3]))
    for _, y, z in (WHEEL, REAR):
        turn = np.radians(np.linspace(-15, 195, 13))
        ring = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(ring[0] + ring[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.65, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.22, 0.22), (LOWEST, FLOOR), (1.05, 1.62)),  # engine
                           ('chrome', (-0.13, 0.13), (-0.34, FLOOR), (0.50, 1.05)),  # gearbox
                           ('dark', (-0.55, 0.55), (-0.335, FLOOR), (1.03, 1.10)),  # front cross member
                           ('dark', (0.20, 0.40), (LOWEST, FLOOR), (-0.60, -0.05)),  # middle silencer
                           ('dark', (-0.11, 0.11), (LOWEST, FLOOR), (-1.50, -1.30)),  # differential
                           ('dark', (-0.42, 0.30), (-0.34, FLOOR), (-2.05, -1.62))):  # fuel tank
    assert ys[0] >= LOWEST, (colour, ys)
    cuboid('body_floor', colour, xs, ys, zs, top=False)
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.32
RODS = [('chrome', 0.022, 8, (0.30, PIPE, 1.05), (0.30, PIPE, -0.05)),  # exhaust: down pipe to the middle silencer,
        ('chrome', 0.022, 8, (0.30, PIPE, -0.60), (0.36, PIPE, -1.20)),
        ('chrome', 0.022, 8, (0.36, PIPE, -1.20), (0.52, PIPE, -1.95)),  # and past the tank to the rear silencer
        ('dark', 0.03, 8, (0.0, -0.312, 0.50), (0.0, -0.312, -1.30)),  # the propeller shaft
        ('dark', 0.035, 8, (-0.63, -0.30, REAR[2]), (0.63, -0.30, REAR[2]))]  # the live rear axle
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.30, -0.32, 0.95), (side * 0.62, -0.31, 1.07)),  # front lower arm
             ('dark', 0.022, 6, (side * 0.52, -0.32, -0.95), (side * 0.56, -0.31, -1.38))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and the tail pipe, which
# comes out under the rear bumper on the left as the source's does, with a black bore.
EXHAUST = (0.55, -0.285)
cuboid('exhaust', 'dark', (0.44, 0.64), (-0.34, -0.265), (-2.25, -1.95))
for colour, radius, sides, start, end in (('chrome', 0.03, 10, -2.23, -2.53), ('black', 0.022, 10, -2.49, -2.532)):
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
    the depth evened out over 6 cm."""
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


top('body_bumper_front', FRONT_BUMPER_VIEW, [(-0.094, -0.101), (-0.086, -0.074), (-0.056, -0.058)], 1.02, 0.3)
top('body_bumper_rear', REAR_BUMPER_VIEW, [(-0.078, -0.086), (-0.069, -0.056), (-0.042, -0.044)], 1.005, -0.3)
# The second source's front face lies 2 to 6 cm behind the bumper's upper edge: a shelf closes the slot.
shelf('body_bumper_front', 'front_bumper_top', 1.45, 0.86, up=True, ahead=1.70)
shelf('body_bumper_front', 'front_bumper_low', 1.45, 0.86, view=FRONT_BUMPER_VIEW)  # in over the spoiler's upper edge


def cap(name, end, view, faces_z):
    """A bumper's end beside the wheel: a black wall from the end of its swept face in to x = 0.70, inside the
    body, facing the wheel (`faces_z` is the way along the car it faces). The bumper is a shell, and from behind
    the wheel one saw in at its end and out through its face."""
    line, at = brim(name, end, view)
    line = line[np.argsort(at[:, 1])]
    for side in (1, -1):
        outer = line * [side, 1, 1]
        points = np.vstack([outer, np.column_stack([np.full(len(line), side * 0.70), outer[:, 1:]])])
        quads = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, 'black', points, solid(points, quads, points.mean(axis=0) + (0, faces_z, 0)))


cap('body_bumper_front', 'front_bumper_end', FRONT_BUMPER_VIEW, -1)
cap('body_bumper_rear', 'rear_bumper_end', REAR_BUMPER_VIEW, 1)

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them; the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('exhaust', (EXHAUST[0], -0.29, -2.2)), ('mirror_L', (0.87, 0.41, 0.31)),
                     ('mirror_R', (-0.87, 0.41, 0.31))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# So have the lamps, the wing and the plates, which the game takes as loose parts too: a lamp glows on the side
# its origin lies on.
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'wing',
             'plate_front', 'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's on circles round the axle: its face at each radius, how much of
# each circle is spoke, and from that one spoke repeated, with the hub, the lip, the barrel and a plate behind.
# The source's rim has 5 spokes and shows a brake disc behind its windows.
rim(load(args[0]), 5, 'chrome', BEAD, TYRE[0][1] - WHEEL[0])
wheel = bpy.data.objects['wheel'].data
wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-WHEEL[0], *WHEEL[1:]), REAR, (-REAR[0], *REAR[1:])):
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
