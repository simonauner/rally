"""
Draws a textured source's own colours as a map in any of blender/patch.py's views, in the same pixels as
blender/cast_map.py draws its maps of the height. For what the height does not show: where glass lying flush ends,
a lamp's lenses, what is black plastic.

    blender -b <source.blend> -P blender/cast_colours.py -- <out.png> <view> <a0> <a1> <b0> <b1> <scale> [right]

The view is a name ('top', 'side', 'front', 'rear') or one with numbers written in quotes, "('round', 0.45, 1.87,
0.30, 1)"; the four numbers are the range of its first and second coordinate, and the scale is metres a pixel.
The source is the prepared one (blender/align_source.py keeps its texture) and must have a base-colour texture:
a source without one has nothing to draw. `right` draws the car's right side in the views that have two.

Besides the picture it saves <out.png>.npy, the colours as an array with its rows from the top, which
blender/cast_colour_edge.py measures edges on. It prints how a pixel becomes a coordinate.
"""

import ast
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from patch import frame  # noqa: E402

out, view, a0, a1, b0, b1, scale, *rest = sys.argv[sys.argv.index('--') + 1:]
a0, a1, b0, b1, scale = map(float, (a0, a1, b0, b1, scale))
side = -1 if 'right' in rest else 1
view = ast.literal_eval(view) if view.startswith('(') else view
me = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices)).data
co = np.empty(len(me.vertices) * 3)
me.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)
assert all(len(p.vertices) == 3 for p in me.polygons), 'the source must be triangles'
tris = np.empty(len(me.polygons) * 3, dtype=np.int64)
me.polygons.foreach_get('vertices', tris)
tris = tris.reshape(-1, 3)
uv = np.empty(len(me.loops) * 2)
me.uv_layers[0].data.foreach_get('uv', uv)
uv = uv.reshape(-1, 3, 2)  # a triangle's three corners
image = next((n.image for n in me.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE' and n.outputs[0].links
              and n.outputs[0].links[0].to_socket.name == 'Base Color'), None)
assert image, 'the source has no base-colour texture'
w, h = image.size
px = np.empty(w * h * 4, dtype=np.float32)
image.pixels.foreach_get(px)
px = px.reshape(h, w, 4)[:, :, :3]
tree = BVHTree.FromPolygons(co.tolist(), tris.tolist())
lift, flat, facing = frame(view, side)
first, second = np.arange(a0, a1, scale), np.arange(b1, b0, -scale)  # the rows from the top, as the line printed says
at = np.array([(a, b) for b in second for a in first])
img = np.full((len(at), 3), (0.15, 0.15, 0.3), dtype=np.float32)  # where no ray hits the source
for i, (p, n) in enumerate(zip(lift(at, 3), facing(at))):
    hit, _, face, _ = tree.ray_cast(Vector(p), Vector(-n))
    if hit is None:
        continue
    a, b, c = co[tris[face]]
    v0, v1, v2 = b - a, c - a, np.array(hit) - a
    d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
    den = d00 * d11 - d01 * d01
    if abs(den) < 1e-18:
        continue
    s, t = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
    u = (1 - s - t) * uv[face, 0] + s * uv[face, 1] + t * uv[face, 2]
    img[i] = px[int(u[1] % 1 * h) % h, int(u[0] % 1 * w) % w]
img = img.reshape(len(second), len(first), 3)
np.save(out + '.npy', img)
shown = np.clip(img, 0, 1) ** (1 / 2.2)  # the texture is linear here: brighten it for the eye
res = bpy.data.images.new('out', len(first), len(second))
res.pixels.foreach_set(np.concatenate([shown[::-1], np.ones((len(second), len(first), 1), dtype=np.float32)], axis=2).ravel())
res.filepath_raw, res.file_format = out, 'PNG'
res.save()
print(f'COLOUR {out}: column c is the first coordinate {a0} + c * {scale}, row r from the top is the second {b1} - r * {scale}')
