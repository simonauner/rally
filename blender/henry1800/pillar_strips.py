"""
Rebuilds the Henry 1800's A-pillars between their feet and the roof's edge, and saves the file. Run once, after
pillar_feet.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/pillar_strips.py

The AI-generated pillars were crumpled strips, torn through to the inside, with the doors' window frames standing
out of them as fins. Each is cut out of the body and the door in side view, (z, y), between its two edges, and
filled again as the body's: a grid triangulated together with the hole's edge, on a designed surface. The edges are
the lines drawn on renders (pillars.py's, and pillar_feet.py's near the foot); their width |x| is sampled from the
side along them and fitted with a quadratic in the height. The surface runs straight across between the edges, with
a slight crown outwards. Seen from the side a pillar is single-valued, as the door corners in pillar_feet.py are.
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

# The edges in side view, (z, y), from the foot up: the feet's lines below, pillars.py's above.
FRONT = [(0.56, 0.46), (0.50, 0.514), (0.44, 0.57), (0.37, 0.635), (0.128, 0.838)]
REAR = [(0.437, 0.44), (0.388, 0.493), (0.338, 0.547), (0.289, 0.602), (0.239, 0.659), (0.059, 0.807)]
LOW, HIGH = 0.465, 0.80  # the zone in height: above the healed feet, below the roof's edge (pillar_tops.py)
CROWN = 0.004  # how far the middle of the strip stands out of the straight line between its edges
OUT, IN = 0.05, 0.025  # faces this far out of the surface, or in, belong to the pillar: further in are its inside
STEP_Z, STEP_Y = 0.012, 0.02  # the grid's spacing


def z_of(line, y):
    return float(np.interp(y, [p[1] for p in line], [p[0] for p in line]))


def rebuild(door_name, s):
    """s is the side: 1 for the left (x > 0), -1 for the right."""
    body, door = bpy.data.objects['body'], bpy.data.objects[door_name]
    assert body.matrix_world.is_identity and door.matrix_world.is_identity
    paint = [m.name for m in body.data.materials].index('paint')
    meshes = {}
    for obj in (body, door):
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        meshes[obj.name] = bm
    both = bmesh.new()
    for obj in (body, door):
        both.from_mesh(obj.data)
    tree = BVHTree.FromBMesh(both)

    def side_x(z, y):
        hit = tree.ray_cast(Vector((2.0 * s, -z, y)), Vector((-s, 0, 0)), 3.0)[0]
        return None if hit is None else hit.x * s

    # The edges' widths: sampled a little inside the band, carried out to the edges, fitted with quadratics.
    ys = np.arange(LOW, HIGH + 0.01, 0.01)
    edge_x = []
    for u in (0.1, 0.9):
        pts = [(y, side_x(z_of(FRONT, y) + u * (z_of(REAR, y) - z_of(FRONT, y)), y)) for y in ys]
        pts = np.array([p for p in pts if p[1] is not None])
        keep = np.ones(len(pts), bool)
        for _ in range(3):
            coef = np.polyfit(pts[keep, 0], pts[keep, 1], 2)
            r = np.polyval(coef, pts[:, 0]) - pts[:, 1]
            keep = np.abs(r) < max(0.003, 2.5 * np.std(r[keep]))
        edge_x.append(coef)
    a, b = edge_x

    def width(z, y):
        zf, zr = z_of(FRONT, y), z_of(REAR, y)
        u = (z - zf) / (zr - zf)
        xa, xb = np.polyval(a, y), np.polyval(b, y)
        x0, x1 = xa + (xb - xa) * (0 - 0.1) / 0.8, xa + (xb - xa) * (1 - 0.1) / 0.8  # out to u = 0 and 1
        return float(x0 + (x1 - x0) * u + CROWN * 4 * u * (1 - u))

    print(f'{door_name[-1]} pillar: front edge |x| {width(z_of(FRONT, LOW), LOW):.3f} to '
          f'{width(z_of(FRONT, HIGH), HIGH):.3f}, rear {width(z_of(REAR, LOW), LOW):.3f} to '
          f'{width(z_of(REAR, HIGH), HIGH):.3f}')

    hs = np.linspace(LOW, HIGH, 12)
    poly = [(z_of(FRONT, y), y) for y in hs] + [(z_of(REAR, y), y) for y in hs[::-1]]

    def near(f, c):
        d = c.x * s - width(c.z, c.y) if c.x * s > 0.3 else -1.0
        return -IN < d < OUT

    gone = 0
    for bm in meshes.values():
        cut(bm, poly, 'side', near, slack=1e-6)
        faces = [f for f in bm.faces if near(f, c := to_car(f.calc_center_median())) and inside(poly, (c.z, c.y))]
        gone += len(faces)
        bmesh.ops.delete(bm, geom=faces, context='FACES')
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')

    segs = list(zip(poly, poly[1:] + poly[:1]))
    lengths = np.cumsum([0] + [np.hypot(q[0] - p[0], q[1] - p[1]) for p, q in segs])

    def along(q):
        best = None
        for k, (p0, p1) in enumerate(segs):
            p0, p1, q2 = np.array(p0), np.array(p1), np.array(q)
            t = np.clip(np.dot(q2 - p0, p1 - p0) / np.dot(p1 - p0, p1 - p0), 0, 1)
            d = np.linalg.norm(p0 + t * (p1 - p0) - q2)
            if best is None or d < best[0]:
                best = (d, lengths[k] + t * np.linalg.norm(p1 - p0))
        return best

    # The hole's edge, from both parts: only vertices a ray from the side meets first, and of those at one place the
    # body's, else the outermost. A door's vertex gets a twin in the body, which the new faces use.
    bm = meshes['body']
    rim = []
    for name, part in meshes.items():
        for v in part.verts:
            c = to_car(v.co)
            if v.is_boundary and c.x * s > 0.3 and abs(c.x * s - width(c.z, c.y)) < OUT:
                d, t = along((c.z, c.y))
                first = side_x(c.z, c.y)
                if d < 1e-4 and (first is None or abs(v.co.x) > first - 0.002):
                    rim.append((t, name == 'body', abs(v.co.x), v))
    for k, (z, y) in enumerate(poly):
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

    grid = []
    for y in np.arange(LOW + STEP_Y, HIGH - STEP_Y / 2, STEP_Y):
        for z in np.arange(z_of(REAR, y) + STEP_Z, z_of(FRONT, y) - STEP_Z / 2, STEP_Z):
            if along((z, y))[0] > STEP_Z / 2:
                grid.append((z, y))
    flat = [Vector((-v.co.y, v.co.z)) for v in verts] + [Vector(q) for q in grid]
    out_verts, _, out_faces, orig, *_ = delaunay_2d_cdt(flat, [], [list(range(len(verts)))], 1, 1e-6)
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
        f.material_index = paint
        f.smooth = True
        f.normal_update()
        if f.normal.x * s < 0:
            f.normal_flip()
        made += 1
    print(f'{door_name[-1]} pillar: {gone} faces deleted, {made} new, {len(verts)} round the edge')
    for name, part in meshes.items():
        part.to_mesh(bpy.data.objects[name].data)
        part.free()
        bpy.data.objects[name].data.update()
    both.free()


rebuild('body_door_L', 1)
rebuild('body_door_R', -1)
bpy.ops.wm.save_mainfile()
