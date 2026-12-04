"""
Builds the Henry 1800 as cast panels from its high-resolution source, into a new file. Every panel of the body, the
glass, the bumpers and the lamps are cast from the source along measured seams (see blender/cast.py for the
method, and blender/ljung1600/cast_body.py, the first car built this way and this recipe's template); the small
details, the wheel and the underside are plain shapes laid on or hung under them, at the end of this file.

    blender -b --factory-startup -P blender/henry1800/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source smoothed by blender/smooth_panels.py, moved into the game's frame by
blender/align_source.py and with its four auxiliary lamps taken off by bare_source.py beside this file:

    blender -b raw.blend -P blender/smooth_panels.py -- fine.blend 0.015 16 950
    blender -b fine.blend -P blender/smooth_panels.py -- smooth.blend
    blender -b smooth.blend -P blender/align_source.py -- blender/henry1800/henry1800.blend framed.blend \
        2.1925 0.0011 0.1048 0.1973 set
    blender -b framed.blend -P blender/henry1800/bare_source.py -- source.blend

The frame is set by hand from the wheels: the scale gives the physics' wheelbase (2.398 m between the circles
fitted to the tyres' treads), and the shift puts the front axle at z = 1.162, the wheels' middles at y = -0.206 and
the car's middle on x = 0. In it the car's earlier model, which was converted from this source and then rebuilt
round the pillars, the cowl and the grille, lies 2.1 mm from the source (median); fitted freely, align_source.py
lands on a scale 0.7 % smaller, where the wheels are a centimetre off the physics'.

<out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference'; keep it out
of the repository while the source is in it. With a sheets folder, the seams are drawn there over maps of the
source, their measured points numbered. Then check the result with blender/cast_check.py and render it with
blender/cast_review.py.

To move a seam, change its points here and build again: both panels along it follow.

With --game the car is also saved as henry1800.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import convex_hull_2d

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from cast import (CHUNKS, Source, box, built, collection, joined, laid, met, panel, reference,  # noqa: E402
                  rested, rod, seam, skinned, solid, sunk, turned)
from patch import frame, inside, load  # noqa: E402
from rim import replace as rim  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in: unrolled round an axis along the car inside the wing, under the bumper's
# upper edge, so that the bumper, which stands proud, does not hide the wing's lower edge. Its 2D is (z, the way
# round the axis from level as an arc at 30 cm).
WING_VIEW = ('wrap', 0.50, -0.10, 0.30)
# The view the bonnet is seen in: from the front and above, 45 degrees down, which takes its top and the roll its
# front ends in, down to the grille. Its 2D is (-x on the car's left, up the tipped plane: 0.707 (y - z)).
BONNET_VIEW = ('tilt', 45, -90)
# The view the car's front face is seen in: unrolled round the front corner, the guide 6 to 14 cm inside the face
# (it bows 7 cm across the car). Along the front face its first coordinate is the car's x; the corner is 0.56 to
# 0.748, and behind it z = 2.318 - the coordinate.
NOSE_VIEW = ('round', 0.56, 1.69, 0.12, 1)
# The view the panel under the front bumper is seen in: it turns in under the car round the corner, up to 10 cm
# inside the face over it, so its guide lies deeper and turns wider.
VALANCE_VIEW = ('round', 0.30, 1.58, 0.24, 1)
# The same round the rear corner: behind the corner (0.58 to 0.768) z = the coordinate - 2.688.
TAIL_VIEW = ('round', 0.58, 2.04, 0.12, -1)
# The views the bumpers are seen in: unrolled round the corner as the faces behind them are, with the guide 5 to
# 7 cm inside each bumper's face all the way. Behind the front one's corner (0.60 to 0.757) z = 2.407 - the
# coordinate; behind the rear one's z = the coordinate - 2.747.
FRONT_BUMPER_VIEW = ('round', 0.60, 1.75, 0.10, 1)
REAR_BUMPER_VIEW = ('round', 0.60, 2.09, 0.10, -1)
# The view the panel under the rear bumper is seen in, as the one under the front bumper: it runs round the corner
# and on along the rear wing's lower edge, where the wing rolls in under the car.
APRON_VIEW = ('round', 0.40, 1.98, 0.20, -1)
# The view the windscreen is seen in: from the front and above, 45 degrees down. Its 2D is (-x on the car's left,
# up the tipped plane: 0.707 (y - z)).
SCREEN_VIEW = ('tilt', 45, -90)
# The view the boot lid is seen in: from behind and above, 45 degrees down, which takes its top and the face that
# folds down the rear panel to the tail lamps. Its 2D is (x, up the tipped plane: 0.707 (y + z)).
LID_VIEW = ('tilt', 45, 90)
# The view the rear wings are seen in: the side view tipped 40 degrees up, which takes the flank with the arch's
# extension, the window's frame, the C-pillar and the shoulder with the strip of the deck beside the boot lid.
# Its 2D is (z, up the tipped plane: 0.766 y - 0.643 x).
QUARTER_VIEW = ('tilt', 40)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). A seam runs on a little past the seams it meets, so that
# they cross, but not off the surface it lies on: its height is taken from the source at every point.
MEASURED = {
    # The door's front shut line up the flank, from below the door's lower edge to the shoulder: a step of a
    # tenth of a millimetre, read off a map of the side at half a millimetre a pixel. PLACED below y = -0.21:
    # the line ends on the door's lower edge, and is run on straight down to the body's lower edge as the line
    # between the wing and the sill, which the source does not show.
    'door_front_flank': ('side', [(0.604, -0.275), (0.605, -0.24), (0.606, -0.20), (0.611, -0.15), (0.614, -0.075),
                                  (0.6175, 0.0), (0.621, 0.075), (0.6225, 0.15), (0.619, 0.22), (0.615, 0.255),
                                  (0.6075, 0.30), (0.597, 0.34)]),
    # The same line on over the shoulder, seen from above, to the foot of the A-pillar, where it meets the
    # bonnet's side line run back: the wing, the door, the cowl and the pillar meet there. The two are put
    # together into the seam 'door_front' below.
    'door_front_top': ('top', [(0.726, 0.585), (0.71, 0.571), (0.693, 0.557), (0.68, 0.541), (0.672, 0.531)]),
    # The wing's rear upper edge: a short line across its top from the door's shut line in to the bonnet's side
    # line, 3 cm ahead of the point at the pillar's foot, so that the wing does not end in a spike there (the two
    # lines meet at 45 degrees). PLACED, not measured.
    'pillar_foot': ('top', [(0.712, 0.552), (0.70, 0.563), (0.68, 0.585), (0.668, 0.598)]),
    # The door's rear shut line, the same way: up the flank and on up the middle of the B-pillar (a groove
    # between the door's frame and the body's half of the pillar, read off the same map). PLACED below
    # y = -0.21, as the front one.
    'door_rear': ('side', [(-0.556, -0.275), (-0.5565, -0.195), (-0.5575, -0.10), (-0.554, 0.0), (-0.545, 0.15),
                           (-0.5385, 0.25), (-0.5325, 0.30), (-0.52, 0.375), (-0.505, 0.42), (-0.505, 0.447),
                           (-0.515, 0.52), (-0.53, 0.62), (-0.545, 0.72), (-0.557, 0.80), (-0.564, 0.845),
                           (-0.566, 0.862)]),
    # The door's lower edge: a groove 0.3 to 2 mm deep (blender/cast_follow.py), run on at its front end. Behind
    # the door it is PLACED: run on level to the rear arch as the sill's upper edge under the rear wing, where
    # the source shows no line.
    'sill': ('side', [(-0.90, -0.208), (-0.62, -0.208), (-0.5, -0.208), (-0.4, -0.206), (-0.3, -0.2055),
                      (-0.2, -0.206), (-0.1, -0.207), (0.0, -0.206), (0.1, -0.207), (0.2, -0.207), (0.3, -0.206),
                      (0.4, -0.2065), (0.5, -0.205), (0.6, -0.2045), (0.66, -0.2045)]),
    # The upper brink of the rail along the roof's edge (the drip rail, which stands a centimetre out of the
    # door's frame): where the flank's width falls fastest going up. The door and the rear wing end on it and
    # the roof starts from it. Over the door it is measured from the side, from the A-pillar back.
    'gutter_door': ('side', [(0.14, 0.826), (0.10, 0.832), (0.06, 0.838), (0.0, 0.8465), (-0.10, 0.8545),
                             (-0.20, 0.858), (-0.30, 0.860), (-0.50, 0.8605), (-0.65, 0.858), (-0.70, 0.8545)]),
    # The same brink on back over the rear side window and down the C-pillar to its foot on the deck, seen from
    # above (where the height falls fastest going outwards). The two are put together into 'gutter' below.
    'gutter_c': ('top', [(0.568, -0.75), (0.568, -0.80), (0.5695, -0.85), (0.5775, -0.90), (0.585, -0.95),
                         (0.5935, -1.0), (0.603, -1.05), (0.612, -1.10), (0.6255, -1.15), (0.636, -1.20),
                         (0.647, -1.25), (0.662, -1.30), (0.6805, -1.35), (0.7022, -1.42)]),
    # The same rail down the A-pillar, its front brink: the door's frame ends on it. Read off sections along
    # the car at four heights, between which it is straight.
    'pillar_rail': ('side', [(0.085, 0.865), (0.111, 0.84), (0.154, 0.80), (0.261, 0.70), (0.368, 0.60),
                             (0.475, 0.50), (0.528, 0.45), (0.555, 0.425), (0.577, 0.405)]),
    # The belt: the line just under the side windows where the door's and the rear wing's skin ends and the
    # frame round the window begins. PLACED, not measured, and no seam: the frames are cast as even sheets of
    # their own (the source's are a centimetre of strips, steps and a rail, which cast as they are came out
    # crumpled), in the same parts as the skins. Behind the rear side window's point the rear wing's turns up
    # to the rail on the C-pillar: an even sheet run on over the shoulder behind that left the skin by
    # centimetres.
    'belt_door': ('side', [(0.60, 0.415), (0.45, 0.428), (0.30, 0.436), (-0.10, 0.438), (-0.56, 0.438)]),
    'belt_wing': ('side', [(-0.47, 0.438), (-0.90, 0.441), (-1.30, 0.445), (-1.345, 0.452), (-1.40, 0.505)]),
    # The bonnet's side shut line, seen from above: a groove 0.3 to 0.5 mm deep between z = 0.9 and 1.4. PLACED
    # behind z = 0.9, where it is run straight back to the foot of the A-pillar, and ahead of z = 1.42, where the
    # source's groove fades: there it runs in to end a fifth of the head lamp's width inside the lamp's outer
    # edge (x = 0.575), as on the car in the photographs (said 2026-12-03).
    'bonnet_side': ('top', [(0.682, 0.50), (0.681, 0.56), (0.680, 0.65), (0.679, 0.78), (0.678, 0.90),
                            (0.672, 1.0), (0.6695, 1.1), (0.6675, 1.2), (0.665, 1.3), (0.659, 1.372),
                            (0.6555, 1.42), (0.645, 1.468), (0.634, 1.516), (0.622, 1.564), (0.610, 1.612),
                            (0.597, 1.66), (0.585, 1.71), (0.576, 1.755), (0.5745, 1.778)]),
    # The bonnet's rear edge, seen from above: a groove half a millimetre deep at x = 0.34 that fades outwards.
    # PLACED inside x = 0.34 (the wipers' boxes lie over it) and outside x = 0.62.
    'bonnet_rear': ('top', [(-0.02, 0.779), (0.02, 0.779), (0.20, 0.779), (0.34, 0.7775), (0.42, 0.7715),
                            (0.46, 0.763), (0.511, 0.7456), (0.56, 0.738), (0.613, 0.732), (0.66, 0.727),
                            (0.70, 0.724)]),
    # The inner edge of the roll the bonnet's and the wings' tops end in at the front (the nose slopes down to
    # the grille's upper edge at y = 0.25 and rolls over there), read off a map from above at half a millimetre
    # a pixel, and on round the corner. The bonnet is cast across it, in one piece down to the grille; outside
    # the bonnet's side line it is where the wing's piece seen from the side and its piece seen from the front
    # meet.
    'bonnet_front': ('top', [(-0.02, 1.808), (0.02, 1.808), (0.14, 1.806), (0.30, 1.805), (0.42, 1.803),
                             (0.46, 1.798), (0.50, 1.783), (0.56, 1.771), (0.60, 1.760), (0.64, 1.718),
                             (0.66, 1.695), (0.675, 1.668), (0.685, 1.635), (0.692, 1.59)]),
    # Where the front wing's piece seen from the side ends on the front corner: straight down the corner, half
    # the way round it, to the bumper. PLACED, not measured: no seam, the wing turns the corner in one piece.
    'corner_front': (NOSE_VIEW, [(0.66, 0.30), (0.66, 0.20), (0.66, 0.10), (0.66, -0.02)]),
    # The front bumper: 7 mm over the brink of its upper edge, and 4 mm behind its end on the flank (where the
    # height falls fastest, blender/cast_follow.py).
    'front_bumper_top': (NOSE_VIEW, [(-0.02, 0.012), (0.30, 0.012), (0.56, 0.012), (0.66, 0.012), (0.72, 0.010)]),
    'front_bumper_end': (NOSE_VIEW, [(0.7045, 0.03), (0.7045, -0.03), (0.7045, -0.12)]),
    # The wing's lower edge ahead of the wheel, from the bumper's end down to the foot of the arch's lip. PLACED,
    # not measured: under this line the body turns in under the car, as the panel under the bumper does, and is
    # that panel's. The source has no seam there.
    'wing_chin': ('side', [(1.628, -0.093), (1.6135, -0.105), (1.58, -0.14), (1.547, -0.186)]),
    # The sill's lower edge, 4 mm above the body's (PLACED, the same way), from arch to arch.
    'sill_low': ('side', [(0.797, -0.261), (-0.865, -0.261)]),
    # The windscreen's glass seen from above: its upper edge from the middle out (a groove), its side down the
    # A-pillar and its lower edge (the rear side of the wide groove at its foot, read off a map; the wipers lie
    # over it inside x = 0.3).
    'screen_upper': ('top', [(-0.02, 0.261), (0.06, 0.261), (0.14, 0.2595), (0.22, 0.2565), (0.30, 0.249),
                             (0.38, 0.2375), (0.46, 0.219), (0.50, 0.2035), (0.54, 0.176), (0.56, 0.155)]),
    'screen_side': ('top', [(0.548, 0.15), (0.5605, 0.20), (0.566, 0.24), (0.5835, 0.28), (0.585, 0.32),
                            (0.598, 0.36), (0.6165, 0.40), (0.626, 0.44), (0.644, 0.48), (0.6465, 0.52),
                            (0.655, 0.56), (0.656, 0.60)]),
    'screen_lower': ('top', [(-0.02, 0.655), (0.30, 0.655), (0.498, 0.654), (0.56, 0.636), (0.60, 0.619),
                             (0.63, 0.598), (0.66, 0.572), (0.68, 0.552)]),
    # The rear screen's glass seen from above, the same way: its upper edge, its side and its lower edge
    # (grooves, blender/cast_follow.py; the corners between them are read off a map).
    'backlight_upper': ('top', [(-0.02, -1.165), (0.06, -1.168), (0.14, -1.1675), (0.22, -1.1635),
                                (0.30, -1.1595), (0.38, -1.1535), (0.42, -1.1455), (0.47, -1.147),
                                (0.51, -1.158), (0.56, -1.185)]),
    'backlight_side': ('top', [(0.54, -1.14), (0.548, -1.18), (0.556, -1.22), (0.5645, -1.26), (0.572, -1.30),
                               (0.583, -1.34), (0.589, -1.38), (0.599, -1.42), (0.601, -1.46), (0.6025, -1.50),
                               (0.603, -1.54)]),
    'backlight_lower': ('top', [(-0.02, -1.545), (0.10, -1.54), (0.22, -1.5365), (0.34, -1.5315),
                                (0.46, -1.5285), (0.54, -1.524), (0.63, -1.508)]),
    # The foot of the C-pillar, in two lines from the end of the roof's rail on the deck: 'c_foot' in across
    # the pillar's foot to the rear screen's lower corner, and 'c_shoulder' back to the boot lid's front
    # corner. PLACED, not measured: the pillar runs into the deck and the rear wing without a line.
    'c_foot': ('top', [(0.72, -1.371), (0.65, -1.456), (0.6028, -1.513), (0.594, -1.524)]),
    'c_shoulder': ('top', [(0.703, -1.38), (0.664, -1.57)]),
    # The boot lid: its front edge (a groove 0.2 to 0.5 mm deep, 3 cm behind the rear screen) and its side shut
    # line (0.1 to 0.5 mm deep, fainter towards the rear), seen from above. The lid folds down the rear panel to
    # the tail lamps' upper edge, as on the car in the photographs, where the lock and the badges are on that
    # face (said 2026-12-03): the source shows no line there, so 'lid_side_rear', its side edge down the rear
    # panel, and 'lamp_line', its lower edge 1 cm over the lamps, are PLACED. 'lid_rear' is the roll at the
    # deck's rear edge, where the surface leans 45 degrees: outside the lid's side line it runs on round the
    # corner as the line between the rear wing and the rear panel's upper end.
    'lid_front': ('top', [(-0.02, -1.5725), (0.10, -1.5725), (0.22, -1.5705), (0.34, -1.5715), (0.40, -1.5705),
                          (0.46, -1.5655), (0.52, -1.5575), (0.60, -1.552), (0.69, -1.546)]),
    'lid_side': ('top', [(0.668, -1.52), (0.667, -1.555), (0.6665, -1.62), (0.6675, -1.67), (0.665, -1.72),
                         (0.659, -1.77), (0.648, -1.82), (0.645, -1.87), (0.6455, -1.97), (0.641, -2.02),
                         (0.632, -2.07), (0.628, -2.11)]),
    'lid_rear': ('top', [(-0.02, -2.096), (0.30, -2.096), (0.56, -2.094), (0.60, -2.083), (0.628, -2.058),
                         (0.655, -2.025), (0.675, -1.985), (0.685, -1.94)]),
    # The foot of the A-pillar, from the windscreen's lower corner out to the door's upper front corner, where
    # the rail down the pillar ends. PLACED, not measured: the source has no line between the cowl and the pillar.
    'pillar_low': ('top', [(0.643, 0.594), (0.6554, 0.576), (0.68, 0.541), (0.69, 0.527)]),
    # The tail lamp, which stands 15 mm proud on the corner: its upper and lower edges, its inner end and its
    # outer end round the corner (where the height rises and falls fastest, blender/cast_follow.py).
    'tail_lamp_top': (TAIL_VIEW, [(0.43, 0.2305), (0.47, 0.2305), (0.62, 0.2305), (0.66, 0.2285)]),
    'tail_lamp_low': (TAIL_VIEW, [(0.43, 0.104), (0.62, 0.104), (0.66, 0.104)]),
    'tail_lamp_inner': (TAIL_VIEW, [(0.447, 0.25), (0.447, 0.09)]),
    'tail_lamp_outer': (TAIL_VIEW, [(0.644, 0.25), (0.644, 0.09)]),
    'lid_side_rear': ('rear', [(0.630, 0.415), (0.630, 0.385), (0.630, 0.33), (0.630, 0.225)]),
    'lamp_line': (TAIL_VIEW, [(-0.02, 0.240), (0.30, 0.240), (0.60, 0.240), (0.64, 0.240)]),
    # Where the rear wing ends on the rear corner: straight down the corner, 16 mm outside the tail lamp's outer
    # end. PLACED, not measured: no seam, the wing turns the corner in one piece.
    'corner_rear': (TAIL_VIEW, [(0.66, 0.42), (0.66, 0.30), (0.66, 0.10), (0.66, 0.02)]),
    # The rear bumper: 7 mm over the brink of its upper edge and 4 mm behind its end on the flank.
    'rear_bumper_top': (TAIL_VIEW, [(-0.02, 0.047), (0.30, 0.047), (0.62, 0.047), (0.70, 0.047), (0.76, 0.047)]),
    'rear_bumper_end': (TAIL_VIEW, [(0.728, 0.07), (0.728, 0.0), (0.728, -0.15)]),
    # The rear wing's lower edge behind the wheel. PLACED, not measured: it lies where the wing starts to roll
    # in under the car, 3 to 5 cm above the edge seen from the side.
    'quarter_low': ('side', [(-1.99, -0.13), (-1.90, -0.15), (-1.75, -0.17), (-1.62, -0.19), (-1.586, -0.205)]),
    'arch_rear': ('side', [(-0.873, -0.231), (-0.879, -0.180), (-0.886, -0.131), (-0.902, -0.085),
                           (-0.923, -0.041), (-0.951, -0.003), (-0.982, 0.032), (-1.018, 0.061), (-1.059, 0.081),
                           (-1.100, 0.096), (-1.142, 0.106), (-1.183, 0.112), (-1.224, 0.116), (-1.266, 0.114),
                           (-1.307, 0.109), (-1.348, 0.101), (-1.389, 0.087), (-1.430, 0.070), (-1.469, 0.046),
                           (-1.504, 0.016), (-1.537, -0.020), (-1.549, -0.066), (-1.562, -0.111),
                           (-1.574, -0.156), (-1.586, -0.205)]),
    # The rear side window, all round: the edge of the opening, as the door's. Its front edge is straight down
    # the B-pillar, and its pointed rear end is squared off 5 mm behind the point.
    'rear_glass': ('side', [(-0.533, 0.447), (-0.63, 0.445), (-0.718, 0.4477), (-1.148, 0.4491), (-1.2722, 0.4536),
                            (-1.3006, 0.4555), (-1.327, 0.457), (-1.327, 0.474), (-1.3166, 0.481), (-1.1528, 0.5899),
                            (-1.0021, 0.6868), (-0.9405, 0.7249), (-0.848, 0.7748), (-0.8329, 0.7788),
                            (-0.7847, 0.7822), (-0.6681, 0.795), (-0.5971, 0.7969), (-0.5854, 0.795),
                            (-0.559, 0.62), (-0.533, 0.447)], True),
    # The front face under the bonnet: the upper edge of the grille and of the panels round the head lamps
    # (4 mm over where the face steps in under the bonnet's roll), the grille's side against those panels, the
    # bonnet's side line run on down the roll to that upper edge, and the wing's front edge down the face
    # outside the lamp. The last two are PLACED: the source's nose rolls down and turns the corner without a seam.
    'face_top': (NOSE_VIEW, [(-0.02, 0.215), (0.30, 0.215), (0.64, 0.215)]),
    'grille_side': (NOSE_VIEW, [(0.44, 0.24), (0.44, 0.10), (0.44, -0.01)]),
    'bonnet_corner': (NOSE_VIEW, [(0.575, 0.30), (0.575, 0.25), (0.575, 0.20)]),
    'wing_front': (NOSE_VIEW, [(0.615, 0.235), (0.615, 0.19), (0.615, -0.01)]),
    # The head lamp: a circle of 75 mm round (0.530, 0.102), and its lens inside a ring 13 mm wide. The middle is
    # read off sections across the dish the source has there, which is only 113 mm wide and 125 mm high and has
    # no rim of its own: the lamp is made as large as the panel takes, after the photographs of the car, where
    # the lamps fill the grille's ends (the car's earlier model had them so too).
    'headlamp': (NOSE_VIEW, [(0.605, 0.102), (0.6005, 0.1277), (0.5875, 0.1502),
                              (0.5675, 0.167), (0.543, 0.1759), (0.517, 0.1759),
                              (0.4925, 0.167), (0.4725, 0.1502), (0.4595, 0.1277),
                              (0.455, 0.102), (0.4595, 0.0763), (0.4725, 0.0538),
                              (0.4925, 0.037), (0.517, 0.0281), (0.543, 0.0281),
                              (0.5675, 0.037), (0.5875, 0.0538), (0.6005, 0.0763),
                              (0.605, 0.102)], True),
    'headlamp_lens': (NOSE_VIEW, [(0.592, 0.102), (0.5883, 0.1232), (0.5775, 0.1419),
                                   (0.561, 0.1557), (0.5408, 0.1631), (0.5192, 0.1631),
                                   (0.499, 0.1557), (0.4825, 0.1419), (0.4717, 0.1232),
                                   (0.468, 0.102), (0.4717, 0.0808), (0.4825, 0.0621),
                                   (0.499, 0.0483), (0.5192, 0.0409), (0.5408, 0.0409),
                                   (0.561, 0.0483), (0.5775, 0.0621), (0.5883, 0.0808),
                                   (0.592, 0.102)], True),
    # The lamp on the wing's flank ahead of the wheel, all round: it stands 6 mm proud.
    'side_lens': ('side', [(1.52, 0.125), (1.52, 0.15), (1.53, 0.158), (1.625, 0.158), (1.637, 0.15),
                           (1.637, 0.105), (1.627, 0.097), (1.53, 0.097), (1.52, 0.105), (1.52, 0.125)], True),
    # The panel under the front bumper: its upper edge, hidden behind the bumper 5 mm under the bumper's lower
    # edge, the foot of the arch's lip, which turns in under the car, and its lower edge 5 mm above the body's
    # (where the height rises fastest, blender/cast_follow.py).
    'valance_top': (VALANCE_VIEW, [(-0.02, -0.093), (0.30, -0.093), (0.50, -0.093), (0.58, -0.093)]),
    'arch_chin': ('side', [(1.547, -0.186), (1.570, -0.215), (1.590, -0.246)]),
    'valance_low': (VALANCE_VIEW, [(-0.02, -0.2675), (0.30, -0.2675), (0.38, -0.262), (0.50, -0.2615),
                                   (0.56, -0.261)]),
    # The front bumper's face in its own view: 8 mm under the brink of its top, 5 mm over its lower edge, and its
    # end on the flank.
    'fb_brink': (FRONT_BUMPER_VIEW, [(-0.02, -0.003), (0.44, -0.003), (0.74, -0.004), (0.80, -0.008)]),
    'fb_low': (FRONT_BUMPER_VIEW, [(-0.02, -0.082), (0.44, -0.082), (0.68, -0.082), (0.74, -0.079), (0.80, -0.068)]),
    'fb_end': (FRONT_BUMPER_VIEW, [(0.786, 0.02), (0.786, -0.04), (0.786, -0.10)]),
    # The rear bumper's, the same way.
    'rb_brink': (REAR_BUMPER_VIEW, [(-0.02, 0.0315), (0.30, 0.0315), (0.74, 0.031), (0.80, 0.020)]),
    'rb_low': (REAR_BUMPER_VIEW, [(-0.02, -0.054), (0.30, -0.054), (0.68, -0.056), (0.74, -0.052), (0.80, -0.038)]),
    'rb_end': (REAR_BUMPER_VIEW, [(0.779, 0.06), (0.779, 0.0), (0.779, -0.08)]),
    # The panel under the rear bumper: its upper edge behind the bumper, and its lower edge 5 mm above the body's,
    # round the corner and on forwards under the rear wing to the arch (PLACED ahead of 0.70, which is
    # z = -1.80).
    'apron_top': (APRON_VIEW, [(-0.02, -0.066), (0.30, -0.066), (0.56, -0.066), (0.66, -0.066)]),
    'apron_low': (APRON_VIEW, [(-0.02, -0.1705), (0.50, -0.172), (0.54, -0.183), (0.62, -0.191), (0.70, -0.1955),
                               (0.80, -0.205), (0.905, -0.218)]),
    # The arches' openings: the crest of the lip each wing ends on, from the front over the wheel and down to the
    # sill (blender/cast_wheel.py). Not run on: a point past the lip's end lies in the opening.
    # The door's window and the quarter-light ahead of it, each all round: the edge of the opening, which stands
    # open on the source (where it has no surface, seen from the side). The window's rear edge is straight down
    # the B-pillar (a seat shows through there), the quarter-light's front lower corner is hidden by the mirror
    # and closed along its slanted edge run on, and its two sharp corners are cut off a centimetre in.
    'door_glass': ('side', [(-0.478, 0.447), (-0.36, 0.445), (-0.117, 0.4453), (0.1285, 0.4495), (0.1145, 0.5987),
                            (0.1104, 0.6227), (0.1028, 0.7096), (0.0947, 0.7588), (0.0919, 0.7666),
                            (0.0727, 0.7747), (0.0181, 0.7828), (-0.0336, 0.7881), (-0.1305, 0.7924),
                            (-0.2232, 0.7987), (-0.4493, 0.8006), (-0.5184, 0.8007), (-0.5247, 0.793),
                            (-0.501, 0.62), (-0.478, 0.447)], True),
    'quarter_light': ('side', [(0.157, 0.4495), (0.30, 0.4495), (0.415, 0.4495), (0.418, 0.462),
                               (0.3065, 0.5667), (0.2289, 0.643), (0.1743, 0.6942), (0.1448, 0.72),
                               (0.1295, 0.72), (0.1475, 0.5667), (0.157, 0.4495)], True),
    'arch_front': ('side', [(1.547, -0.186), (1.530, -0.134), (1.514, -0.085), (1.493, -0.038),
                            (1.467, 0.005), (1.435, 0.043), (1.395, 0.073), (1.353, 0.098), (1.308, 0.114),
                            (1.263, 0.126), (1.218, 0.131), (1.173, 0.132), (1.129, 0.129), (1.085, 0.122),
                            (1.042, 0.111), (1.001, 0.094), (0.961, 0.072), (0.924, 0.045), (0.892, 0.011),
                            (0.864, -0.027), (0.842, -0.069), (0.827, -0.114), (0.815, -0.161), (0.802, -0.211)]),
}
# What a panel's surface is carried on under, as outlines: parts of their own later.
WITHOUT = {
    # The indicator repeater on the wing, and the lamp on its flank ahead of the wheel.
    'repeater': ('side', [(0.685, 0.115), (0.735, 0.115), (0.735, 0.165), (0.685, 0.165), (0.685, 0.115)]),
    'side_lamp': ('side', [(1.50, 0.08), (1.655, 0.08), (1.655, 0.175), (1.50, 0.175), (1.50, 0.08)]),
    # The door's handle and the mirror on the door's shoulder.
    'handle': ('side', [(-0.50, 0.30), (-0.28, 0.30), (-0.28, 0.375), (-0.50, 0.375), (-0.50, 0.30)]),
    'mirror': ('side', [(0.24, 0.335), (0.44, 0.335), (0.44, 0.56), (0.24, 0.56), (0.24, 0.335)]),
    # The filler flap on the left rear wing (the right one has none).
    'filler': ('side', [(-1.79, 0.10), (-1.59, 0.10), (-1.59, 0.24), (-1.79, 0.24), (-1.79, 0.10)]),
    # The wipers with their boxes, seen from above: on the cowl and up the windscreen.
    'wipers': ('top', [(-0.02, 0.50), (0.56, 0.50), (0.56, 0.80), (-0.02, 0.80), (-0.02, 0.50)]),
    # The boot's handle on the rear panel, left of the middle only.
    'lock': (TAIL_VIEW, [(0.30, 0.195), (0.44, 0.195), (0.44, 0.25), (0.30, 0.25), (0.30, 0.195)]),
    # What is left of the auxiliary lamps on the grille (blender/henry1800/bare_source.py), and of their bracket
    # under the bumper; and the number plate, a part of its own.
    'lamp_stub': (NOSE_VIEW, [(0.17, 0.03), (0.45, 0.03), (0.45, 0.24), (0.17, 0.24), (0.17, 0.03)]),
    # The same in the bonnet's view: where the upper lamps stood against the roll at the bonnet's front, which is
    # crumpled there.
    'lamp_scar': (BONNET_VIEW, [(-0.44, -1.16), (-0.18, -1.16), (-0.18, -1.085), (-0.44, -1.085), (-0.44, -1.16)]),
    'bracket': (VALANCE_VIEW, [(0.27, -0.15), (0.39, -0.15), (0.39, -0.085), (0.27, -0.085), (0.27, -0.15)]),
    'plate': (VALANCE_VIEW, [(-0.02, -0.25), (0.14, -0.25), (0.14, -0.085), (-0.02, -0.085), (-0.02, -0.25)]),
    # The spoiler on the boot lid's rear edge, seen from above: a part of its own (the part `wing`).
    'spoiler': ('top', [(-0.02, -2.00), (0.60, -2.00), (0.60, -2.16), (-0.02, -2.16), (-0.02, -2.00)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.
bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
SEAM = 0.001  # a seam's points follow it within a millimetre: each is triangles in two panels' rolled edges
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2, tolerance=SEAM) for name, line in MEASURED.items()}
seams.update({name: seam(source, view, points, corners=True, tolerance=SEAM) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
# The door's front shut line is one line in space, measured in the two views that see it: up the flank from the
# side and over the shoulder from above.
seams['door_front'] = np.vstack([seams['door_front_flank'], seams['door_front_top']])
# So is the brink of the rail along the roof's edge: over the door from the side, down the C-pillar from above.
# Seen from above a ray on the brink itself falls past the rail and through the open side window, so that piece
# takes its height 8 mm inside the brink, on the rail's top.
inside_brink = seam(source, 'top', [(x - 0.008, z) for x, z in MEASURED['gutter_c'][1]], tolerance=SEAM)
seams['gutter'] = np.vstack([seams['gutter_door'], inside_brink + [0.008, 0, 0]])


def framed(points):
    """A window's outline as a line in space on its frame: its points as measured from the side, each at the
    height the source has 12 mm outside the opening. On the opening's own edge a ray falls through the window,
    and a line lifted there lies inside the car, which shows in every other view."""
    ring = np.asarray(points, float)
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(ring, axis=0), axis=1))])
    ring = np.column_stack([np.interp(np.arange(0, d[-1], 0.01), d, ring[:, k]) for k in range(2)])
    out = ring - ring.mean(axis=0)
    h = source.mean_height('side', ring + 0.012 * out / np.linalg.norm(out, axis=1)[:, None])
    ok = ~np.isnan(h)
    ok[ok] = h[ok] > np.median(h[ok]) - 0.12  # not what shows through the opening
    terms = np.column_stack([np.ones(len(ring)), ring])
    for _ in range(4):  # and not a mirror or a rail that stands out of the frame: those take the frame's plane
        plane = np.linalg.lstsq(terms[ok], h[ok], rcond=None)[0]
        ok &= np.abs(terms @ plane - np.nan_to_num(h, nan=9)) < 0.012
    even = np.where(ok, h, terms @ plane)
    k = np.exp(-0.5 * (np.arange(-6, 7) / 2)**2)
    even = np.convolve(np.pad(even, 6, mode='wrap'), k / k.sum(), mode='valid')
    return frame('side', 1)[0](np.vstack([ring, ring[:1]]), np.append(even, even[0]))


class Pane:
    """A source with glass in a window that stands open: seen in `view`, the height is a plane fitted to the
    window's outline on its frame (framed(), above), `sunk` under it."""

    def __init__(self, source, line, sunk=0.008, view='side'):
        self.source, self.sunk, self.view = source, sunk, view
        at, h = frame(view, 1)[1](line)
        self.plane = np.linalg.lstsq(np.column_stack([np.ones(len(at)), at]), h, rcond=None)[0]
        off = np.abs(np.column_stack([np.ones(len(at)), at]) @ self.plane - h).max()
        print(f'a pane: a plane through {len(at)} points of its frame, within {off * 1000:.1f} mm')

    def glazed(self, view, uv, h):
        return np.column_stack([np.ones(len(uv)), uv]) @ self.plane - self.sunk if view == self.view else h

    def mean_height(self, view, uv, side=1):
        return self.glazed(view, np.asarray(uv, float), self.source.mean_height(view, uv, side))

    def height(self, view, uv, side=1):
        return self.glazed(view, np.asarray(uv, float), self.source.height(view, uv, side))

    def __getattr__(self, name):
        return getattr(self.source, name)


class Carried:
    """A source carried on straight under a part that stands on it: in `view`, inside the field (the first
    coordinate's size up to field[1], the second between field[2] and field[3]) the height is the one at the
    second coordinate `at`, run on at the slope between `before` and `at`. The boot lid and the panel under it
    are cast from it where the spoiler lies over their edges."""

    def __init__(self, source, view, field, at, before):
        self.source, self.view, self.field, self.at, self.before = source, view, field, at, before

    def carried(self, view, uv, read, side):
        uv = np.asarray(uv, float)
        h = np.array(read(view, uv, side), float)
        if view == self.view and len(uv):
            lo, hi, low, high = self.field
            m = (np.abs(uv[:, 0]) >= lo) & (np.abs(uv[:, 0]) < hi) & (uv[:, 1] > low) & (uv[:, 1] < high)
            if m.any():
                a = read(view, np.column_stack([uv[m, 0], np.full(m.sum(), self.at)]), side)
                b = read(view, np.column_stack([uv[m, 0], np.full(m.sum(), self.before)]), side)
                h[m] = a + (uv[m, 1] - self.at) * (a - b) / (self.at - self.before)
        return h

    def mean_height(self, view, uv, side=1):
        return self.carried(view, uv, self.source.mean_height, side)

    def height(self, view, uv, side=1):
        return self.carried(view, uv, self.source.height, side)

    def __getattr__(self, name):
        return getattr(self.source, name)


class Folded:
    """A source whose boot lid runs on under the spoiler, in the lid's view: inside the field (|x| under field[0],
    the second coordinate between field[1] and field[2]) the height is the lower of two planes carried on into
    it, the deck's from ahead of the spoiler (`deck`: the rows it is read at) and the rear face's from under it
    (`face`). The spoiler lies on the lid's rear edge and hangs down its rear face."""

    def __init__(self, source, view, field, deck, face):
        self.source, self.view, self.field, self.deck, self.face = source, view, field, deck, face

    def folded(self, view, uv, read, side):
        uv = np.asarray(uv, float)
        h = np.array(read(view, uv, side), float)
        if view == self.view and len(uv):
            m = (np.abs(uv[:, 0]) < self.field[0]) & (uv[:, 1] > self.field[1]) & (uv[:, 1] < self.field[2])
            if m.any():
                planes = []
                for at, before in (self.deck, self.face):
                    a = read(view, np.column_stack([uv[m, 0], np.full(m.sum(), at)]), side)
                    b = read(view, np.column_stack([uv[m, 0], np.full(m.sum(), before)]), side)
                    planes.append(a + (uv[m, 1] - at) * (a - b) / (at - before))
                h[m] = np.fmin(*planes)
        return h

    def mean_height(self, view, uv, side=1):
        return self.folded(view, uv, self.source.mean_height, side)

    def height(self, view, uv, side=1):
        return self.folded(view, uv, self.source.height, side)

    def __getattr__(self, name):
        return getattr(self.source, name)


class Ruled:
    """A source whose cowl is one even ramp: seen from above, the height at a point is on the straight line from
    the windscreen's glass 15 mm over its foot to the bonnet 25 mm ahead of its rear edge, at the point's x. The
    source's cowl is the wipers' boxes and a crumpled heap between them, with nothing of its own surface left."""

    def __init__(self, source, foot, edge):
        self.source = source
        self.foot, self.edge = (np.asarray(sorted(line), float) for line in (foot, edge))

    def ruled(self, view, uv, read, side):
        if view != 'top':
            return read(view, uv, side)
        uv = np.asarray(uv, float)
        x = np.abs(uv[:, 0])
        low = np.interp(x, self.foot[:, 0], self.foot[:, 1]) - 0.015
        high = np.interp(x, self.edge[:, 0], self.edge[:, 1]) + 0.025
        a = self.source.mean_height('top', np.column_stack([uv[:, 0], low]))
        b = self.source.mean_height('top', np.column_stack([uv[:, 0], high]))
        return a + np.clip((uv[:, 1] - low) / (high - low), -0.3, 1.2) * (b - a)

    def mean_height(self, view, uv, side=1):
        return self.ruled(view, uv, self.source.mean_height, side)

    def height(self, view, uv, side=1):
        return self.ruled(view, uv, self.source.height, side)

    def __getattr__(self, name):
        return getattr(self.source, name)


# The source with the boot lid carried on under the spoiler, seen from above. The lid's rear edge is lifted off
# it, not off the spoiler.
lid = Carried(source, 'top', (0.0, 0.61, -2.20, -1.995), -1.985, -1.945)
seams['lid_rear'] = seam(lid, *MEASURED['lid_rear'][:2], tolerance=SEAM)
# The lid's side edge is one line: its shut line on the deck back to the roll, and on down the rear panel.
seams['lid_edge'] = np.vstack([seams['lid_side'][-seams['lid_side'][:, 1] > -2.045],
                               seams['lid_side_rear'][seams['lid_side_rear'][:, 2] < 0.39]])
# The bonnet's side edge is one line too: its shut line along the wing's top to the roll at the front, and on down
# the roll to the grille's upper edge.
seams['bonnet_edge'] = np.vstack([seams['bonnet_side'][-seams['bonnet_side'][:, 1] < 1.765],
                                  seams['bonnet_corner'][seams['bonnet_corner'][:, 2] < 0.24]])
# The same for the bonnet's rear edge, which the wipers' boxes lie over inside x = 0.36, and for the roof's rear
# edge, which has a bar across it over the rear screen with a lump at each end: both are carried on from the
# clean surface just ahead of them.
hood = Carried(source, 'top', (0.0, 0.36, 0.70, 0.80), 0.805, 0.845)
seams['bonnet_rear'] = seam(hood, *MEASURED['bonnet_rear'][:2], tolerance=SEAM)
hood = Carried(source, BONNET_VIEW, (0.0, 0.36, -0.25, -0.17), -0.255, -0.29)  # the same in the bonnet's own view
top = Carried(source, 'top', (0.0, 0.50, -1.21, -1.02), -1.01, -0.96)
seams['backlight_upper'] = seam(top, *MEASURED['backlight_upper'][:2], tolerance=SEAM)


# The rear wing takes the door's rear shut line from just under the sill's line up: below that the body rolls in
# under the car, and seen from 40 degrees above, as the wing is, the line there folds back over itself.
seams['door_rear_wing'] = seams['door_rear'][seams['door_rear'][:, 2] > -0.216]
# The side windows' outlines lie on their frames (framed(), above).
for glass in ('door_glass', 'quarter_light', 'rear_glass'):
    seams[glass] = framed(MEASURED[glass][1])


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from the front and above: its left half, one part from the middle of its rear edge out to its
# side line, forwards along that, over the roll at its front and down to the grille's upper edge (asked for
# 2026-12-04: cast as a top and a roll it had a slit and a crease between the two).
made = panel(hood, seams, 'body_bonnet', 'paint', BONNET_VIEW,
             ['bonnet_rear', 'bonnet_edge', '-face_top', [(0.0, -1.19), (0.0, -0.20)]], mirror=True,
             without=['lamp_scar'], limit=1000,
             picture=picture('bonnet'))
# A door, seen from the side, in two pieces of one part: its skin from its lower edge up to the belt, cast as the
# source has it, and over it the frame round its windows up to the rail along the roof and the rail down the
# A-pillar, one even sheet (order 2).
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', '=belt_door', '-door_rear'],
              pair=True, without=['handle', 'mirror'], limit=500, picture=picture('door'))
made += panel(source, seams, 'body_door', 'paint', 'side', ['=-belt_door', '-pillar_rail', 'gutter', '-door_rear'],
              pair=True, without=['mirror'], openings=[['door_glass'], ['quarter_light']], order=2, limit=400)
# The source's side windows stand open: each glass is a plane through its frame, 8 mm under it.
for glass in ('door_glass', 'quarter_light'):
    made += panel(Pane(source, seams[glass]), seams, 'body_door', 'glass', 'side', [glass], pair=True,
                  rolled=False, order=1, limit=40)
# A front wing turns from the flank over its shoulder onto the top, where the bonnet's shut line is. It is
# unrolled round an axis inside it. It ends on the lip of the arch's opening, where its edge is rolled 25 mm in.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
              ['door_front', 'pillar_foot', 'bonnet_side', 'bonnet_front', '=corner_front', 'front_bumper_top',
               'front_bumper_end', 'wing_chin',
               ('arch_front', 0.002, 0.025), 'sill_low'], pair=True, without=['repeater', 'side_lamp'],
              limit=900, picture=picture('wing'))
# A sill, seen from the side: from the door's front shut line back under the door and the rear wing to the rear
# arch, from the door's lower edge down to 4 mm above the body's. (Seen as the rear wing is, from 40 degrees
# above, the body's lowest 3 cm are hidden: they roll in under the car.)
made += panel(source, seams, 'body_sill', 'paint', 'side',
              ['sill', '-door_front', 'sill_low', ('arch_rear', 0.002, 0.025)], pair=True, limit=200)
# A rear wing, in two pieces of one part. Its skin, seen from the side and above at once: the flank from the door
# back with the arch's extension, the shoulder with the strip of the deck beside the boot lid, and half the way
# round the rear corner, down to the sill, the bumper and to where it rolls in under the car. And over the belt
# the frame round the side window with the C-pillar's side, up to the rail along the roof and down the pillar,
# seen from the side: one even sheet (order 3), with the window's glass in it.
made += panel(source, seams, 'body_quarter', 'paint', QUARTER_VIEW,
              ['door_rear_wing', '=belt_wing', 'c_shoulder', 'lid_side', 'lid_rear', 'corner_rear', 'rear_bumper_top',
               'rear_bumper_end', 'quarter_low', ('-arch_rear', 0.002, 0.025), 'sill'], pair=True,
              without=['filler'], limit=1000, picture=picture('quarter'))
made += panel(source, seams, 'body_quarter', 'paint', 'side', ['door_rear', 'gutter', '=-belt_wing'], pair=True,
              openings=[['rear_glass']], order=3, limit=400)
made += panel(Pane(source, seams['rear_glass']), seams, 'body_quarter', 'glass', 'side', ['rear_glass'], pair=True,
              rolled=False, order=1, limit=40)
# The windscreen, seen from the front and above: its left half, mirrored. Like every glass it is one even sheet (a
# polynomial of order 3).
made += panel(source, seams, 'body_screen', 'glass', SCREEN_VIEW,
              ['screen_upper', 'screen_side', '-screen_lower', [(0.0, -0.20), (0.0, 0.47)]], mirror=True,
              rolled=False, without=['wipers'], order=3, limit=260)
# The roof with the C-pillars' faces, seen from above: its left half, from the middle of the rear screen's upper
# edge forwards to the windscreen and out to its corner, back along the roof's edge and down the rail on the
# C-pillar to its foot, in across that to the rear screen's lower corner and up its side. Its edges against the
# glass are rolled a centimetre deep in black, as the cowl's and the deck's are: the screens' rubber. Along the
# rail it ends 12 mm inside the rail's brink, where it still looks upwards, with its edge rolled down to the
# doors' and the rear wings' frames. The A-pillars are not in it: seen from above they stand on edge (see the
# pillars, below).
made += panel(top, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.20), (0.0, 0.30)], '~screen_upper', ('gutter', 0.012, 0.016), 'c_foot', '~-backlight_side',
               '~-backlight_upper'], mirror=True, tolerance=0.002, limit=1500,
              picture=picture('roof'))
# The rear screen, seen from above.
made += panel(source, seams, 'body_backlight', 'glass', 'top',
              ['backlight_upper', 'backlight_side', '-backlight_lower', [(0.0, -1.60), (0.0, -1.12)]], mirror=True,
              rolled=False, order=3, limit=200)
# The cowl between the bonnet and the windscreen, seen from above: its left half, out to the bonnet's side line
# and back to the foot of the A-pillar. One even ramp (Ruled, above).
made += panel(Ruled(source, MEASURED['screen_lower'][1], MEASURED['bonnet_rear'][1]), seams, 'body_cowl', 'paint', 'top',
              ['bonnet_rear', '-bonnet_side', '-pillar_foot', 'door_front', '-pillar_low', '~-screen_lower',
               [(0.0, 0.62), (0.0, 0.82)]], mirror=True, limit=200, picture=picture('cowl'))
# The strip of the deck between the rear screen and the boot lid, out to the C-pillars' feet, seen from above.
made += panel(source, seams, 'body_deck', 'paint', 'top',
              [[(0.0, -1.60), (0.0, -1.51)], '~backlight_lower', '-c_foot', 'c_shoulder', '-lid_front'], mirror=True,
              limit=200, picture=picture('deck'))
# The boot lid, seen from behind and above: its left half, one part from its front edge on the deck over the roll
# at its rear edge and down the rear panel to the line over the tail lamps. The spoiler lies on the roll and hangs
# down the rear face: under it the lid is the deck and the rear face carried on to where they meet (Folded).
made += panel(Folded(source, LID_VIEW, (0.60, -1.275, -1.095), (-1.09, -1.05), (-1.28, -1.31)), seams, 'body_bootlid',
              'paint', LID_VIEW, ['lid_front', 'lid_edge', '-lamp_line', [(0.0, -1.36), (0.0, -0.74)]], mirror=True,
              limit=600, picture=picture('bootlid'))
# The rear panel under the boot lid, unrolled round the corner: its left half, from the lid's lower edge down to
# the bumper, with a hole for the tail lamp, and outside the lid's side edge up to the roll at the deck's rear
# edge and out to the rear wing's end on the corner.
made += panel(source, seams, 'body_tail', 'paint', TAIL_VIEW,
              ['lamp_line', '-lid_side_rear', 'lid_rear', 'corner_rear', '-rear_bumper_top',
               [(0.0, 0.02), (0.0, 0.26)]], mirror=True, without=['lock'],
              openings=[['tail_lamp_inner', 'tail_lamp_low', '-tail_lamp_outer', '-tail_lamp_top']], limit=400,
              picture=picture('tail'))
# The tail lamp in its hole: one part in three fields, as on the car in the photographs: the reversing lamp
# innermost, a fifth of the lamp, the brake lamp in the middle and the indicator outermost, round the corner,
# nearly half of it. The source's lens is one field: the lines between them are PLACED. Its sides, 15 mm proud of
# the panel, are black.
INNER, OUTER = [(0.487, 0.245), (0.487, 0.09)], [(0.556, 0.245), (0.556, 0.09)]
for colour, round_it in (('reverse', ['~tail_lamp_inner', '~tail_lamp_low', INNER[::-1], '~-tail_lamp_top']),
                         ('tail', [INNER, '~tail_lamp_low', OUTER[::-1], '~-tail_lamp_top']),
                         ('amber', [OUTER, '~tail_lamp_low', '~-tail_lamp_outer', '~-tail_lamp_top'])):
    made += panel(source, seams, 'taillight', colour, TAIL_VIEW, round_it, pair=True, sunk=0.02, joins=False,
                  limit=60)
# The wing's front end, seen from the front: the roll outside the bonnet's side line, and under it the strip down
# the face outside the lamp's panel, round the first half of the corner to where the piece seen from the side
# ends, down to the bumper. A piece of the wing: the line between the two is no seam.
made += panel(source, seams, 'body_wing', 'paint', NOSE_VIEW,
              [('bonnet_front', 0.0, 0.0), '=corner_front', '-front_bumper_top', '-wing_front', '-face_top',
               '-bonnet_corner'], pair=True, limit=160)
# The grille: one flat black field between the panels round the lamps, at the depth of the source's slats (the
# bars come later; slats with gaps between them have no surface to cast), its edges rolled 4 cm back.
made += panel(source, seams, 'body_grille', 'black', NOSE_VIEW,
              [[(0.0, -0.01), (0.0, 0.24)], '~face_top', '~grille_side', '-front_bumper_top'], mirror=True, order=1,
              without=['lamp_stub'], sunk=0.04, joins=False, limit=40)
# The panel round each head lamp, in the same part: flat and black, as on the car in the photographs, with a hole
# for the lamp.
made += panel(source, seams, 'body_grille', 'black', NOSE_VIEW,
              ['face_top', 'wing_front', '-front_bumper_top', '-grille_side'], mirror=True, order=1,
              openings=[['headlamp']], sunk=0.03, joins=False, limit=120)
# The head lamp in its hole: an even lens (order 2) in a chrome ring.
made += panel(source, seams, 'headlight', 'chrome', NOSE_VIEW, ['headlamp'], pair=True, rolled=False, order=2,
              openings=[['headlamp_lens']], sunk=0.004, trim='chrome', joins=False, limit=80)
made += panel(source, seams, 'headlight', 'lamp', NOSE_VIEW, ['headlamp_lens'], pair=True, rolled=False, order=2,
              joins=False, limit=60)
# The lamp on the wing's flank ahead of the wheel: an even amber lens with black sides down to the wing.
made += panel(source, seams, 'sidelamp', 'amber', 'side', ['~side_lens'], pair=True, order=2, sunk=0.012,
              joins=False, limit=40)
# The panel under the front bumper, unrolled round the corner: its left half, from behind the bumper down to the
# body's lower edge and round to the foot of the arch, where it meets the wing along a placed line. Painted.
made += panel(source, seams, 'body_valance', 'paint', VALANCE_VIEW,
              ['valance_top', 'front_bumper_end', 'wing_chin', 'arch_chin', '-valance_low',
               [(0.0, -0.30), (0.0, -0.07)]], mirror=True, without=['bracket', 'plate'], joins=False, limit=400,
              picture=picture('valance'))
# The panel under the rear bumper, the same way: from behind the bumper down to the body's lower edge, round the
# corner and forwards under the rear wing, which it meets where the wing starts to roll in, to the arch.
made += panel(source, seams, 'body_apron', 'paint', APRON_VIEW,
              ['apron_top', 'rear_bumper_end', 'quarter_low', '-apron_low', [(0.0, -0.20), (0.0, -0.05)]],
              mirror=True, joins=False, limit=400, picture=picture('apron'))
# The bumpers' faces, each unrolled round its corners: its left half, one section swept from the car's middle
# round the corner to its end on the flank, from the front edge of the bumper's top down. A bumper stands proud
# of the panels round it, so it is not brought together with them (joins=False). The front bumper is in two
# halves with a gap between them, as on the car in the photographs (asked for 2026-12-04): the source's is whole.
# Each half starts GAP_X from the car's middle, which leaves a gap as wide, against the lamps, as the photographs'.
# (two_sides, not mirror: a mirrored half is joined to its image along the car's middle, across the gap.)
GAP_X = 0.26
made += panel(source, seams, 'body_bumper_front', 'black', FRONT_BUMPER_VIEW,
              ['fb_brink', 'fb_end', '-fb_low', [(GAP_X, -0.11), (GAP_X, 0.02)]], two_sides=True, swept='path',
              even=0.06, joins=False, limit=250)
made += panel(source, seams, 'body_bumper_rear', 'black', REAR_BUMPER_VIEW,
              ['rb_brink', 'rb_end', '-rb_low', [(0.0, -0.08), (0.0, 0.05)]], mirror=True, swept='path', even=0.06,
              joins=False, limit=500)
joined(made)

def sewn(name, belt, skin_view, side):
    """Puts the lower edge of a window frame's sheet on the upper edge of the skin under it, point for point along
    the belt: the two are pieces of one part cast apart (the skin as the source has it, the sheet even), which
    meet on the same line seen from where each was cast but up to 2 cm apart in space, most at the rear wing's
    shoulder. The skin is the first piece of the part and the sheet the second."""
    skin, sheet = CHUNKS[name][0][0], CHUNKS[name][1][0]
    line = seams[belt] * [side, 1, 1]

    def on(points, view):
        flat = frame(view, side)[1]
        p, q = flat(points)[0], flat(line)[0]
        away = np.full(len(p), np.inf)
        for a, b in zip(q, q[1:]):
            t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
            away = np.minimum(away, np.linalg.norm(p - (a + t[:, None] * (b - a)), axis=1))
        return np.nonzero(away < 0.0015)[0]

    rim, moved = on(skin, skin_view), 0
    for i in on(sheet, 'side'):
        j = rim[np.abs(skin[rim, 1] - sheet[i, 1]).argmin()]
        if abs(skin[j, 1] - sheet[i, 1]) < 0.008:
            sheet[i], moved = skin[j], moved + 1
    part = bpy.data.objects[name]
    part.data.vertices.foreach_set('co', np.vstack([chunk[0] for chunk in CHUNKS[name]]).ravel())
    part.data.update()
    print(f'{name}: {moved} points of the frame\'s lower edge put on the skin\'s upper edge')


for side, tag in ((1, '_L'), (-1, '_R')):
    sewn('body_door' + tag, 'belt_door', 'side', side)
    sewn('body_quarter' + tag, 'belt_wing', QUARTER_VIEW, side)

# The A-pillars: each a strip straight across from the windscreen's side to the brink of the rail the door's frame
# ends on, from the roof's corner down to the pillar's foot, in the roof's part. Not cast: the source's pillar is
# 3 cm of flat side and a roll into the screen, crumpled, and stands on edge in every view but the door's. The
# car's earlier model had its pillars rebuilt the same way, as smooth strips between their two edges.
def strip(a, b, count=10):
    """`count` places along each of two lines, evenly by length, and the quads between them."""
    rows = []
    for line in (a, b):
        d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        rows.append(np.column_stack([np.interp(np.linspace(0, d[-1], count), d, line[:, k]) for k in range(3)]))
    return np.vstack(rows), [(k, k + 1, count + k + 1, count + k) for k in range(count - 1)]


glass, rail = seams['screen_side'], seams['pillar_rail']
# Each line from 2 cm past the roof's corner, so that the strip's upper end lies in under the roof's edge and
# leaves no hole there, down to the screen's lower corner and the door's corner.
glass = glass[(-glass[:, 1] > 0.150) & (-glass[:, 1] < 0.578)]
# The seam lies in the groove beside the glass, up to a centimetre under the glass's own sheet: the strip's edge
# is put 8 mm in under the glass as built, 2 mm below it, so that nobody sees in between the two.
pane = rested([bpy.data.objects['body_screen']])
for k, (x, y, z) in enumerate(glass):
    hit = pane.ray_cast(Vector((x - 0.008, y, 2.0)), Vector((0, 0, -1)))[0]
    glass[k] = (x - 0.008, y, hit.z - 0.002) if hit else (x, y, z)
rail = rail[(rail[:, 2] > 0.437) & (rail[:, 2] < 0.862)]
pillar, quads = strip(glass[np.argsort(-glass[:, 1])], rail[np.argsort(-rail[:, 2])])
pillars = [(pillar * [side, 1, 1], solid(pillar * [side, 1, 1], quads, np.array([0.0, -0.35, 0.3]))) for side in (1, -1)]

# The foot of the A-pillar, where the wing, the door, the cowl and the roof's pillar meet, and the foot of the
# C-pillar, where the roof, the rear wing and the deck do.
for point, reach in (((0.68, 0.43, 0.541), 0.012), ((0.677, 0.49, -1.37), 0.03)):
    met(made, point, reach)

# What follows is not cast from the source: plain shapes laid on the panels where the source's own are too small
# or uneven to follow (handles, the grille's bars), and where it has nothing to measure (the car's underside);
# the mirrors, the spoiler, the mud flaps and the exhausts are plain shapes sized on the source, and the wheel is
# measured on it in its own way. All of it is marked as standing off the source, and blender/cast_check.py
# measures only its mesh.
# The screens' glass lies lower than the panels round it, by the height of the moulding that sits on its edge
# against them; the source has glass and panels in one surface (cast.py's sunk()).
sunk(('body_screen', 'body_backlight'))
tree = rested(dict.fromkeys(o for o in made if o.name.startswith('body')))
parts = {}


def put(name, colour, points, faces, sharp=(), measured=False):
    """Adds triangles to the part `name`: in `colour`, or, with no colour, `faces` as triangles by colour."""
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


for points, faces in pillars:
    put('body_roof', 'paint', points, faces)

# Behind the rear side window's point, at the foot of the C-pillar, the frame's sheet, the wing's skin, the roof
# and the deck end on placed lines that leave a hole 6 cm long between them. It is covered from the panels' own
# points round it: a painted face over those within 55 mm of its middle, 1.5 mm under them, in the rear wing.
for side, tag in ((1, '_L'), (-1, '_R')):
    middle, out = np.array([side * 0.706, 1.402, 0.461]), np.array([side * 0.6, 0.0, 0.8])
    near = np.vstack([co[np.linalg.norm(co - middle, axis=1) < 0.055] for co in (
        np.array([v.co for v in bpy.data.objects[name].data.vertices])
        for name in ('body_quarter' + tag, 'body_roof', 'body_deck'))])
    u = np.cross(out, [0, 1, 0])
    hull = convex_hull_2d([(float(p @ u), float(p[1])) for p in near])
    cover = near[hull] - 0.0015 * out
    put('body_quarter' + tag, 'paint', cover, solid(cover, [tuple(range(len(cover)))], cover.mean(axis=0) - out))

# The grille's bars: six across the grille's field, laid on it. Not cast: the source's slats are crumpled, and
# slats with gaps between them are a part each, not a surface. Each is laid as its left half and mirrored.
face = rested([bpy.data.objects['body_grille']])
for y in 0.035 + 0.031 * np.arange(6):
    points, faces, _ = laid(face, 'front', [(0.0, y), (0.432, y)], (-0.005, 0.005), 0.012, half=True)
    put('body_grille', 'dark', points, faces)
    put('body_grille', 'dark', points * [-1, 1, 1], [f[::-1] for f in faces])

# The frame round the grille and the head lamps: a silver strip all round them, as a hollow box set in the front
# (asked for 2026-12-04, after the photographs; the source has none). Four bars 12 mm wide and 5 cm deep, under the
# bonnet's edge, over the bumper and down each side outside the lamp, their front 1 cm ahead of the line the
# bonnet ends on, whose bow across the car they follow. Plain shapes. A side bar's outer face runs back and out to
# 2 cm ahead of the wing's front edge, 6 mm outside it, and from there straight back into the wing: a bar
# standing free showed the black panel between it and the wing as a gap. The edge is read from y = 0.03 up:
# under that its line runs out on the bumper.
edge = seams['face_top'][seams['face_top'][:, 0] > 0]
edge = edge[np.argsort(edge[:, 0])]
FRAME, DEEP, SIDE = 0.012, 0.05, 0.606  # a bar's width and depth, and where the side bars begin


def ahead(x):
    """The frame's front (z) at x."""
    return np.interp(np.abs(x), edge[:, 0], -edge[:, 1]) + 0.010


def bar(rings):
    points, bands, ends = skinned(blender(np.array(rings).reshape(-1, 3)).reshape(len(rings), -1, 3))
    put('body_grille', 'chrome', points, [f for band in bands for f in band] + ends)


for low in (0.215 - FRAME, 0.012):  # under the bonnet's edge and over the bumper
    bar([[(x, low, ahead(x)), (x, low + FRAME, ahead(x)), (x, low + FRAME, ahead(x) - DEEP), (x, low, ahead(x) - DEEP)]
         for x in np.linspace(-SIDE - FRAME, SIDE + FRAME, 27)])
wing_edge = seams['wing_front'][np.argsort(seams['wing_front'][:, 2])]
for side in (1, -1):
    z = ahead(SIDE + FRAME / 2)
    rings = []
    for y in np.linspace(0.012, 0.219, 8):  # 4 mm over the top bar: over the black panel's upper edge
        x, back = (np.interp(max(y, 0.03), wing_edge[:, 2], c)
                   for c in (wing_edge[:, 0] + 0.006, -wing_edge[:, 1]))
        rings.append([(side * SIDE, y, z), (side * (SIDE + FRAME), y, z), (side * x, y, back + 0.02),
                      (side * x, y, back - 0.04), (side * SIDE, y, back - 0.04)])
    bar(rings)

# The field between the tail lamps is black on the car in the photographs: a flat plate from lamp to lamp, as
# high as the lamps, 6 mm off the rear panel at its ends. The panel there is flat within 2 mm, leans 4 degrees and
# rises 3 mm towards each lamp's hole; its depth is read off sections at the plate's lower and upper edge.
band = blender([(-0.443, 0.104, -2.131), (0.443, 0.104, -2.131), (0.443, 0.236, -2.140), (-0.443, 0.236, -2.140)])
put('body_tail', 'black', band, solid(band, [(0, 1, 2, 3)], blender((0.0, 0.17, -1.9))[0]))

# The crease along the flank, from the front wing to the tail: on the source a pressed line 1 to 2 mm high between
# y = 0.255 and 0.27, which casting smooths away, and on the car in the photographs the line the body's side is
# known by. A painted ridge 8 mm wide and 3 mm proud laid where it runs, in a piece for each panel it crosses.
def crease_y(z):
    return float(np.interp(z, [-2.08, 0.6, 1.0, 1.70], [0.268, 0.262, 0.26, 0.228]))


for side, tag in ((1, '_L'), (-1, '_R')):
    for name, front, rear in (('body_wing', 1.66, 0.632), ('body_door', 0.60, -0.495), ('body_quarter', -0.565, -1.95)):
        path = [(z, crease_y(z)) for z in np.linspace(front, rear, max(2, int((front - rear) / 0.12) + 1))]
        put(name + tag, 'paint', *laid(tree, 'side', path, (-0.004, 0.004), 0.003, side, follow=0.002, sink=0.003))

# Two details of the source's that casting carries the panels on under: the filler flap on the left rear wing, a
# plate 16 by 10 cm that stands 2 to 3 mm proud, and the round repeater behind each front wheel, 4 cm across and
# 8 mm proud. Plain shapes where the source has them: a painted bar laid on the wing, and an amber stud.
put('body_quarter_L', 'paint', *laid(tree, 'side', [(-1.77, 0.171), (-1.615, 0.171)], (-0.05, 0.05), 0.003))
for side, tag in ((1, '_L'), (-1, '_R')):
    at = tree.ray_cast(Vector((side * 1.2, -0.71, 0.14)), Vector((-side, 0, 0)))[0]
    put('body_wing' + tag, 'amber', *rod(at - Vector((side * 0.004, 0, 0)), at + Vector((side * 0.008, 0, 0)), 0.02, 10))

# A chrome bar across the grille at the lamps' height, in two halves with room for a badge between them, as in
# the photographs (no badge: the car is fictional).
for side in (1, -1):
    points, faces, _ = laid(face, 'front', [(0.06, 0.102), (0.43, 0.102)], (-0.006, 0.006), 0.018)
    put('body_grille', 'chrome', points * [side, 1, 1], faces if side > 0 else [f[::-1] for f in faces])

# The roof is carried on level past its edges over the screens, and its edge stands 5 cm over the rear screen's
# upper edge and 2 cm over the windscreen's, more than its black roll of 1 cm closes: one saw in under it. A
# painted face in the roof's part closes it, from the glass's rim straight up to the roof's edge, wherever the
# roof stands more than 5 mm over the rim: 1.5 mm inside the rim, so that it stands ahead of the roll.
def rim_half(name):
    """The left half of a built glass's rim, from the car's middle and back to it."""
    mesh = bpy.data.objects[name].data
    uses = {}
    for polygon in mesh.polygons:
        for key in polygon.edge_keys:
            uses[key] = uses.get(key, 0) + 1
    beside = {}
    for a, b in (key for key, n in uses.items() if n == 1):
        beside.setdefault(a, []).append(b)
        beside.setdefault(b, []).append(a)
    assert all(len(v) == 2 for v in beside.values()), f"{name}'s rim is not one loop"
    co = np.array([v.co for v in mesh.vertices])
    start = min(beside, key=lambda i: (abs(co[i][0]) > 1e-5, co[i][1]))  # on the car's middle
    loop = [start, max(beside[start], key=lambda i: co[i][0])]
    while abs(co[loop[-1]][0]) > 1e-5:
        loop.append(next(i for i in beside[loop[-1]] if i != loop[-2]))
    return co[loop]


roof = rested([bpy.data.objects['body_roof']])
for name in ('body_screen', 'body_backlight'):
    glass_rim = rim_half(name)
    way = np.gradient(glass_rim[:, :2], axis=0)
    out = np.stack([way[:, 1], -way[:, 0]], axis=1) / np.maximum(np.linalg.norm(way, axis=1), 1e-9)[:, None]
    out *= np.sign(((glass_rim[:, :2] - glass_rim[[0, -1], :2].mean(axis=0)) * out).sum(axis=1))[:, None]  # off the glass
    over = [roof.ray_cast(Vector((*(p[:2] + 0.002 * n), 3.0)), Vector((0, 0, -1)))[0] for p, n in zip(glass_rim, out)]
    wall = [(k, hit.z) for k, hit in enumerate(over) if hit is not None and hit.z - glass_rim[k][2] > 0.005]
    assert wall, f'{name}: the roof is not over its rim anywhere'
    print(f'{name}: the roof stands over {len(wall)} of the {len(glass_rim)} points of its rim, '
          f'{max(z - glass_rim[k][2] for k, z in wall) * 1000:.0f} mm at most')
    low = np.array([(*(glass_rim[k][:2] - 0.0015 * out[k]), glass_rim[k][2] - 0.003) for k, _ in wall])
    high = np.array([(*(glass_rim[k][:2] - 0.0015 * out[k]), z - 0.001) for k, z in wall])
    quads = [(k, k + 1, len(wall) + k + 1, len(wall) + k) for k in range(len(wall) - 1)
             if wall[k + 1][0] == wall[k][0] + 1]
    for side in (1, -1):
        points = np.vstack([low, high]) * [side, 1, 1]
        put('body_roof', 'paint', points, solid(points, quads, blender((0.0, 0.5, -0.45))[0]))

# The mouldings round the windscreen and the rear screen, after the photographs (the source has only a groove
# there): a black rubber over the glass's edge, 22 mm of it on the glass, against the panel beside the glass and
# level with it (laid()'s `level`: a moulding is anchored on the sheet metal; it lay on the glass, 3 mm proud of
# it, from 2 mm inside its edge), and a chrome strip 1 cm wide along it, 2 mm prouder (asked for 2026-12-04). Plain bars laid on the glass as built, each
# seen square on, along the left half of the glass's own rim, evened out and drawn in 12 mm towards its middle, and
# mirrored.
def evened(line):
    """A half rim in a view's 2D with the measured seams' ripples taken out, a few millimetres every 4 cm, which
    a bright strip shows: a place every centimetre, each the mean over 2 cm to each side (binomial weights), as if
    the line ran on across the car's middle as its mirror image, so that it ends square on the middle."""
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    line = np.stack([np.interp(np.linspace(0, d[-1], round(d[-1] / 0.01) + 1), d, line[:, k]) for k in range(2)], axis=1)
    line = np.vstack([line[8:0:-1] * [-1, 1], line, line[-2:-10:-1] * [-1, 1]])
    return np.stack([np.convolve(line[:, k], (np.poly1d([0.5, 0.5]) ** 16).coeffs, mode='valid') for k in range(2)], axis=1)


ROUND_GLASS = []  # the rubbers and the strips as laid, for the wipers to lie on
for name, view in (('body_screen', SCREEN_VIEW), ('body_backlight', LID_VIEW)):
    line = evened(frame(view, 1)[1](rim_half(name))[0])
    way = np.gradient(line, axis=0)
    inwards = np.stack([-way[:, 1], way[:, 0]], axis=1) / np.linalg.norm(way, axis=1)[:, None]
    inwards *= np.sign(((line[[0, -1]].mean(axis=0) - line) * inwards).sum(axis=1))[:, None]
    line = line + 0.012 * inwards
    line[[0, -1], 0] = 0.0
    for colour, across, proud in (('black', (-0.010, 0.019), 0.0), ('chrome', (-0.005, 0.005), 0.002)):
        points, faces, _ = laid(tree, view, line, across, proud, half=True, sink=0.003, follow=0.002, level=0.018)
        put(name, colour, points, faces)
        put(name, colour, points * [-1, 1, 1], [f[::-1] for f in faces])
        ROUND_GLASS.extend([(points, faces), (points * [-1, 1, 1], [f[::-1] for f in faces])])

# The same round each side window, on the frame outside the opening and a little narrower, for the post between the
# door's two windows: the rubber from 2 to 14 mm outside the glass, the chrome 8 mm wide down its middle. The path
# is the opening's outline moved 8 mm out, onto the frame: on the outline itself a ray finds the frame at one
# place and the glass under it at the next.
for name, glass in (('body_door', 'door_glass'), ('body_door', 'quarter_light'), ('body_quarter', 'rear_glass')):
    ring = np.array(MEASURED[glass][1][:-1])
    way = np.roll(ring, -1, axis=0) - np.roll(ring, 1, axis=0)
    turns = np.sign((ring[:, 0] * np.roll(ring[:, 1], -1) - np.roll(ring[:, 0], -1) * ring[:, 1]).sum())
    ring = ring + 0.008 * turns * np.stack([way[:, 1], -way[:, 0]], axis=1) / np.linalg.norm(way, axis=1)[:, None]
    for side, tag in ((1, '_L'), (-1, '_R')):
        for colour, across, proud in (('black', (-0.006, 0.006), 0.003), ('chrome', (-0.004, 0.004), 0.005)):
            put(name + tag, colour, *laid(tree, 'side', ring, across, proud, side, closed=True, sink=0.003,
                                          follow=0.002))

# The wipers: a blade each, parked along the windscreen's lower edge and pointing the same way, as the source's
# lie. Plain bars laid on the glass and on the rubber along its foot, 12 mm proud, from 20 mm over the glass's
# lower edge at the pivot to 36 mm at the tip: over the rubber's upper half and against the chrome strip's upper
# side (the user, 2026-12-04: the wipers lie on top of the mouldings; they lay on the cowl under the glass, and
# the rubber now reaches down to there. Across the chrome strip, which a bar this flat crosses over 10 cm, the
# strip came through the bar between its places).
foot = rested(dict.fromkeys(o for o in made if o.name.startswith('body')), ROUND_GLASS)
lower = frame('front', 1)[1](seams['screen_lower'])[0]
lower = lower[np.argsort(lower[:, 0])]
for pivot, tip in ((0.52, 0.16), (-0.06, -0.42)):
    ends = [(x, np.interp(abs(x), lower[:, 0], lower[:, 1]) + up) for x, up in ((pivot, 0.020), (tip, 0.036))]
    put('body_screen', 'black', *laid(foot, 'front', ends, (-0.008, 0.008), 0.012))

# The indicators in the front bumper, the parts `blinker…`: on the car in the photographs an amber lens 14 cm wide
# sits in the bumper's lower half under each head lamp (asked for 2026-12-03, beside the lamps on the wings). The
# source has none: each is a plain bar laid on the bumper's face, 6 mm proud.
face = rested([bpy.data.objects['body_bumper_front']])
points, faces, _ = laid(face, 'front', [(0.46, -0.056), (0.60, -0.056)], (-0.022, 0.022), 0.006)
put('blinker_L', 'amber', points, faces)
put('blinker_R', 'amber', points * [-1, 1, 1], [f[::-1] for f in faces])

# A door handle on each door: one bar where the source's handle stands 2 cm proud of the door.
for side, tag in ((1, '_L'), (-1, '_R')):
    put('body_door' + tag, 'chrome', *laid(tree, 'side', [(-0.31, 0.342), (-0.48, 0.342)], (-0.012, 0.012), 0.018, side))

# The door mirrors, loose parts as in the game: a round housing on a stalk on the door's shoulder, as the source's
# (which is 15 cm long, 12 cm across and stands with its middle at (0.80, 0.475, 0.335)), skinned over circles along
# the car with the glass as its rear face.
HEAD = (0.80, 0.475)
turn = np.radians(np.arange(0, 360, 30))
stations = [(0.262, 0.052), (0.272, 0.060), (0.31, 0.064), (0.36, 0.056), (0.395, 0.034), (0.41, 0.012)]
for side, tag in ((1, '_L'), (-1, '_R')):
    rings = np.array([[(side * (HEAD[0] + r * np.cos(a)), HEAD[1] + r * np.sin(a), z) for a in turn] for z, r in stations])
    points, bands, ends = skinned(blender(rings.reshape(-1, 3)).reshape(len(stations), -1, 3))
    glass = [f for f in ends if all(abs(points[i][1] + stations[0][0]) < 1e-6 for i in f)]
    black = [f for band in bands for f in band] + [f for f in ends if f not in glass]
    put('mirror' + tag, None, points, {'black': black, 'glass': glass})
    put('mirror' + tag, 'black', *rod(blender((side * 0.70, 0.40, 0.35))[0], blender((side * 0.775, 0.445, 0.34))[0], 0.012, 8))

# The spoiler on the boot lid's rear edge, the part `wing`: a low lip in the car's colour right across the lid, as
# on the car in the photographs (chosen 2026-12-04; the source has a bar on two posts with a block at each end,
# which the lid is cast without). Its section is a wedge 10 cm long that rises 3 cm to its rear edge, set on the
# lid as built, drawn in at its ends. A plain shape.
lid_top = rested([bpy.data.objects['body_bootlid']])
LIP = np.array([(-2.015, -0.004), (-2.105, 0.030), (-2.122, 0.024), (-2.110, -0.04)])  # (z, y over the lid at -2.03)
rings = []
for x, scale in ((-0.615, 0.4), (-0.59, 1.0), (-0.3, 1.0), (0.0, 1.0), (0.3, 1.0), (0.59, 1.0), (0.615, 0.4)):
    hit = lid_top.ray_cast(Vector((abs(x), 2.03, 1.0)), Vector((0, 0, -1)))[0]
    rings.append([(x, hit.z + scale * y if y > 0 else hit.z + y, z) for z, y in LIP])
points, bands, ends = skinned(blender(np.array(rings).reshape(-1, 3)).reshape(len(rings), -1, 3))
put('wing', 'paint', points, [f for band in bands for f in band] + ends)

# The number plates, loose parts as in the game: blank, on the panel under the front bumper and on the rear panel
# between the lamps (the source has one in front only, 24 cm wide).
cuboid('plate_front', 'plate', (-0.22, 0.22), (-0.235, -0.125), (1.752, 1.782))
cuboid('plate_rear', 'plate', (-0.26, 0.26), (0.115, 0.225), (-2.152, -2.128))

# The mud flaps behind the rear wheels, the parts `flap…`: a slab each, hung on the arch's rear edge and leaning
# back as the source's do.
for side, tag in ((1, 'L'), (-1, 'R')):
    upper, lower, thick = np.array((-0.03, -1.555)), np.array((-0.41, -1.65)), np.array((0.0, -0.012))
    corners = [(side * x, *q) for x in (0.57, 0.80) for q in (upper, lower, lower + thick, upper + thick)]
    points = blender([(x, y, z) for x, y, z in corners])
    quads = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    put('flap_R' + tag, 'black', points, solid(points, quads, points.mean(axis=0)))

# The wheel: the left front one, as the game takes it, measured on the source's. Its middle and radius are the
# circle fitted to its tread (blender/cast_wheel.py's circle through the tyre's lower edge alone came out 2 cm
# too high and too large, as on the Kvarn) and its width the tyre's on the source. The tyre is its section
# (radius, x) turned round the axle, from bead to bead. The rim is built further down by blender/rim.py. REAR is
# the rear wheel's middle.
WHEEL, REAR, BEAD = (0.672, -0.206, 1.162), (0.674, -0.206, -1.236), 0.195
TYRE = [(BEAD, 0.595, 'rubber'), (0.25, 0.553, 'rubber'), (0.285, 0.558, 'rubber'), (0.302, 0.58, 'rubber'),
        (0.302, 0.775, 'rubber'), (0.285, 0.797, 'rubber'), (0.25, 0.803, 'rubber'), (BEAD, 0.765, 'white'),
        (BEAD - 0.004, 0.765, None)]  # the last band only gives the wheel the rim's colour
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], 32))

# The car's underside, laid out for rear-wheel drive: none of it is cast from the source. A flat black floor 6 cm
# above the sills' lower edge, with a tray up from the panel under the front bumper and a slope up to the one
# under the rear bumper; over each wheel half a barrel 6 cm clear of the tyre, from a wall at |x| = 0.46 out to
# the inside of the arch's lip (0.80 at most), closed at its ends; under the floor an engine lengthwise with the gearbox
# behind it, a cross member, a propeller shaft to the differential on a live rear axle, lower arms, trailing
# arms, a fuel tank behind the axle, and an exhaust on each side from the engine through a silencer under the
# floor to the tail pipes. Nothing hangs lower than LOWEST, just above the sills' lower edge, so none of it shows
# under the car from the side.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.20, -0.255, 0.36, 0.46, 0.80


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, 1.52), (WALL, FLOOR, 1.52), (WALL, FLOOR, -1.60), (-WALL, FLOOR, -1.60)])
plate([(-0.56, -0.262, 1.73), (0.56, -0.262, 1.73), (WALL, FLOOR, 1.52), (-WALL, FLOOR, 1.52)])  # up from the front
plate([(-WALL, FLOOR, -1.60), (WALL, FLOOR, -1.60), (0.56, -0.172, -2.06), (-0.56, -0.172, -2.06)])  # to the rear


def wall(side, z, wheel_z, outer):
    """A wall across the end of a wheel house, facing the wheel: from the house's inner wall out to the inside of
    the body there, `outer` as (x, y) up its outer edge."""
    points = blender([(side * WALL, -0.262, z)] + [(side * x, y, z) for x, y in outer] + [(side * WALL, -0.10, z)])
    behind = blender((side * 0.6, -0.2, z + np.sign(z - wheel_z)))[0]
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], behind))


# A wall closes each end of a wheel house, so that nobody sees in under the car ahead of or behind a wheel: at
# the sills' ends inside the sill, and at the car's ends inside the panels under the bumpers. The floor goes out
# to the sills between the wheels.
SILL_END, CAR_END = [(0.685, -0.262), (0.74, -0.20), (0.76, -0.10)], [(0.62, -0.25), (0.70, -0.18), (0.72, -0.10)]
for side in (1, -1):
    plate([(side * WALL, FLOOR, 0.80), (side * 0.69, FLOOR, 0.80), (side * 0.69, FLOOR, -0.875), (side * WALL, FLOOR, -0.875)])
    for z, wheel_z, outer in ((1.545, WHEEL[2], CAR_END), (0.80, WHEEL[2], SILL_END), (-0.875, REAR[2], SILL_END),
                              (-1.60, REAR[2], CAR_END)):
        wall(side, z, wheel_z, outer)
    plate([(side * WALL, FLOOR, 1.52), (side * 0.62, -0.25, 1.545), (side * 0.56, -0.262, 1.73), (side * WALL, FLOOR, 1.545)])
    plate([(side * WALL, FLOOR, -1.60), (side * 0.62, -0.215, -1.60), (side * 0.60, -0.19, -1.90), (side * 0.56, -0.172, -2.06)])
    for (_, y, z), lip in ((WHEEL, 'arch_front'), (REAR, 'arch_rear')):
        # The barrel's outer edge follows the arch's lip, a centimetre inside it and a centimetre further from the
        # axle where the lip is as far out as the barrel, from one foot of the arch to the other: the body is
        # narrower at the feet than over the wheel, and a barrel straight across at RIM stood out of it there.
        edge = seams[lip][seams[lip][:, 0] > 0]
        angle = np.mod(np.arctan2(edge[:, 2] - y, -edge[:, 1] - z) + np.pi / 2, 2 * np.pi) - np.pi / 2  # -90 to 270
        edge, angle = edge[np.argsort(angle)], np.sort(angle)
        around = np.linspace(angle[0], angle[-1], 13)
        out = np.minimum(np.interp(around, angle, edge[:, 0]) - 0.01, RIM)
        reach = np.maximum(np.interp(around, angle, np.hypot(edge[:, 2] - y, -edge[:, 1] - z)) + 0.01, HOUSE)
        # Its inner edge, at the wall, goes down to the sills' lower edge as before, so that nobody sees in under
        # the car between a tyre and the arch's foot.
        ring = [[(side * WALL, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in np.radians(np.linspace(-9, 189, 13))],
                [(side * x, y + r * np.sin(a), z + r * np.cos(a)) for a, x, r in zip(around, out, reach)]]
        points = blender(ring[0] + ring[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.65, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.20, 0.20), (LOWEST, FLOOR), (0.95, 1.50)),  # engine
                           ('chrome', (-0.12, 0.12), (-0.25, FLOOR), (0.40, 0.95)),  # gearbox
                           ('dark', (-0.44, 0.44), (-0.245, FLOOR), (1.12, 1.19)),  # front cross member
                           ('dark', (-0.10, 0.10), (LOWEST, FLOOR), (-1.33, -1.14)),  # differential
                           ('dark', (-0.30, 0.30), (-0.25, FLOOR), (-1.95, -1.66))):  # fuel tank
    assert ys[0] >= LOWEST, (colour, ys)
    cuboid('body_floor', colour, xs, ys, zs, top=False)
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.232
RODS = [('dark', 0.028, 8, (0.0, -0.224, 0.40), (0.0, -0.224, -1.14)),  # the propeller shaft
        ('dark', 0.03, 8, (-0.56, -0.206, REAR[2]), (0.56, -0.206, REAR[2]))]  # the live rear axle
for side in (1, -1):
    RODS += [('chrome', 0.02, 8, (side * 0.26, PIPE, 0.95), (side * 0.36, PIPE, -0.60)),  # an exhaust each side,
             ('chrome', 0.02, 8, (side * 0.36, PIPE, -0.60), (side * 0.40, PIPE, -1.75)),  # to its rear silencer
             ('dark', 0.018, 6, (side * 0.26, -0.235, 1.05), (side * 0.56, -0.225, 1.16)),  # front lower arm
             ('dark', 0.02, 6, (side * 0.42, -0.235, -0.80), (side * 0.50, -0.225, -1.22))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose parts 'exhaust' (whose outlet the game takes from it) and 'exhaust_R': on each side a rear silencer
# and two tail pipes, which come out under the rear panel as the source's do, with black bores.
PIPES = (0.415, 0.48)
for side, name in ((1, 'exhaust'), (-1, 'exhaust_R')):
    cuboid(name, 'dark', tuple(sorted((side * 0.36, side * 0.54))), (-0.25, -0.185), (-2.02, -1.75))
    for x in PIPES:
        for colour, radius, start, end in (('chrome', 0.027, -2.0, -2.185), ('black', 0.02, -2.15, -2.187)):
            put(name, colour, *rod(blender((side * x, -0.215, start))[0], blender((side * x, -0.215, end))[0], radius, 10))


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


def shelf(name, low, middle, share, view, lift, up=False, start=None):
    """A bumper's top or underside: a black shelf from the edge of its swept face along the seam `low` (where the
    face's rolled edge ends, as built) in towards the car, each point a share of the way towards the point
    `middle` on the car's length, and `lift` higher at its inner edge than at the face: it ends on the edge of the
    panel behind the bumper, so that nobody sees in between the two. With `up` it faces up. `start` is for a
    bumper in two halves: the shelf begins that far from the car's middle and goes straight back there."""
    line, at = brim(name, low, view)
    line = line[np.argsort(at[:, 0])]
    if start is None:
        line = np.vstack([(0, *line[0, 1:]), line])  # from the car's middle
    for side in (1, -1):
        outer = line * [side, 1, 1]
        across = share * outer[:, 0] if start is None else side * np.maximum(share * line[:, 0], start)
        inner = np.column_stack([across, -middle + share * (outer[:, 1] + middle), outer[:, 2] + lift])
        points = np.vstack([outer, inner])
        faces = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, 'black', points, solid(points, faces, points.mean(axis=0) + (0, 0, -1 if up else 1)))


def cap(name, end, view, faces_z):
    """A bumper's end beside the wheel: a black wall from the end of its swept face in to x = 0.66, inside the
    body, facing the wheel (`faces_z` is the way along the car it faces). The bumper is a shell, and from behind
    the wheel one would see in at its end and out through its face."""
    line, at = brim(name, end, view)
    line = line[np.argsort(at[:, 1])]
    for side in (1, -1):
        outer = line * [side, 1, 1]
        points = np.vstack([outer, np.column_stack([np.full(len(line), side * 0.66), outer[:, 1:]])])
        quads = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, 'black', points, solid(points, quads, points.mean(axis=0) + (0, faces_z, 0)))


# Each bumper's top and underside, from its face in to the panels behind it, and a wall across each of its ends.
shelf('body_bumper_front', 'fb_brink', 1.45, 0.85, FRONT_BUMPER_VIEW, 0.016, up=True, start=GAP_X)
shelf('body_bumper_front', 'fb_low', 1.45, 0.85, FRONT_BUMPER_VIEW, -0.013, start=GAP_X)
shelf('body_bumper_rear', 'rb_brink', -1.80, 0.85, REAR_BUMPER_VIEW, 0.017, up=True)
shelf('body_bumper_rear', 'rb_low', -1.80, 0.85, REAR_BUMPER_VIEW, -0.013)
cap('body_bumper_front', 'fb_end', FRONT_BUMPER_VIEW, -1)
cap('body_bumper_rear', 'rb_end', REAR_BUMPER_VIEW, 1)

# The front bumper's two halves end on the gap between them: a black wall closes each half there, from its face
# 7 cm back, facing the gap.
face = np.array([v.co for v in bpy.data.objects['body_bumper_front'].data.vertices])
end = face[np.abs(face[:, 0] - GAP_X) < 0.002]
end = end[np.argsort(end[:, 2])]
for side in (1, -1):
    points = np.vstack([end, end + [0, 0.07, 0]]) * [side, 1, 1]
    quads = [(k, k + 1, len(end) + k + 1, len(end) + k) for k in range(len(end) - 1)]
    put('body_bumper_front', 'black', points, solid(points, quads, points.mean(axis=0) + (side, 0, 0)))


def front_edge(name, y, xs):
    """The built panel `name`'s edge at the height y, at each x of xs, as Blender points: an even bow across the
    car (a + b x squared) through its points within 12 mm of that height and half a metre of the middle, put
    4 mm ahead of them, since half of them are its rolled edge's."""
    co = np.array([v.co for v in bpy.data.objects[name].data.vertices])
    co = co[(np.abs(co[:, 2] - y) < 0.012) & (np.abs(co[:, 0]) < 0.5)]
    bow = np.linalg.lstsq(np.column_stack([np.ones(len(co)), co[:, 0]**2]), co[:, 1], rcond=None)[0]
    return np.column_stack([xs, bow[0] + bow[1] * xs**2 - 0.004, np.full(len(xs), y)])


# In the gap one sees the panel behind the bumper, which the source's bumper hides: a painted band straight
# across from the grille's lower edge to the upper edge of the panel under the bumper, as those are built, with
# two black air intakes in it as in the photographs (17 cm wide and 3 cm high each, 3 mm proud). Plain shapes.
xs = np.linspace(-GAP_X - 0.02, GAP_X + 0.02, 15)
band = np.vstack([front_edge('body_grille', 0.012, xs), front_edge('body_valance', -0.093, xs)])
quads = [(k, k + 1, len(xs) + k + 1, len(xs) + k) for k in range(len(xs) - 1)]
put('body_valance', 'paint', band, solid(band, quads, band.mean(axis=0) + (0, 1, 0)))
for side in (1, -1):
    corners = np.array([(side * x, y) for x, y in ((0.03, -0.035), (0.20, -0.035), (0.20, -0.005), (0.03, -0.005))])
    upper, lower = (np.interp(corners[:, 0], xs, band[k * len(xs):(k + 1) * len(xs), 1]) for k in (0, 1))
    depth = upper + (0.012 - corners[:, 1]) / 0.105 * (lower - upper) - 0.003
    intake = np.column_stack([corners[:, 0], depth, corners[:, 1]])
    put('body_valance', 'black', intake, solid(intake, [(0, 1, 2, 3)], intake.mean(axis=0) + (0, 1, 0)))

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'wheel', 'body_tail', 'body_quarter_L', 'body_quarter_R', 'body_screen', 'exhaust',
             'exhaust_R', 'flap_RL', 'flap_RR'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them; the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('mirror_L', (HEAD[0], HEAD[1], 0.335)), ('mirror_R', (-HEAD[0], HEAD[1], 0.335))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# So have the lamps, the spoiler, the plates, the exhausts and the mud flaps, which the game takes as loose parts
# too: a lamp glows on the side its origin lies on.
for name in ('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R', 'sidelamp_L',
             'sidelamp_R', 'wing', 'plate_front', 'plate_rear', 'exhaust', 'exhaust_R', 'flap_RL', 'flap_RR'):
    part = bpy.data.objects[name]
    co = np.array([v.co for v in part.data.vertices])
    at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# The rim, as blender/rim.py measures the source's on circles round the axle: its face at each radius, how much of
# each circle is spoke, and from that one spoke repeated, with the hub, the lip, the barrel and a plate behind.
# The source's rim has 8 spokes with shallow windows between them, 1.5 to 2 cm deep and closed behind: a spoke is
# taken to be 12 mm deep, or the windows are not told from the spokes.
rim(load(args[0]), 8, 'white', BEAD, TYRE[0][1] - WHEEL[0], thick=0.012)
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
