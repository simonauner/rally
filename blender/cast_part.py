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

Everything is in Blender's frame: X the car's left, -Y forwards, Z up. The part faces forwards, and is neither turned
nor scaled unevenly: it is scaled so that its edge has the opening's area seen from the front, moved to the opening's
middle, and its edge then drawn out to the opening.
"""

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
