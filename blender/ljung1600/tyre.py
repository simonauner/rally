"""
Replaces the tyre of the wheel in ljung1600.blend or ljung2000.blend, whose AI-generated mesh had a flap of tread
lifting off over a third of the way round, with a clean tyre turned about the axle, and saves the file. The rim
stays. Run once on each Ljung; the .blend is the source after that.

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung1600/tyre.py
    blender -b blender/ljung2000/ljung2000.blend -P blender/ljung1600/tyre.py

The section is measured on the old tyre where it was whole: 0.298 m to the tread, about 0.21 m wide, seated on the
rim at 0.19 m (the rim's lip is at 0.204 m).
"""

import math

import bmesh
import bpy

SEGS = 36
X0 = -0.003  # the middle of the tread across the wheel
# (x from the middle, r) round half the section from the bead to the middle of the tread; mirrored for the other half.
HALF = [(0.098, 0.19), (0.104, 0.215), (0.108, 0.245), (0.104, 0.272), (0.093, 0.289), (0.075, 0.297), (0.0, 0.298)]
PROFILE = HALF + [(-x, r) for x, r in reversed(HALF[:-1])]  # closed: the last point (the far bead) joins the first

wheel = bpy.data.objects['wheel']
rubber = [m.name for m in wheel.data.materials].index('rubber')
bm = bmesh.new()
bm.from_mesh(wheel.data)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.material_index == rubber], context='FACES_ONLY')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
# The wheel's local axes: X across (the axle), Y and Z round it.
rings = [[bm.verts.new((X0 + x, r * math.cos(t), r * math.sin(t))) for x, r in PROFILE]
         for t in (2 * math.pi * i / SEGS for i in range(SEGS))]
n = len(PROFILE)
new = []
for i in range(SEGS):
    a, b = rings[i], rings[(i + 1) % SEGS]
    for k in range(n):
        f = bm.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]])
        f.material_index = rubber
        f.smooth = True
        new.append(f)
bmesh.ops.recalc_face_normals(bm, faces=new)
bm.to_mesh(wheel.data)
bm.free()
wheel.data.set_sharp_from_angle(angle=0.7)
bpy.ops.wm.save_mainfile()
