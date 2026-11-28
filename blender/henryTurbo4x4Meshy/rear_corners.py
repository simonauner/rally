"""
Straightens the seams round the rear corners of henryTurbo4x4.blend and irons the lumps out of the corners
between the rear wings and the tail lamps, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/rear_corners.py
    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/bumpers.py -- rear

The second run puts the faces this hands over to the bumper onto the bumper's surface.

Seams: convert.py chose the rear bumper's and boot lid's faces by rules on the uncut triangles where its cuts
didn't reach, so the bumper ends in a zigzag in front of the arch, and the boot lid reaches in jagged tongues
onto the car's sides. Here the body, bumper and boot lid are joined into one mesh, cut along straight lines
(the bumper's top at BUMPER_TOP, the boot lid's sides at BOOT_X), and the faces near the seams are dealt out
again by which side of the lines they lie on.

Corners: the side tucks in towards the top while the tail stays upright, so no single profile sweeps it (as
in bumpers.py). A surface is lofted through plan outlines measured at a few heights, and the corners' vertices
are moved onto it, fading out over a few centimetres towards the bumper, the lamps and the edges of the zone.
This runs on the joined mesh, so the seams between the body and the boot lid stay closed. Then the parts are
split apart again.
"""

from collections import deque

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

PARTS = ('body', 'body_bumper_rear', 'body_bootlid')
BUMPER_TOP = -0.035  # y of the bumper's top edge, as along the tail
BOOT_X = 0.62  # half width of the boot lid, as along the deck
BOOT_Y, BOOT_Z = 0.148, -1.912  # its bottom edge on the tail and its front edge on the deck
SPOILER_Y = 0.30  # above this the boot lid's spoiler reaches further out, and keeps its faces

# The corner's plan outlines (|x|, z) at a few heights, from the middle of the tail round to the side.
LEVELS = {
    -0.035: [(0, -2.525), (0.5, -2.512), (0.65, -2.495), (0.72, -2.47), (0.77, -2.42), (0.795, -2.35), (0.805, -2.2),
             (0.81, -2.0)],
    0.0: [(0, -2.50), (0.5, -2.505), (0.65, -2.49), (0.72, -2.465), (0.77, -2.41), (0.795, -2.32), (0.80, -2.2),
          (0.803, -2.0)],
    0.1: [(0, -2.495), (0.5, -2.495), (0.65, -2.48), (0.71, -2.45), (0.755, -2.40), (0.775, -2.32), (0.785, -2.2),
          (0.795, -2.0)],
    0.2: [(0, -2.50), (0.5, -2.50), (0.62, -2.48), (0.68, -2.45), (0.715, -2.40), (0.745, -2.30), (0.758, -2.2),
          (0.77, -2.05)],
    0.3: [(0, -2.505), (0.5, -2.50), (0.6, -2.485), (0.65, -2.46), (0.68, -2.42), (0.695, -2.30), (0.70, -2.1)],
}
CORNER = (0.45, -2.15, -0.035, 0.30)  # the zone: |x| beyond, z behind, y between
FADE = 0.06


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def to_blender(x, y, z):
    return Vector((x, -z, y))


def chaikin(p, n=3):
    p = np.array(p, float)
    for _ in range(n):
        q = [p[0]]
        for a, b in zip(p, p[1:]):
            q += [0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b]
        p = np.array(q + [p[-1]])
    return p


def resample(p, n):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    t = np.linspace(0, d[-1], n)
    return np.stack([np.interp(t, d, p[:, i]) for i in range(p.shape[1])], 1)


# --- Seams ---------------------------------------------------------------------------------------------------


def bumper_zone(c):
    return abs(c.x) > 0.55 and -2.35 < c.z < -1.85 and -0.2 < c.y < 0.1


def boot_zone(c):
    return abs(c.x) > 0.5 and c.z < -1.85 and 0.12 < c.y < SPOILER_Y


def seams(bm, part, black):
    for n, d, zone in [((0, 1, 0), BUMPER_TOP, bumper_zone), ((1, 0, 0), BOOT_X, boot_zone), ((-1, 0, 0), BOOT_X, boot_zone)]:
        faces = [f for f in bm.faces if zone(to_car(f.calc_center_median()))]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(Vector(n) * d)), plane_no=to_blender(*n))
    for f in bm.faces:
        c = to_car(f.calc_center_median())
        if f.material_index != black and bumper_zone(c) and f[part] in (0, 1):
            f[part] = 1 if c.y < BUMPER_TOP else 0
        elif boot_zone(c) and f[part] in (0, 2):
            f[part] = 2 if abs(c.x) < BOOT_X and c.y > BOOT_Y and c.z < BOOT_Z else 0


# --- Corners -------------------------------------------------------------------------------------------------


def loft():
    """The corners' surface, both sides, through the plan outlines rounded off and lofted smoothly upwards."""
    plans = []
    for y, plan in sorted(LEVELS.items()):
        p = resample(chaikin(plan), 120)
        plans.append(np.c_[p[:, 0], np.full(len(p), y), p[:, 1]])
    # Reach a little below and above the outer levels, so vertices at the zone's edges find the surface.
    plans = [plans[0] - [0, 0.03, 0]] + plans + [plans[-1] + [0, 0.05, 0]]
    grid = np.stack([chaikin(np.array([p[i] for p in plans])) for i in range(120)])  # columns, rows, xyz
    verts, faces = [], []
    for side in (1, -1):
        base = len(verts)
        verts += [to_blender(side * x, y, z) for col in grid for x, y, z in col]
        rows = grid.shape[1]
        faces += [(base + i * rows + j, base + (i + 1) * rows + j, base + (i + 1) * rows + j + 1, base + i * rows + j + 1)
                  for i in range(len(grid) - 1) for j in range(rows - 1)]
    return BVHTree.FromPolygons(verts, faces)


def corners(bm, part, paint):
    tree = loft()
    x0, z0, y0, y1 = CORNER

    def free(v):
        c = to_car(v.co)
        faces = v.link_faces
        return (abs(c.x) > x0 and c.z < z0 and y0 < c.y < y1 and not v.is_boundary
                and all(f.material_index == paint and f[part] != 1 for f in faces))

    pinned = [not free(v) for v in bm.verts]
    bm.verts.index_update()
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
    moved = 0.0
    for v in bm.verts:
        if pinned[v.index]:
            continue
        t = min(1.0, dist[v.index] / FADE)
        target = tree.find_nearest(v.co)[0]
        step = (target - v.co) * (t * t * (3 - 2 * t))
        v.co += step
        moved = max(moved, step.length)
    return moved


def main():
    objs = [bpy.data.objects[n] for n in PARTS]
    mats = [m.name for m in objs[0].data.materials]
    assert all([m.name for m in o.data.materials] == mats for o in objs), 'the parts must share the palette order'
    assert all(o.matrix_world.is_identity for o in objs), 'the shell parts keep the car origin'
    bm = bmesh.new()
    part = bm.faces.layers.int.new('part')
    for i, o in enumerate(objs):
        n = len(bm.faces)
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[n:]:
            f[part] = i
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # weld the seams, so the cuts run across them
    seams(bm, part, mats.index('black'))
    moved = corners(bm, part, mats.index('paint'))
    print(f'largest move in the corners {moved * 1000:.0f} mm')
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
    bpy.ops.wm.save_mainfile()


main()
