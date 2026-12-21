"""
Transfers what stands in the garage and the service tent (src/render/workshop.ts) from its textured sources to the game:
each <name>.glb in the folder becomes src/render/models/workshop/<name>.ts and src/assets/workshop/<name>.webp, and each
.png beside them, another paint for one of them, a .webp too (needs cwebp).

    blender -b --factory-startup -P blender/props.py -- <folder>
"""

import glob
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pictured import load, picture, webp, write

(folder,) = sys.argv[sys.argv.index('--') + 1:]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def named(path):
    return re.sub('-(.)', lambda m: m[1].upper(), os.path.splitext(os.path.basename(path))[0])


for source in sorted(glob.glob(f'{glob.escape(folder)}/*.glb')):
    name = named(source)
    mesh = load(source)
    # Blender's axes back to the .glb's: y up, the front towards +z.
    write(mesh, f'{root}/src/render/models/workshop/{name}.ts', 'props.py', name, lambda x, y, z: (x, z, -y))
    picture(mesh, f'{root}/src/assets/workshop/{name}.webp')
for paint in glob.glob(f'{glob.escape(folder)}/*.png'):
    webp(paint, f'{root}/src/assets/workshop/{named(paint)}.webp')
