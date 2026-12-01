"""
Replaces the strips along the Hoshi 2.0 4WD's bonnet, between its edge and the front wings' top edges, with patches
of few polygons, and saves the file. Run once, after cowl_ends.py and before blender/hidden.py; the .blend is the
source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/bonnet_sides.py [-- out.blend]

With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The bonnet (panels.py) was fitted from above and the wings (side_panels.py) from the side, and between the two a
strip of the converted mesh was left along the wing's crest, 7 to 25 mm wide from the cowl's end (cowl_ends.py) to
the head lamp, lumpy and with slits to see into.

The patch has no source: it is ruled straight across from the bonnet's edge to the wing's, and pinned to both. The
car's high-resolution source has only a shut line there, but the bonnet's edge stands up to 17 mm over the source
and the wing's up to 11, so a patch fitted to it would lie in a ditch between them. It is drawn from above, as car
(x, z), with the bonnet's edge as the bonnet's own corners have it and the wing's read off the model on each side
(outlines.py). That reading ends 3 cm short of the wing's front corner, where the head lamp's edge cuts in under
the wing's top; from there the patch runs straight to the wing's last corner on its top edge, and ends on the line
from it to the bonnet's front corner.

That front end is where four parts meet over the head lamp: the patch, the bonnet's corner, the wing's corner and
the front bumper's rim. Pinned, the patch's two front corners take the shell's height 2 mm beyond the edges, which
there is 6 mm over the bonnet's corner and 11 mm under the wing's; and the patch's cut leaves the bumper's rim
with corners along the front end 6 to 17 mm under it. So what the shell and the bumper have along the front end
is put on the straight line from the bonnet's corner to the wing's, each at its own place along it.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outlines import WING_TOP, wing_edge  # noqa: E402
from hoshi_patch import fit, nearest, rounded  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

REAR, READ = 0.70, 1.57  # the cowl's end, and how far forward the wing's edge can be read
ALONG = [REAR + 0.05 * k for k in range(18)] + [READ]  # where the wing's edge is read
NEAR = 0.004  # a corner this near the patch's front end, seen from above, is on it

body, bonnet, bumper = (bpy.data.objects[name] for name in ('body', 'body_bonnet', 'body_bumper_front'))
assert all(part.matrix_world.is_identity for part in (body, bonnet, bumper))
bm = bmesh.new()
bm.from_mesh(bonnet.data)
rim = [v.co.copy() for e in bm.edges if len(e.link_faces) == 1 for v in e.verts]
bm.free()
for tag, sign in (('L', 1), ('R', -1)):
    shell = BVHTree.FromPolygons([v.co for v in body.data.vertices], [list(p.vertices) for p in body.data.polygons])
    # The bonnet's side edge: its corners from the rear one to the front one (Blender Y is the car's -z), cut off
    # at REAR.
    edge = np.array(sorted({(round(-p.y, 4), round(sign * p.x, 4)) for p in rim if sign * p.x > 0.7 and -p.y > 0.58}))
    assert edge[0, 0] < REAR, edge
    inner = [(float(np.interp(REAR, edge[:, 0], edge[:, 1])), REAR)] + [(x, z) for z, x in edge if z > REAR]
    outer = [(wing_edge(shell, sign, z), z) for z in ALONG]
    # Right at the cowl end's patch the wing's edge reads 2 mm off, where that patch's corner meets it: the edge
    # 1 and 2 cm further forward is carried back to it instead.
    outer[0] = (2 * wing_edge(shell, sign, REAR + 0.01) - wing_edge(shell, sign, REAR + 0.02), REAR)
    # The wing's last corner on its top edge, as the shell has it: the one furthest forward on the edge's line.
    on_top = [v.co for v in body.data.vertices if sign * v.co.x > 0.72 and READ + 0.01 < -v.co.y
              and nearest(np.array([[-v.co.y, v.co.z]]), rounded(WING_TOP), closed=False)[0][0] < 0.0006]
    last = min(on_top, key=lambda p: p.y).copy()  # the fit builds the mesh anew
    outer.append((sign * last.x, -last.y))
    width = [o[0] - np.interp(o[1], edge[:, 0], edge[:, 1]) for o in outer]
    print(f'bonnet side {tag}: {width[0] * 1000:.0f} mm wide at the cowl\'s end, {min(width) * 1000:.0f} at least, '
          f'{width[-1] * 1000:.0f} at its front end, z = {outer[-1][1]:.4f}')
    fit(None, f'bonnet side {tag}', 'body', 'paint', 'top',
        [[(sign * x, z) for x, z in line]
         for line in (inner, [inner[-1], outer[-1]], outer[::-1], [outer[0], inner[0]])],
        pin=(0, 2), even=1, reach=0.02, tolerance=0.0007)
    # The front end: from the bonnet's front corner to the wing's last corner, as Blender points.
    start = min((p for p in rim if sign * p.x > 0.7), key=lambda p: p.y)
    along, most = (last - start).xy, 0.0
    for part in (body, bumper):
        for v in part.data.vertices:
            share = min(max((v.co - start).xy.dot(along) / along.length_squared, 0), 1)
            onto = start.lerp(last, share)
            if (v.co - onto).xy.length < NEAR and abs(v.co.z - onto.z) < 0.025:
                most = max(most, abs(v.co.z - onto.z))
                v.co.z = onto.z
        part.data.update()
    print(f'bonnet side {tag}: the shell\'s and the bumper\'s corners along its front end put on the line from the '
          f'bonnet\'s corner to the wing\'s, {most * 1000:.1f} mm at most')
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
