"""
Transfers the wrapped silage bale from its textured source (a .glb, 1.5 m across and 1.25 m wide, its axis along x) to
the game: writes src/render/models/bale.ts and src/assets/bale.webp (needs cwebp).

    blender -b --factory-startup -P blender/bale.py -- <source.glb>
"""

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pictured import load, picture, write

(source,) = sys.argv[sys.argv.index('--') + 1:]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

mesh = load(source)
# Its axis along y, as three.js's cylinders have it: the game lays it on its side (src/render/landmarks.ts).
write(mesh, f'{root}/src/render/models/bale.ts', 'bale.py', 'bale', lambda x, y, z: (z, x, y))
picture(mesh, f'{root}/src/assets/bale.webp', 1024)
