"""
Hangs the Sora 2.0 Turbo's works under its floor, so the car has something to show when it lies on its roof: engine,
gearbox, propeller shaft, rear differential, drive shafts, suspension arms, fuel tank and exhaust, as boxes and
rods of a few polygons each. The two tail pipes are clean tubes with black bores, in the cut-outs panels.py made for
them. Both are the loose part 'exhaust', whose lumpy mesh they replace: the game takes the exhaust's outlet from
that part and lets it fall off. Run once, after panels.py and before blender/reduce.py; the .blend is the source after
that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/underbody.py [-- out.blend]

Nothing here is measured on the source, which has no underside: the layout is a four-wheel-drive car's, with the
engine ahead of the front axle. Everything hangs between the floor (y about -0.30 along the middle) and LOWEST,
which is above the sills' lower edge, so nothing reaches lower than the car already does. The faces go into the
shell 'body' and are marked as patches, which blender/reduce.py leaves alone. convert.py makes the floor black.

The wheel houses are rebuilt too. The source's are lumpy bowls of thousands of triangles that nobody sees: their
black faces within HOUSE's radius of a wheel's middle, outside the wall, are taken out of the shell and the
bumpers, and each house becomes half a barrel over the wheel, with a wall behind it and a rim out to the arch's lip.
"""

import math
import sys

import bmesh
import bpy
from mathutils import Vector

LOWEST = -0.40
FRONT_AXLE, REAR_AXLE, HUB_Y, HUB_X = 1.083, -1.442, -0.17, 0.62  # convert.py's WHEELS, and the wheels' inner faces
# A wheel house: the wheel's middle's height, the barrel's radius (under the wings' shoulders, 8 cm over the tyre),
# the wall's and the rim's |x| (the rim at convert.py's ARCH_X, where the lip's paint ends), the rim's inner radius
# (just inside the lip's) and how far under the axle's height the barrel reaches, in degrees.
HOUSE_Y, HOUSE, HOUSE_WALL, HOUSE_RIM, RIM_INNER, HOUSE_UNDER, HOUSE_STEPS = -0.153, 0.41, 0.45, 0.84, 0.34, 30, 12

# Boxes: colour, (x from, to), (y from, to), (z from, to), in car coordinates (x left, y up, z forward). Their tops
# are in the floor and are left out.
BOXES = [
    ('dark', (-0.30, 0.30), (-0.385, -0.25), (1.12, 1.52)),  # engine
    ('chrome', (-0.13, 0.13), (-0.375, -0.25), (0.50, 1.12)),  # gearbox, with the front differential in it
    ('chrome', (-0.11, 0.11), (-0.37, -0.20), (-1.56, -1.32)),  # rear differential
    ('dark', (-0.14, 0.46), (-0.365, -0.22), (-1.22, -0.74)),  # fuel tank, over the propeller shaft
    ('dark', (-0.50, 0.50), (-0.375, -0.30), (0.96, 1.04)),  # front cross member
    ('dark', (-0.50, 0.50), (-0.345, -0.25), (-1.68, -1.62)),  # rear cross member
]
# Rods: colour, radius, sides, from (x, y, z), to (x, y, z).
RODS = [
    ('dark', 0.035, 8, (0, -0.345, 0.50), (0, -0.335, -1.32)),  # propeller shaft
    ('chrome', 0.03, 8, (-0.18, -0.36, 1.10), (-0.28, -0.36, 0.34)),  # exhaust: down pipe,
    ('dark', 0.07, 10, (-0.28, -0.33, 0.34), (-0.28, -0.33, -0.22)),  # middle silencer,
    ('chrome', 0.03, 8, (-0.28, -0.355, -0.22), (-0.28, -0.345, -1.25)),  # pipe past the tank
    ('chrome', 0.03, 8, (-0.28, -0.345, -1.25), (-0.28, -0.27, -1.84)),  # and over the rear axle,
    ('dark', 0.07, 10, (-0.52, -0.24, -1.90), (0.52, -0.24, -1.90)),  # rear silencer, across the car, 5 cm under the bumper
]
for side in (1, -1):
    RODS += [
        ('dark', 0.025, 8, (side * 0.13, -0.33, FRONT_AXLE), (side * HUB_X, HUB_Y, FRONT_AXLE)),  # front drive shaft
        ('dark', 0.025, 8, (side * 0.11, -0.30, REAR_AXLE), (side * HUB_X, HUB_Y, REAR_AXLE)),  # rear drive shaft
        ('dark', 0.022, 6, (side * 0.30, -0.35, 1.00), (side * HUB_X, -0.24, FRONT_AXLE + 0.07)),  # front lower arm
        ('dark', 0.022, 6, (side * 0.30, -0.32, -1.65), (side * HUB_X, -0.24, REAR_AXLE - 0.07)),  # rear lateral link
        ('dark', 0.022, 6, (side * 0.52, -0.35, -0.95), (side * 0.60, -0.24, REAR_AXLE + 0.08)),  # rear trailing arm
    ]


# A tail pipe: its middle's |x| and y, its radius and its bore's, where it starts in the rear silencer and its tip.
PIPE = (0.54, -0.22, 0.05, 0.037, -1.95, -2.255)


def tail_pipe(side):
    """A tail pipe's rods: the tube, and a black plug a hair out of its end for the bore."""
    x, y, radius, bore, start, tip = PIPE
    return [('chrome', radius, 10, (side * x, y, start), (side * x, y, tip)),
            ('black', bore, 8, (side * x, y, tip + 0.04), (side * x, y, tip - 0.002))]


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
slots = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)
done = bm.faces.layers.int.get('patch') or bm.faces.layers.int.new('patch')
old = 0
for obj in [o for o in bpy.data.collections['Export'].objects if o.name.startswith('body')]:
    names = [m.name for m in obj.data.materials]
    part = bmesh.new() if obj != body else bm
    if obj != body:
        part.from_mesh(obj.data)
    marked = part.faces.layers.int.get('patch')
    for f in list(part.faces):
        c = f.calc_center_median()  # Blender X = x, Y = -z, Z = y
        near = min(math.hypot(-c.y - axle, c.z - HOUSE_Y) for axle in (FRONT_AXLE, REAR_AXLE))
        if (names[f.material_index] == 'black' and near < HOUSE - 0.01 and HOUSE_WALL - 0.02 < abs(c.x) < HOUSE_RIM + 0.02
                and not (marked and f[marked])):
            part.faces.remove(f)
            old += 1
    for v in [v for v in part.verts if not v.link_faces]:
        part.verts.remove(v)
    if obj != body:
        part.to_mesh(obj.data)
        part.free()
before = len(bm.faces)
black = slots.index('black')
for axle in (FRONT_AXLE, REAR_AXLE):
    for side in (1, -1):
        turn = [math.radians(-HOUSE_UNDER + (180 + 2 * HOUSE_UNDER) * k / HOUSE_STEPS) for k in range(HOUSE_STEPS + 1)]
        ring = {(x, r): [bm.verts.new(to_blender((side * x, HOUSE_Y + r * math.sin(a), axle + r * math.cos(a)))) for a in turn]
                for x, r in ((HOUSE_WALL, HOUSE), (HOUSE_RIM, HOUSE), (HOUSE_RIM, RIM_INNER))}
        inside = to_blender((side * (HOUSE_WALL + HOUSE_RIM) / 2, HOUSE_Y, axle))  # the faces face the wheel
        for k in range(HOUSE_STEPS):
            for a, b in (((HOUSE_WALL, HOUSE), (HOUSE_RIM, HOUSE)), ((HOUSE_RIM, HOUSE), (HOUSE_RIM, RIM_INNER))):
                face = facing(bm, [ring[a][k], ring[a][k + 1], ring[b][k + 1], ring[b][k]], inside, black)
                face.normal_flip()
                face[done] = 1
        wall = facing(bm, ring[(HOUSE_WALL, HOUSE)], inside, black)
        wall.normal_flip()
        wall[done] = 1
for colour, xs, ys, zs in BOXES:
    assert ys[0] >= LOWEST, (colour, ys)
    corner = {(i, j, k): bm.verts.new(to_blender((xs[i], ys[j], zs[k]))) for i in (0, 1) for j in (0, 1) for k in (0, 1)}
    middle = to_blender((sum(xs) / 2, sum(ys) / 2, sum(zs) / 2))
    sides = [[(i, 0, 0), (i, 1, 0), (i, 1, 1), (i, 0, 1)] for i in (0, 1)] + [[(0, j, 0), (1, j, 0), (1, j, 1), (0, j, 1)] for j in (0,)] \
        + [[(0, 0, k), (1, 0, k), (1, 1, k), (0, 1, k)] for k in (0, 1)]
    for side in sides:
        facing(bm, [corner[c] for c in side], middle, slots.index(colour))[done] = 1


def rod(mesh, names, mark, colour, radius, n, start, end, origin=Vector()):
    """A rod of n sides between two points, in a mesh whose origin is at `origin`."""
    assert min(start[1], end[1]) - radius >= LOWEST, (colour, start, end)
    a, b = to_blender(start) - origin, to_blender(end) - origin
    axis = (b - a).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    ring = [u * math.cos(2 * math.pi * k / n) + v * math.sin(2 * math.pi * k / n) for k in range(n)]
    ends = [[mesh.verts.new(p + r * radius) for r in ring] for p in (a, b)]
    middle = (a + b) / 2
    for k in range(n):
        facing(mesh, [ends[0][k], ends[0][(k + 1) % n], ends[1][(k + 1) % n], ends[1][k]], middle, names.index(colour))[mark] = 1
    for cap in ends:
        facing(mesh, cap, middle, names.index(colour))[mark] = 1


for spec in RODS:
    rod(bm, slots, done, *spec)
# The tail pipes are the loose part 'exhaust', with its origin between them.
loose = bpy.data.objects['exhaust']
for name in ('chrome', 'black'):
    if name not in [m.name for m in loose.data.materials]:
        loose.data.materials.append(bpy.data.materials[name])
pipe = bmesh.new()
mark = pipe.faces.layers.int.new('patch')
loose.location = to_blender((0, PIPE[1], (PIPE[4] + PIPE[5]) / 2))
for spec in tail_pipe(1) + tail_pipe(-1):
    rod(pipe, [m.name for m in loose.data.materials], mark, *spec, origin=loose.location)
bmesh.ops.triangulate(pipe, faces=pipe.faces[:])
pipe.to_mesh(loose.data)
pipe.free()
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3 and f[done]])
print(f'underbody: 4 wheel houses, {len(BOXES)} boxes and {len(RODS)} rods, {len(bm.faces) - before} triangles '
      f'for {old} of the old wheel houses')
bm.to_mesh(body.data)
bm.free()
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
