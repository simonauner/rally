"""
Re-triangulates a car's paint panels (the 'body' parts) without slivers, and saves the file. Run once per car; the
.blend is the source after that. Run on every car so far; run it on a new car after converting it.

    blender -b blender/kvarn240/kvarn240.blend -P blender/slivers.py

The game's toon outline pushes every vertex out along its normal by a fixed width on screen. Where the conversion
left long, thin triangles (fans in flat panels, and the n-gons Blender fans out on export), the
vertex normals of a sliver differ by more than its width, it turns inside out when pushed and the outline draws it
as a dark streak across the paint. Rotating the edges of nearly flat paint to the better-shaped diagonal removes the
slivers without moving any vertex: the outlines, seams and colour edges stay where they are.

The patches blender/patch.py has laid in are left as they are: each of their cells is already split along its
shorter diagonal, and a patch is bent, so the other diagonal of a skewed cell stands across it as a flap.
"""

import math

import bmesh
import bpy

PANELS = [o for o in bpy.data.collections['Export'].objects if o.type == 'MESH' and o.name.startswith('body')]
FLAT = math.radians(12)  # only edges this flat are rotated, so creases (the waistline, the lid's edge) keep their line


def sliver_count(bm):
    # Triangles whose shortest height is under a fiftieth of their longest edge.
    n = 0
    for f in bm.faces:
        e = max(x.calc_length() for x in f.edges)
        if e > 0 and 2 * f.calc_area() / e < e / 50:
            n += 1
    return n


for o in PANELS:
    paint = {i for i, s in enumerate(o.material_slots) if s.material and s.material.name == 'paint'}
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method='BEAUTY', ngon_method='BEAUTY')
    before = sliver_count(bm)
    patch = bm.faces.layers.int.get('patch')
    old = {f for f in bm.faces if f.material_index in paint and not (patch and f[patch])}
    edges = [e for e in bm.edges
             if len(e.link_faces) == 2 and e.smooth and e.calc_face_angle(math.pi) < FLAT
             and all(f in old for f in e.link_faces)]
    bmesh.ops.beautify_fill(bm, faces=list(old), edges=edges, method='ANGLE')
    print(f'{o.name}: slivers {before} -> {sliver_count(bm)}')
    bm.to_mesh(o.data)
    bm.free()

bpy.ops.wm.save_mainfile()
