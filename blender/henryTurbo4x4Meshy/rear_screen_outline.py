"""
Squares off the rear screen's outline in henryTurbo4x4.blend and saves the file. Run once; the .blend is the source
after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/rear_screen_outline.py

As screen_outline.py does for the windscreen: the glass's top and bottom edges ran at constant heights while the
body curves round towards the C pillars, so from behind both edges bowed. Here the faces round the rear screen are
cut along planes (the sides out to where the boot lid's shoulders run into the C pillars, a top that is level as
seen from behind and above, and a bottom at the boot lid, where the slope flattens out) and coloured glass inside
them and paint outside.
"""

import math

import bmesh
import bpy
from mathutils import Vector

SIDE_K, SIDE_D = 0.48, 0.80  # the sides: |x| + SIDE_K y = SIDE_D, just inside where the surface turns into the C pillars
PITCH = math.radians(25)  # the top and bottom edges are level seen from this far above the back
# y cos(PITCH) + z sin(PITCH) of the edges: the top at the old edge's middle, the bottom below the boot lid's front
# edge all across, so the glass runs down to it
TOP, BOTTOM = 0.042, -0.46
BOOT_Z = -1.912  # the boot lid's front edge (rear_corners.py): no glass behind it, on the wings beside the lid
SIDEWAYS = 0.5  # outside the screen's sides, faces pointing more than this sideways belong to the side windows


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def to_blender(x, y, z):
    return Vector((x, -z, y))


def zone(c):
    return abs(c.x) < 0.75 and -2.2 < c.z < -1.15 and 0.3 < c.y < 0.75


def planes():
    """The half-spaces n · p <= d (car coordinates) the screen lies in."""
    up = Vector((0, math.cos(PITCH), math.sin(PITCH)))
    return [((1, SIDE_K, 0), SIDE_D), ((-1, SIDE_K, 0), SIDE_D), (tuple(up), TOP), (tuple(-up), -BOTTOM), ((0, 0, -1), -BOOT_Z)]


def main():
    body = bpy.data.objects['body']
    assert body.matrix_world.is_identity, 'the body keeps the car origin'
    mats = [m.name for m in body.data.materials]
    glass, paint = mats.index('glass'), mats.index('paint')
    bm = bmesh.new()
    bm.from_mesh(body.data)
    hs = [(Vector(n), d) for n, d in planes()]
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
