"""
Irons the lumps out of the rear wings of henryTurbo4x4.blend, which convert.py left from the AI-generated
mesh, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/wings.py

The wings are part of the body and nearly flat, so instead of sweeping a surface (as bumpers.py does) a smooth
surface |x| = F(y, z), a cubic in height and length, is fitted to their side-facing vertices, and every vertex
is moved sideways onto it. The move fades out over a few centimetres towards everything that must stay put:
the seams with the doors, bumper and boot lid, the wheel arch, the glass, the tail lamps, and where the side
turns into the tail or the roof.
"""

from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

Z = (-1.25, -2.2)  # from the rear door's seam back to where the side starts turning into the tail
Y = (-0.42, 0.30)  # from the sill up to under the shoulder
SIDE = 0.8  # how square to the side a vertex's normal must be (|n.x|) to count as wing
ARCH = (-1.513, -0.271, 0.40, 0.2)  # the rear axle (z, y), the arch's radius and how far its flare reaches
FADE = 0.1  # distance over which the move fades in from the pinned vertices
NEIGHBOURS = ('body_door_rear_L', 'body_door_rear_R', 'body_bumper_rear', 'body_bootlid', 'taillight_L', 'taillight_R')


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def main():
    body = bpy.data.objects['body'].data
    paint = [m.name for m in body.materials].index('paint')
    shared = KDTree(sum(len(bpy.data.objects[n].data.vertices) for n in NEIGHBOURS))
    i = 0
    for n in NEIGHBOURS:
        o = bpy.data.objects[n]
        for v in o.data.vertices:
            shared.insert(o.matrix_world @ v.co, i)
            i += 1
    shared.balance()
    bm = bmesh.new()
    bm.from_mesh(body)
    bm.verts.ensure_lookup_table()

    def wing(v):
        c, n = to_car(v.co), to_car(v.normal)
        return (Z[1] < c.z < Z[0] and Y[0] < c.y < Y[1] and abs(n.x) > SIDE and n.x * c.x > 0
                and all(f.material_index == paint for f in v.link_faces))

    inside = [wing(v) for v in bm.verts]
    pinned = [not inside[v.index] or v.is_boundary or shared.find(v.co)[2] < 1e-4 for v in bm.verts]
    # Distance along the surface to the nearest pinned vertex, for the fade.
    dist = [0.0 if p else float('inf') for p in pinned]
    todo = deque(v for v in bm.verts if pinned[v.index])
    while todo:
        v = todo.popleft()
        for e in v.link_edges:
            u = e.other_vert(v)
            d = dist[v.index] + e.calc_length()
            if d < dist[u.index]:
                dist[u.index] = d
                todo.append(u)
    wing_verts = [v for v in bm.verts if inside[v.index]]
    c = np.array([to_car(v.co) for v in wing_verts])
    ax, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    def terms(y, z):
        # A cubic in height and length, plus the flare round the wheel arch: terms that fade out with the
        # distance from the arch's edge.
        r = np.hypot(z - ARCH[0], y - ARCH[1])
        flare = np.clip(1 - (r - ARCH[2]) / ARCH[3], 0, 1) ** 2
        return np.stack([y ** i * z ** j for i in range(4) for j in range(4 - i)] + [flare, flare * y, flare * z], 1)
    coef, *_ = np.linalg.lstsq(terms(y, z), ax, rcond=None)
    fit = terms(y, z) @ coef
    moved = 0.0
    for v, f, a in zip(wing_verts, fit, ax):
        t = min(1.0, dist[v.index] / FADE)
        d = (f - a) * t * t * (3 - 2 * t)
        v.co.x += d if v.co.x > 0 else -d
        moved = max(moved, abs(d))
    print(f'wing vertices {len(wing_verts)}, fit residual rms {np.sqrt(np.mean((fit - ax) ** 2)) * 1000:.1f} mm, '
          f'largest move {moved * 1000:.0f} mm')
    bm.to_mesh(body)
    bm.free()
    body.update()
    body.set_sharp_from_angle(angle=0.7)
    bpy.ops.wm.save_mainfile()


main()
