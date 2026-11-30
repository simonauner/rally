"""
Shared by the scripts that redraw a converted car's details along outlines read off orthographic renders
(blender/hoshi4wd/doors.py, screens.py): an outline is a polygon in one view, 'side' as car (z, y) or 'top' as
car (x, z). cut() splits the faces along its edges with planes along the view's axis, so a colour or part boundary
then follows it instead of the triangles; inside() tells which side a face is on. Import it from a script run with
blender -P, with this folder (blender/) put on the path.
"""

import math

import bmesh
from mathutils import Vector

VIEWS = {
    # 2D point -> a Blender point on the plane through it, the Blender axis the view looks along, car -> 2D
    'side': (lambda z, y: Vector((0, -z, y)), Vector((1, 0, 0)), lambda c: (c.z, c.y)),
    'top': (lambda x, z: Vector((x, -z, 0)), Vector((0, 0, 1)), lambda c: (c.x, c.z)),
}


def to_car(v):
    """Blender (X, Y, Z) is the car's (x, -z, y)."""
    return Vector((v.x, v.z, -v.y))


def inside(poly, p):
    n = False
    for (a0, b0), (a1, b1) in zip(poly, poly[1:] + poly[:1]):
        if (b0 > p[1]) != (b1 > p[1]) and p[0] < a0 + (p[1] - b0) * (a1 - a0) / (b1 - b0):
            n = not n
    return n


def rounded_rect(a0, a1, b0, b1, r, n=4):
    """A rectangle with corners rounded by r, as a polygon of n points per corner."""
    pts = []
    for ca, cb, start in ((a1 - r, b1 - r, 0), (a0 + r, b1 - r, 90), (a0 + r, b0 + r, 180), (a1 - r, b0 + r, 270)):
        for i in range(n + 1):
            t = math.radians(start + 90 * i / n)
            pts.append((ca + r * math.cos(t), cb + r * math.sin(t)))
    return pts


def cut(bm, poly, view, pick, margin=0.03):
    """Cuts the faces for which pick(face, car centre) holds along every edge of the polygon."""
    point, axis, flat = VIEWS[view]
    for p0, p1 in zip(poly, poly[1:] + poly[:1]):
        lo = [min(p0[i], p1[i]) - margin for i in (0, 1)]
        hi = [max(p0[i], p1[i]) + margin for i in (0, 1)]
        faces = []
        for f in bm.faces:
            # By the face's extent, not its centre: a large triangle can cross the edge far from its centre.
            qs = [flat(to_car(v.co)) for v in f.verts]
            if (min(q[0] for q in qs) < hi[0] and max(q[0] for q in qs) > lo[0] and min(q[1] for q in qs) < hi[1]
                    and max(q[1] for q in qs) > lo[1] and pick(f, to_car(f.calc_center_median()))):
                faces.append(f)
        if not faces:
            continue
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        a, b = point(*p0), point(*p1)
        normal = (b - a).cross(axis)
        if normal.length > 0:
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=a, plane_no=normal.normalized())
