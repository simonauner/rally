"""
Builds the Kaze 1.8 R as cast panels from its high-resolution source, into a new file: the whole car. Every panel
of the body, the glass, the rear bumper and the tail lamps are cast from the source along measured seams (see
blender/cast.py for the method, and blender/hoshi4wd/cast_body.py, the recipe this one is written after); the
front bumper is a model of its own (front_bumper()), and the
small details, the wing, the mirrors, the wheel and the underside are plain or sectioned shapes laid on or hung
under them, at the end of this file.

    blender -b --factory-startup -P blender/kaze18r/cast_body.py -- <source.blend> <out.blend> [--game]

Beside <source.blend> lies <source>-bumper.blend, a model of the front bumper alone, as it came. <source.blend> is
the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/hoshi4wd/hoshi4wd.blend source.blend 2.326 0.0008 0.3054 0.1687 set

The car had no model of its own before this one, so the last line sets the frame by hand (`set`; the Hoshi's
model is named only because the tool wants one). The scale gives the wheelbase 2.57 m; the shifts put the front
axle at z = 0.977 and the body's middle on x = 0. In that frame blender/cast_wheel.py finds the source's wheels at
z = 0.975 and -1.592, with their lowest points at y = -0.47. The model's wheels stand where the physics has them
(hubs at z = 0.977 and -1.593, y = -0.19, 0.30 m in radius), which is 2 cm lower. The car is 4.40 m long, 1.71 m
wide and 1.30 m high. The body's box in src/physics/params.ts and the body shape in
src/render/bodies/kaze18r.ts follow the model.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. Check the result with blender/cast_check.py and render it with
blender/cast_review.py. To move a seam, change its points here and build again: both panels along it follow.

With --game the car is also saved as kaze18r.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: change the car here.

How the seams were found is said at each. The source is textured, and its shut lines are grooves that are
followed in its height (blender/cast_follow.py); where a groove fades, or the paint ends against a window's black
frame, the line is read off the source's own colours drawn as maps (blender/cast_colours.py). What neither shows
is PLACED and says so.

What blender/cast_check.py still fails, and why each stays:
- the tail lamps' 'back' (12 mm): their lenses lie sunk under the body's overhang, as the source's do.
- body_bumper_rear's fit and back (3 mm) and its open edges at 'valance_end': it is cast from the mean of two unlike
  sides, and the swept valance leaves the source by up to 17 mm at its ends.
The front bumper, its lamps and its indicators are from a model of their own, so the check does not hold them to the
source.
- foglight's fit and back (3 mm median): it is laid 3 mm proud of the bumper over the source's lamp, whose lens
  lies level with the bumper inside a groove and a raised lip.
- body_hatch's fit and back: the source's knobs and rear wiper are cast away, and under the wing it follows the
  even sheet. body_quarter's open edges at 'cpillar_top' (PLACED, no rolled edge) and its fair line along
  'window_top' on the left. body_quarterlight's fit (14.5 mm at the window's tip): 'quarter_glass' is PLACED.
- body_screen's fit and its step against the pillar: the source's black band stands proud of the glass.
  body_sill_R's fit (2.9 mm): the source's two sides differ.
- the mirrors' fit and back: skins over ten sections each. The door's and the quarter's steps and gaps at the
  mirror's foot and at the corner where door, quarter and sill meet (5-9 mm): three panels end in one point.
"""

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
from fuel_fillers import fit_filler  # noqa: E402
from door_mirrors import fit_mirrors  # noqa: E402
from door_handles import fit_handles  # noqa: E402
from wipers import parked_wipers  # noqa: E402
from cast import (Source, banded, box, built, chained, collection, crossing, joined, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, sheet, skinned, solid, sunk, turned)
from outline import rounded_rect  # noqa: E402
from cast_part import delivered  # noqa: E402
from patch import frame, inside, load  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from rim import replace as rim  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402
import cast_lamp  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the shoulder and the top beside the bonnet are all seen within some 30 degrees.
WING_VIEW = ('wrap', 0.55, 0.0, 0.3)
# The views the car's ends are unrolled in, round a guide a few centimetres inside the bumpers: straight across the
# car, a quarter circle round the corner and straight along the side to the wheel arch.
FRONT_VIEW = ('round', 0.45, 1.70, 0.30, 1)
REAR_VIEW = ('round', 0.55, 2.38, 0.22, -1)
# A quarter panel is seen from the side, 30 degrees from above and 40 from behind: its flank, the pillar over it
# and its return round the rear corner all face that way.
QUARTER_VIEW = ('tilt', 30, 40)
# The hatch's painted part is seen from behind and 45 degrees from above: its top and its rear face.
BOOT_VIEW = ('tilt', 45, 90)

# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). Every seam is the mean of the source's two sides. "Followed"
# is blender/cast_follow.py along the groove, or the step ('rise'), in the source's height. "Read off the colours"
# is off a map of the source's texture in that view (blender/cast_colours.py): as the place the colour turns
# (blender/cast_colour_edge.py), or as a thin dark or light line (blender/cast_colour_line.py). "Sections" are the
# heights blender/cast_sections.py prints on lines across the seam.
MEASURED = {
    # The door's front shut line, in the wing's view, which sees it run on over the wing's shoulder. Its groove
    # is followed from the sill up to the belt; from there it is the dark line the texture draws along the
    # A-pillar's foot, read off the colours, to the windscreen's corner.
    'door_front': (WING_VIEW, [(0.4635, -0.27), (0.4635, -0.25), (0.4635, -0.23), (0.4635, -0.21), (0.4635, -0.194), (0.47, -0.178), (0.473, -0.162),
                               (0.4735, -0.146), (0.4765, -0.13), (0.479, -0.114), (0.4815, -0.098), (0.4815, -0.082),
                               (0.4835, -0.066), (0.486, -0.05), (0.487, -0.034), (0.4895, -0.018), (0.492, -0.002),
                               (0.4925, 0.014), (0.494, 0.03), (0.4955, 0.046), (0.4955, 0.062), (0.496, 0.078),
                               (0.496, 0.094), (0.496, 0.11), (0.496, 0.126), (0.496, 0.142), (0.4955, 0.158),
                               (0.4945, 0.17), (0.492, 0.18), (0.4915, 0.19), (0.49, 0.20), (0.486, 0.21),
                               (0.484, 0.22), (0.481, 0.23), (0.477, 0.24), (0.4725, 0.25), (0.467, 0.26),
                               (0.4605, 0.27), (0.4525, 0.28), (0.4445, 0.29), (0.4365, 0.30), (0.428, 0.309),
                               (0.42, 0.317), (0.41, 0.3205), (0.40, 0.3235), (0.39, 0.327), (0.38, 0.331),
                               (0.37, 0.3345), (0.36, 0.3385), (0.35, 0.3415), (0.34, 0.344), (0.33, 0.3475),
                               (0.32, 0.3495), (0.31, 0.3535), (0.30, 0.3565), (0.29, 0.358), (0.28, 0.3615),
                               (0.264, 0.3667)]),
    # The door's rear shut line: its groove followed from the sill up to y = 0.26, and over that, where the
    # groove fades, the dark line of the texture read off the colours, up to the belt.
    'door_rear': ('side', [(-0.78, -0.26), (-0.78, -0.24), (-0.78, -0.22), (-0.7805, -0.2), (-0.7895, -0.18),
                           (-0.8005, -0.16), (-0.8015, -0.14), (-0.803, -0.12), (-0.81, -0.1), (-0.8125, -0.08),
                           (-0.817, -0.06), (-0.8185, -0.04), (-0.8255, -0.02), (-0.828, 0.0), (-0.831, 0.02),
                           (-0.8345, 0.04), (-0.836, 0.06), (-0.8395, 0.08), (-0.8415, 0.1), (-0.842, 0.12),
                           (-0.8435, 0.14), (-0.8435, 0.16), (-0.8435, 0.18), (-0.8415, 0.2), (-0.841, 0.22),
                           (-0.839, 0.24), (-0.835, 0.26), (-0.832, 0.28), (-0.826, 0.30), (-0.822, 0.32),
                           (-0.817, 0.34), (-0.811, 0.36), (-0.803, 0.38), (-0.795, 0.40), (-0.789, 0.415)]),
    # The door's lower edge, the groove over the side skirt, followed between the arches and run on to the front
    # arch.
    'sill': ('side', [(-0.80, -0.244), (-0.78, -0.244), (-0.72, -0.244), (-0.66, -0.2435), (-0.6, -0.2425),
                      (-0.54, -0.2435), (-0.48, -0.244), (-0.42, -0.2455), (-0.36, -0.246), (-0.3, -0.246),
                      (-0.24, -0.2455), (-0.18, -0.2465), (-0.12, -0.2465), (-0.06, -0.2475), (0.0, -0.2485),
                      (0.06, -0.2485), (0.12, -0.249), (0.18, -0.249), (0.24, -0.2505), (0.3, -0.2505),
                      (0.36, -0.251), (0.42, -0.2525), (0.48, -0.2535), (0.553, -0.2545)]),
    # The bonnet's side, front and rear edges, seen from above. The side and the front are grooves, followed, as
    # is the rounded corner between them; the rear edge is the step up to the cowl ('rise'). The side's first
    # points turn out along the A-pillar's foot to the car's flank, off a finer map of that corner.
    'bonnet_side': ('top', [(0.765, 0.419), (0.75, 0.426), (0.7175, 0.4425), (0.698, 0.452), (0.691, 0.465),
                            (0.690, 0.48), (0.6925, 0.50), (0.695, 0.53), (0.6975, 0.56), (0.701, 0.6), (0.7005, 0.64), (0.7, 0.68), (0.7025, 0.72), (0.702, 0.76),
                            (0.7015, 0.8), (0.702, 0.84), (0.701, 0.88), (0.701, 0.92), (0.7005, 0.96), (0.7005, 1.0),
                            (0.7, 1.04), (0.6995, 1.08), (0.698, 1.12), (0.6955, 1.16), (0.6915, 1.2), (0.689, 1.24),
                            (0.684, 1.28), (0.68, 1.32), (0.676, 1.36), (0.672, 1.40), (0.665, 1.44), (0.655, 1.48),
                            (0.645, 1.50), (0.637, 1.512), (0.630, 1.524)]),
    'bonnet_rear': ('top', [(0.0, 0.644), (0.04, 0.6435), (0.08, 0.643), (0.12, 0.64), (0.16, 0.6365), (0.20, 0.6335),
                            (0.24, 0.629), (0.28, 0.6255), (0.32, 0.624), (0.36, 0.619), (0.40, 0.612), (0.44, 0.605),
                            (0.48, 0.597), (0.52, 0.586), (0.56, 0.5745), (0.60, 0.557), (0.64, 0.54), (0.68, 0.5065), (0.70, 0.487), (0.72, 0.467)]),
    'bonnet_front': ('top', [(0.0, 1.647), (0.04, 1.646), (0.08, 1.6445), (0.12, 1.641), (0.16, 1.638), (0.20, 1.634),
                             (0.24, 1.6295), (0.28, 1.621), (0.32, 1.611), (0.36, 1.6015), (0.40, 1.5935),
                             (0.44, 1.578), (0.48, 1.563), (0.52, 1.556), (0.56, 1.546), (0.60, 1.533), (0.62, 1.521),
                             (0.64, 1.509), (0.66, 1.497)]),
    # The seam between the front wing and the bumper, a groove followed in two runs: from the arch forward, and
    # up to the bonnet's front corner.
    'wing_bumper': ('side', [(1.209, 0.047), (1.215, 0.048), (1.24, 0.054), (1.26, 0.057), (1.28, 0.063), (1.30, 0.068),
                             (1.32, 0.073), (1.34, 0.078), (1.36, 0.083), (1.38, 0.089), (1.398, 0.100),
                             (1.402, 0.12), (1.407, 0.135), (1.412, 0.15), (1.415, 0.165), (1.417, 0.18),
                             (1.422, 0.195), (1.424, 0.21), (1.429, 0.225), (1.434, 0.24)]),
    # The front arch's opening, as blender/cast_wheel.py prints it: a point every 8 degrees over the wheel, run
    # on down to the sill behind it.
    'arch_front': ('side', [(1.308, -0.189), (1.306, -0.142), (1.297, -0.097), (1.281, -0.055), (1.261, -0.015),
                            (1.236, 0.021), (1.208, 0.053), (1.174, 0.079), (1.137, 0.098), (1.099, 0.111),
                            (1.061, 0.122), (1.023, 0.129), (0.984, 0.134), (0.946, 0.132), (0.907, 0.129),
                            (0.868, 0.121), (0.829, 0.110), (0.790, 0.094), (0.752, 0.073), (0.715, 0.046),
                            (0.682, 0.013), (0.655, -0.026), (0.632, -0.070), (0.616, -0.105), (0.600, -0.125),
                            (0.588, -0.15), (0.578, -0.20), (0.568, -0.23), (0.558, -0.250)]),
    # The belt: where the door's paint ends against its window's black frame, read off the colours on lines
    # across it, from the door's rear edge to the mirror's foot.
    'belt': ('side', [(-0.86, 0.4095), (-0.80, 0.4055), (-0.75, 0.4005), (-0.70, 0.3955), (-0.65, 0.3915),
                      (-0.60, 0.3885), (-0.55, 0.3855), (-0.50, 0.3815), (-0.45, 0.3785), (-0.40, 0.3755),
                      (-0.35, 0.3705), (-0.30, 0.3675), (-0.25, 0.3645), (-0.20, 0.3615), (-0.15, 0.3585),
                      (-0.10, 0.3535), (-0.05, 0.3495), (0.0, 0.3475), (0.05, 0.3435), (0.10, 0.3405),
                      (0.12, 0.3393)]),
    # The black sail the mirror stands on, at the window's front corner: its lower edge is the belt run on, read
    # off the colours; its rear edge up the front of the glass (its last two points) is PLACED, the mirror's foot
    # stands over it in the source. Its top is the A-pillar's edge, as 'window_top'.
    'sail_rear': ('side', [(0.13, 0.3387), (0.15, 0.3375), (0.20, 0.3335), (0.225, 0.332), (0.245, 0.385),
                           (0.262, 0.425)]),
    'sail_top': ('side', [(0.25, 0.4545), (0.20, 0.4845), (0.15, 0.5145), (0.13, 0.5265)]),
    # Where the paint begins again over the side windows' black frames, read off the colours: down the A-pillar,
    # along the roof's edge over the door and the quarter window, round the quarter window's rear tip and forward
    # along its lower edge to the door's.
    'window_top': ('side', [(0.12, 0.5325), (0.10, 0.5445), (0.05, 0.5705),
                            (0.0, 0.5975), (-0.05, 0.6225), (-0.10, 0.6465), (-0.15, 0.6705), (-0.20, 0.6915),
                            (-0.25, 0.7095), (-0.30, 0.7245), (-0.35, 0.7325), (-0.40, 0.7385), (-0.45, 0.7435),
                            (-0.50, 0.7465), (-0.55, 0.7485), (-0.60, 0.7505), (-0.65, 0.7505), (-0.70, 0.7505),
                            (-0.75, 0.7475), (-0.80, 0.7445), (-0.85, 0.7385), (-0.90, 0.7275), (-0.95, 0.7155),
                            (-1.00, 0.7015), (-1.05, 0.6845), (-1.10, 0.6685), (-1.15, 0.6505), (-1.20, 0.6315),
                            (-1.25, 0.6115), (-1.30, 0.5915), (-1.35, 0.5705), (-1.40, 0.5475), (-1.45, 0.5215),
                            (-1.4685, 0.505), (-1.4755, 0.495), (-1.4795, 0.485), (-1.4785, 0.475),
                            (-1.4715, 0.465), (-1.45, 0.4605), (-1.40, 0.4555), (-1.35, 0.4505), (-1.30, 0.4465),
                            (-1.25, 0.4425), (-1.20, 0.4385), (-1.15, 0.4345), (-1.10, 0.4285), (-1.05, 0.4265),
                            (-1.00, 0.4215), (-0.95, 0.4175), (-0.90, 0.4125), (-0.85, 0.4085), (-0.80, 0.4055),
                            (-0.77, 0.4025)]),
    # The light line the texture draws up the door's rear edge between the two windows, read off the colours,
    # from the belt to the roof.
    'door_post': ('side', [(-0.793, 0.385), (-0.796, 0.405), (-0.801, 0.42), (-0.806, 0.46), (-0.813, 0.50),
                           (-0.818, 0.54), (-0.824, 0.58), (-0.83, 0.62), (-0.834, 0.66), (-0.841, 0.70),
                           (-0.846, 0.73), (-0.849, 0.76)]),
    # The door's glass inside its black frame, all round, in two parts that share their ends. Its lower edge is
    # the step in the source's height, 1-2 cm over the belt, read off sections; the rest is 'window_top' and
    # 'door_post' moved in by the frame's width. The tip is its front corner, behind the mirror.
    'glass_tip': ('side', [(0.0846, 0.5188), (0.1346, 0.4888), (0.20, 0.4495), (0.215, 0.432), (0.19, 0.37),
                           (0.175, 0.357), (0.14, 0.358), (0.10, 0.3605)], True),
    'door_glass': ('side', [(0.10, 0.3605), (0.0, 0.3675), (-0.20, 0.3815), (-0.40, 0.3955), (-0.60, 0.4085),
                            (-0.752, 0.432), (-0.757, 0.455), (-0.777, 0.58), (-0.790, 0.719), (-0.75, 0.7225),
                            (-0.70, 0.7255), (-0.65, 0.7255), (-0.60, 0.7255), (-0.55, 0.7235), (-0.50, 0.7215),
                            (-0.45, 0.7185), (-0.40, 0.7135), (-0.35, 0.7075), (-0.307, 0.7005), (-0.26, 0.686),
                            (-0.213, 0.667), (-0.165, 0.645), (-0.115, 0.621), (-0.065, 0.597), (-0.0154, 0.5718),
                            (0.0346, 0.5448), (0.0846, 0.5188)], True),
    # The windscreen's surround: where the roof's paint ends at its upper edge, seen from above, and where the
    # pillar's begins at its side, seen from the front, both read off the colours.
    'screen_top': ('top', [(0.0, -0.1875), (0.1, -0.1895), (0.2, -0.1965), (0.3, -0.2035), (0.4, -0.2165), (0.45, -0.2235),
                           (0.5, -0.2335)]),
    'screen_side': ('front', [(0.512, 0.729), (0.5185, 0.72), (0.5425, 0.69), (0.5625, 0.66), (0.5785, 0.63),
                              (0.5955, 0.60), (0.6115, 0.57), (0.6255, 0.54), (0.6405, 0.51), (0.6535, 0.48),
                              (0.6675, 0.45), (0.6775, 0.42), (0.6875, 0.39)]),
    # The windscreen's glass inside the black band round it: the step in the source's height ('rise', followed),
    # 3 mm in from it. The last two points of the side are run on straight to the lower corner.
    'glass_top': ('front', [(0.0, 0.732), (0.05, 0.732), (0.1, 0.7315), (0.15, 0.7305), (0.2, 0.7295), (0.25, 0.726),
                            (0.3, 0.723), (0.35, 0.72), (0.4, 0.7145), (0.45, 0.708), (0.5, 0.7005), (0.52, 0.697)]),
    'glass_side': ('front', [(0.5025, 0.72), (0.5135, 0.69), (0.5245, 0.66), (0.5395, 0.63), (0.5555, 0.60),
                             (0.567, 0.57), (0.577, 0.54), (0.5885, 0.51), (0.598, 0.48), (0.608, 0.45), (0.619, 0.42),
                             (0.631, 0.39), (0.643, 0.36), (0.655, 0.33)]),
    # The hatch's upper edge, a groove followed across the roof and round its corner, and its sides down the
    # C-pillars to the tail: a groove followed where the height shows it, and the dark line of the texture read
    # off the colours where it does not.
    'hatch_top': ('top', [(0.0, -1.110), (0.1, -1.110), (0.2, -1.1095), (0.3, -1.109), (0.42, -1.107), (0.452, -1.1085),
                          (0.484, -1.11), (0.50, -1.113), (0.516, -1.1155), (0.528, -1.122), (0.535, -1.135)]),
    'hatch_side': ('top', [(0.537, -1.16), (0.552, -1.20), (0.5605, -1.24), (0.5685, -1.28), (0.5785, -1.32),
                           (0.588, -1.36), (0.5925, -1.40), (0.598, -1.44), (0.6045, -1.48), (0.6095, -1.52),
                           (0.6165, -1.56), (0.625, -1.60), (0.6265, -1.64), (0.627, -1.68), (0.626, -1.72),
                           (0.620, -1.76), (0.611, -1.80), (0.612, -1.86), (0.613, -1.90), (0.620, -1.97),
                           (0.6265, -2.04), (0.6265, -2.08), (0.6235, -2.12), (0.617, -2.16), (0.6125, -2.20),
                           (0.6105, -2.24), (0.615, -2.30)]),
    # The hatch's glass, read off the colours seen from above: its side from where it leaves the hatch's edge,
    # round its lower corner, and its lower edge to the middle.
    'hatch_glass': ('top', [(0.625, -1.77), (0.5745, -1.90), (0.5245, -1.95), (0.4285, -2.0), (0.40, -2.0075),
                            (0.36, -2.026), (0.32, -2.0375), (0.28, -2.0465), (0.24, -2.056), (0.20, -2.060),
                            (0.16, -2.066), (0.12, -2.0685), (0.08, -2.072), (0.04, -2.073), (0.0, -2.073)]),
    # The hatch's edge down the car's rear face to the lamps, and its lower edge between them: grooves, followed.
    'hatch_rear': ('rear', [(0.6255, 0.40), (0.6265, 0.36), (0.6265, 0.33)]),
    'hatch_low': (REAR_VIEW, [(0.0, 0.2635), (0.02, 0.2635), (0.04, 0.263), (0.08, 0.263), (0.12, 0.263), (0.16, 0.2625),
                              (0.172, 0.262)]),
    # The tail lamp's upper and lower edges, grooves followed from its rounded inner end out round the car's
    # corner.
    'lamp_top': (REAR_VIEW, [(0.172, 0.262), (0.176, 0.295), (0.19, 0.312), (0.21, 0.322), (0.24, 0.3255),
                             (0.28, 0.3255), (0.32, 0.327), (0.36, 0.3285), (0.40, 0.3295), (0.44, 0.3315),
                             (0.48, 0.3335), (0.52, 0.334), (0.56, 0.336), (0.60, 0.336), (0.64, 0.336), (0.68, 0.335)]),
    'lamp_low': (REAR_VIEW, [(0.172, 0.262), (0.176, 0.235), (0.19, 0.218), (0.21, 0.209), (0.24, 0.2065), (0.28, 0.206),
                             (0.40, 0.206), (0.52, 0.206), (0.64, 0.206), (0.72, 0.206), (0.76, 0.2065), (0.80, 0.207),
                             (0.84, 0.2065)]),
    # The quarter panel's rear edge, a groove followed in two runs: along the lamp's upper end, and down the
    # car's corner to the bumper.
    'quarter_rear': ('side', [(-2.32, 0.334), (-2.30, 0.333), (-2.28, 0.3285), (-2.26, 0.319), (-2.24, 0.3115),
                              (-2.22, 0.30), (-2.207, 0.282), (-2.20, 0.265), (-2.1965, 0.24), (-2.19, 0.215),
                              (-2.1785, 0.197), (-2.1765, 0.173), (-2.171, 0.149), (-2.1695, 0.125), (-2.169, 0.10)]),
    # The rear bumper's upper edge, the groove under the lamps and the hatch, followed across the car and round
    # the corner.
    'rear_bumper_top': (REAR_VIEW, [(0.0, 0.1085), (0.12, 0.108), (0.24, 0.1085), (0.48, 0.1085), (0.72, 0.1085),
                                    (0.76, 0.109), (0.80, 0.1095), (0.84, 0.109), (0.88, 0.108), (0.92, 0.105),
                                    (0.96, 0.104), (1.0, 0.1035), (1.04, 0.103), (1.08, 0.1035), (1.12, 0.1045),
                                    (1.16, 0.1055), (1.20, 0.1045), (1.24, 0.1035), (1.30, 0.1035)]),
    # The quarter panel's lower edge behind the door, the same groove as 'sill', followed to the rear arch.
    'sill_rear': ('side', [(-1.235, -0.2355), (-1.17, -0.236), (-1.12, -0.239), (-1.07, -0.2395),
                           (-1.02, -0.2405), (-0.97, -0.2405), (-0.92, -0.2415), (-0.87, -0.2425), (-0.82, -0.2435),
                           (-0.77, -0.244)]),
    # The rear arch's opening, as the front's.
    'arch_rear': ('side', [(-1.235, -0.210), (-1.237, -0.160), (-1.246, -0.111), (-1.262, -0.065), (-1.281, -0.021),
                           (-1.305, 0.020), (-1.337, 0.055), (-1.374, 0.083), (-1.414, 0.105), (-1.455, 0.121),
                           (-1.498, 0.131), (-1.540, 0.137), (-1.582, 0.140), (-1.624, 0.141), (-1.666, 0.137),
                           (-1.708, 0.128), (-1.749, 0.112), (-1.789, 0.093), (-1.828, 0.068), (-1.863, 0.037),
                           (-1.891, -0.001), (-1.916, -0.042), (-1.929, -0.088), (-1.942, -0.135), (-1.954, -0.185)]),
    # The quarter window's glass inside its frame, all round: PLACED inside 'window_top'.
    'quarter_glass': ('side', [(-0.868, 0.436), (-0.95, 0.4435), (-1.05, 0.4525), (-1.15, 0.4605), (-1.25, 0.4685),
                               (-1.35, 0.4765), (-1.40, 0.4815), (-1.43, 0.488), (-1.442, 0.497), (-1.435, 0.509),
                               (-1.40, 0.5315), (-1.35, 0.5545), (-1.30, 0.5755), (-1.25, 0.5955), (-1.20, 0.6155),
                               (-1.15, 0.6345), (-1.10, 0.6525), (-1.05, 0.6685), (-1.00, 0.6855), (-0.95, 0.6995),
                               (-0.90, 0.7115), (-0.887, 0.714), (-0.868, 0.436)], True),
    # The roof's ditch, a dark line read off the colours seen from above, from the windscreen's corner to the
    # hatch's.
    'ditch': ('top', [(0.497, -0.215), (0.493, -0.24), (0.484, -0.30), (0.478, -0.36), (0.473, -0.42), (0.471, -0.48),
                      (0.466, -0.54), (0.466, -0.6), (0.466, -0.66), (0.464, -0.72), (0.463, -0.78), (0.464, -0.84),
                      (0.462, -0.9), (0.462, -0.96), (0.46, -1.02), (0.461, -1.08), (0.461, -1.125)]),
    # The rear bumper's lower edge beside the valance, the step in the source's height ('rise').
    'rear_low': (REAR_VIEW, [(0.59, -0.2135), (0.62, -0.215), (0.80, -0.215), (0.84, -0.208), (0.87, -0.195)], True),
    # The number plate's recess in the rear bumper, the slit across the bumper under it and the valance under the
    # slit, all from sections of the heights in this view. 'valance_end' is PLACED, where the slit has faded out.
    'plate_recess': (REAR_VIEW, [(-0.01, 0.032), (0.325, 0.032), (0.335, 0.022), (0.335, -0.14)], True),
    'recess_low': (REAR_VIEW, [(0.345, -0.126), (-0.01, -0.126)]),
    'slit_top': (REAR_VIEW, [(0.0, -0.122), (0.42, -0.122), (0.50, -0.131), (0.57, -0.150)]),
    'valance_top': (REAR_VIEW, [(0.0, -0.148), (0.42, -0.148), (0.50, -0.154), (0.58, -0.158)]),
    'valance_end': (REAR_VIEW, [(0.553, -0.135), (0.565, -0.16), (0.60, -0.213), (0.607, -0.225)]),
    'valance_low': (REAR_VIEW, [(0.0, -0.203), (0.56, -0.203), (0.61, -0.218)]),
    # The front bumper's lower edge ('rise'): its own model's lies along it.
    'bumper_low': (FRONT_VIEW, [(0.0, -0.288), (0.42, -0.288), (0.46, -0.291), (0.5, -0.298), (0.56, -0.305), (0.9, -0.3055),
                                (1.013, -0.305)]),
    # The side skirt: its lower edge ('rise'), and its two ends at the arches, straight cuts.
    'skirt_low': ('side', [(-1.243, -0.279), (-1.2, -0.279), (-1.1, -0.2805), (-1.0, -0.2805), (-0.9, -0.283),
                           (-0.8, -0.2845), (-0.7, -0.2855), (-0.6, -0.285), (-0.5, -0.286), (-0.4, -0.287),
                           (-0.3, -0.2885), (-0.2, -0.2915), (0.0, -0.293), (0.1, -0.2955), (0.2, -0.296),
                           (0.3, -0.2975), (0.4, -0.299), (0.5, -0.3005), (0.553, -0.3005)]),
    'skirt_front': ('side', [(0.553, -0.2545), (0.553, -0.3005)]),
    'skirt_rear': ('side', [(-1.243, -0.279), (-1.235, -0.2355)]),
    # The rear wing's blade seen from above, all round its half, off a map of the source's height from above.
    'wing_edge': ('top', [(-0.01, -2.274), (0.25, -2.265), (0.40, -2.2525), (0.455, -2.2475), (0.4725, -2.235), (0.50, -2.185),
                          (0.535, -2.11), (0.555, -2.065), (0.575, -2.047), (0.59, -2.042), (0.608, -2.045), (0.622, -2.058),
                          (0.625, -2.10), (0.618, -2.15), (0.603, -2.25), (0.5925, -2.30), (0.57, -2.34), (0.525, -2.37),
                          (0.475, -2.395), (0.40, -2.4075), (0.25, -2.42), (-0.01, -2.43)], True),
}
WITHOUT = {
    # What stands on a panel and is not cast with it: a ring round each, inside which the panel's height is
    # carried over from round it (cast.py's without=). The notch at the door's lower front corner, the door
    # handle, the mirror (from the side and from above), the wipers, the notch for the
    # hatch's grip, the knobs on the hatch's shoulders, and on the valance the towing tab and the cut-out for the
    # exhaust.
    'notch': ('side', [(0.450, -0.246), (0.474, -0.246), (0.474, -0.192), (0.450, -0.192), (0.450, -0.246)]),
    'handle': ('side', [(-0.75, 0.235), (-0.555, 0.235), (-0.555, 0.36), (-0.75, 0.36), (-0.75, 0.235)]),
    'mirror': ('side', [(0.12, 0.30), (0.45, 0.30), (0.45, 0.52), (0.12, 0.52), (0.12, 0.30)]),
    'mirror_top': ('top', [(0.74, 0.12), (0.845, 0.12), (0.845, 0.44), (0.74, 0.44), (0.74, 0.12)]),
    'wipers': ('front', [(-0.02, 0.30), (0.76, 0.30), (0.76, 0.45), (-0.02, 0.45), (-0.02, 0.30)]),
    'hatch_notch': (REAR_VIEW, [(-0.02, 0.245), (0.085, 0.245), (0.085, 0.285), (-0.02, 0.285), (-0.02, 0.245)]),
    'hatch_knob': ('top', [(0.50, -1.62), (0.62, -1.62), (0.62, -1.76), (0.50, -1.76), (0.50, -1.62)]),
    'rear_tab': (REAR_VIEW, [(-0.02, -0.19), (0.16, -0.19), (0.16, -0.13), (-0.02, -0.13), (-0.02, -0.19)]),
    'exhaust_cut': (REAR_VIEW, [(0.31, -0.215), (0.47, -0.215), (0.47, -0.17), (0.31, -0.17), (0.31, -0.215)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
CAR = np.column_stack([source.co[:, 0], source.co[:, 2], -source.co[:, 1]])  # the source's points as car (x, y, z)
# The same without the rear wing, a hoop that stands on the hatch's shoulders with its blade over the hatch's rear
# edge: what lies under it is cast and measured from this one. The hatch's top under the hoop is an even sheet
# (DECK, a polynomial through the lowest point of the source in each 2 cm square there, without what stands over
# 3 mm above it); every point of the source that stands more than 5 mm above the sheet is the hoop's, and is
# pressed down onto it, which closes the holes its feet would leave. Behind the hatch's rear edge the blade
# overhangs the car's rear face, where the sheet is nothing: those triangles are left out.
_x, _y, _z = np.abs(CAR[:, 0]), CAR[:, 1], CAR[:, 2]
_under = np.nonzero((_z < -2.0) & (_z > -2.40) & (_x < 0.675) & (_y > 0.43))[0]
_cell = np.floor(np.column_stack([_x[_under], _z[_under]]) / 0.02).astype(int)
_order = np.lexsort((_y[_under], _cell[:, 1], _cell[:, 0]))
_low = _under[_order[np.r_[True, (np.diff(_cell[_order], axis=0) != 0).any(axis=1)]]]


def _deck_terms(x, z):
    return np.column_stack([np.ones(len(x)), z, z**2, z**3, x**2, x**2 * z, x**4, x**4 * z])


_at, _h = _deck_terms(_x[_low], _z[_low]), _y[_low]
for _ in range(8):
    DECK = np.linalg.lstsq(_at, _h, rcond=None)[0]
    _on = (_h - _at @ DECK < 0.003) & (_h - _at @ DECK > -0.006)
    _at, _h = _at[_on], _h[_on]
_d = _deck_terms(_x, np.clip(_z, -2.40, -2.0)) @ DECK
_wing = (_z < -2.0) & (_z > -2.46) & (_x < 0.675) & (_y > _d + 0.005)
print(f'deck: the hatch under the wing is within {1000 * np.abs(_h - _at @ DECK).max():.1f} mm of an even sheet in '
      f'{len(_h)} squares; {_wing.sum()} points of the wing are pressed onto it')
deck = Source.__new__(Source)
deck.co = source.co.copy()
deck.co[_wing, 2] = _d[_wing]
deck.tris = source.tris[~(_wing[source.tris].all(axis=1) & (_z[source.tris].min(axis=1) < -2.385))]
# The tail lamp's inner end: round the corner where the hatch, the rear panel and the lamp meet, the source's
# faces roll down into the lamp's groove over 2-3 cm, where the car's are flat to the lamp's edge, and every panel
# cast there was dimpled round the corner. Those points are lifted onto the face carried on from beside the roll
# (from x = 0.11 and 0.14 at the same height), up to the lamp's rounded end, fading out along its upper edge by
# x = 0.19 and along its lower edge by x = 0.24: under the lower end's curve the groove is 4 mm deeper than along the
# rest of the edge, and a shorter fade there left a bright crease. The seams there are measured on the lifted face,
# so the panels' edges meet on it.
_end = np.array([(0.24, 0.2065), (0.21, 0.209), (0.19, 0.218), (0.176, 0.235), (0.172, 0.262), (0.176, 0.295),
                 (0.19, 0.312), (0.21, 0.322)])
_bx, _by, _bz = np.abs(deck.co[:, 0]), deck.co[:, 1], deck.co[:, 2]
_lamp = np.interp(_bz, _end[:, 1], _end[:, 0], left=1, right=1)
_out = np.where(_bz < 0.262, 0.24, 0.19)
for _i in np.nonzero((_by > 2.3) & (_bx > 0.145) & (_bx < np.minimum(_lamp + 0.001, _out)) & (_bz > 0.199)
                     & (_bz < 0.335))[0]:
    _s = np.sign(deck.co[_i, 0])
    _f = [source.tree.ray_cast(Vector((_s * x, 3.0, _bz[_i])), Vector((0, -1, 0)))[0].y for x in (0.11, 0.14)]
    _face = _f[1] + (_f[1] - _f[0]) / 0.03 * (_bx[_i] - 0.14)
    deck.co[_i, 1] += np.clip((_out[_i] - _bx[_i]) / (_out[_i] - 0.175), 0, 1) * max(0.0, _face - _by[_i])
deck.tree = BVHTree.FromPolygons(deck.co.tolist(), deck.tris.tolist())


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm. The
    bumpers are cast from it: neither side has a detail the other lacks, and taking the lower side where they
    differ most crumples the surface into patches."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


class Bare(Even):
    """The front bumper's source without what stands on it: the number plate, which hangs over the air intake's
    upper edge, and the emblem over the plate, which the car does not get. Under the plate the height is the
    bumper's just beside it (at s = 0.345) at that height, with the nose's curve across the car as it is over the
    emblem (y = 0.125); under the emblem it is the height 6 cm from the middle."""

    def height(self, view, uv, side=1):
        uv = np.atleast_2d(np.asarray(uv, float))
        h = Source.height(self, view, uv, side)
        if view != FRONT_VIEW:
            return h
        s, y, sign = np.abs(uv[:, 0]), uv[:, 1], np.where(uv[:, 0] < 0, -1.0, 1.0)

        def at(first, second, where):
            return Source.height(self, view, np.column_stack([sign[where] * first, np.broadcast_to(second, where.sum())]), side)

        plate = (s < 0.335) & (y > -0.115) & (y < 0.05)
        if plate.any():
            h[plate] = at(0.345, y[plate], plate) + at(s[plate], 0.125, plate) - at(0.345, 0.125, plate)
        emblem = (s < 0.05) & (y >= 0.05) & (y < 0.115)
        if emblem.any():
            h[emblem] = at(0.06, y[emblem], emblem)
        return h


bare = Bare(source)
# A seam's points follow it within a millimetre. The windows' edges and the lines the panels beside the glass end
# on are straight or evenly curved on a car: each is the smoothest line within 4 mm of what was measured
# (cast.py's seam(fair=)).
SEAM = 0.001
FAIR = dict.fromkeys(['belt', 'window_top', 'door_post', 'screen_top', 'screen_side', 'ditch', 'hatch_top'], 0.004)
seams = {name: seam(bare if line[0] == FRONT_VIEW else deck, line[0], line[1], corners=len(line) > 2, tolerance=SEAM,
                    fair=FAIR.get(name)) for name, line in MEASURED.items()}
seams.update({name: seam(deck, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
# Behind the door mirror a seam measured from the side has the mirror's height, not the door's. The three short
# seams there are put where the door is: the pillar's edge on a straight line from where the mirror ends to the end
# of the door's own edge, which was measured in the wing's view, where the mirror hides nothing; the sail's rear
# edge on the belt's own line run on, turning in to that same end; and the glass's tip on the even sheet through
# the rest of the glass's edge.
_end = seams['door_front'][-1]
_line, _from = seams['sail_top'], seams['window_top'][0]
_line[:, 0] = np.interp(_line[:, 1], [_end[1], _from[1]], [_end[0], _from[0]])
_belt = seams['belt'][seams['belt'][:, 1] < 0.3]  # Blender's Y is -z: the belt's front metre
_line = seams['sail_rear']
_up = np.clip((_line[:, 2] - 0.332) / (_end[2] - 0.332), 0, 1)
_line[:, 0] = (1 - _up) * np.polyval(np.polyfit(_belt[:, 1], _belt[:, 0], 1), _line[:, 1]) + _up * _end[0]
_terms = lambda at: np.column_stack([np.ones(len(at)), at[:, 1], at[:, 2], at[:, 2] ** 2, at[:, 1] * at[:, 2]])  # noqa: E731
_ring = seams['door_glass']
seams['glass_tip'][:, 0] = _terms(seams['glass_tip']) @ np.linalg.lstsq(_terms(_ring), _ring[:, 0], rcond=None)[0]


def parted(line, value, axis=1, sign=-1):
    """A line in space in two at the first place one of its coordinates passes `value` (the car's z, which is
    Blender's -Y, unless `axis` and `sign` name another): the part before that place and the part after it, both
    with the place itself."""
    c = sign * line[:, axis] - value
    k = np.nonzero(c[:-1] * c[1:] <= 0)[0][0]
    at = line[k] + (line[k + 1] - line[k]) * (c[k] / (c[k] - c[k + 1]) if c[k] != c[k + 1] else 0)
    return np.vstack([line[:k + 1], at]), np.vstack([at, line[k + 1:]])


def shrunk(outline, amount):
    """A closed counter-clockwise 2D outline with its edges moved inwards by `amount`. Each point goes the least
    way that takes it that far inside both its edges."""
    p = np.asarray(outline, float)[:-1]
    edge = np.roll(p, -1, axis=0) - p
    out = np.column_stack([edge[:, 1], -edge[:, 0]]) / np.linalg.norm(edge, axis=1)[:, None]
    moved = [p[k] - np.linalg.lstsq(out[[k - 1, k]], np.full(2, amount), rcond=0.05)[0] for k in range(len(p))]
    return [tuple(m) for m in moved + moved[:1]]


# Seams that end on one point were each measured on their own, and each has its height evened out along its own
# line: their ends lie a millimetre apart in space, which a panel sees as an edge of its own between them, too
# short to move inwards, and its rim crosses itself. Each such corner is one point: the mean of the ends. (A seam,
# and which end: 0 its first point, -1 its last.)
for corner in ((('hatch_low', -1), ('lamp_top', 0), ('lamp_low', 0)),):
    at = np.mean([seams[name][end] for name, end in corner], axis=0)
    for name, end in corner:
        seams[name][end] = at
# The hatch's lower edge between the lamps is one straight groove, but in the middle (x < 0.10) the source has the
# handle's recess under it, and the groove's height dips into that: the hatch's edge stood out over the rear
# panel there and the line bulged. There it is levelled: it lies under the hatch's face 3 cm above it (clear of the
# recess) by as much as it does beside the recess.
_low = seams['hatch_low']
_above = seam(deck, REAR_VIEW, [(x, 0.295) for x in np.linspace(0.0, 0.17, 18)], corners=True, tolerance=SEAM)
_back = np.interp(_low[:, 0], _above[:, 0], _above[:, 1])
_beside = seam(deck, REAR_VIEW, [(x, 0.263) for x in np.linspace(0.11, 0.15, 5)], tolerance=SEAM)
_recess = _low[:, 0] < 0.10
_low[_recess, 1] = _back[_recess] + np.mean(_beside[:, 1] - np.interp(_beside[:, 0], _above[:, 0], _above[:, 1]))
# The seams that are parts of a measured one. The paint's edge over the side windows (`window_top`) is the roof
# rail's as far back as the cut across the C-pillar (z = -1.15), the quarter panel's from there on round the
# quarter window, and the quarter window's black frame's from the post between the windows on. The foot of the
# A-pillar stands on the wing, from the wing's rear tip to the windscreen's corner (z = 0.452), and on the door from that tip
# back. The quarter panel's rear edge is the tail lamp's tip down to the lamp's lower edge, and the seam to the
# rear panel from there down. The side skirt's upper edge is the sill's under the door and the quarter panel.
seams['rail'], seams['quarter_edge'] = parted(seams['window_top'], -1.15)
seams['door_top'] = parted(seams['window_top'], -0.90)[0]
seams['quarter_ring'] = parted(seams['window_top'], -0.83)[1]
seams['pillar_foot'] = parted(seams['bonnet_side'], 0.452)[0]
seams['pillar_low'] = seams['door_front'][np.linalg.norm(seams['door_front'] - seams['pillar_foot'][0], axis=1).argmin():]
seams['lamp_tip'], seams['rear_corner'] = parted(seams['quarter_rear'], 0.2065, axis=2, sign=1)
seams['sill_all'] = np.vstack([seams['sill_rear'][seams['sill_rear'][:, 1] > 0.805], seams['sill']])
# The cut across the top of the C-pillar, where the roof rail's piece ends and the quarter panel begins: from the
# paint's edge over the quarter window straight to the hatch's front corner. PLACED: the source has no seam
# there, and neither piece gets a rolled edge on it.
_w = seams['rail'][-1]
seams['cpillar_top'] = seam(deck, 'top', [(_w[0], -_w[1]), ((_w[0] + 0.537) / 2, -1.155), (0.537, -1.16)], corners=True,
                            tolerance=SEAM)
seams['cpillar_top'][0], seams['cpillar_top'][-1] = _w, seams['hatch_side'][0]
# The windscreen has no lower edge to see: it goes down behind the bonnet's rear edge. Its glass is cast on down
# to `screen_tuck`, the line 3 cm under the bonnet's edge as seen from the front. Seen from the front that line
# lies on the bonnet, so its place in space is the glass's own: on the even sheet through the source's glass.
_front = frame('front', 1)
_edge = _front[1](np.vstack([seams['screen_top'], seams['screen_side']]))[0]
_bonnet = _front[1](seams['bonnet_rear'])[0]
_bonnet = _bonnet[_bonnet[:, 0] < 0.69]
_ring = np.vstack([_edge, _bonnet[::-1]])
_grid = np.array([(x, y) for x in np.arange(-0.70, 0.701, 0.02) for y in np.arange(0.40, 0.76, 0.02)])
_grid = _grid[inside(np.vstack([_ring, _ring[::-1] * [-1, 1]]), _grid)]
_glass = source.height('front', _grid)
_grid, _glass = _grid[~np.isnan(_glass)], _glass[~np.isnan(_glass)]
_sheet_terms = lambda at: np.column_stack([np.ones(len(at)), at[:, 1], at[:, 1] ** 2, at[:, 1] ** 3, at[:, 0] ** 2,  # noqa: E731
                                           at[:, 0] ** 2 * at[:, 1], at[:, 0] ** 4])
for _ in range(4):
    SCREEN = np.linalg.lstsq(_sheet_terms(_grid), _glass, rcond=None)[0]
    _on = np.abs(_sheet_terms(_grid) @ SCREEN - _glass) < 0.002
    _grid, _glass = _grid[_on], _glass[_on]
print(f'body_screen: the glass is within {1000 * np.abs(_sheet_terms(_grid) @ SCREEN - _glass).max():.1f} mm of an even sheet '
      f'at {len(_grid)} points')


def on_screen(points):
    """Points of the front view (x, y) on the windscreen's even sheet, as Blender's."""
    points = np.atleast_2d(np.asarray(points, float))
    return _front[0](points, _sheet_terms(points) @ SCREEN)


seams['screen_tuck'] = on_screen(_bonnet[::-1] - [0, 0.03])
# The tail lamp's lens: its rim's outline, seen in the rear view, 12 mm inside it all round.
_rear = frame(REAR_VIEW, 1)
_rim = chained([(_rear[1](seams['lamp_low'])[0], 1), (_rear[1](seams['lamp_tip'])[0][::-1], 1),
                (_rear[1](seams['lamp_top'])[0][::-1], 1)])[0]
seams['tail_lens'] = seam(deck, REAR_VIEW, shrunk(np.vstack([_rim, _rim[:1]]), 0.012), corners=True, tolerance=SEAM)
# The three fields in the red lens, as photographs and the source's texture show them: the white reversing lamp at
# the inner end, the brake lamp's darker red field in the middle and the indicator's clear lens, faintly red,
# towards the corner, with the lens's red between and round them. Their edges are read off the colours; the
# corners' radius is the photographs'.
for name, (a0, a1, b0, b1) in (('tail_reverse', (0.195, 0.306, 0.231, 0.296)),
                               ('tail_brake', (0.325, 0.555, 0.228, 0.300)),
                               ('tail_blinker', (0.574, 0.726, 0.226, 0.310))):
    _field = rounded_rect(a0, a1, b0, b1, 0.015)
    seams[name] = seam(deck, REAR_VIEW, _field + _field[:1], corners=True, tolerance=SEAM)
# The rear fog lamp in the bumper, on the car's right only: the raised lip round it, read off the source's height
# and a picture of it from behind (x -0.605 to -0.425, y -0.089 to -0.019), and its lens 8 mm inside that, inside
# the black bezel photographs show.
for name, (a0, a1, b0, b1, r) in (('fog_rim', (0.425, 0.605, -0.089, -0.019, 0.025)),
                                  ('fog_lens', (0.433, 0.597, -0.081, -0.027, 0.017))):
    _field = rounded_rect(a0, a1, b0, b1, r)
    seams[name] = seam(deck, REAR_VIEW, _field + _field[:1], corners=True, tolerance=SEAM)
MEASURED.update(WITHOUT)

def picture(name):
    """Where the map of what a panel's surface leaves of the source is saved, when a folder for them is given."""
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half. Its rear edge stands over the trough the wipers lie in, with its
# edge rolled 2 cm down.
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
             [('bonnet_rear', 0.0, 0.02), 'bonnet_side', '-bonnet_front', [(0.0, 1.66), (0.0, 0.63)]],
             mirror=True, limit=700)
# A door, seen from the side. Its skin from the sill to the belt; over it, in the same part, the black frame round
# its window, whose edge into the window goes 16 mm in, to the glass; and the glass, one even sheet.
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', '-sail_rear', '-belt', '-door_rear'],
              pair=True, without=['handle', 'mirror', 'notch'], limit=1500)
made += panel(source, seams, 'body_door', 'black', 'side', ['belt', 'sail_rear', 'sail_top', 'door_top', '-door_post'], pair=True,
              without=['mirror'], openings=[['door_glass', 'glass_tip']], sunk=0.016, detail=0.0025, limit=400)
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass', 'glass_tip'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=100)
# A front wing, unrolled round an axis inside it: from the door's shut line along the bonnet's to the bumper's
# seam, back along that and over the arch, whose lip it ends on with a black edge rolled in, and down the mud
# flap's rear edge to the sill.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'bonnet_side', '-wing_bumper', '~arch_front', '-sill'],
              pair=True, without=['notch'], sunk=0.02, limit=700)
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers and down behind the bonnet's edge.
made += panel(source, seams, 'body_screen', 'glass', 'front', ['glass_top', 'glass_side', 'screen_tuck', [(0.0, 0.33), (0.0, 0.78)]],
              mirror=True, rolled=False, without=['wipers'], order=3, limit=300)
made += panel(source, seams, 'body_screen', 'black', 'front',
              ['screen_top', 'screen_side', 'screen_tuck', '~-glass_side', '~-glass_top', [(0.0, 0.70), (0.0, 0.78)]],
              mirror=True, without=['wipers'], limit=300)
# The roof between its two ditches, seen from above: its left half, from the hatch forwards to the windscreen.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.125), (0.0, -0.17)], 'screen_top', 'ditch', '~-hatch_top'], mirror=True, limit=400)
# The roof's two sides, in the same part, seen from above: each from the ditch outwards, the A-pillar down beside
# the windscreen to its foot on the wing and the door, and the rail over the side windows back to the cut across
# the top of the C-pillar.
made += panel(source, seams, 'body_quarter', 'paint', 'top',
              ['-ditch', 'screen_top', 'screen_side', '-pillar_foot', 'pillar_low', 'sail_top', 'rail', '=cpillar_top', '~-hatch_top'],
              pair=True, without=['mirror_top'], tolerance=0.002, limit=500)
# A quarter window, seen from the side, in the quarter panel's part: its black frame, from the post between the
# windows back, and its glass.
made += panel(source, seams, 'body_quarterlight', 'black', 'side', ['quarter_ring', 'door_post'], pair=True,
              openings=[['quarter_glass']], sunk=0.016, detail=0.0025, limit=300)
made += panel(source, seams, 'body_quarterlight', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False, order=3,
              limit=80)
# A quarter panel: from the door's rear shut line back under the quarter window and up round its tip to the cut
# across the C-pillar, down the hatch's seam to the rear corner and down the rear face to the tail lamp, round the
# lamp's tip, down the seam to the rear panel, forwards along the bumper's to the arch, over the arch and along
# the sill.
made += panel(deck, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['sill_rear', 'door_rear', '-quarter_edge', '=cpillar_top', 'hatch_side', 'hatch_rear', 'lamp_top', 'lamp_tip',
               'rear_corner', 'rear_bumper_top', '~-arch_rear'], pair=True, sunk=0.015, limit=1000)
# The hatch: its glass, seen from above, as the source has it; and its painted part, seen from behind and above,
# from the glass back over its rear edge and down its rear face to the tail lamps and the seam between them. The
# lamps lie up to 8 mm under its face: its edge along them goes 12 mm down, onto the lamp's rim.
made += panel(deck, seams, 'body_hatch', 'glass', 'top', ['hatch_top', 'hatch_side', 'hatch_glass', [(0.0, -2.08), (0.0, -1.10)]],
              mirror=True, rolled=False, without=['hatch_knob'], limit=800)
made += panel(deck, seams, 'body_hatch', 'paint', BOOT_VIEW,
              ['~-hatch_glass', 'hatch_side', 'hatch_rear', ('-lamp_top', 0.002, 0.012), '-hatch_low',
               [(0.0, -1.56), (0.0, -1.07)]],
              mirror=True, without=['hatch_notch'], limit=1000)
# The rear panel, unrolled round the rear corners: its left half, under the hatch and the tail lamp, over the
# bumper, round to the quarter panel's rear edge.
made += panel(deck, seams, 'body_rear', 'paint', REAR_VIEW,
              ['hatch_low', 'lamp_low', 'rear_corner', '-rear_bumper_top', [(0.0, 0.10), (0.0, 0.27)]], mirror=True,
              without=['hatch_notch'], limit=400)
# A tail lamp, unrolled round the rear corner: a black rim round a red lens, which is not lit, with its three
# fields in it: the reversing lamp, the brake lamp, which glows, and the indicator. The pieces have no rolled edges
# and meet on their outlines.
made += panel(deck, seams, 'taillight', 'black', REAR_VIEW, ['lamp_low', '-lamp_tip', '-lamp_top'], pair=True,
              rolled=False, joins=False, openings=[['tail_lens']], limit=120)
made += panel(deck, seams, 'taillight', 'reflector', REAR_VIEW, ['tail_lens'], pair=True, rolled=False, joins=False,
              openings=[['tail_reverse'], ['tail_brake'], ['tail_blinker']], limit=160)
for name, colour in (('tail_reverse', 'reverse'), ('tail_brake', 'tail'), ('tail_blinker', 'tinted')):
    made += panel(deck, seams, 'taillight', colour, REAR_VIEW, [name], pair=True, rolled=False, joins=False, limit=40)
# The rear bumper, unrolled round its corner: its left half, from its lower edge up the arch's lip to its seam
# under the quarter panel and the rear panel.
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              [('slit_top', 0.004, 0.03), ('valance_end', 0.0, 0.0), 'rear_low', '~-arch_rear', '-rear_bumper_top',
               [(0.0, 0.12), (0.0, 0.02)], ('plate_recess', 0.003, 0.03)], mirror=True, sunk=0.02, joins=False,
              tolerance=0.0025, limit=1400, picture=picture('bumper_rear'))
# The number plate's recess, in the same part: its floor, one flat panel at its depth. The recess is open
# downwards into the slit (the source has a bar a centimetre high between them).
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['plate_recess', ('recess_low', 0.0, 0.0), [(0.0, -0.14), (0.0, 0.04)]], mirror=True, order=1, lowest=True,
              rolled=False, joins=False, limit=20)
# The rear fog lamp, the game's loose part 'foglight': a black bezel with an edge 12 mm down round a red lens that
# does not glow, laid 3 mm proud of the bumper. It is on the car's right only, so it is cast on the left, where
# the bumper is plain, and its mirror image is kept.
for colour, ring, holes, limit in (('black', [('fog_rim', 0.002, 0.012)], [['fog_lens']], 80),
                                   ('fog', ['fog_lens'], [], 30)):
    panel(Even(deck), seams, 'foglight', colour, REAR_VIEW, ring, pair=True, rolled=colour == 'black', joins=False,
          openings=holes, sunk=0.004, limit=limit)
bpy.data.objects.remove(bpy.data.objects['foglight_L'])
bpy.data.objects['foglight_R'].name = 'foglight'
bpy.data.objects['foglight'].data.transform(Matrix.Translation((0, 0.003, 0)))
# The valance under it, in the same part: the source's bumper has a slit across it, 3 cm high and as wide as the
# car between the wheels, and under the slit a second surface that bulges out again. From the slit down to the
# bumper's lower edge, and out to the PLACED line where the slit has faded out and the two are one surface.
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              [('valance_top', 0.004, 0.03), ('valance_end', 0.0, 0.0), '-valance_low', [(0.0, -0.21), (0.0, -0.14)]],
              mirror=True, without=['rear_tab', 'exhaust_cut'], swept='path', joins=False, tolerance=0.0008, limit=300)
# A side skirt, seen from the side: from the sill under the door and the quarter panel down to its lower edge,
# between the mud flap behind the front wheel and the rear arch.
made += panel(source, seams, 'body_sill', 'paint', 'side',
              ['sill_all', 'skirt_front', '-skirt_low', 'skirt_rear'], pair=True, joins=False, limit=300)
# The rear wing, the game's loose part 'wing': a blade across the car that sweeps down and forwards at each end into
# a leg lying along the hatch's edge. Seen from above: its upper skin as the source has it, ending 5 mm inside its
# outline with its edge 2.5 cm down all round. (Its underside is added below.)
made += panel(source, seams, 'wing', 'paint', 'top', [('wing_edge', 0.005, 0.025), [(0.0, -2.44), (0.0, -2.26)]],
              mirror=True, joins=False, limit=400)
joined(made)
# Where three or four panels meet, joined() leaves each one's rolled edge ending on its own: the ends are put
# together (cast.py's met()). Each place is an end of a seam.
for name, end in (('door_rear', 0), ('door_rear', -1), ('door_front', 0), ('door_front', -1), ('pillar_foot', 0),
                  ('pillar_foot', -1), ('door_post', 0), ('door_post', -1), ('ditch', 0), ('ditch', -1), ('hatch_side', 0),
                  ('hatch_rear', 0), ('hatch_rear', -1), ('rear_corner', 0), ('rear_corner', -1), ('wing_bumper', 0),
                  ('wing_bumper', -1), ('bonnet_side', -1), ('arch_front', 0), ('arch_front', -1), ('arch_rear', 0),
                  ('arch_rear', -1), ('rail', -1), ('screen_side', 0), ('screen_side', -1)):
    x, y, z = seams[name][end]
    met(made, (x, z, -y))
# The middle of the hatch's lower edge, where its two halves meet the rear panel's: the hatch's rolled edge ends
# 13 mm from the seam there, past met()'s usual reach, and the corner was open.
x, y, z = seams['hatch_low'][0]
met(made, (x, z, -y), reach=0.015)

# The front bumper with the lamps' openings, the indicators and what stands in the air intake: not cast but a model of
# the front alone (the user's, 2026-12-21), <source>-bumper.blend beside the source, whose own triangles are used. The
# car's source has the lip, the intake and the lamps' rims run together; the model has them as real edges, and as wide
# as the car it lies within a centimetre or two of the car's lamps, step and lower edge, seen from the front. In depth
# it differs by up to 7 cm (its nose is blunter and its brow steeper), so it is bent to the car (bent()): its upper
# edge onto the bonnet's, its flank onto the seam to the wing and the arch, its open face onto the source's. Its flanks
# reach on over the wing and the wheel: what lies past the seams is cut off. Its right half is the cleaner one (the left
# has torn faces round the outer lamp and the indicator), so that half is used for both sides. Its mesh is upright in
# Blender with its face towards y = -z there, 1 m wide. The measures below are the model's own, from its middle:
# (across, up) seen from the front, in the model's metres.
MODEL_SCALE, MODEL_AT = 1.71, np.array([0, -1.40, -0.043])
# The lamps' openings: the middle and the half axes of each.
MODEL_LAMPS = (((0.2650, 0.0902), (0.0388, 0.0388)), ((0.3665, 0.0900), (0.0420, 0.0365)))

# Places on the bumper's open face in the unrolled front view, clear of the plate, the lamps and the openings; and
# where the seam to the wing turns.
OPEN_FACE = ([(u, v) for u in (0.0, 0.08, 0.16, 0.24, 0.31) for v in (0.16, 0.13, 0.10, 0.07, 0.04, 0.0, -0.04)]
             + [(u, v) for u in (0.40, 0.48, 0.56, 0.64, 0.72, 0.80) for v in (0.01, -0.02, -0.05)]
             + [(u, v) for u in (0.78, 0.84, 0.90, 0.96) for v in (0.15, 0.11, 0.07, 0.03)] + [(u, v) for u in (0.88, 0.94, 1.0) for v in (0.0, -0.05, -0.10, -0.15)]
             + [(u, -0.175) for u in (0.60, 0.68, 0.76, 0.84)] + [(u, -0.25) for u in np.arange(0, 1.0, 0.08)])
WING_TURN = ((0.945, 0.105), (0.93, 0.13))

def bent(pins, onto, soft):
    """The smoothest movement that takes the points `pins` to `onto`, held to each the less the higher its `soft` (a
    biharmonic spline: each pin's distance as its weight, and an even part), as a function of points. The same on the car's
    two sides."""
    off = pins[:, 0] > 1e-3
    onto = np.where(off[:, None], onto, onto * [0, 1, 1])
    pins, onto = (np.vstack([p, p[off] * [-1, 1, 1]]) for p in (pins, onto))
    soft = np.concatenate([soft, soft[off]])
    away = lambda p: np.linalg.norm(p[:, None] - pins[None], axis=2)  # noqa: E731
    even = np.column_stack([np.ones(len(pins)), pins])
    weight = np.linalg.solve(np.block([[away(pins) - np.diag(soft), even], [even.T, np.zeros((4, 4))]]),
                             np.vstack([onto - pins, np.zeros((4, 3))]))
    return lambda p: p + np.column_stack([away(p), np.ones(len(p)), p]) @ weight


def pieces(count, tris):
    """For each triangle the lowest number of the points it hangs together with."""
    part = np.arange(count)
    while True:
        new = part.copy()
        np.minimum.at(new, tris.ravel(), np.repeat(part[tris].min(axis=1), 3))
        if (new == part).all():
            return part[tris[:, 0]]
        part = new


def cut_off(points, tris, value, near=0.0):
    """Triangles cut along the line where `value(points)` is 0: the points, with one more on each edge the line crosses,
    the triangles on its positive side and, for each, which one it came of. A point within `near` of the line counts
    as on it."""
    v = value(points)
    v[np.abs(v) <= near] = 0
    points, made, kept, came = [*points], {}, [], []

    def between(i, j):
        key = (min(i, j), max(i, j))
        if key not in made:
            a, b = (points[i], points[j]) if v[i] > 0 else (points[j], points[i])
            for _ in range(24):  # halved in on it: the line need not be straight
                mid = (a + b) / 2
                a, b = (mid, b) if value(mid[None])[0] > 0 else (a, mid)
            made[key] = len(points)
            points.append((a + b) / 2)
        return made[key]

    for t, tri in enumerate(tris.tolist()):
        if min(v[tri]) >= 0:
            ring = tri if max(v[tri]) > 0 else []
        else:
            ring = []
            for i, j in zip(tri, tri[1:] + tri[:1]):
                ring += [i] if v[i] >= 0 else []
                ring += [between(i, j)] if v[i] * v[j] < 0 else []
            ring = ring if max(v[tri]) > 0 else []
        kept += [(ring[0], ring[k], ring[k + 1]) for k in range(1, len(ring) - 1)]
        came += [t] * max(0, len(ring) - 2)
    return np.array(points), np.array(kept), np.array(came)


def split(points, tris, there, longest):
    """Every edge longer than `longest` with its middle where `there(points)` is halved, over and over, whole triangles
    at a time, so that a line can be cut round a corner there. Also which triangle each came of."""
    points, tris, came = [*points], tris.tolist(), list(range(len(tris)))
    while True:
        edges = np.unique(np.sort(np.array([(t[k], t[k - 1]) for t in tris for k in range(3)]), axis=1), axis=0)
        p = np.array(points)
        a, b = p[edges[:, 0]], p[edges[:, 1]]
        long = np.linalg.norm(a - b, axis=1) * there((a + b) / 2)
        if long.max() <= longest:
            return p, np.array(tris), np.array(came)
        i, j = edges[long.argmax()].tolist()
        points.append((points[i] + points[j]) / 2)
        for t in [t for t, tri in enumerate(tris) if i in tri and j in tri]:
            tri = tris[t]
            tris.append([len(points) - 1 if k == i else k for k in tri])
            tris[t] = [len(points) - 1 if k == j else k for k in tri]
            came.append(came[t])


def folds(points, tris):
    """Each triangle's normal, and the triangles on either side of each edge."""
    normal = np.cross(points[tris[:, 1]] - points[tris[:, 0]], points[tris[:, 2]] - points[tris[:, 0]])
    beside = {}
    for t, tri in enumerate(tris.tolist()):
        for k in range(3):
            beside.setdefault((min(tri[k], tri[k - 1]), max(tri[k], tri[k - 1])), []).append(t)
    return normal / np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None], beside


def bumper_model(path):
    """The model's right half as a left one, at the car's size and about where it stands: its points, its triangles
    and what each is ('paint', 'black', 'amber', 'reverse' (clear glass that is never lit), 'lens' or 'aux')."""
    before = {kind: set(getattr(bpy.data, kind)) for kind in ('meshes', 'materials', 'images')}
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co = np.array([v.co for v in mesh.vertices])
    tris = np.array([(q.vertices[0], q.vertices[i + 1], q.vertices[i]) for q in mesh.polygons for i in range(1, len(q.vertices) - 1)])
    for kind, had in before.items():  # nothing of the file stays behind in the car's, its texture with the maker's badge least
        bpy.data.batch_remove([block for block in getattr(bpy.data, kind) if block not in had])
    bpy.data.orphans_purge(do_recursive=True)
    co = np.column_stack([-co[:, 0], -co[:, 2], co[:, 1]])  # turned over left to right: hence the turned triangles
    co[np.abs(co[:, 0]) < 0.002, 0] = 0
    # Two points of the shelf the lip's upper band stands on lie 2 cm (on the car) over the rest of their row, which
    # made a hump in the lip under the indicator: they are put level with it.
    hump = (np.abs(co[:, 0] - 0.396) < 0.025) & (np.abs(co[:, 1] + 0.152) < 0.012) & (np.abs(co[:, 2] + 0.1045) < 0.001)
    assert hump.sum() == 2, hump.sum()
    co[hump, 2] = -0.1155
    part = pieces(len(co), tris)
    shell = part == np.bincount(part).argmax()
    low, high = (np.array([f(co[tris[part == p]].reshape(-1, 3), axis=0) for p in part]) for f in (np.min, np.max))
    # Off with the badge, the number plate (the car has its own) and the raised name, which are pieces of their own in
    # front of the face over the intake, and with a stray scrap by the outer lamp.
    off = ~shell & (low[:, 2] > -0.02) & (high[:, 2] > 0.02)
    tris, part, shell = tris[~off], part[~off], shell[~off]
    co, tris, came = cut_off(co, tris, lambda p: p[:, 0].copy())
    part, shell = part[came], shell[came]
    x, ahead, y = co[tris].mean(axis=1).T
    what = np.full(len(tris), 'paint', object)
    # The driving lamps in the intake (a drum each with a face of twelve triangles), and the rest of what stands there.
    drums = [p for p in set(part[~shell]) if (np.ptp(co[tris[part == p]].reshape(-1, 3), axis=0) < (0.05, 0.1, 0.05)).all()
             and np.ptp(co[tris[part == p]].reshape(-1, 3)[:, 1]) > 0.07]
    assert len(drums) == 1, drums
    intake = ~shell & (x < 0.312)
    what[intake] = 'black'
    normal, beside = folds(co, tris)
    what[(part == drums[0]) & (normal[:, 1] < -0.5)] = 'reverse'
    # In the shell, the tunnel behind the intake's painted edge.
    what[shell & (x < 0.312) & (y < 0.0) & (y > -0.115) & (ahead > -0.137)] = 'black'
    # The indicator's lens: from a face of it on over every edge that turns less than 35 degrees.
    face = BVHTree.FromPolygons(co.tolist(), tris.tolist())
    found, lens = [face.ray_cast(Vector((0.40, -1, -0.03)), Vector((0, 1, 0)))[2]], set()
    while found:
        t = found.pop()
        lens.add(t)
        found += [n for k in range(3) for n in beside[tuple(sorted((int(tris[t][k]), int(tris[t][k - 1]))))]
                  if n not in lens and normal[t] @ normal[n] > np.cos(np.radians(35))]
    lens = np.array(sorted(lens))
    what[lens] = 'amber'
    print(f'front bumper: the indicator is {len(lens)} triangles from x = {co[tris[lens]][..., 0].min():.3f} to {co[tris[lens]][..., 0].max():.3f}')
    # The lamps: each opening is cut out along an even oval, with all the model has in it (a drum in the one, a lumpy
    # lens in the other). Its rim is evened out in depth, a black wall goes 5 cm in from it, and in it stands a lens of
    # its own, with its edge 5 mm in.
    turn = 2 * np.pi * np.arange(24) / 24
    fan = [(0, 1 + k, 1 + (k + 1) % 24) for k in range(24)]
    fan += [t for r in (1, 25) for k in range(24) for t in ((r + k, r + 24 + k, r + 24 + (k + 1) % 24), (r + k, r + 24 + (k + 1) % 24, r + (k + 1) % 24))]
    waves = lambda a: np.column_stack([np.ones(len(a)), np.cos(a), np.sin(a), np.cos(2 * a), np.sin(2 * a)])  # noqa: E731
    for middle, half in MODEL_LAMPS:
        oval_of = lambda p: (p[:, [0, 2]] - middle) / half  # noqa: E731
        co, tris, came = cut_off(co, tris, lambda p: np.linalg.norm(oval_of(p), axis=1) - 1, near=0.04)
        what = what[came]
        _, beside = folds(co, tris)
        rim = np.array([e for e, own in beside.items() if len(own) == 1 and (np.abs(np.linalg.norm(oval_of(co[list(e)]), axis=1) - 1) < 0.0401).all()])
        index = np.unique(rim)
        angle = np.arctan2(*oval_of(co[index]).T[::-1])
        fit, on = None, co[index, 1] < -0.10  # the front one of the layers cut
        for _ in range(8):
            fit = np.linalg.lstsq(waves(angle[on]), co[index[on], 1], rcond=None)[0]
            off = co[index, 1] - waves(angle) @ fit
            on = off < max(0.004, np.median(np.abs(off[on])) * 2)
        front = np.abs(off) < 0.012
        print(f'front bumper: a lamp\'s rim has {front.sum()} points, {1000 * np.abs(off[front]).max():.0f} mm off an even one at most')
        index, angle = index[front], angle[front]
        co[index] = np.column_stack([middle[0] + half[0] * np.cos(angle), waves(angle) @ fit, middle[1] + half[1] * np.sin(angle)])
        ring = np.array([(0, 0)] + [(k * np.cos(a), k * np.sin(a)) for k in (0.45, 0.8, 1.0) for a in turn])
        r = np.linalg.norm(ring, axis=1)
        plane = np.column_stack([np.ones(len(ring)), ring]) @ fit[:3]
        lens = np.column_stack([middle[0] + 0.97 * half[0] * ring[:, 0], plane + 0.003 - 0.007 * (1 - r**2), middle[1] + 0.97 * half[1] * ring[:, 1]])
        wall = np.array([(np.cos(a), np.sin(a)) for a in turn])
        wall = [np.column_stack([middle[0] + wide * half[0] * wall[:, 0], waves(turn) @ fit + deep, middle[1] + wide * half[1] * wall[:, 1]])
                for wide, deep in ((1, 0.0), (1.15, 0.03))]  # wider behind the paint, for the collar to stop what the rim lets by
        first, second = len(co), len(co) + len(lens)
        tube = [t for k in range(24) for t in ((second + k, second + (k + 1) % 24, second + 24 + k), (second + (k + 1) % 24, second + 24 + (k + 1) % 24, second + 24 + k))]
        edge = first + 1 + 48  # the lens's own, and from it back to the wall's end a black collar
        tube += [t for k in range(24) for t in ((edge + k, second + 24 + k, edge + (k + 1) % 24), (edge + (k + 1) % 24, second + 24 + k, second + 24 + (k + 1) % 24))]
        co = np.vstack([co, lens, *wall])
        tris = np.vstack([tris, np.array(fan) + first, tube])
        what = np.concatenate([what, ['lens'] * len(fan), ['black'] * len(tube)])
    return co * MODEL_SCALE + MODEL_AT, tris, what


def front_bumper(path):
    """Puts the front of the file `path` on the car: the parts body_bumper_front, headlight_L/_R and blinker_L/_R."""
    co, tris, what = bumper_model(path)
    lift, flat, facing = frame(FRONT_VIEW, 1)
    # The line it ends on, from the car's middle out: the bonnet's front edge and corner, the seam to the wing and the
    # arch, run on past the bumper's lower edge; (along, up, depth) in the unrolled view, a point every 2 mm, the panel's
    # gap inside the seams.
    # The seam to the wing was measured from the side, which does not see the wing's top: it is put on the source as the
    # wing's own view sees it, and ends at the bonnet's side there.
    in_wing, on_wing, _ = frame(WING_VIEW, 1)
    side, wing = on_wing(seams['bonnet_side'])[0], on_wing(seams['wing_bumper'])[0]
    i, s, _, _ = crossing(wing, side)
    wing = np.vstack([wing[:i + 1], wing[i] + s * (wing[i + 1] - wing[i])])
    wing = np.column_stack([np.interp(np.linspace(0, len(wing) - 1, 80), np.arange(len(wing)), wing[:, k]) for k in (0, 1)])
    wing = in_wing(wing, source.mean_height(WING_VIEW, wing))
    side = np.vstack([wing[-1:], seams['bonnet_side'][seams['bonnet_side'][:, 1] < wing[-1, 1] - 1e-4]])  # Blender's Y is -z
    fine = lambda line: np.column_stack([np.interp(np.linspace(0, len(line) - 1, 400), np.arange(len(line)), line[:, k]) for k in range(3)])  # noqa: E731
    lines = [np.column_stack(flat(fine(line))) for line in (seams['bonnet_front'], side, wing, seams['arch_front'])]
    ring, kinds = chained([(flat(seams['bumper_low'])[0], 0), (lines[3][:, :2], 4), (lines[2][:, :2], 3), (lines[1][:, :2], 2),
                           (lines[0][::-1, :2], 5), (np.array([(0.0, 0.215), (0.0, -0.31)]), 0)])
    ring, kinds = np.roll(ring, -int(np.nonzero(kinds == 4)[0][0]), axis=0), np.roll(kinds, -int(np.nonzero(kinds == 4)[0][0]))
    last = np.nonzero(kinds == 5)[0][-1] + 1  # from the arch's foot round to the car's middle
    ring, kinds = ring[:last + 1][::-1], kinds[:last][::-1]
    every = np.vstack(lines)
    end = np.column_stack([ring, every[np.linalg.norm(ring[:, None] - every[None, :, :2], axis=2).argmin(axis=1), 2]])
    corners = {k: end[np.nonzero(kinds == k)[0][0]] for k in (2, 3, 4)}
    print('front bumper: its corners', {k: c.round(3).tolist() for k, c in corners.items()}, 'foot', end[-1].round(3).tolist())
    end = np.vstack([end, end[-1] - [0, 0.25, 0]])
    arch = np.nonzero(kinds == 4)[0][0]
    way = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(end[:, :2], axis=0), axis=1))])
    arch, places = way[arch], np.arange(0, way[-1], 0.002)
    end = np.column_stack([np.interp(places, way, end[:, k]) for k in range(3)])
    end[0, 0] = 0
    out = np.gradient(end[:, :2], axis=0)
    out = np.column_stack([-out[:, 1], out[:, 0]]) / np.linalg.norm(out, axis=1)[:, None]  # the panel is on the right
    end[:, :2] -= 0.002 * out
    end[0, 0] = 0
    is_arch = places >= arch
    whole_ring = np.vstack([end[:, :2], [(-0.05, end[-1, 1]), (-0.05, end[0, 1])]])

    def spot(uv):  # each point's nearest place on the line, and how far inside it the point is
        near = np.concatenate([np.linalg.norm(part[:, None] - end[None, :, :2], axis=2).argmin(axis=1)
                               for part in np.array_split(uv, len(uv) // 500 + 1)])
        return near, np.linalg.norm(uv - end[near, :2], axis=1) * np.where(inside(whole_ring, uv), 1, -1)

    # The pins: the model's upper edge on the line's, as far out as the bonnet's corner; the flank where the line goes on
    # down; and places on the open face, at the source's depth.
    normal, beside = folds(co, tris)
    top = np.array(sorted({i for e, own in beside.items() if len(own) == 1 for i in e}))
    foot = top[co[top, 2] < -0.285]  # its lower edge, bent in under the lip
    top = top[(co[top, 2] > 0.19) & (co[top, 1] < -1.4)]
    top = top[np.argsort(co[top, 0])]
    uv = flat(co[top])[0]
    corner = corners[3][0]
    top, uv = top[uv[:, 0] < corner + 0.12], uv[uv[:, 0] < corner + 0.12]
    over = places < way_of(end, corners[3])
    beyond = np.column_stack(flat(seams['bonnet_side']))
    beyond = beyond[beyond[:, 0] > corner + 0.005]  # and on along the bonnet's side, so that the surface fills the corner
    beyond = np.vstack([end[over], beyond[np.argsort(beyond[:, 0])]])
    onto = np.column_stack([np.interp(uv[:, 0], beyond[:, 0], beyond[:, k]) for k in range(3)])
    along_line = np.arange(0, len(end), 8)
    along_line = along_line[~over[along_line] & (end[along_line, 1] > -0.30)]
    free = np.array(OPEN_FACE)
    free = free[spot(free)[1] > 0.03]
    depth = bare.mean_height(FRONT_VIEW, free)
    free, depth = free[~np.isnan(depth)], depth[~np.isnan(depth)]
    wanted = np.vstack([end[along_line], np.column_stack([free, depth])])
    for time in (1, 2):  # the first time the model has nothing yet at some of the places: they are held the second time
        face = BVHTree.FromPolygons(co.tolist(), tris[what == 'paint'].tolist())
        hits = [face.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(wanted[:, :2], 0.6), facing(wanted[:, :2]))]
        there = [k for k, hit in enumerate(hits) if hit]
        pins = np.vstack([co[top], [hits[k] for k in there]])
        goal = np.vstack([lift(onto[:, :2], onto[:, 2]), lift(wanted[there, :2], wanted[there, 2])])
        soft = np.concatenate([np.zeros(len(top)), np.where(np.array(there) < len(along_line), 0, 0.02)])
        _, first = np.unique(pins.round(3), axis=0, return_index=True)
        step = np.linalg.norm(goal - pins, axis=1)
        co = bent(pins[first], goal[first], soft[first])(co)
        co[:, 0] = np.where(co[:, 0] < 1e-4, 0, co[:, 0])
        if time == 1:  # the corner between the bonnet and the wing is steep and the model coarse there
            co, tris, came = split(co, tris, lambda p: np.linalg.norm(flat(p)[0] - corners[3][:2], axis=1) < 0.08, 0.025)
            what = what[came]
        print(f'front bumper: bent by {1000 * np.median(step):.0f} mm (median) and at most {1000 * step.max():.0f} at {len(first)} places')

    # Cut along the line, finer where the line turns, and what is left there put on it.
    turns = [corners[3][:2], *(np.array(p) for p in WING_TURN)]
    near_turn = lambda p: np.min([np.linalg.norm(flat(p)[0] - c, axis=1) for c in turns], axis=0) < 0.03  # noqa: E731
    co, tris, came = split(co, tris, near_turn, 0.018)
    what = what[came]
    co, tris, came = cut_off(co, tris, lambda p: spot(flat(p)[0])[1], near=0.003)
    what = what[came]
    uv, h = flat(co)
    near, inside_by = spot(uv)
    on_line = np.abs(inside_by) < 0.0031
    used = np.zeros(len(co), bool)
    used[tris] = True
    normal, beside = folds(co, tris)
    edge = [e for e, own in beside.items() if len(own) == 1 and on_line[e[0]] and on_line[e[1]] and what[own[0]] == 'paint']
    rim = np.array(sorted({i for e in edge for i in e}))
    gap = np.abs(h[rim] - end[near[rim], 2])
    print(f'front bumper: {len(rim)} points on the line, {1000 * np.median(gap):.1f} mm off its depth (median), at most {1000 * gap.max():.1f} '
          f'at {uv[rim[gap.argmax()]].round(3).tolist()}')
    rim_set = rim[gap < np.where(is_arch[near[rim]], 0.012, 0.025)]
    co[rim_set] = lift(end[near[rim_set], :2], end[near[rim_set], 2])

    # What nobody sees goes: neither from in front, nor from the sides, nor from a little over or under.
    whole, seen = BVHTree.FromPolygons(co.tolist(), tris.tolist()), np.zeros(len(tris), bool)
    twin = BVHTree.FromPolygons((co * [-1, 1, 1]).tolist(), tris[:, ::-1].tolist())
    normal, beside = folds(co, tris)
    for turn in np.radians(np.arange(-90, 91, 18)):
        for rise in np.radians((-25, -12, 0, 15, 40)):
            to = Vector((np.sin(turn) * np.cos(rise), -np.cos(turn) * np.cos(rise), np.sin(rise)))
            for t in np.nonzero(~seen & (normal @ np.array(to) > 0.02))[0]:
                for w in ((0.34, 0.33, 0.33), (0.9, 0.05, 0.05), (0.05, 0.9, 0.05), (0.05, 0.05, 0.9), (0.02, 0.49, 0.49), (0.49, 0.02, 0.49), (0.49, 0.49, 0.02)):
                    start = Vector(np.array(w) @ co[tris[t]]) + to * 3e-4
                    if whole.ray_cast(start, to)[0] is None and twin.ray_cast(start, to)[0] is None:
                        seen[t] = True
                        break
    seen |= np.isin(what, ('lens', 'amber'))
    print(f'front bumper: {seen.sum()} of {len(tris)} triangles a side are seen')
    tris, what = tris[seen], what[seen]
    normal, beside = folds(co, tris)

    # Its lower edge, which the floor's end is hung on, from the middle out.
    foot = foot[np.isin(foot, tris) & (inside_by[foot] > -0.001)]
    seams['bumper_low'] = co[foot[np.argsort(uv[foot, 0])]]
    last = rim_set[is_arch[near[rim_set]]]
    seams['bumper_low'] = np.vstack([seams['bumper_low'], co[last[co[last, 2].argmin()]]])  # and at the arch

    # A rolled edge along the line: under the neighbours, and round the arch 2.5 cm in, in black.
    edge = [(tris[own[0]], e) for e, own in beside.items() if len(own) == 1 and e[0] in set(rim_set.tolist()) and e[1] in set(rim_set.tolist())]
    uv, h = flat(co)
    points, rolled, tail = [*co], {'paint': [], 'black': []}, {}
    for tri, (a, b) in edge:
        if [a, b] not in [[tri[k], tri[k - 2]] for k in range(3)]:  # the way the triangle runs
            a, b = b, a
        dark = bool(is_arch[near[[a, b]]].all())
        for i in (a, b):
            if (i, dark) not in tail:
                tail[i, dark] = len(points)
                points.append(lift((uv[i] + (0 if dark else 0.0025) * out[near[i]])[None], h[i] - (0.025 if dark else 0.010))[0])
        rolled['black' if dark else 'paint'] += [(b, a, tail[a, dark]), (b, tail[a, dark], tail[b, dark])]
    points = np.array(points)
    sharp = [e for e, own in beside.items() if len(own) == 1 or len(own) == 2 and (normal[own[0]] @ normal[own[1]] < np.cos(np.radians(35))
                                                                                  or (what[own[0]] == 'black') != (what[own[1]] == 'black'))]
    uses = {'body_bumper_front': ('paint', 'black', 'reverse'), 'headlight': ('lens',), 'blinker': ('amber',)}
    show = []
    for name, colours in uses.items():
        groups = [(np.vstack([tris[what == c]]
                             + ([rolled[c]] if name.startswith('body') and rolled.get(c) else [])), c) for c in colours]
        index = np.unique(np.vstack([faces for faces, _ in groups]))
        new = np.full(len(points), -1)
        new[index] = np.arange(len(index))
        hard = [(new[a], new[b]) for a, b in sharp if new[a] >= 0 and new[b] >= 0]
        co = points[index]
        if name.startswith('body'):  # one part, its halves sharing the points on the car's middle
            twin = np.where(co[:, 0] == 0, np.arange(len(co)), 0)
            twin[co[:, 0] != 0] = len(co) + np.arange((co[:, 0] != 0).sum())
            hard = [e for e in hard if co[list(e), 0].any()]
            hard += [(twin[a], twin[b]) for a, b in hard]
            groups = [(np.vstack([new[faces], twin[new[faces]][:, ::-1]]), c) for faces, c in groups]
            made_of = [(name, np.vstack([co, co[co[:, 0] != 0] * [-1, 1, 1]]), groups)]
        else:
            made_of = [(name + '_L', co, [(new[faces], c) for faces, c in groups]),
                       (name + '_R', co * [-1, 1, 1], [(new[faces][:, ::-1], c) for faces, c in groups])]
        for part, co, faces in made_of:
            show.append(built(part, co, [(f.tolist(), c, True) for f, c in faces], hard, np.ones(len(co), bool), False))
            show[-1]['joins'] = 0
    print('front bumper:', {o.name: len(o.data.polygons) for o in show})
    return show


def way_of(line, point):
    """How far along a line with a point every 2 mm its nearest place to `point` is."""
    return 0.002 * np.linalg.norm(line[:, :2] - point[:2], axis=1).argmin()


made += front_bumper(os.path.splitext(args[0])[0] + '-bumper.blend')

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# to follow (handles, wipers, the plates), the mirrors, which stand free and are measured as sections, the wheel,
# which is measured in its own way, and the car's underside. All of it but the mirrors is marked as standing off
# the source, and blender/cast_check.py measures only its mesh.
# The hatch's glass lies lower than the panels round it: it is moved 4 mm in along its own normals (cast.py's
# sunk()). The windscreen's is not: the source has it lower than its black band already.
sunk(('body_hatch',))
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


def cut(point, normal, low, high):
    """The loop of such a cut whose middle lies between the car points `low` and `high`, closed: turning the same
    way round the normal every time and starting from its foremost point, so that the loops of a row of cuts
    match."""
    normal = np.asarray(normal, float)
    inside_it = [r for r in loops(point, normal) if np.all(r.mean(axis=0) >= low) and np.all(r.mean(axis=0) <= high)]
    assert inside_it, f'the source has no loop of its own in the cut at {point} there'
    r = max(inside_it, key=len)
    if np.cross(r, np.roll(r, -1, axis=0)).sum(axis=0) @ normal < 0:
        r = r[::-1]
    r = np.roll(r, -int(r[:, 2].argmax()), axis=0)
    return np.vstack([r, r[:1]])


def along(loop, places):
    """A closed loop's points at `places`, each a share (0 to 1) of the way round it."""
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(loop, axis=0), axis=1))])
    return np.stack([np.interp(np.asarray(places) * d[-1], d, loop[:, i]) for i in range(3)], axis=1)


def ring(point, normal, low, high, count):
    """That loop as `count` points evenly along it, so that the rings of a row of cuts match point for point."""
    return along(cut(point, normal, low, high), np.linspace(0, 1, count, endpoint=False))


# The door mirrors, loose parts: each a skin over sections of the source from its foot on the door out to its tip,
# every one a loop of its own in an upright cut along the car (the source has such loops from x = 0.79 to 0.96);
# the first is used once more 4 cm in, inside the door, where the housing runs into its foot and has no loop of
# its own. The glass is the part of the skin that looks backwards inside the frame round the housing's rear face
# (12 mm wide): the same places in every ring, read off the ring in the housing's middle, so that its edge runs
# along the skin's own edges. Body colour, as the texture has them.
STATIONS, FRAME = (0.79, 0.805, 0.82, 0.84, 0.86, 0.88, 0.90, 0.92, 0.94, 0.96), 0.012
housing = np.array([ring((x, 0, 0), (1, 0, 0), (x - 0.01, 0.25, 0.05), (x + 0.01, 0.65, 0.65), 24) for x in STATIONS])
central = housing[STATIONS.index(0.88)]
edge = np.roll(central, -1, axis=0) - central  # from each place in the ring to the next
rear = (np.abs(edge[:, 2]) < 0.5 * np.linalg.norm(edge, axis=1)) & (central[:, 2] < central[:, 2].mean())
PLACES = [j for j in range(len(central)) if rear[j] and min(central[j, 1], central[(j + 1) % len(central), 1]) > central[:, 1].min() + FRAME
          and max(central[j, 1], central[(j + 1) % len(central), 1]) < central[:, 1].max() - FRAME]
SPANS = [k + 1 for k in range(len(STATIONS) - 1) if STATIONS[k] >= 0.82 and STATIONS[k + 1] <= 0.94]
housing = np.concatenate([housing[:1] - [0.04, 0, 0], housing])
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(housing), -1, 3))
    glass = [f for j in PLACES for k in SPANS for f in bands[j][2 * k:2 * k + 2]]
    foot = [f for band in bands for f in band[:2]]
    paint = [f for j, band in enumerate(bands) for k in range(1, len(housing) - 1) for f in band[2 * k:2 * k + 2]
             if j not in PLACES or k not in SPANS]
    put('mirror' + tag, None, points, {'paint': paint, 'glass': glass, ('paint', False): foot + ends}, measured=True)


def on_panels(view, uv, side=1):
    """The built panels' height at 2D points of a view, as rays cast in the view find it."""
    lift, flat, facing = frame(view, side)
    hits = [tree.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(uv, 3), facing(uv))]
    assert all(hits), f'a part in the view {view} lies on nothing'
    return np.array([flat(np.array([x]))[1][0] for x in hits])


# The door handles, as the textured source shows them from the side: a flap 16 by 4 cm in the body's colour in a
# shallow pocket, whose edge is a thin dark line. The door is cast even under the handle, so the pocket is its
# outline, laid on the door, and the flap stands on the door instead of in it.
HANDLE = (-0.68, 0.32)
for side, tag in ((1, '_L'), (-1, '_R')):
    turn = np.linspace(0, 2 * np.pi, 33)
    put('body_door' + tag, 'black', *laid(tree, 'side', HANDLE + np.column_stack([0.09 * np.cos(turn), 0.03 * np.sin(turn)]),
                                          (-0.002, 0.002), 0.001, side, closed=True))
    put('body_door' + tag, 'paint', *laid(tree, 'side', np.array(HANDLE) + [(-0.07, -0.004), (0.07, -0.004)], (-0.012, 0.012),
                                          0.006, side))
# The number plates, loose parts: blank plates (no text: the car is fictional), 52 by 12 cm. The front one stands
# where the front bumper's model has it, on its face over the air intake; the rear one in its recess in the bumper,
# 12 mm off the floor.
PLATE = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
EDGES = sorted({tuple(sorted((f[i], f[(i + 1) % 4]))) for f in PLATE for i in range(4)})  # a plate is flat: all sharp
for name, view, (low, high) in (('plate_front', FRONT_VIEW, (-0.067, 0.053)), ('plate_rear', REAR_VIEW, (-0.105, 0.015))):
    face = on_panels(view, np.array([(x, y) for x in (0.0, 0.09, 0.18, 0.26) for y in np.linspace(low, high, 5)])).max() + 0.014
    corners = frame(view, 1)[0](np.array([(x, y) for _ in (0, 1) for x in (-0.26, 0.26) for y in (low, high)]),
                                np.repeat([face - 0.012, face], 4))
    put(name, 'plate', corners, solid(corners, PLATE, corners.mean(axis=0)), EDGES)
# The mud flaps behind the wheels, loose parts in the body's colour as the texture has them: plain slabs where the
# source's hang (read off the textured source seen from the side). (x from and to, y from and to, z from and to.)
for name, xs, ys, zs in (('flap_front', (0.70, 0.85), (-0.37, -0.13), (0.582, 0.597)), ('flap_rear', (0.68, 0.829), (-0.31, -0.12), (-1.975, -1.96))):
    for side, tag in ((1, '_L'), (-1, '_R')):
        put(name + tag, 'paint', *box(sorted((side * xs[0], side * xs[1])), (-zs[1], -zs[0]), ys))


# A black sheet behind the air intake, just behind the back its own model has there, whose ends stand open.
put('body_bumper_front', 'black', blender([(x, y, 1.455) for y in (-0.29, 0.0) for x in (-0.62, 0.62)]), [(0, 1, 3), (0, 3, 2)])

# The slit across the rear bumper, over the bar under it. Both its edges go 3 cm in and the source has nothing
# behind them, so from behind and below one saw through it into the car: a black back stands 2.5 cm behind the
# bar's face, from under the bar's upper edge to over the slit's, with a roof from there forwards to behind the
# bumper's face.
lift = frame(REAR_VIEW, 1)[0]
across = np.linspace(-0.54, 0.54, 37)
upper, lower = (np.interp(np.abs(across), *np.array(MEASURED[name][1]).T) for name in ('slit_top', 'valance_top'))
face = on_panels(REAR_VIEW, np.column_stack([across, upper + 0.015]))
back = on_panels(REAR_VIEW, np.column_stack([across, lower - 0.012])) - 0.025
points = np.vstack([lift(np.column_stack([across, lower - 0.006]), back), lift(np.column_stack([across, upper + 0.008]), back),
                    lift(np.column_stack([across, upper + 0.008]), face - 0.02)])
n = len(across)
put('body_bumper_rear', 'black', points, solid(points, [(r * n + k, r * n + k + 1, (r + 1) * n + k + 1, (r + 1) * n + k)
                                                        for r in (0, 1) for k in range(n - 1)], points.mean(axis=0) + (0, -0.3, 0.2)))
# The grip in the hatch's lower edge, a notch in its seam to the panel between the lamps, where the two panels'
# edges part and one saw in between them: a black back 12 mm behind the panels.
grip = np.array([(-0.10, 0.235), (0.10, 0.235), (0.10, 0.295), (-0.10, 0.295)])
points = lift(grip, np.full(4, on_panels(REAR_VIEW, np.array([(0.0, 0.22), (0.0, 0.31)])).min() - 0.012))
put('body_rear', 'black', points, solid(points, [(0, 1, 2, 3)], points.mean(axis=0) + (0, -0.3, 0)))

# The wheel: the left front one, as the game takes it. WHEEL is the middle of the source's front wheel, where its
# rim is measured: all four of the source's rims are roundest about y = -0.192 (blender/cast_wheel.py's circle
# through the tyre's lower edge puts the middle 5 cm too high). The rim reaches out to r = 0.19 to 0.20 there, a
# 15 inch one, and the tyre's tread lies on a circle of 0.29 m. The tyre is a 195/55 R15's section (radius, x)
# turned round the axle from bead to bead, 0.60 m across, which is what the physics has. FRONT and BACK are where
# the game's physics puts the wheels: the wheel is moved there once its rim is measured. The rim's flange reaches
# FLANGE out over the bead, as a real one does, its face at x = 0.084, and the tyre's sidewall stays behind it, at
# LIP, to the flange's top: bulging out from a bead at 0.085, it lay in front of the flange and hid it, and the rim
# showed 0.63 of the tyre across where the photographs show 0.70.
WHEEL, BEAD, FLANGE, LIP, TREAD = (0.7475, -0.19, 0.977), 0.1905, 0.0175, 0.080, 0.30
FRONT, BACK = (0.74, -0.19, 0.977), (0.7375, -0.19, -1.593)
TYRE = [(BEAD, -0.085, 'rubber'), (BEAD + FLANGE, -0.085, 'rubber'), *tyre_section([(0.23, 0.0975)], TREAD),  # the Sora II's shoulder (blender/cast_tyre.py)
        (BEAD + FLANGE, LIP, 'rubber'), (BEAD, LIP, 'white'), (BEAD - 0.004, LIP, None)]  # the last band only gives the wheel the rim's colour
TYRE = [(r, WHEEL[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
tyre_cuts(put, blender, WHEEL, 0.0975, TREAD)
# Five wheel nuts on the hub's floor, each in line with every other spoke, as the photographs show them (the
# spokes' middles lie at 14 degrees and every 36 from there, from straight ahead upwards, measured on the source's
# four wheels). The source's texture draws them as dark spots, scattered, and dark they are.
for turn in np.radians(13.7 + 72 * np.arange(5)):
    nut = [(WHEEL[0] + x, WHEEL[1] + 0.045 * np.sin(turn), WHEEL[2] + 0.045 * np.cos(turn)) for x in (0.070, 0.083)]
    put('wheel', 'dark', *rod(*blender(nut), 0.008, 6))

# The car's underside, laid out for front-wheel drive with the engine across the car: a flat black floor above the
# skirts' lower edge; over each wheel half a barrel 5 cm clear of the tyre, from a wall at |x| = 0.45 out to 0.80,
# which is inside the wings; under the floor the engine with the gearbox beside it, a cross member, drive shafts
# to the front hubs, lower arms, a fuel tank ahead of the rear axle and the exhaust down the car to a silencer
# behind the right rear wheel. Nothing hangs lower than LOWEST, just above the skirts' lower edge, so none of it
# shows under the car from the side. It is closed all round, so that nobody sees in under the car or through it:
# the floor's ends reach out to the bumpers' lower edges, its sides down to the skirts', and the skirts' ends are
# capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.225, -0.275, 0.35, 0.45, 0.80
END = HOUSE * np.cos(np.radians(15))  # from an axle to where its barrel ends, level with the floor
AHEAD, BEHIND, BETWEEN = FRONT[2] + END, BACK[2] - END, (FRONT[2] - END, BACK[2] + END)


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


def apron(edge, z):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out along the bumper's lower
    seam `edge` (from the car's middle outwards), 4 mm up it (where its rolled edge ends), and back along the end
    of the wheel house."""
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) + [0, 0, 0.004]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    down = sum(np.cross(points[b] - points[a], points[c] - points[a])[2] for a, b, c in fan)
    put('body_floor', 'black', points, fan if down < 0 else [t[::-1] for t in fan])  # one way, all of it: down


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
# Under the rear bumper the edge is the built bar's and the built face's, 6 mm over their lower seams and 6 mm
# behind their surfaces: the bar is one section swept along it, which leaves the source, and its seam with it, by
# a centimetre or two at places.
lift, flat, _ = frame(REAR_VIEW, 1)
_rear_edge = np.vstack([flat(seams[name])[0][keep(flat(seams[name])[0][:, 0])] for name, keep in
                        (('valance_low', lambda s: (s > 0) & (s < 0.60)), ('rear_low', lambda s: s > 0.61))]) + [0, 0.006]
_rear_edge = lift(_rear_edge, on_panels(REAR_VIEW, _rear_edge) - 0.006)  # from the middle outwards
for side in (1, -1):
    apron(seams['bumper_low'][seams['bumper_low'][:, 0] > 0] * [side, 1, 1], AHEAD)
    apron(_rear_edge[_rear_edge[:, 0] > 0] * [side, 1, 1], BEHIND)
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the skirt's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    low = seams['skirt_low'][np.argsort(seams['skirt_low'][:, 1])]  # Blender's Y is -z: from the front backwards
    zs = np.linspace(*BETWEEN, 7)
    xs = np.interp(-zs, low[:, 1], low[:, 0]) - 0.004
    xs = np.maximum(xs, np.median(xs) - 0.02)  # the seam's last point lies on the skirt's end, 13 cm further in
    ys = np.interp(-zs, low[:, 1], low[:, 2]) + 0.004
    for k in range(6):
        plate([(side * 0.74, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k + 1], ys[k + 1], zs[k + 1]),
               (side * 0.74, FLOOR, zs[k + 1])])
    for k, wheel in ((0, FRONT), (6, BACK)):
        points = blender([(side * 0.74, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k], FLOOR, zs[k])])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2)], blender((side * 0.76, FLOOR, 2 * zs[k] - wheel[2]))[0]))
    for (_, y, z), lips in ((FRONT, ('arch_front',)), (BACK, ('arch_rear',))):
        turn = np.radians(np.linspace(-15, 195, 13))
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
        # A flange from the barrel's outer end to the arch's lip, each of the lip's points to the barrel's end at
        # its own angle round the axle: nobody sees past the lip into the car. It starts behind the panels' skin,
        # 3 mm under the lip's seam and 3 mm further from the axle, so no slit shows between a rolled edge and it.
        lip = np.vstack([seams[name] for name in lips])
        lip = np.column_stack([lip[:, 0] - 0.003, lip[:, 2], -lip[:, 1]])  # the left side's, as car points
        angle = (np.degrees(np.arctan2(lip[:, 1] - y, lip[:, 2] - z)) + 90) % 360 - 90
        lip[:, 1:] += 0.003 * np.column_stack([np.sin(np.radians(angle)), np.cos(np.radians(angle))])
        lip, angle = lip[np.argsort(angle)], np.sort(angle)
        keep = np.append(True, np.diff(angle) > 0.5)
        lip, angle = lip[keep], angle[keep]
        # The barrel is twelve flat faces: the flange ends on them, with a point at each of their edges, not on
        # the circle through those (4 mm further out in a face's middle, a slit of light).
        edges = np.linspace(-15, 195, 13)
        edges = edges[(edges > angle[0] + 0.5) & (edges < angle[-1] - 0.5)]
        lip = np.vstack([lip, np.column_stack([np.interp(edges, angle, lip[:, k]) for k in range(3)])])
        angle = np.concatenate([angle, edges])
        lip, angle = lip[np.argsort(angle)], np.clip(np.sort(angle), -15, 195)
        middle = -15 + 17.5 * (np.clip((angle + 15) // 17.5, 0, 11) + 0.5)  # of the face each angle lies on
        reach = HOUSE * np.cos(np.radians(8.75)) / np.cos(np.radians(angle - middle))
        angle = np.radians(angle)
        end = np.column_stack([np.full(len(lip), RIM), y + reach * np.sin(angle), z + reach * np.cos(angle)])
        points, n, faces = blender(np.vstack([lip, end]) * [side, 1, 1]), len(lip), []
        for k in range(n - 1):
            for t in ((k, k + 1, n + k), (k + 1, n + k + 1, n + k)):
                a, b, c = points[list(t)]
                out = (a + b + c) / 3 - blender((0, y, z))[0]
                out[0] = -side * 0.1  # from the axle to the triangle; one that stands across the car looks out of it
                if np.linalg.norm(np.cross(b - a, c - a)) > 1e-9:  # under the barrel's ends its two points are one
                    faces.append(t if np.cross(b - a, c - a) @ out < 0 else t[::-1])
        put('body_floor', 'black', points, faces)
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.33, 0.25), (LOWEST, FLOOR), (1.03, 1.37)),  # the engine, across the car
                           ('chrome', (0.25, 0.44), (-0.27, FLOOR), (1.01, 1.33)),  # the gearbox beside it
                           ('dark', (-0.44, 0.44), (-0.265, FLOOR), (0.55, 0.61)),  # front cross member
                           ('dark', (-0.36, 0.30), (-0.265, FLOOR), (-1.20, -0.82)),  # fuel tank
                           ('dark', (-0.34, -0.16), (LOWEST, FLOOR), (-0.60, -0.05))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.247
RODS = [('dark', 0.028, 6, (-0.10, PIPE, 1.03), (-0.25, PIPE, -0.05)),  # exhaust: from the engine to the silencer
        ('dark', 0.028, 6, (-0.25, PIPE, -0.60), (-0.39, PIPE, -1.30)),  # and on beside the tank to the rear silencer
        ('dark', 0.028, 6, (-0.39, PIPE, -1.30), (-0.39, PIPE, -2.00))]
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.14, -0.245, FRONT[2]), (side * 0.60, FRONT[1], FRONT[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.255, 0.60), (side * 0.62, -0.235, 0.95)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.30, -0.255, -1.25), (side * 0.62, -0.235, -1.55))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it, where the source has it seen from behind: the rear
# silencer, a can along the car under the right end of the bumper, dark as the underside is, and one tail pipe out
# of it, 9 cm across at its bright tip, with a black bore.
EXHAUST = (-0.39, -0.24)
put('exhaust', 'dark', *rod(blender((EXHAUST[0], -0.23, -2.00))[0], blender((EXHAUST[0], -0.23, -2.32))[0], 0.065, 12))
for colour, radius, sides, start, end in (('dark', 0.038, 12, -2.30, -2.40), ('chrome', 0.045, 12, -2.40, -2.50),
                                          ('black', 0.032, 12, -2.47, -2.502)):
    put('exhaust', colour, *rod(*(blender((*EXHAUST, z))[0] for z in (start, end)), radius, sides))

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
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). As it comes a plain 264 mm disc and a
# small grey caliper; with Fyrkolvsok ('calipers', src/career/career.ts) a 300 mm one, slotted and drilled, and a
# longer red caliper. DEEP is the floor the source has behind its windows. The caliper is ahead of the front axle, as
# on the photographs.
DEEP = 0.03
BRAKE = lay_brakes(put, blender, WHEEL, DEEP, 0.132, 0.150, 15, 'calipers', front=0.055)

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
# The wing is cast from above, as its upper skin with its edge 2.5 cm down all round: its underside is that skin once
# more, 2.5 cm lower and turned over, so that the blade is closed seen from below. Not a cast surface: marked as a
# rolled edge is.
under = bmesh.new()
under.from_mesh(bpy.data.objects['wing'].data)
is_lip = under.faces.layers.bool['lip']
copy = bmesh.ops.duplicate(under, geom=[f for f in under.faces if not f[is_lip]])['geom']
for v in copy:
    if isinstance(v, bmesh.types.BMVert):
        v.co.z -= 0.025
lower = [f for f in copy if isinstance(f, bmesh.types.BMFace)]
for f in lower:
    f[is_lip] = True
bmesh.ops.reverse_faces(under, faces=lower)
under.to_mesh(bpy.data.objects['wing'].data)
under.free()
for name in ('body_floor', 'body_bumper_rear', 'foglight', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('exhaust', (EXHAUST[0], EXHAUST[1], -2.25))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'blinker_L', 'blinker_R', 'taillight_L', 'taillight_R', 'foglight',
             'mirror_L', 'mirror_R', 'wing', 'plate_front', 'plate_rear', 'flap_front_L', 'flap_front_R', 'flap_rear_L', 'flap_rear_R'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's from outside along the axle, about the wheel's middle: white as
# the texture has it, its face whole with the source's ten windows cut in it, which leaves ten spokes that taper
# from the hub out to a broad lip. The source's windows are shallow near the hub (1 to 2 cm), so a spoke counts
# from 6 mm proud of them (thick), not the tool's 15: with that only a ring of slots was left of them. The hub is
# the source's dish with a nub in its middle. Behind the windows the source has a floor 3 cm out from the wheel's
# middle, grey in the texture out to r = 0.13 and dark outside that: the brake disc, at that depth, and dark grey,
# since the game's bare steel is as light as the rim's white and the spokes did not show against it.
rim(load(args[0]), 5, 'white', BEAD, TYRE[0][1] - WHEEL[0], thick=0.012, deep=DEEP, dish=(0.06, 0.022), windows=True,
    flange=FLANGE, brake='dark')
bpy.data.objects['wheel'].location = Vector(blender(FRONT)[0])
wheel = bpy.data.objects['wheel'].data
wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    copy = bpy.data.objects.new('wheel_ref', bpy.data.objects['wheel'].data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
place_brakes(blender, BRAKE, WHEEL, bpy.data.objects['wheel'])
shown = reference(source)
parked_wipers(((-478, 365), (-435, 379), (90, 385)), ((157, 369), (155, 384), (556, 372)))
bpy.ops.wm.save_as_mainfile(filepath=args[1])


def fit_pillar_feet():
    """Continue the lower A-pillar down the door seam to the front wing."""
    # The cast sees the pillar from above and the door from the side. The
    # latter catches the mirror plinth, putting the two returns up to 37 mm
    # apart. Use one quadratic profile through the unobstructed sections of
    # cast-source and tuck both edges into the same groove. Units are mm.
    for side, suffix in ((1, 'L'), (-1, 'R')):
        scale = np.array([side, -1, 1])*1000
        pillar, door, wing = (bpy.data.objects['body_'+part+'_'+suffix].data
                              for part in ('quarter', 'door', 'wing'))

        def locate(mesh, point):
            co = Vector(point/scale)
            return min(mesh.vertices, key=lambda v: (v.co-co).length_squared)

        def move(mesh, point, target):
            vertex = locate(mesh, point)
            assert (vertex.co-Vector(point/scale)).length < .001, (mesh.name, point)
            vertex.co = target/scale

        # Pick the skin and its return separately where the folded edge is
        # only a few mm deep. Take both lists before moving either one.
        corner = (744, 425, 339)
        for mesh in (pillar, door):
            lip = mesh.attributes['lip'].data
            folds = {i for f in mesh.polygons if lip[f.index].value for i in f.vertices}
            skin = {i for f in mesh.polygons if not lip[f.index].value for i in f.vertices}
            xyz = np.array([v.co[:] for v in mesh.vertices])*scale

            def rail(ids):
                return sorted((i for i in ids if 702 < xyz[i, 0] < 768 and
                               262 < xyz[i, 1] < 428 and 333 < xyz[i, 2] < 446 and
                               586 < xyz[i, 2]+.6*xyz[i, 1] < 609), key=lambda i: xyz[i, 1])

            edge, back = rail(skin & folds), rail(folds - skin)
            assert len(edge) == len(back) == 6, (mesh.name, xyz[edge], xyz[back])
            for i, j, d in zip(edge, back, (265, 292, 359, 396, 415, 425)):
                t = (d-265)/160
                x = 706 + 43*t - 4*t*(1-t)
                z = 439 - 96*t - 4*t*(1-t)
                if mesh == pillar:
                    mesh.vertices[i].co = (x, d-1, z+2)/scale
                else:
                    mesh.vertices[i].co = (x+3, d-2, z-2)/scale
                mesh.vertices[j].co = (corner if d == 425 else (x-5, d, z-2))/scale

        # The last cast triangle doubles back over the pillar. Lay its
        # middle station along the wing instead, with the return halfway
        # along the matching inner edge so the three folds close together.
        move(pillar, (763, 420, 378), (739, 431, 353))
        move(pillar, (765, 416, 377), (735.5, 430.5, 347.5))
        move(wing, (751, 428, 340), (751, 428, 342))
        move(wing, (748, 425, 338), corner)
        for mesh in (pillar, door, wing):
            mesh.update()


if GAME:  # the car's own file: without the source, which stays out of the repository
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    fit_handles('kaze18r')
    fit_mirrors('kaze18r')
    fit_filler('kaze18r')
    fit_rear_wiper('kaze18r')
    fit_antennas('kaze18r')
    fit_pillar_feet()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
