"""
Rebuilds the Henry 1800's cowl (between the windscreen's base and the bonnet) and the windscreen's foot, and saves
the file. Run once; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/cowl.py

The AI-generated mesh left the wipers there as two boxes, a crumpled heap between them and blades standing out of
the glass, too far from any surface to smooth. So the zone is cut out of the body in plan, from up the glass to a
little onto the bonnet, and filled again: a grid of points on a designed surface, triangulated in plan together with
the hole's edge. The surface is two fits to heights sampled from above on the clean surfaces round the zone: the
glass, straight in section, carried on down; and the bonnet carried back, rising in a fillet to meet it. Where they
meet is the glass's new edge, and a grid row lies on it.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402

# The windscreen's old base in plan as (|x|, z), read off the glass's lowest vertices: the zone's reference line.
BASE_X = [0.0, 0.2, 0.3, 0.4, 0.5, 0.6]
BASE_Z = [0.684, 0.679, 0.673, 0.656, 0.640, 0.615]
HALF = 0.5  # the zone's half width: the cowl is clean beyond it
REAR, FRONT = -0.11, 0.84  # the zone: from REAR up the glass (in z from the base) to z = FRONT on the bonnet
GLASS_FIT = (-0.30, -0.12)  # where the glass is sampled, in z from the base: above the blades
BONNET_FIT = (0.84, 1.02)  # where the bonnet is sampled, in z
FLOOR = 0.38  # faces below this height are the inner skins under the cowl, which stay
RISE, FILLET = 0.015, 0.10  # how far the cowl rises above the bonnet's surface at the glass, and over what length
COLS, STEP = 20, 0.012  # the grid: columns across, and its spacing in z


def base(x):
    return np.interp(np.abs(x), BASE_X, BASE_Z)


def terms(x, z):
    x, z = np.atleast_1d(x), np.atleast_1d(z)
    return np.stack([np.ones_like(x), z, z * z, x * x, x * x * z, x ** 4], 1)


body = bpy.data.objects['body']
assert body.matrix_world.is_identity
mats = [m.name for m in body.data.materials]
GLASS, PAINT = mats.index('glass'), mats.index('paint')
bm = bmesh.new()
bm.from_mesh(body.data)

# Heights of the clean surfaces, sampled from above.
tree = BVHTree.FromBMesh(bm)
bm.faces.ensure_lookup_table()


def top_y(co):
    hit = tree.ray_cast(Vector((co.x, co.y, 2.0)), Vector((0, 0, -1)), 3.0)[0]
    return hit.z if hit is not None else -1.0



def sample(zone, material):
    pts = []
    for x in np.linspace(-0.55, 0.55, 45):
        for z in np.linspace(*zone(x), 12):
            hit, _, i, _ = tree.ray_cast(Vector((x, -z, 2.0)), Vector((0, 0, -1)), 3.0)
            if hit is not None and bm.faces[i].material_index == material:
                pts.append((x, hit.z, z))
    p = np.array(pts)
    keep = np.ones(len(p), bool)
    for _ in range(3):  # drop the crumples' outliers
        coef, *_ = np.linalg.lstsq(terms(p[keep, 0], p[keep, 2]), p[keep, 1], rcond=None)
        r = terms(p[:, 0], p[:, 2]) @ coef - p[:, 1]
        keep = np.abs(r) < max(0.003, 2.5 * np.std(r[keep]))
    print(f'{mats[material]} fit on {keep.sum()} of {len(p)} samples, rms {np.sqrt(np.mean(r[keep] ** 2)) * 1000:.1f} mm')
    return lambda x, z: float((terms(x, z) @ coef)[0])


glass_y = sample(lambda x: (base(x) + GLASS_FIT[0], base(x) + GLASS_FIT[1]), GLASS)
bonnet_y = sample(lambda x: BONNET_FIT, PAINT)


def edge(x):
    """Where the glass meets the cowl: the glass carried down to the bonnet's surface plus RISE."""
    lo, hi = base(x) - 0.15, base(x) + 0.15
    for _ in range(40):
        z = (lo + hi) / 2
        lo, hi = (z, hi) if glass_y(x, z) > bonnet_y(x, z) + RISE else (lo, z)
    return (lo + hi) / 2


def height(x, z):
    e = edge(x)
    if z <= e:
        return glass_y(x, z)
    return bonnet_y(x, z) + RISE * max(0.0, 1 - (z - e) / FILLET) ** 2


# The zone in plan, (x, z): the rear edge follows the old base REAR behind it.
poly = [(-HALF, FRONT), (HALF, FRONT)] + [(x, float(base(x)) + REAR) for x in np.linspace(HALF, -HALF, 21)]


def in_zone(c):
    return c.y > FLOOR and inside(poly, (c.x, c.z))


def near_zone(f, c):
    return c.y > FLOOR and abs(c.x) < HALF + 0.05 and base(c.x) + REAR - 0.05 < c.z < FRONT + 0.05


# Every face across the outline is cut (no slack: an uncut face would leave its edge open), also the bonnet's long
# triangles whose centres lie well ahead of it.
cut(bm, poly, 'top', lambda f, c: c.y > FLOOR, slack=1e-6)
gone = [f for f in bm.faces if in_zone(to_car(f.calc_center_median()))]
bmesh.ops.delete(bm, geom=gone, context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
print(f'body: {len(gone)} faces of the old cowl deleted')

# The hole's edge: the open vertices on the zone's outline, in order round it, with its corners.
segs = list(zip(poly, poly[1:] + poly[:1]))
lengths = np.cumsum([0] + [np.hypot(b[0] - a[0], b[1] - a[1]) for a, b in segs])


def along(p):
    """(distance from the outline, position round it) of a plan point."""
    best = None
    for k, (a, b) in enumerate(segs):
        a, b, q = np.array(a), np.array(b), np.array(p)
        t = np.clip(np.dot(q - a, b - a) / np.dot(b - a, b - a), 0, 1)
        d = np.linalg.norm(a + t * (b - a) - q)
        if best is None or d < best[0]:
            best = (d, lengths[k] + t * np.linalg.norm(b - a))
    return best


rim = []
for v in bm.verts:
    c = to_car(v.co)
    if v.is_boundary and near_zone(None, c):
        d, t = along((c.x, c.z))
        if d < 1e-4:
            rim.append((t, v))
for k, (x, z) in enumerate(poly):
    if all(abs(t - lengths[k]) > 1e-3 for t, _ in rim):
        rim.append((lengths[k], bm.verts.new(Vector((x, -z, height(x, z))))))
rim.sort(key=lambda r: r[0])
# Under the glass and the cowl lie inner skins and flipped copies, open along the same outline: only the vertices on
# the outside, where a ray from above first hits, join the new surface.
rim = [(t, v) for t, v in rim if v.co.z > top_y(v.co) - 0.002]
# The glass's flipped copy lies a hair beside it: of vertices that close together, join the one whose faces face up.
kept = []
for t, v in rim:
    if kept and t - kept[-1][0] < 0.0015:
        if sum(f.normal.z for f in v.link_faces) > sum(f.normal.z for f in kept[-1][1].link_faces):
            kept[-1] = (t, v)
    else:
        kept.append((t, v))
rim = [v for _, v in kept]
print(f'hole: {len(rim)} vertices round its edge')

# The grid: columns across, rows along the glass's new edge (one on it), kept off the hole's edge.
grid, on_edge = [], []
dx = 2 * HALF / COLS
for x in np.linspace(-HALF + dx, HALF - dx, COLS - 1):
    e = edge(x)
    for z in np.arange(base(x) + REAR + STEP, e - STEP / 2, STEP):
        grid.append((x, z))
    grid.append((x, e))
    on_edge.append(len(rim) + len(grid) - 1)
    z = e + STEP
    while z < FRONT - STEP * 0.75:
        grid.append((x, z))
        z += STEP * (1 + 2 * min(1.0, (z - e) / FILLET))  # sparser where the bonnet is flat

flat = [Vector((to_car(v.co).x, to_car(v.co).z)) for v in rim] + [Vector(p) for p in grid]
constraints = list(zip(on_edge, on_edge[1:]))  # so no triangle spans the glass's edge
out_verts, _, out_faces, orig, *_ = delaunay_2d_cdt(flat, constraints, [list(range(len(rim)))], 1, 1e-6)
new = []
for k, p in enumerate(out_verts):
    src = [i for i in orig[k] if i < len(rim)]
    # Where the outside and a flipped copy share a place, join the outside: the one whose faces point up.
    src = sorted(src, key=lambda i: -sum(f.normal.z for f in rim[i].link_faces))
    new.append(rim[src[0]] if src else bm.verts.new(Vector((p.x, -p.y, height(p.x, p.y)))))
made = 0
for tri in out_faces:
    vs = [new[i] for i in tri]
    if len(set(vs)) < 3 or bm.faces.get(vs):  # a sliver the cut left on the edge, already there
        continue
    f = bm.faces.new(vs)
    c = to_car(f.calc_center_median())
    f.material_index = GLASS if c.z < edge(c.x) else PAINT
    f.smooth = True
    f.normal_update()
    if f.normal.z < 0:
        f.normal_flip()
    made += 1
print(f'body: {made} faces of the new cowl')
bm.to_mesh(body.data)
bm.free()
body.data.update()
bpy.ops.wm.save_mainfile()
