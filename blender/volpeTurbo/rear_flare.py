"""One continuous pressing across the Volpe rear door and quarter panel."""
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt


# Distance aft, width at z=268, inner and outer break (half width, height),
# and side slope dx per mm down. img-rally2-3, -6 and -11 show a broad
# shoulder emerging on the rear door and running almost to the tail.
SECTIONS = np.array([
    (400, 805, 814, 175, 818, 165, -.030),
    (560, 803, 814, 178, 823, 168, -.035),
    (700, 802, 813, 185, 836, 172, -.070),
    (850, 801, 813, 197, 856, 182, -.125),
    (1000, 804, 813, 210, 871, 194, -.145),
    (1150, 802, 808, 219, 880, 202, -.105),
    (1300, 800, 801, 225, 884, 208, -.045),
    (1414, 796, 796, 227, 885, 210, -.025),
    (1530, 791, 790, 226, 884, 209, -.020),
    (1630, 785, 786, 218, 881, 204, -.035),
    (1740, 774, 777, 210, 863, 192, -.075),
    (1840, 759, 764, 193, 818, 176, -.095),
    (1900, 747, 752, 180, 781, 164, -.06),
    (1954, 737, 741, 170, 746, 165, .010),
    (2000, 725, 728, 166, 729, 158, .010),
], dtype=float)


def section(d):
    # Cubic Hermite interpolation with common derivatives at the stations.
    i = np.searchsorted(SECTIONS[:, 0], d)-1
    a, b, c, e = SECTIONS[i-1:i+3]
    span = c[0]-b[0]
    t = (d-b[0])/span
    m = (c-a)*span/(c[0]-a[0])
    n = (e-b)*span/(e[0]-b[0])
    _, belt, x, z, w, h, slope = b + t*m + t*t*((3-2*t)*(c-b) + (t-2)*m + (t-1)*n)

    root, edge = np.array([x, z]), np.array([w, h])
    shelf = edge-root
    unit = shelf/np.linalg.norm(shelf)
    r = min(13, (w-x)*.35)
    radius = min(12, (w-x)*.26)
    wall = np.array([slope, -1.])

    # Meet the existing upper door below the pull.
    # Ease to a more upright section just before the inner roll.
    def crown(u):
        bow = .105*(268-z)
        p = root + [(belt-x)*u + bow*u*(1-u), (268-z)*u]
        tangent = np.array([x-belt+bow*(2*u-1), z-268])
        return p, tangent

    row = [crown(u) for u in (.62, .41)]

    # Both bends are tangent to the central flat and to the adjacent skins.
    def bend(start, corner, end):
        for u in (0, .5, 1):
            p = (1-u)*start+u*corner
            q = (1-u)*corner+u*end
            row.append((p+u*(q-p), q-p))

    bend(crown(r/(268-z))[0], root, root+r*unit)
    row.append(((root+edge)/2, shelf))
    bend(edge-radius*unit, edge, edge+radius*wall)
    row.append((edge+wall*18, wall))
    return row


def rear_flares():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        for panel in ('door_rear', 'quarter'):
            mesh = bpy.data.objects['body_'+panel+'_'+suffix].data
            loft(mesh, side, panel == 'door_rear')


def loft(mesh, side, door):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    paint = mesh.materials.find('paint')

    def xyz(v):
        return Vector((side*v.co.x, v.co.y, v.co.z))*1000

    def inside(v):
        _, d, z = xyz(v)
        return d > 535 and 79.5 <= z < 290.5

    skin = {f for f in bm.faces if f.material_index == paint and not f[lip]
            and all(inside(v) for v in f.verts)}
    border = {loop.vert: loop.link_loop_next.vert for f in skin for loop in f.loops
              if sum(g in skin for g in loop.edge.link_faces) == 1}
    boundary = [min(border, key=lambda v: v.co.y)]
    while border:
        boundary.append(border.pop(boundary[-1]))
    closing = boundary.pop()
    assert closing == boundary[0]

    # Rebuild the folded shut line too. Its old straight edges would cut
    # diagonally across the new shelf. Retain the ends at the belt and arch.
    def anchor(x, d, z):
        target = Vector((x, d, z))
        v = min(bm.verts, key=lambda v: (xyz(v)-target).length_squared)
        assert (xyz(v)-target).length < 1
        return v

    if door:
        hi, lo = anchor(802, 1418, 260), anchor(868, 1405, 173)
        back_hi, back_lo = anchor(799, 1420, 257), anchor(865, 1408, 172)
    else:
        hi, lo = anchor(799, 1423, 267), anchor(869, 1406, 127)
        back_hi, back_lo = anchor(798, 1420, 264), anchor(864, 1403, 127)
    i, j = sorted((boundary.index(hi), boundary.index(lo)))
    if j-i > len(boundary)//2:
        boundary = boundary[j:]+boundary[:j]
        i, j = 0, len(boundary)-j+i
    old = set(boundary[i+1:j])
    folds = {f for v in old for f in v.link_faces if f[lip]}
    stops = {bm.edges.get(pair) for pair in ((hi, back_hi), (lo, back_lo))}
    pending = list(folds)
    while pending:
        for edge in pending.pop().edges:
            if edge in stops:
                continue
            for f in edge.link_faces:
                if f[lip] and f not in folds:
                    folds.add(f)
                    pending.append(f)
    assert len(folds) == (10 if door else 9)
    bmesh.ops.delete(bm, geom=list(skin | folds), context='FACES_ONLY')

    def vertex(x, d, z):
        return bm.verts.new((side*x*.001, d*.001, z*.001))

    def shut_line(x):
        # Both folds end on the same centreline after millimetre export.
        return 1419-min(1, max(0, (x-803)/66))*11

    def crown_normal(dx, z):
        return Vector((side, -dx, .35+.00165*(z-260))).normalized()

    def row(d, seam=False):
        result = []
        before, after = section(d-1), section(d+1)
        for k, ((x, z), across) in enumerate(section(d)):
            y = shut_line(x)+(-2.5 if door else 2.5) if seam else d
            v = vertex(x, y, z)
            dx, dz = (after[k][0]-before[k][0])*.5
            nx, nz = -across[1], across[0]
            normal = Vector((side*nx, -dx*nx-dz*nz, nz)).normalized()
            fade = max(0, min(1, (d-570)/200, (1950-d)/95))
            base = Vector((side, -dx, .22)).normalized()
            if k <= 2:
                # Carry the crown reflection onto the curved return below
                # the handle, even where the sheet is nearly upright.
                normal = crown_normal(dx, z)
                base = normal
            v[shade] = base.slerp(normal, fade*fade*(3-2*fade))
            result.append(v)
        return result

    # The door has a longer retained hem than the quarter. Carry its
    # lower points along the same straight run from the new wall to the
    # original wheel lip, including the back of the folded edge.
    if door:
        x0, d0, h0 = xyz(anchor(869, 1401, 127))
        x1, h1 = section(1414)[-1][0]
        for v in bm.verts:
            x, d, z = xyz(v)
            if 1398 < d < 1410 and 126 < z < 175 and x > 860:
                t = np.clip((z-h0)/(h1-h0), 0, 1)
                v.co.x = side*.001*(x0+t*(x1-x0)-(4 if x < 867 else 0))

    seam = row(1414, True)
    boundary[i+1:j] = seam if boundary[i] == hi else seam[::-1]
    front = [hi, *seam, lo]
    back = [back_hi]
    for v in seam:
        x, d, z = xyz(v)
        back.append(vertex(x-3, shut_line(x), z-3))
    back.append(back_lo)
    for k in range(len(front)-1):
        a, b = front[k:k+2]
        c, e = back[k:k+2]
        for tri in ((a, b, c), (c, b, e)):
            f = bm.faces.new(tri if boundary[i] == lo else tri[::-1])
            f[lip] = True
            f.material_index = paint
            f.smooth = True

    stations = (604, 650, 700, 750, 800, 850, 900, 950, 1000, 1050, 1100, 1150,
                1200, 1250, 1300, 1350, 1380) if door else (
                1445, 1480, 1520, 1560, 1600, 1640, 1680, 1720, 1760, 1800, 1840, 1875, 1905, 1930)
    verts = list(boundary)
    rows = [row(d) for d in stations]
    for points in rows:
        verts.extend(points)
    rows.insert(len(rows) if door else 0, seam)
    ids = {v: k for k, v in enumerate(verts)}
    edges = [(ids[a], ids[b]) for left, right in zip(rows, rows[1:]) for a, b in zip(left, right)]
    uv = [Vector((p.y, p.x-p.z)) for p in map(xyz, verts)]
    out = delaunay_2d_cdt(uv, edges, [list(range(len(boundary)))], 1, 1e-5)
    assert len(out[0]) == len(verts)
    mapped = [verts[indices[0]] for indices in out[3]]
    faces = []
    for tri in out[2]:
        f = bm.faces.new([mapped[k] for k in (tri[::-1] if side == 1 else tri)])
        f.material_index = paint
        f.smooth = True
        faces.append(f)

    # Supply the same tangent across the irregular rim below the door
    # handle and C pillar. Rolled edges have separate normals on export.
    def at_belt(y, z):
        p, tangent = section(y)[0]
        return p[0]+(z-p[1])*tangent[0]/tangent[1]

    for v in boundary:
        _, d, z = xyz(v)
        if 1100 < d < 1840 and z < 150:
            # Continue the wall reflection down to the arch without blending
            # in the rolled underside or the bumper.
            _, tangent = section(d)[-1]
            dx = (section(d+1)[-1][0][0]-section(d-1)[-1][0][0])*.5
            v[shade] = Vector((side, -dx, tangent[0])).normalized()
        if not (585 < d < 1940 and z > 250):
            continue
        along = (at_belt(d+1, z)-at_belt(d-1, z))*.5
        v[shade] = crown_normal(along, z)
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context='EDGES')
    bm.normal_update()
    assert all(f.normal.x*side+f.normal.z > 0 for f in faces)
    assert all(e.is_contiguous for v in seam for e in v.link_edges)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
