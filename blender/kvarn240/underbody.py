"""
Gives the Kvarn 240 an underside of its own, like the Sora's and the Hoshi's but of a rear-wheel-drive car, so it has
something to show when it lies on its roof, and saves the file. Run once, after tail_corners.py; the .blend is the
source after that. The car's body shape then turns the game's own underside off (modelUnderbody).

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/underbody.py [-- out.blend]

The converted mesh's floor was paint, with the source's axle tubes in it, and under the engine there was none: from
below one saw into the car. That floor is taken out and a black pan put in: flat under the cabin, up over the engine
bay and the rear axle's travel. Under it hang the works as boxes and rods of a few polygons each, in 'dark' and
'chrome' against the black.

The layout is the original's: the engine along the car behind the front axle line with the gearbox behind it, a two
piece propeller shaft with a bearing in the middle, a live rear axle with its differential on two trailing arms, two
torque rods and a Panhard rod with a coil spring either side, struts and lower arms in front, and the fuel tank behind
the rear axle. The exhaust runs down the left side to the silencer and tail pipe that bumpers.py built. Nothing is
measured on the source, which has no underside. Everything stays above LOWEST. Under the cabin the rods lie half in the pan, so
they hardly show under the sills from the side.
"""

import math
import sys

import bmesh
import bpy
from mathutils import Vector

LOWEST = -0.39
FRONT_AXLE, REAR_AXLE, HUB_Y, HUB_X = 1.0725, -1.404, -0.2545, 0.62
CABIN = -0.322  # the pan's height under the cabin
# The floor that goes: old faces wholly under y, within |x| and between these car z.
OLD_Y, OLD_X, OLD_Z = -0.19, 0.72, (-1.95, 1.66)
# The pan as it goes from the nose to the tail: (car z, y, half width). Its sections are joined in turn.
PAN = [(1.78, -0.235, 0.62), (1.50, -0.185, 0.62), (1.47, -0.185, 0.455), (0.84, -0.185, 0.455), (0.70, CABIN, 0.455),
       (0.70, CABIN, 0.72), (-1.04, CABIN, 0.72), (-1.04, CABIN, 0.455), (-1.20, -0.165, 0.455),
       (-1.62, -0.165, 0.455), (-1.76, -0.305, 0.455), (-1.78, CABIN, 0.72), (-2.08, -0.34, 0.72)]
EDGE = -0.045  # the cabin's edge turns down this far, to the cut edge of what is left of the old floor by the sills

# Boxes: colour, (x from, to), (y from, to), (z from, to), in car coordinates (x left, y up, z forward).
BOXES = [
    ('dark', (-0.17, 0.17), (-0.33, -0.19), (1.00, 1.46)),  # engine block
    ('chrome', (-0.14, 0.14), (-0.356, -0.33), (1.02, 1.30)),  # its sump
    ('chrome', (-0.12, 0.12), (-0.37, -0.20), (0.78, 1.00)),  # bell housing
    ('chrome', (-0.085, 0.085), (-0.356, -0.30), (0.40, 0.78)),  # gearbox
    ('dark', (-0.07, 0.07), (-0.358, -0.32), (-0.43, -0.35)),  # the propeller shaft's middle bearing
    ('dark', (-0.50, 0.50), (-0.375, -0.31), (1.10, 1.18)),  # front cross member
    ('chrome', (-0.12, 0.12), (-0.37, -0.20), (-1.49, -1.33)),  # rear differential
    ('dark', (-0.56, 0.24), (-0.37, -0.19), (-2.05, -1.66)),  # fuel tank, behind the axle
    ('dark', (-0.40, 0.40), (-0.342, -0.31), (-0.98, -0.92)),  # the trailing arms' cross member
]
# Rods: colour, radius, sides, from (x, y, z), to (x, y, z).
RODS = [
    ('dark', 0.028, 8, (0, -0.323, 0.40), (0, -0.328, -0.39)),  # propeller shaft, front half
    ('dark', 0.028, 8, (0, -0.328, -0.39), (0, -0.30, -1.34)),  # and rear half, up to the differential
    ('dark', 0.04, 8, (-HUB_X, HUB_Y, REAR_AXLE), (HUB_X, HUB_Y, REAR_AXLE)),  # the live axle
    ('chrome', 0.016, 6, (-0.52, -0.30, -1.50), (0.34, -0.215, -1.50)),  # Panhard rod
    ('chrome', 0.022, 8, (0.17, -0.27, 1.34), (0.24, -0.328, 1.00)),  # exhaust: down pipe,
    ('chrome', 0.022, 8, (0.24, -0.328, 1.00), (0.26, -0.328, 0.16)),
    ('dark', 0.042, 10, (0.26, -0.318, 0.16), (0.26, -0.318, -0.34)),  # the front silencer,
    ('chrome', 0.022, 8, (0.26, -0.328, -0.34), (0.30, -0.322, -1.14)),  # under the floor,
    ('chrome', 0.022, 8, (0.30, -0.322, -1.14), (0.34, -0.19, -1.32)),  # up over the axle,
    ('chrome', 0.026, 8, (0.34, -0.19, -1.32), (0.38, -0.19, -1.56)),
    ('chrome', 0.026, 8, (0.38, -0.19, -1.56), (0.47, -0.27, -1.98)),  # and down to the rear silencer
    ('chrome', 0.026, 8, (0.47, -0.27, -1.98), (0.50, -0.19, -2.31)),
    ('dark', 0.014, 6, (-0.50, -0.345, 1.30), (0.50, -0.345, 1.30)),  # front anti-roll bar
    ('dark', 0.02, 6, (-0.40, -0.31, 1.00), (0.40, -0.31, 1.00)),  # steering rack
]
for side in (1, -1):
    RODS += [
        ('dark', 0.024, 6, (side * 0.30, -0.35, 1.13), (side * HUB_X, -0.30, FRONT_AXLE)),  # front lower arm
        ('dark', 0.03, 8, (side * 0.52, -0.30, FRONT_AXLE), (side * 0.47, -0.19, FRONT_AXLE)),  # front strut
        ('dark', 0.022, 6, (side * 0.47, -0.34, -0.96), (side * 0.50, -0.30, REAR_AXLE)),  # trailing arm
        ('dark', 0.016, 6, (side * 0.14, -0.20, -1.02), (side * 0.22, -0.215, REAR_AXLE)),  # torque rod
        ('chrome', 0.055, 8, (side * 0.50, -0.30, -1.56), (side * 0.50, -0.175, -1.56)),  # coil spring
        ('dark', 0.018, 6, (side * 0.53, -0.31, -1.48), (side * 0.46, -0.175, -1.66)),  # damper
        ('dark', 0.02, 6, (side * 0.50, -0.30, REAR_AXLE), (side * 0.50, -0.30, -1.58)),  # the spring's seat arm
    ]


def to_blender(x, y, z):
    return Vector((x, -z, y))


body = bpy.data.objects['body']
slots = [m.name for m in body.data.materials]
black = slots.index('black')

# The old floor.
old = 0
for obj in [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body') and 'bumper' not in o.name]:
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    mark = bm.faces.layers.int.get('patch')

    def low(f):
        return not (mark and f[mark]) and all(v.co.z < OLD_Y for v in f.verts)

    # The floor's large triangles reach out to the sills: cut them along a straight line first.
    for x in (OLD_X, -OLD_X):
        faces = [f for f in bm.faces if low(f)]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector((x, 0, 0)), plane_no=Vector((1, 0, 0)))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    gone = [f for f in bm.faces if low(f) and all(
        abs(v.co.x) < OLD_X + 1e-4 and OLD_Z[0] < -v.co.y < OLD_Z[1] for v in f.verts)]
    old += len(gone)
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()

bm = bmesh.new()
bm.from_mesh(body.data)
done = bm.faces.layers.int.get('patch') or bm.faces.layers.int.new('patch')
# What is left of the old floor round the pan's edges, facing down, is the underside's black too.
blackened = 0
for f in bm.faces:
    c = f.calc_center_median()
    f.normal_update()
    if (not f[done] and slots[f.material_index] == 'paint' and f.normal.z < -0.6 + 0.3 * (abs(c.x) < 0.7) and c.z < -0.24
            and abs(c.x) < 0.76
            and OLD_Z[0] - 0.2 < -c.y < OLD_Z[1]):
        f.material_index = black
        blackened += 1
before = len(bm.faces)


def facing(corners, towards, colour):
    """A face with its normal towards a point."""
    f = bm.faces.new(corners)
    f.normal_update()
    if f.normal.dot(Vector(towards) - f.calc_center_median()) < 0:
        f.normal_flip()
    f.material_index, f[done] = slots.index(colour), 1
    return f


# The pan, seen from below: each section joined to the next.
for (z0, y0, w0), (z1, y1, w1) in zip(PAN, PAN[1:]):
    corners = [bm.verts.new(to_blender(x, y, z)) for x, y, z in
               ((-w0, y0, z0), (w0, y0, z0), (w1, y1, z1), (-w1, y1, z1))]
    middle = sum((v.co for v in corners), Vector()) / 4
    facing(corners, middle + Vector((0, 0, -1)), 'black')
    if y0 == y1 == CABIN and w0 == w1 > 0.7:  # the cabin's two edges, turned up towards the sills
        for side in (1, -1):
            edge = [bm.verts.new(to_blender(side * w0, y, z)) for y, z in
                    ((y0, z0), (y0, z1), (y0 + EDGE, z1), (y0 + EDGE, z0))]
            facing(edge, to_blender(0, y0, (z0 + z1) / 2), 'black')  # seen from inside the pan's step
# Walls close the steps beside the engine bay and the axle, between the pan and the cabin's height.
for z0, z1, y in ((0.70, 1.47, -0.185), (-1.78, -1.04, -0.165)):
    for side in (1, -1):
        wall = [bm.verts.new(to_blender(side * 0.455, h, z)) for h, z in ((CABIN, z0), (CABIN, z1), (y, z1), (y, z0))]
        facing(wall, to_blender(0, (CABIN + y) / 2, (z0 + z1) / 2), 'black')

for colour, xs, ys, zs in BOXES:
    assert ys[0] >= LOWEST, (colour, ys)
    corner = {(i, j, k): bm.verts.new(to_blender(xs[i], ys[j], zs[k])) for i in (0, 1) for j in (0, 1) for k in (0, 1)}
    middle = to_blender(sum(xs) / 2, sum(ys) / 2, sum(zs) / 2)
    # The tops are in the pan and are left out.
    for ring in ([(i, 0, 0), (i, 1, 0), (i, 1, 1), (i, 0, 1)] for i in (0, 1)):
        f = facing([corner[c] for c in ring], middle, colour)
        f.normal_flip()
    for ring in ([(0, 0, k), (1, 0, k), (1, 1, k), (0, 1, k)] for k in (0, 1)):
        f = facing([corner[c] for c in ring], middle, colour)
        f.normal_flip()
    f = facing([corner[c] for c in ((0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1))], middle, colour)
    f.normal_flip()

for colour, radius, n, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 0.011, (colour, start, end)
    a, b = to_blender(*start), to_blender(*end)
    axis = (b - a).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    ring = [u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n) for k in range(n)]
    ends = [[bm.verts.new(p + r * radius) for r in ring] for p in (a, b)]
    middle = (a + b) / 2
    for k in range(n):
        f = facing([ends[0][k], ends[0][(k + 1) % n], ends[1][(k + 1) % n], ends[1][k]], middle, colour)
        f.normal_flip()
    for cap in ends:
        f = facing(cap, middle, colour)
        f.normal_flip()

bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3 and f[done]])
added = len(bm.faces) - before
bm.to_mesh(body.data)
bm.free()
print(f'underbody: {old} triangles of the old floor taken out, {blackened} left made black, a pan, {len(BOXES)} boxes '
      f'and {len(RODS)} rods of {added} triangles')
if '--' in sys.argv and len(sys.argv) > sys.argv.index('--') + 1:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--') + 1])
else:
    bpy.ops.wm.save_mainfile()
