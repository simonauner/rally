"""Rear shoulder shared by the quarter panel and the trailing part of the rear door."""
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
from soraRally.front_bumper import spline


# Rearward distance, outer rail width and height, inner width and height (mm).
# The broadest section sits over the arch. The two rails converge at the lamp.
STATIONS = [
    (740, 866, 280, 848, 310),
    (900, 886, 287, 856, 317),
    (1080, 900, 299, 862, 327),
    (1220, 908, 307, 864, 335),
    (1387, 910, 311, 859, 337),
    (1510, 902, 310, 852, 335),
    (1660, 881, 304, 839, 328),
    (1820, 846, 292, 817, 315),
    (1940, 816, 290, 793, 304),
    (1990, 795, 290, 781, 299),
    (2045, 772, 290, 766, 295),
]


def rails(d):
    return [spline([(row[0], row[i]) for row in STATIONS], d) for i in range(1, 5)]


def level(x, z):
    # Oblique coordinate remains monotone on the side and across the shelf.
    return z - .65*(x-880)


def profile(d):
    x, z, w, h = rails(d)
    a, b = level(x, z), level(w, h)
    if d > 1820:
        # Gradually shrink the corner radii with the shelf. Keep the
        # section continuous at the last full-width station.
        t = spline([(1820, 0), (1940, 1)], d)
        span, drop = b-a, x-w
        return [(a-65, x-10), (a-31, x-4), (a-14, x-1),
                (a, x-2+t*(2-.06*drop)),
                (a+12+t*(.28*span-12), x-9+t*(9-.24*drop)),
                ((a+b)/2, (x+w)/2),
                (b-9+t*(9-.24*span), w+7+t*(.21*drop-7)),
                (b, w), (b+16, w-6+t), (b+45, w-15), (b+107, w-42)]
    return [(a-65, x-10), (a-31, x-4), (a-14, x-1), (a, x-2),
            (a+12, x-9), ((a+b)/2, (x+w)/2), (b-9, w+7),
            (b, w), (b+16, w-6), (b+45, w-15), (b+107, w-42)]


def width(d, q):
    return spline(profile(d), q)


def weight(d, q):
    a, b = profile(d)[3][0], profile(d)[7][0]
    return (spline([(790, 0), (1160, 1), (1960, 1), (2025, 0)], d)
            * spline([(a-55, 0), (a-10, 1), (b+4, 1), (b+68, 0)], q))


def rebuild_rear_flares():
    for sign, tag in ((1, 'L'), (-1, 'R')):
        for panel in ('body_quarter_', 'body_door_rear_'):
            loft(bpy.data.objects[panel+tag].data, sign, panel == 'body_quarter_')


def loft(mesh, side, rear):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shade = bm.verts.layers.float_vector['shade']
    lip = mesh.attributes['lip']
    skin = {f for f in bm.faces if not lip.data[f.index].value and f.material_index == 0}

    def uv(v):
        x, y, z = v.co*1000
        return Vector((y, level(side*x, z)))

    def inside(v):
        d, q = uv(v)
        return 715 < d < 2010 and 192 < q < 470

    patch = {f for f in skin if any(inside(v) for v in f.verts)}
    # Sample the original sheet in the same oblique coordinates for a
    # smooth blend at both ends and above the shoulder.
    triangles = [loop for loop in bm.calc_loop_triangles() if loop[0].face in patch]
    samples = np.array([[[*uv(l.vert), side*l.vert.co.x*1000, *l.vert[shade]]
                         for l in tri] for tri in triangles])
    u, second, w = samples.transpose(1, 0, 2)
    inv = np.linalg.inv(np.stack((second[:, :2]-u[:, :2], w[:, :2]-u[:, :2]), axis=2))

    def sample(d, q):
        ab = np.einsum('ijk,ik->ij', inv, [d, q]-u[:, :2])
        margin = np.minimum(ab.min(axis=1), 1-ab.sum(axis=1))
        k = margin.argmax()
        assert margin[k] > -.001, (d, q)
        a, b = ab[k]
        return (u[k]*(1-a-b) + second[k]*a + w[k]*b)[2:]

    border = {e for f in patch for e in f.edges if sum(g in patch for g in e.link_faces) == 1}
    ring = [min((v for e in border for v in e.verts), key=lambda v:v.index)]
    while border:
        e = next(e for e in ring[-1].link_edges if e in border)
        border.remove(e)
        ring.append(e.other_vert(ring[-1]))
    assert ring.pop() == ring[0]
    rim = set(ring)
    # Keep every mounting edge except the door shut line. Apply the same
    # displacement to both folded returns so the doors can still separate.
    for v in bm.verts:
        d, q = uv(v)
        if 1280 < d < 1340 and 245 < q < 430 and v not in rim and not any(f in skin for f in v.link_faces):
            # The return is inset 4 mm relative to the painted edge.
            x = side*v.co.x*1000+4
            delta = weight(d, q)*(width(d, q)-x)
            v.co.x += side*delta/1000
            v.co.z += .65*delta/1000

    verts = list(ring)
    inner = sorted({v for f in patch for v in f.verts}-rim, key=lambda v:v.index)
    keep = []
    for v in inner:
        d, q = uv(v)
        a, b = profile(d)[3][0], profile(d)[7][0]
        if not (806 < d < 2000 and a-38 < q < b+52):
            keep.append((v.co.copy(), v[shade].copy()))
    bmesh.ops.delete(bm, geom=list(patch), context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context='EDGES')
    for co, n in keep:
        v = bm.verts.new(co)
        v[shade] = n
        verts.append(v)

    def shape(v):
        d, q = uv(v)
        t = weight(d, q)
        delta = (width(d, q)-side*v.co.x*1000)*t
        v.co.x += side*delta/1000
        v.co.z += .65*delta/1000
        # Derivatives of (x(d,q), d, q+.65*(x-880)) in the same frame.
        dx = (width(d+1,q)-width(d-1,q))/2
        dq = (width(d,q+1)-width(d,q-1))/2
        n = Vector((side*(1+.65*dq), -dx, -dq)).normalized()
        v[shade] = v[shade].lerp(n, t).normalized()

    for v in verts:
        d, q = uv(v)
        if v not in rim or (1280 < d < 1340 and 245 < q < 430):
            shape(v)

    # Re-sample the shelf with matching longitudinal rows on both panels.
    stations = ([*range(1345, 1820, 36), *range(1831, 2012, 15)] if rear else range(818, 1300, 36))
    prev = []
    edges = []
    for d in stations:
        row = []
        for q, _ in profile(d)[1:10]:
            x, *normal = sample(d, q)
            v = bm.verts.new((side*x/1000, d/1000, (q+.65*(x-880))/1000))
            v[shade] = Vector(normal).normalized()
            shape(v)
            row.append(len(verts))
            verts.append(v)
        edges.extend(zip(prev, row))
        prev = row
    out = delaunay_2d_cdt([uv(v) for v in verts], edges, [list(range(len(ring)))], 1, 1e-5)
    assert len(out[0]) == len(verts)
    mapped = [verts[ids[0]] for ids in out[3]]
    for tri in out[2]:
        f = bm.faces.new([mapped[i] for i in (tri if side == 1 else tri[::-1])])
        f.material_index = 0
    # Average along the rails to soften changes of slope without rounding
    # away the break from the shelf into the arch.
    for _ in range(3):
        smooth = {}
        for v in verts:
            d, q = uv(v)
            if not weight(d, q) or (v in rim and not 1280 < d < 1340):
                continue
            n = 3*v[shade]
            for e in v.link_edges:
                other = e.other_vert(v)
                delta = abs(uv(other).y-q)
                n += other[shade]*(1 if delta < 12 else .28)
            smooth[v] = n.normalized()
        for v, n in smooth.items():
            v[shade] = n
    if rear:
        # Follow the same fraction of the shelf on neighbouring sections.
        # This keeps the highlight continuous as the rails converge.
        for v in verts:
            d, q = uv(v)
            if d <= 1660 or v in rim:
                continue
            row = profile(d)
            a, b = row[3][0], row[7][0]
            blend = spline([(1660, 0), (1780, 1), (1989, 1), (2026, 0)], d)
            blend *= spline([(a-42, 0), (a-14, 1), (b+16, 1), (b+68, 0)], q)
            if not blend:
                continue
            # Smooth inclination across the rolled edges and the shallow
            # valley above the shelf, using the rail positions as knots.
            nz = spline([(p[0], k) for p, k in zip(row, (
                0, .02, .06, .34, .66, .76, .71, .55, .44, .39, .42))], q)
            def along(y):
                x, z, w, h = rails(y)
                u = max(0, min(1, (q-a)/(b-a)))
                return Vector((x+u*(w-x), z+u*(h-z)))
            dx, dz = (along(d+2)-along(d-2))/4
            nx = (1-nz*nz)**.5
            n = Vector((side*nx, -dx*nx-dz*nz, nz)).normalized()
            v[shade] = v[shade].lerp(n, blend).normalized()
    assert all(v.link_faces for v in verts)
    assert all(e.is_contiguous for v in verts for e in v.link_edges if len(e.link_faces)==2)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
