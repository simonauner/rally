"""
Builds the Nami 1.6 Roadster as cast panels from its high-resolution source, into a new file (see blender/cast.py
for the method, and blender/bayern3/cast_body.py, the recipe this one is written after): a small Japanese
two-seat roadster from around 1990 with pop-up headlamps, here with its hardtop on.

    blender -b --factory-startup -P blender/nami16/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/ljung1600/ljung1600.blend source.blend 2.077 0 0.058 0.23 set

The car had no game model before this one, so the last line sets the frame by hand (`set`; the Ljung's model is
named only because the tool wants one). The scale gives the car its real length, 3.95 m (its width is then 1.63 m
and its height 1.23 m); the shifts put the tyres' lower edge at y = -0.47, the middle between the axles on z = 0
and the body's middle on x = 0. The source's wheelbase is then 2.355 m, 9 cm longer than the real car's, and its
wheels 0.323 m in radius: the game's physics follow the model's wheelbase.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cast import (Source, banded, box, built, collection, crossing, joined, knit, laid, met, panel,  # noqa: E402,F401
                  reference, rested, rod, seam, sheet, skinned, solid, sunk, turned)
from cast_part import delivered  # noqa: E402
from patch import frame, load  # noqa: E402,F401
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from rim import replace as rim  # noqa: E402,F401
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402
import cast_lamp  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']


def circle(middle, radius, step=20):
    """A circle as a closed line of points every `step` degrees."""
    return [(round(middle[0] + radius * math.cos(math.radians(a)), 4),
             round(middle[1] + radius * math.sin(math.radians(a)), 4)) for a in range(0, 360, step)]


def rounded(a0, a1, b0, b1, radius, step=15):
    """A rectangle with rounded corners as a closed line of points, from the middle of its side at `a0` up and
    round over `b1`: a lamp's outline."""
    points = [(a0, (b0 + b1) / 2)]
    for (x, y), first in (((a0 + radius, b1 - radius), 180), ((a1 - radius, b1 - radius), 90),
                          ((a1 - radius, b0 + radius), 0), ((a0 + radius, b0 + radius), -90)):
        points += [(round(x + radius * math.cos(math.radians(first - a)), 4),
                    round(y + radius * math.sin(math.radians(first - a)), 4)) for a in range(0, 91, step)]
    return points + points[:1]


def cut(points, start, end):
    """The run of a closed line of points from the one nearest `start` on to the one nearest `end`."""
    ring = points[:-1]
    i, j = (min(range(len(ring)), key=lambda k: math.dist(ring[k], at)) for at in (start, end))
    return ring[i:j + 1] if i <= j else ring[i:] + ring[:j + 1]


# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the shoulder and the top beside the bonnet are all seen within some 30 degrees.
WING_VIEW = ('wrap', 0.50, 0.02, 0.20)
# The view the hardtop is seen in: unrolled round an axis along the car's middle at y = 0, from which its roof, its
# pillars down to their feet on the rear wings and its rear window are all seen within some 30 degrees. The second
# coordinate is the way round from level at a radius of 0.70 m: the car's middle is at 1.0996.
TOP_VIEW = ('wrap', 0.0, 0.0, 0.70)
MIDDLE = 0.70 * math.pi / 2
# The view the rear wings are seen in: the side view tipped up 30 degrees and turned 40 towards the rear, which sees
# the flank, the shoulder beside the boot lid and the turn in towards the tail.
QUARTER_VIEW = ('tilt', 30, 40)
# The view the boot lid is seen in: from behind and 45 degrees above, which sees its top and its rear face.
BOOT_VIEW = ('tilt', 45, 90)
# The view the nose above its crease is seen in: from 35 degrees above and 50 degrees to the side of straight ahead,
# which sees one half of it from the car's middle round to the flank.
NOSE_VIEW = ('tilt', 35, -50)
# The views the tail and the two bumpers are unrolled in, each round a guide some centimetres inside it.
REAR_VIEW = ('round', 0.35, 1.83, 0.33, -1)
REAR_BUMPER_VIEW = ('round', 0.35, 1.93, 0.36, -1)
FRONT_VIEW = ('round', 0.35, 1.82, 0.37, 1)
# The tail lamp's outline in the tail's view: 28 cm wide and 14 high with corners of 6 cm, from the grooves round it
# (followed in the height along its upper and lower edges and across its two ends).
LAMP = rounded(0.3575, 0.636, 0.141, 0.283, 0.06)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). "Followed in the height" means with blender/cast_follow.py
# (the mean of the car's two sides); "followed in the colours" means as the darkest place across a thin dark line of
# the source's texture, drawn as a map in the view named (blender/cast_colours.py), on the car's left side.
MEASURED = {
    # The door's front shut line, 0.3-1.6 mm deep and a dark line in the colours, followed in both from under the
    # sill's line up to y = 0.25 on the shoulder, where it turns in over the wing's top ('pillar_foot').
    'door_front': ('side', [(0.5045, -0.29), (0.5045, -0.25), (0.5045, -0.21), (0.508, -0.17), (0.514, -0.15),
                            (0.518, -0.13), (0.523, -0.11), (0.527, -0.09), (0.532, -0.07), (0.534, -0.05),
                            (0.538, -0.03), (0.540, -0.01), (0.540, 0.01), (0.5415, 0.03), (0.542, 0.05),
                            (0.542, 0.07), (0.5425, 0.09), (0.5425, 0.11), (0.541, 0.13), (0.538, 0.15),
                            (0.537, 0.17), (0.536, 0.19), (0.5345, 0.21), (0.5305, 0.23), (0.527, 0.25)]),
    # The door's rear shut line, a dark line in the colours (next to no depth above the sill's line), followed
    # there: it leans back from the sill up to the waist and stands nearly upright from there to the belt. The
    # ends run it on.
    'door_rear': ('side', [(-0.4465, -0.29), (-0.449, -0.27), (-0.458, -0.25), (-0.468, -0.23), (-0.475, -0.21),
                           (-0.480, -0.19), (-0.494, -0.17), (-0.508, -0.15), (-0.520, -0.13), (-0.531, -0.11),
                           (-0.542, -0.09), (-0.550, -0.07), (-0.558, -0.05), (-0.568, -0.03), (-0.575, -0.01),
                           (-0.582, 0.01), (-0.587, 0.03), (-0.593, 0.045), (-0.598, 0.065), (-0.603, 0.085),
                           (-0.606, 0.105), (-0.608, 0.125), (-0.612, 0.145), (-0.611, 0.165), (-0.613, 0.185),
                           (-0.613, 0.20), (-0.614, 0.22), (-0.612, 0.24), (-0.611, 0.26), (-0.609, 0.28),
                           (-0.605, 0.30), (-0.597, 0.32), (-0.591, 0.34), (-0.580, 0.36), (-0.572, 0.375)]),
    # The groove between the doors' lower edge and the sill, 3-5 mm deep, followed in the height between the arches'
    # openings, under the quarter panel, the door and the wing. The ends run it on to the arches.
    'sill': ('side', [(-0.797, -0.181), (-0.75, -0.180), (-0.70, -0.179), (-0.60, -0.177), (-0.50, -0.177),
                      (-0.40, -0.1775), (-0.30, -0.178), (-0.20, -0.1785), (-0.10, -0.1785), (0.0, -0.1785),
                      (0.10, -0.1785), (0.20, -0.1775), (0.30, -0.177), (0.40, -0.1775), (0.50, -0.1775),
                      (0.60, -0.177), (0.70, -0.179), (0.75, -0.180), (0.791, -0.181)]),
    # The belt: the door's upper edge, 5 mm under the brink where its skin ends against the window's opening
    # (followed in the height as the place it drops most), from behind the door's rear shut line to the foot of the
    # A-pillar. It dips 2 cm towards the door's middle. The mirror stands on it between z = 0.03 and 0.17.
    'belt': ('side', [(-0.64, 0.372), (-0.58, 0.366), (-0.54, 0.359), (-0.50, 0.356), (-0.46, 0.3545), (-0.42, 0.353),
                      (-0.38, 0.3525), (-0.34, 0.351), (-0.30, 0.3495), (-0.26, 0.348), (-0.22, 0.347),
                      (-0.18, 0.3465), (-0.14, 0.3455), (-0.10, 0.3445), (-0.06, 0.3435), (-0.02, 0.3425),
                      (0.02, 0.3415), (0.10, 0.3405), (0.14, 0.3415), (0.18, 0.343), (0.22, 0.345), (0.26, 0.347),
                      (0.30, 0.349), (0.34, 0.3515), (0.38, 0.3535), (0.42, 0.358), (0.46, 0.363), (0.50, 0.368)]),
    # The door's front shut line on over the wing's shoulder, seen from above: from where 'door_front' ends on the
    # flank in to the windscreen's lower corner, the foot of the A-pillar. Read off a map of the height at half a
    # millimetre (a groove of under 0.1 mm). The first and last points run it on.
    'pillar_foot': ('top', [(0.765, 0.527), (0.75, 0.5225), (0.73, 0.509), (0.71, 0.495), (0.69, 0.475),
                            (0.67, 0.455), (0.655, 0.441), (0.645, 0.4325), (0.63, 0.42)]),
    # The bonnet's shut line on the wing's top, 0.2-0.4 mm deep, followed in the height from the pop-up lamp's
    # opening back to z = 0.50. Behind the bonnet's rear corner (z = 0.47) the line is PLACED: run on past the end of
    # the cowl to the windscreen's lower corner, the wing's inner edge all the way.
    'bonnet_side': ('top', [(0.648, 0.428), (0.640, 0.436), (0.627, 0.452), (0.6175, 0.47), (0.6155, 0.50),
                            (0.6145, 0.54), (0.6125, 0.58), (0.6125, 0.62), (0.613, 0.66), (0.6115, 0.70),
                            (0.6105, 0.74), (0.609, 0.78), (0.6105, 0.82), (0.6095, 0.86), (0.6085, 0.90),
                            (0.608, 0.94), (0.6095, 0.98), (0.6095, 1.02), (0.6095, 1.06), (0.6105, 1.10),
                            (0.6095, 1.14), (0.610, 1.18), (0.610, 1.22), (0.6105, 1.26), (0.611, 1.30),
                            (0.6115, 1.34), (0.613, 1.38), (0.6145, 1.42), (0.615, 1.46)]),
    # The bonnet's rear edge against the black cowl: where the paint ends in the colours seen from above (the
    # height has no step there), from the car's middle out to the bonnet's rear corner. The last point runs it on.
    'bonnet_rear': ('top', [(-0.02, 0.645), (0.0, 0.645), (0.10, 0.642), (0.20, 0.632), (0.30, 0.618), (0.35, 0.610),
                            (0.40, 0.598), (0.45, 0.582), (0.50, 0.560), (0.55, 0.533), (0.58, 0.508), (0.60, 0.492),
                            (0.6175, 0.47), (0.63, 0.455)]),
    # The bonnet's front edge against the bumper, a groove 0.2 mm deep, followed in the height from the car's
    # middle out to the pop-up lamp's opening. The last point runs it on.
    'bonnet_front': ('top', [(-0.02, 1.727), (0.0, 1.727), (0.04, 1.725), (0.08, 1.724), (0.12, 1.723),
                             (0.16, 1.721), (0.20, 1.7195), (0.24, 1.717), (0.28, 1.716), (0.32, 1.714),
                             (0.36, 1.712)]),
    # The opening the pop-up lamp stands in, in the bonnet's front corner, seen from above. The lamp's lid is
    # raised 7 to 21 cm over it; its hinge is the groove along its rear edge (1 mm deep, followed in the height),
    # which is the opening's rear edge. Its inner and outer edges are PLACED 4 mm outside the lid's own, from
    # sections across it (the lid's sides fall to the bonnet at x = 0.356 and to the wing at x = 0.608-0.618).
    'lid_rear': ('top', [(0.34, 1.458), (0.37, 1.4555), (0.40, 1.452), (0.43, 1.444), (0.46, 1.441), (0.49, 1.441),
                         (0.52, 1.443), (0.55, 1.447), (0.58, 1.453), (0.615, 1.459), (0.63, 1.461)]),
    'lid_inner': ('top', [(0.351, 1.44), (0.351, 1.50), (0.351, 1.60), (0.351, 1.68), (0.351, 1.73)]),
    'lid_outer': ('top', [(0.621, 1.44), (0.621, 1.50), (0.621, 1.60), (0.619, 1.64), (0.616, 1.663)]),
    # The seam between the wing and the bumper, seen from above and from the side of straight ahead: a dark line in
    # the source's colours (next to no depth), read off a map of them row by row, from the outer front corner of
    # the lamp's opening out over the shoulder and down the flank, leaning back, to the crease. It starts on that
    # corner, where the opening's outer edge ends; the last two points run it on over the crease.
    'wing_front': (NOSE_VIEW, [(0.598, -0.808), (0.59, -0.811), (0.58, -0.8175), (0.5705, -0.825), (0.5605, -0.8325),
                               (0.548, -0.84), (0.5375, -0.8475), (0.5305, -0.855), (0.521, -0.8625),
                               (0.5145, -0.87), (0.505, -0.8775), (0.498, -0.885), (0.491, -0.8925), (0.486, -0.90),
                               (0.4785, -0.9075), (0.4715, -0.915), (0.4645, -0.9225), (0.459, -0.93),
                               (0.4535, -0.9375), (0.45, -0.945), (0.4485, -0.9525), (0.447, -0.961),
                               (0.446, -0.972)]),
    # The crease round the nose, the upper edge of the bumper's lower half: a groove 0.4-1 mm deep, followed in the
    # height in the front bumper's view from the car's middle round the corner and along the flank, where it is
    # the seam under the wing, to the lip of the arch (the surface ends at 0.931 there). The first point runs it on.
    'nose_crease': (FRONT_VIEW, [(-0.02, 0.004), (0.0, 0.004), (0.04, 0.005), (0.08, 0.004), (0.12, 0.003),
                                 (0.20, 0.003), (0.28, 0.003), (0.32, 0.003), (0.36, 0.004), (0.44, 0.004),
                                 (0.48, 0.0045), (0.52, 0.005), (0.56, 0.0065), (0.60, 0.0085), (0.64, 0.0085),
                                 (0.68, 0.010), (0.72, 0.0125), (0.76, 0.013), (0.80, 0.014), (0.84, 0.0165),
                                 (0.88, 0.019), (0.905, 0.020), (0.928, 0.0207)]),
    # The front arch's opening: the crest of the lip round it, from blender/cast_wheel.py, in two runs that begin
    # where the crease reaches the lip: over the wheel and down to the sill's line (its last point runs it on),
    # and down the bumper's end to its lower edge (the last four points read off a map of the height).
    'arch_front_low': ('side', [(1.452, 0.0207), (1.469, -0.010), (1.487, -0.051), (1.500, -0.094), (1.505, -0.139),
                                (1.502, -0.185), (1.495, -0.215), (1.488, -0.236), (1.475, -0.258),
                                (1.462, -0.273)]),
    'arch_front': ('side', [(1.452, 0.0207), (1.449, 0.030), (1.426, 0.069), (1.395, 0.102), (1.359, 0.130),
                            (1.319, 0.151), (1.278, 0.168), (1.234, 0.177), (1.189, 0.182), (1.144, 0.180),
                            (1.100, 0.173), (1.056, 0.161), (1.013, 0.146), (0.972, 0.124), (0.934, 0.096),
                            (0.899, 0.063), (0.869, 0.025), (0.843, -0.017), (0.823, -0.064), (0.807, -0.113),
                            (0.791, -0.166), (0.786, -0.19)]),
    # The rear arch's opening: the crest of the lip round it, from blender/cast_wheel.py, in two runs: from the
    # sill's line over the wheel and down to the bumper's seam, and on down the bumper's end. The lip stands a
    # centimetre proud, so the bumper's seam, which ends on the flank, does not cross its crest in a tipped view:
    # the two runs end on the point the seam reaches the lip at. The first point of the first runs it on.
    'arch_rear': ('side', [(-0.795, -0.199), (-0.801, -0.145), (-0.811, -0.094), (-0.825, -0.044), (-0.846, 0.002),
                           (-0.872, 0.046), (-0.901, 0.086), (-0.937, 0.121), (-0.978, 0.149), (-1.024, 0.168),
                           (-1.070, 0.183), (-1.118, 0.192), (-1.165, 0.195), (-1.212, 0.193), (-1.259, 0.186),
                           (-1.306, 0.176), (-1.354, 0.162), (-1.401, 0.142), (-1.442, 0.111), (-1.468, 0.083)]),
    'arch_rear_low': ('side', [(-1.468, 0.083), (-1.477, 0.073), (-1.505, 0.029), (-1.529, -0.017),
                               (-1.545, -0.067), (-1.553, -0.119), (-1.555, -0.172), (-1.553, -0.19)]),
    # The car's middle down the nose, seen from the front, from over the bonnet's front edge to under the crease:
    # no seam, the line the bumper's upper half ends on in its slanted view.
    'nose_mid': ('front', [(0.0, 0.215), (0.0, -0.005)]),
    # The bumper's lower edge, PLACED 3 cm above the lowest the body is seen at from in front, where it rolls in
    # under the car, and up to the arch's lip at its end.
    'front_low': (FRONT_VIEW, [(-0.02, -0.28), (0.0, -0.28), (0.40, -0.28), (0.80, -0.28), (0.86, -0.275),
                               (0.88, -0.262), (0.905, -0.245), (0.93, -0.228)]),
    # The air intake in the bumper, a hole 25 cm deep: the brinks round it, 3 mm outside the places the height
    # falls most (followed along its upper and lower edges and across its end), from the car's middle along the
    # top, round the end and back along the bottom. The ends run it on.
    'mouth': (FRONT_VIEW, [(-0.02, -0.093), (0.0, -0.093), (0.08, -0.093), (0.16, -0.0925), (0.24, -0.092),
                           (0.28, -0.094), (0.32, -0.095), (0.358, -0.103), (0.383, -0.123), (0.391, -0.15),
                           (0.383, -0.174), (0.357, -0.190), (0.32, -0.195), (0.28, -0.2005), (0.24, -0.212),
                           (0.20, -0.217), (0.16, -0.2195), (0.12, -0.222), (0.08, -0.2225), (0.0, -0.2225),
                           (-0.02, -0.2225)]),
    # The indicator in the bumper's upper half: its outline, 27 cm wide and 7 high with rounded ends, from the
    # grooves round it (0.2-0.7 mm deep, followed along its upper and lower edges and across its ends).
    'blinker': (FRONT_VIEW, rounded(0.344, 0.615, 0.047, 0.118, 0.032)),
    # The rear bumper's lower edge, PLACED where it rolls in under the car (at y = -0.19 its face leans 70
    # degrees), and the sills' lower edge the same way, a centimetre above the lowest the body is seen at from
    # the side.
    'rear_low': (REAR_BUMPER_VIEW, [(-0.02, -0.19), (0.0, -0.19), (0.30, -0.19), (0.60, -0.19), (0.80, -0.19),
                                    (0.90, -0.19), (0.93, -0.19)]),
    'sill_low': ('side', [(-0.82, -0.2685), (-0.50, -0.268), (0.0, -0.268), (0.42, -0.2665), (0.54, -0.264),
                          (0.72, -0.2625), (0.81, -0.2605)]),
    # The sills' ends on the arches' lips under the sill's line, each from the point that line ends on: the rear
    # one a ridge followed in the height, the front one PLACED as the lip runs on.
    'sill_front': ('side', [(0.791, -0.181), (0.789, -0.20), (0.787, -0.24), (0.785, -0.29)]),
    'sill_rear': ('side', [(-0.797, -0.181), (-0.801, -0.20), (-0.799, -0.22), (-0.798, -0.24), (-0.797, -0.26),
                           (-0.795, -0.29)]),
    # The boot lid's side seam, seen from behind and above (x, 0.707 (y + z)): a groove 0.1-0.25 mm deep, followed
    # in the height from the tail lamp's upper edge forwards to the hardtop's foot. The ends run it on.
    'lid_side': (BOOT_VIEW, [(0.501, -1.11), (0.501, -1.02), (0.5015, -0.98), (0.5015, -0.94), (0.5025, -0.90),
                             (0.503, -0.86), (0.503, -0.82), (0.5045, -0.78), (0.5045, -0.74), (0.505, -0.70),
                             (0.5065, -0.66), (0.508, -0.62), (0.509, -0.58)]),
    # The boot lid's lower edge on the tail, in the same view: the brink its lip stands 5 to 31 mm proud of the
    # panel and of the number plate's recess under it by (followed in the height), from the car's middle out to
    # the tail lamp's inner upper corner. The ends run it on.
    'lid_low': (BOOT_VIEW, [(-0.02, -1.149), (0.0, -1.149), (0.04, -1.149), (0.08, -1.149), (0.12, -1.149),
                            (0.16, -1.148), (0.20, -1.146), (0.24, -1.1435), (0.28, -1.140), (0.32, -1.1365),
                            (0.36, -1.131), (0.40, -1.125)]),
    # The tail lamp's outline in three runs, each run on past both its ends: along the boot lid (from the lamp's
    # inner end up and outwards along its upper edge), round the rear wing (on along the upper edge, round the
    # outer end and back along the lower edge) and round the panel between the lamps (on along the lower edge and
    # up round the inner end).
    'lamp_lid': (REAR_VIEW, cut(LAMP, (0.3575, 0.20), (0.56, 0.283))),
    'lamp_wing': (REAR_VIEW, cut(LAMP, (0.46, 0.283), (0.38, 0.141))),
    'lamp_in': (REAR_VIEW, cut(LAMP, (0.46, 0.141), (0.42, 0.283))),
    'lamp': (REAR_VIEW, LAMP),
    # The line the rear wing ends on under the tail lamp, PLACED straight down from where the lamp's lower edge
    # begins to turn up into its inner end: the source has no seam between the wing and the panel between the
    # lamps.
    # The tail lamp's fields, after the photographs (the source's two lamps differ, and neither has them): a
    # smoked unit with, at its inner end, a red ring round the clear reversing lamp and, at its outer end, the
    # amber indicator. PLACED by the photograph from behind: the ring fills the unit's height but for 14 mm.
    'lamp_ring': (REAR_VIEW, circle((0.4285, 0.212), 0.057, 15) + circle((0.4285, 0.212), 0.057, 15)[:1]),
    'lamp_reverse': (REAR_VIEW, circle((0.4285, 0.212), 0.038, 20) + circle((0.4285, 0.212), 0.038, 20)[:1]),
    'lamp_amber': (REAR_VIEW, rounded(0.532, 0.622, 0.168, 0.256, 0.035)),
    'rear_vert': (REAR_VIEW, [(0.4175, 0.17), (0.4175, 0.141), (0.4175, 0.087), (0.4175, 0.06)]),
    # The rear bumper's upper seam, a groove 0.4-18 mm deep, followed in the height from the car's middle round
    # the corner to the arch's lip. The first point runs it on.
    'rear_seam': (REAR_VIEW, [(-0.02, 0.087), (0.0, 0.087), (0.08, 0.087), (0.16, 0.0865), (0.24, 0.0865),
                              (0.32, 0.086), (0.40, 0.086), (0.48, 0.086), (0.56, 0.086), (0.64, 0.0855),
                              (0.72, 0.086), (0.80, 0.0865), (0.84, 0.086), (0.88, 0.083), (0.90, 0.083)]),
    # The number plate's recess in the panel between the lamps, 9 to 15 mm deep and open under the boot lid's lip:
    # the brink round it (followed in the height as the place it falls most), from the car's middle along its
    # lower edge and up its side. Its corner is sharp. The ends run it on.
    'recess': (REAR_VIEW, [(-0.02, 0.1075), (0.0, 0.1075), (0.12, 0.1075), (0.19, 0.1085), (0.2015, 0.12),
                           (0.2015, 0.20), (0.2005, 0.24), (0.1995, 0.30)], True),
    # The hardtop and the windscreen's frame, all in the hardtop's view (z, the way round; the car's middle is at
    # 1.0996 and the lines across it run on to 1.12).
    # The windscreen's rubber: its outer edge, where the paint of the header and of the A-pillar ends in the
    # colours (the red alone: the rubber is dark in it and the paint light), from the car's middle out along the
    # header, round the corner and down the pillar to its foot, where the door's and the wing's corners are. The
    # last points run it on.
    'screen_rubber': (TOP_VIEW, [(0.0535, 1.12), (0.0535, 1.09), (0.0515, 1.00), (0.0455, 0.90), (0.0345, 0.80),
                                 (0.0265, 0.75), (0.0145, 0.70), (0.0095, 0.68), (0.0085, 0.665), (0.0185, 0.64),
                                 (0.04, 0.6225), (0.08, 0.5975), (0.12, 0.5745), (0.16, 0.5505), (0.20, 0.5245),
                                 (0.24, 0.4985), (0.28, 0.4715), (0.32, 0.4435), (0.36, 0.4135), (0.40, 0.3825),
                                 (0.44, 0.3525), (0.46, 0.3375)]),
    # The windscreen's glass: its edge against the rubber in the colours (the green alone: the glass is light in
    # it, rubber and paint dark), the same way. The rubber is 3 cm wide along the header and 2 cm down the pillar.
    'screen_glass': (TOP_VIEW, [(0.0835, 1.12), (0.0835, 1.09), (0.0815, 1.00), (0.0735, 0.90), (0.0605, 0.80),
                                (0.0515, 0.75), (0.0405, 0.70), (0.0365, 0.68), (0.034, 0.665), (0.036, 0.65),
                                (0.04, 0.6415), (0.08, 0.6155), (0.12, 0.5925), (0.16, 0.5665), (0.20, 0.5445),
                                (0.24, 0.5145), (0.28, 0.4895), (0.32, 0.4615), (0.36, 0.4335), (0.40, 0.4035),
                                (0.43, 0.383), (0.45, 0.368)]),
    # The windscreen's lower edge against the black cowl, seen from above: where the glass ends in the colours,
    # from the car's middle out to its lower corner (x = 0.35 lies under a wiper and is left out). The last points
    # run it on.
    'screen_lower': ('top', [(-0.02, 0.5935), (0.0, 0.5935), (0.05, 0.5915), (0.10, 0.5885), (0.15, 0.5815),
                             (0.20, 0.5705), (0.25, 0.5575), (0.30, 0.5475), (0.40, 0.5425), (0.45, 0.5275),
                             (0.50, 0.5065), (0.55, 0.4775), (0.58, 0.4575), (0.60, 0.4415), (0.62, 0.425),
                             (0.635, 0.41)]),
    # The side windows' opening in the hardtop and the frame: from the A-pillar's foot up the pillar's rear edge
    # (where its paint ends against the quarter-light's black frame, in the red of the colours), round into the
    # hardtop's lower edge over the door (5 mm above the brink it falls into the opening by, followed in the
    # height) and down the front edge of the hardtop's rear pillar (5 mm behind its brink) to the hardtop's foot.
    # The source's door window is open. The first and last points run it on.
    'opening': (TOP_VIEW, [(0.46, 0.340), (0.44, 0.3475), (0.40, 0.3585), (0.36, 0.3725), (0.32, 0.4005),
                           (0.28, 0.4295), (0.24, 0.4575), (0.20, 0.4845), (0.16, 0.5115), (0.12, 0.5365),
                           (0.08, 0.5625), (0.04, 0.5845), (0.0, 0.6065), (-0.02, 0.619), (-0.04, 0.630),
                           (-0.0685, 0.640), (-0.12, 0.638), (-0.16, 0.641), (-0.20, 0.643), (-0.24, 0.6445),
                           (-0.28, 0.644), (-0.32, 0.6425), (-0.36, 0.6405), (-0.40, 0.639), (-0.44, 0.637),
                           (-0.48, 0.635), (-0.52, 0.6325), (-0.56, 0.6285), (-0.59, 0.625), (-0.612, 0.617),
                           (-0.6235, 0.60), (-0.626, 0.58), (-0.6265, 0.56), (-0.626, 0.54), (-0.6245, 0.52),
                           (-0.6225, 0.50), (-0.62, 0.48), (-0.618, 0.46), (-0.615, 0.44), (-0.612, 0.42),
                           (-0.607, 0.40), (-0.607, 0.38), (-0.607, 0.36), (-0.607, 0.32)]),
    # The A-pillar's foot, a centimetre of the belt between the rubber and the pillar's rear edge, PLACED along the
    # belt as it lies in this view (the belt's own line crosses the opening's twice).
    'pillar_base': (TOP_VIEW, [(0.45, 0.361), (0.4325, 0.354), (0.41, 0.345)]),
    # The hardtop's foot on the rear wings and the boot lid. Under the hardtop the source has a ditch 2 to 7 cm
    # deep, 5 cm wide across the tail and narrowing to 1 cm at the door, with steep walls: the photographs have a
    # painted band there, under the rear window's rubber and along the rear pillar's foot, down to a thin seal on
    # the deck. The seam is the crest of the ditch's outer wall, 4-6 mm outside the place the height falls most
    # (followed there), from the belt behind the door back along the wing's top, round the corner and across to
    # the car's middle. The first point runs it on along the belt.
    'foot': (TOP_VIEW, [(-0.55, 0.3335), (-0.60, 0.3365), (-0.64, 0.3395), (-0.68, 0.343), (-0.72, 0.346),
                        (-0.76, 0.3495), (-0.80, 0.353), (-0.84, 0.357), (-0.88, 0.3635), (-0.92, 0.370),
                        (-0.96, 0.3755), (-1.00, 0.384), (-1.04, 0.3915), (-1.08, 0.400), (-1.12, 0.411),
                        (-1.16, 0.4235), (-1.20, 0.436), (-1.22, 0.442), (-1.24, 0.452), (-1.26, 0.463),
                        (-1.275, 0.472), (-1.286, 0.486), (-1.289, 0.50), (-1.2965, 0.54), (-1.3035, 0.58),
                        (-1.3105, 0.62), (-1.3165, 0.66), (-1.321, 0.70), (-1.325, 0.74), (-1.3285, 0.78),
                        (-1.3305, 0.82), (-1.333, 0.86), (-1.335, 0.90), (-1.3365, 0.94), (-1.3395, 0.98),
                        (-1.3415, 1.02), (-1.343, 1.06), (-1.3445, 1.10), (-1.3445, 1.12)]),
    # The hardtop's own lower edge along the rear pillar: the crest of the ditch's inner wall, 2 mm above the
    # place the height rises most (followed there), from the door's opening back to the rear window's lower
    # corner, where the two run side by side 6 mm apart: the last four points are PLACED to turn it into the
    # rubber's corner there. The first point runs it on.
    'base': (TOP_VIEW, [(-0.58, 0.347), (-0.62, 0.353), (-0.66, 0.3595), (-0.70, 0.3665), (-0.74, 0.3715),
                        (-0.78, 0.3755), (-0.82, 0.381), (-0.86, 0.3855), (-0.90, 0.3935), (-0.94, 0.400),
                        (-0.98, 0.4085), (-1.02, 0.4195), (-1.06, 0.4295), (-1.10, 0.4435), (-1.14, 0.459),
                        (-1.18, 0.4675), (-1.197, 0.474), (-1.203, 0.483), (-1.204, 0.497), (-1.203, 0.51)]),
    # The rear window's glass: its edge against the rubber, in the green of the colours along its top and side
    # (the height's brink agrees within 2 mm) and as the height's brink along its lower edge, from the car's middle
    # along the top, down the side and back along the lower edge. Its corners are rounded by eye.
    'backlight': (TOP_VIEW, [(-0.7565, 1.12), (-0.7565, 1.09), (-0.7555, 1.00), (-0.7535, 0.90), (-0.7515, 0.80),
                             (-0.7495, 0.75), (-0.7505, 0.725), (-0.756, 0.708), (-0.768, 0.695), (-0.79, 0.683),
                             (-0.81, 0.6735), (-0.85, 0.6545), (-0.89, 0.6355), (-0.93, 0.6165), (-0.97, 0.5975),
                             (-1.01, 0.5785), (-1.05, 0.5595), (-1.09, 0.5395), (-1.13, 0.5195), (-1.16, 0.5015),
                             (-1.178, 0.497), (-1.19, 0.505), (-1.198, 0.52), (-1.2045, 0.54), (-1.217, 0.58),
                             (-1.2285, 0.62), (-1.2335, 0.66), (-1.239, 0.70), (-1.2435, 0.74), (-1.2465, 0.78),
                             (-1.2485, 0.82), (-1.251, 0.86), (-1.254, 0.90), (-1.256, 0.94), (-1.2565, 0.98),
                             (-1.258, 1.02), (-1.2585, 1.06), (-1.2585, 1.12)]),
    # The rear window's rubber: its outer edge, where the hardtop's paint ends in the red of the colours along the
    # top and the side (13-17 mm outside the glass), and where the hardtop's surface begins over its lower band
    # along the lower edge (17 mm outside the glass, from sections), the same way round.
    'backlight_rubber': (TOP_VIEW, [(-0.7435, 1.12), (-0.7435, 1.09), (-0.7435, 1.00), (-0.7405, 0.90),
                                    (-0.7345, 0.80), (-0.7325, 0.75), (-0.734, 0.72), (-0.741, 0.70),
                                    (-0.755, 0.686), (-0.78, 0.674), (-0.81, 0.6595), (-0.85, 0.6405),
                                    (-0.89, 0.6235), (-0.93, 0.6055), (-0.97, 0.5865), (-1.01, 0.5685),
                                    (-1.05, 0.5485), (-1.09, 0.5295), (-1.13, 0.5105), (-1.16, 0.496),
                                    (-1.185, 0.486), (-1.20, 0.49), (-1.212, 0.505), (-1.2215, 0.54),
                                    (-1.234, 0.58), (-1.2455, 0.62), (-1.2505, 0.66), (-1.256, 0.70),
                                    (-1.2605, 0.74), (-1.2635, 0.78), (-1.2655, 0.82), (-1.268, 0.86),
                                    (-1.271, 0.90), (-1.273, 0.94), (-1.2735, 0.98), (-1.275, 1.02),
                                    (-1.2755, 1.06), (-1.2755, 1.12)]),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The door mirror's foot on the door's skin under the belt, and the door's handle with the hollow behind it,
    # seen from the side: the mirror is skinned and the handle laid on afterwards.
    'mirror': ('side', [(-0.01, 0.30), (0.125, 0.30), (0.125, 0.39), (-0.01, 0.39), (-0.01, 0.30)]),
    'handle': ('side', [(-0.555, 0.215), (-0.41, 0.215), (-0.41, 0.28), (-0.555, 0.28), (-0.555, 0.215)]),
    # The lock and the two badges the source has on the panel between the lamps, under the tail lamp's inner end:
    # the car gets none of them.
    'trinkets': (REAR_VIEW, [(0.205, 0.105), (0.40, 0.105), (0.40, 0.158), (0.205, 0.158), (0.205, 0.105)]),
    # The raised pop-up lamp as the view of the bumper's upper half sees it, from 2 mm ahead of the line its
    # front face stands on: the bumper's surface there is carried on under it.
    'pod': (NOSE_VIEW, [(0.592, -0.814), (0.83, -0.728), (0.83, -0.45), (0.592, -0.55)]),
}
# The lines that are straight or evenly curved on the car, and how far each may leave its measured points to be so
# (cast.py's seam(fair=)).
FAIR = {}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
SEAM = 0.001
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, tolerance=SEAM, fair=FAIR.get(name))
         for name, line in MEASURED.items()}
seams.update({name: seam(source, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)

# The front edge of the pop-up lamp's opening, where the lamp's front face comes down on the bumper: a straight
# line in space from the bonnet's front edge at the opening's inner edge (begun a centimetre before it, so the two
# cross) to the point the wing's seam starts at. The raised lid overhangs it, so no view shows the source along it.
_from = np.array([np.interp(0.351, seams['bonnet_front'][:, 0], seams['bonnet_front'][:, k]) for k in range(3)])
seams['lid_front'] = _from + np.linspace(-0.03, 1, 9)[:, None] * (seams['wing_front'][0] - _from)

class Right(Source):
    """The source with the right side's height on both sides: for the tail lamps, of which the right one is the
    better made (the user, 2026-12-13)."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        return self.height(view, uv * [-1, 1], side)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from the middle of its rear edge out, forwards along its shut line
# on the wing to the pop-up lamp's opening, in along the opening's rear edge and forwards along its inner one, back
# along the front edge and down the middle.
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', '-lid_rear', 'lid_inner', '-bonnet_front', [(0.0, 1.80), (0.0, 0.60)]],
             mirror=True, limit=1100, picture=picture('bonnet'))
# A door's skin, seen from the side: from the sill's line up its front shut line and over the shoulder to the belt,
# back along the belt and down its rear shut line.
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', 'pillar_foot', '~-belt', '-door_rear'],
              pair=True, without=['mirror', 'handle'], limit=800, picture=picture('door'))
# A front wing, unrolled round an axis inside it: from the door's shut line round the foot of the A-pillar, along
# the bonnet's shut line and the outer edge of the lamp's opening, out over the shoulder and down the flank along
# the bumper's seam, back along the crease under it and over the arch, whose lip it ends on with a black edge rolled in.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', 'lid_outer', 'wing_front', 'nose_crease',
               '~arch_front', '-sill'],
              pair=True, sunk=0.02, limit=700, picture=picture('wing'))
# The hardtop with the windscreen's header and the A-pillars, unrolled round the car's middle axis: its left half,
# from the middle of the rear window's rubber forwards to the windscreen's, out along that and down the pillar to
# its foot on the belt, back up the pillar's rear edge, along the side windows' opening and down the rear pillar's
# front edge, back along the pillar's own lower edge to the rear window's lower corner, and up round the window's
# rubber to the middle. The band under it is built afterwards. The source's texture has a dark panel in the roof
# and a dark window in the rear pillar, and no form for either: the photographs have neither, and the hardtop is
# cast plain.
made += panel(source, seams, 'body_roof', 'paint', TOP_VIEW,
              [[(-0.70, MIDDLE), (0.09, MIDDLE)], 'screen_rubber', 'pillar_base', '~opening', 'base',
               '-backlight_rubber'],
              mirror=True, limit=1200, picture=picture('roof'))
# The rear window in the same view: the rubber round it, black, from the hardtop's paint in to the glass, and the
# glass as one even sheet (a polynomial of order 3).
made += panel(source, seams, 'body_backlight', 'black', TOP_VIEW,
              ['backlight_rubber', [(-1.29, MIDDLE), (-1.24, MIDDLE)], '~-backlight', [(-0.77, MIDDLE), (-0.73, MIDDLE)]],
              mirror=True, limit=300)
made += panel(source, seams, 'body_backlight', 'glass', TOP_VIEW, ['backlight', [(-1.28, MIDDLE), (-0.73, MIDDLE)]],
              mirror=True, rolled=False, order=3, limit=240)
# The windscreen's rubber and the cowl between the bonnet and the windscreen, seen from above, black and in one
# piece: from the middle of the bonnet's rear edge out to its corner, back along the wing's inner edge to the
# A-pillar's foot, up the pillar and across the header along the rubber's outer edge, and back round the glass.
made += panel(source, seams, 'body_cowl', 'black', 'top',
              ['bonnet_rear', '-bonnet_side', '-screen_rubber', [(0.0, 0.03), (0.0, 0.11)], '~screen_glass',
               '~-screen_lower', [(0.0, 0.57), (0.0, 0.67)]],
              mirror=True, limit=500)
# The windscreen, seen from above: its left half, one even sheet (a polynomial of order 3) that runs on under the
# wipers.
made += panel(source, seams, 'body_screen', 'glass', 'top', ['screen_glass', '-screen_lower', [(0.0, 0.65), (0.0, 0.05)]],
              mirror=True, rolled=False, order=3, limit=300)
# A rear wing, seen from the side, tipped up and turned towards the rear: from the door's rear shut line back along
# the hardtop's foot to the boot lid's seam, back along that to the tail lamp, round the lamp's outer end and down
# to the bumper's seam, forwards along that to the arch, over the arch and along the sill.
made += panel(source, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear', 'foot', '-lid_side', 'lamp_wing', 'rear_vert', 'rear_seam', '~-arch_rear', 'sill'],
              pair=True, sunk=0.02, limit=1000, picture=picture('quarter'))
# The boot lid, seen from behind and above: its left half, from the middle of the hardtop's foot out to its side
# seam, back along that and in along the tail lamp's upper edge, and along its lower edge, where its lip's edge
# goes 3 cm in to the plate's recess, back to the middle.
made += panel(source, seams, 'body_bootlid', 'paint', BOOT_VIEW,
              ['-foot', '-lid_side', '-lamp_lid', ('-lid_low', 0.0, 0.03), [(0.0, -1.18), (0.0, -0.62)]],
              mirror=True, limit=600, picture=picture('bootlid'))
# The panel between the tail lamps, unrolled round the tail: its left half, from the bumper's seam up the line it
# shares with the rear wing, round the lamp's inner end and in along the boot lid's lip to the plate's recess,
# whose brink it follows down and in to the middle, its edge there going 12 mm in to the recess's floor.
made += panel(source, seams, 'body_rear', 'paint', REAR_VIEW,
              ['-rear_seam', [(0.0, 0.07), (0.0, 0.13)], ('recess', 0.002, 0.012), 'lid_low', '-lamp_in', 'rear_vert'],
              mirror=True, without=['trinkets'], limit=260)
# The floor of the recess, in the same part: flat, at the depth the source has round the number plate.
made += panel(source, seams, 'body_rear', 'paint', REAR_VIEW, ['recess', '-lid_low', [(0.0, 0.32), (0.0, 0.09)]],
              mirror=True, rolled=False, order=1, lowest=True, limit=40)
# The front bumper's upper half, seen from above and from the side of straight ahead: its left half, from the
# middle of the bonnet's front edge out along it and along the front edge of the lamp's opening, out over the
# shoulder and down the flank along the wing's seam, and back along the crease to the middle. The indicator lies in
# an opening in it.
made += panel(source, seams, 'body_bumper_front', 'paint', NOSE_VIEW,
              ['bonnet_front', 'lid_front', 'wing_front', '-nose_crease', '=-nose_mid'],
              mirror=True, openings=[['blinker']], without=['pod'], sunk=0.012, limit=700, picture=picture('nose'))
# Its lower half, unrolled round the front corner: from the middle of the crease round to the arch's lip, down that
# and back along the lower edge, and up the middle round the air intake.
made += panel(source, seams, 'body_bumper_front', 'paint', FRONT_VIEW,
              ['nose_crease', '~arch_front_low', '-front_low', [(0.0, -0.30), (0.0, -0.20)], '~-mouth',
               [(0.0, -0.12), (0.0, 0.02)]],
              mirror=True, sunk=0.03, limit=600, picture=picture('bumper_front'))
# The indicators, loose parts: each an amber lens in its opening.
made += panel(source, seams, 'blinker', 'amber', FRONT_VIEW, ['blinker'], pair=True, rolled=False, joins=False,
              limit=40)
# The rear bumper, unrolled round the rear corner: its left half, from the middle of its upper seam round to the
# arch's lip, down that and back along the lower edge.
made += panel(source, seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rear_seam', '~arch_rear_low', '-rear_low', [(0.0, -0.21), (0.0, 0.10)]],
              mirror=True, sunk=0.03, limit=600, picture=picture('bumper_rear'))
# A sill, seen from the side: from the sill's line under the door down to where it rolls in under the car, between
# the lips round the arches' openings, where its edge goes 25 mm in.
made += panel(source, seams, 'body_sill', 'paint', 'side',
              ['sill', ('sill_front', 0.002, 0.025), '-sill_low', ('-sill_rear', 0.002, 0.025)], pair=True,
              limit=260)
# The tail lamps, loose parts, unrolled round the rear corner: each one smooth lens in its opening, in the fields
# the photographs show.
for colour, round_it, holes in (('smoked', 'lamp', [['lamp_ring'], ['lamp_amber']]), ('tail', 'lamp_ring', [['lamp_reverse']]),
                                ('reverse', 'lamp_reverse', []), ('amber', 'lamp_amber', [])):
    made += panel(Right(source), seams, 'taillight', colour, REAR_VIEW, [round_it], pair=True, openings=holes,
                  rolled=False, joins=False, order=2, limit=120)
for side in 'LR':  # or the lines between the fields show as dark gaps
    knit(f'taillight_{side}')
joined(made)

# Where three panels meet, their rolled edges' ends are put in one place: the door's lower corners on the sill,
# the boot lid's corner over the tail lamp and the rear panel's end on the bumper.
for point in ((0.688, -0.176, 0.507), (0.688, -0.177, -0.488), (0.499, 0.287, -1.826), (0.427, 0.088, -1.881)):
    met(made, point)

# What follows is not cast from the source: plain shapes where the source's own are too small, too uneven or not
# there to follow, parts that stand free and are measured as sections (the mirrors), the wheel, which is measured
# in its own way, and the car's underside. All of it but the mirrors is marked as standing off the source, and
# blender/cast_check.py measures only its mesh.
# The screens' glass lies 4 mm lower than the panels round it, by the height of the rubber that sits on its edge.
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


def both(name, colour, points, faces, sharp=()):
    """The same on the car's two sides: the left side's as given in `name`_L, its mirror image in `name`_R."""
    put(name + '_L', colour, points, faces, sharp)
    mirrored = {c: [f[::-1] for f in group] for c, group in faces.items()} if colour is None else [f[::-1] for f in faces]
    put(name + '_R', colour, np.asarray(points, float) * [-1, 1, 1], mirrored, sharp)


def blender(points):
    """Car points (x left, y up, z forward) as Blender's."""
    p = np.atleast_2d(np.asarray(points, float))
    return np.column_stack([p[:, 0], -p[:, 2], p[:, 1]])


def stretch(name, view, start, end, count):
    """`count` points evenly along the seam `name`, from the place on it nearest the 2D point `start` of `view` to
    the one nearest `end`."""
    line = seams[name]
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    line = np.stack([np.interp(np.arange(0, d[-1], 0.001), d, line[:, k]) for k in range(3)], axis=1)
    at = frame(view, 1)[1](line)[0]
    i, j = (int(np.argmin(np.linalg.norm(at - p, axis=1))) for p in (start, end))
    piece = line[i:j + 1] if i <= j else line[j:i + 1][::-1]
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(piece, axis=0), axis=1))])
    return np.stack([np.interp(np.linspace(0, d[-1], count), d, piece[:, k]) for k in range(3)], axis=1)


def ruled(one, other, out):
    """A strip between two lines of as many Blender points each: its points and its triangles, which face the way
    `out` points at its start."""
    n = len(one)
    points = np.vstack([one, other])
    faces = [f for k in range(n - 1) for f in ((k, n + k, n + k + 1), (k, n + k + 1, k + 1))]
    a, b, c = points[list(faces[0])]
    return points, faces if np.cross(b - a, c - a) @ np.asarray(out, float) > 0 else [f[::-1] for f in faces]


# The band under the hardtop: a plain strip from the hardtop's own lower edge and the rear window's rubber out to
# the seam on the wing and the boot lid, over the ditch the source has there. The lines are matched at the door's
# opening, at the corner's two ends and on the car's middle.
inner = np.vstack([stretch('base', TOP_VIEW, (-0.607, 0.351), (-1.18, 0.4675), 11)[:-1],
                   stretch('base', TOP_VIEW, (-1.18, 0.4675), (-1.2035, 0.4935), 3)[:-1],
                   stretch('backlight_rubber', TOP_VIEW, (-1.2035, 0.4935), (-1.2215, 0.54), 4)[:-1],
                   stretch('backlight_rubber', TOP_VIEW, (-1.2215, 0.54), (-1.2755, MIDDLE), 11)])
outer = np.vstack([stretch('foot', TOP_VIEW, (-0.607, 0.337), (-1.20, 0.436), 11)[:-1],
                   stretch('foot', TOP_VIEW, (-1.20, 0.436), (-1.289, 0.50), 6)[:-1],
                   stretch('foot', TOP_VIEW, (-1.289, 0.50), (-1.3445, MIDDLE), 11)])
inner[-1, 0] = outer[-1, 0] = 0
points, faces = ruled(inner, outer, (0, 0, 1))
put('body_roof', 'paint', points, faces)
put('body_roof', 'paint', points * [-1, 1, 1], [f[::-1] for f in faces])

# The side windows. The source's are open, so the glass is a flat sheet in the opening, 8 mm inside the panels'
# skin, where their edges round it are rolled in to: from the A-pillar's foot up its rear edge, back along the
# hardtop's rail, down its post and forwards along the door's belt, a centimetre under it. On it, 2 mm proud, the
# quarter light's black frame under the pillar, 33 mm wide across it, and the black post behind the quarter light.
IN = np.array([0.008, 0, 0])
pillar = stretch('opening', TOP_VIEW, (0.46, 0.340), (0.0, 0.6065), 8)
window = np.vstack([pillar[:-1], stretch('opening', TOP_VIEW, (0.0, 0.6065), (-0.59, 0.625), 8)[:-1],
                    stretch('opening', TOP_VIEW, (-0.59, 0.625), (-0.607, 0.32), 8)[:-1],
                    stretch('belt', TOP_VIEW, (-0.607, 0.32), (0.46, 0.340), 10)[:-1] - [0, 0, 0.01]]) - IN
faces = [tuple(t) for t in tessellate_polygon([[Vector(q) for q in window]])]
faces = [t if np.cross(window[t[1]] - window[t[0]], window[t[2]] - window[t[0]])[0] > 0 else t[::-1] for t in faces]
both('body_door', 'glass', window, faces)
both('body_door', 'black', *ruled(pillar - 0.75 * IN, pillar - 0.75 * IN + [0, 0.066, 0], (1, 0, 0)))
post = np.array([stretch('opening', TOP_VIEW, (-0.055, 0.64), (-0.055, 0.64), 1)[0],
                 stretch('belt', TOP_VIEW, (0.045, 0.34), (0.045, 0.34), 1)[0]]) - 0.75 * IN
both('body_door', 'black', *ruled(post - [0, 0.011, 0], post + [0, 0.011, 0], (1, 0, 0)))

# The pop-up headlamps, raised, as the source has them: measured there with rays from above, from in front and from
# the sides, the mean of its two sides. The lid is the painted panel on top, 8 mm thick: its surface a grid of
# heights from the hinge, on the opening's rear edge, to its front edge, crowned across and rounded down to its
# outer side. Under it the black housing: a front face that leans 6 degrees forwards and stands up to 4 cm behind
# the opening's front edge, so that one looks down into the lamp's well ahead of it (a black floor up to the
# opening's edge); the lamp sunk in the face, a lens 168 mm across 21 mm behind the crest of the ring round it; a
# wall on each side from the lid's edge down to the opening's; and the lid's brow over the face. The lens is a
# loose part, domed 7 mm (the source's is flat).
LID_X = np.array([0.364, 0.40, 0.44, 0.48, 0.52, 0.56, 0.585, 0.602, 0.610])  # across the lid; the last is its outer edge
LID = [(1.465, (0.3029, 0.3125, 0.3198, 0.3213, 0.3145, 0.3003, 0.2893, 0.2821)),  # z of a row, its heights at LID_X
       (1.490, (0.3364, 0.3437, 0.3474, 0.3473, 0.3404, 0.3265, 0.3160, 0.3086)),
       (1.510, (0.3565, 0.3638, 0.3651, 0.3639, 0.3572, 0.3441, 0.3343, 0.3276)),
       (1.540, (0.3810, 0.3873, 0.3858, 0.3833, 0.3769, 0.3652, 0.3563, 0.3504)),
       (1.575, (0.4025, 0.4055, 0.4023, 0.3989, 0.3930, 0.3827, 0.3751, 0.3699)),
       (1.610, (0.4150, 0.4158, 0.4119, 0.4081, 0.4027, 0.3940, 0.3876, 0.3834)),
       (1.645, (0.4206, 0.4205, 0.4169, 0.4132, 0.4082, 0.4006, 0.3949, 0.3913)),
       (1.675, (0.4218, 0.4210, 0.4176, 0.4145, 0.4104, 0.4032, 0.3984, 0.3953))]
LID_FRONT = (1.692, 1.691, 1.689, 1.686, 1.684, 1.683, 1.6825, 1.682, 1.681)  # the front edge's z at LID_X
THICK, SHOULDER = 0.008, 0.004  # the lid's thickness; how far its outer edge lies under the last height measured
LAMP, LEAN, TURN = np.array([0.486, 0.283, 1.668]), 0.11, 0.028  # the lens's middle on the face; the face's slopes
FOOT, CREST, LENS = (0.116, 0.0), (0.106, 0.009), (0.084, -0.0115)  # the ring's radii, and how far ahead of the face
FACE_LOW = 0.14  # the face's lower edge, in the well under the opening's edge


def car(points):
    """Blender points as the car's (x left, y up, z forward)."""
    p = np.atleast_2d(np.asarray(points, float))
    return np.column_stack([p[:, 0], p[:, 2], -p[:, 1]])


def on_face(x, y):
    """The car point of the housing's front face at x and y."""
    return np.array([x, y, LAMP[2] + LEAN * (y - LAMP[1]) - TURN * (x - LAMP[0])])


def filled(loops, way):
    """Car loops (an outline and any holes in it) filled with triangles that face the way `way` (a car direction):
    Blender points and the triangles."""
    points = np.vstack(loops)
    faces = [tuple(t) for t in tessellate_polygon([[Vector(q) for q in loop] for loop in loops])]
    turned_right = lambda t: np.cross(points[t[1]] - points[t[0]], points[t[2]] - points[t[0]]) @ np.asarray(way, float) > 0
    return blender(points), [t if turned_right(t) else t[::-1] for t in faces]


def strip(one, other, way):
    """ruled() for car points and a car direction."""
    return ruled(blender(one), blender(other), blender(way)[0])


# The hinge's row spans the opening from corner to corner (x = 0.351 to 0.621), so the lid leaves no notch there.
hinge_x = 0.351 + (LID_X - LID_X[0]) / (LID_X[-1] - LID_X[0]) * (0.621 - 0.351)
hinge = np.array([[np.interp(x, seams['lid_rear'][:, 0], seams['lid_rear'][:, k]) for k in range(3)] for x in hinge_x])
rows = [car(hinge) - [0, 0.003, 0]]
rows += [np.column_stack([LID_X, (*ys, ys[-1] - SHOULDER), np.full(len(LID_X), z)]) for z, ys in LID]
rows.append(np.column_stack([LID_X, rows[-1][:, 1] - 0.0005, LID_FRONT]))
top = np.array(rows)  # (row, place across, xyz)
count, across_lid = top.shape[:2]
under = top - np.array([[[0, THICK * min(1, r / 2), 0]] for r in range(count)])  # the lid tapers to its hinge
grid = [(r * across_lid + c, r * across_lid + c + 1, (r + 1) * across_lid + c + 1, (r + 1) * across_lid + c)
        for r in range(count - 1) for c in range(across_lid - 1)]
both('body_lamp', 'paint', blender(top.reshape(-1, 3)), solid(blender(top.reshape(-1, 3)), grid, blender(LAMP - [0, 0.2, 0.1])[0]))
for column, way in ((0, (-1, 0, 0)), (-1, (1, 0, 0))):  # the lid's edges, inner and outer: a wedge from the hinge, then a strip
    both('body_lamp', 'paint', *filled([np.array([top[0, column], top[1, column], under[1, column]])], way))
    both('body_lamp', 'paint', *strip(top[1:, column], under[1:, column], way))
both('body_lamp', 'paint', *strip(top[-1], under[-1], (0, 0, 1)))  # and its front edge
face_top = np.array([on_face(x, y) for x, y in under[-1][:, :2]])
both('body_lamp', 'black', *strip(under[-1], face_top, (0, -1, 0)))  # the brow's underside
# The face, with the hole the lamp's ring stands in, and the ring: a slope up to its crest and a cone in to the lens.
normal = np.array([TURN, -LEAN, 1.0]) / np.linalg.norm([TURN, -LEAN, 1.0])
level = np.array([1.0, 0.0, -TURN]) / np.linalg.norm([1.0, 0.0, -TURN])
upright = np.cross(normal, level)
turn = 2 * np.pi * np.arange(24) / 24


def circle_on_face(radius, ahead):
    return LAMP + ahead * normal + radius * (np.cos(turn)[:, None] * level + np.sin(turn)[:, None] * upright)


low_in, low_out = on_face(LID_X[0], FACE_LOW), on_face(LID_X[-1], FACE_LOW)
both('body_lamp', 'black', *filled([np.vstack([face_top, low_out, low_in]), circle_on_face(*FOOT)], normal))
for one, other in ((FOOT, CREST), (CREST, LENS)):
    both('body_lamp', 'black', *strip(np.vstack([circle_on_face(*one), circle_on_face(*one)[:1]]),
                                      np.vstack([circle_on_face(*other), circle_on_face(*other)[:1]]), normal))
dome = [LENS, (0.056, -0.0075), (0.028, -0.005)]
lens = np.vstack([circle_on_face(*ring_) for ring_ in dome] + [LAMP - 0.0042 * normal])
faces = [f for k in range(len(dome) - 1) for j in range(24)
         for f in ((24 * k + j, 24 * k + (j + 1) % 24, 24 * (k + 1) + (j + 1) % 24), (24 * k + j, 24 * (k + 1) + (j + 1) % 24, 24 * (k + 1) + j))]
faces += [(24 * (len(dome) - 1) + j, 24 * (len(dome) - 1) + (j + 1) % 24, len(lens) - 1) for j in range(24)]
turned_right = lambda t: np.cross(lens[t[1]] - lens[t[0]], lens[t[2]] - lens[t[0]]) @ normal > 0
both('headlight', 'lens', blender(lens), [t if turned_right(t) else t[::-1] for t in faces])
# The walls, from the lid's edge down to the opening's edge, and the well ahead of the face: its sides and its floor.
front_in, front_out = car(_from)[0], car(seams['wing_front'][0])[0]
rear_in, rear_out = (car([np.interp(x, seams['lid_rear'][:, 0], seams['lid_rear'][:, k]) for k in range(3)])[0]
                     for x in (0.351, 0.621))
for name, edge, top_corner, low, front, rear, way in (('lid_inner', under[1:-1, 0], face_top[0], low_in, front_in, rear_in, (-1, 0, 0)),
                                                      ('lid_outer', under[1:-1, -1], face_top[-1], low_out, front_out, rear_out, (1, 0, 0))):
    base = car(seams[name])
    base = base[(base[:, 2] > rear[2] + 1e-4) & (base[:, 2] < front[2] - 1e-4)]
    base = np.vstack([rear, base[np.argsort(base[:, 2])], front])  # the opening's edge, from the rear forwards
    at = lambda z: np.array([np.interp(z, base[:, 2], base[:, k]) for k in range(3)])
    if front[2] > on_face(low[0], front[1])[2] + 0.003:  # the opening's corner is ahead of the face: a well
        z = front[2]
        for _ in range(8):  # where the opening's edge passes the face
            z = on_face(low[0], at(z)[1])[2]
        meet = at(z)
        behind, ahead = base[base[:, 2] < z - 1e-4], base[base[:, 2] > z + 1e-4]
        both('body_lamp', 'black', *filled([np.vstack([edge, top_corner, meet, behind[::-1]])], way))
        both('body_lamp', 'black', *filled([np.vstack([meet, low, ahead[::-1]])], -np.array(way)))  # the well's side: seen from inside it
    else:
        both('body_lamp', 'black', *filled([np.vstack([edge, top_corner, on_face(low[0], front[1]), base[::-1]])], way))
    print(f'pop-up lamp: {name} from {np.round(rear, 3)} to {np.round(front, 3)}, the face there at z = {on_face(low[0], front[1])[2]:.3f}')
both('body_lamp', 'black', *filled([np.array([low_in, low_out, front_out, front_in])], (0, 1, 0)))

# The door mirrors, loose parts. The source's housing is hollow and grown together with its foot and the door, so
# no cut through it is a loop of its own: it is measured from inside, with rays from its axis (along the car's x)
# out to its wall, a ring at every station from its inner end to its tip, the mean of the car's two sides. Where a
# ray leaves through the foot's opening underneath, the ring takes its neighbours' radius there. The glass is the
# skin that looks backwards inside a frame 1 cm wide: the same places in every ring, read off a ring in the
# housing's middle. The foot is a plinth on the door's top, under the housing's inner half: its outline seen from
# above, read off rays from outside, in front and behind, with its inner side in the door, from 4 cm down in the
# door up to the housing, its shoulder rounded over 1 cm.
AXIS, TURNS, FRAME = (0.41, 0.02), 24, 0.010  # the housing's axis (y, z); points in a ring; the frame round the glass
STATIONS = (0.668, 0.672, 0.68, 0.70, 0.73, 0.76, 0.79, 0.815, 0.825, 0.830, 0.8315)
PLINTH = [(0.693, 0.014), (0.71, 0.008), (0.72, 0.010), (0.73, 0.016), (0.74, 0.029), (0.744, 0.04), (0.746, 0.055), (0.746, 0.07),
          (0.744, 0.08), (0.74, 0.089), (0.73, 0.098), (0.72, 0.102), (0.708, 0.102), (0.697, 0.094), (0.693, 0.08)]  # (x, z)
PLINTH_Y = ((0.30, 0), (0.332, 0), (0.341, 0.004), (0.346, 0.012))  # its rings' heights, and how far in they are drawn


def star(x):
    """The housing's wall at the station `x`: a ring of car points round its axis, the mean of the two sides."""
    turn = 2 * np.pi * np.arange(TURNS) / TURNS
    out = np.column_stack([np.zeros(TURNS), np.cos(turn), np.sin(turn)])  # car directions: up first, then forwards
    reach = []
    for side in (1, -1):
        hits = [source.tree.ray_cast(Vector(blender((side * x, *AXIS))[0]), Vector(blender(d)[0])) for d in out]
        reach.append([h[3] if h[0] is not None and h[3] < 0.11 else np.nan for h in hits])
    reach = np.nanmean(reach, axis=0)
    known = ~np.isnan(reach)
    reach = np.interp(np.arange(TURNS), np.flatnonzero(known), reach[known], period=TURNS)
    return np.array([x, *AXIS]) + reach[:, None] * out


housing = np.array([star(x) for x in STATIONS])
plinth = np.array([[(x, y, z) for x, z in PLINTH] for y, _ in PLINTH_Y])
for level, (_, inset) in zip(plinth, PLINTH_Y):
    to_middle = level.mean(axis=0) - level
    level += inset * to_middle / np.linalg.norm(to_middle, axis=1)[:, None]
central = housing[STATIONS.index(0.76)]
edge = np.roll(central, -1, axis=0) - central  # from each place in the ring to the next
rear = (np.abs(edge[:, 2]) < 0.8 * np.linalg.norm(edge, axis=1)) & (central[:, 2] < AXIS[1])
PLACES = [j for j in range(TURNS) if rear[j] and min(central[j, 1], central[(j + 1) % TURNS, 1]) > central[:, 1].min() + FRAME
          and max(central[j, 1], central[(j + 1) % TURNS, 1]) < central[:, 1].max() - FRAME]
SPANS = [k for k in range(len(STATIONS) - 1) if STATIONS[k] >= STATIONS[0] + FRAME and STATIONS[k + 1] <= STATIONS[-1] - FRAME]
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(housing), -1, 3))
    glass = [f for j in PLACES for f in bands[j][2 * SPANS[0]:2 * SPANS[-1] + 2]]
    paint = [f for band in bands for f in band if f not in glass]
    put('mirror' + tag, None, points, {'paint': paint + ends, 'glass': glass}, measured=True)
    points, bands, ends = skinned(blender(plinth.reshape(-1, 3) * [side, 1, 1]).reshape(len(plinth), -1, 3))
    put('mirror' + tag, 'paint', points, [f for band in bands for f in band] + ends, measured=True)
    # The door handle: a bright bar where the source has its ridge, 95 mm long and 28 high.
    put('body_door' + tag, 'chrome', *laid(tree, 'side', [(-0.525, 0.2475), (-0.43, 0.2475)], (-0.014, 0.014), 0.006, side))


def across_car(name, colour, view, line, bar):
    """A bar across the car, laid along the left half of its line and mirrored."""
    points, faces, edges = laid(tree, view, line, *bar)
    put(name, colour, points, faces, edges)
    put(name, colour, points * [-1, 1, 1], [f[::-1] for f in faces], edges)


# The side markers, where the source has them: an amber one on the front bumper's flank and a red one on the rear
# bumper's, each a lens 4 mm proud. The third brake lamp on the boot lid's rear face, a smoked bar 17 cm long.
across_car('body_bumper_front', 'amber', FRONT_VIEW, [(0.72, -0.0375), (0.83, -0.0375)], ((-0.0225, 0.0225), 0.004))
across_car('body_bumper_rear', 'reflector', REAR_VIEW, [(0.69, -0.0225), (0.79, -0.0225)], ((-0.0175, 0.0175), 0.004))
across_car('body_bootlid', 'smoked', 'rear', [(0.0, 0.3225), (0.085, 0.3225)], ((-0.0175, 0.0175), 0.004))
# The wipers, seen from above, parked along the windscreen's foot: both point to the car's right. Each is a thin
# arm with a wider, lower blade along its outer three fifths.
for pivot, tip in (((0.42, 0.515), (-0.05, 0.565)), ((-0.08, 0.575), (-0.50, 0.475))):
    pivot, tip = np.array(pivot), np.array(tip)
    put('wipers', 'black', *laid(tree, 'top', [pivot, tip], (-0.007, 0.007), 0.03))
    put('wipers', 'black', *laid(tree, 'top', [pivot + 0.4 * (tip - pivot), tip], (-0.014, 0.014), 0.022))
# The air intake's back: the bumper's edge round it goes 3 cm in, and behind that one looked into the car. A
# black sheet 4 cm behind the bumper's face just over and under it, bent round with it.
_lift, _flat, _ = frame(FRONT_VIEW, 1)
sheet_s = np.linspace(-0.42, 0.42, 9)
rows = [np.column_stack([sheet_s, np.full(9, y)]) for y in (-0.235, -0.075)]
points = np.vstack([_lift(row, source.mean_height(FRONT_VIEW, row) - 0.04) for row in rows])
assert not np.isnan(points).any()
put('body_bumper_front', 'black', points, solid(points, [(k, k + 1, 10 + k, 9 + k) for k in range(8)], blender((0, -0.16, 1.0))[0]))
# The rear number plate, a loose part: a blank plate (no text: the car is fictional) on the floor of the recess
# between the tail lamps as cast, 31 cm wide and 15.5 high, as the recess takes.
PLATE = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
EDGES = sorted({tuple(sorted((f[i], f[(i + 1) % 4]))) for f in PLATE for i in range(4)})  # a plate is flat: all sharp
depth = max(tree.ray_cast(Vector((x, 3, 0.2038)), Vector((0, -1, 0)))[0].y for x in (-0.12, 0.0, 0.12))
corners = blender([(x, y, -(depth + out)) for out in (-0.02, 0.006) for x in (-0.155, 0.155) for y in (0.1263, 0.2813)])
put('plate_rear', 'plate', corners, solid(corners, PLATE, corners.mean(axis=0)), EDGES)

# The wheel: the left front one, as the game takes it. WHEEL and REAR are the middles of the source's wheels as
# blender/cast_wheel.py gave them, where the wheel houses are hung and the rim is measured. The source's wheel is
# 0.323 m in radius, an eighth larger than the car's own 185/60 R14 (0.289 m): it is built in the source's size, a
# tyre as a section (radius, x) turned round the axle from bead to bead with the source's rim in it, and made
# smaller as a whole (SIZE) at the end. FRONT and BACK are where the game's physics puts the wheels: the tyres on
# the ground the source stands on and just inside the arches' lips, a track of 1.38 m in front and 1.40 behind (the
# car's own 1.41 and 1.43 are for a body 4.5 cm wider than the source's).
WHEEL, REAR, SIZE = (0.665, -0.139, 1.178), (0.665, -0.145, -1.177), 0.289 / 0.323
BEAD, TREAD = 0.1778 / SIZE, 0.323
FRONT, BACK = (0.69, -0.47 + 0.289, 1.178), (0.70, -0.47 + 0.289, -1.177)
TYRE = [(BEAD, -0.089, 'rubber'), *tyre_section([(0.240, 0.101)], TREAD),  # the Sora II's shoulder (blender/cast_tyre.py)
        (BEAD, 0.089, 'chrome'), (BEAD - 0.004, 0.089, None)]  # the last band only gives the wheel the rim's colour
TYRE = [(r, WHEEL[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
tyre_cuts(put, blender, WHEEL, 0.101, TREAD)

# The car's underside, laid out for rear-wheel drive with an in-line four behind the front axle: a flat black
# floor 6 cm above the sills' lower edge; over each wheel half a barrel 2 cm outside the arch's lip, from a wall
# at |x| = 0.45 out to 0.60, which is inside the bumpers' ends where they turn in under the car (the rear one's
# axis 47 mm above the wheel's, so its ends are level with the rear bumper's lower edge, not under it); under the floor the engine's sump with the gearbox behind
# it, a cross member, a propeller shaft down the middle to the rear differential, drive shafts to the rear hubs,
# lower arms, and the exhaust down the right side to a silencer behind the right rear wheel. Nothing hangs lower
# than LOWEST, the sills' lower edge, so none of it shows under the car from the side. It is closed all round, so
# that nobody sees in under the car or through it: the floor's ends reach out to the bumpers' lower edges, its
# sides down to the sills', and the sills' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM, INNER, LIFT = -0.208, -0.268, 0.36, 0.45, 0.60, 0.70, 0.047
END = HOUSE * np.cos(np.radians(15))  # from an axle to where its barrel ends, level with the floor
AHEAD, BEHIND, BETWEEN = WHEEL[2] + END, REAR[2] - END, (WHEEL[2] - END, REAR[2] + END)


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


def apron(name, z, side, lip):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out to the bumper's lower
    seam, 4 mm up it (where its rolled edge ends), and back along the end of the wheel house. The seam runs on
    past the arch's lip `lip`: the fan ends where that ends, or it would stand in the arch's opening."""
    edge = seams[name][seams[name][:, 0] > 0]
    edge = edge[(edge[:, 1] - seams[lip][-1, 1]) * np.sign(z) <= 0]  # Blender's Y is -z
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) * [side, 1, 1] + [0, 0, 0.004]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    put('body_floor', 'black', points, solid(points, fan, points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
for side in (1, -1):
    apron('front_low', AHEAD, side, 'arch_front_low')
    apron('rear_low', BEHIND, side, 'arch_rear_low')
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * INNER, FLOOR, BETWEEN[0]), (side * INNER, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the sill's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    low = seams['sill_low'][np.argsort(-seams['sill_low'][:, 1])]  # Blender's Y is -z: from the rear forwards
    zs = np.linspace(-seams['sill_front'][0, 1] - 0.004, -seams['sill_rear'][0, 1] + 0.004, 7)  # between the sill's ends
    xs = np.interp(-zs, low[:, 1][::-1], low[:, 0][::-1]) - 0.004
    ys = np.interp(-zs, low[:, 1][::-1], low[:, 2][::-1]) + 0.004  # the seam rises 8 mm from the rear to the front
    for k in range(6):
        plate([(side * INNER, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]),
               (side * xs[k + 1], ys[k + 1], zs[k + 1]), (side * INNER, FLOOR, zs[k + 1])])
    for k, wheel in ((0, WHEEL), (6, REAR)):
        points = blender([(side * INNER, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k], FLOOR, zs[k])])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2)], blender((side * 0.72, FLOOR, 2 * zs[k] - wheel[2]))[0]))
    for (_, y, z), lips in ((WHEEL, ('arch_front_low', 'arch_front', 'sill_front')),
                            ((0, REAR[1] + LIFT, REAR[2]), ('sill_rear', 'arch_rear', 'arch_rear_low'))):
        turn = np.radians(np.linspace(-15, 195, 13))
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
        low = y + HOUSE * np.sin(np.radians(-15))
        for end in (z - END, z + END) if low > FLOOR else ():  # a lifted barrel's ends, closed down to the floor
            points = blender([(side * WALL, FLOOR, end), (side * RIM, FLOOR, end), (side * RIM, low, end), (side * WALL, low, end)])
            put('body_floor', 'black', points, [f[::-1] for f in solid(points, [(0, 1, 2, 3)], blender((side * 0.5, low, z))[0])])
        # A flange from the barrel's outer end to the arch's lip, each of the lip's points to the barrel's end at
        # its own angle round the axle: nobody sees past the lip into the car (as the Arashi's). It starts behind
        # the panels' skin, 3 mm under the lip's seams and 3 mm further from the axle, so no slit shows between a
        # rolled edge and it. Under the barrel's ends it is a fan from the end down the lip.
        lip = np.vstack([seams[name] for name in lips])
        lip = np.column_stack([lip[:, 0] - 0.003, lip[:, 2], -lip[:, 1]])  # the left side's, as car points
        # Not below the barrel's ends: the seams run on there past the panels' corners, and a fan to them would
        # hang beside the sill's end and under the bumper's corner.
        lip = lip[lip[:, 1] > y + HOUSE * np.sin(np.radians(-15))]
        angle = (np.degrees(np.arctan2(lip[:, 1] - y, lip[:, 2] - z)) + 90) % 360 - 90
        lip[:, 1:] += 0.003 * np.column_stack([np.sin(np.radians(angle)), np.cos(np.radians(angle))])
        lip, angle = lip[np.argsort(angle)], np.sort(angle)
        keep = np.append(True, np.diff(angle) > 0.5)  # the seams share their end points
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
        # Where the body tucks in under the car the lip lies inside the barrel's end: the flange goes straight up
        # from it there, not out past the body's skin.
        end = np.column_stack([np.minimum(RIM, lip[:, 0]), y + reach * np.sin(angle), z + reach * np.cos(angle)])
        points, n, faces = blender(np.vstack([lip, end]) * [side, 1, 1]), len(lip), []
        for k in range(n - 1):
            for t in ((k, k + 1, n + k), (k + 1, n + k + 1, n + k)):
                a, b, c = points[list(t)]
                out = (a + b + c) / 3 - blender((0, y, z))[0]
                out[0] = 0  # from the axle to the triangle
                if np.linalg.norm(np.cross(b - a, c - a)) > 1e-9:  # under the barrel's ends its two points are one
                    faces.append(t if np.cross(b - a, c - a) @ out < 0 else t[::-1])
        put('body_floor', 'black', points, faces)
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.15, 0.15), (LOWEST, FLOOR), (0.72, 1.22)),  # the engine's sump
                           ('chrome', (-0.10, 0.10), (-0.255, FLOOR), (0.15, 0.72)),  # gearbox
                           ('dark', (-0.48, 0.48), (-0.25, FLOOR), (1.14, 1.22)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.262, FLOOR), (-1.28, -1.08))):  # rear differential
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.24
RODS = [('dark', 0.025, 6, (0.0, -0.24, 0.15), (0.0, -0.24, -1.08)),  # propeller shaft
        ('chrome', 0.025, 6, (-0.17, PIPE, 0.80), (-0.30, PIPE, 0.10)),  # exhaust: from the engine down the right side,
        ('chrome', 0.025, 6, (-0.30, PIPE, 0.10), (-0.30, PIPE, -0.80)),  # past the seats
        ('chrome', 0.025, 6, (-0.30, PIPE, -0.80), (-0.42, PIPE, -1.54))]  # and under the axle to the silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.30, -0.24, 1.18), (side * 0.58, -0.22, WHEEL[2])),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.23, REAR[2]), (side * 0.58, REAR[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.24, -0.90), (side * 0.58, -0.23, -1.16))]  # rear lower arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the silencer across the car behind the right
# rear wheel and the one tail pipe that comes out under the bumper on the right, as in the photographs, with a
# black bore.
EXHAUST = (-0.43, -0.228)
put('exhaust', 'dark', *box((-0.60, -0.26), (1.54, 1.76), (-0.262, -0.195), top=True))
for colour, radius, start, end in (('chrome', 0.028, -1.74, -1.965), ('black', 0.02, -1.94, -1.967)):
    put('exhaust', colour, *rod(blender((EXHAUST[0], EXHAUST[1], start))[0], blender((EXHAUST[0], EXHAUST[1], end))[0], radius, 8))
# The boot lid wing (asked for 2026-12-14), the loose part 'roofwing', which the game puts only on a car that has
# bought it: a blade in the paint after the Hoshi's, low over the boot lid's rear half and swept forwards towards its
# tips as the lid's rear edge is, on two legs that flare out onto the lid a third of the way in from each side. Its
# tips stand free. Plain shapes laid out after the Hoshi's model: the source has none.
# The blade's section, the Hoshi's own in the middle of its blade, simplified (back from the leading edge, up from
# its lowest point, round from the leading edge under the blade and back over it): a plank 3 cm thick with a round
# nose, its trailing edge turned up and cut off blunt.
SECTION = np.array(((0.0, 0.0127), (0.009, 0.0083), (0.03, 0.0061), (0.063, 0.0034), (0.105, 0.0004), (0.126, 0.0),
                    (0.146, 0.006), (0.1555, 0.0115), (0.1623, 0.0195), (0.1582, 0.0284), (0.137, 0.0308),
                    (0.105, 0.0286), (0.063, 0.0241), (0.03, 0.020), (0.0096, 0.0164)))
LEADING, UNDERSIDE, HALF = -1.70, 0.455, 0.54  # the full section out past the tail lamps' middles (x = 0.51)


def on_lid(x, z):
    """The body's height at a place seen from above."""
    return tree.ray_cast(Vector((x, -z, 3)), Vector((0, 0, -1)))[0].z


def blade(x):
    """The blade's leading edge and its lowest point at x: forwards and a little down towards its tips."""
    return LEADING + 0.04 * (x / HALF) ** 2, UNDERSIDE - 0.012 * (x / HALF) ** 4


def ring(x, scale=1.0):
    """The blade's section at x, drawn in by `scale` round its middle (to round off a tip)."""
    lead, low = blade(x)
    s = SECTION * scale + (1 - scale) * SECTION.mean(axis=0)
    return [(x, low + y, lead - z) for z, y in s]


rings = [ring(x, scale) for x, scale in ((HALF, 0.7), (HALF - 0.005, 0.9), (HALF - 0.02, 1), (0.42, 1), (0.30, 1), (0.15, 1), (0, 1))]
rings += [[(-x, y, z) for x, y, z in r] for r in rings[-2::-1]]
points, bands, ends = skinned(blender(np.vstack(rings)).reshape(len(rings), -1, 3))
n, last = len(SECTION), len(rings) - 1
put('roofwing', 'paint', points, [f for band in bands for f in band] + ends,
    [(j, (j + 1) % n) for j in range(n)] + [(last * n + j, last * n + (j + 1) % n) for j in range(n)]
    + [(k * n + j, (k + 1) * n + j) for k in range(last) for j in (7, 9)])  # sharp: its tips' outlines, its blunt trailing edge
for side in (1, -1):
    # A leg: a fin 14 by 3 cm on the lid, 5 mm into it, narrowing to 11 by 2 cm 4 mm into the blade's underside.
    x = side * 0.30
    lead, low = blade(x)
    under = SECTION[:7]  # the underside, from the leading edge back to its lowest point and on up
    foot = [(x + dx, on_lid(x + dx, lead - s) - 0.005, lead - s) for dx, s in
            ((-0.015, 0.005), (0.015, 0.005), (0.015, 0.145), (-0.015, 0.145))]
    top = [(x + dx, low + np.interp(s, under[:, 0], under[:, 1]) + 0.004, lead - s) for dx, s in
           ((-0.01, 0.02), (0.01, 0.02), (0.01, 0.13), (-0.01, 0.13))]
    points, bands, ends = skinned(blender(np.vstack([foot, top])).reshape(2, 4, 3))
    put('roofwing', 'paint', points, [f for band in bands for f in band] + ends,
        [(j, (j + 1) % 4) for j in range(4)] + [(j, 4 + j) for j in range(4)])

# What is inside each pop-up lamp (blender/cast_lamp.py), as in the photos: a round sealed beam with a trim ring round
# it. A black housing behind the lens's rim, a bezel (black lip, chrome trim ring, a step to a shadow line), the beam's
# shallow bowl that lights with the headlights and a shield on its bulb. The lens is the dome above, clear ('lens'); its
# rim stands 11.5 mm behind the face, which is the farthest back it reaches. The right lamp is the left's mirror image.
aim = blender(normal)[0]
mid = blender(LAMP)[0]
behind = LENS[1] - 0.003  # along `aim` from the lens's middle on the face: just behind the rim
half = (LENS[0], LENS[0])
innards = cast_lamp.together(
    cast_lamp.unit(mid, aim, (0, 0, 1), half, [(1.0, behind, 'black'), (1.0, behind - 0.06, 'black'), (0.0, behind - 0.06, 'black')]),
    cast_lamp.unit(mid, aim, (0, 0, 1), half,
                   [(1.0, behind, 'black'), (0.96, behind, 'chrome'), (0.90, behind, 'dark'), (0.88, behind - 0.010, 'lamp'),
                    (0.5, behind - 0.030, 'lamp'), (0.0, behind - 0.035, 'lamp')]),
    cast_lamp.unit(mid, aim, (0, 0, 1), (0.2 * LENS[0],) * 2,
                   [(1.0, behind - 0.022, 'chrome'), (0.78, behind - 0.027, 'lamp'), (0.0, behind - 0.027, 'lamp')]),
)
put('headlight_L', None, *innards)
put('headlight_R', None, innards[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in innards[1].items()})
# The brake, behind the spokes, as parts of their own (blender/brakes.py): 'disc', which the game spins with the
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). As it comes a plain 234 mm disc and a
# small grey caliper; Borrade bromsskivor ('drilled') drills the disc, Större bromsskivor ('bigdiscs') makes it 277 mm
# and moves the caliper out over its edge (src/career/career.ts). These are in the source's size, like the wheel
# before it is scaled by SIZE. The rim tool measures the disc 67 mm out, just behind the spokes, where no caliper fits
# in front of it: DEEP puts it 55 mm further in. The caliper is behind the front axle, as on the photographs.
DEEP = 0.012
BRAKE = lay_brakes(put, blender, WHEEL, DEEP, 0.131, 0.155, 180, 'drilled', front=0.055)

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([q for q, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(q), not measured) for q, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'wipers', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('exhaust', (EXHAUST[0], -0.23, -1.75))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'wipers',
             'mirror_L', 'mirror_R', 'plate_rear', 'roofwing'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's from outside along the axle: seven spokes out to a lip, one
# spoke repeated, in the source's silver. Then the whole wheel in the car's own size, where the physics has it.
rim(load(args[0]), 7, 'chrome', BEAD, TYRE[0][1] - WHEEL[0], thick=0.012, flange=0.0175 / SIZE, deep=DEEP, brake='dark')
wheel = bpy.data.objects['wheel'].data
wheel.transform(Matrix.Scale(SIZE, 4))
# The hub's cap: the source's hub with its nuts as one low dome, over the place where one spoke repeated leaves a
# pinwheel of creases.
points, faces = turned([(0.070, 0.060, 'chrome'), (0.066, 0.079, 'chrome'), (0.035, 0.084, 'chrome'), (0, 0.086, None)],
                       (0, 0, 0), 16)
cap = bmesh.new()
cap.from_mesh(wheel)
corners = [cap.verts.new(p) for p in points]
for face in faces['chrome']:
    cap.faces.new([corners[i] for i in face]).material_index = wheel.materials.find('chrome')
cap.to_mesh(wheel)
cap.free()
bpy.data.objects['wheel'].location = Vector(blender(FRONT)[0])
wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    copy = bpy.data.objects.new('wheel_ref', bpy.data.objects['wheel'].data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
place_brakes(blender, BRAKE, WHEEL, bpy.data.objects['wheel'], SIZE)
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
