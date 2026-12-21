"""
A part from a model of its own (a headlamp unit with its bowls), fitted in the opening the car's panels leave for it.
Such a model is light already and keeps its own triangles: what makes it worth having (a bowl, a wall running back)
is no surface a view sees, so it is not cast. See "A detail from a model of its own" in the car-cast skill's
references/measuring.md. The method is the Sora II 2.0 Rally's headlamp's (blender/soraRally/cast_body.py, which has
its own copy).

    co, drawn, rim, scale = fitted(points, opening, 0.004)
    move = drawn(co)
    move[bowl] = drawn(middle[None])  # what is round on the car moves as one piece
    keep = shown(co + move, tris, rim)

A part can also be delivered finished: worked over by hand or by another tool from the car's own .blend, in its place
on the car. It is kept as blender/<carId>/parts/<part>.blend, one object of the part's name, and takes the place of
the recipe's own last of all, so that it is still there after the next build:

    delivered(os.path.join(here, 'parts'))

Everything is in Blender's frame: X the car's left, -Y forwards, Z up. The part faces forwards, and is neither turned
nor scaled unevenly: it is scaled so that its edge has the opening's area seen from the front, moved to the opening's
middle, and its edge then drawn out to the opening.
"""

import os

import bmesh
import bpy
import numpy as np


def facing(points):
    """The way a flat ring or slab of 3-D points faces: the direction it is thinnest in, turned forwards."""
    normal = np.linalg.svd(points - points.mean(axis=0), full_matrices=False)[2][2]
    return -normal if normal[1] > 0 else normal


def square_on(points, normal):
    """3-D points seen along `normal`: (to the right, up)."""
    up = np.array([0, 0, 1.0]) - normal[2] * normal
    up /= np.linalg.norm(up)
    return np.column_stack([points @ np.cross(up, normal), points @ up])


def middle_of(flat_loop):
    """The middle of a closed line's area, and the area."""
    x, y = flat_loop.T
    cross = x * np.roll(y, -1) - np.roll(x, -1) * y
    return np.array([((x + np.roll(x, -1)) * cross).sum(), ((y + np.roll(y, -1)) * cross).sum()]) / (3 * cross.sum()), abs(cross.sum()) / 2


def ring(loop, flat_loop, turns):
    """A closed line of 3-D points, which seen as `flat_loop` goes once round its middle, at each of the angles
    `turns` from that middle: the furthest point of it in that direction."""
    a = flat_loop - middle_of(flat_loop)[0]
    step, on = np.roll(a, -1, axis=0) - a, np.roll(loop, -1, axis=0) - loop
    found = []
    for turn in turns:
        d = np.array([np.cos(turn), np.sin(turn)])
        with np.errstate(divide='ignore', invalid='ignore'):
            reach = (a[:, 0] * step[:, 1] - a[:, 1] * step[:, 0]) / (d[0] * step[:, 1] - d[1] * step[:, 0])
            share = np.where(np.abs(step[:, 0]) > np.abs(step[:, 1]), (reach * d[0] - a[:, 0]) / step[:, 0],
                             (reach * d[1] - a[:, 1]) / step[:, 1])
        ok = (reach > 0) & (share >= 0) & (share <= 1)
        i = np.nonzero(ok)[0][np.argmax(reach[ok])]
        found.append(loop[i] + share[i] * on[i])
    return np.array(found)


def fitted(co, opening, gap=0.0, steps=96):
    """The part's points `co` scaled and moved into `opening` (a closed line of 3-D points, a seam the car's panels
    end on), and what is needed to draw its edge out to it: (the points, drawn, the opening's line `gap` inside it at
    `steps` angles, the scale). drawn(points) is how far each of those points moves: a point of the part's own edge
    to the opening's point in the same direction from the middle, every other point by what the edge's points near
    it move (the even part of it, a plane, taken first). A point moves by where it lies seen from the front alone, so
    a wall running straight back stays straight."""
    opening = opening[:-1] if np.allclose(opening[0], opening[-1]) else opening
    turns = 2 * np.pi * np.arange(steps) / steps
    # The part's own edge: seen square on to its face, in each direction its outermost points (within 2 % of its
    # half width) and of those the one furthest forward, which is where its face turns into its side.
    face = facing(co)
    seen, forward = square_on(co, face), co @ face
    picked = []
    for turn in turns:
        reach = seen @ [np.cos(turn), np.sin(turn)]
        outer = np.nonzero(reach > reach.max() - 0.02 * np.ptp(seen[:, 0]) / 2)[0]
        picked.append(outer[np.argmax(forward[outer])])
    picked = np.array([i for i, j in zip(picked, np.roll(picked, 1)) if i != j])
    scale = np.sqrt(middle_of(opening[:, [0, 2]])[1] / middle_of(co[picked][:, [0, 2]])[1])
    lens = facing(opening)
    rim = ring(opening, square_on(opening, lens), turns)
    rim = rim.mean(axis=0) + (rim - rim.mean(axis=0)) * (1 - gap / np.linalg.norm(rim - rim.mean(axis=0), axis=1))[:, None]
    edge = scale * ring(co[picked], square_on(co[picked], face), turns)
    co = scale * co + rim.mean(axis=0) - edge.mean(axis=0)
    edge += rim.mean(axis=0) - edge.mean(axis=0)
    moved = rim - edge
    plane = np.column_stack([edge[:, [0, 2]], np.ones(len(edge))])
    even = np.linalg.lstsq(plane, moved, rcond=None)[0]
    rest = moved - plane @ even

    def drawn(points):
        flat_points = points[:, [0, 2]]
        weight = 1 / (np.linalg.norm(flat_points[:, None] - edge[None][..., [0, 2]], axis=2) ** 3 + 1e-9)
        return np.column_stack([flat_points, np.ones(len(points))]) @ even + weight @ rest / weight.sum(axis=1)[:, None]

    yaw = lambda n: np.degrees(np.arctan2(n[0], -n[1]))  # noqa: E731
    print(f'cast_part: the part faces {yaw(face):.0f} degrees out and the opening {yaw(lens):.0f}; scaled {scale:.4f}, its edge moved '
          f'{np.linalg.norm(moved, axis=1).mean() * 1000:.0f} mm on to the opening (at most {np.linalg.norm(moved, axis=1).max() * 1000:.0f})')
    return co, drawn, rim, scale


def shown(co, tris, rim):
    """Which of the fitted part's triangles the car does not hide: not its back, and not what lies outside the
    opening's edge or more than 2 cm behind it beside it, seen from the front."""
    normal = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]
    to = middle_of(rim[:, [0, 2]])[0]
    round_rim = np.arctan2(*(rim[:, [0, 2]] - to).T[::-1]) % (2 * np.pi)
    order = np.argsort(round_rim)
    off = co[:, [0, 2]] - to
    turn = np.arctan2(off[:, 1], off[:, 0]) % (2 * np.pi)
    out = np.linalg.norm(off, axis=1) / np.interp(turn, round_rim[order], np.linalg.norm(rim[:, [0, 2]] - to, axis=1)[order], period=2 * np.pi)
    behind = co[:, 1] - np.interp(turn, round_rim[order], rim[order, 1], period=2 * np.pi)
    hidden = ((out > 1.002) | ((out > 0.9) & (behind > 0.02)))[tris].all(axis=1)
    return (normal[:, 1] < 0.25) & ~hidden


def delivered(folder):
    """Puts each part delivered finished in `folder` in the place of the car's own part of the same name."""
    for name in sorted(f[:-6] for f in os.listdir(folder) if f.endswith('.blend')):
        old = bpy.data.objects[name]
        old.name = name + ' (built)'
        with bpy.data.libraries.load(os.path.join(folder, name + '.blend')) as (_, taken):
            taken.objects = [name]
        new, mesh = taken.objects[0], old.data
        assert not new.modifiers and np.allclose(new.matrix_basis, old.matrix_basis), f'{name}: not where the part it replaces is'
        for slot in new.material_slots:
            slot.material = bpy.data.materials.get(slot.material.name.split('.')[0], slot.material)  # the car's own, by its name, if it has one
        # The exporter keeps the edges marked sharp only between smooth-shaded faces: between flat ones the game evens them out.
        new.data.polygons.foreach_set('use_smooth', [True] * len(new.data.polygons))
        for collection in old.users_collection:
            collection.objects.link(new)
        print(f'{name}: the delivered part, {sum(len(p.vertices) - 2 for p in new.data.polygons)} triangles for '
              f'{sum(len(p.vertices) - 2 for p in mesh.polygons)}')
        bpy.data.objects.remove(old)
        bpy.data.meshes.remove(mesh)


def closed(name, beside, reach=0.012):
    """Folds the open edge of the delivered part `name` in to the parts `beside` it, where its own edge has no fold and one
    would see in through the gap: from each point of it within `reach` of the open edge of one of them (the end of its
    rolled edge) a face to the nearest place on that edge."""
    ends = []
    for other in (bpy.data.objects[n] for n in beside):
        used = {}
        for face in other.data.polygons:
            for edge in face.edge_keys:
                used[edge] = used.get(edge, 0) + 1
        ends += [[other.matrix_basis @ other.data.vertices[i].co for i in edge] for edge, faces in used.items() if faces == 1]
    a, b = np.array(ends).transpose(1, 0, 2)
    mesh = bpy.data.objects[name].data
    part = bmesh.new()
    part.from_mesh(mesh)
    lip = part.faces.layers.bool.get('lip') or part.faces.layers.bool.new('lip')
    fold = {}
    for v in [v for v in part.verts if v.is_boundary]:
        along = np.clip(((np.array(v.co) - a) * (b - a)).sum(axis=1) / np.maximum(((b - a) ** 2).sum(axis=1), 1e-12), 0, 1)
        on = a + along[:, None] * (b - a)
        away = np.linalg.norm(on - v.co, axis=1)
        if 0.001 < away.min() < reach:
            fold[v] = on[away.argmin()]
    rim = [e for e in part.edges if e.is_boundary and all(v in fold for v in e.verts)]
    low = {v: part.verts.new(fold[v]) for v in {v for e in rim for v in e.verts}}
    for e in rim:
        v, w = (loop.vert for loop in (e.link_loops[0], e.link_loops[0].link_loop_next))
        for corners in ((w, v, low[v]), (w, low[v], low[w])):
            if (corners[1].co - corners[0].co).cross(corners[2].co - corners[0].co).length > 1e-6:
                face = part.faces.new(corners)
                face[lip], face.smooth, face.material_index = True, True, e.link_faces[0].material_index
        e.smooth = False
    part.to_mesh(mesh)
    part.free()
    print(f'cast_part: {name}: {len(rim)} edges folded in to {", ".join(beside)}')


def lower_edge(path, line, below=0.04):
    """The line of 3-D points `line` along a part's lower edge, moved up or down to the open edge of the part
    delivered in the file `path`: to the nearest of it seen from above, of what is within `below` in height."""
    before = {kind: set(getattr(bpy.data, kind)) for kind in ('meshes', 'materials')}
    with bpy.data.libraries.load(path) as (found, taken):
        taken.meshes = found.meshes
    mesh = taken.meshes[0]
    co, used = np.array([v.co for v in mesh.vertices]), {}
    for face in mesh.polygons:
        for edge in face.edge_keys:
            used[edge] = used.get(edge, 0) + 1
    a, b = (co[[edge[k] for edge, faces in used.items() if faces == 1]] for k in (0, 1))
    for kind, had in before.items():  # nothing of the file stays behind in the car's
        bpy.data.batch_remove([block for block in getattr(bpy.data, kind) if block not in had])
    out = []
    for p in line:
        along = np.clip(((p - a)[:, :2] * (b - a)[:, :2]).sum(axis=1) / np.maximum(((b - a)[:, :2] ** 2).sum(axis=1), 1e-12), 0, 1)
        on = a + along[:, None] * (b - a)
        away = np.where(np.abs(on[:, 2] - p[2]) < below, np.linalg.norm((on - p)[:, :2], axis=1), np.inf)
        out.append(on[away.argmin()] if away.min() < below else p)
    out = np.array(out)
    print(f'cast_part: the lower edge moved {1000 * np.abs(out - line).max():.1f} mm at most')
    return out
