"""
Builds the Volpe 2.0 Turbo 16V as cast panels from its high-resolution source, into a new file: the whole car. Every
panel of the body, the glass, the bumpers, the grille and the lamps are cast from the source along seams (see
blender/cast.py for the method, and blender/ljung1600/cast_body.py, the recipe this one is written after); the small
details, the roof spoiler's blade, the mirrors, the wheel and the underside are plain or sectioned shapes laid on or
hung under them, at the end of this file.

    blender -b --factory-startup -P blender/volpeTurbo/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source prepared with

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- <the model this one replaced> source.blend 2.1334 0.0009 0.134 0.3217 set

The last line's numbers are the fit to the model this one replaced (blender/volpeTurbo/volpeTurbo.blend before the
cast, in the repository's history: run without `set` from a start by the wheels, 2.13246 -0.0004 0.13156 0.3195, it
gave scale 2.1334 and the shift -0.0008 0.134 0.3217, that model 2.6 mm from the source, median), with the shift
across the car changed by 1.7 mm so that the car's middle lies on x = 0: the panels are the mean of the car's two
sides. Measured in that frame (blender/cast_wheel.py) the source's wheels have their middles at z = 1.062 and
-1.416, so the wheelbase is the game's 2.48 m, and the game's numbers for the car still fit it.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out of
the repository while the source is in it. With a sheets folder, a map of what each of the larger panels' surfaces
leaves of the source is drawn there (blender/cast.py's fitted()). Check the result with blender/cast_check.py and
render it with blender/cast_review.py. To move a seam, change its points here and build again: both panels along
it follow.

With --game the car is also saved as volpeTurbo.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The model it replaced was an earlier source's own mesh, converted and
patched by scripts that are gone with it; it is in the repository's history, as they are.

How the seams were found is said at each. This source is clean where it has seams (the doors' shut lines, the gaps
over the bumpers and the skirts, the windows' frames), and has none at all where a car has several: its bonnet and
front wings are one surface, and so are its tailgate, rear wings and roof. The bonnet's edges, the windscreen's lower
half, the tailgate's side edge and the tail lamp's inner end and height were drawn by hand on sheets of the source
and say so (blender/cast_map.py draws a sheet, blender/cast_drawn.py reads the line back); the rest are PLACED and
say so.
Where rays pass through the source (the gap between a wing and a bumper, a mesh, the torn rear screen) a seam is
put beside the gap, or on a copy of the source with the holes closed: a seam's points lie on the source, and a
point in a hole lies somewhere inside the car.

The source's check (blender/cast_check.py) fails `back` for nearly every panel: this source has an interior and an
engine bay under its skin, which lie a few millimetres to centimetres under the panels and are taken for what the
panels lack.
"""

import os
import sys
import warnings

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cast import (DEPTH, GAP, OVER, Source, box, built, collection, joined, laid, met, panel, reference, rested, rod,  # noqa: E402
                  seam, skinned, solid, sunk, thinned, turned)
from patch import frame, load  # noqa: E402
from rim import replace as rim  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing and low, from which
# the flank, the widened arch's upper face, the shoulder and the strip of the top beside the bonnet are all seen
# (from an axis level with the arch its upper face lay edge on, and the wing came out torn along it).
WING_VIEW = ('wrap', 0.40, -0.20, 0.3)
# The views the two ends are seen in: unrolled round the car's corner, car (the way round a guide line seen from
# above, from the car's middle out along the end's face, round the corner and along the flank; y). The front one's
# guide lies 3-8 cm inside the flank and the grille's face and 17 cm inside the bumper's; the rear one's 8-10 cm
# inside the body and 15-20 cm inside the bumper.
FRONT_VIEW = ('round', 0.45, 1.72, 0.20, 1)
REAR_VIEW = ('round', 0.46, 1.96, 0.24, -1)
# The view the rear wings are seen in: from the side, tipped 30 degrees up and turned 40 degrees towards the rear,
# the one direction a rear wing's flank, its C-pillar and its end round the corner are all seen from.
QUARTER_VIEW = ('tilt', 30, 40)
# The view the rear screen is seen in: from behind, tipped 45 degrees up (it leans 35 degrees).
GATE_VIEW = ('tilt', 45, 90)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). Every seam is the mean of the source's two sides. "Followed"
# means with blender/cast_follow.py (the lowest point of the height's short waves on lines across the seam, or for
# a brink the place the height steps most).
MEASURED = {
    # The front door's front shut line, followed from the sill's line up to the belt: 0.8-1.8 mm deep above y = 0,
    # under 0.3 mm below it, where it runs straight. The last point runs it on to the foot of the A-pillar.
    'door_front': ('side', [(0.6745, -0.27), (0.6745, -0.22), (0.6745, -0.16), (0.6740, -0.10), (0.6745, -0.04),
                            (0.6735, 0.0), (0.6720, 0.04), (0.6700, 0.08), (0.6695, 0.12), (0.6660, 0.15),
                            (0.6620, 0.18), (0.6600, 0.20), (0.6575, 0.22), (0.6560, 0.24), (0.6550, 0.26),
                            (0.6540, 0.28), (0.6535, 0.30), (0.6532, 0.308)]),
    # The shut line between the front door and the rear one, followed: 1-3 mm deep on the flank and on up the
    # black post between the windows to the roof's edge. Below y = 0.1 it is noisy and its points are evened.
    'door_mid': ('side', [(-0.4020, -0.27), (-0.4000, -0.24), (-0.3920, -0.16), (-0.3900, -0.08), (-0.3900, 0.0),
                          (-0.3920, 0.08), (-0.4000, 0.12), (-0.4030, 0.16), (-0.4060, 0.20), (-0.4085, 0.24),
                          (-0.4110, 0.28), (-0.4155, 0.32), (-0.4245, 0.36), (-0.4310, 0.40), (-0.4350, 0.44),
                          (-0.4390, 0.48), (-0.4440, 0.52), (-0.4485, 0.56), (-0.4535, 0.60), (-0.4575, 0.64),
                          (-0.4590, 0.68), (-0.4600, 0.72), (-0.4610, 0.79)]),
    # The gap between the doors' lower edge and the side skirt, 3-8 mm deep, followed: from the rear arch to the
    # front one, under the doors and the wing. It starts and ends on the arches' lips.
    'sill': ('side', [(-1.066, -0.2320), (-1.00, -0.2325), (-0.90, -0.2315), (-0.80, -0.2340), (-0.70, -0.2360),
                      (-0.60, -0.2380), (-0.50, -0.2390), (-0.40, -0.2415), (-0.30, -0.2435), (-0.20, -0.2450),
                      (-0.10, -0.2455), (0.0, -0.2460), (0.10, -0.2475), (0.20, -0.2490), (0.30, -0.2495),
                      (0.40, -0.2505), (0.50, -0.2515), (0.60, -0.2525), (0.70, -0.2520), (0.722, -0.2520)]),
    # The upper outer edge of the doors' window frames, where the black frames end and the painted roof and
    # pillars start: from the foot of the A-pillar up the pillar, back along the roof and down the rear door's
    # sloping rear edge to the top of its shut line. Up the A-pillar it is the ridge the frame ends on, read off
    # sections along the car; along the roof the step up from the frame to the gutter (followed, 5-8 mm); over
    # the rear door the gutter's ridge; down the C-pillar the change from black to paint in the source's colours.
    # Within half a centimetre.
    'cant_rail': ('side', [(0.667, 0.288), (0.6535, 0.300), (0.601, 0.34), (0.5305, 0.40), (0.460, 0.46), (0.390, 0.52),
                           (0.320, 0.58), (0.250, 0.64), (0.185, 0.695), (0.150, 0.718), (0.10, 0.7285),
                           (-0.02, 0.7405), (-0.14, 0.7510), (-0.26, 0.7595), (-0.38, 0.7645), (-0.50, 0.7720),
                           (-0.60, 0.7755), (-0.80, 0.7795), (-1.00, 0.7775), (-1.060, 0.7740), (-1.1023, 0.72),
                           (-1.1471, 0.66), (-1.2128, 0.58), (-1.2776, 0.50), (-1.3394, 0.42), (-1.375, 0.385),
                           (-1.401, 0.36), (-1.415, 0.347)]),
    # The front door's glass, all round: along the belt 3 mm above its brink (a step of 13-15 mm in to the glass,
    # followed as the place the height drops most), up a line behind the mirror (PLACED: the mirror hides the
    # corner), back up the pillar's frame (a step of 2 mm, followed), along the upper frame (the change from glass
    # to black in the source's colours) and down the post's frame (a step of 6-10 mm, followed).
    'front_glass': ('side', [(-0.349, 0.337), (-0.24, 0.332), (-0.16, 0.3285), (-0.08, 0.325), (0.0, 0.322),
                             (0.08, 0.3185), (0.16, 0.315), (0.24, 0.3115), (0.32, 0.308), (0.40, 0.304),
                             (0.50, 0.2995), (0.50, 0.405), (0.458, 0.44), (0.410, 0.48), (0.3615, 0.52),
                             (0.313, 0.56), (0.270, 0.60), (0.2205, 0.64), (0.176, 0.675), (0.10, 0.6775),
                             (0.0, 0.6905), (-0.10, 0.7025), (-0.20, 0.7115), (-0.30, 0.7195), (-0.385, 0.724),
                             (-0.394, 0.70), (-0.388, 0.66), (-0.379, 0.62), (-0.3725, 0.58), (-0.367, 0.54),
                             (-0.362, 0.50), (-0.3575, 0.46), (-0.354, 0.42), (-0.351, 0.38), (-0.349, 0.337)],
                    True),
    # The rear door's rear shut line, 1-2 mm deep, followed: from the arch's lip up to the belt, where the door's
    # frame turns up along the C-pillar.
    'door_rear': ('side', [(-1.4055, 0.128), (-1.4035, 0.14), (-1.4040, 0.18), (-1.4030, 0.22), (-1.4025, 0.26),
                           (-1.4025, 0.30), (-1.4020, 0.34), (-1.4010, 0.36), (-1.4005, 0.375)]),
    # The rear arch's opening: the crest of the lip round it, from blender/cast_wheel.py. In two at the rear
    # door's shut line: the door's part, forwards and down to the skirt, and the rear wing's, back and down to
    # the bumper's seam.
    'arch_rear_door': ('side', [(-1.430, 0.1365), (-1.406, 0.134), (-1.365, 0.130), (-1.325, 0.122),
                                (-1.285, 0.110), (-1.247, 0.093), (-1.208, 0.073), (-1.174, 0.045),
                                (-1.144, 0.012), (-1.117, -0.025), (-1.097, -0.066), (-1.082, -0.111),
                                (-1.071, -0.158), (-1.061, -0.208), (-1.058, -0.245)]),
    # The rear door's glass and the fixed quarter light behind the bar in its frame: along the belt as the front
    # door's, the frames' edges as steps of 6-10 mm (followed) and as the change from black to glass in the
    # source's colours (the upper edges and the quarter light's sloping one).
    'rear_glass': ('side', [(-1.0175, 0.3745), (-0.92, 0.371), (-0.84, 0.368), (-0.76, 0.3645), (-0.68, 0.362),
                            (-0.60, 0.359), (-0.52, 0.3565), (-0.467, 0.355), (-0.469, 0.40), (-0.4755, 0.48),
                            (-0.4825, 0.56), (-0.4915, 0.64), (-0.4965, 0.68), (-0.501, 0.72), (-0.503, 0.734),
                            (-0.60, 0.7335), (-0.70, 0.7355), (-0.80, 0.7365), (-0.90, 0.7365), (-1.00, 0.7365),
                            (-1.021, 0.7365), (-1.0225, 0.68), (-1.0195, 0.60), (-1.0175, 0.50), (-1.0175, 0.42),
                            (-1.0175, 0.3745)], True),
    'quarter_glass': ('side', [(-1.305, 0.383), (-1.24, 0.381), (-1.16, 0.379), (-1.08, 0.3765), (-1.0555, 0.376),
                               (-1.0555, 0.50), (-1.0555, 0.62), (-1.0555, 0.700), (-1.068, 0.698),
                               (-1.0985, 0.66), (-1.130, 0.62), (-1.161, 0.58), (-1.1905, 0.54), (-1.221, 0.50),
                               (-1.2535, 0.46), (-1.2805, 0.42), (-1.305, 0.383)], True),
    # The windscreen, all round its left half: from the middle of its upper edge out, round its upper corner, down
    # its side, round its lower corner and back along its lower edge to the middle. Its lower edge and lower corner,
    # up to z = 0.50, were DRAWN BY HAND on a sheet (2026-12-03): the outer line of the black seal round the glass,
    # which the glass is cast out to; the black is laid on it. The side above that is the change from glass to seal
    # in the source's colours, moved out by the seal's width, which was not drawn there: 35 mm where the drawn
    # line ends, evenly less to 15 mm at the upper corner (PLACED). The upper edge is a groove 0.6-0.8 mm deep
    # (followed). The recipe cuts the line in two at the foot of the A-pillar, 'screen_upper' and 'screen_lower'.
    'screen': ('top', [(-0.02, 0.2105), (0.02, 0.2105), (0.08, 0.2095), (0.14, 0.2075), (0.20, 0.2050),
                       (0.26, 0.2005), (0.32, 0.1970), (0.38, 0.1925), (0.44, 0.1885), (0.483, 0.191),
                       (0.512, 0.203), (0.5285, 0.225), (0.5453, 0.26), (0.568, 0.30), (0.5981, 0.36),
                       (0.6261, 0.42), (0.6542, 0.48), (0.6626, 0.5010), (0.6682, 0.5173), (0.6736, 0.5337),
                       (0.6788, 0.5502), (0.6837, 0.5672), (0.6905, 0.5837), (0.6930, 0.6002), (0.6898, 0.6167),
                       (0.6819, 0.6337), (0.6706, 0.6502), (0.6567, 0.6667), (0.6408, 0.6831), (0.6062, 0.6947),
                       (0.5727, 0.7059), (0.5388, 0.7167), (0.5053, 0.7265), (0.4718, 0.7356), (0.4378, 0.7441),
                       (0.4042, 0.7517), (0.3708, 0.7587), (0.3368, 0.7650), (0.3032, 0.7705), (0.2692, 0.7753),
                       (0.2357, 0.7794), (0.2022, 0.7825), (0.1683, 0.7851), (0.1347, 0.7870), (0.1012, 0.7880),
                       (0.0673, 0.7885), (0.0338, 0.7880), (0.0, 0.7870), (-0.02, 0.7870)]),
    # Where the roof ends over the C-pillar, from the rear door's frame back beside the spoiler's blade to the rear
    # screen's upper edge, where it runs on across the tailgate's drawn edge. PLACED, not measured: the source has
    # no seam there (the car's roof is joined to its sides). The recipe starts it on the point the doors' frames'
    # edge turns down on.
    'cpillar_top': ('top', [(0.538, -1.10), (0.533, -1.25), (0.527, -1.40), (0.524, -1.44), (0.526, -1.47),
                            (0.534, -1.50), (0.545, -1.52)]),
    # The roof's rear edge: the foot of the roof spoiler's blade, 7 mm ahead of where its ramp starts to rise, read
    # off sections along the car. The blade stands on what lies behind this line, down to the rear screen.
    'roof_rear': ('top', [(-0.02, -1.318), (0.0, -1.318), (0.25, -1.318), (0.50, -1.318), (0.58, -1.318)]),
    # The rear screen's glass, in three: its lower edge from the car's middle out, its side up to its upper corner
    # and its upper edge back to the middle, under the spoiler's blade. The source's rear screen is a torn surface
    # with holes through it, and its edges are the change between glass and paint (below and at the sides) or the
    # black seal (above) in the source's colours, seen from behind. Within a centimetre. The lower edge is run on
    # past the screen's corner to the tailgate's edge: the fold between the tailgate's rear face and its frame
    # beside the screen. It is PLACED straight across at its corners' height (Simon's line on a picture of the
    # game, 2026-12-03): the colours had it 4 cm higher at the car's middle, where the source has the wiper.
    'gate_glass_low': ('rear', [(-0.02, 0.455), (0.0, 0.455), (0.20, 0.455), (0.40, 0.455), (0.58, 0.455),
                                (0.615, 0.455), (0.635, 0.455), (0.665, 0.4545), (0.68, 0.454)]),
    'gate_glass_side': ('rear', [(0.623, 0.440), (0.615, 0.455), (0.5765, 0.54), (0.5485, 0.60), (0.5115, 0.66),
                                 (0.479, 0.72), (0.459, 0.7575), (0.451, 0.772)]),
    'gate_glass_top': ('rear', [(0.475, 0.757), (0.459, 0.7575), (0.25, 0.7595), (0.05, 0.7635), (-0.02, 0.7635)]),
    # The tailgate's lower edge over the rear bumper, 1 cm above the brink of the bumper's upper face (a ledge
    # 11 cm deep), read off sections: from the car's middle out to the tail lamp.
    'gate_low': (REAR_VIEW, [(-0.02, 0.102), (0.0, 0.102), (0.30, 0.102), (0.50, 0.102), (0.62, 0.102)]),
    # The tailgate's side edge, DRAWN BY HAND on a sheet seen from behind (2026-12-03; the source's tailgate and
    # rear wings are one surface): from the bumper up the tail lamp's inner end, out round the lamp's upper corner
    # and up the C-pillar beside the rear screen, 4-5 cm outside the glass, to the roof spoiler's end (its last
    # 2 cm, in under the blade's end, are left off: seen from behind the line lay on the hollow under the blade).
    'gate_side': ('rear', [(0.6384, 0.085), (0.6384, 0.1008), (0.6415, 0.1272), (0.6445, 0.1542), (0.6467, 0.1807),
                           (0.6485, 0.2077), (0.6495, 0.2342), (0.6502, 0.2612), (0.6500, 0.2877), (0.6495, 0.3147),
                           (0.6485, 0.3412), (0.6465, 0.3683), (0.6440, 0.3947), (0.6455, 0.4050), (0.6561, 0.4204),
                           (0.6525, 0.4422), (0.6471, 0.4642), (0.6410, 0.4862), (0.6342, 0.5077), (0.6268, 0.5297),
                           (0.6184, 0.5515), (0.6095, 0.5732), (0.5996, 0.5953), (0.5890, 0.6173), (0.5778, 0.6387),
                           (0.5656, 0.6608), (0.5528, 0.6825), (0.5391, 0.7042), (0.5246, 0.7262)]),
    # The tail lamp, a block round the rear corner with level edges and upright ends, as a photograph of the car
    # has it (pointed to 2026-12-03). Its inner end and the height of its upper edge were DRAWN BY HAND on the sheet
    # seen from behind (a closed line, whose outer side was the body's outline there: seen from behind the lamp
    # goes out of sight round the corner). Its upper and lower edges are run level round the corner in the
    # unrolled view, and its outer end is PLACED on the flank, 11 cm round the corner from the drawn outline
    # (z = -1.93): the source's own lens, by its colours, is 3 cm lower and ends 2 cm short of that.
    'lamp_top': (REAR_VIEW, [(0.560, 0.4035), (0.600, 0.4035), (0.660, 0.4035), (0.700, 0.4035), (0.715, 0.4035)]),
    'lamp_low': (REAR_VIEW, [(0.560, 0.0950), (0.600, 0.0950), (0.660, 0.0960), (0.700, 0.0980), (0.715, 0.0980)]),
    'lamp_outer': (REAR_VIEW, [(0.700, 0.420), (0.700, 0.4035), (0.700, 0.25), (0.700, 0.085)]),
    'lamp_in': ('rear', [(0.6384, 0.085), (0.6384, 0.1008), (0.6415, 0.1272), (0.6445, 0.1542), (0.6467, 0.1807),
                         (0.6485, 0.2077), (0.6495, 0.2342), (0.6502, 0.2612), (0.6500, 0.2877), (0.6495, 0.3147),
                         (0.6485, 0.3412), (0.6465, 0.3683), (0.6440, 0.3947), (0.6435, 0.4150)]),
    # The rear wing's lower edge over the rear bumper, 1 cm above the step the bumper stands 2-9 cm proud of it by,
    # read off sections: from the tail lamp round the corner and forwards towards the arch's lip (the last stretch to
    # the lip is a straight edge: the seam's own points there fell into the arch).
    'quarter_bumper': (REAR_VIEW, [(0.640, 0.100), (0.75, 0.099), (0.80, 0.097), (0.85, 0.095)]),
    'arch_rear': ('side', [(-1.385, 0.1315), (-1.406, 0.134), (-1.447, 0.137), (-1.489, 0.134), (-1.532, 0.129),
                           (-1.575, 0.118), (-1.618, 0.100), (-1.632, 0.090)]),
    # The side skirt under the doors: its ends on the arches' lips and its lower edge, 7 mm above the body's (it
    # rolls in under the car), read off sections. Its upper edge is the gap 'sill'.
    'skirt_front': ('side', [(0.716, -0.235), (0.716, -0.29), (0.716, -0.35)]),
    'skirt_rear': ('side', [(-1.054, -0.215), (-1.054, -0.29), (-1.054, -0.35)]),
    'skirt_low': ('side', [(-1.09, -0.324), (-0.80, -0.325), (0.0, -0.330), (0.50, -0.335), (0.75, -0.337)]),
    # The front bumper, in the front end's unrolled view. Its lower edge, 4 mm above the underside of its lip, read
    # off sections. The brink of its upper face (followed as the place the face turns 45 degrees): the face is cast
    # up to it and the upper face from it, back to 'bumper_shelf'. Its end on the front arch's lip, the lip's own
    # line (blender/cast_wheel.py) run on straight down.
    'bumper_low': (FRONT_VIEW, [(-0.02, -0.328), (0.0, -0.328), (0.30, -0.328), (0.50, -0.328), (0.60, -0.335),
                                (0.70, -0.343), (0.80, -0.343), (0.856, -0.336)]),
    'bumper_crest': (FRONT_VIEW, [(-0.02, -0.039), (0.0, -0.039), (0.26, -0.039), (0.50, -0.0385), (0.58, -0.035),
                                  (0.66, -0.0275), (0.74, -0.0215), (0.82, -0.017), (0.90, -0.0125),
                                  (0.938, -0.0105)]),
    'arch_front_low': ('side', [(1.342, 0.012), (1.353, -0.010), (1.388, -0.066), (1.410, -0.111), (1.431, -0.160),
                                (1.435, -0.212), (1.436, -0.28), (1.436, -0.345)]),
    # The rear edge of the front bumper's upper face, seen from above: the foot of the wall under the grille (8 cm
    # behind the bumper's face), on under the headlamps, and round the corner 4 mm outside the wing's flank, which
    # the bumper stands 2-4 cm proud of, to the arch. Read off sections.
    'bumper_shelf': ('top', [(-0.02, 1.812), (0.0, 1.812), (0.20, 1.812), (0.378, 1.808), (0.385, 1.790),
                             (0.40, 1.772), (0.50, 1.768), (0.60, 1.757), (0.645, 1.748), (0.676, 1.732),
                             (0.694, 1.70), (0.729, 1.60), (0.782, 1.45), (0.807, 1.37), (0.814, 1.345)]),
    # The wall behind the front bumper's upper face, which the grille and the headlamps' surround stand on: from
    # just under the upper face (y = -0.027) up to them. PLACED as two flat pieces at the depths sections give:
    # 8 cm behind the bumper's face under the grille and 14 cm behind it under the surround. Neither is painted
    # (Simon's drawing on the front picture, 2026-12-03): the one under the grille is the frame's bright foot and
    # the one under the lamps is black, the surround's own foot, as on the source, where the paint does not come
    # up onto the face.
    'wall_grille': (FRONT_VIEW, [(-0.02, -0.032), (0.0, -0.032), (0.379, -0.032), (0.379, 0.010), (0.0, 0.010),
                                 (-0.02, 0.010)], True),
    'wall_housing': (FRONT_VIEW, [(0.379, -0.032), (0.609, -0.032), (0.609, 0.008), (0.379, 0.008),
                                  (0.379, -0.032)], True),
    # A black back behind the whole front face, 3 cm behind the surround's face and on round the corner inside the
    # wing's front end: what shows between the grille, the lamps, the bonnet's lip, the wing and the bumper is dark,
    # as on the car, and not a way in. It goes 12 cm below the bumper's upper face: from above one looks down
    # behind that face, between it and the walls.
    'face_back': (FRONT_VIEW, [(-0.02, -0.15), (0.0, -0.15), (0.665, -0.15), (0.665, 0.178), (0.0, 0.178),
                               (-0.02, 0.178)], True),
    # The openings in the front bumper, read off the unrolled maps of the source's height and colours: the intake
    # round the number plate, with a mesh behind it; the wide intake under it, with bars across; the indicator
    # unit, an amber lens with a dark one inside it; and the square fog lamp.
    'intake_up': (FRONT_VIEW, [(-0.02, -0.047), (0.0, -0.047), (0.335, -0.047), (0.345, -0.057), (0.345, -0.165),
                               (0.335, -0.175), (0.0, -0.175), (-0.02, -0.175)], True),
    'intake_low': (FRONT_VIEW, [(-0.02, -0.203), (0.0, -0.203), (0.40, -0.203), (0.41, -0.213), (0.41, -0.29),
                                (0.40, -0.30), (0.0, -0.30), (-0.02, -0.30)], True),
    'blinker': (FRONT_VIEW, [(0.377, -0.062), (0.61, -0.062), (0.61, -0.128), (0.377, -0.128), (0.377, -0.062)],
                True),
    'blinker_dark': (FRONT_VIEW, [(0.377, -0.062), (0.525, -0.062), (0.525, -0.128), (0.377, -0.128),
                                  (0.377, -0.062)], True),
    'blinker_amber': (FRONT_VIEW, [(0.529, -0.062), (0.61, -0.062), (0.61, -0.128), (0.529, -0.128),
                                   (0.529, -0.062)], True),
    'fog': (FRONT_VIEW, [(0.43, -0.202), (0.52, -0.202), (0.52, -0.285), (0.43, -0.285), (0.43, -0.202)], True),
    # The grille between the headlamps, a bright frame round a black mesh, and the black surround of the
    # headlamps beside it, read off the unrolled maps. The surround's outer end is the wing's front end. Their
    # upper edges are PLACED 1 cm above the source's, in under the bonnet's lip, so that no slot shows over them.
    'grille_top': (FRONT_VIEW, [(-0.02, 0.172), (0.0, 0.172), (0.36, 0.172), (0.39, 0.172)]),
    'grille_end': (FRONT_VIEW, [(0.378, 0.185), (0.378, 0.172), (0.378, 0.008), (0.378, -0.005)]),
    'grille_low': (FRONT_VIEW, [(-0.02, 0.008), (0.0, 0.008), (0.36, 0.008), (0.39, 0.008)]),
    'grille_mesh': (FRONT_VIEW, [(0.022, 0.022), (0.358, 0.022), (0.358, 0.148), (0.022, 0.148), (0.022, 0.022)],
                    True),
    # The headlamps' black surround, seen from straight ahead, car (x, y): from the grille's end out to the wing's
    # front end and from the bumper's upper face up in under the bonnet's lip, read off maps of the source's height
    # and colours in that view.
    'housing': ('front', [(0.383, 0.0), (0.662, 0.0), (0.662, 0.172), (0.383, 0.172), (0.383, 0.0)], True),
    # The four round headlamps, as circles written out in the same view: two a side, each 126 mm across, their
    # middles 134 mm apart, read off those maps. On the source each is a lens 118 mm across in a raised ring
    # 134 mm across, and the two rings touch; the circle is between the two, so that the surround keeps a bar
    # 8 mm wide between the lamps (an opening needs room). They were first written as circles in
    # the unrolled view, where a length across the car is stretched round the corner: the lamps came out oval.
    'head_inner': ('front', [(0.52, 0.073), (0.5162, 0.0945), (0.5053, 0.1135), (0.4885, 0.1276), (0.4679, 0.135), (0.4461, 0.135), (0.4255, 0.1276), (0.4087, 0.1135), (0.3978, 0.0945), (0.394, 0.073), (0.3978, 0.0515), (0.4087, 0.0325), (0.4255, 0.0184), (0.4461, 0.011), (0.4679, 0.011), (0.4885, 0.0184), (0.5053, 0.0325), (0.5162, 0.0515), (0.52, 0.073)], True),
    'head_outer': ('front', [(0.654, 0.073), (0.6502, 0.0945), (0.6393, 0.1135), (0.6225, 0.1276), (0.6019, 0.135), (0.5801, 0.135), (0.5595, 0.1276), (0.5427, 0.1135), (0.5318, 0.0945), (0.528, 0.073), (0.5318, 0.0515), (0.5427, 0.0325), (0.5595, 0.0184), (0.5801, 0.011), (0.6019, 0.011), (0.6225, 0.0184), (0.6393, 0.0325), (0.6502, 0.0515), (0.654, 0.073)], True),
    # The rear bumper, in the rear end's unrolled view, as the front one: its lower edge and its end on the rear
    # arch's lip; and, seen from above, the rear edge of its upper face: the foot of the tailgate (a ledge 11 cm
    # deep) and round the corner 4 mm outside the rear wing's flank.
    'rear_bumper_low': (REAR_VIEW, [(-0.02, -0.257), (0.0, -0.257), (0.30, -0.257), (0.50, -0.257), (0.60, -0.265),
                                    (0.70, -0.276), (0.80, -0.282), (0.818, -0.283)]),
    'arch_rear_low': ('side', [(-1.625, 0.096), (-1.655, 0.072), (-1.688, 0.039), (-1.717, 0.002),
                               (-1.732, -0.043), (-1.743, -0.089), (-1.753, -0.135), (-1.758, -0.182),
                               (-1.760, -0.24), (-1.760, -0.2845)]),
    'rear_shelf': ('top', [(-0.02, -2.056), (0.0, -2.056), (0.50, -2.056), (0.60, -2.050), (0.66, -2.035),
                           (0.70, -2.015), (0.722, -1.99), (0.75, -1.93), (0.785, -1.85), (0.816, -1.70),
                           (0.822, -1.64)]),
    # The bonnet's edge beside the wing, DRAWN BY HAND on a sheet seen from above (2026-12-03): this source has no
    # shut line there, its bonnet and wings are one surface. From the bonnet's rear corner, which is sharp, to the
    # front corner; behind the rear corner it is run on straight to the foot of the A-pillar, as the wing's edge
    # against the scuttle (PLACED).
    'bonnet_side': ('top', [(0.690, 0.64), (0.690, 0.70), (0.690, 0.745), (0.6903, 0.775), (0.6900, 0.8005),
                            (0.6898, 0.8310), (0.6890, 0.8742), (0.6883, 0.9182), (0.6870, 0.9617), (0.6857, 1.0057),
                            (0.6840, 1.0497), (0.6820, 1.0933), (0.6800, 1.1372), (0.6775, 1.1807), (0.6746, 1.2248),
                            (0.6715, 1.2688), (0.6683, 1.3122), (0.6645, 1.3562), (0.6605, 1.4002), (0.6564, 1.4437),
                            (0.6516, 1.4878), (0.6467, 1.5313), (0.6415, 1.5753), (0.6357, 1.6193), (0.6298, 1.6627),
                            (0.6234, 1.7067), (0.6168, 1.7502), (0.6145, 1.7650)]),
    # The bonnet's rear edge against the scuttle, 0.6-1.8 mm deep, followed out to x = 0.57. From there, where it
    # fades, to the bonnet's rear corner it was DRAWN BY HAND on the same sheet (the drawn line lies on the
    # followed one within a millimetre between x = 0.4 and 0.57, and 4-6 mm behind it nearer the middle, where the
    # groove is kept). The first point is short of the car's middle and the last past the corner.
    'bonnet_rear': ('top', [(-0.02, 0.9200), (0.03, 0.9195), (0.06, 0.9175), (0.09, 0.9155), (0.12, 0.9140),
                            (0.15, 0.9130), (0.18, 0.9110), (0.21, 0.9080), (0.24, 0.9035), (0.27, 0.8995),
                            (0.30, 0.8935), (0.33, 0.8875), (0.36, 0.8830), (0.39, 0.8730), (0.42, 0.8650),
                            (0.45, 0.8565), (0.48, 0.8480), (0.51, 0.8380), (0.54, 0.8295), (0.57, 0.8210),
                            (0.5978, 0.8106), (0.6258, 0.8002), (0.6538, 0.7905), (0.6723, 0.7820),
                            (0.6847, 0.7770), (0.700, 0.771)]),
    # The bonnet's front edge, 5 mm behind its brink: over the grille (a drop of 8 cm onto the grille's frame, read
    # off sections along the car) and over the headlamps (a drop of 17 cm, followed).
    'bonnet_front': ('top', [(0.66, 1.7475), (0.63, 1.754), (0.60, 1.758), (0.57, 1.761), (0.51, 1.766),
                             (0.45, 1.771), (0.39, 1.7755), (0.36, 1.777), (0.30, 1.780), (0.20, 1.787),
                             (0.10, 1.792), (0.0, 1.792), (-0.02, 1.792)]),
    # The wing's front end beside the headlamps' black surround, 3-4 mm behind the brink it ends on (a step of
    # 2 cm in), read off sections along the car; above the lamps it runs on up to the bonnet's front corner.
    'wing_front': ('side', [(1.733, -0.0078), (1.733, 0.03), (1.733, 0.08), (1.737, 0.13), (1.740, 0.16),
                            (1.742, 0.20)]),
    # The wing's lower edge over the front bumper on the flank, from the arch forwards to the corner: 4 mm above an
    # open gap 2-4 mm wide, read off sections (a seam in the gap itself has no surface to lie on). The bumper's
    # top stands 2-4 cm proud of the wing below it. It starts on the arch's lip.
    'wing_bumper': ('side', [(1.338, 0.0062), (1.37, 0.005), (1.45, 0.003), (1.53, 0.001), (1.60, -0.001),
                             (1.66, -0.003), (1.72, -0.005), (1.745, -0.006)]),
    # The wing's rear upper edge round the foot of the A-pillar, from the top of the door's shut line in to the
    # bonnet's line. PLACED: the source's wing, scuttle and pillar are one surface there.
    'pillar_foot': ('top', [(0.790, 0.6535), (0.770, 0.6535), (0.750, 0.655), (0.735, 0.658), (0.715, 0.662),
                            (0.690, 0.664), (0.655, 0.664), (0.630, 0.664)]),
    # The front arch's opening: the crest of the lip round it, from the skirt over the wheel and down to the
    # bumper's seam. From blender/cast_wheel.py (the last place the source steps out by over 25 mm along rays from
    # the wheel's middle); over the wheel, where the source's steered tyre stands out past the lip, read off
    # sections up through the lip on the side the tyre is tucked in on.
    'arch_front': ('side', [(0.7195, -0.2640), (0.7195, -0.2520), (0.720, -0.183), (0.728, -0.136), (0.739, -0.091), (0.758, -0.049),
                            (0.785, -0.012), (0.815, 0.020), (0.846, 0.049), (0.90, 0.074), (0.95, 0.094),
                            (1.00, 0.109), (1.062, 0.121), (1.11, 0.118), (1.15, 0.109), (1.20, 0.092),
                            (1.25, 0.070), (1.302, 0.042), (1.339, 0.013), (1.353, -0.010)]),
}
# What a panel's surface is carried on under: parts of their own later, or left off.
WITHOUT = {
    # The front door's handle in its pocket, seen from the side.
    'front_handle': ('side', [(-0.36, 0.215), (-0.17, 0.215), (-0.17, 0.305), (-0.36, 0.305), (-0.36, 0.215)]),
    # The rear door's handle.
    'rear_handle': ('side', [(-1.375, 0.255), (-1.205, 0.255), (-1.205, 0.345), (-1.375, 0.345), (-1.375, 0.255)]),
    # The wipers and the black field they lie in at the windscreen's foot, seen from above: the glass is one even
    # sheet under them.
    'wipers': ('top', [(-0.01, 0.64), (0.70, 0.56), (0.70, 0.80), (-0.01, 0.80), (-0.01, 0.64)]),
    # The washer nozzle in the middle of the scuttle.
    'nozzle': ('top', [(-0.01, 0.795), (0.06, 0.795), (0.06, 0.875), (-0.01, 0.875), (-0.01, 0.795)]),
    # The number plate's well in the tailgate, seen from behind, its left half from the car's middle and back to it.
    # PLACED, with the measures of Simon's photos of the car's rear (2026-12-03) against the tail lamps and the
    # tailgate's height: 0.76 m wide, 18.5 cm high, its upper edge 3.5 cm under the tailgate's fold, and sunk 15 mm.
    # The source has only a frame there, as a faint line, and has it wider and lower (1.0 m by 15 cm).
    'plate_well': ('rear', [(-0.02, 0.385), (0.0, 0.385), (0.38, 0.385), (0.38, 0.20), (0.0, 0.20), (-0.02, 0.20)]),
    # The small lamp on the tailgate and the script on it (left off: the car is fictional), seen from behind. The
    # badge over them has no box: it is under the casting's 4 mm, and carried on under a box at the car's middle,
    # against the panel's upper edge, the surface stood a centimetre in.
    'gate_lamp': ('rear', [(0.39, 0.24), (0.51, 0.24), (0.51, 0.35), (0.39, 0.35), (0.39, 0.24)]),
    'gate_script': ('rear', [(0.46, 0.165), (0.56, 0.165), (0.56, 0.225), (0.46, 0.225), (0.46, 0.165)]),
    # The bar between the lower intake's end and the fog lamp, where the source has a slot that rays pass into the
    # car by: the bumper is cast even across it.
    'intake_corner': (FRONT_VIEW, [(0.385, -0.30), (0.428, -0.30), (0.428, -0.18), (0.385, -0.18), (0.385, -0.30)]),
    # The source's front number plate, which stands in front of the upper intake. (Its rear one lies on the bumper,
    # which is cast plain; the car's rear plate is in the tailgate's well.)
    'front_plate': (FRONT_VIEW, [(-0.02, -0.17), (0.285, -0.17), (0.285, -0.05), (-0.02, -0.05), (-0.02, -0.17)]),
    # The indicator repeater on the wing.
    'repeater': ('side', [(0.765, 0.185), (0.835, 0.185), (0.835, 0.225), (0.765, 0.225), (0.765, 0.185)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): between the two only panel() is called, and plain_bumper()
# for the rear bumper, which a subset therefore always has.

bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
# The same without what stands free of the body and hides it from a view: the roof spoiler's blade (every triangle
# wholly above y = 0.818 behind z = -1.30), which the roof and the rear screen run in under, and the door mirrors'
# housings (wholly outside |x| = 0.722 in the box round each, above the belt), which hide the A-pillar's foot and
# the front corner of the door's window from the side, and the roof aerial with its foot (what stands 4 mm over the
# roof on the car's middle), which is left off. Every seam is put on this one and the body is cast from it.
shell = Source.__new__(Source)
shell.co = source.co
_x, _z, _y = np.abs(source.co[:, 0]), -source.co[:, 1], source.co[:, 2]
_roof = np.interp(_z, (-0.36, -0.20, 0.0, 0.10), (0.813, 0.803, 0.788, 0.777))  # the roof's height on the car's middle
_off = (((_y > 0.818) & (_z < -1.30) & (_x < 0.57)) | ((_y > _roof + 0.004) & (_z > -0.36) & (_z < 0.12) & (_x < 0.03))
        | ((_x > 0.722) & (_z > 0.37) & (_z < 0.53) & (_y > 0.31) & (_y < 0.47)))
shell.tris = source.tris[~_off[source.tris].all(axis=1)]
shell.tree = BVHTree.FromPolygons(shell.co.tolist(), shell.tris.tolist())



class Whole(Source):
    """A source whose height at a place is the highest within 8 mm of it. The rear screen is cast from it, and its
    edges put on it: the source's rear screen is a torn surface with holes through it, which rays pass into the
    car by, and this one has them closed."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def height(self, view, uv, side=1):
        uv = np.asarray(uv, float)
        near = [Source.height(self, view, uv + (a, b), side) for a in (-0.008, 0, 0.008) for b in (-0.008, 0, 0.008)]
        return np.fmax.reduce(near)


whole = Whole(shell)


class Even(Source):
    """A source whose height is always the mean of the car's two sides, also where they differ by over 3 mm. The
    bumpers are cast from it: the source's two sides differ by millimetres all over them and neither has a detail
    the other lacks, so taking the lower side where they differ most gave a surface crumpled into patches."""

    def __init__(self, like):
        self.co, self.tris, self.tree = like.co, like.tris, like.tree

    def mean_height(self, view, uv, side=1):
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, (h + other) / 2))


class Sunk(Source):
    """A source lying `by` under another: the floor of a well in a panel, where the source has the well's outline
    and no depth."""

    def __init__(self, like, by):
        self.like, self.by = like, by

    def mean_height(self, view, uv, side=1):
        return self.like.mean_height(view, uv, side) - self.by

    def height(self, view, uv, side=1):
        return self.like.height(view, uv, side) - self.by


def plain_bumper(name, view, low, shelf, arch, along, stations, rows=(13, 5), belts=(-0.055, -0.235), brow=0.0775):
    """The rear bumper as one plain skin, from its lower seam `low` up its face, over its brink and in along its
    upper face to the seam `shelf`, and round the car to the seam `arch`; in its unrolled `view`, mirrored into
    one part. The source has a number plate's recess, a sunk panel and a black mesh at either end in it, so only
    what is plain on it is measured: two belts that are whole all along it (at the heights `belts`: under the
    plate's recess and under the sunk panels), each evened over 2 cm of its length, and the section between the
    places `along`, where nothing is let into it. Above the upper belt the section stands as it is on that belt;
    between the belts it is stretched from one to the other, since the face leans in more behind the car than
    along its flank; under the lower belt it is the lip, sized by its own height. Past `brow` the section is read
    from above (the brink and the upper face).

    The net is rows along the bumper and columns across it, at `stations` and three more out to the arch:
    `rows` below and above the brow, spaced by the section's length and by how much it turns (10 cm a radian).
    Cast as a panel, in a net grown where it was furthest off, the same surface came out mottled: the normals
    of neighbouring points at one height stood 2-5 degrees apart. Its face and its upper face were two pieces
    then, and stood 2-13 mm apart along the brink."""
    lift, flat, _ = frame(view, 1)
    like, over = Even(shell), Even(tail)
    arch = flat(seams[arch])[0]
    arch = arch[np.argsort(arch[:, 1])]
    low = flat(seams[low])[0]
    low = low[np.argsort(low[:, 0])]
    inner, inner_out = flat(seams[shelf])  # a seam seen from above: only its place along and out counts here
    inner_out = inner_out[np.argsort(inner[:, 0])]
    inner = np.sort(inner[:, 0])

    def evened(y, sigma, mirrored=False):
        n = int(3 * sigma)
        k = np.exp(-0.5 * (np.arange(-n, n + 1) / sigma)**2)
        y = np.concatenate([y[n:0:-1] if mirrored else np.full(n, y[0]), y, np.full(n, y[-1])])
        return np.convolve(y, k / k.sum(), mode='valid')

    def held(y):  # what is missing: between its neighbours inside, as the last one past the ends
        there = ~np.isnan(y)
        return np.interp(np.arange(len(y)), np.nonzero(there)[0], y[there])

    us, vs = np.arange(0.0, 0.951, 0.01), np.arange(-0.30, brow + 1e-9, 0.0025)
    H = np.array([like.mean_height(view, np.column_stack([us, np.full(len(us), v)])) for v in vs])
    with np.errstate(invalid='ignore'):  # in the wheel arch, or past the lip under the car
        H[(us[None] > np.interp(vs, arch[:, 1], arch[:, 0])[:, None] - 0.01) | (H < -0.05)] = np.nan
    upper, lower = (evened(held(H[np.abs(vs - v) < 0.0051].mean(axis=0)), 2, True) for v in belts)
    i1, i2 = (int(np.argmin(np.abs(vs - v))) for v in belts)
    k = np.nonzero((us > along[0] - 1e-9) & (us < along[1] + 1e-9))[0]
    ts = np.linspace(0, 1, 9)
    feet = np.interp(us[k], low[:, 0], low[:, 1])
    with np.errstate(all='ignore'), warnings.catch_warnings():
        warnings.simplefilter('ignore', RuntimeWarning)
        stands = held(np.nanmedian(H[:, k] - upper[k], axis=1))
        share = held(np.nanmedian((H[:, k] - upper[k]) / (lower[k] - upper[k]), axis=1))
        lip = held(np.nanmedian([[(np.interp(f + t * (belts[1] - f), vs, H[:, j]) - lower[j]) / (belts[1] - f)
                                  for t in ts] for j, f in zip(k, feet)], axis=0))
        # From above: the height at each distance in from the upper belt's line, along the whole bumper.
        ins = np.arange(stands[-1] - 0.004, -0.14, -0.0025)
        wide = us < along[1] + 1e-9
        Y = np.array([over.mean_height('top', frame('top')[1](lift(np.column_stack([us[wide], np.zeros(wide.sum())]),
                                                                    upper[wide] + d))[0]) for d in ins])
        Y[(Y < brow - 0.01) | (Y > 0.10)] = np.nan
        ledge = np.where((~np.isnan(Y)).sum(axis=1) >= 5, np.nanmedian(Y, axis=1), np.nan)
    ledge = evened(held(ledge), 2)
    lip -= lip[-1]
    print(f'{name}: its section stands {np.ptp(stands[i1:]) * 1000:.0f} mm deep above the upper belt, the lower belt '
          f'{(lower - upper)[0] * 1000:.0f} mm inside the upper behind the car and {(lower - upper)[k].mean() * 1000:.0f} mm '
          f'at the corner; its upper face lies at {ledge.min() * 1000:.0f}-{ledge.max() * 1000:.0f} mm')

    def section(u):
        """The section at a place along the bumper, as (height, distance out) at each row."""
        b1, b2, f = np.interp(u, us, upper), np.interp(u, us, lower), np.interp(u, low[:, 0], low[:, 1])
        foot = np.linspace(f + GAP / 2, belts[1], 9)[:-1]
        end = min(np.interp(u, inner, inner_out) + GAP / 2 - b1, ins[0] - 0.006)
        deep = ins[ins > end + 0.001]
        line = np.vstack([
            np.column_stack([foot, b2 + (belts[1] - f) * np.interp((foot - f) / (belts[1] - f), ts, lip)]),
            np.column_stack([vs[i2:i1 + 1], b1 + (b2 - b1) * share[i2:i1 + 1]]),
            np.column_stack([vs[i1 + 1:], b1 + stands[i1 + 1:]]),
            np.column_stack([np.interp(deep, ins[::-1], ledge[::-1]), b1 + deep]),
            [[np.interp(end, ins[::-1], ledge[::-1]), b1 + end]]])
        # Evened over 4 mm of its length, where its pieces meet at a slight angle; then the rows.
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        at = np.append(np.arange(0, s[-1], 0.002), s[-1])
        fine = np.column_stack([evened(np.interp(at, s, line[:, c]), 2) for c in (0, 1)])
        fine[0], fine[-1] = line[0], line[-1]
        d = np.diff(fine, axis=0)
        turn = np.abs(np.diff(np.unwrap(np.arctan2(d[:, 1], d[:, 0]))))
        m = np.concatenate([[0], np.cumsum(np.linalg.norm(d, axis=1) + 0.10 * np.append(turn, 0))])
        split = np.interp(s[len(foot) + len(vs) - i2 - 1], at, m)  # the brow
        want = np.concatenate([np.linspace(0, split, rows[0] + 1), np.linspace(split, m[-1], rows[1] + 1)[1:]])
        return np.column_stack([np.interp(want, m, fine[:, c]) for c in (0, 1)])

    def placed(u, row=None):
        r = section(u) if row is None else section(u)[row:row + 1]
        return np.column_stack([np.full(len(r), u), r])

    # Each row's own end on the arch's lip, and three columns from the last station out to it.
    n, last = sum(rows) + 1, stations[-1]
    ends = np.full(n, last + 0.05)
    for _ in range(3):
        ends = np.array([np.interp(section(e)[i, 0], arch[:, 1], arch[:, 0]) - GAP / 2 for i, e in enumerate(ends)])
    assert ends.min() > last + 0.01, f'{name}: the last station lies in the arch'
    seen = np.array([placed(u) for u in stations] + [np.vstack([placed(last + part * (e - last), i) for i, e in enumerate(ends)])
                                                     for part in (1 / 3, 2 / 3, 1)])  # [column, row]: along, height, out
    cols = len(seen)
    grid = lift(seen.reshape(-1, 3)[:, :2], seen.reshape(-1, 3)[:, 2]).reshape(cols, n, 3)
    skin = grid.reshape(-1, 3)
    middle = np.array([0.0, 1.75, -0.08])  # a point inside the bumper, in Blender's coordinates
    quads = [(c * n + r, (c + 1) * n + r, (c + 1) * n + r + 1, c * n + r + 1) for c in range(cols - 1) for r in range(n - 1)]
    faces = solid(skin, quads, middle)
    # The rolled edges, as a panel's: from each rim point out past the seam and down under the surface, 4 mm deep
    # along the lower seam and the upper face's, and 6 cm in black into the wheel arch. The lip's goes by the
    # surface's own normal; the other two by the view's ways, since the upper face narrows to nothing at the arch
    # and its rows give no normal there.
    def unit(v):
        return v / np.linalg.norm(v)

    rim = [(c, 0) for c in range(cols)] + [(cols - 1, r) for r in range(1, n)] + [(c, n - 1) for c in range(cols - 2, -1, -1)]
    under = []
    for c, r in rim:
        if r == 0:
            along_it = unit(grid[min(c + 1, cols - 1), r] - grid[max(c - 1, 0), r])
            up_it = unit(grid[c, 1] - grid[c, 0])
            normal = unit(np.cross(along_it, up_it))
            normal *= np.sign(normal @ (grid[c, r] - middle))
            under.append(grid[c, r] + (GAP / 2 + OVER) * ((c == cols - 1) * along_it - up_it) - DEPTH * normal)
        else:
            u, v, h = seen[c, r]
            top, end = r == n - 1, c == cols - 1
            under.append(lift(np.array([[u + end * (GAP / 2 + OVER), v - top * DEPTH]]),
                              h - (GAP / 2 + OVER if top else 0.06))[0])
    under = np.array(under)
    under[[0, -1], 0] = 0  # on the car's middle
    verts = np.vstack([skin, under])
    ways = {(f[i], f[(i + 1) % 3]) for f in faces for i in range(3)}
    lips, trims, sharp = [], [], []
    for i in range(len(rim) - 1):
        a, b = (rim[i][0] * n + rim[i][1], rim[i + 1][0] * n + rim[i + 1][1])
        ua, ub = len(skin) + i, len(skin) + i + 1
        if (a, b) not in ways:
            a, b, ua, ub = b, a, ub, ua
        (trims if rim[i][0] == rim[i + 1][0] == cols - 1 else lips).extend([(b, a, ua), (b, ua, ub)])
        sharp.append((a, b))
    on_middle = np.abs(verts[:, 0]) < 1e-9
    twin = np.where(on_middle, np.arange(len(verts)), len(verts) + np.cumsum(~on_middle) - 1)
    verts = np.vstack([verts, (verts * [-1, 1, 1])[~on_middle]])
    faces, lips, trims = (group + [tuple(int(twin[i]) for i in f)[::-1] for f in group] for group in (faces, lips, trims))
    sharp += [(twin[a], twin[b]) for a, b in sharp]
    part = built(name, verts, [(faces, 'paint', False), (lips, 'paint', True), (trims, 'black', True)], sharp,
                 np.zeros(len(verts), bool), False)
    part['joins'] = 1
    print(f'{name}: {len(faces)} triangles in {n - 1} rows and {2 * (cols - 1)} columns, and {len(lips) + len(trims)} in its rolled edges')
    return [part]


class Back(Source):
    """A flat surface at one height in whatever view it is asked in: the back of an opening the source has nothing
    whole in."""

    def __init__(self, at):
        self.at = at

    def mean_height(self, view, uv, side=1):
        return np.full(len(uv), self.at)

    height = mean_height


def below(top, ahead=None, behind=None):
    """The source without what lies wholly above the height `top`, ahead of or behind a place along the car: a
    bumper's upper face is cast from above, under the grille, the lamps or the tailgate that overhang it."""
    off = (_y > top) & ((_z > ahead) if ahead is not None else (_z < behind))
    part = Source.__new__(Source)
    part.co, part.tris = source.co, source.tris[~off[source.tris].all(axis=1)]
    part.tree = BVHTree.FromPolygons(part.co.tolist(), part.tris.tolist())
    return part


nose, tail = below(0.012, ahead=1.30), below(0.095, behind=-1.60)
# A seam's points are thinned to follow it within a millimetre: each point of a seam is two triangles of rolled edge
# on either side of it, and at the default half millimetre a third more were kept, for the source's own ripples.
seams = {name: seam(whole if name.startswith('gate_glass') else shell, line[0], line[1], corners=len(line) > 2,
                    tolerance=0.001) for name, line in MEASURED.items()}
seams.update({name: seam(shell, view, points, corners=True, tolerance=0.001)
              for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)


def cut(name, *at):
    """A seam in pieces, cut at its points nearest the car points (x, y, z) given, each piece ending on the
    point the next starts on."""
    line, pieces = seams[name], []
    for x, y, z in at:
        k = int(np.linalg.norm(line - (x, -z, y), axis=1).argmin())
        pieces.append(line[:k + 1])
        line = line[k:]
    return pieces + [line]


# The doors' frames' upper edge in three: up the A-pillar, along the roof and down the rear door's sloping rear
# edge beside the C-pillar.
seams['pillar_edge'], seams['roof_rail'], seams['c_edge'] = cut('cant_rail', (0.57, 0.718, 0.150), (0.54, 0.774, -1.060))
seams['cpillar_top'] = np.vstack([seams['roof_rail'][-1:], seams['cpillar_top']])
# The windscreen's lower edge lies under the wipers, and a seam's height is the source's: there it is put at the
# glass's own height instead, a surface of order 2 through the clear glass above the wipers, run on down.
_clear = np.array([(x, z) for x in np.arange(0.0, 0.50, 0.03) for z in np.arange(0.28, 0.66, 0.03)])
_at = shell.height('top', _clear)


def _terms(q):
    return np.column_stack([np.ones(len(q)), q[:, 0], q[:, 1], q[:, 0]**2, q[:, 0] * q[:, 1], q[:, 1]**2])


_glass = np.linalg.lstsq(_terms(_clear[~np.isnan(_at)]), _at[~np.isnan(_at)], rcond=None)[0]
_low = (-seams['screen'][:, 1] > 0.67) & (np.abs(seams['screen'][:, 0]) < 0.66)
seams['screen'][_low, 2] = _terms(seams['screen'][_low][:, :2] * [1, -1]) @ _glass
# The rear screen's lower edge is a placed line, across the source's wiper and the lower end of its torn glass, and
# a line's height is the source's too, steps and all. Out to the car's half width less 20 cm it is put on an even
# curve instead (order 4 along the line) through the source's own surface there, without the places that stand
# over 8 mm off the curve (holes, the glass's torn edge); from there it goes over evenly, in 12 cm, to the height
# it has as the other edges of the glass have theirs, which it meets at the corner.
_lift, _flat, _ = frame('rear', 1)
_uv, _h = _flat(seams['gate_glass_low'])
_x = np.arange(-0.02, 0.6801, 0.01)
_line = np.column_stack([_x, np.interp(_x, [0.635, 0.68], [0.455, 0.454])])
_true = shell.height('rear', _line)
_kept = np.abs(np.nan_to_num(_true, nan=9.0) - np.nanmedian(_true)) < 0.15
for _ in range(3):
    _curve = np.polyfit(_x[_kept], _true[_kept], 4)
    _kept &= np.abs(_true - np.polyval(_curve, _x)) < 0.008
_share = np.clip((_x - 0.48) / 0.12, 0, 1)
_even = (1 - _share) * np.polyval(_curve, _x) + _share * np.interp(_x, _uv[:, 0], _h)
print(f'gate_glass_low: an even curve through {_kept.sum()} of {len(_x)} places, '
      f'{1000 * np.abs(_true - np.polyval(_curve, _x))[_kept].max():.1f} mm off them at most; the line moved by up '
      f'to {1000 * np.abs(_even - np.interp(_x, _uv[:, 0], _h)).max():.1f} mm')
seams['gate_glass_low'] = thinned(_lift(_line, _even), 0.001)
# The windscreen's line in two where the A-pillar's foot crosses it, each run on a point past the cut so that it
# crosses the foot's seam: the upper edge and the side for the roof, the lower edge for the scuttle.
_foot = int(np.hypot(seams['screen'][:, 0] - 0.659, seams['screen'][:, 1] + 0.664).argmin())
seams['screen_upper'], seams['screen_lower'] = seams['screen'][:_foot + 2], seams['screen'][_foot - 1:][::-1]


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from its rear edge round its side to the middle of its front edge.
# The bulge down its middle and the slot across it are its own shape.
made = panel(shell, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', 'bonnet_front', [(0.0, 1.81), (0.0, 0.90)]],
             mirror=True, limit=1000, picture=picture('bonnet'))
# A front wing, unrolled round an axis inside it: from the door's shut line round the foot of the A-pillar, along
# the bonnet's line to the front corner, down beside the headlamps, back along the bumper's seam and over the
# arch, whose lip it ends on with an edge 8 cm deep, in to the wheel house. The widened arch is the wing's own
# shape.
made += panel(shell, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', '-wing_front', '-wing_bumper', ('-arch_front', 0.002, 0.08),
               '-sill'], pair=True, without=['repeater'], limit=700, picture=picture('wing'))
# A front door, seen from the side: from the skirt up its front shut line, up the A-pillar and back along the
# roof's edge to the post, and down the shut line to the rear door, with its window as an opening and the glass in
# the same part. The window's frame is the door's own, painted; its black is laid on it later.
made += panel(shell, seams, 'body_door_front', 'paint', 'side', ['sill', 'door_front', 'pillar_edge', 'roof_rail', '-door_mid'],
              pair=True, without=['front_handle'], openings=[['~front_glass']], sunk=0.016, limit=800,
              picture=picture('door_front'))
made += panel(shell, seams, 'body_door_front', 'glass', 'side', ['front_glass'], pair=True, rolled=False,
              order=3, limit=160)
# A rear door, as the front one: from the skirt up the shut line to the front door, back along the roof's edge
# and down its sloping rear edge beside the C-pillar, down its rear shut line and forwards along the arch's lip,
# which it ends on with an edge 8 cm deep. Its glass and the fixed quarter light are in the same part.
made += panel(shell, seams, 'body_door_rear', 'paint', 'side',
              ['sill', 'door_mid', 'roof_rail', 'c_edge', '-door_rear', ('arch_rear_door', 0.002, 0.08)], pair=True,
              without=['rear_handle'], openings=[['~rear_glass'], ['~quarter_glass']], sunk=0.016, limit=900,
              picture=picture('door_rear'))
for glass in ('rear_glass', 'quarter_glass'):
    made += panel(shell, seams, 'body_door_rear', 'glass', 'side', [glass], pair=True, rolled=False, order=3,
                  limit=80)
# The windscreen, seen from the front: its left half, one even sheet (a polynomial of order 3) that runs on under
# the wipers and the black field at its foot.
made += panel(shell, seams, 'body_screen', 'glass', 'front',
              ['screen', [(0.0, 0.30), (0.0, 0.86)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=300)
# The roof with the A-pillars, seen from above: its left half, from the middle of its rear edge forwards to the
# windscreen, round the screen's corner and down its side to the pillar's foot, out along the foot, back up the
# pillar along the door's frame and along the doors' frames, and across the top of the C-pillar to the rear
# screen. The spoiler's blade stands on its rear edge.
made += panel(shell, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.33), (0.0, 0.225)], '~screen_upper', '-pillar_foot', 'pillar_edge',
               'roof_rail', 'cpillar_top', '-roof_rear'], mirror=True,
              tolerance=0.002, limit=900, picture=picture('roof'))
# The scuttle between the bonnet and the windscreen, seen from above: painted, as the source has it, and one even
# sheet (a polynomial of order 3): the wipers lie on it at its ends, differently on the car's two sides.
made += panel(shell, seams, 'body_cowl', 'paint', 'top',
              ['bonnet_rear', '-bonnet_side', 'pillar_foot', '-screen_lower', [(0.0, 0.76), (0.0, 0.94)]],
              mirror=True, without=['nozzle'], order=3, limit=300)
# A rear wing: from the rear door's shut line up its frame's sloping edge to the roof, back along the roof's
# edge to the spoiler's end, down the tailgate's edge beside the rear screen to the tail lamp, round the lamp, forwards along the bumper and over the arch, whose lip it ends on with an edge 8 cm deep.
# The widened arch is its own shape.
made += panel(shell, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear', '-c_edge', 'cpillar_top', '-gate_side', 'lamp_top', 'lamp_outer',
               'quarter_bumper', ('-arch_rear', 0.002, 0.08)], pair=True, sunk=0.02, limit=1000,
              picture=picture('quarter'))
# The tailgate. Its rear face, unrolled round the corner: from the bumper up between the tail lamps to the rear
# screen. The source's is lumpy all over, by 2-4 mm, so it is cast no closer than 4 mm (one polynomial sheet
# stood 2 cm off at its upper corners). The number plate's well is cut out of it, with its walls painted, 15 mm
# deep (so the edge against the rear screen is painted too, down in the gap under the moulding), and the well's
# floor is one even sheet that far under the source. The small lamps and the plate are laid in it later.
made += panel(shell, seams, 'body_tailgate', 'paint', REAR_VIEW,
              ['gate_low', 'gate_side', '~-gate_glass_low', [(0.0, 0.52), (0.0, 0.30)], '~plate_well',
               [(0.0, 0.22), (0.0, 0.08)]], mirror=True,
              without=['gate_lamp', 'gate_script'], sunk=0.015, trim='paint', tolerance=0.004,
              limit=320, picture=picture('tailgate'))
made += panel(Sunk(shell, 0.015), seams, 'body_tailgate', 'paint', REAR_VIEW,
              ['-plate_well', [(0.0, 0.40), (0.0, 0.18)]], mirror=True, rolled=False, order=2, lowest=True,
              limit=60)
# Its frame beside the rear screen, in the same part, seen from behind and above: the strip between the glass and
# the tailgate's edge, from the fold over the rear face up to the spoiler's end.
made += panel(shell, seams, 'body_tailgate', 'paint', GATE_VIEW, ['gate_glass_low', 'gate_side', '~-gate_glass_side'],
              mirror=True, limit=120)
# The rear screen, in the same part, seen from behind and above: one even sheet (a polynomial of order 3) through
# what the source's torn glass has most of.
made += panel(whole, seams, 'body_tailgate', 'glass', GATE_VIEW,
              ['gate_glass_low', 'gate_glass_side', 'gate_glass_top', [(0.0, -0.44), (0.0, -1.10)]], mirror=True,
              rolled=False, order=3, limit=200)
# The tail lamps, unrolled round the rear corner: one part in two colours, an amber band across a red lens, as
# the source's colours have it.
lower, upper = [(0.54, 0.235), (0.74, 0.235)], [(0.54, 0.325), (0.74, 0.325)]
for colour, round_it in (('tail', ['lamp_low', '-lamp_outer', lower[::-1], '-lamp_in']),
                         ('amber', [lower, '-lamp_outer', upper[::-1], '-lamp_in']),
                         ('tail', [upper, '-lamp_outer', '-lamp_top', '-lamp_in'])):
    made += panel(shell, seams, 'taillight', colour, REAR_VIEW, round_it, pair=True, rolled=False, joins=False,
                  limit=60)
# A side skirt, seen from the side: from the gap under the doors down to 7 mm above the body's lower edge, between
# the arches.
made += panel(shell, seams, 'body_sill', 'paint', 'side', ['sill', 'skirt_front', '-skirt_low', '-skirt_rear'],
              pair=True, limit=260)
# The front bumper, unrolled round its corner: its left half, from the middle of its lower edge round to the arch,
# up the arch's lip and back along the brink of its upper face, then down the middle round the two intakes, whose
# edges go 8 cm in, in black. The indicator and the fog lamp sit in holes of their own. Painted.
made += panel(Even(shell), seams, 'body_bumper_front', 'paint', FRONT_VIEW,
              ['bumper_low', '~-arch_front_low', ('-bumper_crest', 0.0, 0.0), [(0.0, -0.02), (0.0, -0.06)],
               '~intake_up', [(0.0, -0.16), (0.0, -0.22)], '~intake_low', [(0.0, -0.29), (0.0, -0.345)]],
              mirror=True, without=['front_plate', 'intake_corner'], openings=[['~blinker'], ['~fog']], sunk=0.08,
              tolerance=0.0025,
              limit=900, picture=picture('bumper_front'))
# Its upper face, in the same part, seen from above without what overhangs it: from the brink back under the
# grille and the headlamps and along the wing. Its edge towards the face is rolled in under the face's, which has
# none there, so the two close without a seam's gap.
made += panel(Even(nose), seams, 'body_bumper_front', 'paint', 'top',
              ['bumper_crest', '-bumper_shelf', [(0.0, 1.79), (0.0, 1.93)]], mirror=True, limit=260)
# The wall behind the upper face, two flat pieces in the grille's part: bright under the grille, as its frame's
# foot, and black under the headlamps.
made += panel(Back(0.090), seams, 'body_grille', 'chrome', FRONT_VIEW, ['wall_grille', [(0.0, 0.02), (0.0, -0.04)]],
              mirror=True, rolled=False, order=1, lowest=True, joins=False, limit=24)
made += panel(Back(0.031), seams, 'body_grille', 'black', FRONT_VIEW, ['wall_housing'], mirror=True,
              rolled=False, order=1, lowest=True, joins=False, limit=24)
# The two intakes' backs: flat black panels 8 cm behind the bumper's face, where the source has a mesh behind
# the plate and the bars' backs (PLACED at that depth: rays pass through both into the car).
for name in ('intake_up', 'intake_low'):
    made += panel(Back(0.095), seams, 'body_intake', 'black', FRONT_VIEW, [name, [(0.0, -0.31), (0.0, -0.04)]],
                  mirror=True, order=1, lowest=True, joins=False, limit=40)
# The grille: a bright frame, whose edge into the mesh goes 2 cm in, in black, the mesh as a flat black panel,
# and the black back behind the whole front face.
made += panel(shell, seams, 'body_grille', 'chrome', FRONT_VIEW,
              ['grille_low', '-grille_end', '-grille_top', [(0.0, 0.185), (0.0, 0.0)]], mirror=True,
              openings=[['~grille_mesh']], sunk=0.02, joins=False, limit=160)
made += panel(whole, seams, 'body_grille', 'black', FRONT_VIEW, ['grille_mesh'], mirror=True, rolled=False,
              order=1, joins=False, limit=40)
made += panel(Back(0.0), seams, 'body_grille', 'black', FRONT_VIEW, ['face_back', [(0.0, 0.19), (0.0, -0.16)]],
              mirror=True, rolled=False, order=1, lowest=True, joins=False, limit=24)
# The headlamps, loose parts, seen from straight ahead: the black surround with a round hole for each lamp, and
# each lens as an even dome. All four are lit.
made += panel(shell, seams, 'headlight', 'black', 'front', ['housing'], pair=True,
              openings=[['~head_inner'], ['~head_outer']], sunk=0.02, joins=False, limit=160)
for lens in ('head_inner', 'head_outer'):
    made += panel(shell, seams, 'headlight', 'lamp', 'front', [lens], pair=True, rolled=False, order=2,
                  joins=False, limit=60)
# The indicators and the fog lamps in the front bumper, loose parts. An indicator is an amber lens with a dark one
# inside it, as the source's colours have it, with black sides down into its hole.
for colour, lens in (('dark', '~blinker_dark'), ('amber', '~blinker_amber')):
    made += panel(shell, seams, 'blinker', colour, FRONT_VIEW, [lens], pair=True, order=2, sunk=0.012,
                  joins=False, limit=24)
made += panel(shell, seams, 'foglight', 'reverse', FRONT_VIEW, ['~fog'], pair=True, order=2, sunk=0.012,
              joins=False, limit=24)
# The rear bumper, unrolled round its corner: one plain skin, as the car's is (Simon, 2026-12-03: even the bumper out,
# its holes may go). Its section is the source's own at the corner, where nothing is let into it; behind the car
# it has columns every 7.5 cm, round the corner every 4.
made += plain_bumper('body_bumper_rear', REAR_VIEW, 'rear_bumper_low', 'rear_shelf', 'arch_rear_low', (0.64, 0.75),
                     [*np.linspace(0, 0.45, 7), *np.linspace(0.45, 0.76, 9)[1:]])
joined(made)
# Where three or four panels meet, their rolled edges' ends are put in one place: the foot of the A-pillar (wing,
# scuttle, roof), the bonnet's rear corner (bonnet, wing, scuttle), the front door's lower front corner on the
# skirt and the roof's rear corner over the C-pillar (roof, rear door, rear wing).
for point in ((0.690, 0.32, 0.664), (0.690, 0.31, 0.775), (0.751, -0.251, 0.674), (0.530, 0.760, -1.063)):
    met(made, point, reach=0.02)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (mouldings, handles, wipers, plates), parts that stand free and are measured as sections
# (the mirrors, the roof spoiler's blade), the wheel, which is measured in its own way, and the car's underside.
# All of it but the mirrors and the blade is marked as standing off the source, and blender/cast_check.py measures
# only its mesh.
# The screens' glass lies lower than the panels round it, by the height of the moulding that sits on its edge
# against them; the source has glass and panels in one surface (cast.py's sunk()).
sunk(('body_screen', 'body_tailgate'))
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
    as car points in order round it. A part that stands free of the body (a mirror's housing) is a loop of its own
    in such a cut."""
    d = ((CAR - np.asarray(point, float)) @ np.asarray(normal, float))[source.tris]
    cut_by = (d.min(axis=1) < 0) & (d.max(axis=1) >= 0)
    place, ends = {}, {}
    for t, dd in zip(source.tris[cut_by], d[cut_by]):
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


# The roof spoiler's blade, the game's loose part 'wing': a wedge across the roof's rear edge, raised as the source
# has it. It is a skin over sections along the car, each read off the source at one place across it: the foot of
# its ramp on the roof, four places up the ramp and its crest (seen from above), the upper and lower edges of its
# rear face (seen from behind; the lower edge is where one starts to see in under the blade, read off sections),
# and from there down to the rear screen's upper edge and forwards under the ramp, where nothing is seen: the
# source's blade is hollow behind, and this one is closed there, in black.
def section(x):
    ramp = np.array([-1.322, -1.36, -1.40, -1.43, -1.452])
    up = source.height('top', np.column_stack([np.full(5, x), ramp]))
    low = float(np.interp(x, (0.05, 0.30, 0.48), (0.854, 0.848, 0.836)))
    back = -source.height('rear', np.array([(x, up[-1] - 0.012), (x, low + 0.006)]))
    return [(x, up[0] - 0.012, ramp[0])] + [(x, y, z) for y, z in zip(up, ramp)] + \
        [(x, up[-1] - 0.006, back[0]), (x, low, back[1]), (x, 0.772, -1.455)]


blade = [section(x) for x in (0.505, 0.48, 0.40, 0.28, 0.14, 0.0)]
blade += [[(-x, y, z) for x, y, z in r] for r in blade[-2::-1]]
points, bands, ends = skinned(blender(np.concatenate(blade)).reshape(len(blade), -1, 3))
put('wing', None, points, {'paint': [f for band in bands[:6] for f in band] + ends,
                           'black': [f for band in bands[6:] for f in band]}, measured=True)

# The door mirrors, loose parts: each a skin over sections of the source from beside its foot out to its tip,
# every one a loop of its own in an upright cut along the car. The glass is the part of the skin that looks
# backwards inside the frame round the housing's rear face (12 mm wide): the same places in every ring, read off
# the ring in the housing's middle, so that its edge runs along the skin's own edges. The foot is a black block
# from the door's corner out to the first section.
STATIONS, FRAME = [], 0.012
housing = []
for x in (0.775, 0.785, 0.80, 0.82, 0.85, 0.88, 0.90, 0.91, 0.92):
    try:  # the source's housing is not a whole loop in every cut: its foot runs into the door, its tip is torn
        housing.append(ring((x, 0, 0), (1, 0, 0), (x - 0.01, 0.26, 0.36), (x + 0.01, 0.48, 0.58), 28))
        STATIONS.append(x)
    except AssertionError:
        print(f'mirror: no section at x = {x}')
tip = housing[-1].mean(axis=0) + 0.5 * (housing[-1] - housing[-1].mean(axis=0)) + (0.008, 0, 0)  # the rounded tip
housing, STATIONS = np.array(housing + [tip]), STATIONS + [STATIONS[-1] + 0.008]
print('mirror: sections at', STATIONS)
central = housing[len(STATIONS) // 2]
edge = np.roll(central, -1, axis=0) - central  # from each place in the ring to the next
rear = (np.abs(edge[:, 2]) < 0.5 * np.linalg.norm(edge, axis=1)) & (central[:, 2] < central[:, 2].mean())
PLACES = [j for j in range(len(central)) if rear[j] and min(central[j, 1], central[(j + 1) % len(central), 1]) > central[:, 1].min() + FRAME
          and max(central[j, 1], central[(j + 1) % len(central), 1]) < central[:, 1].max() - FRAME]
SPANS = [k for k in range(len(STATIONS) - 1) if STATIONS[k] >= STATIONS[0] + FRAME and STATIONS[k + 1] <= STATIONS[-1] - FRAME]
foot = housing[0].min(axis=0), housing[0].max(axis=0)
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender(housing.reshape(-1, 3) * [side, 1, 1]).reshape(len(STATIONS), -1, 3))
    glass = [f for j in PLACES for k in SPANS for f in bands[j][2 * k:2 * k + 2]]
    paint = [f for j, band in enumerate(bands) for k in range(len(STATIONS) - 1) for f in band[2 * k:2 * k + 2]
             if j not in PLACES or k not in SPANS]
    put('mirror' + tag, None, points, {'paint': paint + ends, 'glass': glass}, measured=True)
    xs = sorted((side * 0.70, side * STATIONS[0]))
    put('mirror' + tag, 'black', *box(xs, (-foot[1][2] + 0.02, -foot[0][2] - 0.02), (foot[0][1] + 0.02, foot[1][1] - 0.03), top=True))

# A window's black moulding: 18 mm wide over the glass's edge, against the panel beside the glass and level with it
# (laid()'s `level`: a moulding is anchored on the sheet metal), its foot 7 mm on under that panel. (It lay on
# the panels, from 3 mm outside the glass and 4 mm proud of both.)
MOULDING = ((-0.018, 0.007), 0.0)
side_view = frame('side', 1)[1]
for side, tag in ((1, '_L'), (-1, '_R')):
    # The black frames round the side windows: a band over each glass's edge, against the door.
    for door, glass in (('body_door_front', 'front_glass'), ('body_door_rear', 'rear_glass'), ('body_door_rear', 'quarter_glass')):
        put(door + tag, 'black', *laid(tree, 'side', side_view(seams[glass])[0], *MOULDING, side, closed=True, level=0.010)[:2])
    # The black post between the doors' windows, on either door from its glass's band to the shut line, and the
    # bar between the rear door's glass and its quarter light.
    for door, strip in (('body_door_front', [(-0.418, 0.345), (-0.434, 0.47), (-0.4495, 0.60), (-0.456, 0.735),
                                             (-0.413, 0.735), (-0.398, 0.60), (-0.380, 0.47), (-0.371, 0.345)]),
                        ('body_door_rear', [(-0.445, 0.345), (-0.453, 0.47), (-0.464, 0.60), (-0.480, 0.735),
                                            (-0.464, 0.735), (-0.4575, 0.60), (-0.442, 0.47), (-0.4265, 0.345)]),
                        ('body_door_rear', [(-1.040, 0.378), (-1.040, 0.50), (-1.040, 0.62), (-1.042, 0.735),
                                            (-1.033, 0.735), (-1.033, 0.62), (-1.033, 0.50), (-1.033, 0.378)])):
        strip = np.array(strip)
        strip = frame('side', side)[0](strip, shell.mean_height('side', strip, side) + 0.004)
        put(door + tag, 'black', strip, solid(strip, [(0, 1, 6, 7), (1, 2, 5, 6), (2, 3, 4, 5)], strip.mean(axis=0) - (side, 0, 0)))
    # The door handles: a black bar where the source has each handle in its pocket.
    put('body_door_front' + tag, 'black', *laid(tree, 'side', [(-0.335, 0.262), (-0.200, 0.262)], (-0.022, 0.022), 0.010, side))
    put('body_door_rear' + tag, 'black', *laid(tree, 'side', [(-1.350, 0.301), (-1.225, 0.301)], (-0.022, 0.022), 0.010, side))
    # The indicator repeater on the wing.
    put('body_wing' + tag, 'amber', *laid(tree, 'side', [(0.775, 0.205), (0.825, 0.205)], (-0.012, 0.012), 0.006, side))
    # The small lamp at each end of the number plate's well, a loose part: a clear upright reversing lamp.
    put('reverse' + tag, 'reverse', *laid(tree, 'rear', [(side * 0.346, 0.212), (side * 0.346, 0.373)], (-0.024, 0.024), 0.006))

# The black round the windscreen: the same band over the glass's edge, whose line is the seal's outer edge, laid along
# the left half of the line, from the car's middle and back to it, and mirrored. The black field at its foot,
# where the wipers lie, is a wider band inside its lower edge.
top_view = frame('top', 1)[1]
line = top_view(seams['screen'])[0]
line = line[line[:, 0] > 1e-6]
points, faces, _ = laid(tree, 'top', np.vstack([(0.0, line[0][1]), line, (0.0, line[-1][1])]), *MOULDING, half=True,
                        level=0.006)
put('body_screen', 'black', points, faces)
put('body_screen', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
low = top_view(seams['screen_lower'])[0]
low = low[np.argsort(-low[:, 0])]
low = np.vstack([low[(low[:, 0] > 1e-6) & (low[:, 0] < 0.64)], (0.0, low[:, 1].max())])
points, faces, _ = laid(tree, 'top', low, (0.0, 0.05), 0.003, half=True)
put('body_screen', 'black', points, faces)
put('body_screen', 'black', points * [-1, 1, 1], [f[::-1] for f in faces])
# The black moulding round the rear screen: the same band, against the roof and the tailgate's frame, along its
# upper edge and down its side, laid as seen from above, and one along its lower edge, laid as the tailgate is
# seen there, from behind and above. Laid from above, the lower one was as wide again at the corners as at the
# car's middle, where the tailgate slopes less, and looked bowed from behind over a straight edge.
lines = [top_view(seams[n])[0] for n in ('gate_glass_top', 'gate_glass_side')]
lines[0] = lines[0][np.argsort(lines[0][:, 0])]  # the upper edge from the middle out
lines[1] = lines[1][::-1]  # the side from its upper corner down, past the lower one
line = np.vstack(lines)
line = line[line[:, 0] > 1e-6]
low = frame(GATE_VIEW, 1)[1](seams['gate_glass_low'])[0]
low = low[np.argsort(low[:, 0])]
across = np.linspace(0.615, 0.0, 42)  # the lower edge from the glass's corner to the middle (the seam has few points)
low = np.column_stack([across, np.interp(across, low[:, 0], low[:, 1])])
for view, path in (('top', np.vstack([(0.0, line[0][1]), line])), (GATE_VIEW, low)):
    points, faces, ends = laid(tree, view, path, *MOULDING, level=0.006)
    put('body_tailgate', 'black', points, faces, ends)
    put('body_tailgate', 'black', points * [-1, 1, 1], [f[::-1] for f in faces], ends)
# The slot across the bonnet's bulge: a black band where the source has its louvres.
put('body_bonnet', 'black', *laid(tree, 'top', [(-0.36, 1.50), (0.36, 1.50)], (-0.04, 0.04), 0.002))
# The wipers, seen from above, PLACED on the glass along the windscreen's foot, 2 cm inside its drawn edge, as the
# source's lie (it has them as lumps that
# cannot be told apart): each a thin arm with a wider, lower blade along its outer three fifths.
for pivot, tip in (((0.55, 0.692), (0.08, 0.765)), ((0.0, 0.765), (-0.48, 0.712))):
    pivot, tip = np.array(pivot), np.array(tip)
    put('wipers', 'black', *laid(tree, 'top', [pivot, tip], (-0.007, 0.007), 0.03))
    put('wipers', 'black', *laid(tree, 'top', [pivot + 0.4 * (tip - pivot), tip], (-0.014, 0.014), 0.022))
# The gap over each bumper's upper face, under the lower edge of the panel over it (on the source an open slit along
# the wings): a black wall behind it, from under the upper face to just behind the panel's edge (higher, it came
# out through the widened arch). Along the flanks it stands 8 mm inside the wing's surface; the rear one runs on
# across the car, 6 mm inside the tailgate's and the tail lamps' foot, where one saw in over the bumper from behind.
for name, part, low, high, across in (('bumper_shelf', 'body_bumper_front', -0.035, 0.008, False),
                                      ('rear_shelf', 'body_bumper_rear', 0.075, 0.106, True)):
    edge = seams[name][seams[name][:, 0] > (0.0 if across else 0.69)]
    edge = edge[np.argsort(edge[:, 1])] if not across else edge[np.argsort(edge[:, 0] - edge[:, 1])]
    flank = (edge[:, 0] > 0.69)[:, None]
    edge = edge + np.where(flank, [-0.012, 0, 0], [0, -0.006, 0])
    if across:
        edge = np.vstack([edge[:1] * [0, 1, 1], edge])  # from the car's middle
    for side in (1, -1):
        points = np.vstack([edge * [side, 1, 0] + [0, 0, y] for y in (low, high)])
        n = len(edge)
        put(part, 'black', points, solid(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], points.mean(axis=0) * [0, 1, 1]))
# The front face's black back ends inside the wing's front end: a wall from its end out to 8 mm inside the wing,
# and from there forward along the wing's inside to its front edge (both read off the wing as cast, at five
# heights), where one saw past the back between the surround and the wing. Each row: height, the wall's outer
# end, the front edge.
ROWS = ((-0.15, 0.716, (0.681, 1.722)), (0.05, 0.721, (0.681, 1.724)), (0.105, 0.722, (0.677, 1.733)),
        (0.143, 0.705, (0.667, 1.737)), (0.178, 0.691, (0.640, 1.739)))
for side in (1, -1):
    points = np.array([(side * x, -z, y) for y, out, front in ROWS for x, z in ((0.626, 1.615), (out, 1.60), front)])
    faces = [(3 * r + k, 3 * r + k + 1, 3 * r + k + 4, 3 * r + k + 3) for r in range(len(ROWS) - 1) for k in (0, 1)]
    put('body_grille', 'black', points, solid(points, faces, (side * 1.5, -1.0, 0.0)))
# The two bars across the lower intake in the front bumper: painted boxes just behind its face.
for y in (-0.232, -0.266):
    put('body_bumper_front', 'paint', *box((-0.405, 0.405), (-1.889, -1.862), (y - 0.007, y + 0.007), top=True))
# The number plates, loose parts: blank plates (no text: the car is fictional), the front one where the source has
# it, in front of the upper intake, and the rear one in its well in the tailgate.
for name, view, at, half, end in (('plate_rear', 'rear', (0.0, 0.2925), 0.26, -1), ('plate_front', 'front', (0.0, -0.110), 0.26, 1)):
    if end > 0:  # where the source's plate is
        depth = float(np.nanmax(source.height(view, np.array([(x, at[1]) for x in (-0.12, 0.0, 0.12)]))))
    else:  # on the well's floor as cast
        depth = max(-end * tree.ray_cast(Vector((x, end * -3, at[1])), Vector((0, end, 0)))[0].y for x in (-0.12, 0.0, 0.12))
    corners = blender([(x, y, end * (depth + out)) for out in (-0.02, 0.006) for x in (-half, half) for y in (at[1] - 0.05, at[1] + 0.05)])
    faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4), (1, 3, 7, 5)]
    put(name, 'plate', corners, solid(corners, faces, corners.mean(axis=0)))

# The wheel: the left front one, as the game takes it. The source's front wheels are steered, so the wheel is
# measured on the left rear one. WHEEL and REAR are the front and rear wheels' middles as blender/cast_wheel.py
# gives them, a circle through the tyre's lower edge, and the wheel houses are hung on them. This source's tyres
# are flattened on the ground, so that circle is too large and lies 6 cm high (0.716 m across; the rim measured
# round that middle came out as a fan of 25 wedges). HUB is the rear wheel's true middle, the middle of the circle
# its rim's windows end on, seen along the axle; round it the rim's edge is at 0.245 m and the tyre's tread at
# 0.308 (0.313 level with the hub, 0.299 down to the ground). The wheel is built in that size, the tyre as a
# section (radius, x) turned round the axle from bead to bead and the rim as blender/rim.py measures it, and then
# brought to the radius the game's physics has, 0.30 m. FRONT and BACK are where the physics puts the wheels: on
# the track it has, with the tyres on the ground the source's stand on.
WHEEL, REAR, HUB, BEAD, TREAD, RADIUS = (0.741, -0.160, 1.062), (0.754, -0.158, -1.416), (0.754, -0.220, -1.413), 0.245, 0.308, 0.30
FRONT, BACK = (0.69, -0.519 + RADIUS, 1.066), (0.70, -0.519 + RADIUS, -1.414)
TYRE = [(BEAD, -0.108, 'rubber'), (0.27, -0.110, 'rubber'), (0.285, -0.107, 'rubber'), (0.297, -0.100, 'rubber'),
        (0.305, -0.090, 'rubber'), (TREAD, -0.080, 'rubber'), (TREAD, 0.080, 'rubber'), (0.305, 0.090, 'rubber'),
        (0.297, 0.100, 'rubber'), (0.285, 0.107, 'rubber'), (0.27, 0.110, 'rubber'), (BEAD, 0.108, 'white'),
        (BEAD - 0.004, 0.108, None)]  # the last band only gives the wheel the rim's colour
TYRE = [(r, HUB[0] + x, colour) for r, x, colour in TYRE]
put('wheel', None, *turned(TYRE, blender(HUB)[0], 32))

# The car's underside, laid out for four-wheel drive with the engine across the car ahead of the front axle: a flat
# black floor 6 cm above the skirts' lower edge; over each wheel half a barrel, from a wall at |x| = 0.45 out to
# 0.74, which is inside the wings everywhere (the arches' lips reach in to it with their deep edges); under the floor the engine with the gearbox beside it, a cross member, a
# propeller shaft down the middle to the rear differential, drive shafts to all four hubs, lower arms, a fuel tank
# ahead of the rear axle and the exhaust down the left side to a silencer behind the left rear wheel. Nothing hangs
# lower than LOWEST, just above the skirts' lower edge, so none of it shows under the car from the side. It is
# closed all round, so that nobody sees in under the car or through it: the floor's ends reach out to the bumpers'
# lower edges, its sides down to the skirts', and the skirts' ends are capped towards the wheels.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.270, -0.315, 0.375, 0.45, 0.74
END = HOUSE * np.cos(np.radians(15))  # from an axle to where its barrel ends, level with the floor
AHEAD, BEHIND, BETWEEN = WHEEL[2] + END, REAR[2] - END, (WHEEL[2] - END, REAR[2] + END)


def facing_down(points, faces):
    """Triangles all wound the one way, the way that makes the first of them face down: a fan or a twisted quad
    has triangles on edge, which solid() would turn each for itself."""
    first = solid(points, faces[:1], points.mean(axis=0) + (0, 0, 1))[0]
    return faces if tuple(first) == tuple(faces[0]) else [f[::-1] for f in faces]


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, facing_down(points, [(0, k, k + 1) for k in range(1, len(points) - 1)]))


def apron(name, view, z, side):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out to the bumper's lower
    seam and back along the end of the wheel house. The seam's own points lie on the source, which has nothing
    whole under a bumper's lip, so the edge is put on the bumper as cast: at the seam's places in the bumper's
    view, as deep as the panel is 8 mm above them."""
    lift, flat, facing = frame(view, 1)
    uv = flat(seams[name])[0]
    uv = uv[uv[:, 0] > 0]
    uv = uv[np.argsort(uv[:, 0])]
    above = uv + (0, 0.008)
    hits = [tree.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(above, 3), facing(above))]
    deep = np.array([np.nan if x is None else flat(np.array([x]))[1][0] for x in hits])
    deep = np.interp(np.arange(len(deep)), np.nonzero(~np.isnan(deep))[0], deep[~np.isnan(deep)])
    edge = lift(uv, deep - 0.004)
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) * [side, 1, 1]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    put('body_floor', 'black', points, facing_down(points, fan))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
for side in (1, -1):
    apron('bumper_low', FRONT_VIEW, AHEAD, side)
    apron('rear_bumper_low', REAR_VIEW, BEHIND, side)
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[0]), (side * 0.74, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the skirt's lower edge, 4 mm up and in from its seam, with a cap at each end, facing the wheel.
    low = seams['skirt_low']
    low = low[(low[:, 1] > -0.70) & (low[:, 1] < 1.04)]  # without its ends, which run on past the skirt's
    low = low[np.argsort(-low[:, 1])]  # Blender's Y is -z: from the rear forwards
    zs = np.linspace(*BETWEEN, 7)
    xs = np.interp(-zs, low[:, 1][::-1], low[:, 0][::-1]) - 0.004
    ys = np.interp(-zs, low[:, 1][::-1], low[:, 2][::-1]) + 0.001
    for k in range(6):
        plate([(side * 0.74, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]),
               (side * xs[k + 1], ys[k + 1], zs[k + 1]), (side * 0.74, FLOOR, zs[k + 1])])
    for k, wheel in ((0, WHEEL), (6, REAR)):
        points = blender([(side * 0.74, FLOOR, zs[k]), (side * xs[k], ys[k], zs[k]), (side * xs[k], FLOOR, zs[k])])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2)], blender((side * 0.76, FLOOR, 2 * zs[k] - wheel[2]))[0]))
    for _, y, z in (WHEEL, REAR):
        turn = np.radians(np.linspace(-15, 195, 13))
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.34, 0.20), (LOWEST, FLOOR), (1.12, 1.46)),  # the engine, across the car
                           ('chrome', (0.205, 0.42), (-0.31, FLOOR), (1.13, 1.42)),  # gearbox and front differential
                           ('dark', (-0.50, 0.50), (-0.31, FLOOR), (0.86, 0.92)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.31, FLOOR), (-1.52, -1.32)),  # rear differential
                           ('dark', (-0.40, 0.16), (-0.31, FLOOR), (-1.18, -0.78)),  # fuel tank
                           ('dark', (0.22, 0.40), (LOWEST, FLOOR), (-0.60, 0.00))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.285
RODS = [('dark', 0.03, 8, (0.0, -0.284, 1.12), (0.0, -0.284, -1.32)),  # propeller shaft
        ('chrome', 0.028, 8, (0.31, PIPE, 1.12), (0.31, PIPE, 0.00)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.028, 8, (0.31, PIPE, -0.60), (0.31, PIPE, -1.24)),  # past the tank
        ('chrome', 0.028, 8, (0.31, PIPE, -1.24), (0.31, PIPE, -1.82))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 8, (side * 0.20, -0.285, WHEEL[2]), (side * 0.60, FRONT[1], WHEEL[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.29, 0.89), (side * 0.62, -0.27, 1.04)),  # front lower arm
             ('dark', 0.02, 8, (side * 0.11, -0.285, REAR[2]), (side * 0.60, BACK[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.29, -1.18), (side * 0.62, -0.27, -1.40))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the rear silencer and one wide tail pipe that
# comes out under the rear bumper's lower edge left of the middle, with a black bore.
EXHAUST = (0.30, -0.295)
put('exhaust', 'dark', *box((0.19, 0.43), (1.82, 2.10), (LOWEST, FLOOR), top=True))
for colour, radius, sides, start, end in (('chrome', 0.042, 10, -2.08, -2.185), ('black', 0.034, 10, -2.15, -2.187)):
    put('exhaust', colour, *rod(blender((*EXHAUST, start))[0], blender((*EXHAUST, end))[0], radius, sides))

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'wipers', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them (a lamp glows on the side its origin
# lies on); the wheel's is its own middle.
for name, middle in (('wheel', HUB), ('exhaust', (EXHAUST[0], -0.29, -2.0))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'foglight_L',
             'foglight_R', 'reverse_L', 'reverse_R', 'wipers', 'mirror_L', 'mirror_R', 'wing', 'plate_front',
             'plate_rear'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's on circles round the axle: its face at each radius, how much of
# each circle is spoke, and from that one spoke repeated, with the hub, the lip, the barrel and a plate behind.
# The source's is a lattice rim: a hub sunk 35 mm as a dish (flat out to 64 mm, its wall's brink at 82), 19 spokes
# some 2 cm wide out to a ring at 157-169 mm, and thin stays from the ring to the lip at 210. The spokes are taken
# 40 mm deep, so that the dish counts as rim and the brake behind the windows, 5 cm in, does not. White, as the
# source has it.
rim(load(args[0]), 19, 'white', BEAD, TYRE[0][1] - HUB[0], thick=0.04, ring=(0.157, 0.169), dish=(0.082, 0.064))
wheel = bpy.data.objects['wheel']
wheel.data.transform(Matrix.Scale(RADIUS / TREAD, 4))
wheel.location = Vector(blender(FRONT)[0])
wheel.data.attributes['lip'].data.foreach_set('value', [True] * len(wheel.data.polygons))  # none of it is a cast surface
wheel.data.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.data.vertices))
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-FRONT[0], *FRONT[1:]), BACK, (-BACK[0], *BACK[1:])):
    copy = bpy.data.objects.new('wheel_ref', wheel.data)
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
