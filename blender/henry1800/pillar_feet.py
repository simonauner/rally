"""
Heals the Henry 1800's A-pillars' feet and rebuilds the doors' upper front corners under them, and saves the file.
Run once, after windscreen.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/pillar_feet.py

The AI-generated mesh left the doors' shoulders there torn: holes through to the inside, spikes and folded flaps.
The shoulder is single-valued seen from the side, so as cowl.py does in plan, the zone is cut out of each door in
side view, (z, y), and filled again: a grid of points on a designed surface, triangulated together with the hole's
edge. The surface is |x| = F(y, z), fitted to the door's outside sampled from the side round the zone, dropping the
outliers. The zone's top follows the belt line drawn on renders of the foot and projected onto the mesh, from the
pillar's rear foot back; in front of the foot the zone reaches the door's seams with the body. Small loose islands
round the feet, in the body and the doors, are deleted first. Last, the lumps on the pillars' feet are pressed onto
the plane through the pillar's two edges drawn there.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402

FOOT = (0.437, 0.437)  # the pillar's rear foot, (z, y)
# The pillar's edges from its feet up, as drawn and projected, car (x, y, z) on the left.
PILLAR_FRONT = [(0.634, 0.46, 0.56), (0.616, 0.514, 0.5), (0.598, 0.57, 0.44), (0.578, 0.635, 0.37)]
PILLAR_REAR = [(0.682, 0.44, 0.437), (0.662, 0.493, 0.388), (0.641, 0.547, 0.338), (0.62, 0.602, 0.289)]
LUMP, REACH = 0.004, 0.025  # how far out of the plane a lump starts, and how far round the edges the zone reaches
BELT_BACK = (0.175, 0.451)  # the belt line further back
# The zone: its bottom and back, and its front and top in front of the foot, which are the door's seams with the body
# (as doors.py cut them).
BOTTOM, BACK, FRONT, UNDER = 0.325, 0.19, 0.615, 0.44
OUTSIDE = 0.62  # faces nearer the middle than this are the door's inside, which stays
FIT_Z, FIT_Y = (0.08, 0.65), (0.30, 0.455)  # where the door's outside is sampled
STEP_Z, STEP_Y = 0.02, 0.012  # the grid's spacing
ISLAND = 40  # loose islands with fewer faces than this round the feet are deleted


def belt(z):
    return FOOT[1] + (BELT_BACK[1] - FOOT[1]) * (FOOT[0] - z) / (FOOT[0] - BELT_BACK[0])


POLY = [(BACK, BOTTOM), (FRONT, BOTTOM), (FRONT, UNDER), (FOOT[0] + 0.013, UNDER), FOOT,
        ((FOOT[0] + BACK) / 2, belt((FOOT[0] + BACK) / 2)), (BACK, belt(BACK))]


def terms(y, z):
    y, z = np.atleast_1d(y), np.atleast_1d(z)
    return np.stack([np.ones_like(y), y, y * y, y ** 3, y ** 4, z, z * z, y * z, y * y * z], 1)


def rebuild(name, s):
    """s is the side: 1 for the left door (x > 0), -1 for the right."""
    door = bpy.data.objects[name]
    assert door.matrix_world.is_identity, name
    mats = [m.name for m in door.data.materials]
    PAINT = mats.index('paint')
    bm = bmesh.new()
    bm.from_mesh(door.data)
    bm.faces.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm)

    def outside_x(z, y):
        """Where a ray from outside first meets the door, and that face's index."""
        hit, no, i, _ = tree.ray_cast(Vector((2.0 * s, -z, y)), Vector((-s, 0, 0)), 3.0)
        return (None, None) if hit is None else (hit.x * s, i if no.x * s > 0.3 else None)

    pts = []
    for z in np.arange(*FIT_Z, 0.01):
        for y in np.arange(*FIT_Y, 0.01):
            x, i = outside_x(z, y)
            if i is not None and bm.faces[i].material_index == PAINT and not inside(POLY, (z, y)):
                pts.append((x, y, z))
    # The wing ahead of the door's front edge carries the same surface on: without it the fit sags towards the edge.
    wing = BVHTree.FromObject(bpy.data.objects['body'], bpy.context.evaluated_depsgraph_get())
    for z in np.arange(FRONT + 0.005, FRONT + 0.08, 0.01):
        for y in np.arange(BOTTOM, UNDER, 0.01):
            hit, no, _, _ = wing.ray_cast(Vector((2.0 * s, -z, y)), Vector((-s, 0, 0)), 3.0)
            if hit is not None and no.x * s > 0.3:
                pts.append((hit.x * s, y, z))
    p = np.array(pts)
    keep = np.ones(len(p), bool)
    for _ in range(4):
        coef, *_ = np.linalg.lstsq(terms(p[keep, 1], p[keep, 2]), p[keep, 0], rcond=None)
        r = terms(p[:, 1], p[:, 2]) @ coef - p[:, 0]
        keep = np.abs(r) < max(0.002, 2.5 * np.std(r[keep]))
    print(f'{name}: fit on {keep.sum()} of {len(p)} samples, rms {np.sqrt(np.mean(r[keep] ** 2)) * 1000:.1f} mm')

    def width(z, y):
        return float((terms(y, z) @ coef)[0])

    def on_outside(f, c):
        return c.x * s > OUTSIDE

    cut(bm, POLY, 'side', on_outside, slack=1e-6)
    gone = [f for f in bm.faces if on_outside(f, c := to_car(f.calc_center_median())) and inside(POLY, (c.z, c.y))]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')

    # The hole's edge: open vertices on the outline, in order round it; of those at one place, the outside one.
    segs = list(zip(POLY, POLY[1:] + POLY[:1]))
    lengths = np.cumsum([0] + [np.hypot(b[0] - a[0], b[1] - a[1]) for a, b in segs])

    def along(q):
        best = None
        for k, (a, b) in enumerate(segs):
            a, b, q2 = np.array(a), np.array(b), np.array(q)
            t = np.clip(np.dot(q2 - a, b - a) / np.dot(b - a, b - a), 0, 1)
            d = np.linalg.norm(a + t * (b - a) - q2)
            if best is None or d < best[0]:
                best = (d, lengths[k] + t * np.linalg.norm(b - a))
        return best

    rim = []
    for v in bm.verts:
        c = to_car(v.co)
        if v.is_boundary and c.x * s > OUTSIDE:
            d, t = along((c.z, c.y))
            if d < 1e-4:
                rim.append((t, v))
    for k, (z, y) in enumerate(POLY):
        if all(abs(t - lengths[k]) > 1e-3 for t, _ in rim):
            rim.append((lengths[k], bm.verts.new(Vector((s * width(z, y), -z, y)))))
    rim.sort(key=lambda r: r[0])
    # The door has inner skins open along the same outline: only the vertices a ray from outside meets first join,
    # and of those at one place the outermost.
    kept = []
    for t, v in rim:
        first = outside_x(-v.co.y, v.co.z)[0]
        if first is not None and abs(v.co.x) < first - 0.002:
            continue
        if kept and t - kept[-1][0] < 0.0015:
            if abs(v.co.x) > abs(kept[-1][1].co.x):
                kept[-1] = (t, v)
        else:
            kept.append((t, v))
    rim = [v for _, v in kept]

    grid = []
    for z in np.arange(BACK + STEP_Z, FRONT - STEP_Z / 2, STEP_Z):
        for y in np.arange(BOTTOM + STEP_Y, FIT_Y[1], STEP_Y):
            if inside(POLY, (z, y)) and along((z, y))[0] > STEP_Y / 2:
                grid.append((z, y))
    flat = [Vector((-v.co.y, v.co.z)) for v in rim] + [Vector(q) for q in grid]
    out_verts, _, out_faces, orig, *_ = delaunay_2d_cdt(flat, [], [list(range(len(rim)))], 1, 1e-6)
    new = []
    for k, q in enumerate(out_verts):
        src = [i for i in orig[k] if i < len(rim)]
        new.append(rim[src[0]] if src else bm.verts.new(Vector((s * width(q.x, q.y), -q.x, q.y))))
    made = 0
    for tri in out_faces:
        vs = [new[i] for i in tri]
        if len(set(vs)) < 3 or bm.faces.get(vs):
            continue
        f = bm.faces.new(vs)
        f.material_index = PAINT
        f.smooth = True
        f.normal_update()
        if f.normal.x * s < 0:
            f.normal_flip()
        made += 1
    print(f'{name}: {len(gone)} faces of the old corner deleted, {made} new, {len(rim)} round the edge')
    bm.to_mesh(door.data)
    bm.free()
    door.data.update()


def drop_islands(name):
    """Deletes the small loose islands round the pillars' feet: spikes and blobs the conversion left there."""
    obj = bpy.data.objects[name]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    seen, gone = set(), []
    for f in bm.faces:
        if f in seen:
            continue
        island, todo = [], [f]
        seen.add(f)
        while todo:
            g = todo.pop()
            island.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h not in seen:
                        seen.add(h)
                        todo.append(h)
        c = sum((to_car(g.calc_center_median()) for g in island), Vector()) / len(island)
        if len(island) < ISLAND and 0.5 < abs(c.x) < 0.8 and 0.38 < c.y < 0.62 and 0.38 < c.z < 0.7:
            gone += island
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    print(f'{name}: {len(gone)} faces of loose islands deleted')


def flatten_feet(names):
    """Presses the vertices standing out of the pillar's plane near its foot onto it, on both sides."""
    pts = np.array(PILLAR_FRONT + PILLAR_REAR)
    centre = pts.mean(0)
    normal = np.linalg.svd(pts - centre)[2][2]
    if normal[0] < 0:
        normal = -normal  # outwards, on the left
    up = np.array(PILLAR_FRONT[-1]) - np.array(PILLAR_FRONT[0])
    up -= normal * np.dot(up, normal)
    up /= np.linalg.norm(up)
    across = np.cross(normal, up)

    def flat(p):
        return np.dot(p - centre, across), np.dot(p - centre, up)

    quad = [flat(np.array(q)) for q in PILLAR_FRONT + PILLAR_REAR[::-1]]
    for name in names:
        obj = bpy.data.objects[name]
        me = obj.data
        n = 0
        for v in me.vertices:
            c = to_car(v.co)
            s = 1 if c.x > 0 else -1
            p = np.array((c.x * s, c.y, c.z))
            d = np.dot(p - centre, normal)
            a, b = flat(p)
            near = inside(quad, (a, b)) or min(np.hypot(a - qa, b - qb) for qa, qb in quad) < REACH
            if d > LUMP and near and b < flat(np.array(PILLAR_FRONT[2]))[1]:
                p -= normal * d
                v.co = Vector((p[0] * s, -p[2], p[1]))
                n += 1
        me.update()
        print(f'{name}: {n} vertices of lumps on the pillar feet pressed in')


for name in ('body', 'body_door_L', 'body_door_R'):
    drop_islands(name)
rebuild('body_door_L', 1)
rebuild('body_door_R', -1)
flatten_feet(('body', 'body_door_L', 'body_door_R'))
bpy.ops.wm.save_mainfile()
