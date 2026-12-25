"""
Transfers a car model from Blender to the game: writes src/render/models/<file>.ts, and its rim to a file of its
own, src/render/models/rims/<file>.ts, which the game can fit to any car.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/export.py -- ao

The objects in the Export collection become the car's parts. The object 'body' is the body shell that
dents; the others are loose details that fall off in crashes, with their origin at the object's origin.
Names starting with 'flap' are mud flaps and 'pod' is the auxiliary light pod (class 2 only). The material
names are the colours in src/render/models/model.ts.

The object 'wheel' is the whole wheel: its rim goes to the rim's file as the part 'rim', the rest stays with the car
as the part 'tyre' (rim_faces). 'wheel@<trim>' gives the rim file <file><Trim>.ts. Both parts say where the rim's
lip is ('lip'), by which the game seats another car's rim in the tyre.

With `-- ao` after the script, every point also gets a byte of baked ambient occlusion (bake_occlusion), which
the game multiplies into the colour: it darkens what the screen-space occlusion is too coarse for, the gaps
between panels, the inside of a lamp's opening, the arches. Every car's model is exported with it; a model
without it simply has none. An object with the property 'occlusion_floor' (0-1, set by its recipe) is darkened no
further than that: what stands deep under a clear lens, which the light comes in through.

Blender's axes become the car's: x = X, y = Z, z = -Y (the car points towards -Y). Positions are stored in
millimetres. A cast panel's points also get the normal of its surface (blender/cast.py), which the game shades
it with.
"""

import base64
import os
import struct
import sys
from math import cos, sin, sqrt

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def to_car(v):
    return v.x, v.z, -v.y


def b64(fmt, values):
    return base64.b64encode(struct.pack('<%d%s' % (len(values), fmt), *values)).decode()



# Baked ambient occlusion. Rays go out over each point's hemisphere and the hits within REACH darken it, so a
# panel's gap, a lamp's opening and an arch go dark and a roof stays as it is. Constants after Strada's coachwork.py
# (MIT), which bakes the same way; the numbers are fitted again to the pictures of this game.
RAYS = 128
REACH = 0.30
# Paint and glass are broad: a hit closer than CLOSE is the panel's own rolled edge or a neighbour's lip, and a
# rivet or a seam must not darken a whole panel. A small part (a lamp, a mirror, a wheel) takes every hit.
BROAD = ('paint', 'glass')
CLOSE = (0.003, 0.022)
# What is left of the colour where the hemisphere is shut, and how much of the occlusion counts: broad faces mildly.
FLOOR = {True: 0.40, False: 0.12}
GAIN = {True: 0.9, False: 1.0}
# A lamp's glass is lit from within, so it is never darkened far.
LAMPS = ('lamp', 'lens', 'diffuser', 'reverse', 'smoked_reverse', 'tail', 'parking', 'amber', 'tinted', 'fog', 'reflector', 'smoked')
# How far the values are evened out over a part's surface, across creases not at all: (normal agreement)^4 weights.
SMOOTH = {True: 0.72, False: 0.12}


def hemisphere_rays():
    """Evenly spread directions over the whole sphere (a golden-angle spiral); the ones facing away are skipped."""
    rays = []
    for i in range(RAYS):
        h = 2 * (i + 0.5) / RAYS - 1
        a = 2.39996323 * i
        r = sqrt(1 - h * h)
        rays.append(Vector((r * cos(a), r * sin(a), h)))
    return rays


def occluder_tree(depsgraph, objs):
    """Everything that can shade the car, in Blender's world space: the exported parts and the reference wheels."""
    verts, tris = [], []
    for obj in objs:
        mesh = obj.evaluated_get(depsgraph).to_mesh()
        mesh.calc_loop_triangles()
        first = len(verts)
        verts.extend((obj.matrix_world @ v.co)[:] for v in mesh.vertices)
        slots = [s.material.name if s.material else 'paint' for s in obj.material_slots] or ['paint']
        # A clear lens ('lens') shades nothing: what is behind it is meant to be seen.
        tris.extend(tuple(first + i for i in t.vertices) for t in mesh.loop_triangles
                    if slots[min(t.material_index, len(slots) - 1)] != 'lens')
        obj.evaluated_get(depsgraph).to_mesh_clear()
    return BVHTree.FromPolygons(verts, tris, all_triangles=True)


def bake_occlusion(obj, depsgraph, tree, rays):
    """One value (0-255) per vertex of `obj`, and which of them lie on a face of `lit` glass: 255 is open."""
    mesh = obj.evaluated_get(depsgraph).to_mesh()
    mw = obj.matrix_world
    rot = mw.to_3x3()
    slots = [s.material.name if s.material else 'paint' for s in obj.material_slots] or ['paint']
    n = len(mesh.vertices)
    broad = [False] * n
    floor = [None] * n
    for poly in mesh.polygons:
        name = slots[min(poly.material_index, len(slots) - 1)]
        for v in poly.vertices:
            if name in BROAD:
                broad[v] = True
            if name in LAMPS:
                floor[v] = 0.6
    if obj.get('occlusion_floor') is not None:
        floor = [max(least or 0.0, obj['occlusion_floor']) for least in floor]
    shade = mesh.attributes.get('shade')
    normals = []
    for v in range(n):
        raw = Vector(shade.data[v].vector) if shade and any(shade.data[v].vector) else mesh.vertices[v].normal
        normals.append((rot @ raw).normalized())
    values = [1.0] * n
    for v in range(n):
        p = mw @ mesh.vertices[v].co
        normal = normals[v]
        origin = p + normal * 0.0015
        seen = shut = 0.0
        for ray in rays:
            facing = normal.dot(ray)
            if facing <= 0:
                continue
            seen += facing
            hit = tree.ray_cast(origin, ray, REACH)[3]
            if hit is not None:
                contact = min(1.0, max(0.0, (hit - CLOSE[0]) / (CLOSE[1] - CLOSE[0]))) if broad[v] else 1.0
                shut += facing * min(1.0, 1.08 - hit * 3.47) * contact
        values[v] = 1.0 - GAIN[broad[v]] * shut / seen if seen else 1.0
    # Even out the sampling noise over the surface, but not across a crease: the neighbours count by how well their
    # normals agree.
    near = [[] for _ in range(n)]
    for e in mesh.edges:
        a, b = e.vertices
        w = max(0.0, normals[a].dot(normals[b])) ** 4
        near[a].append((b, w))
        near[b].append((a, w))
    for _ in range(2):
        nxt = values[:]
        for v in range(n):
            total = sum(w for _, w in near[v])
            if total > 0.01:
                mean = sum(values[u] * w for u, w in near[v]) / total
                nxt[v] = values[v] + (mean - values[v]) * SMOOTH[broad[v]]
        values = nxt
    out = [round(255 * min(1.0, max(floor[v] if floor[v] is not None else FLOOR[broad[v]], values[v]))) for v in range(n)]
    obj.evaluated_get(depsgraph).to_mesh_clear()
    return out


# A wheel's piece that ends this far out from the wheel's middle or further in (m) lies behind the spokes: a brake disc
# or a dark backing built into the wheel. The rims' own pieces all reach further out.
BEHIND = 0.06


def rim_faces(obj, depsgraph):
    """Which of a wheel's triangles are its rim (their indices), and the rim's lip: the radius where the rubber takes
    over from it, seen from outside, and how far out it reaches there (some rims run on inside the rubber). The tyre,
    its black cuts, the wall that closes the wheel behind and what is BEHIND the spokes are not the rim."""
    mesh = obj.evaluated_get(depsgraph).to_mesh()
    mesh.calc_loop_triangles()
    slots = [s.material.name for s in obj.material_slots]
    rot = obj.matrix_world.to_3x3()
    co = [to_car(rot @ v.co) for v in mesh.vertices]
    radius = [sqrt(y * y + z * z) for _, y, z in co]
    # The wheel's pieces: triangles that share a point, to the millimetre the game stores.
    spot = [tuple(round(c * 1000) for c in p) for p in co]
    parent = {p: p for p in spot}

    def piece(p):
        while parent[p] != p:
            parent[p] = parent[parent[p]]
            p = parent[p]
        return p

    tris = [(t.index, slots[t.material_index], tuple(t.vertices)) for t in mesh.loop_triangles]
    for _, _, (a, b, c) in tris:
        parent[piece(spot[a])] = piece(spot[b])
        parent[piece(spot[b])] = piece(spot[c])
    rubber = {piece(spot[v[0]]) for _, name, v in tris if name == 'rubber'}
    bead = min(radius[i] for _, name, v in tris if name == 'rubber' for i in v)
    out = {}
    for p, (x, _, _) in zip(spot, co):
        out[piece(p)] = max(out.get(piece(p), x), x)

    def is_rim(name, v):
        at = piece(spot[v[0]])
        if name == 'rubber' or out[at] < BEHIND or name == 'dark' and at in rubber:
            return False
        return name != 'black' or min(radius[i] for i in v) < bead - 0.002

    rim = [(i, name, v) for i, name, v in tris if is_rim(name, v)]

    def outline(faces):
        """How far out the faces reach at each radius (whole mm), along their edges."""
        far = {}
        for v in faces:
            for a, b in zip(v, v[1:] + v[:1]):
                steps = 1 + int(2000 * max(abs(p - q) for p, q in zip(co[a], co[b])))
                for k in range(steps + 1):
                    x, y, z = (p + (q - p) * k / steps for p, q in zip(co[a], co[b]))
                    r = round(1000 * sqrt(y * y + z * z))
                    far[r] = max(far.get(r, x), x)
        return far

    face, tyre = outline([v for _, _, v in rim]), outline([v for _, name, v in tris if name == 'rubber'])
    # Half a millimetre out: where the two lie in the same plane, the rubber is what is seen.
    lip = max(r for r, x in face.items() if r not in tyre or x > tyre[r] + 0.0005)
    obj.evaluated_get(depsgraph).to_mesh_clear()
    return {i for i, _, _ in rim}, [lip / 1000, round(face[lip], 4)]


def export_object(obj, depsgraph, materials, occlusion=None, only=None):
    """The object as a part; `only` is the indices of the triangles to take, all if missing."""
    mesh = obj.evaluated_get(depsgraph).to_mesh()
    mesh.calc_loop_triangles()
    mw = obj.matrix_world
    at = to_car(mw.translation)
    slots = [s.material.name if s.material else 'paint' for s in obj.material_slots] or ['paint']
    # One vertex per (vertex, material), so colour edges become sharp. On smooth-shaded faces also per normal:
    # edges marked sharp in Blender become creases in the game, which computes normals per vertex.
    normals = mesh.corner_normals
    # A cast panel's points carry the normal of its surface (blender/cast.py's 'shade'), which the game shades its
    # faces with, but not its rolled edges, which hang from the same points.
    shade, lip = mesh.attributes.get('shade'), mesh.attributes.get('lip')
    keys, pos, mat, nor, occ, index = {}, [], [], [], [], []
    for tri in mesh.loop_triangles:
        if only is not None and tri.index not in only:
            continue
        name = slots[min(tri.material_index, len(slots) - 1)]
        if name not in materials:
            materials.append(name)
        m = materials.index(name)
        smooth = mesh.polygons[tri.polygon_index].use_smooth
        own = shade and not (lip and lip.data[tri.polygon_index].value)
        for v, loop in zip(tri.vertices, tri.loops):
            given = to_car(shade.data[v].vector) if own else (0, 0, 0)
            key = (v, m, given if any(given) else tuple(round(c, 3) for c in normals[loop].vector) if smooth else None)
            if key not in keys:
                keys[key] = len(keys)
                p = to_car(mw @ mesh.vertices[v].co)
                pos.extend(round((p[i] - at[i]) * 1000) for i in range(3))
                mat.append(m)
                nor.extend(round(c * 127) for c in given)
                if occlusion:
                    occ.append(occlusion[v])
            index.append(keys[key])
    obj.evaluated_get(depsgraph).to_mesh_clear()
    assert len(keys) < 65536, f'{obj.name}: too many vertices ({len(keys)})'
    assert all(-32768 <= c < 32768 for c in pos), f'{obj.name}: outside ±32 m'
    return {
        'name': obj.name,
        'at': [round(c, 4) for c in at],
        'pos': b64('h', pos),
        'mat': b64('B', mat),
        **({'nor': b64('b', nor)} if any(nor) else {}),
        **({'occ': b64('B', occ)} if occlusion else {}),
        'index': b64('H', index),
    }, len(keys), len(index) // 3


def write(out, source, name, materials, parts):
    lines = [
        f'// Generated by blender/export.py from {source}. Edit the model in Blender, not this file.',
        f"import type {{ ModelData }} from '{'../model' if parts[0]['name'] == 'rim' else './model'}';",
        '',
        f'export const {name}: ModelData = {{',
        f'  materials: {materials!r},',
        '  parts: [',
    ]
    for p in parts:
        lip = f", lip: {p['lip']}" if 'lip' in p else ''
        nor = f", nor: '{p['nor']}'" if 'nor' in p else ''
        occ = f", occ: '{p['occ']}'" if 'occ' in p else ''
        lines.append(f"    {{ name: '{p['name']}', at: {p['at']}{lip}, pos: '{p['pos']}', mat: '{p['mat']}'{nor}{occ}, index: '{p['index']}' }},")
    lines += ['  ],', '};', '']
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w') as f:
        f.write('\n'.join(lines))
    print('wrote', out, os.path.getsize(out) // 1024, 'kB')


def main():
    blend = bpy.data.filepath
    name = os.path.splitext(os.path.basename(blend))[0]
    root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(blend))))
    out = os.path.join(root, 'src', 'render', 'models', f'{name}.ts')
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from plates import fit_plates
    fit_plates(name, bpy.data.collections['Export'].objects)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    materials, parts = [], []
    objs = sorted(bpy.data.collections['Export'].objects, key=lambda o: (o.name != 'body', o.name))
    ao = 'ao' in sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else False
    if ao:
        shading = [o for o in objs if o.type == 'MESH']
        if 'Reference' in bpy.data.collections:
            shading += [o for o in bpy.data.collections['Reference'].objects if o.type == 'MESH']
        # Hoshi's two wings are mutually exclusive. Keep their shadows off the shared
        # hatch so it also looks right when the wing comes off.
        wings = [o for o in shading if o.name.partition('@')[0] == 'wing']
        if len(wings) > 1:
            shading = [o for o in shading if o not in wings]
        tree, rays = occluder_tree(depsgraph, shading), hemisphere_rays()
    # A part made for a career part ('<part>+<id>', src/render/variants.ts) takes the plain part's place: such parts
    # are shaded only by each other when made for the same career parts, never by those made for others.
    ids = {o.name: o.name.split('+')[1:] for o in objs}
    optional = {name.split('+')[0] for name in ids if ids[name]}
    # Alternative wheels occupy the same axle position (240 GL and Turbo).
    # Bake each wheel without the other trim's rim covering its face.
    wheels = {o for o in objs if o.name.partition('@')[0] == 'wheel'}
    for obj in objs:
        if obj.type != 'MESH':
            continue
        own = tree
        if ao and len(wings) > 1 and obj in wings:
            own = occluder_tree(depsgraph, shading + [obj])
        elif ao and obj in wheels and len(wheels) > 1:
            own = occluder_tree(depsgraph, [o for o in shading if o not in wheels or o == obj])
        elif ao and obj.name.split('+')[0] in optional:
            own = occluder_tree(depsgraph, [o for o in shading if o.name.split('+')[0] not in optional or ids[o.name] == ids[obj.name]])
        occlusion = bake_occlusion(obj, depsgraph, own, rays) if ao else None
        kind, _, trim = obj.name.partition('@')
        only = None
        if kind == 'wheel':
            rim, lip = rim_faces(obj, depsgraph)
            colours = []
            part, verts, tris = export_object(obj, depsgraph, colours, occlusion, rim)
            rim_name = name + trim.capitalize()
            write(os.path.join(os.path.dirname(out), 'rims', f'{rim_name}.ts'), os.path.relpath(blend, root), rim_name, colours,
                  [{**part, 'name': 'rim', 'lip': lip}])
            print(f'{obj.name}, its rim: {verts} vertices, {tris} triangles')
            obj.data.calc_loop_triangles()
            only = set(range(len(obj.data.loop_triangles))) - rim
        part, verts, tris = export_object(obj, depsgraph, materials, occlusion, only)
        if kind == 'wheel':
            part.update(name=obj.name.replace('wheel', 'tyre'), lip=lip)
        parts.append(part)
        print(f'{part["name"]}: {verts} vertices, {tris} triangles')
    write(out, os.path.relpath(blend, root), name, materials, parts)


main()
