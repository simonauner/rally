"""
Prepares the source of the Kvarn 240 Turbo's rim for blender/kvarn240/cast_body.py (--rim=): the left front wheel
of another source of the same car, an earlier saloon with five-spoke alloy rims, as it comes from Meshy (its
length along X, the front towards -X, the car's left towards -Y, up Z).

    blender -b <raw.blend> -P blender/kvarn240/rim_source.py -- <rim-source.blend>

The wheel is turned into the recipe's frame and put on the recipe's front axle, in the size at which its tyre is
the Turbo's, 195/60 R15: the source's rim is 0.67 of its tyre across, as a 15 inch rim is of that tyre. Its
middle (MIDDLE) is the point its five spokes are most evenly spaced about, seen along the axle; its tyre's
outer wall goes where the recipe's tyre has its own (OUT). Only the wheel is kept.
"""

import sys

import bpy
import numpy as np

MIDDLE, TYRE, WALL = (-0.577, -0.1645), 0.1255, 0.3426  # raw: the hub's x and z, the tyre's radius, its outer wall's -y
HUB, RADIUS, OUT = (0.6725, -1.073, -0.2545), 0.2875, 0.0913  # the recipe's: WHEEL in Blender's axes, the tyre

raw = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
mesh = raw.data
mesh.calc_loop_triangles()
co = np.array([raw.matrix_world @ v.co for v in mesh.vertices])
tris = np.array([t.vertices[:] for t in mesh.loop_triangles])
wheel = (np.hypot(co[:, 0] - MIDDLE[0], co[:, 2] - MIDDLE[1]) < TYRE + 0.003) & (co[:, 1] < -0.2)
tris = tris[wheel[tris].all(axis=1)]
used, tris = np.unique(tris, return_inverse=True)
size = RADIUS / TYRE
points = np.column_stack([(-co[used, 1] - WALL) * size + HUB[0] + OUT, (co[used, 0] - MIDDLE[0]) * size + HUB[1],
                          (co[used, 2] - MIDDLE[1]) * size + HUB[2]])
bpy.ops.wm.read_factory_settings(use_empty=True)
out = bpy.data.meshes.new('rim_source')
out.from_pydata(points.tolist(), [], tris.reshape(-1, 3).tolist())
bpy.context.scene.collection.objects.link(bpy.data.objects.new('rim_source', out))
bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--') + 1])
print(f'{len(tris.reshape(-1, 3))} triangles, {size:.3f} times the raw size')
