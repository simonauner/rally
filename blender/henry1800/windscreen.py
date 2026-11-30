"""
Smooths the Henry 1800's windscreen, which the AI-generated mesh left with a fold running down it just right of the
middle, and saves the file. Run once, after cowl.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/windscreen.py

The fold's flap lies a few centimetres under the glass, hidden, and is deleted. The glass's height is fitted to
heights sampled from above on its outside, dropping the outliers: a polynomial in its length (cubic) and width (even
powers: the screen is symmetric and curved across). Every glass vertex in the zone then moves up or down onto it,
fading in from the glass's edges (where it meets the paint), which stay where they are.
"""

import os
import sys
from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import to_car  # noqa: E402

HALF, Z = 0.62, (0.17, 0.70)  # the zone: |x| and z
FADE = 0.05  # how far in from the glass's edges the move fades in


def terms(x, z):
    x, z = np.atleast_1d(x), np.atleast_1d(z)
    x2 = x * x
    return np.stack([np.ones_like(z), z, z * z, z ** 3, x2, x2 * z, x2 * z * z, x2 * x2, x2 * x2 * z], 1)


body = bpy.data.objects['body']
assert body.matrix_world.is_identity
GLASS = [m.name for m in body.data.materials].index('glass')
bm = bmesh.new()
bm.from_mesh(body.data)
bm.faces.ensure_lookup_table()
tree = BVHTree.FromBMesh(bm)

pts = []
for x in np.linspace(-HALF + 0.03, HALF - 0.03, 40):
    for z in np.linspace(Z[0] + 0.02, Z[1] - 0.02, 40):
        hit, _, i, _ = tree.ray_cast(Vector((x, -z, 2.0)), Vector((0, 0, -1)), 3.0)
        if hit is not None and bm.faces[i].material_index == GLASS:
            pts.append((x, hit.z, z))
p = np.array(pts)
keep = np.ones(len(p), bool)
for _ in range(4):
    coef, *_ = np.linalg.lstsq(terms(p[keep, 0], p[keep, 2]), p[keep, 1], rcond=None)
    r = terms(p[:, 0], p[:, 2]) @ coef - p[:, 1]
    keep = np.abs(r) < max(0.002, 2.5 * np.std(r[keep]))
print(f'windscreen fit on {keep.sum()} of {len(p)} samples, rms {np.sqrt(np.mean(r[keep] ** 2)) * 1000:.1f} mm')


# The flap folded under the glass can't be laid flat without crossing it: it is hidden, so it goes.
hidden = []
for f in bm.faces:
    c = f.calc_center_median()
    car = to_car(c)
    if f.material_index == GLASS and abs(car.x) < HALF and Z[0] < car.z < Z[1]:
        hit = tree.ray_cast(Vector((c.x, c.y, 2.0)), Vector((0, 0, -1)), 3.0)[0]
        if hit is not None and hit.z - c.z > 0.005:
            hidden.append(f)
bmesh.ops.delete(bm, geom=hidden, context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
print(f'windscreen: {len(hidden)} hidden faces of the fold deleted')

# The fold's edges are open, so the glass's own edge is told by the paint next to it, not by open edges.
paint = KDTree(len(bm.verts))
for v in bm.verts:
    if any(f.material_index != GLASS for f in v.link_faces):
        paint.insert(v.co, v.index)
paint.balance()


def free(v):
    c = to_car(v.co)
    return (abs(c.x) < HALF and Z[0] < c.z < Z[1] and v.link_faces
            and all(f.material_index == GLASS for f in v.link_faces) and paint.find(v.co)[2] > 0.01)


# Distance along the edges from the vertices that stay put.
dist = {v: 0.0 for v in bm.verts if not free(v)}
todo = deque(dist)
while todo:
    v = todo.popleft()
    for e in v.link_edges:
        w = e.other_vert(v)
        d = dist[v] + e.calc_length()
        if d < dist.get(w, float('inf')):
            dist[w] = d
            todo.append(w)
moved = 0.0
for v in bm.verts:
    if free(v):
        t = min(1.0, dist.get(v, FADE) / FADE)
        t = t * t * (3 - 2 * t)
        c = to_car(v.co)
        y = float((terms(c.x, c.z) @ coef)[0])
        moved = max(moved, abs(y - c.y) * t)
        v.co.z += (y - c.y) * t
print(f'windscreen: largest move {moved * 1000:.0f} mm')
bm.to_mesh(body.data)
bm.free()
body.data.update()
bpy.ops.wm.save_mainfile()
