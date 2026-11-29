"""
Replaces the exhaust pipe in soraTurbo.blend, a solid chrome lump from the AI-generated mesh, with a round tailpipe
that is open at the mouth and dark inside, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/exhaust.py

The pipe runs straight back under the left of the rear bumper (whose lower edge is at y = -0.20 there) and ends
flush with the bumper's rear face. The flaps of the shroud the lump sat in, which hang below the bumper round
the pipe, and the ragged roof of its pocket are pressed onto one plane at the bumper's flat underside, so the
pipe hangs under a smooth surface and no hole opens.
"""

import math

import bmesh
import bpy
from mathutils import Vector

X, Y = 0.455, -0.25  # the pipe's axis in car coordinates (x left, y up)
MOUTH_Z, BACK_Z = -2.355, -2.05
R, WALL, DEPTH = 0.045, 0.006, 0.12  # outer radius, wall thickness, how deep the dark inside shows
SEGS = 20
# The shroud: body and rear bumper vertices round the pipe, from its pocket's roof down, behind the bumper's face.
FLAPS_X, FLAPS_Z, FLAPS_TOP, UNDERSIDE_Y = (0.28, 0.64), (-2.32, -1.9), -0.15, -0.195

# (z, r, material) round the pipe's section, closed; the material holds for the stretch to the next point.
PROFILE = [
    (BACK_Z, R, 'chrome'),
    (MOUTH_Z + 0.008, R, 'chrome'),
    (MOUTH_Z, R - WALL / 2, 'chrome'),  # the rounded lip
    (MOUTH_Z + 0.003, R - WALL, 'black'),  # the inside wall
    (MOUTH_Z + DEPTH, R - WALL, 'black'),
    (MOUTH_Z + DEPTH, 0.001, 'chrome'),  # the bottom of the hole; then the closed back end
    (BACK_Z, 0.001, 'chrome'),
]


def to_blender(x, y, z):
    return Vector((x, -z, y))


def flatten_flaps():
    n = 0
    for obj in (bpy.data.objects['body'], bpy.data.objects['body_bumper_rear']):
        mw, inv = obj.matrix_world, obj.matrix_world.inverted()
        for v in obj.data.vertices:
            w = mw @ v.co
            if FLAPS_X[0] < w.x < FLAPS_X[1] and FLAPS_Z[0] < -w.y < FLAPS_Z[1] and w.z < FLAPS_TOP:
                w.z = UNDERSIDE_Y
                v.co = inv @ w
                n += 1
        obj.data.update()
    print(f'pressed {n} shroud vertices flat')


def main():
    flatten_flaps()
    obj = bpy.data.objects['exhaust']
    slots = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    rings = [[bm.verts.new(to_blender(X + r * math.cos(t), Y + r * math.sin(t), z)) for z, r, _ in PROFILE]
             for t in (2 * math.pi * i / SEGS for i in range(SEGS))]
    n = len(PROFILE)
    for i in range(SEGS):
        a, b = rings[i], rings[(i + 1) % SEGS]
        for k in range(n):
            k1 = (k + 1) % n
            bm.faces.new([a[k], a[k1], b[k1], b[k]]).material_index = slots.index(PROFILE[k][2])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    centre = to_blender(X, Y, (MOUTH_Z + BACK_Z) / 2)
    bmesh.ops.translate(bm, verts=bm.verts, vec=-centre)  # origin in the middle, where the loose part falls from
    bm.to_mesh(obj.data)
    bm.free()
    obj.location = centre
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.set_sharp_from_angle(angle=0.7)
    bpy.ops.wm.save_mainfile()


main()
