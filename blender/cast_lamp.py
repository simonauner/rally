"""
What is inside a lamp, as rings turned round its axis: a bezel, a shadow line, a reflector bowl, a bulb and the
housing behind. The source never has it (an AI mesh's lamp is a lump with a picture on it), so it is laid in
behind the cast lens, which the game draws clear when the model has any ('lens', carMesh.ts).

    from cast_lamp import unit
    points, by_colour = unit(centre, aim, up, (half_width, half_height), SECTIONS)
    put('headlight_L', None, points, by_colour)

A unit is a profile turned round an axis, like cast.py's turned(), but along any direction and with an outline
that is an ellipse or a rounder box (`power`) instead of a circle. `sections` runs from the outside in: each is
(k, depth, colour), where k is how far out from the axis (1 is the outline itself, 0 the axis; a pair is how far
out along and across, for a frame of one width all round) and depth is
metres along `aim`, towards whoever looks at the lamp (negative is behind the plane through `centre`). The colour
is that of the band from this section to the next, and the last section's is not used. Every band faces to the
right of the way the profile runs, the same rule for all of them:

    outer rim -> inwards on a flat plate faces forwards, a wall running back faces the axis, a bowl's inside faces
    the viewer.

So a cup is written from its rim down its wall and across its floor, and everything the viewer is meant to see
is on the profile's right as it is walked. The game draws a face's back in a dark colour, which shows up at once
if a band is the wrong way round (blender/cast_review.py's pictures).

The method is Strada's (https://github.com/Leonxlnx/Strada, MIT, art/coachwork.py's lampCartridge): a table of
(how far out, how deep) pairs turned into ring after ring, one material to a band. The numbers here are this
game's own.
"""

import numpy as np


def unit(centre, aim, up, half, sections, sides=40, power=2.0, outer=None, outline=None):
    """The points and the triangles by colour of a lamp unit. `centre` is on its axis; `aim` the direction the lamp
    looks, `up` roughly its upper side; `half` its outline's half width and half height (m); `power` 2 for an
    ellipse, 4 for a rounded box; `outer` is `power` for the end on the right of `aim` and `up` (a lamp whose one end
    is a straight edge against its neighbour). `outline`, from outline() below, is the outline itself in metres, and then
    `half`, `power` and `outer` are not used. Points are in the frame of `centre`."""
    centre = np.asarray(centre, float)
    aim = np.asarray(aim, float) / np.linalg.norm(aim)
    right = np.cross(up, aim)
    right /= np.linalg.norm(right)
    high = np.cross(aim, right)
    if outline is not None:
        sides = len(outline)
        across, along = outline[:, 0], outline[:, 1]
        half = (1.0, 1.0)
    turn = 2 * np.pi * np.arange(sides) / sides
    exponent = np.where(np.cos(turn) > 0, 2 / (outer or power), 2 / power)
    if outline is None:
        across = np.sign(np.cos(turn)) * np.abs(np.cos(turn)) ** exponent
        along = np.sign(np.sin(turn)) * np.abs(np.sin(turn)) ** exponent
    size = np.mean(half) if outline is None else np.ptp(outline, axis=0).mean() / 2
    points, rings = [], []
    for k, depth, _ in sections:
        if np.any(k):
            rings.append(len(points) + np.arange(sides))
            kx, ky = np.broadcast_to(k, 2)
            points += [centre + aim * depth + half[0] * kx * c * right + half[1] * ky * s * high
                       for c, s in zip(across, along)]
        else:
            rings.append(np.array([len(points)] * sides))
            points.append(centre + aim * depth)
    points = np.array(points)
    by_colour = {}
    for (k0, d0, colour), (k1, d1, _), a, b in zip(sections, sections[1:], rings, rings[1:]):
        want = (d1 - d0, -np.mean(np.subtract(k1, k0)) * size)  # the wanted normal's (radial, along the axis) parts: right of the profile
        for i in range(sides):
            j = (i + 1) % sides
            quads = [(a[i], b[i], b[j]), (a[i], b[j], a[j])]
            for tri in quads:
                p = points[list(tri)]
                n = np.cross(p[1] - p[0], p[2] - p[0])
                if np.linalg.norm(n) < 1e-12:
                    continue  # a point on the axis makes one of the two triangles nothing
                mid = p.mean(axis=0)
                out = mid - centre - aim * ((mid - centre) @ aim)
                out = out / np.linalg.norm(out) if np.linalg.norm(out) > 1e-9 else out
                wanted = want[0] * out + want[1] * aim
                by_colour.setdefault(colour, []).append(tri if n @ wanted >= 0 else tri[::-1])
    return points, by_colour


def together(*units):
    """Several units as one set of points and triangles by colour, for one call of put()."""
    points, by_colour, first = [], {}, 0
    for p, groups in units:
        points.append(p)
        for colour, faces in groups.items():
            by_colour.setdefault(colour, []).extend(tuple(int(i) + first for i in f) for f in faces)
        first += len(p)
    return np.vstack(points), by_colour


def outline(loop, centre, aim, up, longest=0.015):
    """The outline of a closed line of 3-D points `loop` seen along `aim`, as the (across, along) metres from `centre`
    that unit() takes: round the way unit() turns, from the right-hand end, with every segment longer than `longest`
    split so that a straight edge has points enough and a corner keeps its own."""
    aim = np.asarray(aim, float) / np.linalg.norm(aim)
    right = np.cross(up, aim)
    right /= np.linalg.norm(right)
    high = np.cross(aim, right)
    flat = np.array([[(p - centre) @ right, (p - centre) @ high] for p in np.asarray(loop, float)])
    if np.allclose(flat[0], flat[-1]):
        flat = flat[:-1]
    if np.sum(flat[:, 0] * np.roll(flat[:, 1], -1) - np.roll(flat[:, 0], -1) * flat[:, 1]) < 0:
        flat = flat[::-1]  # anticlockwise, as unit()'s turn
    points = []
    for a, b in zip(flat, np.roll(flat, -1, axis=0)):
        n = max(1, int(np.ceil(np.linalg.norm(b - a) / longest)))
        points += [a + (b - a) * i / n for i in range(n)]
    points = np.array(points)
    return np.roll(points, -int(np.argmin(np.abs(np.arctan2(points[:, 1], points[:, 0])))), axis=0)


def middle(loop, centre, aim, up):
    """The point on the plane through `centre` that is the middle of the extent of the closed 3-D line `loop` seen along
    `aim`: a lens's own points are not spread evenly round their mean, and a bowl turned round the mean sits off-centre."""
    aim = np.asarray(aim, float) / np.linalg.norm(aim)
    right = np.cross(up, aim)
    right /= np.linalg.norm(right)
    high = np.cross(aim, right)
    flat = np.array([[(p - centre) @ right, (p - centre) @ high] for p in np.asarray(loop, float)])
    across, along = (flat.min(axis=0) + flat.max(axis=0)) / 2
    return np.asarray(centre, float) + across * right + along * high


def edge(faces):
    """The one closed line round a set of faces (each a tuple of point numbers): the edges that only one of them has,
    chained into the order they run in, as point numbers. Several loops (a hole in the set) are an error."""
    count = {}
    for f in faces:
        for a, b in zip(f, f[1:] + f[:1]):
            count[tuple(sorted((a, b)))] = count.get(tuple(sorted((a, b))), 0) + 1
    ends = {}
    for a, b in (e for e, c in count.items() if c == 1):
        ends.setdefault(a, []).append(b)
        ends.setdefault(b, []).append(a)
    line, last = [next(iter(ends))], None
    while True:
        ahead = [n for n in ends[line[-1]] if n != last]
        if not ahead or ahead[0] == line[0]:
            break
        last = line[-1]
        line.append(ahead[0])
    assert len(line) == len(ends), "the faces' edge is not one closed line"
    return line

