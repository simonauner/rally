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
        ids = sorted({i for p in mesh.polygons if p.material_index == 0 and not lip.data[p.index].value for i in p.vertices})
        fixed = np.array([i in seams for i in ids])
        points = np.array([mesh.vertices[i].co[:] for i in ids])
        lift, flat, facing = frame(('tilt', 30, 36), side)
        uv, depth = flat(points)

        # Align the spline rows with the shoulder running back from the door.
        shear = np.array([[1., -.28], [0., 1.]])
        spacing = np.array([.165, .083])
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
        controls = np.linalg.solve(a.T @ (weights[:, None]*a) + .065*bend.T@bend, a.T@(weights*depth))

        rebuilt = lift(uv, a @ controls)
        # Differentiate the same surface for continuous reflections across the
        # irregular triangles at the base of the pillar.
        def surface(q):
            return lift(q, design(q) @ controls)

        du, dv = [surface(uv+d) - surface(uv-d) for d in np.eye(2)*.0001]
        normals = np.cross(du, dv)
        normals *= np.sign((normals*facing(uv)).sum(axis=1))[:, None]
        normals /= np.linalg.norm(normals, axis=1)[:, None]
        shade = mesh.attributes['shade']
        # Leave the lower door crease and the return beneath the lamp intact.
        def fade(t):
            t = np.clip(t, 0, 1)
            return t*t*(3-2*t)

        blend = fade((points[:, 2]-.115)/.165) * fade((2.26-points[:, 1])/.16)
        # Ease out at the spoiler foot where the folded edge is nearly vertical.
        foot = fade((points[:, 1]-1.62)/.18) * fade((.71-np.abs(points[:, 0]))/.085)
        travel = blend * (1-foot)
        for k, i in enumerate(ids):
            if not fixed[k]:
                mesh.vertices[i].co = points[k] + travel[k]*(rebuilt[k]-points[k])
            old = np.array(shade.data[i].vector[:])
            normal = old + blend[k]*(normals[k]-old)
            if blend[k] > 0:
                shade.data[i].vector = normal / np.linalg.norm(normal)
        mesh.update()
