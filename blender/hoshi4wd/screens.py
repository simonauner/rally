"""
Redraws the Hoshi 2.0 4WD's windscreen, the cowl under it and the rear screen along their outlines, and saves the
file. Run once, before blender/reduce.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/screens.py

convert.py coloured them by straight zones, so the cowl and the windscreen's base ran straight across while the
bonnet's rear edge is curved, and the rear screen stopped short of the hatch's rounded opening. Seen from above
(x, z): the windscreen runs down to the bonnet's edge (BONNET) with a narrow black strip for the cowl, narrowing towards
the corners (the band convert.py painted black lower on the screen is glass); the rear screen fills the hatch's
opening, its sides along a line drawn on a render. Its outline is cut closely (1 mm slack): a colour edge zigzags
where triangles near it are coloured by their centres.
"""

import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402

BONNET = [(-0.71, 0.507), (-0.625, 0.5875), (-0.375, 0.67), (0.0, 0.705), (0.375, 0.67), (0.625, 0.5875),
          (0.71, 0.507)]  # the bonnet's rear edge, read off a top render


def cowl_depth(x):
    return 0.02 + 0.05 * (1 - (x / 0.77) ** 2)


BASE = [(x, z - cowl_depth(x)) for x, z in BONNET]  # the windscreen's base
COWL = BONNET + BASE[::-1]
WINDSCREEN = BASE + [(0.56, -0.1), (-0.56, -0.1)]  # to the roof, between the A-pillars as convert.py had them
# (|x|, z) of the rear screen's side, projected onto the mesh from a line drawn on a render, round to its rear edge.
REAR_SIDE = [(0.53, -0.9875), (0.548, -1.0), (0.562, -1.176), (0.57, -1.398), (0.578, -1.605), (0.585, -1.78),
             (0.56, -1.9), (0.5, -1.97), (0.42, -2.0)]
REAR = REAR_SIDE + [(-x, z) for x, z in REAR_SIDE[::-1]]

# convert.py's zones, to find the faces it coloured.
COWL_Z, COWL_Y, COWL_X = (0.45, 0.6), 0.36, 0.72
SCREEN_Z, SCREEN_Y, SCREEN_SIDE = (-0.1, 0.6), (0.42, 0.78), (0.5, 0.93)
BACKLIGHT_Z, BACKLIGHT_Y, BACKLIGHT_SIDE = (-2.0, -0.98), (0.47, 0.785), (0.23, 0.68)


def old_front(c):
    ax = abs(c.x)
    return ((COWL_Z[0] < c.z < COWL_Z[1] and c.y > COWL_Y and ax < COWL_X)
            or (SCREEN_Z[0] < c.z < SCREEN_Z[1] and SCREEN_Y[0] < c.y < SCREEN_Y[1] and ax + SCREEN_SIDE[0] * c.y < SCREEN_SIDE[1]))


def old_rear(c):
    return (BACKLIGHT_Z[0] < c.z < BACKLIGHT_Z[1] and BACKLIGHT_Y[0] < c.y < BACKLIGHT_Y[1]
            and abs(c.x) + BACKLIGHT_SIDE[0] * c.y < BACKLIGHT_SIDE[1])


def front_pick(f, c):
    return c.y > COWL_Y and abs(f.normal.x) < 0.4 and c.z > -0.2  # not the side windows' faces


def rear_pick(f, c):
    return c.y > BACKLIGHT_Y[0] and f.normal.z > 0.2 and c.z < -0.9  # facing up (Blender Z is the car's y)


def colour(f, c, slots):
    q = (c.x, c.z)
    if front_pick(f, c):
        if inside(COWL, q):
            return 'black'
        if inside(WINDSCREEN, q) and f.normal.z > 0.3:
            return 'glass'
        if old_front(c) and slots[f.material_index] in ('glass', 'black'):
            return 'paint'
    if rear_pick(f, c):
        if inside(REAR, q):
            return 'glass'
        if old_rear(c) and slots[f.material_index] == 'glass':
            return 'paint'
    return None


for name in ('body', 'body_bootlid'):
    obj = bpy.data.objects[name]
    assert obj.matrix_world.is_identity
    slots = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for poly in (COWL, WINDSCREEN):
        cut(bm, poly, 'top', front_pick)
    cut(bm, REAR, 'top', rear_pick, slack=0.001)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    counts = {}
    for f in bm.faces:
        mat = colour(f, to_car(f.calc_center_median()), slots)
        if mat:
            f.material_index = slots.index(mat)
            counts[mat] = counts.get(mat, 0) + 1
    bm.to_mesh(obj.data)
    bm.free()
    print(f'{name}: {counts}')
bpy.ops.wm.save_mainfile()
