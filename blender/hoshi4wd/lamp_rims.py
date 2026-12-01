"""
Closes the gap between the Hoshi 2.0 4WD's front bumper and its front wings beside the head lamps, and saves the
file. Run once, after crests.py and before blender/hidden.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/lamp_rims.py [-- out.blend]

The bumper (bumpers.py) was fitted in the round view and the wing (side_panels.py) from the side, both to the line
between them, the head lamp's rear edge. Their corners along it are not at the same places, and where the line
bends most, at the lamp's upper outer side, one of the bumper's stood 5 mm in front of the wing's edge and the
wing's own corner had a notch 7 mm deep: slits between the lamp's surround and the wing. The corners of the
bumper's rim beside the lamp that stand 1 to 10 mm off the shell are moved onto the nearest point of it, and then
the corners of the shell's open edges there onto the bumper likewise.
"""

import sys

import bmesh
import bpy
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

BESIDE, AHEAD = (0.72, 0.10, 0.25), 1.55  # beside the lamp: |x| from the first, y between the other two; z from
OFF = (0.001, 0.01)  # how far off the shell a corner is moved from, and how far off at most

def onto(part, other):
    """Moves the part's open edges' corners beside the lamps onto the other part; gives how many and how far."""
    near = BVHTree.FromPolygons([v.co for v in other.data.vertices], [list(p.vertices) for p in other.data.polygons])
    bm = bmesh.new()
    bm.from_mesh(part.data)
    moved, most = 0, 0.0
    for v in {v for e in bm.edges if len(e.link_faces) == 1 for v in e.verts}:
        if abs(v.co.x) > BESIDE[0] and BESIDE[1] < v.co.z < BESIDE[2] and -v.co.y > AHEAD:  # Blender Z = y, Y = -z
            place, _, _, off = near.find_nearest(v.co)
            if OFF[0] < off < OFF[1]:
                v.co = place
                moved, most = moved + 1, max(most, off)
    bm.to_mesh(part.data)
    bm.free()
    return moved, most


body, bumper = bpy.data.objects['body'], bpy.data.objects['body_bumper_front']
assert body.matrix_world.is_identity and bumper.matrix_world.is_identity
for part, other in ((bumper, body), (body, bumper)):
    moved, most = onto(part, other)
    print(f'lamp rims: {moved} of the corners of {part.name} moved onto {other.name}, {most * 1000:.1f} mm at most')
    assert moved, 'nothing stood off'
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()
