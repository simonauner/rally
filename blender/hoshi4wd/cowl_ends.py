"""
Welds the Hoshi 2.0 4WD's front wings to the A-pillars' feet: the field at each end of the cowl, between the
pillar's foot, the wing's top edge, the cowl's end and the bonnet's rear corner, becomes a patch of few polygons
bent to fit the car's high-resolution source, and the file is saved. Run once, after mirror_feet.py and before
blender/hidden.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/cowl_ends.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The field was still the converted mesh, some 95 crumpled triangles a side with dents a centimetre deep, and showed
as a dark notch where the wing, the pillar and the door's corner meet. The source has the wing's top running
smoothly up into the pillar's foot there, and the pillar's rounding dying out in it.

The patch is pinned to its neighbours on three sides, so it takes each one's height where it meets it. It is drawn
from above, as car (x, z) on the left side:

- inside, the pillar's inner corner, the cowl's end (cowl_panel.py) and on along the bonnet's edge to FRONT, where
  the old mesh between the bonnet and the wing is a smooth strip a centimetre wide;
- outside, the wing's top edge (side_panels.py's line seen from the side). Seen from above it differs by up to
  5 mm between the two sides, so it is read off the model on each: the wing's surface just under the edge, carried
  on up to it. From the door's corner it follows the door's edge in to the pillar's foot;
- behind, the foot of the pillar's patch (pillars.py), out to the door's edge.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outlines import DOOR_FRONT  # noqa: E402
from hoshi_patch import fit, load, rounded  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

FOOT_IN = (0.7075, 0.47)  # the inner end of the pillar patch's foot, at the windscreen
COWL_END, BONNET = [(0.71, 0.4795), (0.722, 0.585)], [(0.722, 0.585), (0.7386, 0.711)]  # the bonnet's edge, forwards
FRONT = 0.70
# The door's corner, and the corner it has at the outer end of the pillar's foot (mirror_feet.py), car (z, y).
TIP, FOOT_OUT = DOOR_FRONT[-1], (0.47, 0.401)
# The wing's top edge seen from the side, car (z, y), as side_panels.py fitted the wing to it.
WING_TOP = rounded([TIP, (0.585, 0.405), (0.65, 0.402), (0.7, 0.396), (0.8, 0.385)])
ALONG = [FRONT, 0.68, 0.66, 0.64, 0.62, 0.60, 0.58, 0.56, 0.54, 0.52, 0.505]

source = load(args[0])
body = bpy.data.objects['body']
assert body.matrix_world.is_identity
for tag, sign in (('L', 1), ('R', -1)):
    shell = BVHTree.FromPolygons([v.co for v in body.data.vertices], [list(p.vertices) for p in body.data.polygons])

    def wing_edge(z):
        """The wing's top edge seen from above: its |x| at z."""
        y = float(np.interp(z, WING_TOP[:, 0], WING_TOP[:, 1]))
        under = [sign * shell.ray_cast(Vector((sign * 1.5, -z, y - drop)), Vector((-sign, 0, 0)))[0].x
                 for drop in (0.0015, 0.004)]
        return under[0] - (under[1] - under[0]) * 0.0015 / 0.0025

    # The door's edge from its corner to the pillar's foot, as the door has it: a few millimetres outside the
    # wing's own corner, and at the foot 7 mm further out on the right side than on the left. At the
    # door's corner the side keeps a millimetre inside it, for the door not to be trimmed.
    door = bpy.data.objects[f'body_door_{tag}']
    assert door.matrix_world.is_identity

    def door_at(z, y):
        return max(sign * v.co.x for v in door.data.vertices if abs(-v.co.y - z) < 0.002 and abs(v.co.z - y) < 0.003)

    corner, foot = door_at(*TIP) - 0.001, [(door_at(*FOOT_OUT), FOOT_OUT[0]), FOOT_IN]
    bonnet_at = BONNET[0][0] + (BONNET[1][0] - BONNET[0][0]) * (FRONT - BONNET[0][1]) / (BONNET[1][1] - BONNET[0][1])
    inner = [FOOT_IN] + COWL_END + [(bonnet_at, FRONT)]
    # A point 3 mm either side of the corner keeps the side's rounding from cutting it.
    beside = tuple(a + (b - a) * 0.1 for a, b in zip((corner, TIP[0]), foot[0]))
    outer = [(wing_edge(z), z) for z in ALONG + [TIP[0] + 0.003]] + [(corner, TIP[0]), beside, foot[0]]
    print(f'cowl end {tag}: the wing\'s edge from |x| = {outer[0][0]:.4f} at the front to {outer[-4][0]:.4f}, '
          f'the door\'s corner at {corner:.4f}, the foot\'s outer end at {foot[0][0]:.4f}')
    fit(source, f'cowl end {tag}', 'body', 'paint', 'top',
        [[(sign * x, z) for x, z in line] for line in (inner, [inner[-1], outer[0]], outer, foot)],
        detail=0.015, thin=True, pin=(0, 2, 3), even=1, reach=0.02, tolerance=0.0015)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
