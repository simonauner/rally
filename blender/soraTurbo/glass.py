"""
Replaces the Sora 2.0 Turbo's glass (windscreen, rear screen, door and quarter windows) with patches of few polygons
bent to fit the car's high-resolution source, and saves the file. Run once, after convert.py and tyre.py; the .blend
is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/glass.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py (which finds base.py's SCALE and SHIFT again). With [out.blend] the result is saved there
instead. See blender/patch.py for the method.

convert.py leaves the cabin all paint; here the glass is laid in. The outlines are measured on the source
(blender/seam_map.py, blender/seams.py): the screens seen from above, the side windows from the side. The wipers
and the brake light at the rear screen's top go with the faces under the patches. The post between a door's
window and the quarter window, which the two patches leave standing, is made black, as on the original.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]


def mirrored(half):
    """A line across the car from its left half, car (x, z) from the middle out."""
    return [(-x, z) for x, z in half[:0:-1]] + half


def right(side):
    """The right side's line from the left side's, run the other way."""
    return [(-x, z) for x, z in side[::-1]]


# Seen from above, car (x, z), the left halves: the windscreen's base, which turns back round the cowl's end to
# the A-pillar's foot, its side up the A-pillar's inner edge and its top edge; the rear screen's base from the
# middle out to its corner, its side forwards to the roof and its top edge.
SCREEN_BASE = [(0.0, 0.858), (0.4, 0.846), (0.6, 0.83), (0.645, 0.80), (0.67, 0.70), (0.695, 0.60), (0.71, 0.53)]
SCREEN_SIDE = [(0.71, 0.53), (0.70, 0.5), (0.62, 0.3), (0.535, 0.1), (0.455, -0.08)]
SCREEN_TOP = [(0.0, -0.05), (0.455, -0.08)]
REAR_BASE = [(0.0, -1.877), (0.2, -1.87), (0.4, -1.827), (0.624, -1.70)]
REAR_SIDE = [(0.624, -1.70), (0.67, -1.60), (0.647, -1.50), (0.591, -1.40), (0.53, -1.30), (0.47, -1.26)]
REAR_TOP = [(0.0, -1.30), (0.47, -1.26)]
# Seen from the side, car (z, y): the belt and the top edge, the door glass's front edge behind the mirror and its
# edge up the A-pillar to the top, the B-post between the two windows and the quarter window's rear edge from the
# top down.
BELT, TOP = 0.43, 0.86
SAIL = [(0.38, BELT), (0.30, 0.575)]
PILLAR = [(0.30, 0.575), (0.2, 0.634), (0.1, 0.690), (0.0, 0.752), (-0.1, 0.809), (-0.19, 0.855)]
POST = (-0.69, -0.655)
QUARTER_REAR = [(-1.0, TOP), (-1.07, 0.82), (-1.15, 0.70), (-1.25, 0.55), (-1.266, 0.49), (-1.25, 0.445)]
DOOR = [[(POST[1], BELT), SAIL[0]], SAIL, PILLAR + [(POST[1], TOP)], [(POST[1], TOP), (POST[1], BELT)]]
QUARTER = [[QUARTER_REAR[-1], (POST[0], BELT)], [(POST[0], BELT), (POST[0], TOP)], [(POST[0], TOP), QUARTER_REAR[0]],
           QUARTER_REAR]

source = load(args[0])
fit(source, 'windscreen', 'body', 'glass', 'top',
    [mirrored(SCREEN_BASE), SCREEN_SIDE, mirrored(SCREEN_TOP)[::-1], right(SCREEN_SIDE)], mirror=True)
fit(source, 'rear screen', 'body', 'glass', 'top',
    [mirrored(REAR_BASE), REAR_SIDE, mirrored(REAR_TOP)[::-1], right(REAR_SIDE)], mirror=True)
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'door window {tag}', f'body_door_{tag}', 'glass', 'side', DOOR, side=side)
    fit(source, f'quarter window {tag}', 'body', 'glass', 'side', QUARTER, side=side)
for obj in [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')]:
    black = [m.name for m in obj.data.materials].index('black')
    for p in obj.data.polygons:  # Blender X = x, Y = -z, Z = y
        if abs(p.center.x) > 0.5 and abs(p.normal.x) > 0.4 and POST[0] < -p.center.y < POST[1] and BELT < p.center.z < TOP:
            p.material_index = black
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
