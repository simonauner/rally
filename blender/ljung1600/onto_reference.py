"""
Irons the lumps out of the Ljung's painted panels below the belt line in ljung1600.blend by laying them onto the high-resolution Meshy
model the car was reduced from, and saves the file. Run once, after convert.py; then rebuild the kit car
(blender/ljung2000/kit.py) and export both.

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung1600/onto_reference.py -- <high-resolution model.blend>

The converted mesh's vertices already lie on the high-resolution surface (median 0.75 mm off), but its triangles are
too large for the roundings and cut straight across them. So the long edges of the painted panels below the belt line
are split, and their vertices are moved onto the high-resolution model's surface, fading in over a few
centimetres from what must stay put: the colour fields' edges, the holes' edges, the arch liners and the floor. The
greenhouse, the grille and the bumpers are left: there the model's fine details (window seals, slats, grooves) don't
line up with the colour fields measured on the coarse mesh, and laying the panels onto them crumples them. The roof
is left too: convert.py lays it on a smooth fit, and the model's roof has a sunroof and two stubs. The
high-resolution model is placed on the car with REF_TO_CAR, found once by fitting it to the shell (iterative closest
points with a uniform scale).

This runs on the shell's parts joined, so the seams between them stay closed, and splits them again.
"""

import sys
from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# The high-resolution model's coordinates to the car's Blender coordinates (3x3 and translation).
REF_TO_CAR = np.array([[-0.000057, -2.116879, 0.000137, 0.000033],
                       [2.116879, -0.000057, 0.000308, 0.243244],
                       [-0.000308, 0.000137, 2.116879, 0.200777]])
SHELL = ('body', 'body_door_L', 'body_door_R', 'body_bumper_front', 'body_bumper_rear', 'body_bootlid')
# Only below the belt line.
BELT = 0.35  # also clear of the wiper pivots at the hood's rear corners (y ≈ 0.365)
# The wheel arches (axle z, y) and the radius inside which the liners stay put; below FLOOR_Y the floor does.
ARCHES = [(0.939, -0.192), (-1.536, -0.206)]
ARCH_R = 0.37
FLOOR_Y = -0.27
FADE = 0.04
MAX_EDGE = 0.02  # edges longer than this are split before the move
SPLITS = 2
MAX_MOVE = 0.012  # a vertex the model is further from than this is left (another part of the model is nearest)


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def reference(path):
    """The high-resolution model's surface, placed on the car."""
    with bpy.data.libraries.load(path) as (src, dst):
        dst.objects = list(src.objects)
    ref = max((o for o in dst.objects if o and o.type == 'MESH'), key=lambda o: len(o.data.vertices))
    me = ref.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3) @ np.array(ref.matrix_world)[:3, :3].T + np.array(ref.matrix_world.translation)
    co = co @ REF_TO_CAR[:, :3].T + REF_TO_CAR[:, 3]
    tris = np.empty(len(me.polygons) * 3, dtype=np.int32)
    me.polygons.foreach_get('vertices', tris)
    tree = BVHTree.FromPolygons(co.tolist(), tris.reshape(-1, 3).tolist())
    # Loading appended the reference's objects to this file; drop them so they aren't saved with the car.
    meshes = {o.data for o in dst.objects if o and o.type == 'MESH'}
    for o in dst.objects:
        if o:
            bpy.data.objects.remove(o)
    for m in meshes:
        bpy.data.meshes.remove(m)
    return tree


def smooth(bm, mats, tree):
    paint = mats.index('paint')

    def free(v):
        c = to_car(v.co)
        return (FLOOR_Y < c.y < BELT and not v.is_boundary
                and all(f.material_index == paint for f in v.link_faces)
                and all((c.z - z) ** 2 + (c.y - y) ** 2 > ARCH_R ** 2 for z, y in ARCHES))

    for _ in range(SPLITS):
        long = [e for e in bm.edges if e.calc_length() > MAX_EDGE and all(free(v) for v in e.verts)]
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
    bm.verts.index_update()
    pinned = [not free(v) for v in bm.verts]
    dist = [0.0 if p else float('inf') for p in pinned]
    todo = deque(v for v in bm.verts if pinned[v.index])
    while todo:
        v = todo.popleft()
        for e in v.link_edges:
            u = e.other_vert(v)
            d = dist[v.index] + e.calc_length()
            if d < dist[u.index]:
                dist[u.index] = d
                todo.append(u)
    moved, far = [], 0
    for v in bm.verts:
        if pinned[v.index]:
            continue
        step = tree.find_nearest(v.co)[0] - v.co
        if step.length > MAX_MOVE:
            far += 1
            continue
        k = min(1.0, dist[v.index] / FADE)
        step *= k * k * (3 - 2 * k)
        v.co += step
        moved.append(step.length)
    print(f'moved {len(moved)} vertices, median {np.median(moved) * 1000:.1f} mm, largest {max(moved) * 1000:.1f} mm; '
          f'{far} left (model further than {MAX_MOVE * 1000:.0f} mm)')


def main():
    path = sys.argv[sys.argv.index('--') + 1]
    objs = [bpy.data.objects[n] for n in SHELL]
    mats = [m.name for m in objs[0].data.materials]
    assert all([m.name for m in o.data.materials] == mats for o in objs), 'the parts must share the palette order'
    assert all(o.matrix_world.is_identity for o in objs), 'the shell parts keep the car origin'
    tree = reference(path)
    bm = bmesh.new()
    part = bm.faces.layers.int.new('part')
    for i, o in enumerate(objs):
        n = len(bm.faces)
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[n:]:
            f[part] = i
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # weld the seams, so both sides move alike
    smooth(bm, mats, tree)
    for i, o in enumerate(objs):
        copy = bm.copy()
        layer = copy.faces.layers.int['part']
        bmesh.ops.delete(copy, geom=[f for f in copy.faces if f[layer] != i], context='FACES')
        copy.faces.layers.int.remove(layer)
        copy.to_mesh(o.data)
        copy.free()
        o.data.update()
        o.data.set_sharp_from_angle(angle=0.7)
        print(f'{o.name}: {len(o.data.polygons)} faces')
    bm.free()
    bpy.ops.outliner.orphans_purge(do_recursive=True)  # the reference's materials and images
    bpy.ops.wm.save_mainfile()


main()
