"""
Rebuilds the Hoshi 2.0 4WD's tail pipe and mirrors with few polygons, and saves the file. Run once, after
underbody.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/details.py [-- out.blend]

The loose parts were still the converted mesh's: the exhaust 657 triangles with a torn collar, the mirrors 349 and
370 with ragged feet. Both are built again from measurements on the car's high-resolution source.

The exhaust, seen from behind and in sections across the pipe: an oval silencer, 15 cm wide and 12.5 cm high, from
z = -1.93 to -2.06, and out of its rear end a tail pipe of 51 mm radius to z = -2.23, with a black bore. The pipe
under the car (underbody.py) runs into the silencer's front. The game takes the exhaust's outlet from the part's
rearmost vertices, which are the pipe's rim.

A mirror, in sections across the car: from a middle inside it the distance out to its surface every 30 degrees
round, at five places from the door to its outer end. The source's two mirrors agree within 3 mm, so both are the
mean of the two. The rings are joined and the outer end closed; the innermost ring is repeated inside the door. The
faces that look rearwards are the glass, black as before.
"""

import math
import sys

import bmesh
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

CAN = ((-0.56, -0.20), (0.075, 0.0625), (-1.93, -2.06), 10)  # the silencer: middle (x, y), half axes, z ends, sides
PIPE = ((-0.585, -0.20), 0.051, -2.23, 12)  # the tail pipe: middle (x, y), radius, its rim's z, sides
WALL, BORE = 0.006, 0.06  # the pipe's wall, and how far in its bore is closed
# A mirror's sections: |x|, the middle (z, y), and the radius in mm at 0 (forwards), 30, ... 330 degrees (90 is up).
MIRROR = [
    (0.79, (0.30, 0.46), (37, 30, 31, 41, 67.5, 56, 51, 70, 53, 48, 51, 51)),
    (0.83, (0.278, 0.47), (39.5, 36, 39, 49, 64, 42.5, 38.5, 45.5, 65, 58, 56, 47.5)),
    (0.87, (0.256, 0.47), (37.5, 37.5, 43, 52.5, 47.5, 30.5, 27, 32.5, 58, 56, 52, 43.5)),
    (0.91, (0.237, 0.47), (30, 31, 36.5, 45, 32, 20, 18, 21.5, 44, 45.5, 39.5, 32.5)),
    (0.925, (0.228, 0.47), (18, 18.5, 21, 27.5, 33, 25.5, 19, 22, 37.5, 34, 26.5, 20.5)),
]
MIRROR_END, MIRROR_ROOT = (0.931, (0.226, 0.47)), 0.775  # the outer end's point, and how far into the door it goes


def exhaust():
    part = bpy.data.objects['exhaust']
    old = sum(len(p.vertices) - 2 for p in part.data.polygons)
    if 'black' not in part.data.materials:
        part.data.materials.append(bpy.data.materials['black'])
    slots = [m.name for m in part.data.materials]
    chrome, black = slots.index('chrome'), slots.index('black')
    home = part.matrix_world.inverted()
    bm = bmesh.new()

    def ring(middle, radii, z, sides):
        turn = [2 * math.pi * k / sides for k in range(sides)]
        return [bm.verts.new(home @ Vector((middle[0] + radii[0] * math.cos(a), -z,
                                            middle[1] + radii[1] * math.sin(a)))) for a in turn]

    def band(first, second, away_from, material):
        for k in range(len(first)):
            face = bm.faces.new([first[k], first[(k + 1) % len(first)], second[(k + 1) % len(first)], second[k]])
            cap(face, away_from, material)

    def cap(face, away_from, material):
        face.normal_update()
        if face.normal.dot(face.calc_center_median() - away_from) < 0:
            face.normal_flip()
        face.material_index = material

    (middle, radii, (front, rear), sides) = CAN
    inside = home @ Vector((middle[0], -(front + rear) / 2, middle[1]))
    ends = [ring(middle, radii, z, sides) for z in (front, rear)]
    band(ends[0], ends[1], inside, chrome)
    for end in ends:
        cap(bm.faces.new(end), inside, chrome)
    middle, radius, rim, sides = PIPE
    axis = home @ Vector((middle[0], -(rear + rim) / 2, middle[1]))
    outer = [ring(middle, (radius, radius), z, sides) for z in (rear, rim)]
    inner = [ring(middle, (radius - WALL, radius - WALL), z, sides) for z in (rim, rim + BORE)]
    band(outer[0], outer[1], axis, chrome)
    band(outer[1], inner[0], home @ Vector((middle[0], -rear, middle[1])), chrome)  # the rim faces backwards
    behind = home @ Vector((middle[0], -(rim - 1), middle[1]))
    for k in range(sides):  # the bore faces the axis, and its bottom the opening
        face = bm.faces.new([inner[0][k], inner[0][(k + 1) % sides], inner[1][(k + 1) % sides], inner[1][k]])
        cap(face, 2 * face.calc_center_median() - axis, black)
    bottom = bm.faces.new(inner[1])
    cap(bottom, 2 * bottom.calc_center_median() - behind, black)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(part.data)
    bm.free()
    print(f'exhaust: {old} triangles replaced by {len(part.data.polygons)}')


def mirror(name, sign):
    part = bpy.data.objects[name]
    old = sum(len(p.vertices) - 2 for p in part.data.polygons)
    slots = [m.name for m in part.data.materials]
    home = part.matrix_world.inverted()
    bm = bmesh.new()

    def ring(x, middle, radii):
        return [bm.verts.new(home @ Vector((sign * x, -(middle[0] + r / 1000 * math.cos(a)),
                                            middle[1] + r / 1000 * math.sin(a))))
                for r, a in zip(radii, (math.radians(30 * k) for k in range(12)))]

    rings = [ring(MIRROR_ROOT, *MIRROR[0][1:])] + [ring(*section) for section in MIRROR]
    tip = bm.verts.new(home @ Vector((sign * MIRROR_END[0], -MIRROR_END[1][0], MIRROR_END[1][1])))
    inside = home @ Vector((sign * 0.87, -0.256, 0.47))
    faces = [bm.faces.new([a[k], a[(k + 1) % 12], b[(k + 1) % 12], b[k]]) for a, b in zip(rings, rings[1:])
             for k in range(12)] + [bm.faces.new([rings[-1][k], rings[-1][(k + 1) % 12], tip]) for k in range(12)]
    for face in faces:
        face.normal_update()
        if face.normal.dot(face.calc_center_median() - inside) < 0:
            face.normal_flip()
        rearwards = (part.matrix_world.to_3x3() @ face.normal).y > 0.75  # Blender's Y is the car's -z
        face.material_index = slots.index('black' if rearwards else 'paint')
        face.smooth = True
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(part.data)
    bm.free()
    print(f'{name}: {old} triangles replaced by {len(part.data.polygons)}')


exhaust()
for side, sign in (('L', 1), ('R', -1)):
    mirror(f'mirror_{side}', sign)
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
