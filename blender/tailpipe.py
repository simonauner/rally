"""
Builds a car's exhaust as the loose part 'exhaust': an oval silencer under the rear bumper and one or more round
tailpipes straight back out of it, open at the mouth and dark inside. Used by the cars' exhaust.py scripts.

Everything is in car coordinates (x left, y up, z forward); Blender has X = x, Y = -z, Z = y.
"""

import math

import bmesh
import bpy
from mathutils import Vector

SEGS = 20
WALL, DEPTH = 0.006, 0.12  # the pipe's wall thickness, and how deep its dark inside shows


def to_blender(x, y, z):
    return Vector((x, -z, y))


def solid(bm, slots, profile, point):
    """A closed solid of revolution: profile = [(a, r, material)] round the section, the material holding for the
    stretch to the next point; point(a, r, t) places (a, r) at angle t round the axis."""
    rings = [[bm.verts.new(point(a, r, t)) for a, r, _ in profile]
             for t in (2 * math.pi * i / SEGS for i in range(SEGS))]
    n = len(profile)
    for i in range(SEGS):
        a, b = rings[i], rings[(i + 1) % SEGS]
        for k in range(n):
            k1 = (k + 1) % n
            bm.faces.new([a[k], a[k1], b[k1], b[k]]).material_index = slots.index(profile[k][2])


def exhaust_object():
    """The car's 'exhaust' object, made in the Export collection with the body's materials (and 'dark') if missing."""
    obj = bpy.data.objects.get('exhaust')
    if obj is None:
        obj = bpy.data.objects.new('exhaust', bpy.data.meshes.new('exhaust'))
        bpy.data.collections['Export'].objects.link(obj)
        for m in bpy.data.objects['body'].data.materials:
            obj.data.materials.append(m)
    if 'dark' not in [m.name for m in obj.data.materials]:
        dark = bpy.data.materials.get('dark') or bpy.data.materials.new('dark')
        dark.diffuse_color = (0.23, 0.23, 0.23, 1)
        obj.data.materials.append(dark)
    return obj


def press(objects, xs, zs, to_y, below=None):
    """Moves the objects' vertices within x range xs and z range zs that lie below `below` (default to_y) to height
    to_y: flattens flaps onto a plane or cuts a notch in a lower edge without opening a hole."""
    below = to_y if below is None else below
    n = 0
    for name in objects:
        obj = bpy.data.objects[name]
        mw, inv = obj.matrix_world, obj.matrix_world.inverted()
        for v in obj.data.vertices:
            w = mw @ v.co
            if xs[0] < w.x < xs[1] and zs[0] < -w.y < zs[1] and w.z < below:
                w.z = to_y
                v.co = inv @ w
                n += 1
        obj.data.update()
    print(f'pressed {n} vertices to y = {to_y}')


def build(pipes, y, r, mouth_z, silencer):
    """pipes: the x of each tailpipe at height y, radius r, its mouth at mouth_z; silencer: (x, y, half-width,
    half-height, rear z, front z). The pipes start inside the silencer."""
    sx, sy, rx, ry, z0, z1 = silencer
    back_z = z0 + 0.12
    pipe = [
        (back_z, r, 'chrome'),
        (mouth_z + 0.008, r, 'chrome'),
        (mouth_z, r - WALL / 2, 'chrome'),  # the rounded lip
        (mouth_z + 0.003, r - WALL, 'black'),  # the inside wall
        (mouth_z + DEPTH, r - WALL, 'black'),
        (mouth_z + DEPTH, 0.001, 'chrome'),  # the bottom of the hole; then the closed back end
        (back_z, 0.001, 'chrome'),
    ]
    box = [(z0, 0.001, 'dark'), (z0, 0.9, 'dark'), (z0 + 0.015, 1, 'dark'), (z1 - 0.015, 1, 'dark'), (z1, 0.9, 'dark'),
           (z1, 0.001, 'dark')]
    obj = exhaust_object()
    slots = [m.name for m in obj.data.materials]
    bm = bmesh.new()
    for x in pipes:
        solid(bm, slots, pipe, lambda z, s, t, x=x: to_blender(x + s * math.cos(t), y + s * math.sin(t), z))
    solid(bm, slots, box, lambda z, s, t: to_blender(sx + s * rx * math.cos(t), sy + s * ry * math.sin(t), z))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    lo = Vector([min(v.co[i] for v in bm.verts) for i in range(3)])
    hi = Vector([max(v.co[i] for v in bm.verts) for i in range(3)])
    centre = (lo + hi) / 2
    bmesh.ops.translate(bm, verts=bm.verts, vec=-centre)  # origin in the middle, where the loose part falls from
    bm.to_mesh(obj.data)
    bm.free()
    obj.location = centre
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.set_sharp_from_angle(angle=0.7)
    return obj
