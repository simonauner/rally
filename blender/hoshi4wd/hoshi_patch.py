"""
Shared by the Hoshi 2.0 4WD's scripts that replace a panel with a patch of few polygons bent to fit the car's
high-resolution source (glass.py, panels.py and those written after them). Import it from a script run with
blender -P, with this folder and blender/ put on the path.

It began as a copy of blender/patch.py, which the other cars' scripts share, and has gone its own way since: the
two take different arguments. Build a new panel with blender/patch.py.

The source is the car's high-resolution mesh in the game model's frame (blender/smooth_panels.py, then
blender/align_source.py). A panel is drawn in one view, as in blender/outline.py: 'top' as car (x, z) or 'side' as
car (z, y), on the left side (side=1) or the right (side=-1). A panel that goes round a corner (a bumper) is drawn
in the 'round' view: unrolled round an upright axis through the car's middle at z = `pivot`, as (the angle from
straight ahead of the axis, or with side=-1 from straight behind it, positive to the left; y), with the radius as
its height. With the axis a metre inside the panel the angle in radians is about metres along it. Its outline is
four sides in order round it, each a line of points; their corners are rounded (Chaikin's method, the ends kept),
since they come from the few points they were measured at.

The patch is a grid between the four sides. It starts as one cell (two triangles) and gets one more column or row
at a time, through the place where it is furthest from the panel, until no point of the panel is further than
`tolerance` from it or another step would pass `limit` triangles. The distance counts both the surface (the grid's
flat cells against the curved panel) and the outline (the grid's straight edges against the outline's curves).

The surface it is bent to is a polynomial fitted to the source inside the outline, without the points that stand
off it (wipers, a mirror in front of the glass), so glass comes out as smooth as glass should be. A panel with a
shape of its own (a bonnet's bulge) gets `detail`: what the polynomial misses, blurred over that distance and
without what stands off the blur (an air vent, a washer jet, a shut line's groove), is added to it.

The shell's old faces under the patch are cut along its rim and taken out, and the cut's vertices are moved onto the
rim, so the patch sits in a hole of its own shape.

A detail sunk into the panel (an air vent) is made the same way, from the source and with few polygons: `recesses`
names a point in each. Its outline is found on the source, as where the source leaves the fitted surface along
rays out from that point, and thinned to the fewest points that follow it within 3 mm. The patch gets a hole
along it, and in the hole a tray: a wall down to a floor as deep as the source is there, in the detail's colour.

A panel between two that are already patches (a cowl between the bonnet and the windscreen) gets `pin`: along those
sides it takes the height the shell has just beyond them, and in between it follows its own surface, shifted by
what the two sides needed, each counting by how near it is. So it meets its neighbours without a step to see into.
Without a source (None) the patch is only that: a strip ruled between its two pinned sides (a window's frame).

A grid spends as many triangles on a flat stretch as on a curved one, and a panel round a wheel arch needs a fine
one to follow the arch. With `thin` the grid may grow to four times the limit and is refined to 0.8 of the
tolerance, and what the panel does not need is then taken out again (Blender's decimation, with the rim locked) as
far as it stays within the tolerance.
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


def load(path):
    """The source's points and triangles."""
    own = set(bpy.data.materials)
    with bpy.data.libraries.load(path) as (src, dst):
        dst.meshes = src.meshes
    high = max(dst.meshes, key=lambda m: len(m.vertices))
    co = np.empty(len(high.vertices) * 3)
    high.vertices.foreach_get('co', co)
    tris = np.empty(len(high.polygons) * 3, dtype=np.int64)
    high.polygons.foreach_get('vertices', tris)
    # Nothing of the source stays in the file: its meshes would go at the next save, but their materials not
    # until the one after.
    for mesh in dst.meshes:
        bpy.data.meshes.remove(mesh)
    for material in set(bpy.data.materials) - own:
        bpy.data.materials.remove(material)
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


def nearest(pts, line, closed=True):
    """Each point's distance to a polyline, the segment it is nearest to and its share along that segment."""
    a, b = (line, np.roll(line, -1, axis=0)) if closed else (line[:-1], line[1:])
    ab = b - a
    f = np.clip(((pts[:, None] - a) * ab).sum(axis=2) / np.maximum((ab * ab).sum(axis=1), 1e-12), 0, 1)
    d = np.linalg.norm(pts[:, None] - (a + f[..., None] * ab), axis=2)
    seg = d.argmin(axis=1)
    rows = np.arange(len(pts))
    return d[rows, seg], seg, f[rows, seg]


def blur(a, sigma):
    """A grid blurred with a Gaussian of `sigma` cells."""
    k = np.exp(-0.5 * (np.arange(-int(4 * sigma), int(4 * sigma) + 1) / sigma)**2)
    for axis in (0, 1):  # padded by hand: 'same' gives the kernel's length back where the grid is the shorter
        a = np.apply_along_axis(lambda v: np.convolve(np.pad(v, len(k) // 2), k / k.sum(), mode='valid'), axis, a)
    return a


def fit(source, name, part, colour, view, plan, side=1, mirror=False, detail=None, recesses=(), whole=False,
        seal=False, pin=(), even=7, thin=False, reach=REACH, pivot=0.0, degree=4, rough=0.02, margin=None,
        proud=0.0, tolerance=0.002, limit=300):
    """
    Replaces the panel `name`, drawn in `view` as the four sides `plan`, with a patch of the part's `colour` put
    into the part `part` (if that is not one of the shell's 'body' parts but a loose one, a lamp's lens, the patch
    is only added to it). mirror=True keeps the patch the same on both sides of the car (a panel across it, seen
    from above). thin=True thins the grid out again where the panel is flat. whole=True says the patch is all of the part: what is left of the part outside it goes to the
    shell 'body'. seal=True paints what is left of the old panel just outside the patch black (a window's seal).
    recesses is a list of dicts: `at` a point in the detail, `reach` how far from it to look for its outline,
    `colour`, and if need be `off`, how far off the surface counts as the detail (3 mm unless given; less for one
    with a low rim round it), and `oval`, to make the outline the oval that spans it (a door handle's pocket, whose
    own outline comes out ragged). A detail too shallow to find is given instead as `outline` (its points) and
    `depth`. `inner` is how far in from the outline the floor starts (0.7 of the way from the middle unless given),
    and `floor` the floor's colour where it is not the wall's (a fuel flap: a painted floor just inside a black
    wall). pin is the sides (0 to 3, as in `plan`) along which the patch takes the shell's
    height as it is now; with source=None the patch is ruled between two such sides. even is how many points, a
    centimetre apart, that height is evened out over along the side (7 unless given; 1 where the neighbours are
    patches already and a side is short and steep, a pillar's foot, whose shape the mean would flatten). reach is
    how far from the panel's surface the shell's faces count as the old panel (less where a wheel arch's liner lies
    close behind).
    degree is the polynomial's (4 unless given; more for a panel with a marked profile, a bumper), and rough how
    far off the polynomial the source may be and still be the panel (20 mm unless given; a bumper's shoulder is
    further); a tenth of it is how far off the blurred detail it may be. margin is how far past the outline the fit
    reads the source (twice `detail` unless given; 0 where what is beyond is no panel, a spoiler over a hatch's edge).
    proud is how far off the fitted surface the patch stands (a lens in front of its backing).
    """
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
    else:  # 'round': 2D (the angle round the upright axis, from straight ahead of it or behind it; y) and the radius
        def lift(uv, h):
            h = np.broadcast_to(h, len(uv))
            return np.column_stack([h * np.sin(uv[:, 0]), -(pivot + side * h * np.cos(uv[:, 0])), uv[:, 1]])

        def flat(p):
            ahead = side * (-p[:, 1] - pivot)
            return np.column_stack([np.arctan2(p[:, 0], ahead), p[:, 2]]), np.hypot(p[:, 0], ahead)

    def outward(uv):
        """The way the panel faces at 2D points (the same everywhere but in the round view)."""
        return lift(uv, 1) - lift(uv, 0)

    sides = [rounded(s) for s in plan]
    outline = np.vstack([s[:-1] for s in sides])

    # A grid of points inside the outline, and at them the source's height, by rays cast on it from outside. With
    # `detail` the grid and the fit reach a little past the outline: a blur that sees one side of the rim only
    # pulls the rim towards the panel's inside.
    if margin is None:
        margin = 2 * detail if detail else 0
    lo = outline.min(axis=0) - margin
    shape = np.ceil((outline.max(axis=0) + margin - lo) / STEP).astype(int) + 1
    dense = lo + STEP * np.array(list(itertools.product(range(shape[0]), range(shape[1]))))
    got = inside(outline, dense)
    middle, half = (outline.max(axis=0) + outline.min(axis=0)) / 2, np.ptp(outline, axis=0) / 2

    def terms(p):
        """The polynomial's terms at 2D points, counted from the outline's middle in its half sizes."""
        q = (p - middle) / half
        return np.stack([q[:, 0]**i * q[:, 1]**j for i in range(degree + 1) for j in range(degree + 1 - i)], axis=1)

    coef, extra, span = np.zeros((degree + 1) * (degree + 2) // 2), np.zeros(shape), (-np.inf, np.inf)
    if source is not None:
        co, tris = source
        uv, h = flat(co)
        near = np.all((uv > outline.min(axis=0) - 0.1) & (uv < outline.max(axis=0) + 0.1), axis=1) & (h > 0)
        tree = BVHTree.FromPolygons(co.tolist(), tris[near[tris].all(axis=1)].tolist())

        def cast(p):
            """The source's height at 2D points, nan where it has none."""
            hits = [tree.ray_cast(Vector(x), Vector(-o))[0] for x, o in zip(lift(p, 3), outward(p))]
            return np.array([np.nan if x is None else flat(np.array([x]))[1][0] for x in hits])

        had = got.copy()  # the points the fit is made from
        if margin:
            had[~got] = nearest(dense[~got], outline)[0] < margin
        height = np.zeros(len(dense))
        height[had] = cast(dense[had])
        had &= ~np.isnan(height)
        got &= had
        height[~had] = 0
        keep = had.copy()
        for _ in range(6):
            coef = np.linalg.lstsq(terms(dense[keep]), height[keep], rcond=None)[0]
            off = height - terms(dense) @ coef
            keep = had & (np.abs(off) < max(0.001, 3 * 1.48 * np.median(np.abs(off[keep]))))
        if detail:
            # From all but what is far off the polynomial (a ray into a wheel arch, a mirror): one such point
            # would drag the blur round it with it.
            keep = had & (np.abs(off) < rough)
            for _ in range(4):
                weight = blur(keep.reshape(shape).astype(float), detail / STEP)
                extra = blur((off * keep).reshape(shape), detail / STEP) / np.maximum(weight, 1e-9)
                keep = had & (np.abs(off - extra.ravel()) < rough / 10)
            off = off - extra.ravel()
        span = height[keep].min() - 0.05, height[keep].max() + 0.05  # a polynomial runs away where it has no points
        print(f'{name}: the fitted surface is within {np.sqrt(np.mean(off[keep]**2)) * 1000:.2f} mm (rms) of the '
              f'source, without the {100 * (1 - keep.sum() / had.sum()):.0f} % that stands off it by up to '
              f'{np.abs(off[had]).max() * 1000:.0f} mm')

    def bare(p):
        """The fitted surface's height at 2D points: the polynomial, and the detail between the grid's points."""
        g = np.clip((p - lo) / STEP, 0, shape - 1.001)
        i = g.astype(int)
        f = g - i
        e = (extra[i[:, 0], i[:, 1]] * (1 - f[:, 0]) * (1 - f[:, 1]) + extra[i[:, 0] + 1, i[:, 1]] * f[:, 0] * (1 - f[:, 1])
             + extra[i[:, 0], i[:, 1] + 1] * (1 - f[:, 0]) * f[:, 1] + extra[i[:, 0] + 1, i[:, 1] + 1] * f[:, 0] * f[:, 1])
        return np.clip(terms(p) @ coef + e, *span) + proud

    # The pinned sides: how far the shell, 2 mm beyond the side, is from the fitted surface.
    # shortcut: with one side pinned the whole patch shifts by its offsets; pin two opposite sides, or add a fade.
    lifts = {}
    if pin:
        now, faces = [], []
        for o in bpy.data.collections['Export'].objects:
            if o.name.startswith('body'):
                faces += [[len(now) + v for v in p.vertices] for p in o.data.polygons]
                now += [v.co.copy() for v in o.data.vertices]
        shell_now = BVHTree.FromPolygons(now, faces)
        for k in pin:
            way = np.gradient(sides[k], axis=0)
            way = np.column_stack([way[:, 1], -way[:, 0]]) / np.linalg.norm(way, axis=1)[:, None]
            way *= np.where(inside(outline, sides[k] + 0.002 * way), -1, 1)[:, None]  # out of the panel
            probe = sides[k] + 0.002 * way
            hits = [shell_now.ray_cast(Vector(x), Vector(-o))[0] for x, o in zip(lift(probe, 3), outward(probe))]
            h = np.array([np.nan if x is None else flat(np.array([x]))[1][0] for x in hits])
            hit = np.flatnonzero(~np.isnan(h))  # where a ray misses the shell, as the nearest that hit
            h = np.interp(np.arange(len(h)), hit, h[hit])
            # A ray through a hole in the old mesh lands deep inside the car: what is 20 mm off the median of the
            # 9 points round it is given that median (mirrored past the ends, so an end can be told apart too).
            near = np.median(np.lib.stride_tricks.sliding_window_view(np.pad(h, 4, mode='reflect'), 9), axis=1)
            h = np.where(np.abs(h - near) > 0.02, near, h)
            # Then evened out along the side (the mean of `even`): the old mesh beside a patch is lumpy, and a
            # patch that follows every lump never gets within its tolerance.
            h = np.convolve(np.pad(h, even // 2, mode='edge'), np.ones(even) / even, mode='valid')
            lifts[k] = h - bare(sides[k])

    def surface(p):
        """The height the patch is bent to at 2D points: the fitted surface, shifted towards the pinned sides."""
        h = bare(p)
        if lifts:
            near = {k: nearest(p, sides[k], closed=False) for k in lifts}
            weight = sum(1 / np.maximum(d, 1e-6) for d, _, _ in near.values())
            for k, (d, seg, f) in near.items():
                h = h + (lifts[k][seg] * (1 - f) + lifts[k][seg + 1] * f) / np.maximum(d, 1e-6) / weight
        return h

    def recess(at, reach, off=0.003, oval=False):
        """A sunk detail's outline, its middle and its depth: along rays out from a point in it, the outline is
        where the source has come back to the surface (within `off` for 25 mm on) and 5 mm further out."""
        centre = np.asarray(at, float)
        radii = np.arange(0, reach, 0.0025)
        for _ in range(2):  # again from the first outline's middle
            ring, deep = [], []
            for a in np.linspace(0, 2 * np.pi, 64, endpoint=False):
                way = np.array([np.cos(a), np.sin(a)])
                p = centre + radii[:, None] * way
                dev = cast(p) - surface(p)
                back = np.abs(np.nan_to_num(dev, nan=1)) < off
                end = min(i for i in range(len(p) - 9) if back[i:i + 10].all())
                ring.append(p[end] + 0.005 * way)
                deep += list(dev[:end])
            ring = np.array(ring)
            centre = ring.mean(axis=0)
        if oval:  # along the outline's own two axes, as far as it reaches along each
            axes = np.linalg.svd(ring - centre)[2]
            half = np.abs((ring - centre) @ axes.T).max(axis=0)
            turn = np.linspace(0, 2 * np.pi, 12, endpoint=False)
            ring = centre + np.column_stack([half[0] * np.cos(turn), half[1] * np.sin(turn)]) @ axes
        while len(ring) > 4:  # drop the point least off the line between its neighbours, while that is within 3 mm
            a, b = np.roll(ring, 1, axis=0), np.roll(ring, -1, axis=0)
            f = np.clip(((ring - a) * (b - a)).sum(axis=1) / ((b - a)**2).sum(axis=1), 0, 1)
            d = np.linalg.norm(ring - (a + f[:, None] * (b - a)), axis=1)
            if d.min() > 0.003:
                break
            ring = np.delete(ring, d.argmin(), axis=0)
        return ring, centre, np.nanmedian(deep)

    holes, trays = [], []  # each tray: its points, triangles and their colours (the wall's two, then the floor's)
    for spec in recesses:
        if 'outline' in spec:
            ring = np.asarray(spec['outline'], float)
            centre, depth = ring.mean(axis=0), -spec['depth']
        else:
            ring, centre, depth = recess(**{k: spec[k] for k in ('at', 'reach', 'off', 'oval') if k in spec})
        floor = np.vstack([centre + spec.get('inner', 0.7) * (ring - centre), centre])
        p3 = np.vstack([lift(ring, surface(ring)), lift(floor, surface(floor) + depth)])
        n = len(ring)
        t3 = []
        for i in range(n):
            j = (i + 1) % n
            t3 += [(i, j, n + j), (i, n + j, n + i), (n + i, n + j, 2 * n)]
        out = outward(centre[None])[0]
        t3 = [t if np.cross(p3[t[1]] - p3[t[0]], p3[t[2]] - p3[t[0]]) @ out > 0 else t[::-1] for t in t3]
        holes.append(ring)
        trays.append((p3, t3, [spec['colour'], spec['colour'], spec.get('floor', spec['colour'])] * n))
        # The patch is not held to the surface in the hole, nor right beside it: its edge there is the tray's,
        # straight between the outline's points.
        got &= ~inside(ring, dense) & (nearest(dense, ring)[0] > STEP)
        print(f'{name}: a recess of {n} points round ({centre[0]:.3f}, {centre[1]:.3f}), {-depth * 1000:.0f} mm deep')
    target = lift(dense[got], surface(dense[got]))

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
        # Round a corner that points into the panel (a wheel arch's end) that blend folds cells over each other.
        # Where a cell has turned over, the grid is evened out the way Winslow's method does it, which unfolds it:
        # each point to where the grid's lines, as seen from it, would be straight and evenly spaced.
        def turned(q):
            e, n = q[:-1, 1:] - q[:-1, :-1], q[1:, :-1] - q[:-1, :-1]
            e2, n2 = q[1:, 1:] - q[1:, :-1], q[1:, 1:] - q[:-1, 1:]
            way = np.stack([e[..., 0] * n[..., 1] - e[..., 1] * n[..., 0], e2[..., 0] * n2[..., 1] - e2[..., 1] * n2[..., 0]])
            return way.min() * way.max() < 0

        if nu > 1 and nv > 1 and turned(p):
            for _ in range(300):
                e, n = (p[1:-1, 2:] - p[1:-1, :-2]) / 2, (p[2:, 1:-1] - p[:-2, 1:-1]) / 2
                a, b, c = (n * n).sum(-1)[..., None], (e * n).sum(-1)[..., None], (e * e).sum(-1)[..., None]
                mixed = (p[2:, 2:] - p[:-2, 2:] - p[2:, :-2] + p[:-2, :-2]) / 4
                p[1:-1, 1:-1] = ((a * (p[1:-1, 2:] + p[1:-1, :-2]) + c * (p[2:, 1:-1] + p[:-2, 1:-1]) - 2 * b * mixed)
                                 / (2 * (a + c) + 1e-12))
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
        if np.cross(pts[tri[0][1]] - pts[tri[0][0]], pts[tri[0][2]] - pts[tri[0][0]]) @ outward(p[:1])[0] < 0:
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
    best = grid(*lines)
    worst, surf, edge, _, where = error(*best)
    while worst > (0.8 if thin else 1) * tolerance:  # thinning needs some of the tolerance for itself
        # A new column or row through the middle of the one where the patch is furthest off: on the rim if the
        # outline is the worse of the two, else whichever of the surface's column and row brings the patch closer.
        steps = []
        for axis, i in where[int(edge > surf)] + where[int(edge <= surf)]:
            new = [list(lines[0]), list(lines[1])]
            if new[axis][i + 1] - new[axis][i] < 1 / 128:
                continue  # lines this close have not helped: what is off here is not for a finer grid to mend
            if source is None and axis == 1:
                continue  # a ruled strip is straight across: one row
            mid = (new[axis][i] + new[axis][i + 1]) / 2
            new[axis] = sorted(set(new[axis]) | ({mid, 1 - mid} if mirror and axis == 0 else {mid}))
            if 2 * (len(new[0]) - 1) * (len(new[1]) - 1) <= (4 if thin else 1) * limit:
                steps.append(new)
        steps = steps[:1 if edge > surf else 2]
        if not steps:
            break
        tried = [(error(*g), g, s) for s in steps for g in [grid(*s)]]
        (worst, surf, edge, _, where), best, lines = min(tried, key=lambda x: (round(x[0][0], 5), x[0][3]))
    pts, tri, rim, _ = best
    rim_h = surface(rim)
    # The rim's segments along pinned sides: the faces beyond them are a neighbour's, already where the rim is.
    nu, nv = len(lines[0]) - 1, len(lines[1]) - 1
    pinned = np.isin([0] * nu + [1] * nv + [2] * nu + [3] * nv, pin)

    def centres(bm):
        return flat(np.array([f.calc_center_median() for f in bm.faces]))[0]

    def slit(bm, on, poly):
        """Cuts the faces marked in the layer `on` along the polygon's edges."""
        for p0, p1 in zip(poly, np.roll(poly, -1, axis=0)):
            faces = [f for f in bm.faces
                     if f[on] and crosses(list(zip(*flat(np.array([v.co for v in f.verts]))[0].T)), p0, p1, 0.0005)]
            if faces:
                geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
                a, b = lift(np.array([p0, p1]), 1)  # in the round view the axis itself is no place to stand
                out = outward(((p0 + p1) / 2)[None])[0]
                bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(a), plane_no=Vector(np.cross(b - a, out)).normalized())
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])

    def settle(bm, layer, poly, heights, leave=None):
        """Moves the vertices a cut along the polygon left (on faces marked in the layer) onto the polygon's lines,
        but for the segments to leave as they are."""
        cut = [v for v in bm.verts if any(f[layer] for f in v.link_faces)]
        if cut:
            p = flat(np.array([v.co for v in cut]))[0]
            d, seg, f = nearest(p, poly)
            h = heights[seg] * (1 - f) + heights[(seg + 1) % len(poly)] * f
            for v, pi, di, hi, k in zip(cut, p, d, h, seg):
                if di < 0.0005 and not (leave is not None and leave[k]):
                    v.co = lift(pi[None], [hi])[0]

    # The patch, with the holes for the recesses cut out of it.
    patch = bmesh.new()
    verts = [patch.verts.new(p) for p in pts]
    for t in tri:
        patch.faces.new([verts[i] for i in t])
    if holes:
        on = patch.faces.layers.int.new('on_panel')
        for f in patch.faces:
            f[on] = 1
        for hole in holes:
            slit(patch, on, hole)
            for f, hit in zip(list(patch.faces), inside(hole, centres(patch))):
                if hit:
                    patch.faces.remove(f)
            settle(patch, on, hole, surface(hole))
            # Of the cut's vertices only those at the outline's own points stay: between them the tray's edge is
            # straight, and so is the hole's then.
            brink = [v for v in patch.verts if v.is_boundary]
            b2 = flat(np.array([v.co for v in brink]))[0]
            d, seg, f = nearest(b2, hole)
            gap = np.linalg.norm(b2[:, None] - hole[None], axis=2)
            corner = {k: brink[i] for k, i in enumerate(gap.argmin(axis=0)) if gap[i, k] < 0.0005}
            ends = (seg + (f > 0.5)) % len(hole)  # each to the nearer end of its segment
            bmesh.ops.weld_verts(patch, targetmap={v: corner[k] for v, di, k in zip(brink, d, ends)
                                                   if di < 0.0005 and k in corner and v is not corner[k]})
        for x in [x for x in patch.verts if not x.link_faces]:
            patch.verts.remove(x)
        # A cut close beside a row of the grid leaves triangles without area along the hole's edge.
        bmesh.ops.dissolve_degenerate(patch, dist=0.0002, edges=patch.edges)
        bmesh.ops.triangulate(patch, faces=[f for f in patch.faces if len(f.verts) > 3])
    if thin:
        # The fewest triangles that keep the panel's surface as near as the grid had it: by bisection of the
        # decimation's ratio. The rim and the holes' edges are locked.
        me = bpy.data.meshes.new('thin')
        patch.to_mesh(me)
        ob = bpy.data.objects.new('thin', me)
        bpy.context.scene.collection.objects.link(ob)
        ob.vertex_groups.new(name='lock').add([x.index for x in patch.verts if x.is_boundary], 1.0, 'REPLACE')
        mod = ob.modifiers.new('thin', 'DECIMATE')
        mod.vertex_group, mod.invert_vertex_group, mod.vertex_group_factor = 'lock', True, 1000
        mod.use_collapse_triangulate = True

        def turned(at, faces):
            """How many triangles face into the panel."""
            outs = outward(flat(np.array([(at[a] + at[b] + at[c]) / 3 for a, b, c in faces]))[0])
            return sum(np.cross(at[b] - at[a], at[c] - at[a]) @ o <= 0 for (a, b, c), o in zip(faces, outs))

        # A hole's cut can leave a sliver on edge already: no more of them is what counts.
        before = turned([np.array(x.co) for x in patch.verts], [tuple(x.index for x in f.verts) for f in patch.faces])
        low, high, kept = 0.0, 1.0, None
        for _ in range(7):
            mod.ratio = (low + high) / 2
            graph = bpy.context.evaluated_depsgraph_get()
            graph.update()
            thinned = ob.evaluated_get(graph).to_mesh()
            at = [np.array(x.co) for x in thinned.vertices]
            faces = [tuple(p.vertices) for p in thinned.polygons]
            ob.to_mesh_clear()
            tree_thin = BVHTree.FromPolygons([x.tolist() for x in at], faces)
            if (turned(at, faces) <= before
                    and max(tree_thin.find_nearest(p)[3] for p in target.tolist()) <= max(tolerance, 1.25 * surf)):
                high, kept = mod.ratio, (at, faces)
            else:
                low = mod.ratio
        bpy.data.objects.remove(ob)
        bpy.data.meshes.remove(me)
        if kept:
            patch.clear()
            verts = [patch.verts.new(p) for p in kept[0]]
            for t in kept[1]:
                patch.faces.new([verts[i] for i in t])
    patch.verts.index_update()
    put = len(patch.faces) + sum(len(t) for _, t, _ in trays)

    def add(bm, slots, place=lambda p: p):
        """Puts the patch and its trays in a part's mesh."""
        new = [bm.verts.new(place(v.co)) for v in patch.verts]
        for f in patch.faces:
            face = bm.faces.new([new[v.index] for v in f.verts])
            face.material_index = slots.index(colour)
            face.smooth = True
        for p3, t3, shades in trays:
            new = [bm.verts.new(place(p)) for p in p3]
            for t, shade in zip(t3, shades):
                bm.faces.new([new[i] for i in t]).material_index = slots.index(shade)

    # A loose part (a lamp's lens) gets the patch as it is, in the part's own frame: nothing is cut for it, in it
    # or in the shell.
    loose = not part.startswith('body')
    if loose:
        obj = bpy.data.objects[part]
        back = obj.matrix_world.inverted()
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        add(bm, [m.name for m in obj.data.materials], lambda p: back @ Vector(p))
        bm.to_mesh(obj.data)
        bm.free()

    # The hole for it: in every part of the shell, cut the faces on the panel along the patch's rim, take out those
    # inside it (in a recess, the deeper ones too), and move the cut's vertices onto the rim.
    old = 0
    spill = []  # the part's faces outside the patch, on their way to the shell: their corners and colour
    shell = [] if loose else [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')]
    for obj in sorted(shell, key=lambda o: (o.name == 'body', o.name)):  # the shell last, to take the spill
        assert obj.matrix_world.is_identity, obj.name
        slots = [m.name for m in obj.data.materials]
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        on = bm.faces.layers.int.new('on_panel')
        c, ch = flat(np.array([f.calc_center_median() for f in bm.faces]))
        box = np.all((c > rim.min(axis=0) - 0.05) & (c < rim.max(axis=0) + 0.05), axis=1)
        deep = np.full(len(c), reach)
        for hole in holes:
            deep[inside(hole, c)] = 4 * REACH
        for f, hit in zip(bm.faces, box & (np.abs(ch - surface(c)) < deep)):
            f[on] = int(hit)
        slit(bm, on, rim)
        c = centres(bm)
        gone = inside(rim, c)
        away = nearest(c, rim)[0]
        for f, g, d in zip(list(bm.faces), gone, away):
            if f[on] and g:
                old += 1
                bm.faces.remove(f)
            elif seal and f[on] and d < 0.03 and slots[f.material_index] == colour:
                f.material_index = slots.index('black')
        settle(bm, on, rim, rim_h, pinned)
        # The cut leaves slivers of what is beside the patch, which shade as dents (most along a pinned side, where
        # it runs within the tolerance of the neighbour's own edge): weld each cut vertex to what is within 3 mm.
        cut = [v for v in bm.verts if any(f[on] for f in v.link_faces)]
        if cut:
            d = nearest(flat(np.array([v.co for v in cut]))[0], rim)[0]
            bmesh.ops.remove_doubles(bm, verts=[v for v, di in zip(cut, d) if di < 0.004], dist=0.003)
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
            add(bm, slots)
        bm.faces.layers.int.remove(on)
        bm.to_mesh(obj.data)
        bm.free()
    patch.free()
    print(f'{name}: {old} triangles replaced by {put} ({len(lines[0]) - 1} x {len(lines[1]) - 1}'
          f'{f", {len(spill)} moved to the shell" if spill else ""}), {worst * 1000:.1f} mm off at most '
          f'(surface {surf * 1000:.1f}, outline {edge * 1000:.1f})')
    return old, put
