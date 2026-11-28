"""
Irons the crumples out of the Volpe 2.0 Turbo 16V's A-pillar feet (where the cowl, the front wing's top and the
windscreen pillar meet, by the mirror) in volpeTurbo.blend, which the AI-generated mesh left, and saves the file.
Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/pillar_feet.py

Three faces meet there, so no single fitted surface follows it. The paint vertices in a box round each foot are
smoothed with Taubin's method instead (a shrinking step towards the neighbours' mean, then a growing one away from it,
which keeps the shape's volume and its larger curves), fading in from what stays put: the box's edges, other colours,
the doors' seams and the mirror.
"""

from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils.kdtree import KDTree

BOX = ((0.42, 0.82), (0.3, 0.6), (0.35, 0.85))  # |x|, y and z of the feet, in car coordinates
ROUNDS = 30
SHRINK, GROW = 0.5, -0.53
FADE = 0.04


def inside(co):
    x, y, z = abs(co.x), co.z, -co.y
    return all(lo < c < hi for c, (lo, hi) in zip((x, y, z), BOX))


me = bpy.data.objects['body'].data
paint = [m.name for m in me.materials].index('paint')
rest = [o for o in bpy.data.objects if o.type == 'MESH' and o.name != 'body']
fixed = KDTree(sum(len(o.data.vertices) for o in rest))
i = 0
for o in rest:
    for v in o.data.vertices:
        fixed.insert(o.matrix_world @ v.co, i)
        i += 1
fixed.balance()
bm = bmesh.new()
bm.from_mesh(me)
bm.verts.ensure_lookup_table()
free = [inside(v.co) and not v.is_boundary and all(f.material_index == paint for f in v.link_faces)
        and fixed.find(v.co)[2] > 1e-4 for v in bm.verts]
dist = [float('inf') if f else 0.0 for f in free]
todo = deque(v for v in bm.verts if not free[v.index])
while todo:
    v = todo.popleft()
    for e in v.link_edges:
        u = e.other_vert(v)
        if dist[v.index] + e.calc_length() < dist[u.index]:
            dist[u.index] = dist[v.index] + e.calc_length()
            todo.append(u)
moving = [v for v in bm.verts if free[v.index]]
weight = {v: min(1.0, dist[v.index] / FADE) for v in moving}
start = {v: v.co.copy() for v in moving}
for _ in range(ROUNDS):
    for k in (SHRINK, GROW):
        mean = {v: sum((e.other_vert(v).co for e in v.link_edges), v.co * 0) / len(v.link_edges) for v in moving}
        for v in moving:
            v.co += k * weight[v] * (mean[v] - v.co)
moved = [(v.co - start[v]).length for v in moving]
print(f'pillar feet: moved {len(moving)} vertices, median {np.median(moved) * 1000:.1f} mm, '
      f'largest {max(moved) * 1000:.0f} mm')
bm.to_mesh(me)
bm.free()
me.update()
me.set_sharp_from_angle(angle=0.7)
bpy.ops.wm.save_mainfile()
