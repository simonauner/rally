"""
Replaces what the Hoshi 2.0 4WD has under it with a pan and a few boxes of few polygons, and saves the file. Run
once, after sills.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/floor.py [-- <out.blend>]

With <out.blend> the result is saved there instead.

The converted mesh's underside held four in ten of the shell's triangles (most of them the old rear bumper's
box). The pan is two painted polygons along the car's lower edge, read off the model as car (x, z, y) on the left
side: the nose's lower edge, the corner ahead of the front wheel, the wheel housing's inner wall, the sill's lower
edge, the rear housing's wall, the corner behind the rear wheel and the rear bumper's lower edge. As in the car's
high-resolution source it is flat to just behind the rear axle and from there a ramp up to the bumper.

What the source has hanging under its floor is here as boxes, each an outline in the pan and a smaller floor
below it, measured in the source from under the car: the fuel tank, the rear axle's beam with the differential, the
front frame's two rails with a lower arm each, and the exhaust's pipe on the right, up to the silencer the model
already has.

Of the shell, what lies inside the pan's edge by more than 15 mm and below the pan or up to 12 cm above it goes:
the old underside and what hung over it. The walls and edges the pan meets stay whole.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import inside, nearest  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

FLOOR = -0.265
RAMP, RISE = -1.3, 0.12 / 0.7  # where the ramp starts, and how much it rises per metre


def pan(z):
    """The pan's height at z (the ramp stops rising at the rear bumper's lower edge)."""
    return np.minimum(FLOOR + np.clip(RAMP - z, 0, None) * RISE, -0.1)


WELL_END = -1.84
FRONT = [  # the flat part's edge, from the middle of the nose back to where the ramp starts
    (0.0, 1.95, -0.25), (0.2505, 1.925, -0.25), (0.5025, 1.86, -0.25), (0.675, 1.74, -0.25), (0.738, 1.61, -0.25),
    (0.8, 1.5, FLOOR), (0.82, 1.45, FLOOR),
    (0.557, 1.45, FLOOR), (0.557, 0.687, FLOOR),
    (0.78, 0.68, FLOOR), (0.767, 0.5, FLOOR), (0.765, 0.3, FLOOR), (0.756, 0.0, FLOOR), (0.741, -0.4, FLOOR),
    (0.739, -0.8, FLOOR), (0.743, -1.0, FLOOR), (0.769, -1.09, FLOOR),
    (0.538, -1.105, FLOOR), (0.538, RAMP, FLOOR),
]
REAR = [  # the ramp's edge, on to the middle of the rear bumper
    (0.538, RAMP, FLOOR), (0.538, WELL_END, float(pan(WELL_END))),
    (0.8, -1.85, -0.18), (0.795, -1.92, -0.16),
    (0.756, -1.994, -0.134), (0.665, -2.152, -0.115), (0.435, -2.293, -0.1), (0.0, -2.337, -0.1),
]


def across(half):
    """A polygon across the car from its left half; a point in the middle is not doubled."""
    return half + [(-x, z, y) for x, z, y in half[::-1] if x]


def mirrored(outline):
    return [(-x, z) for x, z in outline]


def chamfered(x0, x1, z0, z1, c):
    """A rectangle (car x, z) with its corners cut by c."""
    return [(x0 + c, z0), (x1 - c, z0), (x1, z0 + c), (x1, z1 - c), (x1 - c, z1), (x0 + c, z1), (x0, z1 - c),
            (x0, z0 + c)]


BEAM = [(0.18, -1.01), (0.18, -1.05), (0.45, -1.055), (0.62, -1.1), (0.62, -1.06), (0.45, -1.015)]
RAIL = [(0.34, 0.97), (0.41, 0.97), (0.41, 1.21), (0.34, 1.21)]
ARM = [(0.41, 1.04), (0.41, 1.14), (0.55, 1.13), (0.55, 1.06)]
BOXES = [  # each: its outline, its floor's height, its colour, and how much smaller than the outline its floor is
    (chamfered(-0.33, 0.38, -2.02, -1.55, 0.05), -0.25, 'black', 0.85),  # the fuel tank
    (chamfered(-0.22, 0.22, -1.15, -0.95, 0.06), -0.31, 'black', 0.6),  # the differential
    *[(side(BEAM), -0.288, 'black', 0.85) for side in (list, mirrored)],  # the rear axle's beam, out from it
    *[(side(RAIL), -0.285, 'black', 0.8) for side in (list, mirrored)],  # the front frame's rails
    *[(side(ARM), -0.295, 'black', 0.8) for side in (list, mirrored)],  # and the lower arms out from them
    ([(-0.47, -1.72), (-0.55, -1.72), (-0.6, -1.9), (-0.5, -1.9)], -0.268, 'chrome', 0.7),  # the exhaust's pipe
    ([(-0.5, -1.9), (-0.6, -1.9), (-0.64, -2.06), (-0.54, -2.06)], -0.268, 'chrome', 0.7),
]

body = bpy.data.objects['body']
assert body.matrix_world.is_identity
if 'chrome' not in body.data.materials:
    body.data.materials.append(bpy.data.materials['chrome'])
slots = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)

centre = np.array([f.calc_center_median() for f in bm.faces])
at = np.column_stack([centre[:, 0], -centre[:, 1]])  # car (x, z)
outline = np.array([(x, z) for x, z, _ in across(FRONT[:-1] + REAR)])
gone = inside(outline, at) & (nearest(at, outline)[0] > 0.015) & (centre[:, 2] < pan(at[:, 1]) + 0.12)
old = sum(len(f.verts) - 2 for f, g in zip(bm.faces, gone) if g)
bmesh.ops.delete(bm, geom=[f for f, g in zip(bm.faces, gone) if g], context='FACES')

new = []
for half in (FRONT, REAR):
    face = bm.faces.new([bm.verts.new((x, -z, y)) for x, z, y in across(half)])
    face.normal_update()
    if face.normal.z > 0:  # it faces the ground
        face.normal_flip()
    face.material_index = slots.index('paint')
    new.append(face)
for ring, low, colour, inner in BOXES:
    ring = np.array(ring, float)
    mid = ring.mean(axis=0)
    within = Vector((mid[0], -mid[1], (float(pan(mid[1])) + low) / 2))
    top = [bm.verts.new((x, -z, float(pan(z)) + 0.01)) for x, z in ring]  # a centimetre up in the pan: no gap
    foot = [bm.verts.new((x, -z, low)) for x, z in mid + inner * (ring - mid)]
    hub = bm.verts.new((mid[0], -mid[1], low))
    for i in range(len(ring)):
        j = (i + 1) % len(ring)
        for corners in ([top[i], top[j], foot[j], foot[i]], [foot[i], foot[j], hub]):
            face = bm.faces.new(corners)
            face.normal_update()
            if face.normal.dot(face.calc_center_median() - within) < 0:
                face.normal_flip()
            face.material_index = slots.index(colour)
            new.append(face)
new = len(bmesh.ops.triangulate(bm, faces=new)['faces'])
bm.to_mesh(body.data)
bm.free()
print(f'floor: {old} triangles replaced by {new}')
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
