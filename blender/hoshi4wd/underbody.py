"""
Hangs the Hoshi 2.0 4WD's works under its floor, so the car has something to show when it lies on its roof: engine,
gearbox, propeller shaft, rear differential, drive shafts, suspension arms, fuel tank and exhaust, as boxes and
rods of a few polygons each. Run once, after wheel.py and before blender/hidden.py; the .blend is the source after
that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/underbody.py [-- out.blend]

It takes the place of what floor.py hung under the pan (a tank, an axle beam, two rails and a pipe) and of the
underside the game draws itself, which the Hoshi's body shape now turns off (modelUnderbody). The pan stays, but is
black now, with the works in 'dark' and 'chrome' against it.

The layout is a four-wheel-drive car's with the engine across the front axle. The fuel tank is where the car's
high-resolution source has it, behind the rear axle on the pan's ramp, and the exhaust runs down the right side
into the silencer the model has as a loose part (the object 'exhaust', which begins at z = -2.04). Everything
hangs between the pan and LOWEST, 4.5 cm under it: the sills' lower edge is at the pan's height, and what hangs
lower shows under them from the side.

The wheel houses are rebuilt too. The converted mesh's were lumpy bowls of many small triangles: their black faces
in front of the new surfaces are taken out, and each house becomes half a barrel over the wheel with a wall
behind it. Outside OUTER the old liner and the arch's lip stay; what is left behind the new surfaces cannot be
seen, and blender/hidden.py takes it.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from pan import FLOOR, FRONT, REAR, across, pan  # noqa: E402
from hoshi_patch import inside  # noqa: E402

LOWEST = FLOOR - 0.045
FRONT_AXLE, REAR_AXLE, HUB_Y, HUB_X = 1.065, -1.47, -0.178, 0.66  # the wheels' middles, and their closed backs
# A wheel house: the barrel's radius (the old liner's, a centimetre inside the arch's lip), the wall's |x| at each
# axle (the pan's edge), how far out the barrel goes, and how far under the axle's height it reaches, in degrees
# (to the pan).
HOUSE, HOUSE_WALL, OUTER, HOUSE_UNDER, HOUSE_STEPS = 0.36, {FRONT_AXLE: 0.557, REAR_AXLE: 0.538}, 0.705, 14, 12

# Boxes: colour, (x from, to), (y from, to), (z from, to), in car coordinates (x left, y up, z forward). Their tops
# are in the pan and are left out.
BOXES = [
    ('dark', (-0.30, 0.30), (LOWEST, FLOOR), (0.95, 1.40)),  # engine, across the car
    ('chrome', (-0.13, 0.13), (-0.305, FLOOR), (0.50, 0.95)),  # gearbox, with the front differential in it
    ('chrome', (-0.11, 0.11), (LOWEST, -0.20), (-1.58, -1.36)),  # rear differential
    ('dark', (-0.33, 0.38), (-0.25, -0.10), (-2.02, -1.70)),  # fuel tank, on the ramp
    ('dark', (-0.50, 0.50), (-0.30, FLOOR), (1.41, 1.48)),  # front cross member
    ('dark', (-0.50, 0.50), (-0.27, -0.15), (-1.68, -1.62)),  # rear cross member
]
# Rods: colour, radius, sides, from (x, y, z), to (x, y, z).
RODS = [
    ('dark', 0.03, 8, (0, -0.28, 0.50), (0, -0.275, -1.36)),  # propeller shaft
    ('chrome', 0.025, 8, (-0.18, -0.285, 0.95), (-0.30, -0.285, 0.34)),  # exhaust: down pipe,
    ('chrome', 0.055, 10, (-0.30, -0.255, 0.34), (-0.30, -0.255, -0.22)),  # middle silencer,
    ('chrome', 0.025, 8, (-0.30, -0.285, -0.22), (-0.47, -0.285, -1.10)),  # pipe to the rear wheel house,
    ('chrome', 0.025, 8, (-0.47, -0.285, -1.10), (-0.50, -0.24, -1.72)),  # past it over the rear axle
    ('chrome', 0.025, 8, (-0.50, -0.24, -1.72), (-0.60, -0.20, -2.05)),  # and into the model's rear silencer
]
for side in (1, -1):
    RODS += [
        ('dark', 0.022, 8, (side * 0.13, -0.285, FRONT_AXLE), (side * HUB_X, HUB_Y, FRONT_AXLE)),  # front drive shaft
        ('dark', 0.022, 8, (side * 0.11, -0.26, REAR_AXLE), (side * HUB_X, HUB_Y, REAR_AXLE)),  # rear drive shaft
        ('dark', 0.02, 6, (side * 0.30, -0.29, 1.00), (side * 0.64, -0.25, FRONT_AXLE + 0.07)),  # front lower arm
        ('dark', 0.02, 6, (side * 0.30, -0.25, -1.65), (side * 0.64, -0.24, REAR_AXLE - 0.07)),  # rear lateral link
        ('dark', 0.02, 6, (side * 0.50, -0.285, -0.95), (side * 0.60, -0.24, REAR_AXLE + 0.08)),  # rear trailing arm
    ]


def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


def facing(bm, corners, away_from, material):
    """A face with its normal away from a point."""
    face = bm.faces.new(corners)
    face.normal_update()
    if face.normal.dot(face.calc_center_median() - away_from) < 0:
        face.normal_flip()
    face.material_index = material
    return face


args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
body = bpy.data.objects['body']
assert body.matrix_world.is_identity
for name in ('dark', 'chrome'):
    if name not in body.data.materials:
        body.data.materials.append(bpy.data.materials[name])  # wheel.py made 'dark'
slots = [m.name for m in body.data.materials]
black = slots.index('black')
bm = bmesh.new()
bm.from_mesh(body.data)
# The old houses' faces are cut at the barrels' outer end and at the walls first: taken out by their middles, the
# large ones that reach across would leave teeth there.
for sign in (1, -1):
    for axle, wall in HOUSE_WALL.items():
        for at in (wall, OUTER):
            faces = [f for f in bm.faces if f.material_index == black
                     for c in [f.calc_center_median()] if math.hypot(-c.y - axle, c.z - HUB_Y) < HOUSE + 0.11]
            geom = list({e for f in faces for e in f.edges} | {v for f in faces for v in f.verts}) + faces
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(sign * at, 0, 0), plane_no=(1, 0, 0))
bm.normal_update()

# What floor.py hung under the pan goes, and the pan turns black.
centre = np.array([f.calc_center_median() for f in bm.faces])
x, z, y = centre[:, 0], -centre[:, 1], centre[:, 2]
under = inside(np.array([(px, pz) for px, pz, _ in across(FRONT[:-1] + REAR)]), np.column_stack([x, z]))
hung, painted = [], 0
for f, within, height, floor in zip(list(bm.faces), under, y, pan(z)):
    colour = slots[f.material_index]
    if within and colour in ('black', 'chrome') and height < floor + 0.011:  # the old boxes began 1 cm up in the pan
        hung.append(f)
    elif within and colour == 'paint' and abs(height - floor) < 0.03 and f.normal.z < -0.9:
        f.material_index = black
        painted += 1
# The old wheel houses' black faces in front of the new barrels and walls.
for f, fx, fz, fy in zip(list(bm.faces), x, z, y):
    for axle, wall in HOUSE_WALL.items():
        if (f.material_index == black and math.hypot(fz - axle, fy - HUB_Y) < HOUSE + 0.002
                and wall - 0.002 < abs(fx) < OUTER and f not in hung):
            hung.append(f)
old = sum(len(f.verts) - 2 for f in hung)
bmesh.ops.delete(bm, geom=hung, context='FACES')
before = sum(len(f.verts) - 2 for f in bm.faces)

new = []
for axle, wall in HOUSE_WALL.items():
    for side in (1, -1):
        turn = [math.radians(-HOUSE_UNDER + (180 + 2 * HOUSE_UNDER) * k / HOUSE_STEPS) for k in range(HOUSE_STEPS + 1)]
        ring = {at: [bm.verts.new(to_blender((side * at, HUB_Y + HOUSE * math.sin(a), axle + HOUSE * math.cos(a))))
                     for a in turn] for at in (wall, OUTER)}
        wheel = to_blender((side * (wall + OUTER) / 2, HUB_Y, axle))  # the faces face the wheel
        for k in range(HOUSE_STEPS):
            face = facing(bm, [ring[wall][k], ring[wall][k + 1], ring[OUTER][k + 1], ring[OUTER][k]], wheel, black)
            face.normal_flip()
            new.append(face)
        face = facing(bm, ring[wall], wheel, black)
        face.normal_flip()
        new.append(face)
for colour, xs, ys, zs in BOXES:
    assert ys[0] >= LOWEST, (colour, ys)
    corner = {(i, j, k): bm.verts.new(to_blender((xs[i], ys[j], zs[k])))
              for i in (0, 1) for j in (0, 1) for k in (0, 1)}
    middle = to_blender((sum(xs) / 2, sum(ys) / 2, sum(zs) / 2))
    sides = ([[(i, 0, 0), (i, 1, 0), (i, 1, 1), (i, 0, 1)] for i in (0, 1)]
             + [[(0, 0, 0), (1, 0, 0), (1, 0, 1), (0, 0, 1)]]
             + [[(0, 0, k), (1, 0, k), (1, 1, k), (0, 1, k)] for k in (0, 1)])
    new += [facing(bm, [corner[c] for c in side], middle, slots.index(colour)) for side in sides]
for colour, radius, n, start, end in RODS:
    assert min(start[1], end[1]) - radius >= LOWEST - 1e-9, (colour, start, end)
    a, b = to_blender(start), to_blender(end)
    axis = (b - a).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    ring = [u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n) for k in range(n)]
    ends = [[bm.verts.new(p + r * radius) for r in ring] for p in (a, b)]
    middle = (a + b) / 2
    new += [facing(bm, [ends[0][k], ends[0][(k + 1) % n], ends[1][(k + 1) % n], ends[1][k]], middle,
                   slots.index(colour)) for k in range(n)]
    new += [facing(bm, cap, middle, slots.index(colour)) for cap in ends]
bmesh.ops.triangulate(bm, faces=new)
print(f'underbody: 4 wheel houses, {len(BOXES)} boxes and {len(RODS)} rods, '
      f'{sum(len(f.verts) - 2 for f in bm.faces) - before} triangles for {old} of the old underside; '
      f'{painted} of the pan\'s faces turned black')
bm.to_mesh(body.data)
bm.free()
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
