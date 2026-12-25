"""
Builds the Ljung 1600 S as cast panels from its high-resolution source, into a new file: the whole car, as the
first to be built this way. Every panel of the body, the glass, the bumpers, the grille and the lamps are cast
from the source along measured seams (see blender/cast.py for the method); the small details, the wheel and the
underside are plain shapes laid on or hung under them, at the end of this file. Nothing here touches
ljung1600.blend or the game's model.

    blender -b --factory-startup -P blender/ljung1600/cast_body.py -- <source.blend> <out.blend> [sheets folder] [--game]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py (started from the scale 2.116879 and the shift 0 0.243244 0.200777). <out.blend> gets the panels in the collection 'Export' and the source's bare surface in 'Reference';
keep it out of the repository while the source is in it. With a sheets folder, the seams are drawn there over maps
of the source (side.png, top.png, front.png for the windscreen, wing.png in the wing's unrolled view and rear.png unrolled
round the rear corner), their measured points numbered, to
check them and to redraw them; and for each panel a map of what its surface leaves of
the source (blender/cast.py's fitted()). Then check the result with blender/cast_check.py and render it with blender/cast_review.py.

To move a seam, change its points here and build again: both panels along it follow.

With --game the car is also saved as ljung1600.blend next to this script: the same without the source, with the
other three wheels in 'Reference', where blender/render.py looks for them. That file is the game's model, exported
with blender/export.py as every car's is. It is built, not edited: what is changed in it by hand is lost when it
is built again, so change the car here. The model it replaced was the source's own mesh, converted and reduced by
scripts that are gone with it; it is the frame the source was moved into (see above) and is in the repository's
history, as they are.

The seams are measured on the source with blender/seams.py, as the mean of the car's two sides (they agree within
3 mm), most of them followed with its window from a line where the seam is alone. An edge that is a drop and not a
groove (the bonnet's front edge over the grille, the wing's front edge beside the lamps) is read off sections
across it and drawn 4-5 mm behind the brink.

In parts/, next to this script, lie the front bumper, the grille, the headlamps, the indicators, the valance, its
intake, the spoiler, the front wings, the doors, the sills, the rear quarters, both pairs of flares, the boot lid, the
panel under it, the rear bumper, the apron, the tail lamps, the mirrors, the roof wing and the twin exhaust. They
take the places of the recipe's own at the end (delivered() in blender/cast_part.py). To change one, work on that
file; what is changed here in those parts does not show. Keep paired parts mirrored, including their
shading normals, when editing the files. Only the
right rear quarter has more than its mirror image, the fuel flap's gap. The rear quarters' window mouldings are still
this recipe's.
The tail lamp's lower half has three fields: outermost the brake light ('tail'), in the middle the tail light
('parking'), innermost the rear fog lamp ('fog', not lit; the right one has no bulb).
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
from side_repeaters import fit_repeaters  # noqa: E402
from wipers import parked_wipers  # noqa: E402
from cast import (Source, box, built, collection, crossing, joined, laid, panel, reference,  # noqa: E402
                  rested, rod, seam, sheet, skinned, solid, sunk, turned)
from patch import frame, load  # noqa: E402
from cast_part import delivered  # noqa: E402
from cast_tyre import TYRE_STEPS, tyre_cuts, tyre_section  # noqa: E402
from rim import replace as rim  # noqa: E402
from brakes import build as lay_brakes, place as place_brakes  # noqa: E402
import cast_lamp  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]
GAME = '--game' in args
args = [a for a in args if a != '--game']

# The view the front wings are seen in (see where they are cast below).
WING_VIEW = ('wrap', 0.55, -0.02, 0.3)
# The view the quarter panels are seen in: unrolled round the car's rear corner, car (the way round a guide line
# seen from above, from the car's middle out along the rear face, round the corner and forwards along the flank; y).
# The guide's side lies at x = 0.50, inside the gutter (x = 0.53 at its rear end): what lies inside the guide
# counts as the rear face. CORNER_VIEW is the same with the guide close under the rear corner, which it shows
# less squeezed: the seams round the corner were read off a map in it.
REAR_VIEW = ('round', 0.25, 2.10, 0.25, -1)
CORNER_VIEW = ('round', 0.58, 2.10, 0.08, -1)
# The view the front bumper is seen in, and the seams round it were read off a map in: unrolled round the car's
# front corner, the guide 7-10 cm inside the bumper all the way.
FRONT_VIEW = ('round', 0.62, 1.68, 0.10, 1)
# The view the valance under the front bumper is seen in: the same, with the guide 3-10 cm inside the valance,
# which lies well behind the bumper's face and turns the corner in a wider curve, up to the wheel arch.
VALANCE_VIEW = ('round', 0.47, 1.50, 0.25, 1)
# The view the apron under the rear bumper is seen in: unrolled round the rear corner with the guide 4-13 cm
# inside the apron, which leans in under the car and turns the corner to the wheel arch in a wide curve.
APRON_VIEW = ('round', 0.40, 1.96, 0.20, -1)
# The view the tailgate's left half is seen in: from behind, turned 25 degrees round to the left and tipped 30
# degrees down, which takes its rear face, its glass and the strip of it that reaches round onto the flank.
HATCH_VIEW = ('tilt', 30, 65)
# Each seam: the view it was measured in and its points (and True for one whose corners are kept sharp, not
# rounded). 'side' is car (z, y), 'top' is car (x, z). A seam runs on
# a little past the seams it meets, so that they cross, but not off the surface it lies on: its height is taken
# from the source at every point.
MEASURED = {
    # The door's shut lines, 0.3-3 mm deep, from below the sill's line up: the front one to the belt, where the
    # door's edge turns up the A-pillar along the gutter, the rear one all the way to the gutter.
    'door_front': ('side', [(0.455, -0.25), (0.458, -0.22), (0.463, -0.18), (0.468, -0.14), (0.469, -0.10),
                            (0.477, -0.07), (0.480, -0.04), (0.482, 0.0), (0.484, 0.04), (0.486, 0.08),
                            (0.487, 0.12), (0.486, 0.20), (0.483, 0.24), (0.479, 0.28), (0.473, 0.30),
                            (0.4675, 0.32), (0.463, 0.34), (0.462, 0.37)]),
    'door_rear': ('side', [(-0.657, -0.25), (-0.659, -0.22), (-0.665, -0.20), (-0.6695, -0.16), (-0.676, -0.12),
                           (-0.677, -0.08), (-0.681, -0.04), (-0.685, 0.0), (-0.686, 0.04), (-0.6915, 0.08),
                           (-0.695, 0.12), (-0.695, 0.20), (-0.6955, 0.28), (-0.694, 0.34), (-0.692, 0.45),
                           (-0.6915, 0.55), (-0.694, 0.65), (-0.693, 0.75), (-0.6925, 0.80), (-0.6925, 0.838)]),
    # The line along the sill, from the rear arch's flare under the quarter panel and the door and on under the
    # wing to the front arch's flare, 0.3-1 mm deep.
    'sill': ('side', [(-1.16, -0.222), (-1.05, -0.220), (-0.95, -0.219), (-0.85, -0.2215), (-0.75, -0.224), (-0.6, -0.226), (-0.5, -0.224), (-0.4, -0.224), (-0.3, -0.2255),
                      (-0.2, -0.2245), (-0.1, -0.226), (0.0, -0.227), (0.1, -0.227), (0.2, -0.228), (0.3, -0.230),
                      (0.4, -0.230), (0.5, -0.2285), (0.56, -0.229)]),
    # The outer edge of the front arch's flare, from the bumper over the wheel and down to the sill. It is
    # 0.7-1.3 mm deep down to y = -0.04 behind the wheel. Below that the source has no groove: the last seven
    # points are read off sections along the car, 3 mm outside where the flare starts to rise from the wing.
    # The first five run it on down the front bumper's end ('front_bumper_end' seen from the side) to the
    # valance: the flare's own front edge, under the wing's corner.
    'flare': ('side', [(1.309, -0.15), (1.307, -0.135), (1.302, -0.10), (1.296, -0.07), (1.289, -0.04), (1.285, -0.02), (1.272, 0.0), (1.257, 0.02), (1.240, 0.04), (1.217, 0.06), (1.20, 0.071),
                       (1.15, 0.10), (1.10, 0.119), (1.05, 0.1305), (1.0, 0.1385), (0.95, 0.139), (0.90, 0.134),
                       (0.85, 0.126), (0.80, 0.122), (0.75, 0.102), (0.70, 0.0705), (0.6455, 0.02), (0.613, -0.02),
                       (0.606, -0.04), (0.592, -0.05), (0.572, -0.08), (0.544, -0.12), (0.537, -0.15),
                       (0.527, -0.18), (0.517, -0.21), (0.510, -0.24), (0.509, -0.27), (0.509, -0.30)]),
    # The sill's lower edge, 7 mm above the body's: no seam, the sill is rolled in under the car there.
    'sill_low': ('side', [(0.53, -0.288), (-1.13, -0.288)]),
    # The gap along the front bumper's upper edge, from the car's middle along the front face (under the grille),
    # round the corner and back along the flank (under the wing) to the arch's flare. This and the next three are
    # read off a map of the source unrolled round the front corner; the overrider and the number plate are in the
    # way of none of them.
    'front_bumper_top': (FRONT_VIEW, [(-0.02, 0.012), (0.0, 0.012), (0.225, 0.012), (0.45, 0.012), (0.60, 0.012),
                                      (0.675, 0.011), (0.72, 0.006), (0.75, 0.003), (0.825, 0.002), (0.9, 0.002),
                                      (0.975, 0.001), (1.05, 0.002), (1.10, 0.002)]),
    # The front bumper's lower edge, against the valance, and its end at the arch.
    'front_bumper_low': (FRONT_VIEW, [(-0.02, -0.144), (0.0, -0.144), (0.3, -0.144), (0.6, -0.143), (0.75, -0.144),
                                      (0.825, -0.14), (0.975, -0.142), (1.03, -0.135), (1.06, -0.12)]),
    'front_bumper_end': (FRONT_VIEW, [(1.079, 0.01), (1.077, -0.01), (1.071, -0.04), (1.061, -0.07), (1.055, -0.10),
                                      (1.050, -0.135), (1.048, -0.15)]),
    # The grille's upper edge under the bonnet's lip, seen from the front, car (x, y): read off a map from the
    # front.
    'grille_top': ('front', [(0.0, 0.212), (0.28, 0.212), (0.49, 0.212), (0.60, 0.209), (0.695, 0.208)]),
    # The slatted air intake under the bumper: its upper edge, in the bumper's shadow, and the brink round it (the
    # ledge under it from the car's middle outwards, then up its outer end). These and the next three are read
    # off sections of the source unrolled round the valance's corner.
    'intake_top': (VALANCE_VIEW, [(-0.02, -0.147), (0.0, -0.147), (0.3, -0.147), (0.63, -0.147)]),
    'intake_edge': (VALANCE_VIEW, [(-0.02, -0.248), (0.0, -0.248), (0.15, -0.248), (0.30, -0.246), (0.45, -0.243),
                                   (0.55, -0.240), (0.59, -0.235), (0.605, -0.231), (0.612, -0.222), (0.614, -0.20),
                                   (0.614, -0.165), (0.614, -0.135)], True),
    # The valance's upper edge outside the intake, under the bumper, to the wheel arch; its end at the arch, with
    # the lip that flares out there; the fold where the spoiler under it starts, which leans forwards again; and
    # the spoiler's lower edge.
    'valance_shoulder': (VALANCE_VIEW, [(0.60, -0.147), (0.64, -0.147), (0.70, -0.147), (0.78, -0.147),
                                        (0.87, -0.147)]),
    'valance_end': (VALANCE_VIEW, [(0.848, -0.135), (0.848, -0.20), (0.848, -0.30), (0.842, -0.345), (0.836, -0.375),
                                   (0.833, -0.395)]),
    'valance_fold': (VALANCE_VIEW, [(-0.02, -0.305), (0.1, -0.305), (0.2, -0.304), (0.3, -0.302), (0.4, -0.299),
                                    (0.5, -0.297), (0.6, -0.294), (0.7, -0.292), (0.8, -0.292), (0.87, -0.292)]),
    'valance_low': (VALANCE_VIEW, [(-0.02, -0.4195), (0.2, -0.417), (0.4, -0.4095), (0.6, -0.397), (0.7, -0.3915),
                                   (0.78, -0.389), (0.82, -0.389), (0.845, -0.389)]),
    # The brake duct's hole in the spoiler, where the spoiler's face starts to roll into it: read off sections
    # across its four edges. Its lower edge lies a centimetre above the spoiler's.
    'duct': (VALANCE_VIEW, [(0.443, -0.34), (0.441, -0.355), (0.444, -0.37), (0.450, -0.383), (0.460, -0.392),
                            (0.472, -0.3965), (0.50, -0.395), (0.55, -0.391), (0.60, -0.387), (0.615, -0.3855),
                            (0.625, -0.381), (0.630, -0.372), (0.631, -0.35), (0.630, -0.33), (0.627, -0.321),
                            (0.618, -0.315), (0.60, -0.313), (0.55, -0.315), (0.50, -0.319), (0.47, -0.323),
                            (0.455, -0.3255), (0.447, -0.331), (0.443, -0.34)], True),
    # The arches' openings: the crest of the lip each flare ends on, from the sill over the wheel and down to the
    # valance (front) or the bumper's lower edge (rear). Found along rays from the arch's middle, as the last
    # place the source steps out by over 25 mm.
    'arch_front': ('side', [(0.572, -0.293), (0.576, -0.270), (0.585, -0.219), (0.597, -0.168), (0.613, -0.118),
                            (0.638, -0.070), (0.669, -0.026), (0.708, 0.012), (0.753, 0.043), (0.803, 0.067),
                            (0.855, 0.082), (0.908, 0.090), (0.962, 0.090), (1.016, 0.084), (1.069, 0.073),
                            (1.119, 0.053), (1.165, 0.025), (1.207, -0.010), (1.236, -0.055), (1.255, -0.105),
                            (1.261, -0.130), (1.265, -0.152)]),
    'arch_rear': ('side', [(-1.163, -0.293), (-1.168, -0.277), (-1.185, -0.226), (-1.197, -0.179), (-1.212, -0.133),
                           (-1.231, -0.089), (-1.256, -0.048), (-1.286, -0.010), (-1.322, 0.022), (-1.364, 0.047),
                           (-1.408, 0.066), (-1.454, 0.079), (-1.501, 0.085), (-1.548, 0.086), (-1.594, 0.079),
                           (-1.639, 0.067), (-1.683, 0.050), (-1.723, 0.027), (-1.761, -0.001), (-1.796, -0.033),
                           (-1.824, -0.071), (-1.848, -0.112), (-1.853, -0.127)]),
    # The lamps in the grille, seen from the front, car (x, y): circles round the outer lamp's domed lens and the
    # inner lamp's flat one inside its ring (66 mm), their middles and radii read off sections. The outer lens
    # is 97 mm on the source and runs in under the bonnet's lip: its circle here is 90 mm, and 3.5 mm lower, so
    # that the hole for it fits inside the grille.
    'headlamp_outer': ('front', [(0.6910, 0.1105), (0.6856, 0.1413), (0.6699, 0.1684), (0.6460, 0.1884), (0.6166, 0.1991), (0.5854, 0.1991), (0.5560, 0.1884), (0.5321, 0.1684), (0.5164, 0.1413), (0.5110, 0.1105), (0.5164, 0.0797), (0.5321, 0.0526), (0.5560, 0.0326), (0.5854, 0.0219), (0.6166, 0.0219), (0.6460, 0.0326), (0.6699, 0.0526), (0.6856, 0.0797), (0.6910, 0.1105)], True),
    'headlamp_inner': ('front', [(0.4535, 0.1340), (0.4495, 0.1566), (0.4381, 0.1764), (0.4205, 0.1912), (0.3990, 0.1990), (0.3760, 0.1990), (0.3545, 0.1912), (0.3369, 0.1764), (0.3255, 0.1566), (0.3215, 0.1340), (0.3255, 0.1114), (0.3369, 0.0916), (0.3545, 0.0768), (0.3760, 0.0690), (0.3990, 0.0690), (0.4205, 0.0768), (0.4381, 0.0916), (0.4495, 0.1114), (0.4535, 0.1340)], True),
    # The door mirror's outline seen from the front, car (x, y): where rays from the front meet it, 2 mm inside.
    # Its inner end is in the door's glass.
    'mirror_rim': ('front', [(0.938, 0.434), (0.934, 0.458), (0.925, 0.479), (0.902, 0.488), (0.881, 0.491),
                             (0.847, 0.490), (0.813, 0.490), (0.790, 0.487), (0.777, 0.474), (0.770, 0.455),
                             (0.768, 0.434), (0.770, 0.410), (0.777, 0.388), (0.790, 0.379), (0.813, 0.378),
                             (0.847, 0.378), (0.878, 0.381), (0.898, 0.384), (0.921, 0.392), (0.934, 0.410),
                             (0.938, 0.434)], True),
    # The indicator on the front bumper's flank, from the corner back towards the arch: the outer edge of the
    # frame round it, in the bumper's view.
    'blinker': (FRONT_VIEW, [(0.752, -0.037), (1.027, -0.037), (1.017, -0.103), (0.752, -0.103), (0.752, -0.037)], True),
    # The apron under the rear bumper: its upper edge in the bumper's shadow (lower on the flank, under the foot
    # of the arch's flare), its lower edge, and its end on the lip of the arch's opening, seen from the side.
    # Read off sections of the source unrolled round the rear corner.
    'apron_top': (APRON_VIEW, [(-0.02, -0.122), (0.40, -0.122), (0.55, -0.124), (0.62, -0.131), (0.70, -0.131)]),
    'apron_low': (APRON_VIEW, [(-0.02, -0.256), (0.45, -0.256), (0.60, -0.258), (0.70, -0.262)]),
    'apron_end': ('side', [(-1.850, -0.115), (-1.856, -0.134), (-1.864, -0.157), (-1.870, -0.180), (-1.875, -0.203),
                           (-1.879, -0.227), (-1.883, -0.251), (-1.885, -0.270)]),
    # The rear bumper's lower edge and its end at the arch, read off a map unrolled round the rear corner. Its
    # upper edge is 'rear_bumper_top'.
    'rear_bumper_low': (CORNER_VIEW, [(-0.02, -0.109), (0.0, -0.109), (0.56, -0.109), (0.63, -0.11), (0.70, -0.113),
                                      (0.77, -0.116), (0.83, -0.118)]),
    'rear_bumper_end': (CORNER_VIEW, [(0.872, 0.045), (0.866, 0.015), (0.86, -0.008), (0.853, -0.031),
                                      (0.842, -0.054), (0.831, -0.077), (0.82, -0.10), (0.812, -0.125)]),
    # The wing's front edge, 4 mm behind the brink beside the lamps. Below the lamps there is no brink, the wing
    # rolls round the corner: there the edge is where the roll begins. It stops 4 cm under the bonnet's front
    # corner, and a straight edge joins the two: higher up a line seen from the side skims the crest, and its
    # points land a centimetre in on the bonnet.
    'wing_front': ('side', [(1.640, -0.004), (1.640, 0.02), (1.640, 0.06), (1.641, 0.10), (1.632, 0.14),
                            (1.6235, 0.18)]),
    # The bonnet's shut line on the wing's top. Only 0.1-0.3 mm deep, but in the same place on both sides and
    # from line to line. It ends half a millimetre past the bonnet's front edge: the wing's front corner
    # is this line's end, and should be the bonnet's corner.
    'bonnet_side': ('top', [(0.7215, 0.49), (0.721, 0.50), (0.716, 0.58), (0.715, 0.70), (0.717, 0.85), (0.717, 1.0),
                            (0.717, 1.15), (0.715, 1.25), (0.712, 1.35), (0.7065, 1.45), (0.702, 1.55),
                            (0.700, 1.60), (0.6997, 1.6035)]),
    # The bonnet's front edge, 5 mm behind the brink over the grille and the lamps.
    'bonnet_front': ('top', [(0.73, 1.596), (0.69, 1.605), (0.66, 1.6125), (0.62, 1.620), (0.55, 1.6325),
                             (0.45, 1.640), (0.30, 1.645), (0.15, 1.650), (0.0, 1.650)]),
    # The gutter. From the A-pillar's foot up to the roof's front corner it is the edge of the door's glass
    # against the pillar, 1.4-2.6 mm deep up to z = 0.2 and 3-7 mm above. It runs on as the trough along the
    # roof's side to the roof's rear corner, 4-7 mm deep in the map but in section a step: the roof ends 4 mm
    # inside this line and 15 mm above it, and the door's upper bar and the quarter panel start on the gutter's
    # floor. It is measured as one line and cut in two at the roof's corner once it lies on the source (below): a line's height is evened out along it, and two lines measured apart end a centimetre apart
    # in height where they should meet. The last point runs it on.
    'gutter': ('top', [(0.785, 0.45), (0.7745, 0.43), (0.766, 0.41), (0.756, 0.39), (0.749, 0.37), (0.739, 0.35),
                       (0.7295, 0.33), (0.7195, 0.31), (0.711, 0.29), (0.700, 0.27), (0.6915, 0.25), (0.682, 0.23),
                       (0.673, 0.21), (0.663, 0.19), (0.654, 0.17), (0.645, 0.15), (0.6355, 0.13), (0.625, 0.11),
                       (0.615, 0.09), (0.604, 0.07), (0.593, 0.05), (0.583, 0.03), (0.576, 0.015),
                       (0.5715, 0.0), (0.565, -0.03), (0.562, -0.06), (0.560, -0.09), (0.559, -0.12),
                       (0.557, -0.2), (0.5563, -0.3), (0.556, -0.4), (0.5568, -0.5), (0.557, -0.6),
                       (0.5575, -0.695), (0.557, -0.79), (0.5563, -0.885), (0.5558, -0.98), (0.5553, -1.075),
                       (0.5553, -1.17), (0.5535, -1.265), (0.5515, -1.36), (0.548, -1.455), (0.540, -1.55),
                       (0.532, -1.60)]),
    # The roof's rear edge against the tailgate, 2-3 mm deep, from the middle out past the gutter. Like the other
    # lines across the tailgate it starts 2 cm past the car's middle: the tailgate's view is a slanted one, in
    # which a line that only reaches the middle may end a millimetre short of the line down it.
    'roof_rear': ('top', [(-0.02, -1.5875), (0.0, -1.5875), (0.1, -1.5875), (0.2, -1.5855), (0.3, -1.584), (0.4, -1.583),
                          (0.5, -1.581), (0.56, -1.579)]),
    # The door's glass, all round. Drawn by hand on a sheet of the side (2026-12-03), along the inner of the two
    # edges the source has round the window: the frame outside it is the door's. Its front corner is behind the
    # mirror, where the drawn line stops: a straight edge closes it there.
    'door_glass': ('side', [(-0.6100, 0.5755), (-0.5975, 0.4244), (-0.5978, 0.4077), (-0.5920, 0.3932),
        (-0.5727, 0.3852), (-0.5473, 0.3815), (-0.5206, 0.3803), (-0.4916, 0.3824), (-0.2306, 0.3825), (0.1894,
        0.3778), (0.2148, 0.3817), (0.2581, 0.4978), (0.2466, 0.5152), (0.2279, 0.5324), (0.0025, 0.7307),
        (-0.0254, 0.7500), (-0.0409, 0.7567), (-0.0580, 0.7601), (-0.0847, 0.7594), (-0.3832, 0.7693), (-0.5534,
        0.7727), (-0.5873, 0.7729), (-0.6141, 0.7677), (-0.6247, 0.7542), (-0.6248, 0.7365), (-0.6115, 0.5905),
        (-0.6100, 0.5755)], True),
    # The windscreen's glass seen from the front, car (x, y): from the middle of its upper edge out, round its
    # upper corner and down its side; and its lower edge from that corner back to the middle. Drawn by hand on the
    # front sheet (2026-12-03): the upper edge and the side show on the source and were redrawn with a tighter
    # corner, the lower edge is hidden by the wipers from the middle out to x = 0.57. The lower edge's last point
    # is not the drawn one (0.4418): it is level with the one before, or the two halves meet in a point.
    'screen_upper': ('front', [(0.0, 0.8012), (0.08, 0.8012), (0.16, 0.801), (0.24, 0.7998), (0.32, 0.7978),
                               (0.40, 0.7942), (0.48, 0.7892), (0.52, 0.7794), (0.54, 0.765), (0.5526, 0.745),
                               (0.5652, 0.725), (0.5878, 0.685), (0.608, 0.645), (0.627, 0.605), (0.6451, 0.565),
                               (0.6625, 0.525), (0.6793, 0.485), (0.6958, 0.445), (0.704, 0.428),
                               (0.7115, 0.4123)]),
    'screen_lower': ('front', [(0.7115, 0.4123), (0.65, 0.4167), (0.60, 0.4206), (0.55, 0.424), (0.50, 0.4272),
                               (0.45, 0.4305), (0.40, 0.4335), (0.35, 0.4362), (0.30, 0.4386), (0.25, 0.4408),
                               (0.20, 0.4422), (0.15, 0.4435), (0.10, 0.444), (0.05, 0.4435), (0.0, 0.4435)]),
    # Where the windscreen's glass itself ends, 3 cm under its drawn lower edge: the glass runs on down behind the
    # cowl's rear edge, which is cast under the wipers and lies lower than the glass's edge. No seam and not seen.
    'screen_tuck': ('front', [(0.70, 0.385), (0.65, 0.3867), (0.55, 0.394), (0.45, 0.4005), (0.35, 0.4062),
                              (0.25, 0.4108), (0.15, 0.4135), (0.05, 0.4135), (0.0, 0.4135)]),
    # The rear side window's glass, all round, drawn by hand on the same sheet.
    'quarter_glass': ('side', [(-1.4835, 0.5867), (-1.5632, 0.4900), (-1.5844, 0.4538), (-1.5892, 0.4361),
        (-1.5867, 0.4205), (-1.5738, 0.4093), (-1.5450, 0.4064), (-1.4844, 0.4082), (-0.9665, 0.3988), (-0.8187,
        0.3972), (-0.7923, 0.4000), (-0.7806, 0.4110), (-0.7776, 0.4261), (-0.7622, 0.6897), (-0.7619, 0.7053),
        (-0.7647, 0.7201), (-0.7636, 0.7366), (-0.7662, 0.7520), (-0.7742, 0.7653), (-0.7907, 0.7743), (-0.8930,
        0.7771), (-1.1816, 0.7679), (-1.2608, 0.7621), (-1.3067, 0.7550), (-1.3228, 0.7507), (-1.3380, 0.7439),
        (-1.4081, 0.6715), (-1.4745, 0.5972), (-1.4835, 0.5867)], True),
    # The outer edge of the rear arch's flare, from the bumper over the wheel and down to the sill: 3 mm outside
    # where the flare starts to rise from the panel, read off sections (it is a groove, 0.7-1.4 mm deep, only
    # behind the wheel and at two places over it). The first five points run it on down the rear bumper's end.
    'rear_flare': ('side', [(-1.914, -0.125), (-1.906, -0.10), (-1.895, -0.077), (-1.884, -0.054), (-1.875, -0.035),
                            (-1.870, -0.02), (-1.867, 0.0), (-1.8615, 0.02), (-1.809, 0.062), (-1.753, 0.092),
                            (-1.702, 0.117), (-1.62, 0.143), (-1.536, 0.155), (-1.45, 0.150), (-1.349, 0.112),
                            (-1.298, 0.081), (-1.235, 0.022), (-1.202, -0.02), (-1.182, -0.06), (-1.157, -0.10),
                            (-1.142, -0.14), (-1.127, -0.18), (-1.112, -0.215), (-1.105, -0.24), (-1.105, -0.27),
                            (-1.105, -0.30)]),
    # The quarter panel's lower edge over the rear bumper, 4 mm above the gap along the bumper's upper edge: from
    # the car's middle along the rear face, round the corner and forwards to the flare, read off maps of the source
    # from behind and unrolled round the corner.
    'rear_bumper_top': (CORNER_VIEW, [(-0.02, 0.049), (0.0, 0.049), (0.2, 0.049), (0.4, 0.049), (0.57, 0.0485),
                                      (0.60, 0.0485), (0.625, 0.048), (0.65, 0.0425), (0.675, 0.040),
                                    (0.70, 0.040), (0.725, 0.0385), (0.75, 0.0375), (0.775, 0.038), (0.80, 0.0365),
                                    (0.825, 0.0355), (0.85, 0.033), (0.875, 0.032), (0.90, 0.031)]),
    # The quarter panel's edge under the tail lamp, 3 mm under the gap along the lamp's lower edge: from the flank
    # round the corner onto the rear face, read off the same map.
    'lamp_under': (CORNER_VIEW, [(0.735, 0.188), (0.715, 0.190), (0.69, 0.1925), (0.665, 0.197), (0.64, 0.1965),
                               (0.615, 0.1975), (0.59, 0.1975)]),
    # Where the quarter panel ends on the rear face, under the tail lamp. PLACED, not measured: the car has a
    # seam there, nearly out at the corner (said 2026-12-03, with a photograph), and the source has none: its
    # panel under the lamp is one piece from the tailgate to the corner. This line lies 6.5 cm in from the flank.
    'quarter_end': (CORNER_VIEW, [(0.61, 0.215), (0.61, 0.03)]),
    # The tail lamp's front edge on the flank, 0.3-0.8 mm deep.
    'lamp_front': ('side', [(-2.004, 0.43), (-2.006, 0.40), (-2.010, 0.368), (-2.0115, 0.337), (-2.0175, 0.305),
                            (-2.018, 0.273), (-2.0205, 0.242), (-2.019, 0.21), (-2.019, 0.185)]),
    # The tailgate's side seam down the C-pillar, 0.3-0.8 mm deep, from the gutter to the tail lamp's upper front
    # corner: the tailgate reaches some centimetres round onto the flank. The first and last points run it on.
    'hatch_side': ('side', [(-1.576, 0.845), (-1.58, 0.82), (-1.584, 0.80), (-1.6045, 0.78), (-1.6255, 0.76),
                            (-1.649, 0.74), (-1.667, 0.72), (-1.692, 0.70), (-1.714, 0.68), (-1.735, 0.66),
                            (-1.7575, 0.64), (-1.781, 0.62), (-1.802, 0.60), (-1.825, 0.58), (-1.848, 0.56),
                            (-1.871, 0.54), (-1.892, 0.52), (-1.915, 0.50), (-1.939, 0.48), (-1.959, 0.46),
                            (-1.983, 0.44), (-1.999, 0.42), (-2.012, 0.405)]),
    # The gap under the tailgate, from the car's middle out to the tail lamp's lower inner corner, and on from
    # there 3 mm under the gap along the lamp's lower edge: the upper edge of the panel under the tailgate. Seen
    # from behind, car (x, y), as are the next two; read off a map of the source from behind.
    'hatch_low': ('rear', [(-0.02, 0.199), (0.0, 0.199), (0.06, 0.198), (0.12, 0.198), (0.18, 0.2005), (0.24, 0.201),
                           (0.30, 0.202), (0.36, 0.204), (0.42, 0.205), (0.479, 0.2055), (0.49, 0.2035),
                           (0.515, 0.1995), (0.54, 0.199), (0.565, 0.199), (0.59, 0.1975), (0.615, 0.1975),
                           (0.64, 0.1965), (0.665, 0.197)]),
    # The tailgate's edge along the tail lamp's inner edge, 3 mm inside the gap, from the lamp's upper inner
    # corner down past its lower one.
    'lamp_inner': ('rear', [(0.582, 0.412), (0.571, 0.40), (0.553, 0.38), (0.539, 0.36), (0.527, 0.34),
                            (0.518, 0.32), (0.505, 0.29), (0.49, 0.26), (0.481, 0.235), (0.479, 0.215),
                            (0.479, 0.19)]),
    # The rear screen's glass, from the middle of its upper edge out, down its side and back along its lower
    # edge. Its edges are faint on the source.
    'hatch_glass': ('rear', [(-0.02, 0.786), (0.0, 0.786), (0.18, 0.7855), (0.30, 0.781), (0.42, 0.777),
                             (0.44, 0.770), (0.454, 0.75), (0.488, 0.70), (0.52, 0.65), (0.544, 0.60),
                             (0.572, 0.55), (0.594, 0.50), (0.60, 0.485), (0.595, 0.478), (0.54, 0.478),
                             (0.30, 0.478), (0.0, 0.4785), (-0.02, 0.4785)]),
    # The recess round the rear screen, which the glass and its rubber lie in and which is black on the car: its
    # outer edge, where the paint ends, from the middle of its upper edge out, down its side and back along its
    # lower edge. Drawn by hand by the user on a picture of the source 2026-12-04 (the outermost of three lines,
    # read back onto the source along the camera's rays; the other two are the rubber's edges, the inner one the
    # glass's, which 'hatch_glass' is within 10 mm of). The source has a line there 1 mm deep.
    'hatch_recess': ('rear', [(-0.02, 0.829), (0.0, 0.829), (0.10, 0.828), (0.18, 0.8256), (0.26, 0.822),
                              (0.34, 0.8175), (0.42, 0.8124), (0.459, 0.810), (0.480, 0.808), (0.504, 0.769),
                              (0.517, 0.748), (0.541, 0.707), (0.564, 0.668), (0.585, 0.628), (0.604, 0.588),
                              (0.621, 0.548), (0.637, 0.508), (0.658, 0.4535), (0.60, 0.4525), (0.528, 0.4528),
                              (0.459, 0.451), (0.34, 0.4505), (0.18, 0.4486), (0.0, 0.4482), (-0.02, 0.4482)]),
    # The tailgate's edge over the tail lamp, 3 mm above the gap along the lamp's upper edge: from the flank
    # round the corner onto the rear face, read off the map unrolled round the corner.
    'lamp_over': (CORNER_VIEW, [(0.735, 0.428), (0.71, 0.4205), (0.69, 0.4195), (0.67, 0.4165), (0.65, 0.4155),
                                (0.63, 0.416), (0.61, 0.4155), (0.59, 0.4115), (0.57, 0.4035)]),
    # The car's middle down the tailgate, under the plate's recess, between the recess and the glass, and over
    # the glass: no seams, the lines its left half ends on.
    'hatch_mid_low': ('rear', [(0.0, 0.185), (0.0, 0.25)]),
    'hatch_mid_bar': ('rear', [(0.0, 0.42), (0.0, 0.495)]),
    # The recess in the tailgate that the number plate and, over it, the bar with the handle and the plate's lamps
    # lie in: a rectangle with a flat floor (asked for 2026-12-03). On the source its edges are ramps 3 cm wide;
    # its floor is the plane of the plate's face, flush with the tailgate at its lower edge and 15 mm deep at
    # the plate's upper edge.
    'plate': ('rear', [(-0.02, 0.232), (0.0, 0.232), (0.30, 0.232), (0.30, 0.44), (0.0, 0.44), (-0.02, 0.44)], True),
    'hatch_mid_top': ('top', [(0.0, -1.575), (0.0, -1.70)]),
    # The bonnet's rear edge. Drawn by hand on the top sheet (2026-12-02): the source has only a faint arc there,
    # under 0.1 mm deep, and the two sides' measurements lie a centimetre apart. It follows that arc from the
    # middle and sweeps back to meet the side's shut line at z = 0.664. The first two points are not the drawn
    # ones: the drawn line leaves the middle at a slant, and the two halves would meet in a point, so it starts
    # level there, 1.5 mm ahead of where it was drawn.
    'bonnet_rear': ('top', [(0.0, 0.7555), (0.03, 0.7551), (0.065, 0.7526), (0.130, 0.7478), (0.195, 0.743), (0.260, 0.7378),
                            (0.325, 0.7318), (0.3905, 0.7253), (0.4555, 0.7178), (0.5205, 0.7093),
                            (0.5855, 0.6989), (0.6505, 0.6856), (0.683, 0.6765), (0.699, 0.6709),
                            (0.7155, 0.6638), (0.735, 0.654)]),
    # The wing's rear upper edge round the foot of the A-pillar, from the door's shut line at the belt up over
    # the crest to the end of the bonnet's line. Drawn by hand on the wing's sheet (2026-12-02), in the wing's
    # unrolled view: the source has no seam there. Its last point runs it on to cross the bonnet's line.
    'pillar_foot': (WING_VIEW, [(0.4626, 0.300), (0.4648, 0.3068), (0.4675, 0.3135),
                                (0.4706, 0.320), (0.4743, 0.3268), (0.4788, 0.3335), (0.4841, 0.340),
                                (0.4909, 0.3468), (0.4993, 0.3535), (0.5043, 0.3575)]),
}
# What a panel's surface is carried on under, as outlines in the side view: parts of their own later.
WITHOUT = {
    # The rubbing strip along the flank, 12 mm proud at its upper edge, with the fillets it stands on (the
    # panel starts to rise 15 mm under the strip's lower edge).
    'strip': ('side', [(-1.25, -0.125), (0.60, -0.125), (0.60, -0.018), (-1.25, -0.018), (-1.25, -0.125)]),
    # The door handle with its pocket and the lock.
    'handle': ('side', [(-0.675, 0.215), (-0.39, 0.215), (-0.39, 0.315), (-0.675, 0.315), (-0.675, 0.215)]),
    # The indicator repeater on the wing, 2 mm proud: too low to be told from the panel, and left in it is a dent.
    'repeater': ('side', [(0.54, 0.096), (0.613, 0.096), (0.613, 0.149), (0.54, 0.149), (0.54, 0.096)]),
    # The door mirror, which stands in the front corner of the door's glass: its flat face is too even to be told
    # from a panel.
    'mirror': ('side', [(0.20, 0.355), (0.345, 0.355), (0.345, 0.505), (0.20, 0.505), (0.20, 0.355)]),
    # A rod that lies along the C-pillar behind the quarter window on the source's right side only, 3 cm proud.
    # The panels take the lower of the two sides there, so it is in neither; named here so that the check counts
    # the source's distance from the right panel there as a detail's.
    'rod': ('side', [(-1.715, 0.45), (-1.655, 0.45), (-1.34, 0.80), (-1.40, 0.80), (-1.715, 0.45)]),
    # A stub that stands on the rear of the roof at either side (an aerial's foot, 2 to 5 cm high), seen from
    # above, car (x, z): the roof is cast without them (asked for 2026-12-03).
    'roof_stub': ('top', [(0.26, -1.46), (0.36, -1.46), (0.36, -1.34), (0.26, -1.34), (0.26, -1.46)]),
    # The round badge in the middle of the panel under the tailgate, seen from behind, car (x, y).
    'badge': ('rear', [(-0.06, 0.06), (0.06, 0.06), (0.06, 0.18), (-0.06, 0.18), (-0.06, 0.06)]),
    # The wipers along the windscreen's foot, seen from the front, car (x, y), and all that lies under the glass's
    # drawn lower edge: the glass is cast on down there (to 'screen_tuck') as it runs above that edge.
    'wipers': ('front', [(-0.01, 0.36), (0.73, 0.36), (0.73, 0.4105), (0.60, 0.4196), (0.585, 0.50), (-0.01, 0.50),
                         (-0.01, 0.36)]),
    # The front number plate, which hangs down from the bumper over the air intake, in the valance's view.
    'front_plate': (VALANCE_VIEW, [(-0.02, -0.228), (0.292, -0.228), (0.292, -0.12), (-0.02, -0.12), (-0.02, -0.228)]),
}

# The tools beside blender/cast.py read this file down to the next line for its views and seams (cast.recipe()),
# and blender/cast_subset.py runs it down to joined(): only panel() is called between the two.
bpy.ops.wm.read_factory_settings(use_empty=True)
source = Source(args[0])
seams = {name: seam(source, line[0], line[1], corners=len(line) > 2) for name, line in MEASURED.items()}
seams.update({name: seam(source, view, points, corners=True) for name, (view, points) in WITHOUT.items()})
MEASURED.update(WITHOUT)
if len(args) > 2:
    os.makedirs(args[2], exist_ok=True)
    sheet(source, 'side', (-2.3, 1.75, -0.33, 0.9), MEASURED, seams, os.path.join(args[2], 'side.png'))
    # The windscreen from the front, with only the seams round it: every other seam crosses this view.
    sheet(source, 'front', (0.0, 0.85, 0.36, 0.86), MEASURED,
          {name: seams[name] for name in ('screen_upper', 'screen_lower', 'gutter', 'pillar_foot')},
          os.path.join(args[2], 'front.png'), scale=0.0005)
    # The rear corner unrolled, with the seams round the quarter panel's rear end.
    sheet(source, CORNER_VIEW, (0.25, 1.05, -0.12, 0.56), MEASURED,
          {name: seams[name] for name in ('hatch_side', 'lamp_front', 'lamp_under', 'quarter_end', 'rear_bumper_top',
                                          'rear_flare')}, os.path.join(args[2], 'rear.png'), scale=0.0005)
    sheet(source, 'top', (0.0, 0.85, 0.4, 1.75), MEASURED, seams, os.path.join(args[2], 'top.png'))
    sheet(source, WING_VIEW, (0.4, 1.7, -0.30, 0.38), MEASURED, seams, os.path.join(args[2], 'wing.png'))

# The gutter in two, at the roof's front corner: 'pillar_edge' up the A-pillar, a seam like any other, and
# 'roof_gutter' along the roof, where the roof ends on a brink. The cut is the line's first point behind z = 0,
# which is past the door glass's upper front corner (z = 0.044): the glass ends on the pillar's edge.
corner = int(np.argmax(-seams['gutter'][:, 1] <= 0))
seams['pillar_edge'], seams['roof_gutter'] = seams['gutter'][:corner + 1], seams['gutter'][corner:]


def picture(name):
    return os.path.join(args[2], f'{name}_left_out.png') if len(args) > 2 else None


# The bonnet, seen from above: its left half, from the middle of its rear edge round to the middle of its front.
made = panel(source, seams, 'body_bonnet', 'paint', 'top',
      ['bonnet_rear', 'bonnet_side', 'bonnet_front', [(0.0, 1.650), (0.0, 0.7555)]], mirror=True, picture=picture('bonnet'))
# A door from the sill's line to the gutter, seen from the side: its skin and the frame round its window, with
# the glass in the window's opening, in the same part. The mirror stands in the glass's front corner and is left
# out by itself.
made += panel(source, seams, 'body_door', 'paint', 'side', ['sill', 'door_front', 'pillar_edge', 'roof_gutter', '-door_rear'],
              pair=True, without=['strip', 'handle', 'mirror'], openings=[['door_glass']], limit=900,
              picture=picture('door'))
made += panel(source, seams, 'body_door', 'glass', 'side', ['door_glass'], pair=True, rolled=False,
              without=['mirror'], order=3, limit=100)
# The windscreen, seen from the front: its left half, mirrored. Like every glass it is one even sheet (a
# polynomial of order 3), with no dents from the source and none where the wipers hide it.
made += panel(source, seams, 'body_screen', 'glass', 'front',
              ['screen_upper', 'screen_tuck', [(0.0, 0.4135), (0.0, 0.8012)]], mirror=True, rolled=False,
              without=['wipers'], order=3, limit=200)
# The roof with the A-pillars' upper faces, seen from above: its left half, from the middle of its rear edge
# forwards to the windscreen, round the screen's corner and down its side to the pillar's foot, back up the
# pillar's outer edge and along the gutter, where the roof ends on the brink and its edge goes down to the
# gutter's floor.
made += panel(source, seams, 'body_roof', 'paint', 'top',
              [[(0.0, -1.5875), (0.0, 0.14)], 'screen_upper', '-pillar_foot', 'pillar_edge',
               ('roof_gutter', 0.008, 0.016), '-roof_rear'], mirror=True, without=['roof_stub'],
              tolerance=0.002, limit=800, picture=picture('roof'))
# A quarter panel, unrolled round the rear corner: from the door's rear shut line back to the tailgate's side
# seam and the tail lamp, and under the lamp on round the corner onto the rear face; from the sill's line up to
# the gutter, with the post behind the door, the C-pillar and the bar over the
# quarter window, and that window's glass in the same part.
made += panel(source, seams, 'body_quarter', 'paint', REAR_VIEW,
              ['door_rear', 'roof_gutter', 'hatch_side', 'lamp_front', 'lamp_under', 'quarter_end', 'rear_bumper_top',
               'rear_flare', '-sill'], pair=True, without=['strip', 'rod'], openings=[['quarter_glass']], limit=900,
              picture=picture('quarter'))
made += panel(source, seams, 'body_quarter', 'glass', 'side', ['quarter_glass'], pair=True, rolled=False, order=3,
              limit=100)
# A front wing turns from the flank over its crest onto the top, where the bonnet's shut line is, and under the
# strip it leans in towards the sill: 105 degrees in all, more than a tipped view takes. It is unrolled round an
# axis inside it, from which every part of it is seen within 27 degrees; the axis lies under the bumper's upper
# edge, so the bumper, which stands proud, does not hide the wing's lower edge.
made += panel(source, seams, 'body_wing', 'paint', WING_VIEW,
      ['door_front', 'pillar_foot', 'bonnet_side', '-wing_front', 'front_bumper_top', 'flare', '-sill'], pair=True,
      without=['strip', 'repeater'], limit=700, picture=picture('wing'))
# The tailgate: its left half, from the middle of the roof's rear edge out, down its side seam on the flank, over
# the tail lamp and down the lamp's inner edge, back along its lower edge to the middle, and up the middle round
# the number plate's recess and the rear screen's. The glass, the black recess round it (from the paint's edge in
# to the glass, cast as its own piece: the user, 2026-12-04, with a photograph of the car: too little black round
# the glass) and the plate's recess's flat floor lie in the same part.
made += panel(source, seams, 'body_bootlid', 'paint', HATCH_VIEW,
              ['roof_rear', 'hatch_side', 'lamp_over', 'lamp_inner', '-hatch_low', '=hatch_mid_low',
               ('plate', 0.002, 0.025), '=hatch_mid_bar', '~-hatch_recess', '=-hatch_mid_top'], mirror=True, limit=900,
              picture=picture('tailgate'))
made += panel(source, seams, 'body_bootlid', 'black', 'rear',
              ['hatch_recess', [(0.0, 0.43), (0.0, 0.50)], '~-hatch_glass', [(0.0, 0.77), (0.0, 0.84)]], mirror=True,
              limit=300)
made += panel(source, seams, 'body_bootlid', 'glass', 'rear', ['hatch_glass', [(0.0, 0.46), (0.0, 0.80)]],
              mirror=True, rolled=False, order=3, limit=200)
made += panel(source, seams, 'body_bootlid', 'paint', 'rear', ['plate', [(0.0, 0.45), (0.0, 0.22)]], mirror=True,
              rolled=False, order=1, lowest=True, limit=40)
# The panel under the tailgate, seen from behind: its left half, between the tailgate, the quarter panel's end
# under the tail lamp and the bumper. It is one section swept across the car (asked for 2026-12-03), on the
# curve the car's rear end bows in, 24 mm from its middle to its corners: swept straight (swept='straight') it
# stands 17 mm proud of the quarter panels at its ends. The face
# that looks backwards is even, where cast to the source as it is it came out lumpy, and the rolled shoulder
# towards the gap under the tailgate is kept. The badge in its middle is a part of its own later.
made += panel(source, seams, 'body_rear', 'paint', 'rear',
              ['hatch_low', 'quarter_end', '-rear_bumper_top', [(0.0, 0.03), (0.0, 0.215)]], mirror=True, swept='curved', without=['badge'],
              limit=300)
# The cowl between the bonnet and the windscreen, seen from above: its left half. The wipers lie across it, but
# not in the same places on the car's two sides, so taking the lower side leaves them out by itself; named as
# details to be left out they covered most of the cowl and left it nothing to be carried on from.
made += panel(source, seams, 'body_cowl', 'paint', 'top',
              ['bonnet_rear', '-bonnet_side', 'screen_lower', [(0.0, 0.59), (0.0, 0.77)]], mirror=True,
              limit=300, picture=picture('cowl'))
# A sill, seen from the side: from the sill's line down to 7 mm above the body's lower edge, between the arches'
# flares. One section swept along the car: it has no shape of its own along its length.
made += panel(source, seams, 'body_sill', 'paint', 'side',
              ['sill', 'flare', 'sill_low', '-rear_flare'], pair=True, swept='curved', limit=200)
# The bumpers, each unrolled round its corners: its left half, one section swept from the car's middle round
# the corner to the arch. The overriders, the number plate, the lamps and the caps on them are parts of their
# own later; a section that is each height's median along the bumper leaves them out by itself. A bumper stands
# proud of the panels round it, so it is not brought together with them (joins=False), and nor is the grille,
# which lies back from them.
made += panel(source, seams, 'body_bumper_front', 'black', FRONT_VIEW,
              ['front_bumper_top', 'front_bumper_end', '-front_bumper_low', [(0.0, -0.16), (0.0, 0.03)]], mirror=True,
              openings=[['blinker']], swept='path', joins=False, limit=600)
made += panel(source, seams, 'body_bumper_rear', 'black', CORNER_VIEW,
              ['rear_bumper_top', 'rear_bumper_end', '-rear_bumper_low', [(0.0, -0.13), (0.0, 0.07)]], mirror=True,
              swept='path', joins=False, limit=400)
# The grille's panel between the bonnet's lip, the wings' front edges and the bumper, seen from the front: its
# left half, one flat black surface (order 1: without the lamps it is slats and gaps, and no more can be told of
# its shape) with a hole for each lamp, its edge rolled 6 cm in: the lamps
# stand upright in a grille that leans, up to 6 cm behind it at their lower edges. The slats come later.
made += panel(source, seams, 'body_grille', 'black', 'front',
              [[(0.0, 0.0), (0.0, 0.23)], 'grille_top', '-wing_front', '-front_bumper_top'], mirror=True, order=1,
              openings=[['headlamp_outer'], ['headlamp_inner']], sunk=0.06, joins=False, limit=160)
# The valance under the front bumper, unrolled round its corner: its left half, from the brink round the air
# intake and the bumper's shadow down to the fold and round to the wheel arch. Its edge on the brink goes down to
# the intake's floor. The spoiler under it is a part of its own from the fold down: the source has a sharp fold
# there, which one smoothed surface across it turns into a row of dents. The brake duct in the spoiler is a hole
# through it (asked for 2026-12-03), its edge rolled 3 cm in; the strut in it is left out. The valance is painted down to the fold and the spoiler black (asked for 2026-12-03); the valance's edge into the intake is black, as the intake is.
made += panel(source, seams, 'body_valance', 'paint', VALANCE_VIEW,
              ['~intake_edge', 'valance_shoulder', 'valance_end', '-valance_fold',
               [(0.0, -0.33), (0.0, -0.22)]], mirror=True, sunk=0.05, limit=400)
made += panel(source, seams, 'body_spoiler', 'black', VALANCE_VIEW,
              ['valance_fold', 'valance_end', '-valance_low', [(0.0, -0.44), (0.0, -0.28)]], mirror=True,
              openings=[['duct']], sunk=0.03, limit=300)
# The air intake in the valance: one flat black panel at the slats' middle depth, on under the number plate.
made += panel(source, seams, 'body_intake', 'black', VALANCE_VIEW,
              ['intake_top', '-intake_edge', [(0.0, -0.27), (0.0, -0.13)]], mirror=True, order=1,
              without=['front_plate'], joins=False, limit=60)
# The arches' flares: each from the sill over the wheel and down the bumper's end, between its outer edge on the
# panels and the lip round the arch's opening, where its edge is rolled 25 mm in. Black plastic (asked for 2026-12-03), not painted as the
# game's model has them.
made += panel(source, seams, 'body_flare_front', 'black', 'side', ['flare', ('arch_front', 0.002, 0.025)],
              pair=True, limit=500)
made += panel(source, seams, 'body_flare_rear', 'black', 'side', ['rear_flare', ('arch_rear', 0.002, 0.025)],
              pair=True, limit=500)
# The headlamps: a side's two lamps in one part, as the game has them. Each lens is one even dome (order 2) in
# its hole in the grille, clear glass over the lamp's innards (laid below). The ring round the inner lamp is left out.
for lens in ('headlamp_outer', 'headlamp_inner'):
    made += panel(source, seams, 'headlight', 'lens', 'front', [lens], pair=True, rolled=False, order=2,
                  joins=False, limit=60)
# The indicator on the front bumper's flank stands 7 mm proud of the bumper: an even amber face (order 2) with
# black sides down into its hole in the bumper, whose swept surface lies above it in places.
made += panel(source, seams, 'blinker', 'amber', FRONT_VIEW, ['~blinker'], pair=True, order=2, sunk=0.012,
              joins=False, limit=20)
# The tail lamp, unrolled round the rear corner, between the quarter panel, the tailgate and the panel under
# it: one part in three colours, laid out as the game's model has them (red below, the indicator above on the
# corner and the reversing lamp above on the rear face). The source's lamp has a faint line across it at
# y = 0.304, where the parts meet here, and one down its lower half at 0.60, which is used for the upper half.
# Its lower edge on the rear face is 'hatch_low' from the corner inwards, given here as its points: the seam
# itself runs on along 'lamp_under' for some centimetres, and two lines that lie on each other cross nowhere.
across, down = [(0.45, 0.304), (0.76, 0.304)], [(0.60, 0.45), (0.60, 0.28)]
under = [(0.585, 0.1976), (0.565, 0.199), (0.54, 0.199), (0.515, 0.1995), (0.49, 0.2035), (0.47, 0.2065)]
for colour, round_it in (('tail', ['lamp_front', 'lamp_under', under, '-lamp_inner', across]),
                         ('amber', [across, '-lamp_front', 'lamp_over', down]),
                         ('reverse', [across, down[::-1], 'lamp_over', 'lamp_inner'])):
    made += panel(source, seams, 'taillight', colour, CORNER_VIEW, round_it, pair=True, rolled=False, joins=False,
                  limit=120)
# The apron under the rear bumper, unrolled round its corner: its left half, from the bumper's shadow down to its
# lower edge and round to the wheel arch, with the foot of the arch's flare. Painted; it lies well behind the
# bumper and joins nothing.
made += panel(source, seams, 'body_apron', 'paint', APRON_VIEW,
              ['apron_top', 'apron_end', '-apron_low', [(0.0, -0.28), (0.0, -0.10)]], mirror=True, joins=False,
              limit=500)
joined(made)

# What follows is not cast from the source (asked for 2026-12-03): plain shapes laid on the panels where the
# source's own are too small or uneven to follow (strip, handles, mouldings, wipers), and where it has nothing to
# measure (the car's underside); the wheel is measured on the source in its own way. All of it is marked
# as standing off the source, and blender/cast_check.py measures none of it.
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


# The grille's bars (asked for 2026-12-03): five plain bars laid on the grille's flat face, 18 mm high and 12 mm
# proud with their upper and lower faces leaning, from the car's middle out to the outer lamps and broken round
# the inner ones. Not cast: the source's own slats are too uneven to follow. They stand off the source by
# design (marked 'bridged') and are open at the back, as a rolled edge is.
face = bpy.data.objects['body_grille'].data
on_it = np.array([face.vertices[i].co for f, lip in zip(face.polygons, face.attributes['lip'].data) if not lip.value
                  for i in f.vertices])
on_it = on_it[on_it[:, 0] > 0]  # the left half: z = a + b x + c y (Blender X = x, Y = -z, Z = y)
plane = np.linalg.lstsq(np.column_stack([np.ones(len(on_it)), on_it[:, 0], on_it[:, 2]]), -on_it[:, 1], rcond=None)[0]
HIGH, PROUD, CLEAR = 0.018, 0.012, 0.006
lamps = [(np.array(MEASURED[name][1][:-1]).mean(axis=0), np.ptp(np.array(MEASURED[name][1])[:, 0]) / 2 + CLEAR)
         for name in ('headlamp_inner', 'headlamp_outer')]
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


for y in 0.032 + 0.04 * np.arange(5):
    # Where each lamp's circle, with some clearance, is widest across the bar's height: the bar stops short of it.
    cut = []
    for (cx, cy), r in lamps:
        dy = max(abs(y - cy) - HIGH / 2, 0)
        cut.append((cx - np.sqrt(r * r - dy * dy), cx + np.sqrt(r * r - dy * dy)) if dy < r else None)
    end = cut[1][0] if cut[1] else 0.69
    if cut[0]:
        bar([-cut[0][0], 0, cut[0][0]], y)
        for side in (1, -1):
            bar(sorted([side * cut[0][1], side * end]), y)
    else:
        bar([-end, 0, end], y)
put('body_grille', 'black', bar_verts, bar_faces, bar_ends)

# The rubbing strip along the flank, between the arches' flares: 74 mm high and 17 mm proud on the source, in a
# piece for each panel it crosses, 4 mm short of the door's seams. It rises 1 cm from front to rear.
for side, tag in ((1, '_L'), (-1, '_R')):
    for name, front, rear in (('body_wing', 0.575, 0.482), ('body_door', 0.4735, -0.675), ('body_quarter', -0.683, -1.175)):
        put(name + tag, 'black', *laid(tree, 'side', [(z, -0.0652 - 0.0055 * z) for z in (front, rear)],
                                       (-0.037, 0.037), 0.017, side))
    # The waist: the pressed line along the flank, over the arches, from the wing's front edge to the tail lamp
    # (asked for 2026-12-03). On the source it is a groove 0.3-0.9 mm deep (blender/seams.py, side, every 10 cm
    # from z = -2.0 to 0.8, the two sides within 2.5 mm of this straight line; ahead of the front arch only
    # 0.1-0.3 mm, but in the same place on both sides), far too shallow to cast or to see in the game. So it
    # is a painted ridge 8 mm wide and 3 mm proud instead, in a piece for each panel.
    for name, front, rear in (('body_wing', 1.62, 0.4905), ('body_door', 0.4825, -0.691), ('body_quarter', -0.699, -1.995)):
        put(name + tag, 'black', *laid(tree, 'side', [(z, 0.1657 - 0.0121 * z) for z in (front, rear)],
                                       (-0.004, 0.004), 0.003, side))
    # The door handle: one bar where the source's handle stands 22 mm proud of the door.
    put('body_door' + tag, 'black', *laid(tree, 'side', [(-0.65, 0.275), (-0.40, 0.275)], (-0.014, 0.014), 0.02, side))


def across_car(name, view, line):
    """A moulding round a glass across the car, seen from an end: laid along the left half of its edge, from the
    car's middle and back to it, and mirrored, so that the two halves are the same."""
    line = np.array([p for p in line if p[0] > 1e-6])
    points, faces, _ = laid(tree, view, np.vstack([(0.0, line[0][1]), line, (0.0, line[-1][1])]), *MOULDING, half=True,
                            level=0.006)
    put(name, 'black', points, faces)
    put(name, 'black', points * [-1, 1, 1], [f[::-1] for f in faces])


# The mouldings round the windows: a black band 18 mm wide over each glass's edge, against the panel beside the
# glass and level with it (laid()'s `level`: a moulding is anchored on the sheet metal), with its foot 7 or 8 mm
# on under that panel. (It lay on the panels, from 3 mm outside the glass and 4 mm proud of both.) The
# windscreen's lower edge is the drawn one, not where the glass tucks in.
MOULDING, SIDE = ((-0.018, 0.007), 0.0), ((-0.018, 0.008), 0.0)
flat = {view: frame(view, 1)[1] for view in ('front', 'rear', 'side')}
upper, lower = flat['front'](seams['screen_upper'])[0], flat['front'](seams['screen_lower'])[0]
cut = crossing(upper, lower)
screen = np.vstack([upper[:cut[0] + 1], lower[cut[2] + 1:]]) if cut else np.vstack([upper, lower])
across_car('body_screen', 'front', screen)
across_car('body_bootlid', 'rear', flat['rear'](seams['hatch_glass'])[0])
for side, tag in ((1, '_L'), (-1, '_R')):
    put('body_quarter' + tag, 'black', *laid(tree, 'side', flat['side'](seams['quarter_glass'])[0], *SIDE, side, closed=True,
                                             level=0.010))
    put('body_door' + tag, 'black', *laid(tree, 'side', flat['side'](seams['door_glass'])[0], *SIDE, side, closed=True,
                                          level=0.010))


# The door mirrors, loose parts as in the game, measured on the source as sections along the mirror, from the
# door outwards. A section is the housing's front face seen from the front (a dome that rounds back to an edge
# 16 mm thick), its flat top and bottom, and behind it the frame with the glass 12 mm deep in it, seen from
# behind; the sections are as high as the outline 'mirror_rim' at their x. The glass ends a frame's width short
# of the mirror's two ends. The ball joint it stands on, at its lower inner corner, is a short rod from inside
# the door into the housing.
outline = np.array(MEASURED['mirror_rim'][1])
FRAME, LEDGE = 0.012, 0.003


def mirror_section(x, glazed):
    edge = np.roll(outline, -1, axis=0) - outline
    cuts = [a[1] + (x - a[0]) / e[0] * e[1] for a, e in zip(outline, edge) if e[0] and 0 <= (x - a[0]) / e[0] < 1]
    low, high = min(cuts), max(cuts)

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
stations = [(0.779, False), (0.789, False), (0.792, True), (0.81, True), (0.84, True), (0.87, True), (0.90, True),
            (0.920, True), (0.923, False), (0.931, False), (0.936, False)]
rings = np.array([mirror_section(x, glazed) for x, glazed in stations])
GLASS = 10  # the place in a section where the glass starts
for side, tag in ((1, '_L'), (-1, '_R')):
    points, bands, ends = skinned(blender((rings * [side, 1, 1]).reshape(-1, 3)).reshape(len(stations), -1, 3))
    span = len(bands[GLASS]) // (len(stations) - 1)  # triangles a band has between two sections
    glazed = [f for k in range(len(stations) - 1) if stations[k][1] and stations[k + 1][1]
              for f in bands[GLASS][k * span:(k + 1) * span]]
    black = [f for j, band in enumerate(bands) for f in band if j != GLASS or f not in glazed] + ends
    put('mirror' + tag, None, points, {'black': black, 'glass': glazed}, measured=True)
    put('mirror' + tag, 'black', *rod(blender((side * 0.735, 0.398, 0.30))[0], blender((side * 0.80, 0.398, 0.30))[0],
                                      0.013, 8))

# The wheel: the left front one, as the game takes it, measured on the source's. Its middle and radius are a
# circle through the tyre's lower edge and its width the tyre's on the source. The tyre is its section (radius, x)
# turned round the axle, from bead to bead: the source's outer face along rays from the wheel's middle, and the
# same on the inside. The rim is built further down by blender/rim.py. REAR is the rear wheel's middle.
WHEEL, REAR, BEAD = (0.7365, -0.186, 0.941), (0.7355, -0.201, -1.534), 0.205
TYRE = [(BEAD, 0.640, 'rubber'), *tyre_section([(0.235, 0.105)], 0.289, 0.736), (BEAD, 0.8355, None)]  # the Sora II's shoulder (blender/cast_tyre.py)
put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
tyre_cuts(put, blender, (0.736, *WHEEL[1:]), 0.105, 0.289)

# The car's underside, as the Sora's had it before that car was cast too, laid out for front-wheel drive: none
# of it is on the source. A flat black floor 6 cm above the sills' lower edge, with a tray up from the spoiler
# and a slope to the apron; over each wheel half a barrel 56 mm clear of the tyre, from a wall at |x| = 0.45 out
# to 0.76, which is inside the wings; under the floor an engine across the car with the gearbox beside it, a
# cross member, drive shafts and lower arms, a fuel tank, a beam axle on trailing arms, and the exhaust from the
# engine through a flat silencer and past the tank to a silencer behind the left rear wheel. Nothing hangs
# lower than LOWEST, just above the sills' lower edge, so none of it shows under the car from the side.
FLOOR, LOWEST, HOUSE, WALL, RIM = -0.225, -0.285, 0.36, 0.45, 0.76


def plate(corners):
    points = blender(corners)
    put('body_floor', 'black', points, solid(points, [tuple(range(len(points)))], points.mean(axis=0) + (0, 0, 1)))


plate([(-WALL, FLOOR, 1.25), (WALL, FLOOR, 1.25), (WALL, FLOOR, -1.60), (-WALL, FLOOR, -1.60)])
plate([(-WALL, -0.38, 1.52), (WALL, -0.38, 1.52), (WALL, FLOOR, 1.25), (-WALL, FLOOR, 1.25)])
plate([(-WALL, FLOOR, -1.60), (WALL, FLOOR, -1.60), (WALL, -0.255, -2.0), (-WALL, -0.255, -2.0)])  # down to the apron's edge
for side in (1, -1):
    plate([(side * WALL, FLOOR, 0.53), (side * 0.68, FLOOR, 0.53), (side * 0.68, FLOOR, -1.13), (side * WALL, FLOOR, -1.13)])
    for _, y, z in (WHEEL, REAR):
        turn = np.radians(np.linspace(-15, 195, 13))
        ring = [[(side * x, y + HOUSE * np.sin(a), z + HOUSE * np.cos(a)) for a in turn] for x in (WALL, RIM)]
        points = blender(ring[0] + ring[1])
        barrel = solid(points, [(k, k + 1, 14 + k, 13 + k) for k in range(12)], blender((side * 0.6, y, z))[0])
        put('body_floor', 'black', points, [f[::-1] for f in barrel])  # the barrel faces the wheel
        put('body_floor', 'black', points, solid(points, [tuple(range(13))], blender((side * 0.2, y, z))[0]))
# Boxes: colour, x from and to, y from and to, z from and to. Their tops are in the floor and are left out.
for colour, xs, ys, zs in (('dark', (-0.33, 0.20), (LOWEST, FLOOR), (1.00, 1.35)),  # engine
                           ('chrome', (0.20, 0.42), (-0.28, FLOOR), (1.03, 1.28)),  # gearbox
                           ('dark', (-0.50, 0.50), (-0.27, FLOOR), (0.74, 0.80)),  # front cross member
                           ('dark', (-0.15, 0.05), (LOWEST, FLOOR), (-0.25, 0.30)),  # middle silencer
                           ('dark', (-0.45, 0.12), (-0.28, FLOOR), (-1.30, -0.86))):  # fuel tank
    assert ys[0] >= LOWEST, (colour, ys)
    put('body_floor', colour, *box(xs, (-zs[1], -zs[0]), ys))
# Rods: colour, radius, sides, from and to (x, y, z).
PIPE = -0.26
RODS = [('chrome', 0.022, 8, (-0.05, PIPE, 1.00), (-0.05, PIPE, 0.30)),  # exhaust: down pipe to the middle silencer,
        ('chrome', 0.022, 8, (-0.05, PIPE, -0.25), (0.28, PIPE, -0.82)),  # past the tank
        ('chrome', 0.022, 8, (0.28, PIPE, -0.82), (0.28, PIPE, -1.36)),
        ('chrome', 0.022, 8, (0.28, PIPE, -1.36), (0.47, PIPE, -1.68)),  # and under the beam to the rear silencer
        ('dark', 0.025, 8, (-0.63, -0.26, REAR[2]), (0.63, -0.26, REAR[2]))]  # the rear beam axle
for side in (1, -1):
    RODS += [('dark', 0.02, 8, (side * 0.20, -0.26, 0.99), (side * 0.63, WHEEL[1], WHEEL[2])),  # drive shaft
             ('dark', 0.02, 6, (side * 0.33, -0.265, 0.80), (side * 0.62, -0.25, 0.95)),  # front lower arm
             ('dark', 0.022, 6, (side * 0.56, -0.262, -1.16), (side * 0.60, -0.26, -1.52))]  # rear trailing arm
for colour, radius, sides, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    put('body_floor', colour, *rod(blender(start)[0], blender(end)[0], radius, sides))
# The loose part 'exhaust', whose outlet the game takes from it: the flat rear silencer and a thin tail pipe (an
# old car with a small engine: 4 cm across, where the Sora's are 10) that comes out just under the apron's lower
# edge, with a black bore.
EXHAUST = (0.47, -0.28)
put('exhaust', 'dark', *box((0.38, 0.56), (1.68, 1.99), (LOWEST, FLOOR), top=True))
for colour, radius, sides, start, end in (('chrome', 0.02, 8, -1.97, -2.15), ('black', 0.014, 8, -2.11, -2.152)):
    put('exhaust', colour, *rod(blender((*EXHAUST, start))[0], blender((*EXHAUST, end))[0], radius, sides))

# The roof wing (asked for 2026-12-14), the loose part 'roofwing', which the game puts only on a car that has bought
# it: a thin blade behind the roof's rear edge, curved up towards its trailing edge, between two small endplates
# that lean out towards their tops. Each endplate stands on the tailgate's frame beside the glass, with a tab bent
# out from its foot and bolted to the frame. Plain sheets, laid out after photographs of such a wing, the
# endplate's outline from one of the car's side: the source has none.
SHEET = 0.008


def lean(y):
    """An endplate's x at a height: it leans out towards its top."""
    return 0.550 + 0.08 * (y - 0.78)


def slab(outline, thick):
    """A flat sheet: its outline's corners (car coordinates, in order round it, convex) and its thickness, half to
    each side. Its points, its triangles and its edges, all of them sharp."""
    outline = np.asarray(outline, float)
    n = len(outline)
    normal = np.cross(outline[1] - outline[0], outline[2] - outline[0])
    normal *= thick / 2 / np.linalg.norm(normal)
    points = blender(np.vstack([outline + normal, outline - normal]))
    # Turned by the way round the outline, not by solid(): a bracket's four corners are not in one plane.
    faces = [t for i in range(1, n - 1) for t in ((0, i, i + 1), (n, n + i + 1, n + i))]
    faces += [t for k in range(n) for t in ((k, n + k, n + (k + 1) % n), (k, n + (k + 1) % n, (k + 1) % n))]
    edges = [e for k in range(n) for e in ((k, (k + 1) % n), (n + k, n + (k + 1) % n), (k, n + k))]
    return points, faces, edges


def on_body(x, z):
    """The body's height at a place seen from above."""
    return tree.ray_cast(Vector((x, -z, 3)), Vector((0, 0, -1)))[0].z


# The blade: its rear face's (y, z) from the leading edge, behind the roof's rear edge and 3 cm over the tailgate, up
# to the trailing edge, level with the endplates' tops: steeper the higher it gets, and hidden by the endplates
# from the side.
UNDER = np.array(((0.805, -1.70), (0.835, -1.755), (0.875, -1.795), (0.917, -1.82)))
along = np.gradient(UNDER, axis=0)
over = np.column_stack([-along[:, 1], along[:, 0]])
ring = np.vstack([UNDER, (UNDER + SHEET * over / np.linalg.norm(over, axis=1)[:, None])[::-1]])
points = blender([(side * lean(y), y, z) for side in (1, -1) for y, z in ring])
faces = []
for k in range(3):  # a box between two stations, its faces turned away from its own middle: the section is hollow
    box_faces = [(k, k + 1, 9 + k, 8 + k), (6 - k, 7 - k, 15 - k, 14 - k), (k, k + 1, 6 - k, 7 - k),
                 (8 + k, 9 + k, 14 - k, 15 - k)] + [(7, 0, 8, 15)] * (k == 0) + [(3, 4, 12, 11)] * (k == 2)
    faces += solid(points, box_faces, points[[k, k + 1, 6 - k, 7 - k, 8 + k, 9 + k, 14 - k, 15 - k]].mean(axis=0))
put('roofwing', 'black', points, faces,
    [(j, 8 + j) for j in (0, 3, 4, 7)] + [(e + j, e + (j + 1) % 8) for e in (0, 8) for j in range(8)])
for side in (1, -1):
    def on_frame(x, z, lift):
        """A place on the body, a little under or over its surface."""
        return np.array((side * x, on_body(side * x, z) + lift, z))

    # The endplate: its foot and its lowest corner on the tailgate's frame, the rest (z, y) of its outline, with
    # its other corners cut.
    foot, tip = on_frame(0.548, -1.612, -0.004), on_frame(0.546, -1.715, -0.004)
    foot[0], tip[0] = side * lean(foot[1]), side * lean(tip[1])
    endplate = [(side * lean(y), y, z) for z, y in ((-1.79, 0.772), (-1.808, 0.795), (-1.822, 0.905), (-1.807, 0.923),
                                                     (-1.646, 0.917), (-1.628, 0.900))] + [foot, tip]
    put('roofwing', 'black', *slab(endplate, SHEET))
    for y, z in ((0.826, -1.732), (0.882, -1.795)):  # the two bolts that hold the blade
        put('roofwing', 'chrome', *rod(blender((side * lean(y), y, z))[0], blender((side * (lean(y) + 0.011), y, z))[0],
                                       0.008, 6))
    # The tab: bent out from the endplate's foot, on the frame.
    tab = [on_frame(0.548, -1.612, 0.003), on_frame(0.546, -1.715, 0.003), on_frame(0.612, -1.715, 0.003),
           on_frame(0.612, -1.585, 0.003)]
    put('roofwing', 'black', *slab(tab, SHEET))
    normal = np.cross(tab[1] - tab[0], tab[2] - tab[0])
    normal /= np.linalg.norm(normal) * np.sign(normal[1])
    for s in (0.15, 0.5, 0.85):  # three bolts along it
        at = (1 - s) * (tab[0] + tab[3]) / 2 + s * (tab[1] + tab[2]) / 2 + (0.012, 0, 0) * np.array(side)
        put('roofwing', 'chrome', *rod(blender(at)[0], blender(at + 0.011 * normal)[0], 0.008, 6))


def shelf(name, low, middle, share):
    """A bumper's underside: a black shelf from its lower edge, the seam `low`, in under the car, each point a
    share of the way towards the point `middle` on the car's length."""
    line = seams[low][seams[low][:, 0] > 0]
    line = np.vstack([(0, *line[0, 1:]), line])  # from the car's middle
    for side in (1, -1):
        outer = line * [side, 1, 1]
        inner = np.column_stack([share * outer[:, 0], -middle + share * (outer[:, 1] + middle), outer[:, 2]])
        points = np.vstack([outer, inner])
        faces = [(k, k + 1, len(line) + k + 1, len(line) + k) for k in range(len(line) - 1)]
        put(name, 'black', points, solid(points, faces, points.mean(axis=0) + (0, 0, 1)))


shelf('body_bumper_front', 'front_bumper_low', 1.25, 0.78)  # in to the valance
shelf('body_bumper_rear', 'rear_bumper_low', -1.60, 0.80)  # in to the apron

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
# wheel, and 'caliper', which it stands still beside it (asked for 2026-12-21). As it comes a plain 244 mm disc and a
# small grey caliper; Borrade bromsskivor ('drilled') drills the disc, Större bromsskivor ('bigdiscs') makes it 296 mm
# and moves the caliper out over its edge (src/career/career.ts). DEEP is 2 cm behind the spokes' backs (the source is
# open right through between them). The photographs do not show the caliper: it is behind the front axle.
DEEP = 0.02
BRAKE = lay_brakes(put, blender, WHEEL, DEEP, 0.122, 0.148, 180, 'drilled', front=0.040)

for name, (kept, by_colour, edges) in parts.items():
    part = built(name, np.vstack([p for p, _ in kept]),
                 [(faces, colour, not measured) for (colour, measured), faces in by_colour.items()], edges,
                 np.concatenate([np.full(len(p), not measured) for p, measured in kept]), False)
    if part.get('joins') is None:
        part['joins'] = 0  # a part of its own: it shares no seam
for name in ('body_floor', 'exhaust', 'wheel'):
    bpy.data.objects[name]['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
# The loose parts have their origins in their middles, as the game wants them; the wheel's is its own middle.
for name, middle in (('wheel', WHEEL), ('exhaust', (EXHAUST[0], -0.26, -1.9)), ('mirror_L', (0.86, 0.43, 0.27)),
                     ('mirror_R', (-0.86, 0.43, 0.27)),  # the mirrors are cast, and loose too
                     ('roofwing', (0, 0.83, -1.72))):
    part, at = bpy.data.objects[name], Vector(blender(middle)[0])
    part.data.transform(Matrix.Translation(-at))
    part.location = at
# So have the cast lamps and the wipers, which the game takes as loose parts too: a lamp glows on the side its
# origin lies on.
def centred(*names):
    for name in names:
        part = bpy.data.objects[name]
        co = np.array([v.co for v in part.data.vertices])
        at = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
        part.data.transform(Matrix.Translation(-at))
        part.location += at


centred('headlight_L', 'headlight_R', 'taillight_L', 'taillight_R', 'blinker_L', 'blinker_R')
# The rim, as blender/rim.py measures the source's on circles round the axle: its face at each radius, how much of
# each circle is spoke, and from that one spoke repeated, with the hub, the lip, the barrel and a plate behind.
# The source's rim has 17 spokes (the strongest count round its windows) and is open right through between them,
# so the brake disc's face is put 2 cm behind the spokes' backs.
rim(load(args[0]), 17, 'chrome', BEAD, TYRE[0][1] - WHEEL[0], deep=DEEP, brake='dark')
wheel = bpy.data.objects['wheel'].data
wheel.attributes['lip'].data.foreach_set('value', [True] * len(wheel.polygons))  # none of it is a cast surface
wheel.attributes['bridged'].data.foreach_set('value', [True] * len(wheel.vertices))
delivered(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'parts'))


def fit_door_frames():
    """Seat the delivered door and wing returns against the cast A-posts."""
    roof = bpy.data.objects['body_roof'].data
    cowl = bpy.data.objects['body_cowl'].data
    for side, suffix, post, foot, corner, lip in ((1, "L", 35, 248, 22, 99), (-1, "R", 311, 505, 130, 205)):
        def point(x, d, h):
            return Vector((side*x, -d, h)) / 1000

        door = bpy.data.objects['body_door_'+suffix].data
        wing = bpy.data.objects['body_wing_'+suffix].data
        rail, jamb, fold = roof.vertices, door.vertices, wing.vertices

        # Keep the narrow diagonal shut line seen in img-side-front.
        rail[post].co = point(754, 388, 428)
        rail[foot-3].co = jamb[421].co = point(752, 387, 424)
        jamb[29].co = point(791, 461, 347)
        jamb[30].co = point(788, 457, 354)
        rail[foot].co = jamb[416].co
        rail[foot-1].co = jamb[419].co = point(777, 439, 370)
        for i, t in ((418, .5), (417, .75)):
            jamb[i].co = jamb[419].co.lerp(jamb[416].co, t)

        fold[497].co = point(719, 499, 392)
        # The wing samples the short edge under the windscreen twice as often.
        for i, j in enumerate((502, 500, 498, 497), 1):
            rail[foot+i].co = fold[j].co
        cowl.vertices[lip].co = rail[foot+4].co
        cowl.vertices[lip-1].co = rail[foot+5].co
        cowl.vertices[corner].co = point(716, 502, 395)
        rail[post+7].co = point(719, 497, 395)
        fold[88].co = point(723, 501, 393)
        for i in (499, 501):
            fold[i].co = fold[i-1].co.lerp(fold[i+1].co, .5)
        door.update()
        wing.update()
    roof.update()
    cowl.update()


fit_door_frames()

# The other three wheels, to look at only: the game puts its own copies of 'wheel' where the car's physics has
# them, so these are outside the collection 'Export'.
for x, y, z in ((-WHEEL[0], *WHEEL[1:]), REAR, (-REAR[0], *REAR[1:])):
    copy = bpy.data.objects.new('wheel_ref', bpy.data.objects['wheel'].data)
    copy.location, copy.scale = Vector(blender((x, y, z))[0]), (1 if x > 0 else -1, 1, 1)
    collection('Show').objects.link(copy)
place_brakes(blender, BRAKE, WHEEL, bpy.data.objects['wheel'])
centred('blinker_L', 'blinker_R')  # moved to the bumper's face with their origins left in its sides
shown = reference(source)
parked_wipers(((-45, 437), (-126, 454), (-645, 444)), ((565, 418), (484, 439), (-92, 453)))
bpy.ops.wm.save_as_mainfile(filepath=args[1])
if GAME:  # the car's own file: without the source, which stays out of the repository
    bpy.data.objects.remove(shown)
    for copy in list(collection('Show').objects):
        collection('Reference').objects.link(copy)
        collection('Show').objects.unlink(copy)
    bpy.data.collections.remove(collection('Show'))
    bpy.data.orphans_purge(do_recursive=True)
    here = os.path.dirname(os.path.abspath(__file__))  # blender/<car>/: the file is named after the folder
    fit_repeaters('ljung1600')
    fit_front_wipers('ljung1600')
    fit_rear_wiper('ljung1600')
    fit_antennas('ljung1600')
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(here, os.path.basename(here) + '.blend'))
