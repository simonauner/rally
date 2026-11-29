"""
Fills the gap in the Sora 2.0 Turbo's rear blinkers in soraTurbo.blend and saves the file. Run once; the .blend is
the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/blinkers.py

The blinkers wrap round the rear corners, where a band of faces in the middle of the lamp faces more sideways than
convert.py's rear test (n.z < -0.3) allowed, so it stayed paint and showed as a blue stripe through the amber.
Those faces are copied into the tail lamp units as amber, lifted out of the body like the rest of the lamp, and
blacked out in the body.
"""

import bmesh
import bpy
from mathutils import Vector

# As in convert.py (car coordinates: x left, y up, z forward).
TAIL_Y, TAIL_X, TAIL_BLINK = (0.195, 0.333), (0.385, 0.86), 0.78
LIFT = 0.005


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def main():
    body = bpy.data.objects['body']
    slots = [m.name for m in body.data.materials]
    bw, bn = body.matrix_world, body.matrix_world.to_3x3()
    for s, side in ((1, 'L'), (-1, 'R')):
        tail = bpy.data.objects[f'taillight_{side}']
        tn = tail.matrix_world.to_3x3()
        # The direction the lamp unit was lifted in (lamp_unit in convert.py).
        lift = sum((tn @ p.normal * p.area for p in tail.data.polygons), Vector()).normalized()
        hits = []
        for p in body.data.polygons:
            c, n = to_car(bw @ p.center), to_car((bn @ p.normal).normalized())
            if (slots[p.material_index] == 'paint' and c.z < -2.05 and n.z < 0 and c.x * s > 0
                    and TAIL_Y[0] < c.y < TAIL_Y[1] and TAIL_BLINK < abs(c.x) < TAIL_X[1]):
                hits.append(p)
        print(f'taillight_{side}: {len(hits)} faces')
        bm = bmesh.new()
        bm.from_mesh(tail.data)
        amber = [m.name for m in tail.data.materials].index('amber')
        to_tail = tail.matrix_world.inverted()
        verts = {}
        for p in hits:
            vs = []
            for i in p.vertices:
                if i not in verts:
                    verts[i] = bm.verts.new(to_tail @ (bw @ body.data.vertices[i].co + lift * LIFT))
                vs.append(verts[i])
            bm.faces.new(vs).material_index = amber
            p.material_index = slots.index('black')
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bm.to_mesh(tail.data)
        bm.free()
    bpy.ops.wm.save_mainfile()


main()
