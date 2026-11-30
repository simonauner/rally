"""
Rebuilds the Henry 1800's tail lamps in three sections and fixes the black of the boot lid's spoiler, and saves the
file. Run once, after pillar_tops.py and before blender/reduce.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/taillights.py

convert.py coloured the lamps red by a box on the rear face, so the lamp's outer end, which wraps round the corner,
stayed paint. The lamp is now every face of its raised housing facing back or out, from the plate side to round the
corner, cut into three sections across its width: the reversing light inside, the brake light in the middle and the
indicator outside (amber, with the wrapped end). The faces become new lamp units, lifted 5 mm along their own
normals as convert.py's lamp_unit, and the body under them black.

The spoiler's black ran past its bar's outer ends and a little below it onto the boot lid; it is cut back to the
bar (|x| < SPOILER_X, y > SPOILER_Y) and the rest painted.
"""

import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import to_car  # noqa: E402

LAMP_X, LAMP_Y, LAMP_Z = (0.45, 0.80), (0.105, 0.23), -2.095  # its front end just round the corner, as drawn
SPLITS = (0.505, 0.61)  # |x| between reverse and brake, brake and indicator
SPOILER_Z, SPOILER_X, SPOILER_Y = -2.03, 0.585, 0.35
LIFT = 0.005


def from_car(x, y, z):
    return Vector((x, -z, y))


def palette():
    """Every body part gets the 'reverse' material, so the parts keep one palette order."""
    mat = bpy.data.materials.get('reverse') or bpy.data.materials.new('reverse')
    mat.diffuse_color = (0.95, 0.95, 0.95, 1)
    for o in bpy.data.collections['Export'].objects:
        if o.type == 'MESH' and (o.name.startswith('body') or o.name.startswith('taillight')):
            if 'reverse' not in [m.name for m in o.data.materials]:
                o.data.materials.append(mat)


def in_lamp(f, c):
    out = f.normal.x * (1 if c.x > 0 else -1)
    return (LAMP_X[0] < abs(c.x) < LAMP_X[1] and LAMP_Y[0] < c.y < LAMP_Y[1] and c.z < LAMP_Z
            and (f.normal.y > 0.3 or out > 0.3))  # Blender +Y is the car's backward


def section(c):
    ax = abs(c.x)
    return 'reverse' if ax < SPLITS[0] else 'tail' if ax < SPLITS[1] else 'amber'


palette()
body = bpy.data.objects['body']
assert body.matrix_world.is_identity
slots = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)

def near_lamp(f, c, m=0.03):
    """The lamp's faces and a margin m round them, any way they face: the cuts must reach past the lamp's edges."""
    return LAMP_X[0] - m < abs(c.x) < LAMP_X[1] and LAMP_Y[0] - m < c.y < LAMP_Y[1] + m and c.z < LAMP_Z + m


# Cut along the sections' splits and the lamp's top, bottom and front end, so its edges run straight round the corner.
PLANES = [(from_car(s * x, 0, 0), (1, 0, 0)) for x in SPLITS for s in (1, -1)]
PLANES += [(from_car(0, y, 0), (0, 0, 1)) for y in LAMP_Y] + [(from_car(0, 0, LAMP_Z), (0, 1, 0))]
for co, no in PLANES:
    faces = [f for f in bm.faces if near_lamp(f, to_car(f.calc_center_median()))]
    geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])

lamp = {'L': [], 'R': []}
for f in bm.faces:
    c = to_car(f.calc_center_median())
    if in_lamp(f, c):
        lamp['L' if c.x > 0 else 'R'].append(f)
    elif near_lamp(f, c, 0.08) and c.z > -2.2 and slots[f.material_index] == 'black':
        f.material_index = slots.index('paint')  # the old lamp's hole, round the corner past the new lamp's end
    elif c.z < SPOILER_Z and c.y > SPOILER_Y - 0.03 and slots[f.material_index] == 'black' \
            and not (abs(c.x) < SPOILER_X and c.y > SPOILER_Y):
        f.material_index = slots.index('paint')

for side, faces in lamp.items():
    obj = bpy.data.objects[f'taillight_{side}']
    inv = obj.matrix_world.inverted()
    unit_slots = [m.name for m in obj.data.materials]
    out = bmesh.new()
    verts = {}
    for f in faces:
        vs = []
        for v in f.verts:
            if v not in verts:
                verts[v] = out.verts.new(v.co)
            vs.append(verts[v])
        g = out.faces.new(vs)
        g.material_index = unit_slots.index(section(to_car(f.calc_center_median())))
        f.material_index = slots.index('black')
    out.normal_update()
    for v in out.verts:
        v.co = inv @ (v.co + v.normal * LIFT)
    out.to_mesh(obj.data)
    out.free()
    print(f'taillight_{side}: {len(faces)} faces')
bm.to_mesh(body.data)
bm.free()

lid = bpy.data.objects['body_bootlid']
lid_slots = [m.name for m in lid.data.materials]
n = 0
for p in lid.data.polygons:
    c = to_car(p.center)
    if lid_slots[p.material_index] == 'black' and not (abs(c.x) < SPOILER_X and c.y > SPOILER_Y):
        p.material_index = lid_slots.index('paint')
        n += 1
print(f'spoiler: {n} boot lid faces painted')
bpy.ops.wm.save_mainfile()
