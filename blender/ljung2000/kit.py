"""
Builds the Ljung 2000 16V's model from the Ljung 1600 S's: the kit car on the same body, and saves ljung2000.blend
next to this script.

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung2000/kit.py

The 1600's mesh is left as it is; the kit car's look is bolted on as parts of their own: black flares over the wider
track (1.51 m instead of 1.48 m), one large lamp per side in place of the twin lamps, a roof
scoop and mud flaps behind the wheels. The body sits 2 cm lower over the wheels; that is the centre of gravity in
src/physics/params.ts, not the model.

After that the .blend file is the source: edit it in Blender and run blender/export.py.

A record only: it was run on the Ljung 1600's model as it was until December 2026, the source's own mesh converted.
The 1600 has since been built anew (blender/ljung1600/cast_body.py), and this script does not run on that file.
"""

import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))

# The wheel centres (z, y) and half tracks as in params.ts; the wheels sit 2 cm higher in the arches than on the 1600.
WHEELS = [(0.939, -0.18), (-1.536, -0.18)]
TRACK = [0.754, 0.744]
# The flares: an arc around the arch (centre z, y as the 1600's wheels) from the inner to the outer radius, out to
# FLARE_X, 1 cm inside the front tyres' outer face (0.89 m), so the tyres stand out a little.
ARCHES = [(0.939, -0.192), (-1.536, -0.206)]
FLARE_R, FLARE_X = (0.345, 0.43), 0.88
# The single headlamp per side: centre (|x|, y) and radius, over the 1600's outer lamp; the inner one is covered by
# the black lamp housing.
LAMP = (0.60, 0.12, 0.1)
# The roof scoop: half width, and its foot from z0 (front, intake) to z1, height above the roof.
SCOOP = (0.17, -0.02, -0.42, 0.065)


def to_blender(x, y, z):
    return Vector((x, -z, y))


def to_car(v):
    return v.x, v.z, -v.y


def shell_tree():
    """The body and its panels as one BVH, to fit the parts onto (the objects have no transform)."""
    bm = bmesh.new()
    for o in bpy.data.collections['Export'].objects:
        if o.name == 'body' or o.name.startswith('body_'):
            bm.from_mesh(o.data)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    return tree


def hit(tree, origin, direction):
    loc = tree.ray_cast(to_blender(*origin), to_blender(*direction))[0]
    return to_car(loc) if loc else None


def new_part(name, bm, mats, centre=True):
    """An object in the Export collection from a bmesh in car coordinates, material indices into mats, with its
    origin at its centre (a loose part)."""
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(bpy.data.materials[m])
    obj = bpy.data.objects.new(name, mesh)
    bpy.data.collections['Export'].objects.link(obj)
    if centre:
        vs = mesh.vertices
        c = (Vector([min(v.co[i] for v in vs) for i in range(3)]) + Vector([max(v.co[i] for v in vs) for i in range(3)])) / 2
        mesh.transform(Matrix.Translation(-c))
        obj.location = c
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.set_sharp_from_angle(angle=0.7)
    return obj


def box(bm, xs, ys, zs, mat=0):
    r = bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=Vector((xs[1] - xs[0], zs[1] - zs[0], ys[1] - ys[0])), verts=r['verts'])
    bmesh.ops.translate(bm, vec=to_blender(sum(xs) / 2, sum(ys) / 2, sum(zs) / 2), verts=r['verts'])
    for f in {f for v in r['verts'] for f in v.link_faces}:
        f.material_index = mat


def disc(bm, x, y, r, zs, mat):
    res = bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=r, radius2=r, depth=zs[1] - zs[0])
    bmesh.ops.rotate(bm, cent=Vector(), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'), verts=res['verts'])
    bmesh.ops.translate(bm, vec=to_blender(x, y, sum(zs) / 2), verts=res['verts'])
    for f in {f for v in res['verts'] for f in v.link_faces}:
        f.material_index = mat


def flare(tree, s, zw, yw, name):
    """Black flare around the arch: from the body's side out to FLARE_X, over the wheel from sill to sill."""
    bm = bmesh.new()
    r0, r1 = FLARE_R
    rings, x0 = [], None
    for i in range(25):
        a = math.radians(-12 + 204 * i / 24)
        c, sn = math.cos(a), math.sin(a)
        p = hit(tree, (s * 2, yw + (r1 - 0.01) * sn, zw + (r1 - 0.01) * c), (-s, 0, 0))
        x0 = abs(p[0]) - 0.006 if p else x0  # below the sill there is no side; keep the last one
        ring = [(x0, r0), (FLARE_X, r0 + 0.008), (FLARE_X, r1 - 0.015), (x0, r1)]
        rings.append([bm.verts.new(to_blender(s * x, yw + r * sn, zw + r * c)) for x, r in ring])
    for a, b in zip(rings, rings[1:]):
        for i in range(4):
            j = (i + 1) % 4
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_part(name, bm, ['black'])


def headlamp(tree, s, side):
    """One large lamp in a black ring; the whole lens glows with the headlights on."""
    x, y, r = LAMP
    face = hit(tree, (s * x, y, 3), (0, 0, -1))[2] + 0.006
    bm = bmesh.new()
    disc(bm, s * x, y, r + 0.01, (face - 0.04, face - 0.004), 0)
    disc(bm, s * x, y, r, (face - 0.04, face), 1)
    return new_part(f'headlight_{side}', bm, ['black', 'lamp'])


def scoop(tree):
    """A painted air scoop on the roof with a black intake facing forward; its foot follows the roof."""
    hx, z0, z1, h = SCOOP
    roof = lambda z: hit(tree, (0, 3, z), (0, -1, 0))[1] - 0.005  # noqa: E731
    # Side profile (z, y): the intake at the front, sloping down to the roof at the back.
    prof = [(z0, roof(z0)), (z1, roof(z1)), (z1 + 0.06, roof(z1 + 0.06) + 0.02), (z0 - 0.05, roof(z0) + h), (z0, roof(z0) + h)]
    bm = bmesh.new()
    left = [bm.verts.new(to_blender(hx, y, z)) for z, y in prof]
    right = [bm.verts.new(to_blender(-hx, y, z)) for z, y in prof]
    faces = [bm.faces.new(left), bm.faces.new(list(reversed(right)))]
    for i in range(len(prof)):
        j = (i + 1) % len(prof)
        f = bm.faces.new((left[i], left[j], right[j], right[i]))
        f.material_index = 1 if i == len(prof) - 1 else 0  # the front face is the intake
        faces.append(f)
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    return new_part('scoop', bm, ['paint', 'black'])


def flap(s, zw, name):
    """A mud flap behind the wheel, inside the flare, about 12 cm above the ground."""
    bm = bmesh.new()
    box(bm, sorted((s * 0.64, s * 0.86)), (-0.36, -0.2), (zw - 0.395, zw - 0.38))
    return new_part(name, bm, ['black'])


def reference(wheel):
    """The model's wheel (the game places it by the physics) and the Reference collection's three others at the kit
    car's track and height."""
    refs = [o for o in bpy.data.collections['Reference'].objects if o.name.startswith('wheel_ref')]
    for o in refs:
        bpy.data.objects.remove(o)
    coll = bpy.data.collections['Reference']
    wheel.location = to_blender(TRACK[0], WHEELS[0][1], WHEELS[0][0])
    for (zw, yw), xw in zip(WHEELS, TRACK):
        for s in (1, -1):
            if (zw, s) == (WHEELS[0][0], 1):
                continue
            w = wheel.copy()
            w.name = 'wheel_ref'
            w.location = to_blender(s * xw, yw, zw)
            w.scale.x = s
            coll.objects.link(w)
    for o in coll.objects:
        if o.name.startswith('ground'):
            o.location.z = -0.48


def main():
    tree = shell_tree()
    for side in 'LR':
        bpy.data.objects.remove(bpy.data.objects[f'headlight_{side}'])
    parts = [scoop(tree)]
    for s, side in ((1, 'L'), (-1, 'R')):
        parts.append(headlamp(tree, s, side))
        for (zw, yw), pos in zip(ARCHES, 'FR'):
            parts.append(flare(tree, s, zw, yw, f'flare_{pos}{side}'))
            parts.append(flap(s, zw, f'flap_{pos}{side}'))
    reference(bpy.data.objects['wheel'])
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'ljung2000.blend'))
    for o in parts:
        print(f'{o.name}: {len(o.data.polygons)} faces')


main()
