"""
Takes the crease out of the Hoshi 2.0 4WD's front wings beside the head lamps, by laying the seam between the wing
and the bumper there onto the car's high-resolution source, and saves the file. Run once, after lamp_collars.py and
before blender/hidden.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/lamp_seams.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py. With [out.blend] the result is saved there instead.

The wing (side_panels.py) and the bumper (bumpers.py) were each fitted up to the line between them, the head
lamp's rear edge, and along it their corners were then moved onto each other (lamp_rims.py), not onto the source.
Beside the lamp's upper half the seam's corners stood 5 to 9 mm over the source, next to one that lay on it and
the wing's own corners a centimetre further in, 1 to 2 mm under it: a star of folds on the wing, where the source
is smooth.

No patch is laid again. What the wing and the bumper have within NEAR of AT is moved onto the nearest point of the
source, and less from there out to FAR. The source is the mean of the car's two sides. Corners at the same place
get the same move. A corner further than REACH from the source is not the surface's (the lamp's socket) and
stays. A corner of the bumper's rim that lay on the wing's edge between two of the wing's corners leaves it by
that, so the bumper's rim there and a little further out is then moved back onto the wing where it is within GAP
of it.
"""

import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path[:0] = [os.path.dirname(os.path.abspath(__file__)), os.path.dirname(os.path.dirname(os.path.abspath(__file__)))]
from hoshi_patch import load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

AT = (0.805, 0.18, 1.575)  # the middle of the star, car (|x|, y, z)
NEAR, FAR = 0.03, 0.055  # from it: all the way onto the source up to the first, nothing from the second
REACH, GAP = 0.015, 0.006

co, tris = load(args[0])
source = BVHTree.FromPolygons(co.tolist(), tris.tolist())
MIRROR = Vector((-1, 1, 1))


def away(p):
    """How far a Blender point is from the star's middle."""
    return (Vector((abs(p.x), p.z, -p.y)) - Vector(AT)).length  # Blender X = x, Y = -z, Z = y


def onto(p):
    """The source's nearest point to a Blender point, as the mean of the car's two sides."""
    return (source.find_nearest(p)[0] + source.find_nearest(p * MIRROR)[0] * MIRROR) / 2


for name in ('body', 'body_bumper_front'):
    part = bpy.data.objects[name]
    assert part.matrix_world.is_identity
    moved, most = 0, 0.0
    for v in part.data.vertices:
        move = onto(v.co) - v.co
        if away(v.co) < FAR and move.length < REACH:
            t = min(max((away(v.co) - NEAR) / (FAR - NEAR), 0), 1)
            move *= 1 - t * t * (3 - 2 * t)
            v.co += move
            moved, most = moved + 1, max(most, move.length)
    print(f'{name}: {moved} corners beside the lamps moved onto the source, by up to {most * 1000:.1f} mm')
wing, nose = (bpy.data.objects[name].data for name in ('body', 'body_bumper_front'))
shell = BVHTree.FromPolygons([v.co for v in wing.vertices], [list(p.vertices) for p in wing.polygons])
bm = bmesh.new()
bm.from_mesh(nose)
back = 0
for v in bm.verts:
    near = shell.find_nearest(v.co)[0]
    if v.is_boundary and away(v.co) < 1.5 * FAR and 1e-4 < (near - v.co).length < GAP:
        v.co, back = near, back + 1
bm.to_mesh(nose)
bm.free()
print(f'body_bumper_front: {back} corners of its rim moved back onto the wing')
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
