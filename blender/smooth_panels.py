"""
Smooths the lumps out of the panels of a high-resolution AI-generated (Meshy) car, a .blend with one mesh, and
keeps its details: lamps, grille, shut lines, window frames, handles, mirrors, spoiler, wheels.

    blender -b <source.blend> -P blender/smooth_panels.py -- <out.blend> [cutoff] [angle] [voxels]

The source mesh is adaptive (edges from a millimetre to decimetres), so no smoothing works on it directly.
Instead:

1. A proxy of the surface with even spacing is made (voxel remesh, `voxels` along the car's length, default 475).
2. The proxy is broken into panels: a vertex where the normals within ~2 voxels spread more than `angle` degrees
   (default 11) is on an edge, and the edges bound the panels. Panels smaller than (1.1 cutoff)² are details,
   such as a lamp's lens.
3. The panels are smoothed together, as thin plates: the displacement u minimises
   sum |u|² + a * sum |L(p + u)|² over the panels' vertices, which removes waves shorter than `cutoff` (a share
   of the car's length, default 0.045 = 20 cm) and leaves longer ones. On edges and details the term is
   |L u|² instead, which keeps their shape and lets them follow the panels they sit in.
4. Every vertex of the source is moved by u at the nearest point of the proxy. Shapes finer than the proxy
   (shut lines, grille mesh) are not in u and so pass through untouched.

Run it twice: first fine, for the crumples in small faces (lenses, plates, the faces between edges), then coarse,
for the waves in the panels. The edges found are cleaner once the crumples are gone:

    blender -b <source.blend> -P blender/smooth_panels.py -- <fine.blend> 0.015 16 950
    blender -b <fine.blend> -P blender/smooth_panels.py -- <out.blend>

The source's long edges are split first (flat areas have no vertices to move otherwise), its custom normals are
removed (they describe the old surface), and the vertices get a float attribute 'panel' (1 on a smoothed panel,
0 on an edge or detail) to see how the car was broken down.
"""

import sys

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]
CUTOFF = float(args[1]) if len(args) > 1 else 0.045
ANGLE = float(args[2]) if len(args) > 2 else 11
VOXELS = float(args[3]) if len(args) > 3 else 475

obj = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
me = obj.data
if 'custom_normal' in me.attributes:
    me.attributes.remove(me.attributes['custom_normal'])
length = max(obj.dimensions)
voxel = length / VOXELS

# Flat areas of the source have no vertices to move, only long slivers across them: split the long edges.
bm = bmesh.new()
bm.from_mesh(me)
while long := [e for e in bm.edges if e.calc_length() > length / 240]:
    # Without these two flags a face with one or three cut edges stays an n-gon, and triangulating it brings
    # the long edge back, with a flat face beside it.
    bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_single_edge=True, use_grid_fill=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3], quad_method='SHORT_EDGE')
bm.to_mesh(me)
bm.free()

co = np.empty(len(me.vertices) * 3)
me.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)

# 1. The proxy.
mod = obj.modifiers.new('proxy', 'REMESH')
mod.mode, mod.voxel_size, mod.adaptivity = 'VOXEL', voxel, 0
proxy = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
n = len(proxy.vertices)
p = np.empty(n * 3)
proxy.vertices.foreach_get('co', p)
p = p.reshape(-1, 3)
normal = np.empty(n * 3)
proxy.vertex_normals.foreach_get('vector', normal)
normal = normal.reshape(-1, 3)
edges = np.empty(len(proxy.edges) * 2, dtype=np.int64)
proxy.edges.foreach_get('vertices', edges)
edges = edges.reshape(-1, 2)
proxy.calc_loop_triangles()
tris = np.empty(len(proxy.loop_triangles) * 3, dtype=np.int64)
proxy.loop_triangles.foreach_get('vertices', tris)
tris = tris.reshape(-1, 3)
obj.to_mesh_clear()
obj.modifiers.remove(mod)
print(f'source {len(co)} vertices, proxy {n} vertices at {voxel:.4f}')

I = np.concatenate([edges[:, 0], edges[:, 1]])
J = np.concatenate([edges[:, 1], edges[:, 0]])
deg = np.bincount(I, minlength=n).astype(float)
assert deg.min() > 0


def nsum(x):
    """The sum of each vertex's neighbours."""
    if x.ndim == 1:
        return np.bincount(I, weights=x[J], minlength=n)
    return np.stack([np.bincount(I, weights=x[J, k], minlength=n) for k in range(x.shape[1])], axis=1)


def nmax(x):
    out = x.copy()
    np.maximum.at(out, I, x[J])
    return out


# 2. Edges: where the mean of the normals nearby is shorter than a unit, they spread; |mean| = 1 - spread² / 2.
mean = normal.copy()
for _ in range(6):
    mean = (mean + nsum(mean)) / (1 + deg)[:, None]
spread = np.degrees(np.sqrt(2 * np.clip(1 - np.linalg.norm(mean, axis=1), 0, None)))
edge = np.clip((spread - ANGLE * 0.75) / (ANGLE * 0.5), 0, 1)
# Widen the edges by two rings, and close the gaps in a line that is an edge only here and there: smoothing
# the gaps and not the rest would turn it into a string of beads.
for _ in range(5):
    edge = nmax(edge)
for _ in range(3):
    edge = -nmax(-edge)
panel = 1 - edge

# Panels: the connected pieces between the edges. The small ones are details.
inside = panel > 0.5
a, b = edges[inside[edges].all(axis=1)].T
label = np.arange(n)
while True:
    new = label.copy()
    np.minimum.at(new, a, label[b])
    np.minimum.at(new, b, label[a])
    new = new[new]
    if (new == label).all():
        break
    label = new
size = np.bincount(label[inside], minlength=n) * voxel**2
small = inside & (size[label] < (1.1 * CUTOFF * length)**2)
panel[small] = 0
for _ in range(3):  # a soft border, so the smoothing fades in
    panel = np.minimum(panel, (panel + nsum(panel)) / (1 + deg))
big = np.unique(label[inside & ~small])
print(f'{len(big)} panels cover {100 * (inside & ~small).mean():.0f} % of the surface')


# 3. Solve (1 + a Lt L) u = -a Lt (panel * L p) with conjugate gradients; L x = x - mean of the neighbours.
def L(x):
    return x - nsum(x) / deg[:, None]


def Lt(y):
    return y - nsum(y / deg[:, None])


alpha = (CUTOFF * length / voxel / (2 * np.pi))**4 * 16
diag = (1 + alpha * (1 + nsum(1 / deg**2)))[:, None]
rhs = -alpha * Lt(panel[:, None] * L(p))
u = np.zeros_like(p)
r = rhs.copy()
z = r / diag
d = z.copy()
rz = (r * z).sum()
target = 1e-4 * np.linalg.norm(rhs)
for i in range(5000):
    Ad = d + alpha * Lt(L(d))
    step = rz / (d * Ad).sum()
    u += step * d
    r -= step * Ad
    if np.linalg.norm(r) < target:
        break
    z = r / diag
    rz, old = (r * z).sum(), rz
    d = z + rz / old * d
moved = np.linalg.norm(u, axis=1)
print(f'{i + 1} rounds, moved median {np.median(moved) / length:.5f}, 99 % {np.percentile(moved, 99) / length:.5f}, '
      f'max {moved.max() / length:.5f} of the length')

# 4. Move the source by u at the nearest point of the proxy.
tree = BVHTree.FromPolygons(p.tolist(), tris.tolist())
hits = [tree.find_nearest(v) for v in co.tolist()]
at = np.array([h[0] for h in hits])
# Vertices far from the proxy are inside gaps it closed (shut lines, the grille) and follow the face over them.
print(f'{100 * np.mean(np.array([h[3] for h in hits]) > 2 * voxel):.1f} % of the source is further than two voxels from the proxy')
t = tris[[h[2] for h in hits]]
pa, pb, pc = p[t[:, 0]], p[t[:, 1]], p[t[:, 2]]
# Barycentric weights of `at` in its triangle.
v0, v1, v2 = pb - pa, pc - pa, at - pa
d00, d01, d11 = (v0 * v0).sum(1), (v0 * v1).sum(1), (v1 * v1).sum(1)
d20, d21 = (v2 * v0).sum(1), (v2 * v1).sum(1)
den = d00 * d11 - d01 * d01
ok = den > 0  # a proxy triangle without area takes its first corner's move, not a NaN
with np.errstate(divide='ignore', invalid='ignore'):
    wb = np.where(ok, (d11 * d20 - d01 * d21) / den, 0)
    wc = np.where(ok, (d00 * d21 - d01 * d20) / den, 0)
w = np.clip(np.stack([1 - wb - wc, wb, wc], axis=1), 0, 1)
w /= w.sum(axis=1, keepdims=True)
co += (u[t] * w[:, :, None]).sum(axis=1)
me.vertices.foreach_set('co', co.ravel())
layer = me.attributes.get('panel') or me.attributes.new('panel', 'FLOAT', 'POINT')
layer.data.foreach_set('value', (panel[t] * w).sum(axis=1))
me.update()
bpy.ops.wm.save_as_mainfile(filepath=OUT)
print('saved', OUT)
