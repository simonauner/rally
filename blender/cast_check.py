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

--selftest breaks the panels four ways in memory (a panel moved 6 mm, a triangle taken out, a triangle turned
over, a point of one side moved 1 mm) and fails unless each is caught with the panel's name.
"""

import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

FIT = 0.0025  # cast.py's tolerance of 1.5 mm and the millimetre the source's two sides differ by
FAR = 0.03
FLUSH = 0.002  # half of cast.py's DEPTH: a rolled edge covers a step until the step is as deep as the edge
CLOSED = 0.002
NEAR = 0.006  # one and a half of cast.py's GAP: further apart, two rims do not share a seam there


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
            for v in np.unique(rim):
                f = np.clip(((co[v] - p0) * (p1 - p0)).sum(axis=1) / np.maximum(((p1 - p0)**2).sum(axis=1), 1e-12), 0, 1)
                q = p0 + f[:, None] * (p1 - p0)
                d = np.linalg.norm(q - co[v], axis=1)
                if d.min() < NEAR and max(abs(way @ far_way[d.argmin()]) for way in runs[v]) > 0.82:
                    gap.append(d.min())
                    flush.append(abs((q[d.argmin()] - co[v]) @ normals[v] / np.linalg.norm(normals[v])))
                    at.append(co[v])
                    low.append(min(beside[v] - set(np.unique(rim).tolist()), key=lambda u: np.linalg.norm(co[u] - co[v])))
            if not gap:
                continue
            edge = BVHTree.FromPolygons(other.tolist(), other_tris[other_lip].tolist())
            closed = np.array([edge.find_nearest(Vector(co[v]))[3] for v in low])
            say(max(flush) <= FLUSH and closed.max() <= CLOSED, f'{a_name} at {b_name}',
                f'seam: {len(gap)} points, the gap {np.mean(gap) * 1000:.1f} mm ({min(gap) * 1000:.1f} to {max(gap) * 1000:.1f}); '
                f'flush within {max(flush) * 1000:.2f} at {car(at[int(np.argmax(flush))])}; closed within '
                f'{closed.max() * 1000:.2f} at {car(co[low[closed.argmax()]])}')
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
panels = {o.name: read(o) for o in sorted(bpy.data.collections['Export'].objects, key=lambda o: o.name) if o.type == 'MESH'}
joins = {o.name: o.get('joins', 1) for o in bpy.data.collections['Export'].objects}
lopsided = {o.name: o.get('lopsided', 0) for o in bpy.data.collections['Export'].objects}
failed = report(checked(panels, tree, source, joins))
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
        i = int(np.nonzero(~lip & ~glass)[0][len(tris) // 4])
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
sys.exit(1 if failed else 0)
