"""Rebuild Volpe's rear sweeps on the game mesh, after the pressed lines have been added."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector


def crease(bm, shade):
    # Four rails across the stamped line below the number plate. Keep the end caps.
    rails = [sorted((v for v in bm.verts if abs(v.co.z - z) < .00005 and v.co.y > 2.03
                     and abs(v.co.x) < .52), key=lambda v: v.co.x)
             for z in (.1767, .1779, .1791, .1803)]
    assert all(len(row) == 8 for row in rails)
    for i in range(len(rails[0]) - 1):
        steps = int(np.ceil((rails[0][i+1].co.x - rails[0][i].co.x) / .055))
        rows = []
        for rail in rails:
            a, b = rail[i:i+2]
            left = rail[max(i-1, 0)]
            right = rail[min(i+2, len(rail)-1)]
            dx = b.co.x - a.co.x
            da = (b.co - left.co) * (dx / (b.co.x - left.co.x))
            db = (right.co - a.co) * (dx / (right.co.x - a.co.x))
            row = [a]
            for t in np.arange(1, steps) / steps:
                # Non-uniform cubic Hermite spline through the original sections.
                point = a.co.lerp(b.co, t*t*(3-2*t)) + (da*(1-t) - db*t) * (t*(1-t))
                v = bm.verts.new(point)
                v[shade] = a[shade].lerp(b[shade], t)
                row.append(v)
            rows.append(row + [b])
        for row in rows:
            edge = bm.edges.get((row[0], row[-1]))
            for face in list(edge.link_faces):
                tip = next(v for v in face.verts if v not in edge.verts)
                if any(tip in other for other in rows):
                    continue
                for a, b in zip(row, row[1:]):
                    oriented(bm, face, (a, b, tip))
                bm.faces.remove(face)
        for lower, upper in zip(rows, rows[1:]):
            corners = {lower[0], lower[-1], upper[0], upper[-1]}
            old = {f for v in corners for f in v.link_faces if set(f.verts) <= corners}
            assert len(old) == 2
            for a, b, c, d in zip(lower, lower[1:], upper, upper[1:]):
                oriented(bm, next(iter(old)), (a, b, c))
                oriented(bm, next(iter(old)), (c, b, d))
            for f in old:
                bm.faces.remove(f)
    for edge in list(bm.edges):
        if not edge.link_faces:
            bm.edges.remove(edge)


def oriented(bm, source, vertices):
    f = bm.faces.new(vertices, source)
    f.normal_update()
    if f.normal.dot(source.normal) < 0:
        f.normal_flip()


def rebuild_rear():
    for name in ('body_tailgate', 'body_quarter_L', 'body_quarter_R'):
        mesh = bpy.data.objects[name].data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.normal_update()
        shade = bm.verts.layers.float_vector['shade']
        if name == 'body_tailgate':
            # The black closure under the spoiler pierced its painted tip.
            for v in bm.verts:
                x, y, z = v.co
                if abs(abs(x)-.554) < .0001 and abs(y-1.44) < .0001 and abs(z-.744) < .0001:
                    v.co.z = .709
            crease(bm, shade)
            window_trim(bm)
        else:
            lamp_corner(bm, shade)
            quarter_flank(bm, shade, 1 if name.endswith("_L") else -1)
        sweep(bm, shade, name == "body_tailgate", -1 if name.endswith("_R") else 1)
        if name.startswith("body_quarter_"):
            roof_return(bm, shade, 1 if name.endswith("_L") else -1)
        bm.to_mesh(mesh)
        mesh.update()
        bm.free()

    rear_joins()
    lamp_shelf()
    pillar_vents()


def basis(t, spans):
    """Uniform cubic B-spline basis, including the two end spans."""
    x = t * spans
    i = np.clip(np.floor(x).astype(int), 0, spans - 1)
    u = x - i
    out = np.zeros((len(t), spans + 3))
    out[np.arange(len(t))[:, None], i[:, None] + np.arange(4)] = np.column_stack((
        (1-u)**3, 4-6*u*u+3*u**3, 1+3*u+3*u*u-3*u**3, u**3)) / 6
    return out


def sweep(bm, shade, gate, side):
    # Project onto a plane facing the sloping sheet. Fit height over this plane,
    # leaving the roof return, lamp corners and window seals out of the fit.
    lip = bm.faces.layers.bool['lip']
    normal = Vector((0, .55, .84) if gate else (.84*side, .21, .5)).normalized()
    u = Vector((0, 0, 1)).cross(normal).normalized()
    frame = np.array([u * side, normal.cross(u), normal])
    faces = set()
    for f in bm.faces:
        x, y, z = f.calc_center_median()
        if f[lip] or f.material_index or f.normal.dot(normal) < .68:
            continue
        if (.393 < z < .447 if gate else .414 < z < .735 and y + 1.45*z < 2.405):
            faces.add(f)
    # Use only the contiguous main sheet, excluding disconnected trim.
    group = {max(faces, key=lambda f: f.calc_area())}
    pending = list(group)
    while pending:
        for e in pending.pop().edges:
            for f in e.link_faces:
                if f in faces and f not in group:
                    group.add(f)
                    pending.append(f)
    faces = group
    verts = sorted({v for f in faces for v in f.verts}, key=lambda v: v.index)
    xyz = np.array([v.co for v in verts]) @ frame.T
    uv = xyz[:, :2]
    low, size = uv.min(0), np.ptp(uv, axis=0)
    spans = np.maximum(1, np.rint(size / .105).astype(int))

    def design(points):
        a, b = (basis(t, k) for t, k in zip(((points-low)/size).T, spans))
        return (a[:, :, None] * b[:, None, :]).reshape(len(points), -1)

    # Regularise second differences to keep poorly sampled corners from curling.
    matrix = design(uv)
    net = np.eye(matrix.shape[1]).reshape(*list(spans+3), -1)
    penalty = np.vstack([np.diff(net, 2, axis=i).reshape(-1, matrix.shape[1]) for i in (0, 1)])
    weights = np.linalg.solve(matrix.T @ matrix + .00045 * penalty.T @ penalty, matrix.T @ xyz[:, 2])

    # Constrained Delaunay triangulation of a regular sampling of the new surface.
    # Retain every original edge around the patch, including any holes.
    from mathutils.geometry import delaunay_2d_cdt
    index = {v: i for i, v in enumerate(verts)}
    triangles = np.array([[index[v] for v in f.verts] for f in faces])
    a, b, c = uv[triangles].transpose(1, 0, 2)
    inverse = np.linalg.inv(np.stack((b-a, c-a), axis=2))

    def inside(p):
        s, t = np.einsum('ijk,ik->ij', inverse, p-a).T
        return np.any((s >= -1e-6) & (t >= -1e-6) & (s+t <= 1.000001))

    edges = [e for e in bm.edges if sum(f in faces for f in e.link_faces) == 1]
    boundary = sorted({v for e in edges for v in e.verts}, key=lambda v: v.index)
    ids = {v: i for i, v in enumerate(boundary)}
    constraints = [tuple(ids[v] for v in e.verts) for e in edges]
    rim = uv[[index[v] for v in boundary]]
    start, end = rim[np.array(constraints)].transpose(1, 0, 2)
    line = end-start
    points = []
    step = .032 if gate else .037
    for p in np.mgrid[0:size[0]:step, 0:size[1]:step].reshape(2, -1).T + low + step/2:
        t = np.clip(((p-start)*line).sum(1)/(line*line).sum(1), 0, 1)
        if inside(p) and np.linalg.norm(p-start-t[:, None]*line, axis=1).min() > .014:
            points.append(p)
    p = np.array(points)
    flat = np.vstack((rim, p))
    _, _, tris, sources, _, _ = delaunay_2d_cdt([Vector(q) for q in flat], constraints, [], 0, 1e-7)
    assert all(len(s) == 1 for s in sources)
    selected = []
    for tri in tris:
        ids = [sources[i][0] for i in tri]
        if inside(flat[ids].mean(0)):
            selected.append(ids)
    assert len(selected) == len(faces) + 2*(len(flat)-len(verts))
    h = design(p) @ weights
    # Fit the supplied paint normals on the same basis. This preserves the
    # reflection across the edges where the glass return meets the sheet.
    given = np.array([v[shade] for v in verts])
    valid = given @ np.array(normal) > .65
    fit = matrix[valid]
    field = np.linalg.solve(fit.T @ fit + .03 * penalty.T @ penalty, fit.T @ given[valid])
    normals = design(p) @ field
    # Ease into the existing rim over the last two grid intervals.
    for i, point in enumerate(p):
        t = np.clip(((point-start)*line).sum(1)/(line*line).sum(1), 0, 1)
        distance = np.linalg.norm(point-start-t[:, None]*line, axis=1).min()
        w = min(1., distance / (2*step))
        w = w*w*(3-2*w)
        st = np.einsum('ijk,ik->ij', inverse, point-a)
        bary = np.column_stack((1-st.sum(1), st))
        j = bary.min(1).argmax()
        old = bary[j] @ given[triangles[j]]
        if old @ np.array(normal) > .6:
            normals[i] = w*normals[i] + (1-w)*old
        h[i] = w*h[i] + (1-w)*(bary[j] @ xyz[triangles[j], 2])
        if gate:
            # Sections through the high-res car show a lower crown under the
            # glass, most at the centre. Taper to zero at the lamp corners.
            h[i] -= .003 * w * max(0., 1 - (point[0] / .59)**2)
    nodes = list(boundary)
    for co, n in zip(np.column_stack((p, h)) @ frame, normals):
        v = bm.verts.new(co)
        v[shade] = Vector(n).normalized()
        nodes.append(v)
    bmesh.ops.delete(bm, geom=list(faces), context='FACES_ONLY')
    for tri in selected:
        f = bm.faces.new([nodes[i] for i in tri])
        f.smooth = True
        f.normal_update()
        if f.normal.dot(normal) < 0:
            f.normal_flip()
    for e in list(bm.edges):
        if not e.link_faces:
            bm.edges.remove(e)
    for v in verts:
        if not v.link_edges:
            bm.verts.remove(v)


def window_trim(bm):
    # Outer and inner arcs in mm, from the sloping sides into the bottom run.
    # The inner edge is shared with the glass. Keep the seal proud of the paint.
    arcs = {
        (586, 1833): (589, 1834, 496), (589, 1868): (591, 1864, 481),
        (584, 1892): (579, 1894, 467), (566, 1902): (551, 1905, 461),
        (569, 1834): (566, 1835, 490), (571, 1867): (568, 1859, 478),
        (568, 1883): (561, 1874, 471), (560, 1887): (540, 1882, 467),
    }
    for v in bm.verts:
        x, y, z = (round(value * 1000) for value in v.co)
        # Bring the painted flange behind the rounded seal, hiding the
        # square corner of the original aperture from both rear views.
        if (abs(x), y, z) in ((587, 1895, 454), (587, 1899, 451), (585, 1899, 447)):
            v.co.x -= np.sign(x) * (.009 if z == 454 else .024)
            if z == 454:
                v.co.y -= .016
                v.co.z += .009
        if z < 448 or not any(f.material_index == 1 for f in v.link_faces):
            continue
        if (abs(x), y) in arcs:
            a, b, c = arcs[abs(x), y]
            v.co = Vector((a if x > 0 else -a, b, c)) / 1000
        elif y >= 1900:
            v.co.z += .006 if any(f.material_index == 2 for f in v.link_faces) else .002
            if any(f.material_index == 2 for f in v.link_faces):
                v.co.y -= .006
        elif 1510 < y < 1830 and abs(x) > 490:
            v.co.z += .006
            v.co.x += np.sign(x) * (-.004 if any(f.material_index == 2 for f in v.link_faces) else .003)


def lamp_corner(bm, shade):
    # Fair the painted shoulder only, stopping at the lamp recess and folded edges.
    lip = bm.faces.layers.bool['lip']
    skin = [v for v in bm.verts if v.co.y > 1.84 and v.co.z > .325 and abs(v.co.x) > .62
            and v[shade].z > .15 and any(not f[lip] and not f.material_index for f in v.link_faces)]
    for _ in range(2):
        changes = {}
        for v in skin:
            x, y, z = v.co
            weight = np.clip(min((y-1.90)/.055, (z-.335)/.024), 0., 1.)
            if weight:
                n = Vector()
                for other in skin:
                    d = (v.co-other.co).length
                    if d < .075 and v[shade].dot(other[shade]) > .3:
                        n += other[shade] * np.exp(-(d/.038)**2)
                changes[v] = v[shade].lerp(n.normalized(), weight).normalized()
        for v, n in changes.items():
            v[shade] = n


def roof_return(bm, shade, side):
    # The side reference shows a narrow drip rail continuing past the door.
    # Lift the pillar under it, then roll off towards the existing hatch seam.
    # Each station carries the painted edge and the return folded under the roof.
    stations = {
        1138: (570, 771), 1202: (566, 766), 1221: (565, 764),
        1276: (562, 757), 1297: (561, 754), 1386: (556, 739),
    }
    lip = bm.faces.layers.bool['lip']
    for v in bm.verts:
        x, y, z = (round(value * 1000) for value in v.co)
        folded = all(f[lip] for f in v.link_faces)
        if folded:
            y = {1137: 1138, 1201: 1202}.get(y, y)
            if y == 1234 and z == 748:
                v.co.z = .762
                continue
        if y not in stations or not (550 <= abs(x) <= 572 and z >= 720):
            continue
        width, height = stations[y]
        v.co.x = side * (width - (5 if folded else 0)) / 1000
        v.co.z = (height - (1 if folded else 0)) / 1000
        if not folded:
            v[shade] = Vector((side * .89, .12, .45)).normalized()


def quarter_flank(bm, shade, side):
    """Sweep the flare into the tail lamp, preserving the folded lamp and arch edges."""
    lip = bm.faces.layers.bool['lip']
    # Widths in mm along the car, at 100 mm intervals starting at y=1400.
    # Rails follow the outer crease, the shoulder at z=240 and the window belt.
    rails = np.array([[870, 868, 861, 844, 818, 777, 713, 650],
                      [808, 805, 800, 791, 776, 757, 724, 690],
                      [783, 779, 768, 758, 747, 732, 724, 712]])

    def crease_height(y):
        return 184 - 14 * np.clip((y-1550)/400, 0, 1)

    def surface(y, z):
        outer, shoulder, belt = rails @ basis((y-1500)/500, 5).T
        crest = crease_height(y)
        # Intersect the flared face with the sloping upper sheet. Round the
        # two bends separately so the shelf narrows as it reaches the lamp.
        face = outer + (crest-z)*.015
        shelf = outer - (z-crest)*1.12
        upper = shoulder + (belt-shoulder)*(np.maximum(z, crest)-240)/80
        folded = (face + shelf - np.hypot(face-shelf, 5))*.5
        return np.minimum(face, (folded + upper + np.hypot(folded-upper, 10))*.5)

    skin = [v for v in bm.verts if 1.50 < v.co.y < 1.956 and .069 < v.co.z < .35
            and side*v[shade].x > .6 and abs(v.co.x) > .71
            and any(not f[lip] and not f.material_index for f in v.link_faces)]
    x, y, z = np.array([v.co[:] for v in skin]).T * 1000
    width = surface(y, z)
    dy = (surface(y+1, z)-surface(y-1, z))*.5
    dz = (surface(y, z+1)-surface(y, z-1))*.5

    def fade(t):
        t = min(1., max(0., t))
        return t*t*(3-2*t)

    for i, v in enumerate(skin):
        blend = fade((y[i]-1500)/130)*fade((350-z[i])/55)
        move = blend*fade((1956-y[i])/48)*fade((z[i]-72)/45)
        v.co.x += side*.001*move*(width[i]-side*x[i])
        # Keep the highlight on the upper side of the fold all the way
        # to the light, even where the shelf becomes narrower than one face.
        line = crease_height(y[i])
        above = fade((z[i]-line+5)/10)
        slope = .02 + (max(-dz[i], .48) - .02) * above
        normal = Vector((side, -dy[i], slope)).normalized()
        v[shade] = v[shade].lerp(normal, blend).normalized()


def lamp_shelf():
    """Continue the painted ledge under the rear lenses before turning into the sides."""
    bumper = bpy.data.objects['body_bumper_rear'].data
    paint = bumper.materials.find('paint')
    outer = {i for f in bumper.polygons if f.material_index == paint for i in f.vertices}
    for i in outer:
        p = bumper.vertices[i].co
        x, y, z = abs(p.x), p.y, p.z
        if x < .60 or y < 1.86 or z < -.12:
            continue
        # The inner edge of the ledge turns more sharply than the bumper face.
        inset = np.interp(y, [1.86, 1.945, 1.996, 2.028, 2.042], [0, .068, .043, .013, 0])
        wrap = np.interp(x, [.60, .685, .745, .770, .796, .82], [0, .009, .032, .038, .027, 0])
        fade = np.interp(z, [-.12, -.068, -.008, .04], [0, .35, .9, 1])
        edge = np.interp(y, [1.86, 1.93], [0, 1])
        inner = np.interp(x, [.60, .672, .725, .760, .79], [2.05, 2.028, 1.996, 1.945, 1.89])
        if z > .058 and y < inner + .008:
            p.y += inset
            p.z += np.interp(x, [.675, .725, .760, .79], [0, .001, .003, 0])
        else:
            p.y += wrap * fade * edge
    bumper.update()


def rear_joins():
    # The black closure must sit behind both lips. At the wheel end the
    # bumper turns in sooner than the wing, exposing the bottom of the strip.
    bumper = bpy.data.objects['body_bumper_rear'].data
    black = bumper.materials.find('black')
    wall = {i for f in bumper.polygons if f.material_index == black for i in f.vertices}
    for i in wall:
        p = bumper.vertices[i].co
        if abs(p.x) > .72 and .049 < p.z < .076 and 1.59 < p.y < 1.96:
            inset = .017 * np.clip((1.90-p.y)/.21, 0, 1)
            # Lean the closure out towards the lower fold of the wing.
            if p.z > .07:
                rim = np.interp(p.y, [1.60, 1.65, 1.69, 1.75, 1.81, 1.85, 1.905, 1.956],
                                     [.862, .855, .848, .832, .812, .797, .772, .736])
                p.x = np.sign(p.x)*rim
                p.z = .070 + .002 * np.clip((p.y-1.69)/.12, 0, 1)
            else:
                p.x -= np.sign(p.x)*inset
    # Bring the painted shelf closer to the wing where it widens towards
    # the tail, leaving the bottom of the bumper and the arch untouched.
    for v in bumper.vertices:
        x, y, z = v.co
        if v.index not in wall and abs(x) > .70 and y > 1.71 and z > .025:
            rise = np.clip((y-1.71)/.12, 0, 1)*np.clip((2.02-y)/.08, 0, 1)
            v.co.z += .003 * rise * np.clip((z-.025)/.035, 0, 1)
    bumper.update()

    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_quarter_'+suffix].data
        shade = mesh.attributes['shade'].data
        for v in mesh.vertices:
            x, y, z = v.co
            x *= side
            # Ease the return above the lamp into a rounded corner. Keep
            # the underside tucked behind the rubber seal.
            if .647 < x < .748 and y > 1.93 and .338 < z < .388:
                n = shade[v.index].vector
                if not n.length or n.z < -.75:
                    continue
                t = np.clip((y-1.935)/.035, 0, 1)*np.clip((.385-z)/.023, 0, 1)
                angle = np.clip((y-1.98 + .8*(.732-x))/.065, 0, 1)*1.48 + .09
                target = Vector((side*np.cos(angle), np.sin(angle), .68)).normalized()
                n[:] = n.lerp(target, t).normalized()
                v.co.z += np.clip((y-1.98)/.03, 0, 1)*max(0, .344-z)*.45
        mesh.update()


def pillar_vents():
    """Twin recessed slots in a dark moulding beside each rear quarter light."""
    # Lateral section of the pillar, measured between the belt and roof in mm.
    levels = np.arange(380, 741, 20)
    widths = [755, 746, 737, 726, 718, 709, 699, 692, 682, 673,
              663, 653, 641, 629, 617, 605, 594, 584, 575]
    controls = np.linalg.lstsq(basis((levels-380)/360, 5), widths, rcond=None)[0]

    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_quarter_'+suffix].data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        black = mesh.materials.find('black')
        # The original insert is an isolated painted strip with black grooves.
        pending = [v for v in bm.verts if v.co.z > .38 and
                   any(f.material_index == black for f in v.link_faces)]
        old = set(pending)
        while pending:
            v = pending.pop()
            for e in v.link_edges:
                other = e.other_vert(v)
                if other not in old:
                    old.add(other)
                    pending.append(other)
        assert old and all(v.co.z > .37 and v.co.y > 1.1 for v in old)
        bmesh.ops.delete(bm, geom=list(old), context='VERTS')
        if mesh.materials.find('dark') < 0:
            mesh.materials.append(bpy.data.materials['dark'])
        dark = mesh.materials.find('dark')
        # Profile measured rearwards from the window. Fold the outer edges
        # under the skin and leave a raised divider between the two channels.
        profile = [(-14,-18), (-14,1), (0,7), (4,11), (14,11), (18,9), (21,2),
                   (36,2), (39,10), (44,12), (51,12), (54,9), (57,2),
                   (72,2), (76,9), (80,11), (86,11), (90,7), (90,-9)]
        rows = []
        for z, depth, bevel in [(382,0,4), (386,0,0), (393,0,0), (397,1,0),
                                 *[(h,1,0) for h in range(430, 711, 45)],
                                 (727,1,0), (731,0,0), (737,0,0), (740,0,4)]:
            t = (z-380)/360
            section = (basis(np.array([t]), 5) @ controls)[0]
            row = []
            for u, h in profile:
                x = section + 3 + 5*t**6 + (h if u < 0 or h < 0 else 10+(h-10)*depth-bevel)
                y = 1395-269*t + bevel + u*(1-.09*t-2*bevel/90)
                row.append(bm.verts.new((side*x*.001, y*.001, z*.001)))
            if rows:
                for i in range(len(row)-1):
                    face = [rows[-1][i], rows[-1][i+1], row[i+1], row[i]]
                    f = bm.faces.new(face if side == 1 else face[::-1])
                    f.material_index = black if i < 2 or (depth and i in (5, 6, 7, 11, 12, 13)) else dark
                    f.smooth = True
                    for e in f.edges:
                        if e.verts[0].co.z != e.verts[1].co.z:
                            e.smooth = False
            rows.append(row)
        for row, direction in ((rows[0], -side), (rows[-1], side)):
            f = bm.faces.new(row if direction == 1 else row[::-1])
            f.material_index = black
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
