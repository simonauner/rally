"""
Transfers a spectator from its textured source (an .fbx from an image-to-3D service, 1 m tall, facing -Y) to the game:
writes src/render/models/crowd/<name>.ts and src/assets/crowd/<name>.webp (needs cwebp).

    blender -b --factory-startup -P blender/crowd.py -- <source.fbx> <name>

The jacket is dyed in the game, one colour per spectator (src/render/crowd.ts): here it is found by its colour, made
grey and marked in the picture's alpha, 255 = as it is, 128 = dyed. A new spectator needs a row in PEOPLE.
"""

import os
import subprocess
import sys
import tempfile

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pictured import write

# The jacket's colour, and for a navy one, which caps, trousers and knee pads can be too, the heights of its hem and of the
# head's lower edge: the head is what lies above that within 9 cm of the middle, so raised sleeves still count.
PEOPLE = {
    'pockets': ('olive', 0, 1),
    'crossed': ('navy', 0.485, 0.885),
    'clapping': ('navy', 0.485, 0.885),
    'cheering': ('navy', 0.465, 0.775),
    'filming': ('blue', 0, 1),
    'boy': ('yellow', 0, 1),
}

source, name = sys.argv[sys.argv.index('--') + 1:]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

jacket, hem, head = PEOPLE[name]

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=source)
(ob,) = [o for o in bpy.data.objects if o.type == 'MESH']
mesh = ob.data
mesh.transform(ob.matrix_world)
mesh.calc_loop_triangles()

uvs = mesh.uv_layers.active.data
# Blender's axes become the car's (export.py).
write(mesh, f'{root}/src/render/models/crowd/{name}.ts', 'crowd.py', name, lambda x, y, z: (x, z, -y))

# The colour picture is the one the material's base colour reads.
shader = next(n for n in mesh.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
image = shader.inputs['Base Color'].links[0].from_node.image
w, h = image.size
px = np.array(image.pixels[:], dtype=np.float32).reshape(h, w, 4)
rgb = px[..., :3].copy()


def blurred(a, r):
    for axis in (0, 1):
        a = sum(np.roll(a, k, axis) for k in range(-r, r + 1)) / (2 * r + 1)
    return a


# Where on the body each texel is (to the side and up), carried a few texels out over the edges of the picture's pieces.
place = np.full((h, w, 2), np.nan, dtype=np.float32)
for tri in mesh.loop_triangles:
    a, b, c = (np.array(uvs[loop].uv) * (w, h) - 0.5 for loop in tri.loops)
    pa, pb, pc = (np.array(mesh.vertices[v].co)[[0, 2]] for v in tri.vertices)
    area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if not area:
        continue
    lo, hi = np.maximum(np.floor(np.min((a, b, c), axis=0)), 0).astype(int), np.minimum(np.ceil(np.max((a, b, c), axis=0)), (w - 1, h - 1)).astype(int)
    x, y = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
    kb = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / area
    kc = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area
    inside = (kb >= 0) & (kc >= 0) & (kb + kc <= 1)
    place[y[inside], x[inside]] = pa + kb[inside][:, None] * (pb - pa) + kc[inside][:, None] * (pc - pa)
for _ in range(6):
    for axis in (0, 1):
        for step in (-1, 1):
            place = np.where(np.isnan(place), np.roll(place, step, axis), place)

# Evened out first over more than the JPEG's 8 x 8 blocks. Differences are shares of the green, since the back lies in shade.
even = blurred(blurred(rgb, 4), 3)
r, g, b = even[..., 0], even[..., 1], even[..., 2]
if jacket == 'olive':
    # Green over blue, and not under red as skin and leather are.
    found = np.clip(((g - b) / g - 0.05) / 0.03, 0, 1) * np.clip(((g - r) / g + 0.03) / 0.04, 0, 1)
elif jacket == 'blue':
    found = np.clip(((b - g) / g - 0.12) / 0.1, 0, 1)
elif jacket == 'yellow':
    # Far less blue than skin, hair and leather have.
    found = np.clip(((g - b) / g - 0.42) / 0.1, 0, 1)
else:
    # Dark, no less blue than green or red.
    side, up = place[..., 0], place[..., 1]
    worn = (up > hem) & ((up < head) | (np.abs(side) > 0.09))
    found = np.clip(((b - g) / g + 0.02) / 0.04, 0, 1) * np.clip(((b - r) / g + 0.02) / 0.04, 0, 1) * worn
dye = blurred(found, 1)
# Grey, over its own mean round about: the folds stay, the light the source was pictured in goes and so does a white badge.
grey = rgb @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
near = blurred(blurred(grey * dye, 24), 24) / np.maximum(blurred(blurred(dye, 24), 24), 1e-3)
dye = dye[..., None]
rgb = rgb * (1 - dye) + np.clip(grey / np.maximum(near, 0.02), 0, 1.15)[..., None] * 0.85 * dye
print('dyed', round(float(dye.mean()), 3))

out = bpy.data.images.new('out', w, h, alpha=True)
out.alpha_mode = 'CHANNEL_PACKED'
out.pixels = np.concatenate([rgb, 1 - dye * 127 / 255], axis=2).ravel()
out.file_format = 'PNG'
out.filepath_raw = os.path.join(tempfile.mkdtemp(), 'crowd.png')
out.save()
os.makedirs(f'{root}/src/assets/crowd', exist_ok=True)
subprocess.run(['cwebp', '-quiet', '-exact', '-q', '80', out.filepath_raw, '-o', f'{root}/src/assets/crowd/{name}.webp'], check=True)
