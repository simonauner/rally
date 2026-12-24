"""Fair the original coupe wing, retaining its endplate crests and feet."""
import bpy
import numpy as np


def basis(t, n):
    d = abs(t[:, None] - np.arange(-1, n-1))
    return np.where(d < 1, (4 - 6*d*d + 3*d**3)/6, np.maximum(2-d, 0)**3/6)


def fit(uv, depth, spacing):
    """Regularised cubic B-spline patch, evaluated with its two slopes."""
    origin = uv.min(axis=0)
    nu, nv = np.ceil(((uv-origin)/spacing).max(axis=0)).astype(int) + 3

    def design(q):
        u, v = ((q-origin)/spacing).T
        return (basis(u, nu)[:, :, None]*basis(v, nv)[:, None, :]).reshape(len(u), -1)

    a = design(uv)
    net = np.eye(nu*nv).reshape(nu, nv, -1)
    bend = np.vstack([np.diff(net, n=2, axis=i).reshape(-1, nu*nv) for i in range(2)])
    controls = np.linalg.solve(a.T@a + .065*bend.T@bend, a.T@depth)
    slopes = [(design(uv+d)-design(uv-d))@controls/.2 for d in np.eye(2)*.1]
    return a@controls, *slopes


def rebuild_spoiler():
    mesh = bpy.data.objects['wing'].data
    xyz = np.array([v.co[:] for v in mesh.vertices])*1000
    normals = np.array([v.normal[:] for v in mesh.vertices])
    side = np.sign(xyz[:, 0])
    x, y, z = xyz.T
    nx, ny, nz = normals.T

    # Lock folds and silhouettes in the principal and rear three-quarter views.
    views = np.array([(1,0,0), (0,1,0), (0,0,1), (1,1,.25), (-1,1,.25)])
    adjacent = [[] for _ in mesh.vertices]
    locked = {i for e in mesh.edges if e.use_edge_sharp for i in e.vertices}
    for face in mesh.polygons:
        directions = views @ np.array(face.normal[:])
        for i in face.vertices:
            adjacent[i].append(directions)
    for i, rows in enumerate(adjacent):
        if rows and np.any((np.min(rows, axis=0) <= 0) & (np.max(rows, axis=0) >= 0)):
            locked.add(i)

    shade = mesh.attributes.new('shade', 'FLOAT_VECTOR', 'POINT')
    for sign in (-1, 1):
        # Both sides share a fit, but the thin inner wall, outer wall,
        # upper camber and underside each have their own control net.
        for wall in (True, False):
            if wall:
                mask = (abs(x) > 578) & (z > -72) & (z < 135) & (side*nx*sign > .66)
                uv = np.column_stack((y[mask],z[mask]))
                depth = abs(x[mask])
                spacing = (110., 62.)
            else:
                mask = (abs(x) < 570) & (z > 75) & (nz*sign > .76)
                uv = np.column_stack((x[mask],y[mask]))
                depth = z[mask]
                spacing = (215., 60.)
            fitted, du, dv = fit(uv, depth, spacing)
            for k, i in enumerate(np.flatnonzero(mask)):
                n = np.array([side[i], -du[k], -dv[k]] if wall else [-du[k], -dv[k], 1.])
                n *= sign/np.linalg.norm(n)
                # Retain the rolled edges and the little ledge above the blade.
                weight = np.clip((n@normals[i]-.82)/.15, 0., 1.)
                if wall:
                    weight *= np.clip((z[i]+72)/33, 0., 1.)*np.clip((135-z[i])/28, 0., 1.)
                else:
                    weight *= np.clip((570-abs(x[i]))/40, 0., 1.)
                if weight <= 0:
                    continue
                if i not in locked:
                    shift = weight*np.clip(fitted[k]-depth[k], -1.5, 1.5)
                    mesh.vertices[i].co[0 if wall else 2] += .001*shift*(side[i] if wall else 1)
                normal = normals[i]*(1-weight) + n*weight
                shade.data[i].vector = normal/np.linalg.norm(normal)
    mesh.update()
    fair_inner_walls(mesh, xyz, normals, locked)


def fair_inner_walls(mesh, xyz, normals, locked):
    """Sweep the inner radius up to the ledge under the blade.

    Work along the curved cross section instead of fitting x as a function
    of height. Near the blade the wall turns almost horizontal.
    """
    shade = mesh.attributes['shade']
    # Measured inner wall, local (width, height) in mm. Each end has a
    # tangent guide outside the patch. Both uprights use the same spline.
    keys = np.array([(619,-84), (630,-83), (644,-74), (652,-62),
                     (656,-43), (654,-22), (648,1), (639,25),
                     (628,44), (617,59), (606,66), (596,72),
                     (586,80), (576,89), (560,94)], dtype=float)
    arc = np.r_[0., np.cumsum(np.linalg.norm(np.diff(keys, axis=0), axis=1))]
    slope = np.gradient(keys, arc, axis=0)
    s = np.linspace(arc[1], arc[-2], 800)
    k = np.searchsorted(arc, s)-1
    span = (arc[k+1]-arc[k])[:, None]
    t = (s-arc[k])[:, None]/span
    curve = (keys[k] + (keys[k+1]-keys[k])*t*t*(3-2*t)
             + span*t*(1-t)*((1-t)*slope[k]-t*slope[k+1]))
    tangents = np.gradient(curve, axis=0)
    for i, (x,y,z) in enumerate(xyz):
        side = np.sign(x)
        nx, ny, nz = normals[i]
        if not (abs(x) > 575 and -80 < z < 94 and side*nx < -.28 and abs(ny) < .5):
            continue
        if z > 55 and nz > -.25:
            continue
        # A gentle concavity along the chord, rolled off at both edges.
        u = (y-.64*z)/165
        offset = 2*u*u
        point = np.array([abs(x)-offset, z])
        j = np.argmin(np.sum((curve-point)**2, axis=1))
        dx, dz = tangents[j]
        n = np.array([-side*dz, dz*4*u/165, dx-dz*.64*4*u/165])
        n /= np.linalg.norm(n)
        w = np.clip((.5-abs(ny))/.34,0,1)*np.clip((z+80)/8,0,1)
        w *= np.clip((94-z)/12,0,1)
        if i not in locked and z > -72:
            delta = curve[j]-point
            delta *= w*min(1., 3/max(.001, np.linalg.norm(delta)))
            mesh.vertices[i].co.x = (x+side*delta[0])*.001
            mesh.vertices[i].co.z = (z+delta[1])*.001
        old = np.array(shade.data[i].vector[:])
        if not old.any():
            old = normals[i]
        normal = (1-w)*old+w*n
        shade.data[i].vector = normal/np.linalg.norm(normal)
    mesh.update()
