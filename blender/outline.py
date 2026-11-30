"""
Shared by the scripts that redraw a converted car's details along outlines read off orthographic renders
(blender/<car>/doors.py, screens.py, ...): an outline is a polygon in one view, 'side' as car (z, y) or 'top' as
car (x, z). cut() splits the faces along its edges with planes along the view's axis, so a colour or part boundary
then follows it instead of the triangles; inside() tells which side a face is on; resplit() moves a panel's edge
onto an outline. Import it from a script run with
blender -P, with this folder (blender/) put on the path.
"""

import math

import bmesh
from mathutils import Vector
from mathutils.geometry import intersect_line_line_2d
from mathutils.bvhtree import BVHTree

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


def crosses(qs, p0, p1, slack=0.005):
    """Whether the segment p0-p1 crosses the polygon qs (2D points) with corners more than slack on both sides of it."""
    a, b = Vector(p0), Vector(p1)
    d = (b - a).normalized()
    side = [d.x * (q[1] - a.y) - d.y * (q[0] - a.x) for q in qs]
    if min(side) > -slack or max(side) < slack:
        return False
    if inside(qs, p0) or inside(qs, p1):
        return True
    return any(intersect_line_line_2d(a, b, Vector(q0), Vector(q1)) for q0, q1 in zip(qs, qs[1:] + qs[:1]))


def cut(bm, poly, view, pick, slack=0.005):
    """Cuts the faces for which pick(face, car centre) holds along every edge of the polygon. Only the faces the edge
    clearly crosses are cut: the plane runs on past the edge's ends, and cutting a large triangle beside the edge, or
    a few millimetres from an existing seam, would only add long thin triangles that shade in streaks. A colour edge
can take a smaller slack: a triangle it doesn't cut is coloured by its centre, and the edge zigzags."""
    point, axis, flat = VIEWS[view]
    for p0, p1 in zip(poly, poly[1:] + poly[:1]):
        faces = [f for f in bm.faces if crosses([flat(to_car(v.co)) for v in f.verts], p0, p1, slack)
                 and pick(f, to_car(f.calc_center_median()))]
        if not faces:
            continue
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        a, b = point(*p0), point(*p1)
        normal = (b - a).cross(axis)
        if normal.length > 0:
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=a, plane_no=normal.normalized())


def resplit(body, part, poly, view, pick, near, slack=0.005):
    """
    Moves the boundary between the shell 'body' and one of its panels 'part' onto the polygon: the part is merged
    back into the body (its seam vertices welded where they lie on the body's, among the vertices for which near(car
    position) holds), the faces are cut along the polygon, and the faces inside it that were the part's or for which
    pick(face, car centre) holds become the part again; slack as for cut(). Both objects must be at the car's origin.
    """
    assert body.matrix_world.is_identity and part.matrix_world.is_identity, part.name
    assert [m.name for m in part.data.materials] == [m.name for m in body.data.materials], part.name
    flat = VIEWS[view][2]
    bm = bmesh.new()
    bm.from_mesh(body.data)
    layer = bm.faces.layers.int.new('part')
    for f in bm.faces:
        f[layer] = 0
    n = len(bm.faces)
    bm.from_mesh(part.data)
    bm.faces.ensure_lookup_table()
    for f in bm.faces[n:]:
        f[layer] = 1
    bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if near(to_car(v.co))], dist=1e-5)

    def pick_or_part(f, c):
        return f[layer] == 1 or pick(f, c)

    cut(bm, poly, view, pick_or_part, slack)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.faces.ensure_lookup_table()
    is_part = [pick_or_part(f, c := to_car(f.calc_center_median())) and inside(poly, flat(c)) for f in bm.faces]
    piece = bm.copy()
    piece.faces.ensure_lookup_table()
    bmesh.ops.delete(piece, geom=[f for f, p in zip(piece.faces, is_part) if not p], context='FACES')
    bmesh.ops.delete(bm, geom=[f for f, p in zip(bm.faces, is_part) if p], context='FACES')
    for b in (bm, piece):
        bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS')
        b.faces.layers.int.remove(b.faces.layers.int['part'])
    before = len(part.data.polygons)
    piece.to_mesh(part.data)
    bm.to_mesh(body.data)
    piece.free()
    bm.free()
    print(f'{part.name}: {before} -> {len(part.data.polygons)} faces')


def outermost(objects, reach=0.08):
    """A pick() test: the face is on the outside, nothing of the objects lies within reach in front of it. The
    converted shells have inner skins behind some panels (the doors' inner sides), which must stay where they are."""
    bm = bmesh.new()
    for o in objects:
        assert o.matrix_world.is_identity, o.name
        bm.from_mesh(o.data)
    tree = BVHTree.FromBMesh(bm)
    bm.free()

    def test(f, c):
        n = f.normal
        return tree.ray_cast(f.calc_center_median() + n * 1e-3, n, reach)[0] is None

    return test
