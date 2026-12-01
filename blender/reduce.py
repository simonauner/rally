"""
Thins out the paint of a converted car's parts to as few triangles as keep them within TOL of their shape, and
saves the file. Run once per car, after its lamps, windows and other colour fields are final and before
blender/slivers.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/reduce.py [-- <tolerance in mm> [colour [part ...]]]

The parts named after the colour are left as they are (a grille whose black shows between its slats).

An AI-generated mesh spends as many triangles on a flat door as on a headlamp. Only the paint is decimated: every
vertex on a face of another colour (lamps, grilles, glass, trim) and on an open edge (the seams between panels) is
locked, so details and colour edges keep their mesh, and so is every edge sharper than SHARP (the door handles'
recesses). Softer edges are not locked: Meshy's lumps make most of them noise, and the decimation keeps the real
creases among them by itself. The ratio is found per panel by bisection, measuring the
largest distance between the old and new surfaces both ways: on a small panel with most of its vertices locked a
percentile hides a collapsed crease. A crease with no colour of its own
(the Hoshi's fuel flap) fades at the tolerance. Where one place gives way by more than the tolerance at any ratio
(a triangle without width left between two patches, which collapses first whatever is locked), no ratio would do
for the whole part: that place is left out of the measure and the rest is thinned.

The faces blender/patch.py has laid in are locked too. With a colour, that colour is thinned instead of the paint:
the black of an underbody, the arches' insides and a grille's mesh, whose shape hardly shows and can take a
tolerance of centimetres, a rim's gold, a lamp's lens. Its sharp edges are then not locked: a grille's mesh is
nothing but sharp edges. What lies right under a loose part is locked, though: the black a lamp leaves when it falls
off is only LIFT under the lamp, and thinned by more than that it shows through the lens as specks.
"""

import math
import sys

import bmesh
import bpy
from mathutils.bvhtree import BVHTree

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
TOL = float(ARGS[0]) / 1000 if ARGS else 0.003
COLOUR = ARGS[1] if len(ARGS) > 1 else 'paint'
STEPS = 7  # bisection steps: the ratio to within 1 %
SHARP = math.radians(60)
LIFT = 0.008  # a lamp is lifted 5 mm off the body
NEAR = 0.01  # round a place that gives way at any ratio, the distances are not measured


def tree(me, matrix=None):
    bm = bmesh.new()
    bm.from_mesh(me)
    if matrix:
        bm.transform(matrix)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    return t


def error(old, old_tree, me, skip=()):
    """The largest distance between the old and the new surface, both ways, but for the places `skip`."""
    t = tree(me)
    a = [t.find_nearest(v.co)[3] for v in old.vertices if not any((v.co - p).length < NEAR for p in skip)]
    b = [old_tree.find_nearest(v.co)[3] for v in me.vertices if not any((v.co - p).length < NEAR for p in skip)]
    return max(a + b)


def covered(obj, parts):
    """The vertices of obj within LIFT of one of the loose parts."""
    trees = [tree(o.data, o.matrix_world) for o in parts if o != obj and not o.name.startswith('body')]
    world = obj.matrix_world
    return {v.index for v in obj.data.vertices if any(t.find_nearest(world @ v.co, LIFT)[0] for t in trees)}


def decimate(obj, ratio, under):
    paint = {i for i, s in enumerate(obj.material_slots) if s.material and s.material.name == COLOUR}
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    lock = under | {v.index for f in bm.faces if f.material_index not in paint for v in f.verts}
    lock.update(v.index for e in bm.edges if not e.is_manifold
                or (COLOUR == 'paint' and e.calc_face_angle() > SHARP) for v in e.verts)
    patch = bm.faces.layers.int.get('patch')  # blender/patch.py's patches are as few triangles as they need be
    if patch:
        lock.update(v.index for f in bm.faces if f[patch] for v in f.verts)
    bm.free()
    group = obj.vertex_groups.new(name='lock')
    group.add(list(lock), 1.0, 'REPLACE')
    mod = obj.modifiers.new('decimate', 'DECIMATE')
    mod.ratio = ratio
    mod.vertex_group = group.name
    mod.invert_vertex_group = True
    mod.vertex_group_factor = 1000
    mod.use_collapse_triangulate = True
    # Not modifier_apply: on a loose part, whose origin is not the car's, it gives a mesh in another place.
    thinned = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    obj.modifiers.remove(mod)
    obj.vertex_groups.remove(group)
    obj.data = thinned


before = after = 0
parts = [o for o in bpy.data.collections['Export'].objects if o.type == 'MESH']
for obj in [o for o in parts if o.name not in ARGS[2:]
            and any(s.material and s.material.name == COLOUR for s in o.material_slots)]:
    old = obj.data
    old_tree = tree(old)
    under = covered(obj, parts) if COLOUR != 'paint' and obj.name.startswith('body') else set()
    skip = []
    for _ in range(2):
        lo, hi, best = 0.0, 1.0, None
        for _ in range(STEPS):
            mid = (lo + hi) / 2
            obj.data = old.copy()
            decimate(obj, mid, under)
            e = error(old, old_tree, obj.data, skip)
            if e <= TOL:
                hi, best = mid, (obj.data, e)
            else:
                lo = mid
        if best:
            break
        # No ratio keeps within the tolerance: some place gives way at the lightest thinning, locked or not (a
        # triangle without width between two patches collapses first). Such places are left out of the measure.
        obj.data = old.copy()
        decimate(obj, 0.995, under)
        t = tree(obj.data)
        skip = [v.co.copy() for v in old.vertices if t.find_nearest(v.co)[3] > TOL]
        skip += [v.co.copy() for v in obj.data.vertices if old_tree.find_nearest(v.co)[3] > TOL]
        if not skip:
            break
        print(f'{obj.name}: {len(skip)} points give way at the lightest thinning and are not measured')
    obj.data = best[0] if best else old
    n0, n1 = len(old.polygons), len(obj.data.polygons)
    before, after = before + n0, after + n1
    print(f'{obj.name}: {n0} -> {n1} triangles, ratio {hi:.2f}, all within {(best[1] if best else 0) * 1000:.1f} mm')
print(f'{COLOUR}: the parts with it {before} -> {after} triangles')
bpy.ops.wm.save_mainfile()
