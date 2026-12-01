"""
Tidies the Kvarn 240's tail and saves the file. Run once, after bootlid.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/tail.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead.

Three things the converted mesh left. The panel round the number plate, between the tail lamps, was crumpled: it is new,
the shallow recess the source has there, kept coarse: a flat floor at the source's depth in a frame along the lamps and
under the plate, from under the boot lid's ledge down behind the bumper, its sides inside the lamps.

The lamps wrap round the corners to where the old corner swallowed them in a saw-toothed edge. They are cut off upright
ahead of that, as headlamps.py did to the front ones, what was black under them there is paint, what is left of the old
corner under them goes in behind their faces, and their glasses round the corner are lifted out of the chrome frame.

Below the rear quarter's patch, between the wheel arch and the bumper, the creased paint is a small patch fitted to the
source (blender/patch.py).
"""

import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

# The plate's panel: a shallow recess in a frame at the depth of the paint round it, which runs along the lamps' inner
# edges (at |x| = 0.332) and under the plate; the lid's ledge closes it above. Its columns' |x| and its rows' heights:
# the frame's outer and inner edges, then the floor's, with a sloping wall between.
HALF, FRAME, FOOT = 0.348, 0.312, 0.29
XS = (-HALF, -FRAME, -FOOT, 0.0, FOOT, FRAME, HALF)
SILL_Y, FLOOR_Y = -0.03, -0.012
YS = (-0.047, SILL_Y, FLOOR_Y, 0.05, 0.12, 0.19)
RIM = 2.462  # the frame's depth (car z = -RIM)
LAMP_END = -2.345  # car z: the tail lamps end here
LAMP_Y = (-0.045, 0.2)
LIFT = 0.004  # how far the lamps' glasses stand out of the chrome frame round the corner
# The paint behind the rear wheel, seen from the side, car (z, y): forwards under the quarter's patch, down ahead of
# the bumper, forwards along the lower edge and up outside the wheel arch.
BEHIND_WHEEL = [
    [(-1.72, -0.046), (-1.9, -0.046), (-2.085, -0.046)],
    [(-2.085, -0.046), (-2.085, -0.222)],
    [(-2.085, -0.222), (-1.93, -0.245), (-1.81, -0.258)],
    [(-1.81, -0.258), (-1.775, -0.19), (-1.757, -0.126), (-1.72, -0.046)]]

co, tris = load(args[0])
tree = BVHTree.FromPolygons(co.tolist(), tris.tolist())


def floor(y):
    """The source's depth (Blender Y) in the middle of the plate's panel at height y."""
    return tree.ray_cast(Vector((0, 5, y)), Vector((0, -1, 0)))[0].y


body = bpy.data.objects['body']
slots = [m.name for m in body.data.materials]
paint, black = slots.index('paint'), slots.index('black')
bm = bmesh.new()
bm.from_mesh(body.data)
done = bm.faces.layers.int['patch']
gone = [f for f in bm.faces if not f[done] and (c := f.calc_center_median()).y > 2.38 and abs(c.x) < HALF - 0.01
        and YS[0] < c.z < YS[-1]]
print(f'plate panel: {len(gone)} old triangles taken out')
bmesh.ops.delete(bm, geom=gone, context='FACES')
grid = [[bm.verts.new((x, RIM if abs(x) >= FRAME or y <= SILL_Y else floor(y), y)) for x in XS] for y in YS]
for low, high in zip(grid, grid[1:]):
    for i in range(len(XS) - 1):
        f = bm.faces.new([low[i], low[i + 1], high[i + 1], high[i]])
        f.normal_update()
        if f.normal.y < 0:
            f.normal_flip()
        f.material_index, f.smooth, f[done] = paint, False, 1  # flat, or the walls shade into the floor


def zone(c):
    """The old mesh round a tail lamp's end, car coordinates in Blender's: x, -z, y."""
    return abs(c.x) > 0.6 and LAMP_Y[0] < c.z < LAMP_Y[1] and 2.19 < c.y < -LAMP_END + 0.05


end = {'plane_co': Vector((0, -LAMP_END, 0)), 'plane_no': Vector((0, 1, 0))}  # facing rearwards
faces = [f for f in bm.faces if not f[done] and zone(f.calc_center_median())]
bmesh.ops.bisect_plane(bm, geom=faces + list({e for f in faces for e in f.edges})
                       + list({v for f in faces for v in f.verts}), **end)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
painted = 0
for f in bm.faces:
    c = f.calc_center_median()
    if f.material_index == black and zone(c) and c.y < -LAMP_END:
        f.material_index = paint
        painted += 1
print(f'body: {painted} faces painted ahead of the tail lamps\' ends')
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
bm.to_mesh(body.data)
bm.free()

for name in ('taillamp_L', 'taillamp_R'):
    obj = bpy.data.objects[name]
    m = obj.matrix_world
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.transform(m)
    # Take what lies ahead of the plane, and close each box the cut opened.
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], clear_inner=True, **end)
    cut = [e for e in bm.edges if e.is_boundary and all(abs(v.co.y + LAMP_END) < 1e-4 for v in e.verts)]
    caps = bmesh.ops.holes_fill(bm, edges=cut, sides=0)['faces']
    for f in caps:
        f.material_index = next(g.material_index for e in f.edges for g in e.link_faces if g is not f)
    bmesh.ops.recalc_face_normals(bm, faces=caps)
    # convert.py bent the lamp's boxes on along the car's length only, so round the corner, where the side faces
    # sideways, its glasses lie in the chrome frame's plane and flicker: lift them out of it there.
    chrome = [slot.name for slot in obj.data.materials].index('chrome')
    sign = 1 if name.endswith('L') else -1
    for v in {v for f in bm.faces if f.material_index != chrome for v in f.verts}:
        turn = min(max((v.co.x * sign - 0.72) / 0.03, 0), 1)  # none on the flat rear face, all of it on the side
        v.co.x += sign * LIFT * turn
    bm.transform(m.inverted())
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    print(f'{name}: ends at z = {LAMP_END}, {len(caps)} caps')

# The old corner pokes out through what is left of the lamps: the shell under them goes in behind their faces.
UNDER = 0.012  # this far behind a lamp's outer face
bm = bmesh.new()
bm.from_mesh(body.data)
done = bm.faces.layers.int['patch']
for _ in range(2):  # or a long triangle's middle stays out
    long = [e for e in bm.edges if e.calc_length() > 0.02 and not any(f[done] for f in e.link_faces)
            and all(zone(v.co) and v.co.y > -LAMP_END - 0.02 for v in e.verts)]
    bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
moved = []
for name, sign in (('taillamp_L', 1), ('taillamp_R', -1)):
    obj = bpy.data.objects[name]
    lamp = BVHTree.FromPolygons([obj.matrix_world @ v.co for v in obj.data.vertices],
                                [list(p.vertices) for p in obj.data.polygons])
    for v in bm.verts:
        c = v.co
        if c.x * sign < 0.6 or not zone(c) or c.y < -LAMP_END + 0.002 or any(f[done] for f in v.link_faces):
            continue
        # Outwards, seen from above: away from a point inside the corner.
        out = Vector((c.x - sign * 0.66, c.y - 2.35, 0)).normalized()
        hit = lamp.ray_cast(c + out * 0.15, -out, 0.3)[0]
        if hit and (c - hit).dot(out) > -UNDER:
            moved.append((c - (hit - out * UNDER)).length)
            v.co = hit - out * UNDER
print(f'body: {len(moved)} points in behind the tail lamps\' faces, by up to {max(moved, default=0) * 1000:.0f} mm')
bm.to_mesh(body.data)
bm.free()

for side, tag in ((1, 'L'), (-1, 'R')):
    fit((co, tris), f'behind the rear wheel {tag}', 'body', 'paint', 'side', BEHIND_WHEEL, side=side, detail=0.015,
        limit=150)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()
