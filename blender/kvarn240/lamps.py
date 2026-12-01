"""
Rebuilds the Kvarn 240's lamps, grille and number plates with few polygons, and saves the file. Run once, after the
finishing (see blender/reduce.py); the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/lamps.py

convert.py built them as boxes, cut every centimetre or so and bent onto the car's lumpy old mesh, lumps and all.
Now one smooth surface is fitted to the lamps and grille of each end of the car, symmetric, from all the boxes' outer faces at once, with each
box standing its own height out of it (convert.py's, in OUT). Each box is rebuilt on that surface as a grid with only
the columns and rows it takes to stay within TOL of it, the sides turned in behind and a back of the rim's points, so
a lamp that has come loose is still closed. The plates get surfaces of their own. A box keeps its own outline row by row, so the corner lamps keep the
upright ends headlamps.py and tail.py gave them. Round the corners a box stands out along the surface's own way out,
or its sides would lie in the frame's and flicker. What of the shell's black pokes through a lamp is moved in behind
it.
"""

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

PARTS = ('headlamp_L', 'headlamp_R', 'grille', 'plate_front', 'taillamp_L', 'taillamp_R', 'plate_rear')
TOL = 0.0015
# The knots in |x| of the surface's straight pieces, close where it turns round the corners.
CORNER = 0.72  # a box reaching further out than this |x| goes round a corner
KNOTS = (0.0, 0.17, 0.34, 0.50, 0.60, 0.66, 0.70, 0.72, 0.735, 0.75, 0.762, 0.774, 0.79)
SMOOTH = 0.02  # how stiff the surface is: the weight of its second differences
BACK = 0.025  # how far in behind the outer face the back lies
TURN = (0.70, 0.76)  # |x| over which "behind" turns from along the car to in from the side


def islands(bm):
    """The boxes: the sets of faces joined by points."""
    seen, out = set(), []
    for first in bm.faces:
        if first in seen:
            continue
        seen.add(first)
        todo, piece = [first], []
        while todo:
            f = todo.pop()
            piece.append(f)
            for v in f.verts:
                for g in v.link_faces:
                    if g not in seen:
                        seen.add(g)
                        todo.append(g)
        out.append(piece)
    return out


def keep(at, values, tol):
    """The fewest of the places `at` whose straight lines keep every curve in `values` (curves x places) within tol."""
    chosen = {0, len(at) - 1}
    while True:
        picked = sorted(chosen)
        err = np.zeros(len(at))
        for curve in values:
            err = np.maximum(err, np.abs(curve - np.interp(at, at[picked], curve[picked])))
        worst = int(err.argmax())
        if err[worst] <= tol:
            return picked
        chosen.add(worst)


def height_out(obj, material, size):
    """How far convert.py had the box stand out of the body."""
    name = obj.data.materials[material].name
    if obj.name.startswith('plate'):
        return 0.006
    if obj.name == 'grille':
        if name == 'chrome':
            return 0.014 if size[0] < 0.08 and size[2] < 0.06 else 0.009  # the plaque, the frame
        return {'black': 0.005, 'dark': 0.008}[name]
    if obj.name.startswith('taillamp'):
        return 0.006 if name == 'chrome' else 0.01
    if name == 'chrome':
        return 0.006
    return 0.008 if name == 'amber' or size[0] < 0.2 else 0.01  # the corner lamp, the headlamp


def end_of(obj):
    """+1 for a part at the rear (Blender's +Y), -1 at the front."""
    return 1 if sum((obj.matrix_world @ v.co).y for v in obj.data.vertices) > 0 else -1


def boxes(obj):
    """Each box of a part: its material, outline (heights, each with how far it reaches either way), points sampled
    on its outer face (|x|, z, how far out in Blender's Y times the end) and its height out of the body."""
    end = end_of(obj)
    at = obj.matrix_world.translation
    assert obj.matrix_world.to_3x3().is_identity, obj.name
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    found = []
    for piece in islands(bm):
        verts = list({v for f in piece for v in f.verts})
        index = {v: i for i, v in enumerate(verts)}
        pts = np.array([v.co + at for v in verts])
        tree = BVHTree.FromPolygons([Vector(p) for p in pts], [[index[v] for v in f.verts] for f in piece])
        mats = [f.material_index for f in piece]
        material = max(set(mats), key=mats.count)
        z0, z1 = pts[:, 2].min(), pts[:, 2].max()
        edges = [(pts[index[e.verts[0]]], pts[index[e.verts[1]]]) for e in {e for f in piece for e in f.edges}]
        heights = np.linspace(z0, z1, 13)
        spans = []
        for h in heights:
            h = min(max(h, z0 + 5e-4), z1 - 5e-4)
            xs = [a[0] + (b[0] - a[0]) * (h - a[2]) / (b[2] - a[2]) for a, b in edges
                  if (a[2] - h) * (b[2] - h) <= 0 and abs(b[2] - a[2]) > 1e-9]
            spans.append((min(xs), max(xs)))
        spans = np.array(spans)
        sample = []
        for h, (lo, hi) in zip(heights[1:-1], spans[1:-1]):
            for share in np.linspace(0.03, 0.97, 25):
                x = lo + (hi - lo) * share
                hit = tree.ray_cast(Vector((x, end * 5, h)), Vector((0, -end, 0)))[0]
                if hit:
                    sample.append((abs(x), h, hit.y * end))
        size = pts.max(axis=0) - pts.min(axis=0)
        # How far to the side the old box reached, and how far back along the car from its end.
        limit = (np.abs(pts[:, 0]).max(), (pts[:, 1] * end).min())
        found.append((material, heights, spans, np.array(sample), height_out(obj, material, size), limit))
    before = sum(len(f.verts) - 2 for f in bm.faces)
    bm.free()
    return found, before


def basis(ax, h):
    """The surface's terms at (|x|, height): straight pieces between the knots, each with a tilt, and a bow in height."""
    ax, h = np.atleast_1d(ax), np.atleast_1d(h)
    hats = np.stack([np.interp(ax, KNOTS, np.eye(len(KNOTS))[k]) for k in range(len(KNOTS))], axis=1)
    return np.hstack([hats, hats * (h - 0.07)[:, None], ((h - 0.07) ** 2)[:, None]])


def surface(parts):
    """One surface through all the parts' boxes at one end of the car: its coefficients."""
    data = [(smp, out) for found in parts for _, _, _, smp, out, _ in found if len(smp)]
    pts = np.vstack([smp for smp, _ in data])
    out = np.concatenate([np.full(len(smp), o) for smp, o in data])
    n = len(KNOTS)
    # Second differences of the depth and of the tilt, for the knots that few points pin.
    bend = []
    for k in range(1, n - 1):
        for start in (0, n):
            row = np.zeros(2 * n + 1)
            a, b = KNOTS[k] - KNOTS[k - 1], KNOTS[k + 1] - KNOTS[k]
            row[start + k - 1], row[start + k], row[start + k + 1] = b, -(a + b), a
            bend.append(row * SMOOTH * (10 if start else 1))
    A = basis(pts[:, 0], pts[:, 1])
    stretch = np.ones(len(pts))
    for _ in range(3):  # a box stands out along the surface's way out, further along the car's length where it turns
        coef = np.linalg.lstsq(np.vstack([A, bend]), np.concatenate([pts[:, 2] - out * stretch, np.zeros(len(bend))]),
                               rcond=None)[0]
        slope = (basis(pts[:, 0] + 0.004, pts[:, 1]) - basis(pts[:, 0] - 0.004, pts[:, 1])) @ coef / 0.008
        stretch = np.minimum(np.hypot(1, slope), 4)
    off = A @ coef + out * stretch - pts[:, 2]
    print(f'surface: {len(pts)} points of the old faces, rms {np.sqrt(np.mean(off ** 2)) * 1000:.1f} mm from it, '
          f'at most {np.abs(off).max() * 1000:.0f} mm')
    return coef


def rebuild(obj, coef, found, before):
    end = end_of(obj)
    at = obj.matrix_world.translation
    new = bmesh.new()
    shares = np.linspace(0, 1, 81)
    for material, heights, spans, _, out, limit in found:
        def point(x, h, out=out, limit=limit):
            """The box's outer face over the surface at (x, height), in Blender's coordinates."""
            ax = abs(x)
            base = float(basis(ax, h)[0] @ coef)
            slope = float((basis(ax + 0.004, h)[0] - basis(ax - 0.004, h)[0]) @ coef) / 0.008
            way = np.array([-slope, 1.0]) / np.hypot(1, slope)  # off the surface, in (|x|, outwards)
            side = min(ax + way[0] * out, limit[0])
            return Vector((np.sign(x) * side if x else 0.0, end * max(base + way[1] * out, limit[1]), h))

        def place(r, c):
            lo, hi = spans[r]
            return point(lo + (hi - lo) * shares[c], heights[r])

        field = np.array([[place(r, c) for c in range(len(shares))] for r in range(len(heights))])
        if limit[0] > CORNER:
            # A box round a corner ends upright where it was cut: each row's outer end goes out to the cut.
            outer = -1 if spans.sum() > 0 else 0
            for r, h in enumerate(heights):
                field[r, outer] = (spans[r, outer], end * limit[1], h)
        cols = keep(shares, field[:, :, 1], TOL)
        rows = keep(heights, np.vstack([field[:, cols, 1].T, field[:, 0, 0], field[:, -1, 0]]), TOL)

        def inward(p):
            turn = min(max((abs(p.x) - TURN[0]) / (TURN[1] - TURN[0]), 0), 1)
            return Vector((p.x - np.sign(p.x) * BACK * turn, p.y - end * BACK * (1 - 0.7 * turn), p.z))

        grid = [[Vector(field[r, c]) for c in cols] for r in rows]
        front = [[new.verts.new(p - at) for p in row] for row in grid]
        faces = []
        for low, high in zip(front, front[1:]):
            for i in range(len(cols) - 1):
                faces.append(new.faces.new([low[i], low[i + 1], high[i + 1], high[i]]))
        rim = ([(0, i) for i in range(len(cols))] + [(j, len(cols) - 1) for j in range(1, len(rows))]
               + [(len(rows) - 1, i) for i in range(len(cols) - 2, -1, -1)] + [(j, 0) for j in range(len(rows) - 2, 0, -1)])
        behind = [new.verts.new(inward(grid[j][i]) - at) for j, i in rim]
        for k in range(len(rim)):
            (j, i), (m, n) = rim[k], rim[(k + 1) % len(rim)]
            faces.append(new.faces.new([front[j][i], front[m][n], behind[(k + 1) % len(rim)], behind[k]]))
        faces.append(new.faces.new(behind[::-1]))
        bmesh.ops.recalc_face_normals(new, faces=faces)  # a closed box: this finds its outside
        for f in faces:
            f.material_index = material
    bmesh.ops.triangulate(new, faces=new.faces[:])
    after = len(new.faces)
    patch = new.faces.layers.int.new('patch')
    for f in new.faces:
        f[patch] = 1
    new.to_mesh(obj.data)
    new.free()
    obj.data.update()
    obj.data.set_sharp_from_angle(angle=0.6)
    print(f'{obj.name}: {before} -> {after} triangles')
    return before, after


objects = [bpy.data.objects[n] for n in PARTS]
read = {o.name: boxes(o) for o in objects}
totals = []
# The lamps and the grille of an end share a surface; a plate stands on its own, further out on the bumper or deeper
# in the tail.
for group in (('headlamp_L', 'headlamp_R', 'grille'), ('plate_front',), ('taillamp_L', 'taillamp_R'), ('plate_rear',)):
    ours = [bpy.data.objects[n] for n in group]
    coef = surface([read[o.name][0] for o in ours])
    totals += [rebuild(o, coef, *read[o.name]) for o in ours]
print(f'lamps: {sum(a for a, _ in totals)} -> {sum(b for _, b in totals)} triangles')

# The shell's black under the lamps followed their lumps and now pokes through in places: it goes in behind them.
UNDER = 0.012  # how far behind a lamp's face
body = bpy.data.objects['body']
black = [m.name for m in body.data.materials].index('black')
bm = bmesh.new()
bm.from_mesh(body.data)
moved = {}
for obj in objects:
    if obj.name.startswith('plate'):
        continue
    end = end_of(obj)
    at = obj.matrix_world.translation
    lamp = BVHTree.FromPolygons([v.co + at for v in obj.data.vertices], [list(p.vertices) for p in obj.data.polygons])
    for v in bm.verts:
        if not v.link_faces or any(f.material_index != black for f in v.link_faces):
            continue
        turn = min(max((abs(v.co.x) - TURN[0]) / (TURN[1] - TURN[0]), 0), 1)
        out = Vector((np.sign(v.co.x) * turn, end * (1 - 0.7 * turn), 0)).normalized()
        hit = lamp.ray_cast(v.co + out * 0.12, -out, 0.2)[0]
        if hit and (v.co - hit).dot(out) > -UNDER:
            new = hit - out * UNDER
            if (new - v.co).length < 0.06:
                moved[v] = (new - v.co).length
                v.co = new
print(f'body: {len(moved)} points of the black under the lamps in behind them, by up to '
      f'{max(moved.values(), default=0) * 1000:.0f} mm')
bm.to_mesh(body.data)
bm.free()
bpy.ops.wm.save_mainfile()
