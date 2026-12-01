"""
Replaces the Kvarn 240's glass (windscreen, rear screen, door and quarter windows) with patches of few polygons bent
to fit the car's high-resolution source, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/glass.py -- <source.blend> [out.blend]

<source.blend> is the source smoothed by blender/smooth_panels.py and moved into the game model's frame by
blender/align_source.py, which needs a starting guess for this car: 2.373228 0.000019 0.29891 0.141277. With
[out.blend] the result is saved there instead. See blender/patch.py for the method.

The outlines are the panes' edges inside their rubber seals, read off blender/seam_map.py's maps of the source from
above and from the sides. What was coloured glass outside them turns black, as the seals.
"""

import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import cut, inside, to_car  # noqa: E402
from patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]


def screen(front, side, back):
    """A screen's four sides from its left half, seen from above, (x, z): the front and back edges from the middle
    out to their corners, and the side from the front corner to the back one."""
    def across(half):
        return [(-x, z) for x, z in half[:0:-1]] + half

    return [across(front), side, across(back)[::-1], [(-x, z) for x, z in side[::-1]]]


# The windscreen: its base along the cowl, its side and its top along the roof.
WINDSCREEN = screen(
    [(0.0, 0.633), (0.2, 0.629), (0.3, 0.623), (0.4, 0.612), (0.5, 0.593), (0.6, 0.557), (0.65, 0.527),
     (0.69, 0.499)],
    [(0.69, 0.499), (0.703, 0.478), (0.703, 0.44), (0.677, 0.353), (0.65, 0.28), (0.627, 0.21), (0.603, 0.175)],
    [(0.0, 0.239), (0.2, 0.233), (0.3, 0.225), (0.4, 0.213), (0.5, 0.195), (0.603, 0.175)])
# The rear screen: its top along the roof, its side and its lower edge by the boot lid.
REAR = screen(
    [(0.0, -1.395), (0.2, -1.392), (0.3, -1.387), (0.4, -1.379), (0.5, -1.371), (0.575, -1.377)],
    [(0.575, -1.377), (0.59, -1.4), (0.603, -1.453), (0.617, -1.5), (0.63, -1.553), (0.642, -1.62),
     (0.644, -1.67)],
    [(0.0, -1.75), (0.2, -1.743), (0.3, -1.739), (0.4, -1.73), (0.5, -1.716), (0.6, -1.692), (0.644, -1.67)])
# The outer edge of the rear screen's seal, its left half from the middle of the top to the middle of the lower edge.
REAR_SEAL = [(0.0, -1.36), (0.3, -1.352), (0.5, -1.347), (0.575, -1.348), (0.61, -1.365), (0.63, -1.41),
             (0.652, -1.497), (0.673, -1.587), (0.68, -1.66), (0.66, -1.7), (0.6, -1.72), (0.5, -1.743),
             (0.3, -1.766), (0.0, -1.777)]
REAR_SEAL += [(-x, z) for x, z in REAR_SEAL[-2:0:-1]]
# The side windows seen from the side, (z, y), the same on both sides. The front door's, from its lower rear corner
# forwards under the mirror, up along the A-pillar, back along the roof and down the B-post.
FRONT_DOOR = [
    [(-0.343, 0.377), (0.379, 0.377)],
    [(0.379, 0.377), (0.323, 0.433), (0.26, 0.5), (0.167, 0.6), (0.095, 0.672)],
    [(0.095, 0.672), (0.075, 0.687), (0.045, 0.7), (0.0, 0.709), (-0.2, 0.719), (-0.367, 0.727)],
    [(-0.367, 0.727), (-0.343, 0.377)]]
REAR_DOOR = [
    [(-1.126, 0.384), (-0.463, 0.38)],
    [(-0.463, 0.38), (-0.457, 0.729)],
    [(-0.457, 0.729), (-0.633, 0.729), (-0.8, 0.722), (-0.933, 0.713), (-1.033, 0.705)],
    [(-1.033, 0.705), (-1.063, 0.603), (-1.093, 0.503), (-1.126, 0.384)]]
# The quarter window has three sides; its fourth corner is on the long curve.
QUARTER = [
    [(-1.462, 0.402), (-1.44, 0.388), (-1.333, 0.385), (-1.193, 0.386)],
    [(-1.193, 0.386), (-1.163, 0.49), (-1.133, 0.603), (-1.105, 0.697)],
    [(-1.105, 0.697), (-1.167, 0.689), (-1.213, 0.677), (-1.253, 0.652), (-1.3, 0.6)],
    [(-1.3, 0.6), (-1.367, 0.523), (-1.433, 0.443), (-1.462, 0.402)]]

source = load(args[0])
fit(source, 'windscreen', 'body', 'glass', 'top', WINDSCREEN, mirror=True, seal=True)
fit(source, 'rear screen', 'body', 'glass', 'top', REAR, mirror=True, seal=True)
for side, tag in ((1, 'L'), (-1, 'R')):
    fit(source, f'front door window {tag}', f'body_door_front_{tag}', 'glass', 'side', FRONT_DOOR, side=side, seal=True)
    fit(source, f'rear door window {tag}', f'body_door_rear_{tag}', 'glass', 'side', REAR_DOOR, side=side, seal=True)
    fit(source, f'quarter window {tag}', 'body', 'glass', 'side', QUARTER, side=side, seal=True)


def behind(f, c, patched):
    """The old mesh round the rear screen."""
    return not f[patched] and f.normal.z > 0.2 and c.y > 0.35 and -1.9 < c.z < -1.1


# What is left of the old glass is the seals', except round the rear screen outside its seal.
for obj in bpy.data.collections['Export'].objects:
    if not obj.name.startswith('body'):
        continue
    slots = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    patched = bm.faces.layers.int['patch']
    if obj.name == 'body':
        cut(bm, REAR_SEAL, 'top', lambda f, c: behind(f, c, patched), slack=0.001)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    for f in bm.faces:
        if f[patched]:
            continue
        c = to_car(f.calc_center_median())
        glass = slots[f.material_index] == 'glass'
        if obj.name == 'body' and behind(f, c, patched):
            if inside(REAR_SEAL, (c.x, c.z)):
                f.material_index = slots.index('black')
            elif glass or slots[f.material_index] == 'black':
                f.material_index = slots.index('paint')
        elif glass:
            f.material_index = slots.index('black')
    bm.to_mesh(obj.data)
    bm.free()
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
