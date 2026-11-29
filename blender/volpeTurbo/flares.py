"""
Pushes the Volpe 2.0 Turbo 16V's box flares out over the wheels in volpeTurbo.blend, and saves the file. Run once;
the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/flares.py

The AI-generated mesh's flares stood only 2 cm proud of the doors, so the tyres (out to 0.86-0.88 m) stuck out past
them; on the high-resolution Meshy model and the real car they stand 7-12 cm proud and cover the tyres. Every body
panel (body, doors, bumpers, tailgate) is moved out along x by the same field, so the seams stay closed: OUT in full
around each arch up to the flare's top edge, fading out ahead of and behind it, above it, and inwards towards the
wheel well's liner, which stays put.
"""

import bpy
import numpy as np

ARCHES = ((1.066, 0.375), (-1.414, 0.362))  # the axles' z and the arches' radius
OUT = 0.075  # how far the flares move out
REACH, FADE_Z = 0.04, 0.12  # the flare's plateau beyond the arch's radius, and its fade ahead of / behind it
TOP, FADE_Y = 0.02, 0.12  # the flare's top edge, and its fade up into the shoulder
INNER = (0.6, 0.74)  # |x| over which the move fades in from the wheel well's liner


def smoothstep(e0, e1, v):
    t = np.clip((v - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def move(c):
    x, y, z = c.T
    along = np.max([1 - smoothstep(r + REACH, r + REACH + FADE_Z, abs(z - za)) for za, r in ARCHES], axis=0)
    up = 1 - smoothstep(TOP, TOP + FADE_Y, y)
    return np.sign(x) * OUT * along * up * smoothstep(*INNER, abs(x))


for obj in bpy.data.collections['Export'].objects:
    if obj.type != 'MESH' or not obj.name.startswith('body'):
        continue
    assert obj.matrix_world.is_identity, obj.name
    co = np.empty(len(obj.data.vertices) * 3)
    obj.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    car = np.c_[co[:, 0], co[:, 2], -co[:, 1]]  # Blender (X, Y, Z) -> car (x, y, z) = (X, Z, -Y)
    dx = move(car)
    co[:, 0] += dx
    obj.data.vertices.foreach_set('co', co.ravel())
    obj.data.update()
    print(f'{obj.name}: {np.count_nonzero(dx)} vertices moved, up to {abs(dx).max():.3f} m')

bpy.ops.wm.save_mainfile()
