"""
Checks a file of cast panels (blender/cast.py) against the source in its collection 'Reference', prints what it
measured with a verdict a line, and exits with 1 if anything failed.

    blender -b <out.blend> --python-exit-code 1 -P blender/cast_check.py [-- --selftest]

Everything is measured in the car's frame, in millimetres. For each panel in the collection 'Export':

- fit: how far its surface (its points and its triangles' middles, without the rolled edge) lies from the source.
  Fails if 95 % are not within FIT, or if any point of the panel, the rolled edge included, is further than FAR
  (a point flung off). The furthest point is printed with its place.
- back: how far the source lies from the panel, for the source's points straight above or under its surface and
  2 cm in from its rim (nearer, a neighbour that stands proud of the panel is in the way): a detail on the source
  that the panel lacks shows here, and a panel that cuts a corner. Fails if 95 % are not within FIT.
- bridged: where the panel was cast without a detail (the point attribute 'bridged') it is meant to leave the
  source, so those points are kept out of fit, back and the way the surface faces, and their distance is
  printed apart, never failed: it is the detail's height.
- mesh: no triangle without area, no edge with three faces, no two neighbours facing opposite ways, no open edge
  except a rolled edge's lower one and the rim of a panel without one (a glass, a recess's floor: the face
  attribute 'loose'), so no hole, and the surface faces the way the source does.
- mirror: a panel across the car is the same on both sides; a pair `_L` and `_R` are each other's mirror image.
  Not asked of a part with the property 'lopsided' (wipers, an exhaust, a wheel, which stands on one side).

For each two panels that join their neighbours (not a bumper or a grille, which stand proud of theirs or back
from them: the object's property 'joins' is 0) and whose rims run side by side within NEAR of each other (within 35 degrees: where one turns
away at a corner the two no longer share a seam), along that seam:

- the gap between the rims (cast.py's GAP, seen in each panel's own view), printed only;
- flush: how far one rim stands above or under the other, along the panel's normal. Fails over FLUSH;
- closed: how far one panel's rolled edge ends from the other's, at those same points. Fails over CLOSED: a slit
  would show.

For each stretch of a seam the recipe made fair (cast.py's seam(fair=): a window's edge, a moulding, a belt line,
which are straight or evenly curved on a car; the file keeps each stretch's line), and each panel with six
points of its rim along it, 3 cm in from the stretch's ends:

- fair: how far to one side of the line each of those points is, across the seam in the panel's own surface.
  A rim that follows the line stays beside it: at one distance (half of cast.py's GAP), or at one that changes
  evenly along it, where the panel's surface stands over or under the line and is seen at a slant. Fails if a
  point is more than FAIR off that even run (a straight line or one bow): the rim wanders where the line does
  not. How high the rim stands over the line is not measured: that is the panel's surface, which fit
  measures. Only the car's left side has lines; mirror holds the right side to it.

For each panel whose surface is in more than one piece (a door and its glass, a bumper cast in the surfaces its
face turns between):

- split: whether two of its pieces in one colour have rims that run side by side, within NEAR of each other,
  and turn by less than LEVEL across that seam (the median of the points along it, four at least). That is one
  surface cast in two: a pillar cast apart from its roof, a panel cut along a line the car does not have. Two
  pieces that meet at a fold (a bumper's crease, 20 degrees) or in two colours (a lid's black band) are meant to
  be two.

- meet: where two of its pieces meet with bare edges on both (no rolled edge under either: pieces of one part
  across a soft fold, which cast.py's knit() brings together), how far each such rim point lies from the other
  piece's rim, for the points within NEAR of it where the two rims run side by side. Fails over MEET: each piece's rim stands at its own smoothed
  surface, and a slit of a millimetre shows as a dark line along the fold (the Volpe's flares).

For each band the recipe named (cast.py's banded(): a pillar, a post, a frame's limb, between two seams):

- band: how wide it is along its length, as the recipe measured it between its two seams. Fails if the widest
  place is more than the band's limit (half, unless the recipe gave another) wider than the narrowest: a
  pillar that tapers to a point, or a limb that swells, has an edge that was measured wrong. The widths are
  printed either way: hold them against the photographs.

--selftest breaks the panels four ways in memory (a panel moved 6 mm, a triangle taken out, a triangle turned
over, a point of one side moved 1 mm) and fails unless each is caught with the panel's name; with a fair seam in
the file, a fifth: a point of a rim along it moved 3 mm across the seam. Then two squares of one part 3 mm apart,
which split and meet must both catch, and, touching, which meet must pass.
"""

import json
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

FIT = 0.0025  # cast.py's tolerance of 1.5 mm and the millimetre the source's two sides differ by
FAR = 0.03
FLUSH = 0.002  # half of cast.py's DEPTH: a rolled edge covers a step until the step is as deep as the edge
CLOSED = 0.002
NEAR = 0.006  # one and a half of cast.py's GAP: further apart, two rims do not share a seam there
FAIR = 0.0015  # a rim along a fair seam: what a panel cast in another view than the seam's may move a point
MEET = 0.001  # two pieces' bare rims: knit() leaves nothing, but joined() moves a point on another panel's seam after
LEVEL = 8  # degrees two surfaces turn by across a seam: under it they are one surface, over it they meet at a fold


def car(p):
    """A Blender point as the car's (x left, y up, z forward), in millimetres."""
    return f'({p[0] * 1000:.0f}, {p[2] * 1000:.0f}, {-p[1] * 1000:.0f})'


def read(obj):
    me = obj.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    tris = np.empty(len(me.polygons) * 3, dtype=np.int64)
    me.polygons.foreach_get('vertices', tris)
    lip = np.empty(len(me.polygons), dtype=bool)
    me.attributes['lip'].data.foreach_get('value', lip)
    bridged = np.empty(len(me.vertices), dtype=bool)
    me.attributes['bridged'].data.foreach_get('value', bridged)
    glass = np.empty(len(me.polygons), dtype=bool)  # a glass or a recess's floor: no rolled edge, an open rim
    me.attributes['loose'].data.foreach_get('value', glass)
    # In the car's frame: a loose part's points are counted from its own origin.
    return co.reshape(-1, 3) + np.array(obj.matrix_world.translation), tris.reshape(-1, 3), lip, glass, bridged


def rim_of(tris, lip):
    """The edges between a panel's surface and its rolled edge, as pairs of points."""
    def edges(t):
        return {frozenset(e) for f in t.tolist() for e in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0]))}
    return np.array([sorted(e) for e in edges(tris[~lip]) & edges(tris[lip])], dtype=np.int64).reshape(-1, 2)


def checked(panels, tree, source, joins):
    """The report's lines as (whether it passed, the panel or pair, what was measured)."""
    out = []

    def say(ok, who, text):
        out.append((bool(ok), who, text))

    for name, (co, tris, lip, glass, bridged) in panels.items():
        skin = tris[~lip]
        pts = np.vstack([co[np.unique(skin)], co[skin].mean(axis=1)])
        apart = np.concatenate([bridged[np.unique(skin)], bridged[skin].any(axis=1)])
        d = np.array([tree.find_nearest(Vector(p))[3] for p in pts])
        if apart.any():
            say(True, name, f'bridged: {100 * apart.mean():.0f} % of it is carried on under a detail, up to '
                            f'{d[apart].max() * 1000:.1f} mm from the source at {car(pts[apart][d[apart].argmax()])}')
        pts, d = pts[~apart], d[~apart]
        if len(pts):
            worst = pts[d.argmax()]
            far = max(tree.find_nearest(Vector(p))[3] for p in co[~bridged])
            say(np.percentile(d, 95) <= FIT and far <= FAR, name,
                f'fit: {np.median(d) * 1000:.2f} mm from the source (median), 95 % within {np.percentile(d, 95) * 1000:.2f}, '
                f'at most {d.max() * 1000:.1f} at {car(worst)}; its furthest point of all {far * 1000:.1f}')
            own = BVHTree.FromPolygons(co.tolist(), skin.tolist())
            e0, e1 = co[rim_of(tris, lip)[:, 0]], co[rim_of(tris, lip)[:, 1]]

            def off_rim(p):
                f = np.clip(((p - e0) * (e1 - e0)).sum(axis=1) / np.maximum(((e1 - e0)**2).sum(axis=1), 1e-12), 0, 1)
                return np.linalg.norm(e0 + f[:, None] * (e1 - e0) - p, axis=1).min(initial=np.inf)  # a glass has no rim

            box = np.all((source > co.min(axis=0) - 0.01) & (source < co.max(axis=0) + 0.01), axis=1)
            back, where = [], []
            for p in source[box][::3]:
                at, normal, face, dist = own.find_nearest(Vector(p), 0.03)
                # Not what lies beside the panel (off its rim: a neighbour that stands proud) or over a bridged part.
                if at is not None and dist > 1e-9 and abs((Vector(p) - at).normalized() @ normal) > 0.95 \
                        and not bridged[skin[face]].any() and off_rim(np.array(at)) > 0.02:
                    back.append(dist)
                    where.append(p)
            back = np.array(back)
            if len(back):
                say(np.percentile(back, 95) <= FIT, name,
                    f'back: the source is {np.median(back) * 1000:.2f} mm from it (median of {len(back)} points), 95 % '
                    f'within {np.percentile(back, 95) * 1000:.2f}, at most {back.max() * 1000:.1f} at '
                    f'{car(where[back.argmax()])}')
            else:  # a strip under 4 cm wide: all of it is by its rim
                say(True, name, 'back: none of the source lies over its middle, 2 cm or more inside its rim')
        else:
            say(True, name, 'laid on: none of it is cast from the source, so none of it is measured against it')

        flat = (np.linalg.norm(np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]]), axis=1) < 2e-10).sum()
        ways = {}
        for f, t in enumerate(tris.tolist()):
            for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
                ways.setdefault(e, []).append(f)
        thick = sum(len(ways.get(e, [])) + len(ways.get(e[::-1], [])) > 2 for e in ways)
        turned = sum(len(f) > 1 for f in ways.values())
        holes = sum(e[::-1] not in ways and not lip[f[0]] and not glass[f[0]] for e, f in ways.items() if len(f) == 1)
        n = np.cross(co[skin[:, 1]] - co[skin[:, 0]], co[skin[:, 2]] - co[skin[:, 0]])
        inwards = sum((Vector(x) @ tree.find_nearest(Vector(c))[1]) < 0
                      for x, c, over in zip(n, co[skin].mean(axis=1), bridged[skin].any(axis=1)) if not over)
        say(not (flat or thick or turned or holes) and inwards <= 0.01 * len(skin), name,
            f'mesh: {len(skin)} triangles and {lip.sum()} in the rolled edge; {flat} without area, {thick} edges with '
            f'three faces, {turned} with two faces turned against each other, {holes} open edges in the surface, '
            f'{inwards} triangles facing in')

        twin = name[:-2] + '_R' if name.endswith('_L') else name[:-2] + '_L' if name.endswith('_R') else name
        if twin in panels and not lopsided[name]:
            def ordered(x):
                x = np.round(x, 5) + 0.0
                return x[np.lexsort(x.T)]
            a, b = ordered(co * [-1, 1, 1]), ordered(panels[twin][0])
            same = a.shape == b.shape and np.abs(a - b).max() < 2e-5
            say(same, name, 'mirror: ' + ('the same on both sides' if same else f'differs from {twin} mirrored'))

    names = list(panels)
    for a_name in names:
        for b_name in names:
            if a_name == b_name or not (joins[a_name] and joins[b_name]):
                continue
            (co, tris, lip, *_), (other, other_tris, other_lip, *_) = panels[a_name], panels[b_name]
            rim, far_rim = rim_of(tris, lip), rim_of(other_tris, other_lip)
            if not len(rim) or not len(far_rim):  # a glass alone
                continue
            p0, p1 = other[far_rim[:, 0]], other[far_rim[:, 1]]
            normals = np.zeros_like(co)
            skin = tris[~lip]
            np.add.at(normals, skin.ravel(), np.repeat(np.cross(co[skin[:, 1]] - co[skin[:, 0]], co[skin[:, 2]] - co[skin[:, 0]]), 3, axis=0))
            gap, flush, at, low = [], [], [], []
            runs = {}  # the ways the rim runs at each of its points
            for a, b in rim.tolist():
                way = (co[b] - co[a]) / np.linalg.norm(co[b] - co[a])
                runs.setdefault(a, []).append(way)
                runs.setdefault(b, []).append(way)
            far_way = (p1 - p0) / np.maximum(np.linalg.norm(p1 - p0, axis=1), 1e-12)[:, None]
            beside = {}  # each rim point's own end of the rolled edge: the nearest of the points it shares a face with
            for f in tris[lip].tolist():
                for v in f:
                    beside.setdefault(v, set()).update(f)
            rim_points = set(rim.ravel())
            for v in sorted(rim_points):
                f = np.clip(((co[v] - p0) * (p1 - p0)).sum(axis=1) / np.maximum(((p1 - p0)**2).sum(axis=1), 1e-12), 0, 1)
                q = p0 + f[:, None] * (p1 - p0)
                d = np.linalg.norm(q - co[v], axis=1)
                if d.min() < NEAR and max(abs(way @ far_way[d.argmin()]) for way in runs[v]) > 0.82:
                    gap.append(d.min())
                    flush.append(abs((q[d.argmin()] - co[v]) @ normals[v] / np.linalg.norm(normals[v])))
                    at.append(co[v])
                    ends = beside[v] - rim_points
                    if not ends:
                        # Keep checking the rest of the car, but never pass a
                        # seam whose rolled edge has no measurable depth.
                        say(False, f'{a_name} at {b_name}', f'seam: no inner edge at {car(co[v])}')
                    else:
                        low.append(min(ends, key=lambda u: np.linalg.norm(co[u] - co[v])))
            if not low:
                continue
            edge = BVHTree.FromPolygons(other.tolist(), other_tris[other_lip].tolist())
            closed = np.array([edge.find_nearest(Vector(co[v]))[3] for v in low])
            say(max(flush) <= FLUSH and closed.max() <= CLOSED, f'{a_name} at {b_name}',
                f'seam: {len(gap)} points, the gap {np.mean(gap) * 1000:.1f} mm ({min(gap) * 1000:.1f} to {max(gap) * 1000:.1f}); '
                f'flush within {max(flush) * 1000:.2f} at {car(at[int(np.argmax(flush))])}; closed within '
                f'{closed.max() * 1000:.2f} at {car(co[low[closed.argmax()]])}')
    return out


def beside(panel, lines):
    """For each fair line a panel's rim runs along: the line's number, the rim's points there (each point
    belongs to the line it is nearest to, within NEAR of it and 3 cm in from its ends, where the rim runs along
    the line within 10 degrees), how far along the line and how far to one side of it each is, and which way
    that is."""
    co, tris, lip, glass, _ = panel
    edges = np.sort(np.concatenate([tris[glass][:, [0, 1]], tris[glass][:, [1, 2]], tris[glass][:, [2, 0]]]), axis=1)
    pairs, count = np.unique(edges, axis=0, return_counts=True)
    sides = np.concatenate([rim_of(tris, lip), pairs[count == 1]]).astype(np.int64)  # the rim's edges
    rim = np.unique(sides)
    if not len(rim) or not lines:
        return []
    ways = {}  # at each rim point, the ways its rim's edges run
    for a, b in sides:
        way = (co[b] - co[a]) / max(np.linalg.norm(co[b] - co[a]), 1e-12)
        ways.setdefault(int(a), []).append(way)
        ways.setdefault(int(b), []).append(way)
    surface = tris[~lip]
    faces = np.cross(co[surface[:, 1]] - co[surface[:, 0]], co[surface[:, 2]] - co[surface[:, 0]])
    normal = np.zeros_like(co)
    for k in range(3):
        np.add.at(normal, surface[:, k], faces)
    found = []  # for each line: each rim point's distance, its foot on the line, the line's way there, how far along
    for line in lines:
        a, ab = line[:-1], np.diff(line, axis=0)
        long = np.linalg.norm(ab, axis=1)
        t = np.clip(((co[rim, None] - a) * ab).sum(axis=2) / long**2, 0, 1)
        d = np.linalg.norm(co[rim, None] - (a + t[..., None] * ab), axis=2)
        k, each = d.argmin(axis=1), np.arange(len(rim))
        found.append((d[each, k], a[k] + t[each, k, None] * ab[k], ab[k] / long[k, None],
                      np.concatenate([[0], np.cumsum(long)])[k] + t[each, k] * long[k], long.sum()))
    nearest = np.argmin([f[0] for f in found], axis=0)
    out = []
    for number, (d, foot, way, far, length) in enumerate(found):
        # A point counts where its rim runs along the line on both sides of it: not at a corner of the panel,
        # nor where another of its rims comes in.
        runs = np.array([len(ways[int(v)]) == 2 and min(abs(w @ t) for w in ways[int(v)]) > 0.985 for v, t in zip(rim, way)])
        pick = (nearest == number) & (d < NEAR) & (far > 0.03) & (far < length - 0.03) & runs
        if length >= 0.15 and pick.sum() >= 6:
            across = np.cross(normal[rim[pick]], way[pick])
            across /= np.maximum(np.linalg.norm(across, axis=1), 1e-12)[:, None]
            out.append((number, rim[pick], far[pick], ((co[rim[pick]] - foot[pick]) * across).sum(axis=1), across))
    return out


def fairness(panels, lines):
    """The report's lines for the seams made fair: how far the rim's points wander about an even line beside
    the fair one (their distance to its side as a straight line or one bow along it)."""
    out = []
    for name, panel in panels.items():
        for number, points, far, off, _ in beside(panel, lines):
            wander = np.abs(off - np.polyval(np.polyfit(far, off, 2), far)).max()
            long = np.linalg.norm(np.diff(lines[number], axis=0), axis=1).sum()
            out.append((wander <= FAIR, name, f'fair: {len(points)} points of its rim wander {wander * 1000:.2f} mm, '
                        f'{off.min() * 1000:.1f} to {off.max() * 1000:.1f} mm to one side of the fair line of {long * 100:.0f} cm '
                        f'from {car(lines[number][0])}'))
    return out


def pieces(count, skin):
    """Each point's piece of a surface: the lowest number of a point joined to it."""
    piece = np.arange(count)
    while True:
        low = piece[skin].min(axis=1)
        before = piece.copy()
        for k in range(3):
            np.minimum.at(piece, skin[:, k], low)
        piece = piece[piece]
        if (piece == before).all():
            return piece


def split(panels, shades):
    """The report's lines for the panels whose surface is in pieces: whether two pieces of one colour are one
    surface cast in two. `shades` is each panel's faces' colours."""
    out = []
    for name, (co, tris, lip, _, _) in panels.items():
        skin, shade = tris[~lip], np.asarray(shades[name])[~lip]
        if len(skin) < 2:
            continue
        piece = pieces(len(co), skin)
        if len(np.unique(piece[np.unique(skin)])) < 2:
            continue
        edges = np.sort(np.concatenate([skin[:, [0, 1]], skin[:, [1, 2]], skin[:, [2, 0]]]), axis=1)
        sides, count = np.unique(edges, axis=0, return_counts=True)
        sides = sides[count == 1]  # the surface's own edge, with a rolled edge under it or none
        rim = np.unique(sides)
        faces = np.cross(co[skin[:, 1]] - co[skin[:, 0]], co[skin[:, 2]] - co[skin[:, 0]])
        normal, colour = np.zeros_like(co), np.empty(len(co), dtype=object)
        for k in range(3):
            np.add.at(normal, skin[:, k], faces)
            colour[skin[:, k]] = shade
        normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]
        ways = {}
        for a, b in sides:
            way = (co[b] - co[a]) / max(np.linalg.norm(co[b] - co[a]), 1e-12)
            ways.setdefault(int(a), []).append(way)
            ways.setdefault(int(b), []).append(way)
        d = np.linalg.norm(co[rim, None] - co[rim][None], axis=2)
        found = {}  # for each two pieces of one colour: the points where their rims run side by side
        for i, j in zip(*np.nonzero((d > 0.0005) & (d < NEAR))):  # nearer than that they are one line's two halves
            a, b = int(rim[i]), int(rim[j])
            if (i < j and piece[a] != piece[b] and colour[a] == colour[b]
                    and max(abs(u @ v) for u in ways[a] for v in ways[b]) > 0.82):
                turn = np.degrees(np.arccos(min(1.0, normal[a] @ normal[b])))
                found.setdefault((min(piece[a], piece[b]), max(piece[a], piece[b])), []).append((a, d[i, j], turn))
        # Level along the seam as a whole: a fold that fades out towards one end is still a fold.
        one = [pairs for pairs in found.values() if len(pairs) >= 4 and np.median([t for _, _, t in pairs]) < LEVEL]
        for pairs in one:
            at = co[[a for a, _, _ in pairs]]
            far = np.linalg.norm(at[:, None] - at[None], axis=2)
            first, last = np.unravel_index(far.argmax(), far.shape)
            out.append((False, name, f'split: two pieces of its {colour[pairs[0][0]]} surface have {len(pairs)} points of their '
                        f'rims side by side, {min(g for _, g, _ in pairs) * 1000:.1f} to {max(g for _, g, _ in pairs) * 1000:.1f} mm '
                        f'apart, and turn {np.median([t for _, _, t in pairs]):.0f} degrees across the seam (median), from '
                        f'{car(at[first])} to {car(at[last])}: one surface cast in two'))
        if not one:
            out.append((True, name, f'split: its surface is in {len(np.unique(piece[np.unique(skin)]))} pieces, none of them one '
                        f'surface cast in two'))
    return out


def meeting(panels):
    """The report's lines for the panels whose pieces meet with bare edges: how far apart their rims are there."""
    out = []
    for name, (co, tris, lip, _, _) in panels.items():
        skin = tris[~lip]
        if len(skin) < 2:
            continue
        piece = pieces(len(co), skin)
        edges = np.sort(np.concatenate([skin[:, [0, 1]], skin[:, [1, 2]], skin[:, [2, 0]]]), axis=1)
        sides, count = np.unique(edges, axis=0, return_counts=True)
        rolled = np.unique(tris[lip]) if lip.any() else np.array([], np.int64)
        bare = sides[(count == 1) & ~np.isin(sides, rolled).all(axis=1)]  # the surface's edge with nothing under it
        if len(np.unique(piece[bare])) < 2:
            continue
        a, b = co[bare[:, 0]], co[bare[:, 1]]
        way = (b - a) / np.maximum(np.linalg.norm(b - a, axis=1), 1e-12)[:, None]
        gaps = []
        for i in np.unique(bare):
            other = piece[bare[:, 0]] != piece[i]
            if not other.any():
                continue
            ab = b[other] - a[other]
            t = np.clip(((co[i] - a[other]) * ab).sum(axis=1) / np.maximum((ab * ab).sum(axis=1), 1e-12), 0, 1)
            d = np.linalg.norm(a[other] + t[:, None] * ab - co[i], axis=1)
            own = way[(bare == i).any(axis=1)]
            # Only where the two rims run side by side: beside a corner where they part, a point is near the
            # other's end without a seam between them.
            if d.min() < NEAR and np.abs(own @ way[other][d.argmin()]).max() > 0.82:
                gaps.append((d.min(), i))
        if gaps:
            worst, at = max(gaps)
            out.append((worst <= MEET, name, f'meet: {len(gaps)} points where its pieces meet with bare edges, '
                        f'{np.mean([g for g, _ in gaps]) * 1000:.1f} mm apart on average, at most {worst * 1000:.1f} at '
                        f'{car(co[at])}'))
    return out


def bands(measured):
    """The report's lines for the bands the recipe named: each as (its name, the limit, its widths along it,
    where each was measured)."""
    out = []
    for name, limit, wide, at in measured:
        wide, at = np.array(wide), np.array(at)
        out.append((wide.max() <= limit * wide.min(), name, f'band: {wide.min() * 1000:.0f} to {wide.max() * 1000:.0f} mm wide '
                    f'along {len(wide)} cm, narrowest at {car(at[wide.argmin()])}, widest at {car(at[wide.argmax()])}; '
                    f'it may be {(limit - 1) * 100:.0f} % wider at its widest than at its narrowest'))
    return out


def report(lines):
    for ok, who, text in lines:
        print(f'{"ok  " if ok else "FAIL"} {who}: {text}')
    return [who for ok, who, _ in lines if not ok]


ref = max(bpy.data.collections['Reference'].objects, key=lambda o: len(o.data.vertices)).data
source = np.empty(len(ref.vertices) * 3)
ref.vertices.foreach_get('co', source)
source = source.reshape(-1, 3)
faces = np.empty(len(ref.polygons) * 3, dtype=np.int64)
ref.polygons.foreach_get('vertices', faces)
tree = BVHTree.FromPolygons(source.tolist(), faces.reshape(-1, 3).tolist())
# A part delivered finished (blender/cast_part.py) may have faces of four corners and lack some of the marks: here, in memory
# only, it gets triangles as the others have, and marks that say no.
for o in bpy.data.collections['Export'].objects:
    if o.type != 'MESH':
        continue
    if any(len(p.vertices) > 3 for p in o.data.polygons):
        whole = bmesh.new()
        whole.from_mesh(o.data)
        bmesh.ops.triangulate(whole, faces=whole.faces)
        whole.to_mesh(o.data)
        whole.free()
    for mark, domain in (('lip', 'FACE'), ('loose', 'FACE'), ('bridged', 'POINT')):
        if mark not in o.data.attributes:
            o.data.attributes.new(mark, 'BOOLEAN', domain)
panels = {o.name: read(o) for o in sorted(bpy.data.collections['Export'].objects, key=lambda o: o.name) if o.type == 'MESH'}
joins = {o.name: o.get('joins', 1) for o in bpy.data.collections['Export'].objects}
lopsided = {o.name: o.get('lopsided', 0) for o in bpy.data.collections['Export'].objects}
fair = [np.array(line) for line in json.loads(bpy.context.scene.get('fair', '[]'))]
shades = {o.name: [o.data.materials[f.material_index].name for f in o.data.polygons]
          for o in bpy.data.collections['Export'].objects if o.type == 'MESH'}
failed = report(checked(panels, tree, source, joins) + fairness(panels, fair) + split(panels, shades) + meeting(panels)
                + bands(json.loads(bpy.context.scene.get('bands', '[]'))))
print(f'{len(panels)} panels, {sum(len(p[1]) for p in panels.values())} triangles in all: '
      + (f'FAILED at {sorted(set(failed))}' if failed else 'all checks passed'))

if '--selftest' in sys.argv:
    # The first panel with a cast surface to break: a part that is all glass or lens (no rolled edge) has none.
    cast = [n for n, (_, _, lip, glass, _) in panels.items() if (~lip & ~glass).sum() > 3]
    first = cast[0]
    side = next((n for n in cast if n.endswith('_R')), first)

    def broken(name, change):
        co, tris, lip, glass, bridged = panels[name]
        return {**panels, name: (*change(co.copy(), tris.copy(), lip.copy(), glass.copy()), bridged)}

    def without_one(co, tris, lip, glass):
        cast_faces = np.nonzero(~lip & ~glass)[0]  # fewer than a quarter of them all in a panel that is mostly glass
        i = int(cast_faces[min(len(tris) // 4, len(cast_faces) - 1)])
        return co, np.delete(tris, i, axis=0), np.delete(lip, i), np.delete(glass, i)

    def turned_one(co, tris, lip, glass):
        tris[len(tris) // 4] = tris[len(tris) // 4][::-1]
        return co, tris, lip, glass

    def nudged(co, tris, lip, glass):
        co[0] += (0, 0, 0.001)
        return co, tris, lip, glass

    breaks = [('moved 6 mm', first, 'fit', lambda co, tris, lip, glass: (co + (0, 0, 0.006), tris, lip, glass)),
              ('a triangle taken out', first, 'mesh', without_one),
              ('a triangle turned over', first, 'mesh', turned_one),
              ('a point moved 1 mm', side, 'mirror', nudged)]
    missed = []
    for what, name, kind, change in breaks:
        caught = any(not ok and who == name and text.startswith(kind) for ok, who, text in checked(broken(name, change), tree, source, joins))
        print(f'selftest: {name} with {what}: {"caught" if caught else "NOT CAUGHT"} by {kind}')
        missed += [] if caught else [what]
    failed += missed
    along = next(((name, hits[0]) for name in panels for hits in [beside(panels[name], fair)] if hits), None)
    if along:
        name, (number, points, _, _, across) = along

        def off_line(co, tris, lip, glass):
            co[points[len(points) // 2]] += 0.003 * across[len(points) // 2]
            return co, tris, lip, glass

        caught = any(not ok for ok, _, _ in fairness({name: broken(name, off_line)[name]}, fair))
        print(f'selftest: {name} with a point of a fair rim moved 3 mm: {"caught" if caught else "NOT CAUGHT"} by fair')
        failed += [] if caught else ['fair']
    # Two flat squares 3 mm apart in one part: one surface cast in two, unless they are of two colours.
    strip = np.array([(x, 0.02 * k, 0) for k in range(6) for x in (0, 0.1)], float)  # a ladder of five squares
    rungs = np.array([f for k in range(5) for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))])
    made = {'two': (np.vstack([strip, strip + (0.103, 0, 0)]), np.vstack([rungs, rungs + 12]), np.zeros(20, bool),
                    np.zeros(20, bool), None)}
    caught = (not split(made, {'two': ['paint'] * 20})[0][0]) and split(made, {'two': ['paint'] * 10 + ['black'] * 10})[0][0]
    print(f'selftest: one surface in two pieces 3 mm apart: {"caught" if caught else "NOT CAUGHT"} by split, and not in two colours')
    failed += [] if caught else ['split']
    touching = {'two': (np.vstack([strip, strip + (0.1, 0, 0)]), *made['two'][1:])}
    caught = (not meeting(made)[0][0]) and meeting(touching)[0][0]
    print(f'selftest: two pieces meeting with bare edges 3 mm apart: {"caught" if caught else "NOT CAUGHT"} by meet, '
          f'and touching: {"passed" if meeting(touching)[0][0] else "FAILED"}')
    failed += [] if caught else ['meet']
sys.exit(1 if failed else 0)
