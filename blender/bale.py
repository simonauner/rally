"""
Transfers the wrapped silage bale from its textured source (a .glb, 1.5 m across and 1.25 m wide, its axis along x) to
the game: writes src/render/models/bale.ts and src/assets/bale.webp (needs cwebp).

    blender -b --factory-startup -P blender/bale.py -- <source.glb>
"""

import os
import subprocess
import sys
import tempfile

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pictured import write

(source,) = sys.argv[sys.argv.index('--') + 1:]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
(ob,) = [o for o in bpy.data.objects if o.type == 'MESH']
mesh = ob.data
mesh.transform(ob.matrix_world)
# Its axis along y, as three.js's cylinders have it: the game lays it on its side (src/render/landmarks.ts).
write(mesh, f'{root}/src/render/models/bale.ts', 'bale.py', 'bale', lambda x, y, z: (z, x, y))

shader = next(n for n in mesh.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
image = shader.inputs['Base Color'].links[0].from_node.image
image.scale(1024, 1024)
with tempfile.TemporaryDirectory() as tmp:
    image.filepath_raw = f'{tmp}/bale.png'
    image.file_format = 'PNG'
    image.save()
    subprocess.run(['cwebp', '-quiet', '-q', '90', '-noalpha', f'{tmp}/bale.png', '-o', f'{root}/src/assets/bale.webp'], check=True)
