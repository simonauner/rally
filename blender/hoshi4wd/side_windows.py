"""
Recolours the Hoshi 2.0 4WD's side windows along the opening in the body, and saves the file. Run once; the .blend is
the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/side_windows.py

convert.py coloured the side glass by a four-sided zone with a straight top, so the glass ran up onto the A-pillar
and the roof's edge and past the quarter window's rear point. OUTLINE is the opening's edge, read off an orthographic
side render: up the A-pillar in an arc, along under the roof and down to the quarter window's point on the belt line.
The faces facing sideways are cut along it and along a line FRAME outside it, then coloured: glass inside (the
B-post black), the frame black, paint outside where convert.py had put glass or frame.
"""

import bmesh
import bpy
from mathutils import Vector

# convert.py runs a whole conversion on import, so its zone is repeated here to find the faces it coloured.
BELT, SIDE_TOP, FRAME = 0.42, 0.745, 0.025
FRONT_GLASS = ((0.22, 0.415), (-0.02, 0.73))
REAR_GLASS = ((-1.27, 0.47), (-1.0, 0.72))
B_POST = (-0.62, -0.585)

# (z, y) round the opening, from the front of the belt line.
OUTLINE = [(0.2225, 0.4125), (0.2075, 0.525), (0.05, 0.6525), (-0.1, 0.6975), (-0.325, 0.72), (-0.565, 0.7305),
           (-0.85, 0.705), (-1.0, 0.66), (-1.12, 0.6), (-1.21, 0.54), (-1.2475, 0.48), (-0.565, 0.438)]
SIDE = 0.4  # faces with |normal x| above this face sideways


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def ahead(c, line):
    """As convert.py: > 0 ahead of the line through the two (z, y) points."""
    (z0, y0), (z1, y1) = line
    return (c[2] - z0) * (y1 - y0) - (c[1] - y0) * (z1 - z0)


def old_zone(c):
    m = FRAME
    return BELT - m < c[1] < SIDE_TOP + m and ahead(c, FRONT_GLASS) < m and ahead(c, REAR_GLASS) > -m


def segments(points):
    return list(zip(points, points[1:] + points[:1]))


def inside(z, y):
    n = False
    for (z0, y0), (z1, y1) in segments(OUTLINE):
        if (y0 > y) != (y1 > y) and z < z0 + (y - y0) * (z1 - z0) / (y1 - y0):
            n = not n
    return n


def distance(z, y):
    best = 1e9
    for a, b in segments(OUTLINE):
        a, b, p = Vector(a), Vector(b), Vector((z, y))
        t = max(0.0, min(1.0, (p - a).dot(b - a) / (b - a).length_squared))
        best = min(best, (p - a - (b - a) * t).length)
    return best


def outward(a, b):
    """The outline's outward normal along a -> b in (z, y): it runs clockwise seen with z to the right."""
    d = (Vector(b) - Vector(a)).normalized()
    n = Vector((d.y, -d.x))
    mid = (Vector(a) + Vector(b)) / 2 + n * 0.001
    return n if not inside(mid.x, mid.y) else -n


def cut(bm):
    for a, b in segments(OUTLINE):
        n = outward(a, b)
        for off in (0.0, FRAME):
            a2, b2 = Vector(a) + n * off, Vector(b) + n * off
            lo, hi = Vector((min(a2.x, b2.x), min(a2.y, b2.y))), Vector((max(a2.x, b2.x), max(a2.y, b2.y)))
            faces = []
            for f in bm.faces:
                c = to_car(f.calc_center_median())
                if abs(f.normal.x) > SIDE and lo.x - 0.03 < c.z < hi.x + 0.03 and lo.y - 0.03 < c.y < hi.y + 0.03:
                    faces.append(f)
            if not faces:
                continue
            geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
            p0, p1 = Vector((0, -a2.x, a2.y)), Vector((0, -b2.x, b2.y))  # Blender (X, Y, Z) = car (x, -z, y)
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=p0, plane_no=(p1 - p0).cross(Vector((1, 0, 0))).normalized())


for name in ('body', 'body_door_L', 'body_door_R'):
    obj = bpy.data.objects[name]
    assert obj.matrix_world.is_identity, name
    slots = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    cut(bm)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    counts = {}
    for f in bm.faces:
        if abs(f.normal.x) <= SIDE:
            continue
        c = to_car(f.calc_center_median())
        if inside(c.z, c.y):
            mat = 'black' if B_POST[0] < c.z < B_POST[1] else 'glass'
        elif distance(c.z, c.y) < FRAME:
            mat = 'black'
        elif old_zone(c) and slots[f.material_index] in ('glass', 'black'):
            mat = 'paint'
        else:
            continue
        f.material_index = slots.index(mat)
        counts[mat] = counts.get(mat, 0) + 1
    bm.to_mesh(obj.data)
    bm.free()
    print(f'{name}: {counts}')
bpy.ops.wm.save_mainfile()
