"""
Merges the smallest triangles of a car's panels (the 'body' parts) into their neighbours, and saves the file. Run
once per car, after its panels are rebuilt and blender/hidden.py has run; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/crumbs.py [-- <tolerance in mm>]

The cuts that fit a rebuilt panel into the shell (blender/patch.py) split the triangles beside it into crumbs,
and a converted mesh has crumbs of its own: on the Hoshi four in ten of the panels' triangles were under 1 cm2,
together a fiftieth of their area. Each one's shortest edge is collapsed, one end onto the other, where that moves
nothing by more than the tolerance (1 mm unless given):

- the corner that goes was no further than that from the triangles that take its place, and none of them turns by
  more than 45 degrees;
- a corner on a seam only goes along the seam, and no further than that from the seam's new line;
- a corner on a colour's edge or on an edge sharper than SHARP stays.

blender/reduce.py thins whole paint panels by Blender's own decimation and one tolerance for the panel; that gives
up on a shell where one collapse in a thousand is bad, and it leaves seams and other colours alone.
"""

import math
import sys

import bmesh
import bpy
from mathutils.geometry import closest_point_on_tri, intersect_point_line

TOL = float(sys.argv[sys.argv.index('--') + 1]) / 1000 if '--' in sys.argv else 0.001
SMALL = 1e-4  # m2
SHARP = math.radians(60)
PANELS = [o for o in bpy.data.collections['Export'].objects if o.type == 'MESH' and o.name.startswith('body')]


def onto(v, u, edge, locked):
    """Whether the corner v may be collapsed onto u along their edge."""
    if v in locked:
        return False
    if v.is_boundary:  # only along the seam, and near the line its neighbours on the seam then make
        seam = [e for e in v.link_edges if e.is_boundary]
        if not edge.is_boundary or len(seam) != 2:
            return False
        w = next(e for e in seam if e is not edge).other_vert(v)
        near, share = intersect_point_line(v.co, w.co, u.co)
        if not 0 <= share <= 1 or (near - v.co).length > TOL:
            return False
    kept = [f for f in v.link_faces if u not in f.verts]
    new = [[u.co if x is v else x.co for x in f.verts] for f in kept]
    for f, (a, b, c) in zip(kept, new):
        normal = (b - a).cross(c - a)
        if normal.length < 1e-12 or normal.normalized().dot(f.normal) < math.cos(math.radians(45)):
            return False
    return not new or min((closest_point_on_tri(v.co, *t) - v.co).length for t in new) <= TOL


before = after = 0
for o in PANELS:
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    n0 = len(bm.faces)
    for _ in range(8):  # a collapse makes new crumbs of some neighbours; a few rounds get them too
        bm.normal_update()
        locked = {v for v in bm.verts if len({f.material_index for f in v.link_faces}) > 1}
        locked.update(v for e in bm.edges if e.is_manifold and e.calc_face_angle() > SHARP for v in e.verts)
        merged = 0
        for f in sorted((f for f in bm.faces if f.calc_area() < SMALL), key=lambda f: f.calc_area()):
            if not f.is_valid:
                continue
            for e in sorted(f.edges, key=lambda e: e.calc_length()):
                a, b = e.verts
                pair = (a, b) if onto(a, b, e, locked) else (b, a) if onto(b, a, e, locked) else None
                if pair:
                    bmesh.ops.weld_verts(bm, targetmap={pair[0]: pair[1]})
                    bm.normal_update()
                    merged += 1
                    break
        if not merged:
            break
    for v in [v for v in bm.verts if not v.link_faces]:
        bm.verts.remove(v)
    print(f'{o.name}: {n0} -> {len(bm.faces)} triangles')
    before, after = before + n0, after + len(bm.faces)
    bm.to_mesh(o.data)
    bm.free()
print(f'body parts: {before} -> {after} triangles')
bpy.ops.wm.save_mainfile()
