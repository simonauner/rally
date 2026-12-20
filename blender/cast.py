"""
Shared by the cars' scripts that build a body from scratch as cast panels (blender/ljung1600/cast_body.py): every panel
is a mesh of its own with few polygons, measured off the car's high-resolution source, and nothing of an older
model is kept or patched. Import it from a script run with blender -P, with this folder (blender/) put on the path.

The source is the car's high-resolution mesh in the game model's frame (blender/smooth_panels.py, then
blender/align_source.py). Views and their 2D coordinates are blender/patch.py's (see its frame()): 'top' is car
(x, z), 'side' is car (z, y), ('tilt', degrees) is the side view tipped up and ('wrap', x, y, radius) is unrolled
round an axis along the car, for a panel that turns from the flank onto the top.

A car is cut into panels along its seams, and the seams are measured first, each of them once (blender/seams.py,
the mean of the car's two sides). seam() puts a measured line on the source as a line in space, so the panel on
either side of it takes the same line, each into its own view. A panel is then given as the seams round it, in
order: where one seam crosses the next, both end; where they do not meet, a straight edge joins them.

The panel's surface is the source's inside that outline: the mean of the car's two sides (the lower of the two
where they differ by more than 3 mm: one side then has a detail the other lacks), lightly smoothed (each point
takes the plane through the points round it). Nothing outside the outline is measured, since what lies there is
often another part that stands proud of the panel (an arch's flare, a bumper) or a drop (a grille); the surface is
carried on a little past the outline from inside it. What stands off the smoothed surface by 2 mm is a detail
on the panel (a handle, a lamp), not its shape, and the surface is carried on under it, straight across in space. An outline in `without` names a detail that is
left out the same way though it is too low to be told (a moulding that becomes a part of its own).

The mesh is a triangulation inside the outline: its rim's points first, then a point at a time where it is
furthest from the surface, until it is within `tolerance` or would pass `limit` triangles. A panel may have
openings (a door's window): the panel ends round each as it does at its outline, with an edge rolled deeper,
down past the glass, and the glass is a panel of its own cast to the opening's seams, without a rolled edge,
in the same object. A panel across the car
is built as its left half and mirrored, so it is the same on both sides and has a line of points down the middle.

Sheet metal ends in a rolled edge, and the edge is what closes the body: a panel's rim stands half of GAP inside
its seams, and from it one row of faces goes down to the seam itself, DEPTH under the surface along its normal
and OVER past the seam's line, where it runs into the neighbour's. The rim is a sharp edge, so the roll does not shade into the
panel. Two panels' surfaces are measured apart and differ by a millimetre or two at their seam, most at corners,
so joined() runs last: along every seam two neighbours' rims are put level, each moved half the way, and their
rolled edges end in the same points, so the body is closed; met() then closes a corner where three or four panels meet. The faces of the roll carry the face attribute 'lip', and the points where the surface is carried on under
a detail named in `without` the point attribute 'bridged': there the panel is meant to leave the source
(blender/cast_check.py measures those points apart).

What is too small or uneven on the source to cast, or not on it at all, is a plain shape instead: laid() lays a bar
on panels already built (a strip, a handle, a moulding), and box(), rod() and turned() make the solids of an
underside and a wheel. A script adds them with built() after joined(), as rolled-edge faces with all their points
'bridged', so the check asks only that their meshes are whole.
"""

import itertools
import json

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

from patch import blur, frame, inside, load, nearest, rounded, sample

GAP = 0.004  # between two panels' rims across a seam
DEPTH = 0.004  # how far under the surface a rolled edge ends
OVER = 0.0005  # and how far past the seam's line, so two neighbours' edges cross
FINE = 0.005  # between the points the source is measured at for a panel's surface
STEP = 0.01  # between the points a mesh is measured at, and along a seam
CALM = (0.05, 0.10)  # the lengths a panel's surface is evened out over for its normals: across a shape, and along it
COLOURS = {'paint': (0.75, 0.2, 0.15, 1), 'glass': (0.1, 0.12, 0.15, 1), 'black': (0.03, 0.03, 0.03, 1),
           'chrome': (0.73, 0.75, 0.76, 1), 'lamp': (0.95, 0.91, 0.63, 1), 'amber': (0.91, 0.56, 0.16, 1),
           'tail': (0.63, 0.09, 0.09, 1), 'reverse': (0.85, 0.83, 0.8, 1), 'rubber': (0.14, 0.14, 0.14, 1),
           'dark': (0.23, 0.23, 0.23, 1), 'plate': (0.9, 0.9, 0.86, 1), 'gold': (0.72, 0.6, 0.28, 1),
           'white': (0.9, 0.9, 0.9, 1), 'fog': (0.5, 0.08, 0.08, 1), 'smoked': (0.2, 0.09, 0.09, 1),
           'red': (0.78, 0.08, 0.11, 1), 'reflector': (0.63, 0.09, 0.09, 1), 'parking': (0.63, 0.09, 0.09, 1),
           'tinted': (0.88, 0.74, 0.72, 1), 'smoked_reverse': (0.23, 0.19, 0.18, 1),
           'lens': (0.8, 0.88, 0.95, 1), 'diffuser': (0.73, 0.75, 0.76, 1)}


class Source:
    """The high-resolution source: its points, its triangles and a tree to cast rays on."""

    def __init__(self, path):
        self.co, self.tris = load(path)
        self.tree = BVHTree.FromPolygons(self.co.tolist(), self.tris.tolist())

    def height(self, view, uv, side=1):
        """The source's height at 2D points of a view, nan where it has none."""
        lift, flat, facing = frame(view, side)
        hits = [self.tree.ray_cast(Vector(p), Vector(-n))[0] for p, n in zip(lift(uv, 3), facing(uv))]
        return np.array([np.nan if p is None else flat(np.array([p]))[1][0] for p in hits])

    def mean_height(self, view, uv, side=1):
        """The mean of the car's two sides there, or the one side that has a surface. Where the sides differ by
        more than 3 mm one of them has something the other lacks (a filler cap, a wiper), and the lower is taken:
        their mean would put half of it on both sides."""
        h = self.height(view, uv, side)
        across = view in ('top', 'front', 'rear') or view[0] == 'round'  # the views with the car's middle in them
        other = self.height(view, uv * [-1, 1] if across else uv, side if across else -side)
        both = np.where(np.abs(h - other) > 0.003, np.minimum(h, other), (h + other) / 2)
        return np.where(np.isnan(h), other, np.where(np.isnan(other), h, both))


def thinned(line, tolerance):
    """A line's fewest points that follow it within `tolerance` (Douglas-Peucker)."""
    keep = np.zeros(len(line), bool)
    keep[[0, -1]] = True
    todo = [(0, len(line) - 1)]
    while todo:
        a, b = todo.pop()
        if b - a < 2:
            continue
        ab = line[b] - line[a]
        t = np.clip((line[a + 1:b] - line[a]) @ ab / max(ab @ ab, 1e-12), 0, 1)
        d = np.linalg.norm(line[a + 1:b] - (line[a] + t[:, None] * ab), axis=1)
        i = a + 1 + int(d.argmax())
        if d[i - a - 1] > tolerance:
            keep[i] = True
            todo += [(a, i), (i, b)]
    return line[keep]


CORNER = 15  # degrees a measured line turns by at one of its points for that point to be a corner
FAIRED = []  # the line in space of each stretch of a seam made fair, for blender/cast_check.py
BANDS = []  # each band banded() measured: its name, its limit, its widths and their places, for the same


def smoothest(values, tolerance, fixed=(), given=None):
    """`values` at evenly spaced places as the smoothest line that is within `tolerance` of every one of them:
    straight if that is, else one even bow (a parabola), else the line whose bend changes least from place to
    place (the smallest sum of its third differences' squares) and that stays in that band, which turns only
    where the values make it. It passes through the places `fixed`. `given` marks the places that were measured:
    the others are filled in between them."""
    n = len(values)
    given = np.ones(n, bool) if given is None else given
    pinned = np.zeros(n, bool)
    pinned[list(fixed)] = True
    at = np.arange(n) / max(n - 1, 1)
    known = given | pinned
    for order in (1, 2):
        fit = np.polyval(np.polyfit(at[known], values[known], order, w=np.where(pinned, 1e3, 1.0)[known]), at)
        if np.abs(fit - values)[known].max() <= tolerance:
            return fit
    # Each measured place pulls the line a little; one the line leaves by more than the tolerance pulls harder,
    # until none does. Counted from the straight line through the ends, so that the sums stay small numbers.
    base = values[0] + (values[-1] - values[0]) * at
    third = np.diff(np.eye(n), 3, axis=0)
    bend, pull = third.T @ third, np.where(pinned, 1e4, np.where(given, 1e-10, 0.0))
    for _ in range(120):
        fit = base + np.linalg.solve(np.diag(pull) + bend, pull * (values - base))
        far = known & ~pinned & (np.abs(fit - values) > tolerance)
        if not far.any():
            break
        pull[far] = np.minimum(pull[far] * 4, 1e4)
    return fit


def faired(points, tolerance):
    """A measured line with each stretch between two corners made fair: its points moved, across the stretch's
    chord, onto the smoothest line within `tolerance` of them (smoothest()). A window's edge, a moulding and a
    belt line are straight or evenly curved on a car; measured on a source they wander by millimetres from
    point to point. A corner is a point the line turns by more than CORNER at, and stays where it is. With the
    line, its corners."""
    p = np.asarray(points, float).copy()
    way = np.diff(p, axis=0)
    across = way[:-1, 0] * way[1:, 1] - way[:-1, 1] * way[1:, 0]
    turn = np.degrees(np.abs(np.arctan2(across, (way[:-1] * way[1:]).sum(axis=1))))
    corners = [0] + [int(i) + 1 for i in np.nonzero(turn > CORNER)[0]] + [len(p) - 1]
    for a, b in zip(corners, corners[1:]):
        chord = p[b] - p[a]
        length = np.linalg.norm(chord)
        if b - a < 2 or length < 4 * STEP:
            continue
        normal = np.array([-chord[1], chord[0]]) / length
        u, v = (p[a:b + 1] - p[a]) @ chord / length, (p[a:b + 1] - p[a]) @ normal
        place = np.round(u / STEP).astype(int)
        if (np.diff(place) < 1).any():  # it doubles back, or two points are closer than a line's places
            continue
        values, given = np.zeros(place[-1] + 1), np.zeros(place[-1] + 1, bool)
        values[place], given[place] = v, True
        fit = smoothest(values, tolerance, fixed=(0, place[-1]), given=given)
        p[a:b + 1] = p[a] + np.outer(u, chord / length) + np.outer(fit[place], normal)
    return p, p[corners]


def seam(source, view, points, side=1, corners=False, tolerance=0.0005, fair=None):
    """A seam measured in a view, as a line in space on the source (Blender coordinates): its corners rounded
    (unless corners=True keeps them, for an outline round a detail), its height the source's, evened out along
    the line (it runs in a groove), and thinned to the points that follow it within `tolerance`, half a
    millimetre unless given. Every panel along the seam takes these same points, and each point is two triangles
    of rolled edge on either side of it: a looser tolerance makes a lighter car.
    `fair` is for a line that is straight or evenly curved on the car (a window's edge, a moulding, a belt
    line): how far the seam may leave its measured points, and the source's heights along it, to be the
    smoothest line between each two corners (faired()). The panels and the bars along a fair seam are
    fair with it; a panel cast in another view has the seam's height as its edge, so the height matters as
    much. blender/cast_check.py holds the panels' rims to the line ('fair')."""
    lift, _, _ = frame(view, side)
    uv = np.asarray(points, float)
    if fair:
        uv, ends = faired(uv, fair)
    if corners:
        d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(uv, axis=0), axis=1))])
        uv = np.stack([np.interp(np.arange(0, d[-1], STEP), d, uv[:, k]) for k in range(2)], axis=1)
    else:
        uv = rounded(uv)
    h = source.mean_height(view, uv, side)
    there = ~np.isnan(h)
    h = np.interp(np.arange(len(h)), np.nonzero(there)[0], h[there])
    k = np.exp(-0.5 * (np.arange(-6, 7) / 2)**2)
    h = np.convolve(np.pad(h, 6, mode='edge'), k / k.sum(), mode='valid')
    if fair:  # the height too, between the places nearest the same corners; the line's own two ends are free
        at = sorted({int(np.linalg.norm(uv - end, axis=1).argmin()) for end in ends})
        for a, b in zip(at, at[1:]):
            if b - a >= 6:
                inner = [i for i, place in ((0, a), (b - a, b)) if 0 < place < len(h) - 1]
                h[a:b + 1] = smoothest(h[a:b + 1], fair, fixed=inner)
                FAIRED.append(lift(uv[a:b + 1], h[a:b + 1]))
    return thinned(lift(uv, h), tolerance)


def banded(seams, name, one, other, limit=1.5):
    """How wide the band between the seams `one` and `other` is along it: a pillar, a post between two windows,
    a frame's limb. Such a band has one width on a car, or one that changes evenly and little (a pillar is a
    little wider where it runs into the roof: the Brenner's 42 mm at its foot and 59 under the roof); a band
    that tapers to a point or swells has an edge that was measured wrong (a faint line followed past a
    mirror's foot: the limb beside that pillar was 12 mm wide at one place and 65 at another). Measured from `one`, a centimetre apart, to the nearest
    place on `other`, where the two run side by side within 25 degrees and 25 cm, without the tenth at each
    end of that run, where they part or meet a corner. Printed, and kept for blender/cast_check.py, which
    fails the band if its widest place is more than `limit` times its narrowest."""
    def dense(line):
        d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
        p = np.stack([np.interp(np.arange(0, d[-1], STEP), d, line[:, k]) for k in range(3)], axis=1)
        way = np.gradient(p, axis=0)
        return p, way / np.maximum(np.linalg.norm(way, axis=1), 1e-12)[:, None]

    (p, pway), (q, qway) = dense(seams[one]), dense(seams[other])
    d = np.linalg.norm(p[:, None] - q[None], axis=2)
    near = d.argmin(axis=1)
    wide = d[np.arange(len(p)), near]
    beside = (np.abs((pway * qway[near]).sum(axis=1)) > np.cos(np.radians(25))) & (wide < 0.25)
    runs = np.split(np.arange(len(p)), np.nonzero(~beside)[0])  # each run starts on the place that ended the last
    run = max(runs, key=lambda r: beside[r].sum())
    run = run[beside[run]]
    assert len(run) >= 10, f'{name}: {one} and {other} do not run side by side for 10 cm'
    run = run[max(len(run) // 10, 1):-max(len(run) // 10, 1)]
    print(f'{name}: {wide[run].min() * 1000:.0f} to {wide[run].max() * 1000:.0f} mm wide along {len(run)} cm')
    BANDS.append((name, limit, wide[run].round(5).tolist(), np.round(p[run], 5).tolist()))


def crossing(a, b):
    """Where the line `a` last crosses the line `b`: the segment of each and the share along it, or None."""
    found = None
    q, s = b[:-1], b[1:] - b[:-1]
    for i in range(len(a) - 1):
        p, r = a[i], a[i + 1] - a[i]
        den = r[0] * s[:, 1] - r[1] * s[:, 0]
        with np.errstate(divide='ignore', invalid='ignore'):
            t = ((q[:, 0] - p[0]) * s[:, 1] - (q[:, 1] - p[1]) * s[:, 0]) / den
            u = ((q[:, 0] - p[0]) * r[1] - (q[:, 1] - p[1]) * r[0]) / den
        hit = np.nonzero((np.abs(den) > 1e-14) & (t > -1e-9) & (t < 1 + 1e-9) & (u > -1e-9) & (u < 1 + 1e-9))[0]
        if len(hit):
            k = hit[np.argmax(t[hit])]  # the last along this segment too, if `b` crosses it twice
            found = i, float(t[k]), int(k), float(u[k])
    return found


def chained(lines):
    """The closed outline made of (a line, its kind of edge) in order round a panel, counter-clockwise: each line
    ends where it crosses the next, or is joined to it by a straight edge. With it, for each of its edges, its
    kind: 0 for none (a line that is no seam: a mirrored panel's middle), 1 for an edge rolled against a
    neighbour, 2 for one rolled deep, round glass. A straight edge that joins two lines is of kind 1."""
    if len(lines) == 1:  # one closed line (round a window), as it is
        points = lines[0][0][:-1] if np.linalg.norm(lines[0][0][0] - lines[0][0][-1]) < 1e-6 else lines[0][0]
        lines, cuts = [(points, lines[0][1])], [None]
    else:
        cuts = [crossing(a, b) for (a, _), (b, _) in zip(lines, lines[1:] + lines[:1])]
    points, rolled = [], []
    for k, (line, is_seam) in enumerate(lines):
        start, end = cuts[k - 1], cuts[k]
        first = start[2] + 1 if start else 0
        last = end[0] if end else len(line) - 1
        piece = list(line[first:last + 1])
        if start:
            piece.insert(0, line[start[2]] + start[3] * (line[start[2] + 1] - line[start[2]]))
        if end:
            piece.append(line[end[0]] + end[1] * (line[end[0] + 1] - line[end[0]]))
        piece = [p for i, p in enumerate(piece) if i == 0 or np.linalg.norm(p - piece[i - 1]) > 1e-6]
        if points and np.linalg.norm(piece[0] - points[-1]) < 1e-6:
            piece = piece[1:]  # the crossing both lines end at
        elif points:
            rolled.append(1)  # the straight edge that joins two lines
        points += piece
        rolled += [is_seam] * (len(points) - 1 - len(rolled))  # rolled[i] is the edge from point i to the next
    if np.linalg.norm(points[0] - points[-1]) < 1e-6:
        points = points[:-1]
    else:
        rolled.append(1)
    points, rolled = np.array(points), np.array(rolled, dtype=int)
    x, y = points.T
    if (x * np.roll(y, -1) - np.roll(x, -1) * y).sum() < 0:  # clockwise: turn it round, its edges with it
        points, rolled = points[::-1], np.roll(rolled[::-1], -1)
    return points, rolled


def knot(outline):
    """Where a closed outline crosses itself (a 2D point), or None."""
    a, b = outline, np.roll(outline, -1, axis=0)
    r = b - a
    for i in range(len(a) - 2):
        j = np.arange(i + 2, len(a) - (i == 0))  # not the edges next to this one
        den = r[i, 0] * r[j, 1] - r[i, 1] * r[j, 0]
        with np.errstate(divide='ignore', invalid='ignore'):
            t = ((a[j, 0] - a[i, 0]) * r[j, 1] - (a[j, 1] - a[i, 1]) * r[j, 0]) / den
            u = ((a[j, 0] - a[i, 0]) * r[i, 1] - (a[j, 1] - a[i, 1]) * r[i, 0]) / den
        hit = np.nonzero((np.abs(den) > 1e-14) & (t > 0) & (t < 1) & (u > 0) & (u < 1))[0]
        if len(hit):
            return a[i] + t[hit[0]] * r[i]
    return None


def sparse(outline, kinds, least):
    """An outline without its edges shorter than `least`: of such an edge's two points the one where the outline
    turns less is dropped, unless both are corners (over 30 degrees). An edge moved inwards by more than its own
    length turns over, and the rim crosses itself."""
    outline, kinds = list(outline), list(kinds)
    while True:
        p = np.array(outline)
        edge = np.roll(p, -1, axis=0) - p
        length = np.linalg.norm(edge, axis=1)
        way = edge / length[:, None]
        turn = np.degrees(np.arccos(np.clip((way * np.roll(way, 1, axis=0)).sum(axis=1), -1, 1)))  # at each point
        short = [i for i in np.argsort(length) if length[i] < least
                 and min(turn[i], turn[(i + 1) % len(p)]) < 30]
        if not short:
            return p, np.array(kinds)
        i = short[0]
        j = (i + 1) % len(p)
        drop = i if turn[i] < turn[j] else j
        # The edge that goes with the point is the short one, or, at the short edge's start, the one before it.
        del kinds[i if drop == j else i - 1]
        del outline[drop]
        if drop == 0:  # the outline now starts at its second point: its edges' kinds start there with it
            kinds.append(kinds.pop(0))


def inset(outline, amounts, surface):
    """A counter-clockwise outline with each of its edges moved its amount inwards (outwards if negative): each
    point goes to where its two edges, so moved, meet. The amounts are measured on the surface, which a view sees
    shortened where it leans away."""
    out = outline.copy()
    edge = np.roll(outline, -1, axis=0) - outline
    normal = np.stack([-edge[:, 1], edge[:, 0]], axis=1) / np.linalg.norm(edge, axis=1)[:, None]
    middle = outline + edge / 2
    rise = (surface(middle + 0.005 * normal) - surface(middle - 0.005 * normal)) / 0.01
    seen = amounts / np.sqrt(1 + rise**2)
    for i in range(len(outline)):
        n = np.array([normal[i - 1], normal[i]])
        d = np.array([seen[i - 1], seen[i]])
        if abs(np.linalg.det(n)) > 0.3:
            out[i] += np.linalg.solve(n, d)
        else:  # a point on a run that turns under 17 degrees: where its two edges move by different amounts,
            # the point where they would meet lies far along the run
            out[i] += (n[0] + n[1]) / np.linalg.norm(n[0] + n[1]) * d[np.abs(d).argmax()]
    return out


def levelled(values, keep, sigma):
    """A grid's values smoothed over `sigma` cells from the cells in `keep` alone, and how much of each cell's
    neighbourhood was kept. Each cell gets the plane fitted to the kept cells round it, weighted by a Gaussian,
    not their mean: at the edge of what is kept the mean leans towards the inside, by millimetres where a panel
    rolls in to its edge, and the roll would then be taken for a detail standing off the panel."""
    i, j = np.indices(values.shape).astype(float)
    w = keep.astype(float)
    m = {n: blur(w * a, sigma) for n, a in (('1', 1), ('i', i), ('j', j), ('ii', i * i), ('ij', i * j), ('jj', j * j))}
    t = {n: blur(w * values * a, sigma) for n, a in (('1', 1), ('i', i), ('j', j))}
    # The sums about each cell itself: then the plane's height there is its first term.
    si, sj = m['i'] - i * m['1'], m['j'] - j * m['1']
    sii = m['ii'] - 2 * i * m['i'] + i * i * m['1']
    sij = m['ij'] - i * m['j'] - j * m['i'] + i * j * m['1']
    sjj = m['jj'] - 2 * j * m['j'] + j * j * m['1']
    stiff = 0.05 * m['1'] + 1e-9  # with too few cells kept for a plane, the slopes go to none: their mean
    a = np.stack([np.stack([m['1'] + 1e-9, si, sj], -1), np.stack([si, sii + stiff, sij], -1),
                  np.stack([sj, sij, sjj + stiff], -1)], -2)
    b = np.stack([t['1'], t['i'] - i * t['1'], t['j'] - j * t['1']], -1)
    return np.linalg.solve(a, b[..., None])[..., 0, 0], m['1']


def fitted(source, name, view, side, outline, openings=(), without=(), detail=0.005, picture=None, order=None,
           lowest=False, swept=False, even=0.02, calm=CALM):
    """A panel's surface, as a function from 2D points to heights: see the module's docstring. With `picture`, a map
    of what the surface leaves of the source is saved there: grey where they agree, lighter where the source stands
    above it and darker where it lies under, +-5 mm from black to white, red where the source was left out as a
    detail and blue where there is none, half a centimetre a pixel, the first coordinate to the right. With
    `order` the surface is a polynomial of that order in the view's two coordinates and nothing else, fitted to
    the source without what stands off it: 1 for a flat floor, 3 for a sheet of glass, which has no dents and runs
    on evenly under what hides it (wipers). With `lowest` as well it is moved down to where only a tenth of the
    source lies under it: the floor of a recess, under what stands in the recess. With `swept` the surface is one
    section, the same all along the view's first coordinate: a panel that runs across the car with a rolled
    shoulder along its edge keeps the shoulder, as the source has it at most places along it, and is even along
    its length. swept='curved' lets the section follow a gentle curve along it (order 2), as a car's end bows;
    swept='straight' keeps it dead straight; swept='path' lets it follow any even path (each place's median along
    it, smoothed over `even`, 2 cm), for a bumper unrolled round its corners, which no guide line follows exactly.
    A source whose bumper is lumpy along its length takes a longer `even`, with a guide that follows the bumper
    within a centimetre or two: the path is smoothed over that length round the corners too.
    The function has another as its attribute `calm`: the same surface evened out for the normals the panel is
    shaded with (normals()), over `calm`: a short length and a long one (ridged()). The source ripples by tenths of
    a millimetre from one centimetre to the next and wanders by a millimetre or two over ten, which a panel's few
    points do not follow but its gloss would show. The panel's points stay on the surface itself."""
    lo = outline.min(axis=0) - 2 * FINE
    shape = np.ceil((outline.max(axis=0) + 2 * FINE - lo) / FINE).astype(int) + 1
    dense = lo + FINE * np.array(list(itertools.product(range(shape[0]), range(shape[1]))))
    within = inside(outline, dense)
    for opening in openings:  # what lies in an opening is another panel's, as what lies outside the outline is
        within &= ~inside(opening, dense)
    height = np.zeros(len(dense))
    height[within] = source.mean_height(view, dense[within], side)
    got = within & ~np.isnan(height)
    for ring in without:
        got &= ~inside(np.asarray(ring, float), dense)
    height[~got] = 0
    if swept:
        import warnings
        grid = np.where(got, height, np.nan).reshape(shape)
        u = FINE * np.arange(shape[0])
        curve = np.stack([np.ones_like(u), u, u * u][:3 if swept == 'curved' else 1], axis=1)
        bend = np.zeros(shape[0])
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', RuntimeWarning)  # the medians of rows and columns outside the outline
            for _ in range(4):  # the section is each row's median without the curve, the curve each column's without it
                section = np.nanmedian(grid - bend[:, None], axis=0)
                rest = np.nanmedian(grid - section[None], axis=1)
                known = ~np.isnan(rest)
                if swept == 'path':
                    i = np.arange(shape[0])
                    wide = even / FINE  # the smoothing's width in cells
                    reach = int(round(3 * wide))
                    k = np.exp(-0.5 * (np.arange(-reach, reach + 1) / wide)**2)
                    bend = np.convolve(np.pad(np.interp(i, i[known], rest[known]), reach, mode='edge'), k / k.sum(),
                                       mode='valid')
                else:
                    bend = curve @ np.linalg.lstsq(curve[known], rest[known], rcond=None)[0]
        j, there = np.arange(shape[1]), ~np.isnan(section)
        first, last = j[there][0], j[there][-1]
        section = np.interp(j, j[there], section[there])  # and on past its ends with the slope it has there
        section[:first] = section[first] + (j[:first] - first) * (section[first + 1] - section[first])
        section[last + 1:] = section[last] + (j[last + 1:] - last) * (section[last] - section[last - 1])
        field = bend[:, None] + section[None]
        off = (height - field.ravel())[got]
        print(f'{name}: the surface, one section swept along it, is within {np.sqrt(np.mean(off**2)) * 1000:.2f} mm (rms) '
              f'of the source, at most {np.abs(off).max() * 1000:.0f} mm')
        reach = int(round(3 * calm[0] / FINE))
        k = np.exp(-0.5 * (np.arange(-reach, reach + 1) / (calm[0] / FINE))**2)
        even_out = [np.convolve(np.pad(line, reach, mode='reflect', reflect_type='odd'), k / k.sum(), mode='valid')
                    for line in (bend, section)]
        return calmed(lambda p: sample(field, lo, FINE, p), even_out[0][:, None] + even_out[1][None], lo)
    if order:
        centre, size = dense[got].mean(axis=0), np.ptp(dense[got], axis=0).max()

        def powers(p):
            u, v = ((p - centre) / size).T
            return np.stack([u**i * v**j for i in range(order + 1) for j in range(order + 1 - i)], axis=1)

        keep = got.copy()
        for _ in range(6):
            coef = np.linalg.lstsq(powers(dense[keep]), height[keep], rcond=None)[0]
            off = height - powers(dense) @ coef
            keep = got & (np.abs(off) < max(0.001, 3 * 1.48 * np.median(np.abs(off[keep]))))
        print(f'{name}: the surface, of order {order}, is within {np.sqrt(np.mean(off[keep]**2)) * 1000:.2f} mm (rms) of '
              f'the source, without the {100 * (1 - keep[got].mean()):.0f} % that stands off it by up to '
              f'{np.abs(off[got]).max() * 1000:.0f} mm')
        coef[0] += np.percentile(off[got], 10) if lowest else 0  # the first power is the constant
        surface = lambda p: powers(p) @ coef  # noqa: E731
        surface.calm = surface  # a polynomial is even as it is
        return surface
    # What stands off the smoothed surface is a detail; smoothed again without it, until none is left in it.
    keep = got.copy()
    for _ in range(4):
        smooth, weight = levelled(height.reshape(shape), keep.reshape(shape), detail / FINE)
        keep = got & (np.abs(height - smooth.ravel()) < 0.002)
    # Under a detail the surface is carried on straight across in space, from the surface round the detail, and
    # not in the view's heights: a straight line across a moulding is a curve in an unrolled view, so two panels
    # seen in different views would disagree by millimetres where a moulding crosses their seam. The outline is
    # no edge to it, so along a seam it runs on as it comes. A cell that was measured and kept is known whatever
    # its weight: in a corner of the outline three of its four neighbours lie outside.
    known = ((weight > 0.3) | keep.reshape(shape)) & within.reshape(shape)
    room = within.reshape(shape).astype(float)
    # A detail at the panel's edge (wipers along a windscreen's foot, a mirror in a door's corner) has the panel
    # on one side of it only, and nothing to be carried across to: there the surface runs on with the slope it
    # has beside the detail, a ring of cells at a time.
    left, level = (room > 0) & ~known, smooth.copy()
    while left.any():
        piece, todo = np.zeros(shape, bool), [tuple(np.argwhere(left)[0])]
        piece[todo[0]] = True
        while todo:
            i, j = todo.pop()
            for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                if 0 <= a < shape[0] and 0 <= b < shape[1] and left[a, b] and not piece[a, b]:
                    piece[a, b] = True
                    todo.append((a, b))
        left &= ~piece
        beside = (np.roll(piece, 1, 0) | np.roll(piece, -1, 0) | np.roll(piece, 1, 1) | np.roll(piece, -1, 1)) & ~piece
        if known[beside].mean() < 0.7:
            for _ in range(200):
                run_on, reach = levelled(level, known, 2)
                new = piece & ~known & (reach > 0.25)
                if not new.any():
                    break
                level[new] = run_on[new]
                known |= new
    smooth = level
    lift, flat, _ = frame(view, side)
    there = lift(dense, smooth.ravel()).reshape(*shape, 3)
    near = np.maximum(blur(known.astype(float), 8), 1e-9)
    across = np.stack([np.where(known, there[..., k], blur(there[..., k] * known, 8) / near) for k in range(3)], -1)
    spread = np.maximum(blur(room, 1), 1e-9)
    for _ in range(300 if (within.reshape(shape) & ~known).any() else 0):
        across = np.stack([np.where(known, there[..., k], blur(across[..., k] * room, 1) / spread) for k in range(3)], -1)
    inner = flat(across.reshape(-1, 3))[1].reshape(shape)
    # Outside the outline it is carried on from inside it with the slope it has there (the planes of levelled()
    # again). The rim's points lie between the last cells inside and the first outside: carried on level, a
    # panel that leans in to its edge would end millimetres proud.
    beyond, reach = levelled(inner, room > 0, 1)
    field = np.where(room > 0, inner, np.where(reach > 0.02, beyond, blur(inner * room, 8) / np.maximum(blur(room, 8), 1e-9)))
    left = (height - field.ravel())[got]
    kept = keep[got]
    print(f'{name}: the surface is within {np.sqrt(np.mean(left[kept]**2)) * 1000:.2f} mm (rms) of the source, '
          f'without the {100 * (1 - kept.mean()):.0f} % that stands off it by up to {np.abs(left).max() * 1000:.0f} mm')
    if picture:
        grey = np.clip(0.5 + (height - field.ravel()) / 0.01, 0, 1)
        img = np.stack([grey, grey, grey], axis=1)
        img[got & ~keep] = img[got & ~keep] * 0.5 + (0.5, 0, 0)
        img[~got] = (0.15, 0.15, 0.3)
        saved(img.reshape(*shape, 3).transpose(1, 0, 2), picture)
    # Evened out from the panel's own cells alone: what lies past its outline is only carried on.
    return calmed(lambda p: sample(field, lo, FINE, p), ridged(field, room > 0, *calm), lo)


def ridged(field, keep, short, long):
    """A grid's values evened out from the cells in `keep` so that what runs along either of the grid's two
    directions stays and what does neither goes: first over `long` along the first direction and `short` across
    it (levelled()), then what that took away over `long` along the second direction and `short` across that,
    put back. A crease, a shoulder or a rolled edge runs along a panel one way or the other and is only softened
    over `short`; a lump is as short one way as the other and is evened out over `long`."""
    one = levelled(field, keep, np.array([long, short]) / FINE)[0]
    return one + levelled(field - one, keep, np.array([short, long]) / FINE)[0]


def calmed(surface, field, lo):
    """A panel's surface with its evened-out field as its attribute `calm` (fitted())."""
    surface.calm = lambda p: sample(field, lo, FINE, p)
    return surface


def normals(surface, lift, facing, pts):
    """The normals of a panel's surface at 2D points of its view, out of the car, in space: of the surface evened
    out (fitted()'s `calm`). A panel is shaded with these and not with what its triangles
    give: few and askew, they turn a point's normal by degrees where the panel folds and along its rim, where
    a point has triangles on one side only, and glossy paint shows that as blotches."""
    slope = [lift(pts + d, surface.calm(pts + d)) - lift(pts - d, surface.calm(pts - d)) for d in FINE * np.eye(2)]
    normal = np.cross(*slope)
    return normal * (np.sign((normal * facing(pts)).sum(axis=1)) / np.linalg.norm(normal, axis=1))[:, None]


def meshed(name, rims, surface, lift, tolerance, limit):
    """The triangulation inside a rim and outside the rims of its openings (the rims' points come first, in
    order, the outer rim's before the openings'), grown a point at a time where it is furthest from the surface:
    its 2D points and its triangles, counter-clockwise. How far it is off is measured in space, between the
    surface and the flat triangles: in an unrolled view a flat triangle is not flat."""
    starts = np.cumsum([0] + [len(r) for r in rims])
    loops = [list(range(a, b)) for a, b in zip(starts, starts[1:])]
    edges = [(loop[i - 1], loop[i]) for loop in loops[1:] for i in range(len(loop))]

    def in_opening(p):
        return np.any([inside(r, p) for r in rims[1:]], axis=0) if rims[1:] else np.zeros(len(p), bool)

    lo = rims[0].min(axis=0)
    shape = np.ceil((rims[0].max(axis=0) - lo) / STEP).astype(int) + 1
    dense = lo + STEP * np.array(list(itertools.product(range(shape[0]), range(shape[1]))))
    dense = dense[inside(rims[0], dense) & ~in_opening(dense)]
    free = np.min([nearest(dense, r)[0] for r in rims], axis=0) > 0.007  # nearer a rim a new point makes slivers
    want = lift(dense, surface(dense))
    rows = np.arange(len(dense))
    inner = np.empty((0, 2))
    while True:
        pts = np.vstack([*rims, inner])
        out = delaunay_2d_cdt([Vector(p) for p in pts], edges, [loops[0]], 1, 1e-7)
        assert len(out[0]) == len(pts) and all(len(x) == 1 for x in out[3]), f'{name}: a rim crosses itself or another'
        back = np.array([x[0] for x in out[3]])
        tri = back[np.array(out[2])]
        tri = tri[~in_opening(pts[tri].mean(axis=1))]
        a, b, c = pts[tri[:, 0]], pts[tri[:, 1]], pts[tri[:, 2]]
        turn = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
        tri[turn < 0] = tri[turn < 0][:, ::-1]
        # Each measured point's place on the mesh: in the triangle that holds it, between its corners.
        a, e1, e2 = pts[tri[:, 0]], pts[tri[:, 1]] - pts[tri[:, 0]], pts[tri[:, 2]] - pts[tri[:, 0]]
        det = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]
        d = dense[:, None] - a[None]
        l1 = (d[..., 0] * e2[:, 1] - d[..., 1] * e2[:, 0]) / det
        l2 = (e1[:, 0] * d[..., 1] - e1[:, 1] * d[..., 0]) / det
        holds = (l1 > -1e-6) & (l2 > -1e-6) & (l1 + l2 < 1 + 1e-6)
        t = holds.argmax(axis=1)
        h = lift(pts, surface(pts))[tri]
        on = h[t, 0] + l1[rows, t, None] * (h[t, 1] - h[t, 0]) + l2[rows, t, None] * (h[t, 2] - h[t, 0])
        err = np.where(holds[rows, t], np.linalg.norm(want - on, axis=1), 0)
        new = []
        for i in np.argsort(-np.where(free, err, 0)):
            if err[i] <= tolerance or not free[i] or len(new) >= max(2, len(inner) // 3):
                break
            if len(tri) + 2 * (len(new) + 1) <= limit and all(np.linalg.norm(dense[i] - q) > 0.05 for q in new):
                new.append(dense[i])
        if not new:
            break
        inner = np.vstack([inner, new])
    print(f'{name}: {len(tri)} triangles, {err[free].max(initial=0) * 1000:.1f} mm off the surface at most '
          f'({err.max() * 1000:.1f} mm within 7 mm of a rim, at {dense[err.argmax()].round(3)} in its view)')
    return pts, tri


def panel(source, seams, name, colour, view, round_it, side=1, mirror=False, pair=False, without=(), openings=(),
          rolled=True, sunk=0.01, trim='black', detail=0.005, tolerance=0.0015, limit=500, picture=None, order=None,
          lowest=False, swept=False, joins=True, even=0.02, two_sides=False, calm=CALM):
    """
    Casts the panel `name` in `colour`, seen in `view`, and links it to the collection 'Export'; a panel cast
    under a name that is there already becomes part of that object (a door's glass in its door). `round_it` is
    the seams round it in order: a name in `seams` (with '-' before it, the seam run backwards; with '~' before
    that, a seam against glass: the edge there is rolled `sunk` deep, in the colour `trim`; with '=', a line that
    is no seam and gets no rolled edge: the middle of a panel built as a half in a view that does not have the
    car's middle as a straight line), or (such a name, how
    far inside the seam the panel ends, how deep its edge is rolled) for a seam at the foot of a drop (a roof's
    gutter: the roof ends on the brink and its edge goes down to the gutter's floor), or a list of 2D points in
    the panel's own view for an edge that is no seam and gets no rolled edge (the middle of a panel built as a
    half). mirror=True builds the half given and mirrors it across the car into one panel. pair=True makes
    the panel for the car's left side as `name`_L and its mirror image as `name`_R; two_sides=True makes the left side's
    and its mirror image in the one part `name` (the two sides of a part that reaches across the car, such as a
    body side that is one with the roof). `without` names closed lines
    in `seams` round what the surface is carried on under. `openings` are holes in the panel (a window), each
    given as `round_it` is: the panel ends GAP / 2 outside each, and its edge is rolled `sunk` deep into it, in
    the colour `trim` (the seal round a window's glass). rolled=False gives the panel no rolled edge at all (the
    glass in such an opening, cast to the opening's own seams). `limit` counts the whole panel's triangles.
    `picture`, `order`, `lowest`, `swept`, `even` and `calm` are fitted()'s; a panel cast with `lowest` is not the source's
    surface anywhere, and all its points are marked 'bridged'. joins=False is for a part that stands proud of its
    neighbours or back from them (a bumper, a grille): joined() leaves it where it is, and the object gets the
    property 'joins' as 0 for blender/cast_check.py, which then looks for no flush seam round it.
    """
    lift, flat, facing = frame(view, side)

    # An edge's kinds: how far inside its seam the panel ends, how deep its edge is rolled, and whether in the
    # trim's colour. The panel's middle, against a neighbour, against glass, a seam of a panel without rolled
    # edges; then each seam given with its own.
    styles = [(0, 0, False), (GAP / 2, DEPTH, False), (GAP / 2, sunk, True), (0, 0, False)]

    def outlined(pieces):
        lines = []
        for piece in pieces:
            if isinstance(piece, str):
                kind = 2 if piece.startswith('~') else 0 if piece.startswith('=') else 1
            elif isinstance(piece[0], str):
                styles.append((piece[1], piece[2], len(piece) > 3 and piece[3]))  # (seam, gap, depth[, in the trim's colour])
                piece, kind = piece[0], len(styles) - 1
            else:  # put on the source and thinned as a seam is, or it would cut straight under a curved panel
                lines.append((flat(seam(source, view, piece, side))[0], 0))
                continue
            line = flat(seams[piece.lstrip('~=-')])[0]
            lines.append((line[::-1] if piece.lstrip('~=').startswith('-') else line, kind))
        outline, kinds = chained(lines)
        assert knot(outline) is None, f'{name}: an outline crosses itself at {knot(outline).round(3)} in its view'
        return outline, kinds if rolled else np.where(kinds == 0, 0, 3)

    # Each loop: its outline, its edges' kinds, and which way is into the panel (1 round the panel, -1 round an
    # opening in it, whose edges are all against glass).
    loops = [(*outlined(round_it), 1)] + [(o, np.where(k == 3, 3, 2), -1) for o, k in map(outlined, openings)]
    gap, deep, trimmed = np.array(styles, dtype=float).T
    loops = [(*sparse(outline, kinds, 1.5 * gap.max()), way) for outline, kinds, way in loops]
    rings = [flat(seams[ring])[0] for ring in without]
    surface = fitted(source, name, view, side, loops[0][0], [loop[0] for loop in loops[1:]], rings, detail, picture,
                     order, lowest, swept, even, calm)
    rims = [inset(outline, way * gap[kinds], surface) for outline, kinds, way in loops]
    if len(styles) > 4:  # a rim on a brink: what lies between it and the seam is the drop, not the panel
        surface = fitted(source, name, view, side, rims[0], rims[1:], rings, detail, picture, order, lowest, swept,
                         even, calm)
    for rim in rims:
        assert knot(rim) is None, f'{name}: a rim crosses itself at {knot(rim).round(3)} in its view'
    pts, tri = meshed(name, rims, surface, lift, tolerance, limit // 2 if mirror else limit)
    verts = lift(pts, surface(pts))
    shade = normals(surface, lift, facing, pts)
    faces = [tuple(t) for t in tri.tolist()]
    # The rolled edges: from each rim point down to its seam, one quad an edge. Each goes out from its rim point
    # in the surface's plane there and down along its normal there. The plane is the rim point's and not the
    # lower point's own: that one lies outside the outline, where the surface is only carried on, and two
    # neighbours' rolled edges would end apart by what their guesses differ.
    lips, trims, sharp, lows, start, plain = [], [], [], [], 0, []
    for (outline, kinds, way), rim in zip(loops, rims):
        edged = deep[kinds] > 0
        low = inset(outline, -way * OVER * edged, surface)
        has = edged | np.roll(edged, 1)
        # A point's two edges' deeper one; but where one of them is against a neighbour, that one's: the
        # neighbour's rolled edge ends at that depth too.
        before = np.roll(kinds, 1)
        depth = np.where((kinds == 1) | (before == 1), DEPTH, np.maximum(deep[kinds], deep[before]))[has, None]
        under = np.full(len(rim), -1)
        under[has] = len(verts) + np.arange(has.sum())
        at = rim[has]
        e = 0.002 * np.eye(2)  # how the surface's point moves with the 2D point, along either coordinate
        slope = [(lift(at + d, surface(at + d)) - lift(at - d, surface(at - d))) / 0.004 for d in e]
        normal = np.cross(*slope)
        normal *= (np.sign((normal * facing(at)).sum(axis=1)) / np.linalg.norm(normal, axis=1))[:, None]
        out = low[has] - at
        on_rim = verts[start:start + len(rim)][has]
        verts = np.vstack([verts, on_rim + out[:, :1] * slope[0] + out[:, 1:] * slope[1] - depth * normal])
        lows.append(low[has])
        bare = (kinds == 0) | (before == 0)  # the points on an edge that is no seam, and what hangs under them
        plain += list(start + np.nonzero(bare)[0]) + list(under[bare & has])
        for i in np.nonzero(edged)[0]:
            j = (i + 1) % len(rim)
            a, b = (start + j, start + i) if way > 0 else (start + i, start + j)
            (trims if trimmed[kinds[i]] else lips).extend([(a, b, under[b - start]), (a, under[b - start], under[a - start])])
            sharp.append((a, b))
        start += len(rim)
    both = np.vstack([pts, *lows])
    bridged = np.any([inside(ring, both) | (nearest(both, ring)[0] < 0.02) for ring in rings], axis=0) \
        if rings else np.full(len(both), lowest)
    n = np.cross(verts[tri[0, 1]] - verts[tri[0, 0]], verts[tri[0, 2]] - verts[tri[0, 0]])
    if n @ facing(pts[tri[0]].mean(axis=0)[None])[0] < 0:  # the view's 2D is left-handed here: turn the faces out
        faces, lips, trims = ([f[::-1] for f in group] for group in (faces, lips, trims))
    shade = np.vstack([shade, np.zeros((len(verts) - len(shade), 3))])  # none for the rolled edges' ends
    if mirror:
        verts[plain, 0] = 0  # the middle's points lie on it within what the view's surface is off: put them on it
        middle = np.abs(verts[:, 0]) < 1e-6
        shade[middle, 0] = 0  # and their normals in its plane
        shade = np.vstack([shade, (shade * [-1, 1, 1])[~middle]])
        # A triangle with all three points on the middle is a sliver along it that has been folded flat into the
        # middle's plane: its mirror image lies in it, face to face. The triangle beside it ends on the middle.
        faces = [f for f in faces if not middle[list(f)].all()]
        twin = np.where(middle, np.arange(len(verts)), len(verts) + np.cumsum(~middle) - 1)
        verts = np.vstack([verts, (verts * [-1, 1, 1])[~middle]])
        bridged = np.concatenate([bridged, bridged[~middle]])
        faces, lips, trims = (group + [tuple(twin[list(f)])[::-1] for f in group] for group in (faces, lips, trims))
        sharp += [(twin[a], twin[b]) for a, b in sharp]
    groups = [(faces, colour, False), (lips, colour, True), (trims, trim, True)]
    made = [built(name + ('_L' if pair else ''), verts, groups, sharp, bridged, not rolled, shade)]
    made[0]['joins'] = int(joins)
    if pair:
        made.append(built(name + '_R', verts * [-1, 1, 1], [([f[::-1] for f in group], c, lip) for group, c, lip in groups],
                          sharp, bridged, not rolled, shade * [-1, 1, 1]))
        made[1]['joins'] = int(joins)
    if two_sides:  # the mirror image in the same part
        built(name, verts * [-1, 1, 1], [([f[::-1] for f in group], c, lip) for group, c, lip in groups], sharp, bridged,
              not rolled, shade * [-1, 1, 1])
    print(f'{name}: {len(faces)} triangles and {len(lips) + len(trims)} in its rolled edges'
          + (', each side' if pair or two_sides else ''))
    return made


KNITTED = set()  # the objects knit() has put points of different pieces in one place, which joined() moves together
CHUNKS = {}  # what each object has been built of so far: a panel cast under a name already there is added to it


def built(name, verts, groups, sharp, bridged, loose, shade=None):
    """A panel as an object in the collection 'Export', or added to the object of that name: smooth, its rims
    sharp. `groups` are (triangles, their colour, whether they are a rolled edge). `loose` says the panel has no
    rolled edge (a glass, a recess's floor): its faces get the face attribute 'loose', and its rim is open.
    `shade` is each point's normal where the surface's own is known (normals()), none (0 0 0) elsewhere: kept as the
    point attribute 'shade', which blender/export.py gives the game for the faces that are no rolled edge."""
    CHUNKS.setdefault(name, []).append((verts, groups, sharp, bridged, loose, np.zeros((len(verts), 3)) if shade is None else shade))
    co, faces, slot, lip, free, edges, colours, start = [], [], [], [], [], set(), [], 0
    for chunk, parts, hard, _, apart, _ in CHUNKS[name]:
        co.append(chunk)
        for group, colour, is_lip in parts:
            if colour not in colours:
                colours.append(colour)
            faces += [tuple(int(i) + start for i in f) for f in group]
            slot += [colours.index(colour)] * len(group)
            lip += [is_lip] * len(group)
            free += [apart] * len(group)
        edges |= {frozenset((int(a) + start, int(b) + start)) for a, b in hard}
        start += len(chunk)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(np.vstack(co).tolist(), [], faces)
    mesh.update(calc_edges=True)
    mesh.polygons.foreach_set('use_smooth', [True] * len(faces))
    mesh.polygons.foreach_set('material_index', slot)
    mesh.attributes.new('lip', 'BOOLEAN', 'FACE').data.foreach_set('value', lip)
    mesh.attributes.new('loose', 'BOOLEAN', 'FACE').data.foreach_set('value', free)
    mesh.attributes.new('bridged', 'BOOLEAN', 'POINT').data.foreach_set('value', np.concatenate([c[3] for c in CHUNKS[name]]))
    mesh.attributes.new('shade', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.vstack([c[5] for c in CHUNKS[name]]).ravel())
    mesh.attributes.new('sharp_edge', 'BOOLEAN', 'EDGE').data.foreach_set(
        'value', [frozenset(e.vertices) in edges for e in mesh.edges])
    for colour in colours:
        material = bpy.data.materials.get(colour) or bpy.data.materials.new(colour)
        material.diffuse_color = COLOURS[colour]
        mesh.materials.append(material)
    mesh.update()
    obj = bpy.data.objects.get(name)
    if obj:
        old, obj.data = obj.data, mesh
        bpy.data.meshes.remove(old)
    else:
        obj = bpy.data.objects.new(name, mesh)
        collection('Export').objects.link(obj)
    return obj


def joined(panels, reach=0.006):
    """Brings the panels together along their seams, once all are built. Where a rim point of one panel has a rim
    point of another as its nearest within `reach`, and that one it, the two are put level: each is moved half of
    what one stands above the other, along their normal. The ends of their rolled edges, paired the same way, are
    both put in the middle between them. Prints how far the points were moved a seam: millimetres there mean a
    seam or a surface to look at, not noise."""
    def read(obj):
        me = obj.data
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get('co', co)
        tri = np.empty(len(me.polygons) * 3, dtype=np.int64)
        me.polygons.foreach_get('vertices', tri)
        lip = np.empty(len(me.polygons), dtype=bool)
        me.attributes['lip'].data.foreach_get('value', lip)
        co, tri = co.reshape(-1, 3), tri.reshape(-1, 3)
        skin = tri[~lip]
        normal = np.zeros_like(co)
        np.add.at(normal, skin.ravel(), np.repeat(np.cross(co[skin[:, 1]] - co[skin[:, 0]], co[skin[:, 2]] - co[skin[:, 0]]), 3, axis=0))
        edge = np.intersect1d(skin, tri[lip])
        return co, normal / np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None], edge, np.setdiff1d(tri[lip], skin)

    def pairs(a, b):
        """The points of two sets that are each other's nearest, within reach."""
        if not len(a) or not len(b):  # a glass has no rim
            return []
        d = np.linalg.norm(a[:, None] - b[None], axis=2)
        i = np.arange(len(a))
        j = d.argmin(axis=1)
        return [(m, n) for m, n in zip(i, j) if d[m, n] < reach and d[:, n].argmin() == m]

    def twins(obj, co, points):
        """For each point knit() put in one place with others (its pieces' meeting corners), those others: only
        one of them is paired below, and the rest go where it goes."""
        if obj.name not in KNITTED:
            return {}
        found = {}
        for i in points:
            same = np.flatnonzero(np.linalg.norm(co - co[i], axis=1) < 1e-5)
            if len(same) > 1:
                found[int(i)] = same
        return found

    # A door and its glass are one object; a bumper is joined to nothing.
    parts = [(obj, *read(obj)) for obj in dict.fromkeys(panels) if obj.get('joins', 1)]
    parts = [(*part, twins(part[0], part[1], np.concatenate(part[3:5]))) for part in parts]
    for k, (obj, co, normal, rim, low, tied) in enumerate(parts):
        for other, far, far_normal, far_rim, far_low, far_tied in (p for p in parts[k + 1:]):
            moved = []
            for m, n in pairs(co[rim], far[far_rim]):
                way = normal[rim[m]] + far_normal[far_rim[n]]
                way /= np.linalg.norm(way)
                step = (far[far_rim[n]] - co[rim[m]]) @ way / 2
                co[tied.get(int(rim[m]), rim[m])] += step * way
                far[far_tied.get(int(far_rim[n]), far_rim[n])] -= step * way
                moved.append(abs(step))
            for m, n in pairs(co[low], far[far_low]):
                middle = (co[low[m]] + far[far_low[n]]) / 2
                moved.append(np.linalg.norm(middle - co[low[m]]))
                co[tied.get(int(low[m]), low[m])] = far[far_tied.get(int(far_low[n]), far_low[n])] = middle
            if moved:
                print(f'{obj.name} and {other.name}: {len(moved)} points brought together, moved {np.mean(moved) * 1000:.1f} mm '
                      f'each (at most {max(moved) * 1000:.1f})')
    for obj, co, *_ in parts:
        obj.data.vertices.foreach_set('co', co.ravel())
        obj.data.update()
        start = 0  # built() makes an object anew of what it keeps: a part added later finds the points as they are now
        for chunk in CHUNKS[obj.name]:
            chunk[0][:] = co[start:start + len(chunk[0])]
            start += len(chunk[0])


def knit(name, reach=0.01):
    """Brings the pieces of one panel together where they meet edge to edge, bare on both sides: joined() does that only between
    panels, and each piece's rim stands at its own smoothed surface, up to a few millimetres off its neighbour's,
    which shows as a dark line. Of two pieces' rim points that are each other's nearest within `reach`, both are put
    in the middle between them (all of them, where three pieces meet in a point), and with them any point lying on
    either and, where rolled edges end on them, those edges' ends; a rim point left without a partner is put
    on the other piece's rim edge, where one passes within reach. Run it before joined(made), for a panel cast in
    pieces (pair=True: each side's object) whose pieces meet with bare edges, `(name, 0.0, 0.0)` on both; a subset
    (blender/cast_subset.py) runs it too."""
    obj = bpy.data.objects.get(name)
    if obj is None:  # not in a subset
        return
    me = obj.data
    co = np.array([v.co for v in me.vertices])
    lip = np.array([f.value for f in me.attributes['lip'].data])
    count, rolled = {}, {v for p, is_lip in zip(me.polygons, lip) if is_lip for v in p.vertices}
    for poly in (p for p, is_lip in zip(me.polygons, lip) if not is_lip):
        for key in poly.edge_keys:
            count[key] = count.get(key, 0) + 1
    # The surface's edges with no rolled edge under them, and their points: a glass's rim against its door's
    # rolled edge is left alone.
    edges = [key for key, n in count.items() if n == 1 and not (key[0] in rolled and key[1] in rolled)]
    rim = np.array(sorted({v for key in edges for v in key}))
    owner = np.repeat(np.arange(len(CHUNKS[name])), [len(chunk[0]) for chunk in CHUNKS[name]])
    piece = owner[rim]
    moved, old = [], co.copy()
    group = {int(i): int(i) for i in rim}  # partners, and their partners, where three pieces meet in a point
    holds = {int(i): {int(owner[i])} for i in rim}  # the pieces a group has a point of

    def top(i):
        while group[i] != i:
            i = group[i]
        return i
    for a in range(piece.max() + 1):
        for b in range(a + 1, piece.max() + 1):
            one, other = rim[piece == a], rim[piece == b]
            if not len(one) or not len(other):
                continue
            d = np.linalg.norm(old[one][:, None] - old[other][None], axis=2)
            for m, n in enumerate(d.argmin(axis=1)):
                if d[m, n] < reach and d[:, n].argmin() == m:
                    i, j = top(int(one[m])), top(int(other[n]))
                    if i != j and not holds[i] & holds[j]:  # never two points of one piece: a face would fold flat
                        group[i], holds[j] = j, holds[i] | holds[j]
    together = {}
    for i in group:
        together.setdefault(top(i), []).append(i)
    # Where pieces' rolled edges end on such a point, their rolled edges' ends are put together too: one end left
    # apart is paired with nothing across the seam by joined(), and stands open.
    lip_faces = [p.vertices for p, is_lip in zip(me.polygons, lip) if is_lip]
    skin = {v for p, is_lip in zip(me.polygons, lip) if not is_lip for v in p.vertices}

    def end_of(i):
        under = {v for f in lip_faces if i in f for v in f} - skin
        return min(under, key=lambda v: np.linalg.norm(old[v] - old[i]))
    for members in (m for m in together.values() if len(m) > 1):
        middle = old[members].mean(axis=0)
        for i in members:
            co[np.linalg.norm(old - old[i], axis=1) < 1e-5] = middle
            moved.append(np.linalg.norm(middle - old[i]))
        ends = [end_of(i) for i in members if i in rolled]
        if len(ends) > 1:
            co[ends] = old[ends].mean(axis=0)
            moved += list(np.linalg.norm(co[ends] - old[ends], axis=1))
    KNITTED.add(name)
    # A rim point the other piece has none beside is put on that piece's rim edge, if one passes within reach.
    for i in rim[np.linalg.norm(co[rim] - old[rim], axis=1) == 0]:
        best = None
        for u, v in edges:
            if owner[u] == owner[i]:
                continue
            t = (co[i] - co[u]) @ (co[v] - co[u]) / max((co[v] - co[u]) @ (co[v] - co[u]), 1e-12)
            if not 0 < t < 1:  # beside an edge's end, which the pairing above has dealt with
                continue
            at = co[u] + t * (co[v] - co[u])
            if np.linalg.norm(at - co[i]) < reach and (best is None or np.linalg.norm(at - co[i]) < np.linalg.norm(best - co[i])):
                best = at
        if best is not None:
            moved.append(np.linalg.norm(best - co[i]))
            co[np.linalg.norm(old - old[i], axis=1) < 1e-5] = best
    me.vertices.foreach_set('co', co.ravel())
    me.update()
    start = 0  # as joined() does: built() makes the object anew of what CHUNKS keeps
    for chunk in CHUNKS[name]:
        chunk[0][:] = co[start:start + len(chunk[0])]
        start += len(chunk[0])
    print(f'{name}: {len(moved)} points of its pieces brought together, moved {np.mean(moved or [0]) * 1000:.1f} mm '
          f'each (at most {max(moved or [0]) * 1000:.1f})')


def met(panels, point, reach=0.012):
    """Run after joined(), for a point where three or four panels meet (car x, y, z on the left side; the right
    side's is done with it): the ends of their rolled edges are all put in one place, of each panel the one end
    nearest the point (two ends of one panel in one place would leave a face without area). joined() brings two
    panels' ends together where each is the other's nearest, which at such a point leaves each panel's end on
    its own and the corner open. Prints how many panels it closed, a side."""
    for side in (1, -1):
        at, ends = np.array([side * point[0], -point[2], point[1]]), []
        for obj in dict.fromkeys(o for o in panels if o.get('joins', 1)):
            me = obj.data
            lip = np.array([f.value for f in me.attributes['lip'].data])
            faces = np.array([f.vertices[:] for f in me.polygons])
            low = np.setdiff1d(faces[lip], faces[~lip])  # the points a rolled edge ends on
            co = np.array([v.co for v in me.vertices])
            away = np.linalg.norm(co[low] - at, axis=1)
            if len(low) and away.min() < reach:  # a glass alone has no rolled edge
                ends.append((obj, co, low[[away.argmin()]]))
        if len(ends) > 1:
            middle = np.vstack([co[near] for _, co, near in ends]).mean(axis=0)
            for obj, co, near in ends:
                co[near] = middle
                obj.data.vertices.foreach_set('co', co.ravel())
                obj.data.update()
                start = 0  # as joined() does: a part added to the object later is built of what CHUNKS keeps
                for chunk in CHUNKS[obj.name]:
                    chunk[0][:] = co[start:start + len(chunk[0])]
                    start += len(chunk[0])
            print(f'{len(ends)} panels\' rolled edges put together at {point} ' + ('left' if side > 0 else 'right'))


def sunk(names, depth=0.004):
    """Moves the glass in the parts `names` `depth` in along its own normals, after joined() and before rested().
    A windscreen and a rear screen lie lower than the roof and the pillars round them, by the height of the
    moulding that sits on the glass's edge against them, and a source has glass and panels in one surface. The
    panels' edges round a glass are rolled a centimetre deep and close the step."""
    for name in names:
        obj = bpy.data.objects[name]
        co = np.array([v.co for v in obj.data.vertices])
        normal = np.array([v.normal for v in obj.data.vertices])
        start = 0  # built() makes an object anew of what CHUNKS keeps when a part is added to it
        for chunk in CHUNKS[name]:
            if all(colour == 'glass' for faces, colour, _ in chunk[1] if len(faces)):
                co[start:start + len(chunk[0])] -= depth * normal[start:start + len(chunk[0])]
                chunk[0][:] = co[start:start + len(chunk[0])]
            start += len(chunk[0])
        obj.data.vertices.foreach_set('co', co.ravel())
        obj.data.update()


def rested(objects, more=()):
    """A tree of the faces of built panels, for laid() to lay bars on. `more` are bars already laid on them, each
    its points and its triangles as laid() gave them: what is laid next then lies on those too (a wiper over the
    moulding along the windscreen's foot, not through it)."""
    co, faces = [], []
    for obj in objects:
        faces += [tuple(i + len(co) for i in f.vertices) for f in obj.data.polygons]
        co += [v.co[:] for v in obj.data.vertices]
    for points, triangles in more:
        faces += [tuple(int(i) + len(co) for i in f) for f in triangles]
        co += [tuple(p) for p in np.asarray(points, float).tolist()]
    return BVHTree.FromPolygons(co, faces)


def laid(tree, view, path, across, proud, side=1, closed=False, sink=0.002, half=False, follow=0.001, level=None):
    """A bar laid on panels already built (a rubbing strip, a handle, a window's moulding, a wiper): its points,
    its triangles and its end faces' edges, for built(). It follows `path`, 2D points in `view`, and at each place
    reaches `across` = (from, to) sideways from it, counted to the left of the way the path runs, or outwards from
    a closed path. half=True is for the left half of a closed path across the car, from the car's middle and
    back to it: counted outwards too, and open at both ends, where its mirror image meets it. Its foot stands `sink` under the panels' surface there, as rays cast in the view find it, and
    its top, half as wide, `proud` above it. It is not cast from the source: a plain shape where the source's own
    is too small or too uneven to follow. It has a place wherever the panels under its path turn by more than
    `follow`, a millimetre unless given, and six triangles between two places: a bar that may ride a little
    looser (with more `sink`, so its foot stays under the surface) is a lighter one.
    `level` is for a moulding round a glass, whose path is the glass's edge: its top is then `proud` above the
    panel beside the glass, found `level` and twice that outside the path (the higher of the two: the nearer
    may fall on the panel's rolled edge). A moulding sits against the sheet metal and level with it, whatever
    the glass does under it: on a glass that lies deep (a side window at the belt) one laid on the glass is out
    of sight, and on a glass cast a little high it stands over the panel. Level is counted from the glass, not
    in the view: the top lies as far over the glass's own plane, all its width, as the panel stands over that
    plane beside the path, and never less than 3 mm. (Level in the view, a top on a glass that leans in the view
    went in under the glass along one edge and stood a centimetre over it along the other.) Its foot still goes
    down to the glass, or to the panel where that is lower."""
    lift, flat, facing = frame(view, side)

    def height(uv):
        hits = [tree.ray_cast(Vector(x), Vector(-n))[0] for x, n in zip(lift(uv, 3), facing(uv))]
        return np.array([np.nan if x is None else flat(np.array([x]))[1][0] for x in hits])

    uv = np.asarray(path, float)
    if closed and np.linalg.norm(uv[0] - uv[-1]) > 1e-6:
        uv = np.vstack([uv, uv[:1]])
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(uv, axis=0), axis=1))])
    uv = np.stack([np.interp(np.linspace(0, d[-1], int(np.ceil(d[-1] / STEP)) + 1), d, uv[:, k]) for k in range(2)], axis=1)
    h = height(uv)
    assert not np.isnan(h).all(), f'a bar in the view {view} lies on nothing'
    h = np.interp(np.arange(len(h)), np.nonzero(~np.isnan(h))[0], h[~np.isnan(h)])
    at = flat(thinned(lift(uv, h), follow))[0]  # as few places as follow the panels that closely
    if closed:
        at = at[:-1]
        x, y = at.T
        out = -1 if (x * np.roll(y, -1) - np.roll(x, -1) * y).sum() > 0 else 1  # the left is inside a loop that turns left
    else:
        x, y = at.T
        out = -1 if half and (x * np.roll(y, -1) - np.roll(x, -1) * y).sum() > 0 else 1
    # Sideways at each place is the mitre of the two stretches that meet there: the bar's edges along one stretch
    # and along the next then meet in the corner, and each stretch keeps its width and its section from end to
    # end. (Half way between the two stretches' own sideways, at its own length, a corner's place lay inside
    # both, and with the next place 14 cm off along a straight edge the bar twisted and tapered all that way.)
    way = (np.roll(at, -1, axis=0) - at) if closed else np.diff(at, axis=0)
    way = way / np.linalg.norm(way, axis=1)[:, None]
    across_it = np.stack([-way[:, 1], way[:, 0]], axis=1)
    after = across_it if closed else np.vstack([across_it, across_it[-1:]])
    before = np.roll(across_it, 1, axis=0) if closed else np.vstack([across_it[:1], across_it])
    left = out * (before + after) / np.maximum(1 + (before * after).sum(axis=1), 0.5)[:, None]
    quarter = (across[1] - across[0]) / 4
    middle = height(at)
    plane = None
    if level is not None:
        def filled(values, what):
            assert not np.isnan(values).all(), f'a moulding in the view {view} has no {what}'
            return np.interp(np.arange(len(values)), np.nonzero(~np.isnan(values))[0], values[~np.isnan(values)])

        def calm(values):  # at each place the middle one of the five round it
            ring = np.pad(values, 2, mode='wrap' if closed else 'edge')
            return np.median([ring[k:k + len(values)] for k in range(5)], axis=0)

        # The glass's plane across each place, from its height a quarter in and all the way in under the moulding;
        # and how far the panel's skin (not the edge it is rolled in with) stands over that plane.
        far = across[0] if level > 0 else across[1]
        near, deep = (filled(height(at + reach * left), 'glass under it') for reach in (far / 4, far))
        slope = (deep - near) / (far - far / 4)
        edge = near - slope * far / 4
        # A place where one of the two fell beside the glass (on a wiper, a pillar's foot, the panel round a tight
        # corner): its lean is over 60 degrees, or 17 degrees off the middle one of the five places round it.
        # Its plane is its good neighbours'.
        off = (np.abs(slope) > 1.7) | (np.abs(slope - calm(slope)) > 0.3)
        if off.any() and not off.all():
            slope, edge = (np.interp(np.arange(len(at)), np.nonzero(~off)[0], values[~off],
                                     period=len(at) if closed else None) for values in (slope, edge))
        with np.errstate(all='ignore'):
            step = np.nanmax([height(at + reach * left) - (edge + slope * reach) for reach in (level, 2 * level)], axis=0)
        # A moulding has one section along an edge: the step is the middle one of five places', evened over five
        # more, and a wing or a lip that stands over the glass's edge at one place is not the panel's level.
        step = np.pad(calm(filled(step, 'panel beside it')), 2, mode='wrap' if closed else 'edge')
        step = np.convolve(step, np.array([1, 4, 6, 4, 1]) / 16, mode='valid')
        most = max(2 * np.median(step), 0.008)
        print(f'a moulding in the view {view}: {np.median(step) * 1000:.1f} mm over the glass (median); '
              f"{off.sum()} of {len(at)} places' glass taken from their neighbours, {(step > most).sum()} held to "
              f'{most * 1000:.1f} mm, the highest {step.max() * 1000:.0f} at ({at[step.argmax()][0]:.3f}, '
              f'{at[step.argmax()][1]:.3f})')
        step = np.clip(step, 0.003, most)

        def plane(sideways):
            return edge + slope * sideways + step
    verts = []
    for sideways, up, top in ((across[0], -sink, False), (across[0] + quarter, proud, True),
                              (across[1] - quarter, proud, True), (across[1], -sink, False)):
        there = at + sideways * left
        on = height(there)
        on = np.where(np.isnan(on), middle, on)
        on = np.interp(np.arange(len(on)), np.nonzero(~np.isnan(on))[0], on[~np.isnan(on)])
        if plane:
            on = plane(sideways) if top else np.minimum(on, plane(sideways))
        verts.append(lift(there, on + up))
    verts = np.stack(verts, axis=1).reshape(-1, 3)  # four points a place
    spans = len(at) if closed else len(at) - 1
    faces = []
    for k in range(spans):
        a, b = 4 * k, 4 * ((k + 1) % len(at))
        for j in range(3):
            faces += [(a + j, b + j, b + j + 1), (a + j, b + j + 1, a + j + 1)]
    ends = []
    if not closed and not half:
        last = 4 * (len(at) - 1)
        faces += [(0, 1, 2), (0, 2, 3), (last, last + 2, last + 1), (last, last + 3, last + 2)]
        ends = [(i + j, i + (j + 1) % 4) for i in (0, last) for j in range(4)]
    top = np.cross(verts[faces[2][1]] - verts[faces[2][0]], verts[faces[2][2]] - verts[faces[2][0]])  # the first span's top face
    if top @ facing(at[:1])[0] < 0:
        faces = [f[::-1] for f in faces]
    return verts, faces, ends


def solid(corners, faces, middle):
    """The triangles of a solid's flat faces (each its corners' numbers, in order round it), turned to face away
    from a point inside it."""
    corners, out = np.asarray(corners, float), []
    for face in faces:
        for i in range(1, len(face) - 1):
            t = (face[0], face[i], face[i + 1])
            a, b, c = corners[list(t)]
            out.append(t if np.cross(b - a, c - a) @ ((a + b + c) / 3 - middle) > 0 else t[::-1])
    return out


def skinned(rings):
    """A skin over rings of as many points each, from each ring to the next and closed at both ends (a part
    measured on the source as sections along it, such as a mirror's housing): its points, its triangles by the
    place in the ring they start at, and the two end faces' triangles. All of it faces out: the closed skin's
    volume is counted positive."""
    rings = np.asarray(rings, float)
    count, n = rings.shape[:2]
    points = rings.reshape(-1, 3)
    bands = [[] for _ in range(n)]
    for k in range(count - 1):
        for j in range(n):
            a, b, c, d = k * n + j, k * n + (j + 1) % n, (k + 1) * n + (j + 1) % n, (k + 1) * n + j
            bands[j] += [(a, b, c), (a, c, d)]
    last = (count - 1) * n
    ends = [(0, j + 1, j) for j in range(1, n - 1)] + [(last, last + j, last + j + 1) for j in range(1, n - 1)]
    corners = (points - points.mean(axis=0))[np.array([f for band in bands for f in band] + ends)]
    if (corners[:, 0] * np.cross(corners[:, 1], corners[:, 2])).sum() < 0:
        bands, ends = [[f[::-1] for f in band] for band in bands], [f[::-1] for f in ends]
    return points, bands, ends


def box(xs, ys, zs, top=False):
    """A box between two values each of Blender's X, Y and Z, without the face at its upper Z unless `top`: its
    corners, its triangles and its edges, all of them sharp."""
    corners = np.array([(x, y, z) for x in xs for y in ys for z in zs], float)
    faces = [(0, 1, 3, 2), (4, 5, 7, 6), (0, 1, 5, 4), (2, 3, 7, 6), (0, 2, 6, 4)] + ([(1, 3, 7, 5)] if top else [])
    edges = {tuple(sorted((f[i], f[(i + 1) % 4]))) for f in faces for i in range(4)}
    return corners, solid(corners, faces, corners.mean(axis=0)), sorted(edges)


def rod(start, end, radius, sides):
    """A rod between two points with flat ends: its points, its triangles and its ends' edges."""
    start, end = np.asarray(start, float), np.asarray(end, float)
    axis = (end - start) / np.linalg.norm(end - start)
    u = np.cross(axis, (1, 0, 0) if abs(axis[0]) < 0.9 else (0, 1, 0))
    u /= np.linalg.norm(u)
    v = np.cross(axis, u)
    turn = 2 * np.pi * np.arange(sides) / sides
    ring = radius * (np.cos(turn)[:, None] * u + np.sin(turn)[:, None] * v)
    points = np.vstack([start + ring, end + ring])
    faces = [(k, (k + 1) % sides, sides + (k + 1) % sides, sides + k) for k in range(sides)]
    faces += [tuple(range(sides)), tuple(range(sides, 2 * sides))]
    ends = [(i + k, i + (k + 1) % sides) for i in (0, sides) for k in range(sides)]
    return points, solid(points, faces, (start + end) / 2), ends


def turned(section, middle, sides):
    """A shape turned round an axis along Blender's X through `middle`, as a wheel is: `section` is (the radius,
    the X, the colour of the band from there to the next) from one end of the axle round the outside to the other,
    a radius of none being a point on the axle. A band whose colour is a pair has every other face in each. Returns
    the points and the triangles by colour, facing outwards."""
    turn = 2 * np.pi * np.arange(sides) / sides
    points, rings = [], []
    for r, x, _ in section:
        rings.append(len(points) + np.arange(sides if r else 1))
        points += [(x, middle[1] + r * np.cos(a), middle[2] + r * np.sin(a)) for a in (turn if r else turn[:1])]
    points = np.array(points)
    by_colour = {}
    for (r0, _, colour), (r1, _, _), a, b in zip(section, section[1:], rings, rings[1:]):
        for k in range(sides):
            n = (k + 1) % sides
            faces = [(a[0], b[k], b[n])] if not r0 else [(a[k], b[0], a[n])] if not r1 else [(a[k], b[k], b[n]), (a[k], b[n], a[n])]
            by_colour.setdefault(colour if isinstance(colour, str) else colour[k % 2], []).extend(faces)
    widest = max(range(len(section) - 1), key=lambda i: section[i][0] + section[i + 1][0])  # a band on the outside
    a, b = rings[widest], rings[widest + 1]
    normal = np.cross(points[b[0]] - points[a[0]], points[b[1]] - points[a[0]])
    if normal @ (points[a[0]] - (points[a[0]][0], *middle[1:])) < 0:
        by_colour = {colour: [f[::-1] for f in faces] for colour, faces in by_colour.items()}
    return points, by_colour


def recipe(path, upto='bpy.ops.wm.read_factory_settings'):
    """What a car's recipe (blender/<car>/cast_body.py) defines above the line where it starts to build: its views
    and its seams, MEASURED and WITHOUT, as a dictionary of names. The tools beside this file read a recipe that way,
    so a recipe keeps everything they need above that line and builds nothing before it."""
    import os
    source = open(path).read()
    names = {'__file__': os.path.abspath(path), '__name__': 'recipe'}
    exec(compile(source[:source.index(upto)], path, 'exec'), names)
    return names


def collection(name):
    found = bpy.data.collections.get(name)
    if not found:
        found = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(found)
    return found


def reference(source):
    """The source's surface as an object in the collection 'Reference', to lay the panels over: its points and
    triangles only, none of its materials or textures (they carry the real car's badges). blender/export.py takes
    the collection 'Export' alone, so it never reaches the game."""
    mesh = bpy.data.meshes.new('source')
    mesh.vertices.add(len(source.co))
    mesh.vertices.foreach_set('co', source.co.ravel())
    mesh.loops.add(source.tris.size)
    mesh.loops.foreach_set('vertex_index', source.tris.ravel())
    mesh.polygons.add(len(source.tris))
    mesh.polygons.foreach_set('loop_start', np.arange(0, source.tris.size, 3))
    mesh.polygons.foreach_set('use_smooth', [True] * len(source.tris))
    mesh.update(calc_edges=True)
    obj = bpy.data.objects.new('source', mesh)
    collection('Reference').objects.link(obj)
    # The seams made fair, for blender/cast_check.py: each stretch's line, a centimetre between its points.
    bpy.context.scene['fair'] = json.dumps([np.round(line, 5).tolist() for line in FAIRED])
    bpy.context.scene['bands'] = json.dumps(BANDS)
    return obj


DIGITS = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001',
          '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111']
INKS = [(1, 0.25, 0.25), (0.2, 0.9, 0.3), (0.3, 0.6, 1), (1, 0.8, 0.1), (1, 0.4, 1), (0.2, 0.9, 0.9), (1, 0.6, 0.3)]


def sheet(source, view, bounds, measured, seams, path, side=1, scale=0.001):
    """Draws the seams over a map of the source in a view, for a person to check and redraw: a picture of the
    2D range bounds = (first from, to, second from, to), `scale` metres a pixel, the first coordinate to the right
    and the second up. The map is the height's short waves, as blender/seam_map.py draws them (a shut line is a
    thin dark line). Each seam in `seams` (a name -> its line in space) is drawn in a colour of its own, and of
    those in `measured` (a name -> (view, points)) that were measured in this view, the points are numbered in
    the order they are listed."""
    _, flat, _ = frame(view, side)
    a0, a1, b0, b1 = bounds
    first, second = np.arange(a0, a1, scale), np.arange(b0, b1, scale)
    at = np.array([(a, b) for b in second for a in first])
    h = source.height(view, at, side).reshape(len(second), len(first))
    there = ~np.isnan(h)
    filled = np.where(there, h, 0)
    sigma = 0.005 / scale
    wave = filled - blur(filled, sigma) / np.maximum(blur(there.astype(float), sigma), 1e-9)
    grey = np.clip(0.5 + wave / 0.008, 0, 1)
    img = np.stack([grey, grey, grey], axis=2)
    img[~there] = (0.15, 0.15, 0.3)

    def dot(p, ink, r):
        i, j = int(round((p[0] - a0) / scale)), int(round((p[1] - b0) / scale))
        if r <= i < len(first) - r and r <= j < len(second) - r:
            img[j - r:j + r + 1, i - r:i + r + 1] = ink

    for k, (name, line) in enumerate(seams.items()):
        ink = INKS[k % len(INKS)]
        uv = flat(line)[0]
        for p, q in zip(uv, uv[1:]):
            for f in np.linspace(0, 1, int(np.linalg.norm(q - p) / scale) + 2):
                dot(p + f * (q - p), ink, 0)
        print(f'{path}: {name} is drawn in rgb {ink}')
        if measured[name][0] != view:
            continue
        for number, p in enumerate(measured[name][1]):
            dot(p, ink, 2)
            i, j = int(round((p[0] - a0) / scale)) + 5, int(round((p[1] - b0) / scale)) + 4
            for c, digit in enumerate(str(number)):
                for row, col in itertools.product(range(5), range(3)):
                    if DIGITS[int(digit)][row * 3 + col] == '1':
                        y, x = j + 2 * (4 - row), i + 8 * c + 2 * col
                        if 0 <= y < len(second) - 2 and 0 <= x < len(first) - 2:
                            img[y:y + 2, x:x + 2] = ink
    saved(img, path)


def saved(img, path):
    """Saves rows of rgb pixels, the first row at the bottom, as a PNG."""
    image = bpy.data.images.new('picture', img.shape[1], img.shape[0])
    image.pixels.foreach_set(np.dstack([img, np.ones(img.shape[:2])]).astype(np.float32).ravel())
    image.filepath_raw = path
    image.file_format = 'PNG'
    image.save()
    bpy.data.images.remove(image)
