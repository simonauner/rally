"""
Irons the lumps out of a zone of the Kvarn 240's shell in kvarn240.blend by laying it onto the high-resolution
Meshy model the car was decimated from, and saves the file. Run once per zone, after sides.py; the .blend is the
source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/onto_reference.py -- <high-resolution model.blend> <zone>

The zones (ZONES): 'rear', the rounded edge where the rear wing turns into the deck and runs round the corner
along the top of the tail, above the waistline and the tail lamps; 'front', the front wings from the door to the
headlamps and over the wheel arch, with the bonnet's edge.

The converted mesh is too sparse for tight roundings like these, and no fitted surface followed them (their
sections change along them, and they turn corners). The high-resolution model has them. Its largest mesh is
placed on the car with REF_TO_CAR, found once by fitting it to the car's shell (iterative closest points with a
uniform scale; the median distance left is 0.6 mm). The zone's long edges are split, so the roundings can show,
and every vertex in it is moved onto the model's surface, fading in over a few centimetres from what must stay
put: the zone's edges, the lamps and the black under them, and the parts in the zone's 'fixed'.

This runs on the zone's parts joined, so the seams between them stay closed, and splits them again.
"""

import sys
from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# The high-resolution model's coordinates to the car's Blender coordinates (3x3 and translation).
REF_TO_CAR = np.array([[-0.000026, -2.373228, 0.000435, 0.000019],
                       [2.373228, -0.000026, -0.000436, 0.29891],
                       [0.000436, 0.000435, 2.373228, 0.141277]])
# Each zone: the parts moved (joined while moving), those sharing vertices with them that stay put, its box
# (|x| beyond, z between, y between) and the wheel arch it leaves alone: the axle (z, y) and the lip's radius.
ZONES = {
    # Above the waistline and the lamps, below the C-pillar.
    'rear': {'parts': ('body', 'body_bootlid'), 'fixed': ('body_bumper_rear', 'taillamp_L', 'taillamp_R', 'wing'),
             'box': (0.45, (-3.0, -1.65), (0.21, 0.37))},
    # From the door's seam forward, above the sill and below the windscreen's foot.
    'front': {'parts': ('body',), 'fixed': ('body_bumper_front', 'body_door_front_L', 'body_door_front_R', 'headlamp_L',
                                             'headlamp_R', 'grille'),
              'box': (0.55, (0.45, 2.0), (-0.27, 0.40)), 'arch': (1.0725, -0.2545, 0.365)},
}
FADE = 0.05
MAX_EDGE = 0.02  # edges in the zone longer than this are split before the move


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def reference(path, box):
    """The high-resolution model's surface round the zone, placed on the car."""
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
    tris = tris.reshape(-1, 3)
    # Only the faces near the zone (Blender X = x, -Y = z, Z = y), a little beyond the zone.
    x0, (z0, z1), (y0, y1) = box
    near = ((np.abs(co[:, 0]) > x0 - 0.1) & (-co[:, 1] > z0 - 0.1) & (-co[:, 1] < z1 + 0.1) & (co[:, 2] > y0 - 0.1)
            & (co[:, 2] < y1 + 0.1))
    tris = tris[near[tris].all(1)]
    tree = BVHTree.FromPolygons(co.tolist(), tris.tolist())
    # Loading appended the reference's objects to this file; drop them so they aren't saved with the car.
    meshes = {o.data for o in dst.objects if o and o.type == 'MESH'}
    for o in dst.objects:
        if o:
            bpy.data.objects.remove(o)
    for m in meshes:
        bpy.data.meshes.remove(m)
    return tree


def smooth(bm, paint, fixed, tree, box, arch):
    x0, (z0, z1), (y0, y1) = box

    def free(v):
        c = to_car(v.co)
        return (abs(c.x) > x0 and z0 < c.z < z1 and y0 < c.y < y1 and not v.is_boundary
                and (arch is None or (c.z - arch[0]) ** 2 + (c.y - arch[1]) ** 2 > arch[2] ** 2)
                and all(f.material_index == paint for f in v.link_faces) and fixed.find(v.co)[2] > 1e-4)

    for _ in range(2):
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
    moved = []
    for v in bm.verts:
        if pinned[v.index]:
            continue
        k = min(1.0, dist[v.index] / FADE)
        step = (tree.find_nearest(v.co)[0] - v.co) * (k * k * (3 - 2 * k))
        v.co += step
        moved.append(step.length)
    print(f'moved {len(moved)} vertices, median {np.median(moved) * 1000:.1f} mm, largest {max(moved) * 1000:.0f} mm')


def main():
    path, zone = sys.argv[sys.argv.index('--') + 1:][:2]
    zone = ZONES[zone]
    objs = [bpy.data.objects[n] for n in zone['parts']]
    mats = [m.name for m in objs[0].data.materials]
    assert all([m.name for m in o.data.materials] == mats for o in objs), 'the parts must share the palette order'
    assert all(o.matrix_world.is_identity for o in objs), 'the shell parts keep the car origin'
    fixed = KDTree(sum(len(bpy.data.objects[n].data.vertices) for n in zone['fixed']))
    i = 0
    for n in zone['fixed']:
        o = bpy.data.objects[n]
        for v in o.data.vertices:
            fixed.insert(o.matrix_world @ v.co, i)
            i += 1
    fixed.balance()
    tree = reference(path, zone['box'])
    bm = bmesh.new()
    part = bm.faces.layers.int.new('part')
    for i, o in enumerate(objs):
        n = len(bm.faces)
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[n:]:
            f[part] = i
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # weld the seam, so both sides move alike
    smooth(bm, mats.index('paint'), fixed, tree, zone['box'], zone.get('arch'))
    for i, o in enumerate(objs):
        copy = bm.copy()
        layer = copy.faces.layers.int['part']
        bmesh.ops.delete(copy, geom=[f for f in copy.faces if f[layer] != i], context='FACES')
        copy.faces.layers.int.remove(layer)
        copy.to_mesh(o.data)
        copy.free()
        o.data.update()
        o.data.set_sharp_from_angle(angle=0.7)
    bm.free()
    bpy.ops.outliner.orphans_purge(do_recursive=True)  # the reference's materials and images
    bpy.ops.wm.save_mainfile()


main()
