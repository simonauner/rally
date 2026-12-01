"""
Replaces the Kvarn 240's cowl (the bulkhead's top: the strip between the windscreen's foot and the bonnet's rear edge)
with one gently domed surface, and saves the file. Run once, after underbody.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/cowl.py [-- out.blend]

The old cowl was a lumpy strip with the wiper's pivot standing in it. Its paint is cut along two lines across the
car, at |x| = SIDE, and removed. In its place goes a grid whose front row is the old mesh's own edge by the windscreen's
seal and whose last row is the bonnet's rear edge, point for point: between them the rows are laid straight and
raised in the middle by DOME, so the surface curves up from the glass and falls away under the bonnet's edge. The
ends are closed to the old mesh's cut edge. The faces are marked as patches, which blender/reduce.py leaves alone.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402

SIDE = 0.60  # the cowl's ends, |x|
FRONT, BACK = 0.50, 0.80  # the cut's extent along the car, z; the paint within it above LOW goes
LOW = 0.30
DOME = 0.008  # how far the middle rows rise over a straight line from the glass to the bonnet's edge
SEAL = 0.014  # the black seal's width along the glass's foot
ROWS, COLS = 4, 25  # rows between the seal and the bonnet's edge, and points across the car

POLY = [(-SIDE, FRONT), (SIDE, FRONT), (SIDE, BACK), (-SIDE, BACK)]
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

body, bonnet = bpy.data.objects['body'], bpy.data.objects['body_bonnet']
slots = [m.name for m in body.data.materials]

# The bonnet's rear edge across the middle: its boundary points, left to right.
bm = bmesh.new()
bm.from_mesh(bonnet.data)
rear = sorted({tuple(v.co) for e in bm.edges if e.is_boundary for v in e.verts
               if abs(v.co.x) <= SIDE + 1e-4 and 0.6 < -v.co.y < BACK and v.co.z > LOW}, key=lambda p: -p[0])
bm.free()
rear = [Vector(p) for p in rear]
print(f'cowl: the bonnet\'s rear edge has {len(rear)} points')

def windscreen_foot():
    """The windscreen glass's lower edge across the middle, as Blender points from +x to -x, cut at |x| = SIDE."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    mark = bm.faces.layers.int.get('patch')
    glass = slots.index('glass')
    faces = {f for f in bm.faces if mark and f[mark] and f.material_index == glass
             and all(abs(v.co.x) < 0.75 and -v.co.y < 0.7 and v.co.z > LOW for v in f.verts)}
    edges = {e for f in faces for e in f.edges if sum(g in faces for g in e.link_faces) == 1}
    pts = sorted({tuple(v.co) for e in edges for v in e.verts if -v.co.y > 0.45}, key=lambda p: -p[0])
    bm.free()
    pts = [Vector(p) for p in pts]
    xs = [p.x for p in pts][::-1]
    ends = [Vector([float(np.interp(x, xs, [p[i] for p in pts][::-1])) for i in range(3)]) for x in (SIDE, -SIDE)]
    return [ends[0]] + [p for p in pts if abs(p.x) < SIDE - 1e-3] + [ends[1]]


foot = windscreen_foot()
print(f'cowl: the windscreen\'s foot has {len(foot)} points')

bm = bmesh.new()
bm.from_mesh(body.data)
mark = bm.faces.layers.int.get('patch') or bm.faces.layers.int.new('patch')


def old_paint(f, c):
    return not f[mark] and slots[f.material_index] != 'glass' and c.y > LOW and FRONT < c.z < BACK and abs(c.x) < SIDE + 0.05


cut(bm, POLY, 'top', lambda f, c: not f[mark] and c.y > LOW, slack=0.001)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
gone = [f for f in bm.faces if old_paint(f, c := to_car(f.calc_center_median())) and inside(POLY, (c.x, c.z))]
bmesh.ops.delete(bm, geom=gone, context='FACES')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
print(f'cowl: {len(gone)} old triangles taken out')

# The hole's edge: the ends are at |x| = SIDE; the glass's foot is the front, with a black seal along it.
edge = [v for v in bm.verts if any(e.is_boundary for e in v.link_edges) and abs(v.co.x) <= SIDE + 1e-3
        and FRONT < -v.co.y < BACK and v.co.z > LOW]


def line_at(points, x):
    """The line's point at x: points are Blender coordinates, sorted by falling x."""
    xs = [p.x for p in points][::-1]
    return Vector([float(np.interp(x, xs, [p[i] for p in points][::-1])) for i in range(3)])


def vert_at(p):
    """The vertex already at p, or a new one."""
    near = min(bm.verts, key=lambda v: (v.co - p).length)
    return near if (near.co - p).length < 1e-4 else bm.verts.new(p)


glass_row = [vert_at(p) for p in foot]
seal_row = [bm.verts.new(p.co + Vector((0, -SEAL * 0.91, -SEAL * 0.41))) for p in glass_row]
rows = [seal_row]
xs = np.linspace(SIDE, -SIDE, COLS)
S = [v.co.copy() for v in seal_row]
for k in range(1, ROWS + 1):
    s = k / (ROWS + 1)
    row = []
    for x in xs:
        a, b = line_at(S, x), line_at(rear, x)
        row.append(bm.verts.new(a.lerp(b, s) + Vector((0, 0, DOME * 4 * s * (1 - s)))))
    rows.append(row)
rows.append([bm.verts.new(line_at(rear, x)) for x in xs])

# Each end's rows take the old edge's height there, fading out over the first columns, or a fold shows where the
# new surface meets the old.
for sign, ci in ((1, 0), (-1, -1)):
    old = sorted((v for v in edge if v.co.x * sign > SIDE - 1e-3), key=lambda v: -v.co.y)
    if len(old) < 2:
        continue
    oz, oh = [-v.co.y for v in old], [v.co.z for v in old]
    for r in rows[1:-1]:
        lift = float(np.interp(-r[ci].co.y, oz, oh)) - r[ci].co.z
        for k in range(5):
            r[ci + k * (1 if ci == 0 else -1)].co.z += lift * (1 - k / 5)


def zipper(first, second, colour='paint'):
    """Triangles between two lines of vertices that run the same way, facing up."""
    def along(line):
        d = [0.0]
        for a, b in zip(line, line[1:]):
            d.append(d[-1] + (b.co - a.co).length)
        return [x / d[-1] for x in d]

    ta, tb = along(first), along(second)
    i = j = 0
    while i < len(first) - 1 or j < len(second) - 1:
        if j == len(second) - 1 or (i < len(first) - 1 and ta[i + 1] <= tb[j + 1]):
            tri = [first[i], first[i + 1], second[j]]
            i += 1
        else:
            tri = [first[i], second[j + 1], second[j]]
            j += 1
        if len(set(tri)) < 3 or bm.faces.get(tri):
            continue
        f = bm.faces.new(tri)
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
        f.material_index, f.smooth, f[mark] = slots.index(colour), True, 1


zipper(glass_row, seal_row, 'black')
for a, b in zip(rows, rows[1:]):
    zipper(a, b)

# The ends: the column of the grid's points along each side, closed to the old edge's points there.
for sign, ci in ((1, 0), (-1, -1)):
    column = [glass_row[ci]] + [r[ci] for r in rows]
    old = sorted((v for v in edge if v.co.x * sign > SIDE - 1e-3), key=lambda v: -v.co.y)
    if len(old) > 1:
        zipper(column, old)
bm.to_mesh(body.data)
bm.free()
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
