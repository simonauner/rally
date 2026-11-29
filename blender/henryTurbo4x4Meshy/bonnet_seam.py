"""
Recuts the bonnet's shut lines along the wings in henryTurbo4x4.blend and saves the file. Run once; the .blend is
the source after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/bonnet_seam.py

bonnet_panel.py cut the bonnet's sides at a constant |x|, so the shut line ran into the middle of the headlamp. On
the real car it runs from where the headlamp meets the blinker straight back to the windscreen's corner. Here the
body and the bonnet are joined, cut along that line and the painted faces between the old and the new line are
dealt out again (as rear_corners.py does for the rear seams).
"""

import bmesh
import bpy
from mathutils import Vector

PARTS = ('body', 'body_bonnet')
FRONT = (0.69, 1.75)  # (|x|, z) where the headlamp meets the blinker
REAR = (0.656, 0.88)  # (|x|, z) below the windscreen's corner, on the cowl
COWL = 0.88
EDGE_Y, EDGE_DROP = 0.138, 0.03  # the bonnet's front edge, as in bonnet_panel.py

SLOPE = (FRONT[0] - REAR[0]) / (FRONT[1] - REAR[1])
SIDE = REAR[0] - SLOPE * REAR[1]  # the bonnet is |x| - SLOPE z <= SIDE


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def to_blender(x, y, z):
    return Vector((x, -z, y))


def zone(c):
    return 0.6 < abs(c.x) < 0.74 and c.z > COWL and c.y > EDGE_Y - EDGE_DROP * abs(c.x)


def main():
    objs = [bpy.data.objects[n] for n in PARTS]
    mats = [m.name for m in objs[0].data.materials]
    assert all([m.name for m in o.data.materials] == mats for o in objs), 'the parts must share the palette order'
    assert all(o.matrix_world.is_identity for o in objs), 'the shell parts keep the car origin'
    paint = mats.index('paint')
    bm = bmesh.new()
    part = bm.faces.layers.int.new('part')
    for i, o in enumerate(objs):
        n = len(bm.faces)
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[n:]:
            f[part] = i
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # weld the seams, so the cut runs across them
    for s in (1, -1):  # left, then mirrored to the right
        faces = [f for f in bm.faces if zone(to_car(f.calc_center_median())) and s * to_car(f.calc_center_median()).x > 0]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        normal = Vector((s, 0, -SLOPE))
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(s * SIDE, 0, 0), plane_no=to_blender(*normal))
    moved = 0
    for f in bm.faces:
        c = to_car(f.calc_center_median())
        if f.material_index == paint and zone(c):
            new = 1 if abs(c.x) - SLOPE * c.z <= SIDE else 0
            moved += new != f[part]
            f[part] = new
    print(f'faces moved between body and bonnet: {moved}')
    for i, o in enumerate(objs):
        copy = bm.copy()
        layer = copy.faces.layers.int['part']
        bmesh.ops.delete(copy, geom=[f for f in copy.faces if f[layer] != i], context='FACES')
        copy.faces.layers.int.remove(layer)
        copy.to_mesh(o.data)
        copy.free()
        o.data.update()
        o.data.set_sharp_from_angle(angle=0.7)
    bm.free()
    bpy.ops.wm.save_mainfile()


main()
