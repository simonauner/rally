"""
Builds the Corbeau 5 1.6 GTi as cast panels from its high-resolution source (blender/cast.py has the method): a small
French three-door hatchback from the mid 80s. Every panel of the body, the glass, the bumpers, the grille and the lamps
are cast from the source along measured seams; the strips, stripes, handles, mouldings, wipers, plates and the
underside are plain shapes laid on or hung under them, at the end of this file, and the mirrors and the wheel are
measured on the source's. With --game the car is also saved as corbeauGt.blend next to this script: the game's model, built, not
edited (export it with blender/export.py).

    blender -b --factory-startup -P blender/corbeauGt/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source smoothed and set into the game's frame by hand, as the car had no game model before:

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/ljung1600/ljung1600.blend source.blend 1.911 0 0.2353 0.1865 set

(the Ljung's model is only there because the tool wants one; `set` applies the numbers without fitting to it). The
scale makes the wheelbase the real car's, 2.42 m, between the tyres' lowest points (z 0.927 and -1.493); the car
then comes out 3.63 m long, 2 % shorter than the real one, as the source has it. The tyres' radius on the source is
then 0.289 m, the real car's 185/60 R14. The ground is at y = -0.473, the wheels' middles at y = -0.184.

In parts/, next to this script, lie the front bumper, the grille, the valance with its intake, the headlamps, the
indicators, the fog lamps, the rear bumper, the tail lamps, the panel between them, the wheel, the bonnet, the cowl, the
front wings, the sills, the doors, the rear quarters and the tailgate as they were worked over from this recipe's own.
They take the places of the recipe's own at the end (delivered() in blender/cast_part.py). To change one, work on that
file; what is changed here in those parts does not show.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from antennas import fit_antennas  # noqa: E402
from rear_wipers import fit_rear_wiper  # noqa: E402
from front_wipers import fit_front_wipers  # noqa: E402
from fuel_fillers import fit_filler  # noqa: E402
from door_mirrors import fit_mirrors  # noqa: E402
from wipers import parked_wipers  # noqa: E402
from cast import (Source, box, built, collection, crossing, joined, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, sheet, skinned, solid, sunk, turned)
from patch import frame, load  # noqa: E402
from cast_part import delivered  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from rim import replace as rim  # noqa: E402
import cast_lamp  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the crest and the strip of top along the bonnet's shut line are all seen.
WING_VIEW = ('wrap', 0.52, -0.02, 0.3)
# The view the tailgate's left half is seen in: from behind, turned 65 degrees round to the left and tipped 30
# degrees down, which takes its raked glass, its upright lower part and the strip of it on the C-pillar.
HATCH_VIEW = ('tilt', 30, 65)
# The view the front is seen in, and its seams read off a map in: unrolled round the car's front corner, the
# guide 5-10 cm inside the grille, the lamps and the bumper all the way to the front arch.
FRONT_VIEW = ('round', 0.55, 1.50, 0.17, 1)
# The same round the rear corner, for the tail lamps, the black panel between them and the rear bumper.
CORNER_VIEW = ('round', 0.55, 1.97, 0.17, -1)
MEASURED = {
    # The door's front shut line, from below the sill's line up past the belt, where it turns back up the A-pillar
    # as the edge of the door's frame against the windscreen, to the roof. Up to y = 0.07 a groove 0.5-2.4 mm
    # deep (blender/cast_follow.py); from there to the belt 0.1-0.2 mm, read off a map at half a millimetre; up
    # the pillar, the step where the frame meets the screen, from cast_follow.py's groove search along z, and
    # drawn 5 mm back from that brink, on the frame.
    'door_front': ('side', [(0.4365, -0.17), (0.4365, -0.14), (0.446, -0.11), (0.4515, -0.08), (0.456, -0.05),
                            (0.4565, -0.02), (0.462, 0.01), (0.462, 0.04), (0.4585, 0.07), (0.457, 0.1),
                            (0.457, 0.13), (0.453, 0.16), (0.45, 0.19), (0.445, 0.205), (0.43, 0.27), (0.41, 0.31),
                            (0.38, 0.34), (0.35, 0.37), (0.32, 0.405), (0.30, 0.433), (0.28, 0.4735),
                            (0.26, 0.4885), (0.24, 0.502), (0.22, 0.5105), (0.20, 0.5345), (0.18, 0.554),
                            (0.16, 0.5665), (0.14, 0.5815), (0.12, 0.5985), (0.10, 0.6195), (0.08, 0.6375),
                            (0.06, 0.6545), (0.04, 0.671), (0.02, 0.686), (-0.02, 0.716), (-0.06, 0.746),
                            (-0.10, 0.776), (-0.13, 0.795), (-0.15, 0.81)]),
    # The door's rear shut line, 0.3-0.7 mm deep, from below the sill's line up through the B-pillar to the roof.
    # Above the belt the source has two lines in the pillar; this is the rear one of the door's frame.
    'door_rear': ('side', [(-0.758, -0.17), (-0.757, -0.05), (-0.763, -0.02), (-0.766, 0.01), (-0.7685, 0.04),
                           (-0.77, 0.07), (-0.7745, 0.10), (-0.777, 0.13), (-0.778, 0.19), (-0.777, 0.25),
                           (-0.776, 0.28), (-0.772, 0.31), (-0.766, 0.37), (-0.765, 0.43), (-0.766, 0.55),
                           (-0.767, 0.70), (-0.767, 0.815)]),
    # The door's lower edge along the sill, a groove 0.5-1.5 mm deep, run on to both arches.
    'sill': ('side', [(-1.25, -0.153), (-1.15, -0.153), (-0.70, -0.1535), (-0.40, -0.152), (-0.10, -0.153), (0.20, -0.154),
                      (0.40, -0.1535), (0.65, -0.153)]),
    # Where the door's frame meets the roof over the glass: the step in sections across it (z = -0.6, -0.3: the
    # frame's crown at y 0.78-0.79, then the roof's edge 13 mm inwards by y = 0.811). PLACED in that step.
    'roof_side': ('side', [(-0.10, 0.806), (-0.30, 0.806), (-0.60, 0.807), (-0.90, 0.805)]),
    # The door's glass, all round, where the black moulding round it starts, and the outline of the door's frame
    # round the window, where the door's paint ends (its lower edge is the belt). Both drawn by hand by the user
    # on a sheet of the side (2026-12-05): between the two lines the frame is black. The glass's front corner is
    # behind the mirror, which stands on the black frame.
    'door_glass': ('side', [(-0.7325, 0.5682), (-0.7223, 0.4566), (-0.7175, 0.3710), (-0.6969, 0.3623),
        (-0.6658, 0.3602), (-0.0546, 0.3559), (0.1609, 0.3559), (0.1954, 0.3590), (0.2059, 0.4305), (0.2065, 0.4483),
        (0.1858, 0.4704), (0.0404, 0.6014), (-0.0659, 0.6887), (-0.1284, 0.7305), (-0.1564, 0.7433),
        (-0.1850, 0.7517), (-0.2334, 0.7615), (-0.2745, 0.7675), (-0.3495, 0.7744), (-0.4160, 0.7780),
        (-0.5691, 0.7823), (-0.6765, 0.7820), (-0.7471, 0.7786), (-0.7558, 0.7627), (-0.7342, 0.5843),
        (-0.7325, 0.5682)], True),
    'door_frame': ('side', [(-0.7535, 0.5667), (-0.7450, 0.4718), (-0.7397, 0.3728), (-0.7372, 0.3524),
        (-0.7056, 0.3447), (-0.4433, 0.3383), (-0.0616, 0.3345), (0.2257, 0.3368), (0.3504, 0.3416),
        (0.3398, 0.3678), (0.1720, 0.5135), (-0.0658, 0.7127), (-0.0943, 0.7334), (-0.1247, 0.7511),
        (-0.1506, 0.7627), (-0.1850, 0.7735), (-0.2068, 0.7775), (-0.2958, 0.7872), (-0.4620, 0.7965),
        (-0.6840, 0.7995), (-0.7726, 0.7954), (-0.7777, 0.7746), (-0.7553, 0.5859), (-0.7535, 0.5667)], True),
    # The belt: the door's paint ends there under the frame. The frame's drawn lower edge, run on past the door's
    # shut lines so that it crosses them.
    'belt': ('side', [(-0.80, 0.3462), (-0.7056, 0.3447), (-0.4433, 0.3383), (-0.0616, 0.3345), (0.2257, 0.3368),
                      (0.3504, 0.3416), (0.45, 0.3455)]),
    # The windscreen's glass seen from the front, car (x, y): from the middle of its upper edge out, round its
    # upper corner and down its side; and its lower edge from that corner back to the middle. Read off sections
    # from the front (x = 0, 0.25, 0.45 and y = 0.5, 0.6, 0.7), where the glass's even slope ends: under the
    # rubber at the top, a 1 cm bead and then the pillar at the sides, the cowl's flat at the foot. The rubber
    # outside the glass is laid on as a moulding.
    'screen_upper': ('front', [(0.0, 0.772), (0.25, 0.772), (0.45, 0.770), (0.50, 0.765), (0.53, 0.755),
                               (0.556, 0.735), (0.578, 0.70), (0.590, 0.65), (0.600, 0.60), (0.614, 0.55),
                               (0.629, 0.50), (0.642, 0.45), (0.652, 0.41), (0.656, 0.395)]),
    'screen_lower': ('front', [(0.662, 0.386), (0.656, 0.386), (0.55, 0.3845), (0.40, 0.3855), (0.20, 0.387),
                               (0.0, 0.385), (-0.02, 0.385)]),
    # Where the windscreen's glass itself ends, 1.5 cm under its lower edge: the glass runs on down behind the
    # cowl's rear edge, so no slit shows between the two. Not seen, and no seam.
    'screen_tuck': ('front', [(0.66, 0.370), (0.40, 0.3705), (0.20, 0.372), (0.0, 0.370), (-0.02, 0.370)]),
    # The roof's edge along the windows' frames, where the paint ends round them: the door frame's drawn outline
    # (above) from its lower front corner up the A-pillar and back along the roof, then the quarter window's
    # drawn upper edge, and from its rear corner straight on over the C-pillar to the tailgate (PLACED).
    'frame_top': ('side', [(0.3504, 0.3416), (0.3398, 0.3678), (0.1720, 0.5135), (-0.0658, 0.7127),
                           (-0.0943, 0.7334), (-0.1247, 0.7511), (-0.1506, 0.7627), (-0.1850, 0.7735),
                           (-0.2068, 0.7775), (-0.2958, 0.7872), (-0.4620, 0.7965), (-0.6840, 0.7995),
                           (-0.8061, 0.8001), (-0.8751, 0.8011), (-1.0474, 0.7949), (-1.1809, 0.7838),
                           (-1.30, 0.783), (-1.45, 0.775)]),
    # The tailgate's side seam down the C-pillar to the tail lamp's upper front corner: a faint groove 4 cm in
    # from the pillar's crest, read off a side map at half a millimetre (too faint and slanted to follow).
    'hatch_side': ('side', [(-1.35, 0.81), (-1.40, 0.79), (-1.43, 0.765), (-1.47, 0.725), (-1.51, 0.685), (-1.565, 0.627),
                            (-1.62, 0.57), (-1.71, 0.48), (-1.79, 0.40), (-1.85, 0.325), (-1.89, 0.26),
                            (-1.91, 0.225), (-1.9275, 0.2025), (-1.945, 0.178)]),
    # The roof's rear edge against the tailgate, a groove 0.3-0.8 mm deep, from the middle out past the roof's
    # side.
    'roof_rear': ('top', [(0.0, -1.3085), (0.14, -1.309), (0.26, -1.3095), (0.34, -1.307), (0.42, -1.3065),
                          (0.50, -1.304), (0.56, -1.300), (0.64, -1.296)]),
    # The rear side window's glass, where the black moulding round it starts, and the outline of its frame, where
    # the quarter panel's paint ends. Both drawn by hand by the user (2026-12-05), as the door's were. The frame's
    # front edge lies on the door's: the B-pillar above the belt is black.
    'quarter_glass': ('side', [(-1.2890, 0.5715), (-1.2876, 0.5099), (-1.2827, 0.4737), (-1.2764, 0.4462),
        (-1.2695, 0.4285), (-1.2597, 0.4124), (-1.2456, 0.3996), (-1.2367, 0.3951), (-1.1781, 0.3824),
        (-1.0901, 0.3738), (-0.9667, 0.3681), (-0.7963, 0.3663), (-0.7929, 0.3778), (-0.7925, 0.4040),
        (-0.7984, 0.5111), (-0.8164, 0.6908), (-0.8252, 0.7656), (-0.8282, 0.7768), (-0.8403, 0.7791),
        (-0.9107, 0.7796), (-1.0478, 0.7744), (-1.1703, 0.7635), (-1.2314, 0.7556), (-1.2410, 0.7518),
        (-1.2490, 0.7463), (-1.2551, 0.7389), (-1.2705, 0.7041), (-1.2762, 0.6863), (-1.2847, 0.6415),
        (-1.2889, 0.5802), (-1.2890, 0.5715)], True),
    'quarter_frame': ('side', [(-1.3135, 0.5745), (-1.3126, 0.5362), (-1.3090, 0.4973), (-1.3026, 0.4575),
        (-1.2975, 0.4375), (-1.2896, 0.4184), (-1.2778, 0.4016), (-1.2621, 0.3879), (-1.2434, 0.3779),
        (-1.2023, 0.3665), (-1.1439, 0.3610), (-0.9208, 0.3509), (-0.7696, 0.3478), (-0.7667, 0.3611),
        (-0.7664, 0.3759), (-0.7679, 0.4647), (-0.7919, 0.6954), (-0.8026, 0.7881), (-0.8061, 0.8001),
        (-0.8751, 0.8011), (-1.0474, 0.7949), (-1.1809, 0.7838), (-1.2237, 0.7788), (-1.2451, 0.7728),
        (-1.2544, 0.7678), (-1.2703, 0.7547), (-1.2830, 0.7386), (-1.2876, 0.7294), (-1.2986, 0.6898),
        (-1.3066, 0.6510), (-1.3131, 0.5840), (-1.3135, 0.5745)], True),
    # Where the quarter panel's paint ends round the window: the frame's drawn outline from the door's shut line
    # back along its lower edge and up its rear edge, run on to cross the roof's edge.
    'quarter_window': ('side', [(-0.74, 0.3481), (-0.7696, 0.3478), (-0.9208, 0.3509), (-1.1439, 0.3610),
        (-1.2023, 0.3665), (-1.2434, 0.3779), (-1.2621, 0.3879), (-1.2778, 0.4016), (-1.2896, 0.4184),
        (-1.2975, 0.4375), (-1.3026, 0.4575), (-1.3090, 0.4973), (-1.3126, 0.5362), (-1.3135, 0.5745),
        (-1.3131, 0.5840), (-1.3066, 0.6510), (-1.2986, 0.6898), (-1.2876, 0.7294), (-1.2830, 0.7386),
        (-1.2703, 0.7547), (-1.2544, 0.7678), (-1.24, 0.80)]),
    # The tail lamp's front edge on the flank, 0.3-0.8 mm deep, run on up past the tailgate's seam and down past
    # the bumper's upper edge.
    'lamp_front': ('side', [(-1.922, 0.23), (-1.924, 0.19), (-1.9285, 0.15), (-1.9305, 0.11), (-1.931, 0.07),
                            (-1.932, 0.03)]),
    # The outer edge of the rear arch's flare, black plastic on the car, found as the front one's is: the fall from
    # its crown ends 7.2 cm outside the arch's lip, so this is the lip moved that far; at the front, where no ray
    # found the lip, it runs on down to the sill.
    'rear_flare': ('side', [(-1.1306, -0.266), (-1.1322, -0.2330), (-1.1330, -0.1691), (-1.1365, -0.1053), (-1.1474, -0.0522), (-1.1664, -0.0103), (-1.1968, 0.0311), (-1.2312, 0.0688), (-1.2665, 0.1060), (-1.3120, 0.1295), (-1.3590, 0.1480), (-1.4074, 0.1594), (-1.4562, 0.1661), (-1.5054, 0.1678), (-1.5541, 0.1626), (-1.6023, 0.1527), (-1.6490, 0.1360), (-1.6943, 0.1145), (-1.7366, 0.0865), (-1.7749, 0.0525), (-1.8068, 0.0121), (-1.8365, -0.0312), (-1.8583, -0.0792), (-1.8713, -0.1308), (-1.8750, -0.1840), (-1.8759, -0.2169)]),
    # The rear screen's glass seen from behind, car (x, y): from the middle of its upper edge out, down its side
    # and back along its lower edge, grooves 0.3-1 mm deep (blender/cast_follow.py). Its rubber is laid on later.
    'hatch_glass': ('rear', [(-0.02, 0.7795), (0.06, 0.7795), (0.14, 0.7765), (0.22, 0.775), (0.30, 0.773),
                             (0.38, 0.7675), (0.46, 0.7605), (0.51, 0.757), (0.5405, 0.75), (0.5705, 0.69),
                             (0.596, 0.63), (0.622, 0.57), (0.6375, 0.51), (0.6475, 0.48), (0.649, 0.455),
                             (0.640, 0.430), (0.615, 0.4185), (0.50, 0.418), (0.34, 0.4195), (0.18, 0.4235),
                             (0.0, 0.4225), (-0.02, 0.4225)]),
    # The gap under the tailgate, over the tail lamps and the black panel between them, 1 mm deep, from the middle
    # out past the hatch's side seam.
    'hatch_low': ('rear', [(-0.02, 0.1995), (0.10, 0.1995), (0.22, 0.199), (0.30, 0.1925), (0.42, 0.194),
                           (0.50, 0.195), (0.58, 0.1955), (0.66, 0.1965), (0.74, 0.197), (0.775, 0.196)]),
    # The car's middle down the tailgate, under the glass and over it: no seams, the lines its left half ends on.
    'hatch_mid_low': ('rear', [(0.0, 0.17), (0.0, 0.44)]),
    'hatch_mid_top': ('rear', [(0.0, 0.76), (0.0, 0.84)]),
    # The tail lamp's inner edge against the black panel between the lamps.
    'lamp_inner': ('rear', [(0.553, 0.21), (0.5535, 0.18), (0.5505, 0.14), (0.5505, 0.12), (0.5515, 0.10),
                            (0.555, 0.08), (0.556, 0.04)]),
    # The grille's upper edge under the bonnet's lip, 5 mm under the brink, round to the wing.
    'grille_top': (FRONT_VIEW, [(-0.02, 0.192), (0.40, 0.192), (0.76, 0.192), (0.86, 0.192)]),
    # The grille's upper edge, under the bonnet's front edge: over the grille the bonnet slopes down to a straight
    # front edge at y = 0.168-0.171 from the middle out to the headlamps (sections along the car at x = 0 to 0.4),
    # where the surface steps back 37-39 mm to the grille; over the lamps its edge lies higher, on the lamps' upper
    # edge (y = 0.191-0.196), and steps up to it at the lamps' inner corners. (With the grille up to y = 0.192,
    # its black face showed over the bonnet's edge in a point: the user, 2026-12-05, with a photograph.)
    'lip_low': (FRONT_VIEW, [(-0.02, 0.165), (0.20, 0.165), (0.47, 0.165)]),
    # The grille's outer end beside the headlamp: 5 mm inside the lamp's inner edge, run on past the bonnet's lip
    # and the bar.
    'grille_end': (FRONT_VIEW, [(0.437, 0.21), (0.421, 0.02)]),
    # The headlamp's inner edge beside the grille, run on past the bonnet's lip and the bar, read off a map of the
    # front's unrolled view: the headlamp fills the space from it to the indicator (the two lenses one unit with no
    # gap: the user, 2026-12-05, with a photograph) and from under the bonnet's lip down onto the bar.
    'headlamp_left': (FRONT_VIEW, [(0.44, 0.21), (0.420, 0.02)]),
    # The line between the headlamp and the indicator: on the source a groove 0.5-0.85 mm deep, nearly upright,
    # leaning a centimetre outwards from the top down, followed straight from the front (blender/cast_follow.py,
    # view 'front', y = 0.18 to 0.06, every 12 mm). The eleven points lie within 1.3 mm of a straight line,
    # and the seam is that line, run on past the bonnet's lip and the lamp's lower edge: on the points as measured,
    # the two lenses' edges came out jagged. (It was first
    # followed in the front's unrolled view as a 5-7 mm 'rise', which is the indicator lens's own proud edge and not
    # the seam: seen from 35 degrees it looked right, and straight from the front it lay up to 1.8 cm off, leaning
    # the other way. The user asked for the comparison from the front, 2026-12-05.) The indicator reaches from it
    # round the corner to the wing's front edge, where its rear edge sits on the wing; the headlamp ends on it.
    'lamp_split': ('front', [(0.7109, 0.02), (0.6902, 0.21)]),
    # The lamp unit's lower edge: a groove 1.1-1.7 mm deep at y = 0.0485 under the headlamp, followed straight from
    # the front, and on round the corner under the indicator to the wing. The bar's flat top lies between it and
    # the bar's front face, 13 mm lower (laid as a strip further down).
    'lamp_low': (FRONT_VIEW, [(0.38, 0.0485), (0.70, 0.0485), (0.76, 0.048), (0.84, 0.047)]),

    # The painted valance under the bar: its lower edge, 4 mm inside the brink where it turns in under the car.
    'valance_low': (FRONT_VIEW, [(-0.02, -0.221), (0.30, -0.221), (0.60, -0.219), (0.87, -0.219)]),
    # The air intake in the valance's middle, from its lower edge at the car's middle out, up its slanted end and
    # back along its upper edge; and the fog lamp beside it. Read off the same map.
    'intake': (FRONT_VIEW, [(-0.02, -0.210), (0.485, -0.210), (0.37, -0.153), (-0.02, -0.153)], True),
    'foglamp': (FRONT_VIEW, [(0.522, -0.137), (0.697, -0.137), (0.705, -0.209), (0.527, -0.209), (0.522, -0.137)], True),
    # The car's middle down the valance, under and over the intake.
    'fmid_low': (FRONT_VIEW, [(0.0, -0.24), (0.0, -0.20)]),
    'fmid_high': (FRONT_VIEW, [(0.0, -0.165), (0.0, -0.055)]),
    # The rear bumper: its upper edge under the tail lamps and the black panel and on along the flank to the
    # arch's flare (a groove 0.4-0.6 mm deep), and its lower edge, 4 mm inside where it turns in under the car;
    # followed round the rear corner (blender/cast_follow.py). The lower edge is a straight line, where the
    # source's is lost by the exhaust.
    'rear_bumper_top': (CORNER_VIEW, [(-0.02, 0.0575), (0.10, 0.056), (0.28, 0.0555), (0.46, 0.057),
                                      (0.58, 0.0545), (0.70, 0.054), (0.76, 0.052), (0.82, 0.0505), (0.94, 0.0505), (0.99, 0.050)]),
    'rear_bumper_low': (CORNER_VIEW, [(-0.02, -0.222), (0.40, -0.222), (0.785, -0.222)]),
    # The rear bumper's end at the arch: the rear arch's lip from above the bumper's upper edge down past its lower
    # one, 3 mm outside the lip's brink, read off a map of the rear corner's unrolled view at half a millimetre a
    # pixel. (The lip's line measured from the side hooks off it here, where rays slip into the wheel's opening.)
    'rear_bumper_end': (CORNER_VIEW, [(0.975, 0.07), (0.9595, 0.0525), (0.912, 0.015), (0.872, -0.03),
                                      (0.842, -0.07), (0.822, -0.11), (0.807, -0.155), (0.797, -0.20),
                                      (0.793, -0.235)]),
    # The tail lamp has no seams of its own: it lies between the tailgate's lower edge, the black panel's end, the
    # bumper's upper edge and the quarter panel's edge on the flank (grooves 0.4-2.5 mm deep, followed straight
    # from behind and from the side), and is divided by two plain lines given where it is cast.
    # The car's middle down the black panel between the lamps.
    'rmid': (CORNER_VIEW, [(0.0, 0.03), (0.0, 0.22)]),
    # The arches' openings: the lip each flare ends on, where rays from the wheel's middle first meet the body
    # past the tyre, from the rear over the wheel to the front.
    'arch_front': ('side', [(0.5646, -0.2349), (0.573, -0.184), (0.5883, -0.1364), (0.6079, -0.0925),
        (0.6292, -0.0514), (0.6556, -0.0144), (0.6849, 0.0191), (0.7169, 0.0493), (0.7537, 0.073), (0.792, 0.0928),
        (0.8324, 0.107), (0.8739, 0.1174), (0.9163, 0.1218), (0.959, 0.1203), (1.001, 0.1129), (1.0424, 0.1016),
        (1.083, 0.0862), (1.1203, 0.0634), (1.1543, 0.0355), (1.1843, 0.0029), (1.2078, -0.0347),
        (1.2296, -0.0739), (1.2459, -0.1162), (1.2542, -0.1611), (1.2602, -0.2073), (1.2635, -0.2555)]),
    'arch_rear': ('side', [(-1.8198, -0.2299), (-1.815, -0.184), (-1.802, -0.1406), (-1.7891, -0.0991),
        (-1.7707, -0.0604), (-1.7457, -0.0261), (-1.7197, 0.0063), (-1.6884, 0.033), (-1.654, 0.0548),
        (-1.6175, 0.0713), (-1.5801, 0.0842), (-1.5416, 0.0917), (-1.5028, 0.0958), (-1.4637, 0.0945),
        (-1.4248, 0.0896), (-1.3859, 0.0812), (-1.348, 0.0671), (-1.3108, 0.0493), (-1.283, 0.0188),
        (-1.2551, -0.0112), (-1.2299, -0.0441), (-1.2073, -0.08), (-1.1917, -0.12), (-1.1798, -0.1621),
        (-1.1778, -0.206)]),
    # The front arch's lip ahead of the wheel, from above the bar's lower edge down past the valance's: the end of
    # the valance, which reaches to the lip under the bar. Read off a map of the front's unrolled view at half a
    # millimetre a pixel, 3 mm outside the lip's brink. (Measured from the side, rays cast on the lip slip past it
    # into the wheel's opening, and the line came out crossing the bar's edge twice.)
    'valance_end': (FRONT_VIEW, [(0.919, -0.04), (0.9095, -0.09), (0.8995, -0.12), (0.887, -0.185), (0.881, -0.222)]),
    # The sill's lower edge, 7 mm above the body's: no seam, the sill rolls in under the car there (sections at
    # z = -0.9, -0.3, 0.3). PLACED.
    'sill_low': ('side', [(0.60, -0.262), (-1.25, -0.262)]),
    # The bonnet's shut line on the wing's top, 0.1-0.3 mm deep, the same on both sides. It runs on past the
    # bonnet's rear corner and front edge so that it crosses them.
    'bonnet_side': ('top', [(0.700, 0.31), (0.700, 0.34), (0.700, 0.37), (0.700, 0.40), (0.703, 0.45), (0.6955, 0.50), (0.696, 0.60), (0.698, 0.70),
                            (0.699, 0.80), (0.700, 0.90), (0.701, 1.00), (0.701, 1.10), (0.703, 1.15),
                            (0.705, 1.25), (0.707, 1.30), (0.7115, 1.35), (0.713, 1.40), (0.714, 1.46)]),
    # The bonnet's front edge: over the grille 5 mm behind the brink (a drop of 14-20 mm); over the lamps, whose
    # lenses lean back under it, 4 mm behind the step where the bonnet ends (sections along the car at x = 0.45,
    # 0.55, 0.65 and 0.70), which falls back towards the corner. Between the two it follows the lamp's inner corner:
    # a slanted step back, read off a map from above at a third of a millimetre a pixel.
    'bonnet_front': ('top', [(-0.02, 1.4835), (0.0, 1.4835), (0.13, 1.4805), (0.28, 1.4785), (0.38, 1.4735),
                             (0.412, 1.4735), (0.420, 1.470), (0.4255, 1.460), (0.4375, 1.436), (0.443, 1.4305), (0.45, 1.428), (0.55, 1.409), (0.65, 1.391),
                             (0.70, 1.383), (0.74, 1.375)]),
    # The bonnet's rear edge against the cowl, a groove 3 mm deep in the middle and 0.2-0.7 mm towards its outer
    # end, where it sweeps back to the shut line on the wing.
    'bonnet_rear': ('top', [(-0.02, 0.6435), (0.0, 0.6435), (0.08, 0.6415), (0.13, 0.638), (0.18, 0.6345), (0.23, 0.626),
                            (0.28, 0.6175), (0.33, 0.6065), (0.38, 0.590), (0.43, 0.5695), (0.46, 0.5535),
                            (0.49, 0.5385), (0.52, 0.528), (0.55, 0.5075), (0.58, 0.4945), (0.61, 0.473),
                            (0.64, 0.4535), (0.67, 0.433), (0.72, 0.40)]),
    # The wing's rear upper edge, from the door's shut line along the brink where the wing falls to the cowl and
    # the bonnet's corner: PLACED on the step in sections at z = 0.35 and 0.42 (y 0.41 and 0.384).
    'pillar_foot': ('side', [(0.26, 0.422), (0.30, 0.415), (0.35, 0.407), (0.40, 0.394), (0.45, 0.378), (0.50, 0.365)]),
    # The A-pillar's foot, seen from above, car (x, z): the pillar does not end in a point over the screen's lower
    # corner but runs on down onto the wing's top, as on the source, from the screen's corner along the cowl's outer
    # end to the bonnet's rear corner and back along the wing's rear upper edge to the door frame's corner. PLACED:
    # the source has no groove there, and these are the built neighbours' own edges, 3 mm in over them, with a
    # point down between the wing's rear edge and the door's frame. (Ended on a line between the
    # screen's corner and the frame's, the pillar stood as a wedge over a hole 5 cm across. Given as a plain list of
    # points in the roof's outline it was taken for the panel's middle, and its points were put at x = 0.)
    'roof_foot': ('top', [(0.656, 0.380), (0.634, 0.397), (0.697, 0.421), (0.707, 0.413), (0.707, 0.373),
                          (0.717, 0.357), (0.728, 0.3765), (0.733, 0.3765)]),
    # The wing's front edge beside the indicator, its groove seen from the side, run on up to the bonnet's edge
    # and down past the bumper's upper edge.
    'wing_front': ('side', [(1.345, 0.30), (1.352, 0.24), (1.355, 0.19), (1.37, 0.12), (1.385, 0.045),
                            (1.39, 0.02)]),
    # The front bumper's black bar: its upper edge under the lamps and the grille, a groove 0.6-1.9 mm deep, from
    # the car's middle round the corner to the arch's flare, and its lower edge over the painted valance, both
    # followed in the front's unrolled view (blender/cast_follow.py). The red stripe in it is laid on later.
    'front_bumper_top': (FRONT_VIEW, [(-0.02, 0.0355), (0.40, 0.0355), (0.70, 0.0355), (0.76, 0.0405),
                                      (0.82, 0.044), (0.96, 0.044)]),
    'front_bumper_low': (FRONT_VIEW, [(-0.02, -0.0725), (0.42, -0.0715), (0.60, -0.0725), (0.78, -0.0725),
                                      (0.84, -0.072), (0.90, -0.0685), (0.93, -0.068)]),
    # The outer edge of the front arch's flare, which is black plastic on the car. The source's flare has no groove
    # there: it falls steeply from its crown and rounds into the wing. Along rays from the wheel's middle (every 30
    # degrees over the arch) the fall ends 6.6 cm outside the arch's lip (where rays first meet the body past the
    # tyre), so this is the lip moved that far outwards. (Moved 5 cm, its first place, it lay on the flare's slope.)
    'flare': ('side', [(1.3268, -0.2527), (1.3261, -0.2119), (1.3201, -0.1565), (1.3105, -0.1025), (1.2916, -0.0513), (1.2660, -0.0037), (1.2377, 0.0417), (1.2018, 0.0813), (1.1610, 0.1154), (1.1160, 0.1434), (1.0671, 0.1628), (1.0170, 0.1769), (0.9659, 0.1859), (0.9140, 0.1878), (0.8624, 0.1824), (0.8120, 0.1698), (0.7631, 0.1521), (0.7168, 0.1278), (0.6727, 0.0984), (0.6343, 0.0615), (0.5996, 0.0206), (0.5689, -0.0246), (0.5444, -0.0743), (0.5230, -0.1272), (0.5070, -0.1840), (0.5031, -0.2318), (0.503, -0.266)]),
}


def split(line, level=-0.06):
    """A flare's line in the side view, (z, y), in two at the strip's lower edge where it goes under that edge
    on the doors' side of its arch: the part over the edge and the leg under it, each in the line's own direction
    and ending on the edge. The leg is run on down past the sill's lower edge, so that it crosses it."""
    line = [np.array(p) for p in line]
    middle = (line[0][0] + line[-1][0]) / 2
    doors = min(line[0], line[-1], key=lambda p: abs(p[0] + 0.28))  # the end nearer the doors
    if doors is line[0]:  # the leg comes first
        k = next(i for i, p in enumerate(line) if p[1] > level)
        on = line[k - 1] + (level - line[k - 1][1]) / (line[k][1] - line[k - 1][1]) * (line[k] - line[k - 1])
        return [on, *line[k:]], [np.array((line[0][0], -0.275)), *line[:k], on]
    k = next(i for i in range(len(line) - 1, -1, -1) if line[i][1] > level)
    on = line[k] + (level - line[k][1]) / (line[k + 1][1] - line[k][1]) * (line[k + 1] - line[k])
    return [*line[:k + 1], on], [on, *line[k + 1:], np.array((line[-1][0], -0.275))]


# The flares end on the strip's lower edge on the doors' side of each arch, as on the photographs: a flare's leg
# there is as high as the strip, which runs into it, and under the strip the body is painted up to the lip round
# the arch's opening (the user, 2026-12-06, drawn on a picture; cast as the source has them, the legs went on down
# to the sill's lower edge). So each flare's two lines are split at y = -0.06: '..._cut' is the part the flare
# keeps, '..._leg' the part under the strip, between which a painted panel takes the leg's place.
for name in ('flare', 'rear_flare', 'arch_front', 'arch_rear'):
    over, leg = split(MEASURED[name][1])
    MEASURED[name + '_cut'] = ('side', [tuple(q) for q in over])
    MEASURED[name + '_leg'] = ('side', [tuple(q) for q in leg])

# Seams that are straight or evenly curved on the car, and how far each may leave its measured points
# (cast.py's seam(fair=)): the window's edges and the frame's.
FAIR = {'screen_upper': 0.003, 'screen_lower': 0.003, 'frame_top': 0.003, 'door_glass': 0.003, 'hatch_glass': 0.003, 'hatch_low': 0.003, 'quarter_glass': 0.003, 'quarter_frame': 0.003, 'quarter_window': 0.003, 'door_frame': 0.003, 'belt': 0.003, 'bonnet_side': 0.003}
WITHOUT = {
    # The black rubbing strip along the flank, a part of its own later: from its upper edge (a groove at
    # y = 0.058) to its lower one (y = -0.06).
    'strip': ('side', [(-1.25, -0.068), (1.40, -0.068), (1.40, 0.066), (-1.25, 0.066), (-1.25, -0.068)]),
    # The door handle and the lock under it.
    'handle': ('side', [(-0.74, 0.135), (-0.60, 0.135), (-0.60, 0.27), (-0.74, 0.27), (-0.74, 0.135)]),
    # The indicator repeater on the wing.
    'repeater': ('side', [(0.89, 0.18), (0.955, 0.18), (0.955, 0.245), (0.89, 0.245), (0.89, 0.18)]),
    # The sunroof's outline on the source, seen from above, car (x, z): the roof is cast smooth across it (asked
    # for 2026-12-05: the car on the photographs has none), and across a stub at the roof's front middle.
    'sunroof': ('top', [(-0.02, -0.88), (0.38, -0.88), (0.38, -0.18), (-0.02, -0.18), (-0.02, -0.88)]),
    'roof_stub': ('top', [(-0.03, 0.03), (0.035, 0.03), (0.035, -0.145), (-0.03, -0.145), (-0.03, 0.03)]),
    # The wipers along the windscreen's foot, seen from the front, car (x, y).
    'wipers': ('front', [(-0.01, 0.36), (0.70, 0.36), (0.70, 0.43), (-0.01, 0.48), (-0.01, 0.36)]),
    # The two slots and the filler cap on the C-pillar: the panel is carried on under them, and they are laid on
    # later.
    'slots': ('side', [(-1.66, 0.33), (-1.38, 0.33), (-1.38, 0.47), (-1.66, 0.47), (-1.66, 0.33)]),
    # The rear wiper's spindle under the rear screen, seen from behind, car (x, y).
    'rear_wiper': ('rear', [(-0.03, 0.365), (0.14, 0.365), (0.14, 0.455), (-0.03, 0.455), (-0.03, 0.365)]),
    # The front number plate on the bar and the valance, and the small slots beside it, in the front's view.
    'front_plate': (FRONT_VIEW, [(-0.03, -0.14), (0.38, -0.14), (0.38, 0.005), (-0.03, 0.005), (-0.03, -0.14)]),
    # The rear number plate's recess and the reflector beside it in the bumper, in the corner's view.
    'rear_plate': (CORNER_VIEW, [(-0.03, -0.235), (0.29, -0.235), (0.29, -0.05), (-0.03, -0.05), (-0.03, -0.235)]),
    'reflector': (CORNER_VIEW, [(0.32, -0.16), (0.51, -0.16), (0.51, -0.05), (0.32, -0.05), (0.32, -0.16)]),
    # The badge in the middle of the black panel between the tail lamps.
    'rear_badge': (CORNER_VIEW, [(-0.05, 0.06), (0.06, 0.06), (0.06, 0.20), (-0.05, 0.20), (-0.05, 0.06)]),
    # The door mirror, which stands in the front corner of the door's glass.
    'mirror': ('side', [(0.12, 0.32), (0.27, 0.32), (0.27, 0.45), (0.12, 0.45), (0.12, 0.32)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.
bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, fair=FAIR.get(name))
         for name, line in MEASURED.items()}
seams.update({name: seam(source, view, points, corners=True) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
# The lamp's split lies in the groove between the two lenses, where the source's depth jumps by 5 to 15 mm from
# point to point (the indicator stands proud of the headlamp). Seen in the front's unrolled view, in which both
# lenses are cast, that noise moves the line sideways and their edges came out jagged. Its depth is the headlamp's
# own, read 6 mm inside the line and made an even curve (order 2) along its height: the headlamp's lens ends on it,
# and the indicator's edge steps down to it.
edge = seams['lamp_split']
beside = source.mean_height('front', np.column_stack([edge[:, 0] - 0.006, edge[:, 2]]))
there = ~np.isnan(beside)
edge[:, 1] = -np.polyval(np.polyfit(edge[there, 2], beside[there], 2), edge[:, 2])
if len(args) > 2:
    os.makedirs(args[2], exist_ok=True)
    sheet(source, 'side', (-2.1, 1.65, -0.48, 0.95), MEASURED, seams, os.path.join(args[2], 'side.png'))
    sheet(source, 'top', (0.0, 0.92, -2.1, 1.65), MEASURED, seams, os.path.join(args[2], 'top.png'))
    sheet(source, WING_VIEW, (0.4, 1.5, -0.30, 0.40), MEASURED, seams, os.path.join(args[2], 'wing.png'))


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from the middle of its rear edge round to the middle of its front.
# Each seam is given in the direction the outline runs: a seam given the wrong way round is silently replaced by a
# straight edge between its two crossings (the bonnet's front edge was, and cut 3 cm off the bonnet over the grille).
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
             ['bonnet_rear', 'bonnet_side', '-bonnet_front', [(0.0, 1.50), (0.0, 0.62)]], mirror=True,
             picture=picture('bonnet'))
# A door, seen from the side: its painted skin from the sill's line to the belt, and above it the black frame
# round the window with the glass in it, in the same part.
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', '-belt', '-door_rear'],
              pair=True, without=['strip', 'handle'], limit=700, picture=picture('door'))
made += panel(source, seams, 'body_door', 'black', 'side', ['door_frame'], pair=True, without=['mirror'],
              openings=[['door_glass']], limit=400)
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              order=3, limit=100)
# A front wing, unrolled round an axis inside it: from the door's shut line over the crest to the bonnet's shut
# line, down beside the indicator to the bumper and back over the arch's flare to the sill.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', [(0.325, 0.308), (0.41, 0.367)], 'bonnet_side', 'wing_front', 'front_bumper_top', 'flare', '-sill'],
              pair=True, without=['strip', 'repeater'], limit=700, picture=picture('wing'))
# The windscreen, seen from the front: its left half, mirrored, one even sheet (a polynomial of order 3).
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_upper', 'screen_tuck', [(0.0, 0.36), (0.0, 0.78)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=200)
# The roof with the A-pillars, seen from above: its left half, from the middle of its rear edge forwards to the
# windscreen, round the screen's corner and down its side, then up the pillar's outer edge along the door's frame
# and back along the roof's side to its rear edge. The pillar's foot runs on down onto the wing's top ('roof_foot').
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.32), (0.0, 0.70)], 'screen_upper', 'roof_foot', 'frame_top', '-roof_rear'], mirror=True,
              without=['sunroof', 'roof_stub'], tolerance=0.002, limit=800, picture=picture('roof'))
# The cowl between the bonnet and the windscreen, seen from above: its left half, under the wipers. In the
# middle it is a strip 2.5 cm wide under the bonnet's rear edge. Its outer end, from the wing's top to the
# screen's lower corner, is a straight line in its view: seen from the front the screen's foot has no source past
# its corner but the wing's front, far ahead.
made += panel(source, seams, 'body_cowl', 'paint', 'top',
              ['bonnet_rear', [(0.73, 0.428), (0.60, 0.37)], 'screen_lower', [(0.0, 0.58), (0.0, 0.67)]],
              mirror=True,
              limit=300, picture=picture('cowl'))
# A quarter panel, seen from the side: from the door's shut line along the belt under the rear side window and
# up behind it, along the roof's edge over the C-pillar, down the tailgate's seam to the tail lamp, along the
# bumper to the arch and over its flare to the sill. The window's black frame and glass are in the same part.
made += panel(source, seams, 'body_quarter', 'paint', 'side',
              ['door_rear', 'quarter_window', 'frame_top', 'hatch_side', 'lamp_front', 'rear_bumper_top', '-rear_flare',
               'sill'], pair=True, without=['strip', 'slots'], limit=900, picture=picture('quarter'))
made += panel(source, seams, 'body_quarter', 'black', 'side', ['quarter_frame'], pair=True,
              openings=[['quarter_glass']], limit=300)
made += panel(source, seams, 'body_quarter', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False,
              order=3, limit=100)
# The tailgate: its left half, from the middle of the roof's rear edge out, down its side seam on the C-pillar to
# the tail lamp, back along its lower edge to the middle, and up the middle round the rear screen. The glass is
# in the same part.
made += panel(source, seams, 'body_bootlid', 'paint', HATCH_VIEW,
              ['roof_rear', 'hatch_side', '-hatch_low', '=hatch_mid_low', '~-hatch_glass', '=hatch_mid_top'], mirror=True,
              without=['rear_wiper'], limit=900, picture=picture('tailgate'))
made += panel(source, seams, 'body_bootlid', 'glass', 'rear', ['hatch_glass', [(0.0, 0.41), (0.0, 0.79)]],
              mirror=True, rolled=False, order=3, limit=200)
# The grille's panel between the bonnet's lip, the headlamps and the bumper, seen in the front's view:
# its left half, one flat black surface (order 1) as deep as the source's deepest tenth there, behind the bars, out
# to the headlamp, which with the indicator fills the space between the bonnet and the bar out to the wing.
made += panel(source, seams, 'body_grille', 'black', FRONT_VIEW,
              [[(0.0, 0.03), (0.0, 0.18)], 'lip_low', 'grille_end', '-front_bumper_top'], mirror=True, order=1,
              lowest=True, joins=False, limit=160)
# The headlamp, from the grille to the indicator: cast as the source has it, as the indicator is, so the two
# lenses meet in one surface on the line between them (as even domes, the two stood apart there).
# Its upper and inner edges are rolled 25 and 20 mm back, in under the bonnet's lip and in beside the grille's end:
# the lens leans back under the lip, and with no edge there one saw through between the two.
made += panel(source, seams, 'headlight', 'lens', FRONT_VIEW,
              [('-headlamp_left', 0.0, 0.02), ('grille_top', 0.0, 0.025), '=-lamp_split', '=-lamp_low'],
              pair=True, joins=False, limit=80)
# The indicator is cast as the source has it, not as a dome: it curves from the front round the corner onto the
# flank, where it ends on the wing's front edge (the user, 2026-12-05: one even dome stood out flat in front of
# the corner, with a gap to the wing behind it).
# Its edge on the line stands proud of the headlamp: it is rolled 10 mm down in amber, down past the headlamp's lens,
# so no slit shows between the two.
made += panel(source, seams, 'blinker', 'amber', FRONT_VIEW, ['~lamp_split', ('grille_top', 0.0, 0.025), 'wing_front', '-lamp_low'],
              pair=True, sunk=0.010, trim='amber', joins=False, limit=80)
# The front bumper's black bar, from the middle round the corner to the arch's flare; it stands proud of the
# panels round it and joins none of them.
made += panel(source, seams, 'body_bumper_front', 'black', FRONT_VIEW,
              ['front_bumper_top', '-flare', '-front_bumper_low', [(0.0, -0.09), (0.0, 0.05)]], mirror=True,
              without=['front_plate'], joins=False, limit=400)
# The valance under it, painted: from the bar down to where it turns in under the car, round the corner to the
# arch's lip, as on the source and the photographs (the flare stops at the bar), with the air intake's hole in its
# middle and the fog lamp's.
made += panel(source, seams, 'body_valance', 'paint', FRONT_VIEW,
              ['front_bumper_low', 'valance_end', '-valance_low', '=fmid_low', '~intake', '=fmid_high'], mirror=True,
              openings=[['foglamp']], without=['front_plate'], sunk=0.03, joins=False, limit=500)
made += panel(source, seams, 'body_intake', 'black', FRONT_VIEW, ['intake', [(0.0, -0.14), (0.0, -0.23)]],
              mirror=True, order=1, lowest=True, rolled=False, joins=False, limit=60)
made += panel(source, seams, 'foglight', 'lens', FRONT_VIEW, ['foglamp'], pair=True, rolled=False, order=2,
              joins=False, limit=30)
# The black panel between the tail lamps, under the tailgate: its left half,
# an even dome (order 2; cast as it is, the badge in its middle and its ribs made it lumpy). The ribs are
# laid on later.
made += panel(source, seams, 'body_rear', 'black', CORNER_VIEW, ['=rmid', 'hatch_low', 'lamp_inner', '-rear_bumper_top'],
              mirror=True, order=2, without=['rear_badge'], limit=200)
# The tail lamps: one part in three colours, three panels without rolled edges on the source's own surface (its
# sharp corner between the rear face and the flank with it), ending on the seams round the lamp and divided by two
# plain lines, so the fields meet edge to edge. The source's lens is one field: the division follows the
# photographs, amber on the corner, red over a white reversing lamp towards the middle. (Each field was first a
# closed outline of its own, half a millimetre to 5 mm inside the seams, and an even dome: three surfaces with
# steps between them, a rounded corner and slits round the lamp. The user, 2026-12-05.)
split_up, split_down = [(0.645, 0.03), (0.645, 0.22)], [(0.645, 0.22), (0.645, 0.03)]
across_out, across_in = [(0.53, 0.105), (0.66, 0.105)], [(0.66, 0.105), (0.53, 0.105)]
for colour, round_it in (('amber', ['hatch_low', 'lamp_front', '-rear_bumper_top', split_up]),
                         ('tail', ['hatch_low', split_down, across_in, '-lamp_inner']),
                         ('reverse', [across_out, split_down, '-rear_bumper_top', '-lamp_inner'])):
    made += panel(source, seams, 'taillight', colour, CORNER_VIEW, round_it, pair=True, rolled=False, joins=False,
                  limit=60)
# The rear bumper, black from its upper edge down to where it turns in under the car, round the corner to the
# arch's lip, as on the source and the photographs (the flare stops on its upper edge): one section swept round the corner, as
# cast as it is the plate's recess, the reflector and the exhaust under it made it lumpy. The plate and the
# reflector are parts of their own later; it stands proud and joins none of its neighbours.
made += panel(source, seams, 'body_bumper_rear', 'black', CORNER_VIEW,
              [[(0.0, -0.25), (0.0, 0.07)], 'rear_bumper_top', 'rear_bumper_end', '-rear_bumper_low'],
              mirror=True, without=['rear_plate', 'reflector'], swept='path', even=0.06, joins=False, limit=500)
# A sill, seen from the side: from the sill's line under the doors down to where it rolls in under the car,
# between the lips round the arches' openings. One section swept along the car.
made += panel(source, seams, 'body_sill', 'paint', 'side',
              ['sill', ('-arch_front_leg', 0.002, 0.025), 'sill_low', ('-arch_rear_leg', 0.002, 0.025)], pair=True,
              swept='curved', limit=200)
# The arches' flares, black plastic: each from the strip's lower edge over the wheel, between its outer edge on the
# panels and the lip round the arch's opening, where its edge is rolled 25 mm in. Neither reaches past the bumper beside it,
# as on the source and the photographs (asked for 2026-12-05): the front one ends on the bar's lower edge, beside
# the bar's slanted end, with the valance under it reaching to the lip; the rear one ends on the bumper's upper
# edge, and the bumper reaches to the lip.
made += panel(source, seams, 'body_flare_front', 'black', 'side',
              ['flare_cut', ('arch_front_cut', 0.002, 0.025), 'front_bumper_low'], pair=True, limit=400)
made += panel(source, seams, 'body_flare_rear', 'black', 'side',
              ['rear_flare_cut', 'rear_bumper_top', ('arch_rear_cut', 0.002, 0.025)], pair=True, limit=400)
# Where the flares' legs were, under the strip: a painted panel in each wing and quarter panel, between the leg's
# outer edge and the lip, down to the sill's line. The source has the flare's leg there, with its ridges; painted
# as cast they showed as dents, so each is one flat face (order 1), its edge rolled in round the lip as the flare's.
made += panel(source, seams, 'body_wing', 'paint', 'side', ['flare_leg', 'sill', ('arch_front_leg', 0.002, 0.025)],
              pair=True, order=1, limit=30)
made += panel(source, seams, 'body_quarter', 'paint', 'side', [('arch_rear_leg', 0.002, 0.025), 'sill', 'rear_flare_leg'],
              pair=True, order=1, limit=30)
joined(made)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (strips, stripes, handles, mouldings, wipers, plates), and where it has nothing to measure
# (the car's underside); the mirrors and the wheel are measured on the source in their own ways. All of it is
# marked as standing off the source, and blender/cast_check.py measures none of it.
# The screens' glass lies lower than the panels round it, by the height of the rubber that sits on its edge.
sunk(('body_screen', 'body_bootlid'))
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
        by_colour.setdefault(shade if isinstance(shade, tuple) else (shade, measured), []).extend(tuple(int(i) + first for i in f) for f in group)
    edges.extend((int(a) + first, int(b) + first) for a, b in sharp)


def blender(points):
    """Car points (x left, y up, z forward) as Blender's."""
    p = np.atleast_2d(np.asarray(points, float))
    return np.column_stack([p[:, 0], -p[:, 2], p[:, 1]])


# The black rubbing strip along the flank, between the arches' flares, between the grooves at its edges on the
# source (y = 0.058 and -0.06), 12 mm proud, in a piece for each panel it crosses, 4 mm short of the doors' shut
# lines; and the red stripe in its upper part, 1 cm high and a millimetre prouder. It ends on the flares' outer
# edges, 5 mm short of them, and those lean: a strip with square ends ran 7 cm in over the front flare along its
# lower edge and stopped 5 cm short of the rear one along its upper (the user, 2026-12-06, with a picture).
FLARE_ENDS = {  # each flare's edge towards the doors as (y, z) upwards, and which way along the car the strip lies
    0.62: (np.array(sorted((y, z) for z, y in MEASURED['flare'][1] if z < 0.9 and abs(y) < 0.09)), -1),
    -1.17: (np.array(sorted((y, z) for z, y in MEASURED['rear_flare'][1] if z > -1.5 and abs(y) < 0.09)), 1),
}


def strip(side, y, across, proud, front, rear):
    """A bar of the strip from z = front to rear at the height y. An end at a flare is laid to where the flare's
    edge is nearest at the bar's heights, and its end face is then leant along the edge: each of its points is
    moved along the car to 5 mm short of the edge at its own height, and keeps its height over the panel."""
    ends = {z: FLARE_ENDS[z] for z in (front, rear) if z in FLARE_ENDS}
    reach = {z: (lambda at, edge=edge, way=way: np.interp(at, edge[:, 0], edge[:, 1]) + 0.005 * way)
             for z, (edge, way) in ends.items()}
    short = {z: (min if ends[z][1] < 0 else max)(reach[z](y + np.array(across))) for z in ends}
    points, faces, sharp = laid(tree, 'side', [(short.get(front, front), y), (short.get(rear, rear), y)], across,
                                proud, side)
    points = np.array(points, float)

    def skin(z, height):
        return tree.ray_cast(Vector((2 * side, -z, height)), Vector((-side, 0, 0)))[0].x

    for z, to in short.items():
        for i in np.nonzero(np.abs(-points[:, 1] - to) < 1e-6)[0]:
            new = float(reach[z](points[i, 2]))
            points[i, 0] += skin(new, points[i, 2]) - skin(to, points[i, 2])
            points[i, 1] = -new
    return points, faces, sharp


for side, tag in ((1, '_L'), (-1, '_R')):
    for name, front, rear in (('body_wing', 0.62, 0.465), ('body_door', 0.455, -0.753), ('body_quarter', -0.773, -1.17)):
        put(name + tag, 'black', *strip(side, -0.001, (-0.059, 0.059), 0.012, front, rear))
        put(name + tag, 'red', *strip(side, 0.034, (-0.005, 0.005), 0.013, front, rear))
    # The door handle: one bar where the source's handle stands proud of the door.
    put('body_door' + tag, 'black', *laid(tree, 'side', [(-0.735, 0.243), (-0.615, 0.243)], (-0.013, 0.013), 0.018,
                                          side))
    # The two slots on the C-pillar, as black bars.
    for y in (0.445, 0.375):
        put('body_quarter' + tag, 'black', *laid(tree, 'side', [(-1.64, y), (-1.42, y)], (-0.016, 0.016), 0.006, side))
# The red stripes in the bumpers, 1 cm high, where the source has a groove: the front bar's at y = 0, the rear
# bumper's at y = 0.01, from the car's middle round the corner to the arch, laid on each half and mirrored.
for name, view, y, end in (('body_bumper_front', FRONT_VIEW, -0.003, 0.87), ('body_bumper_rear', CORNER_VIEW, 0.0105, 0.80)):
    points, faces, _ = laid(tree, view, [(0.0, y), (end, y)], (-0.005, 0.005), 0.004, half=True)
    put(name, 'red', points, faces)
    put(name, 'red', points * [-1, 1, 1], [f[::-1] for f in faces])

# The bar's flat top under the lamps: a black strip from the lamps' lower edge forwards and down to the bar's upper
# edge, from the grille round the corner to the wing, so no gap shows under the lenses. Not cast: seen from the
# front it lies edge-on.
flat_front, lift_front = frame(FRONT_VIEW, 1)[1], frame(FRONT_VIEW, 1)[0]
along = np.linspace(0.40, 0.80, 21)
rows = []
for name in ('lamp_low', 'front_bumper_top'):
    uv, h = flat_front(seams[name])
    order = np.argsort(uv[:, 0])
    rows.append(lift_front(np.column_stack([along, np.interp(along, uv[order, 0], uv[order, 1])]),
                           np.interp(along, uv[order, 0], h[order])))
shelf_points = np.vstack(rows)
shelf_faces = [(k, k + 1, len(along) + k + 1, len(along) + k) for k in range(len(along) - 1)]
for side in (1, -1):
    points = shelf_points * [side, 1, 1]
    put('body_bumper_front', 'black', points, solid(points, shelf_faces, points.mean(axis=0) - (0, 0, 1)))

# The grille's bars: four plain bars laid on the grille's flat face, 16 mm high and 12 mm proud, from the car's
# middle out to the headlamps, painted as on the photographs.
face = bpy.data.objects['body_grille'].data
on_it = np.array([face.vertices[i].co for f, lip in zip(face.polygons, face.attributes['lip'].data) if not lip.value
                  for i in f.vertices])
on_it = on_it[on_it[:, 0] > 0]  # the left half: z = a + b x + c y (Blender X = x, Y = -z, Z = y)
plane = np.linalg.lstsq(np.column_stack([np.ones(len(on_it)), on_it[:, 0], on_it[:, 2]]), -on_it[:, 1], rcond=None)[0]
HIGH, PROUD = 0.016, 0.012
bar_verts, bar_faces, bar_ends = [], [], []


def bar(stations, y):
    """One bar along the car's x through the stations given, its section the same at each, closed at both ends."""
    first = len(bar_verts)
    for x in stations:
        z = plane @ (1, abs(x), y)
        bar_verts.extend((x, -(z + out), y + up) for up, out in ((-HIGH / 2, 0), (-HIGH / 4, PROUD), (HIGH / 4, PROUD),
                                                                  (HIGH / 2, 0)))
    for k in range(len(stations) - 1):
        for j in range(3):
            a, b, c, d = first + 4 * k + j, first + 4 * k + 4 + j, first + 4 * k + 5 + j, first + 4 * k + 1 + j
            bar_faces.extend([(a, b, c), (a, c, d)])
    last = first + 4 * (len(stations) - 1)
    bar_faces.extend([(first, first + 1, first + 2), (first, first + 2, first + 3),
                      (last, last + 2, last + 1), (last, last + 3, last + 2)])
    bar_ends.extend((i + j, i + (j + 1) % 4) for i in (first, last) for j in range(4))


for y in (0.147, 0.117, 0.087, 0.057):
    end = 0.418 + (y - 0.037) * (0.438 - 0.422) / 0.154  # the headlamp's slanted inner edge
    bar([-end, 0, end], y)
put('body_grille', 'paint', bar_verts, bar_faces, bar_ends)


def across_car(name, view, line, back=True):
    """A moulding round a glass across the car, seen from an end: laid along the left half of its edge, from the
    car's middle and (unless `back` is False, for a path that ends open) back to it, and mirrored, so that the two
    halves are the same. Gives the two halves, each its points and triangles, for rested() to lay more on."""
    line = np.array([p for p in line if p[0] > 1e-6])
    path = np.vstack([(0.0, line[0][1]), line] + ([(0.0, line[-1][1])] if back else []))
    points, faces, _ = laid(tree, view, path, *MOULDING, half=True, level=0.006)
    halves = [(points, faces), (points * [-1, 1, 1], [f[::-1] for f in faces])]
    for half in halves:
        put(name, 'black', *half)
    return halves


# The rubbers round the windscreen and the rear screen: a black band 15 mm wide over each glass's edge, level with
# the panel beside the glass, its foot 7 mm on under that panel. The windscreen has none along its foot, where the
# glass goes down behind the bonnet's edge: its moulding is an open path along the roof and down the pillar, run
# 4 cm on past the glass's lower corner so that its end does not stand open over the cowl.
MOULDING = ((-0.015, 0.007), 0.0)
flat = {view: frame(view, 1)[1] for view in ('front', 'rear', 'side')}
upper, lower = flat['front'](seams['screen_upper'])[0], flat['front'](seams['screen_lower'])[0]
cut = crossing(upper, lower)
upper = upper[:cut[0] + 1] if cut else upper
on = upper[-1] - upper[-4]
rubbers = across_car('body_screen', 'front', np.vstack([upper, upper[-1] + 0.04 * on / np.linalg.norm(on)]), back=False)
across_car('body_bootlid', 'rear', flat['rear'](seams['hatch_glass'])[0])

put('body_bootlid', 'black', *laid(tree, 'rear', [(0.06, 0.395), (-0.30, 0.47)], (-0.007, 0.007), 0.025))

# The number plates: plain flat white plates, 52 by 11 cm, standing 4 mm in front of the panels behind them at
# their foremost (rearmost) corner: on the front bar and valance, and in the rear bumper's recess. (Laid on the
# swept bumpers as bars, they sank into them in places.)
def end_plate(name, y, toward):
    hits = [tree.ray_cast(Vector((x, -3 * toward, y + dy)), Vector((0, toward, 0)))[0]
            for x in np.linspace(-0.26, 0.26, 9) for dy in np.linspace(-0.055, 0.055, 5)]
    face = min(h.y for h in hits) if toward > 0 else max(h.y for h in hits)  # Blender Y = -z
    face -= 0.004 * toward
    put(name, 'plate', *box((-0.26, 0.26), sorted((face, face - 0.006 * toward)), (y - 0.055, y + 0.055), top=True)[:2])


end_plate('plate_front', -0.075, 1)
end_plate('body_bumper_rear', -0.142, -1)

# The door mirrors, loose parts as in the game, measured on the source as sections along the housing, from the door
# outwards: its outline seen from the front (where rays from the front meet it, 2 mm inside), and at each section
# the housing's front face seen from the front, and behind it the frame with the glass in it, seen from behind. The
# housing leans back, 6 cm from its inner end to its outer one. The glass ends a frame's width short of its two
# ends. The foot it stands on, in the front corner of the door's glass, is a short rod from inside the door.
MIRROR_RIM = np.array([(0.896, 0.384), (0.892, 0.399), (0.885, 0.413), (0.871, 0.419), (0.857, 0.421), (0.836, 0.422),
                       (0.812, 0.425), (0.794, 0.426), (0.773, 0.420), (0.774, 0.384), (0.773, 0.348), (0.794, 0.342),
                       (0.812, 0.343), (0.836, 0.344), (0.860, 0.343), (0.876, 0.344), (0.892, 0.352), (0.898, 0.367)])
FRAME, LEDGE = 0.008, 0.003


def mirror_section(x, glazed):
    edge = np.roll(MIRROR_RIM, -1, axis=0) - MIRROR_RIM
    cuts = [a[1] + (x - a[0]) / e[0] * e[1] for a, e in zip(MIRROR_RIM, edge) if e[0] and 0 <= (x - a[0]) / e[0] < 1]
    low, high = min(cuts), max(cuts)

    def front(y):
        return float(source.mean_height('front', np.array([(x, y)]), 1)[0])

    def rear(y):
        return -float(source.mean_height('rear', np.array([(x, y)]), 1)[0])

    ring = [(front(y), y) for y in low + (high - low) * np.array([0, 0.06, 0.25, 0.5, 0.75, 0.94, 1])]
    upper, lower, glass = rear(high - FRAME / 2), rear(low + FRAME / 2), rear((low + high) / 2)
    deep = (glass, glass) if glazed else (upper, lower)
    ring += [(rear(high), high), (upper, high - LEDGE), (upper, high - FRAME), (deep[0], high - FRAME - LEDGE),
             (deep[1], low + FRAME + LEDGE), (lower, low + FRAME), (lower, low + LEDGE), (rear(low), low)]
    assert not np.isnan(ring).any(), f'the mirror has no source at x = {x}'
    return [(x, y, z) for z, y in ring]


# The sections' x, and whether the glass is in them: it starts and ends between two sections 3 mm apart.
stations = [(0.778, False), (0.785, False), (0.788, True), (0.80, True), (0.83, True), (0.86, True), (0.878, True),
            (0.881, False), (0.888, False), (0.893, False)]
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
    put('mirror' + tag, 'black', *rod(blender((side * 0.70, 0.35, 0.215))[0], blender((side * 0.785, 0.375, 0.215))[0],
                                      0.013, 8))

# The wheel: the left front one, as the game takes it. Its middle is where the tyre's lowest points put it (the
# axle 0.289 m over the ground, the real car's 185/60 R14), its width the tyre's on the source. The tyre is its
# section (radius, x) turned round the axle, from bead to bead; the rim is built further down by blender/rim.py.
# WHEEL and REAR are the wheels' middles as the arches and the car's physics have them. The source's tyre is not
# round its own rim: the ring of the rim's 12 windows has its middle 8 mm lower and 5.5 mm further back than the
# tyre's, and the rim is measured round the part's middle. So the part is built round the rim's, HUB.
WHEEL, REAR, BEAD = (0.712, -0.184, 0.927), (0.708, -0.184, -1.493), 0.19
HUB = (0.712, -0.192, 0.9215)
TYRE = [(BEAD, 0.618, 'rubber'), *tyre_section([(0.24, 0.099)], 0.289, 0.710), (BEAD, 0.803, None)]  # the Sora II's shoulder (blender/cast_tyre.py)
put('wheel', None, *turned(TYRE, blender(HUB)[0], TYRE_STEPS))
tyre_cuts(put, blender, (0.710, *HUB[1:]), 0.099, 0.289)

# The car's underside, laid out for front-wheel drive as the Ljung's: none of it is on the source. A flat black
# floor above the sills' lower edge, with a slope up to the valance and one to the rear bumper; over each wheel half
# a barrel clear of the tyre, from a wall at |x| = 0.45 out to 0.76, inside the wings; under the floor an engine
# across the car with the gearbox beside it, a cross member, drive shafts and lower arms, a fuel tank, a beam axle
# on trailing arms, and the exhaust to a silencer behind the left rear wheel. Nothing hangs lower than LOWEST.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.215, -0.266, 0.36, 0.45, 0.76


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, 1.22), (WALL, FLOOR, 1.22), (WALL, FLOOR, -1.70), (-WALL, FLOOR, -1.70)])
plate([(-WALL, -0.215, 1.50), (WALL, -0.215, 1.50), (WALL, FLOOR, 1.22), (-WALL, FLOOR, 1.22)])
plate([(-WALL, FLOOR, -1.70), (WALL, FLOOR, -1.70), (WALL, -0.215, -1.98), (-WALL, -0.215, -1.98)])
# The barrels end level with the sills' lower edge, and the floor lay only between the houses' inner walls and under
# the doors: ahead of and behind each wheel one saw in under the car and through it. A wall closes each end of each
# house, facing the wheel, out to the inside of the body there; and the floor goes out to the valance's lower edge
# ahead of the front wheels and to the rear bumper's behind the rear ones.
END = HOUSE * np.cos(np.radians(15))  # a barrel's ends, along the car from its wheel's middle
SILL = 0.69  # the sill's lower edge ahead of the rear wheel, where the house's foot would come out through it
for side in (1, -1):
    plate([(side * WALL, FLOOR, WHEEL[2] - END), (side * 0.70, FLOOR, WHEEL[2] - END), (side * 0.70, FLOOR, REAR[2] + END),
           (side * WALL, FLOOR, REAR[2] + END)])
    for wheel_z, end, outer in ((WHEEL[2], 1, 0.77), (WHEEL[2], -1, 0.70), (REAR[2], 1, SILL), (REAR[2], -1, 0.71)):
        z = wheel_z + end * END
        points = blender([(side * WALL, -0.277, z), (side * outer, -0.277, z), (side * outer, -0.20, z), (side * WALL, -0.20, z)])
        put('body_floor', 'black', points, solid(points, [(0, 1, 2, 3)], blender((side * 0.6, -0.24, z + end))[0]))
    z = WHEEL[2] + END
    plate([(side * WALL, -0.218, z), (side * 0.775, -0.218, z), (side * 0.70, -0.218, 1.42), (side * WALL, -0.218, 1.47)])
    z = REAR[2] - END
    plate([(side * WALL, -0.22, z), (side * 0.715, -0.22, z), (side * 0.685, -0.22, -1.905), (side * 0.60, -0.22, -1.94),
           (side * WALL, -0.22, -1.95)])
    for _, y, z in (WHEEL, REAR):
        turn = np.radians(np.linspace(-15, 195, 13))
        ring = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        if z == REAR[2]:
            ring[1][0] = (side * SILL, *ring[1][0][1:])
        points = blender(ring[0] + ring[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.33, 0.20), (LOWEST, FLOOR), (0.98, 1.33)),  # engine
                           ('chrome', (0.20, 0.42), (-0.255, FLOOR), (1.01, 1.26)),  # gearbox
                           ('dark', (-0.50, 0.50), (-0.25, FLOOR), (0.72, 0.78)),  # front cross member
                           ('dark', (-0.15, 0.05), (LOWEST, FLOOR), (-0.25, 0.30)),  # middle silencer
                           ('dark', (-0.45, 0.12), (-0.255, FLOOR), (-1.26, -0.84))):  # fuel tank
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.24
RODS = [('chrome', 0.02, 8, (-0.05, PIPE, 0.98), (-0.05, PIPE, 0.30)),  # exhaust: down pipe to the middle silencer,
        ('chrome', 0.02, 8, (-0.05, PIPE, -0.25), (0.30, PIPE, -0.80)),  # past the tank
        ('chrome', 0.02, 8, (0.30, PIPE, -0.80), (0.30, PIPE, -1.33)),
        ('chrome', 0.02, 8, (0.30, PIPE, -1.33), (0.48, PIPE, -1.66)),  # and under the beam to the rear silencer
        ('dark', 0.024, 8, (-0.62, -0.24, REAR[2]), (0.62, -0.24, REAR[2]))]  # the rear beam axle
for side in (1, -1):
    RODS += [('dark', 0.02, 8, (side * 0.20, -0.24, 0.97), (side * 0.62, WHEEL[1], WHEEL[2])),  # drive shaft
             ('dark', 0.02, 6, (side * 0.33, -0.245, 0.78), (side * 0.62, -0.235, 0.93)),  # front lower arm
             ('dark', 0.022, 6, (side * 0.56, -0.24, -1.12), (side * 0.60, -0.24, -1.48))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the flat rear silencer and a tail pipe that comes
# out under the rear bumper on the left, where the source has it, with a black bore.
EXHAUST = (0.52, -0.245)
put('exhaust', 'dark', *box((0.40, 0.60), (1.66, 1.96), (LOWEST, FLOOR), top=True))
for colour, radius, sides, start, end in (('chrome', 0.022, 8, -1.94, -2.07), ('black', 0.016, 8, -2.03, -2.072)):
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
    flat_in = frame(view, 1)[1]
    at = flat_in(ends)[0]
    on = (at[:, 0] > 0) & (np.linalg.norm(at[:, None] - flat_in(line)[0][None], axis=2).min(axis=1) < 0.008)
    return ends[on], at[on]


def shelf(name, low, middle, share, up=False, ahead=None, view=None):
    """A bumper's underside: a black shelf from its lower edge, the seam `low`, in under the car, each point a
    share of the way towards the point `middle` on the car's length. With `up` it is a shelf that faces up, from
    a bumper's upper edge in to the face behind it: the bumper stands proud of the panels over it, and from
    above one saw down behind it. `ahead` keeps only the seam's points ahead of that z. With `view`, the view a
    swept face was cast in, the shelf starts on the face's own edge as built (brim())."""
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


def cap(name, end, view, faces_z):
    """A bumper's end beside the wheel: a black wall from the end of its face in to x = 0.70, inside the body,
    facing the wheel (`faces_z` is the way along the car it faces). The bumper is a shell, and from behind the
    wheel one saw in at its end and out through its face."""
    line, at = brim(name, end, view)
    line = line[np.argsort(at[:, 1])]
    for side in (1, -1):
        outer = line * [side, 1, 1]
        points = np.vstack([outer, np.column_stack([np.full(len(line), side * 0.70), outer[:, 1:]])])
        quads = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, 'black', points, solid(points, quads, points.mean(axis=0) + (0, faces_z, 0)))


shelf('body_bumper_front', 'front_bumper_top', 1.0, 0.92, up=True, ahead=1.40)  # in to the grille and the lamps
shelf('body_bumper_front', 'front_bumper_low', 1.0, 0.92, ahead=1.32)  # in to the valance
shelf('body_bumper_rear', 'rear_bumper_top', -1.5, 0.93, up=True, view=CORNER_VIEW)  # in to the lamps and the panel
shelf('body_bumper_rear', 'rear_bumper_low', -1.5, 0.85, view=CORNER_VIEW)  # in over the floor's rear edge
cap('body_valance', 'valance_end', FRONT_VIEW, -1)
cap('body_bumper_rear', 'rear_bumper_end', CORNER_VIEW, 1)

# What is inside the headlamps and the fog lamps (blender/cast_lamp.py), after the photographs: one rectangular glass with a
# flat reflector plate behind it ('diffuser': the fluted glass scatters the bulb's light over the whole rectangle) and a big
# bowl in it that lights with the headlights, with the bulb's shield in the middle. Each is a plane fitted to the left
# lens's points and an outline of its own edge; the rim stands just behind its farthest-back point. The right lamp is
# the left's mirror image.
def fit_lamp(name, deep, bowl):
    lamp = bpy.data.objects[name]
    glass = [tuple(p.vertices) for p in lamp.data.polygons if p.material_index == lamp.data.materials.find('lens')]
    lamp_points = np.array([lamp.matrix_world @ v.co for v in lamp.data.vertices])
    points = lamp_points[sorted({i for f in glass for i in f})]
    mid = points.mean(axis=0)
    aim = np.linalg.svd(points - mid)[2][2]
    aim = aim if aim[1] < 0 else -aim  # the way the lens faces, forwards (Blender's -y)
    # The lens is rolled back in under the bonnet's lip and the grille, which tilts a plane fitted to all of it: fit
    # it to the faces that face the front (within 30 degrees of the plane's normal), twice over, and take the outline of those.
    for _ in range(3):
        normal = [np.cross(lamp_points[f[1]] - lamp_points[f[0]], lamp_points[f[2]] - lamp_points[f[0]]) for f in glass]
        front = [f for f, n in zip(glass, normal) if abs(n @ aim) > 0.87 * np.linalg.norm(n)]
        points = lamp_points[sorted({i for f in front for i in f})]
        mid = points.mean(axis=0)
        aim = np.linalg.svd(points - mid)[2][2]
        aim = aim if aim[1] < 0 else -aim
    glass = front
    behind = ((points - mid) @ aim).min() - 0.003
    line = lamp_points[cast_lamp.edge(glass)]
    mid = cast_lamp.middle(line, mid, aim, (0, 0, 1))
    shape = cast_lamp.outline(line, mid, aim, (0, 0, 1))
    bulb = 0.2 * np.ptp(shape, axis=0).min() / 2
    glow = cast_lamp.together(
        cast_lamp.unit(mid, aim, (0, 0, 1), None, [(1.0, behind, 'black'), (1.0, behind - deep - 0.02, 'black'), (0.0, behind - deep - 0.02, 'black')],
                       outline=shape),
        cast_lamp.unit(mid, aim, (0, 0, 1), None,
                       [(1.0, behind, 'black'), (0.96, behind, 'chrome'), (0.94, behind - deep, 'diffuser'), (0.0, behind - deep - 0.002, 'diffuser')],
                       outline=shape),
        cast_lamp.unit(mid, aim, (0, 0, 1), np.ptp(shape, axis=0) / 2,  # the bowl is a smooth rounded box: the lens's edge is ragged
                       [(bowl, behind - 0.4 * deep, 'diffuser'), (bowl - 0.04, behind - 0.4 * deep - 0.002, 'lamp'),
                        (bowl * 0.5, behind - 0.9 * deep, 'lamp'), (0.0, behind - deep + 0.004, 'lamp')],
                       power=3.0),
        cast_lamp.unit(mid, aim, (0, 0, 1), (bulb, bulb),
                       [(1.0, behind - 0.6 * deep, 'chrome'), (0.78, behind - 0.65 * deep, 'lamp'),
                        (0.0, behind - 0.65 * deep, 'lamp')]),
    )
    put(name, None, *glow)
    put(name[:-1] + 'R', None, glow[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in glow[1].items()})


fit_lamp('headlight_L', 0.060, 0.78)
fit_lamp('foglight_L', 0.030, 0.70)
for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them; the wheel's is its own middle.
for name, middle in (('wheel', HUB), ('exhaust', (EXHAUST[0], -0.24, -1.85)), ('mirror_L', (0.835, 0.384, 0.20)),
                     ('mirror_R', (-0.835, 0.384, 0.20))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# So have the cast lamps, the plate and the wipers, which the game takes as loose parts too: a lamp glows on the
# side its origin lies on.
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'foglight_L',
             'foglight_R', 'plate_front'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's on circles round the axle: a pressed wheel with a ring of round
# holes, built whole with the source's 12 windows cut in it.
rim(load(args[0]), 12, 'chrome', BEAD, TYRE[0][1] - WHEEL[0], windows=True)
wheel = bpy.data.objects['wheel'].data
wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))


def fit_door_frames():
    """Re-cut the junction of the A-post, front wing and door on the cast panels."""
    import bmesh

    def open_panel(name):
        mesh = bpy.data.objects['body_'+name].data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        return bm, list(bm.verts), mesh

    def finish(panel):
        bm, _, mesh = panel
        bm.normal_update()
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()

    roof = open_panel('roof')
    for side, suffix, skin, inner in ((1, 'L', 0, 0), (-1, 'R', 334, 311)):
        def point(x, d, h):
            return Vector((side*x, -d, h)) / 1000

        def curve(a, b, c, d, steps):
            return [a*(1-t)**3 + b*(3*t*(1-t)**2) + c*(3*t*t*(1-t)) + d*t**3
                    for t in (i/steps for i in range(steps+1))]

        def cut(panel, ids):
            bm, verts, _ = panel
            bmesh.ops.delete(bm, geom=[verts[i] for i in ids], context='VERTS')
            return bm, verts

        def row(coords):
            return [bm.verts.new(p) for p in coords]

        def triangle(a, b, c, black=False, lip=False):
            f = bm.faces.new((a, b, c)[::side])
            f.material_index = int(black)
            f.smooth = True
            f[bm.faces.layers.bool['lip']] = lip

        def strip(a, b, **kwargs):
            assert len(a) == len(b)
            for i in range(len(a)-1):
                triangle(a[i], a[i+1], b[i], **kwargs)
                triangle(b[i], a[i+1], b[i+1], **kwargs)

        # The three returns share the recessed joint. The post ends across
        # the wing, just below the lower corner of the windscreen.
        top, bend = point(641, 97, 575), point(690, 265, 435)
        joint = point(726, 361, 344)
        cutline = curve(point(731, 362, 349), point(723, 375, 360),
                        point(714, 393, 371), point(701, 404, 374), 4)
        rebate = [joint] + [p+point(-5, 0, -6) for p in cutline[1:]]
        bm, r = cut(roof, [skin+i for i in range(35, 56)] +
                    [inner+i for i in (*range(286, 307), 194, 128, 136, 241)])
        crown = [r[34+skin]] + [r[i+inner] for i in (183, 111, 231, 230)] + [r[56+skin]]
        crown[0].co = point(701, 286, 419)
        r[283+inner].co = top
        r[284+inner].co = top.lerp(bend, 5/7)
        back = r[285+inner]
        back.co = bend
        sill = row(cutline + [point(678, 381, 382), point(659, 380, 385)])
        under = row(rebate + [point(675, 378, 378), point(656, 377, 381)])
        triangle(crown[0], crown[1], sill[0])
        triangle(sill[0], crown[1], sill[1])
        triangle(sill[1], crown[1], sill[2])
        triangle(crown[1], crown[2], crown[3])
        # Extend the windscreen seal down to the corner of the bonnet.
        crown[4].co = point(664, 348, 400)
        strip([crown[1], crown[3], crown[4]], sill[2:5])
        strip(crown[4:], sill[4:6], black=True)
        triangle(crown[-1], sill[-1], sill[-2], black=True)
        strip([crown[0]] + sill + [crown[-1]],
              [back] + under + [r[307+inner]], lip=True, black=True)

        door = open_panel('door_'+suffix)
        bm, d = cut(door, [*range(237, 243), *range(368, 374), 339, 335, 340])

        d[375].co = top
        d[374].co = top.lerp(bend, 3/7)
        d[30].co, d[197].co = point(733, 360, 342), point(728, 362, 340)
        # Round the rubber sail into the belt seal, leaving a painted
        # border between the mirror mount and the leading door edge.
        rubber = curve(point(734, 282, 341), point(734, 322, 341),
                       point(728, 322, 352), point(720, 302, 369), 5)
        mount = row(rubber + [point(697, 246, 430)])
        triangle(d[236], d[329], mount[0], black=True)
        for a, b in zip(mount, mount[1:]):
            triangle(a, d[329], b, black=True)
        triangle(d[329], d[332], mount[-1], black=True)
        triangle(d[332], d[330], mount[-1], black=True)
        triangle(d[330], d[243], mount[-1], black=True)
        nose = point(731, 355, 347)
        base, tip, heel, turn = row([point(735, 331, 341), point(733, 360, 343),
                                     point(729, 331, 338), d[197].co])
        edge = [tip] + row([nose, point(695, 259, 434)])
        inside = [turn] + row([joint, bend])
        triangle(mount[0], base, d[236])
        triangle(mount[0], mount[1], base)
        triangle(mount[1], edge[0], base)
        for i in range(1, 4):
            triangle(mount[i], mount[i+1], tip)
        strip(mount[4:], edge)
        triangle(mount[-1], d[243], edge[-1])
        strip([base, tip], [heel, turn], lip=True)
        strip(edge + [d[243]], inside + [d[374]], lip=True, black=True)
        # Bring the existing door shut line down towards the side moulding.
        # Move both halves of each return together, tapering into the cast.
        setback = (17, 19, 17, 13, 9, 5, 2)
        for i, mm in enumerate(setback):
            for v in (d[29-i], d[196-i]):
                v.co.y += mm/1000

        def dark_return(vertices):
            boundary = set(vertices)
            for v in boundary:
                for f in v.link_faces:
                    if f[bm.faces.layers.bool['lip']] and boundary.issuperset(f.verts):
                        f.material_index = 1

        dark_return(d[20:31] + d[187:198])
        triangle(d[236], base, d[367], black=True, lip=True)
        triangle(d[367], base, heel, lip=True)
        turn_point = turn.co.copy()
        finish(door)

        wing = open_panel('wing_'+suffix)
        bm, w = cut(wing, [*range(78, 82), *range(450, 454)])
        for i, mm in enumerate(setback):
            for v in (w[82+i], w[454+i]):
                v.co.y += mm/1000
        dark_return(w[82:92] + w[454:464])
        rim = [w[82]] + row([point(733, 367, 342)] +
                            [p+point(0, 2, -2) for p in cutline]) + [w[77]]
        hem = [w[454]] + row([turn_point] + rebate) + [w[449]]
        for a, b in zip(rim, rim[1:]):
            triangle(w[347], a, b)
        strip(rim[::-1], hem[::-1], lip=True, black=True)
        # Continue the cast shading across the skin, independently of
        # the tight fold along the panel gap.
        shade = bm.verts.layers.float_vector['shade']
        for i, v in enumerate(rim[1:-1], 1):
            v[shade] = Vector(w[82][shade]).lerp(Vector(w[77][shade]), i/(len(rim)-1)).normalized()
        finish(wing)
    finish(roof)


fit_door_frames()

# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-WHEEL[0], *WHEEL[1:]), REAR, (-REAR[0], *REAR[1:])):
    copy = bpy.data.objects.new('wheel_ref', bpy.data.objects['wheel'].data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
# The front lamps came with a chrome reflector, a small 'diffuser' in it and only the bulb as 'lamp', and lit up as a small
# rectangle: the reflector glows, the field in it is the lamp, and the bulb's shield is chrome, as in the recipe's own.
for name in ('headlight_L', 'headlight_R', 'foglight_L', 'foglight_R'):
    slots = [slot for slot in bpy.data.objects[name].material_slots if slot.material.name in ('chrome', 'diffuser', 'lamp')]
    for slot, lit in [(s, {'chrome': 'diffuser', 'diffuser': 'lamp', 'lamp': 'chrome'}[s.material.name]) for s in slots]:
        slot.material = bpy.data.materials[lit]
shown = reference(source)
parked_wipers(((-525, 393), (-480, 418), (20, 415)), ((-270, 387), (44, 407), (615, 402)))
bpy.ops.wm.save_as_mainfile(filepath=args[1])
if GAME:  # the car's own file: without the source, which stays out of the repository
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    fit_mirrors('corbeauGt')
    fit_filler('corbeauGt')
    fit_front_wipers('corbeauGt')
    fit_rear_wiper('corbeauGt')
    fit_antennas('corbeauGt')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
