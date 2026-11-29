"""
Squares off the windscreen's and the rear screen's outlines in soraTurbo.blend and saves the file. Run once; the
.blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/screen_outline.py

As blender/henryTurbo4x4Meshy/screen_outline.py does: convert.py bounded both screens' glass by constant heights,
and the body curves back towards the pillars, so seen from in front and from behind the top and bottom edges
bowed. Here the faces round each screen are cut along planes (the sides as convert.py left them, and a top and a
bottom that are level seen from in front or behind and above, at the old edges' middles) and coloured glass
inside them and paint outside.
"""

import math

import bmesh
import bpy
from mathutils import Vector

PITCH = math.radians(25)  # the top and bottom edges are level seen from this far above the front or back
SIDEWAYS = 0.5  # outside a screen's sides, faces pointing more than this sideways belong to the side windows
# Per screen: the sides |x| + k y = d (convert.py's SCREEN_SIDE and BACKLIGHT_SIDE), the sign of z in the edges'
# y cos(PITCH) + sign z sin(PITCH), their top and bottom, and the zone of faces recoloured.
SCREENS = [
    ((0.523, 0.92), -1, 0.73, 0.13, lambda c: abs(c.x) < 0.75 and -0.25 < c.z < 0.9 and 0.4 < c.y < 0.9),
    ((0.424, 0.895), 1, 0.18, -0.225, lambda c: abs(c.x) < 0.75 and -1.9 < c.z < -1.15 and 0.5 < c.y < 0.9),
]


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def to_blender(x, y, z):
    return Vector((x, -z, y))


def main():
    body = bpy.data.objects['body']
    assert body.matrix_world.is_identity, 'the body keeps the car origin'
    mats = [m.name for m in body.data.materials]
    glass, paint = mats.index('glass'), mats.index('paint')
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for (k, side), sign, top, bottom, zone in SCREENS:
        up = Vector((0, math.cos(PITCH), sign * math.sin(PITCH)))
        hs = [(Vector((1, k, 0)), side), (Vector((-1, k, 0)), side), (up, top), (-up, -bottom)]
        for n, d in hs:
            faces = [f for f in bm.faces if zone(to_car(f.calc_center_median())) and f.material_index in (glass, paint)]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(n * (d / n.length_squared))),
                                   plane_no=to_blender(*n))
        changed = 0
        for f in bm.faces:
            c = to_car(f.calc_center_median())
            if f.material_index not in (glass, paint) or not zone(c):
                continue
            between_sides = all(n.dot(c) <= d for n, d in hs[:2])
            if not between_sides and abs(to_car(f.normal).x) > SIDEWAYS:
                continue
            new = glass if between_sides and all(n.dot(c) <= d for n, d in hs[2:]) else paint
            changed += new != f.material_index
            f.material_index = new
        print(f'faces recoloured: {changed}')
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    bpy.ops.wm.save_mainfile()


main()
