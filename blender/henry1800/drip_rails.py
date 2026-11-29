"""
Takes the drip rails off the Henry 1800 in henry1800.blend: the moulding the AI-generated mesh put along the side
windows' frames over the doors and down the C-pillars, with a groove between it and the roof. Saves the file. Run
once; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/drip_rails.py

The rail is folded (it stands out over a groove), so no smoothing irons it out. Instead the surface it should have is
built from the side windows' upper outlines: at each point of an outline, in the cross-section square to it, a curve
leaves the glass's edge in the glass's plane and rolls into the body beyond the rail (a cubic Bezier from the edge to
the mean of the body's points just past the rail, along their direction there). The frame's paint near the outline
(body and doors) is moved onto the curves of the nearest outline points, its position along the outline kept, fading
out at the band's edge. Every vertex moves as a function of its position only, so the seams between the body and the
doors stay closed. Folded faces end up lying in the surface, flipped ones facing inwards (the game culls them).

The A-pillars are left alone (the vent windows' frames crowd them, so the cross-sections there have no clear body past
the rail), and so are the B-pillar posts' sides and the shoulder under the rear side windows' lower corners.
"""

import bmesh
import bpy
import numpy as np
from mathutils.kdtree import KDTree

PARTS = ['body', 'body_door_L', 'body_door_R']
BAND = 0.09  # from the outline to the body past the rail
PAST = 0.035  # how far past the band the body is sampled
SLAB = 0.006  # half thickness of a cross-section
SPACING = 0.004  # of the samples of the body's paint
UP = 0.3  # outline edges whose direction away from the glass rises at least this much (not the waist or the posts)
NEAR = 4  # outline points a vertex's target is averaged over
FRONT, FRONT_FADE = 0.2, 0.05  # the rail is taken off behind FRONT, fading in over FRONT_FADE: up to the roof's corner,
# where a_pillars.py takes over
POST = (-0.64, -0.44, 0.79)  # the B-pillar posts, left alone: z range and the height below which they stand


def car(v):
    return np.array((v[0], v[2], -v[1]))


def blender(c):
    return (c[0], -c[2], c[1])


# The side panes' upper outlines: their open edges, each with its tangent, the glass's outward normal and the
# direction away from the glass in its plane.
outline = []
for name in PARTS:
    me = bpy.data.objects[name].data
    glass = [m.name for m in me.materials].index('glass')
    bm = bmesh.new()
    bm.from_mesh(me)
    for e in bm.edges:
        if not e.is_boundary or e.link_faces[0].material_index != glass:
            continue
        f = e.link_faces[0]
        n = car(f.normal)
        if abs(n[0]) < 0.5:
            continue  # not a side pane
        n *= np.sign(n[0]) * np.sign(car(f.calc_center_median())[0])  # outwards
        a, b = car(e.verts[0].co), car(e.verts[1].co)
        t = (b - a) / np.linalg.norm(b - a)
        w = np.cross(t, n)
        w -= n * (w @ n)
        w /= np.linalg.norm(w)
        mid = (a + b) / 2
        if w @ (mid - car(f.calc_center_median())) < 0:
            w = -w
        if w[1] < UP:
            continue
        for s in np.linspace(0, 1, max(2, int(np.linalg.norm(b - a) / 0.01) + 1)):
            outline.append((a + (b - a) * s, t, n, w))
    bm.free()
tree = KDTree(len(outline))
for i, (g, *_) in enumerate(outline):
    tree.insert(g, i)
tree.balance()
print(f'drip rails: {len(outline)} outline points')

# The body's paint sampled every few millimetres (its triangles are large), to look past the rail.
points = []
for name in PARTS:
    me = bpy.data.objects[name].data
    paint = [m.name for m in me.materials].index('paint')
    me.calc_loop_triangles()
    for tri in me.loop_triangles:
        if tri.material_index != paint:
            continue
        a, b, c = (car(me.vertices[i].co) for i in tri.vertices)
        if min(abs(a[0]), abs(b[0]), abs(c[0])) < 0.3 or max(a[1], b[1], c[1]) < 0.45:
            continue
        k = int(max(np.linalg.norm(b - a), np.linalg.norm(c - a), np.linalg.norm(c - b)) / SPACING) + 1
        for i in range(k + 1):
            for j in range(k + 1 - i):
                points.append(a + (b - a) * i / k + (c - a) * j / k)
points = np.unique(np.round(np.array(points), 4), axis=0)
ptree = KDTree(len(points))
for i, c in enumerate(points):
    ptree.insert(c, i)
ptree.balance()


def bezier(p0, d0, p3, d3):
    """A cubic from p0 leaving along d0 to p3 arriving along d3, sampled."""
    k = np.linalg.norm(p3 - p0) / 3
    p1, p2 = p0 + d0 * k, p3 - d3 * k
    q = np.linspace(0, 1, 61)[:, None]
    return (1 - q) ** 3 * p0 + 3 * (1 - q) ** 2 * q * p1 + 3 * (1 - q) * q * q * p2 + q ** 3 * p3


def section(i):
    """The cross-section curve at outline point i as 2D points (along w, along n), or None."""
    g, t, n, w = outline[i]
    past = []
    for c, _, d in ptree.find_range(g, BAND + PAST):
        c = np.array(c)
        if d > BAND and abs((c - g) @ t) < SLAB and (c - g) @ w > 0:
            past.append(((c - g) @ w, (c - g) @ n))
    if len(past) < 3:
        return None
    past = np.array(past)
    past = past[past[:, 0] > past[:, 0].max() - 0.01]  # the roof's skin, not the lining under its edge
    if len(past) < 3:
        return None
    end = past.mean(0)
    vt = np.linalg.svd(past - end)[2]
    d = vt[0] * np.sign(vt[0] @ end)  # the body's direction there, away from the glass
    return bezier(np.zeros(2), np.array((1.0, 0.0)), end, d)


sections = {}
# The rear side windows' lower corners, where the C-pillars' outlines end.
feet = [min((g for g, *_ in outline if g[0] * s > 0 and g[2] < -1.0), key=lambda g: g[1]) for s in (1, -1)]


def target(c):
    """Where the vertex at c belongs, and its weight, or None."""
    found = tree.find_n(c, NEAR)
    if not found or found[0][2] > BAND or c[2] > FRONT:
        return None
    if POST[0] < c[2] < POST[1] and c[1] < POST[2]:
        return None
    if any(c[1] < f[1] - 0.01 and np.linalg.norm(c - f) < 0.1 for f in feet):
        return None  # under a rear side window's lower corner: the shoulder, not the frame
    acc, wsum = np.zeros(3), 0.0
    for _, i, dist in found:
        if i not in sections:
            sections[i] = section(i)
        curve = sections[i]
        if curve is None:
            continue
        g, t, n, w = outline[i]
        a, b = (c - g) @ w, (c - g) @ n
        if a < -0.005 or abs(b) > 0.06:
            return None  # below the glass's edge or deep inside: not the frame
        j = np.argmin(np.hypot(curve[:, 0] - a, curve[:, 1] - b))
        p = g + t * ((c - g) @ t) + w * curve[j, 0] + n * curve[j, 1]
        k = 1.0 / (dist + 0.005)
        acc += k * p
        wsum += k
    if wsum == 0:
        return None
    fade = np.clip((BAND - found[0][2]) / 0.015, 0, 1) * np.clip((FRONT - c[2]) / FRONT_FADE, 0, 1)
    return acc / wsum, fade * fade * (3 - 2 * fade)


moved = []
for name in PARTS:
    me = bpy.data.objects[name].data
    paint = [m.name for m in me.materials].index('paint')
    bm = bmesh.new()
    bm.from_mesh(me)
    for v in bm.verts:
        if not v.link_faces or any(f.material_index != paint for f in v.link_faces):
            continue
        c = car(v.co)
        if abs(c[0]) < 0.35:
            continue
        hit = target(c)
        if hit is None:
            continue
        p, k = hit
        new = c + (p - c) * k
        moved.append(np.linalg.norm(new - c))
        v.co = blender(new)
    bm.to_mesh(me)
    bm.free()
    me.update()
    me.set_sharp_from_angle(angle=0.7)
print(f'drip rails: moved {len(moved)} vertices, median {np.median(moved) * 1000:.1f} mm, '
      f'largest {max(moved) * 1000:.0f} mm')
bpy.ops.wm.save_mainfile()
