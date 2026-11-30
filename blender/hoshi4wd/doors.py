"""
Redraws the Hoshi 2.0 4WD's doors along their outline, and saves the file. Run once, before blender/reduce.py; the
.blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/doors.py

convert.py cut the doors out as a box: from the shut line on the front wing to the B-post, from the sill up to the
roof's edge. DOOR is the door's outline seen from the side, (z, y): its front edge at the A-pillar's foot, its top
along the A-pillar's moulding and the roof's edge (the window frame is the door's), its bottom on the crease above
the sill. Each door is merged back into the body, the sideways faces are cut along the outline and those inside
become the door again.
"""

import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402

DOOR = [(0.45, -0.18), (0.45, 0.40), (0.275, 0.5175), (0.05, 0.645), (-0.175, 0.7275), (-0.55, 0.747), (-0.6, 0.75),
        (-0.6, -0.18)]
SIDE_X, SIDE_N = 0.3, 0.35  # a door face is this far out and faces sideways this much
BELT = 0.4  # below it the door's faces only need to face outwards: at its front it turns in towards the wing


body = bpy.data.objects['body']
for s, name in ((1, 'L'), (-1, 'R')):
    door = bpy.data.objects[f'body_door_{name}']
    assert body.matrix_world.is_identity and door.matrix_world.is_identity
    assert [m.name for m in door.data.materials] == [m.name for m in body.data.materials]
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.from_mesh(door.data)  # appended: the door's seam vertices lie on the body's
    side = [v for v in bm.verts if v.co.x * s > SIDE_X]
    bmesh.ops.remove_doubles(bm, verts=side, dist=1e-5)

    def pick(f, c):
        out = f.normal.x * s
        return c.x * s > SIDE_X and (out > SIDE_N or (c.y < BELT and out > 0))

    cut(bm, DOOR, 'side', pick)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.faces.ensure_lookup_table()
    is_door = [pick(f, c := to_car(f.calc_center_median())) and inside(DOOR, (c.z, c.y)) for f in bm.faces]
    part = bm.copy()
    part.faces.ensure_lookup_table()
    bmesh.ops.delete(part, geom=[f for f, d in zip(part.faces, is_door) if not d], context='FACES')
    bmesh.ops.delete(bm, geom=[f for f, d in zip(bm.faces, is_door) if d], context='FACES')
    for b in (bm, part):
        bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS')
    print(f'body_door_{name}: {len(door.data.polygons)} -> {len(part.faces)} faces')
    part.to_mesh(door.data)
    bm.to_mesh(body.data)
    part.free()
    bm.free()
bpy.ops.wm.save_mainfile()
