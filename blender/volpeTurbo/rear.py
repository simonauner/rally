"""Rebuild Volpe's rear sweeps on the game mesh, after the pressed lines have been added."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector

from volpeTurbo.rear_flare import rear_flares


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
        if name == 'body_tailgate':
            tailgate_ledge(bm, shade)
        else:
            roof_return(bm, shade, 1 if name.endswith("_L") else -1)
        bm.to_mesh(mesh)
        mesh.update()
        bm.free()

    rear_flares()
    rear_joins()
    lamp_shelf()
    rear_lenses()
    pillar_vents()
    ledge_corners()
    for side, suffix in ((1, "L"), (-1, "R")):
        pillar_ridge(bpy.data.objects["body_quarter_"+suffix].data, side)
    roof_spoiler()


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


def rear_lenses():
    """Keep the original wrap, gasket and four screws (img-rally-rear-detail)."""
    for suffix in ('L', 'R'):
        obj = bpy.data.objects['taillight_'+suffix]
        world = obj.matrix_world
        inv = world.inverted()
        mesh = obj.data
        # Reprofile the joined fields in one pass so their walls stay closed.
        # The lower reflector spans about a third of the rear-facing panel.
        for v in mesh.vertices:
            p = world @ v.co
            x, d, h = abs(p.x)*1000, p.y*1000, p.z*1000
            if d < 1960:
                continue
            if h < 170 and d > 2020:
                shift = np.interp(x, [565, 604, 610, 645], [0, 13, 13, 0])
                p.x += np.sign(p.x)*shift*.001
            # The central amber field stops just below the upper screw.
            # Keep the lower row and the top and bottom seals in place.
            p.z += .001*np.interp(h, [168, 213, 258, 261, 296, 310], [0, 2, 5, 5, 2, 0])
            v.co = inv @ p
        mesh.update()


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


def ledge_section(x):
    """Rearward distance and height in mm, from glass apron to plate recess."""
    # The upper edge in dscr0000_(236) follows the bow of the hatch.
    # REC13954-1_51 shows the short upright face and the lip above the lamps.
    u = (x/635)**2
    y = 2070-32*u-10*u**3
    z = 388-13*u
    bottom = 346-3*u
    depth = 16-13*u*u
    row = []

    def bend(a, b, c):
        for t in (0, .5, 1):
            p = (1-t)*a+t*b
            q = (1-t)*b+t*c
            row.append((p+t*(q-p), q-p))

    crest = Vector((y, z))
    foot = Vector((2070-31*u-6*u*u, bottom))
    slope = Vector((1, -.58+.04*u))
    face = foot-crest
    for distance in (61, 35, 15):
        row.append((crest-distance*slope, slope))
    bend(crest-6*slope, crest, crest+face.normalized()*5)
    row.append(((crest+foot)*.5, face))
    turn = Vector((-depth, -4))
    bend(foot-face.normalized()*3, foot, foot+turn.normalized()*3)
    root = foot+turn
    bend(root-turn.normalized()*min(2, depth*.3), root, root+Vector((0, -3)))
    return row


def tailgate_ledge(bm, shade):
    """Loft the stamped edge across the hatch, retaining the glass and lamp seams."""
    from mathutils.geometry import delaunay_2d_cdt

    lip = bm.faces.layers.bool['lip']
    skin = {f for f in bm.faces if not f[lip] and not f.material_index
            and all(v.co.y > 1.88 and .313 < v.co.z < .450 for v in f.verts)}
    border = {loop.vert: loop.link_loop_next.vert for f in skin for loop in f.loops
              if sum(g in skin for g in loop.edge.link_faces) == 1}
    boundary = [min(border, key=lambda v: v.co.x)]
    while border:
        boundary.append(border.pop(boundary[-1]))
    closing = boundary.pop()
    assert closing == boundary[0]
    bmesh.ops.delete(bm, geom=list(skin), context='FACES')
    verts = list(boundary)
    edges = []
    previous = {}
    stations = (0, 70, 140, 210, 280, 350, 420, 480, 530, 565, 590, 606, 620, 628)
    for x in sorted(set(stations) | {-s for s in stations}):
        left, right = ledge_section(x-1), ledge_section(x+1)
        current = {}
        for j, ((y, z), (dy, dz)) in enumerate(ledge_section(x)):
            if abs(x) > 590 and j > 9:
                continue
            current[j] = len(verts)
            if j in previous:
                edges.append((previous[j], len(verts)))
            v = bm.verts.new(Vector((x, y, z))*.001)
            verts.append(v)
            # Cross the transverse spline tangent with the profile tangent.
            along_y, along_z = (right[j][0]-left[j][0])*.5
            normal = Vector((along_y*dz-along_z*dy, -dz, dy)).normalized()
            # The underside ends in the lamp seal. Roll the small return
            # into the upright face before the last two sections.
            if j >= 8 and abs(x) > 590:
                normal = normal.slerp(Vector((x*.0002, 1, 0)).normalized(), (abs(x)-590)/44)
            v[shade] = normal
        previous = current

    for v in boundary:
        x, y, z = v.co*1000
        if abs(x) > 625 and y > 2020 and 342 < z < 380:
            # Follow the panel cut, without borrowing the folded lip normal.
            t = np.clip((z-369)/10, 0, 1)
            v[shade] = Vector((x*.00024, 1-.45*t, .85*t)).normalized()

    # A shallow oblique projection keeps the small undercut single-valued.
    uv = [Vector((v.co.x, .1*v.co.y-v.co.z))*1000 for v in verts]
    out = delaunay_2d_cdt(uv, edges, [list(range(len(boundary)))], 1, 1e-5)
    assert len(out[0]) == len(verts)
    mapped = [verts[indices[0]] for indices in out[3]]
    for tri in out[2]:
        f = bm.faces.new([mapped[i] for i in tri])
        f.smooth = True
    bm.normal_update()
    assert all(e.is_contiguous for v in verts[len(boundary):] for e in v.link_edges)


def ledge_corners():
    """Continue the rolled hatch edge over the fixed panel above each lamp."""
    for name in ('body_tailgate', 'body_quarter_L', 'body_quarter_R'):
        mesh = bpy.data.objects[name].data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        shade = bm.verts.layers.float_vector['shade']
        lip = bm.faces.layers.bool['lip']
        for side in ((1, -1) if name == 'body_tailgate' else
                     (1,) if name.endswith('_L') else (-1,)):
            def mirrored(p):
                return Vector((side*p[0], p[1], p[2]))

            if name == 'body_tailgate':
                # Keep the cut vertical through the roll. Use the same profile
                # samples as the last full station, including its tangents.
                # Continue the shadow of the folded hatch cut up to the glass.
                for f in bm.faces:
                    x, y, z = f.calc_center_median()
                    if f[lip] and 1.51 < y < 1.95 and .413 < z < .69 and side*x > .54+.19*(y-1.51):
                        f.material_index = mesh.materials.find('black')
                section = ledge_section(634)
                black = mesh.materials.find('black')
                fold = {}
                for v in bm.verts:
                    x, y, z = v.co*1000
                    if 630 < side*x < 663 and y > 1975 and 338 < z < 406:
                        for f in v.link_faces:
                            if f[lip]:
                                f.material_index = black
                        if 386 < z < 389:
                            fold['upper'] = v
                        elif 376 < z < 377:
                            fold['inner'] = v
                        elif 377 < z < 378:
                            fold['edge'] = v
                        elif 379 < z < 380:
                            fold['back'] = v
                        if 2000 < y < 2015 and z < 352 and side*x < 644:
                            v.co.x = side*.633
                    if not (631 < side*x < 641 and y > 2019 and 338 < z < 381):
                        continue
                    if any(not f[lip] and not f.material_index for f in v.link_faces):
                        j = 3 if z > 376 else 4 if z > 371 else 5 if z > 367 else 6
                        if z < 351:
                            j = 7 if z > 345 else 8 if z > 342 else 9
                        (py, pz), (dy, dz) = section[j]
                        if j == 9:
                            py, pz = 2030+(z-339)*.75, z
                        v.co = mirrored((634-max(0, 341-z)*.6, py, pz))*.001
                        tangent = Vector((dy, dz)).normalized()
                        normal = (.16, -tangent.y, tangent.x) if j < 7 else (.13, 1, -.06)
                        v[shade] = mirrored(normal).normalized()
                    else:
                        # Keep the two layers of the return distinct even
                        # after the integer millimetre export.
                        v.co.x = side*(633 - .45*(side*x-634))*.001
                        v.co.y -= .004
                # Close the short missing return between the sloping cut
                # below the window and the upright fold above the light.
                fold['back'].co = mirrored((633, 2019, 374))*.001
                a, b, c, d = (fold[k] for k in ('upper', 'edge', 'back', 'inner'))
                for tri in ([a,b,d], [b,c,d]):
                    f = bm.faces.new(tri)
                    if any(e.is_manifold and not e.is_contiguous for e in f.edges):
                        f.normal_flip()
                    f[lip] = True
                    f.material_index = black
                    assert all(not e.is_manifold or e.is_contiguous for e in f.edges)
                continue

            # Locate the cast perimeter in millimetres, independent of vertex order.
            original = {v: v.co.copy() for v in bm.verts}
            def at(x, y, z):
                p = mirrored((x, y, z))*.001
                v = min(original, key=lambda a: (original[a]-p).length_squared)
                assert (original[v]-p).length < .0012, (name, p, v.co)
                return v

            seam = [at(*p) for p in ((646,2009,387), (637,2021,379), (627,2030,368),
                                     (624,2031,364), (618,2031,352), (629,2032,344))]
            top = at(690,2007,383)
            outer = [at(*p) for p in ((704,1995,387), (718,1995,379), (725,1998,368),
                                      (728,2004,350), (731,2023,343))]
            first, last = at(673,2033,343), at(717,2031,343)
            core = [at(*p) for p in ((697,2015,376), (698,2020,368), (703,2022,350),
                                     (699,2021,361), (679,2027,350), (648,2032,364))]
            bmesh.ops.delete(bm, geom=core, context='VERTS')
            bmesh.ops.delete(bm, geom=[bm.faces.get((seam[0], seam[1], top))], context='FACES')

            def split(a, b):
                return bmesh.utils.edge_split(bm.edges.get((a, b)), a, .5)[1]

            outer.insert(2, split(outer[1], outer[2]))
            # Each column follows the crown, radius and upright face down
            # to the rubber seal. The outer columns turn forward around it.
            cols = [
                [(638,2021.4,378.1), (638,2026.1,374.5), (638,2028.2,370),
                 (638,2029.9,359), (638,2032.4,343)],
                [(672,2016,377), (672,2021,373.5), (673,2023.5,369),
                 (673,2027,358), (673,2032,343)],
                [(692,2012,376.5), (693,2017,373), (694,2019.5,368),
                 (695,2024,357), (695,2032,343)],
                [(704,2007,376.5), (706,2012,373), (708,2015,368),
                 (712,2021,356), (717,2030,343)],
                [(713,2001,377), (716,2005,373), (718,2008,368),
                 (722,2015,356), (726,2027,343)],
                [(718,1995,379), (722,1996,374), (725,1998,368),
                 (728,2006,354), (731,2022,343)],
            ]
            upper = [seam[0], split(seam[0], top), top, split(top, outer[0]), outer[0]]
            upper.insert(3, split(top, upper[3]))
            lower = [seam[-1], first, split(first, last), last, split(last, outer[-1]), outer[-1]]
            grid = [seam] + [[upper[i]]+[bm.verts.new() for _ in range(4)]+[lower[i]]
                             for i in range(1, 5)] + [outer]
            for i, col in enumerate(grid):
                for v, p in zip(col[1:], cols[i]):
                    v.co = mirrored(p)*.001
            for i, col in enumerate(grid):
                for j, v in enumerate(col):
                    a = grid[max(0,i-1)][j].co
                    b = grid[min(5,i+1)][j].co
                    d = col[min(5,j+1)].co-col[max(0,j-1)].co
                    normal = side*(b-a).cross(d).normalized()
                    if i == 0:
                        normal = mirrored(((.13,.47,.87), (.13,.47,.87), (.17,.76,.62),
                                           (.18,.97,.14), (.16,.98,.14), (.13,1,0))[j]).normalized()
                    # Blend the section tangents around the corner. Avoid
                    # weighting normals by the uneven spacing of the seal.
                    if i:
                        lateral = (0, .17, .28, .49, .75, .91)[i]
                        rise = (.87, .87, .62, .14, .14, .14)[j]
                        profile = mirrored((lateral, (1-lateral**2)**.5, 0))
                        profile = profile*(1-rise**2)**.5 + Vector((0, 0, rise))
                        normal = profile.slerp(normal, .20 if i < 5 else .50)
                    v[shade] = normal
                    if i and j:
                        quad = [grid[i-1][j-1], col[j-1], v, grid[i-1][j]]
                        bm.faces.new(quad[::side]).smooth = True
            # Fold the fixed panel away from the hatch behind the 4 mm gap.
            for old, new in [
                ((635,2020,377), (639,2019,375)), ((628,2023,372), (639,2021,372)),
                ((625,2028,369), (639,2023,370)), ((621,2030,363), (639,2025,359)),
                ((614,2031,350), (639,2026,352)), ((626,2031,344), (639,2027,344)),
                ((633,2027,341), (639,2028,341)), ((632,2027,341), (638,2026,341))]:
                at(*old).co = mirrored(new)*.001
            for v in seam + [at(656, 1993, 395), at(662, 1976, 405)]:
                for f in v.link_faces:
                    if f[lip]:
                        f.material_index = mesh.materials.find('black')
            bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts)>3])
            assert all(e.is_contiguous for col in grid[1:-1] for v in col[1:-1] for e in v.link_edges)

        # The cast cut bowed out over the light. Fair the cut up to the
        # window apron, keeping the folded inner edges behind the gap.
        gate = name == 'body_tailgate'
        for v in bm.verts:
            x, y, z = v.co*1000
            if not (640 < abs(x) < 664 and 1933 < y < 2011 and 383 < z < 427):
                continue
            if not any(f[lip] for f in v.link_faces):
                continue
            edge = any(not f[lip] and not f.material_index for f in v.link_faces)
            offset = 0 if edge and gate else 4 if edge else 2
            v.co.x = np.sign(x)*(.634 + .00004*(2022-y) + .001*offset)
            if edge:
                for f in v.link_faces:
                    if f[lip]:
                        f.material_index = mesh.materials.find('black')
        bm.normal_update()
        bm.to_mesh(mesh)
        mesh.update()
        bm.free()


def pillar_ridge(mesh, side):
    """Loft the narrow raised shoulder beside the hatch down to the lamp cap."""
    from mathutils.geometry import delaunay_2d_cdt

    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']

    def inside(v):
        x, y, z = v.co*1000
        return y > 1460 and z > 404 and side*x-.7*(z+.6*y-1590) < 705+.17*(y-1600)

    skin = {f for f in bm.faces if not f[lip] and not f.material_index
            and all(inside(v) for v in f.verts)}
    rim = {e for f in skin for e in f.edges if sum(g in skin for g in e.link_faces) == 1}
    boundary = [min((v for e in rim for v in e.verts), key=lambda v: v.co.y)]
    while rim:
        edge = next(e for e in boundary[-1].link_edges if e in rim)
        rim.remove(edge)
        boundary.append(edge.other_vert(boundary[-1]))
    assert boundary.pop() == boundary[0]
    seam = sorted((v for v in boundary if any(f[lip] for f in v.link_faces)), key=lambda v: v.co.y)
    bmesh.ops.delete(bm, geom=list(skin), context='FACES')

    # Cubic Hermite stations measured along the fixed side of the panel cut.
    # Columns are longitudinal distance, half-width, height and crown width (mm).
    controls = np.array([
        (1508,550,707,9), (1523,553,696,12), (1537,561,678,15),
        (1558,568,660,17), (1631,586,615,19), (1663,593,596,20),
        (1730,606,557,21), (1792,618,520,22), (1822,626,502,23),
        (1865,636,477,26), (1895,641,458,28), (1940,642,428,32),
        (1976,640,405,37)], dtype=float)
    stations, values = controls[:, 0], controls[:, 1:]
    slopes = np.gradient(values, stations, axis=0)

    def profile(y):
        i = np.clip(np.searchsorted(stations, y)-1, 0, len(stations)-2)
        h = stations[i+1]-stations[i]
        t = (y-stations[i])/h
        x, z, w = (values[i]+t*t*(3-2*t)*(values[i+1]-values[i])
                   + h*t*(1-t)*((1-t)*slopes[i]-t*slopes[i+1]))
        # Soft roll into a steep flank, then a shallow return to the pillar.
        return [Vector((side*(x+dx), y, z+dz)) for dx, dz in
                ((0,0), (w-4,2), (w,1), (w+3,-3), (w+5,-11),
                 (w+9,-17), (w+18,-23), (w+31,-33))]

    verts = list(boundary)
    edges = []
    last = {}
    rows = [(v.co.y*1000, v) for v in seam if 1.52 < v.co.y < 1.96]
    rows.extend((y, None) for y in (1592,1696,1728,1760,1839,1918,1960))
    for y, start in sorted(rows):
        before, points, after = profile(y-1), profile(y), profile(y+1)
        current = {}
        for j, p in enumerate(points):
            # Stop the outer rows before the retained roof and lamp edges.
            if (p.z < 407 or (y > 1900 and j > 6) or (y > 1950 and j > 2)
                    or (y > 1930 and j > 5) or (y < 1530 and j > 3) or (y < 1540 and j > 6)):
                continue
            if j == 0 and not start:
                continue
            if j == 0:
                v = start
                current[j] = boundary.index(v)
            else:
                v = bm.verts.new()
                current[j] = len(verts)
                verts.append(v)
                if j in last:
                    edges.append((last[j], current[j]))
                if j-1 in current:
                    edges.append((current[j-1], current[j]))
            v.co = p*.001
            across = (points[min(j+1,7)]-p).normalized() + (p-points[max(j-1,0)]).normalized()
            normal = side*across.cross(after[j]-before[j]).normalized()
            if y > 1895:
                cap = Vector((side*(.14+.45*j/7), .48, .85)).normalized()
                normal = normal.slerp(cap, .8*((y-1895)/70)**2)
            v[shade] = normal
        last = current

    # Oblique projection keeps the rounded crown and upright flank single-valued.
    uv = [Vector((v.co.x-side*.7*v.co.z, v.co.y))*1000 for v in verts]
    out = delaunay_2d_cdt(uv, edges, [list(range(len(boundary)))], 1, 1e-5)
    assert len(out[0]) == len(verts), (len(out[0]), len(verts))
    mapped = [verts[ids[0]] for ids in out[3]]
    for tri in out[2]:
        bm.faces.new([mapped[i] for i in tri]).smooth = True
    # Shade the folded return in the shadow of the hatch, leaving the
    # exposed crown painted. Continue the flange behind the roof junction.
    black = mesh.materials.find('black')
    for v in seam:
        for f in v.link_faces:
            if f[lip]:
                f.material_index = black
    spoiler_return(bm, lip, black, side)
    fold = sorted((v for v in bm.verts if 1.52 < v.co.y < 1.56 and v.co.z > .65
                   and any(e.is_boundary for e in v.link_edges)
                   and any(f[lip] for f in v.link_faces)), key=lambda v: v.co.y)
    previous = None
    for v in fold:
        inner = bm.verts.new(v.co + Vector((-side*.005, -.018, -.025)))
        if previous:
            a, b = previous
            edge = bm.edges.get((a, v))
            quad = [a, v, inner, b]
            if edge.link_loops[0].vert == a:
                quad.reverse()
            f = bm.faces.new(quad)
            f[lip] = True
            f.material_index = black
            bmesh.ops.triangulate(bm, faces=[f])
        else:
            # Close the triangular notch just below the spoiler mount.
            tip = bm.verts.new(v.co + Vector((-side*.004, -.010, -.005)))
            f = bm.faces.new([tip, v, inner][::side])
            f[lip] = True
            f.material_index = black
        previous = v, inner
    bm.normal_update()
    assert all(e.is_contiguous for v in verts[len(boundary):] for e in v.link_edges)
    bm.to_mesh(mesh)
    mesh.update()
    bm.free()


def spoiler_return(bm, lip, black, side):
    """Turn the inner edge of the roof rail down towards the spoiler root."""
    rail = sorted((v for v in bm.verts if 1.29 < v.co.y < 1.39
                   and .735 < v.co.z < .756 and .55 < side*v.co.x < .56
                   and any(e.is_boundary for e in v.link_edges)), key=lambda v: v.co.y)
    a, b = rail
    edge = bm.edges.get((a, b))
    points = [(550,1386,733), (545,1386,740), (554,1386,725)]
    c, d, e = [bm.verts.new(Vector((side*x, y, z))*.001) for x, y, z in points]
    reverse = edge.link_loops[0].vert == a
    for tri in ((a,b,d), (b,c,d), (b,e,c)):
        f = bm.faces.new(tri[::-1] if reverse else tri)
        f.material_index = black
        f[lip] = True


def rally_blade(bm, vertex, black):
    """img-rally-wing and both wing details. Coordinates in mm, y aft."""
    def loft(rows, colour=0, smooth=()):
        for a, b in zip(rows, rows[1:]):
            for j in range(len(a)):
                face = bm.faces.new([a[j-1], a[j], b[j], b[j-1]])
                face.material_index = colour
                face.smooth = j in smooth
        for row in (rows[0], rows[-1]):
            bm.faces.new(row).material_index = colour

    def section(x, profile):
        return [vertex(x, y, z) for y, z in profile]

    # Roll the two long edges of the inclined blade and bow it gently
    # across the hatch. Its rear face stays uninterrupted between the tips.
    foil = [(1468, 820), (1467, 827), (1524, 940), (1529, 944),
            (1543, 944), (1546, 940), (1489, 821), (1484, 818), (1473, 818)]
    rows = []
    for x in range(-540, 541, 90):
        t = (x/540)**2
        rows.append([vertex(x, y-18*t, z-14*t) for y, z in foil])
    loft(rows, smooth=(0, 1, 3, 4, 5, 7, 8))
    # The visible end plates turn down behind the blade. Black steel
    # brackets straddle the raised ends of the hatch above the window.
    tip = [(1444, 810), (1444, 818), (1502, 927), (1508, 932),
           (1594, 932), (1600, 926), (1584, 839), (1579, 834),
           (1482, 795), (1473, 796)]
    support = [(1452, 744), (1470, 797), (1516, 868), (1528, 868),
               (1557, 744)]
    for side in (-1, 1):
        loft([section(side*x, tip) for x in (537, 550)])
        loft([section(side*x, support) for x in (522, 540)], black)
        loft([section(side*x, [(1456, 739), (1456, 755), (1558, 755),
                               (1558, 739)]) for x in (513, 547)], black)
        for y, z in ((1519, 850), (1531, 773)):
            ring = [(y+5*np.cos(a), z+5*np.sin(a)) for a in np.arange(8)*np.pi/4]
            loft([section(side*x, ring) for x in (519, 543)], black)


def roof_spoiler():
    """Loft the blade and its two painted supports as one detachable part."""
    obj = bpy.data.objects['wing']
    mesh = obj.data
    world = obj.matrix_world
    local = world.inverted()
    black = mesh.materials.find('black')
    bm = bmesh.new()

    def vertex(x, y, z):
        return bm.verts.new(local @ (Vector((x, y, z))*.001))

    def join(rows, dark, cap):
        for a, b in zip(rows, rows[1:]):
            for j in range(len(a)):
                k = (j+1) % len(a)
                face = bm.faces.new([a[j], b[j], b[k], a[k]])
                face.material_index = black if j in dark else 0
                face.smooth = True
        for row in (rows[0], rows[-1]):
            if cap == black:
                bm.faces.new(row).material_index = cap
            else:
                # Close the tips in strips so diagonals stay inside the lip.
                for indices in ((0,1,11,12), (1,2,11), (2,3,11), (3,4,10,11),
                                (4,5,9,10), (5,6,8,9), (6,7,8)):
                    bm.faces.new([row[i] for i in indices])

    # Keep the cast roof seat, including its buried front edge. Each section
    # rolls over the trailing edge into the shaded underside above the glass.
    sections = {}
    for v in mesh.vertices:
        x, y, z = world @ v.co * 1000
        sections.setdefault(round(x), []).append((y, z))
    blade = []
    for x, row in sorted(sections.items()):
        u = (x/520)**2
        y, z = 1592-34*u, 784-22*u
        if abs(x) > 500:
            y, z = {520: (1558,762), 535: (1554,758),
                    550: (1546,755), 562: (1528,750)}[abs(x)]
        # First three longitudinal samples of the cast blade.
        foot, start, shoulder = sorted(row)[:3]
        # Pull the outer tip up to the roof rail before turning it down
        # onto the pillar. Leave the leading seat recessed under the roof.
        if abs(x) > 520:
            start = (1352, 776-.52*(abs(x)-520))
            shoulder = (1389, 770-.42*(abs(x)-520))
        # Follow the upper window seal past both supports. The taper
        # closes the oblique sightline beneath the far end of the blade.
        base = min(z-22, 751-17*u, shoulder[1]-10)
        base -= 15*min(1, max(0, (562-abs(x))/35))
        curve = [foot, start, shoulder,
                 (y-78, .46*shoulder[1]+.54*(z+6)),
                 (y-30,z+5), (y-7,z+2), (y-2,z), (y,z-4),
                 (y,z-13), (y-3,z-16), (y-10,z-17), (1430,base), (1200,foot[1]-18)]
        blade.append([vertex(x, py, pz) for py,pz in curve])
    join(blade, {9,10,11,12}, 0)
    blade_verts = {v for row in blade for v in row}

    # REC13954-1_6 and _10 show a separate tapered cheek under each end.
    # A short recessed black land separates the cheek from the blade.
    for side in (-1, 1):
        crown = [(534,1498,729), (551,1434,725), (564,1442,728),
                 (562,1525,732), (546,1542,735), (512,1553,745)]
        toe = [(552,1578,648), (575,1572,645), (591,1579,645),
               (591,1589,646), (577,1595,647), (553,1595,654)]
        rows = []
        for t, inset in ((0,2), (.016,2), (.036,0), (.95,0), (1,2)):
            ring = []
            for (x,y,z), (tx,ty,tz) in zip(crown,toe):
                px = x+t*(tx-x)
                py = y+t*(ty-y)
                ring.append(vertex(side*(px+inset*np.sign(545+26*t-px)),
                                   py+inset*np.sign(1510+65*t-py), z+t*(tz-z)))
            rows.append(ring)
        join(rows, {0,5}, black)
        for a,b in zip(rows[0], rows[0][1:]+rows[0][:1]):
            for f in bm.edges.get((a,b)).link_faces:
                f.material_index = black
        for row in rows:
            for v in row:
                for e in v.link_edges:
                    e.smooth = False

    # Keep the original seal over the rear glass as the low mounting
    # plinth. Shorten its overhang without moving the cast roof seam.
    for v in blade_verts:
        p = world @ v.co
        if p.y > 1.43:
            p.y = 1.43+(p.y-1.43)*.64
            v.co = local @ p
    # Continue each cheek up to the seat under the bracket.
    for v in set(bm.verts) - blade_verts:
        p = world @ v.co
        if p.z > .70:
            p.z += .016
            v.co = local @ p
    rally_blade(bm, vertex, black)
    bmesh.ops.triangulate(bm, faces=list(bm.faces))
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()
    if blade[len(blade)//2][3].normal.z < 0:
        bmesh.ops.reverse_faces(bm, faces=[f for f in bm.faces if f.verts[0] in blade_verts])
    assert all(e.is_contiguous for e in bm.edges)
    bm.to_mesh(mesh)
    mesh.update()
    bm.free()
