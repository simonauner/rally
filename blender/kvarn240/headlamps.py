"""
Stands the rear edge of the Kvarn 240's corner lights upright in kvarn240.blend, and saves the file. Run once;
the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/headlamps.py

convert.py ends the corner lights, which wrap round the front corners, at a fixed |x|. The wing's corner there
recedes towards the top, so their edge on the side leaned back. Here the lights are cut off upright at REAR_Z
instead (and the cut closed), and the black under them behind the cut is painted, cut along the same line.
"""

import bmesh
import bpy
from mathutils import Vector

REAR_Z = 1.73  # where the lights' wrap reaches at their bottom, now its end all the way up
ZONE_Y = (-0.06, 0.21)  # the lights' height, with a margin
ZONE_Z = 1.45  # ahead of the wheel arch


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def plane():
    return {'plane_co': Vector((0, -REAR_Z, 0)), 'plane_no': Vector((0, -1, 0))}  # facing forward (car z)


def cut_light(obj):
    m = obj.matrix_world
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(m)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    bmesh.ops.bisect_plane(bm, geom=geom, clear_inner=True, **plane())
    open_edges = [e for e in bm.edges if e.is_boundary]
    caps = bmesh.ops.holes_fill(bm, edges=open_edges, sides=0)['faces']
    for f in caps:
        f.material_index = next(g.material_index for e in f.edges for g in e.link_faces if g is not f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.transform(m.inverted())
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f'{obj.name}: {len(caps)} caps')


def paint_behind(body):
    mats = [m.name for m in body.data.materials]
    black, paint = mats.index('black'), mats.index('paint')
    bm = bmesh.new()
    bm.from_mesh(body.data)

    def zone(c):
        return abs(c.x) > 0.6 and ZONE_Y[0] < c.y < ZONE_Y[1] and ZONE_Z < c.z < REAR_Z + 0.05

    faces = [f for f in bm.faces if zone(to_car(f.calc_center_median()))]
    geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
    bmesh.ops.bisect_plane(bm, geom=geom, **plane())
    painted = 0
    for f in bm.faces:
        c = to_car(f.calc_center_median())
        if f.material_index == black and zone(c) and c.z < REAR_Z:
            f.material_index = paint
            painted += 1
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    print(f'body: painted {painted} faces behind the lights')


def main():
    for name in ('headlamp_L', 'headlamp_R'):
        cut_light(bpy.data.objects[name])
    paint_behind(bpy.data.objects['body'])
    bpy.ops.wm.save_mainfile()


main()
