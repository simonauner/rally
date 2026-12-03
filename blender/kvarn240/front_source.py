"""
Puts the front face of a second high-resolution source on the Kvarn 240's prepared source, and saves the two as
one mesh: the source blender/kvarn240/cast_body.py is run on. The car's own source has a blank front face, with
lamps that are only vague fields; the second source (another body of the same car) has the grille, the round
head lamps in their square surrounds and the indicators on the corners.

    blender -b <source.blend> -P blender/kvarn240/front_source.py -- <second source.blend> <out.blend>

<source.blend> is the car's source as blender/align_source.py leaves it, in the game's frame. The second source is
a Meshy .blend as exported (front towards -X, up +Z, any size); it is not smoothed, since only its front face is
used, and that is cast as even surfaces.

The second source is turned a quarter, scaled by SCALE (the car's own source's scale: the two bodies are as long)
and moved by SHIFT, which puts it on the car's middle and on the ground, and its front face 24 mm behind the
car's own at the middle, under the bonnet's lip: its nose is then 50 mm ahead of where the two bumpers' noses
meet, because its bumper is deeper. The two bodies are as wide at the front (0.763 and 0.766 m at z = 1.66) and
their bonnets' front edges as high, so nothing is stretched.

Of the car's own source, the front face goes: the triangles ahead of z = CUT between the bumper's upper edge and
the bonnet's lip (y = LOW to HIGH). Of the second, the same heights are kept from FLANK forwards, which takes its
front face with the indicators' returns along the flanks, without its bumper and its bonnet. Nothing of it is
kept under the own bumper's upper edge: the top of its bumper there stood in the own bumper's, and the bumper's
swept section curled over along its upper edge.
"""

import sys

import bpy
import numpy as np

second, out = sys.argv[sys.argv.index('--') + 1:]
SCALE, SHIFT = 2.373, (0.0008, 0.2502, 0.1518)  # Blender X, Y (= -z), Z (= y)
LOW, HIGH, CUT, FLANK = -0.05, 0.185, 1.79, 1.72


def read(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    me.calc_loop_triangles()
    tris = np.empty(len(me.loop_triangles) * 3, dtype=np.int64)
    me.loop_triangles.foreach_get('vertices', tris)
    return co.reshape(-1, 3), tris.reshape(-1, 3)


def kept(co, tris, keep):
    """The triangles in `keep` and the points they use."""
    tris = tris[keep]
    used, tris = np.unique(tris, return_inverse=True)
    return co[used], tris.reshape(-1, 3)


own = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
co, tris = read(own.data)
middle = co[tris].mean(axis=1)
face = (-middle[:, 1] > CUT) & (middle[:, 2] > LOW) & (middle[:, 2] < HIGH)
co, tris = kept(co, tris, ~face)

with bpy.data.libraries.load(second) as (src, dst):
    dst.meshes = src.meshes
high = max(dst.meshes, key=lambda m: len(m.vertices))
co2, tris2 = read(high)
co2 = np.stack([-co2[:, 1], co2[:, 0], co2[:, 2]], axis=1) * SCALE + SHIFT
middle = co2[tris2].mean(axis=1)
front = (-middle[:, 1] > FLANK) & (middle[:, 2] > LOW - 0.003) & (middle[:, 2] < HIGH)
co2, tris2 = kept(co2, tris2, front)
bpy.data.batch_remove(dst.meshes)  # or the second source's material and texture are saved with the car's

mesh = bpy.data.meshes.new('source')
mesh.from_pydata(np.vstack([co, co2]).tolist(), [], np.vstack([tris, tris2 + len(co)]).tolist())
mesh.update()
old, own.data = own.data, mesh
bpy.data.meshes.remove(old)
bpy.data.orphans_purge(do_recursive=True)
print(f'{face.sum()} triangles of the front face taken out, {len(tris2)} of the second source put in')
bpy.ops.wm.save_as_mainfile(filepath=out)
