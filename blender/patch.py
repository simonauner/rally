"""
Shared by the cars' scripts that replace a panel with a patch of few polygons bent to fit the car's
high-resolution source (blender/kvarn240/glass.py, panels.py). Import it from a script run with blender -P, with
this folder (blender/) put on the path.

The source is the car's high-resolution mesh in the game model's frame (blender/smooth_panels.py, then
blender/align_source.py). A panel is drawn in one view, as in blender/outline.py: 'top' as car (x, z), 'side' as
car (z, y), on the left side (side=1) or the right (side=-1), 'front' or 'rear' as car (x, y), or unrolled round
the car's end, for a bumper with its corners (see frame()). Its outline is four sides in order round it, each a
line of points; their corners are rounded (Chaikin's method, the ends kept), since they come from the few points
they were measured at.

The patch is a grid between the four sides. It starts as one cell (two triangles) and gets one more column or row
at a time, through the place where it is furthest from the panel, until no point of the panel is further than
`tolerance` from it or another step would pass `limit` triangles. The distance counts both the surface (the grid's
flat cells against the curved panel) and the outline (the grid's straight edges against the outline's curves).

The surface it is bent to is a polynomial fitted to the source inside the outline, without the points that stand
off it (wipers, a mirror in front of the glass), so glass comes out as smooth as glass should be. A panel with a
shape of its own (a bonnet's bulge) gets `detail`: what the polynomial misses, blurred over that distance and
without what stands off the blur, is added to it. Of what stands off the blur, a large piece is the panel's own
shape too (a shoulder rolling in under a window, a crease) and is added as it is; a small one is a detail (a
handle, a washer jet, a shut line's groove) and is left out.

The shell's old faces under the patch are cut along its rim and taken out, and the cut's vertices are moved onto the
rim, so the patch sits in a hole of its own shape. The faces of earlier patches are left alone (they carry a face
attribute 'patch'): two patches along the same edge each draw it with their own points, and would otherwise nick
each other.

A detail sunk into the panel (an air vent) is made the same way, from the source and with few polygons: `recesses`
names a point in each. Its outline is found on the source, as where the source leaves the fitted surface along
rays out from that point, and thinned to the fewest points that follow it within 3 mm. The patch gets a hole
along it, and in the hole a tray: a wall down to a floor as deep as the source is there, in the detail's colour.
Where the source gives no outline to find (a vent full of louvres, a scoop that fades into the panel) the detail's
outline is given instead of a point. The panel's surface is then fitted without it and carried on across it from
round it. A detail that stands up from that surface (a scoop) gets a lid in place of the tray's floor: along each
line from its outline to its middle, the lid's edge is where the source has come up and levels off, and lies on
the source.

A detail the car is known by (a scoop with its mouth) can be given as four sides instead, and gets a patch of its
own: a grid grown the same way, to its own limit of triangles, but bent to the source as it is, so the mouth comes
out as far as the triangles reach.

A lamp that is part of the panel's surface (a headlamp in the nose) is a field (`fields`): the patch is cut along
its outline and gets the lamp's colour inside, with no step.

A louvred vent is a tray with slats in it (`vents`). An AI-generated source has its louvres as ripples a few
millimetres high, which no grid catches and no black shows, so only their number is taken from the source: the
ripples across the vent's middle are counted. Each slat is a ramp from the floor up to a quarter of the depth under
the surface, in a colour of its own, and a steep back down to the floor.
"""

import itertools

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from outline import crosses

REACH = 0.06  # the shell's faces this close to the panel's surface are the old panel (and its wipers)
STEP = 0.01  # between the points the source is measured at
FINE = 0.0025  # and for a detail with a patch of its own


def load(path):
    """The source's points and triangles. Nothing of the source stays behind in the car's file: its materials and
    textures would be saved with the car, and the textures carry the real car's badges."""
    with bpy.data.libraries.load(path) as (src, dst):
        dst.meshes = src.meshes
    high = max(dst.meshes, key=lambda m: len(m.vertices))
    co = np.empty(len(high.vertices) * 3)
    high.vertices.foreach_get('co', co)
    tris = np.empty(len(high.polygons) * 3, dtype=np.int64)
    high.polygons.foreach_get('vertices', tris)
    bpy.data.batch_remove(dst.meshes)
    bpy.data.orphans_purge(do_recursive=True)
    return co.reshape(-1, 3), tris.reshape(-1, 3)


def along(side, at):
    """The points at the shares `at` (0 to 1) of a polyline's length."""
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(side, axis=0), axis=1))])
    return np.stack([np.interp(np.asarray(at) * d[-1], d, side[:, k]) for k in range(2)], axis=1)


def rounded(side):
    """A side with its corners rounded, as points a centimetre apart."""
    side = np.asarray(side, float)
    for _ in range(3):
        cut = np.stack([0.75 * side[:-1] + 0.25 * side[1:], 0.25 * side[:-1] + 0.75 * side[1:]], axis=1)
        side = np.vstack([side[:1], cut.reshape(-1, 2), side[-1:]])
    length = np.linalg.norm(np.diff(side, axis=0), axis=1).sum()
    return along(side, np.linspace(0, 1, int(np.ceil(length / 0.01)) + 1))


def inside(poly, pts):
    px, py = pts.T
    hit = np.zeros(len(pts), bool)
    for (a0, b0), (a1, b1) in zip(poly, np.roll(poly, -1, axis=0)):
        if b0 != b1:
            hit ^= ((b0 > py) != (b1 > py)) & (px < a0 + (py - b0) * (a1 - a0) / (b1 - b0))
    return hit


def nearest(pts, line):
    """Each point's distance to a closed polyline, the segment it is nearest to and its share along that segment."""
    a, b = line, np.roll(line, -1, axis=0)
    ab = b - a
    f = np.clip(((pts[:, None] - a) * ab).sum(axis=2) / np.maximum((ab * ab).sum(axis=1), 1e-12), 0, 1)
    d = np.linalg.norm(pts[:, None] - (a + f[..., None] * ab), axis=2)
    seg = d.argmin(axis=1)
    rows = np.arange(len(pts))
    return d[rows, seg], seg, f[rows, seg]


def terms(uv):
    return np.stack([uv[:, 0]**i * uv[:, 1]**j for i in range(5) for j in range(5 - i)], axis=1)


def blur(a, sigma):
    """A grid blurred with a Gaussian of `sigma` cells; a pair gives each axis its own."""
    for axis, s in enumerate(np.broadcast_to(sigma, 2)):  # 'full' and cut, not 'same', which gives the kernel's length on a grid narrower than it
        k = np.exp(-0.5 * (np.arange(-int(4 * s), int(4 * s) + 1) / s)**2)
        a = np.apply_along_axis(lambda x: np.convolve(x, k / k.sum())[len(k) // 2:len(k) // 2 + len(x)], axis, a)
    return a


def sample(field, lo, step, p):
    """A grid's values between its points, at 2D points; the grid starts at `lo` with `step` between its points."""
    g = np.clip((p - lo) / step, 0, np.array(field.shape) - 1.001)
    i = g.astype(int)
    f = g - i
    return (field[i[:, 0], i[:, 1]] * (1 - f[:, 0]) * (1 - f[:, 1]) + field[i[:, 0] + 1, i[:, 1]] * f[:, 0] * (1 - f[:, 1])
            + field[i[:, 0], i[:, 1] + 1] * (1 - f[:, 0]) * f[:, 1] + field[i[:, 0] + 1, i[:, 1] + 1] * f[:, 0] * f[:, 1])


def ring_of(where):
    """A detail's outline as one polygon, whether it was given as a polygon or as four sides; None for a detail
    given by a point in it."""
    if np.ndim(where[0]) == 0:
        return None
    return np.asarray(where, float) if np.ndim(where[0][0]) == 0 else np.vstack([np.asarray(x, float)[:-1] for x in where])


def large(mask, cells=100):
    """The pieces of a grid's mask that are at least `cells` cells (square centimetres) large."""
    out, seen = np.zeros_like(mask), np.zeros_like(mask)
    for start in zip(*np.nonzero(mask)):
        if seen[start]:
            continue
        seen[start] = True
        piece, todo = [], [start]
        while todo:
            i, j = todo.pop()
            piece.append((i, j))
            for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if 0 <= a < mask.shape[0] and 0 <= b < mask.shape[1] and mask[a, b] and not seen[a, b]:
                    seen[a, b] = True
                    todo.append((a, b))
        if len(piece) >= cells:
            out[tuple(np.array(piece).T)] = True
    return out


def frame(view, side=1):
    """A view's ways between the car and its 2D: lift(2D points, heights) gives Blender points, flat(Blender
    points) the 2D points and their heights, and facing(2D points) the way the panel faces at each.

    'top', 'side', 'front' and 'rear' look along one axis. ('tilt', degrees) is the side view tipped up towards the
    top view, for a shoulder that turns from one to the other: its 2D is (z, the distance up the tipped plane) and
    its height the distance out of that plane. ('tilt', degrees, turn) is that view turned `turn` degrees towards
    the rear as well (towards the front if negative), for a corner that turns three ways: its first coordinate
    runs level along the turned plane, forwards and outwards. ('round', half, length, radius, end) is unrolled round
    the car's front (end=1) or rear (end=-1), for a bumper with its corners and its returns to the wheel arches. Its
    2D is (the distance along a guide line seen from above, counted from the car's middle to the left; y), and the
    height is the distance out from the guide. The guide runs straight across at |z| = length out to |x| = half,
    turns back through a quarter circle of `radius` and runs straight back along the side: where it is straight,
    the first coordinate is the car's x, as in 'front' and 'rear'. Put it some centimetres inside the bumper all
    the way round: the closer, the less the corners are stretched.

    ('wrap', x, y, radius) is unrolled round an axis along the car through (x counted outwards on either side, y),
    for a panel that turns more than a tipped view takes (a wing from its foot under the car over its crest to the
    bonnet's shut line). Its 2D is (z, the way round the axis from level, upwards, as an arc at `radius`) and the
    height the distance out from that radius. Put the axis where the panel's faces look away from it."""
    if view == 'top':  # 2D (x, z) and the height y; Blender X = x, Y = -z, Z = y
        def lift(uv, h):
            return np.column_stack([uv[:, 0], -uv[:, 1], np.broadcast_to(h, len(uv))])

        def flat(p):
            return np.column_stack([p[:, 0], -p[:, 1]]), p[:, 2]
    elif view == 'side':  # 2D (z, y) and the width x, counted outwards on either side
        def lift(uv, h):
            return np.column_stack([side * np.broadcast_to(h, len(uv)), -uv[:, 0], uv[:, 1]])

        def flat(p):
            return np.column_stack([-p[:, 1], p[:, 2]]), side * p[:, 0]
    elif view in ('front', 'rear'):  # 2D (x, y) and the length z, counted outwards at either end
        end = 1 if view == 'front' else -1

        def lift(uv, h):
            return np.column_stack([uv[:, 0], -end * np.broadcast_to(h, len(uv)), uv[:, 1]])

        def flat(p):
            return np.column_stack([p[:, 0], p[:, 2]]), -end * p[:, 1]
    elif view[0] == 'tilt':  # 2D (level along the plane, up it) and the height out of it
        up, turn = np.radians(view[1]), np.radians(view[2] if len(view) > 2 else 0)
        # In (x counted outwards on either side, y, z): the ways off the plane, level along it and up it.
        off = np.array([np.cos(up) * np.cos(turn), np.sin(up), -np.cos(up) * np.sin(turn)])
        level = np.array([np.sin(turn), 0, np.cos(turn)])
        rise = np.array([-np.sin(up) * np.cos(turn), np.cos(up), np.sin(up) * np.sin(turn)])

        def lift(uv, h):
            p = uv[:, :1] * level + uv[:, 1:] * rise + np.broadcast_to(h, len(uv))[:, None] * off
            return np.column_stack([side * p[:, 0], -p[:, 2], p[:, 1]])

        def flat(p):
            q = np.column_stack([side * p[:, 0], p[:, 2], -p[:, 1]])
            return np.column_stack([q @ level, q @ rise]), q @ off
    elif view[0] == 'wrap':
        _, x0, y0, radius = view

        def lift(uv, h):
            r, angle = radius + np.broadcast_to(h, len(uv)), uv[:, 1] / radius
            return np.column_stack([side * (x0 + r * np.cos(angle)), -uv[:, 0], y0 + r * np.sin(angle)])

        def flat(p):
            dx, dy = side * p[:, 0] - x0, p[:, 2] - y0
            return np.column_stack([-p[:, 1], radius * np.arctan2(dy, dx)]), np.hypot(dx, dy) - radius

        def facing(uv):
            angle = uv[:, 1] / radius
            return np.column_stack([side * np.cos(angle), np.zeros(len(uv)), np.sin(angle)])

        return lift, flat, facing
    else:
        _, half, length, radius, end = view
        back = length - radius  # the quarter circles' middles lie at (+-half, back)
        turn = radius * np.pi / 2

        def parts(s):
            """Along the guide: the side of the car, how far round the corner (0 to a quarter turn) and how far
            back along the side."""
            a = np.abs(s) - half
            return np.where(s < 0, -1.0, 1.0), np.clip(a, 0, turn) / radius, np.maximum(a - turn, 0)

        def lift(uv, h):
            sign, angle, along_side = parts(uv[:, 0])
            r = np.where(np.abs(uv[:, 0]) > half, radius + h, 0)
            x = np.where(np.abs(uv[:, 0]) > half, sign * (half + r * np.sin(angle)), uv[:, 0])
            z = np.where(np.abs(uv[:, 0]) > half, back + r * np.cos(angle) - along_side, length + h)
            return np.column_stack([x, -end * z, uv[:, 1]])

        def flat(p):
            x, z = p[:, 0], -end * p[:, 1]
            sign, a = np.where(x < 0, -1.0, 1.0), np.abs(x) - half
            angle = np.arctan2(a, z - back)
            s = np.where(a <= 0, x, sign * (half + np.where(z >= back, radius * angle, turn + back - z)))
            h = np.where(a <= 0, z - length, np.where(z >= back, np.hypot(a, z - back) - radius, a - radius))
            return np.column_stack([s, p[:, 2]]), h

        def facing(uv):
            sign, angle, _ = parts(uv[:, 0])
            return np.column_stack([sign * np.sin(angle), -end * np.cos(angle), np.zeros(len(uv))])

        return lift, flat, facing
    out = lift(np.zeros((1, 2)), 1)[0] - lift(np.zeros((1, 2)), 0)[0]
    return lift, flat, lambda uv: np.broadcast_to(out, (len(uv), 3))


def grown(sides, outline, surface, target, lift, facing, tolerance, limit, mirror):
    """The grid between four sides, bent to `surface` and grown a column or a row at a time, through the place
    where it is furthest from the points `target` or from the outline, until it is within `tolerance` of them or
    another step would pass `limit` triangles. Gives the grid (its points, triangles, rim and the rim's segments'
    columns and rows), its columns' and rows' places and how far off it still is: at most, its surface, its rim."""
    def grid(S, T):
        """The patch with its columns at the shares S of the first and third sides and its rows at the shares T of
        the other two: its points (2D), triangles, rim and the rim's segments' columns (0, i) and rows (1, j)."""
        nu, nv = len(S) - 1, len(T) - 1
        bottom, right = along(sides[0], S), along(sides[1], T)
        top, left = along(sides[2][::-1], S), along(sides[3][::-1], T)  # run the way the side opposite does
        s = np.asarray(S)[None, :, None]
        t = np.asarray(T)[:, None, None]
        # A Coons patch: the sides blended across, less the corners counted twice.
        p = ((1 - t) * bottom[None] + t * top[None] + (1 - s) * left[:, None] + s * right[:, None]
             - (1 - s) * (1 - t) * bottom[0] - s * (1 - t) * bottom[-1] - (1 - s) * t * top[0] - s * t * top[-1])
        p = p.reshape(-1, 2)
        pts = lift(p, surface(p))
        tri = []
        for j, i in itertools.product(range(nv), range(nu)):
            a = j * (nu + 1) + i
            b, c, d = a + 1, a + nu + 2, a + nu + 1
            # Split each cell along its shorter diagonal.
            if np.linalg.norm(pts[a] - pts[c]) <= np.linalg.norm(pts[b] - pts[d]):
                tri += [(a, b, c), (a, c, d)]
            else:
                tri += [(a, b, d), (b, c, d)]
        out = facing(p[list(tri[0])].mean(axis=0)[None])[0]
        if np.cross(pts[tri[0][1]] - pts[tri[0][0]], pts[tri[0][2]] - pts[tri[0][0]]) @ out < 0:
            tri = [x[::-1] for x in tri]  # facing out
        rim = np.vstack([bottom, right[1:], top[::-1][1:], left[::-1][1:-1]])
        spans = ([(0, i) for i in range(nu)] + [(1, j) for j in range(nv)]
                 + [(0, i) for i in reversed(range(nu))] + [(1, j) for j in reversed(range(nv))])
        return pts, tri, rim, spans

    def error(pts, tri, rim, spans):
        """How far the panel is from the patch: the furthest of its surface and of the patch's rim from the
        outline, each of the two, the surface's rms, and where they are furthest: the surface's column and row
        and the rim's column or row."""
        nu = sum(axis == 0 for axis, _ in spans) // 2
        patch = BVHTree.FromPolygons(pts.tolist(), tri)
        found = [patch.find_nearest(p) for p in target.tolist()]
        dist = np.array([x[3] for x in found])
        cell = found[int(dist.argmax())][2] // 2
        a, b = rim, np.roll(rim, -1, axis=0)
        edge = np.stack([nearest(a * (1 - f) + b * f, outline)[0] for f in (0.25, 0.5, 0.75)]).max(axis=0)
        where = [(0, cell % nu), (1, cell // nu)], [spans[int(edge.argmax())]]
        return max(dist.max(), edge.max()), dist.max(), edge.max(), np.sqrt(np.mean(dist**2)), where

    lines = [0.0, 1.0], [0.0, 1.0]  # the columns' and the rows' places
    span = [np.linalg.norm(np.diff(sides[k], axis=0), axis=1).sum() for k in (0, 1)]
    best = grid(*lines)
    worst, surf, edge, _, where = error(*best)
    while worst > tolerance:
        # A new column or row through the middle of the one where the patch is furthest off: on the rim if the
        # outline is the worse of the two, else whichever of the surface's column and row brings the patch closer.
        steps = []
        for axis, i in where[int(edge > surf)] + where[int(edge <= surf)]:
            new = [list(lines[0]), list(lines[1])]
            if (new[axis][i + 1] - new[axis][i]) * span[axis] < 0.02:
                continue  # no cells under a centimetre: a step in the surface would draw lines to itself for ever
            mid = (new[axis][i] + new[axis][i + 1]) / 2
            new[axis] = sorted(set(new[axis]) | ({mid, 1 - mid} if mirror and axis == 0 else {mid}))
            if 2 * (len(new[0]) - 1) * (len(new[1]) - 1) <= limit:
                steps.append(new)
        steps = steps[:1 if edge > surf else 2]
        if not steps:
            break
        tried = [(error(*g), g, s) for s in steps for g in [grid(*s)]]
        (worst, surf, edge, _, where), best, lines = min(tried, key=lambda x: (round(x[0][0], 5), x[0][3]))
    return best, lines, worst, surf, edge


def fit(source, name, part, colour, view, plan, side=1, mirror=False, detail=None, recesses=(), vents=(), fields=(),
        without=(), whole=False, seal=False, tolerance=0.002, limit=300):
    """
    Replaces the panel `name`, drawn in `view` as the four sides `plan`, with a patch of the part's `colour` put
    into the part `part`. mirror=True keeps the patch the same on both sides of the car (a panel across it, seen
    from above). whole=True says the patch is all of the part: what is left of the part outside it goes to the
    shell 'body'. seal=True paints what is left of the old panel just outside the patch black (a window's seal).
    recesses is a list of (a point in the detail, how far from it to look for its outline, its colour; a pair of
    colours gives the tray's floor the first and its walls the second), or with
    the detail's outline as a list of points in place of the point, or (the detail's four sides, the most
    triangles its own patch may get, its colour). vents is a list of (a louvred vent's four sides, its colour, its
    slats' colour); the slats run from the first side to the third. fields is a list of (an outline, a colour):
    the patch is cut along the outline and gets that colour inside it (a lamp that is part of the surface).
    without is a list of outlines of what the source has and the panel should not (a moulding): the surface is
    fitted without what lies in them and carried on across them from the panel round them.
    """
    co, tris = source
    lift, flat, facing = frame(view, side)
    unrolled = view[0] == 'round'

    def turned(points, faces):
        """Triangles turned to face out of the panel."""
        out = facing(flat(points[np.array(faces)].mean(axis=1))[0])
        return [t if np.cross(points[t[1]] - points[t[0]], points[t[2]] - points[t[0]]) @ n > 0 else t[::-1]
                for t, n in zip(faces, out)]

    sides = [rounded(s) for s in plan]
    outline = np.vstack([s[:-1] for s in sides])

    # The source's height on a grid inside the outline, by rays cast on it from outside.
    uv, h = flat(co)
    near = np.all((uv > outline.min(axis=0) - 0.1) & (uv < outline.max(axis=0) + 0.1), axis=1) & (h > (-0.2 if unrolled else 0))
    tree = BVHTree.FromPolygons(co.tolist(), tris[near[tris].all(axis=1)].tolist())
    lo = outline.min(axis=0)
    shape = np.ceil((outline.max(axis=0) - lo) / STEP).astype(int) + 1
    dense = lo + STEP * np.array(list(itertools.product(range(shape[0]), range(shape[1]))))

    def cast(p):
        """The source's height at 2D points, nan where it has none."""
        hits = [tree.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(p, 3), facing(p))]
        return np.array([np.nan if x is None else flat(np.array([x]))[1][0] for x in hits])

    got = inside(outline, dense)
    height = np.zeros(len(dense))
    height[got] = cast(dense[got])
    got &= ~np.isnan(height)
    height[~got] = 0
    # The details given by their outlines, and two centimetres round them, are not the panel's surface.
    given = np.zeros(len(dense), bool)
    for where in [where for where, *_ in list(recesses) + list(vents)] + list(without):
        if ring_of(where) is not None:
            given |= inside(ring_of(where), dense)
    given = blur(given.reshape(shape).astype(float), 1) > 0.01
    panel = got & ~given.ravel()

    def bridged(field):
        """A field on the grid carried on across the given details, from the panel round them."""
        if not given.any():
            return field
        known = panel.reshape(shape).astype(float)
        out = np.where(given, blur(field * known, 8) / np.maximum(blur(known, 8), 1e-9), field)
        for _ in range(50):
            out = np.where(given, blur(out, 1), field)
        return out

    keep = panel.copy()
    for _ in range(6):
        coef = np.linalg.lstsq(terms(dense[keep]), height[keep], rcond=None)[0]
        off = height - terms(dense) @ coef
        keep = panel & (np.abs(off) < max(0.001, 3 * 1.48 * np.median(np.abs(off[keep]))))
    extra = base = np.zeros(shape)  # added to the polynomial: all of it, and the part the recesses are told from
    if detail:
        keep = panel.copy()
        for _ in range(4):
            weight = blur(keep.reshape(shape).astype(float), detail / STEP)
            base = blur((off * keep).reshape(shape), detail / STEP) / np.maximum(weight, 1e-9)
            keep = panel & (np.abs(off - base.ravel()) < 0.002)
        off = off - base.ravel()
        # The panel's own shape among what stands off, blurred over half a centimetre. What lies within the blur
        # already adds nothing: it is the source's ripples, which the patch should not chase.
        apart = large((panel & ~keep).reshape(shape))
        own = keep.reshape(shape) | apart
        weight = blur(own.astype(float), 0.5)
        extra = base + np.where(weight > 0.1, blur(off.reshape(shape) * apart, 0.5) / np.maximum(weight, 1e-9), 0)
        base, extra = bridged(base), bridged(extra)
        keep = own.ravel()
        off = height - terms(dense) @ coef - extra.ravel()
    print(f'{name}: the fitted surface is within {np.sqrt(np.mean(off[keep]**2)) * 1000:.2f} mm (rms) of the '
          f'source, without the {100 * (1 - keep.sum() / panel.sum()):.0f} % that stands off it by up to '
          f'{np.abs(off[panel]).max() * 1000:.0f} mm')

    def surface(p, field=None):
        """The fitted surface's height at 2D points: the polynomial, and what is added to it between the grid's
        points (or another field on the grid)."""
        return terms(p) @ coef + sample(extra if field is None else field, lo, STEP, p)

    def recess(centre, reach):
        """A sunk detail's outline, its middle and its depth: along rays out from a point in it, the outline is
        where the source has come back to the surface (within 3 mm for 25 mm on) and 5 mm further out. The surface
        is the one without the panel's own shape: a large recess counts as that. A given outline is taken as it
        is, with the source's depth (or height) inside it."""
        if centre.ndim == 2:
            p = dense[got & inside(centre, dense)]
            return centre, centre.mean(axis=0), np.nanmedian(cast(p) - surface(p, base))
        radii = np.arange(0, reach, 0.0025)
        for _ in range(2):  # again from the first outline's middle
            ring, deep = [], []
            for a in np.linspace(0, 2 * np.pi, 64, endpoint=False):
                way = np.array([np.cos(a), np.sin(a)])
                p = centre + radii[:, None] * way
                dev = cast(p) - surface(p, base)
                back = np.abs(np.nan_to_num(dev, nan=1)) < 0.003
                end = min(i for i in range(len(p) - 9) if back[i:i + 10].all())
                ring.append(p[end] + 0.005 * way)
                deep += list(dev[:end])
            ring = np.array(ring)
            centre = ring.mean(axis=0)
        while len(ring) > 4:  # drop the point least off the line between its neighbours, while that is within 3 mm
            a, b = np.roll(ring, 1, axis=0), np.roll(ring, -1, axis=0)
            f = np.clip(((ring - a) * (b - a)).sum(axis=1) / ((b - a)**2).sum(axis=1), 0, 1)
            d = np.linalg.norm(ring - (a + f[:, None] * (b - a)), axis=1)
            if d.min() > 0.003:
                break
            ring = np.delete(ring, d.argmin(), axis=0)
        return ring, centre, np.nanmedian(deep)

    holes, trays = [], []  # each tray: its points, triangles and colour
    for centre, reach, shade in recesses:
        if np.ndim(centre[0]) == 2:
            # Four sides: a patch of its own, grown the same way to at most `reach` triangles. It is bent to the
            # source as it is, measured every FINE, with its rim on the panel's surface.
            ring = ring_of(centre)
            lo2 = ring.min(axis=0)
            n2 = np.ceil((ring.max(axis=0) - lo2) / FINE).astype(int) + 1
            fine = lo2 + FINE * np.array(list(itertools.product(range(n2[0]), range(n2[1]))))
            raw = cast(fine)
            raw = np.where(np.isnan(raw), surface(fine), raw)

            def on_source(p, ring=ring, raw=raw.reshape(n2), lo2=lo2):
                return np.where(nearest(p, ring)[0] < 1e-4, surface(p), sample(raw, lo2, FINE, p))

            there = inside(ring, fine)
            (p3, t3, rim3, _), grid3, off3, _, _ = grown(
                [np.asarray(x, float) for x in centre], ring, on_source, lift(fine[there], raw[there]), lift, facing,
                tolerance, reach, mirror and abs(ring[:, 0].min() + ring[:, 0].max()) < 1e-6)
            holes.append(rim3)
            trays.append((p3, t3, shade))
            got &= ~inside(ring, dense)
            print(f'{name}: a detail of {len(t3)} triangles ({len(grid3[0]) - 1} x {len(grid3[1]) - 1}) round '
                  f'({ring[:, 0].mean():.3f}, {ring[:, 1].mean():.3f}), {off3 * 1000:.1f} mm off at most')
            continue
        ring, centre, depth = recess(np.asarray(centre, float), reach)
        hollow = inside(ring, dense).reshape(shape)
        extra = np.where(blur(hollow.astype(float), 1) > 0.01, base, extra)  # the surface runs on under the recess
        floor = np.vstack([centre + 0.7 * (ring - centre), centre])
        level = surface(floor) + depth
        if depth > 0:
            # A lid: its edge where the source, from each point of the outline towards the middle, is over half
            # way up and rises less than 4 mm in the next 20; the lid lies on the source.
            for k, p in enumerate(ring):
                reach = np.linalg.norm(centre - p)
                way = (centre - p) / reach
                at = np.arange(0.005, 0.6 * reach + 0.02, 0.005)
                up = cast(p + at[:, None] * way)
                half = (surface(p[None])[0] + np.nanmax(up)) / 2
                done = [i for i in range(len(at) - 4) if up[i] > half and up[i + 4] - up[i] < 0.004]
                floor[k] = p + at[done[0] if done else len(at) - 5] * way
            on = cast(floor)
            level = np.where(np.isnan(on), level, on)
        p3 = np.vstack([lift(ring, surface(ring)), lift(floor, level)])
        n = len(ring)
        walls, bottom = [], []
        for i in range(n):
            j = (i + 1) % n
            walls += [(i, j, n + j), (i, n + j, n + i)]
            bottom.append((n + i, n + j, 2 * n))
        holes.append(ring)
        for faces, tone in zip((bottom, walls), (shade, shade) if isinstance(shade, str) else shade):
            trays.append((p3, turned(p3, faces), tone))
        got &= ~inside(ring, dense)
        print(f'{name}: a recess of {n} points round ({centre[0]:.3f}, {centre[1]:.3f}), {-depth * 1000:.0f} mm deep')
    for where, shade, slat in vents:
        ring = ring_of(where)
        centre = ring.mean(axis=0)
        p = dense[got & inside(ring, dense)]
        depth = np.nanmedian(cast(p) - surface(p, base))
        # The source's ripples across the middle, from the fourth side to the second: evened out over 5 mm, less
        # their mean over 5 cm, and counted where they top out at least half a millimetre up.
        a, b = (ring[0] + ring[3]) / 2, (ring[1] + ring[2]) / 2
        across = a + np.linspace(0.08, 0.92, 240)[:, None] * (b - a)
        wave = np.nan_to_num(cast(across) - surface(across, base), nan=depth)
        per = np.linalg.norm(b - a) * 0.84 / 240

        def even(x, width):
            k = np.ones(max(1, int(width / per)))
            return np.convolve(np.pad(x, len(k), mode='edge'), k / len(k), mode='same')[len(k):-len(k)]

        wave = even(wave, 0.005)
        wave -= even(wave, 0.05)
        count = int(np.sum((wave[1:-1] > wave[:-2]) & (wave[1:-1] >= wave[2:]) & (wave[1:-1] > 0.0005)))
        floor = centre + 0.85 * (ring - centre)

        def on_floor(u, v):
            return (1 - v) * ((1 - u) * floor[0] + u * floor[1]) + v * ((1 - u) * floor[3] + u * floor[2])

        p3 = [*lift(ring, surface(ring)), *lift(floor, surface(floor) + depth)]
        t3 = [(4, 5, 6), (4, 6, 7)]
        for i in range(4):
            j = (i + 1) % 4
            t3 += [(i, j, 4 + j), (i, 4 + j, 4 + i)]
        q3, s3 = [], []  # the slats' ramps; their backs go with the tray
        for i in range(count):
            low, top, foot = [np.array([on_floor((i + k) / count, v) for v in (0.04, 0.96)]) for k in (0.08, 0.72, 0.95)]
            low, top, foot = lift(low, surface(low) + depth), lift(top, surface(top) + 0.25 * depth), lift(foot, surface(foot) + depth)
            n, m = len(p3), len(q3)
            p3 += [*top, *foot]
            q3 += [*low, *top]
            t3 += [(n, n + 2, n + 3), (n, n + 3, n + 1)]
            s3 += [(m, m + 2, m + 3), (m, m + 3, m + 1)]
        hollow = inside(ring, dense).reshape(shape)
        extra = np.where(blur(hollow.astype(float), 1) > 0.01, base, extra)
        holes.append(ring)
        for points, faces, tone in ((np.array(p3), t3, shade), (np.array(q3), s3, slat)):
            trays.append((points, turned(points, faces), tone))
        got &= ~inside(ring, dense)
        print(f'{name}: a vent of {count} slats round ({centre[0]:.3f}, {centre[1]:.3f}), {-depth * 1000:.0f} mm deep')
    got &= panel
    target = lift(dense[got], surface(dense[got]))

    best, lines, worst, surf, edge = grown(sides, outline, surface, target, lift, facing, tolerance, limit, mirror)
    pts, tri, rim, _ = best

    def edges(poly):
        """A closed polygon on the fitted surface as its edges in space: each one's two ends, the way the panel
        faces at its middle, and its picture in 2D, which in an unrolled view is not the straight line between its
        ends' 2D points."""
        found = []
        for p0, p1, a, b in zip(poly, np.roll(poly, -1, axis=0), *[np.roll(lift(poly, surface(poly)), -k, axis=0) for k in (0, 1)]):
            steps = int(np.ceil(np.linalg.norm(b - a) / 0.01)) if unrolled else 1
            picture = flat(a + np.linspace(0, 1, steps + 1)[:, None] * (b - a))[0] if unrolled else np.array([p0, p1])
            found.append((a, b, facing(((p0 + p1) / 2)[None])[0], picture))
        return found

    def drawn(lines):
        """The edges' pictures as one closed 2D polygon."""
        return np.vstack([picture[:-1] for *_, picture in lines])

    rim3 = edges(rim)

    def centres(bm):
        return flat(np.array([f.calc_center_median() for f in bm.faces]))[0]

    def slit(bm, on, lines):
        """Cuts the faces marked in the layer `on` along the edges, each with the plane through it that the panel
        faces along."""
        for a, b, out, picture in lines:
            marked = [f for f in bm.faces if f[on]]
            if not marked:
                continue
            ends = np.cumsum([len(f.verts) for f in marked])
            seen = flat(np.array([v.co for f in marked for v in f.verts]))[0]
            low, high = picture.min(axis=0) - 0.001, picture.max(axis=0) + 0.001
            faces = []
            for f, i, j in zip(marked, np.concatenate([[0], ends]), ends):
                if (seen[i:j].max(axis=0) < low).any() or (seen[i:j].min(axis=0) > high).any():
                    continue
                corners = [tuple(q) for q in seen[i:j]]
                if any(crosses(corners, p0, p1, 0.0005) for p0, p1 in zip(picture, picture[1:])):
                    faces.append(f)
            if faces:
                geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
                bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(a), plane_no=Vector(np.cross(b - a, out)).normalized())
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])

    def settle(bm, layer, lines):
        """Moves the vertices a cut along the edges left (on faces marked in the layer) onto the edges, the way
        the panel faces."""
        cut = [v for v in bm.verts if any(f[layer] for f in v.link_faces)]
        if not cut:
            return
        co = np.array([v.co for v in cut])
        for a, b, out, _ in lines:
            # Each vertex as a + t (b - a) - k out; it is on the cut if that leaves under half a millimetre.
            t = np.linalg.lstsq(np.column_stack([b - a, -out]), (co - a).T, rcond=None)[0][0]
            on_edge = a + np.clip(t, 0, 1)[:, None] * (b - a)
            off = co - on_edge
            for i in np.nonzero(np.linalg.norm(off - np.outer(off @ out, out), axis=1) < 0.0005)[0]:
                cut[i].co = co[i] = on_edge[i]

    # The patch, with the holes for the recesses cut out of it.
    patch = bmesh.new()
    verts = [patch.verts.new(p) for p in pts]
    on = patch.faces.layers.int.new('on_panel')
    tone = patch.faces.layers.int.new('tone')  # 0 for the panel's colour, k for the k-th field's
    for t in tri:
        patch.faces.new([verts[i] for i in t])[on] = 1
    for hole in map(edges, holes):
        slit(patch, on, hole)
        for f, hit in zip(list(patch.faces), inside(drawn(hole), centres(patch))):
            if hit:
                patch.faces.remove(f)
        settle(patch, on, hole)
    for k, (field, _) in enumerate(fields, 1):
        field = edges(np.asarray(field, float))
        slit(patch, on, field)
        for f, hit in zip(patch.faces, inside(drawn(field), centres(patch))):
            if hit:
                f[tone] = k
    for x in [x for x in patch.verts if not x.link_faces]:
        patch.verts.remove(x)
    patch.verts.index_update()
    tones = [colour] + [shade for _, shade in fields]
    put = len(patch.faces) + sum(len(t) for _, t, _ in trays)

    # The hole for it: in every part of the shell, cut the faces on the panel along the patch's rim, take out those
    # inside it (in a recess, the deeper ones too), and move the cut's vertices onto the rim.
    old = 0
    spill = []  # the part's faces outside the patch, on their way to the shell: their corners and colour
    shell = [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')]
    for obj in sorted(shell, key=lambda o: (o.name == 'body', o.name)):  # the shell last, to take the spill
        assert obj.matrix_world.is_identity, obj.name
        slots = [m.name for m in obj.data.materials]
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        on = bm.faces.layers.int.new('on_panel')
        done = bm.faces.layers.int.get('patch') or bm.faces.layers.int.new('patch')
        c, ch = flat(np.array([f.calc_center_median() for f in bm.faces]))
        box = np.all((c > rim.min(axis=0) - 0.05) & (c < rim.max(axis=0) + 0.05), axis=1)
        reach = np.full(len(c), REACH)
        for hole in holes:
            reach[inside(hole, c)] = 4 * REACH
        for f, hit in zip(bm.faces, box & (np.abs(ch - surface(c)) < reach)):
            f[on] = int(hit and not f[done])
        slit(bm, on, rim3)
        c = centres(bm)
        gone = inside(drawn(rim3), c)
        away = nearest(c, rim)[0]
        for f, g, d in zip(list(bm.faces), gone, away):
            if f[on] and g:
                old += 1
                bm.faces.remove(f)
            elif seal and f[on] and d < 0.03 and slots[f.material_index] == colour:
                f.material_index = slots.index('black')
        settle(bm, on, rim3)
        for f in [f for f in bm.faces if f[on] and f.calc_area() < 1e-9]:
            bm.faces.remove(f)  # the move left it without area: blender/reduce.py would take its corners for surface
        if whole and obj.name == part:
            for f in list(bm.faces):
                spill.append(([v.co.copy() for v in f.verts], slots[f.material_index]))
                bm.faces.remove(f)
        if obj.name == 'body' and spill:
            new = {}
            for corners, mat in spill:
                for p in corners:
                    key = tuple(round(x, 5) for x in p)
                    if key not in new:
                        new[key] = bm.verts.new(p)
                corners = [new[tuple(round(x, 5) for x in p)] for p in corners]
                if len(set(corners)) == len(corners) and not bm.faces.get(corners):  # not a sliver the cut left
                    face = bm.faces.new(corners)
                    face.material_index = slots.index(mat)
                    face.smooth = True
            # Weld the spill to the shell where the two parts' seam was.
            bmesh.ops.remove_doubles(bm, verts=list(set(new.values()) | {v for v in bm.verts if v.is_boundary}), dist=1e-5)
        for v in [v for v in bm.verts if not v.link_faces]:
            bm.verts.remove(v)
        if obj.name == part:
            new = [bm.verts.new(v.co) for v in patch.verts]
            for f in patch.faces:
                face = bm.faces.new([new[v.index] for v in f.verts])
                face.material_index = slots.index(tones[f[tone]])
                face.smooth = True
                face[done] = 1
            for p3, t3, shade in trays:
                new = {i: bm.verts.new(p3[i]) for i in sorted({i for t in t3 for i in t})}
                for t in t3:
                    face = bm.faces.new([new[i] for i in t])
                    face.material_index = slots.index(shade)
                    face[done] = 1
        bm.faces.layers.int.remove(on)
        bm.to_mesh(obj.data)
        bm.free()
    patch.free()
    print(f'{name}: {old} triangles replaced by {put} ({len(lines[0]) - 1} x {len(lines[1]) - 1}'
          f'{f", {len(spill)} moved to the shell" if spill else ""}), {worst * 1000:.1f} mm off at most '
          f'(surface {surf * 1000:.1f}, outline {edge * 1000:.1f})')
    return old, put
