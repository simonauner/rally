"""One bicubic surface from the rear wheel opening to the roof on each side."""
import bpy
import numpy as np
from patch import frame


def basis(t, n):
    """Uniform cubic B-splines with one control beyond each end."""
    d = abs(t[:, None] - np.arange(-1, n-1))
    return np.where(d < 1, (4 - 6*d*d + 3*d**3)/6, np.maximum(2-d, 0)**3/6)


def rebuild_quarters():
    for side, tag in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_quarter_' + tag].data
        lip = mesh.attributes['lip']
        seams = {i for p in mesh.polygons if lip.data[p.index].value for i in p.vertices}
        ids = sorted({i for p in mesh.polygons if not lip.data[p.index].value for i in p.vertices})
        fixed = np.array([i in seams for i in ids])
        points = np.array([mesh.vertices[i].co[:] for i in ids])
        lift, flat, facing = frame(('tilt', 26, 22), side)
        uv, depth = flat(points)

        # Align the spline rows with the shoulder running back from the door.
        shear = np.array([[1., -.12], [0., 1.]])
        spacing = np.array([.16, .08])
        origin = (uv @ shear).min(axis=0)
        nu, nv = np.ceil(((uv @ shear - origin)/spacing).max(axis=0)).astype(int) + 3

        def design(q):
            u, v = ((q @ shear - origin)/spacing).T
            return (basis(u, nu)[:, :, None] * basis(v, nv)[:, None, :]).reshape(len(u), -1)

        # Fit the net with a bending penalty in both directions. The original
        # rolled perimeter is shared with the door, rear glass, lamps and bumper.
        a = design(uv)
        net = np.eye(nu*nv).reshape(nu, nv, -1)
        bend = np.vstack([np.diff(net, n=2, axis=i).reshape(-1, nu*nv) for i in range(2)])
        weights = np.where(fixed, 2., 1.)
        controls = np.linalg.solve(a.T @ (weights[:, None]*a) + .12*bend.T@bend, a.T@(weights*depth))
        # Run a raised shoulder from the door towards the outer lamp.
        # Project the two ends into the same plane so the crest stays in
        # register on both flanks. Fade it into the original shut lines.
        line, _ = flat(np.array([[side*.89, 1.32, .325], [side*.77, 2.035, .344]]))

        def profile(q):
            t = (q[:, 0] - line[0, 0]) / (line[1, 0] - line[0, 0])
            delta = q[:, 1] - (line[0, 1] + t*(line[1, 1] - line[0, 1]))
            fade = np.sin(np.pi*np.clip(t, 0, 1))**2
            # A shallow crown rolls the shoulder into the lamp's upper lip.
            # Keep the boot shut line and the aperture itself fixed.
            corner = flat(np.array([[side*.695, 2.062, .486]]))[0][0]
            roll = np.exp(-np.sum(((q - corner)/[.122, .052])**2, axis=1))
            return design(q) @ controls + .007*fade*np.exp(-(delta/.064)**2) + .005*roll

        rebuilt = lift(uv, np.where(fixed, depth, profile(uv)))

        # Differentiate the same surface for continuous reflections across the
        # irregular triangles at the base of the pillar.
        def surface(q):
            return lift(q, profile(q))

        du, dv = [surface(uv+d) - surface(uv-d) for d in np.eye(2)*.0001]
        normals = np.cross(du, dv)
        normals *= np.sign((normals*facing(uv)).sum(axis=1))[:, None]
        normals /= np.linalg.norm(normals, axis=1)[:, None]
        shade = mesh.attributes['shade']
        for k, i in enumerate(ids):
            if not fixed[k]:
                mesh.vertices[i].co = rebuilt[k]
            shade.data[i].vector = normals[k]
        # Close the triangular notch above the light. The cast seam drifts
        # outwards under the wing, leaving 20 mm at its foot. Carry the
        # painted edge and its return down beside the boot with a 5 mm gap.
        for old, new in [
            ((608, 2170, 476), (604, 2170, 474)),
            ((610, 2189, 461), (602, 2188, 456)),
            ((614, 2200, 450), (600, 2192, 441)),
            ((604, 2169, 474), (599, 2166, 469)),
            ((606, 2188, 459), (597, 2184, 452)),
            ((610, 2202, 446), (594, 2187, 435)),
        ]:
            scale = np.array([side, 1, 1]) / 1000
            vertex = min(seams, key=lambda i: np.linalg.norm(mesh.vertices[i].co[:] - scale*old))
            if np.linalg.norm(mesh.vertices[vertex].co[:] - scale*old) > .001:
                raise ValueError('Rear lamp corner no longer matches the cast seam')
            mesh.vertices[vertex].co = scale*new
        mesh.update()
