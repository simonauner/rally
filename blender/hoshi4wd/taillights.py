"""
Rebuilds the Hoshi 2.0 4WD's tail lamps along the outline of their pocket in the body, and saves the file. Run once;
the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/taillights.py

convert.py coloured the lamps by a box on the rear face, so the amber ended in a ragged edge where the pocket turns
round the corner and the rest of the pocket stayed paint. The outline is a lens: its top edge falls from the rear face
to a point on the side, its bottom edge follows the pocket's floor round the corner and only rises into the point at
the end. Each edge is a polyline of (z, y) points, cut as one plane per segment. The faces inside become the new lamp
units (lifted 5 mm along their own normals, as convert.py's lamp_unit) and the body under them black.
"""

import bmesh
import bpy
from mathutils import Vector

INNER_X = 0.33  # the lamps' inner edge, next to the plate
TIP = (-1.97, 0.29)  # (z, y) of the point on the side
TOP = [(-2.3, 0.376), (-2.2, 0.376), TIP]
BOTTOM = [(-2.3, 0.205), (-2.06, 0.205), (-2.0, 0.235), TIP]
AMBER_X = 0.656  # the blinker from here out, as in convert.py
LIFT = 0.005
WALL = 0.7  # faces turned further up or down than this are the pocket's floor and ceiling, not the lens


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def edge_y(edge, z):
    for (z0, y0), (z1, y1) in zip(edge, edge[1:]):
        if z <= z1:
            return y0 + (y1 - y0) * max(0.0, (z - z0) / (z1 - z0))
    return edge[-1][1]


def near(c):
    return abs(c.x) > INNER_X - 0.02 and c.z < TIP[0] + 0.05 and BOTTOM[0][1] - 0.03 < c.y < TOP[0][1] + 0.03


def inside(c):
    return abs(c.x) > INNER_X and c.z < TIP[0] and edge_y(BOTTOM, c.z) < c.y < edge_y(TOP, c.z)


body = bpy.data.objects['body']
assert body.matrix_world.is_identity
slots = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)
for edge in (TOP, BOTTOM):
    for (z0, y0), (z1, y1) in zip(edge, edge[1:]):
        # Each segment cuts only the faces over its own stretch of z; Blender's (X, Y, Z) is the car's (x, -z, y).
        faces = [f for f in bm.faces if near(c := to_car(f.calc_center_median())) and z0 - 0.01 < c.z < z1 + 0.01]
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        a, b = Vector((0, -z0, y0)), Vector((0, -z1, y1))
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=a, plane_no=(b - a).cross(Vector((1, 0, 0))).normalized())
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])

lamp = {'L': [], 'R': []}
for f in bm.faces:
    c = to_car(f.calc_center_median())
    if not near(c):
        continue
    facing = max(f.normal.y, f.normal.x * (1 if c.x > 0 else -1))  # towards the back or the side
    if inside(c) and (facing > 0.5 or abs(f.normal.z) < WALL):
        lamp['L' if c.x > 0 else 'R'].append(f)
    elif slots[f.material_index] in ('black', 'amber', 'tail'):
        f.material_index = slots.index('paint')

for side, faces in lamp.items():
    obj = bpy.data.objects[f'taillight_{side}']
    inv = obj.matrix_world.inverted()
    out = bmesh.new()
    verts = {}
    for f in faces:
        vs = []
        for v in f.verts:
            if v not in verts:
                verts[v] = out.verts.new(v.co)
            vs.append(verts[v])
        g = out.faces.new(vs)
        g.material_index = slots.index('amber' if abs(to_car(f.calc_center_median()).x) > AMBER_X else 'tail')
        g.smooth = f.smooth
        f.material_index = slots.index('black')
    out.normal_update()  # the lamp's own normals: the body's would bend the lift towards the pocket's walls
    for v in out.verts:
        v.co = inv @ (v.co + v.normal * LIFT)
    out.to_mesh(obj.data)
    out.free()
    print(f'taillight_{side}: {len(faces)} faces')

bm.to_mesh(body.data)
bm.free()
bpy.ops.wm.save_mainfile()
