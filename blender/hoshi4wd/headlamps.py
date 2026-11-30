"""
Moves the Hoshi 2.0 4WD's inner headlamps onto their pockets in the body, and saves the file. Run once; the .blend is
the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/headlamps.py

convert.py's oval for the inner lamps (HEAD_INNER) sat up and in from the pocket, so the lamp ran over the paint at the
top and left a crescent of paint in the pocket at the bottom. INNER is the pocket's lens, read off an orthographic front
render. The body's front faces are cut along it, the faces inside become the inner half of the headlight units again
(lifted 5 mm along their own normals, as convert.py's lamp_unit), the body under them black, and what the old oval
coloured outside it paint.
"""

import math

import bmesh
import bpy
from mathutils import Vector

OLD = (0.40, 0.145, 0.075, 0.075)  # convert.py's HEAD_INNER: (|x|, y) centre and half axes
INNER = (0.426, 0.126, 0.083, 0.077)
SPLIT_X = 0.55  # between the inner and outer lamp
FRONT = 1.55  # convert.py: the lamps are ahead of this z
N = 24  # segments round the oval
LIFT = 0.005


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def in_oval(ax, y, o, grow=0.0):
    return ((ax - o[0]) / (o[2] + grow)) ** 2 + ((y - o[1]) / (o[3] + grow)) ** 2 < 1


def front(f):
    c = to_car(f.calc_center_median())
    return c.z > FRONT and -f.normal.y > 0.3, c  # Blender -Y is the car's forward


body = bpy.data.objects['body']
assert body.matrix_world.is_identity
slots = [m.name for m in body.data.materials]
bm = bmesh.new()
bm.from_mesh(body.data)
for s in (1, -1):
    pts = [(s * (INNER[0] + INNER[2] * math.cos(2 * math.pi * i / N)), INNER[1] + INNER[3] * math.sin(2 * math.pi * i / N))
           for i in range(N)]
    for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]):
        faces = []
        for f in bm.faces:
            ok, c = front(f)
            if ok and min(x0, x1) - 0.02 < c.x < max(x0, x1) + 0.02 and min(y0, y1) - 0.02 < c.y < max(y0, y1) + 0.02:
                faces.append(f)
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        a, b = Vector((x0, 0, y0)), Vector((x1, 0, y1))  # Blender (X, Y, Z) = car (x, -z, y)
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=a, plane_no=(b - a).cross(Vector((0, 1, 0))).normalized())
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])

lamp = {'L': [], 'R': []}
for f in bm.faces:
    ok, c = front(f)
    if not ok or abs(c.x) > SPLIT_X:
        continue
    if in_oval(abs(c.x), c.y, INNER):
        lamp['L' if c.x > 0 else 'R'].append(f)
        f.material_index = slots.index('black')
    elif in_oval(abs(c.x), c.y, OLD, 0.01) and slots[f.material_index] in ('black', 'lamp'):
        f.material_index = slots.index('paint')

for side, faces in lamp.items():
    obj = bpy.data.objects[f'headlight_{side}']
    mw, inv = obj.matrix_world, obj.matrix_world.inverted()
    out = bmesh.new()
    out.from_mesh(obj.data)
    # Drop the old inner lamp and keep the outer one.
    bmesh.ops.delete(out, geom=[f for f in out.faces if abs((mw @ f.calc_center_median()).x) < SPLIT_X], context='FACES')
    new = bmesh.new()
    verts = {}
    for f in faces:
        vs = []
        for v in f.verts:
            if v not in verts:
                verts[v] = new.verts.new(v.co)
            vs.append(verts[v])
        g = new.faces.new(vs)
        g.material_index = slots.index('lamp')
        g.smooth = f.smooth
    new.normal_update()
    for v in new.verts:
        v.co = inv @ (v.co + v.normal * LIFT)
    mesh = bpy.data.meshes.new('inner')
    new.to_mesh(mesh)
    new.free()
    out.from_mesh(mesh)  # appends the new inner lamp to the outer one
    bpy.data.meshes.remove(mesh)
    out.to_mesh(obj.data)
    out.free()
    print(f'headlight_{side}: inner lamp {len(faces)} faces')

bm.to_mesh(body.data)
bm.free()
bpy.ops.wm.save_mainfile()
