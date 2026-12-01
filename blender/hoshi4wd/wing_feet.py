"""
Replaces the outer face of each of the Hoshi 2.0 4WD's wing ends, where the wing comes down onto the hatch behind
the C-pillar, with a patch of few polygons bent to fit the car's high-resolution source, and saves the file. Run
once, after shoulders.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/wing_feet.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The wing's ends sweep down and forwards along the hatch's edge and run out towards the C-pillar. The model has the
wing's top as a loose part, cut off level at y = 0.545; what is below that is the hatch's. The converted mesh lay
within a few millimetres of the source there, but in torn pieces with slits and a hole between them.

The patch is drawn from above, as car (x, z) on the left side, and is the same on both sides (the source's two ends
agree within 3 mm): from the loose part's edge, which is the source's contour at that height, down the end's
slope to the hatch's shut line at its foot (which the shoulder's strip follows to z = -1.97), and from the hatch's
frame beside the rear screen, which pillars.py ended at z = -1.9, back to z = -2.12. Behind that the end turns down
into the wing's rear face, which is too steep to fit from above and stays as it was.

Just ahead of the patch on the right one of the shell's triangles was left lying 3 mm above the hatch's frame; what
the shell has that close over the hatch beside the wing's foot goes too.
"""

import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outlines import HATCH_SEAM, HATCH_SEAM_REAR  # noqa: E402
from hoshi_patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

FRONT, REAR = -1.9, -2.12
# The loose part's edge, from the wing end's ridge at the hatch's frame rearwards.
TOP = [(0.575, FRONT), (0.5775, -1.911), (0.582, -1.925), (0.59, -1.935), (0.591, -1.95), (0.5915, -2.0),
       (0.59, -2.035), (0.5875, -2.055), (0.585, -2.08), (0.583, REAR)]
FOOT = [HATCH_SEAM[-1]] + HATCH_SEAM_REAR  # the hatch's shut line at the slope's foot

source = load(args[0])
for tag, sign in (('L', 1), ('R', -1)):
    fit(source, f'wing foot {tag}', 'body_bootlid', 'paint', 'top',
        [[(sign * x, z) for x, z in line] for line in (TOP, [TOP[-1], FOOT[-1]], FOOT[::-1], [FOOT[0], TOP[0]])],
        detail=0.015, thin=True, reach=0.03, tolerance=0.002)
lid = bpy.data.objects['body_bootlid'].data
hatch = BVHTree.FromPolygons([v.co for v in lid.vertices], [list(f.vertices) for f in lid.polygons])
shell = bpy.data.objects['body'].data
bm = bmesh.new()
bm.from_mesh(shell)
stray = [f for f in bm.faces for c in [f.calc_center_median()] if 0.5 < abs(c.x) < 0.7 and REAR < -c.y < -1.7
         and c.z > 0.44 and hatch.ray_cast(c, Vector((0, 0, -1)), 0.03)[0]]
print(f"{len(stray)} of the shell's triangles lay on the hatch")
bmesh.ops.delete(bm, geom=stray, context='FACES')
bm.to_mesh(shell)
bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
