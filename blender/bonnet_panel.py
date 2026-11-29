"""
Cuts the bonnet out of a car's shell as a panel of its own, 'body_bonnet', and saves the file. In the game every
'body_…' part dents on its own and gets its own outline, so the bonnet's shut lines show as on the doors and boot lid.
Run once per car; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/bonnet_panel.py -- kvarn240

The bonnet is the faces of 'body' that are not glass, in front of the cowl, inside the shut lines along the wings and
above its front edge over the lamps and grille. The body is first cut along those planes, so the seams come out
straight. Measured on each car's model, in car coordinates (x left, y up, z forward).
"""

import sys

import bmesh
import bpy
from mathutils import Vector

# Car: the cowl's z, the shut lines' |x|, the front edge's y in the middle and its drop per metre out to the sides.
BONNETS = {
    'kvarn240': (0.70, 0.72, 0.195, 0.0),
    'soraTurbo': (0.88, 0.70, 0.21, 0.0),
    'henryTurbo4x4': (0.88, 0.64, 0.138, 0.03),
    'ljung1600': (0.68, 0.66, 0.215, 0.0),
    'hoshi4wd': (0.6, 0.62, 0.24, 0.05),
}
MARGIN = 0.05  # how far round the bonnet the faces are cut, so faces straddling a plane are cut too


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def to_blender(v):
    return Vector((v.x, -v.z, v.y))


def planes(cowl, side, front, drop):
    """The half-spaces n · (|x|, y, z) <= d the bonnet lies in."""
    return [((0, 0, -1), -cowl), ((1, 0, 0), side), ((-drop, -1, 0), -front)]


def inside(c, hs, slack=0.0):
    p = Vector((abs(c.x), c.y, c.z))
    return all(Vector(n).dot(p) <= d + slack for n, d in hs)


def main():
    car = sys.argv[sys.argv.index('--') + 1]
    hs = planes(*BONNETS[car])
    body = bpy.data.objects['body']
    mw, inv = body.matrix_world, body.matrix_world.inverted()
    centre = lambda f: to_car(mw @ f.calc_center_median())  # noqa: E731
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for n, d in hs:
        n = Vector(n)
        n, d = n.normalized(), d / n.length  # the sloped front edge's normal is not unit length
        for s in ((1, -1) if n.x else (1,)):  # mirrored to the right side
            faces = [f for f in bm.faces if inside(centre(f), hs, MARGIN)]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            no = Vector((n.x * s, n.y, n.z))
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=inv @ to_blender(no * d), plane_no=(inv.to_3x3() @ to_blender(no)))
    mats = [m.name for m in body.data.materials]
    hits = {f.index for f in bm.faces if inside(centre(f), hs, 1e-5) and mats[f.material_index] != 'glass'}
    if not hits:
        raise RuntimeError('no bonnet faces')
    lid = bm.copy()
    bmesh.ops.delete(lid, geom=[f for f in lid.faces if f.index not in hits], context='FACES')
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in hits], context='FACES')
    bm.to_mesh(body.data)
    bm.free()
    mesh = bpy.data.meshes.new('body_bonnet')
    lid.to_mesh(mesh)
    lid.free()
    for m in body.data.materials:
        mesh.materials.append(m)
    part = bpy.data.objects.new('body_bonnet', mesh)
    part.matrix_world = mw
    bpy.data.collections['Export'].objects.link(part)
    print(f'body_bonnet: {len(mesh.polygons)} faces, body: {len(body.data.polygons)} faces')
    bpy.ops.wm.save_mainfile()


main()
