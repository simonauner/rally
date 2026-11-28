"""
Irons the lumps out of the front bumper in soraTurbo.blend, which the AI-generated mesh brought along, and saves
the file. Run once; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/bumper.py

A clean surface is lofted through plan outlines measured on the old bumper at a few heights (the face from the
middle round the corner and along the side to the wheel arch): a lip bowing forward in the middle under the
grille, a flat face round the plate and fog lamps, the lower edge standing a centimetre further out and then
curling under. The painted vertices are moved onto it and spread out evenly over it. The seams with the body,
the black pockets (fog lamps, blinkers, plate) and the flat underside stay where they are, so no gap opens and
the lamps keep sitting in their pockets.
"""

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# (y, plan outline as (|x|, z)) in car coordinates (x left, y up, z forward), from the top seam down.
ROWS = [
    # The seam with the body.
    (0.03, [(0, 1.987), (0.11, 1.987), (0.17, 1.984), (0.24, 1.978), (0.33, 1.974), (0.38, 1.969), (0.44, 1.964),
            (0.51, 1.957), (0.58, 1.946), (0.62, 1.938), (0.66, 1.929), (0.72, 1.898), (0.755, 1.867), (0.79, 1.815),
            (0.81, 1.76), (0.83, 1.71), (0.846, 1.665), (0.86, 1.62), (0.872, 1.555), (0.885, 1.52), (0.89, 1.49),
            (0.904, 1.45), (0.906, 1.40)]),
    (-0.01, [(0, 1.990), (0.16, 1.990), (0.28, 1.980), (0.40, 1.968), (0.48, 1.960), (0.56, 1.955), (0.62, 1.940),
             (0.66, 1.930), (0.72, 1.898), (0.755, 1.867), (0.79, 1.815), (0.815, 1.75), (0.835, 1.70), (0.85, 1.65), (0.868, 1.60),
             (0.88, 1.55), (0.89, 1.50), (0.902, 1.45), (0.906, 1.40)]),
    (-0.07, [(0, 1.957), (0.3, 1.957), (0.5, 1.956), (0.58, 1.950), (0.64, 1.93), (0.70, 1.895), (0.75, 1.85),
             (0.785, 1.80), (0.81, 1.75), (0.835, 1.70), (0.852, 1.65), (0.865, 1.60), (0.875, 1.55), (0.887, 1.50),
             (0.898, 1.45), (0.90, 1.40)]),
    (-0.18, [(0, 1.957), (0.3, 1.957), (0.5, 1.955), (0.58, 1.945), (0.64, 1.915), (0.70, 1.88), (0.745, 1.85),
             (0.775, 1.80), (0.80, 1.75), (0.815, 1.70), (0.832, 1.65), (0.847, 1.60), (0.857, 1.55), (0.870, 1.50),
             (0.882, 1.45), (0.886, 1.40)]),
    (-0.27, [(0, 1.966), (0.36, 1.966), (0.48, 1.958), (0.56, 1.947), (0.64, 1.925), (0.70, 1.893), (0.735, 1.85),
             (0.76, 1.80), (0.79, 1.75), (0.805, 1.70), (0.815, 1.65), (0.825, 1.60), (0.832, 1.55), (0.840, 1.50),
             (0.850, 1.45), (0.855, 1.40)]),
    (-0.30, [(0, 1.955), (0.36, 1.955), (0.48, 1.947), (0.56, 1.936), (0.64, 1.913), (0.70, 1.882), (0.725, 1.85),
             (0.75, 1.80), (0.778, 1.75), (0.793, 1.70), (0.803, 1.65), (0.813, 1.60), (0.82, 1.55), (0.828, 1.50),
             (0.838, 1.45), (0.843, 1.40)]),
]
UNDERSIDE_Y = -0.292  # the flat underside below this stays
REACH = 0.025  # vertices further than this from the surface (the arch lip, the inside) stay


def to_blender(x, y, z):
    return Vector((x, -z, y))


def chaikin(p, n=4):
    p = np.array(p, float)
    for _ in range(n):
        q = [p[0]]
        for a, b in zip(p, p[1:]):
            q += [0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b]
        p = np.array(q + [p[-1]])
    return p


def resample(p, n):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    t = np.linspace(0, d[-1], n)
    return np.stack([np.interp(t, d, p[:, i]) for i in range(p.shape[1])], 1)


def surface():
    """Lofts the rows: each plan is rounded and resampled, then each column through the rows is rounded too."""
    plans = []
    for y, plan in ROWS:
        p = resample(chaikin(plan), 120)
        p = np.vstack([p[:0:-1] * [-1, 1], p])  # mirrored to the right side
        plans.append(np.c_[p[:, 0], np.full(len(p), y), p[:, 1]])
    cols = [resample(chaikin(np.array([pl[i] for pl in plans]), 3), 40) for i in range(len(plans[0]))]
    nv = len(cols[0])
    verts = [to_blender(*c) for col in cols for c in col]
    faces = [(i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j + 1, i * nv + j + 1)
             for i in range(len(cols) - 1) for j in range(nv - 1)]
    return BVHTree.FromPolygons(verts, faces)


def main():
    tree = surface()
    obj = bpy.data.objects['body_bumper_front']
    me = obj.data
    black = [m.name for m in me.materials].index('black')
    on_black, on_paint = set(), set()
    for f in me.polygons:
        (on_black if f.material_index == black else on_paint).update(f.vertices)
    edge_faces = {}
    for p in me.polygons:
        for k in p.edge_keys:
            edge_faces[k] = edge_faces.get(k, 0) + 1
    boundary = {v for k, n in edge_faces.items() if n == 1 for v in k}
    co = [v.co.copy() for v in me.vertices]
    moves = [i in on_paint and i not in boundary and co[i].z > UNDERSIDE_Y
             and (tree.find_nearest(co[i])[0] - co[i]).length < REACH for i in range(len(co))]
    free = [m and i not in on_black for i, m in enumerate(moves)]
    print(f'moving {sum(moves)} of {len(co)} vertices, {sum(free)} of them free to slide')
    nb = [[] for _ in co]
    for a, b in (e.vertices for e in me.edges):
        nb[a].append(b)
        nb[b].append(a)
    p = [tree.find_nearest(c)[0] if m else c for c, m in zip(co, moves)]
    # Spread the decimated triangles evenly over the surface instead of crowding into slivers.
    for _ in range(15):
        p = [tree.find_nearest(c.lerp(sum((p[j] for j in nb[i]), Vector()) / len(nb[i]), 0.5))[0] if free[i] else c
             for i, c in enumerate(p)]
    for v, c in zip(me.vertices, p):
        v.co = c
    me.update()
    me.set_sharp_from_angle(angle=0.7)
    bpy.ops.wm.save_mainfile()


main()
