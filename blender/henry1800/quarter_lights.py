"""
Rebuilds the Henry 1800's front doors' quarter-lights (the small fixed windows between the A-pillar and the door's
window) with their divider bars, and saves the file. Run once, after pillar_strips.py; the .blend is the source after
that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/quarter_lights.py

The AI-generated quarter-lights had a hole in their lower front corner, a torn frame strip along the pillar and a
crumpled divider. Each is cut out of the door (and of the body, which had a flake on the divider) in side view,
(z, y), from the pillar's rear edge (pillar_strips.py's REAR) back to behind the divider, and filled again as the
door's, as pillar_strips.py fills the pillars: glass in the plane of the door's window, fitted to the glass behind
the divider, and the divider as a black bar standing out of it.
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

REAR = [(0.437, 0.44), (0.388, 0.493), (0.338, 0.547), (0.289, 0.602), (0.239, 0.659), (0.059, 0.807)]  # the pillar
BELT = 0.441  # the zone's bottom: the top of the door's paint
BAR = (0.126, 0.154)  # the divider's top face, z
BAR_BASE = (0.122, 0.158)  # where its sides meet the glass
BAR_OUT = 0.006  # how far it stands out of the glass
BACK = 0.095  # the zone's back, behind the old divider's crumples
GLASS_FIT = ((-0.05, 0.085), (0.47, 0.72))  # where the window behind is sampled, z and y
OUT, IN = 0.05, 0.02  # faces this far out of the glass's plane, or in, belong to the quarter-light
STEP_Z, STEP_Y = 0.012, 0.02  # the grid's spacing


def z_of(y):
    return float(np.interp(y, [p[1] for p in REAR], [p[0] for p in REAR]))


def y_of(z):
    return float(np.interp(z, [p[0] for p in REAR[::-1]], [p[1] for p in REAR[::-1]]))


TOP = y_of(BACK)
POLY = [(z_of(BELT), BELT), (BACK, BELT), (BACK, TOP)] + [(z_of(y), y) for y in np.linspace(TOP, BELT, 10)[1:-1]]


def rebuild(door_name, s):
    """s is the side: 1 for the left (x > 0), -1 for the right."""
    door, body = bpy.data.objects[door_name], bpy.data.objects['body']
    assert door.matrix_world.is_identity and body.matrix_world.is_identity
    mats = [m.name for m in door.data.materials]
    GLASS, BLACK = mats.index('glass'), mats.index('black')
    meshes = {}
    for obj in (door, body):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bm.faces.ensure_lookup_table()
        meshes[obj.name] = bm
    tree = BVHTree.FromBMesh(meshes[door_name])

    pts = []
    for z in np.arange(*GLASS_FIT[0], 0.01):
        for y in np.arange(*GLASS_FIT[1], 0.01):
            hit, no, i, _ = tree.ray_cast(Vector((2.0 * s, -z, y)), Vector((-s, 0, 0)), 3.0)
            if hit is not None and meshes[door_name].faces[i].material_index == GLASS and no.x * s > 0.5:
                pts.append((hit.x * s, y, z))
    p = np.array(pts)

    def terms(y, z):
        y, z = np.atleast_1d(y), np.atleast_1d(z)
        return np.stack([np.ones_like(y), y, y * y, z], 1)

    keep = np.ones(len(p), bool)
    for _ in range(3):
        coef, *_ = np.linalg.lstsq(terms(p[keep, 1], p[keep, 2]), p[keep, 0], rcond=None)
        r = terms(p[:, 1], p[:, 2]) @ coef - p[:, 0]
        keep = np.abs(r) < max(0.002, 2.5 * np.std(r[keep]))
    print(f'{door_name}: glass fit on {keep.sum()} of {len(p)} samples, rms {np.sqrt(np.mean(r[keep] ** 2)) * 1000:.1f} mm')

    def glass(z, y):
        return float((terms(y, z) @ coef)[0])

    def width(z, y):
        return glass(z, y) + (BAR_OUT if BAR[0] <= z <= BAR[1] else 0.0)

    def near(f, c):
        d = c.x * s - glass(c.z, c.y) if c.x * s > 0.3 else -1.0
        return -IN < d < OUT

    gone = 0
    for bm in meshes.values():
        cut(bm, POLY, 'side', near, slack=1e-6)
        faces = [f for f in bm.faces if near(f, c := to_car(f.calc_center_median())) and inside(POLY, (c.z, c.y))]
        gone += len(faces)
        bmesh.ops.delete(bm, geom=faces, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')

    segs = list(zip(POLY, POLY[1:] + POLY[:1]))
    lengths = np.cumsum([0] + [np.hypot(q[0] - p0[0], q[1] - p0[1]) for p0, q in segs])

    def along(q):
        best = None
        for k, (p0, p1) in enumerate(segs):
            p0, p1, q2 = np.array(p0), np.array(p1), np.array(q)
            t = np.clip(np.dot(q2 - p0, p1 - p0) / np.dot(p1 - p0, p1 - p0), 0, 1)
            d = np.linalg.norm(p0 + t * (p1 - p0) - q2)
            if best is None or d < best[0]:
                best = (d, lengths[k] + t * np.linalg.norm(p1 - p0))
        return best

    # The hole's edge from both parts; the door's own vertices are used, the body's (the pillar's edge) get a twin
    # in the door. Of the vertices at one place, the door's, else the outermost.
    bm = meshes[door_name]
    rim = []
    for name, part in meshes.items():
        for v in part.verts:
            c = to_car(v.co)
            if v.is_boundary and c.x * s > 0.3 and -IN < c.x * s - glass(c.z, c.y) < OUT:
                d, t = along((c.z, c.y))
                if d < 1e-4:
                    rim.append((t, name == door_name, abs(v.co.x), v))
    for k, (z, y) in enumerate(POLY):
        if all(abs(r[0] - lengths[k]) > 1e-3 for r in rim):
            rim.append((lengths[k], True, 0.0, bm.verts.new(Vector((s * width(z, y), -z, y)))))
    rim.sort(key=lambda r: r[0])
    kept = []
    for r in rim:
        if kept and r[0] - kept[-1][0] < 0.0015:
            if (r[1], r[2]) > (kept[-1][1], kept[-1][2]):
                kept[-1] = r
        else:
            kept.append(r)
    verts = [v if mine else bm.verts.new(v.co) for _, mine, _, v in kept]

    # The grid, with columns on the divider's edges so its faces and sides come out straight.
    zs = [z for z in np.arange(BACK + STEP_Z, z_of(BELT), STEP_Z)
          if not BAR_BASE[0] - STEP_Z / 2 < z < BAR_BASE[1] + STEP_Z / 2]  # clear of the bar, or its sides zigzag
    zs = sorted(zs + list(BAR) + list(BAR_BASE))
    grid, bar_cols = [], {}
    for z in zs:
        col = []
        for y in np.arange(BELT + STEP_Y / 2, y_of(z) - STEP_Y / 4, STEP_Y / 2 if z in BAR + BAR_BASE else STEP_Y):
            if along((z, y))[0] > 0.004:
                col.append(len(verts) + len(grid))
                grid.append((z, y))
        bar_cols[z] = col
    edges = [(a, b) for z in BAR + BAR_BASE for a, b in zip(bar_cols[z], bar_cols[z][1:])]
    flat = [Vector((-v.co.y, v.co.z)) for v in verts] + [Vector(q) for q in grid]
    out_verts, _, out_faces, orig, *_ = delaunay_2d_cdt(flat, edges, [list(range(len(verts)))], 1, 1e-6)
    new = []
    for k, q in enumerate(out_verts):
        src = [i for i in orig[k] if i < len(verts)]
        new.append(verts[src[0]] if src else bm.verts.new(Vector((s * width(q.x, q.y), -q.x, q.y))))
    made = 0
    for tri in out_faces:
        vs = [new[i] for i in tri]
        if len(set(vs)) < 3 or bm.faces.get(vs):
            continue
        f = bm.faces.new(vs)
        c = to_car(f.calc_center_median())
        f.material_index = BLACK if BAR_BASE[0] < c.z < BAR_BASE[1] else GLASS
        f.smooth = False
        f.normal_update()
        if f.normal.x * s < 0:
            f.normal_flip()
        made += 1
    print(f'{door_name}: {gone} faces deleted, {made} new, {len(verts)} round the edge')
    for name, part in meshes.items():
        part.to_mesh(bpy.data.objects[name].data)
        part.free()
        bpy.data.objects[name].data.update()


rebuild('body_door_L', 1)
rebuild('body_door_R', -1)
bpy.ops.wm.save_mainfile()
