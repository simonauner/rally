"""
Replaces the field each of the Hoshi 2.0 4WD's mirrors stands on, at the door's upper front corner, with a patch
of few polygons, and saves the file. Run once, after a_pillar_tops.py and before blender/hidden.py; the .blend is
the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/mirror_feet.py [-- out.blend]

With [out.blend] the result is saved there instead. See blender/hoshi4wd/hoshi_patch.py for the method.

The field is a triangle seen from the side, car (z, y): between the door panel's top edge (door_panels.py), the
A-pillar's edge against the door (pillars.py's patch, read off the model) and the front of the door window's
frame (window_frames.py). It was still the converted mesh, some 180 small torn triangles a side, and out of it
stood the stump of the old mirror's foot, which the conversion had left in the shell when the mirror became a
part of its own. The new mirror (details.py) reaches into the door by itself.

What the shell and the door have inside the triangle and further out than OUT goes first: the stump stands up to
8 cm off the door, and a patch only takes what lies close under it. (A wider reach would take the windscreen's
edge too, which lies behind the field seen from the side.)

The patch has no source: the car's high-resolution source has the mirror growing out of the field, and a patch
fitted to it swells out under the mirror. It is spanned between its three neighbours instead, pinned to each along
the side it shares with it.

Towards the door's corner the field runs out to a point between the door panel's edge and the pillar's foot, which
lie 2 cm apart in depth there. A pinned patch takes a depth between the two and leaves a step of 4 to 8 mm against
each, which shows as a dark slit from in front. So each of the patch's corners is then moved in depth onto the
neighbour its side belongs to (the patch has no corners but on its sides), and the point becomes a ramp from the
one to the other. For that the patch has a short side of its own at the door's corner, from the door panel's edge
to the pillar's: as a point it had one corner there for both.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from outlines import DOOR_FRONT, TOP, W, band, corner, door_edge, door_front, door_top  # noqa: E402
from hoshi_patch import fit, inside, nearest  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

OUT = 0.745  # |x| beyond which only the field and what stands on it lie, inside its outline
foot = door_edge(TOP[0][0] + W)  # the frame's front lower corner, on the door panel's top edge
frame = band(door_front, foot, corner(door_front, door_top))[2]  # the frame's front edge, from its top down
tip = DOOR_FRONT[-1]  # the door's upper front corner
# The A-pillar's edge against the door, from the door's corner up to over the frame's top: pillars.py's line from
# above, with the heights the model has along it (the mean of the two sides, which agree within 5 mm).
PILLAR = [tip, (0.47, 0.401), (0.45, 0.4075), (0.42, 0.4225), (0.40, 0.4335), (0.38, 0.448), (0.34, 0.4765),
          (0.30, 0.5045), (0.28, 0.516), (0.26, 0.527), (0.24, 0.538), (0.231, 0.543)]
# Its sides: the door panel's edge, the short end at the door's corner, the pillar's edge and the frame's.
FIELD = [[tuple(foot), tuple(door_edge(0.35)), tuple(door_edge(0.45)), tip], PILLAR[:2], PILLAR[1:],
         [PILLAR[-1]] + [tuple(p) for p in frame]]

outline = np.array([p for line in FIELD for p in line[:-1]])
for tag, sign in (('L', 1), ('R', -1)):
    stump = 0
    for name in ('body', f'body_door_{tag}'):
        part = bpy.data.objects[name].data
        bm = bmesh.new()
        bm.from_mesh(part)
        centre = np.array([f.calc_center_median() for f in bm.faces])  # Blender X = x, Y = -z, Z = y
        gone = inside(outline, np.column_stack([-centre[:, 1], centre[:, 2]])) & (sign * centre[:, 0] > OUT)
        stump += int(gone.sum())
        bmesh.ops.delete(bm, geom=[f for f, g in zip(bm.faces, gone) if g], context='FACES')
        bm.to_mesh(part)
        bm.free()
    print(f'mirror foot {tag}: {stump} faces of the old field and the stump on it taken out')
    fit(None, f'mirror foot {tag}', f'body_door_{tag}', 'paint', 'side', FIELD, side=sign, pin=(0, 2, 3),
        reach=0.02, tolerance=0.003)
    # The patch's corners onto its neighbours: the door panel just under its lower side, the pillar just over the
    # other two. What is seen from the side at that place, the patch's own faces left out, is the neighbour.
    door = bpy.data.objects[f'body_door_{tag}'].data
    bm = bmesh.new()
    bm.from_mesh(door)
    centre = np.array([f.calc_center_median() for f in bm.faces])
    own = inside(outline, np.column_stack([-centre[:, 1], centre[:, 2]])) & (sign * centre[:, 0] > OUT)
    patch = {v for f, mine in zip(bm.faces, own) if mine for v in f.verts}
    points, faces = [], []
    for part in bpy.data.collections['Export'].objects:
        if part.name.startswith('body') and part.data != door:
            faces += [[len(points) + i for i in f.vertices] for f in part.data.polygons]
            points += [v.co.copy() for v in part.data.vertices]
    faces += [[len(points) + v.index for v in f.verts] for f, mine in zip(bm.faces, own) if not mine]
    points += [v.co.copy() for v in bm.verts]
    others = BVHTree.FromPolygons(points, faces)
    lower, upper = np.array(FIELD[0]), np.array(PILLAR)
    most = 0
    for v in patch:
        at = np.array([[-v.co.y, v.co.z]])
        on_lower = nearest(at, lower, closed=False)[0][0] <= nearest(at, upper, closed=False)[0][0]
        z, y = at[0] + ((0, -0.003) if on_lower else (0.002, 0.003))
        behind = at[0][0] < PILLAR[1][0] + 0.001  # in front of the pillar's foot the neighbour is the old mesh
        if not on_lower and behind:
            z = min(z, PILLAR[1][0] - 0.002)  # the pillar ends at its foot
        hit, normal = others.ray_cast(Vector((sign * 1.5, -z, y)), Vector((-sign, 0, 0)))[:2]
        if hit and behind and abs(normal.x) > 0.3:
            # The neighbour leans, the pillar by 1.6 mm in depth for each in height: its face is carried on in its
            # own plane from where it was seen to the corner's place.
            hit.x -= (normal.y * (v.co.y - hit.y) + normal.z * (v.co.z - hit.z)) / normal.x
        if hit and abs(hit.x - v.co.x) < 0.02:
            most = max(most, abs(hit.x - v.co.x))
            v.co.x = hit.x
    bm.to_mesh(door)
    bm.free()
    print(f'mirror foot {tag}: its corners moved onto the neighbours, {most * 1000:.1f} mm at most')
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
