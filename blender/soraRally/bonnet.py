"""Fair the bonnet and loft the scoop across the opening in the pressed skin."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector

from soraRally.quarters import basis


def rebuild_bonnet():
    mesh = bpy.data.objects['body_bonnet'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    # Preserve the surrounding panel and its rolled edges. The old scoop
    # and its five bars are separate islands in the same detachable part.
    skin = {min(bm.verts, key=lambda v: v.co.y)}
    todo = list(skin)
    while todo:
        v = todo.pop()
        for e in v.link_edges:
            w = e.other_vert(v)
            if w not in skin:
                skin.add(w)
                todo.append(w)
    bmesh.ops.delete(bm, geom=list(set(bm.verts)-skin), context='VERTS')
    rim = {v for f in bm.faces if f[lip] for v in f.verts}
    face = [v for v in bm.verts if any(not f[lip] for f in v.link_faces)]
    p = np.array([v.co[:] for v in face])
    x, y, _ = p.T
    fixed = np.array([v in rim for v in face]) & ((abs(x) > .35) | (y < -1.6) | (y > -.89))

    # Symmetric tensor-product cubic B-spline. Add the centre of the scuttle
    # and the flat floor of the intake as height constraints in the opening.
    samples = np.vstack([p, [[0, -.899, .473], [.118, -.897, .472], [.227, -.89, .469],
                             [0, -1.10, .439], [0, -1.24, .417], [0, -1.36, .399]]])
    nu, nv = 15, 17

    def design(a, b):
        along = basis((-b-.68)/.1, nv)
        across = basis(a/.13+6, nu)
        return (along[:, :, None]*across[:, None, :]).reshape(len(a), -1)

    a, b, height = samples.T
    design_matrix = design(np.r_[a, -a], np.tile(b, 2))
    weights = np.tile(np.r_[np.where(fixed, 6., 1.), np.full(6, 6.)], 2)
    net = np.eye(nu*nv).reshape(nv, nu, -1)
    bend = np.vstack([np.diff(net, 2, axis=i).reshape(-1, nu*nv)*k for i, k in enumerate((.34, .68))])
    controls = np.linalg.solve(design_matrix.T@(weights[:, None]*design_matrix) + bend.T@bend,
                               design_matrix.T@(weights*np.tile(height, 2)))

    def deck(x, y):
        return design(np.atleast_1d(x), np.atleast_1d(y)) @ controls

    dx = (deck(x+.001, y)-deck(x-.001, y))/.002
    dy = (deck(x, y+.001)-deck(x, y-.001))/.002
    fitted = deck(x, y)
    for i, v in enumerate(face):
        if not fixed[i]:
            v.co.z = fitted[i]
        v[shade] = Vector((-dx[i], -dy[i], 1)).normalized()
    # The new intake joins the bonnet along its aperture. Remove the
    # redundant turned-under edge that previously hid the gap.
    returns = [v for v in rim.difference(face) if abs(v.co.x) < .35 and -1.4 < v.co.y < -1]
    bmesh.ops.delete(bm, geom=returns, context='VERTS')

    black = mesh.materials.find('black')
    def strip(first, second, material=0):
        for a, b, c, d in zip(first, first[1:], second, second[1:]):
            f = bm.faces.new((a, c, d, b))
            f.smooth = True
            f.material_index = material

    def row(points):
        return [bm.verts.new(pt) for pt in points]

    # Sample the original aperture in order from the centre to each cheek.
    apron = sorted((v for v in face if v in rim and -1.38 < v.co.y < -1.31
                    and abs(v.co.x) < .308), key=lambda v: v.co.x)
    assert len(apron) >= 25, "Bonnet aperture sampling changed"
    u = np.array([v.co.x for v in apron]) / apron[-1].co.x
    width = np.abs(u)
    # Smoothstep (cubic Hermite) closes the outer corners of the mouth.
    def ease(t):
        t = np.clip(t, 0, 1)
        return t*t*(3-2*t)

    rails = sorted([v for v in face if v.co.x > .30 and v.co.x < .35 and
                    (v.is_boundary or v in rim) and v.co.y >= apron[-1].co.y], key=lambda v: -v.co.y)

    def rise(u, t):
        # Elliptical front corners with a shallow crown across the centre.
        return .047*ease((t-.24)/.76)*np.sqrt(np.maximum(0, 1-u**10))

    roof = None
    for end in rails[:-1]:
        start = min(face, key=lambda v: (v.co-Vector((-end.co.x, end.co.y, end.co.z))).length)
        t = (-end.co.y-.876)/(-rails[-2].co.y-.876)
        xx = u*end.co.x
        yy = end.co.y - (.023-.01*t)*(1-width**2)
        zz = deck(xx, yy) + rise(u, t)
        zz += (end.co.z-zz[-1])*width**4
        band = [start] + row(zip(xx[1:-1], yy[1:-1], zz[1:-1])) + [end]
        # Match the bonnet shading at the rear of the fairing and use
        # the section tangents across the top instead of triangle averages.
        slope_x = (deck(xx+.001, yy)-deck(xx-.001, yy))/.002
        slope_y = (deck(xx, yy+.001)-deck(xx, yy-.001))/.002
        slope_x += (rise(u+.001, t)-rise(u-.001, t))/(.002*end.co.x)
        slope_y -= (rise(u, t+.001)-rise(u, t-.001))/(.002*.425)
        for j in range(1, len(band)-1):
            band[j][shade] = Vector((-slope_x[j], -slope_y[j], 1)).normalized()
        if roof:
            strip(roof, band)
        else:
            # Turn down the rear edge against the scuttle.
            hem = row((v.co.x, v.co.y+.003, v.co.z-.004) for v in band)
            strip(hem, band, black)
        roof = band
    # Roll the leading edge down, set a shadowed duct behind it and
    # leave a painted landing between the mouth and the bonnet.
    def lip_row(forward, drop):
        return row((v.co.x, v.co.y-forward, v.co.z-drop) for v in roof[1:-1])

    top = lip_row(.004, .003)
    lower = lip_row(.003, .007)
    strip(roof[1:-1], top)
    strip(top, lower)
    floor = row((v.co.x, v.co.y+.005, deck(v.co.x, v.co.y+.005)[0]+.003) for v in lower)
    landing = row((a.co.x, a.co.y+.006, a.co.z+.004) for a in apron[1:-1])
    for a, b, c in zip(floor, landing, apron[1:-1]):
        a[shade] = c[shade]
        b[shade] = Vector((0, -.32, 1)).normalized()
    strip(floor, landing)
    strip(landing, apron[1:-1])
    # Shade the folded front edge separately from the top of the fairing.
    for a, b in zip(top, lower):
        a[shade] = Vector((0, -1, .32)).normalized()
        b[shade] = Vector((0, -1, -.12)).normalized()
    back = row((v.co.x, v.co.y+.034, v.co.z+.003) for v in floor)
    strip(back, floor, black)
    strip(lower, back, black)
    for k, j in ((0, 1), (-1, -2)):
        # Blend the painted landing into the original bonnet tangents.
        floor[k][shade] = apron[j][shade]
        landing[k][shade] = apron[j][shade]
        for loop in ((roof[k], roof[j], top[k]), (roof[k], top[k], lower[k]),
                     (roof[k], lower[k], floor[k]), (roof[k], floor[k], landing[k]),
                     (roof[k], landing[k], apron[k]), (apron[k], landing[k], apron[j]),
                     (lower[k], back[k], floor[k])):
            f = bm.faces.new(loop if k else loop[::-1])
            f.smooth = landing[k] in loop
            if back[k] in loop:
                f.material_index = black
    for i in (-2, -1, 0, 1, 2):
        x0 = i*.1
        z0 = np.interp(x0, [v.co.x for v in floor], [v.co.z for v in floor])
        z1 = np.interp(x0, [v.co.x for v in lower], [v.co.z for v in lower])
        y0 = np.interp(x0, xx, yy)+.007
        verts = bmesh.ops.create_cube(bm, size=1)['verts']
        for v in verts:
            v.co = (x0 + v.co.x*.005, y0 + v.co.y*.008, (z0+z1)/2 + v.co.z*(z1-z0+.002))
    for v in back:
        for f in v.link_faces:
            f.smooth = False
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
