"""
Builds the Sora 2.0 Turbo as cast panels from its high-resolution source, into a new file: the whole car. Every
panel of the body, the glass, the rear bumper and the lamps are cast from the source along measured seams
(see blender/cast.py for the method, and blender/ljung1600/cast_body.py, the recipe this one is written after);
the front bumper with the grille's frame is a model of its own, swept to the same seams; the small details, the
wing, the mirrors, the wheel and the underside are plain or sectioned shapes laid on or hung under them, at the end
of this file.

    blender -b --factory-startup -P blender/soraTurbo/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/soraTurbo/soraTurbo.blend source.blend 2.2993 0 0.1809 0.2007 set

The last line sets the frame by hand (`set`): this source (2026-12-07) is a new one, with other proportions than the
model it replaced, so nothing could be fitted. The scale gives the wheelbase the game has, 2.525 m; the shift puts
the front axle at z = 1.083, the tyres' lower edge at y = -0.4855 and the car's middle on x = 0. Measured that way
(blender/cast_wheel.py) the source's wheels have their middles at (0.7525, -0.157, 1.084) and
(0.7525, -0.159, -1.440). The body's box and shape in src/physics/params.ts and src/render/bodies/soraTurbo.ts
follow the model; the wheels' size and track follow the car it is modelled on (see the wheel below).

Beside it lies <source>-bumper.blend, the front bumper's own model as it came (see front_bumper()).

In parts/, next to this script, lie the parts that were worked over from this recipe's own. They take the places of
the recipe's own at the end. To change one, work on that file; what is changed here in those parts does not show.

- the front bumper: a rounder bar under the headlamps, a level lip with its line, painted edges in the brake ducts;
- the bonnet, which runs in one piece down to the lamps and the grille;
- the wing, whose low spoiler has one unbroken front edge and the high brake lamp sunk into its rear;
- the rear bumper: a crease round it, a deeper recess for the number plate and a cut-out over the tail pipe;
- the boot lid: a smooth rear face with a faint crease between the lamps. Its top is this recipe's own, copied from the
  built car, as the one delivered was from before the wing's nose moved;
- the sides (front wings, doors, rear quarters): calmer surfaces and a crease from the front wheel to the rear one. Only
  the left side was worked over; the right is its mirror image, and both got their normals, with
  blender -b soraTurbo.blend -P blender/cast_shade.py -- <delivered> <dense> parts -0.01 0.08
  on the car as it was before them;
- the door mirrors: an oval housing on a foot of its own, which goes in to the plate in the corner of the door's window,
  and glass that fills the housing;
- the wheel: the same tyre round a rim with a narrow lip, a small hub and spokes that fork close to it. The six-sided
  nuts and the barrel behind the spokes were added to the one delivered, which had none.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. With a sheets folder, a map of what each of the larger panels' surfaces
leaves of the source is drawn there (blender/cast.py's fitted()). Check the result with blender/cast_check.py and
render it with blender/cast_review.py. To move a seam, change its points here and build again: both panels along
it follow.

With --game the car is also saved as soraTurbo.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The model it replaced was this recipe's cast of an earlier source, and
before that the first source's own mesh, converted and patched by scripts that are gone with it; both are in the
repository's history.

How the seams were found is said at each. Most are lines followed on lines across them, on both sides of the car,
in the view named (blender/seams.py's method, also in the unrolled views): grooves and brinks in the source's
height, and, where the height shows nothing (a shut line too shallow to follow, glass that lies flush, black
plastic, a lamp's lens), dark lines and edges in the source's own colours, its texture drawn as a map in the same
view. A few are PLACED and say so: lines this source does not have.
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
from rear_wipers import fit_rear_wiper  # noqa: E402
from front_wipers import fit_front_wipers  # noqa: E402
from fuel_fillers import fit_filler  # noqa: E402
from soraTurbo.bootlid import rebuild_bootlid  # noqa: E402
from soraTurbo.quarters import rebuild_quarters  # noqa: E402
from soraTurbo.rear_apron import rebuild_apron  # noqa: E402
from soraTurbo.rear_bumper import rebuild_bumper  # noqa: E402
from soraTurbo.spoiler import rebuild_spoiler  # noqa: E402
from soraTurbo.wings import rebuild_wings, fit_pillar_feet  # noqa: E402
from soraTurbo.polish import polish  # noqa: E402
from soraTurbo.finishing import finish as finish_trim  # noqa: E402
from soraTurbo.front_bumper import rebuild_front_bumper, rebuild_indicators  # noqa: E402
from soraTurbo.taillights import fair_corners, rebuild_taillights  # noqa: E402
from cast import (Source, banded, box, built, collection, crossing, joined, laid, met, panel,  # noqa: E402
                  reference, rested, rod, seam, sheet, skinned, solid, sunk, turned)
from cast_lamp import outline, together, unit  # noqa: E402
from cast_part import closed, delivered, lower_edge  # noqa: E402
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
REAR_TOP_VIEW = ('tilt', 45, 60)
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
    # The door's front shut line, a dark line in the source's colours over a groove 0.5-2 mm deep, followed from
    # the door's lower corner up to the foot of the A-pillar. Under the corner it is PLACED, straight down to the gap
    # over the skirt, where it starts: there the wing and the strip under the door are one surface on the source.
    'door_front': ('side', [(0.6225, -0.2388), (0.6225, -0.211), (0.6245, -0.205), (0.629, -0.19), (0.6282, -0.1781),
                            (0.6313, -0.1586), (0.6356, -0.1393), (0.6389, -0.1198), (0.6424, -0.1004),
                            (0.6437, -0.0806), (0.6456, -0.061), (0.6478, -0.0414), (0.6486, -0.0216),
                            (0.6513, -0.002), (0.6511, 0.0176), (0.652, 0.0373), (0.6523, 0.0571), (0.6519, 0.0768),
                            (0.6509, 0.0966), (0.6503, 0.1162), (0.6492, 0.1358), (0.6472, 0.1552), (0.6453, 0.1749),
                            (0.643, 0.1945), (0.64, 0.214), (0.637, 0.2335), (0.6329, 0.2529), (0.6293, 0.2722),
                            (0.6239, 0.291), (0.6189, 0.3101), (0.6128, 0.3289), (0.6069, 0.3478), (0.6002, 0.3662),
                            (0.5925, 0.3844), (0.5856, 0.4029), (0.5773, 0.4209)]),
    # The door's rear shut line, the same kind of line, from the door's lower corner, where it sweeps forwards, up
    # to the belt. The first point runs it on past the corner.
    'door_rear': ('side', [(-0.575, -0.215), (-0.585, -0.2125), (-0.6, -0.2085), (-0.618, -0.204), (-0.638, -0.194),
                           (-0.651, -0.182), (-0.6575, -0.1722), (-0.6662, -0.1542), (-0.6714, -0.1352),
                           (-0.6772, -0.1161), (-0.6817, -0.0968), (-0.6861, -0.0774), (-0.6896, -0.0578),
                           (-0.6921, -0.0381), (-0.6957, -0.0186), (-0.6981, 0.0012), (-0.7001, 0.0209),
                           (-0.7012, 0.0408), (-0.7038, 0.0605), (-0.7048, 0.0804), (-0.7063, 0.1002),
                           (-0.7068, 0.12), (-0.707, 0.1399), (-0.7075, 0.1597), (-0.7078, 0.1796), (-0.7073, 0.1995),
                           (-0.7073, 0.2194), (-0.706, 0.2392), (-0.7046, 0.259), (-0.7026, 0.2788),
                           (-0.7007, 0.2986), (-0.698, 0.3184), (-0.6936, 0.3379), (-0.6882, 0.3571),
                           (-0.6818, 0.3761), (-0.6743, 0.3947), (-0.6644, 0.412), (-0.6537, 0.4288),
                           (-0.6486, 0.4481)]),
    # The door's lower shut line, a groove 0.5-2 mm deep, between its corners; run on at both ends.
    'door_low': ('side', [(-0.62, -0.2111), (-0.5869, -0.2111), (-0.4865, -0.212), (-0.3861, -0.2125),
                          (-0.2856, -0.2131), (-0.1852, -0.2136), (-0.0847, -0.2137), (0.0157, -0.2145),
                          (0.1162, -0.2135), (0.2167, -0.214), (0.3171, -0.2136), (0.4176, -0.2138), (0.518, -0.2128),
                          (0.58, -0.2115), (0.64, -0.211)]),
    # The gap over the side skirt, a groove 4-6 mm deep that the source's colours do not show, 2 cm under the door:
    # from the rear arch to the front one, in three: under the quarter panel, under the painted strip the door closes
    # on, and under the wing. (As one line it did not cross the door's shut lines in the wing's and the quarter panel's
    # views: the skirt under it stands further out than the panels over it.) It starts and ends on the arches' lips: a
    # seam's height is the source's, and inside an arch that is the tyre.
    'sill_quarter': ('side', [(-1.087, -0.2283), (-1.0507, -0.229), (-1.0014, -0.2301), (-0.9521, -0.2321),
                              (-0.9028, -0.2337), (-0.8535, -0.2348), (-0.8041, -0.235), (-0.7548, -0.2351),
                              (-0.7055, -0.2347), (-0.6561, -0.2349), (-0.632, -0.2352)]),
    'sill': ('side', [(-0.632, -0.2352), (-0.6068, -0.2355), (-0.5575, -0.2356), (-0.5082, -0.2352),
                      (-0.4588, -0.2352), (-0.4095, -0.2353), (-0.3602, -0.2354), (-0.3108, -0.236),
                      (-0.2615, -0.2366), (-0.2122, -0.2366), (-0.1629, -0.2367), (-0.1135, -0.2368),
                      (-0.0642, -0.2369), (-0.0149, -0.237), (0.0345, -0.2375), (0.0838, -0.2375), (0.1331, -0.2375),
                      (0.1824, -0.2375), (0.2318, -0.238), (0.2811, -0.238), (0.3304, -0.238), (0.3798, -0.238),
                      (0.4291, -0.2385), (0.4784, -0.239), (0.5277, -0.2395), (0.5771, -0.2394), (0.6225, -0.2388)]),
    'sill_wing': ('side', [(0.6225, -0.2388), (0.6264, -0.2387), (0.6757, -0.2379), (0.706, -0.2395)]),
    # Where the strip under the door ends against the quarter panel. PLACED: the source has them in one surface.
    'sill_rear': ('side', [(-0.632, -0.2352), (-0.632, -0.18)]),
    # The belt: the paint's upper edge under the door's window, where the black band round the glass starts, read
    # off the source's colours (the first change from dark to light going down). The glass lies nearly flush, 6 mm in.
    # Under the mirror's foot (z 0.30 to 0.45) it is not seen and runs on straight.
    'belt': ('side', [(-0.7, 0.4065), (-0.66, 0.4082), (-0.62, 0.4079), (-0.58, 0.4077), (-0.54, 0.4064),
                      (-0.5, 0.4061), (-0.46, 0.4048), (-0.42, 0.4035), (-0.38, 0.4038), (-0.34, 0.403),
                      (-0.3, 0.4022), (-0.26, 0.4014), (-0.22, 0.4016), (-0.18, 0.4004), (-0.14, 0.3991),
                      (-0.1, 0.3983), (-0.06, 0.398), (-0.02, 0.3972), (0.02, 0.396), (0.06, 0.3947), (0.1, 0.3944),
                      (0.1399, 0.3931), (0.1799, 0.3923), (0.2199, 0.3916), (0.2599, 0.3893), (0.2999, 0.389),
                      (0.45, 0.383), (0.4879, 0.3814), (0.5258, 0.3809), (0.5639, 0.3808), (0.61, 0.3805)]),
    # The door's window with the black band round its glass, all round: the paint's edge along the belt, up the
    # A-pillar (behind the mirror it runs on straight) and back under the roof, and down the front edge of the black post
    # between the two side windows. Read off the source's colours with the window on the line's left all the way, so
    # that it is the paint's edge everywhere and never the glass's own inside the band.
    'door_glass': ('side', [(-0.6497, 0.4082), (-0.62, 0.4079), (-0.58, 0.4077), (-0.54, 0.4064), (-0.5, 0.4061),
                            (-0.46, 0.4048), (-0.42, 0.4035), (-0.38, 0.4038), (-0.34, 0.403), (-0.3, 0.4022),
                            (-0.26, 0.4014), (-0.22, 0.4016), (-0.18, 0.4004), (-0.14, 0.3991), (-0.1, 0.3983),
                            (-0.06, 0.398), (-0.02, 0.3972), (0.02, 0.396), (0.06, 0.3947), (0.1, 0.3944),
                            (0.1399, 0.3931), (0.1799, 0.3923), (0.2199, 0.3916), (0.2599, 0.3893), (0.2999, 0.389),
                            (0.45, 0.383), (0.4879, 0.3814), (0.5258, 0.3809), (0.5639, 0.3808), (0.596, 0.3808),
                            (0.596, 0.408), (0.5779, 0.4197), (0.5616, 0.4297), (0.5456, 0.4402), (0.5301, 0.4516),
                            (0.5137, 0.4616), (0.498, 0.4725), (0.4823, 0.4834), (0.4672, 0.4951), (0.4517, 0.5064),
                            (0.3199, 0.5965), (0.2946, 0.6123), (0.2691, 0.6275), (0.2433, 0.6425), (0.2176, 0.6574),
                            (0.1917, 0.6722), (0.1654, 0.6861), (0.1392, 0.7002), (0.1128, 0.714), (0.0858, 0.7266),
                            (0.0589, 0.7394), (0.032, 0.7521), (0.0045, 0.7634), (-0.0233, 0.7743), (-0.0518, 0.7828),
                            (-0.0804, 0.7911), (-0.1092, 0.7985), (-0.1383, 0.8049), (-0.1676, 0.8102),
                            (-0.197, 0.8146), (-0.2265, 0.8191), (-0.256, 0.8227), (-0.2856, 0.826),
                            (-0.3152, 0.8295), (-0.3448, 0.8322), (-0.3745, 0.8343), (-0.4042, 0.8372),
                            (-0.4339, 0.8385), (-0.4636, 0.8404), (-0.4934, 0.8417), (-0.5231, 0.8431),
                            (-0.5529, 0.8447), (-0.5826, 0.8448), (-0.6002, 0.8449), (-0.6025, 0.8197),
                            (-0.606, 0.7812), (-0.6115, 0.7428), (-0.617, 0.7045), (-0.621, 0.666), (-0.626, 0.6276),
                            (-0.63, 0.5891), (-0.6345, 0.5507), (-0.6385, 0.5122), (-0.6425, 0.4737),
                            (-0.647, 0.4352), (-0.6497, 0.4082)], True),
    # The bonnet's shut line on the wing's top, a dark line in the source's colours, from the foot of the A-pillar
    # forwards to the headlamp.
    'bonnet_side': ('top', [(0.6919, 0.5979), (0.6969, 0.6586), (0.7111, 0.7166), (0.7117, 0.7772), (0.7122, 0.838),
                            (0.7122, 0.8988), (0.7118, 0.9595), (0.7132, 1.0203), (0.7122, 1.081), (0.7122, 1.1418),
                            (0.7121, 1.2026), (0.7104, 1.2633), (0.7096, 1.324), (0.7077, 1.3847), (0.7054, 1.4455),
                            (0.7029, 1.5062), (0.6999, 1.5668), (0.6961, 1.6275), (0.6912, 1.6882),
                            (0.6813, 1.7483)]),
    # The bonnet's rear edge against the black cowl: the change from paint to black in the source's colours. The
    # last point runs it on past the side's line.
    'bonnet_rear': ('top', [(0.0, 0.842), (0.0402, 0.8412), (0.0804, 0.8392), (0.1204, 0.8346), (0.1603, 0.8306),
                            (0.2002, 0.827), (0.24, 0.8216), (0.2797, 0.8166), (0.3192, 0.8098), (0.3581, 0.7992),
                            (0.3961, 0.7864), (0.4333, 0.7716), (0.4718, 0.7602), (0.51, 0.7482), (0.5482, 0.7359),
                            (0.5864, 0.7218), (0.6212, 0.7013), (0.6546, 0.6814), (0.689, 0.6607), (0.72, 0.645)]),
    # The bonnet's front edge, 4.5 mm behind its brink over the grille and the headlamp (the place the height
    # drops most, followed and moved back). The first point runs it on past the side's line.
    'bonnet_front': ('top', [(0.7, 1.716), (0.6401, 1.7416), (0.6044, 1.7587), (0.5689, 1.7756), (0.5324, 1.7904),
                             (0.4959, 1.8059), (0.46, 1.8228), (0.4255, 1.8416), (0.3887, 1.8553), (0.3523, 1.8702),
                             (0.3153, 1.8813), (0.2763, 1.8823), (0.2369, 1.8848), (0.1974, 1.8864), (0.158, 1.8884),
                             (0.1186, 1.8904), (0.0791, 1.8915), (0.0397, 1.8925), (0.0, 1.893)]),
    # The air scoop on the bonnet: a hoop over an open pit, with a slot in the bonnet under its front lip. Its
    # mouth: the brink of the lip (a drop of 6 cm to the bonnet) from the car's middle out, and round the front of the
    # fairing its end runs out in. Its side: the foot of that fairing's outer slope, back to the pit's rear end. From
    # there to the bonnet's rear edge the scoop's top runs level into the bonnet: the line behind it is PLACED, only so
    # that the scoop's top and the bonnet under its mouth can be two pieces, and both end on it with no rolled edge, so
    # that it does not show. Read off sections along and across the car.
    'scoop_mouth': ('top', [(-0.02, 1.18), (0.0, 1.18), (0.15, 1.18), (0.305, 1.18), (0.315, 1.193), (0.335, 1.198),
                            (0.355, 1.192), (0.375, 1.175), (0.388, 1.15), (0.392, 1.12)]),
    'scoop_side': ('top', [(0.335, 0.88), (0.337, 0.95), (0.348, 1.0), (0.372, 1.05), (0.388, 1.085), (0.392, 1.12)]),
    'scoop_back': ('top', [(0.335, 0.7), (0.335, 0.8), (0.335, 0.88)]),
    # The wing's front edge round the rear end of the headlamp, a dark line in the source's colours: from the
    # bumper's seam up the lamp's end and forwards along its upper edge to the bonnet's front corner.
    'wing_front': ('side', [(1.652, 0.065), (1.6503, 0.0745), (1.645, 0.094), (1.6385, 0.113), (1.6322, 0.1323),
                            (1.629, 0.1519), (1.6272, 0.1719), (1.63, 0.182), (1.6374, 0.1887), (1.6572, 0.1949),
                            (1.6775, 0.1995), (1.6982, 0.2018), (1.7192, 0.2028), (1.7403, 0.2013),
                            (1.7483, 0.2008)]),
    # The seam between the wing and the front bumper on the flank, a groove 1 mm deep, from the arch forwards to
    # the headlamp's lower rear corner. It starts on the arch's lip: a seam's height is the source's, and inside the
    # arch that is the tyre.
    'wing_bumper': ('side', [(1.3265, 0.0852), (1.3316, 0.083), (1.3521, 0.0829), (1.3727, 0.0838), (1.3933, 0.0838),
                             (1.4139, 0.0838), (1.4344, 0.0824), (1.4549, 0.0813), (1.4755, 0.0811), (1.4961, 0.0812),
                             (1.5167, 0.0806), (1.5373, 0.0805), (1.5579, 0.0799), (1.5785, 0.0804), (1.5991, 0.0801),
                             (1.6196, 0.0805), (1.6402, 0.0808), (1.66, 0.0805)]),
    # The wing's rear upper edge round the foot of the A-pillar, from the top of the door's shut line in to the
    # end of the windscreen: a faint line in the source's colours, read off a map of them from above within half a
    # centimetre. Both ends are run on.
    'pillar_foot': ('top', [(0.79, 0.594), (0.775, 0.6), (0.745, 0.6065), (0.7225, 0.619), (0.7025, 0.6325),
                            (0.685, 0.646)]),
    # The arches' openings: the crest of the lip round each, from blender/cast_wheel.py (the last place the source
    # steps out by over 25 mm along rays from the wheel's middle). From the bumper over the wheel and down to the
    # skirt. Each is in two at the bumper's seam: the wing's or quarter panel's part, and the bumper's below it,
    # which is run on straight down the bumper's end to its lower edge.
    'arch_front_low': ('side', [(1.449, -0.33), (1.449, -0.26), (1.449, -0.208), (1.444, -0.157), (1.434, -0.107),
                                (1.419, -0.061), (1.4, -0.016), (1.375, 0.025), (1.346, 0.063), (1.325, 0.0852)]),
    'arch_front': ('side', [(1.325, 0.0852), (1.313, 0.098), (1.275, 0.125), (1.233, 0.149), (1.189, 0.166),
                            (1.143, 0.176), (1.096, 0.18), (1.049, 0.18), (1.002, 0.173), (0.956, 0.161),
                            (0.911, 0.144), (0.867, 0.121), (0.83, 0.089), (0.798, 0.052), (0.772, 0.01),
                            (0.75, -0.035), (0.732, -0.082), (0.72, -0.131), (0.712, -0.183), (0.7115, -0.2395)]),
    'arch_rear_low': ('side', [(-1.652, 0.094), (-1.674, 0.067), (-1.703, 0.032), (-1.727, -0.006), (-1.748, -0.047),
                               (-1.764, -0.09), (-1.775, -0.136), (-1.781, -0.183), (-1.783, -0.24),
                               (-1.784, -0.31)]),
    'arch_rear': ('side', [(-1.652, 0.094), (-1.645, 0.103), (-1.603, 0.124), (-1.561, 0.14), (-1.518, 0.152),
                           (-1.474, 0.16), (-1.429, 0.163), (-1.384, 0.158), (-1.341, 0.147), (-1.297, 0.134),
                           (-1.255, 0.115), (-1.216, 0.089), (-1.184, 0.056), (-1.157, 0.018), (-1.137, -0.024),
                           (-1.121, -0.068), (-1.108, -0.112), (-1.099, -0.159), (-1.093, -0.208),
                           (-1.0925, -0.2285)]),
    # The windscreen's glass, from the middle of its upper edge out, round its upper corner and down its side to
    # the foot of the A-pillar. The upper edge is a groove 0.5 mm deep; the side shows only as the change from glass to
    # paint in the source's colours (the glass lies flush), read off a map of them from above. The corner between the
    # two, and the last four points, where the wiper crosses the line, are laid by hand on that map; the last runs it on.
    'screen_upper': ('top', [(0.0, 0.076), (0.0407, 0.0771), (0.0814, 0.0782), (0.1221, 0.0773), (0.1627, 0.0752),
                             (0.2034, 0.073), (0.2442, 0.0712), (0.2846, 0.0663), (0.3249, 0.0598), (0.3647, 0.051),
                             (0.4051, 0.0453), (0.4447, 0.0361), (0.485, 0.027), (0.512, 0.022), (0.528, 0.03),
                             (0.5397, 0.0476), (0.5507, 0.0859), (0.5621, 0.124), (0.5745, 0.1619), (0.586, 0.2),
                             (0.5977, 0.2381), (0.6095, 0.2761), (0.6216, 0.314), (0.6339, 0.3518), (0.6471, 0.3894),
                             (0.6589, 0.4275), (0.6697, 0.4658), (0.6797, 0.5043), (0.6875, 0.5434), (0.692, 0.5837),
                             (0.696, 0.6228), (0.699, 0.648)]),
    # The windscreen's lower edge. The source's colours do not show it: all is black from the glass to the bonnet,
    # and the wipers lie on it. Laid by hand on a map of the heights, within a centimetre.
    'screen_lower': ('top', [(0.0, 0.775), (0.15, 0.775), (0.25, 0.772), (0.35, 0.755), (0.45, 0.722), (0.55, 0.695),
                             (0.6, 0.68), (0.66, 0.645), (0.69, 0.61), (0.71, 0.585)]),
    # The A-pillar's outer edge beside the door's window, seen from above: the same line as the window's front
    # edge above, each of its points put on the source from the side (the source's colours seen from above do not
    # show it under the mirror). The first point runs it on past the pillar's foot.
    'pillar_edge': ('top', [(0.7495, 0.62), (0.7451, 0.607), (0.7408, 0.5939), (0.7355, 0.5779), (0.7315, 0.5616),
                            (0.7275, 0.5456), (0.7228, 0.5301), (0.7198, 0.5137), (0.7155, 0.498), (0.7112, 0.4823),
                            (0.7055, 0.4672), (0.7008, 0.4517), (0.6656, 0.3199), (0.6577, 0.2946)]),
    # The paint's edge over both side windows, where the roof starts: from the A-pillar back along the roof to
    # where the quarter window's edge turns down. Read off the source's colours, seen from the side.
    'cant_rail': ('side', [(0.2691, 0.6275), (0.2433, 0.6425), (0.2176, 0.6574), (0.1917, 0.6722), (0.1654, 0.6861),
                           (0.1392, 0.7002), (0.1128, 0.714), (0.0858, 0.7266), (0.0589, 0.7394), (0.032, 0.7521),
                           (0.0045, 0.7634), (-0.0233, 0.7743), (-0.0518, 0.7828), (-0.0804, 0.7911),
                           (-0.1092, 0.7985), (-0.1383, 0.8049), (-0.1676, 0.8102), (-0.197, 0.8146),
                           (-0.2265, 0.8191), (-0.256, 0.8227), (-0.2856, 0.826), (-0.3152, 0.8295),
                           (-0.3448, 0.8322), (-0.3745, 0.8343), (-0.4042, 0.8372), (-0.4339, 0.8385),
                           (-0.4636, 0.8404), (-0.4934, 0.8417), (-0.5231, 0.8431), (-0.5529, 0.8447),
                           (-0.5826, 0.8448), (-0.6124, 0.845), (-0.6422, 0.8455), (-0.6719, 0.8458),
                           (-0.7017, 0.8451), (-0.7315, 0.8451), (-0.7613, 0.845), (-0.791, 0.8437),
                           (-0.8208, 0.8429), (-0.8505, 0.8416), (-0.8802, 0.8397), (-0.9099, 0.8373),
                           (-0.9395, 0.8341), (-0.9689, 0.8296), (-0.9976, 0.8215), (-1.0255, 0.8113)]),
    # Where the roof ends over the C-pillar, from the quarter window to the rear screen's upper corner. PLACED,
    # not measured: the source has no seam there (the car's roof is joined to its sides along the rails).
    'cpillar_top': ('top', [(0.541, -1.0255), (0.522, -1.09), (0.505, -1.145), (0.497, -1.178)]),
    # The roof's rear edge over the rear screen, a groove 1-2 mm deep.
    'roof_rear': ('top', [(0.0, -1.251), (0.0401, -1.2505), (0.0795, -1.2498), (0.1188, -1.2487), (0.1582, -1.2471),
                          (0.1975, -1.244), (0.2366, -1.2398), (0.2756, -1.2341), (0.3143, -1.227), (0.3529, -1.219),
                          (0.391, -1.2091), (0.4282, -1.1961), (0.4651, -1.1823), (0.5025, -1.17)]),
    # The rear screen's side and lower edges: the change from glass to paint in the source's colours, seen from
    # above (the glass lies flush and the height shows nothing). The lower corner is laid by hand on that map.
    'rscreen_side': ('top', [(0.489, -1.1291), (0.4968, -1.167), (0.5119, -1.2028), (0.5201, -1.2407),
                             (0.5301, -1.2781), (0.54, -1.3156), (0.552, -1.3524), (0.5623, -1.3898),
                             (0.5732, -1.427), (0.5796, -1.4652), (0.591, -1.5023), (0.6013, -1.5396),
                             (0.6137, -1.5764), (0.62, -1.61), (0.622, -1.635)]),
    'rscreen_low': ('top', [(0.6258, -1.6345), (0.619, -1.652), (0.5983, -1.6742), (0.5619, -1.693),
                            (0.5236, -1.7075), (0.4848, -1.7209), (0.4456, -1.7327), (0.4061, -1.7436),
                            (0.3664, -1.7538), (0.3262, -1.7619), (0.2857, -1.7687), (0.2453, -1.7751),
                            (0.2046, -1.7797), (0.1639, -1.7824), (0.1229, -1.7821), (0.082, -1.7845),
                            (0.041, -1.785), (0.0, -1.7845)]),
    # The quarter window with the black band round its glass. Its lower edge is the paint's, the belt run on,
    # round the window's lower rear tip; its rear edge is the paint's up the slanted side to the roof. Both read off
    # the source's colours as the door's window is.
    'qbelt': ('side', [(-0.62, 0.4079), (-0.68, 0.4065), (-0.7187, 0.408), (-0.7575, 0.4085), (-0.7962, 0.4105),
                       (-0.835, 0.4123), (-0.8737, 0.4131), (-0.9125, 0.4139), (-0.9513, 0.4142), (-0.99, 0.4151),
                       (-1.0288, 0.4164), (-1.0675, 0.4167), (-1.1063, 0.419), (-1.145, 0.4203), (-1.1838, 0.4206),
                       (-1.2225, 0.4218), (-1.2613, 0.4234), (-1.3, 0.4255), (-1.3093, 0.4262), (-1.321, 0.4266),
                       (-1.3327, 0.428), (-1.3441, 0.4294), (-1.3553, 0.4323), (-1.3656, 0.4376), (-1.374, 0.446)]),
    'qglass_rear': ('side', [(-1.374, 0.446), (-1.3803, 0.4662), (-1.3789, 0.4745), (-1.3747, 0.486),
                             (-1.3691, 0.4971), (-1.3623, 0.5072), (-1.3555, 0.5173), (-1.3483, 0.5272),
                             (-1.34, 0.5362), (-1.3382, 0.5386), (-1.3188, 0.5611), (-1.2988, 0.5832),
                             (-1.2779, 0.6044), (-1.2569, 0.6256), (-1.2351, 0.6459), (-1.2136, 0.6664),
                             (-1.1905, 0.6852), (-1.1691, 0.706), (-1.1467, 0.7255), (-1.1239, 0.7447),
                             (-1.1009, 0.7636), (-1.0767, 0.7809), (-1.0518, 0.7973), (-1.0255, 0.8113)]),
    'quarter_glass': ('side', [(-0.7187, 0.408), (-0.7575, 0.4085), (-0.7962, 0.4105), (-0.835, 0.4123),
                               (-0.8737, 0.4131), (-0.9125, 0.4139), (-0.9513, 0.4142), (-0.99, 0.4151),
                               (-1.0288, 0.4164), (-1.0675, 0.4167), (-1.1063, 0.419), (-1.145, 0.4203),
                               (-1.1838, 0.4206), (-1.2225, 0.4218), (-1.2613, 0.4234), (-1.3, 0.4255),
                               (-1.3093, 0.4262), (-1.321, 0.4266), (-1.3327, 0.428), (-1.3441, 0.4294),
                               (-1.3553, 0.4323), (-1.3656, 0.4376), (-1.374, 0.446), (-1.3803, 0.4662),
                               (-1.3789, 0.4745), (-1.3747, 0.486), (-1.3691, 0.4971), (-1.3623, 0.5072),
                               (-1.3555, 0.5173), (-1.3483, 0.5272), (-1.34, 0.5362), (-1.3382, 0.5386),
                               (-1.3188, 0.5611), (-1.2988, 0.5832), (-1.2779, 0.6044), (-1.2569, 0.6256),
                               (-1.2351, 0.6459), (-1.2136, 0.6664), (-1.1905, 0.6852), (-1.1691, 0.706),
                               (-1.1467, 0.7255), (-1.1239, 0.7447), (-1.1009, 0.7636), (-1.0767, 0.7809),
                               (-1.0518, 0.7973), (-1.0255, 0.8113), (-0.9976, 0.8215), (-0.9689, 0.8296),
                               (-0.9395, 0.8341), (-0.9099, 0.8373), (-0.8802, 0.8397), (-0.8505, 0.8416),
                               (-0.8208, 0.8429), (-0.791, 0.8437), (-0.7613, 0.845), (-0.7315, 0.8451),
                               (-0.7017, 0.8451), (-0.6719, 0.8458), (-0.637, 0.8455), (-0.6395, 0.8202),
                               (-0.644, 0.7818), (-0.6485, 0.7433), (-0.653, 0.7049), (-0.6575, 0.6664),
                               (-0.6625, 0.628), (-0.6665, 0.5895), (-0.6705, 0.551), (-0.6745, 0.5125),
                               (-0.6785, 0.474), (-0.68, 0.4353), (-0.6815, 0.4066)], True),
    # The boot lid's side seam on the rear deck, a dark line in the source's colours, from the rear screen's lower
    # corner back to where the wing's leg starts; and on from there along the inside of that leg, which stands on the
    # quarter panel's shoulder, to the rear corner. Beside the leg it is read off sections across the car.
    'boot_side': ('top', [(0.6258, -1.6345), (0.6259, -1.6739), (0.6269, -1.7133), (0.6266, -1.7527),
                          (0.6263, -1.7921), (0.6258, -1.838)]),
    'slab_side': ('top', [(0.6258, -1.838), (0.624, -1.9), (0.622, -2.0), (0.62, -2.1), (0.618, -2.174)]),
    # The front edge of the low spoiler that lies on the boot lid under the wing: the top of a step of 15 to 40 mm
    # up from the lid, from inside the toe of the wing's leg in to the car's middle, where the spoiler starts 10 cm further back. Read
    # off heights seen from above, every centimetre.
    'slab_front': ('top', [(0.632, -1.845), (0.6258, -1.838), (0.53, -1.838), (0.52, -1.848), (0.24, -1.849),
                           (0.215, -1.858), (0.206, -1.868), (0.201, -1.898), (0.186, -1.912), (0.15, -1.931),
                           (0.12, -1.941), (0.06, -1.943), (0.03, -1.951), (0.0, -1.951), (-0.02, -1.951)]),
    # Where the lid ends under that spoiler: the same line 2 cm further in under the spoiler's nose.
    'slab_under': ('top', [(0.6258, -1.858), (0.53, -1.858), (0.52, -1.868), (0.24, -1.869), (0.228, -1.872),
                           (0.222, -1.88), (0.219, -1.905), (0.2, -1.925), (0.15, -1.951), (0.12, -1.961),
                           (0.06, -1.963), (0.03, -1.971), (0.0, -1.971), (-0.02, -1.971)]),
    # Its rear edge:
    # the nose of a lip that overhangs the lid's rear face by 4 to 6 cm, from inside the heel of the wing's leg, which it
    # turns into, in to the car's middle. Read off sections along the car.
    'slab_rear': ('top', [(0.64, -2.152), (0.618, -2.174), (0.6, -2.18), (0.55, -2.192), (0.3, -2.236), (0.0, -2.25),
                          (-0.02, -2.25)]),
    # Where the boot lid's rear face starts under that lip's overhang, seen from behind, car (x, y): the crease
    # between the face and the lip's underside, 5 to 6 cm under the lip's top.
    'lid_fold': ('rear', [(-0.02, 0.4925), (0.0, 0.4925), (0.15, 0.489), (0.3, 0.4825), (0.45, 0.4765),
                          (0.55, 0.4725), (0.62, 0.466), (0.66, 0.462)]),
    # The boot lid's side edge down the rear corner, from the lip's nose to the tail lamp's upper edge, and its edge down the lamp's
    # inner end and on down to the bumper: dark lines in the source's colours, in the rear end's view. The inner end's
    # upper half is laid by hand on a map of them.
    'boot_rear_side': (REAR_VIEW, [(0.5865, 0.526), (0.5986, 0.4807), (0.5951, 0.4606), (0.5901, 0.4409),
                                   (0.5851, 0.4211), (0.5808, 0.4013), (0.577, 0.3813), (0.5741, 0.3609),
                                   (0.572, 0.3405), (0.569, 0.3204)]),
    'lamp_inner': (REAR_VIEW, [(0.47, 0.336), (0.458, 0.3265), (0.44, 0.313), (0.425, 0.297), (0.413, 0.275),
                               (0.406, 0.245), (0.4019, 0.2119), (0.3975, 0.1926), (0.3927, 0.1734), (0.3875, 0.1649),
                               (0.3865, 0.1499), (0.3845, 0.135), (0.382, 0.1201), (0.38, 0.104)]),
    # The tail lamp's lens, read off the source's colours: its upper edge from its inner end out, round the corner
    # and down its rounded end on the flank to its lower outer corner; its lower edge out to there; and the line across
    # it between the red part and the clear one below, which turns down to the lower edge near the corner.
    'lamp_top': (REAR_VIEW, [(0.44, 0.3215), (0.4594, 0.3262), (0.4794, 0.3289), (0.5196, 0.3288), (0.5598, 0.3288),
                             (0.5998, 0.327), (0.6399, 0.3255), (0.66, 0.3225), (0.6795, 0.3176), (0.6989, 0.3124),
                             (0.7175, 0.3043), (0.7248, 0.2959), (0.7404, 0.281), (0.7572, 0.2689), (0.7617, 0.2478),
                             (0.767, 0.2274), (0.7751, 0.2071), (0.776, 0.1855), (0.7744, 0.1644), (0.772, 0.154)]),
    'lamp_low': (REAR_VIEW, [(0.36, 0.1655), (0.39, 0.1655), (0.45, 0.1665), (0.51, 0.166), (0.575, 0.1645),
                             (0.64, 0.1645), (0.7, 0.1655), (0.728, 0.161), (0.75, 0.1595), (0.79, 0.159)]),
    'lamp_across': (REAR_VIEW, [(0.39, 0.222), (0.4095, 0.222), (0.4486, 0.223), (0.5071, 0.222), (0.5462, 0.223),
                                (0.5852, 0.2215), (0.6243, 0.221), (0.6438, 0.221), (0.6628, 0.2189),
                                (0.6809, 0.2126), (0.7025, 0.205), (0.7177, 0.1868), (0.722, 0.1654),
                                (0.7225, 0.152)]),
    # Where the rear bumper's face ends and its upper face starts, under the brink: PLACED, as the front one's.
    # With it the line down the corner where its upper face ends on the flank, PLACED too.
    'rear_crest': (REAR_VIEW, [(-0.02, 0.06), (0.0, 0.06), (0.3, 0.06), (0.6, 0.06), (0.75, 0.06), (0.82, 0.06)]),
    'rear_crest_end': (REAR_VIEW, [(0.8, 0.125), (0.8, 0.09), (0.8, 0.045)]),
    # The recess for the number plate in the rear bumper, 7 cm deep with a flat floor: its upper edge and its side,
    # which runs down to the bumper's lower edge (the recess is open below). Read off sections; sharp corners. The
    # last point runs it on.
    'plate_recess': (REAR_VIEW, [(-0.02, 0.006), (0.0, 0.006), (0.315, 0.006), (0.315, -0.23)], True),
    # The rear bumper's upper edge: the foot of its upper face against the boot lid and, from the tail lamp's
    # inner end out, the painted strip under the lamp, which is the quarter panel's; and on round the corner as the
    # groove between the quarter panel and the bumper on the flank, to the arch's lip. A dark line in the source's
    # colours.
    'rear_bumper_top': (REAR_VIEW, [(-0.02, 0.111), (0.0, 0.111), (0.19, 0.1105), (0.36, 0.11), (0.44, 0.1085),
                                    (0.63, 0.1085), (0.71, 0.1073), (0.79, 0.1058), (0.87, 0.1037), (0.944, 0.1003),
                                    (1.02, 0.098), (1.06, 0.0959), (1.0835, 0.0945)]),
    # The front bumper's upper edge: the brink under the grille from the car's middle out, and on along the lower
    # edge of the headlamp's lens (the change from paint to lens in the source's colours) round to the lamp's outer
    # corner, where the seam to the wing takes over.
    'bumper_brow': (FRONT_VIEW, [(-0.02, 0.085), (0.0, 0.085), (0.15, 0.085), (0.3, 0.085), (0.3637, 0.0837),
                                 (0.4037, 0.0832), (0.4429, 0.0853), (0.5021, 0.0845), (0.5615, 0.0855),
                                 (0.6208, 0.0858), (0.6802, 0.0858), (0.7397, 0.0868), (0.7793, 0.0861),
                                 (0.8192, 0.0854), (0.8588, 0.0875)]),
    # The front bumper's lower edge, the underside of its lip, followed as the place the height drops; it ends on
    # the arch's lip.
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.2915), (0.0, -0.2915), (0.3, -0.292), (0.45, -0.2928), (0.5154, -0.294),
                                (0.5746, -0.3022), (0.6336, -0.3119), (0.7, -0.32), (0.8, -0.326), (0.9, -0.329),
                                (1.05, -0.325)]),
    # The headlamp's lens all round, the change from lens to paint in the source's colours: along its lower edge,
    # up its outer end on the flank, back along its upper edge under the wing and the bonnet, and down its inner end
    # beside the grille. In two halves, as the source's lens is: the headlamp, and a clear corner lamp outside the line
    # down the lens, which is no upright line: it leans outwards towards its top, from 0.698 at the lower edge to 0.733 at the
    # upper (the source's texture, seen from six sides; the line had stood upright at 0.703). The corner lamp's outer end is
    # within half a centimetre.
    'lamp_main': (FRONT_VIEW, [(0.3637, 0.0837), (0.4037, 0.0832), (0.4429, 0.0853), (0.5021, 0.0845),
                               (0.5615, 0.0855), (0.6208, 0.0858), (0.6802, 0.0858), (0.698, 0.0858), (0.733, 0.2005),
                               (0.68, 0.2005), (0.66, 0.1997), (0.64, 0.1988), (0.6195, 0.1979), (0.5992, 0.197),
                               (0.579, 0.1956), (0.5588, 0.1938), (0.5387, 0.1919), (0.5187, 0.1904),
                               (0.4987, 0.1884), (0.4788, 0.1863), (0.459, 0.183), (0.4391, 0.1796), (0.4193, 0.1759),
                               (0.402, 0.176), (0.3937, 0.1583), (0.3821, 0.1409), (0.3743, 0.1217), (0.3683, 0.102),
                               (0.3637, 0.0837)], True),
    'lamp_corner': (FRONT_VIEW, [(0.698, 0.0858), (0.74, 0.0868), (0.78, 0.0861), (0.82, 0.0856), (0.845, 0.0865),
                                 (0.86, 0.093), (0.868, 0.105), (0.873, 0.12), (0.875, 0.14), (0.875, 0.16),
                                 (0.872, 0.175), (0.864, 0.186), (0.8544, 0.1885), (0.8373, 0.1933), (0.8187, 0.1962),
                                 (0.7989, 0.1973), (0.7792, 0.1986), (0.7595, 0.2003), (0.733, 0.2005),
                                 (0.698, 0.0858)], True),
    # The headlamp's inner end, against the frame round the grille. Read off the source's colours and sections.
    'lamp_in': (FRONT_VIEW, [(0.36, 0.066), (0.3637, 0.0837), (0.3683, 0.102), (0.3743, 0.1217), (0.3821, 0.1409),
                             (0.3937, 0.1583), (0.402, 0.176), (0.407, 0.186)]),
    # The bonnet's lip over the headlamp: the bonnet's front edge above is on its brink, and under the brink the
    # bonnet folds 1 to 2 cm down the front to the lens. The lip's lower edge is the lens's upper edge (the lamps' own
    # points, run on at both ends), and its outer end the bonnet's corner, PLACED: from the lens up to where the
    # bonnet's front edge starts.
    'lamp_brow': (FRONT_VIEW, [(0.385, 0.1755), (0.402, 0.176), (0.4193, 0.1759), (0.4391, 0.1796), (0.459, 0.183),
                               (0.4788, 0.1863), (0.4987, 0.1884), (0.5187, 0.1904), (0.5387, 0.1919),
                               (0.5588, 0.1938), (0.579, 0.1956), (0.5992, 0.197), (0.6195, 0.1979), (0.64, 0.1988),
                               (0.66, 0.1997), (0.68, 0.2005), (0.703, 0.2005), (0.72, 0.2005), (0.7397, 0.1994),
                               (0.7595, 0.2003), (0.7792, 0.1986)]),
    'lip_end': (FRONT_VIEW, [(0.748, 0.19), (0.749, 0.2), (0.752, 0.212)]),
    # The rear bumper's lower edge: 2 mm over the brink of its face from the car's middle out to 0.50, where the
    # edge steps 7 cm down, and from there to the arch's lip the place its rolled underside ends. Read off the heights
    # on lines up the bumper, on the car's right: on its left the source has a cut-out for the tail pipe in the middle
    # part's edge.
    'rear_bumper_low': (REAR_VIEW, [(-0.02, -0.213), (0.0, -0.213), (0.3, -0.213), (0.47, -0.214), (0.485, -0.218),
                                    (0.495, -0.227), (0.501, -0.242), (0.503, -0.27), (0.506, -0.288),
                                    (0.52, -0.2905), (0.55, -0.291), (0.65, -0.2915), (0.75, -0.2925), (0.85, -0.294),
                                    (0.95, -0.295), (1.0, -0.295)]),
    # The side skirt: its upper edge, the same gap as 'sill' run on to the skirt's own ends, which reach 7 mm past
    # the arches' lips; its ends; and its lower edge, 5 mm above the body's (it rolls in under the car).
    'skirt_top': ('side', [(-1.105, -0.228), (-1.0507, -0.229), (-1.0014, -0.2301), (-0.9521, -0.2321),
                           (-0.9028, -0.2337), (-0.8535, -0.2348), (-0.8041, -0.235), (-0.7548, -0.2351),
                           (-0.7055, -0.2347), (-0.6561, -0.2349), (-0.6068, -0.2355), (-0.5575, -0.2356),
                           (-0.5082, -0.2352), (-0.4588, -0.2352), (-0.4095, -0.2353), (-0.3602, -0.2354),
                           (-0.3108, -0.236), (-0.2615, -0.2366), (-0.2122, -0.2366), (-0.1629, -0.2367),
                           (-0.1135, -0.2368), (-0.0642, -0.2369), (-0.0149, -0.237), (0.0345, -0.2375),
                           (0.0838, -0.2375), (0.1331, -0.2375), (0.1824, -0.2375), (0.2318, -0.238),
                           (0.2811, -0.238), (0.3304, -0.238), (0.3798, -0.238), (0.4291, -0.2385), (0.4784, -0.239),
                           (0.5277, -0.2395), (0.5771, -0.2394), (0.6264, -0.2387), (0.6757, -0.2379),
                           (0.725, -0.2405)]),
    # A line along the skirt's face 12 mm under that edge: where the skirt's level top, 3 cm wide and edge on from
    # the side, and the rounding at its outer edge end, and the face seen from the side starts.
    'skirt_brink': ('side', [(-1.105, -0.24), (-1.0507, -0.241), (-1.0014, -0.2421), (-0.9521, -0.2441),
                             (-0.9028, -0.2457), (-0.8535, -0.2468), (-0.8041, -0.247), (-0.7548, -0.2471),
                             (-0.7055, -0.2467), (-0.6561, -0.2469), (-0.6068, -0.2475), (-0.5575, -0.2476),
                             (-0.5082, -0.2472), (-0.4588, -0.2472), (-0.4095, -0.2473), (-0.3602, -0.2474),
                             (-0.3108, -0.248), (-0.2615, -0.2486), (-0.2122, -0.2486), (-0.1629, -0.2487),
                             (-0.1135, -0.2488), (-0.0642, -0.2489), (-0.0149, -0.249), (0.0345, -0.2495),
                             (0.0838, -0.2495), (0.1331, -0.2495), (0.1824, -0.2495), (0.2318, -0.25),
                             (0.2811, -0.25), (0.3304, -0.25), (0.3798, -0.25), (0.4291, -0.2505), (0.4784, -0.251),
                             (0.5277, -0.2515), (0.5771, -0.2514), (0.6264, -0.2507), (0.6757, -0.2499),
                             (0.725, -0.2525)]),
    'skirt_front': ('side', [(0.7195, -0.215), (0.7195, -0.27), (0.7195, -0.34)]),
    'skirt_rear': ('side', [(-1.1, -0.205), (-1.1, -0.27), (-1.1, -0.34)]),
    'skirt_low': ('side', [(-1.115, -0.32), (0.735, -0.32)]),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The door handle in its pocket, seen from the side.
    'handle': ('side', [(-0.64, 0.245), (-0.4, 0.245), (-0.4, 0.335), (-0.64, 0.335), (-0.64, 0.245)]),
    # The door mirror and the foot it stands on, in the front corner of the door's window.
    'mirror': ('side', [(0.25, 0.37), (0.61, 0.37), (0.61, 0.6), (0.25, 0.6), (0.25, 0.37)]),
    # The indicator repeater and the round marker on the wing.
    'repeater': ('side', [(0.69, 0.205), (0.81, 0.205), (0.81, 0.26), (0.69, 0.26), (0.69, 0.205)]),
    'marker': ('side', [(0.685, -0.01), (0.755, -0.01), (0.755, 0.05), (0.685, 0.05), (0.685, -0.01)]),
    # The scoop's pit, which its top is carried on over, and the slot under its lip, which the bonnet is: seen
    # from above (the car's left half).
    'scoop_pit': ('top', [(-0.01, 0.88), (0.33, 0.88), (0.33, 1.07), (-0.01, 1.07), (-0.01, 0.88)]),
    'scoop_slot': ('top', [(-0.01, 1.172), (0.315, 1.172), (0.315, 1.228), (-0.01, 1.228), (-0.01, 1.172)]),
    # The washer nozzle near the bonnet's rear corner, and the outline of the vent on either side of the bonnet.
    'nozzle': ('top', [(0.565, 0.74), (0.615, 0.74), (0.615, 0.815), (0.565, 0.815), (0.565, 0.74)]),
    'vent': ('top', [(0.36, 1.24), (0.62, 1.24), (0.62, 1.5), (0.36, 1.5), (0.36, 1.24)]),
    # The wipers along the windscreen's foot, seen from above.
    'wipers': ('top', [(-0.01, 0.6), (0.67, 0.6), (0.67, 0.7), (0.4, 0.8), (-0.01, 0.86), (-0.01, 0.6)]),
    # The foot of the wing's leg on the quarter panel's shoulder, seen from above: the quarter panel is carried on
    # under it.
    'wing_foot': ('top', [(0.6, -1.82), (0.74, -1.82), (0.74, -2.16), (0.6, -2.16), (0.6, -1.82)]),
    # The rear number plate stands in the recess in the bumper, which is cast without it.
    'rear_plate': (REAR_VIEW, [(-0.02, -0.21), (0.2, -0.21), (0.2, 0.0), (-0.02, 0.0), (-0.02, -0.21)]),
    # The low spoiler on the boot lid, from the foot of its front step back, seen from above: the lid is carried
    # on under its nose.
    'slab': ('top', [(0.66, -1.83), (0.53, -1.83), (0.52, -1.84), (0.24, -1.841), (0.213, -1.848), (0.198, -1.862),
                     (0.193, -1.895), (0.18, -1.905), (0.15, -1.923), (0.12, -1.933), (0.06, -1.935), (0.03, -1.943),
                     (-0.02, -1.943), (-0.02, -2.0), (0.66, -2.0), (0.66, -1.83)]),
    # The badge on the boot lid's rear face, which the source has on the car's left only: left off.
    'badge': ('rear', [(0.2, 0.15), (0.34, 0.15), (0.34, 0.24), (0.2, 0.24), (0.2, 0.15)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The same without the rear wing's blade and legs (every triangle wholly above y = 0.56 behind z = -1.80, and above
# y = 0.50 outside the boot lid's seam, where the legs stand on the quarter panels): what lies under them is cast
# and measured from this one.
deck = Source.__new__(Source)
deck.co = source.co
_wing = ((source.co[:, 2] > 0.56) | ((source.co[:, 2] > 0.50) & (np.abs(source.co[:, 0]) > 0.63))) \
    & (source.co[:, 1] > 1.80) & (np.abs(source.co[:, 0]) < 0.75)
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


class Whole(Even):
    """The same, but where the two sides differ by over a centimetre the higher one: the rear bumper without the
    cut-out the source has in its lower edge for the tail pipe, on the car's left only."""

    def mean_height(self, view, uv, side=1):
        h, other = self.height(view, uv, side), self.height(view, uv * [-1, 1], side)
        return np.where(np.abs(h - other) > 0.01, np.fmax(h, other), super().mean_height(view, uv, side))


class Under(Even):
    """The boot lid's own height where its low spoiler lies on it: the lid's 2 cm in front of the spoiler, at the same
    place across the car (the lid is level along the car there)."""

    def mean_height(self, view, uv, side=1):
        return super().mean_height(view, np.column_stack([uv[:, 0], np.full(len(uv), -1.82)]), side)


class Proud(Even):
    """A shut line's height beside its groove: the highest of the line's own and those 8 mm to either side of it."""

    def mean_height(self, view, uv, side=1):
        return np.nanmax([Even.mean_height(self, view, uv + [d, 0], side) for d in (-0.008, 0.0, 0.008)], axis=0)


# A seam's points follow it within a millimetre: at cast.py's half millimetre a third more of them were kept,
# for the source's own ripples, and each is triangles in two panels' rolled edges.
SEAM = 0.001
seams = {name: seam(deck, line[0], line[1], corners=len(line) > 2, tolerance=SEAM)
         for name, line in MEASURED.items()}
# The rear bumper's lower edge crosses the cut-out for the tail pipe, where the source has no edge on the left.
seams['rear_bumper_low'] = seam(Whole(deck), *MEASURED['rear_bumper_low'], tolerance=SEAM)
# The boot lid's edge under its spoiler has the lid's own height, not the spoiler's over it.
seams['slab_under'] = seam(Under(deck), *MEASURED['slab_under'], tolerance=SEAM)
# The door's rear shut line lies on the panels beside it, not in its own groove: the quarter panel is seen 40
# degrees from behind, where a line 7 mm under the panel lies 6 mm further back on it, and one saw through the
# shut line at the door's widest.
seams['door_rear'] = seam(Proud(deck), *MEASURED['door_rear'], tolerance=SEAM)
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
# and back along the middle to the scoop's mouth, under the mouth (carried on across the slot the source has there),
# round the fairing the scoop's end runs out in and on along the placed line behind it, where it has no edge. The
# vents are parts of their own later.
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', 'bonnet_front', [(0.0, 1.893), (0.0, 1.17)], 'scoop_mouth', '-scoop_side',
              ('-scoop_back', 0.0, 0.0)], mirror=True, without=['vent', 'nozzle', 'scoop_slot'], limit=700,
             picture=picture('bonnet'))
# The scoop, in the same part: its top from the bonnet's rear edge forwards to the lip over its mouth, where its
# edge goes 6 cm down in black: the mouth, as a dark opening. The source's scoop is a hoop with an open pit behind
# it; the top is carried on across the pit, as the scoop it is modelled on has it.
made += panel(source, seams, 'body_bonnet', 'paint', 'top',
              ['bonnet_rear', ('scoop_back', 0.0, 0.0), 'scoop_side', '~-scoop_mouth', [(0.0, 1.19), (0.0, 0.83)]],
              mirror=True, without=['scoop_pit'], sunk=0.06, limit=200)
# A door from its lower shut line to the belt, seen from the side, and its window in the same part: the door has no
# frame round its window. At the belt the door's paint ends against the black band round the glass.
made += panel(source, seams, 'body_door', 'paint', 'side', ['door_low', 'door_front', '~-belt', '-door_rear'],
              pair=True, without=['handle', 'mirror'], limit=800, picture=picture('door'))
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=160)
# A front wing, unrolled round an axis inside it: from the door's shut line round the foot of the A-pillar, along
# the bonnet's shut line to the headlamp, round the lamp's rear end, back along the bumper's seam and over the
# arch, whose lip it ends on with a black edge rolled in, and back along the gap over the skirt.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', '-wing_front', '-wing_bumper', '~arch_front', '-sill_wing'],
              pair=True, without=['repeater', 'marker'], sunk=0.02, limit=700, picture=picture('wing'))
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers.
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_upper', '-screen_lower', [(0.0, 0.455), (0.0, 0.825)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=300)
# The roof with the A-pillars and the rails over the side windows, seen from above: its left half, from the middle
# of its rear edge forwards to the windscreen, round the screen's corner and down its side to the pillar's foot,
# back up the pillar along the door's window and along both side windows, where its edge is the black band, and
# across the top of the C-pillar to the rear screen.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.261), (0.0, 0.086)], '~screen_upper', '-pillar_foot', '~pillar_edge', '~cant_rail',
               'cpillar_top', '-roof_rear'], mirror=True, tolerance=0.002, limit=900, picture=picture('roof'))
# The cowl between the bonnet and the windscreen, seen from above: black plastic, cast under the wipers, which
# lie differently on the car's two sides (the lower side is taken).
made += panel(source, seams, 'body_cowl', 'black', 'top',
              ['bonnet_rear', '-bonnet_side', '-screen_lower', [(0.0, 0.765), (0.0, 0.852)]], mirror=True, limit=400)
# The rear screen, seen from above, as the source has it: nothing lies on it.
made += panel(deck, seams, 'body_backlight', 'glass', 'top',
              ['roof_rear', 'rscreen_side', 'rscreen_low', [(0.0, -1.795), (0.0, -1.241)]], mirror=True, rolled=False,
              limit=240)
# A quarter panel: from the door's rear shut line back along the belt and up the quarter window's rear edge, over
# the C-pillar and down the rear screen's side, along the boot lid's seam to the rear corner and down it to the
# tail lamp, round the lamp and in under it, down to the bumper and round the corner along it to the arch, over the
# arch and along the gap over the skirt to where the strip under the door takes over. The quarter window is in the
# same part. The wing's leg stands on its shoulder, and it is carried on under the leg's foot.
made += panel(deck, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear', '~qbelt', '~qglass_rear', 'cpillar_top', '~rscreen_side', 'boot_side', 'slab_side',
               'boot_rear_side', 'lamp_top', '-lamp_low', 'lamp_inner', 'rear_bumper_top', '~arch_rear',
               'sill_quarter', 'sill_rear'], pair=True, without=['wing_foot'], sunk=0.015, limit=1100, picture=picture('quarter'))
made += panel(source, seams, 'body_quarter', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False, order=3,
              limit=100)
# The boot lid. Its top, seen from above, from the rear screen back to the step up onto the low spoiler under the
# wing, and 2 cm in under it: the source's spoiler is a piece of its own that lies on the lid, with a rounded nose,
# and is cast with the wing (further down, with the lid's top under it). (Cast as one with the lid, the step came
# out as lumps: it was no line of the mesh; and with the lid ending on the step's own line, it climbed the nose.)
# It ends there with a bare edge, which the lid's top under the spoiler goes on from: the worked-over wing's nose lies
# further back than this one, and leaves that line in sight.
made += panel(deck, seams, 'body_bootlid', 'paint', 'top',
              ['~-rscreen_low', 'boot_side', ('slab_under', 0.0, 0.0), [(0.0, -1.98), (0.0, -1.775)]], mirror=True, without=['slab'],
              limit=150)
# Its rear face, seen from behind, in the same part: from under the lip's overhang down between the tail lamps
# to the bumper, with a notch for each lamp.
made += panel(deck, seams, 'body_bootlid', 'paint', 'rear',
              ['lid_fold', 'boot_rear_side', '-lamp_top', 'lamp_inner', '-rear_bumper_top', [(0.0, 0.10), (0.0, 0.50)]],
              mirror=True, without=['badge'], limit=400)
# The tail lamps, unrolled round the rear corner: one part in three colours: red above and round the corner, as
# the source's lens has it, and clear below, where the photographs show the reversing lamp in the inner third and
# the indicator, behind a clear lens, in the rest. The line between those is PLACED off a photograph from behind.
split = [(0.50, 0.155), (0.50, 0.235)]
for colour, round_it in (('tail', ['lamp_across', 'lamp_low', '-lamp_top', 'lamp_inner']),
                         ('reverse', ['lamp_low', split, '-lamp_across', 'lamp_inner']),
                         ('tinted', ['lamp_low', '-lamp_across', split[::-1]])):
    made += panel(deck, seams, 'taillight', colour, REAR_VIEW, round_it, pair=True, rolled=False, joins=False,
                  limit=120)
# The bonnet's lip over each headlamp, in the bonnet's part: from the lens up over the crest to the seam the bonnet's
# top ends on, 4.5 mm behind the brink, and from the frame round the grille, which is the front bumper's (swept in
# below), out to the bonnet's corner. It ends on that seam with no rolled edge, and the top's is rolled in under it,
# so the two close without a seam's gap.
made += panel(Even(source), seams, 'body_bonnet', 'paint', FRONT_VIEW,
              ['lamp_brow', 'lip_end', ('bonnet_front', 0.0, 0.0), [(0.405, 0.215), (0.405, 0.165)]],
              two_sides=True, limit=60)
# The headlamps: each lens as the source has it, round the corner. One part in two colours: the headlamp's lens,
# which the game draws clear over what is laid inside it below ('lens'), and the corner lamp outside it, clear in the
# same way.
for colour, lens, limit in (('lens', 'lamp_main', 100), ('lens', 'lamp_corner', 60)):
    made += panel(source, seams, 'headlight', colour, FRONT_VIEW, [lens], pair=True, rolled=False, joins=False,
                  limit=limit)
# The rear bumper, unrolled round its corner: its left half, from the side of the plate's recess along its lower
# edge, which steps down outside the middle part, round to the arch, up the arch's lip, back along the quarter panel's seam and down the corner to where its
# face ends, back along that line and down the middle, and round the recess for the number plate, whose edge is a
# brink 6 cm deep. Painted. The source has a cut-out for the tail pipe in the lower edge on the car's left only:
# the bumper is one half mirrored, cast from the side that is whole there (Whole).
made += panel(Whole(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['rear_bumper_low', '~-arch_rear_low', '-rear_bumper_top', 'rear_crest_end', ('-rear_crest', 0.0, 0.0),
               [(0.0, 0.07), (0.0, 0.0)], ('plate_recess', 0.002, 0.06)], mirror=True, sunk=0.02, limit=700,
              picture=picture('bumper_rear'))
# The floor of the recess for the number plate, flat, down to the bumper's lower edge; and the bumper's upper
# face, seen from behind and above: from where the face ends over the crest and in to the foot of the boot lid
# and the quarter panels.
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              ['plate_recess', '-rear_bumper_low', [(0.0, -0.23), (0.0, 0.02)]], mirror=True,
              rolled=False, order=1, lowest=True, without=['rear_plate'], limit=40)
made += panel(Even(deck), seams, 'body_bumper_rear', 'paint', REAR_TOP_VIEW,
              ['rear_crest', '-rear_crest_end', '-rear_bumper_top', [(-1.132, -1.304), (-1.184, -1.411)]],
              mirror=True, limit=200)
# A side skirt, in two pieces that meet without a seam 12 mm down its face: its level top, 3 cm wide, from the gap
# over it out over the rounding, seen from the side and 30 degrees from above; and its face, seen from the side,
# down to 5 mm above the body's lower edge, between the arches. (Seen from the side alone its top was edge on and
# left out, and one saw through the car over the skirt; seen from above alone the face's lower half was.) The
# top runs 8 mm past the gap's own line, in under the strip's edge (the strip is seen from the side, where its 2 mm
# short of the gap are 8 mm across the car on a surface this level, and one saw through there), its face 2 mm in
# over its top (two edges on one line leaked points of light). The top ends 15 and 32 mm short of the skirt's own
# ends, where its seam turns in round the arches' lips, and the face's ends are rolled 3 cm in: the skirt's end
# faces, towards the wheels. With it, in the same part, the painted strip between that gap and the door's lower shut line: the sill the door
# closes on, from the wing to the quarter panel.
made += panel(source, seams, 'body_sill', 'paint', ('tilt', 30, 0),
              [('skirt_top', -0.008, 0.01), [(0.705, -0.58), (0.705, -0.69)], ('-skirt_brink', 0.0, 0.0),
               [(-1.068, -0.69), (-1.068, -0.58)]],
              pair=True, limit=80)
made += panel(source, seams, 'body_sill', 'paint', 'side',
              [('skirt_brink', -0.002, 0.0), ('skirt_front', 0.002, 0.03), '-skirt_low', ('-skirt_rear', 0.002, 0.03)],
              pair=True, limit=260)
made += panel(source, seams, 'body_sill', 'paint', 'side', ['sill', 'door_front', '-door_low', 'door_rear', '-sill_rear'],
              pair=True, limit=80)
joined(made)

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


# The rear wing, the game's loose part 'wing', in one piece as the source has it (the user, 2026-12-08: the part
# that lies on the boot lid must be one with the sides that stand up): the low spoiler on the boot lid, whose ends
# rise into the legs, the legs and the blade.
# The hoop, from the quarter panel's shoulder up its left leg, across the blade and down its right leg, is a skin
# over sections along it, each a loop of its own in a cut of the source: level cuts up the leg, cuts turned in
# steps round a line along the car through the hoop's inner corner, and upright cuts across the blade. All the cuts
# are parallel to the car's length, so each ring starts at its foremost point and they match. The lowest level cut
# is at FOOT, where the spoiler's top has turned 25 degrees up into the leg's inner side (lower, the leg is one
# with the spoiler in a cut), and the cuts are a centimetre apart up through that turn; the lowest is there once
# more 7 cm down, into the quarter panel.
CORNER, FAR = np.array([0.56, 0.64, 0.0]), ((0.45, 0.45, -2.35), (0.76, 0.82, -1.78))  # the left end only
FOOT = 0.53
hoop = [ring((0, y, 0), (0, 1, 0), *FAR, 24) for y in (FOOT, 0.54, 0.55, 0.57, 0.59)]
# The spoiler, seen from above with everything over it taken off the source, in the same part: from the car's
# middle out to the leg's own outline at FOOT, 1 mm inside it, so that the two surfaces meet on the one line where
# the source has them as one (ending at the lid's side seam it stopped 15 to 30 mm short of the leg, and looked
# loose from it). It starts on a brink over the lid, its edge 30 mm down, and its rear is a lip that overhangs the
# lid's rear face: there it ends on a brink too and its edge goes 60 mm straight down, to the height the rear face
# starts at under the overhang. (With the lip's underside cast from behind, the face dived into a slot the source
# has under the lip; with the edge 35 mm deep, one saw in under it from behind.)
bare = Source.__new__(Source)
bare.co = source.co
_over = (source.co[:, 2] > 0.56) & (source.co[:, 1] > 1.80) & (np.abs(source.co[:, 0]) < 0.75)
bare.tris = source.tris[~_over[source.tris].all(axis=1)]
bare.tree = BVHTree.FromPolygons(bare.co.tolist(), bare.tris.tolist())
foot = hoop[0]  # the hoop's own points: with a finer line the spoiler's edge stood proud of the leg's rounded toe
inner = foot[foot[:, 2].argmin():][::-1]  # the leg's inner side, from its toe back to its heel
inner = inner[np.argmax(inner[:, 0] < 0.612):np.argmax(inner[:, 2] < -2.14) + 1]  # between the spoiler's two edges
inner = inner + 0.001 * (foot.mean(axis=0) - inner) / np.linalg.norm(foot.mean(axis=0) - inner, axis=1)[:, None]
seams['wing_inner'] = blender(inner)  # a seam and not loose points, which a mirrored panel puts on the car's middle
panel(bare, seams, 'wing', 'paint', 'top',
      [('wing_inner', 0.0, 0.0), ('slab_rear', 0.002, 0.06), [(0.0, -2.26), (0.0, -1.94)],
       ('-slab_front', 0.002, 0.03)], mirror=True, joins=False, limit=450, picture=picture('spoiler'))
# The high brake lamp in the lip's rear face, as on the car (the user's photo, 2026-12-19; the source has none): a red
# strip across the middle 31 cm of the face, which is flat and upright there from y = 0.490 to 0.548, a third of the
# way down it. The game lights a loose part's 'tail' only under braking. One half laid and mirrored, so the wing stays
# its own mirror image.
points, faces, edges = laid(rested([bpy.data.objects['wing']]), 'rear', [(0.0, 0.518), (0.155, 0.518)], (-0.008, 0.008), 0.002)
put('wing', 'tail', points, faces, edges)
put('wing', 'tail', points * [-1, 1, 1], [f[::-1] for f in faces], edges)
# What is inside the headlamp (blender/cast_lamp.py), as in the user's photos of the car (2026-12-20): one wide
# reflector behind the clear lens, a round shield on its bulb a little out of the middle, and a black housing round
# it all. The left lamp's lens is measured as a plane fitted to its points (centre, normal, and the way along it,
# outwards), 337 mm along it and 123 mm across; the unit's rim stands 12 mm behind that plane, where the lens's rear
# edge is. The right lamp is the left's mirror image. 'lamp' is what is lit with the headlights.
LAMP_AT = np.array([0.5318, -1.8251, 0.141])
LAMP_AIM = np.array([0.318, -0.912, 0.259])
LAMP_ALONG = np.array([0.934, 0.348, 0.083])
LAMP_MIDDLE = LAMP_AT - 0.0135 * LAMP_ALONG  # the middle of the lens's extent along it, which is not its points' mean
LAMP_HALF = (0.1685, 0.0615)
# The lens's own outline (the seam it is cast along), which is no oval: a flat lower edge, an upper one that slopes up
# towards the divider, a straight outer end against the corner lamp and a slanted inner end with a rounded top corner.
LAMP_OUTLINE = outline(seams['lamp_main'], LAMP_MIDDLE, LAMP_AIM, (0, 0, 1))
# The corner lamp's own housing, in the same way. Its lens is the main lens's plane carried on and then curving away, so a
# plane is fitted to the lens's own points (the part of the left headlamp's mesh outside the divider), and the housing
# is built on it: its rim and wall behind the lens's farthest-back point, so that nothing of it stands out of the
# bodywork. A chrome bowl, and an amber bulb in the middle of it.
head = bpy.data.objects['headlight_L']
lens_points = np.array([head.matrix_world @ v.co for v in head.data.vertices])
lens_points = lens_points[(lens_points - LAMP_AT) @ LAMP_ALONG > 0.16]
CORNER_MID = lens_points.mean(axis=0)
CORNER_AIM = np.linalg.svd(lens_points - CORNER_MID)[2][2]
CORNER_AIM = CORNER_AIM if CORNER_AIM @ LAMP_AIM > 0 else -CORNER_AIM
CORNER_OUTLINE = outline(seams['lamp_corner'], CORNER_MID, CORNER_AIM, (0, 0, 1))
corner_depth = (lens_points - CORNER_MID) @ CORNER_AIM
back = corner_depth.min() - 0.003
corner = together(
    unit(CORNER_MID, CORNER_AIM, (0, 0, 1), None, [(1.0, back, 'black'), (1.0, back - 0.04, 'black'), (0.0, back - 0.04, 'black')],
         outline=CORNER_OUTLINE),
    unit(CORNER_MID, CORNER_AIM, (0, 0, 1), None,
         [(1.0, back, 'black'), (0.93, back, 'chrome'), (0.88, back - 0.006, 'chrome'), (0.45, back - 0.026, 'chrome'),
          (0.0, back - 0.03, 'chrome')], outline=CORNER_OUTLINE),
    unit(CORNER_MID, CORNER_AIM, (0, 0, 1), (0.012, 0.012),
         [(1.0, back - 0.026, 'amber'), (0.6, back - 0.018, 'amber'), (0.0, back - 0.014, 'amber')]),
)
lamp = together(
    # The housing: a wall back from the lens's rim and a floor. It is black, and the reflector stands in it.
    unit(LAMP_MIDDLE, LAMP_AIM, (0, 0, 1), LAMP_HALF, [(1.0, -0.012, 'black'), (1.0, -0.075, 'black'), (0.0, -0.075, 'black')],
         outline=LAMP_OUTLINE),
    # The bezel: a black lip, the chrome ring, a step down to a shadow line, and then the reflector's bowl, lit.
    unit(LAMP_MIDDLE, LAMP_AIM, (0, 0, 1), LAMP_HALF,
         [(1.0, -0.012, 'black'), (0.96, -0.012, 'chrome'), (0.91, -0.012, 'dark'), (0.89, -0.022, 'lamp'),
          (0.5, -0.052, 'lamp'), (0.0, -0.058, 'lamp')], outline=LAMP_OUTLINE),
    # The bulb's shield: a chrome rim and a black disc.
    unit(LAMP_MIDDLE + 0.0275 * LAMP_ALONG, LAMP_AIM, (0, 0, 1), (0.019, 0.019),
         [(1.0, -0.034, 'chrome'), (0.78, -0.04, 'lamp'), (0.0, -0.04, 'lamp')]),
)


def edging(name, wide=0.005, proud=0.005, deep=0.01):
    """The black edge on a lens along its seam `name`, as on the photographs: a band `wide` in over the glass, `proud` of
    it (the game draws the glass's reflections on a layer 4 mm out from it, which greyed a lower band), and turned `deep`
    down past the glass's own edge."""
    lens = head.data
    glass = BVHTree.FromPolygons([head.matrix_world @ v.co for v in lens.vertices], [q.vertices[:] for q in lens.polygons])
    line = seams[name][:-1] if np.allclose(seams[name][0], seams[name][-1]) else seams[name]
    along = np.roll(line, -1, axis=0) - np.roll(line, 1, axis=0)
    out = np.array([glass.find_nearest(Vector(p))[1][:] for p in line])
    out *= np.sign(out @ LAMP_AIM)[:, None]
    into = np.cross(out, along)
    into /= np.linalg.norm(into, axis=1)[:, None]
    into *= np.sign(np.sum(into * (line.mean(axis=0) - line), axis=1).mean())
    inner = np.array([glass.find_nearest(Vector(p))[0][:] for p in line + wide * into])
    n = len(line)
    points = np.vstack([line - deep * out, line + proud * out, inner + proud * out, inner - 0.001 * out])
    faces = []
    for ring in range(3):
        for i in range(n):
            j = (i + 1) % n
            faces += [(ring * n + i, ring * n + j, (ring + 1) * n + j), (ring * n + i, (ring + 1) * n + j, (ring + 1) * n + i)]
    a, b, c = points[list(faces[2 * n])]  # the band's first face must look out of the car
    return points, {'black': faces if np.cross(b - a, c - a) @ out[0] > 0 else [f[::-1] for f in faces]}


lamp = together(lamp, corner, edging('lamp_main'), edging('lamp_corner'))
put('headlight_L', None, *lamp)
put('headlight_R', None, lamp[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in lamp[1].items()})
# The front bumper with the frame round the grille, the air intake, the brake ducts and the indicators: a model of its
# own (the user's, made from a picture of the car, 2026-12-20; paid Meshy plan), which has them as real recesses where
# the car's source has lumps: 2,306 triangles, read from beside the source as <source>-bumper.blend and used as they
# are, not cast. Its front has the car's proportions, but it is a fifth shallower and its sides end 13 cm short of the
# wheels, so it is swept to the car (asked for by the user, 2026-12-21): its one open edge is laid on the car's own
# seams, bit by bit between the corners they share (EDGES), and two level lines round its face, the lower lip and the
# brow, on the same lines of the source. Between them everything moves as smoothly as it can (swept()): lengths grow
# 1.7 times on the front, which is its scale, and up to 2.3 times on the flank, where there is nothing but paint.
# The badge and its holder, a piece of its own, are left out (the car is fictional).
def length(line):
    return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])


def shared(line, onto, corner=False):
    """The places on the line `onto` for the points of `line`: at the same share of its length. With `corner` the
    places where the two, seen from above, turn past 45 degrees lie at the same place too, so that a longer flank
    takes up its length on the flank."""
    a, b = length(line), length(onto)
    share = a / a[-1]
    if corner:
        turn = [length(q)[np.argmax(np.degrees(np.arctan2(*np.gradient(q, axis=0)[:, 1::-1].T)) > 45)] / length(q)[-1]
                for q in (np.column_stack([np.interp(np.linspace(0, d[-1], 800), d, q[:, k]) for k in range(3)])
                          for q, d in ((line, a), (onto, b)))]
        share = np.interp(share, [0, turn[0], 1], [0, turn[1], 1])
    return np.column_stack([np.interp(share * b[-1], b, onto[:, k]) for k in range(3)])


def level(faces, y, back, end):
    """A level line round the front of a tree of faces at the height y, from the middle out to `end` (Blender's Y): what
    rays from outside meet on their way to the point `back` on the car's middle, the mean of the two sides."""
    line = []
    for turn in np.linspace(0, np.pi / 2, 61):
        both = [faces.ray_cast(Vector((0, back, y)) + 3 * d, -d) for d in (Vector((k * np.sin(turn), -np.cos(turn), 0)) for k in (1, -1))]
        line.append(np.mean([(abs(h[0].x), h[0].y, y) for h in both if h[0] is not None], axis=0))
    line = np.array(line)
    line = line[line[:, 1] <= end]
    line[2:-2, :2] = np.column_stack([np.convolve(line[:, k], np.ones(5) / 5, 'valid') for k in (0, 1)])
    return line


def swept(pins, onto):
    """The smoothest movement that takes the points `pins` to `onto` (a biharmonic spline: each pin's distance as its
    weight, and an even part), the same on the car's two sides, as a function of points."""
    off = pins[:, 0] > 1e-3
    onto = np.where(off[:, None], onto, onto * [0, 1, 1])
    pins, onto = (np.vstack([p, p[off] * [-1, 1, 1]]) for p in (pins, onto))
    away = lambda p: np.linalg.norm(p[:, None] - pins[None], axis=2)  # noqa: E731
    even = np.column_stack([np.ones(len(pins)), pins])
    weight = np.linalg.solve(np.block([[away(pins), even], [even.T, np.zeros((4, 4))]]), np.vstack([onto, np.zeros((4, 3))]))
    return lambda p: np.column_stack([away(p), np.ones(len(p)), p]) @ weight


def bumper_model(path):
    """The bumper's model: its points and its triangles, without the badge."""
    before = {kind: set(getattr(bpy.data, kind)) for kind in ('meshes', 'materials', 'images')}
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co, tris = np.array([v.co for v in mesh.vertices]), np.array([q.vertices[:] for q in mesh.polygons])
    for kind, had in before.items():  # nothing of the file stays behind in the car's
        bpy.data.batch_remove([block for block in getattr(bpy.data, kind) if block not in had])
    bpy.data.orphans_purge(do_recursive=True)
    piece = np.zeros(len(co), bool)  # what hangs together with the outermost point
    piece[np.argmax(co[:, 0])] = True
    while (grown := np.unique(tris[piece[tris].any(axis=1)])).size > piece.sum():
        piece[grown] = True
    return co, tris[piece[tris].all(axis=1)]


# The left half of the model's open edge, by its points' numbers: along the top of the grille's frame out to its tip,
# down the frame's side, out under the headlamp to its outer corner, back along the wing to the arch, down the arch,
# and the lower edge from the middle out to the arch.
EDGES = ((680, 682, 684, 686, 688, 690, 693, 696, 699, 702, 706), (706, 1127, 1125, 1122, 1118, 1116, 1117),
         (1117, 1152, 1154, 1155, 1156, 1157, 1158, 1160, 1161, 1162, 1164, 1165, 1167), (1167, 1168, 1169, 1170, 1171, 1172, 1175),
         (1175, 1329, 1337, 1347, 1344, 1333, 1322, 1304, 1280, 1271),
         (848, 849, 851, 853, 855, 862, 875, 879, 882, 902, 918, 930, 1253, 1258, 1265, 1269, 1273, 1279, 1283, 1285, 1281, 1271))


def between(name, start, end):
    """The seam `name` from its point nearest `start` to that nearest `end`, both put on its ends."""
    line = seams[name]
    i, j = (int(np.argmin(np.linalg.norm(line - p, axis=1))) for p in (start, end))
    line = line[i:j + 1] if i < j else line[j:i + 1][::-1]
    return np.vstack([start, line[1:-1], end])


def facing_ways(co, tris):
    """Each triangle's normal, and the triangles on either side of each edge."""
    normal = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    beside = {}
    for i, tri in enumerate(tris):
        for a, b in zip(tri, np.roll(tri, -1)):
            beside.setdefault(frozenset((int(a), int(b))), []).append(i)
    return normal / np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None], beside


def front_bumper(path):
    """Puts the bumper of the file `path` on the car. Gives how it was swept, its own faces as a tree and the car's."""
    co, tris = bumper_model(path)
    ahead = source.co[source.tris][:, :, 1].max(axis=1) < -1.25
    source_face = BVHTree.FromPolygons(source.co.tolist(), source.tris[ahead].tolist())
    face = BVHTree.FromPolygons(co.tolist(), tris.tolist())
    low = level(source_face, -0.28, -1.3, -1.449)
    # The lower lip's height is the seam's; the seam's own places fall in under the lip, where the source is open.
    heights = np.array([q for q in MEASURED['bumper_low'][1] if q[0] >= 0])
    low[:, 2] = np.interp(low[:, 0], heights[:, 0], heights[:, 1])
    brow, model_brow = level(source_face, 0.015, -1.3, -1.385), level(face, 0.042, 0.134, 0.125)
    arch = seams['arch_front_low']
    low = np.vstack([low, [arch[0, 0] + 0.02, arch[0, 1], low[-1, 2]]])
    # The corners: the bonnet's front edge on the car's middle, the frame's tip and foot beside the headlamp, the
    # headlamp's outer corner and the arch.
    middle, corner, top = seams['bonnet_front'][-1], seams['wing_bumper'][-1], seams['wing_bumper'][0]
    top = np.array([0.87, *top[1:]])  # flush with the wing: the seams' ends there turn in 25 mm round the arch's lip
    tip = np.array([np.interp(-seams['lamp_in'][-1, 0], -seams['bonnet_front'][:, 0], line) for line in seams['bonnet_front'].T])
    foot = np.array([np.interp(0.084, seams['lamp_in'][:, 2], line) for line in seams['lamp_in'].T])
    lines = [between('bonnet_front', middle, tip), between('lamp_in', tip, foot), between('bumper_brow', foot, corner),
             between('wing_bumper', corner, top), between('arch_front_low', top, low[-1]), low]
    pins = [co[list(edge)] for edge in EDGES] + [model_brow]
    onto = [shared(line, seam_line, seam_line is low or seam_line is brow) for line, seam_line in zip(pins, lines + [brow])]
    _, first = np.unique(np.vstack(pins).round(4), axis=0, return_index=True)
    sweep = swept(np.vstack(pins)[first], np.vstack(onto)[first])
    seams['bumper_low'] = sweep(co[list(EDGES[-1][1:])])  # which the floor's end is hung on
    # Its colours, by its own folds: from a face seen from the front on over every edge that turns less than `turn`
    # degrees (or, for a whole recess with its walls, is a fold inwards). Black are the backs of the grille's and the air
    # intake's recesses, the brake ducts and the rounded edge of the indicators, amber the indicators' face.
    normal, beside = facing_ways(co, tris)
    centre = co[tris].mean(axis=1)

    def spread(x, z, turn, recess=False):
        got = np.zeros(len(tris), bool)
        found = [face.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))[2]]
        while found:
            i = found.pop()
            got[i] = True
            found += [j for a, b in zip(tris[i], np.roll(tris[i], -1)) for j in beside[frozenset((int(a), int(b)))]
                      if not got[j] and (normal[i] @ normal[j] > np.cos(np.radians(turn))
                                         or recess and normal[i] @ (centre[j] - centre[i]) > 0)]
        return got

    lens = {side: spread(side * 0.43, 0, 40) for side in (1, -1)}
    amber = spread(0.43, 0, 20) | spread(-0.43, 0, 20)
    black = spread(0.1, 0.095, 25) | spread(0.1, -0.04, 25) | spread(0.42, -0.045, 20, True) | spread(-0.42, -0.045, 20, True)
    bumper = sweep(co)
    # A rolled edge all round, 12 mm in under the neighbours, so that nobody sees in past it (2 mm in the sharp
    # corner at the frame's foot, where it would come out through the other side).
    normal, beside = facing_ways(bumper, tris)
    at_point = np.zeros_like(bumper)
    for k in range(3):
        np.add.at(at_point, tris[:, k], normal)
    at_point /= np.maximum(np.linalg.norm(at_point, axis=1), 1e-12)[:, None]
    way = {frozenset((int(a), int(b))): (int(a), int(b)) for tri in tris for a, b in zip(tri, np.roll(tri, -1))}
    rim = [way[e] for e, own in beside.items() if len(own) == 1]
    under = {i: len(bumper) + k for k, i in enumerate(sorted({i for e in rim for i in e}))}
    deep = np.where(np.linalg.norm(np.abs(co) * [1, 0, 0] + co * [0, 1, 1] - co[EDGES[1][-1]], axis=1) < 0.012, 0.002, 0.012)
    bumper = np.vstack([bumper, [bumper[i] - deep[i] * at_point[i] for i in under]])
    rolled = [t for a, b in rim for t in ((b, a, under[a]), (b, under[a], under[b]))]
    # Creases where two faces turn over 35 degrees or change colour, and along the rolled edge.
    sharp = [tuple(e) for e, own in beside.items() if len(own) != 2 or normal[own[0]] @ normal[own[1]] < np.cos(np.radians(35))
             or black[own[0]] != black[own[1]]]
    whole = ~(lens[1] | lens[-1])
    put('body_bumper_front', None, bumper, {'paint': tris[whole & ~black].tolist() + rolled, 'black': tris[whole & black].tolist()}, sharp)
    for tag, side in (('_L', 1), ('_R', -1)):  # the indicators are loose parts
        used, faces = np.unique(tris[lens[side]], return_inverse=True)
        shown = amber[lens[side]]
        new = {int(i): k for k, i in enumerate(used)}
        put('blinker' + tag, None, bumper[used], {'amber': faces.reshape(-1, 3)[shown], 'black': faces.reshape(-1, 3)[~shown]},
            [(new[a], new[b]) for a, b in sharp if a in new and b in new])
    return sweep, face, BVHTree.FromPolygons(bumper.tolist(), tris.tolist())


sweep, _face, bumper_tree = front_bumper(os.path.splitext(args[0])[0] + '-bumper.blend')
# The bumper and the bonnet are then worked over by hand (the user's, 2026-12-21; see delivered() at the end), the
# bumper with a higher lip at its corners, and the floor's end is hung on that lip.
PARTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts')
seams['bumper_low'] = lower_edge(os.path.join(PARTS, 'body_bumper_front.blend'), seams['bumper_low'])
# The rear bumper's too, each side for itself: the cut-out for the tail pipe is on the left only.
for tag, side in (('_L', 1), ('_R', -1)):
    line = seams['rear_bumper_low'][seams['rear_bumper_low'][:, 0] > -1e-6] * [side, 1, 1]
    seams['rear_bumper_low' + tag] = lower_edge(os.path.join(PARTS, 'body_bumper_rear.blend'), line, 0.06) * [side, 1, 1]
# The covers over the fog lamps' places in the front bumper, painted plates with a dark gap round them, as on the
# photographs. The bumper's model has them only in its texture: COVER is the edge of the paint there in a front-on
# picture of it, a round plate with a tab on top and a scalloped lower edge, as (outwards, up) in metres from its
# middle, at the size of the cover on the car's source (the same area, 198 mm across). It lies where the model has it,
# COVER_AT in the model's own frame seen from the front, on a smooth surface fitted to the bumper there. The right
# cover is the left's mirror image.
COVER_AT = _face.ray_cast(Vector((0.3177, -1, -0.048)), Vector((0, 1, 0)))[0]
COVER_AT = sweep(np.array([COVER_AT]))[0]
_round = np.array([COVER_AT + [a, 0, b] for a, b in ((0.06, 0), (-0.06, 0), (0, 0.06), (0, -0.06))])
_round = np.array([bumper_tree.ray_cast(Vector(p - [0, 0.2, 0]), Vector((0, 1, 0)))[0] for p in _round])
COVER_AIM = np.cross(_round[0] - _round[1], _round[2] - _round[3])
COVER_AIM /= np.linalg.norm(COVER_AIM)
COVER = np.array([(-0.0063, -0.0906), (0.0094, -0.0905), (0.0218, -0.0883), (0.0307, -0.0852), (0.0559, -0.0722),
                  (0.0725, -0.0707), (0.0764, -0.0695), (0.0816, -0.0644), (0.0874, -0.0553), (0.0941, -0.0426),
                  (0.0990, -0.0291), (0.0990, -0.0254), (0.0976, -0.0214), (0.0927, -0.0137), (0.0908, -0.0070),
                  (0.0889, 0.0150), (0.0863, 0.0274), (0.0807, 0.0423), (0.0740, 0.0531), (0.0681, 0.0606),
                  (0.0612, 0.0674), (0.0347, 0.0854), (0.0274, 0.0950), (0.0176, 0.0995), (0.0071, 0.1011),
                  (-0.0107, 0.1009), (-0.0177, 0.0995), (-0.0243, 0.0969), (-0.0305, 0.0932), (-0.0375, 0.0835),
                  (-0.0567, 0.0719), (-0.0711, 0.0590), (-0.0800, 0.0455), (-0.0853, 0.0338), (-0.0897, 0.0152),
                  (-0.0905, -0.0102), (-0.0915, -0.0135), (-0.0973, -0.0213), (-0.0991, -0.0254), (-0.0976, -0.0324),
                  (-0.0929, -0.0420), (-0.0821, -0.0603), (-0.0755, -0.0686), (-0.0683, -0.0713), (-0.0531, -0.0737),
                  (-0.0280, -0.0866), (-0.0157, -0.0896)])
_right = np.cross((0, 0, 1), COVER_AIM) / np.linalg.norm(np.cross((0, 0, 1), COVER_AIM))
COVER_OUTLINE = outline([COVER_AT + a * _right + b * np.array([0, 0, 1.0]) for a, b in COVER], COVER_AT, COVER_AIM, (0, 0, 1))
cover = together(
    # A thin black base, 3 mm proud, that the plate leaves 5 mm of all round: the dark gap round it on the photographs.
    # On it the plate, 4.5 mm proud at its edge, and its level face, with points of its own: sharing the edge's, it was
    # shaded as a fan of creases.
    unit(COVER_AT, COVER_AIM, (0, 0, 1), None,
         [(1.0, -0.006, 'black'), (1.0, 0.0028, 'black'), (0.95, 0.0028, 'black'), (0.95, 0.0045, 'paint'),
          (0.92, 0.006, 'paint')], outline=COVER_OUTLINE),
    unit(COVER_AT, COVER_AIM, (0, 0, 1), None, [(0.92, 0.006, 'paint'), (0.0, 0.006, 'paint')], outline=COVER_OUTLINE),
    # The screw on the tab.
    unit(COVER_AT + 0.083 * np.array([0, 0, 1.0]), COVER_AIM, (0, 0, 1), (0.005, 0.005),
         [(1.0, 0.006, 'chrome'), (0.6, 0.009, 'chrome'), (0.0, 0.0095, 'chrome')], sides=12),
)


def draped(points, at, aim, reach):
    """Points laid out from a plane through `at` facing `aim` (their depth along `aim` counted from it), moved along
    `aim` so that the depth counts from the front bumper's surface instead. The surface is a smooth one, a quadratic fitted to
    where rays along `aim` meet the bumper within `reach` of `at` (the nearer hit, in front of or behind the plane, and
    no further from it than 3 cm: a ray through a hole meets what lies behind), so that a plate laid on it stays a
    plate where the bumper under it is uneven."""
    right = np.cross((0, 0, 1), aim)
    right /= np.linalg.norm(right)
    up = np.cross(aim, right)
    grid, depth = [], []
    for a in np.linspace(-reach, reach, 21):
        for b in np.linspace(-reach, reach, 21):
            on = Vector(at + a * right + b * up)
            hits = [h for h in (bumper_tree.ray_cast(on, Vector(aim), 0.03), bumper_tree.ray_cast(on, Vector(-aim), 0.03)) if h[0] is not None]
            if hits and np.hypot(a, b) <= reach:
                grid.append((a, b))
                depth.append((np.array(min(hits, key=lambda h: h[3])[0]) - at) @ aim)
    terms = lambda a, b: np.column_stack([np.ones_like(a), a, b, a * a, a * b, b * b])  # noqa: E731
    grid = np.array(grid)
    fit = np.linalg.lstsq(terms(*grid.T), depth, rcond=None)[0]
    off = depth - terms(*grid.T) @ fit
    print(f'draped: the bumper lies within {off.min() * 1000:.1f} to {off.max() * 1000:.1f} mm of the smooth surface')
    flat = np.column_stack([(points - at) @ right, (points - at) @ up])
    return points + (terms(*flat.T) @ fit)[:, None] * aim


cover = (draped(cover[0], COVER_AT, COVER_AIM, 0.1), cover[1])
put('body_bumper_front', None, *cover)
put('body_bumper_front', None, cover[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in cover[1].items()})
# The boot lid's top under the spoiler, which shows in front of the worked-over wing's nose and when the wing has come
# off: straight from the points the lid ends on under the spoiler's nose back to where its rear face starts under the lip.
lid = np.array([v.co for v in bpy.data.objects['body_bootlid'].data.vertices])
line = seams['slab_under'][np.argsort(seams['slab_under'][:, 0])]
line = line[line[:, 0] >= 0]
a, b, p = line[:-1, None, :2], line[1:, None, :2], np.column_stack([np.abs(lid[:, 0]), lid[:, 1]])
along = np.clip(((p - a) * (b - a)).sum(axis=2) / ((b - a) ** 2).sum(axis=2), 0, 1)[..., None]
near = np.linalg.norm(a + along * (b - a) - p, axis=2).min(axis=0) < 0.001
front = lid[near & (np.abs(lid[:, 2] - np.interp(p[:, 0], line[:, 0], line[:, 2])) < 0.003)]
front = front[np.argsort(front[:, 0])]
front = front[np.append(True, np.diff(front[:, 0]) > 1e-4)]
print(f'the lid under the spoiler: from {len(front)} points, x {front[0, 0]:.3f} to {front[-1, 0]:.3f}')
back = seams['lid_fold'][np.argsort(seams['lid_fold'][:, 0])]
back = np.column_stack([front[:, 0], *(np.interp(np.abs(front[:, 0]), back[:, 0], back[:, i]) for i in (1, 2))])
lid = np.stack([front, back], axis=1).reshape(-1, 3)
put('body_bootlid', 'paint', lid, solid(lid, [(2 * k, 2 * k + 2, 2 * k + 3, 2 * k + 1) for k in range(len(front) - 1)],
                                        lid.mean(axis=0) - (0, 0, 1)))
hoop = [hoop[0] - [0, 0.07, 0]] + hoop
hoop += [ring(CORNER, (-np.sin(a), np.cos(a), 0), *FAR, 24) for a in np.radians([0, 15, 30, 45, 60, 75, 90])]
hoop += [ring((x, 0, 0), (-1, 0, 0), (x - 0.01, 0.62, -2.35), (x + 0.01, 0.82, -1.95), 24) for x in (0.42, 0.28, 0.14, 0.0)]
hoop += [r * [-1, 1, 1] for r in hoop[-2::-1]]
points, bands, ends = skinned(blender(np.concatenate(hoop)).reshape(len(hoop), -1, 3))
# The skin has as many points round every section as its leading edge needs, and most of its faces are flat: what
# lies within a degree of flat becomes one face. The wing does not dent, so it needs no points for that. Its left
# half is done and mirrored (it has a section on the car's middle), so the two halves stay each other's image.
flat = bmesh.new()
corners = [flat.verts.new(p) for p in points]
for face in [f for band in bands for f in band] + ends:
    flat.faces.new([corners[i] for i in face])
bmesh.ops.delete(flat, geom=[v for v in flat.verts if v.co.x < -1e-6], context='VERTS')
bmesh.ops.dissolve_limit(flat, angle_limit=math.radians(1), verts=flat.verts, edges=flat.edges, delimit={'MATERIAL', 'SHARP'})
bmesh.ops.triangulate(flat, faces=flat.faces)
bmesh.ops.mirror(flat, geom=flat.verts[:] + flat.edges[:] + flat.faces[:], axis='X', merge_dist=1e-6)
bmesh.ops.recalc_face_normals(flat, faces=flat.faces)
flat.verts.index_update()
put('wing', 'paint', [v.co[:] for v in flat.verts], [[v.index for v in f.verts] for f in flat.faces], measured=True)
flat.free()

# The door mirrors, loose parts: each a skin over sections of the source from its foot in the corner of the door's
# glass out to its tip, every one a loop of its own in an upright cut along the car. The glass is the part of the
# skin that looks backwards inside the frame round the housing's rear face (14 mm wide; the housing is the part of
# the skin between x = 0.80 and its tip, outside the stalk): the same places in every
# ring, read off the ring in the housing's middle, so that its edge runs along the skin's own edges.
STATIONS, HOUSING, FRAME = (0.77, 0.78, 0.79, 0.80, 0.82, 0.84, 0.86, 0.88, 0.90, 0.92, 0.94, 0.95), (0.80, 0.95), 0.014
housing = np.array([ring((x, 0, 0), (1, 0, 0), (x - 0.01, 0.36, 0.20), (x + 0.01, 0.62, 0.64), 28) for x in STATIONS])
central = housing[STATIONS.index(0.86)]
edge = np.roll(central, -1, axis=0) - central  # from each place in the ring to the next
rear = (np.abs(edge[:, 2]) < 0.5 * np.linalg.norm(edge, axis=1)) & (central[:, 2] < central[:, 2].mean())
PLACES = [j for j in range(len(central)) if rear[j] and min(central[j, 1], central[(j + 1) % len(central), 1]) > central[:, 1].min() + FRAME
          and max(central[j, 1], central[(j + 1) % len(central), 1]) < central[:, 1].max() - FRAME]
SPANS = [k for k in range(len(STATIONS) - 1) if STATIONS[k] >= HOUSING[0] + FRAME and STATIONS[k + 1] <= HOUSING[1] - FRAME]
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(STATIONS), -1, 3))
    glass = [f for j in PLACES for k in SPANS for f in bands[j][2 * k:2 * k + 2]]
    paint = [f for j, band in enumerate(bands) for k in range(len(STATIONS) - 1) for f in band[2 * k:2 * k + 2]
             if j not in PLACES or k not in SPANS]
    put('mirror' + tag, None, points, {'paint': paint + ends, 'glass': glass}, measured=True)

for side, tag in ((1, '_L'), (-1, '_R')):
    # The black post between the door's window and the quarter window: a strip over the gap between the two, on
    # the source's own post, from edge to edge of it.
    strip = np.array([(-0.6815, 0.4066), (-0.6497, 0.4082), (-0.626, 0.6276), (-0.6002, 0.8449), (-0.637, 0.8455), (-0.6625, 0.628)])
    strip = frame('side', side)[0](strip, source.mean_height('side', strip, side) + 0.002)
    put('body_quarter' + tag, 'black', strip, solid(strip, [(0, 1, 2, 5), (5, 2, 3, 4)], strip.mean(axis=0) - (side, 0, 0)))
    # The painted plate the mirror stands on, in the front corner of the door's window: flat, in the glass's
    # plane, as the source has it. Its corners are put on the source from above, 2 mm proud of it.
    plate = np.array([(0.752, 0.545), (0.709, 0.375), (0.762, 0.375), (0.764, 0.46)]) * [side, 1]
    plate = frame('top')[0](plate, Even(source).mean_height('top', plate) + 0.002)
    put('body_door' + tag, 'paint', plate, solid(plate, [(0, 1, 2, 3)], plate.mean(axis=0) - (0, 0, 1)))
    # The door handle: a black bar in the pocket the source's handle lies in.
    put('body_door' + tag, 'black', *laid(tree, 'side', [(-0.60, 0.277), (-0.455, 0.277)], (-0.014, 0.014), 0.008, side))
    # The indicator repeater on the wing.
    put('body_wing' + tag, 'amber', *laid(tree, 'side', [(0.715, 0.23), (0.80, 0.23)], (-0.012, 0.012), 0.005, side))


def across_car(name, colour, view, line, bar):
    """A bar across the car, laid along the left half of its line and mirrored."""
    points, faces, edges = laid(tree, view, line, *bar)
    put(name, colour, points, faces, edges)
    put(name, colour, points * [-1, 1, 1], [f[::-1] for f in faces], edges)


# The black band round each side window (asked for as a moulding 2026-12-04; on this source it is a band 2 cm
# wide between the paint and the glass, all the way round both windows): laid on the glass along the paint's edge,
# which is each window's outline, against the panel beside it and level with it (laid()'s `level`). Between the
# two windows it lies under the black post.
side_view = frame('side', 1)[1]
for side, tag in ((1, '_L'), (-1, '_R')):
    for name, line in (('body_door', 'door_glass'), ('body_quarter', 'quarter_glass')):
        put(name + tag, 'black', *laid(tree, 'side', side_view(seams[line])[0], (-0.022, 0.004), 0.0, side, closed=True,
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
# The bonnet's two vents: a raised painted frame round a black slot, seen from above, where the source has the
# outline of each (it has the outline only, as a groove).
vent = [(0.385, 1.475), (0.59, 1.385), (0.59, 1.285), (0.385, 1.385)]
for side in (1, -1):
    outline = [(side * x, z) for x, z in vent]
    points, faces, _ = laid(tree, 'top', outline, (0.0, 0.014), 0.010, closed=True)
    put('body_bonnet', 'paint', points, faces)
    put('body_bonnet', 'black', *laid(tree, 'top', [(side * 0.41, 1.419), (side * 0.565, 1.346)], (-0.028, 0.028), 0.003))
# The wipers, seen from above, where the source has them: both point to the car's left, from pivots at the
# screen's foot. Each is a thin arm with a wider, lower blade along its outer three fifths.
for pivot, tip in (((0.091, 0.814), (0.646, 0.626)), ((-0.571, 0.711), (-0.006, 0.786))):
    pivot, tip = np.array(pivot), np.array(tip)
    put('wipers', 'black', *laid(tree, 'top', [pivot, tip], (-0.007, 0.007), 0.03))
    put('wipers', 'black', *laid(tree, 'top', [pivot + 0.4 * (tip - pivot), tip], (-0.014, 0.014), 0.022))
# The number plates, loose parts: blank plates (no text: the car is fictional) on the rear bumper, where the
# source has one in the recess, and over the air intake's upper edge at the front.
for name, view, at, end in (('plate_rear', 'rear', (0.0, -0.10), -1), ('plate_front', 'front', (0.0, -0.062), 1)):
    if end > 0:  # on the source's own
        depth = float(np.nanmax(source.height(view, np.array([(x, at[1]) for x in (-0.12, 0.0, 0.12)]))))
    else:  # on the floor of the recess as cast
        depth = max(-end * tree.ray_cast(Vector((x, end * -3, at[1])), Vector((0, end, 0)))[0].y for x in (-0.12, 0.0, 0.12))
    corners = blender([(x, y, end * (depth + out)) for out in (-0.02, 0.006) for x in (-0.16, 0.16) for y in (at[1] - 0.057, at[1] + 0.057)])
    faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
    put(name, 'plate', corners, solid(corners, faces, corners.mean(axis=0)))

# The wheel: the left front one, as the game takes it. WHEEL and REAR are the middles of the source's wheels as
# blender/cast_wheel.py gave them (a circle through the tyre's lower edge), where the wheel houses are hung. The
# rims' middles lie 23 mm lower, at y = -0.180 (the source's tyres are flattened on the ground): AXLE, where the
# rim is measured. The tyre has the size the car this one is modelled on had (asked for 2026-12-03), 205/50 R16 on
# a 16 x 7 rim, so 0.611 m across, as a section (radius, x) turned round the axle from bead to bead; the source's
# own is 0.664 m across and 0.237 wide. FRONT and BACK are where the game's physics puts the wheels, on the
# source's track with the tyres on the ground the source stands on: the wheel is moved there once its rim is measured.
WHEEL, REAR, BEAD, TREAD = (0.7525, -0.157, 1.084), (0.7525, -0.159, -1.440), 0.2032, 0.3057
FRONT, BACK = (0.7525, -0.4855 + TREAD, 1.083), (0.7525, -0.4855 + TREAD, -1.442)
AXLE = (WHEEL[0], -0.180, WHEEL[2])
# The shoulder is rounded over 3 cm, from the sidewall's widest place to the tread's edge (radius, x from the wheel's
# middle), as the Sora II 2.0 Rally's is (asked for 2026-12-21; it was two flat bands).
SHOULDER = [(TREAD - 0.030, 0.1025), (TREAD - 0.018, 0.1005), (TREAD - 0.008, 0.094), (TREAD - 0.002, 0.085), (TREAD, 0.0765)]
HALF = [(0.245, 0.1025), *SHOULDER]
TYRE = [(BEAD, -0.089, 'rubber')] + [(r, -x, 'rubber') for r, x in HALF] + [(r, x, 'rubber') for r, x in HALF[::-1]]
TYRE += [(BEAD, 0.089, 'gold'), (BEAD - 0.004, 0.089, None)]  # the last band only gives the wheel the rim's colour
TYRE = [(r, WHEEL[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], 32))


def round_axle(r, turn, x):
    """A point of the left front wheel (car): `r` from the axle, `turn` round it from straight ahead upwards, `x`
    out from the wheel's middle."""
    return (WHEEL[0] + x, WHEEL[1] + r * np.sin(turn), WHEEL[2] + r * np.cos(turn))


def out_from(points, faces, core):
    """The triangles turned so that each faces away from `core` (car)."""
    core = blender(core)[0]
    return [f if np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]]) @ (points[list(f)].mean(axis=0) - core) > 0 else f[::-1]
            for f in faces]


def put_round(name, colour, section, turns, core, ends=False, creases=()):
    """A section, (radius, x) points, swept round the axle through the angles `turns`, as a piece of the part
    `name`, facing away from `core`; with `ends` its two ends closed (the section's points as one face each).
    `creases` are the section's points along which the sweep has an edge."""
    n = len(section)
    points = blender([round_axle(r, turn, x) for turn in turns for r, x in section])
    faces = [f for i in range(len(turns) - 1) for k in range(n - 1)
             for f in ((i * n + k, i * n + k + 1, (i + 1) * n + k + 1), (i * n + k, (i + 1) * n + k + 1, (i + 1) * n + k))]
    if ends:
        faces += [(i * n, i * n + k, i * n + k + 1) for i in (0, len(turns) - 1) for k in range(1, n - 1)]
    put(name, colour, points, out_from(points, faces, core),
        sharp=[(i * n + k, (i + 1) * n + k) for k in creases for i in range(len(turns) - 1)])


# The cuts across the outer shoulder, 48 round, as on the Sora II 2.0 Rally's tyre (blender/soraRally/cast_body.py):
# each a black strip 5 mm wide lying half a millimetre out of the rubber, from the tread round the shoulder to the
# sidewall, leaning back as it goes.
# shortcut: the outer shoulder only, as the inner one is never seen; the tread is smooth.
SIPE = [(TREAD, 0.058), *SHOULDER[::-1][:-1]]
for cut in range(48):
    points = blender([round_axle(r + 0.0005, np.radians(7.5 * cut) + 0.016 * k + across / r, x + 0.0004 * k / 2)
                      for k, (r, x) in enumerate(SIPE) for across in (-0.0025, 0.0025)])
    faces = [f for k in range(len(SIPE) - 1) for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))]
    put('wheel', 'black', points, out_from(points, faces, round_axle(0.25, np.radians(7.5 * cut), 0.05)))

# Five wheel nuts on the hub, as on the Sora II 2.0 Rally's wheel (blender/soraRally/cast_body.py) and the photograph
# of this one square on (the source has none; asked for 2026-12-21). In its proportions to the rim they lie 45 mm
# from the axle and are 18 mm across, one straight up. The hub is a dish, deepest there: 68 mm out from the wheel's
# middle, measured on the built rim, against 101 mm at its edge. They stand 2 cm out of it, from 8 mm under it.
for turn in np.radians(90 + 72 * np.arange(5)):
    put('wheel', 'dark', *rod(*blender([round_axle(0.045, turn, x) for x in (0.06, 0.088)]), 0.009, 6))

# The brake, behind the spokes, as parts of their own: 'disc', which the game spins with the wheel, and 'caliper',
# which it stands still beside it (the rim tool's own went round with the wheel; asked for 2026-12-21). Each is
# built twice: as the car comes, and as the career part Fyrkolvsok ('calipers', src/career/career.ts) makes it,
# named '<part>+calipers', which the game puts on in the plain part's place when that part is fitted
# (src/render/variants.ts; asked for 2026-12-21).
# As it comes: a plain disc of 300 mm and a grey caliper 44 degrees long. With the part: the 336 mm disc the
# source shows (blender/rim.py measured 0.165 m from the axle, 3 mm out from the wheel's middle), slotted and
# drilled, and a red caliper 70 degrees long. Where the rim tool measured the disc it now leaves a dark plate,
# the brake's shield, and the discs lie 4 mm in front of it. The calipers are behind the axle and a little above
# it, as on the photographs (the source has a lump ahead of it); the photographs' is gold, which could not be
# told from the rim behind it.
DEEP, FACE, BELL = 0.003, 0.007, 0.105
CALIPER_AT = np.radians(167)  # behind the axle, 13 degrees above it
_axle = round_axle(0, 0, DEEP - 0.05)
_round = np.radians(np.arange(0, 361, 11.25))


def mark(name, at):
    """A dark quad on a disc's face, 1 mm out of it: `at` is its corners as (radius, turn)."""
    points = blender([round_axle(r, turn, FACE + 0.001) for r, turn in at])
    put(name, 'dark', points, out_from(points, [(0, 1, 3), (0, 3, 2)], _axle))


def disc(name, radius, cut):
    """A brake disc as the part `name`: its face out to `radius`, its edge 24 mm thick, and the dark bell it is
    bolted to. With `cut` it is slotted and drilled: eight slots across the face, leaning 16 degrees, and three
    holes 9 mm across between each two."""
    put_round(name, 'chrome', [(BELL, FACE), (radius, FACE), (radius, FACE - 0.024)], _round, _axle, creases=(1,))
    put_round(name, 'dark', [(BELL, FACE + 0.001), (0.097, DEEP + 0.030), (0.03, DEEP + 0.032)], _round, _axle, creases=(1,))
    for slot in range(8 if cut else 0):
        turn, inner, outer = np.radians(45 * slot), BELL + 0.008, radius - 0.006
        mark(name, [(r, turn + np.radians(lean) + across / r) for r, lean in ((inner, 0), (outer, 16)) for across in (-0.003, 0.003)])
        for k in range(3):
            r, at = inner + (outer - inner) * (0.2 + 0.3 * k), turn + np.radians(18 + 9 * k)
            mark(name, [(r - 0.0045, at - 0.0045 / r), (r - 0.0045, at + 0.0045 / r), (r + 0.0045, at - 0.0045 / r), (r + 0.0045, at + 0.0045 / r)])


def caliper(name, colour, radius, half):
    """A brake caliper as the part `name`, over the edge of a disc of `radius`: a block `half` degrees to either
    side of CALIPER_AT, clear of the disc's bell, with a dark slot for the pads across its middle."""
    inner, outer = max(radius - 0.063, BELL + 0.003), radius + 0.012
    core = round_axle((inner + outer) / 2, CALIPER_AT, DEEP)
    put_round(name, colour, [(inner, DEEP - 0.03), (inner, DEEP + 0.039), (inner + 0.007, DEEP + 0.045), (outer - 0.007, DEEP + 0.045),
                             (outer, DEEP + 0.039), (outer, DEEP - 0.03)], CALIPER_AT + np.radians(np.linspace(-half, half, 7)), core,
              ends=True, creases=(1, 2, 3, 4))
    points = blender([round_axle(r, CALIPER_AT + np.radians(turn), DEEP + 0.046) for r in (inner + 0.012, outer - 0.012) for turn in (-5, 5)])
    put(name, 'dark', points, out_from(points, [(0, 1, 3), (0, 3, 2)], core))


BRAKE = ('disc', 'caliper', 'disc+calipers', 'caliper+calipers')
disc('disc', 0.150, False)
caliper('caliper', 'chrome', 0.150, 22)
disc('disc+calipers', 0.168, True)
caliper('caliper+calipers', 'red', 0.168, 35)

# The car's underside, laid out for four-wheel drive with a flat four ahead of the front axle: a flat black floor
# 6 cm above the skirts' lower edge; over each wheel half a barrel 5 cm clear of the tyre, from a wall at
# |x| = 0.45 out to 0.85, which is inside the wings; under the floor the engine with the gearbox behind it, a cross
# member, a propeller shaft down the middle to the rear differential, drive shafts to all four hubs, lower arms, a
# fuel tank ahead of the rear axle and the exhaust down the left side to a silencer behind the left rear wheel.
# Nothing hangs lower than LOWEST, just above the skirts' lower edge, so none of it shows under the car from the side.
# It is closed all round, so that nobody sees in under the car or through it: the floor's ends reach out to the
# bumpers' lower edges, its sides down to the skirts', and the skirts' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.262, -0.320, 0.375, 0.45, 0.85
DIP = np.arcsin((FLOOR - WHEEL[1]) / HOUSE)  # the angle under an axle's level at which its barrel meets the floor
END = HOUSE * np.cos(DIP)  # from an axle to where its barrel ends, level with the floor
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
    apron('rear_bumper_low' + ('_L' if side > 0 else '_R'), BEHIND, side)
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
        turn = np.linspace(DIP, np.pi - DIP, 13)
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        if z == REAR[2]:  # its rear lower corner stays inside the rear bumper's, which is cut off there
            arc[1][-1] = (side * 0.82, *arc[1][-1][1:])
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
        ('chrome', 0.028, 6, (0.31, PIPE, -1.26), (0.38, PIPE, -1.86))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.14, -0.28, 1.083), (side * 0.60, WHEEL[1], WHEEL[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.295, 0.89), (side * 0.62, -0.27, 1.06)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.28, REAR[2]), (side * 0.60, REAR[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.295, -1.20), (side * 0.62, -0.27, -1.42))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and a tail pipe that comes out
# under the rear bumper's lower edge on the left, with a black bore. (The source has a cut-out in the bumper's
# edge for it there, on that side only; the bumper is one half mirrored, without the cut-out, and the pipe hangs
# under its edge: as wide as the source's, 90 mm, and 23 mm lower than it.)
EXHAUST = (0.385, -0.258)
put('exhaust', 'dark', *box((0.26, 0.50), (1.86, 2.20), (LOWEST, FLOOR), top=True))
for colour, radius, sides, start, end in (('chrome', 0.045, 12, -2.18, -2.375), ('black', 0.038, 12, -2.34, -2.377)):
    put('exhaust', colour, *rod(blender((*EXHAUST, start))[0], blender((*EXHAUST, end))[0], radius, sides))

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'wipers', 'exhaust', 'wheel', *BRAKE):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle, and so are the brake's parts'.
for name, middle in (('wheel', WHEEL), *((name, WHEEL) for name in BRAKE), ('exhaust', (EXHAUST[0], -0.28, -2.05))):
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
# source's is a mesh of 8 spokes that each fork into two arms half way out: its face is built whole with the
# source's windows cut in it, between the spokes and between each spoke's arms, each the mean of its eight places.
# Where the source shows the brake disc the tool leaves a dark plate (its depth is given, DEEP, so that it builds no
# caliper either): the car's own discs and calipers are in front of it. Gold, as the source has it. The lip reaches a
# real rim's flange out over the bead, 17.5 mm, so that 441 mm of the wheel is rim, as on a 16-inch wheel (asked
# for 2026-12-04).
bpy.data.objects['wheel'].location = Vector(blender(AXLE)[0])
rim(load(args[0]), 8, 'gold', BEAD, TYRE[0][1] - WHEEL[0], deep=DEEP, windows=True, flange=0.0175, brake='dark')
wheel, caliper = bpy.data.objects['wheel'], bpy.data.objects['caliper']
for part in (wheel, *(bpy.data.objects[name] for name in BRAKE)):
    part.location = Vector(blender(FRONT)[0])
    part.data.attributes['lip'].data.foreach_set('value', [True] * len(part.data.polygons))  # none of it is a cast surface
    part.data.attributes['bridged'].data.foreach_set('value', [True] * len(part.data.vertices))
delivered(PARTS)
rebuild_bootlid()
rebuild_quarters()
rebuild_taillights()
fair_corners()
rebuild_apron()
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    for part in (bpy.data.objects['wheel'], bpy.data.objects['disc'], caliper):  # as the car comes; a rear caliper is ahead of its axle
        copy = bpy.data.objects.new(part.name + '_ref', part.data)
        copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, -1 if part is caliper and z < 0 else 1, 1)
        collection('Show').objects.link(copy)
# The wing brings the cast's saved normals along, which are up to 92 degrees wrong where it was changed (a pale band
# round the brake lamp in the game). It shares no seam for them to carry the shading over, so its own shape gives them.
wing = bpy.data.objects['wing'].data
wing.attributes.remove(wing.attributes['shade'])
# The rear bumper has no fold along its upper edge, and the recess in it is deeper than the cast's: the number plate is
# moved in to its floor.
closed('body_bumper_rear', ['body_quarter_L', 'body_quarter_R', 'body_bootlid'])
rear, plate_rear = bpy.data.objects['body_bumper_rear'], bpy.data.objects['plate_rear']
floor = max(rear.ray_cast(Vector((x, 3, -0.10)), Vector((0, -1, 0)))[1].y for x in (-0.12, 0.0, 0.12))
plate_rear.location.y += floor + 0.006 - max((plate_rear.matrix_basis @ v.co).y for v in plate_rear.data.vertices)
rebuild_bumper()
rebuild_spoiler()
rebuild_wings()
rebuild_front_bumper()
rebuild_indicators()
finish_trim()
polish()
fit_pillar_feet()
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
    fit_filler('soraTurbo')
    fit_front_wipers('soraTurbo')
    fit_rear_wiper('soraTurbo')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
