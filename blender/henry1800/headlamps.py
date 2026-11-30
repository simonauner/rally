"""
Rebuilds the Henry 1800's headlamps as one clean round lamp per side, and saves the file. Run once, before grille.py
and blender/reduce.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/headlamps.py

The AI-generated mesh had four lumpy headlamps, but the car has one round lamp per side at the grille's outer ends.
convert.py made both of a side into one unit; its mesh is replaced by a domed lens in a chrome ring, standing out of
the front's curve (as grille.py draws it) where the outer lamp was. grille.py then cuts the old lamps' housings out
of the body.
"""

import math

import bmesh
import bpy
from mathutils import Vector

LAMP = (0.55, 0.11)  # |x| and y of the centre, convert.py's HEAD_OUTER
LENS, RING = 0.085, 0.095  # radius of the lens and of the chrome ring round it
Z0, BOW = 1.815, 0.16  # the front's curve in plan, as in grille.py
RISE = (0.004, 0.008, 0.022)  # out of the front: the ring, the lens's edge, the lens's centre
N, ROWS = 32, 4  # segments round, and rings of the lens's dome


def z_front(x):
    return Z0 - BOW * x * x


def from_car(x, y, z):
    return Vector((x, -z, y))


for s, side in ((1, 'L'), (-1, 'R')):
    obj = bpy.data.objects[f'headlight_{side}']
    slots = [m.name for m in obj.data.materials]
    inv = obj.matrix_world.inverted()
    cx, cy = s * LAMP[0], LAMP[1]

    def point(r, t, rise, cx=cx, cy=cy):
        x, y = cx + r * math.cos(t), cy + r * math.sin(t)
        return from_car(x, y, z_front(x) + rise)

    bm = bmesh.new()
    angles = [2 * math.pi * i / N for i in range(N)]
    # The lens: rings from its edge to the centre on a dome.
    rings = []
    for k in range(ROWS):
        f = k / ROWS
        r = LENS * (1 - f)
        rise = RISE[1] + (RISE[2] - RISE[1]) * (1 - (1 - f) ** 2)
        rings.append([bm.verts.new(point(r, t, rise)) for t in angles])
    centre = bm.verts.new(point(0, 0, RISE[2]))
    # The chrome ring: from the lens's edge out to RING.
    outer = [bm.verts.new(point(RING, t, RISE[0])) for t in angles]
    faces = []
    for i in range(N):
        j = (i + 1) % N
        faces.append((outer[i], outer[j], rings[0][j], rings[0][i], 'chrome'))
        for k in range(ROWS - 1):
            faces.append((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i], 'lamp'))
        faces.append((rings[-1][i], rings[-1][j], centre, 'lamp'))
    for *vs, mat in faces:
        f = bm.faces.new(vs)
        f.material_index = slots.index(mat)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.y > 0:  # Blender -Y is the car's forward: the lamp faces forward
            f.normal_flip()
    bm.transform(inv)
    bm.to_mesh(obj.data)
    bm.free()
    print(f'headlight_{side}: {len(obj.data.polygons)} faces')
bpy.ops.wm.save_mainfile()
