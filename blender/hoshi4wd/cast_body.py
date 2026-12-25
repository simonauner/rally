"""
Builds the Hoshi 2.0 4WD as cast panels from its high-resolution source, into a new file: the whole car. Every
panel of the body, the glass, the rear bumper and the tail lamps are cast from the source along measured seams (see
blender/cast.py for the method, and blender/ljung1600/cast_body.py and blender/soraTurbo/cast_body.py, the recipes
this one is written after); the front bumper keeps the triangles of a model of its own, bent to the car's seams
(front_bumper()); the small details, the wing, the mirrors, the wheel and the underside are plain or
sectioned shapes laid on or hung under them, at the end of this file.

    blender -b --factory-startup -P blender/hoshi4wd/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/hoshi4wd/hoshi4wd.blend source.blend

The last line fitted the source to the model this one replaces, which was converted from a lighter export of the
same source: scale 2.2921, shift (0.0001, 0.1877, 0.1731), and that model lay 0.9 mm from it (median). Measured
that way (blender/cast_wheel.py) the source's wheels have their middles at (0.7585, -0.164, 1.063) and
(0.7555, -0.168, -1.471), radius 0.314 and 0.310, and stand on y = -0.477.

<source>-front-bumper.blend, beside it, is the model of the front bumper alone, as it came: it already stands in the
car's axes, one unit wide, and front_bumper() does the rest. It has no fog lamps, so the car has none.
<source>-wheel.blend, beside it too, is the wheel's own model as it came (see where its rim is put on).

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. With a sheets folder, a map of what each of the larger panels' surfaces
leaves of the source is drawn there (blender/cast.py's fitted()). Check the result with blender/cast_check.py and
render it with blender/cast_review.py. To move a seam, change its points here and build again: both panels along
it follow.

With --game the car is also saved as hoshi4wd.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The finished panels, lights, grilles, front plate, exhaust, wipers and wings
come from parts/ after the loose parts have been centred. The delivered bonnet omits the cast vent.
The road trim adds a rounded side scoop and the rally trim adds a central louvred intake.
Both trims use the same four functioning headlamps. Both variants share the same hatch and its brake light. The low wing
has swept feet (img-wing-detail-low-wing.JPG) and an open span (img-rear-low-wing.jpg). The road car has a parked rear wiper and painted garnish. The rally car has a high wing,
smoked tail lamps and a dark garnish (img-rear-2.jpg).
The model it replaced was a lighter export of the same source, converted
and patched by scripts that are gone with it; it is in the repository's history, as they are.

How the seams were found is said at each. "Followed" means with blender/cast_follow.py (the lowest point of the
height's short waves on lines across the seam, the mean of the car's two sides, or for a brink the place the height
steps most). The source has no texture, so what its height does not show (where glass that lies flush ends, what
is black, how a lamp is divided) follows photographs of the car it is modelled on and the model this one replaced.
A few seams are PLACED and say so: lines this source does not have.
"""

import itertools
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from antennas import fit_antennas  # noqa: E402
from front_wipers import fit_front_wipers  # noqa: E402
from fuel_fillers import fit_filler  # noqa: E402
from side_repeaters import fit_repeaters  # noqa: E402
from door_mirrors import fit_mirrors  # noqa: E402
from door_handles import fit_handles  # noqa: E402
from finish_mesh import finish  # noqa: E402
from cast import (DEPTH, GAP, OVER, Source, banded, box, built, collection, crossing, joined, knit, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, sheet, skinned, solid, sunk, turned)
from cast_part import delivered  # noqa: E402
from cast_lamp import middle, outline, together, unit  # noqa: E402
from patch import frame  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the shoulder and the top beside the bonnet are all seen within some 30 degrees.
WING_VIEW = ('wrap', 0.55, 0.0, 0.3)
# The view the outer headlamps are seen in, and their outline was measured in: from the side, tipped 40 degrees up
# and turned 45 degrees towards the front. The lens lies round the car's front corner and leans back, and this is
# the direction it faces.
LAMP_VIEW = ('tilt', 40, -45)

# The view the front end is seen in, and its seams were measured in: unrolled round the car's front corner. The
# guide lies 3-14 cm inside the bumper's face; the nose above it leans back behind the guide, which the rays do
# not mind.
FRONT_VIEW = ('round', 0.40, 1.85, 0.42, 1)
# The view the rear end is seen in, and its seams were measured in: unrolled round the car's rear corner, car (the
# way round a guide line seen from above, from the car's middle out along the rear face, round the corner and
# forwards along the flank; y). The guide lies 5-10 cm inside the body at the tail lamps' height.
REAR_VIEW = ('round', 0.45, 2.15, 0.30, -1)
# The same for the rear bumper, which stands 8 cm further out: its guide lies 3-11 cm inside its face.
REAR_BUMPER_VIEW = ('round', 0.45, 2.25, 0.33, -1)
# The view the rear bumper's upper face is seen in: from the side, tipped 45 degrees up and turned 60 degrees
# towards the rear.
REAR_TOP_VIEW = ('tilt', 45, 60)
# The view the top of the wing's posts is seen in: from the side, tipped 60 degrees up.
POST_VIEW = ('tilt', 60)
# The view the quarter panels are seen in: from the side, tipped 30 degrees up and turned 40 degrees towards the
# rear. A quarter panel has a flank, a shoulder beside the hatch, a C-pillar and a part round the corner on the
# rear face, and this is the one direction all four are seen from.
QUARTER_VIEW = ('tilt', 30, 40)
# The view the sills are seen in: from the side, tipped 40 degrees down. A sill rolls in under the car through
# most of a quarter turn, and from the side its lower half is seen nearly edge on: cast from there, the last
# centimetre of the sill and of the quarter panel's foot behind it came out 3 mm apart at the seam between them.
SILL_VIEW = ('tilt', -40)


def oval(start, end, middle=(0.7033, -0.962), half=(0.1505, 0.1065), turned_by=-8.5, step=6):
    """The outer headlamp's outline in LAMP_VIEW from `start` to `end` degrees round it (0 is its front tip, 90
    its upper edge, 180 its rear tip), a point every `step` degrees. The lens is an oval that lies along the
    corner, its front tip 4 cm lower than its rear one. It is an ellipse fitted to what the source shows of its
    edge: a groove 6-10 mm deep along its lower edge and round its front tip (the lowest point on sections: the
    front tip at 0.851, the lower edge at -1.066), and a groove under 0.5 mm along its upper edge (-0.853) and
    round its rear tip (0.554, read off a map at half a millimetre a pixel). The source has a second, fainter
    line 9 mm inside this one; this is the outer of the two, which the deep groove runs on into."""
    t = np.radians(np.arange(start, end + (1 if end > start else -1), step if end > start else -step))
    a = np.radians(turned_by)
    u, v = half[0] * np.cos(t), half[1] * np.sin(t)
    return [(round(float(middle[0] + p * np.cos(a) - q * np.sin(a)), 4),
             round(float(middle[1] + p * np.sin(a) + q * np.cos(a)), 4)) for p, q in zip(u, v)]


# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). Every seam is the mean of the source's two sides.
MEASURED = {
    # The door's front shut line, in the wing's view (z, the way round its axis): a groove 0.3-0.8 mm deep followed
    # from the sill's line up the flank to the shoulder, and from there, where it turns in over the shoulder to the
    # foot of the A-pillar and is under 0.2 mm deep, read off a map from above. The first point runs it on down
    # past the sill's line and the last on past the pillar's foot, which is at car (0.769, 0.398, 0.476).
    'door_front': (WING_VIEW, [(0.5410, -0.2167), (0.5450, -0.1761), (0.5475, -0.1577), (0.5530, -0.1396),
                               (0.5550, -0.1215), (0.5555, -0.1036), (0.5615, -0.0856), (0.5615, -0.0671),
                               (0.5630, -0.0481), (0.5640, -0.0287), (0.5640, -0.0095), (0.5690, 0.0095),
                               (0.5680, 0.0281), (0.5735, 0.0458), (0.5730, 0.0633), (0.5775, 0.0803),
                               (0.5775, 0.0962), (0.5745, 0.1120), (0.5745, 0.1276), (0.5745, 0.1426),
                               (0.5730, 0.1579), (0.5730, 0.1730), (0.5725, 0.1869), (0.5655, 0.2014),
                               (0.5620, 0.2155), (0.5565, 0.2305), (0.5480, 0.2460), (0.5240, 0.2717),
                               (0.5050, 0.2927), (0.4870, 0.3109), (0.4760, 0.3202), (0.4670, 0.3280)]),
    # The door's rear shut line, 0.2-0.8 mm deep, followed from where it leaves the door's rounded lower corner up
    # to the belt. The first points are that corner's own sweep, read off a map, down to the sill's line: the door's
    # corner, car (0.840, -0.1735, -0.585), which the sill's line and the seam at the sill's end pass through as well
    # (each of the three is run on a centimetre past it).
    'door_rear': ('side', [(-0.578, -0.180), (-0.585, -0.1735), (-0.597, -0.162), (-0.612, -0.145), (-0.6260, -0.12),
                           (-0.6315, -0.10), (-0.6365, -0.08), (-0.6370, -0.06), (-0.6445, -0.04), (-0.6460, -0.02),
                           (-0.6460, 0.0), (-0.6510, 0.02), (-0.6535, 0.04), (-0.6555, 0.06), (-0.6600, 0.08),
                           (-0.6620, 0.10), (-0.6635, 0.12), (-0.6635, 0.14), (-0.6645, 0.16), (-0.6645, 0.18),
                           (-0.6645, 0.20), (-0.6645, 0.22), (-0.6645, 0.24), (-0.6615, 0.26), (-0.6595, 0.28),
                           (-0.6570, 0.30), (-0.6520, 0.32), (-0.6450, 0.34), (-0.6410, 0.36), (-0.6335, 0.38),
                           (-0.6250, 0.40), (-0.6180, 0.42), (-0.6120, 0.44), (-0.6060, 0.46)]),
    # The gap under the door, 1-3 mm deep, followed from the door's rear corner to its front one, and run on level
    # to the front arch's lip. PLACED there, not measured: the source's sill is one with the wing ahead of the
    # door. Behind the door there is no such line: the quarter panel reaches down to the body's lower edge, and
    # the sill ends on a seam under the door's rear corner ('sill_seam', after a photograph of the car).
    'sill': ('side', [(-0.600, -0.1735), (-0.585, -0.1735), (-0.52, -0.1735), (-0.46, -0.1760),
                      (-0.40, -0.1740), (-0.34, -0.1750), (-0.28, -0.1825), (-0.22, -0.1845), (-0.16, -0.1840),
                      (-0.10, -0.1830), (-0.04, -0.1850), (0.02, -0.1840), (0.08, -0.1850), (0.14, -0.1865),
                      (0.20, -0.1890), (0.26, -0.1880), (0.32, -0.1880), (0.38, -0.1890), (0.44, -0.1905),
                      (0.50, -0.1895), (0.60, -0.190), (0.678, -0.191)]),
    # The belt: the door's upper edge, where the side glass starts. The door's shoulder rolls in to the glass over
    # 3 cm with no step, so this is where sections show the roll ending, 2 cm above its steepest place (which was
    # followed). Under the mirror's foot (z > 0.05) it is not seen and runs on straight to the pillar's foot; the
    # first point runs it on behind the door.
    'belt': ('side', [(-0.70, 0.4375), (-0.62, 0.4370), (-0.54, 0.4365), (-0.46, 0.4340), (-0.38, 0.4315),
                      (-0.30, 0.4280), (-0.22, 0.4270), (-0.14, 0.4240), (-0.06, 0.4220), (0.02, 0.4215),
                      (0.14, 0.4160), (0.26, 0.4100), (0.38, 0.4040), (0.46, 0.4000), (0.52, 0.3970)]),
    # The door's glass, all round: along the belt, up the A-pillar and back under the roof's edge as drawn by hand
    # on a sheet 2026-12-03 (12 mm under the crest of the seal along the pillar and the roof, which is as far as
    # the source's glass is even; behind the sheet's edge at z = -0.35 the line is run on that far under the
    # roof's brink), and down the front edge of the post between the two side windows (a step of 12 mm).
    # under_the_seal() below moves its edge up the pillar and under the roof to 5 mm inside the crest and the brink.
    'door_glass': ('side', [(-0.571, 0.4375), (-0.54, 0.4365), (-0.46, 0.4340), (-0.38, 0.4315), (-0.30, 0.4280),
                            (-0.22, 0.4270), (-0.14, 0.4240), (-0.06, 0.4220), (0.02, 0.4215), (0.14, 0.4160),
                            (0.26, 0.4100), (0.38, 0.4040), (0.445, 0.4010), (0.43, 0.4102), (0.40, 0.4327),
                            (0.37, 0.4542), (0.34, 0.4752), (0.31, 0.4955), (0.28, 0.5150), (0.25, 0.5337),
                            (0.22, 0.5517), (0.19, 0.5693), (0.16, 0.5857), (0.13, 0.6018), (0.10, 0.6170),
                            (0.07, 0.6315), (0.04, 0.6455), (0.01, 0.6587), (-0.02, 0.6715), (-0.05, 0.6840),
                            (-0.08, 0.6940), (-0.11, 0.7030), (-0.14, 0.7110), (-0.17, 0.7180), (-0.20, 0.7240),
                            (-0.23, 0.7290), (-0.26, 0.7330), (-0.29, 0.7355), (-0.32, 0.7372), (-0.37, 0.7400),
                            (-0.43, 0.7430), (-0.49, 0.7445), (-0.55, 0.7450), (-0.571, 0.7450), (-0.572, 0.60),
                            (-0.571, 0.4375)], True),
    # The roof's edge over the door's glass: that brink, 4 mm up it, on the roof, from where the A-pillar's crest
    # runs into it; the last point is where the roof is cut off from the quarter panel (see 'cpillar_top').
    'cant_rail': ('side', [(-0.09, 0.7205), (-0.15, 0.7310),
                           (-0.21, 0.7415), (-0.27, 0.7495), (-0.31, 0.7535), (-0.37, 0.7570), (-0.43, 0.7600),
                           (-0.49, 0.7615), (-0.55, 0.7620), (-0.61, 0.7625), (-0.67, 0.7605), (-0.73, 0.7555),
                           (-0.79, 0.7490), (-0.85, 0.7370), (-0.91, 0.7195), (-0.97, 0.6995), (-1.00, 0.6915)]),
    # The A-pillar. On the source it is no panel, only the crest of the seal between the windscreen and the door's
    # glass, so its edges were drawn by hand on two sheets 2026-12-03: the windscreen's edge 5-6 cm inside the
    # crest (below), and the door's glass 12 mm under it (above). The pillar is cast between the two, across the
    # crest, in one piece with the roof.
    # The crest itself, from the pillar's foot on the wing up to the roof's edge: a ridge 1-3 mm high, followed,
    # and at its two ends run on along the lines it joins.
    'pillar_crest': ('top', [(0.784, 0.47), (0.772, 0.44), (0.7605, 0.41), (0.7505, 0.38), (0.7405, 0.35),
                             (0.732, 0.32), (0.7225, 0.29), (0.7155, 0.26), (0.7065, 0.23), (0.696, 0.20),
                             (0.6865, 0.17), (0.6755, 0.14), (0.664, 0.11), (0.6515, 0.08), (0.643, 0.05),
                             (0.630, 0.02), (0.612, -0.01), (0.597, -0.04), (0.585, -0.07), (0.577, -0.10)]),
    # The windscreen's side edge, seen from the front, car (x, y): drawn by hand 2026-12-03, from the end of its
    # upper edge (the measured one below, which the drawn one lies on within a millimetre) round its corner and
    # down to its lower outer corner.
    'screen_side': ('front', [(0.48, 0.7357), (0.51, 0.7298), (0.529, 0.7250), (0.545, 0.7135), (0.563, 0.70),
                              (0.5822, 0.675), (0.6002, 0.65), (0.6168, 0.625), (0.6322, 0.60), (0.6467, 0.575),
                              (0.6607, 0.55), (0.6738, 0.525), (0.6863, 0.50), (0.6983, 0.475), (0.7095, 0.45),
                              (0.7205, 0.425)]),
    # The pillar's toe: from the windscreen's lower outer corner, where the drawn edge ends (its own last point,
    # seen from above), forwards across the end of the cowl to the wing's edge. PLACED: nothing shows from the
    # front under that corner, where the bonnet and the wing stand in the way.
    'pillar_toe': ('top', [(0.7205, 0.4722), (0.729, 0.50), (0.742, 0.533), (0.748, 0.548)]),
    'screen_top_glass': ('top', [(-0.02, -0.0445), (0.0, -0.0445), (0.04, -0.0430), (0.08, -0.0445),
                                 (0.12, -0.0465), (0.16, -0.0470), (0.20, -0.0455), (0.24, -0.0455),
                                 (0.28, -0.0495), (0.32, -0.0530), (0.36, -0.0530), (0.40, -0.0565),
                                 (0.44, -0.0585), (0.48, -0.0615)]),
    # The windscreen's upper edge, a groove 0.1-0.3 mm deep, followed from the car's middle out; the last points
    # run it on round the corner the source has, past where the pillar's upper end meets it.
    'screen_top': ('top', [(-0.02, -0.0445), (0.0, -0.0445), (0.04, -0.0430), (0.08, -0.0445), (0.12, -0.0465),
                           (0.16, -0.0470), (0.20, -0.0455), (0.24, -0.0455), (0.28, -0.0495), (0.32, -0.0530),
                           (0.36, -0.0530), (0.40, -0.0565), (0.44, -0.0585), (0.48, -0.0615), (0.52, -0.0620),
                           (0.56, -0.0580), (0.59, -0.0450), (0.612, -0.0220), (0.626, 0.0050), (0.635, 0.05)]),
    # The quarter window's edge on the quarter panel: from the door's shut line back along its lower edge (a
    # groove 1 mm deep, level with the door's belt), round its rear tip (read off a map) and forwards along its
    # upper edge (the roof's brink run on, 4-9 mm deep, followed) to where the roof takes over. The first point
    # runs it on ahead of the door's shut line.
    'quarter_window': ('side', [(-0.60, 0.4365), (-0.66, 0.4370), (-0.70, 0.4370), (-0.78, 0.4340), (-0.86, 0.4360),
                                (-0.90, 0.4405), (-0.94, 0.4425), (-0.98, 0.4465), (-1.02, 0.4510), (-1.06, 0.4540),
                                (-1.10, 0.4560), (-1.14, 0.4610), (-1.18, 0.4700), (-1.22, 0.4790), (-1.25, 0.4870),
                                (-1.266, 0.4970), (-1.262, 0.5100), (-1.24, 0.5490), (-1.21, 0.5820),
                                (-1.18, 0.6060), (-1.15, 0.6230), (-1.12, 0.6375), (-1.09, 0.6510),
                                (-1.06, 0.6645), (-1.03, 0.6790), (-1.00, 0.6915), (-0.97, 0.6995)]),
    # The quarter window's glass, all round: that edge, on forwards along the roof's brink and down the rear edge
    # of the post between the windows (a step of 3 mm).
    'quarter_glass': ('side', [(-0.676, 0.4375), (-0.70, 0.4370), (-0.78, 0.4340), (-0.86, 0.4360), (-0.90, 0.4405),
                               (-0.94, 0.4425), (-0.98, 0.4465), (-1.02, 0.4510), (-1.06, 0.4540), (-1.10, 0.4560),
                               (-1.14, 0.4610), (-1.18, 0.4700), (-1.22, 0.4790), (-1.25, 0.4870), (-1.266, 0.4970),
                               (-1.262, 0.5100), (-1.24, 0.5490), (-1.21, 0.5820), (-1.18, 0.6060),
                               (-1.15, 0.6230), (-1.12, 0.6375), (-1.09, 0.6510), (-1.06, 0.6645),
                               (-1.03, 0.6790), (-1.00, 0.6915), (-0.97, 0.6995), (-0.91, 0.7195),
                               (-0.85, 0.7370), (-0.79, 0.7490), (-0.73, 0.7555), (-0.676, 0.7600),
                               (-0.680, 0.60), (-0.676, 0.4375)], True),
    # The windscreen's lower edge, where the glass ends against the cowl: read off sections along the car (the
    # glass's even slope ends there), within a centimetre under the wipers. Its outer end is run up to the cowl's
    # front edge at the bonnet's corner. (A line drawn along the bonnet's rear edge on the sheet of 2026-12-03 was not meant
    # as the glass's edge: the glass ends here, and the cowl lies between it and the bonnet.)
    'screen_lower': ('top', [(-0.02, 0.647), (0.0, 0.647), (0.20, 0.646), (0.40, 0.628), (0.55, 0.604), (0.65, 0.574),
                             (0.70, 0.565), (0.72, 0.560), (0.745, 0.556)]),
    # The same for the glass itself, whose outer end turns to where the pillar's toe meets the wing's edge.
    'screen_lower_glass': ('top', [(-0.02, 0.647), (0.0, 0.647), (0.20, 0.646), (0.40, 0.628), (0.55, 0.604),
                                   (0.65, 0.574), (0.70, 0.565), (0.725, 0.552), (0.742, 0.535)]),
    # The cowl's front edge: the foot of the bonnet's brink, 4 mm behind it.
    'cowl_front': ('top', [(-0.02, 0.7265), (0.0, 0.7265), (0.08, 0.7250), (0.16, 0.7200), (0.24, 0.7125),
                           (0.32, 0.7025), (0.40, 0.6900), (0.48, 0.6720), (0.56, 0.6440), (0.60, 0.6320),
                           (0.64, 0.6110), (0.68, 0.5860), (0.70, 0.5740), (0.72, 0.5560), (0.735, 0.5420)]),
    # The roof's rear edge over the hatch, 4 mm ahead of its brink (a step of 7-9 mm down to the hatch, followed).
    'roof_rear': ('top', [(-0.02, -0.9915), (0.0, -0.9915), (0.08, -0.9920), (0.16, -0.9910), (0.24, -0.9920),
                          (0.32, -0.9890), (0.40, -0.9875), (0.44, -0.9870), (0.515, -0.9915)]),
    # Where the roof ends over the C-pillar, from the quarter window's upper edge to the hatch's corner. PLACED,
    # not measured: the source has no seam there (the car's roof is one with its sides). Its first point and the
    # roof edge's last run the two on past where they meet, at car (0.601, 0.700, -0.970).
    'cpillar_top': ('top', [(0.6350, -0.960), (0.6014, -0.970), (0.57, -0.979), (0.54, -0.987), (0.515, -0.9915)]),
    # The hatch's upper edge, 6 mm behind that brink, and its side seam: a groove 0.4-1.8 mm deep followed from
    # z = -1.18 back to the tail; ahead of that it is under 0.3 mm deep and read off a map, as its corner is.
    'hatch_top': ('top', [(-0.02, -1.0020), (0.0, -1.0020), (0.16, -1.0015), (0.32, -0.9995), (0.44, -0.9975),
                          (0.50, -0.9990), (0.53, -1.0030)]),
    'hatch_side': ('top', [(0.53, -1.0030), (0.555, -1.015), (0.573, -1.035), (0.585, -1.06), (0.600, -1.10),
                           (0.608, -1.14), (0.616, -1.18), (0.6245, -1.22), (0.631, -1.26), (0.6365, -1.30),
                           (0.6515, -1.36), (0.657, -1.39), (0.661, -1.42), (0.6675, -1.45), (0.6785, -1.50),
                           (0.6895, -1.55), (0.6975, -1.60), (0.6950, -1.65), (0.6935, -1.70), (0.6880, -1.75),
                           (0.6800, -1.80), (0.6725, -1.85), (0.6640, -1.90), (0.6570, -1.95), (0.6480, -2.00),
                           (0.6380, -2.05), (0.6245, -2.10), (0.6160, -2.13)]),
    # The hatch's glass: its upper edge 14 mm behind the hatch's own, its side (a groove 0.2 mm deep, followed) and
    # its lower edge, PLACED 2 cm ahead of where the glass's slope ends on the deck (z = -1.95): the source shows
    # only faint lines there.
    'hatch_glass': ('top', [(-0.02, -1.016), (0.0, -1.016), (0.30, -1.014), (0.46, -1.012), (0.505, -1.018),
                            (0.535, -1.040), (0.548, -1.10), (0.554, -1.20), (0.558, -1.26), (0.5675, -1.32),
                            (0.576, -1.38), (0.5845, -1.44), (0.591, -1.50), (0.598, -1.56), (0.600, -1.62),
                            (0.5995, -1.68), (0.591, -1.74), (0.572, -1.80), (0.545, -1.86), (0.50, -1.905),
                            (0.40, -1.925), (0.20, -1.930), (0.0, -1.930), (-0.02, -1.930)]),
    # The wing's end. The blade stands free of the deck out to x = 0.57 (sections from behind: the slot under it
    # is 6 cm high in the car's middle and closes there); outside that it is a post, one with the hatch, that comes
    # down from the blade to the hatch's seam (x = 0.62) and runs forwards on the hatch's shoulder as a fairing
    # with a nose at z = -1.73. The hatch's edge round it: in along the fairing's nose to the blade's leading edge
    # (read off a map).
    'post_notch': ('top', [(0.70, -1.70), (0.69, -1.72), (0.63, -1.73), (0.605, -1.76), (0.59, -1.85), (0.58, -1.92),
                           (0.575, -1.965)]),
    # The blade's leading edge, 6-8 mm ahead of its brink (a step of 7 cm up from the deck, read off sections), and
    # the post's inner side back under the blade. Between them and the deck's rear edge, where the hatch's rear
    # face starts, the deck is a level shelf under the blade.
    'wing_lead': ('top', [(-0.02, -2.046), (0.0, -2.046), (0.15, -2.040), (0.30, -2.022), (0.40, -2.008),
                          (0.50, -1.986), (0.53, -1.975), (0.56, -1.964), (0.58, -1.957)]),
    'post_inner': ('top', [(0.572, -1.94), (0.572, -2.00), (0.572, -2.10), (0.572, -2.20)]),
    'deck_rear': ('top', [(-0.02, -2.184), (0.0, -2.184), (0.25, -2.176), (0.40, -2.162), (0.50, -2.146),
                          (0.56, -2.146), (0.59, -2.146)]),
    # The post's trailing edge, seen from above, 6 mm inside it (read off sections): where its cast top ends.
    'post_rear': ('top', [(0.565, -2.178), (0.580, -2.165), (0.590, -2.149), (0.605, -2.143), (0.618, -2.137)]),

    # The bonnet's shut line on the wing's top, 0.2-0.5 mm deep, followed from the bonnet's rear corner (z = 0.55)
    # forwards to the headlamp; and behind that corner the end of the cowl, a brink that fades out towards the
    # foot of the A-pillar (3 mm at z = 0.57, nothing at z = 0.51), where the line is read off a map. The wing's
    # inner edge all the way. The first point runs it on past the pillar's foot and the last ones into the lamp.
    'bonnet_side': ('top', [(0.7760, 0.455), (0.7690, 0.476), (0.7620, 0.497), (0.7520, 0.517), (0.7420, 0.533), (0.7270, 0.551),
                            (0.7265, 0.60), (0.7285, 0.64), (0.7315, 0.66), (0.7320, 0.68), (0.7405, 0.70),
                            (0.7425, 0.74), (0.7485, 0.78), (0.7470, 0.82), (0.7465, 0.86), (0.7500, 0.90),
                            (0.7490, 0.94), (0.7485, 0.98), (0.7470, 1.02), (0.7480, 1.06), (0.7465, 1.10),
                            (0.7455, 1.14), (0.7425, 1.18), (0.7410, 1.22), (0.7390, 1.26), (0.7345, 1.30),
                            (0.7315, 1.34), (0.7280, 1.38), (0.7250, 1.42), (0.7210, 1.46), (0.7165, 1.50),
                            (0.7150, 1.54), (0.7135, 1.58), (0.7120, 1.62)]),
    # The bonnet's rear edge, 5 mm ahead of its brink over the cowl (a drop of 4 cm at the car's middle, 1 cm at
    # the corner), followed as the place the height rises most. The last points run it on past the side's line.
    'bonnet_rear': ('top', [(0.0, 0.7355), (0.04, 0.7355), (0.08, 0.7340), (0.12, 0.7315), (0.16, 0.7290),
                            (0.20, 0.7255), (0.24, 0.7215), (0.28, 0.7180), (0.32, 0.7115), (0.36, 0.7065),
                            (0.40, 0.6990), (0.44, 0.6895), (0.48, 0.6810), (0.52, 0.6690), (0.56, 0.6530),
                            (0.60, 0.6410), (0.64, 0.6200), (0.68, 0.5950), (0.70, 0.5830), (0.72, 0.5650),
                            (0.74, 0.5450)]),
    # The bonnet's front edge, 0.2-0.9 mm deep, followed from the car's middle out to the headlamp. The last point
    # runs it on into the lamp.
    'bonnet_front': ('top', [(0.0, 1.7840), (0.04, 1.7820), (0.08, 1.7815), (0.12, 1.7790), (0.16, 1.7765),
                             (0.20, 1.7755), (0.24, 1.7735), (0.28, 1.7680), (0.32, 1.7650), (0.36, 1.7605),
                             (0.40, 1.7510), (0.44, 1.7405), (0.48, 1.7310), (0.52, 1.7250), (0.56, 1.7130),
                             (0.60, 1.7020), (0.64, 1.6910)]),
    # The outer headlamp's outline (see oval()), in the three stretches its neighbours end on, each run on a little
    # past where the next seam meets it: the wing round its rear tip, the bonnet along its upper edge and the
    # bumper round its front tip and along its lower edge. And the whole of it, for the lens.
    'lamp_wing': (LAMP_VIEW, oval(104, 222)),
    'lamp_bonnet': (LAMP_VIEW, oval(132, 42)),
    'lamp_outer': (LAMP_VIEW, oval(0, 360), True),
    # The seam between the wing and the front bumper, 0.1-0.3 mm deep: straight down the flank from the headlamp
    # to the body's lower edge. The last points run it on up into the lamp.
    'wing_bumper': ('side', [(1.6425, -0.264), (1.6425, -0.24), (1.6360, -0.22), (1.6340, -0.20), (1.6340, -0.18),
                             (1.6340, -0.16), (1.6340, -0.14), (1.6345, -0.12), (1.6365, -0.10), (1.6365, -0.08),
                             (1.6365, -0.06), (1.6370, -0.04), (1.6355, -0.02), (1.6350, 0.0), (1.6350, 0.02),
                             (1.6350, 0.04), (1.6350, 0.08), (1.6350, 0.12)]),
    # The wing's lower edge ahead of the wheel, 1 cm above the body's (it rolls in under the car). PLACED.
    'wing_low': ('side', [(1.456, -0.262), (1.50, -0.262), (1.60, -0.258), (1.67, -0.255)]),
    # The arches' openings: the crest of the lip round each, from blender/cast_wheel.py (the last place the source
    # steps out by over 25 mm along rays from the wheel's middle). The front one from the wing's lower edge ahead
    # of the wheel over it and down to the sill's line; its first point runs it on down the lip to that edge (not
    # past it: a seam's height is the source's, and inside the arch that is the tyre).
    'arch_front': ('side', [(1.452, -0.262), (1.450, -0.218), (1.449, -0.164), (1.441, -0.111), (1.427, -0.060),
                            (1.406, -0.011), (1.379, 0.033), (1.346, 0.073), (1.308, 0.108), (1.266, 0.136),
                            (1.221, 0.158), (1.174, 0.175), (1.125, 0.185), (1.076, 0.188), (1.026, 0.187),
                            (0.977, 0.181), (0.929, 0.167), (0.882, 0.150), (0.838, 0.125), (0.798, 0.093),
                            (0.763, 0.054), (0.734, 0.011), (0.712, -0.036), (0.695, -0.086), (0.684, -0.138),
                            (0.678, -0.191)]),
    # The rear arch's opening, as the front one's: from the sill's level (the first point of 'quarter_sill') over
    # the wheel and down to the body's lower
    # edge behind it, where the lip fades out.
    'arch_rear': ('side', [(-1.103, -0.172), (-1.105, -0.116), (-1.110, -0.064), (-1.124, -0.013),
                           (-1.147, 0.034), (-1.178, 0.078), (-1.215, 0.116), (-1.259, 0.147), (-1.306, 0.171),
                           (-1.356, 0.187), (-1.407, 0.195), (-1.458, 0.198), (-1.509, 0.195), (-1.559, 0.186),
                           (-1.608, 0.172), (-1.655, 0.152), (-1.699, 0.124), (-1.737, 0.090), (-1.770, 0.050),
                           (-1.798, 0.006), (-1.818, -0.041), (-1.832, -0.091), (-1.842, -0.142)]),
    # The quarter panel's lower edge behind the wheel, 8 mm above the body's (read off sections: it rises towards
    # the rear). PLACED.
    'quarter_low': ('side', [(-2.01, -0.122), (-1.96, -0.140), (-1.90, -0.158), (-1.848, -0.160)]),
    # The seam between the quarter panel and the rear bumper, 0.2-0.5 mm deep: straight down the flank from the
    # tail lamp's lower corner to the body's lower edge. The first and last points run it on.
    'quarter_bumper': ('side', [(-1.992, -0.14), (-1.994, -0.12), (-1.9975, -0.09), (-1.9995, -0.06), (-1.999, -0.03),
                                (-1.999, 0.0), (-2.000, 0.03), (-2.0005, 0.06), (-2.002, 0.09), (-2.0025, 0.12),
                                (-2.0005, 0.15), (-2.000, 0.18), (-2.000, 0.205), (-2.000, 0.225)]),
    # The hatch's seam down the rear face, from the deck's corner to the tail lamp's upper edge (which it runs on
    # through, as the line between the lamp's second and third fields). Read off a map unrolled round the corner,
    # as the tail lamp's outline is: a groove 1-2 mm deep all round it.
    'hatch_rear': (REAR_VIEW, [(0.607, 0.455), (0.605, 0.420), (0.603, 0.379), (0.602, 0.360)]),
    # The tail lamp's outline in the stretches its neighbours end on, each run on a little: its upper edge on the
    # hatch, its inner end (run on down to the bumper), its upper edge on the quarter panel with its rounded tip
    # on the corner, and its lower edge over the bumper.
    'lamp_top_hatch': (REAR_VIEW, [(0.320, 0.3780), (0.330, 0.3770), (0.40, 0.3790), (0.4625, 0.3790), (0.53, 0.3780),
                                   (0.60, 0.3750), (0.62, 0.3730)]),
    'lamp_inner': (REAR_VIEW, [(0.330, 0.390), (0.330, 0.377), (0.327, 0.350), (0.326, 0.300), (0.328, 0.240),
                               (0.335, 0.215), (0.337, 0.150)]),
    'lamp_quarter': (REAR_VIEW, [(0.59, 0.3760), (0.60, 0.3750), (0.66, 0.3660), (0.71, 0.3540), (0.76, 0.3360),
                                 (0.795, 0.3150), (0.817, 0.2900), (0.822, 0.2650), (0.815, 0.2350), (0.805, 0.2130),
                                 (0.795, 0.2050)]),
    'lamp_low': (REAR_VIEW, [(0.320, 0.2145), (0.335, 0.2150), (0.4625, 0.2140), (0.60, 0.2130), (0.75, 0.2120),
                             (0.805, 0.2120), (0.820, 0.2120)]),
    # Where the hatch's rear face starts under the deck's rear edge, 6 mm down it, seen from behind, car (x, y). Out
    # at the wing's post, which stands on the deck's corner, it runs up the post's rear face to y = 0.50, where the
    # wing's skin takes over, and down again to the hatch's seam: the foot of the post's rear face is the hatch's
    # own (as a piece of its own it left a ragged corner).
    'lid_fold': ('rear', [(-0.02, 0.516), (0.0, 0.516), (0.25, 0.516), (0.40, 0.502), (0.50, 0.489), (0.56, 0.478),
                          (0.575, 0.497), (0.595, 0.500), (0.608, 0.490), (0.612, 0.470), (0.613, 0.452)]),
    # The recess for the number plate between the tail lamps, seen from behind: from its lower outer corner up its
    # rounded end and along its upper edge to the car's middle. Read off a map, as the foot of the ramp its end is
    # (the ramp's own upper edge touches the tail lamp, and would leave no panel between the two); the first point
    # runs it on down into the bumper's upper face, which its floor runs out onto.
    'plate_recess': ('rear', [(0.235, 0.150), (0.250, 0.165), (0.275, 0.200), (0.288, 0.250), (0.290, 0.300),
                              (0.283, 0.340), (0.262, 0.360), (0.220, 0.367), (0.10, 0.367), (0.0, 0.367),
                              (-0.02, 0.367)]),
    # The foot of the rear bumper's upper face: where it meets the hatch's rear face and, under the tail lamps,
    # the strip of body below them. PLACED within 5 mm: the bumper's top runs into them in a fillet (sections).
    'bumper_foot': (REAR_VIEW, [(-0.02, 0.160), (0.0, 0.160), (0.30, 0.160), (0.45, 0.165), (0.80, 0.165), (0.83, 0.165)]),
    # Where the rear bumper's face ends and its upper face starts, 2 cm under the brink (y = 0.13): PLACED, no seam.
    'rear_crest': (REAR_VIEW, [(-0.02, 0.110), (0.0, 0.110), (0.40, 0.110), (0.75, 0.110), (0.83, 0.110)]),
    # The rear bumper's lower edge, 8 mm above where its face rolls under (read off sections in its own view).
    'rear_bumper_low': (REAR_BUMPER_VIEW, [(-0.02, -0.110), (0.0, -0.110), (0.40, -0.110), (0.75, -0.108),
                                           (0.85, -0.118), (0.92, -0.130)]),
    # The front bumper's lower edge, 1 cm above where its face rolls under (read off sections in the front's view).
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.254), (0.0, -0.254), (0.30, -0.252), (0.45, -0.248), (0.70, -0.244),
                                (0.84, -0.250), (0.865, -0.256), (0.90, -0.258)]),
    # The sill under the door, in the sills' view (the second coordinate is 0.643 x + 0.766 y): its front end, 5 mm
    # inside the front arch's lip; its rear end, a seam straight down from the door's rear corner (the car has one
    # there, on a photograph; the source shows none); and its lower edge, level at y = -0.258, which is 7 mm above
    # the body's lowest at the rear arch and just above the knee where the roll ends on the floor under the door's
    # rear corner (the source's floor is a centimetre lower at the front, and the sill flares out to the front
    # arch): the body's x at that height every 6 cm, from sections seen from the side, put in the sills' view. The
    # quarter panel runs on along it behind that seam. PLACED.
    'sill_front': (SILL_VIEW, [(0.672, 0.43), (0.672, 0.33), (0.672, 0.250)]),
    # The line the quarter panel is cast down to from its own view, level with the gap under the door, from the
    # rear arch to the door's corner: no seam (the panel's foot below it, which rolls in under the car and is seen
    # edge on from that view, is a piece of the same part cast from the side), and the foot's rear end, 5 mm inside
    # the arch's lip. PLACED.
    'quarter_sill': ('side', [(-1.103, -0.172), (-0.90, -0.172), (-0.70, -0.173), (-0.60, -0.1735), (-0.585, -0.1735),
                              (-0.570, -0.1735)]),
    'sill_rear': (SILL_VIEW, [(-1.098, 0.43), (-1.098, 0.33), (-1.098, 0.250)]),
    'sill_seam': (SILL_VIEW, [(-0.585, 0.250), (-0.585, 0.33), (-0.585, 0.42)]),
    'sill_low': (SILL_VIEW, [(-1.11, 0.291), (-0.94, 0.286), (-0.82, 0.279), (-0.70, 0.272), (-0.58, 0.2685),
                             (-0.46, 0.270), (-0.34, 0.272), (-0.22, 0.276), (-0.10, 0.2805), (0.14, 0.285),
                             (0.38, 0.288), (0.50, 0.290), (0.56, 0.302), (0.62, 0.323), (0.685, 0.337)]),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The door handle in its pocket, seen from the side.
    'handle': ('side', [(-0.63, 0.215), (-0.37, 0.215), (-0.37, 0.325), (-0.63, 0.325), (-0.63, 0.215)]),
    # The door mirror and the foot it stands on, in the front corner of the door's glass.
    'mirror': ('side', [(0.17, 0.37), (0.42, 0.37), (0.42, 0.57), (0.17, 0.57), (0.17, 0.37)]),
    # The fuel filler's flap on the left quarter panel, seen from the side (the source has it on both sides).
    'flap': ('side', [(-1.78, 0.245), (-1.52, 0.245), (-1.52, 0.410), (-1.78, 0.410), (-1.78, 0.245)]),
    # The wipers along the windscreen's foot, seen from above.
    'wipers': ('top', [(-0.01, 0.50), (0.70, 0.50), (0.70, 0.60), (0.40, 0.66), (-0.01, 0.68), (-0.01, 0.50)]),
    # The small scoop on the bonnet, seen from above: a hump 8 mm high round a slot 5 cm deep. Only the right side
    # of the source has it (x = -0.36 to -0.28); a panel is the same on both sides, so it is left out on both.
    'vent': ('top', [(0.265, 1.035), (0.375, 1.035), (0.375, 1.31), (0.265, 1.31), (0.265, 1.035)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The same without the rear wing's blade (every triangle wholly above y = 0.538 behind z = -1.97, between the
# posts its ends come down in): what lies under it is cast and measured from this one.
deck = Source.__new__(Source)
deck.co = source.co
_wing = (source.co[:, 2] > 0.538) & (source.co[:, 1] > 1.97) & (np.abs(source.co[:, 0]) < 0.565)
deck.tris = source.tris[~_wing[source.tris].all(axis=1)]
deck.tree = BVHTree.FromPolygons(deck.co.tolist(), deck.tris.tolist())


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm. The
    bumpers are cast from it: neither side of them has a detail the other lacks, and taking the lower side where
    the source's two sides differ most gives a surface crumpled into patches (found on the Sora)."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


def under_the_seal(gap):
    """The door's glass with its edge up the A-pillar and under the roof `gap` inside the pillar's crest and the
    roof's brink, as the seal there is one centimetre of black on photographs of the car: the glass was drawn
    12 mm under the crest and lay 17 mm under the brink, the seal over that gap and on over the glass was 4 cm
    wide, and the user asked for the glass moved up (2026-12-04). The belt and the post's edge are as drawn."""
    flat = frame('side', 1)[1]
    crest, rail = (flat(seam(deck, *MEASURED[name][:2]))[0] for name in ('pillar_crest', 'cant_rail'))
    crest, rail = crest[np.argsort(-crest[:, 0])], rail[np.argsort(-rail[:, 0])]  # from the pillar's foot back
    brink = np.vstack([crest[crest[:, 0] > rail[0, 0] + 0.01], rail])
    even = np.stack([np.convolve(np.pad(brink[:, k], 4, mode='edge'), (np.poly1d([0.5, 0.5]) ** 8).coeffs, mode='valid')
                     for k in range(2)], axis=1)  # the crest runs into the brink with a jog of some millimetres
    brink[4:-4] = even[4:-4]
    way = np.gradient(brink, axis=0)
    upper = brink + gap * np.stack([-way[:, 1], way[:, 0]], axis=1) / np.linalg.norm(way, axis=1)[:, None]
    drawn = np.array(MEASURED['door_glass'][1])
    post = drawn[-3, 0]  # the glass's rear edge, down the post
    hit = crossing(upper, np.array(MEASURED['belt'][1]))
    assert hit, "the door glass's edge up the pillar does not come down to the belt"
    tip = upper[hit[0]] + hit[1] * (upper[hit[0] + 1] - upper[hit[0]])
    upper = upper[hit[0] + 1:]
    upper = upper[upper[:, 0] > post + 0.02][::6]  # a point every 3 cm, as it was drawn
    belt = drawn[:drawn[:, 0].argmax()]
    return [tuple(q) for q in np.vstack([belt[belt[:, 0] < tip[0] - 0.02], tip, upper,
                                         (post, np.interp(post, brink[::-1, 0], brink[::-1, 1]) - gap), drawn[-2:]]).round(4)]


SEAL = 0.005
MEASURED['door_glass'] = ('side', under_the_seal(SEAL), True)
seams = {name: seam(deck, line[0], line[1], corners=len(line) > 2) for name, line in MEASURED.items()}
seams.update({name: seam(deck, view, points, corners=True) for name, (view, points) in WITHOUT.items()})
# The bands that have one width on the car, each between two seams (cast.py's banded()), measured from the edge
# that ends with the band to the one that runs on round a corner: the painted A-pillar, and the post between the
# side windows.
banded(seams, 'the A-pillar', 'pillar_crest', 'screen_side')
banded(seams, 'the post between the side windows', 'door_glass', 'quarter_glass')
MEASURED.update(WITHOUT)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The front bumper has a model of its own, <source>-front-bumper.blend beside the source, as it came: the bumper with
# its lamps, its grille and its intakes, and a strip of the wings and the bonnet round it, 4,272 triangles with a
# texture. The car's own source has the lamps flush in a lumpy nose, a sheet of paint where the intake runs on behind
# the number plate, and no bars; this one has the lamps in their tunnels, the ribbed slot and the intake with its bars,
# as the photographs do. It is used as it is, its own triangles, and not cast: it is light already, and a tunnel's
# walls are no surface a view sees (as the rally Sora's headlamp, blender/soraRally/cast_body.py).
#
# Its proportions are not the car's: for its width it is 12 % too tall and a quarter too deep, and its grille stands
# 17 mm over the slot where the photographs and the car's source have 46. So it is drawn onto the car: SHARED are places both have,
# as (x, y) on the model seen from the front and (along, y) on the car in FRONT_VIEW, each just outside an opening's
# edge; and the lines where it meets its neighbours, painted or modelled on it, are laid on the car's seams, each point
# free to slide along its seam. The move between those places is the one that bends least (a thin plate in space).
SHARED = [
    *((m, c) for x, along in ((0, 0), (0.075, 0.118), (0.15, 0.236))  # the grille
      for m, c in (((x, 0.108), (along, 0.148)), ((x, 0.024), (along, 0.044)))), ((0.181, 0.068), (0.286, 0.098)),
    *(((x, -0.0155), (along, -0.035)) for x, along in ((0, 0), (0.09, 0.156), (0.18, 0.29))),  # the slot
    ((0.207, 0.0015), (0.365, -0.0095)),
    *((m, c) for x, along in ((0, 0), (0.1, 0.185), (0.2, 0.37), (0.28, 0.518))  # the intake
      for m, c in (((x, -0.0235), (along, -0.041)), ((x, -0.151), (along, -0.225)))), ((0.3125, -0.085), (0.577, -0.13)),
    ((0.341, -0.0215), (0.603, -0.037)), ((0.395, -0.0215), (0.70, -0.037)), ((0.450, -0.022), (0.798, -0.037)),
    ((0.452, -0.055), (0.800, -0.084)), ((0.395, -0.092), (0.70, -0.137)),  # the indicator
    ((0.395, -0.152), (0.70, -0.212)), ((0.345, -0.152), (0.61, -0.214)),  # the slot under it
    *(((0.2607 + 0.0615 * np.cos(a), 0.0865 + 0.062 * np.sin(a)), (0.4245 + 0.1035 * np.cos(a), 0.1235 + 0.0875 * np.sin(a)))
      for a in np.radians(np.arange(0, 360, 45))),  # the inner lamp's tunnel
    ((0.3814, 0.029), (0.70, 0.045)), ((0.415, 0.031), (0.79, 0.047)),  # under the outer lamp
]
# The model's shut lines against the wing and the bonnet, car (x, y, z) in its own size: lines in its texture, and
# from the car's middle out to x = 0.15 the brink its nose ends on.
MODEL_WING = [(0.4496, -0.165, -0.0855), (0.4641, -0.135, -0.086), (0.4732, -0.105, -0.086), (0.4679, -0.075, -0.086),
              (0.4679, -0.045, -0.085), (0.4725, -0.015, -0.084), (0.4768, 0.015, -0.0825), (0.4765, 0.045, -0.080)]
MODEL_BONNET = [(0, 0.1455, 0.063), (0.05, 0.1455, 0.062), (0.1, 0.1452, 0.060), (0.15, 0.1445, 0.055),
                (0.18, 0.1385, 0.063), (0.2, 0.1375, 0.0584), (0.22, 0.1404, 0.0507), (0.24, 0.1493, 0.0458),
                (0.30, 0.1535, 0.029), (0.32, 0.1486, 0.0185)]
# A place on each of its smooth fields that end in a crease all round, seen from the front.
CREASED = {'lamp_outer': (0.41, 0.10), 'inner_lamp': (0.26, 0.085), 'grille': (0.05, 0.07), 'slot': (0.06, 0.001),
          'side_slot': (0.38, -0.125), 'blinker': (0.39, -0.055)}


def to_car(p):
    """Blender's points as car points (x left, y up, z forward)."""
    return np.column_stack([p[:, 0], p[:, 2], -p[:, 1]])


def on_line(points, line):
    """The nearest point of a line in space to each of `points`."""
    found, best = points.copy(), np.full(len(points), np.inf)
    for a, b in zip(line, line[1:]):
        at = a + np.clip((points - a) @ (b - a) / max((b - a) @ (b - a), 1e-12), 0, 1)[:, None] * (b - a)
        off = np.linalg.norm(points - at, axis=1)
        found[off < best], best = at[off < best], np.minimum(off, best)
    return found


def model_of(path):
    """The one mesh of a textured model's file: its points, its faces and how light the texture is on each (0-1), with
    nothing of the file left behind in the car's."""
    before = {kind: set(getattr(bpy.data, kind)) for kind in ('meshes', 'materials', 'images')}
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co = np.array([v.co for v in mesh.vertices], float)
    faces = [tuple(p.vertices) for p in mesh.polygons]
    image = next(n.image for n in mesh.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE'
                 and any(link.to_socket.name == 'Base Color' for link in n.outputs['Color'].links))
    width, height = image.size
    pixels = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(height, width, 4)[..., :3].mean(axis=2)
    light = []
    for p in mesh.polygons:  # the median of its middle and a place on the way to each corner
        uv = np.array([mesh.uv_layers[0].data[i].uv for i in p.loop_indices])
        at = np.clip((np.vstack([uv.mean(axis=0), 0.6 * uv + 0.4 * uv.mean(axis=0)]) * (width, height)).astype(int), 0,
                     (width - 1, height - 1))
        light.append(np.median(pixels[at[:, 1], at[:, 0]]))
    for kind, had in before.items():
        bpy.data.batch_remove([block for block in getattr(bpy.data, kind) if block not in had])
    bpy.data.orphans_purge(do_recursive=True)
    return co, faces, np.array(light)


def drawn_onto(co, faces, ring):
    """The model's points moved onto the car (see SHARED). `ring` is the outer lamp's edge on the model, where the wing
    and the bonnet close round it."""
    lift, _, facing = frame(FRONT_VIEW, 1)
    own = BVHTree.FromPolygons(co.tolist(), faces)
    edges = {}
    for f in faces:
        for e in zip(f, f[1:] + f[:1]):
            edges[frozenset(e)] = edges.get(frozenset(e), 0) + 1
    border = np.array(sorted({v for e, n in edges.items() if n == 1 for v in e}))
    foot = co[border][(co[border, 1] < -0.16) & (co[border, 0] > -1e-4) & (co[border, 2] > -0.075)]
    at = np.array([own.ray_cast(Vector((*m, 3)), Vector((0, 0, -1)))[0] for m, _ in SHARED], float)
    along = np.array([c for _, c in SHARED], float)
    to = to_car(lift(along, Even(source).mean_height(FRONT_VIEW, along)))
    lines = [(np.array(line, float), to_car(seams[name])) for line, name in (
        (MODEL_WING, 'wing_bumper'), (MODEL_BONNET, 'bonnet_front'), (foot, 'bumper_low'), (ring, 'lamp_outer'))]
    whole = lambda p: np.column_stack([p, np.ones(len(p))])  # noqa: E731
    even = np.linalg.lstsq(whole(at), to, rcond=None)[0]
    move = lambda p: whole(p) @ even  # noqa: E731
    for _ in range(12):
        here, there = [at], [to]
        for line, on in lines:
            put_at = on_line(move(line), on)
            put_at[line[:, 0] == 0, 0] = 0
            here.append(line)
            there.append(put_at)
        slack = np.concatenate([np.full(len(at), 0.05), np.full(sum(map(len, here[1:])), 0.005)])  # the seams bind harder
        here, there = np.vstack(here), np.vstack(there)
        out = here[:, 0] > 1e-6  # the same on the car's other side
        here, there = np.vstack([here, here[out] * [-1, 1, 1]]), np.vstack([there, there[out] * [-1, 1, 1]])
        slack, n = np.concatenate([slack, slack[out]]), len(here)
        bend = np.block([[np.diag(slack) - np.linalg.norm(here[:, None] - here[None], axis=2), whole(here)],
                         [whole(here).T, np.zeros((4, 4))]])
        solved = np.linalg.solve(bend, np.vstack([there, np.zeros((4, 3))]))
        move = lambda p, solved=solved, here=here, n=n: (  # noqa: E731
            whole(p) @ solved[n:] - np.linalg.norm(p[:, None] - here[None], axis=2) @ solved[:n])
    off = np.linalg.norm(move(here) - there, axis=1)[:len(out)] * 1000
    print(f'the bumper\'s model: {np.median(off[:len(at)]):.0f} mm off the shared places (at most {off[:len(at)].max():.0f}), '
          f'{np.median(off[len(at):]):.1f} mm off the seams (at most {off[len(at):].max():.0f})')
    return move(co)


def front_bumper(path):
    """The front bumper of the file `path` in the car: its left half and that half's mirror image, cut along the car's seams
    against the wings and the bonnet, with a rolled edge there and along its foot as a cast panel has. Gives the parts
    that share seams, the two lenses' edges, and the seal round the outer lamp (its points and its triangles)."""
    co, faces, light = model_of(path)
    half = [i for i, f in enumerate(faces) if co[list(f), 0].mean() > 0]
    faces, light = [faces[i] for i in half], light[half]
    mid = np.array([co[list(f)].mean(axis=0) for f in faces])
    normal = np.array([np.cross(co[f[2]] - co[f[0]], co[f[-1]] - co[f[1]]) for f in faces])
    normal /= np.linalg.norm(normal, axis=1)[:, None]
    beside = {}
    for i, f in enumerate(faces):
        for e in zip(f, f[1:] + f[:1]):
            beside.setdefault(frozenset(e), []).append(i)

    def reached(start, passes):
        got, todo = set(start), list(start)
        while todo:
            i = todo.pop()
            for e in zip(faces[i], faces[i][1:] + faces[i][:1]):
                for j in beside[frozenset(e)]:
                    if j not in got and passes(i, j):
                        got.add(j)
                        todo.append(j)
        return sorted(got)

    kind = np.full(len(faces), 'paint', dtype=object)
    crease = np.cos(np.radians(25))
    for name, place in CREASED.items():
        seed = min(np.nonzero(normal[:, 2] > 0.2)[0], key=lambda i: np.linalg.norm(mid[i, :2] - place))
        kind[reached([seed], lambda i, j: normal[i] @ normal[j] > crease)] = name
    dark, bare = light < 0.2, kind == 'paint'
    # The seal round the outer lamp's upper half, and what is black inside the intake: its walls, its back and its bars
    # (pieces of their own), with the odd light face in among them.
    kind[bare & dark & (mid[:, 0] > 0.35) & (mid[:, 1] > 0.09)] = 'seal'
    black = bare & dark & (mid[:, 1] < -0.03) & (mid[:, 0] < 0.31)
    for _ in range(3):
        black |= bare & np.array([np.mean([black[j] for e in zip(f, f[1:] + f[:1]) for j in beside[frozenset(e)] if j != i] or [0]) > 0.6
                                  for i, f in enumerate(faces)])
    kind[black] = 'intake'
    points = lambda name: {v for i in np.nonzero(kind == name)[0] for v in faces[i]}  # noqa: E731
    co = drawn_onto(co, faces, co[sorted(points('seal') - points('lamp_outer'))])
    co[np.abs(co[:, 0]) < 1e-3, 0] = 0

    def triangles(name):
        out = []
        for i in np.nonzero(kind == name)[0]:
            f = faces[i]
            if len(f) == 4 and np.linalg.norm(co[f[0]] - co[f[2]]) > np.linalg.norm(co[f[1]] - co[f[3]]):
                f = f[1:] + f[:1]
            out += [(f[0], f[k], f[k + 1]) for k in range(1, len(f) - 1)]
        return out

    # The paint is cut where it crosses the seams: `past` is how far a point lies on the bumper's side of them. Above
    # the outer lamp's middle (y = 0.17) that is ahead of the bonnet's edge too.
    wing, bonnet, foot = (to_car(seams[n]) for n in ('wing_bumper', 'bonnet_front', 'bumper_low'))
    past = co[:, 2] - np.interp(co[:, 1], wing[:, 1], wing[:, 2])
    past = np.where(co[:, 1] > 0.17, np.minimum(past, co[:, 2] - np.interp(co[:, 0], bonnet[:, 0], bonnet[:, 2])), past)
    past[np.abs(past) < 0.004] = 0  # a point that near is moved onto the seam: cut beside it would leave a sliver
    paint = triangles('paint')
    co, past, cuts, skin = co.tolist(), past.tolist(), {}, []

    def cut(a, b):
        key = (min(a, b), max(a, b))
        if key not in cuts:
            t = past[key[0]] / (past[key[0]] - past[key[1]])
            cuts[key] = len(co)
            co.append([p + t * (q - p) for p, q in zip(co[key[0]], co[key[1]])])
            past.append(0.0)
        return cuts[key]

    for tri in paint:
        ring = []
        for a, b in zip(tri, tri[1:] + tri[:1]):
            ring += [a] if past[a] >= 0 else []
            ring += [cut(a, b)] if past[a] * past[b] < 0 else []
        if any(past[v] > 0 for v in ring):
            skin += [(ring[0], ring[k], ring[k + 1]) for k in range(1, len(ring) - 1)]
    co, past = np.array(co), np.array(past)

    def rim_of(tris):
        """The edges with no face on their other side, but for those down the car's middle, each the way its triangle runs."""
        way = {(a, b) for t in tris for a, b in zip(t, t[1:] + t[:1]) if co[a, 0] or co[b, 0]}
        return [(a, b) for a, b in way if (b, a) not in way]

    low = {v for e in rim_of(skin) for v in e if past[v] > 0 and co[v, 1] < -0.22 and np.linalg.norm(on_line(co[[v]], foot) - co[v]) < 0.03}
    rim = [e for e in rim_of(skin) if all(past[v] == 0 or v in low for v in e)]
    line_of = {v: foot if v in low else bonnet if co[v, 1] > 0.17 else wing for e in rim for v in e}
    for v, line in line_of.items():
        co[v] = on_line(co[[v]], line)[0]
    corner = min((v for v in line_of if v not in low), key=lambda v: co[v, 1])
    co[corner] = foot[np.abs(foot[:, 2] - wing[0, 2]).argmin()]  # where the wing's seam comes down to the foot
    # At the lamp the last few points of either seam fall on nearly one place, and the rim doubled back on itself there:
    # they are made one, where the seam comes to the lamp's outline and the wing's and the bonnet's own corner is.
    lamp = to_car(seams['lamp_outer'])
    for line in (wing, bonnet):
        dense = np.vstack([a + np.linspace(0, 1, 20)[:, None] * (b - a) for a, b in zip(line, line[1:])])
        at = dense[np.linalg.norm(on_line(dense, lamp) - dense, axis=1).argmin()]
        near = [v for v in line_of if line_of[v] is line and np.linalg.norm(co[v] - at) < 0.03]
        co[near[0]] = at
        one = {v: near[0] for v in near}
        skin = [t for t in (tuple(one.get(v, v) for v in t) for t in skin) if len(set(t)) == 3]
        rim = [e for e in (tuple(one.get(v, v) for v in e) for e in rim) if e[0] != e[1]]
    # The seams' own points between those of the rim, which the neighbours have: put in, for the same line on both sides.
    for line in (wing, bonnet, foot):
        for p in line:
            for a, b in [e for e in rim if line_of[e[0]] is line and line_of[e[1]] is line]:
                t = (p - co[a]) @ (co[b] - co[a]) / max((co[b] - co[a]) @ (co[b] - co[a]), 1e-12)
                if min(np.linalg.norm(p - co[a]), np.linalg.norm(p - co[b])) > 0.006 and 0 < t < 1 and (
                        np.linalg.norm(co[a] + t * (co[b] - co[a]) - p) < 0.006):
                    tri = next(f for f in skin if any(e == (a, b) for e in zip(f, f[1:] + f[:1])))
                    tip, v = next(k for k in tri if k not in (a, b)), len(co)
                    co, line_of[v] = np.vstack([co, p]), line
                    skin.remove(tri)
                    skin += [(a, v, tip), (v, b, tip)]
                    rim.remove((a, b))
                    rim += [(a, v), (v, b)]
                    break
    # The rolled edge, as panel() gives one: the rim GAP / 2 inside the seam, the edge's end OVER past it and DEPTH under.
    out = np.zeros_like(co)
    for t in skin:
        for v in t:
            out[v] += np.cross(co[t[1]] - co[t[0]], co[t[2]] - co[t[0]])
    ends, outwards = {}, {}
    for a, b in rim:
        for v in (a, b):
            n = out[v] / np.linalg.norm(out[v])
            outwards[v] = outwards.get(v, 0) + np.cross(co[b] - co[a], n) / np.linalg.norm(co[b] - co[a])
    for v, w in sorted(outwards.items()):
        n, w = out[v] / np.linalg.norm(out[v]), w / np.linalg.norm(w)
        ends[v] = len(co)
        co = np.vstack([co, co[v] + OVER * w - DEPTH * n])
        co[v] -= GAP / 2 * w
    for v in ends:
        if co[v, 0] < 0.003:
            co[[v, ends[v]], 0] = 0  # on the car's middle
    lips = [t for a, b in rim for t in ((b, a, ends[a]), (b, ends[a], ends[b]))]

    def part(name, groups, pair=False, joins=False):
        """`groups` (triangles, colour, a rolled edge?) as a part and its mirror image: one part, or a pair."""
        used = sorted({v for tris, *_ in groups for t in tris for v in t})
        number = {v: k for k, v in enumerate(used)}
        at = np.array([blender_of(co[v]) for v in used])
        groups = [([tuple(number[v] for v in t) for t in tris], *rest) for tris, *rest in groups]
        sides = {}
        for tris, *_ in groups:
            for t in tris:
                n = np.cross(at[t[1]] - at[t[0]], at[t[2]] - at[t[0]])
                for a, b in zip(t, t[1:] + t[:1]):
                    sides.setdefault((min(a, b), max(a, b)), []).append(n / max(np.linalg.norm(n), 1e-12))
        sharp = [e for e, n in sides.items() if len(n) == 2 and n[0] @ n[1] < np.cos(np.radians(40))]
        turned_groups = lambda twin: [([tuple(twin[v] for v in t[::-1]) for t in tris], *rest) for tris, *rest in groups]  # noqa: E731
        if pair:
            objects = [built(name + tag, p, g, sharp, np.ones(len(at), bool), True)
                       for tag, p, g in (('_L', at, groups), ('_R', at * [-1, 1, 1], turned_groups(range(len(at)))))]
        else:
            middle = at[:, 0] == 0
            twin = np.where(middle, np.arange(len(at)), len(at) + np.cumsum(~middle) - 1).tolist()
            objects = [built(name, np.vstack([at, (at * [-1, 1, 1])[~middle]]), groups + turned_groups(twin),
                             sharp + [(twin[a], twin[b]) for a, b in sharp], np.ones(2 * len(at) - middle.sum(), bool), False)]
        for obj in objects:
            obj['joins'] = int(joins)
        print(f'{name}: {sum(len(tris) for tris, *_ in groups)} triangles of the bumper\'s model, each side')
        return objects

    blender_of = lambda p: (p[0], -p[2], p[1])  # noqa: E731
    parts = part('body_bumper_front', [(skin, 'paint', False), (triangles('side_slot'), 'black', False), (lips, 'paint', True)], joins=True)
    parts += part('body_grille', [(triangles('grille'), 'black', False)])
    parts += part('body_intake', [(triangles('intake') + triangles('slot'), 'black', False)])
    parts += part('headlight', [(triangles('lamp_outer') + triangles('inner_lamp'), 'lens', False)], pair=True)
    parts += part('blinker', [(triangles('blinker'), 'amber', False)], pair=True)
    lenses = {}
    for name in ('lamp_outer', 'inner_lamp'):
        after = dict(rim_of(triangles(name)))
        loop = [next(iter(after))]
        while after[loop[-1]] != loop[0]:
            loop.append(after[loop[-1]])
        lenses[name] = np.array([blender_of(co[v]) for v in loop])
    seal = triangles('seal')
    used = sorted({v for t in seal for v in t})
    return parts, lenses, (np.array([blender_of(co[v]) for v in used]), [tuple(used.index(v) for v in t) for t in seal])


# The bonnet, seen from above: its left half, from the middle of its rear edge out to its corner, forwards along the
# wing to the headlamp, round the lamp's upper edge and back along its front edge to the middle. Its rear edge
# stands over the cowl and goes 2 cm down.
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
             [('bonnet_rear', 0.0, 0.02), 'bonnet_side', 'lamp_bonnet', '-bonnet_front', [(0.0, 1.80), (0.0, 0.72)]],
             mirror=True, without=['vent'], limit=700, picture=picture('bonnet'))
# A door from the sill to the belt, seen from the side, and its glass in the same part: the door has no frame
# round its window. At the belt its edge is the seal, rolled in black.
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', '~-belt', '-door_rear'],
              pair=True, without=['handle', 'mirror'], limit=800, picture=picture('door'))
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=160)
# A front wing, unrolled round an axis inside it: from the door's shut line over the shoulder to the foot of the
# A-pillar, forwards along the bonnet's shut line to the headlamp, round the lamp's rear tip, down the bumper's
# seam, back along the lower edge and over the arch, whose lip it ends on with a black edge rolled in.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'bonnet_side', 'lamp_wing', '-wing_bumper', '-wing_low', '~arch_front', '-sill'],
              pair=True, sunk=0.02, limit=700, picture=picture('wing'))
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers.
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_top_glass', 'screen_side', '-screen_lower_glass', [(0.0, 0.40), (0.0, 0.80)]], mirror=True,
              rolled=False, without=['wipers'], order=3, limit=300)
# The cowl between the bonnet and the windscreen, seen from above: black plastic in a trough under the bonnet's
# rear edge: one even sheet (a polynomial of order 3) under the wipers and the grille's teeth, which cast as they
# are gave faces turned over.
made += panel(source, seams, 'body_cowl', 'black', 'top', ['cowl_front', '-screen_lower', [(0.0, 0.63), (0.0, 0.74)]],
              mirror=True, order=3, joins=False, limit=120)
# The roof, the A-pillars and the quarter panels are one part, 'body_shell', as on the car, where they are one
# pressing down to the sill (asked for 2026-12-03, after a photograph): cast as pieces, each in the view that sees
# it, that end on the lines between them without a rolled edge, so that no seam shows there. blender/cast_check.py's
# `split` fails the part for the line between the roof and each quarter panel, across the top of the C-pillar: the
# roof is seen from above and the quarter panel from the side, and no one view sees both, so that line stays.
# The pillar's edge at its crest is rolled in black, as the roof's over the door is: it is the seal's side, and in
# paint it showed as a red strip between the seal and the door's glass once the glass came up to it.
# The roof and the A-pillars, seen from above, in one piece: its left half, from the middle of its rear edge
# forwards to the windscreen, out along it and down its drawn edge, where its edge is the black seal, to the
# pillar's foot, across the end of the cowl to the wing and back along the wing's edge, up the crest of the seal,
# where it ends on a brink and its edge goes 3 cm down, past the door's glass, so that nobody sees in between the
# two from the front, back along the roof's edge over the door's glass, where its edge is the black seal again,
# and across the top of the C-pillar to the hatch. Over the hatch it ends on a brink and its edge goes 12 mm
# down. (The pillars were cast apart, from ahead, and met the roof along a placed line across their top, which
# showed: blender/cast_check.py's `split`.)
made += panel(source, seams, 'body_shell', 'paint', 'top',
              [[(0.0, -1.01), (0.0, -0.03)], '~screen_top', '~screen_side', 'pillar_toe', '-bonnet_side',
               ('pillar_crest', 0.0, 0.03, True), '~cant_rail', ('cpillar_top', 0.0, 0.0), ('-roof_rear', 0.0, 0.012)],
              mirror=True, sunk=0.02, tolerance=0.002, limit=850, picture=picture('roof'))
# The hatch, seen from above: its left half, from the roof back along its seam to the wing's fairing, round that
# to the blade's leading edge and along it to the middle, and back up the middle round the glass, where its edge is
# the black seal. The glass is cast in the same part.
made += panel(deck, seams, 'body_bootlid', 'paint', 'top',
              ['hatch_top', 'hatch_side', 'post_notch', '-wing_lead', [(0.0, -2.06), (0.0, -1.92)],
               '~-hatch_glass', [(0.0, -1.03), (0.0, -0.99)]], mirror=True, limit=700, picture=picture('hatch'))
made += panel(deck, seams, 'body_bootlid', 'glass', 'top', ['hatch_glass', [(0.0, -1.94), (0.0, -1.0)]], mirror=True,
              rolled=False, order=3, limit=200)
# (`split` fails the hatch for the line between the two, under the blade's leading edge: the shelf is one even
# surface where the source is a web and holes, and the hatch ahead of it is the source's, so they are two pieces.)
# The shelf under the wing's blade, in the same part: one even surface from the blade's leading edge back to the
# deck's rear edge (the source has a web between blade and deck in the car's middle, and holes, under there). Of
# order 2: the deck falls 4 cm from the car's middle to the posts, and a plane stood 2 cm proud of it at its outer
# rear corners, as a flap at the foot of each post.
made += panel(deck, seams, 'body_bootlid', 'paint', 'top',
              ['wing_lead', 'post_inner', '-deck_rear', [(0.0, -2.20), (0.0, -2.03)]], mirror=True, order=2, limit=60)
# A quarter panel, in the same part: from the door's rear shut line back round the quarter window, across the top
# of the C-pillar, where the roof takes over, and along the hatch's seam to the tail, down the rear face to the tail
# lamp, round the lamp's tip to the bumper's seam and down it, forwards under the wheel's rear and over the arch,
# and forwards level with the gap under the door to the door's corner. The quarter window's glass is in the same
# part.
made += panel(deck, seams, 'body_shell', 'paint', QUARTER_VIEW,
              ['door_rear', '~quarter_window', ('cpillar_top', 0.0, 0.0), 'hatch_side', 'hatch_rear', 'lamp_quarter',
               '-quarter_bumper', 'quarter_low', '~-arch_rear', ('quarter_sill', 0.0, 0.0)],
              two_sides=True, without=['flap'], sunk=0.015, limit=1000, picture=picture('quarter'))
# Its foot under that line, seen in the sills' view: down to the body's lower edge, from the arch forwards to the
# seam at the sill's end.
made += panel(source, seams, 'body_shell', 'paint', SILL_VIEW,
              [('quarter_sill', 0.0, 0.0), '-sill_seam', '-sill_low', '-sill_rear'], two_sides=True, limit=120)
made += panel(source, seams, 'body_shell', 'glass', 'side', ['quarter_glass'], two_sides=True, rolled=False, order=3,
              limit=100)
# The hatch's rear face, seen from behind, in the hatch's part: from under the deck's edge down between the tail
# lamps to the bumper, round the recess for the number plate, whose edge is a brink 3 cm deep; and the recess's
# floor, one plane under the plate.
made += panel(deck, seams, 'body_bootlid', 'paint', 'rear',
              ['lid_fold', 'hatch_rear', '-lamp_top_hatch', 'lamp_inner', '-bumper_foot', ('plate_recess', 0.002, 0.03),
               [(0.0, 0.36), (0.0, 0.52)]], mirror=True, limit=400)
made += panel(deck, seams, 'body_bootlid', 'paint', 'rear', ['plate_recess', [(0.0, 0.38), (0.0, 0.15)], 'bumper_foot'],
              mirror=True, rolled=False, order=1, lowest=True, limit=40)
# The tail lamps, unrolled round the rear corner: one part in three fields, as the source has them, each cast as
# it is. The two inner fields are red and the outer one, round the corner, is the amber indicator (after
# photographs of the car: the source has no colour). Each red field is half lit: the halves that light up are the
# ones away from the bar between the two fields, and the reversing lens stands in the inner one's unlit half
# (measured on a photograph of a lit lamp, 2026-12-13).
FIELDS = [[(u, 0.39), (u, 0.20)] for u in (0.404, 0.4625, 0.525, 0.603)]
for colour, round_it in (('tail', ['lamp_top_hatch', FIELDS[0], '-lamp_low', '-lamp_inner']),
                         ('reflector', ['lamp_top_hatch', FIELDS[1], '-lamp_low', FIELDS[0][::-1]]),
                         ('reflector', ['lamp_top_hatch', FIELDS[2], '-lamp_low', FIELDS[1][::-1]]),
                         ('tail', ['lamp_top_hatch', FIELDS[3], '-lamp_low', FIELDS[2][::-1]]),
                         ('amber', ['lamp_quarter', '-lamp_low', FIELDS[3][::-1]])):
    made += panel(deck, seams, 'taillight', colour, REAR_VIEW, round_it, pair=True, rolled=False, joins=False,
                  limit=160)
# The rear bumper, unrolled round its corner: its left half, from the middle of its lower edge round to the quarter
# panel's seam, up it to where its face ends and back along that line. Painted.
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_BUMPER_VIEW,
              ['rear_bumper_low', 'quarter_bumper', ('-rear_crest', 0.0, 0.0), [(0.0, 0.13), (0.0, -0.13)]], mirror=True,
              tolerance=0.0025, limit=700, picture=picture('bumper_rear'))
# Its upper face, in the same part, seen from behind and above: from where the face ends over the crest and in to
# the hatch's rear face, and under the tail lamps up to their lower edge.
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_TOP_VIEW,
              ['rear_crest', 'quarter_bumper', '-lamp_low', 'lamp_inner', '-bumper_foot',
               [(-1.11, -1.217), (-1.20, -1.405)]], mirror=True, limit=300)
# The front bumper with its grille, its intakes, its lamps' lenses and its indicators, from the bumper's own model.
bumper, LENSES, SEALS = front_bumper(os.path.splitext(args[0])[0] + '-front-bumper.blend')
made += bumper
# The post each end of the wing comes down in, with its fairing on the hatch's shoulder: a panel of its own on the
# hatch, under the wing's skin (further down), whose foot it closes. Its top, seen from above and outside (it
# falls 11 cm in 6 towards the hatch's seam): from the fairing's nose back between the hatch's seam and the blade's
# leading edge to its trailing edge.
made += panel(source, seams, 'body_fairing', 'paint', POST_VIEW,
              ['-post_notch', 'hatch_side', '-post_rear', ('-post_inner', 0.0, 0.0)], pair=True, limit=260)
# A sill, seen from the side and 40 degrees below: from the gap under the door down to its lower edge, from the
# seam under the door's rear corner forwards to the front arch.
made += panel(source, seams, 'body_sill', 'paint', SILL_VIEW, ['sill', 'sill_front', '-sill_low', 'sill_seam'],
              pair=True, limit=260)
# The tail lamps' lit and unlit halves meet bare, and are brought together.
for _side in 'LR':
    knit(f'taillight_{_side}')
joined(made)
# Where three panels meet, their rolled edges' ends are put in one place: the door's lower corners on the sill, the
# lower end of the seam at the sill's end, the front bumper's three corners (its foot on the wing, and either end of the
# outer headlamp), the
# foot of the A-pillar, the deck's rear corner under the wing's post, the rear bumper's lower end on the flank and
# its upper face's corner under the tail lamp's inner end.
for point in ((0.836, -0.190, 0.545), (0.840, -0.172, -0.585), (0.725, -0.258, -0.585), (0.769, 0.398, 0.476), (0.774, 0.398, 0.460),
              (0.737, -0.250, 1.636), (0.805, 0.117, 1.635), (0.600, 0.214, 1.704), (0.617, 0.455, -2.130),
              (0.775, -0.115, -2.000), (0.332, 0.213, -2.250)):
    met(made, point)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (the posts between the side windows, handles, wipers, plates), parts that
# stand free and are measured as sections (the wing's blade, the mirrors), the wheel, which is measured in its own
# way, and the car's underside. All of it but the blade and the mirrors is marked as standing off the source, and
# blender/cast_check.py measures only its mesh.
# The screens' glass lies lower than the panels round it, by the height of the moulding that sits on its edge
# against them; the source has glass and panels in one surface (cast.py's sunk()).
sunk(('body_screen', 'body_bootlid'))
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
    as car points in order round it. A part that stands free of the body (a mirror's housing, a wing's blade) is
    a loop of its own in such a cut."""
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
        loop, last, here = [first], None, first
        while True:
            seen.add(here)
            ahead = [n for n in ends[here] if n != last]
            if len(ends[here]) != 2 or not ahead:
                loop = None
                break
            last, here = here, ahead[0]
            if here == first:
                break
            if here in seen:
                loop = None
                break
            loop.append(here)
        if loop and len(loop) > 8:
            found.append(np.array([place[n] for n in loop]))
    return found


def section(point, normal, low, high, count):
    """The loop of such a cut whose middle lies between the car points `low` and `high`, as `count` points evenly
    along it: turning the same way round the normal every time and starting from its foremost point, so that the
    sections of a row of cuts match point for point."""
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


# Cast the original hoop to retain its pivot before delivered() fits the finished low wing.
# The source has one hoop, from the fairing on the hatch's left
# shoulder up round the corner, across the blade and down the other side. It stands free of the body all the way
# (the slot under the blade runs on round the corner as a groove under the fairing), so it is a skin over sections
# along the hoop, each a loop of its own in a cut of the source: cuts turned in steps round a line along the car
# through the slot's end, from 15 degrees over level to upright, then upright cuts across the blade. In the car's
# middle the source has a web between blade and deck, so the section there is the one 4 cm out. The outermost
# section is the one at 15 degrees once more, 2 cm down in the hatch's notch and drawn in by a sixth (carried
# straight down, its trailing end hung 7 mm behind the hatch's rear face, as a flap at the hoop's foot). All the cuts are parallel to the
# car's length, so each section starts at its foremost point and they match. 32 points round each: the hoop's
# section is the wing's shape. The post and its fairing are cast as well (above), under this skin, and close what
# it leaves open at its foot.
CORNER, FAR = np.array([0.545, 0.505, 0.0]), ((0.48, 0.47, -2.30), (0.68, 0.62, -1.75))
hoop = [section(CORNER, (-np.sin(a), np.cos(a), 0), *FAR, 32) for a in np.radians([15, 30, 45, 60, 75, 90])]
foot = hoop[0].mean(axis=0)
hoop = [foot + (hoop[0] - foot) * [1, 0.8, 0.85] + [0.008, -0.020, 0]] + hoop
hoop += [section((x, 0, 0), (-1, 0, 0), (x - 0.01, 0.48, -2.35), (x + 0.01, 0.70, -1.93), 32)
         for x in (0.53, 0.49, 0.46, 0.38, 0.26, 0.14, 0.04)]
hoop += [hoop[-1] * [0, 1, 1]]
hoop += [r * [-1, 1, 1] for r in hoop[-2::-1]]
points, bands, ends = skinned(blender(np.concatenate(hoop)).reshape(len(hoop), -1, 3))
put('wing', 'paint', points, [f for band in bands for f in band] + ends, measured=True)

# The door mirrors, loose parts: each a skin over sections of the source from where its housing leaves its foot
# out to its tip, every one a loop of its own in an upright cut along the car. The glass is the part of the skin
# that looks backwards inside the frame round the housing's rear face (12 mm wide): the same places in every
# section, read off the one in the housing's middle, so that its edge runs along the skin's own edges. The foot is
# a black rod from the housing in to the door.
STATIONS, FRAME = (0.78, 0.79, 0.80, 0.82, 0.85, 0.88, 0.90, 0.915, 0.925, 0.93), 0.012
housing = np.array([section((x, 0, 0), (1, 0, 0), (x - 0.01, 0.36, 0.12), (x + 0.01, 0.60, 0.45), 28) for x in STATIONS])
central = housing[STATIONS.index(0.85)]
edge = np.roll(central, -1, axis=0) - central  # from each place in the section to the next
rear = (np.abs(edge[:, 2]) < 0.5 * np.linalg.norm(edge, axis=1)) & (central[:, 2] < central[:, 2].mean())
PLACES = [j for j in range(len(central)) if rear[j] and min(central[j, 1], central[(j + 1) % len(central), 1]) > central[:, 1].min() + FRAME
          and max(central[j, 1], central[(j + 1) % len(central), 1]) < central[:, 1].max() - FRAME]
SPANS = [k for k in range(len(STATIONS) - 1) if STATIONS[k] >= 0.79 + FRAME and STATIONS[k + 1] <= 0.93 - FRAME]
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(STATIONS), -1, 3))
    glass = [f for j in PLACES for k in SPANS for f in bands[j][2 * k:2 * k + 2]]
    paint = [f for j, band in enumerate(bands) for k in range(len(STATIONS) - 1) for f in band[2 * k:2 * k + 2]
             if j not in PLACES or k not in SPANS]
    put('mirror' + tag, None, points, {'paint': paint + ends, 'glass': glass}, measured=True)
    put('mirror' + tag, 'black', *rod(blender((side * 0.74, 0.445, 0.33))[0], blender((side * 0.80, 0.455, 0.29))[0], 0.022, 8))

for side, tag in ((1, '_L'), (-1, '_R')):
    # The black post between the door's glass and the quarter window: a strip over the gap between the two, on
    # the source's own post.
    strip = np.array([(-0.688, 0.4365), (-0.566, 0.4365), (-0.566, 0.60), (-0.566, 0.762), (-0.682, 0.764), (-0.688, 0.60)])
    strip = frame('side', side)[0](strip, source.mean_height('side', strip, side) + 0.002)
    put('body_shell', 'black', strip, solid(strip, [(0, 1, 2, 5), (5, 2, 3, 4)], strip.mean(axis=0) - (side, 0, 0)))
    # The door handle: a black bar in the pocket the source's handle lies in.
    put('body_door' + tag, 'black', *laid(tree, 'side', [(-0.585, 0.272), (-0.415, 0.272)], (-0.014, 0.014), 0.008, side))


# The tail lamps' details, after a photograph of the car: a clear reversing lens upright in the unlit half of the
# inner red field, a black bar between the fields, and a black frame round the whole lamp: over the lens's edge, 6 mm
# of it, against the panels round the lamp and level with them, as a window's moulding (the user, 2026-12-04;
# it lay on the panels, 9 mm wide and 3 mm proud of them).
lamps = rested(dict.fromkeys(o for o in made if o.name.startswith('taillight')))
round_lamps = rested(dict.fromkeys(o for o in made if o.name.startswith(('body', 'taillight'))))
RIM_OF_LAMP = [(0.330, 0.377), (0.40, 0.379), (0.4625, 0.379), (0.53, 0.378), (0.60, 0.375), (0.66, 0.366),
               (0.71, 0.354), (0.76, 0.336), (0.795, 0.315), (0.817, 0.290), (0.822, 0.265), (0.815, 0.235),
               (0.805, 0.213), (0.75, 0.212), (0.60, 0.213), (0.4625, 0.214), (0.335, 0.215), (0.328, 0.24),
               (0.326, 0.30), (0.327, 0.35), (0.330, 0.377)]
for side, tag in ((1, '_L'), (-1, '_R')):
    def mirrored(points, faces, edges):
        return (points, faces, edges) if side > 0 else (points * [-1, 1, 1], [f[::-1] for f in faces], edges)
    put('taillight' + tag, 'reverse', *mirrored(*laid(lamps, REAR_VIEW, [(0.431, 0.247), (0.431, 0.337)], (-0.014, 0.014), 0.002)))
    for u in (0.4625, 0.603):
        put('taillight' + tag, 'black', *mirrored(*laid(lamps, REAR_VIEW, [(u, 0.218), (u, 0.372)], (-0.004, 0.004), 0.003)))
    put('taillight' + tag, 'black', *mirrored(*laid(round_lamps, REAR_VIEW, RIM_OF_LAMP, (-0.006, 0.004), 0.0, closed=True,
                                                    level=0.006)))


def across_car(name, colour, view, line, bar):
    """A bar across the car, laid along the left half of its line and mirrored."""
    points, faces, edges = laid(tree, view, line, *bar)
    put(name, colour, points, faces, edges)
    put(name, colour, points * [-1, 1, 1], [f[::-1] for f in faces], edges)


# The black mouldings round the glass, after photographs of the car (the source has no shape for them): a band
# over each glass's edge, against the panel beside the glass and level with it (laid()'s `level`: a moulding is
# anchored on the sheet metal), its foot 5 to 7 mm on under that panel round the two screens. (It lay on the
# glass, 4 mm proud of it.) The side windows' glass is flush with the panels, which fall away from it round the
# roof: their bands end 2 mm outside the glass as before, or their outer side shows as a ragged second edge.
# Round the windscreen's upper edge and its sides (the cowl is black along its foot), 16 mm wide.
top_view = frame('top', 1)[1]
# It runs 4 cm on past the glass's lower corner, down behind the bonnet's edge: ending at the corner, its end
# stood open over the cowl (the user, 2026-12-04: the lower corner looked broken).
line = np.vstack([top_view(seams[n])[0] for n in ('screen_top_glass', 'screen_side')])
line = line[line[:, 0] > 1e-6]
on = (line[-1] - line[-3]) / np.linalg.norm(line[-1] - line[-3])
points, faces, ends = laid(tree, 'top', np.vstack([(0.0, line[0][1]), line, line[-1] + 0.04 * on]), (-0.007, 0.016), 0.0,
                           follow=0.002, level=-0.006)
put('body_screen', 'black', points, faces, ends)
put('body_screen', 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
# All round the hatch's glass, as wide: along the left half of its edge, from the car's middle and back to it. The
# path is the edge drawn in 6 mm towards the glass's middle: laid along the edge itself, where a ray finds the
# glass at one place and the gap beside it at the next, the band had three times the places.
line = top_view(seams['hatch_glass'])[0]
line = np.vstack([(0.0, line[0][1]), line[line[:, 0] > 1e-6], (0.0, line[-1][1])])
out = line - (0.0, -1.47)
line -= 0.006 * out / np.linalg.norm(out, axis=1)[:, None]
points, faces, _ = laid(tree, 'top', line, (-0.010, 0.013), 0.0, half=True, sink=0.003, follow=0.002, level=0.012)
put('body_bootlid', 'black', points, faces)
put('body_bootlid', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
# Round the side windows, 20 mm wide. The door's glass ends in a tip ahead of the mirror's foot, narrower than
# the band: the band is cut across it at z = 0.40. Along the belt it lies on the glass from the door's edge. Up
# the A-pillar and back under the roof the door has no frame, and its glass ends SEAL inside the pillar's crest
# and the roof's brink (under_the_seal()): there the band is the seal, one centimetre of black from 2 mm in under
# the crest and the brink, whose own edge is its outer edge, to 5 mm in over the glass (the user, 2026-12-04:
# the door did not reach the roof, the gap showing as a black slot over the band; then, with the seal 4 cm wide
# over a gap of 12 to 17 mm, that it was heavy). It turns down the post between the windows along the glass's
# rear edge, and the quarter window's band goes all round its glass, along the post too (the post had no
# moulding).
edge = np.array(MEASURED['door_glass'][1][:-2])  # without its edge down the post
tip = edge[:, 0].argmax()
low, up = edge[:tip + 1], edge[tip:][::-1]
door = np.vstack([low[low[:, 0] < 0.40], (0.40, np.interp(0.40, low[:, 0], low[:, 1])),
                  (0.40, np.interp(0.40, up[:, 0], up[:, 1])), up[up[:, 0] < 0.40][::-1]])
door[[0, -1], 0] = -0.566  # the post's front edge
cut = len(low[low[:, 0] < 0.40]) + 1
belt, seal = door[:cut], np.vstack([door[cut:], (-0.566, 0.60), (-0.566, 0.4375)])
for side, tag in ((1, '_L'), (-1, '_R')):
    put('body_door' + tag, 'black', *laid(tree, 'side', belt, (-0.002, 0.020), 0.003, side, follow=0.002))
    put('body_door' + tag, 'black', *laid(tree, 'side', seal, (-SEAL - 0.002, 0.005), 0.0, side, follow=0.002, level=-0.012))
    put('body_shell', 'black', *laid(tree, 'side', MEASURED['quarter_glass'][1], (-0.020, 0.002), 0.0, side, closed=True,
                                     follow=0.002, level=0.010))
# The wipers, seen from above, roughly where the source has them: both lie along the screen's foot and point to the
# car's left. Each is a thin arm with a wider, lower blade along its outer three fifths.
for pivot, tip in (((0.08, 0.600), (0.64, 0.545)), ((-0.52, 0.585), (-0.03, 0.615))):
    pivot, tip = np.array(pivot), np.array(tip)
    put('wipers', 'black', *laid(tree, 'top', [pivot, tip], (-0.007, 0.007), 0.03))
    put('wipers', 'black', *laid(tree, 'top', [pivot + 0.4 * (tip - pivot), tip], (-0.014, 0.014), 0.022))
# The small scoop on the bonnet, which the source has on the car's right side only: a painted hump with a black
# slot along it, laid where the source's is (it was left out of the bonnet's surface: see 'vent').
put('body_bonnet', 'paint', *laid(tree, 'top', [(-0.32, 1.06), (-0.32, 1.28)], (-0.035, 0.035), 0.008))
put('body_bonnet', 'black', *laid(tree, 'top', [(-0.32, 1.10), (-0.32, 1.25)], (-0.012, 0.012), 0.0095))
# The number plates, loose parts: blank plates (no text: the car is fictional) in the front bumper's middle, between the intake's two openings,
# and in the recess between the tail lamps, where the source has them, each leaning as the panel under it does.
# The front one hangs in the intake: its upper edge rests on the bumper's face over the opening (which ends at
# y = -0.055), and it leans as the line from there down to the lip under the opening does.
for name, at, end in (('plate_rear', 0.270, -1), ('plate_front', -0.105, 1)):
    def stands(y):  # how far out of the car's end the panel there stands at that height
        return max(-end * tree.ray_cast(Vector((x, end * -3, y)), Vector((0, end, 0)))[0].y for x in (-0.12, 0.0, 0.12))

    def depth(y):
        return stands(y) if end < 0 else np.interp(y, (-0.235, -0.045), (stands(-0.235), stands(-0.045)))
    corners = blender([(x, y, end * (depth(y) + out)) for out in (-0.01, 0.008) for x in (-0.16, 0.16)
                       for y in (at - 0.057, at + 0.057)])
    faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
    put(name, 'plate', corners, solid(corners, faces, corners.mean(axis=0)))

# The wheel: the left front one, as the game takes it. WHEEL and REAR are the middles of the source's wheels
# (blender/cast_wheel.py: a circle through the tyre's lower edge), where the wheel is laid and the wheel houses
# are hung. The source's tyres are 0.624 m across and 227 mm wide; the tyre here is as wide, but 0.610 m across, the
# wheel the game's physics has, so that it stands on the ground where the physics puts it, and its beads and its low
# sidewall are those of the wheel's own model, whose rim it carries. FRONT and BACK are where the physics puts the
# wheels: the wheel is moved there once it is built.
WHEEL, REAR, BEAD, TREAD = (0.7585, -0.164, 1.063), (0.7555, -0.168, -1.471), 0.229, 0.305
FRONT, BACK = (0.765, -0.48 + TREAD, 1.065), (0.765, -0.48 + TREAD, -1.47)
TYRE = [(0, -0.098, 'dark'), (BEAD, -0.098, 'rubber'), *tyre_section([(0.238, 0.1125), (0.256, 0.1135)], TREAD),  # the Sora II's shoulder (blender/cast_tyre.py)
        (BEAD, 0.098, None)]  # the first band closes the wheel's back
TYRE = [(r, WHEEL[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
tyre_cuts(put, blender, WHEEL, 0.1135, TREAD)


# The rim: not cast, but the rim of a model of the wheel alone (the user's, 2026-12-21; the wheel with its tyre and
# brake, 6,100 triangles), <source>-wheel.blend beside the source, whose own triangles are used, as the Arashi's is
# (blender/arashiTurbo/cast_body.py). It has six spokes that stand out of a stepped lip, five nuts in wells round a
# sunk hub, and a valve. Its mesh has its axle along z with the rim's face towards +z: it is turned so that the face
# looks out (+x), scaled so that its tread has the tyre's radius, and moved out so that its tyre's side, 0.363 out,
# lies where the tyre's side here does. All measures here are in the tread's radius, from the axle and the model's
# middle. Used is what lies within the lip and further out than its brake, but for what faces straight in, which
# nobody sees. White with a dark hub and bright nuts, as the model's texture and the photographs have it; the
# texture itself is not read, as it carries the makers' badges.
RIM_OUT = 0.1135 / TREAD - 0.363


def wheel_rim(path):
    """The rim of the wheel model of the file `path`, on the car's wheel: its points and its triangles by colour."""
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co = np.array([v.co for v in mesh.vertices])
    tris = np.array([(p.vertices[0], p.vertices[i], p.vertices[i + 1]) for p in mesh.polygons for i in range(1, len(p.vertices) - 1)])
    bpy.data.batch_remove(taken.meshes)
    bpy.data.orphans_purge(do_recursive=True)  # its material and texture go with it
    co = co[:, [2, 0, 1]] / np.hypot(co[:, 0], co[:, 1]).max()
    corner = co[tris]
    x, out = corner[..., 0], np.hypot(corner[..., 1], corner[..., 2])
    normal = np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0])
    inwards = normal[:, 0] < -0.5 * np.linalg.norm(normal, axis=1)
    used = (out.max(axis=1) < 0.772) & (x.min(axis=1) > 0.2) & ~inwards
    assert 1700 < used.sum() < 1850, f"the wheel model's rim is not where it was: {used.sum()} triangles"
    # The wells' floors lie 0.273 out, and the nuts in them reach from behind it to in front of it.
    turn = np.radians(90 + 72 * np.arange(5))
    nuts = 0.166 * np.column_stack([np.cos(turn), np.sin(turn)])
    near = np.linalg.norm(corner[:, :, None, 1:] - nuts, axis=3).max(axis=1).min(axis=1)  # to the nearest nut's middle
    floor = np.abs(x - 0.273) < 0.003
    bright = (near < 0.0395) & ~floor.any(axis=1) | (out.max(axis=1) < 0.0435) & (x.max(axis=1) > 0.3)
    dark = ~bright & ((out.max(axis=1) < 0.102) | floor.all(axis=1) & (near < 0.06))
    co[:, 0] += RIM_OUT
    return co * TREAD + blender(WHEEL)[0], {'chrome': tris[used & bright], 'dark': tris[used & dark],
                                            'white': tris[used & ~bright & ~dark]}


put('wheel', None, *wheel_rim(os.path.splitext(args[0])[0] + '-wheel.blend'))
# Behind the spokes the model has its own brake, and its barrel is grown together with it, so what one sees through
# the windows is turned: the barrel, from inside the ledge the spokes end on, and the brake's shield, dark, which the
# disc lies in front of (see BRAKE). One looks into it, so its faces are turned round. DEEP is the shield's place,
# metres out from the wheel's middle, where the car's source has its brake disc and this model very nearly its own.
DEEP = 0.008
barrel = [(0.63, 0.306 + RIM_OUT, 'white'), (0.60, 0.19 + RIM_OUT, 'dark'), (0.56, DEEP / TREAD, 'dark'), (0, DEEP / TREAD, None)]
barrel, faces = turned([(r * TREAD, WHEEL[0] + x * TREAD, colour) for r, x, colour in barrel], blender(WHEEL)[0], 24)
put('wheel', None, barrel, {colour: [f[::-1] for f in made_of] for colour, made_of in faces.items()})


# The grille's mesh: flat grey strips just in front of the grille's back, which is plain in the bumper's model.
# The car's source has an uneven honeycomb there, of cells some 30 mm wide and 20 mm high between bars of 6-7 mm; this one is
# the plainest with those measures: bars across, and uprights between them that stand half a cell apart from one row to
# the next. Every strip ends where the back does.
CELL, ROW, BAR, FOOT = 0.030, 0.022, 0.006, 0.048
grille = rested([bpy.data.objects['body_grille']])


def grille_back(x, y):
    hit = grille.ray_cast(Vector((x, -3, y)), Vector((0, 1, 0)))[0]
    return None if hit is None else -hit.y


strips = []
for r in range(5):
    if r:  # the bar under this row, in twelve pieces that follow the back round
        ends = max(x for x in np.arange(0, 0.3, 0.002) if grille_back(x, FOOT + ROW * r))
        strips += [[(x, FOOT + ROW * r + dy) for x, dy in ((a, -BAR / 2), (b, -BAR / 2), (b, BAR / 2), (a, BAR / 2))]
                   for a, b in itertools.pairwise(np.linspace(-ends, ends, 13))]
    low, high = FOOT + ROW * r, FOOT + ROW * (r + 1)
    strips += [[(x + dx, y) for dx, y in ((-BAR / 2, low), (BAR / 2, low), (BAR / 2, high), (-BAR / 2, high))]
               for x in (np.arange(-10, 11) + (r % 2) / 2) * CELL if grille_back(abs(x) + BAR, (low + high) / 2)]
# They lie on one even bow, clear of the back all over by 5 mm: the back itself is a few flat faces.
at = np.array([(x, y, grille_back(x, y)) for x in np.arange(-0.24, 0.241, 0.02) for y in (0.06, 0.08, 0.10, 0.12, 0.13)])
bow = lambda x, y: np.column_stack([np.ones(np.size(x)), y, np.square(x)])  # noqa: E731
fitted = np.linalg.lstsq(bow(at[:, 0], at[:, 1]), at[:, 2], rcond=None)[0]
clear = 0.005 + (at[:, 2] - bow(at[:, 0], at[:, 1]) @ fitted).max()
corners = np.array(strips).reshape(-1, 2)
points = blender(np.column_stack([corners, bow(corners[:, 0], corners[:, 1]) @ fitted + clear]))
put('body_grille', 'dark', points, solid(points, [tuple(range(k, k + 4)) for k in range(0, len(points), 4)],
                                         blender((0.0, 0.1, 1.0))[0]))

# The car's underside, laid out for four-wheel drive with the engine across the car ahead of the front axle: a
# flat black floor 6 cm above the sills' lower edge; over each wheel half a barrel 5 cm clear of the tyre, from a
# wall at |x| = 0.50 out to 0.85, which is inside the wings; under the floor the engine with the gearbox beside it,
# a cross member, a propeller shaft down the middle to the rear differential, drive shafts to all four hubs, lower
# arms, a fuel tank ahead of the rear axle and the exhaust down the right side to a silencer behind the right rear
# wheel, where the source has its tail pipe. Nothing hangs lower than LOWEST, just above the sills' lower edge, so none of it shows under the car from
# the side. It is closed all round, so that nobody sees in under the car or through it: the floor's ends reach out
# to the bumpers' lower edges, its sides down to the sills', and the sills' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.200, -0.258, 0.370, 0.50, 0.85
END = HOUSE * np.cos(np.radians(15))  # from an axle to where its barrel ends, level with the floor
AHEAD, BEHIND, BETWEEN = WHEEL[2] + END, REAR[2] - END, (WHEEL[2] - END, REAR[2] + END)


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


def apron(name, z, side, on=None):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out to the bumper's lower
    seam, 4 mm up it (where its rolled edge ends), and back along the end of the wheel house. `on`: the seam the
    body's lower edge goes on along from the bumper's end to the wheel house, where the bumper ends short of it."""
    edge = seams[name][seams[name][:, 0] > 0]
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) * [side, 1, 1] + [0, 0, 0.004]
    if on:
        # Forwards from the bumper's end (Blender's Y is -z), every 1-2 cm, each point on the built panel's own
        # rolled edge, the nearest of it: the seam is lifted on the source, which turns under the car there, and
        # lies up to 17 mm inside the edge of the panel cast over it.
        more = seams[on][seams[on][:, 1] < seams[name][-1, 1]] * [side, 1, 1]
        steps = np.linspace(0, len(more) - 1, 4 * len(more) - 3)
        more = np.column_stack([np.interp(steps, np.arange(len(more)), more[:, k]) for k in range(3)])
        edge = np.vstack([edge, [tuple(tree.find_nearest(Vector(p))[0]) for p in more]])
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    put('body_floor', 'black', points, solid(points, fan, points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
for side in (1, -1):
    apron('bumper_low', AHEAD, side)
    # The rear bumper ends 15 cm behind the arch, and the quarter panel's lower edge runs on from it further out:
    # without it the floor's end left a wedge open behind each rear wheel, between that edge and the wheel house.
    apron('rear_bumper_low', BEHIND, side, 'quarter_low')
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * 0.78, FLOOR, BETWEEN[0]), (side * 0.78, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the sill's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    low = seams['sill_low'][np.argsort(-seams['sill_low'][:, 1])]  # Blender's Y is -z: from the rear forwards
    zs = np.linspace(*BETWEEN, 7)
    xs = np.interp(-zs, low[:, 1][::-1], low[:, 0][::-1]) - 0.004
    for k in range(6):
        plate([(side * 0.78, FLOOR, zs[k]), (side * xs[k], LOWEST + 0.004, zs[k]),
               (side * xs[k + 1], LOWEST + 0.004, zs[k + 1]), (side * 0.78, FLOOR, zs[k + 1])])
    for k, wheel in ((0, WHEEL), (6, REAR)):
        points = blender([(side * 0.78, FLOOR, zs[k]), (side * xs[k], LOWEST + 0.004, zs[k]), (side * xs[k], FLOOR, zs[k])])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2)], blender((side * 0.80, FLOOR, 2 * zs[k] - wheel[2]))[0]))
    for _, y, z in (WHEEL, REAR):
        turn = np.radians(np.linspace(-15, 195, 13))
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.65, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.30, 0.22), (LOWEST, FLOOR), (1.14, 1.50)),  # the engine, across the car
                           ('chrome', (0.22, 0.44), (-0.25, FLOOR), (1.14, 1.46)),  # gearbox and front differential
                           ('dark', (-0.48, 0.48), (-0.24, FLOOR), (0.84, 0.90)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.25, FLOOR), (-1.57, -1.37)),  # rear differential
                           ('dark', (-0.18, 0.40), (-0.24, FLOOR), (-1.20, -0.80)),  # fuel tank
                           ('dark', (-0.42, -0.24), (LOWEST, FLOOR), (-0.60, 0.00))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.228
EXHAUST = (-0.59, -0.165)  # the tail pipe's x and y: a career can and its 13 cm tip go clear under the bumper
RODS = [('dark', 0.03, 8, (0.0, -0.225, 1.14), (0.0, -0.225, -1.37)),  # propeller shaft
        ('chrome', 0.028, 8, (-0.33, PIPE, 1.14), (-0.33, PIPE, 0.00)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.028, 8, (-0.33, PIPE, -0.60), (-0.33, PIPE, -1.26)),  # past the tank
        ('chrome', 0.028, 8, (-0.33, PIPE, -1.26), (-0.54, PIPE, -1.80)),  # under the axle
        ('chrome', 0.028, 8, (-0.54, PIPE, -1.80), (*EXHAUST, -1.95))]  # and up to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 8, (side * 0.14, -0.22, 1.063), (side * 0.64, WHEEL[1], WHEEL[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.235, 0.87), (side * 0.66, -0.21, 1.04)),  # front lower arm
             ('dark', 0.02, 8, (side * 0.11, -0.22, REAR[2]), (side * 0.64, REAR[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.235, -1.22), (side * 0.66, -0.21, -1.45))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and a wide tail pipe that
# comes out under the rear bumper on the right, with a black bore. They sit up against the underside, which rises
# towards the bumper's lower edge from 15 cm to 11 cm below y = 0 there: level with the floor they hung in the air.
put('exhaust', 'dark', *box((-0.71, -0.47), (1.90, 2.16), (-0.185, -0.105), top=True))
for colour, radius, sides, start, end in (('chrome', 0.040, 10, -2.14, -2.275), ('black', 0.032, 10, -2.24, -2.277)):
    put('exhaust', colour, *rod(blender((*EXHAUST, start))[0], blender((*EXHAUST, end))[0], radius, sides))

# What is inside the two headlamps (blender/cast_lamp.py): a black housing, a bezel with a chrome ring, a reflector bowl
# that is lit with the headlights, and a shield on the bulb. Each lens is measured as a plane fitted to the left lamp's
# points (the outer lens is the cluster out of 0.55 m, the inner one the rest), and the unit's rim stands just behind the
# lens's farthest-back point, so that nothing of it stands out of the bodywork. The right lamp is the left's mirror image.
head = bpy.data.objects['headlight_L']
head_points = np.array([head.matrix_world @ v.co for v in head.data.vertices])
lamp = []
for outer, seam_name, depth, shield in ((False, 'inner_lamp', 0.040, 0.022), (True, 'lamp_outer', 0.050, 0.028)):
    points = head_points[(head_points[:, 0] > 0.55) == outer]
    mid = points.mean(axis=0)
    aim = np.linalg.svd(points - mid)[2][2]
    aim = aim if aim[1] < 0 else -aim  # the way the lens faces, forwards (Blender's -y)
    behind = ((points - mid) @ aim).min() - 0.003
    mid = middle(LENSES[seam_name], mid, aim, (0, 0, 1))
    edge = outline(LENSES[seam_name], mid, aim, (0, 0, 1))
    lamp.append(together(
        unit(mid, aim, (0, 0, 1), None, [(1.0, behind, 'black'), (1.0, behind - 0.06, 'black'), (0.0, behind - 0.06, 'black')],
             outline=edge),
        unit(mid, aim, (0, 0, 1), None,
             [(1.0, behind, 'black'), (0.95, behind, 'chrome'), (0.90, behind, 'dark'), (0.88, behind - 0.010, 'lamp'),
              (0.5, behind - depth + 0.006, 'lamp'), (0.0, behind - depth, 'lamp')], outline=edge),
        unit(mid, aim, (0, 0, 1), (shield, shield),
             [(1.0, behind - depth + 0.012, 'chrome'), (0.78, behind - depth + 0.006, 'lamp'), (0.0, behind - depth + 0.006, 'lamp')]),
    ))
lamp = together(*lamp)
put('headlight_L', None, *lamp)
put('headlight_R', None, lamp[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in lamp[1].items()})
put('headlight_L', 'black', *SEALS)
put('headlight_R', 'black', SEALS[0] * [-1, 1, 1], [f[::-1] for f in SEALS[1]])
# The brake, behind the spokes, as parts of their own (blender/brakes.py): 'disc', which the game spins with the
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). As it comes a plain 276 mm disc and a
# small grey caliper; with Fyrkolvsok ('calipers', src/career/career.ts) a 316 mm one, slotted and drilled, and a
# longer red caliper. DEEP is given with the wheel's rim. The caliper is ahead of the front axle, as on the photographs
# and near the source's lump.
BRAKE = lay_brakes(put, blender, WHEEL, DEEP, 0.138, 0.158, 15, 'calipers')

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'wipers', 'exhaust', 'wheel', 'body_bonnet'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('exhaust', (*EXHAUST, -2.10))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'wipers', 'mirror_L', 'mirror_R', 'wing', 'plate_front', 'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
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
place_brakes(blender, BRAKE, WHEEL, bpy.data.objects['wheel'])
# The spline deck extends to the quarter seams. Its shoulders replace the cast fairings so
# the game draws no panel lines across the hatch when the low wing comes off.
parts_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts')
# The garnish and road wiper are fixed panels in car coordinates. Loose trim
# variants use the original part's pivot for damage and detachment.
for name in ('body_garnish', 'body_garnish@rally', 'body_rear_wiper@road', 'body_scoop@road', 'body_scoop@rally'):
    collection('Export').objects.link(bpy.data.objects.new(name, bpy.data.meshes.new(name)))
for name in ('wing', 'taillight_L', 'taillight_R'):
    original = bpy.data.objects[name]
    variant = original.copy()
    variant.name = name + '@rally'
    variant.data = original.data.copy()
    collection('Export').objects.link(variant)
delivered(parts_dir)
if os.path.isfile(os.path.join(parts_dir, 'body_bootlid.blend')):
    for side in ('L', 'R'):
        bpy.data.objects.remove(bpy.data.objects['body_fairing_' + side], do_unlink=True)
# The delivered lamps keep the cast lamps' origin, 2 m in front of them: the game scales a lamp's socket about it.
for name in ('taillight_L', 'taillight_R', 'taillight_L@rally', 'taillight_R@rally'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    middle = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-middle))
    part.location += middle
shown = reference(source)
finish('body_screen', 'body_floor')


def pillar_feet():
    """Fit the common road and rally A-posts to the turned edges of the doors and wings."""
    shell = bpy.data.objects['body_shell'].data
    screen = bpy.data.objects['body_screen'].data
    for side, suffix, post, lip, glass, seal in ((1, 'L', 53, 254, 38, 258), (-1, 'R', 351, 534, 133, 314)):
        def point(x, d, h):
            return Vector((side*x, -d, h)) / 1000

        door = bpy.data.objects['body_door_'+suffix].data
        edge = door.vertices
        skin = shell.vertices
        # The lower painted edge curves into the door shut line above the mirror base.
        for i, p in enumerate(((769, 433, 421), (771, 440, 415), (772, 446, 411), (771, 452, 408))):
            skin[post+1+i].co = point(*p)
        skin[lip-1].co = edge[437].co
        skin[lip].co = edge[436].co
        for i, t in enumerate((.34, .68, 1.)):
            skin[lip+1+i].co = edge[436].co.lerp(edge[435].co, t)

        # End the rubber on the glass side of the painted crease.
        for i, p in enumerate(((728, 495, 405), (725, 497, 410), (717, 502, 407), (713, 504, 402))):
            screen.vertices[seal+i].co = point(*p)
        wing = bpy.data.objects['body_wing_'+suffix].data.vertices
        skin[lip+10].co = wing[506].co
        skin[lip+11].co = screen.vertices[glass-3].co
        for i, t in enumerate((.5, .8)):
            screen.vertices[glass-2+i].co = skin[lip+11].co.lerp(skin[lip+12].co, t)
        screen.vertices[glass].co = skin[lip+12].co
        screen.vertices[glass+1].co = skin[lip+13].co
    screen.update()
    shell.update()


pillar_feet()

bpy.ops.wm.save_as_mainfile(filepath=args[1])
if GAME:  # the car's own file: without the source, which stays out of the repository
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    fit_handles('hoshi4wd')
    fit_mirrors('hoshi4wd')
    fit_repeaters('hoshi4wd')
    fit_filler('hoshi4wd')
    fit_front_wipers('hoshi4wd')
    fit_antennas('hoshi4wd')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
