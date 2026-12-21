"""
Gives parts delivered finished (blender/cast_part.py) the normals they came without, and makes the other side's parts from
them. Without its own a light part is shaded by its few triangles, and the sky's reflection along it is ragged in the game.

    blender -b <the car's .blend> --disable-autoexec -P blender/cast_shade.py -- <delivered> <dense> <out> <low> <high>

<delivered> and <dense> hold one .blend per part, named after its object: the light parts and the dense surfaces they were
built from. The dense surface gives the normals between the heights <low> and <high> (m), where a crease is new. Everywhere
else the car's own part does: its surface was evened out when it was cast, and it matches the panels round it. Points that
carry a normal already ('shade', see blender/export.py) keep it. A part named _L is also written mirrored as _R, unless
<delivered> has that one too.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

NEAR = 0.012  # a surface is looked for this far from a point
FADE = 0.03  # the dense surface's normals give way to the car's over this height
OFF = np.cos(np.radians(30))  # a normal further than this from the part's own is of another surface, past an edge

given, dense_folder, out, low, high = sys.argv[sys.argv.index('--') + 1:]
low, high = float(low), float(high)


def part(folder, name):
    with bpy.data.libraries.load(os.path.join(folder, name + '.blend')) as (_, taken):
        taken.objects = [name]
    return taken.objects[0]


def surface(mesh):
    """The faces of `mesh` that are no rolled edge, as triangles, and the normal at each point: the one it carries, or else
    that of those faces."""
    lip, shade = mesh.attributes.get('lip'), mesh.attributes.get('shade')
    mesh.calc_loop_triangles()
    tris = [tuple(t.vertices) for t in mesh.loop_triangles if not (lip and lip.data[t.polygon_index].value)]
    at = [v.co for v in mesh.vertices]
    normal = np.zeros((len(at), 3))
    for t in tris:
        normal[list(t)] += np.array((at[t[1]] - at[t[0]]).cross(at[t[2]] - at[t[0]]))
    for i, own in enumerate(shade.data if shade else ()):
        if any(own.vector):
            normal[i] = own.vector
    return at, tris, normal / np.maximum(np.linalg.norm(normal, axis=1), 1e-12)[:, None]


def reader(mesh):
    """The normal of the surface `mesh` at the place on it nearest a point, or None if that is far."""
    at, tris, normal = surface(mesh)
    tree = BVHTree.FromPolygons(at, tris)

    def read(point):
        spot, _, face, _ = tree.find_nearest(point, NEAR)
        if spot is None:
            return None
        a, b, c = (at[k] for k in tris[face])
        whole = (b - a).cross(c - a)
        weights = [(b - spot).cross(c - spot).dot(whole), (c - spot).cross(a - spot).dot(whole), (a - spot).cross(b - spot).dot(whole)]
        return Vector(np.array(weights) @ normal[list(tris[face])]).normalized()
    return read


parts = {name: part(given, name) for name in sorted(f[:-6] for f in os.listdir(given) if f.endswith('.blend'))}
for name, obj in parts.items():
    mesh = obj.data
    at, tris, own = surface(mesh)
    new, was = reader(part(dense_folder, name).data), reader(bpy.data.objects[name].data)
    shade = mesh.attributes.get('shade') or mesh.attributes.new('shade', 'FLOAT_VECTOR', 'POINT')
    points = sorted({i for t in tris for i in t})
    without = 0
    for i in points:
        if any(shade.data[i].vector):
            continue
        share = float(np.clip(1 - max(low - at[i].z, at[i].z - high) / FADE, 0, 1))
        n = sum((s * v for s, v in ((share, new(at[i])), (1 - share, was(at[i]))) if v and v.dot(Vector(own[i])) > OFF), Vector())
        if n.length:
            shade.data[i].vector = n.normalized()
        else:
            without += 1
    print(f'cast_shade: {name}: {len(points)} points, {without} left without a normal')

os.makedirs(out, exist_ok=True)
for name, obj in parts.items():
    was = bpy.data.objects.get(name)
    if was and was is not obj:
        was.name = name + '_was'
    obj.name = name
    bpy.data.libraries.write(os.path.join(out, name + '.blend'), {obj})
for name, obj in parts.items():
    other = name[:-1] + 'R'
    if not name.endswith('_L') or other in parts:
        continue
    bpy.data.objects[other].name = other + '_was'
    obj.name = other
    obj.location.x *= -1
    flip = bmesh.new()
    flip.from_mesh(obj.data)
    shade = flip.verts.layers.float_vector['shade']
    for v in flip.verts:
        v.co.x *= -1
        v[shade] = v[shade] * Vector((-1, 1, 1))
    bmesh.ops.reverse_faces(flip, faces=flip.faces)
    flip.to_mesh(obj.data)
    flip.free()
    bpy.data.libraries.write(os.path.join(out, other + '.blend'), {obj})
    print(f'cast_shade: {other}: the mirror image of {name}')
