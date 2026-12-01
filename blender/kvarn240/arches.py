"""
Rebuilds the Kvarn 240's wheel houses and the lips of its wheel arches, and saves the file. Run once, after rim.py;
the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/arches.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. This is blender/soraTurbo/underbody.py's wheel houses and arches.py with this car's
measurements. The converted wheel houses were lumpy black bowls, and between the wings' patches and each arch's
opening the old mesh was left as a ragged ring. The houses become half a barrel over each wheel, with a wall behind it
and a rim out towards the lip. The old paint is cut along a circle round each wheel's middle, where the patches end,
and in its place goes a band swept round the arch: from 2 mm under the surface outside the circle in to the opening,
which keeps the old mesh's radius so the wheels have the room they had, and from there a black wall in to the wheel
house's rim. How far out the opening's edge lies is the source's. The faces go into the shell 'body' and are marked
as patches, which blender/reduce.py leaves alone.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402
from patch import load  # noqa: E402

AXLES, HUB_Y = (1.0725, -1.404), -0.2545
OPEN = 0.345  # the openings' radius
OUTER = 0.387  # the band begins here, 12 mm outside the patches' radius (wings.py's LIP)
UNDER = 0.002  # this far under the surface
INSIDE = 0.72  # old paint further out than this |x| within the circle is the old lip
# A wheel house: the barrel's radius (the tyre is 0.30), the wall's and the rim's |x|, how far under the axle's height
# the barrel reaches in degrees, and its steps.
HOUSE, HOUSE_WALL, HOUSE_RIM, HOUSE_UNDER, HOUSE_STEPS = 0.377, 0.45, 0.76, 0, 9
STEPS, REACH = 22, 99  # round the arch, and how far down either side of its top, in degrees

args = sys.argv[sys.argv.index('--') + 1:]
co, tris = load(args[0])
source = BVHTree.FromPolygons(co.tolist(), tris.tolist())
shell = [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')]
whole = bmesh.new()
for o in shell:
    whole.from_mesh(o.data)
model = BVHTree.FromBMesh(whole)


def side_of(tree, x, z, y):
    """How far out a mesh's side is at (z, y), seen from that side; nan where it has none."""
    hit = tree.ray_cast(Vector((3 * x, -z, y)), Vector((-x, 0, 0)))[0]
    return abs(hit.x) if hit and abs(hit.x) > 0.6 else math.nan


def surface_at(x, z, y):
    """The model's side at (z, y), or the source's where the model has a hole there."""
    ours, theirs = side_of(model, x, z, y), side_of(source, x, z, y)
    return theirs if math.isnan(ours) or ours < theirs - 0.03 else ours


def even(values):
    """A run of values evened out over three neighbours, nan left out."""
    v = np.array(values, float)
    padded = np.concatenate([v[:1], v, v[-1:]])
    return np.nanmean(np.stack([padded[:-2], padded[1:-1], padded[2:]]), axis=0)


bands = []  # per arch and side: its side, the cut's polygon (z, y) and the band's rows of points (car coordinates)
for zc in AXLES:
    for x in (1, -1):
        def on(a, r):
            return zc + r * math.cos(a), HUB_Y + r * math.sin(a)

        turn = [math.radians(90 - REACH + 2 * REACH * k / STEPS) for k in range(STEPS + 1)]
        turn = [a for a in turn if not math.isnan(surface_at(x, *on(a, OUTER + 0.004)))]  # as far down as there is a side
        outer = even([surface_at(x, *on(a, OUTER + 0.002)) for a in turn])
        edge = [side_of(source, x, *on(a, OPEN + 0.006)) for a in turn]
        edge = even([o if math.isnan(e) or abs(e - o) > 0.05 else e for e, o in zip(edge, outer)])
        rows = []
        for a, far_out, near in zip(turn, outer, edge):
            (z1, y1), (z0, y0) = on(a, OUTER), on(a, OPEN)
            rows.append([(x * (far_out - UNDER), y1, z1), (x * near, y0, z0), (x * HOUSE_RIM, y0, z0)])
        circle = [on(a, OUTER - 0.004) for a in turn]  # the cut, so the band's edge lies under what is left
        bands.append((x, circle + [(zc, HUB_Y)], rows))
        print(f'arch at z = {zc}, side {x}: over {math.degrees(turn[0]):.0f} to {math.degrees(turn[-1]):.0f} degrees, '
              f'the edge {edge.min() * 1000:.0f} to {edge.max() * 1000:.0f} mm out')
whole.free()

old_lip = old_house = 0
for obj in shell:
    slots = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mark = bm.faces.layers.int.get('patch')
    # The old wheel houses: black, inside the barrel and a little beyond it.
    for f in list(bm.faces):
        c = to_car(f.calc_center_median())
        near = min(math.hypot(c.z - z, c.y - HUB_Y) for z in AXLES)
        if (slots[f.material_index] == 'black' and not (mark and f[mark]) and near < HOUSE + 0.025
                and 0.36 < abs(c.x) < HOUSE_RIM + 0.1):
            bm.faces.remove(f)
            old_house += 1
    for x, poly, _ in bands:
        def pick(f, c, x=x, poly=poly):
            return not (mark and f[mark]) and c.x * x > INSIDE and abs(c.z - poly[-1][0]) < 0.47 and c.y < 0.2
        cut(bm, poly, 'side', pick, slack=0.001)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        gone = [f for f in bm.faces if pick(f, c := to_car(f.calc_center_median())) and inside(poly, (c.z, c.y))]
        old_lip += len(gone)
        bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()


def to_blender(x, y, z):
    return Vector((x, -z, y))


body = bpy.data.objects['body']
slots = [m.name for m in body.data.materials]
black, paint = slots.index('black'), slots.index('paint')
bm = bmesh.new()
bm.from_mesh(body.data)
mark = bm.faces.layers.int.get('patch') or bm.faces.layers.int.new('patch')
before = len(bm.faces)


def face(corners, towards, material, smooth=False):
    """A face with its normal towards a point."""
    f = bm.faces.new(corners)
    f.normal_update()
    if f.normal.dot(Vector(towards) - f.calc_center_median()) < 0:
        f.normal_flip()
    f.material_index, f.smooth, f[mark] = material, smooth, 1
    return f


for zc in AXLES:
    for side in (1, -1):
        turn = [math.radians(-HOUSE_UNDER + (180 + 2 * HOUSE_UNDER) * k / HOUSE_STEPS) for k in range(HOUSE_STEPS + 1)]
        ring = {(x, r): [bm.verts.new(to_blender(side * x, HUB_Y + r * math.sin(a), zc + r * math.cos(a))) for a in turn]
                for x, r in ((HOUSE_WALL, HOUSE), (HOUSE_RIM, HOUSE), (HOUSE_RIM, OPEN))}
        middle = to_blender(side * (HOUSE_WALL + HOUSE_RIM) / 2, HUB_Y, zc)  # the faces face the wheel
        for k in range(HOUSE_STEPS):
            barrel = [ring[(HOUSE_WALL, HOUSE)], ring[(HOUSE_RIM, HOUSE)]]
            face([barrel[0][k], barrel[0][k + 1], barrel[1][k + 1], barrel[1][k]], middle, black)
            lip = [ring[(HOUSE_RIM, HOUSE)], ring[(HOUSE_RIM, OPEN)]]
            # The rim's flat ring faces out along the axle, at the wheel's outer side.
            face([lip[0][k], lip[0][k + 1], lip[1][k + 1], lip[1][k]], lip[1][k].co + Vector((side, 0, 0)), black)
        wall = ring[(HOUSE_WALL, HOUSE)]
        face(wall, wall[0].co + Vector((side, 0, 0)), black)

for x, poly, rows in bands:
    zc = poly[-1][0]
    points = [[bm.verts.new(to_blender(*p)) for p in row] for row in rows]
    for a, b in zip(points, points[1:]):
        # The band faces out of the car, its wall the wheel's middle.
        face([a[0], b[0], b[1], a[1]], (a[0].co + b[1].co) / 2 + Vector((x, 0, 0)), paint, smooth=True)
        mid = (a[1].co + a[2].co) / 2
        face([a[1], b[1], b[2], a[2]], Vector((mid.x, -zc, HUB_Y)), black)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3 and f[mark]])
print(f'arches: {old_lip} triangles of the old lips and {old_house} of the old houses -> {len(bm.faces) - before} triangles')
bm.to_mesh(body.data)
bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
