"""
Builds the Corbeau 6 2.0 Rally as cast panels from its high-resolution source (blender/cast.py has the method): a
French three-door hatchback built for rallying in 2001, with boxed arches, a scoop on the roof and a hoop of a wing
over the tailgate. Every panel of the body, the glass, the rear bumper and the lamps are cast from the source along
measured seams; the front bumper, the wing and the wheel are taken from models of their own; mouldings, wipers, plates and the
underside are plain shapes laid on or hung under the panels, at the end of this file. With --game the car is also
saved as corbeauRally.blend next to this script: the game's model, built, not edited (export it with
blender/export.py).

    blender -b --factory-startup -P blender/corbeauRally/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source smoothed and set into the game's frame by hand, as the car had no game model before:

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/corbeauGt/corbeauGt.blend source.blend 2.0831 0 0.1169 0.3353 set

(the other Corbeau's model is only there because the tool wants one; `set` applies the numbers without fitting to
it). The scale makes the wheelbase the original's, 2.468 m, between the middles of the tyres' contact patches (z
1.061 and -1.407, which puts 57 % of the weight on the front wheels); the car then comes out 3.96 m long, 4 cm
shorter than the original, as the source has it. The ground is at y = -0.44.

Beside <source.blend> lie the three models of details, as they came: <source>-wheel.blend, <source>-wing.blend and
<source>-bumper.blend. The finished lamps, bumpers, front wings, rear quarters, sills, doors,
mirrors, bonnet, tailgate, rear wing, windscreen, roof and aerial live in parts/.
delivered() in blender/cast_part.py loads them over the base parts below. panels.py then shapes the
shoulders, door mouldings, handles, mirrors, quarter joints, bumpers, hatch and rear wing.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from front_wipers import fit_front_wipers  # noqa: E402
from side_repeaters import fit_repeaters  # noqa: E402
from finish_mesh import finish  # noqa: E402
from wipers import parked_wipers  # noqa: E402
from cast import (Source, box, built, chained, collection, crossing, joined, laid, met, panel,  # noqa: E402,F401
                  reference, rested, rod, seam, sheet, skinned, solid, sunk, turned)
from patch import frame, inside, load  # noqa: E402,F401
import cast_lamp  # noqa: E402,F401
from cast_part import delivered  # noqa: E402
from corbeauRally.panels import refine, fit_pillar_feet  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, from which the flank,
# the boxed arch and the strip of top along the bonnet's shut line are all seen.
WING_VIEW = ('wrap', 0.52, 0.0, 0.3)
# The view the front end's seams were measured in: unrolled round the car's front corner, the guide 4 to 14 cm
# inside the bumper all the way to the front arch (sections: 120-148 mm at the middle, 39-60 in the corner, 77-90
# on the flank).
FRONT_VIEW = ('round', 0.45, 1.72, 0.35, 1)
# The same round the rear corner.
REAR_VIEW = ('round', 0.50, 1.95, 0.28, -1)
# The view a quarter panel is seen in: tipped 5 degrees up and turned 40 towards the rear, as it turns from the
# flank round the car's corner to the tailgate's seam beside the tail lamp.
QUARTER_VIEW = ('tilt', 5, 40)
# The nose, from in front and 50 degrees up. The bonnet's top and the face of its lip over the grille are both seen
# in it, so they are one cast.
NOSE_VIEW = ('tilt', 50, -90)
MEASURED = {
    # The door's front shut line, a groove 0.5-1.8 mm deep (blender/cast_follow.py), from the rounded corner at
    # its foot up to the foot of the A-pillar, and on up the pillar's rear edge to where the window's black frame
    # starts (a thin dark line in the source's colours there).
    'door_front': ('side', [(0.555, -0.155), (0.572, -0.146), (0.585, -0.13), (0.596, -0.11), (0.605, -0.09),
                            (0.609, -0.07), (0.6165, -0.05), (0.6205, -0.03), (0.625, -0.01), (0.632, 0.01),
                            (0.637, 0.03), (0.641, 0.05), (0.644, 0.07), (0.649, 0.09), (0.652, 0.11),
                            (0.6545, 0.13), (0.658, 0.15), (0.660, 0.17), (0.662, 0.19), (0.664, 0.21),
                            (0.666, 0.23), (0.666, 0.25), (0.6655, 0.27), (0.6635, 0.29), (0.6615, 0.31),
                            (0.660, 0.33), (0.656, 0.35), (0.6515, 0.37), (0.641, 0.39), (0.634, 0.41),
                            (0.621, 0.43), (0.605, 0.45), (0.5885, 0.47), (0.553, 0.50), (0.49, 0.55),
                            (0.415, 0.60), (0.3315, 0.65)]),
    # The door's lower edge over the sill, a groove 2-3 mm deep, between its rounded corners.
    'door_low': ('side', [(-0.53, -0.1525), (-0.48, -0.154), (-0.43, -0.157), (-0.38, -0.1595), (-0.33, -0.1625),
                          (-0.28, -0.163), (-0.23, -0.1635), (-0.18, -0.1645), (-0.13, -0.166), (-0.08, -0.1675),
                          (-0.03, -0.1685), (0.02, -0.1705), (0.07, -0.1705), (0.12, -0.1715), (0.17, -0.171),
                          (0.22, -0.173), (0.27, -0.1735), (0.32, -0.1745), (0.37, -0.1755), (0.42, -0.1755),
                          (0.47, -0.1755), (0.53, -0.168)]),
    # The door's rear shut line, 0.2-1.3 mm deep, from above the roof's edge down through the black post and the
    # flank to the rounded corner at its foot (the last three points, where the groove fades, off a map).
    'door_rear': ('side', [(-0.669, 0.905), (-0.6685, 0.88), (-0.668, 0.84), (-0.664, 0.80), (-0.660, 0.76),
                           (-0.656, 0.72), (-0.6525, 0.68), (-0.6485, 0.64), (-0.6465, 0.60), (-0.640, 0.56),
                           (-0.6365, 0.52), (-0.6325, 0.48), (-0.631, 0.44), (-0.6375, 0.42), (-0.652, 0.40),
                           (-0.660, 0.38), (-0.668, 0.36), (-0.676, 0.34), (-0.680, 0.32), (-0.6845, 0.30),
                           (-0.6845, 0.28), (-0.6805, 0.26), (-0.6805, 0.24), (-0.677, 0.22), (-0.676, 0.20),
                           (-0.6725, 0.18), (-0.6725, 0.16), (-0.668, 0.14), (-0.664, 0.12), (-0.652, 0.10),
                           (-0.6505, 0.08), (-0.649, 0.06), (-0.644, 0.04), (-0.640, 0.02), (-0.6315, 0.0),
                           (-0.627, -0.02), (-0.6145, -0.04), (-0.611, -0.06), (-0.6005, -0.08), (-0.585, -0.105),
                           (-0.568, -0.13), (-0.552, -0.147)]),
    # The belt: where the door's paint ends under the black strip along its window, read off the source's colours
    # (blender/cast_colours.py) and within 4 mm of the groove there.
    'belt': ('side', [(-0.70, 0.449), (-0.631, 0.4445), (-0.56, 0.4385), (-0.50, 0.434), (-0.40, 0.4265),
                      (-0.30, 0.4175), (-0.20, 0.411), (-0.10, 0.404), (0.0, 0.3965), (0.10, 0.3905),
                      (0.20, 0.3855), (0.30, 0.3815), (0.40, 0.3765), (0.47, 0.374)]),
    # The front edge of the black triangle the mirror stands on, in the front corner of the door's window: where the
    # door's paint ends ahead of it, off the colours. The paint runs out in a point between it and the pillar's
    # edge, 8 cm further up; the line is turned across to the pillar's edge where the strip is 3 cm wide (a rim
    # crossed itself in the point), and the black takes the rest.
    'sail_front': ('side', [(0.452, 0.36), (0.445, 0.40), (0.44, 0.45), (0.434, 0.50), (0.417, 0.55),
                            (0.395, 0.58), (0.45, 0.60)]),
    # The roof's edge along the side windows, where the paint ends over their black frames, off the colours: from
    # the top of the door's front shut line along the door's frame to the post, where it steps down 3 cm, and
    # along the rear side window's.
    'frame_top': ('side', [(0.3315, 0.65), (0.30, 0.6675), (0.2405, 0.70), (0.20, 0.7195), (0.135, 0.75), (0.10, 0.7635),
                           (0.0, 0.802), (-0.10, 0.832), (-0.20, 0.853), (-0.30, 0.867), (-0.40, 0.877),
                           (-0.50, 0.882), (-0.56, 0.885), (-0.62, 0.885), (-0.668, 0.886), (-0.70, 0.8865)]),
    # The wing's upper edge, unrolled: the thin dark line the texture draws from the door's shut line along the
    # A-pillar's foot and the bonnet's shut line to the headlamp's rear tip (blender/cast_colour_line.py; the
    # groove is 0.1-0.5 mm deep and was found within 3 mm of it).
    'wing_top': (WING_VIEW, [(0.56, 0.354), (0.58, 0.352), (0.62, 0.347), (0.66, 0.357), (0.70, 0.364), (0.74, 0.363),
                             (0.78, 0.361), (0.82, 0.359), (0.86, 0.358), (0.90, 0.356), (0.94, 0.354), (0.98, 0.353),
                             (1.02, 0.351), (1.06, 0.348), (1.10, 0.347), (1.14, 0.344), (1.18, 0.342),
                             (1.22, 0.338), (1.26, 0.335), (1.30, 0.331), (1.34, 0.326), (1.38, 0.324),
                             (1.42, 0.321)]),
    # The bonnet's shut line seen from above, the same dark line, run on forwards past the headlamp's tip.
    'bonnet_side': ('top', [(0.694, 0.64), (0.694, 0.68), (0.693, 0.72), (0.694, 0.76), (0.695, 0.80), (0.695, 0.84),
                            (0.696, 0.88), (0.696, 0.92), (0.695, 0.96), (0.696, 1.0), (0.695, 1.04), (0.696, 1.08),
                            (0.693, 1.12), (0.692, 1.16), (0.691, 1.2), (0.69, 1.24), (0.687, 1.28), (0.683, 1.32),
                            (0.68, 1.36), (0.676, 1.40), (0.672, 1.44)]),
    # The bonnet's rear edge against the black cowl: where the paint ends, off the colours seen from above, 5 mm
    # onto the bonnet (the groove, 0.2-1 mm deep, lies there out to x = 0.45).
    'bonnet_rear': ('top', [(-0.02, 0.969), (0.0, 0.969), (0.10, 0.9595), (0.20, 0.940), (0.30, 0.9105),
                            (0.40, 0.8645), (0.45, 0.8335), (0.50, 0.799), (0.54, 0.772), (0.58, 0.742),
                            (0.62, 0.7135), (0.65, 0.690), (0.67, 0.6765), (0.72, 0.645)]),
    # The lip's lower edge, from straight ahead: level at y = 0.134 from the badge (which the lip runs into without
    # a seam: PLACED) over the grille's slot, whose roof is 3 mm under it, and from the slot's outer end up the
    # groove between the lip and the bar to the headlamp's upper edge (the source's depth from straight ahead, every
    # 4 mm of height and 3 cm across: the groove is 1 cm deep at x = 0.30 and 2 mm at 0.36).
    'bonnet_lip': (FRONT_VIEW, [(-0.02, 0.134), (0.0, 0.134), (0.085, 0.134), (0.27, 0.134), (0.30, 0.131), (0.33, 0.136),
                             (0.36, 0.142), (0.40, 0.150), (0.44, 0.152)], True),
    # The headlamp's lens: its upper edge under the bonnet, a groove 0.2-3.8 mm deep, and its lower edge over the
    # bumper and the wing, 0.2-1.9 mm, both followed in the front's unrolled view from the inner tip to the rear one.
    # The upper one starts 2 cm under the tip, so that the two cross there.
    'lamp_upper': (FRONT_VIEW, [(0.352, 0.09), (0.35, 0.112), (0.37, 0.135), (0.40, 0.1615), (0.43, 0.183), (0.46, 0.1965),
                                (0.49, 0.2055), (0.52, 0.215), (0.55, 0.221), (0.58, 0.2275), (0.61, 0.2315),
                                (0.64, 0.237), (0.67, 0.241), (0.70, 0.2455), (0.73, 0.2495), (0.76, 0.252),
                                (0.79, 0.2555), (0.82, 0.2595), (0.85, 0.2625), (0.88, 0.2655), (0.91, 0.269),
                                (0.94, 0.2715), (0.97, 0.274), (1.00, 0.2795), (1.03, 0.284)]),
    'lamp_lower': (FRONT_VIEW, [(0.345, 0.102), (0.39, 0.087), (0.42, 0.0895), (0.45, 0.0905), (0.48, 0.092),
                                (0.51, 0.0945), (0.54, 0.0965), (0.57, 0.099), (0.60, 0.101), (0.63, 0.105),
                                (0.66, 0.113), (0.69, 0.125), (0.72, 0.1315), (0.75, 0.1415), (0.78, 0.1555),
                                (0.81, 0.1715), (0.84, 0.189), (0.87, 0.206), (0.90, 0.222), (0.93, 0.241),
                                (0.96, 0.2585), (0.99, 0.279), (1.02, 0.30)]),
    # The joint between the wing and the front bumper, from the side (off a map of the side at a millimetre a
    # pixel): from the arch's lip forwards, a faint groove, and from z = 1.49 the upper edge of a pocket 16 cm deep
    # between the two, the top of the outlet the original has in the bumper's corner; run on past the wing's front
    # end. That end is an upright step 2.5 cm high, from the pocket up to the headlamp's lower edge (where the
    # side's depth falls, every 5 mm of height; run on past both): on its far side is the band under the lamp.
    'wing_joint': ('side', [(1.326, 0.105), (1.41, 0.10), (1.46, 0.092), (1.53, 0.0885), (1.62, 0.0885)], True),
    'band_end': ('side', [(1.60, 0.075), (1.595, 0.10), (1.595, 0.115), (1.59, 0.125), (1.59, 0.16)], True),
    # The arches' openings (blender/cast_wheel.py): the lip each boxed arch ends on, where rays from the wheel's
    # middle first meet the body past the tyre. The front one from the wing's joint with the bumper over the wheel
    # and straight down behind it to the body's lower edge, as a map of the side has it; and under the joint, down
    # the bumper's end.
    'arch_front': ('side', [(1.326, 0.105), (1.295, 0.142), (1.256, 0.172), (1.215, 0.197),
                            (1.170, 0.217), (1.122, 0.228), (1.074, 0.236), (1.024, 0.236), (0.975, 0.231),
                            (0.926, 0.218), (0.880, 0.198), (0.837, 0.171), (0.801, 0.135), (0.770, 0.095),
                            (0.745, 0.052), (0.725, 0.006), (0.708, -0.041), (0.696, -0.091), (0.690, -0.142),
                            (0.688, -0.19), (0.688, -0.24), (0.688, -0.30)]),
    'arch_front_low': ('side', [(1.398, -0.37), (1.398, -0.164), (1.397, -0.116), (1.393, -0.070), (1.383, -0.024),
                                (1.367, 0.019), (1.346, 0.061), (1.326, 0.105)]),
    # Where the wing's point is cut, across it: PLACED.
    'wing_cut': (WING_VIEW, [(0.617, 0.36), (0.611, 0.32)]),
    # The body's lower edge under the doors, 8 mm above where the sill rolls in under the car (sections at
    # z = -0.9, -0.3, 0.3: the flank starts at y = -0.28). PLACED.
    'sill_low': ('side', [(-1.10, -0.272), (-0.30, -0.272), (0.30, -0.272), (0.75, -0.274)]),
    # The sill's front end under the door's front corner: PLACED, straight down from the door's shut line.
    'sill_front': ('side', [(0.556, -0.13), (0.556, -0.30)]),
    # Its rear end under the door's rear corner, where the source has a joint across the sill.
    'sill_rear': ('side', [(-0.548, -0.13), (-0.548, -0.30)]),
    # The sill's upper edge: the door's lower edge ('door_low', the same points), run on past both ends.
    'sill_top': ('side', [(-0.60, -0.1505), (-0.53, -0.1525), (-0.48, -0.154), (-0.43, -0.157), (-0.38, -0.1595),
                          (-0.33, -0.1625), (-0.28, -0.163), (-0.23, -0.1635), (-0.18, -0.1645), (-0.13, -0.166),
                          (-0.08, -0.1675), (-0.03, -0.1685), (0.02, -0.1705), (0.07, -0.1705), (0.12, -0.1715),
                          (0.17, -0.171), (0.22, -0.173), (0.27, -0.1735), (0.32, -0.1745), (0.37, -0.1755),
                          (0.42, -0.1755), (0.47, -0.1755), (0.53, -0.168), (0.60, -0.166)]),
    # --- The windows ---------------------------------------------------------------------------------------------
    # The door's glass inside its black frame. The source's groove round it is under 0.1 mm for half its length:
    # PLACED 3 cm under the frame's outer edge along the top, as the groove is where it shows (z = -0.2 to -0.56),
    # 12 mm over the belt, on the groove up the post (z = -0.58 to -0.52) and behind the black triangle the
    # mirror stands on.
    'door_glass': ('side', [(-0.52, 0.448), (-0.40, 0.4385), (-0.20, 0.423), (0.0, 0.4085), (0.20, 0.3975),
                            (0.355, 0.392), (0.33, 0.50), (0.31, 0.60), (0.288, 0.648), (0.20, 0.69),
                            (0.10, 0.7335), (0.0, 0.772), (-0.10, 0.802), (-0.20, 0.824), (-0.32, 0.839),
                            (-0.44, 0.846), (-0.577, 0.8485), (-0.5515, 0.69), (-0.52, 0.448)], True),
    # The rear side window: where the paint ends round its black border, off the source's colours every 5 cm
    # (it is glued in, and the border is paint on the glass). Along the belt and up its rear end; and along its
    # top, 3 cm under the door's frame. Both run on past the door's rear shut line and end in the same point.
    'quarter_low': ('side', [(-0.60, 0.443), (-0.631, 0.445), (-0.70, 0.449), (-0.75, 0.4535), (-0.80, 0.456),
                             (-0.85, 0.4615), (-0.90, 0.4675), (-0.95, 0.478), (-1.0, 0.487), (-1.05, 0.50),
                             (-1.10, 0.5195), (-1.14, 0.548), (-1.18, 0.599), (-1.2065, 0.65), (-1.2225, 0.70),
                             (-1.230, 0.75), (-1.22, 0.7815)]),
    'quarter_top': ('side', [(-0.62, 0.858), (-0.668, 0.856), (-0.70, 0.8565), (-0.75, 0.855), (-0.80, 0.851),
                             (-0.85, 0.848), (-0.90, 0.8445), (-0.95, 0.8395), (-1.0, 0.8345), (-1.05, 0.830),
                             (-1.10, 0.8235), (-1.14, 0.8185), (-1.18, 0.8095), (-1.20, 0.80), (-1.22, 0.7815)]),
    # Its glass: PLACED 23 mm inside that edge, the border's width on the source's colours.
    'quarter_glass': ('side', [(-0.657, 0.470), (-0.75, 0.4765), (-0.85, 0.4845), (-0.95, 0.501), (-1.05, 0.524),
                               (-1.10, 0.543), (-1.13, 0.567), (-1.16, 0.607), (-1.185, 0.655), (-1.20, 0.70),
                               (-1.207, 0.745), (-1.20, 0.770), (-1.18, 0.786), (-1.14, 0.7955), (-1.05, 0.807),
                               (-0.95, 0.8165), (-0.85, 0.825), (-0.75, 0.832), (-0.69, 0.833), (-0.657, 0.470)],
                      True),
    # The roof's edge over the C-pillar, from the rear side window's upper corner back to the tailgate's seam:
    # PLACED (the roof and the quarter panel are one on the car there).
    'c_top': ('side', [(-1.22, 0.7815), (-1.30, 0.79), (-1.40, 0.80)]),
    # The windscreen: its upper edge and its side, where the glass ends on the source's colours seen from above
    # (every 10 cm along the top, every 6 cm down the pillar); and its foot, where sections along the car every
    # 15 to 20 cm stop falling and the cowl lies flat. The upper one's last point turns it out across the wing's
    # upper edge at the pillar's foot.
    'screen_upper': ('top', [(-0.02, 0.256), (0.05, 0.255), (0.15, 0.251), (0.25, 0.243), (0.35, 0.231),
                             (0.45, 0.215), (0.55, 0.195), (0.578, 0.193), (0.592, 0.205), (0.598, 0.22),
                             (0.607, 0.26), (0.6175, 0.32), (0.63, 0.38), (0.642, 0.44), (0.655, 0.50),
                             (0.666, 0.56), (0.679, 0.62), (0.6855, 0.66), (0.72, 0.675)]),
    'screen_lower': ('top', [(-0.02, 0.83), (0.0, 0.83), (0.2, 0.83), (0.4, 0.795), (0.55, 0.74), (0.65, 0.675),
                             (0.70, 0.64)]),
    # The roof's rear edge over the tailgate, a groove 0.4-0.7 mm deep followed from above, run on past the
    # roof's corner (further out it would run down the pillar's flank).
    'roof_rear': ('top', [(-0.02, -1.3195), (0.0, -1.3195), (0.10, -1.32), (0.20, -1.3245), (0.30, -1.3235),
                          (0.40, -1.3235), (0.45, -1.324), (0.50, -1.329), (0.55, -1.340)]),
    # The scoop on the roof, seen from above, off a map at a millimetre a pixel: the foot of its side, its back,
    # where it runs out into the roof, and its mouth.
    'scoop_back': ('top', [(-0.02, -0.297), (0.0, -0.297), (0.04, -0.297), (0.08, -0.293)]),
    'scoop_side': ('top', [(0.08, -0.293), (0.105, -0.275), (0.125, -0.24), (0.14, -0.19), (0.15, -0.14),
                           (0.157, -0.08), (0.16, -0.02), (0.157, 0.012)]),
    'scoop_mouth': ('top', [(-0.02, 0.018), (0.0, 0.018), (0.14, 0.018), (0.157, 0.012)]),
    # --- The rear end --------------------------------------------------------------------------------------------
    # The tailgate's side: where its glass ends against the C-pillar's paint, off the source's colours in the
    # rear's unrolled view every 5 cm (the side view has it within a centimetre), from the roof's corner down to
    # the glass's lower corner; from there PLACED straight down to the tail lamp's upper edge. Higher up than its
    # first point the view looks over the pillar's shoulder onto the roof.
    'hatch_side': (REAR_VIEW, [(1.288, 0.846), (1.275, 0.83), (1.255, 0.804), (1.205, 0.746), (1.155, 0.695),
                               (1.105, 0.643), (1.055, 0.606), (1.005, 0.580), (0.965, 0.558), (0.95, 0.52),
                               (0.934, 0.46)]),
    # The lower edge of the tailgate's glass, off the colours, run on past its corner.
    'hatch_glass_low': (REAR_VIEW, [(-0.02, 0.510), (0.0, 0.510), (0.205, 0.511), (0.405, 0.514), (0.505, 0.520),
                                    (0.605, 0.526), (0.705, 0.531), (0.805, 0.536), (0.905, 0.545),
                                    (0.955, 0.553), (0.99, 0.565)]),
    # The tail lamp's lens, where its red ends, every 3 cm: in two lines from where the tailgate's seam meets its
    # upper edge to where the seam leaves its lower edge, round its inner end (the tailgate's side of it) and
    # round its outer tip (the quarter panel's).
    'tail_inner': (REAR_VIEW, [(0.934, 0.46), (0.904, 0.461), (0.874, 0.461), (0.844, 0.46), (0.814, 0.459),
                               (0.784, 0.459), (0.754, 0.459), (0.724, 0.457), (0.694, 0.453), (0.664, 0.45),
                               (0.634, 0.446), (0.604, 0.436), (0.574, 0.422), (0.552, 0.40), (0.538, 0.37),
                               (0.529, 0.33), (0.534, 0.30), (0.544, 0.283), (0.574, 0.281), (0.604, 0.281),
                               (0.62, 0.2855)]),
    'tail_outer': (REAR_VIEW, [(0.934, 0.46), (0.964, 0.459), (0.994, 0.458), (1.024, 0.455), (1.054, 0.45),
                               (1.084, 0.443), (1.105, 0.43), (1.111, 0.412), (1.10, 0.395), (1.084, 0.385),
                               (1.054, 0.368), (1.024, 0.357), (0.994, 0.345), (0.964, 0.336), (0.934, 0.326),
                               (0.904, 0.318), (0.874, 0.312), (0.844, 0.305), (0.814, 0.299), (0.784, 0.295),
                               (0.754, 0.291), (0.724, 0.289), (0.694, 0.286), (0.664, 0.285), (0.634, 0.286),
                               (0.62, 0.2855)]),
    # The tailgate's seam under the lamp, down to the bumper (followed, 0.4-4.5 mm), run on at both ends.
    'under_lamp': (REAR_VIEW, [(0.62, 0.2855), (0.62, 0.27), (0.6125, 0.23), (0.6055, 0.19), (0.603, 0.17)]),
    # The rear bumper's upper edge: under the tailgate a groove 6-8 mm deep, and on round the corner to the arch
    # as the joint with the quarter panel, 1.5-6.8 mm. It ends on the arch's lip: past it the view looks into the
    # wheel house.
    'rear_bumper_top': (REAR_VIEW, [(-0.02, 0.180), (0.0, 0.180), (0.1, 0.1795), (0.2, 0.1785), (0.3, 0.1785),
                                    (0.4, 0.1785), (0.5, 0.178), (0.55, 0.1795), (0.6, 0.1835), (0.62, 0.1855),
                                    (0.67, 0.1845), (0.72, 0.1835), (0.77, 0.1815), (0.82, 0.1795), (0.87, 0.178),
                                    (0.92, 0.1715), (0.965, 0.168)]),
    # Where the bumper's paint ends over its black lower part, off the colours every 10 to 20 cm; and the
    # bumper's lower edge, 1 to 2 cm above where sections every 20 to 30 cm fall away under the car.
    'rear_black_top': (REAR_VIEW, [(-0.02, -0.1155), (0.0, -0.1155), (0.2, -0.1155), (0.4, -0.1135), (0.5, -0.1125),
                                   (0.65, -0.1135), (0.7, -0.1135), (0.75, -0.1445), (0.85, -0.1605),
                                   (0.95, -0.175)]),
    'rear_low': (REAR_VIEW, [(-0.02, -0.20), (0.0, -0.20), (0.3, -0.20), (0.6, -0.20), (0.8, -0.232), (0.95, -0.25)]),
    # The rear arch's opening (blender/cast_wheel.py), as the front one's: over the wheel and straight down ahead of
    # it, and down the bumper's end. The bumper's joint with the quarter panel meets the lip at 30 degrees (a rim
    # crossed itself in the bumper's point): the bumper is cut 3 cm short of it, straight down to the lip
    # ('bumper_cut', PLACED), and the quarter panel takes the point. The two halves of the lip run on past the cut.
    'bumper_cut': (REAR_VIEW, [(0.938, 0.20), (0.938, 0.13)]),
    'arch_rear': ('side', [(-1.710, 0.113), (-1.672, 0.149), (-1.640, 0.168), (-1.627, 0.176), (-1.581, 0.196), (-1.535, 0.213), (-1.488, 0.226),
                           (-1.441, 0.234), (-1.393, 0.236), (-1.344, 0.234), (-1.296, 0.226), (-1.247, 0.214),
                           (-1.201, 0.193), (-1.159, 0.164), (-1.122, 0.128), (-1.092, 0.086), (-1.070, 0.040),
                           (-1.051, -0.008), (-1.037, -0.058), (-1.034, -0.109), (-1.036, -0.161),
                           (-1.036, -0.22), (-1.036, -0.30)]),
    'arch_rear_low': ('side', [(-1.776, -0.30), (-1.776, -0.135), (-1.776, -0.083), (-1.769, -0.032),
                               (-1.756, 0.019), (-1.736, 0.067), (-1.710, 0.113), (-1.672, 0.149),
                               (-1.640, 0.168)]),
    # The tailgate's upper frame ends in a lip over the glass: the lip's edge from above, where the frame's height
    # drops (sections along the car every 3 to 6 cm: 4 cm down at the middle, onto the third brake lamp's housing,
    # 3 to 6 cm down onto the glass beside it), run out past the tailgate's side. The glass's upper edge is where it
    # goes in under that lip, seen from behind.
    'lip_edge': ('top', [(-0.02, -1.465), (0.0, -1.465), (0.13, -1.465), (0.16, -1.447), (0.19, -1.433),
                         (0.20, -1.425), (0.24, -1.421), (0.28, -1.417), (0.32, -1.4145), (0.36, -1.4115),
                         (0.40, -1.408), (0.44, -1.4035), (0.48, -1.3955), (0.52, -1.386), (0.60, -1.38)]),
    'glass_top': ('rear', [(-0.02, 0.82), (0.0, 0.82), (0.15, 0.82), (0.22, 0.83), (0.40, 0.83), (0.48, 0.815),
                           (0.55, 0.79), (0.60, 0.77)]),
    # --- The front end ---------------------------------------------------------------------------------------------
    # The lower edge of the black lip under the front bumper, off the source's colours every 30 cm: where the bumper's
    # outline ends at the arch. front_bumper() then puts its model's own lower edge here, for the floor's end.
    'lip_low': (FRONT_VIEW, [(-0.02, -0.347), (0.0, -0.347), (0.3, -0.345), (0.6, -0.346), (0.9, -0.348),
                             (1.05, -0.348)]),
}
# Seams that are straight or evenly curved on the car, and how far each may leave its measured points.
FAIR = {'belt': 0.003, 'frame_top': 0.003, 'bonnet_side': 0.003, 'wing_top': 0.003, 'quarter_top': 0.003,
        'screen_upper': 0.003, 'hatch_glass_low': 0.003, 'rear_bumper_top': 0.002}
WITHOUT = {
    # The door handle.
    'handle': ('side', [(-0.57, 0.20), (-0.39, 0.20), (-0.39, 0.33), (-0.57, 0.33), (-0.57, 0.20)]),
    # The door mirror and its foot, which stand on the black triangle and reach down over the belt.
    'mirror': ('side', [(0.32, 0.35), (0.58, 0.35), (0.58, 0.56), (0.32, 0.56), (0.32, 0.35)]),
    # The bonnet's two pins, seen from above.
    'pin_front': ('top', [(0.42, 1.49), (0.48, 1.49), (0.48, 1.55), (0.42, 1.55), (0.42, 1.49)]),
    'pin_rear': ('top', [(0.19, 1.07), (0.24, 1.07), (0.24, 1.12), (0.19, 1.12), (0.19, 1.07)]),
    # What stands in front of the tailgate's glass seen from behind: the wing's lower blade, its hoop and a post.
    'wing_low': ('rear', [(-0.02, 0.685), (0.20, 0.685), (0.37, 0.65), (0.50, 0.63), (0.50, 0.555), (0.66, 0.555),
                          (0.66, 0.90), (0.50, 0.90), (0.50, 0.735), (0.37, 0.77), (0.20, 0.79), (-0.02, 0.79),
                          (-0.02, 0.685)]),
    # On the tailgate: the handle strip with the plate's recess under it, and the round lamp beside it (off the
    # colours seen from behind). In the rear bumper: the oval recess at its middle.
    'hatch_handle': (REAR_VIEW, [(-0.02, 0.205), (0.37, 0.205), (0.37, 0.42), (-0.02, 0.42), (-0.02, 0.205)]),
    'hatch_lamp': (REAR_VIEW, [(0.48, 0.20), (0.60, 0.20), (0.60, 0.27), (0.48, 0.27), (0.48, 0.20)]),
    'rear_oval': (REAR_VIEW, [(-0.02, -0.10), (0.13, -0.10), (0.13, 0.0), (-0.02, 0.0), (-0.02, -0.10)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.
bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, fair=FAIR.get(name), tolerance=0.001)
         for name, line in MEASURED.items()}
seams.update({name: seam(source, view, points, corners=True) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from in front and above: its left half, from the middle of its rear edge out to the shut line on
# the wing, forwards to the headlamp's rear tip, along the lamp's upper edge and in along the lower edge of its
# lip to the middle; that edge is rolled 15 mm in, as the roof of the grille's slot. (Cast from straight above the
# lip's face was the bonnet's rolled edge, 2 to 3 cm behind the source's, and the slot twice as high.)
made = panel(source, seams, 'body_bonnet', 'paint', NOSE_VIEW,
             ['bonnet_rear', 'bonnet_side', '-lamp_upper', ('-bonnet_lip', 0.0, 0.015), [(0.0, -1.30), (0.0, -0.40)]],
             mirror=True,
             without=['pin_front', 'pin_rear'], limit=900, picture=picture('bonnet'))
# A door, seen from the side: its painted skin from the sill's line to the belt, with the strip of paint ahead of
# the black triangle up to where the shut line meets the window's frame.
made += panel(source, seams, 'body_door', 'paint', 'side',
              ['door_low', 'door_front', '-sail_front', '-belt', 'door_rear'],
              pair=True, without=['handle', 'mirror'], limit=700, picture=picture('door'))
# A front wing, unrolled round an axis inside it: from the sill's front end along the body's lower edge to the
# arch, over the arch's lip (rolled 25 mm in), along the joint with the bumper to the headlamp, up the lamp's
# lower edge to its rear tip, in along the lamp's upper edge to the bonnet's corner (the lens's tip lies 2.5 cm
# outside the bonnet's shut line), back along that shut line and the pillar's foot, and down the door's. On the
# source the wing ends in a point 3 cm long between the pillar's foot and the door's shut line, which meet as
# tangents (a rim crossed itself there): it is cut where it is 15 mm wide, and the pillar's foot takes the point.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['sill_front', 'sill_low', ('-arch_front', 0.002, 0.025), 'wing_joint', 'band_end', ('lamp_lower', 0.002, 0.02),
               ('-lamp_upper', 0.002, 0.02), '-wing_top', 'wing_cut', '-door_front'], pair=True, limit=900, picture=picture('wing'))
# The door's black frame round its window, in the same part, with the triangle the mirror stands on, and the glass.
made += panel(source, seams, 'body_door', 'black', 'side', ['belt', 'sail_front', 'door_front', 'frame_top', 'door_rear'],
              pair=True, without=['mirror'], openings=[['door_glass']], limit=400)
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False, order=3,
              limit=100)
# The windscreen, seen from the front: its left half, mirrored, one even sheet (a polynomial of order 3).
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_upper', '-screen_lower', [(0.0, 0.42), (0.0, 0.86)]], mirror=True, rolled=False, order=3,
              limit=200)
# The roof with the A-pillars, seen from above: its left half, from the middle of its rear edge forwards round the
# scoop to the windscreen, round the screen's corner and down its side, across the pillar's foot (the wing's upper
# edge and the cut across its point), up the door's shut line on the pillar and back along the windows' frames,
# over the C-pillar and up the tailgate's seam to the roof's rear edge.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.36), (0.0, -0.27)], ('scoop_back', 0.0, 0.0), 'scoop_side', '-scoop_mouth',
               [(0.0, -0.01), (0.0, 0.29)], 'screen_upper', '-wing_top', 'wing_cut', 'door_front', 'frame_top',
               'door_rear', 'quarter_top', 'c_top', '-hatch_side', '-roof_rear'], mirror=True, tolerance=0.002,
              limit=900, picture=picture('roof'))
# The scoop, in the same part: from its back, where it runs out into the roof, to the lip over its mouth, where
# its edge goes 4 cm down in black: the mouth, as a dark opening.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [('scoop_back', 0.0, 0.0), 'scoop_side', '~-scoop_mouth', [(0.0, 0.05), (0.0, -0.33)]], mirror=True,
              sunk=0.04, limit=200)
# The cowl between the bonnet and the windscreen, seen from above, black: its left half, out to where the two meet
# at the pillar's foot.
made += panel(source, seams, 'body_cowl', 'black', 'top', ['bonnet_rear', '-screen_lower', [(0.0, 0.80), (0.0, 1.0)]],
              mirror=True, rolled=False, limit=200, picture=picture('cowl'))
# A quarter panel, seen from behind the car's corner: from the door's shut line along the rear side window's lower
# and rear edges, over the C-pillar, down the tailgate's seam and round the tail lamp's outer tip, down the seam
# under the lamp, out along the bumper's joint to the arch, over its lip (rolled 25 mm in) and back along the
# body's lower edge. The window's black border and glass are in the same part.
made += panel(source, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['-door_rear', 'quarter_low', 'c_top', 'hatch_side', 'tail_outer', 'under_lamp', 'rear_bumper_top',
               'bumper_cut', ('arch_rear', 0.002, 0.025), 'sill_low', '-sill_rear'], pair=True, limit=1100,
              picture=picture('quarter'))
made += panel(source, seams, 'body_quarter', 'black', 'side', ['quarter_low', '-quarter_top', 'door_rear'], pair=True,
              openings=[['quarter_glass']], limit=300)
made += panel(source, seams, 'body_quarter', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False, order=3,
              limit=100)
# The tailgate under its glass, in the rear's unrolled view: its left half, from the middle of the bumper's upper
# edge out, up the seam under the tail lamp, round the lamp's inner end, up to the glass's corner and back along
# the glass's lower edge.
made += panel(source, seams, 'body_bootlid', 'paint', REAR_VIEW,
              ['rear_bumper_top', '-under_lamp', '-tail_inner', '-hatch_side', '~-hatch_glass_low',
               [(0.0, 0.54), (0.0, 0.15)]], mirror=True, without=['hatch_handle', 'hatch_lamp'], limit=900,
              picture=picture('tailgate'))
# Its glass, in the same part, seen from behind: one even sheet (order 2) from under the lip down, measured where
# the wing does not stand in front of it. And its upper frame, seen from above: from the roof's rear edge back to
# the lip over the glass, whose edge is rolled 5 cm down, to the glass.
made += panel(source, seams, 'body_bootlid', 'glass', 'rear',
              ['hatch_glass_low', '-hatch_side', '-glass_top', [(0.0, 0.86), (0.0, 0.48)]], mirror=True, rolled=False,
              without=['wing_low'], order=2, limit=200)
made += panel(source, seams, 'body_bootlid', 'paint', 'top',
              ['roof_rear', 'hatch_side', ('-lip_edge', 0.0, 0.05), [(0.0, -1.52), (0.0, -1.30)]], mirror=True,
              limit=300)
# The base tail lamps, replaced by the two detailed lenses in parts/ at delivery. It stands 8 to 10 cm out of the body above it, so
# its edge is rolled 10 cm in, in its own red: the lens's upper face.
made += panel(source, seams, 'taillight', 'tail', REAR_VIEW, [('tail_outer', 0.0, 0.10), ('-tail_inner', 0.0, 0.10)],
              pair=True, joins=False, limit=120)
# The rear bumper, in the rear's unrolled view: its left half, from the tailgate's lower edge and the quarter
# panel's joint down to where its paint ends, round the corner to the arch's lip; and its black lower part, in
# the same part, down to where it turns in under the car.
made += panel(source, seams, 'body_bumper_rear', 'paint', REAR_VIEW,
              [[(0.0, -0.14), (0.0, 0.21)], 'rear_bumper_top', 'bumper_cut', ('-arch_rear_low', 0.002, 0.025),
               '-rear_black_top'],
              mirror=True, without=['rear_oval'], limit=700, picture=picture('rear_bumper'))
made += panel(source, seams, 'body_bumper_rear', 'black', REAR_VIEW,
              [[(0.0, -0.23), (0.0, -0.09)], 'rear_black_top', ('-arch_rear_low', 0.002, 0.025), '-rear_low'],
              mirror=True, swept='path', limit=200)
# The headlamps' lenses, as the source has them: between the bonnet's edge and the bumper's.
made += panel(source, seams, 'headlight', 'lens', FRONT_VIEW, ['lamp_lower', '-lamp_upper'], pair=True, rolled=False,
              joins=False, limit=160)
# The front bumper is no cast: it is a model of its own, put on after the body (front_bumper(), further down).
# A sill, seen from the side: under the door, from its lower edge down to where the body rolls in under the car.
# One section swept along the car.
made += panel(source, seams, 'body_sill', 'paint', 'side', ['sill_top', 'sill_front', '-sill_low', '-sill_rear'],
              pair=True, swept='curved', limit=120)
joined(made)
# Where three or four panels meet, joined() leaves each one's rolled edge ending on its own: the ends are put
# together (cast.py's met()). Each place is where two seams cross in a view.
for first, second, view in (('bonnet_side', 'bonnet_rear', 'top'), ('bonnet_side', 'lamp_upper', 'top'),
                            ('wing_top', 'bonnet_rear', 'top'), ('wing_top', 'screen_lower', 'top'),
                            ('screen_upper', 'screen_lower', 'top'), ('wing_cut', 'door_front', 'side'),
                            ('wing_cut', 'wing_top', WING_VIEW), ('door_front', 'sill_top', 'side'),
                            ('door_rear', 'sill_top', 'side'), ('door_front', 'belt', 'side'), ('door_rear', 'belt', 'side'),
                            ('door_front', 'frame_top', 'side'), ('door_rear', 'frame_top', 'side'),
                            ('quarter_low', 'c_top', 'side'), ('hatch_side', 'roof_rear', 'top'),
                            ('under_lamp', 'rear_bumper_top', REAR_VIEW), ('rear_bumper_top', 'bumper_cut', REAR_VIEW),
                            ('wing_joint', 'arch_front', 'side'), ('wing_joint', 'band_end', 'side'), ('band_end', 'lamp_lower', FRONT_VIEW),
                            ('sill_low', 'arch_front', 'side'), ('sill_low', 'arch_rear', 'side')):
    flat = frame(view, 1)[1]
    cut = crossing(flat(seams[first])[0], flat(seams[second])[0])
    if not cut:  # one of them ends short of the other: joined() has that corner
        print(f'{first} and {second} do not cross')
        continue
    x, y, z = seams[first][cut[0]] + cut[1] * (seams[first][cut[0] + 1] - seams[first][cut[0]])
    print(f'corner of {first} and {second} at ({x:.3f}, {z:.3f}, {-y:.3f}):', end=' ', flush=True)
    # The headlamp's rear tip is a sharp point: the rolled edges of the bonnet and the wing end 2 cm apart there.
    met(made, (x, z, -y), reach=0.025 if second == 'lamp_upper' else 0.012)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (handles, mouldings, wipers, the plate), and where it has nothing to measure (the car's
# underside); the mirrors are measured on the source in their own way, and the wheel and the wing come from the
# two models of details. All of it but the mirrors is marked as standing off the source, and
# blender/cast_check.py measures none of it.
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


def both(name, colour, points, faces, sharp=()):
    """Adds what was built on the car's left to the part `name`, and its mirror image."""
    put(name, colour, points, faces, sharp)
    put(name, colour, np.asarray(points) * [-1, 1, 1],
        [f[::-1] for f in faces] if colour else {c: [f[::-1] for f in group] for c, group in faces.items()}, sharp)


def blender(points):
    """Car points (x left, y up, z forward) as Blender's."""
    p = np.atleast_2d(np.asarray(points, float))
    return np.column_stack([p[:, 0], -p[:, 2], p[:, 1]])


# The door handles: one bar where the source's handle stands proud of the door.
for side, tag in ((1, '_L'), (-1, '_R')):
    put('body_door' + tag, 'black', *laid(tree, 'side', [(-0.555, 0.245), (-0.405, 0.245)], (-0.02, 0.02), 0.02, side))

# The front bumper with the grille's bar and its two slots, the air intake and the lip: not cast but a model of the
# front bumper alone (the user's, 2026-12-21), <source>-bumper.blend beside the source, whose own triangles are
# used. The car's source has the slots, the intake and the shelf behind the shoulder as lumps and holes; the model has
# them as real edges and recesses, with the mesh in the intake set back, its struts, and the fasteners. As wide as the
# car it has the car's proportions seen from the front, within a centimetre or two, but its corners are 5 to 10 cm
# blunter, its lip 4 cm further back, its tray under the headlamp 2 to 6 cm lower and its flanks reach on over the
# wheel. So it is bent to the car (bent()): its upper outline onto the bonnet's lip and the headlamp's lower edge, bit
# by bit between the corners they share, its flank onto the seam to the wing and the arch, its open face onto the
# source's; and what lies past the seams is cut off. Its left half is used for both sides (the right has a hole).
# Its mesh is 1 m wide, upright, facing its own z. The measures below are the model's own at the car's size:
# along its upper outline from the middle, in the unrolled front view, the tip of the horn between the grille's
# upper slot and the headlamp, and the step where the tray under the headlamp ends; and the height of the fold
# over its lip.
MODEL_SCALE, MODEL_AT = 1.82, np.array([0, -1.438, -0.099])
MODEL_HORN, MODEL_TRAY, MODEL_LIP = 0.34, 0.655, -0.287
# The share of the shell's triangles that is kept: at 0.55 the bumper is drawn as with all of them (tried: 1, 0.7,
# 0.55), 5,400 triangles of the car's 31,900 and not 7,900.
MODEL_SHARE = 0.55
# Places on the bumper's open face in the unrolled front view, clear of the intake and the slots: over the intake,
# beside it, under it and round the corner as far as the brake duct's recess, which the source has not got.
OPEN_FACE = ([(u, -0.01) for u in (0.0, 0.1, 0.2, 0.3, 0.4, 0.5)] + [(0.62, v) for v in (0.0, -0.06, -0.12, -0.18)]
             + [(u, v) for u in (0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6) for v in (-0.26, -0.30, -0.33)]
             + [(u, v) for u in (0.70, 0.78) for v in (0.04, -0.02, -0.08, -0.14, -0.20, -0.26, -0.31)])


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


def lighter(points, tris, share):
    """The surface in `share` of its triangles (Blender's collapse: the flattest places go first, open edges stay):
    its points and triangles."""
    mesh = bpy.data.meshes.new('lighter')
    mesh.from_pydata(points.tolist(), [], tris.tolist())
    ob = bpy.data.objects.new('lighter', mesh)
    bpy.context.scene.collection.objects.link(ob)
    ob.modifiers.new('fewer', 'DECIMATE').ratio = share
    light = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    found = np.array([v.co for v in light.vertices]), np.array([p.vertices[:] for p in light.polygons])
    bpy.data.objects.remove(ob)
    bpy.data.batch_remove([mesh, light])
    return found


def bumper_model(path):
    """The model's left half at the car's size and about where it stands: its points, its triangles, what each is
    ('paint', 'lip', 'black', 'chrome' or 'badge', the holder in the grille's middle) and the points of its lower
    edge."""
    before = {kind: set(getattr(bpy.data, kind)) for kind in ('meshes', 'materials', 'images')}
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co = np.array([v.co for v in mesh.vertices])
    tris = np.array([(q.vertices[0], q.vertices[i], q.vertices[i + 1]) for q in mesh.polygons for i in range(1, len(q.vertices) - 1)])
    for kind, had in before.items():  # nothing of the file stays behind in the car's
        bpy.data.batch_remove([block for block in getattr(bpy.data, kind) if block not in had])
    bpy.data.orphans_purge(do_recursive=True)
    # Its shell, the one big piece, in MODEL_SHARE of its triangles: with all of them the bumper is a fifth of the car.
    part = pieces(len(co), tris)
    shell = part == np.bincount(part).argmax()
    light = lighter(co, tris[shell], MODEL_SHARE)
    co, tris = np.vstack([co, light[0]]), np.vstack([tris[~shell], light[1] + len(co)])
    co = np.column_stack([co[:, 0], -co[:, 2], co[:, 1]]) * MODEL_SCALE + MODEL_AT
    co[np.abs(co[:, 0]) < 0.002, 0] = 0
    _, beside = folds(co, tris)
    foot = np.array(sorted({i for e, own in beside.items() if len(own) == 1 for i in e}))
    foot = foot[(co[foot, 2] < -0.31) & (co[foot, 0] > 0)]
    # Its loose pieces: the holder of the badge (no badge: the car is fictional), the backs of the grille's two slots,
    # and the struts in the intake and the fasteners, which are bare metal. A scrap of two triangles goes.
    part = pieces(len(co), tris)
    size = np.bincount(part)
    shell = part == size.argmax()
    top = {p: co[tris[part == p]][..., 2].max() for p in set(part.tolist())}
    what = np.array([('paint' if size[p] == size.max() else 'badge' if size[p] > 300 else 'black' if top[p] > 0.03 else 'chrome')
                     for p in part.tolist()], object)
    tris, what, shell = tris[size[part] >= 6], what[size[part] >= 6], shell[size[part] >= 6]
    co, tris, came = cut_off(co, tris, lambda p: p[:, 0].copy())
    what, shell = what[came], shell[came]
    normal, beside = folds(co, tris)
    middle = co[tris].mean(axis=1)
    ahead = middle[:, 1] < -1.84
    assert (normal[ahead, 1] < 0).mean() > 0.6, 'the model faces the other way'
    # The lip: the shell is cut level along the fold over it, so that the black ends on a line.
    count = len(co)
    over, under = (cut_off(co[:count], tris[shell], lambda p, sign=sign: sign * (p[:, 2] - MODEL_LIP)) for sign in (1, -1))
    lower = np.where(under[1] < count, under[1], under[1] + len(over[0]) - count)
    co = np.vstack([over[0], under[0][count:]])
    tris, what = np.vstack([tris[~shell], over[1], lower]), np.concatenate([what[~shell], ['paint'] * len(over[1]), ['lip'] * len(lower)])
    shell = np.concatenate([np.zeros((~shell).sum(), bool), np.ones(len(over[1]) + len(lower), bool)])
    normal, beside = folds(co, tris)
    # The mesh in the intake: from places on it on over every edge that turns less than 25 degrees.
    face = BVHTree.FromPolygons(co.tolist(), tris[shell].tolist())
    own = np.nonzero(shell)[0]
    found, mesh_faces = [own[face.ray_cast(Vector((x, -3, y)), Vector((0, 1, 0)))[2]] for x, y in ((0.05, -0.13), (0.25, -0.13), (0.42, -0.11))], set()
    while found:
        t = int(found.pop())
        mesh_faces.add(t)
        found += [n for k in range(3) for n in beside[tuple(sorted((int(tris[t][k]), int(tris[t][k - 1]))))]
                  if n not in mesh_faces and shell[n] and normal[t] @ normal[n] > np.cos(np.radians(25))]
    what[np.array(sorted(mesh_faces))] = 'black'
    print(f'front bumper: the intake\'s mesh is {len(mesh_faces)} triangles, the model\'s half', {k: int((what == k).sum()) for k in set(what)})
    return co, tris, what, foot


def front_bumper(path):
    """Puts the front bumper of the file `path` on the car, as the part body_bumper_front."""
    co, tris, what, foot = bumper_model(path)
    lift, flat, facing = frame(FRONT_VIEW, 1)
    # The line it ends on, from the car's middle out: the bonnet's lip, the headlamp's inner end and lower edge, the
    # wing's front end and the seam to the wing, and the arch, run on past the bumper's lower edge; (along, up, depth)
    # in the unrolled view, a point every 2 mm, the panel's gap inside the seams. Under the bonnet's lip it lies 6 mm
    # over the lip's edge and 2 cm behind it: the back of the grille's upper slot goes up behind the lip.
    fine = lambda line: np.column_stack([np.interp(np.linspace(0, len(line) - 1, 400), np.arange(len(line)), line[:, k]) for k in range(3)])  # noqa: E731
    lines = {name: np.column_stack(flat(fine(seams[name]))) for name in ('arch_front_low', 'wing_joint', 'band_end', 'lamp_lower', 'lamp_upper', 'bonnet_lip')}
    ring, kinds = chained([(flat(seams['lip_low'])[0], 0), (lines['arch_front_low'][:, :2], 4), (lines['wing_joint'][:, :2], 3),
                           (lines['band_end'][:, :2], 6), (lines['lamp_lower'][::-1, :2], 7), (lines['lamp_upper'][:, :2], 8),
                           (lines['bonnet_lip'][::-1, :2], 5), (np.array([(0.0, 0.2), (0.0, -0.45)]), 0)])
    ring, kinds = np.roll(ring, -int(np.nonzero(kinds == 4)[0][0]), axis=0), np.roll(kinds, -int(np.nonzero(kinds == 4)[0][0]))
    last = np.nonzero(kinds == 5)[0][-1] + 1  # from the arch's foot round to the car's middle
    ring, kinds = ring[:last + 1][::-1], kinds[:last][::-1]
    every = np.vstack(list(lines.values()))
    end = np.column_stack([ring, every[np.linalg.norm(ring[:, None] - every[None, :, :2], axis=2).argmin(axis=1), 2]])
    way = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(end[:, :2], axis=0), axis=1))])
    start = {k: way[np.nonzero(kinds == k)[0][0]] for k in (8, 7, 6, 3, 4)}  # where each begins, along the line
    corners = {k: end[np.nonzero(kinds == k)[0][0]] for k in start}
    print('front bumper: its corners', {k: c.round(3).tolist() for k, c in corners.items()}, 'foot', end[-1].round(3).tolist())
    end = np.vstack([end, end[-1] - [0, 0.25, 0]])
    way = np.append(way, way[-1] + 0.25)
    places = np.arange(0, way[-1], 0.002)
    end = np.column_stack([np.interp(places, way, end[:, k]) for k in range(3)])
    end[0, 0] = 0
    out = np.gradient(end[:, :2], axis=0)
    out = np.column_stack([-out[:, 1], out[:, 0]]) / np.linalg.norm(out, axis=1)[:, None]  # the panel is on the right
    under_lip, is_arch = places < start[8], places >= start[4]
    end[:, :2] += np.where(under_lip, 0.006, -0.002)[:, None] * out
    end[:, 2] -= np.where(under_lip, 0.02, 0)
    end[0, 0] = 0
    whole_ring = np.vstack([end[:, :2], [(-0.05, end[-1, 1]), (-0.05, end[0, 1])]])

    def spot(uv):  # each point's nearest place on the line, and how far inside it the point is
        near = np.concatenate([np.linalg.norm(part[:, None] - end[None, :, :2], axis=2).argmin(axis=1)
                               for part in np.array_split(uv, len(uv) // 500 + 1)])
        return near, np.linalg.norm(uv - end[near, :2], axis=1) * np.where(inside(whole_ring, uv), 1, -1)

    def seen_from_ahead(faces, uv):  # what of `faces` lies at each place of the unrolled view, or None
        return [faces.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(uv, 0.6), facing(uv))]

    # The pins. Its upper outline, as rays from ahead find it, on the line: the back of the upper slot out to the
    # horn's tip under the bonnet's lip, and the tray's crest on the headlamp's lower edge, each at the same share of
    # its length and a little past the line, so that the line cuts it.
    body = BVHTree.FromPolygons(co.tolist(), tris[~np.isin(what, ('badge', 'chrome'))].tolist())
    held, held_onto = [], []
    for u in np.concatenate([np.arange(0, MODEL_HORN - 0.005, 0.03), np.arange(MODEL_HORN + 0.02, MODEL_TRAY - 0.01, 0.03)]):
        column = np.array([(u, v) for v in np.arange(0.2, 0.0, -0.002)])
        hits = seen_from_ahead(body, column)
        first = next(k for k, hit in enumerate(hits) if hit)
        share = u / MODEL_HORN if u < MODEL_HORN else (u - MODEL_HORN - 0.02) / (MODEL_TRAY - MODEL_HORN - 0.02)
        k = int(round((share * start[8] if u < MODEL_HORN else start[7] + share * (start[6] - start[7])) / 0.002))
        held.append(hits[first + 1] or hits[first])
        held_onto.append(lift((end[k, :2] + (0.004 if u < MODEL_HORN else 0.008) * out[k])[None], end[k, 2])[0])
        # Under the headlamp the slot under the tray goes with it: its lower edge is moved as the crest is. (On the
        # source that edge runs level there, and the band over it grows to 7 cm; on the photographs it rises with
        # the lamp, as the model's does.)
        under = [k for k in range(first + 2, len(hits) - 1) if hits[k] is None and hits[k + 1]]
        if u > MODEL_HORN and under and under[0] < first + 25:
            (crest_uv, edge_uv), (crest_h, edge_h) = flat(np.array([held[-1], hits[under[0] + 2] or hits[under[0] + 1]], float))
            (to_uv,), (to_h,) = flat(np.array(held_onto[-1:]))
            held.append(hits[under[0] + 2] or hits[under[0] + 1])
            held_onto.append(lift((edge_uv + to_uv - crest_uv)[None], edge_h + to_h - crest_h)[0])
    # The horn's outer side, as rays from ahead find it at two heights, on the headlamp's inner end.
    for v in (0.095, 0.115):
        row = np.array([(u, v) for u in np.arange(MODEL_HORN + 0.08, MODEL_HORN - 0.04, -0.002)])
        hits = seen_from_ahead(body, row)
        first = next(k for k, hit in enumerate(hits) if hit)
        k = int(round((start[8] + (0.130 - v) / 0.052 * (start[7] - start[8])) / 0.002))
        held.append(hits[first + 1] or hits[first])
        held_onto.append(lift((end[k, :2] + 0.008 * out[k])[None], end[k, 2])[0])
    # The badge's holder stands as far out as the source's, and ends at the bonnet's lip as the source's does (the
    # model's goes 13 mm up over it, into the bonnet).
    holder = BVHTree.FromPolygons(co.tolist(), tris[what == 'badge'].tolist())
    for place, onto in (((0.03, 0.09), (0.03, 0.09)), ((0.03, 0.142), (0.03, 0.128))):
        held.append(seen_from_ahead(holder, np.array([place]))[0])
        held_onto.append(lift(np.array([onto]), source.mean_height(FRONT_VIEW, np.array([(0.03, min(onto[1], 0.12))])))[0])
    held, held_onto = np.array(held), np.array(held_onto)
    # Its flank where the line goes on along the wing and down the arch, and places on its open face, at the source's
    # depth.
    along_line = np.arange(0, len(end), 8)
    along_line = along_line[(places[along_line] > start[3] + 0.01) & (end[along_line, 1] > -0.33)]
    free = np.array(OPEN_FACE)
    free = free[spot(free)[1] > 0.03]
    depth = source.mean_height(FRONT_VIEW, free)
    free, depth = free[~np.isnan(depth)], depth[~np.isnan(depth)]
    wanted = np.vstack([end[along_line], np.column_stack([free, depth])])
    for time in (1, 2):  # the first time the model has nothing yet at some of the places: they are held the second time
        hits = seen_from_ahead(BVHTree.FromPolygons(co.tolist(), tris[np.isin(what, ('paint', 'lip'))].tolist()), wanted[:, :2])
        there = [k for k, hit in enumerate(hits) if hit]
        pins = np.vstack([held, [hits[k] for k in there]])
        goal = np.vstack([held_onto, lift(wanted[there, :2], wanted[there, 2])])
        soft = np.concatenate([np.zeros(len(held)), np.where(np.array(there) < len(along_line), 0, 0.02)])
        _, first = np.unique(pins.round(3), axis=0, return_index=True)
        step = np.linalg.norm(goal - pins, axis=1)
        move = bent(pins[first], goal[first], soft[first])
        co, foot_at = move(co), None
        co[:, 0] = np.where(co[:, 0] < 1e-4, 0, co[:, 0])
        held = held_onto
        print(f'front bumper: bent by {1000 * np.median(step):.0f} mm (median) and at most {1000 * step.max():.0f} at {len(first)} places, '
              f'most at {flat(pins[[step.argmax()]])[0][0].round(3).tolist()}')

    # Cut along the line, finer where the line turns, and what is left there put on it. The badge's holder is not cut:
    # it stands in front of the bonnet's lip.
    badge, tris, what = tris[what == 'badge'], tris[what != 'badge'], what[what != 'badge']
    turns = [corners[k][:2] for k in corners]
    near_turn = lambda p: np.min([np.linalg.norm(flat(p)[0] - c, axis=1) for c in turns], axis=0) < 0.03  # noqa: E731
    co, tris, came = split(co, tris, near_turn, 0.018)
    what = what[came]
    co, tris, came = cut_off(co, tris, lambda p: spot(flat(p)[0])[1], near=0.003)
    what = what[came]
    uv, h = flat(co)
    near, inside_by = spot(uv)
    on_line = np.abs(inside_by) < 0.0031
    normal, beside = folds(co, tris)
    edge = [e for e, own in beside.items() if len(own) == 1 and on_line[e[0]] and on_line[e[1]] and what[own[0]] in ('paint', 'lip')]
    rim = np.array(sorted({i for e in edge for i in e}))
    gap = np.abs(h[rim] - end[near[rim], 2])
    print(f'front bumper: {len(rim)} points on the line, {1000 * np.median(gap):.1f} mm off its depth (median), at most {1000 * gap.max():.1f} '
          f'at {uv[rim[gap.argmax()]].round(3).tolist()}')
    rim_set = rim[gap < np.where(is_arch[near[rim]], 0.012, 0.025)]
    co[rim_set] = lift(end[near[rim_set], :2], end[near[rim_set], 2])
    # The holder's plate lies a millimetre or two in front of the shell, which comes through it in fewer triangles.
    holder = np.unique(badge)
    co[holder] += 0.006 * facing(uv[holder])
    tris, what = np.vstack([tris, badge]), np.concatenate([what, ['badge'] * len(badge)])

    # What nobody sees goes: neither from in front, nor from the sides, nor from a little over or under.
    whole, seen = BVHTree.FromPolygons(co.tolist(), tris.tolist()), np.zeros(len(tris), bool)
    twin = BVHTree.FromPolygons((co * [-1, 1, 1]).tolist(), tris[:, ::-1].tolist())
    normal, beside = folds(co, tris)
    for turn in np.radians(np.arange(-90, 91, 18)):
        for rise in np.radians((-25, -12, 0, 15, 40)):
            to = Vector((np.sin(turn) * np.cos(rise), -np.cos(turn) * np.cos(rise), np.sin(rise)))
            for t in np.nonzero(~seen & (normal @ np.array(to) > 0.02))[0]:
                for w in ((0.34, 0.33, 0.33), (0.9, 0.05, 0.05), (0.05, 0.9, 0.05), (0.05, 0.05, 0.9), (0.02, 0.49, 0.49), (0.49, 0.02, 0.49), (0.49, 0.49, 0.02)):
                    at = Vector(np.array(w) @ co[tris[t]]) + to * 3e-4
                    if whole.ray_cast(at, to)[0] is None and twin.ray_cast(at, to)[0] is None:
                        seen[t] = True
                        break
    print(f'front bumper: {seen.sum()} of {len(tris)} triangles a side are seen')
    tris, what = tris[seen], what[seen]
    normal, beside = folds(co, tris)

    # Its lower edge, which the floor's end is hung on, from the middle out, and at the arch.
    foot = foot[np.isin(foot, tris) & (inside_by[foot] > -0.001)]
    last = rim_set[is_arch[near[rim_set]]]
    seams['lip_low'] = np.vstack([co[foot[np.argsort(uv[foot, 0])]], co[last[co[last, 2].argmin()]]])

    # A rolled edge along the line: under the neighbours, and round the arch 2.5 cm in, in black.
    on_rim = set(rim_set.tolist())
    edge = [(tris[own[0]], e) for e, own in beside.items() if len(own) == 1 and e[0] in on_rim and e[1] in on_rim]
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
    colour = np.where(np.isin(what, ('lip', 'badge')), 'black', what)
    sharp = [e for e, own in beside.items() if len(own) == 1 or len(own) == 2 and (normal[own[0]] @ normal[own[1]] < np.cos(np.radians(35))
                                                                                  or colour[own[0]] != colour[own[1]])]
    groups = {c: np.vstack([tris[colour == c].reshape(-1, 3)] + ([rolled[c]] if rolled.get(c) else [])) for c in ('paint', 'black', 'chrome')}
    index = np.unique(np.vstack(list(groups.values())))
    new = np.full(len(points), -1)
    new[index] = np.arange(len(index))
    co = points[index]
    # One part, its halves sharing the points on the car's middle.
    twin = np.where(co[:, 0] == 0, np.arange(len(co)), 0)
    twin[co[:, 0] != 0] = len(co) + np.arange((co[:, 0] != 0).sum())
    hard = [(new[a], new[b]) for a, b in sharp if new[a] >= 0 and new[b] >= 0 and (co[new[a], 0] or co[new[b], 0])]
    put('body_bumper_front', None, np.vstack([co, co[co[:, 0] != 0] * [-1, 1, 1]]),
        {c: np.vstack([new[faces], twin[new[faces]][:, ::-1]]).tolist() for c, faces in groups.items()},
        hard + [(twin[a], twin[b]) for a, b in hard])
    print('front bumper:', {c: 2 * len(faces) for c, faces in groups.items()}, 'triangles')
    # The grille's lower slot and the slot under each headlamp are open on the model, and on the source, right
    # through the car: a black wall stands behind them, 8 cm behind the face of the bar between the grille's slots,
    # from behind the shoulder up to the bonnet's lip and, under the lamps, to 6 mm under their lower edge.
    along = np.arange(0, 0.701, 0.05)
    lamp = lines['lamp_lower'][np.argsort(lines['lamp_lower'][:, 0])]
    top = np.where(along < corners[7][0], 0.132, np.interp(along, lamp[:, 0], lamp[:, 1]) - 0.006)
    depth = source.mean_height(FRONT_VIEW, np.column_stack([along, np.full(len(along), 0.08)])) - 0.08
    wall = np.vstack([lift(np.column_stack([along, np.full(len(along), -0.03)]), depth), lift(np.column_stack([along, top]), depth)])
    n = len(along)
    both('body_bumper_front', 'black', wall, solid(wall, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)], wall.mean(axis=0) + (0, 1, 0)))


front_bumper(os.path.splitext(args[0])[0] + '-bumper.blend')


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


# The rubbers round the windscreen and the tailgate's glass: a black band 15 mm wide over each glass's edge, level
# with the panel beside the glass, its foot 7 mm on under that panel. The windscreen has none along its foot, where
# the glass goes down behind the cowl: its moulding is an open path along the roof and down the pillar, run 4 cm
# on past the glass's lower corner. The tailgate's has none along the top, which lies in under the lip: it goes
# from the middle of the glass's lower edge out to the corner and up the side to where the lip starts.
MOULDING = ((-0.015, 0.007), 0.0)
flat = {view: frame(view, 1)[1] for view in ('front', 'rear')}
upper, lower = flat['front'](seams['screen_upper'])[0], flat['front'](seams['screen_lower'])[0]
cut = crossing(upper, lower)
upper = upper[:cut[0] + 1] if cut else upper
on = upper[-1] - upper[-4]
rubbers = across_car('body_screen', 'front', np.vstack([upper, upper[-1] + 0.04 * on / np.linalg.norm(on)]), back=False)
lower, up = flat['rear'](seams['hatch_glass_low'])[0], flat['rear'](seams['hatch_side'])[0][::-1]  # the side from the lamp up
cut = crossing(lower, up)
assert cut, "the tailgate glass's lower edge does not meet its side"
across_car('body_bootlid', 'rear', np.vstack([lower[:cut[0] + 1], [p for p in up[cut[2] + 1:] if p[1] < 0.775]]), back=False)


# On the tailgate, where the source has them (off a map of its colours in the rear's unrolled view): the handle
# strip across it, a black bar 6.5 cm high and 3 cm proud; under it the number plate, 38 by 10.5 cm, a plain flat
# plate 4 mm behind the panel's rearmost point there (the source has it in a shallow recess, which is not cast);
# and a round clear lamp on each side of it, 5 cm across (the source's are ovals 9 cm wide).
_points, _faces, _ = laid(tree, REAR_VIEW, [(0.0, 0.371), (0.335, 0.371)], (-0.032, 0.032), 0.03, half=True)
both('body_bootlid', 'black', _points, _faces)
_hits = [tree.ray_cast(Vector((x, 3, y)), Vector((0, -1, 0)))[0] for x in np.linspace(-0.19, 0.19, 9) for y in np.linspace(0.232, 0.334, 5)]
_face = max(h.y for h in _hits) + 0.004  # Blender Y = -z
put('body_bootlid', 'plate', *box((-0.19, 0.19), (_face, _face + 0.006), (0.2305, 0.3355), top=True)[:2])
# The third brake lamp's housing under the middle of the tailgate's lip, where the source has it: a black box 27 cm
# wide, 3 cm out from the lip and 4 cm high. The lamp itself is left out.
put('body_bootlid', 'black', *box((-0.135, 0.135), (1.45, 1.497), (0.795, 0.836), top=True)[:2])
rear_lift, _, rear_facing = frame(REAR_VIEW, 1)
_at = np.array([(0.54, 0.2355)])
_out = Vector(rear_facing(_at)[0])
_hit = tree.ray_cast(Vector(rear_lift(_at, 3)[0]), -_out)[0]
_points, _faces, _edges = rod(_hit - 0.004 * _out, _hit + 0.005 * _out, 0.025, 12)
put('reverse_L', 'reverse', _points, _faces, _edges)  # parts of their own: the game lights them in reverse
put('reverse_R', 'reverse', _points * [-1, 1, 1], [f[::-1] for f in _faces], _edges)

# The door mirrors, loose parts as in the game, measured on the source as sections along the housing, from the door
# outwards: its outline seen from the front (blender/cast_outline.py: where rays from the front meet it, 2 mm
# inside), and at each section the housing's front face seen from the front, and behind it the frame with the
# glass in it, seen from behind. The glass ends a frame's width short of its two ends. The neck it stands on, on
# the black triangle in the front corner of the door's window, is a thick rod from inside the door (the source's
# is as high as the housing).
MIRROR_RIM = np.array([(0.955, 0.484), (0.937, 0.509), (0.909, 0.522), (0.883, 0.523), (0.868, 0.526), (0.854, 0.525),
                       (0.843, 0.525), (0.832, 0.525), (0.819, 0.525), (0.806, 0.520), (0.794, 0.512), (0.790, 0.484),
                       (0.794, 0.447), (0.800, 0.441), (0.818, 0.441), (0.832, 0.442), (0.843, 0.442), (0.854, 0.442),
                       (0.868, 0.441), (0.886, 0.441), (0.921, 0.439), (0.964, 0.451)])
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
stations = [(0.800, False), (0.807, False), (0.810, True), (0.83, True), (0.86, True), (0.89, True), (0.92, True),
            (0.938, True), (0.941, False), (0.948, False), (0.955, False)]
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
    put('mirror' + tag, 'black', *rod(blender((side * 0.70, 0.478, 0.40))[0], blender((side * 0.805, 0.483, 0.415))[0], 0.03, 8))

# The aerial on the roof's middle, where the source has it: 14 cm high.
put('antenna', 'black', *rod(blender((0.0, 0.93, -0.762))[0], blender((0.0, 1.09, -0.762))[0], 0.004, 5))


def detail(path):
    """A model of a detail, as it came: its points, its faces as triangles, the piece each triangle belongs to
    (what hangs together, the biggest first) and how bright its texture is on each (1 without a texture). Nothing
    of the file stays behind in the car's."""
    before = {kind: set(getattr(bpy.data, kind)) for kind in ('meshes', 'materials', 'images')}
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = max(taken.meshes, key=lambda m: len(m.vertices))
    co = np.array([v.co for v in mesh.vertices])
    image = None
    if mesh.uv_layers and mesh.materials and mesh.materials[0] and mesh.materials[0].node_tree:
        image = next((n.image for n in mesh.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE'
                      and any(link.to_socket.name == 'Base Color' for link in n.outputs['Color'].links)), None)
    if image:
        side = 1024
        image.scale(side, side)
        pixels = np.empty(side * side * 4, np.float32)
        image.pixels.foreach_get(pixels)
        pixels = pixels.reshape(side, side, 4)[..., :3] @ [0.2126, 0.7152, 0.0722]
        uv = np.array([d.uv[:] for d in mesh.uv_layers[0].data])
    tris, bright = [], []
    for face in mesh.polygons:
        at = np.clip((uv[list(face.loop_indices)].mean(axis=0) * side).astype(int), 0, side - 1) if image else None
        for k in range(1, len(face.vertices) - 1):
            tris.append((face.vertices[0], face.vertices[k], face.vertices[k + 1]))
            bright.append(pixels[at[1], at[0]] if image else 1.0)
    for kind, had in before.items():
        bpy.data.batch_remove([block for block in getattr(bpy.data, kind) if block not in had])
    bpy.data.orphans_purge(do_recursive=True)
    tris = np.array(tris)
    # The pieces: points in one place are one point (a model is split along its texture's seams).
    place = {}
    same = np.array([place.setdefault(tuple(np.round(p, 4)), i) for i, p in enumerate(co)])
    group = np.arange(len(co))

    def top(i):
        while group[i] != i:
            group[i] = group[group[i]]
            i = group[i]
        return i

    for tri in same[tris]:
        for v in tri[1:]:
            group[top(v)] = top(tri[0])
    tops = np.array([top(v) for v in same[tris[:, 0]]])
    order = sorted(set(tops), key=lambda g: -(tops == g).sum())
    return co, tris, np.array([order.index(g) for g in tops]), np.array(bright)


# The wheel: the left front one, as the game takes it, from the model of the wheel (12 spokes, white, with its brake
# disc, caliper, hub and five nuts; 15 inches on the car it is modelled on). The model is scaled, the same every
# way, so that its tyre is the source's (cast_wheel.py: a radius of 0.324 m at the front and 0.331 at the rear, the
# ground at y = -0.44), which makes the rim 0.46 m across where the source's is 0.45, and stood where the
# source's front wheel stands, its outer sidewall where the source has it (x = 0.890). Of the model's own tyre
# nothing is used: it has lugs 1 cm high, which make a tractor's tyre in the game (the user, 2026-12-21, of another
# car's). The tyre is its section (radius, x from the wheel's middle) turned round the axle, the model's tyre
# without the lugs. The rim is the model's triangles inside its rim's edge and not more than 4 cm inside the wheel's
# middle, white where its texture is, dark in the hub's hole and grey between; the disc, the hub and the nuts are the
# model's pieces. The caliper, the one piece that is not round the axle, is a part of its own, 'caliper', which the
# game stands still beside the wheel as it spins: behind the axle and 16 degrees above it.
TREAD = 0.326
_co, _tris, _piece, _bright = detail(os.path.splitext(args[0])[0] + '-wheel.blend')
_far = _co[np.hypot(_co[:, 0], _co[:, 1]) > 0.36]  # the model's tyre: it is a metre across
_mid = np.array([*_far[:, :2].mean(axis=0), (_far[:, 2].min() + _far[:, 2].max()) / 2])
_scale = TREAD / np.hypot(*(_far[:, :2] - _mid[:2]).T).max()
WIDE = _scale * np.ptp(_far[:, 2]) / 2  # half the tyre's width
WHEEL, REAR = (0.890 - WIDE, -0.44 + TREAD, 1.062), (0.903 - WIDE, -0.44 + TREAD, -1.405)
print(f'wheel: the model scaled {_scale:.4f}, the tyre {2 * WIDE * 1000:.0f} mm wide, the wheels at {np.round(WHEEL, 3)} and {np.round(REAR, 3)}')
_turn = np.radians(-155)  # the model has its caliper level with the axle, on the side that would be ahead of it
_p = (_co - _mid) * _scale
_p = np.column_stack([_p[:, 0] * np.cos(_turn) - _p[:, 1] * np.sin(_turn), _p[:, 0] * np.sin(_turn) + _p[:, 1] * np.cos(_turn), _p[:, 2]])
_car = np.column_stack([WHEEL[0] + _p[:, 2], WHEEL[1] + _p[:, 1], WHEEL[2] - _p[:, 0]])  # the model's z is the axle, outwards
_middle = _p[_tris].mean(axis=1)
_radius = np.hypot(_middle[:, 0], _middle[:, 1])
RIM = _scale * 0.357  # the rim's edge: outside it the model's texture is the tyre's
_off = np.array([np.hypot(*_p[np.unique(_tris[_piece == k])][:, :2].mean(axis=0)) for k in range(_piece.max() + 1)])
CALIPER = min(k for k in range(len(_off)) if _off[k] > 0.05)  # the biggest piece off the axle (the nuts are too)
assert (_piece == CALIPER).sum() > 200 and CALIPER == 1, f'the wheel model has no caliper where it was: {_off.round(3)}'
# The pieces by size: the wheel, the caliper, the disc (2), the hub's plate (3) and the nuts.
_rim = (_piece == 0) & (_radius < RIM) & (_middle[:, 2] > -0.04)
_colour = np.where(_piece == CALIPER, np.where(_bright > 0.25, 'gold', 'dark'),
                   np.where(_piece == 0, np.where(_bright > 0.5, 'white', np.where(_bright < 0.2, 'black', 'chrome')),
                            np.where(_piece == 2, 'chrome', np.where(_piece == 3, 'dark', 'chrome'))))
# Ignore isolated dark texture samples on the painted rim and the stripe across the flat hub cover.
_colour[_rim & (_radius > 0.180) & (_middle[:, 2] > 0.060)] = 'white'
_cover = (_radius < 0.046) & (_middle[:, 2] > 0.086) & (np.hypot(_p[:, 0], _p[:, 1])[_tris].max(axis=1) < 0.047)
_colour[_rim & _cover] = 'dark'
_keep = _rim | ((_piece > 0) & (_piece != CALIPER))
for name, kept in (('wheel', _keep), ('caliper', _piece == CALIPER)):
    used = np.unique(_tris[kept])
    new = np.full(len(_co), -1)
    new[used] = np.arange(len(used))
    put(name, None, blender(_car[used]), {str(c): [tuple(new[t]) for t in _tris[kept & (_colour == c)]] for c in np.unique(_colour[kept])})
    print(f'{name}: {kept.sum()} of the model\'s {len(_tris)} triangles')
BEAD = RIM
SHOULDER = [(0.292, WIDE - 0.001), (0.306, WIDE - 0.005), (0.316, WIDE - 0.013), (0.3235, WIDE - 0.025), (TREAD, WIDE - 0.039)]
HALF = [(BEAD - 0.012, WIDE - 0.012), (BEAD + 0.004, WIDE - 0.007), (0.262, WIDE), *SHOULDER]
TYRE = [(r, WHEEL[0] - x) for r, x in HALF] + [(r, WHEEL[0] + x) for r, x in HALF[::-1]]  # from the inner bead to the outer
TYRE = [(r, x, None if i == len(TYRE) - 1 else 'rubber') for i, (r, x) in enumerate(TYRE)]
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], 48))


def round_axle(r, turn, x):
    """A point of the left front wheel (car): `r` from the axle, `turn` round it from straight ahead upwards, `x`
    out from the wheel's middle."""
    return (WHEEL[0] + x, WHEEL[1] + r * np.sin(turn), WHEEL[2] + r * np.cos(turn))


def out_from(points, faces, core):
    """The triangles turned so that each faces away from `core` (car)."""
    core = blender(core)[0]
    return [f if np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]]) @ (points[list(f)].mean(axis=0) - core) > 0 else f[::-1]
            for f in faces]


# The cuts across the outer shoulder, 48 round: each a black strip 5 mm wide lying half a millimetre out of the
# rubber, from the tread round the shoulder to the sidewall, leaning back as it goes (as on the brand's other
# rally car).
# shortcut: the outer shoulder only, as the inner one is never seen; the tread is smooth.
SIPE = [(TREAD, WIDE - 0.047), *SHOULDER[::-1][:-1]]
for cut in range(48):
    points = blender([round_axle(r + 0.0005, np.radians(7.5 * cut) + 0.016 * k + across / r, x + 0.0004 * k / 2)
                      for k, (r, x) in enumerate(SIPE) for across in (-0.0025, 0.0025)])
    faces = [f for k in range(len(SIPE) - 1) for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))]
    put('wheel', 'black', points, out_from(points, faces, round_axle(0.25, np.radians(7.5 * cut), 0.05)))

# The wing: the model of it, a hoop over the tailgate with seven fins on its blade and a second, lower blade across
# its legs, all of it painted. It is put where the source's own wing stands, drawn out to the box that one fills:
# 1.24 m wide, from the tailgate's shoulders beside the glass's lower corners (y = 0.55, z = -1.60) up to y = 0.959
# and back to z = -2.085. That is 24 % more across the car and 2 to 4 % less the other ways than the model's own
# proportions: the source's wing is as wide as the original's, and lower.
WING_BOX = np.array([(-0.62, 0.55, -2.085), (0.62, 0.959, -1.60)])
_co, _tris, _, _ = detail(os.path.splitext(args[0])[0] + '-wing.blend')  # the model's x is across, y up, z forwards
_low, _size = _co.min(axis=0), np.ptp(_co, axis=0)
_co, _tris = lighter(_co, _tris, 0.64)  # drawn as with all of its triangles (the user's lighter model, 2026-12-21)
_share = (_co - _low) / _size
put('wing', 'paint', blender(WING_BOX[0] + _share * (WING_BOX[1] - WING_BOX[0])), [tuple(t) for t in _tris])
print(f'wing: {len(_tris)} triangles')

# What is inside the headlamps (blender/cast_lamp.py), as on the brand's other car: behind the lens a black shell,
# a flat reflector plate ('diffuser') with a chrome edge and a bowl in it that lights with the headlights, with the
# bulb's shield in the middle. Each is a plane fitted to the left lens's points and an outline of its own edge; the
# rim stands just behind its farthest-back point. The right lamp is the left's mirror image.
def fit_lamp(name, deep, bowl):
    lamp = bpy.data.objects[name]
    glass = [tuple(p.vertices) for p in lamp.data.polygons if p.material_index == lamp.data.materials.find('lens')]
    lamp_points = np.array([lamp.matrix_world @ v.co for v in lamp.data.vertices])
    points = lamp_points[sorted({i for f in glass for i in f})]
    mid = points.mean(axis=0)
    aim = np.linalg.svd(points - mid)[2][2]
    aim = aim if aim[1] < 0 else -aim  # the way the lens faces, forwards (Blender's -y)
    # The lens goes round the car's corner, which tilts a plane fitted to all of it: fit it to the faces that face
    # the front (within 30 degrees of the plane's normal), three times over, and take the outline of those.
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
        cast_lamp.unit(mid, aim, (0, 0, 1), np.ptp(shape, axis=0) / 2,
                       [(bowl, behind - 0.4 * deep, 'diffuser'), (bowl - 0.04, behind - 0.4 * deep - 0.002, 'lamp'),
                        (bowl * 0.5, behind - 0.9 * deep, 'lamp'), (0.0, behind - deep + 0.004, 'lamp')],
                       power=3.0),
        cast_lamp.unit(mid, aim, (0, 0, 1), (bulb, bulb),
                       [(1.0, behind - 0.6 * deep, 'chrome'), (0.78, behind - 0.65 * deep, 'lamp'),
                        (0.0, behind - 0.65 * deep, 'lamp')]),
    )
    put(name, None, *glow)
    put(name[:-1] + 'R', None, glow[0] * [-1, 1, 1], {c: [f[::-1] for f in faces] for c, faces in glow[1].items()})


fit_lamp('headlight_L', 0.05, 0.7)

# The car's underside, laid out for four-wheel drive with the engine across the car ahead of the front axle: none
# of it is on the source. A flat black floor above the body's lower edge; over each wheel half a barrel clear of
# the tyre, from a wall at |x| = 0.45 out to 2 cm inside the arch's lip, which it follows round the wheel; under
# the floor the engine with the gearbox beside it, a cross member, a propeller shaft down the middle to the rear
# differential, drive shafts to all four hubs, lower arms, a fuel tank ahead of the rear axle and the exhaust down
# the left side to a silencer behind the left rear wheel. Nothing hangs lower than LOWEST, the body's lower edge
# along the sills.
# It is closed all round, so that nobody sees in under the car or through it: the floor's sides reach down to the
# body's lower edge, walls stand across the car at each end of each wheel house, and the floor's ends reach out
# to the bumpers' lower edges (apron()).
# ARCH_FRONT and ARCH_REAR are how far out each arch's lip is, every 8 degrees round the wheel from 8 degrees under
# level ahead of it, over it, to 4 degrees under level behind it (blender/cast_wheel.py's arch openings).
FLOOR, LOWEST, HOUSE, WALL, EDGE = -0.225, -0.268, 0.385, 0.45, 0.74
ARCH_FRONT = [0.879, 0.879, 0.879, 0.879, 0.880, 0.880, 0.881, 0.881, 0.880, 0.880, 0.880, 0.880, 0.880, 0.881, 0.881,
              0.880, 0.877, 0.872, 0.867, 0.861, 0.855, 0.849, 0.843, 0.837, 0.832]
ARCH_REAR = [0.880, 0.885, 0.890, 0.896, 0.903, 0.908, 0.911, 0.913, 0.914, 0.914, 0.914, 0.913, 0.912, 0.911, 0.909,
             0.906, 0.903, 0.899, 0.906, 0.898, 0.891, 0.885, 0.877, 0.868, 0.858]


def reach(axle):
    """From an axle to where its barrel ends, level with the floor, and the angle under the axle's level there."""
    dip = np.arcsin((FLOOR - axle[1]) / HOUSE)
    return HOUSE * np.cos(dip), dip


AHEAD, BEHIND = WHEEL[2] + reach(WHEEL)[0], REAR[2] - reach(REAR)[0]
BETWEEN = (WHEEL[2] - reach(WHEEL)[0], REAR[2] + reach(REAR)[0])


def plate(corners, inside=(0, 1, 0)):
    """A flat black face of the underside through car points, turned away from what lies `inside` of it (a car
    vector from its middle: up, for a face seen from below)."""
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + blender(inside)[0]))


def apron(name, z, side):
    """The floor's end under a bumper: a fan from the middle of the floor's edge at `z` out to the bumper's lower
    seam, 4 mm up it (where its rolled edge ends), and back along the end of the wheel house."""
    edge = seams[name][seams[name][:, 0] > 0]
    edge = np.vstack([edge[:1] * [0, 1, 1], edge]) * [side, 1, 1] + [0, 0, 0.004]
    points = np.vstack([blender((0, FLOOR, z)), edge, blender((edge[-1, 0], FLOOR, z))])
    fan = [(0, k, k + 1) for k in range(1, len(points) - 1)]
    put('body_floor', 'black', points, solid(points, fan, points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, AHEAD), (WALL, FLOOR, AHEAD), (WALL, FLOOR, BEHIND), (-WALL, FLOOR, BEHIND)])
SILL = (0.686, -1.034)  # the body's lower edge between the arches, 2 mm inside its ends
for side in (1, -1):
    apron('lip_low', AHEAD, side)
    apron('rear_low', BEHIND, side)
    plate([(side * WALL, FLOOR, BETWEEN[0]), (side * EDGE, FLOOR, BETWEEN[0]), (side * EDGE, FLOOR, BETWEEN[1]),
           (side * WALL, FLOOR, BETWEEN[1])])
    # Down to the body's lower edge, 4 mm up and in from its seam, with a wall across each of its ends, facing the
    # wheel, from the floor's edge up into the body.
    zs = np.linspace(*SILL, 7)
    xs = source.mean_height('side', np.column_stack([zs, np.full(7, MEASURED['sill_low'][1][0][1] + 0.004)])) - 0.004
    for k in range(6):
        plate([(side * EDGE, FLOOR, zs[k]), (side * xs[k], LOWEST, zs[k]), (side * xs[k + 1], LOWEST, zs[k + 1]),
               (side * EDGE, FLOOR, zs[k + 1])], (-side, 1, 0))
    for k, way in ((0, 1), (6, -1)):
        plate([(side * EDGE, FLOOR, zs[k]), (side * xs[k], LOWEST, zs[k]), (side * xs[k], -0.16, zs[k]),
               (side * EDGE, -0.16, zs[k])], (0, 0, -way))
    for axle, lip in ((WHEEL, ARCH_FRONT), (REAR, ARCH_REAR)):
        _, y, z = axle
        turn = np.linspace(reach(axle)[1], np.pi - reach(axle)[1], 17)
        out = np.interp(np.degrees(turn), -8 + 8 * np.arange(25), lip) - 0.02
        arc = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a, x in zip(turn, across)]
               for across in (np.full(17, WALL), out)]
        points = blender(arc[0] + arc[1])
        barrel = solid(points, [(k, k + 1, 18 + k, 17 + k) for k in range(16)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(17))], blender((side * 0.2, y, z))[0]))
        # A wall across the car at each end of the barrel, from the house's inner wall out to the body, facing the
        # wheel: the floor ends there and the bumper's or the sill's inside begins.
        for end, far in ((1, out[0]), (-1, out[-1])):
            at = z + end * reach(axle)[0]
            plate([(side * WALL, FLOOR, at), (side * (far + 0.02), FLOOR, at), (side * (far + 0.02), -0.10, at),
                   (side * WALL, -0.10, at)], (0, 0, end))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.34, 0.16), (LOWEST, FLOOR), (1.08, 1.42)),  # the engine, across the car
                           ('chrome', (0.16, 0.40), (-0.26, FLOOR), (1.02, 1.32)),  # gearbox and front differential
                           ('dark', (-0.50, 0.50), (-0.255, FLOOR), (0.78, 0.84)),  # front cross member
                           ('dark', (-0.11, 0.11), (-0.265, FLOOR), (-1.50, -1.30)),  # rear differential
                           ('dark', (-0.40, 0.20), (-0.26, FLOOR), (-1.15, -0.75)),  # fuel tank
                           ('dark', (0.22, 0.40), (LOWEST, FLOOR), (-0.55, 0.05))):  # middle silencer
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.243
RODS = [('dark', 0.025, 6, (0.10, -0.24, 1.02), (0.0, -0.24, -1.30)),  # propeller shaft
        ('chrome', 0.024, 6, (0.31, PIPE, 1.08), (0.31, PIPE, 0.05)),  # exhaust: from the engine to the silencer,
        ('chrome', 0.024, 6, (0.31, PIPE, -0.55), (0.31, PIPE, -1.21)),  # past the tank
        ('chrome', 0.024, 6, (0.31, PIPE, -1.21), (0.44, PIPE, -1.74))]  # and under the axle to the rear silencer
for side in (1, -1):
    RODS += [('dark', 0.02, 6, (side * 0.16, -0.24, WHEEL[2]), (side * 0.60, WHEEL[1], WHEEL[2])),  # front drive shaft
             ('dark', 0.02, 6, (side * 0.36, -0.245, 0.82), (side * 0.62, -0.235, 1.02)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.11, -0.24, REAR[2]), (side * 0.60, REAR[1], REAR[2])),  # rear drive shaft
             ('dark', 0.02, 6, (side * 0.30, -0.245, -1.15), (side * 0.62, -0.235, -1.37))]  # rear lower arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose rearmost point the game takes as the outlet: the rear silencer behind the left
# rear wheel and the tail pipe, which the source has 8 cm across with its end at (0.445, -0.186, -2.065), on the
# car's left only, in the rear bumper's black lower part, with a black bore.
put('exhaust', 'dark', *box((0.30, 0.60), (1.74, 1.96), (-0.255, -0.13), top=True))


def exhaust_tip():
    # Turn the lip back into the bore. The silencer closes the back of the pipe.
    sides = 24
    angle = np.arange(sides)*2*np.pi/sides
    rings, faces = [], {'chrome': [], 'dark': [], 'black': []}
    for depth, radius, colour in [(1.952, .039, None), (2.059, .039, 'chrome'),
                                  (2.065, .037, 'chrome'), (2.065, .034, 'chrome'),
                                  (2.061, .032, 'dark'), (1.961, .032, 'black')]:
        start = len(rings)*sides
        rings.append(np.column_stack([.445+radius*np.cos(angle), np.full(sides, depth), -.186+radius*np.sin(angle)]))
        if colour:
            for j in range(sides):
                a, b = start+j, start+(j+1) % sides
                faces[colour].append((a-sides, a, b, b-sides))
    faces['black'].append(tuple(reversed(range(start, start+sides))))
    put('exhaust', None, np.vstack(rings), faces)


exhaust_tip()

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'exhaust', 'wheel', 'caliper'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them; the wheel's and the caliper's are on
# the axle.
wheel, caliper = bpy.data.objects['wheel'], bpy.data.objects['caliper']
for part in (wheel, caliper):
    part.data.transform(Matrix.Translation(-Vector(blender(WHEEL)[0])))
    part.location = Vector(blender(WHEEL)[0])
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'reverse_L', 'reverse_R', 'wing',
             'mirror_L', 'mirror_R', 'antenna', 'exhaust'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-WHEEL[0], *WHEEL[1:]), REAR, (-REAR[0], *REAR[1:])):
    for part in (wheel, caliper):  # a rear caliper is ahead of its axle
        copy = bpy.data.objects.new(part.name + '_ref', part.data)
        copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, -1 if part is caliper and z < 0 else 1, 1)
        collection('Show').objects.link(copy)
delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))
refine()
shown = reference(source)
finish('wheel')
fit_pillar_feet()
parked_wipers(((-347, 500), (-338, 518), (-629, 517)), ((322, 501), (240, 520), (-303, 528)))
bpy.ops.wm.save_as_mainfile(filepath=args[1])
if GAME:  # the car's own file: without the source, which stays out of the repository
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    fit_repeaters('corbeauRally')
    fit_front_wipers('corbeauRally')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
