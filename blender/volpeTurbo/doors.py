"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's doors in volpeTurbo.blend, which the AI-generated mesh left, and
saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/doors.py

As the Kvarn 240's sides.py did for its earlier model (in the repository's history): a smooth surface |x| = F(y, z) is fitted to the side-facing
paint vertices of the body and the two doors of each side together, between the wheel arches, and every vertex is
moved sideways onto it. The fit is a polynomial in height and length plus a flare round each wheel arch, so the
box flare that the rear door runs into stays. The move fades in over a few centimetres from everything that must
stay put (the arches, the sill, the shoulder under the glass, the bumpers), and the seams between the body and the
doors move the same on both parts, so they stay closed.
"""

from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

Z = (0.75, -1.75)  # from the front arch's flare back to behind the rear one
Y = (-0.25, 0.33)  # from above the sill up to under the shoulder
SIDE = 0.6  # how square to the side a vertex's normal must be (|n.x|) for the fit
# How square it must be to be moved: lower, as the folds in the doors tilt their vertices' normals far from the side.
MOVE = 0.0
# The axles (z, y), the arches' radius and how far their flare reaches.
ARCHES = [(1.066, -0.219, 0.375, 0.25), (-1.414, -0.219, 0.362, 0.3)]
LIP = 0.02  # how far out from the arch's edge the side starts (the lip and the wheel well inside stay put)
FADE = 0.06  # distance over which the move fades in from the pinned vertices
RELAX = 15  # rounds of relaxing along the side
FIXED = ('body_bumper_front', 'body_bumper_rear', 'body_bootlid')


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def terms(y, z):
    # A polynomial in height (cubic) and length (up to the fifth power) and the flare round each wheel arch (terms
    # that fade out with the distance from the arch's edge).
    t = [y ** i * z ** j for i in range(4) for j in range(6) if i + j <= 6]
    for az, ay, r0, reach in ARCHES:
        r = np.hypot(z - az, y - ay)
        flare = np.clip(1 - (r - r0) / reach, 0, 1) ** 2
        t += [flare, flare * y, flare * z]
    return np.stack(t, 1)


def smooth_side(sign):
    names = ['body', 'body_door_front_' + ('L' if sign > 0 else 'R'), 'body_door_rear_' + ('L' if sign > 0 else 'R')]
    fixed = KDTree(sum(len(bpy.data.objects[n].data.vertices) for n in FIXED))
    i = 0
    for n in FIXED:
        o = bpy.data.objects[n]
        for v in o.data.vertices:
            fixed.insert(o.matrix_world @ v.co, i)
            i += 1
    fixed.balance()
    # One graph over the parts' vertices: (part, vertex), with the seams' twins joined.
    meshes = []
    for n in names:
        me = bpy.data.objects[n].data
        bm = bmesh.new()
        bm.from_mesh(me)
        meshes.append((me, bm, [m.name for m in me.materials].index('paint')))
    for _, bm, _ in meshes:
        bm.verts.ensure_lookup_table()
    nodes = [(k, v) for k, (_, bm, _) in enumerate(meshes) for v in bm.verts]
    index = {(k, v.index): i for i, (k, v) in enumerate(nodes)}
    seams = KDTree(len(nodes))
    for i, (_, v) in enumerate(nodes):
        seams.insert(v.co, i)
    seams.balance()
    twins = [[j for _, j, _ in seams.find_range(v.co, 1e-4) if nodes[j][0] != k] for k, v in nodes]

    # How square to the side a vertex is: the best of its seam's twins, as the body has a thin wall standing out
    # of the rear door on the door's vertices, which would otherwise pin them.
    facing = [max(nodes[j][1].normal.x * sign for j in [i] + twins[i]) for i in range(len(nodes))]

    def inside(k, v, square=MOVE):
        c = to_car(v.co)
        return (Z[1] < c.z < Z[0] and Y[0] < c.y < Y[1] and facing[index[(k, v.index)]] > square and c.x * sign > 0.65
                and all(np.hypot(c.z - az, c.y - ay) > r0 + LIP for az, ay, r0, _ in ARCHES)
                and all(f.material_index == meshes[k][2] for f in v.link_faces))

    pinned = [not inside(k, v) or (v.is_boundary and not twins[i]) or fixed.find(v.co)[2] < 1e-4
              for i, (k, v) in enumerate(nodes)]
    for i in range(len(nodes)):
        if any(pinned[j] for j in twins[i]):
            pinned[i] = True
    # Distance along the surface to the nearest pinned vertex, for the fade.
    dist = [0.0 if p else float('inf') for p in pinned]
    todo = deque(i for i, p in enumerate(pinned) if p)
    while todo:
        i = todo.popleft()
        k, v = nodes[i]
        steps = [(index[(k, e.other_vert(v).index)], e.calc_length()) for e in v.link_edges]
        for j, d in steps + [(j, 0.0) for j in twins[i]]:
            if dist[i] + d < dist[j]:
                dist[j] = dist[i] + d
                todo.append(j)
    side = [i for i, (k, v) in enumerate(nodes) if inside(k, v)]
    c = np.array([to_car(nodes[i][1].co) for i in side])
    ax, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    square = np.array([inside(*nodes[i], SIDE) for i in side])
    coef, *_ = np.linalg.lstsq(terms(y, z)[square], ax[square], rcond=None)
    fit = terms(y, z) @ coef
    # The mesh is also folded along the side (vertices pushed past their neighbours), which a sideways move can't
    # undo: relax the vertices' height and length towards their neighbours' mean first. The seams stay where they
    # are, or their lines turn wavy.
    fade = [min(1.0, dist[i] / FADE) for i in side]
    fade = [t * t * (3 - 2 * t) for t in fade]
    near = {i: [index[(k, e.other_vert(v).index)] for k, v in [nodes[i]] for e in v.link_edges] for i in side}
    yz = {i: np.array([nodes[i][1].co.z, nodes[i][1].co.y]) for i in range(len(nodes))}
    for _ in range(RELAX):
        yz.update({i: yz[i] + 0.5 * t * (np.mean([yz[j] for j in near[i]], 0) - yz[i])
                   for i, t in zip(side, fade) if not twins[i]})
    y2 = np.array([yz[i][0] for i in side])
    z2 = np.array([-yz[i][1] for i in side])
    fit2 = np.minimum(terms(y2, z2) @ coef, ax.max())  # the fit overshoots at the rear flare; keep the width
    moved = 0.0
    for i, f, a, t in zip(side, fit2, ax, fade):
        v = nodes[i][1]
        d = (f - a) * t
        v.co.x += d * sign
        v.co.z, v.co.y = yz[i]
        moved = max(moved, abs(d))
    print(f'side {sign:+d}: vertices {len(side)}, fit residual rms {np.sqrt(np.mean((fit - ax) ** 2)) * 1000:.1f} mm, '
          f'largest move {moved * 1000:.0f} mm')
    res = fit - ax
    for y0 in np.arange(Y[0], Y[1], 0.1):
        row = []
        for z0 in np.arange(Z[0], Z[1], -0.25):
            m = (y >= y0) & (y < y0 + 0.1) & (z <= z0) & (z > z0 - 0.25)
            row.append(f'{np.abs(res[m]).max() * 1000:4.0f}' if m.any() else '   .')
        print(f'  y {y0:+.2f} ' + ' '.join(row))
    for me, bm, _ in meshes:
        bm.to_mesh(me)
        bm.free()
        me.update()
        me.set_sharp_from_angle(angle=0.7)


def main():
    smooth_side(1)
    smooth_side(-1)
    bpy.ops.wm.save_mainfile()


main()
