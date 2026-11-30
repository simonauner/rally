"""
Shared by the cars' panel scripts (blender/volpeTurbo/roof.py, blender/hoshi4wd/bonnet.py, ...): moves a panel's
vertices onto a smooth surface fitted to them, as the Volpe's doors.py does for its doors (smooth), or smooths a small
area no surface fits (taubin). Import it from a script run with blender -P, with this folder (blender/) put on the
path.

The surface gives one coordinate (the value) as a function of the other two, e.g. the height of a roof from its width
and length. It is fitted by least squares to the panel's vertices that face along the value's axis, the vertices
are first relaxed along it (the mesh is folded: vertices pushed past their neighbours, which a move along the axis
can't undo) and then moved along the axis onto it. The move fades in over FADE (distance along the edges) from the
pinned vertices: those outside the panel, on a part's open edge, on faces of other colours, or shared with a part
that isn't smoothed. Vertices shared between the smoothed parts (their seams) move together, and the seams' lines
stay where they are.
"""

from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils.kdtree import KDTree


def to_car(v):
    return np.array((v.x, v.z, -v.y))


def from_car(c):
    return c[0], -c[2], c[1]


def smooth(names, inside, terms, axis, sign=1, square=0.6, move=0.0, fade=0.06, relax=15, reach=0.03, colours=('paint',),
           clamp=None, limit=None, frame=None, label=''):
    """
    Smooths the panel spread over the parts `names` (all with identity transforms).

    inside(c) says whether a vertex at car coordinates c (x left, y up, z forward) belongs to the panel. The value is
    car coordinate `axis` times `sign` (sign -1 for a right side or an underside), fitted as terms(u, w) @ coef where
    u and w are the other two car coordinates in order. A vertex counts for the fit when its normal along the axis
    (times sign) is above `square`, and moves when it is above `move` (the best of a seam's twins). clamp=(lo, hi) keeps
    the moved value within that range, and `limit` caps how far a vertex moves along the axis. The relaxing moves a vertex at most `reach` along the surface: the folds are
    small, and on a sparse flat area it would slide vertices far. A rounding between two faces (a shoulder) is fitted
    in a turned frame: `frame`, a rotation whose rows are the frame's axes in car coordinates, and then `axis`,
    the value and the terms are in that frame's coordinates (inside() still gets car coordinates). Returns the fit's
    coefficients.
    """
    rot = np.eye(3) if frame is None else np.asarray(frame, float)

    def local(v):
        return rot @ to_car(v)

    def back(p):
        return from_car(rot.T @ p)

    others = [i for i in range(3) if i != axis]
    meshes = []
    for n in names:
        o = bpy.data.objects[n]
        assert o.matrix_world.is_identity, n
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.verts.ensure_lookup_table()
        ok = {i for i, m in enumerate(o.data.materials) if m.name in colours}
        meshes.append((o.data, bm, ok))
    # Vertices of the other parts' meshes pin the panel's vertices they touch.
    rest = [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in names]
    fixed = KDTree(sum(len(o.data.vertices) for o in rest) or 1)
    i = 0
    for o in rest:
        for v in o.data.vertices:
            fixed.insert(o.matrix_world @ v.co, i)
            i += 1
    fixed.balance()
    nodes = [(k, v) for k, (_, bm, _) in enumerate(meshes) for v in bm.verts]
    index = {(k, v.index): i for i, (k, v) in enumerate(nodes)}
    seams = KDTree(len(nodes))
    for i, (_, v) in enumerate(nodes):
        seams.insert(v.co, i)
    seams.balance()
    twins = [[j for _, j, _ in seams.find_range(v.co, 1e-4) if j != i] for i, (k, v) in enumerate(nodes)]
    facing = [max(local(nodes[j][1].normal)[axis] * sign for j in [i] + twins[i]) for i in range(len(nodes))]

    def member(i, limit=move):
        k, v = nodes[i]
        return (inside(to_car(v.co)) and facing[i] > limit
                and all(f.material_index in meshes[k][2] for f in v.link_faces))

    pinned = [not member(i) or (v.is_boundary and not twins[i]) or fixed.find(v.co)[2] < 1e-4
              for i, (k, v) in enumerate(nodes)]
    for i in range(len(nodes)):
        if any(pinned[j] for j in twins[i]):
            pinned[i] = True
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
    panel = [i for i in range(len(nodes)) if member(i)]
    c = np.array([local(nodes[i][1].co) for i in panel])
    val = c[:, axis] * sign
    fit_on = np.array([member(i, square) for i in panel])
    coef, *_ = np.linalg.lstsq(terms(c[fit_on, others[0]], c[fit_on, others[1]]), val[fit_on], rcond=None)
    res = terms(c[:, others[0]], c[:, others[1]]) @ coef - val
    t = np.clip(np.array([dist[i] for i in panel]) / fade, 0, 1)
    t = t * t * (3 - 2 * t)
    # Relax along the surface; seam vertices and those on a colour edge stay put, so the seams' and colour fields'
    # lines (cut straight by the conversion) don't wander.
    near = {i: [index[(nodes[i][0], e.other_vert(nodes[i][1]).index)] for e in nodes[i][1].link_edges] for i in panel}
    edge = {i for i in panel if len({f.material_index for f in nodes[i][1].link_faces}) > 1}
    pos = {i: local(v.co) for i, (k, v) in enumerate(nodes)}
    start = dict(pos)
    for _ in range(relax):
        new = {}
        for i, w in zip(panel, t):
            if twins[i] or i in edge or w == 0:
                continue
            m = np.mean([pos[j] for j in near[i]], 0)
            p = pos[i].copy()
            p[others] += 0.5 * w * (m[others] - p[others])
            step = p[others] - start[i][others]
            p[others] = start[i][others] + step * min(1.0, reach / max(np.linalg.norm(step), 1e-9))
            new[i] = p
        pos.update(new)
    c2 = np.array([pos[i] for i in panel])
    fit = terms(c2[:, others[0]], c2[:, others[1]]) @ coef
    if clamp:
        fit = np.clip(fit, *clamp)
    if limit:
        fit = val + np.clip(fit - val, -limit, limit)
    moved = 0.0
    for n, (i, f, a, w) in enumerate(zip(panel, fit, val, t)):
        p = c2[n].copy()
        p[axis] = (a + (f - a) * w) * sign
        moved = max(moved, float(np.abs(p - local(nodes[i][1].co)).max()))
        nodes[i][1].co = back(p)
    print(f'{label}: vertices {len(panel)} (fit on {fit_on.sum()}), residual rms '
          f'{np.sqrt(np.mean(res[fit_on] ** 2)) * 1000:.1f} mm, largest move {moved * 1000:.0f} mm')
    for me, bm, _ in meshes:
        bm.to_mesh(me)
        bm.free()
        me.update()
        me.set_sharp_from_angle(angle=0.7)
    return coef


def taubin(names, inside, rounds=30, fade=0.04, axes=(0, 1, 2), colours=('paint',), label='', steps=(0.5, -0.53)):
    """
    Smooths the vertices of the parts `names` (one name or several) for which inside(c) holds (car coordinates c) with
    Taubin's method: a shrinking step towards the neighbours' mean, then a growing one away from it, which keeps the
    shape's volume and its larger curves. For a small area that no single surface fits (a junction of three faces, a
    thin plate). Only vertices whose faces all have the `colours` move. Vertices shared between the parts (their
    seams) move together; the move fades in over `fade` from what stays put: the area's edge, other colours, open
    edges and vertices shared with other parts. Only the car coordinates in `axes` move: along a long thin part (a
    spoiler's wing) the vertices would otherwise slide far along it. steps=(0.5,) leaves out the growing step: plain
    Laplacian smoothing, which shrinks, but flattens folded flaps that Taubin's method keeps.
    """
    names = [names] if isinstance(names, str) else list(names)
    keep = np.array([i in axes for i in range(3)], float)
    rest = [o for o in bpy.data.objects if o.type == 'MESH' and o.name not in names]
    fixed = KDTree(sum(len(o.data.vertices) for o in rest) or 1)
    i = 0
    for o in rest:
        for v in o.data.vertices:
            fixed.insert(o.matrix_world @ v.co, i)
            i += 1
    fixed.balance()
    meshes = []
    for n in names:
        o = bpy.data.objects[n]
        assert o.matrix_world.is_identity, n
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bm.verts.ensure_lookup_table()
        meshes.append((o.data, bm, {i for i, m in enumerate(o.data.materials) if m.name in colours}))
    nodes = [(k, v) for k, (_, bm, _) in enumerate(meshes) for v in bm.verts]
    index = {(k, v.index): i for i, (k, v) in enumerate(nodes)}
    seams = KDTree(len(nodes))
    for i, (_, v) in enumerate(nodes):
        seams.insert(v.co, i)
    seams.balance()
    # A vertex and its twins on the seams form a group, which moves as one.
    group = [min([i] + [j for _, j, _ in seams.find_range(v.co, 1e-4)]) for i, (_, v) in enumerate(nodes)]
    members = {}
    for i, g in enumerate(group):
        members.setdefault(g, []).append(i)
    alone = {g: len(m) == 1 for g, m in members.items()}

    def ok(i):
        k, v = nodes[i]
        return (inside(to_car(v.co)) and not (v.is_boundary and alone[group[i]])
                and all(f.material_index in meshes[k][2] for f in v.link_faces) and fixed.find(v.co)[2] > 1e-4)

    free = {g: all(ok(i) for i in m) for g, m in members.items()}
    near = {g: {} for g in members}
    for i, (k, v) in enumerate(nodes):
        for e in v.link_edges:
            j = group[index[(k, e.other_vert(v).index)]]
            if j != group[i]:
                near[group[i]][j] = e.calc_length()
    dist = {g: float('inf') if f else 0.0 for g, f in free.items()}
    todo = deque(g for g, f in free.items() if not f)
    while todo:
        g = todo.popleft()
        for h, d in near[g].items():
            if dist[g] + d < dist[h]:
                dist[h] = dist[g] + d
                todo.append(h)
    moving = [g for g, f in free.items() if f]
    pos = {g: np.array(nodes[g][1].co) for g in members}
    start = {g: pos[g].copy() for g in moving}
    weight = {g: min(1.0, dist[g] / fade) for g in moving}
    to_local = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)  # Blender to car coordinates
    mask = to_local.T @ np.diag(keep) @ to_local  # keeps the allowed car axes, in Blender coordinates
    for _ in range(rounds):
        for k in steps:
            mean = {g: np.mean([pos[h] for h in near[g]], 0) for g in moving}
            for g in moving:
                pos[g] = pos[g] + mask @ (k * weight[g] * (mean[g] - pos[g]))
    moved = [float(np.linalg.norm(pos[g] - start[g])) for g in moving] or [0.0]
    print(f'{label}: moved {len(moving)} vertices, median {np.median(moved) * 1000:.1f} mm, '
          f'largest {max(moved) * 1000:.0f} mm')
    for g in moving:
        for i in members[g]:
            nodes[i][1].co = pos[g].tolist()
    for me, bm, _ in meshes:
        bm.to_mesh(me)
        bm.free()
        me.update()
        me.set_sharp_from_angle(angle=0.7)
