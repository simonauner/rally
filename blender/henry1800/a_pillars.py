"""
Rebuilds the outside of the Henry 1800's A-pillars in henry1800.blend as one smooth pillar each, and saves the file.
Run once, after drip_rails.py (which did the roof and the C-pillars); the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/a_pillars.py

The AI-generated pillar is several folded strips side by side (the windscreen's trim, the drip rail over a groove, the
door frame's edge), so moving its faces can't make a clean surface; the outside is built anew. In sections square to
the pillar the side glass's upper edge and the windscreen's outer edge are found, with each glass's normal there (the
panes are told apart by their normals: the windscreen's wrap faces forwards, the side windows sideways). Both edges
and normals are fitted as smooth functions along the pillar where both glasses flank it, and go on in straight lines
past that, down onto the door's top corner and up under the roof. In each section a cubic Bezier leaves the side
glass's edge in its plane and arrives at the windscreen's edge in the windscreen's plane. The paint faces (body and
doors) near the curve, outside the chord between the two edges or just inside it, are deleted, and a strip lofted
through the curves takes their place in the body. It runs a little further than the deletion at both ends to cover
the seams; at the top its last rows bend onto the paint that is left (the roof's skin and its rolled edges), so the
pillar runs into the roof's corner instead of ending in a cut. The cabin's side of the pillar stays.
"""

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

PARTS = ['body', 'body_door_L', 'body_door_R']
FOOT, TOP = np.array((0.62, 0.55, 0.47)), np.array((0.55, 0.84, 0.08))  # the left pillar's line (x, y, z)
MEASURED = np.linspace(0.3, 0.7, 41)  # where both glasses flank the pillar: above the door's flank, below the side
# window's rounded top corner
SPAN = (-0.15, 0.8)  # where the old faces are deleted: from the door's top corner to just under the roof's corner
STRIP = (-0.17, 0.9)  # where the new strip runs: a little past the foot, and on up under the roof's skin
STEPS = np.linspace(*STRIP, 100)
BLEND = (0.76, 0.9)  # along these the strip bends onto the roof's skin
REACH = 0.13  # how far from the pillar's line the glass's edges are looked for
NEAR = 0.07  # how far from the curve the old faces outside the chord are deleted
CLOSE = 0.015  # old faces this close to the curve are deleted on either side of the chord
DEPTH = 0.015  # and those this far in from the chord, near the glasses' edges
ACROSS = 12  # points across the strip


def car(v):
    return np.array((v[0], v[2], -v[1]))


def blender(c):
    return (c[0], -c[2], c[1])


def frame(side):
    """The pillar's line and the section frame: along it, across (outwards) and up out of it."""
    a, b = FOOT * (side, 1, 1), TOP * (side, 1, 1)
    d = (b - a) / np.linalg.norm(b - a)
    u = np.array((float(side), 0.0, 0.0))
    u -= d * (u @ d)
    u /= np.linalg.norm(u)
    return a, b, d, u, np.cross(u, d) * side


def glass_cut(p, d):
    """The glass faces' crossings of the plane through p square to d: (point, face normal) pairs."""
    hits = []
    for name in PARTS:
        me = bpy.data.objects[name].data
        glass = [m.name for m in me.materials].index('glass')
        co = np.array([car(v.co) for v in me.vertices])
        s = (co - p) @ d
        for f in me.polygons:
            if f.material_index != glass:
                continue
            idx = list(f.vertices)
            if s[idx].min() > 0 or s[idx].max() < 0 or np.linalg.norm(co[idx[0]] - p) > 0.3:
                continue
            for i in range(len(idx)):
                j, k = idx[i], idx[(i + 1) % len(idx)]
                if s[j] * s[k] < 0:
                    hits.append((co[j] + (co[k] - co[j]) * s[j] / (s[j] - s[k]), car(f.normal)))
    return hits


def measure(side):
    """Per section: the side glass's edge, the windscreen's edge and both glasses' normals, in the section's 2D frame."""
    a, b, d, u, v = frame(side)
    rows = []
    for f in MEASURED:
        p = a + (b - a) * f
        hits = [(q, n) for q, n in glass_cut(p, d) if np.linalg.norm(q - p) < REACH]
        side_glass = [(q, n) for q, n in hits if abs(n[0]) > 0.85]  # the side windows (the windscreen's wrap is < 0.8)
        screen = [(q, n) for q, n in hits if abs(n[0]) < 0.8 and n[2] > 0.3]
        if not side_glass or not screen:
            continue
        g, gn = max(side_glass, key=lambda h: (h[0] - p) @ v)
        w, wn = max(screen, key=lambda h: (h[0] - p) @ u)
        rows.append((f, (g - p) @ u, (g - p) @ v, (w - p) @ u, (w - p) @ v, gn @ u, gn @ v, wn @ u, wn @ v))
    rows = np.array(rows)
    # The pillar is about 9 cm across; narrower sections caught the windscreen's inner edge.
    width = np.hypot(rows[:, 3] - rows[:, 1], rows[:, 4] - rows[:, 2])
    rows = rows[width > 0.07]
    print(f'A-pillar {"LR"[side < 0]}: {len(rows)} of {len(MEASURED)} sections measured')
    return rows


def fit(rows, degree=2):
    """
    Each column after the first as a polynomial in the first (f), evaluated at STEPS; past the measured span it goes
    on in a straight line from the span's ends, along the polynomial's slope there.
    """
    lo, hi = rows[:, 0].min(), rows[:, 0].max()
    out = []
    for k in range(1, rows.shape[1]):
        c = np.polyfit(rows[:, 0], rows[:, k], degree)
        dc = np.polyder(c)
        f = np.clip(STEPS, lo, hi)
        out.append(np.polyval(c, f) + np.polyval(dc, f) * (STEPS - f))
    return np.stack(out, 1)


def curves(side):
    """The strip's points: one row of ACROSS points per section, in car coordinates."""
    a, b, d, u, v = frame(side)
    out = []
    for f, (gx, gy, wx, wy, gnx, gny, wnx, wny) in zip(STEPS, fit(measure(side))):
        g, w = np.array((gx, gy)), np.array((wx, wy))
        t0 = np.array((-gny, gnx))  # along the side glass, square to its normal, towards the windscreen
        t0 *= np.sign(t0 @ (w - g))
        t3 = np.array((-wny, wnx))  # along the windscreen, arriving: away from the side glass
        t3 *= np.sign(t3 @ (w - g))
        t0, t3 = t0 / np.linalg.norm(t0), t3 / np.linalg.norm(t3)
        k = np.linalg.norm(w - g) / 2.5
        p1, p2 = g + t0 * k, w - t3 * k
        q = np.linspace(0, 1, ACROSS)[:, None]
        c2 = (1 - q) ** 3 * g + 3 * (1 - q) ** 2 * q * p1 + 3 * (1 - q) * q * q * p2 + q ** 3 * w
        p = a + (b - a) * f
        out.append(p + c2[:, :1] * u + c2[:, 1:] * v)
    return np.array(out), (a, b, d, u, v)


def outside(c, strip, fr):
    """Whether the point c lies on the outside of the pillar near the rebuilt strip."""
    a, b, d, u, v = fr
    f = (c - a) @ d / np.linalg.norm(b - a)
    if not SPAN[0] <= f <= SPAN[1]:
        return False
    row = strip[int(np.argmin(np.abs(STEPS - f)))]
    p = a + (b - a) * f
    pts = np.stack([(row - p) @ u, (row - p) @ v], 1)
    q = np.array(((c - p) @ u, (c - p) @ v))
    g, w = pts[0], pts[-1]
    normal = np.array(((w - g)[1], -(w - g)[0]))
    normal *= np.sign(normal @ (pts[ACROSS // 2] - g))
    near = np.min(np.linalg.norm(pts - q, axis=1))
    # Outside the chord near the curve (the pillar and all that stands on it), right at the curve, or just inside the
    # chord: the strips' undersides.
    side = normal @ (q - g)
    return near < CLOSE or (side > 0 and near < NEAR) or (-DEPTH < side <= 0 and near < NEAR)


strips = [curves(side) for side in (1, -1)]

deleted = 0
for name in PARTS:
    me = bpy.data.objects[name].data
    paint = [m.name for m in me.materials].index('paint')
    bm = bmesh.new()
    bm.from_mesh(me)
    doomed = [f for f in bm.faces if f.material_index == paint
              and any(outside(car(f.calc_center_median()), s, fr) for s, fr in strips)]
    deleted += len(doomed)
    bmesh.ops.delete(bm, geom=doomed, context='FACES')
    bm.to_mesh(me)
    bm.free()
    me.update()

# Near the roof the strips bend onto the paint that is left (the roof's skin and its rolled edges), so each pillar
# runs into the roof instead of ending in a cut.
paint_left = []
for name in PARTS:
    me = bpy.data.objects[name].data
    paint = [m.name for m in me.materials].index('paint')
    co = [car(v.co) for v in me.vertices]
    paint_left += [[co[i] for i in f.vertices] for f in me.polygons if f.material_index == paint]
pts = [Vector(c) for poly in paint_left for c in poly]
polys, k = [], 0
for poly in paint_left:
    polys.append(list(range(k, k + len(poly))))
    k += len(poly)
skin = BVHTree.FromPolygons(pts, polys)
ramp = np.clip((STEPS - BLEND[0]) / (BLEND[1] - BLEND[0]), 0, 1)
ramp = ramp * ramp * (3 - 2 * ramp)
for strip, _ in strips:
    for row, r in zip(strip, ramp):
        if r == 0:
            continue
        for j, c in enumerate(row):
            hit = skin.find_nearest(Vector(c), 0.06)[0]
            if hit is not None:
                row[j] = c + (np.array(hit) - c) * r

me = bpy.data.objects['body'].data
paint = [m.name for m in me.materials].index('paint')
bm = bmesh.new()
bm.from_mesh(me)
new = []
for strip, (a, b, d, u, v) in strips:
    verts = [[bm.verts.new(blender(c)) for c in row] for row in strip]
    for i in range(len(verts) - 1):
        for j in range(ACROSS - 1):
            f = bm.faces.new([verts[i][j], verts[i + 1][j], verts[i + 1][j + 1], verts[i][j + 1]])
            f.material_index = paint
            f.smooth = True
            f.normal_update()
            # Outwards: away from the chord, which lies inside the pillar.
            mid = (strip[i][0] + strip[i][-1]) / 2
            if car(f.normal) @ (car(f.calc_center_median()) - mid) < 0:
                f.normal_flip()
            new.append(f)
bm.to_mesh(me)
bm.free()
me.update()
for name in PARTS:
    bpy.data.objects[name].data.set_sharp_from_angle(angle=0.7)
print(f'A-pillars: {deleted} faces deleted, {len(new)} added')
bpy.ops.wm.save_mainfile()
