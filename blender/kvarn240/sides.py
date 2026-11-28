"""
Irons the lumps out of the Kvarn 240's sides (the front wings, the doors and the rear wings) in kvarn240.blend,
which the AI-generated mesh left, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/sides.py

The sides are nearly flat, so a smooth surface |x| = F(y, z) is fitted to the side-facing paint vertices of the
body and the doors of each side together (as blender/henryTurbo4x4Meshy/wings.py does for one wing), and every
vertex is moved sideways onto it. The fit is a polynomial in height and length plus a flare round each wheel arch and the waistline's profile, so
the waistline stays crisp while the lumps go.
The move fades in over a few centimetres from everything that must stay put: the wheel arches, the sill and the
shoulder where the side turns a corner, the glass, the lamps and the bumpers. The seams between the body and the
doors move with the surface, the same on both parts, so they stay closed.
"""

from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

Z = (1.45, -2.15)  # from behind the headlamp back to where the side starts turning into the tail
Y = (-0.27, 0.30)  # from above the sill's tuck up to under the shoulder
SIDE = 0.6  # how square to the side a vertex's normal must be (|n.x|) to count as side
# The axles (z, y), the arches' radius and how far their flare reaches.
ARCHES = [(1.0725, -0.2545, 0.345, 0.2), (-1.404, -0.2545, 0.345, 0.2)]
LIP = 0.02  # how far out from the arch's edge the side starts (the lip and the wheel well inside stay put)
# The waistline: a ridge at y = 0.18 with a shallow groove under it at 0.13. Its cross-section is fitted as a
# piecewise linear profile on these heights, the same all along the side but for a linear change in depth.
WAIST = np.arange(0.09, 0.2401, 0.02)
FADE = 0.1  # distance over which the move fades in from the pinned vertices
FIXED = ('body_bumper_front', 'body_bumper_rear', 'body_bootlid', 'headlamp_L', 'headlamp_R', 'taillamp_L',
         'taillamp_R', 'grille')


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def terms(y, z):
    # A polynomial in height (cubic) and length (up to the fifth power), the flare round each wheel arch (terms
    # that fade out with the distance from the arch's edge) and the waistline's profile.
    t = [y ** i * z ** j for i in range(4) for j in range(6) if i + j <= 6]
    for az, ay, r0, reach in ARCHES:
        r = np.hypot(z - az, y - ay)
        flare = np.clip(1 - (r - r0) / reach, 0, 1) ** 2
        t += [flare, flare * y, flare * z]
    step = WAIST[1] - WAIST[0]
    for h in WAIST:
        hat = np.clip(1 - np.abs(y - h) / step, 0, 1)
        t += [hat, hat * z]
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
        bm.verts.ensure_lookup_table()
        meshes.append((me, bm, [m.name for m in me.materials].index('paint')))
    nodes = [(k, v) for k, (_, bm, _) in enumerate(meshes) for v in bm.verts]
    index = {(k, v.index): i for i, (k, v) in enumerate(nodes)}
    seams = KDTree(len(nodes))
    for i, (_, v) in enumerate(nodes):
        seams.insert(v.co, i)
    seams.balance()
    twins = [[j for _, j, _ in seams.find_range(v.co, 1e-4) if nodes[j][0] != k] for k, v in nodes]

    def inside(k, v):
        c, nrm = to_car(v.co), to_car(v.normal)
        return (Z[1] < c.z < Z[0] and Y[0] < c.y < Y[1] and nrm.x * sign > SIDE and c.x * sign > 0.7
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
    side =[i for i, (k, v) in enumerate(nodes) if inside(k, v)]
    c = np.array([to_car(nodes[i][1].co) for i in side])
    ax, y, z = np.abs(c[:, 0]), c[:, 1], c[:, 2]
    coef, *_ = np.linalg.lstsq(terms(y, z), ax, rcond=None)
    fit = terms(y, z) @ coef
    moved = 0.0
    for i, f, a in zip(side, fit, ax):
        t = min(1.0, dist[i] / FADE)
        d = (f - a) * t * t * (3 - 2 * t)
        nodes[i][1].co.x += d * sign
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
