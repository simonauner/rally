"""
Makes the Sora 2.0 Turbo's base model from its high-resolution source (an AI-generated mesh from Meshy: one dense
untextured mesh with the wheels grown into it, smoothed by blender/smooth_panels.py), for convert.py to turn into
the game's format:

    blender -b <smooth.blend> -P blender/soraTurbo/base.py -- <base.blend>

- The source is put at real size in the game's frame (Blender X = x, Y = -z, Z = y): 4.36 m long, standing on
  y = -0.486, the front axle 42.9 % of the wheelbase ahead of the origin, as the car's physics have it.
- The wheels are cut loose: what lies inside a tyre's radius round its axle and outside the arch's inner wall is
  the wheel; the faces that joined it to the body go, and the hole they leave in the body is closed with a face of
  the body's second material, which convert.py makes a black arch liner.
- The body is thinned to 90,000 triangles and the left front wheel to 4,000, since the game cannot draw half a
  million (convert.py's cuts along the colour fields bring the car to about 100,000). The other wheels are
  dropped: the game copies the left front one.

The result is the 'body' and 'wheel_fl' convert.py expects. Neither it nor the source is in the repo.
"""

import sys

import bmesh
import bpy
import numpy as np

OUT = sys.argv[sys.argv.index('--') + 1]
SCALE, SHIFT = 2.2951, (0, 0.1737, 0.2243)
# The wheel centres (z, y) front and rear, the tyres' radius, and the arch's inner wall on the left and the right
# (the source is not quite the same on both sides), measured on the placed source.
WHEELS = [(1.0832, -0.1533), (-1.4416, -0.1533)]
RADIUS = 0.333
INNER = {1: 0.615, -1: 0.635}
BODY_TRIANGLES, WHEEL_TRIANGLES = 90000, 4000

obj = max((o for o in bpy.data.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
me = obj.data
co = np.empty(len(me.vertices) * 3)
me.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)
co = np.stack([-co[:, 1], co[:, 0], co[:, 2]], axis=1) * SCALE + SHIFT  # turned: the front towards -Y
me.vertices.foreach_set('co', co.ravel())
me.materials.clear()
for name in ('skin', 'liner'):
    me.materials.append(bpy.data.materials.new(name))

# Which wheel each vertex is in: 1-4, or 0 for the body.
x, y, z = co[:, 0], co[:, 2], -co[:, 1]
wheel = np.zeros(len(co), dtype=int)
for i, (zw, yw) in enumerate(WHEELS):
    r = np.hypot(z - zw, y - yw)
    for j, side in enumerate((1, -1)):
        wheel[(r < RADIUS + 0.012) & (side * x > INNER[side])] = 1 + 2 * i + j

# The left front wheel as a mesh of its own.
tris = np.empty(len(me.polygons) * 3, dtype=np.int64)
me.polygons.foreach_get('vertices', tris)
tris = tris.reshape(-1, 3)
mine = tris[(wheel[tris] == 1).all(axis=1)]
used = np.unique(mine)
wheel_mesh = bpy.data.meshes.new('wheel_fl')
wheel_mesh.from_pydata(co[used].tolist(), [], np.searchsorted(used, mine).tolist())
wheel_obj = bpy.data.objects.new('wheel_fl', wheel_mesh)
bpy.context.scene.collection.objects.link(wheel_obj)


def by_wheel(v):
    return abs(v.co.x) > 0.4 and any(np.hypot(-v.co.y - zw, v.co.z - yw) < RADIUS + 0.05 for zw, yw in WHEELS)


# The body without the wheels and the faces that joined them to it, the holes they leave closed. Only those holes:
# the source has a few stray open edges elsewhere.
bm = bmesh.new()
bm.from_mesh(me)
gone = [f for f in bm.faces if any(wheel[v.index] for v in f.verts)]
bmesh.ops.delete(bm, geom=gone, context='FACES')
open_edges = [e for e in bm.edges if e.is_boundary and all(by_wheel(v) for v in e.verts)]
filled = [f for f in bmesh.ops.triangle_fill(bm, edges=open_edges, use_beauty=True)['geom']
          if isinstance(f, bmesh.types.BMFace)]
for f in filled:
    f.material_index = 1
# A plate behind each wheel, in the liner's material: the joins were not all loops that could be closed, and what
# is left open would show the sky through the rim's spokes. Its lower edge stops above the floor.
for zw, yw in WHEELS:
    for side in (1, -1):
        ring = [bm.verts.new((side * (INNER[side] - 0.03), -(zw + (RADIUS + 0.03) * np.cos(a)),
                              max(yw + (RADIUS + 0.03) * np.sin(a), -0.33))) for a in np.arange(16) * np.pi / 8]
        bm.faces.new(ring if side > 0 else ring[::-1]).material_index = 1
print(f'{len(mine)} faces in the left front wheel; {len(gone)} faces of wheels and joins taken off the body, '
      f'{len(open_edges)} open edges closed with {len(filled)} faces')
# Deleting faces leaves their corners behind where no other face uses them, and the source has stray points of
# its own; a part's middle is later taken from all its points.
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.to_mesh(me)
bm.free()
obj.name = 'body'

for o, triangles in ((obj, BODY_TRIANGLES), (wheel_obj, WHEEL_TRIANGLES)):
    mod = o.modifiers.new('thin', 'DECIMATE')
    mod.ratio = triangles / len(o.data.polygons)
    thinned = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    o.modifiers.remove(mod)
    o.data = thinned
    print(f'{o.name}: {len(thinned.polygons)} triangles')
bpy.data.orphans_purge(do_recursive=True)
bpy.ops.wm.save_as_mainfile(filepath=OUT)
