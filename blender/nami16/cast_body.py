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
from antennas import fit_antennas  # noqa: E402
from cast import (Source, banded, box, built, collection, crossing, joined, laid, met, panel,  # noqa: E402,F401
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
# Continuous outline for the cover, wing and rear panel. The inner end
# is close to circular. The outer end narrows as it wraps onto the wing.
def rear_outline():
    points = []
    start = (357.5, 212)
    for control1, control2, end, steps in [
        ((357.5, 257), (383, 282), (428, 283), 12),
        ((466, 284), (539, 283), (578, 277), 8),
        ((618, 271), (636, 251), (636, 212), 11),
        ((636, 173), (616, 153), (578, 147), 11),
        ((539, 141), (466, 140), (428, 141), 8),
        ((383, 142), (357.5, 167), (357.5, 212), 12),
    ]:
        for i in range(steps):
            t = i / steps
            u = 1 - t
            points.append(tuple((a*u**3 + 3*b*u*u*t + 3*c*u*t*t + d*t**3) / 1000
                                for a, b, c, d in zip(start, control1, control2, end)))
        start = end
    return points + points[:1]


LAMP = rear_outline()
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
    # In the lid's tilted view the groove in the source sits behind the
    # lens. Trace the visible brink instead, through the turn into lid_low.
    'lamp_lid': (BOOT_VIEW, [(0.370, -1.150), (0.380, -1.134), (0.390, -1.126),
                             (0.400, -1.121), (0.410, -1.1175), (0.420, -1.1145),
                             (0.430, -1.112), (0.450, -1.1075), (0.470, -1.102),
                             (0.490, -1.096), (0.510, -1.090), (0.530, -1.084)]),
    'lamp_wing': (REAR_VIEW, cut(LAMP, (0.46, 0.283), (0.38, 0.141))),
    'lamp_in': (REAR_VIEW, cut(LAMP, (0.46, 0.141), (0.42, 0.283))),
    'lamp': (REAR_VIEW, LAMP),
    # The line the rear wing ends on under the tail lamp, PLACED straight down from where the lamp's lower edge
    # begins to turn up into its inner end: the source has no seam between the wing and the panel between the
    # lamps.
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
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2,
                    tolerance=0.00025 if name.startswith('lamp') else SEAM, fair=FAIR.get(name))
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
# The loose indicators use amber to identify the fluted field in the shader.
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
# One continuous cover per lamp. Its recessed fields are added by rear_optics().
made += panel(Right(source), seams, 'taillight', 'lens', REAR_VIEW, ['lamp'], pair=True,
              rolled=False, joins=False, order=2, limit=120)
joined(made)

# Where three panels meet, their rolled edges' ends are put in one place: the door's lower corners on the sill,
# the boot lid's corner over the tail lamp and the rear panel's end on the bumper.
for point in ((0.688, -0.176, 0.507), (0.688, -0.177, -0.488), (0.499, 0.287, -1.826), (0.427, 0.088, -1.881)):
    met(made, point)

# Ease the folded lip out of the lamp recess. Follow the top of the seal
# with both edges of the fold, fading into the horizontal shut line and
# the unmodified outer corner. Station and rise are in millimetres.
def seat_boot_lip():
    mesh = bpy.data.objects['body_bootlid'].data
    lip = mesh.attributes['lip'].data
    folded = {i for face in mesh.polygons if lip[face.index].value for i in face.vertices}
    for i in folded:
        p = mesh.vertices[i].co
        if p.y > 1.80 and p.z < 0.29:
            rise = np.interp(abs(p.x) * 1000, [370, 381, 387, 397, 406, 425, 435, 454, 464, 485],
                                              [0, 2, 5, 5, 6, 6, 6, 3, 2, 0])
            p.z += rise / 1000
            p.y += rise * 0.00035
    mesh.update()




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


def both(name, colour, points, faces, sharp=(), measured=False):
    """The same on the car's two sides: the left side's as given in `name`_L, its mirror image in `name`_R."""
    put(name + '_L', colour, points, faces, sharp, measured)
    mirrored = {c: [f[::-1] for f in group] for c, group in faces.items()} if colour is None else [f[::-1] for f in faces]
    put(name + '_R', colour, np.asarray(points, float) * [-1, 1, 1], mirrored, sharp, measured)


def rear_optics():
    """Keep the original curved cover in the aperture. Set the two optical
    units into a burgundy housing, measured along the same arc as the cover."""
    glass = bpy.data.objects['taillight_L'].data
    lift, flat, _ = frame(REAR_VIEW, 1)
    uv, depth = flat(np.array([v.co[:] for v in glass.vertices]))

    # Recover the quadratic cast surface so the rims follow the glass even
    # where the indicator wraps round the quarter panel.
    def terms(q):
        u, v = q.T
        return np.column_stack([np.ones(len(q)), u, v, u*u, u*v, v*v])

    fit = np.linalg.lstsq(terms(uv), depth, rcond=None)[0]

    def behind(q, inset):
        return lift(q, terms(q) @ fit - inset)

    # Reuse the cover's triangulation at the back. The narrow black gasket
    # turns in from the lens perimeter to meet it.
    faces = [tuple(f.vertices) for f in glass.polygons]
    both('taillight', 'smoked', lift(uv, depth - 0.016), faces)
    boundary = {}
    for face in faces:
        for i, j in zip(face, face[1:] + face[:1]):
            if (j, i) in boundary:
                del boundary[j, i]
            else:
                boundary[i, j] = True
    outer = [i for i, _ in boundary]
    index = {v: i for i, v in enumerate(outer)}
    n = len(outer)
    centre = np.array([0.497, 0.212])
    edge = uv[outer]
    # A thin rubber bead wraps the edge and returns under the bodywork.
    rim = centre + (edge - centre) * [1.021, 1.044]
    lip = centre + (edge - centre) * [0.976, 0.944]
    points = np.vstack([behind(rim, 0.012), behind(rim, -0.001),
                        lift(edge, depth[outer] + 0.003), behind(lip, 0.001), behind(lip, 0.016)])
    wall = []
    for i, j in boundary:
        for k in (0, n, 2*n, 3*n):
            a, b = k + index[i], k + index[j]
            wall += [(a, b, b + n), (a, b + n, a + n)]
    both('taillight', 'black', points, wall)

    # The circular brake ring surrounds a clear reversing lens. A separate
    # oval amber cup sits at the outer end. Section radii are in the unrolled
    # view, compensating for the extra width of the curved surface.
    def insert(x, aspect, section, steps):
        angles = np.arange(steps) * (2 * math.pi / steps)
        direction = np.column_stack([aspect * np.cos(angles), np.sin(angles)])
        rings = [behind([x, 0.212] + radius * direction, inset) for radius, inset, _ in section]
        points = np.vstack(rings + [behind(np.array([[x, 0.212]]), 0.006)])
        fields = {}
        for k, (_, _, colour) in enumerate(section):
            triangles = fields.setdefault(colour, [])
            for j in range(steps):
                a, b = k * steps + j, k * steps + (j + 1) % steps
                if k + 1 == len(section):
                    triangles.append((a, len(points) - 1, b))
                else:
                    triangles.extend([(a, a + steps, b + steps), (a, b + steps, b)])
        both('taillight', None, points, fields)

    insert(0.425, 0.84, [(0.055, 0.016, 'black'), (0.054, 0.005, 'dark'),
                          (0.051, 0.004, 'tail'), (0.036, 0.005, 'black'),
                          (0.034, 0.008, 'dark'), (0.032, 0.009, 'reverse')], 32)
    insert(0.573, 1.10, [(0.045, 0.016, 'black'), (0.044, 0.006, 'smoked'),
                          (0.040, 0.005, 'amber'), (0.028, 0.009, 'amber')], 28)


rear_optics()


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


# The detachable hardtop. On the source the glass runs down into the ditch at
# deck height. Lift its bottom over the painted rail and wrap the lower corners
# forwards around the pillars, keeping the header and side openings fixed.
def hardtop(points):
    x, y, z = points.T
    t = np.clip((y - 0.735) / 0.445, 0, 1)
    w = t**2 * (3 - 2 * t)
    height = z + w * (0.037 + 0.009 * (x / 0.50)**2)

    # Horizontal sections through the side of the glass, in Blender axes.
    # The cast side sweeps far back. Bring it to 145-175 mm behind the door
    # glass and carry it outwards to meet the much narrower painted post.
    stations = [0.735, 0.762, 0.852, 0.962, 1.016, 1.061, 1.152, 1.170, 1.180, 1.200, 1.275]
    cast_width = [0.426, 0.451, 0.471, 0.489, 0.495, 0.499, 0.507, 0.508, 0.508, 0.508, 0.508]
    rim = np.interp(y, stations, cast_width)
    front_edge = [0.735, 0.749, 0.770, 0.770, 0.775, 0.782, 0.798, 0.803, 0.808, 0.826, 0.901]
    front = np.interp(y, stations, front_edge)
    outer_width = [0.426, 0.474, 0.531, 0.562, 0.578, 0.589, 0.611, 0.615, 0.616, 0.617, 0.617]
    width = np.interp(y, stations, outer_width)
    front = np.where(y <= 0.735, y, front)
    u = np.minimum(abs(x) / rim, 1)
    # Turn the glass into the sides. The tangent at the post points along
    # the car, tapering into the original header at the top.
    turn = np.clip((y - 0.735) / 0.20, 0, 1)
    depth = y + 0.008 * w
    # Ease the last few centimetres around the side so the rubber keeps
    # its width and the lip does not double back at the lower corner.
    curve = u**5 * (1 + 0.46 * turn * u**4 * (1 - u**8))
    along = depth + (front - depth) * curve
    across = width * (u + 0.21 * turn * (u - u**5))
    # Compress the pillar itself towards the door, leaving the opening fixed.
    h = [0.410, 0.427, 0.437, 0.487, 0.514, 0.546, 0.606, 0.661, 0.685]
    far = np.interp(z, h, [1.20, 1.17, 1.152, 1.061, 1.016, 0.962, 0.852, 0.762, 0.735])
    post = (abs(x) > rim) & (y > 0.635)
    fraction = np.clip((y - 0.635) / (far - 0.635), 0, 1)
    along[post] = y[post] - fraction[post] * (far[post] - np.interp(far[post], stations, front_edge))
    door = np.interp(height, [0.38, 0.44, 0.50, 0.55, 0.61, 0.66, 0.685],
                     [0.686, 0.657, 0.626, 0.599, 0.56, 0.52, 0.48])

    def section(widths):
        return door + fraction * (np.interp(far, stations, widths) - door)

    # Keep a little of the convexity between the ends of each section.
    pillar = section(outer_width) + 0.22 * (abs(x) - section(cast_width))
    across[post] = pillar[post]
    # A small fillet above the painted rail keeps the lower return inside
    # the corner as the wide original post closes up.
    along[post] -= 0.011 * np.clip((0.461 - height[post]) / 0.009, 0, 1) * fraction[post]**3
    across[y <= 0.635] = abs(x[y <= 0.635])
    return np.column_stack([np.sign(x) * across, along, height])


def wrap_rear_window(obj, count=None):
    # Transform the cast normals by the inverse transpose of the local
    # deformation, including the mirrored side. Leave rolled edges sharp.
    mesh = obj.data
    xyz = np.array([v.co[:] for v in mesh.vertices])
    count = count or len(xyz)
    shade = mesh.attributes['shade'].data
    normals = np.array([v.vector[:] for v in shade])
    active = (np.arange(len(xyz)) < count) & (xyz[:, 1] > 0.635) & (np.linalg.norm(normals, axis=1) > 0)
    p = xyz[active]
    jac = np.stack([(hardtop(p + d) - hardtop(p - d)) / 0.0002 for d in np.eye(3) * 0.0001], axis=1)
    transformed = np.linalg.solve(jac, normals[active, :, None])[:, :, 0]
    if obj.name == 'body_roof':
        # The pillar is continuous paint. Blend its shallow longitudinal
        # curvature into the crown without a crease at a section boundary.
        px, py, pz = hardtop(p).T
        slope = np.interp(pz, [0.40, 0.50, 0.60, 0.655, 0.69], [0.46, 0.49, 0.65, 0.96, 1.70])
        pillar_normal = np.column_stack([np.sign(px), 0.12 + (py - 0.70) * 0.50, slope])
        blend = np.clip((0.69 - pz) / 0.055, 0, 1) * np.clip((py - 0.635) / 0.05, 0, 1)
        transformed = (1 - blend[:, None]) * transformed + blend[:, None] * pillar_normal
    normals[active] = transformed / np.linalg.norm(transformed, axis=1)[:, None]
    shade.foreach_set('vector', normals.ravel())
    # At the lower corner the cast return doubles back up through the seal.
    # Roll its tip down inside the post instead, on both sides.
    if obj.name == 'body_roof':
        x, y, z = xyz[:count].T
        tip = (y > 1.20) & (abs(x) > 0.49) & (z > 0.420)
        xyz[:count][tip, 2] = 0.406
    else:
        # The source seal has an inward notch at the start of the bend.
        # Continue its outer edge under the post instead of stretching
        # that notch around the side of the glass.
        x, y, z = xyz.T
        notch = (abs(y - 1.153) < 0.002) & (abs(abs(x) - 0.490) < 0.002) & (z < 0.430)
        xyz[notch, 0] = np.sign(x[notch]) * 0.505
        xyz[notch, 2] += 0.010
    xyz[:count] = hardtop(xyz[:count])
    mesh.vertices.foreach_set('co', xyz.ravel())
    mesh.update()


# Take the painted rail all the way to the actual cast boundaries. Resampling
# the pillar edge independently leaves a wavy hairline across the paint.
def rim_points(name):
    mesh = bpy.data.objects[name].data
    edges = set()
    for f in mesh.polygons:
        if not mesh.attributes['lip'].data[f.index].value and mesh.materials[f.material_index].name != 'glass':
            edges.symmetric_difference_update(f.edge_keys)
    return np.array([mesh.vertices[i].co[:] for i in sorted({i for e in edges for i in e})])


pillar_edge = rim_points('body_roof')
x, y, z = pillar_edge.T
pillar_edge = pillar_edge[(x > 0.497) & (y > 0.607) & (z < 0.417) & ((y > 0.62) | (z < 0.383))]
pillar_edge = pillar_edge[pillar_edge[:, 1].argsort()]
glass_edge = rim_points('body_backlight')
x, y, z = glass_edge.T
glass_edge = glass_edge[(x >= 0) & (y > np.interp(x, [0, 0.13, 0.24, 0.35, 0.455, 0.49],
                                               [1.266, 1.262, 1.251, 1.235, 1.207, 1.193]))]
glass_edge = glass_edge[glass_edge[:, 0].argsort()[::-1]]
inner = hardtop(np.vstack([pillar_edge, glass_edge]))
foot = stretch('foot', TOP_VIEW, (-0.607, 0.337), (-1.3445, MIDDLE), 256)
foot[-1, 0] = 0
# Keep the corner and the straight rear run in register with the gasket.
station = np.r_[0, np.cumsum(np.linalg.norm(np.diff(inner, axis=0), axis=1))]
u = np.interp(station, [0, station[len(pillar_edge) - 1], station[len(pillar_edge) + 4], station[-1]],
              [0, np.argmin(abs(foot[:, 1] - 0.94)), np.argmin(abs(foot[:, 0] - 0.53)), len(foot) - 1])
outer = np.column_stack([np.interp(u, np.arange(len(foot)), v) for v in foot.T])

# The paint rolls over a narrow black seal. Fade the step into the belt at
# the door, and keep the seal's bottom tucked just under the deck seam.
def roof_strip(a, b, colour):
    # At the door the rail faces up and the vertical seal faces outwards.
    points, faces = ruled(a, b, (1, 0, 1))
    put('body_roof', colour, points, faces)
    put('body_roof', colour, points * [-1, 1, 1], [f[::-1] for f in faces])


edge = outer.copy()
edge[:, 2] += np.interp(outer[:, 1], [0.607, 0.82, 1.20], [0.008, 0.011, 0.014])
shoulder = edge + (inner - edge) * 0.12
shoulder[:, 2] += 0.002
bead = edge - [0, 0, 0.005]
roof_strip(inner, shoulder, 'paint')
roof_strip(shoulder, edge, 'paint')
roof_strip(edge, bead, 'paint')
roof_strip(bead, outer - [0, 0, 0.004], 'black')

# Two chrome catches bridge the seal beside the boot lid seams. Sections
# across each catch, from the roof down to the deck, on a dark rubber pad.
def catch(colour, sections):
    rings = []
    for y, h, width, thickness in sections:
        rings.append([(0.49 + x, y, h + z) for x, z in
                      [(-width, 0), (width, 0), (width, thickness - 0.003),
                       (width - 0.003, thickness), (-width + 0.003, thickness), (-width, thickness - 0.003)]])
    points, bands, ends = skinned(rings)
    faces = [f for band in bands for f in band] + ends
    edges = [(i + j, i + (j + 1) % 6) for i in (0, len(points) - 6) for j in range(6)]
    for i in range(0, len(points) - 6, 6):
        edges.extend((i + j, i + j + 6) for j in (0, 1, 2, 5))
    put('body_roof', colour, points, faces, edges)
    put('body_roof', colour, points * [-1, 1, 1], [f[::-1] for f in faces], edges)


catch('black', [(1.275, 0.418, 0.025, 0.012), (1.312, 0.411, 0.025, 0.012),
                (1.329, 0.410, 0.020, 0.010)])
catch('chrome', [(1.251, 0.435, 0.018, 0.010), (1.260, 0.433, 0.024, 0.014),
                 (1.285, 0.426, 0.024, 0.016), (1.304, 0.422, 0.023, 0.012),
                 (1.309, 0.421, 0.020, 0.009)])
catch('chrome', [(1.310, 0.421, 0.013, 0.007), (1.326, 0.418, 0.013, 0.007)])

# The side windows. The source's are open, so the glass is a flat sheet in the opening, 8 mm inside the panels'
# skin, where their edges round it are rolled in to: from the A-pillar's foot up its rear edge, back along the
# hardtop's rail, down its post and forwards along the door's belt, a centimetre under it. On it, 2 mm proud, the
# quarter light's black frame under the pillar, 33 mm wide across it, and the black post behind the quarter light.
IN = np.array([0.008, 0, 0])
pillar = stretch('opening', TOP_VIEW, (0.46, 0.340), (0.0, 0.6065), 8)
window = np.vstack([pillar[:-1], stretch('opening', TOP_VIEW, (0.0, 0.6065), (-0.59, 0.625), 8)[:-1],
                    stretch('opening', TOP_VIEW, (-0.59, 0.625), (-0.607, 0.32), 8)[:-1],
                    stretch('belt', TOP_VIEW, (-0.607, 0.32), (0.46, 0.340), 10)[:-1] - [0, 0, 0.01]]) - IN
faces = [tuple(t) for t in tessellate_polygon([[Vector((q[1], q[2], 0)) for q in window]])]
faces = [t if np.cross(window[t[1]] - window[t[0]], window[t[2]] - window[t[0]])[0] > 0 else t[::-1] for t in faces]
both('body_door', 'glass', window, faces)
both('body_door', 'black', *ruled(pillar - 0.75 * IN, pillar - 0.75 * IN + [0, 0.066, 0], (1, 0, 0)))
post = np.array([stretch('opening', TOP_VIEW, (-0.055, 0.64), (-0.055, 0.64), 1)[0],
                 stretch('belt', TOP_VIEW, (0.045, 0.34), (0.045, 0.34), 1)[0]]) - 0.75 * IN
both('body_door', 'black', *ruled(post - [0, 0.011, 0], post + [0, 0.011, 0], (1, 0, 0)))

# The rubber wiper along the base of each side window extends past the
# glass onto the belt. Tuck its bottom under the painted shoulder.
belt = window[-9:] + [0, 0, .010]
belt = np.vstack([belt, pillar[0]-IN])
belt[0] += [-.004, -.008, 0]
belt[-1] += [-.018, .020, 0]
# The seal tapers under the rising rear corner, clear of the crew names.
belt[:2, 2] = [.354, .353]
both('body_door', 'black', *ruled(belt + [.028, 0, -.006], belt + [.006, 0, .009], (1, 0, 1)))
both('body_door', 'dark', *ruled(belt + [.006, 0, .009], belt + [-.006, 0, .009], (0, 0, 1)))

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

# Door mirrors. Sections from the painted nose to the inset glass.
# The outer end sits slightly lower and further back than the stalk.
def door_mirror():
    t = np.arange(24) * np.pi/12
    x = np.sign(np.cos(t)) * abs(np.cos(t))**.81
    z = np.sign(np.sin(t)) * abs(np.sin(t))**.81
    rings = []
    for depth, radius in [(-57, .22), (-52, .48), (-40, .73), (-20, .92), (5, 1),
                          (26, .99), (34, .94), (34, .87), (29, .85)]:
        rings.append(np.column_stack((764 + 85*radius*x, -18 + depth + 12*radius*x,
                                      421 + radius*(59*z - 9*x - 4*x*z)))/1000)
    points, bands, ends = skinned(rings)
    paint = [f for band in bands for f in band[:14]] + ends[:len(ends)//2]
    black = [f for band in bands for f in band[14:]]
    both('mirror', None, points, {'paint': paint, 'black': black, 'glass': ends[len(ends)//2:]},
         [(i+j, i+(j+1)%24) for i in (144, 168, 192) for j in range(24)], measured=True)

    # Low oval foot, then a short black swivel under the inner corner.
    t = np.arange(16) * np.pi/8
    rings = [np.column_stack((725+rx*np.cos(t), -56+ry*np.sin(t), height-6*np.cos(t)))/1000
             for height, rx, ry in [(307, 21, 42), (334, 23, 45), (343, 20, 40), (349, 13, 26)]]
    points, bands, ends = skinned(rings)
    both('mirror', 'paint', points, [f for band in bands for f in band] + ends, measured=True)
    both('mirror', 'black', *rod((.727, -.054, .342), (.734, -.042, .382), .015, 12))


door_mirror()


def fitting(name, view, side, centre, layers, steps=16, span=0):
    """Press a sequence of round or elongated rings onto a curved panel.
    Dimensions in mm. Each layer gives radius, stand-off and the finish
    from the previous ring. A zero radius closes the centre."""
    lift, _, facing = frame(view, side)

    def surface(uv, height):
        uv = np.array(uv, float)/1000 + centre
        direction = facing(uv)
        origins = lift(uv, 1.2)
        return np.array([tree.ray_cast(Vector(p), -Vector(n))[0][:] for p, n in zip(origins, direction)]) + direction * (height/1000)

    if span:
        half = np.linspace(-np.pi/2, np.pi/2, steps//2 + 1)
        angles = np.r_[half, half + np.pi]
        offset = np.repeat([span, -span], len(half))
    else:
        angles = np.arange(steps) * 2*np.pi / steps
        offset = 0
    count = len(angles)
    points, faces, sharp = [], {}, []
    for radius, height, colour in layers:
        uv = np.column_stack((radius*np.cos(angles)+offset, radius*np.sin(angles))) if radius else [(0, 0)]
        first = len(points)
        points.extend(surface(uv, height))
        if radius:
            sharp.extend((first+j, first+(j+1)%count) for j in range(count))
        if first:
            group = faces.setdefault(colour, [])
            for j in range(count):
                a, b = first-count+j, first-count+(j+1)%count
                group.append((a, b, first+j if radius else first))
                if radius:
                    group.append((b, b+count, first+j))
    if view == 'top' or (view == 'side' and side > 0):
        faces = {k: [f[::-1] for f in fs] for k, fs in faces.items()}
    put(name, None, points, faces, sharp)


for side, tag in ((1, '_L'), (-1, '_R')):
    door = 'body_door' + tag
    fitting(door, 'side', side, (-.477, .247), [
        (25, -2, None), (24, 3, 'black'), (21, 6, 'chrome'), (18, 6, 'chrome'),
        (16, 2, 'dark'), (0, 2, 'chrome')], span=40)
    fitting(door, 'side', side, (-.453, .247), [
        (13, .5, None), (14, 8, 'dark'), (12, 14, 'chrome'), (7, 17, 'chrome'), (0, 18, 'chrome')], span=15)
    fitting(door, 'side', side, (-.523, .247), [
        (13, 1, None), (12, 6, 'chrome'), (8, 7, 'chrome'), (6, 6, 'black'), (0, 6, 'dark')], 12)
    fitting(door, 'side', side, (-.523, .247), [(1.6, 6, None), (0, 8, 'black')], 6, 3)

# Fuel flap on the left shoulder only. Leave the existing paint inside
# the circular reveal so the reflected sky follows the wing's curvature.
fitting('body_quarter_L', 'top', 1, (.609, -1.368), [
    (72, -2, None), (70, 2.5, 'paint'), (67, 2.5, 'dark'), (65, -2, 'paint')], 40)


# Radiused amber side markers with a screw at either end.
for side in (-1, 1):
    fitting('body_bumper_front', FRONT_VIEW, side, (side*.775, -.0375), [
        (18, -2, None), (17, 2, 'black'), (15, 4, 'amber'), (0, 5, 'amber')], span=37)
    for u in (.736, .814):
        fitting('body_bumper_front', FRONT_VIEW, side, (side*u, -.0375), [
            (4, 4, None), (3, 6, 'dark'), (0, 6, 'chrome')], 8)

# Slim blades following the windscreen, with a raised arm to the central clip.
for pivot, tip in (((0.42, 0.515), (-0.05, 0.565)), ((-0.08, 0.575), (-0.50, 0.475))):
    pivot, tip = np.array(pivot), np.array(tip)
    clip = pivot + .59*(tip-pivot)
    put('wipers', 'black', *laid(tree, 'top', [pivot+.18*(tip-pivot), tip], (-.006, .006), .009))
    put('wipers', 'dark', *laid(tree, 'top', [pivot, clip], (-.005, .005), .015, sink=-.008))
    for pos, r in [(pivot, 12), (clip, 9)]:
        fitting('wipers', 'top', 1, pos, [(r, -1, None), (r, 14, 'black'), (r-3, 18, 'dark'), (0, 18, 'black')], 10)

# The radiator is behind the opening, with five horizontal fins, two
# upright supports and the small brackets visible at the ends. Use a dark
# rear wall so a low camera cannot see through the engine bay.
def grille():
    part = 'body_bumper_front'
    for z, width in [(-.109, .284), (-.131, .321), (-.153, .335), (-.175, .315), (-.197, .245)]:
        put(part, 'chrome', *box((-width, width), (-1.634, -1.615), (z-.003, z+.003), top=True))
    for sign in (-1, 1):
        for x, bottom in [(.138, -.215), (.313, -.189)]:
            put(part, 'dark', *box((sign*x-.006, sign*x+.006), (-1.662, -1.65), (bottom, -.099), top=True))
        # Angled ends of the top air guide.
        put(part, 'dark', *rod((sign*.229, -1.686, -.099), (sign*.306, -1.686, -.146), .006, 8))
        put(part, 'dark', *rod((sign*.306, -1.686, -.146), (sign*.358, -1.686, -.146), .006, 8))


grille()

# The recess has a flat, sloping bed. Finish the rolled sides and sill on its perimeter:
# the fixed 12 mm return stops short at the sides, especially beside the boot lid.
rear = bpy.data.objects['body_rear'].data
bed = {i for f in rear.polygons if rear.attributes['loose'].data[f.index].value for i in f.vertices}
skin = {i for f in rear.polygons if not rear.attributes['lip'].data[f.index].value for i in f.vertices}
for v in rear.vertices:
    x, _, height = v.co
    if v.index in skin or abs(x) > 0.202 or height < 0.100:
        continue
    # Match in rear elevation, so the varying depth of the recess doesn't skew the pairing.
    target = min((rear.vertices[i].co for i in bed), key=lambda p: (p.x - x)**2 + (p.z - height)**2)
    assert math.hypot(target.x - x, target.z - height) < 0.006
    v.co = target
rear.update()

# Seat the detachable, blank 310 x 155 mm plate parallel to the bed. Sample inside
# the opening, clear of the sill and the boot lid. Blender +Y points rearwards.
def bed_depth(height):
    return tree.ray_cast(Vector((0, 3, height)), Vector((0, -1, 0)))[0].y


centre = np.array([0, bed_depth(0.188), 0.188])
rise = np.array([0, bed_depth(0.250) - bed_depth(0.130), 0.120])
rise /= np.linalg.norm(rise)
outward = np.cross(rise, [1, 0, 0])


def on_plate(x, y, depth):
    return centre + [x, 0, 0] + y * rise + depth * outward


# A thin dark backing with rounded corners, a bevel and a light face.
rings = []
for inset, depth in ((0, -0.001), (0, 0.005), (0.003, 0.008)):
    w, h = 0.155 - inset, 0.0775 - inset
    outline = rounded(-w, w, -h, h, 0.010 - inset, step=30)[1:-1]
    rings.append([on_plate(x, y, depth) for x, y in outline])
points, bands, ends = skinned(rings)
n = len(outline)
edges = [(k + i, k + (i + 1) % n) for k in (0, n, 2 * n) for i in range(n)]
# Fan from the centre to avoid a long diagonal across the face after millimetre rounding.
face = [(3 * n, 2 * n + i, 2 * n + (i + 1) % n) for i in range(n)]
points = np.vstack([points, on_plate(0, 0, 0.008)])
put('plate_rear', None, points, {'plate': face, 'dark': sum(bands, []) + ends[:n - 2]}, edges)
for x in (-0.089, 0.089):
    put('plate_rear', 'chrome', *rod(on_plate(x, 0.060, 0.008), on_plate(x, 0.060, 0.012), 0.006, 8))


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
FLOOR, LOWEST, HOUSE, WALL, RIM, INNER, LIFT = -0.208, -0.268, 0.36, 0.45, 0.60, 0.673, 0.047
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
    # The front corner turns back up into the wheel well. Keep the
    # winding across the fold even where the last face looks upwards.
    faces = fan if side * z < 0 else [t[::-1] for t in fan]
    put('body_floor', 'black', points, faces)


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
        # Splicing a barrel edge into the measured lip can leave two
        # samples at the same millimetre. Merge them before forming quads.
        keep = np.r_[True, np.linalg.norm(np.diff(lip, axis=0), axis=1) > .0015]
        lip, angle = lip[keep], angle[keep]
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
# The feed pipe stays with the floor when the silencer breaks away.
# Shared rings at the two bends avoid overlapping caps under the seats.
def feed_pipe():
    path = np.array([(-.17, -.80), (-.29, -.16), (-.30, -.05), (-.30, .71),
                     (-.307, .82), (-.418, 1.46), (-.425, 1.565)])
    t = np.arange(12)*np.pi/6
    rings = []
    for (x, y), (dx, dy) in zip(path, np.gradient(path, axis=0)):
        radius = .025 / np.hypot(dx, dy)
        rings.append(np.column_stack([x + dy*radius*np.cos(t), y - dx*radius*np.cos(t), -.24 + .025*np.sin(t)]))
    points, bands, ends = skinned(rings)
    put('body_floor', 'chrome', points, [f for band in bands for f in band] + ends,
        [(base+j, base+(j+1)%12) for base in (0, len(points)-12) for j in range(12)])


feed_pipe()
RODS = [('dark', 0.025, 6, (0.0, -0.24, 0.15), (0.0, -0.24, -1.08))]  # propeller shaft
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.30, -0.24, 1.18), (side * 0.58, -0.22, WHEEL[2])),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.23, REAR[2]), (side * 0.58, REAR[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.24, -0.90), (side * 0.58, -0.23, -1.16))]  # rear lower arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose exhaust stays centred on the original pipe. A transverse oval
# silencer with crimped caps sits between the feed pipe and the bumper.
EXHAUST = (-0.43, -0.231)
can, faces = turned([(0, -0.571, 'dark'), (.76, -.571, 'dark'), (.92, -.568, 'dark'),
                     (1, -.563, 'dark'), (1, -.557, 'dark'), (.94, -.553, 'dark'),
                     (.94, -.307, 'dark'), (1, -.303, 'dark'), (1, -.297, 'dark'),
                     (.92, -.292, 'dark'), (.76, -.289, 'dark'), (0, -.289, None)], (0, 0, 0), 20)
can[:, 1] = 1.638 + can[:, 1] * .112
can[:, 2] = -.235 + can[:, 2] * .033
put('exhaust', None, can, faces)

# Turn the shell back into the bore. Only the rolled steel lip and the
# outside see daylight. Keep the final rings concentric for exhaustTip().
tube, faces = turned([(0, 1.708, 'dark'), (.024, 1.708, 'dark'), (.024, 1.763, 'dark'),
                      (.029, 1.776, 'dark'), (.029, 1.802, 'chrome'), (.030, 1.963, 'chrome'),
                      (.029, 1.966, 'chrome'), (.027, 1.966, 'black'), (.026, 1.963, 'black'),
                      (.025, 1.844, 'black'), (.019, 1.817, 'black'), (0, 1.817, None)], (0, 0, 0), 28)
put('exhaust', None, tube[:, [2, 0, 1]] + (EXHAUST[0], 0, EXHAUST[1]), faces)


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

# Only the cast shell needs shaping. The rail and catches are already in place.
cast_roof_count = len(bpy.data.objects['body_roof'].data.vertices)
for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([q for q, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(q), not measured) for q, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
seat_boot_lip()

# Black stone protection below the painted lower door seam.
for tag in ('_L', '_R'):
    mesh = bpy.data.objects['body_sill' + tag].data
    mesh.materials[mesh.materials.find('paint')] = bpy.data.materials['black']


def intake_return():
    """Roll the painted edge into the opening, then carry a dark duct
    behind the radiator fins. Follow the actual rim all the way around."""
    mesh = bpy.data.objects['body_bumper_front'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    bridged = bm.verts.layers.bool['bridged']
    paint, black = mesh.materials.find('paint'), mesh.materials.find('black')
    old = [f for f in bm.faces if f.material_index == black and
           all(abs(v.co.x) < .43 and v.co.z < -.055 for v in f.verts)]
    rim = {loop.vert: loop.link_loop_next.vert for f in old for loop in f.loops
           if any(n.material_index == paint for n in loop.edge.link_faces)}
    start = min(rim, key=lambda v: v.index)
    edge = [start]
    while rim[edge[-1]] != start:
        edge.append(rim[edge[-1]])
    assert len(edge) == len(rim) and len(edge) > 40
    bmesh.ops.delete(bm, geom=old, context='FACES')

    def tri(a, b, c, material):
        f = bm.faces.new((a, b, c))
        f.smooth = True
        f[lip] = True
        f.material_index = material

    previous = edge
    for width, height, recess, mat in [(.992, .95, .008, paint), (.981, .90, .022, paint),
                                       (.976, .88, .036, black), (.976, .88, None, black)]:
        row = []
        for v in edge:
            x, y, z = v.co
            p = bm.verts.new((x * width, y + recess if recess else -1.598, -.157 + (z+.157) * height))
            p[bridged] = True
            row.append(p)
        for i in range(len(row)):
            tri(previous[i-1], previous[i], row[i], mat)
            tri(previous[i-1], row[i], row[i-1], mat)
        previous = row
    centre = bm.verts.new((0, -1.598, -.157))
    centre[bridged] = True
    for i in range(len(row)):
        tri(row[i-1], row[i], centre, black)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


intake_return()


def front_indicator(obj, side):
    """The loose lens keeps the footprint of its cast opening. Carry a
    narrow seal, a silver bevel and the two screw heads on the same part."""
    from mathutils.bvhtree import BVHTree
    lift, flat, facing = frame(FRONT_VIEW, 1)
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']

    bridged = bm.verts.layers.bool['bridged']
    for colour in ('black', 'chrome', 'dark'):
        if mesh.materials.find(colour) == -1:
            mesh.materials.append(bpy.data.materials[colour])

    def vert(p):
        v = bm.verts.new(p)
        v[bridged] = True
        return v

    def tri(a, b, c, colour):
        f = bm.faces.new((a, b, c))
        f.smooth = True
        f[lip] = True
        f.material_index = mesh.materials.find(colour)

    boundary = [(loop.vert, loop.link_loop_next.vert) for f in bm.faces for loop in f.loops if loop.edge.is_boundary]
    edge = [a for a, _ in boundary]
    uv, _ = flat(np.array([v.co[:] for v in edge]))
    # Offset from each end's local centre to round both ends evenly.
    offsets = uv - np.column_stack([side * np.clip(side * uv[:, 0], .379, .580), np.full(len(edge), .0825)])
    offsets /= np.linalg.norm(offsets, axis=1)[:, None]
    previous = {v: v for v in edge}
    for inset, rise, colour in [(.008, .0005, None), (.004, .001, 'chrome'), (0, -.001, 'black')]:
        q = uv - inset * offsets
        # Sample the convex lens again at the new rim, including the
        # more steeply curved outboard end.
        pts = lift(q, source.mean_height(FRONT_VIEW, q) + rise)
        if colour is None:
            for v, p in zip(edge, pts):
                v.co = p
        else:
            current = {v: vert(p) for v, p in zip(edge, pts)}
            for a, b in boundary:
                tri(previous[b], previous[a], current[a], colour)
                tri(previous[b], current[a], current[b], colour)
            previous = current
    for v in bm.verts:
        if v not in edge and not v[bridged]:
            q, h = flat(np.array([v.co[:]]))
            v.co = lift(q, h + .0005)[0]

    surface = BVHTree.FromBMesh(bm)
    for u in (.359, .600):
        q = np.array([[side * u, .0825]])
        n = Vector(facing(q)[0])
        p, normal, _, _ = surface.ray_cast(lift(q, .10)[0], -n)
        right = normal.cross(Vector((0, 0, 1))).normalized()
        up = normal.cross(right)
        centre = vert(p + normal * .004)
        for radius, height in [(.006, .001), (.004, .003)]:
            ring = [vert(p + normal * height + radius * (math.cos(t)*right + math.sin(t)*up))
                    for t in np.arange(10) * math.pi / 5]
            if height > .001:
                for i in range(10):
                    tri(last[i-1], last[i], ring[i], 'dark')
                    tri(last[i-1], ring[i], ring[i-1], 'dark')
                    tri(ring[i-1], ring[i], centre, 'chrome')
            last = ring
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


for tag, sign in (('_L', 1), ('_R', -1)):
    front_indicator(bpy.data.objects['blinker' + tag], sign)


def rear_bumper():
    """Follow the original bumper in its unrolled view. Keep the cast perimeter
    and its folded seams, with continuous rows around the shoulder and lower roll."""
    from mathutils.geometry import delaunay_2d_cdt
    from mathutils.bvhtree import BVHTree
    from patch import inside

    obj = bpy.data.objects['body_bumper_rear']
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    bridged = bm.verts.layers.bool['bridged']
    skin = [f for f in bm.faces if not f[lip]]
    cast = BVHTree.FromPolygons([v.co[:] for v in bm.verts], [[v.index for v in f.verts] for f in skin])
    lift, flat, facing = frame(REAR_BUMPER_VIEW, 1)
    boundary = set()
    for f in skin:
        for loop in f.loops:
            a, b = loop.vert, loop.link_loop_next.vert
            if (b, a) in boundary:
                boundary.remove((b, a))
            else:
                boundary.add((a, b))
    follow = dict(boundary)
    verts = [next(iter(follow))]
    while follow[verts[-1]] != verts[0]:
        verts.append(follow[verts[-1]])
    assert len(verts) == len(boundary)
    bmesh.ops.delete(bm, geom=skin, context='FACES')
    outline = flat(np.array([v.co[:] for v in verts]))[0]
    uv = list(outline)
    edges = [(i, (i+1) % len(verts)) for i in range(len(verts))]

    def face(a, b, c, colour='paint', edge=False):
        if mesh.materials.find(colour) == -1:
            mesh.materials.append(bpy.data.materials.get(colour) or bpy.data.materials.new(colour))
        f = bm.faces.new((a, b, c))
        f.smooth = True
        f[lip] = edge
        f.material_index = mesh.materials.find(colour)

    def point(u, z, offset=0, drop=0):
        q = np.array([[u, z]]) / 1000
        normal = facing(q)[0]
        origin = lift(q, 0.3)[0]
        hit = cast.ray_cast(origin, -normal)[0]
        assert hit is not None, (u, z)
        pos = np.array(hit) + normal * (offset / 1000)
        pos[2] -= drop / 1000
        v = bm.verts.new(pos)
        v[bridged] = bool(offset or drop)
        return v

    # Height, outward displacement and drop in mm. The small return below
    # the top ledge distinguishes it from the convex face in side light.
    section = [(74, 0, 0), (53, 0, 0), (37, 1, 0), (27, 2, 0),
               (22, 1, 0), (19, -3, 0), (16, -3, 0), (13, 1, 0), (7, 1, 0),
               (-21, 0, 0), (-52, 0, 0), (-90, 2, 0), (-120, 6, 0),
               (-143, 13, 0), (-155, 22, 1), (-163, 13, 5),
               (-173, 34, 32), (-181, 53, 46)]
    stations = [0, 84, 168, 240, 300, 350, 394, 435, 474, 514, 555, 600,
                640, 677, 713, 749, 785, 820, 855, 890, 915]
    lower_edge = set()
    for z, delta, drop in section:
        # Keep the trailing corners at the wheel arches fixed. More stations
        # on the right define the shallow arch above the tailpipe.
        row = [-u for u in stations[:0:-1]] + stations
        if z < -120:
            row = sorted(row + [-367, -375, -385, -405, -416, -425, -447, -459, -485,
                                -494, -502, -506, -526, -534, -574, 534, 574])
        if z < -155:
            row = [u for u in row if abs(u) <= 890]
        if z >= -52:
            row = [-933] + row + [933]
        last = None
        for u in row:
            if z == -21 and 750 <= abs(u) <= 900:
                last = None
                continue
            weight = np.clip((930 - abs(u)) / 230, 0, 1) if z < -90 else 1
            taper = np.interp(abs(u), [0, 340, 435, 475, 515, 555, 600, 640, 690],
                              [1, 1, .97, .92, .83, .67, .38, .16, 0])
            v = point(u, z, delta * weight, drop * taper)
            if z == -181:
                lower_edge.add(v)
            if u < 0 and z < -120:
                clearance = np.interp(abs(v.co.x - EXHAUST[0]), [0, .017, .032, .046, .056, .066, .074],
                                      [1, .96, .82, .53, .21, .03, 0])
                v.co.z += clearance * np.interp(-z, [120, 143, 155, 163, 173, 181], [0, 4, 9, 15, 44, 49]) / 1000
            if last is not None:
                edges.append((last, len(verts)))
            last = len(verts)
            uv.append((u / 1000, z / 1000))
            verts.append(v)

    # Recessed red side markers. Each end of a lens has a small screw.
    holes = []
    def disc(u, radius, height):
        return [point(u + radius * math.sin(t), -23 + radius * math.cos(t), height)
                for t in np.arange(8) * math.pi / 4]

    for side in (-1, 1):
        previous = None
        for radius, depth, colour in [(20, 0, None), (17, -3, 'paint'), (15, -3, 'black'), (13, -1, 'reflector')]:
            ring = []
            for end in (1, -1):
                for i in range(9):
                    t = i * math.pi / 8
                    u = side * 822 + end * (42 + radius * math.sin(t))
                    z = -23 + end * radius * math.cos(t)
                    ring.append((u, z))
                ring.extend((side * 822 + end * k, -23 - end * radius) for k in (21, 0, -21))
            current = [point(u, z, depth) for u, z in ring]
            if previous is None:
                holes.append(np.array(ring) / 1000)
                uv.extend(holes[-1])
                edges.extend((len(verts)+i, len(verts)+(i+1) % len(ring)) for i in range(len(ring)))
                verts.extend(current)
            else:
                for i in range(len(ring)):
                    face(previous[i-1], previous[i], current[i], colour, True)
                    face(previous[i-1], current[i], current[i-1], colour, True)
            previous = current
        for end in (0, 12):
            for i in range(1, 8):
                face(current[end], current[end+i], current[end+i+1], 'reflector', True)
        for i in range(8, 12):
            a, b = current[i:i+2]
            c, d = current[(32-i) % 24], current[31-i]
            face(a, b, d, 'reflector', True)
            face(a, d, c, 'reflector', True)
        for u in (side * 822 - 44, side * 822 + 44):
            centre = point(u, -23, 1)
            seal, screw = disc(u, 4.5, 0), disc(u, 2.7, 1)
            for i in range(8):
                face(seal[i-1], seal[i], screw[i], 'black', True)
                face(seal[i-1], screw[i], screw[i-1], 'black', True)
                face(screw[i-1], screw[i], centre, 'chrome', True)

    coords, _, tris, ids, _, _ = delaunay_2d_cdt([Vector(p) for p in uv], edges, [], 0, 1e-7)
    centres = np.array(coords)[np.array(tris)].mean(axis=1)
    keep = inside(outline, centres)
    for hole in holes:
        keep &= ~inside(hole, centres)
    for tri in np.array(tris)[keep]:
        a, b, c = [verts[ids[i][0]] for i in tri]
        # Darker paint at the bottom of the narrow moulded groove.
        groove = all(0.015 < v.co.z < 0.020 for v in (a, b, c))
        face(c, b, a, 'shade' if groove else 'paint')
    for e in bm.edges:
        if all(v in lower_edge for v in e.verts):
            e.smooth = False
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    obj['lopsided'] = 1  # pipe on the right only


rear_bumper()


def rear_fitting(name, x, z, half, section):
    """Cut the painted skin around a circular or capsule-shaped fitting.
    Section tuples give radius, depth and material towards the next ring in mm."""
    from mathutils.geometry import barycentric_transform, delaunay_2d_cdt, intersect_point_tri_2d, intersect_line_line_2d
    from mathutils.bvhtree import BVHTree

    mesh = bpy.data.objects[name].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    bridged = bm.verts.layers.bool['bridged']
    paint = mesh.materials.find('paint')
    bm.faces.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm)

    def skin(u, v):
        return tree.ray_cast(Vector((u, 3, v)), Vector((0, -1, 0)))

    def face(a, b, c, colour, edge=True):
        if mesh.materials.find(colour) == -1:
            mesh.materials.append(bpy.data.materials[colour])
        f = bm.faces.new((a, b, c))
        f.material_index = mesh.materials.find(colour)
        f.smooth = True
        f[lip] = edge

    def ring(radius, depth):
        vs = []
        for sign in (1, -1):
            # Clockwise in rear elevation, with stations along the long edges.
            for j in range(13 if half else 10):
                t = j * math.pi / (12 if half else 10)
                u = half + radius * math.sin(t)
                vs.append((sign * u, sign * radius * math.cos(t)))
            if half:
                vs.extend((sign * half * k / 4, -sign * radius) for k in range(3, -4, -1))
        verts = []
        for u, v in vs:
            p, _, index, _ = skin(x + u / 1000, z + v / 1000)
            p.y -= depth / 1000
            vert = bm.verts.new(p)
            vert[bridged] = depth != 0
            if depth == 0:
                # Carry the panel's smooth cast normals through the new rim.
                tri = bm.faces[index].verts
                vert[shade] = barycentric_transform(p, *(v.co for v in tri), *(v[shade] for v in tri)).normalized()
            verts.append(vert)
        return verts

    def xy(v):
        return Vector((v.co.x, v.co.z))

    def pairs(items):
        return zip(items, items[1:] + items[:1])

    # Remove only the triangles touched by the stamping. Constrain the new
    # triangulation to both the cut boundary and the perimeter of the fitting.
    outer = ring(*section[0][:2])
    outline = [xy(v) for v in outer]
    cut = []
    triangles = []
    for f in bm.faces:
        if f[lip] or f.material_index != paint or any(v.co.y < 1.7 for v in f.verts):
            continue
        tri = [xy(v) for v in f.verts]
        if (any(math.hypot(max(0, abs(u-x)*1000-half), (v-z)*1000) <= section[0][0] for u, v in tri)
                or intersect_point_tri_2d(outline[0], *tri)
                or any(intersect_line_line_2d(a, b, c, d) for a, b in pairs(tri) for c, d in pairs(outline))):
            cut.append(f)
            triangles.append(tri)
    border = set()
    for f in cut:
        border.symmetric_difference_update(f.edges)
    vertices = sorted({v for e in border for v in e.verts}, key=lambda v: v.index) + outer
    edges = [tuple(vertices.index(v) for v in e.verts) for e in border]
    edges += [(vertices.index(a), vertices.index(b)) for a, b in pairs(outer)]
    coords = [xy(v) for v in vertices]
    _, _, tris, ids, _, _ = delaunay_2d_cdt(coords, sorted(edges), [], 0, 1e-7)
    bmesh.ops.delete(bm, geom=cut, context='FACES')
    for tri in tris:
        a, b, c = [vertices[ids[i][0]] for i in tri]
        p = (xy(a) + xy(b) + xy(c)) / 3
        if not any(intersect_point_tri_2d(p, *t) for t in triangles):
            continue
        if all(v in outer for v in (a, b, c)):
            continue
        face(c, b, a, 'paint', False)

    previous = outer
    for (_, _, colour), (radius, depth, _) in zip(section, section[1:]):
        current = ring(radius, depth)
        for (a, b), (c, d) in zip(pairs(previous), pairs(current)):
            face(a, b, d, colour)
            face(a, d, c, colour)
        previous = current

    # Fill the lens, or the two metal cheeks and vertical keyway of the barrel.
    if half:
        centre = bm.verts.new(skin(x, z)[0])
        centre.co.y -= 0.001
        centre[bridged] = True
        for a, b in pairs(previous):
            face(a, b, centre, 'tail')
    else:
        # A two-millimetre key slot, keeping the cheek edges clear of
        # the top and bottom points after millimetre quantisation.
        for i in (1, 9, 11, 19):
            previous[i].co.x = x + (0.001 if i < 10 else -0.001)
        for i in (0, 10):
            for j in range(2, 9):
                face(previous[i+1], previous[i+j], previous[i+j+1], 'chrome')
            face(previous[i], previous[i+1], previous[i+9], 'black')
            face(previous[i], previous[i+9], previous[(i+10) % 20], 'black')
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


# The centre lamp uses the body's brake-only circuit. The lock sits on the
# right of the number plate in a shallow painted pressing.
rear_fitting('body_bootlid', 0, 0.3228, 66, [
    (18.5, 0, 'paint'), (15.5, 2, 'black'), (13, 3, 'smoked'), (11.5, 2, 'tail')])
rear_fitting('body_rear', -0.326, 0.212, 0, [
    (19, 0, 'paint'), (16, 1, 'paint'), (12, 5, 'paint'), (10, 6, 'black'),
    (8.5, 6, 'chrome'), (7.5, 4, 'dark'), (6, 5.5, 'chrome')])
bpy.data.objects['body_rear']['lopsided'] = 1


wrap_rear_window(bpy.data.objects['body_roof'], cast_roof_count)
wrap_rear_window(bpy.data.objects['body_backlight'])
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
# Keep the reflective plate evenly lit: the deep shadow under the lid otherwise
# interpolates from the top corners across the entire face.
bpy.data.objects['plate_rear']['occlusion_floor'] = 0.92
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


def fit_a_posts():
    """Fit the windscreen surround and quarter lights to the painted posts."""
    roof = bpy.data.objects['body_roof'].data
    seal = bpy.data.objects['body_cowl'].data
    glass = bpy.data.objects['body_screen'].data.vertices
    for side, suffix in ((1, 'L'), (-1, 'R')):
        def p(x, d, h):
            return Vector((side*x, -d, h)) / 1000

        r, c = roof.vertices, seal.vertices
        skin, fold, strip, lip, screen = (0, 0, 0, 0, 0) if side == 1 else (370, 354, 235, 231, 76)
        door = bpy.data.objects['body_door_'+suffix].data
        wing = bpy.data.objects['body_wing_'+suffix].data
        d, w = door.vertices, wing.vertices

        # Give the post a broad painted end, with the reveal following
        # the glass down to the wing. Reuse each station on the seal.
        for i, point in enumerate(((649, 367, 383), (652, 385, 372), (654, 400, 364),
                                   (656, 408, 360), (643, 433, 361), (636, 427, 365),
                                   (630, 419, 370), (624, 407, 378)), 67):
            r[i+skin].co = p(*point)
        for i, point in enumerate(((645, 366, 378), (648, 384, 367), (650, 399, 359),
                                   (651, 408, 356), (641, 434, 357), (632, 427, 361),
                                   (626, 419, 366), (620, 407, 374)), 344):
            r[i+fold].co = p(*point)
        for i in range(5):
            c[219+lip+i].co = r[352+fold-i].co
        for i, point in enumerate(((619, 408, 377), (625, 420, 369),
                                   (631, 428, 364), (640, 434, 361)), 58):
            c[i+strip].co = p(*point)

        # The glass has no rolled edge. Turn the rubber in to the
        # actual sunken glass instead of the original cast surface.
        for i in range(15, 26):
            c[202-i+(233 if side < 0 else 0)].co = glass[i+screen].co

        # The door, wing and A-post meet at one recessed corner.
        d[396].co = w[438].co = r[348+fold].co
        d[397].co = r[347+fold].co
        d[26].co, d[27].co = p(650, 434, 358), p(658, 409, 358)
        d[439].co, d[469].co = p(644, 409, 353), p(648, 409, 357)
        d[477].co = p(654, 370, 351)
        d[498].co = p(669, 404, 350)
        d[508].co = d[518].co = p(658, 404, 359)
        d[528].co = p(651, 404, 357)
        for i in range(3):
            c[224+lip+i].co = w[437-i].co
        door.update()
        wing.update()
    roof.update()
    seal.update()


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
    fit_antennas('nami16')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
