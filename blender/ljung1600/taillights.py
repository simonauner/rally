"""
Colours the tail lamps as on the real car, and saves the file: red in the lower half, and in the upper half an amber
indicator on the outer two thirds and a clear reverse lamp on the inner third (they came out red all over). Run once
on each Ljung; the .blend is the source after that.

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung1600/taillights.py
    blender -b blender/ljung2000/ljung2000.blend -P blender/ljung1600/taillights.py

The lamps span |x| = 0.50-0.72 and y = 0.20-0.45. Their triangles are large, so the mesh is first cut along the
borders between the colours, which then run straight.
"""

import bmesh
import bpy
from mathutils import Vector

SPLIT_Y, SPLIT_X = 0.325, 0.58

reverse = bpy.data.materials.get('reverse') or bpy.data.materials.new('reverse')
reverse.diffuse_color = (0.85, 0.83, 0.8, 1)
for side in ('L', 'R'):
    obj = bpy.data.objects[f'taillight_{side}']
    if 'reverse' not in [m.name for m in obj.data.materials]:
        obj.data.materials.append(reverse)
    slots = [m.name for m in obj.data.materials]
    mw = obj.matrix_world
    inv, nrm = mw.inverted(), mw.to_3x3().inverted().transposed()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    # Car (x, y) is Blender (X, Z): the line between red and the rest, and between amber and reverse.
    for co, n in ((Vector((0, 0, SPLIT_Y)), Vector((0, 0, 1))), (Vector((SPLIT_X if side == 'L' else -SPLIT_X, 0, 0)), Vector((1, 0, 0)))):
        geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=inv @ co, plane_no=(nrm @ n).normalized())
    bm.to_mesh(obj.data)
    bm.free()
    for p in obj.data.polygons:
        c = mw @ p.center
        name = 'tail' if c.z < SPLIT_Y else 'amber' if abs(c.x) > SPLIT_X else 'reverse'
        p.material_index = slots.index(name)
bpy.ops.wm.save_mainfile()
