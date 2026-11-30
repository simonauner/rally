"""
Thins out the paint of a converted car's panels (the 'body' parts) to as few triangles as keep them within TOL of
their shape, and saves the file. Run once per car, after its lamps, windows and other colour fields are final and
before blender/slivers.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/reduce.py [-- <tolerance in mm>]

An AI-generated mesh spends as many triangles on a flat door as on a headlamp. Only the paint is decimated: every
vertex on a face of another colour (lamps, grilles, glass, trim) and on an open edge (the seams between panels) is
locked, so details and colour edges keep their mesh, and so is every edge sharper than SHARP (the door handles'
recesses). Softer edges are not locked: Meshy's lumps make most of them noise, and the decimation keeps the real
creases among them by itself. The ratio is found per panel by bisection, measuring the
largest distance between the old and new surfaces both ways: on a small panel with most of its vertices locked a
percentile hides a collapsed crease. A crease with no colour of its own
(the Hoshi's fuel flap) fades at the tolerance.
"""

import math
import sys

import bmesh
import bpy
from mathutils.bvhtree import BVHTree

TOL = float(sys.argv[sys.argv.index('--') + 1]) / 1000 if '--' in sys.argv else 0.003
STEPS = 7  # bisection steps: the ratio to within 1 %
SHARP = math.radians(60)


def tree(me):
    bm = bmesh.new()
    bm.from_mesh(me)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def error(old, old_tree, me):
    t = tree(me)
    a = [t.find_nearest(v.co)[3] for v in old.vertices]
    b = [old_tree.find_nearest(v.co)[3] for v in me.vertices]
    return max(a + b)


def decimate(obj, ratio):
    paint = {i for i, s in enumerate(obj.material_slots) if s.material and s.material.name == 'paint'}
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    lock = {v.index for f in bm.faces if f.material_index not in paint for v in f.verts}
    lock.update(v.index for e in bm.edges if not e.is_manifold or e.calc_face_angle() > SHARP for v in e.verts)
    bm.free()
    group = obj.vertex_groups.new(name='lock')
    group.add(list(lock), 1.0, 'REPLACE')
    mod = obj.modifiers.new('decimate', 'DECIMATE')
    mod.ratio = ratio
    mod.vertex_group = group.name
    mod.invert_vertex_group = True
    mod.vertex_group_factor = 1000
    mod.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    obj.vertex_groups.remove(obj.vertex_groups['lock'])


before = after = 0
for obj in [o for o in bpy.data.collections['Export'].objects if o.type == 'MESH' and o.name.startswith('body')]:
    old = obj.data
    old_tree = tree(old)
    lo, hi, best = 0.0, 1.0, None
    for _ in range(STEPS):
        mid = (lo + hi) / 2
        obj.data = old.copy()
        decimate(obj, mid)
        e = error(old, old_tree, obj.data)
        if e <= TOL:
            hi, best = mid, (obj.data, e)
        else:
            lo = mid
    obj.data = best[0] if best else old
    n0, n1 = len(old.polygons), len(obj.data.polygons)
    before, after = before + n0, after + n1
    print(f'{obj.name}: {n0} -> {n1} triangles, ratio {hi:.2f}, all within {(best[1] if best else 0) * 1000:.1f} mm')
print(f'body parts: {before} -> {after} triangles')
bpy.ops.wm.save_mainfile()
