"""
Recesses the Kvarn Terra's grille and corner vents in kvarnTerra.blend, as on the reference photos, and saves the
file. The AI-generated mesh carries the texture's grille pattern, badge and slats as crumpled spikes; here
each opening's inside is rebuilt: the mesh round it is smoothed onto a surface fitted to it, the inside's faces are
replaced by a wall and a floor a little behind the surface, and the floor is striped with slats (diagonal in the
grille, level in the vents). The grille also gets rounded corners and a black frame. The lower intake keeps the
mesh's own slats: it slopes back under the plate and lip, and no fitted surface sits behind both.

Run once on the converted file (convert.py, then blender/slivers.py), then slivers.py again and export.py:

    blender -b blender/kvarnTerra/kvarnTerra.blend -P blender/kvarnTerra/front.py

The grille straddles the body and the front bumper, so the work is done on the two parts joined, and the faces are
dealt back to them afterwards by the line between them (convert.BUMPER_FRONT).
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from convert import BUMPER_FRONT, M, VENT_BOTTOM, VENT_TOP, VENT_X, to_blender, to_car  # noqa: E402

PARTS = ('body', 'body_bumper_front')


def rounded_rect(x, y0, y1, r_top, r_bottom, n=4):
    """The outline (x, y) of a rectangle |x| < x, y0 < y < y1 with rounded corners, anticlockwise."""
    pts = []
    for cx, cy, r, a0 in ((x - r_bottom, y0 + r_bottom, r_bottom, -90), (x - r_top, y1 - r_top, r_top, 0),
                          (-x + r_top, y1 - r_top, r_top, 90), (-x + r_bottom, y0 + r_bottom, r_bottom, 180)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def mirrored(pts):
    """A convex outline on the left side (x > 0) and its mirror image, each anticlockwise."""
    return [pts, [(-x, y) for x, y in reversed(pts)]]


def vent_outline():
    (x0, x1), k, d = VENT_X, *VENT_BOTTOM
    return [(x0, d - k * x0), (x1, d - k * x1), (x1, VENT_TOP), (x0, VENT_TOP)]


# Down to the old grille's bottom edge (convert.GRILLE_Y), where its spikes run into the bumper's top edge.
GRILLE = rounded_rect(0.52, -0.01, 0.25, 0.04, 0.08)
GRILLE_FLOOR = rounded_rect(0.505, 0.005, 0.235, 0.025, 0.065)


class Slats:
    """Stripes across a floor: those where the distance along `normal` (x, y), modulo `period`, is under `width`."""

    def __init__(self, normal, period, width):
        self.n, self.period, self.width = Vector((*normal, 0)).normalized(), period, width

    def __call__(self, x, y):
        return (self.n.x * x + self.n.y * y) % self.period < self.width

    def planes(self, x0, x1, y0, y1):
        """The planes (normal, d) along the stripes' edges over the box."""
        t = [self.n.x * x + self.n.y * y for x in (x0, x1) for y in (y0, y1)]
        k0, k1 = math.floor(min(t) / self.period), math.ceil(max(t) / self.period)
        return [(self.n, k * self.period + o) for k in range(k0, k1 + 1) for o in (0, self.width)]


# Openings: name, outlines, how far the floor sits behind the surface, where the slats are, the fitted surface's
# source ('own': the opening's own vertices, with the spikes left out; 'ring': the mesh round it), how far from the
# surface the opening's own mesh reaches, and over how much of the mesh round it the move onto the surface fades out.
OPENINGS = [
    ('grille', [GRILLE_FLOOR], 0.015, Slats((1, -1), 0.035, 0.012), 'own', 0.05, 0.02),
    ('vent', mirrored(vent_outline()), 0.02, Slats((0, 1), 0.03, 0.01), 'ring', 0.08, 0.02),
]


def inside(poly, x, y, margin=0.0):
    """Whether (x, y) is inside the convex anticlockwise outline, grown by margin."""
    for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]):
        ex, ey = bx - ax, by - ay
        if ex * (y - ay) - ey * (x - ax) < -margin * math.hypot(ex, ey):
            return False
    return True


def distance(poly, x, y):
    """Distance from (x, y) to the outline."""
    best = float('inf')
    for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]):
        ex, ey = bx - ax, by - ay
        t = max(0.0, min(1.0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)))
        best = min(best, math.hypot(x - ax - t * ex, y - ay - t * ey))
    return best


def car(v):
    return Vector(to_car(v.co if isinstance(v, bmesh.types.BMVert) else v))


def centre(f):
    return Vector(to_car(f.calc_center_median()))


def front(c):
    return c.z > 1.6


# --- Joining and splitting the parts -------------------------------------------------------------


def join():
    bm = bmesh.new()
    part = bm.faces.layers.int.new('part')
    names = None
    for k, name in enumerate(PARTS):
        o = bpy.data.objects[name]
        assert o.matrix_world.is_identity, name
        mats = [m.name for m in o.data.materials]
        assert names is None or mats == names, name
        names = mats
        start = len(bm.faces)
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[start:]:
            f[part] = k
    assert [names.index(n) for n in ('paint', 'black', 'dark')] == [M['paint'], M['black'], M['dark']]
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return bm, part


def split(bm, part):
    for k, name in enumerate(PARTS):
        copy = bm.copy()
        layer = copy.faces.layers.int['part']
        bmesh.ops.delete(copy, geom=[f for f in copy.faces if f[layer] != k], context='FACES')
        bmesh.ops.delete(copy, geom=[v for v in copy.verts if not v.link_faces], context='VERTS')
        copy.faces.layers.int.remove(layer)
        me = bpy.data.objects[name].data
        copy.to_mesh(me)
        copy.free()
        if me.has_custom_normals:
            me.attributes.remove(me.attributes['custom_normal'])
        for p in me.polygons:
            p.use_smooth = True
        me.set_sharp_from_angle(angle=0.7)
        me.update()


def set_part(bm, part, faces):
    """The bumper takes the new faces below its top edge, the body the rest."""
    for f in faces:
        f[part] = 1 if centre(f).y < BUMPER_FRONT[1] else 0


# --- Shaping ------------------------------------------------------------------------------------------


def cut_outline(bm, poly):
    """Cuts the faces along each side of the outline, near that side only."""
    for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]):
        ex, ey = bx - ax, by - ay
        length = math.hypot(ex, ey)
        n = Vector((ey / length, -ex / length, 0))

        def near(c):
            t = ((c.x - ax) * ex + (c.y - ay) * ey) / length
            return front(c) and -0.03 < t < length + 0.03 and abs(n.x * (c.x - ax) + n.y * (c.y - ay)) < 0.03

        faces = [f for f in bm.faces if near(centre(f))]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(ax, ay, 0), plane_no=to_blender(*n))


def terms(x, y):
    x, y = np.asarray(x, float), np.asarray(y, float)
    return np.stack([np.ones_like(x), x, y, x * x, x * y, y * y, x ** 3, x * x * y], -1)


class Surface:
    """Depth z = S(x, y), least squares, dropping the points far off the fit (spikes, and the structure behind)."""

    def __init__(self, pts):
        p = np.array([(c.x, c.y, c.z) for c in pts])
        keep = np.ones(len(p), bool)
        for _ in range(4):
            self.coef, *_ = np.linalg.lstsq(terms(p[keep, 0], p[keep, 1]), p[keep, 2], rcond=None)
            res = terms(p[:, 0], p[:, 1]) @ self.coef - p[:, 2]
            keep = np.abs(res) < max(0.004, 2.5 * np.std(res[keep]))
        self.rms = float(np.sqrt(np.mean(res[keep] ** 2)))
        self.n = int(keep.sum())

    def z(self, x, y):
        return float(terms(x, y) @ self.coef)

    def normal(self, x, y, e=1e-3):
        dx = (self.z(x + e, y) - self.z(x - e, y)) / (2 * e)
        dy = (self.z(x, y + e) - self.z(x, y - e)) / (2 * e)
        return Vector((-dx, -dy, 1)).normalized()


def recess(bm, part, name, poly, depth, slat, source, reach, margin):
    """Rebuilds the opening inside the outline. Only the mesh within `reach` of the fitted surface counts as the
    opening's face; what lies further back (the structure behind it, the arch liners) stays."""
    verts = [v for v in bm.verts if front(car(v))]
    if source == 'ring':
        pts = [car(v) for v in verts if not inside(poly, car(v).x, car(v).y) and inside(poly, car(v).x, car(v).y, 0.04)
               and all(f.normal.y < -0.3 for f in v.link_faces)]  # facing forwards (Blender -Y)
    else:
        pts = [car(v) for v in verts if inside(poly, car(v).x, car(v).y, -0.01)]
    s = Surface(pts)

    def near(c):
        return abs(c.z - s.z(c.x, c.y)) < reach

    # Onto the surface: the opening's vertices fully, the ring round it fading out over `margin`.
    moved = 0.0
    for v in verts:
        c = car(v)
        if not (inside(poly, c.x, c.y, margin) and near(c)):
            continue
        w = 1.0 if inside(poly, c.x, c.y) else max(0.0, 1 - distance(poly, c.x, c.y) / margin)
        z = c.z + (s.z(c.x, c.y) - c.z) * w
        moved = max(moved, abs(z - c.z))
        v.co = to_blender(c.x, c.y, z)
    # The inside's faces go; a wall and a floor behind the surface take their place.
    cut_outline(bm, poly)
    gone = [f for f in bm.faces if front(centre(f)) and inside(poly, centre(f).x, centre(f).y)
            and any(near(car(v)) for v in f.verts)]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    rim = [e for e in bm.edges if e.is_boundary and all(front(car(v)) and distance(poly, car(v).x, car(v).y) < 2e-3
                                                         for v in e.verts)]
    ret = bmesh.ops.extrude_edge_only(bm, edges=rim)
    new = [g for g in ret['geom'] if isinstance(g, bmesh.types.BMVert)]
    for v in new:
        c = car(v)
        v.co = to_blender(*(c - s.normal(c.x, c.y) * (depth + 0.004)))
    walls = [g for g in ret['geom'] if isinstance(g, bmesh.types.BMFace)]
    floor = fill(bm, poly, s, depth)
    mid = Vector((sum(x for x, _ in poly) / len(poly), sum(y for _, y in poly) / len(poly)))
    for f in walls + floor:
        c = centre(f)
        n = Vector(to_car(f.normal))
        out = s.normal(c.x, c.y) if f in floor else Vector((mid.x - c.x, mid.y - c.y, 0))
        if n.dot(out) < 0:
            f.normal_flip()
        f.material_index = M['black']
    set_part(bm, part, walls + floor)
    # Slats: the floor cut into stripes, every other one dark, and across them every 10 cm so it follows the curve.
    floor = stripes(bm, floor, slat, s, depth)
    print(f'{name}: surface rms {s.rms * 1000:.1f} mm on {s.n} vertices, largest move {moved * 1000:.0f} mm, '
          f'{len(gone)} faces replaced by {len(walls)} wall and {len(floor)} floor faces')


def fill(bm, poly, s, depth):
    """The floor: one face over the outline, `depth` behind the surface. The walls reach a little further back, so
    the floor's edge meets them without a gap."""
    return [bm.faces.new([bm.verts.new(on_floor(s, x, y, depth)) for x, y in poly])]


def on_floor(s, x, y, depth):
    return to_blender(*(Vector((x, y, s.z(x, y))) - s.normal(x, y) * depth))


def stripes(bm, floor, slat, s, depth, column=0.1):
    """Cuts the floor along the slats' edges and in columns, puts the new vertices on the floor's surface and
    colours the slats dark. Returns the floor's faces."""
    xs = [car(v).x for f in floor for v in f.verts]
    ys = [car(v).y for f in floor for v in f.verts]
    planes = slat.planes(min(xs), max(xs), min(ys), max(ys))
    planes += [(Vector((1, 0, 0)), x) for x in np.arange(math.ceil(min(xs) / column), max(xs) / column) * column]
    faces = set(floor)
    for n, d in planes:
        geom = list(faces) + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        ret = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(n * d)), plane_no=to_blender(*n))
        faces = {g for g in ret['geom'] if isinstance(g, bmesh.types.BMFace)} | {f for f in faces if f.is_valid}
    for v in {v for f in faces for v in f.verts}:
        c = car(v)
        v.co = on_floor(s, c.x, c.y, depth)
    for f in faces:
        c = centre(f)
        f.material_index = M['dark'] if slat(c.x, c.y) else M['black']
    return bmesh.ops.triangulate(bm, faces=list(faces))['faces']


def grille_frame(bm, part):
    """Rounded corners: the old square grille's corners outside the new outline turn to paint; the band between
    the outline and the floor is the black frame."""
    cut_outline(bm, GRILLE)
    for f in bm.faces:
        c = centre(f)
        if not (front(c) and abs(c.x) < 0.53 and -0.02 < c.y < 0.26 and f.normal.y < -0.3):
            continue
        if inside(GRILLE, c.x, c.y):
            f.material_index = M['black']
        elif f.material_index == M['black']:
            f.material_index = M['paint']


def main():
    bm, part = join()
    grille_frame(bm, part)
    for name, polys, depth, slat, source, reach, margin in OPENINGS:
        for poly in polys:
            recess(bm, part, name, poly, depth, slat, source, reach, margin)
    split(bm, part)
    bm.free()
    bpy.ops.wm.save_mainfile()


main()
