"""
Flattens the stubs at the Henry 1800's C-pillar feet in henry1800.blend: the drip rail's end caps, knobs about 3 cm
tall standing (and partly floating) on the shoulder behind each rear side window, which drip_rails.py left on their
own. Saves the file. Run once, after drip_rails.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/c_pillar_feet.py

The paint inside a box round each stub that stands above the shoulder is moved down onto it, fading in from the box's
edge. The shoulder under a vertex is found by casting a ray upwards from just below it: the first face it meets.
"""

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BOX = ((0.64, 0.73), (0.43, 0.53), (-1.46, -1.36))  # |x|, y and z round each stub
FLOOR = 0.425  # the rays start at this height, under the shoulder and above the cabin's lining
FADE = 0.012  # the move fades in over this from the box's edge (in x and z)


def car(v):
    return np.array((v[0], v[2], -v[1]))


obj = bpy.data.objects['body']
me = obj.data
paint = [m.name for m in me.materials].index('paint')
tree = BVHTree.FromObject(obj, bpy.context.evaluated_depsgraph_get())
painted = np.zeros(len(me.vertices), bool)
for f in me.polygons:
    if f.material_index == paint:
        painted[list(f.vertices)] = True
(x0, x1), (y0, y1), (z0, z1) = BOX
moves = []
for v in me.vertices:
    x, y, z = car(v.co)
    ax = abs(x)
    if not (painted[v.index] and x0 < ax < x1 and y0 < y < y1 and z0 < z < z1):
        continue
    hit = tree.ray_cast(Vector((x, -z, FLOOR)), Vector((0, 0, 1)))[0]
    if hit is None or hit.z >= y - 0.001:
        continue  # on the shoulder already, or nothing under it
    k = np.clip(min(ax - x0, x1 - ax, z - z0, z1 - z) / FADE, 0, 1)
    moves.append((v, y, y + (hit.z - y) * k * k * (3 - 2 * k)))
for v, _, h in moves:
    v.co.z = h
print(f'C-pillar feet: {len(moves)} vertices moved down, largest {max(y - h for _, y, h in moves) * 1000:.0f} mm')
me.update()
me.set_sharp_from_angle(angle=0.7)
bpy.ops.wm.save_mainfile()
