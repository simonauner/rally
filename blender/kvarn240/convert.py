"""
Turns the Kvarn 240's model (an untextured AI-generated mesh from Meshy, a .blend or .glb with a 'body' and four
wheels) into the game's format, and saves kvarn240.blend next to this script.

    blender -b --factory-startup -P blender/kvarn240/convert.py -- <model.blend|model.glb>

The mesh is used as it is: it is not smoothed, thinned, mirrored, scaled or moved (it is already in the game's
frame: Blender X = x, Y = -z, Z = y, ground at y = -0.551), and the physics in src/physics/params.ts follow its
measurements. The model has no texture, so the colour fields (glass, bumpers, intake) are bounded by planes measured
on its shape, which the mesh is cut along; everything else is paint.

The model's lamps are only vague bumps, so the lamps are the game's own: the headlights with the grille between them,
the tail lights and the number plates are built from boxes as on the car's earlier, hand-made model, and bent onto
the mesh's front and rear (each vertex is moved along z by the surface's depth there). The body under them is black.

Parts, as the game expects them (src/render/carMesh.ts): the shell split into body, four doors, bumpers and boot lid,
which dent separately; the lamps, grille and plates as units of their own; mirrors, the wing and the exhaust pipe as
loose parts; and the left front wheel as 'wheel', which the game copies to the other corners.

After that the .blend file is the source: edit it in Blender and run blender/export.py.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))

GROUND = -0.551
# The front wheel's centre (z, y) and radius, the rear axle's z and the half tracks, as in the mesh and in params.ts.
# The game copies the front wheel to the rear, so the reference wheels stand on the ground with its radius.
WHEEL_R = 0.2965
WHEELS = [(1.0725, GROUND + WHEEL_R), (-1.404, GROUND + WHEEL_R)]
TRACK = [0.705, 0.731]
# Faces of the wheel further than this from the axle are tyre, the rest is rim.
TYRE_IN = 0.198

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.77, 0.33, 0.23)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('dark', (0.23, 0.23, 0.23)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
    ('amber', (0.91, 0.56, 0.16)),
    ('tail', (0.63, 0.09, 0.09)),
    ('reverse', (0.95, 0.95, 0.95)),
    ('plate', (0.93, 0.93, 0.92)),
    ('rubber', (0.14, 0.14, 0.14)),
]
M = {name: i for i, (name, _) in enumerate(MATERIALS)}


def to_blender(x, y, z):
    return Vector((x, -z, y))


def to_car(v):
    return v.x, v.z, -v.y


# --- Colour fields on the mesh (car coordinates: x left, y up, z forward) -------------------------

# The cabin: the side glass between the belt and the top edge, behind the A-pillar's line and ahead of the C-pillar's
# ((z, y) pairs, the glass is convex at both), with a black B-post and a black divider between the rear door glass and
# the quarter light. The windscreen and rear screen between their base and top, narrowing upwards (|x| + k y < d).
BELT, SIDE_TOP = 0.38, 0.735
A_LINE = ((0.36, 0.40), (0.05, 0.725))
C_LINE = ((-1.505, 0.40), (-1.24, 0.67))
B_POST = (-0.46, -0.35)
DIVIDER = (((-1.125, 0.40), (-1.045, 0.67)), ((-1.185, 0.40), (-1.11, 0.67)))
SCREEN_Y, SCREEN_SIDE = (0.42, 0.77), (0.31, 0.84)
BACKLIGHT_Y, BACKLIGHT_SIDE = (0.41, 0.765), (0.19, 0.738)
# Black bumpers: the front one ahead of z and below y (with the lip under it), the rear one behind z and below y.
BUMPER_FRONT = (1.46, -0.075)
BUMPER_REAR = (-2.07, -0.04)
# The exhaust tip under the rear bumper on the left: |x| range, y range, z behind which.
PIPE = ((0.535, 0.625), (-0.305, -0.23), -2.28)
# Panels: door seams below the belt (z: front door's front edge, B-post, rear door's rear edge), the sill, the rear
# door's step over the wheel arch (z of its edge below y), the boot lid (z behind which, y above which, half width).
DOOR_SEAMS = (0.47, -0.405, -1.50)
SILL_Y = -0.29
ARCH_STEP = (-1.19, 0.13)
DECK = (-1.88, 0.28, 0.72)
# The wing on the boot lid: behind z and above y. In the middle it is moulded into the lid, with a stub of its foot ahead
# of it, so the lid behind z, above y and within |x| is cut away and covered with a smooth lid; the Kvarn 240 GL leaves
# the wing off.
WING = (-2.27, 0.318)
UNDER_WING = (-2.15, 0.29, 0.70)
# The mirrors: |x| beyond, y above, z range.
MIRROR = (0.79, 0.37, (0.2, 0.5))

# The game's lamps, scaled to the mesh's front and rear (car coordinates; |x| for the left side). In front the
# headlights (a large glass in a chrome frame and a corner light, clear at the top and yellow at the bottom, that
# wraps around the corner) with the grille between them at the same height; the plate on the bumper.
LAMP_Y = (-0.035, 0.185)
HEAD_X, CORNER_X, CORNER_SPLIT = (0.245, 0.585), (0.592, 0.765), 0.07
GRILLE_X, BADGE_Y = 0.236, (0.10, 0.15)
FRONT_PLATE = (0.26, (-0.215, -0.105))
# At the rear three columns in two rows with chrome dividers: indicator outermost and reversing light in the middle
# at the top, red otherwise; the plate in the recess between the lamps.
TAIL_Y, TAIL_X, TAIL_SPLIT = (-0.025, 0.185), (0.34, 0.775), 0.08
REAR_PLATE = (0.26, (-0.01, 0.10))
# Lamps reach this far (m) into the body; outside |x| = CORNER the body turns around the corner.
DEPTH = 0.03
CORNER = 0.68


def ahead(c, line):
    """How far the point is ahead of the line through two (z, y) points, along its normal."""
    (z0, y0), (z1, y1) = line
    n = Vector((y0 - y1, z1 - z0)).normalized()
    if n.x < 0:
        n = -n
    return (c[2] - z0) * n.x + (c[1] - y0) * n.y


def side_glass(c):
    return BELT < c[1] < SIDE_TOP and ahead(c, A_LINE) < 0 and ahead(c, C_LINE) > 0


def front_lamps(c):
    """Behind the headlights and the grille."""
    return c[2] > 1.3 and abs(c[0]) < CORNER_X[1] and LAMP_Y[0] - 0.008 < c[1] < LAMP_Y[1] + 0.008


def rear_lamps(c):
    """Behind the tail lights and the rear plate."""
    x, y, z = c
    if z > -2.0:
        return False
    if TAIL_X[0] - 0.008 < abs(x) < TAIL_X[1] and TAIL_Y[0] - 0.008 < y < TAIL_Y[1] + 0.008:
        return True
    return abs(x) < REAR_PLATE[0] and REAR_PLATE[1][0] < y < REAR_PLATE[1][1]


def in_pipe(c):
    return PIPE[0][0] < c[0] < PIPE[0][1] and PIPE[1][0] < c[1] < PIPE[1][1] and c[2] < PIPE[2]


def body_material(c, n):
    """The palette material of a body face from its centre and normal."""
    x, y, z = c
    ax = abs(x)
    if front_lamps(c) or rear_lamps(c):
        return 'black'
    if z > BUMPER_FRONT[0] and y < BUMPER_FRONT[1]:
        return 'black'
    if z < BUMPER_REAR[0] and y < BUMPER_REAR[1]:
        return 'chrome' if in_pipe(c) else 'black'
    if abs(n.x) > 0.5 and side_glass(c):
        if B_POST[0] < z < B_POST[1] or (ahead(c, DIVIDER[0]) < 0 and ahead(c, DIVIDER[1]) > 0):
            return 'black'
        return 'glass'
    if n.z > 0.1 and 0.1 < z < 0.75 and SCREEN_Y[0] < y < SCREEN_Y[1] and ax + SCREEN_SIDE[0] * y < SCREEN_SIDE[1]:
        return 'glass'
    if n.z < 0.05 and -1.9 < z < -1.2 and BACKLIGHT_Y[0] < y < BACKLIGHT_Y[1] and ax + BACKLIGHT_SIDE[0] * y < BACKLIGHT_SIDE[1]:
        return 'glass'
    return 'paint'


def cuts():
    """The zones and the planes (normal, d in car coordinates) the faces in them are cut along."""
    Z = lambda z: ((0, 0, 1), z)  # noqa: E731
    Y = lambda y: ((0, 1, 0), y)  # noqa: E731
    X = lambda *xs: [p for x in xs for p in (((1, 0, 0), x), ((-1, 0, 0), x))]  # noqa: E731
    Xy = lambda k, d: [((1, k, 0), d), ((-1, k, 0), d)]  # noqa: E731  # |x| + k y = d

    def line(l):
        (z0, y0), (z1, y1) = l
        n = Vector((0, z1 - z0, y0 - y1)).normalized()
        return n, n.dot(Vector((0, y0, z0)))

    return [
        (lambda c: c[2] > 1.3, [Y(LAMP_Y[0] - 0.008), Y(LAMP_Y[1] + 0.008), Y(BUMPER_FRONT[1])] + X(CORNER_X[1])),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.1 and c[1] < 0, [Z(BUMPER_FRONT[0])]),
        (lambda c: c[2] < -2.0, [Y(v) for v in (TAIL_Y[0] - 0.008, TAIL_Y[1] + 0.008, *REAR_PLATE[1], BUMPER_REAR[1], *PIPE[1])]
         + X(TAIL_X[0] - 0.008, TAIL_X[1], REAR_PLATE[0], *PIPE[0]) + [Z(PIPE[2])]),
        (lambda c: c[2] < BUMPER_REAR[0] + 0.1 and c[1] < 0.05, [Z(BUMPER_REAR[0])]),
        (lambda c: c[1] > 0.33 and -2.0 < c[2] < 0.8, [Y(v) for v in (BELT, SIDE_TOP, *SCREEN_Y, *BACKLIGHT_Y)]
         + [Z(v) for v in B_POST] + [line(l) for l in (A_LINE, C_LINE, *DIVIDER)] + Xy(*SCREEN_SIDE) + Xy(*BACKLIGHT_SIDE)),
        (lambda c: abs(c[0]) > 0.5, [Z(v) for v in (*DOOR_SEAMS, ARCH_STEP[0])] + [Y(SILL_Y), Y(ARCH_STEP[1])]),
        (lambda c: abs(c[0]) > 0.7 and c[1] > 0.3 and 0.1 < c[2] < 0.6, X(MIRROR[0]) + [Y(MIRROR[1])] + [Z(v) for v in MIRROR[2]]),
        (lambda c: c[2] < DECK[0] + 0.05 and c[1] > DECK[1] - 0.05, X(DECK[2], UNDER_WING[2]) + [Y(DECK[1]), Y(WING[1]), Y(UNDER_WING[1]), Z(DECK[0]), Z(WING[0]), Z(UNDER_WING[0])]),
    ]


# --- Reading and preparing the model --------------------------------------------------------------


def load(path):
    if path.endswith('.blend'):
        bpy.ops.wm.open_mainfile(filepath=path)
    else:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=path)
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.data.transform(o.matrix_world)
            o.matrix_world = Matrix.Identity(4)
    return bpy.data.objects['body'], bpy.data.objects['wheel_fl']


def weld(obj):
    """Joins the vertices the import splits along the UV seams, so the surface shades as one piece. Moves nothing: the
    vertices it joins lie on top of each other."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    bm.to_mesh(obj.data)
    bm.free()


def palette():
    mats = []
    for name, rgb in MATERIALS:
        mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        mat.diffuse_color = (*rgb, 1)
        mats.append(mat)
    return mats


def set_materials(obj):
    """Gives the object every material in the palette, in the same order, so material index = M[name]."""
    obj.data.materials.clear()
    for mat in palette():
        obj.data.materials.append(mat)


def face_info(f):
    """The face centre and normal in car coordinates (the objects have no transform until the end)."""
    return to_car(f.calc_center_median() if isinstance(f, bmesh.types.BMFace) else f.center), Vector(to_car(f.normal))


def bisect(bm, zone, planes):
    for n, d in planes:
        n = Vector(n)
        n, d = n.normalized(), d / n.length
        faces = [f for f in bm.faces if zone(to_car(f.calc_center_median()))]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(n * d)), plane_no=to_blender(*n))


def cut(body):
    """Cuts the faces in each zone along its planes, so the colour fields and the parts get straight edges. The cuts
    add edges but leave the surface where it is."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for zone, planes in cuts():
        bisect(bm, zone, planes)
    bm.to_mesh(body.data)
    bm.free()


def colour_body(body):
    """Palette material per face; the wheel arch liners (the second slot) are black."""
    old = [p.material_index for p in body.data.polygons]
    set_materials(body)
    body.data.polygons.foreach_set('material_index', [M['black'] if old[p.index] == 1 else M[body_material(*face_info(p))]
                                                      for p in body.data.polygons])


def colour_wheel(wheel):
    """Black tyre and silver rim, by the distance from the axle."""
    vs = wheel.data.vertices
    centre = (Vector([min(v.co[i] for v in vs) for i in range(3)]) + Vector([max(v.co[i] for v in vs) for i in range(3)])) / 2
    set_materials(wheel)
    for p in wheel.data.polygons:
        r = Vector((0, p.center.y - centre.y, p.center.z - centre.z)).length
        p.material_index = M['rubber'] if r > TYRE_IN else M['chrome']


# --- The game's lamps, bent onto the mesh ------------------------------------------------------------


def surface(body, rear):
    """The depth (z) of the body's front (or rear) face at (x, y), and how much the face there faces along z (0-1)."""
    tree = BVHTree.FromObject(body, bpy.context.evaluated_depsgraph_get())
    s = -1 if rear else 1

    def z_at(x, y):
        hit, normal, _, _ = tree.ray_cast(to_blender(x, y, s * 5), to_blender(0, 0, -s))
        if hit is None:
            raise RuntimeError(f'no surface at x={x:.3f} y={y:.3f}')
        return to_car(hit)[2], abs(normal.y)

    return z_at


def lamp_part(name, boxes, z_at, rear):
    """A part made of boxes [(material, (x0, x1), (y0, y1), (out0, out1))], where out is the distance out of the body
    (negative inside it). The boxes are cut every few centimetres (every one at the corners), then each vertex is moved to the body's
    surface at its (x, y), so the part follows the curved front and wraps around the corners. Where the surface turns
    away from z the depth is stretched, so the part stands as far out of it as on the flat."""
    bm = bmesh.new()
    for mat, xs, ys, outs in boxes:
        r = bmesh.ops.create_cube(bm, size=1)
        size = (xs[1] - xs[0], ys[1] - ys[0], outs[1] - outs[0])
        mid = (sum(xs) / 2, sum(ys) / 2, sum(outs) / 2)
        bmesh.ops.scale(bm, vec=Vector((size[0], size[2], size[1])), verts=r['verts'])
        bmesh.ops.translate(bm, vec=to_blender(*mid), verts=r['verts'])
        for f in {f for v in r['verts'] for f in v.link_faces}:
            f.material_index = M[mat]
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.z for v in bm.verts]
    # The body is nearly flat across the front and rear, and turns sharply at the corners.
    cuts_x = [x for x in np.arange(min(xs) + 0.01, max(xs), 0.01) if abs(x) > CORNER or round(x * 100) % 3 == 0]
    bisect(bm, lambda c: True, [((1, 0, 0), x) for x in cuts_x]
           + [((0, 1, 0), y) for y in np.arange(min(ys) + 0.04, max(ys), 0.04)])
    s = -1 if rear else 1
    for v in bm.verts:
        x, y, out = to_car(v.co)
        z, facing = z_at(x, y)
        v.co = to_blender(x, y, z + s * out / max(facing, 0.25))
    if rear:
        # Mirroring the boxes along z turned them inside out: flip them back, or the lenses face into the car.
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for mat in palette():
        mesh.materials.append(mat)
    part = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(part)
    return part


def sym(xs, s):
    return tuple(sorted((s * xs[0], s * xs[1])))


def headlamp(s, z_at):
    x = lambda a, b: sym((a, b), s)  # noqa: E731
    y0, y1 = LAMP_Y
    boxes = [
        ('chrome', x(HEAD_X[0] - 0.008, HEAD_X[1] + 0.004), (y0 - 0.008, y1 + 0.008), (-DEPTH, 0.006)),
        ('lamp', x(*HEAD_X), LAMP_Y, (-DEPTH, 0.01)),
        ('lamp', x(*CORNER_X), (CORNER_SPLIT, y1), (-DEPTH, 0.008)),
        ('amber', x(*CORNER_X), (y0, CORNER_SPLIT), (-DEPTH, 0.008)),
    ]
    return lamp_part(f'headlamp_{"L" if s > 0 else "R"}', boxes, z_at, False)


def grille(z_at):
    y0, y1 = LAMP_Y
    g = GRILLE_X
    boxes = [
        ('black', (-g, g), LAMP_Y, (-DEPTH, 0.005)),
        # Chrome frame all around and a plain plaque in the middle.
        ('chrome', (-g - 0.008, g + 0.008), (y1 - 0.012, y1 + 0.008), (-DEPTH, 0.009)),
        ('chrome', (-g - 0.008, g + 0.008), (y0 - 0.008, y0 + 0.012), (-DEPTH, 0.009)),
        ('chrome', (g - 0.012, g + 0.008), LAMP_Y, (-DEPTH, 0.009)),
        ('chrome', (-g - 0.008, -g + 0.012), LAMP_Y, (-DEPTH, 0.009)),
        ('chrome', (-0.032, 0.032), BADGE_Y, (-DEPTH, 0.014)),
    ]
    # Dense vertical slats.
    n = 17
    for i in range(n):
        xc = -g + 0.03 + (2 * g - 0.06) * i / (n - 1)
        boxes.append(('dark', (xc - 0.006, xc + 0.006), (y0 + 0.012, y1 - 0.012), (-DEPTH, 0.008)))
    return lamp_part('grille', boxes, z_at, False)


def taillamp(s, z_at):
    x = lambda a, b: sym((a, b), s)  # noqa: E731
    y0, y1 = TAIL_Y
    boxes = [('chrome', x(TAIL_X[0] - 0.008, TAIL_X[1]), (y0 - 0.008, y1 + 0.008), (-DEPTH, 0.006))]
    w = (TAIL_X[1] - TAIL_X[0] - 0.012) / 3
    for i, top in enumerate(['tail', 'reverse', 'amber']):
        a = TAIL_X[0] + i * (w + 0.006)
        boxes.append((top, x(a, a + w), (TAIL_SPLIT + 0.003, y1), (-DEPTH, 0.01)))
        boxes.append(('tail', x(a, a + w), (y0, TAIL_SPLIT - 0.003), (-DEPTH, 0.01)))
    return lamp_part(f'taillamp_{"L" if s > 0 else "R"}', boxes, z_at, True)


def plate(name, spec, z_at, rear):
    hx, ys = spec
    return lamp_part(name, [('plate', (-hx, hx), ys, (-DEPTH, 0.006))], z_at, rear)


def lamps(body):
    """Headlights, grille, tail lights and plates as units of their own."""
    front, rear = surface(body, False), surface(body, True)
    return [
        headlamp(1, front), headlamp(-1, front), grille(front), plate('plate_front', FRONT_PLATE, front, False),
        taillamp(1, rear), taillamp(-1, rear), plate('plate_rear', REAR_PLATE, rear, True),
    ]


# --- Splitting into parts ------------------------------------------------------------------------


def extract(obj, name, test):
    """Moves the faces where test(centre, normal, material) holds to a new object."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    hits = {f.index for f in bm.faces if test(*face_info(f), MATERIALS[f.material_index][0])}
    if not hits:
        raise RuntimeError(f'{name}: no faces')
    new = bm.copy()
    bmesh.ops.delete(new, geom=[f for f in new.faces if f.index not in hits], context='FACES')
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in hits], context='FACES')
    bm.to_mesh(obj.data)
    bm.free()
    mesh = bpy.data.meshes.new(name)
    new.to_mesh(mesh)
    new.free()
    # Not set_materials: clearing the materials would reset the faces' material indices.
    for m in obj.data.materials:
        mesh.materials.append(m)
    part = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(part)
    return part


def loose_parts(body):
    """Mirrors, the wing on the boot lid and the exhaust tip under the rear bumper."""
    parts = [extract(body, f'mirror_{side}', lambda c, n, m, s=s: c[0] * s > MIRROR[0] and c[1] > MIRROR[1]
                     and MIRROR[2][0] < c[2] < MIRROR[2][1]) for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'wing', lambda c, n, m: c[2] < WING[0] and c[1] > WING[1]))
    lid_under_wing(body)
    parts.append(extract(body, 'exhaust', lambda c, n, m: m == 'chrome'))
    return parts


def lid_under_wing(body):
    """Cuts away the ragged rest of the wing's moulding and its foot, and closes the hole with a smooth lid stretched between the cut
    edges like a membrane: a fine mesh whose inner vertices settle at the average of their neighbours."""
    z, y, x = UNDER_WING
    inside = lambda c: c[2] < z + 0.005 and c[1] > y - 0.005 and abs(c[0]) < x + 0.005  # noqa: E731
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if inside(to_car(f.calc_center_median()))], context='FACES')
    # The hole's edge: the cuts, and the wing's ragged base a little outside them.
    near = lambda c: c[2] < z + 0.02 and c[1] > y - 0.02 and abs(c[0]) < x + 0.02  # noqa: E731
    edges = [e for e in bm.edges if e.is_boundary and all(near(to_car(v.co)) for v in e.verts)]
    others = set(bm.faces)
    new = bmesh.ops.holes_fill(bm, edges=edges, sides=0)['faces']
    if not new:
        raise RuntimeError('lid under the wing: no hole to fill')
    bmesh.ops.triangulate(bm, faces=new, quad_method='BEAUTY', ngon_method='BEAUTY')
    rim = {v for e in edges for v in e.verts}
    fresh = {f for f in bm.faces if f not in others}
    for _ in range(3):
        inner = [e for e in bm.edges if not e.is_boundary and all(f in fresh for f in e.link_faces)]
        bmesh.ops.subdivide_edges(bm, edges=inner, cuts=1, use_grid_fill=True)
        fresh = {f for f in bm.faces if f not in others}
    free = list({v for f in fresh for v in f.verts} - rim)
    for _ in range(400):
        moved = [sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges) for v in free]
        for v, co in zip(free, moved):
            v.co = co
    for f in fresh:
        f.material_index = M['paint']
    bm.to_mesh(body.data)
    bm.free()


def is_door(s, front):
    """A door on side s: the panel between its seams (the rear one stepped over the wheel arch), and its glass up to the
    top edge."""
    z0, z1 = (DOOR_SEAMS[1], DOOR_SEAMS[0]) if front else (DOOR_SEAMS[2], DOOR_SEAMS[1])

    def test(c, n, m):
        x, y, z = c
        if x * s < 0.55 or abs(n.x) < 0.35 or not (SILL_Y < y < SIDE_TOP):
            return False
        if y < BELT:
            if front:
                return z1 > z > z0
            return z1 > z > z0 and (z > ARCH_STEP[0] or y > ARCH_STEP[1])
        # The glass between the A-pillar and the B-post, or between the B-post and the C-pillar.
        return ahead(c, A_LINE) < 0 and z > B_POST[1] if front else ahead(c, C_LINE) > 0 and z < B_POST[0]

    return test


def panels(body):
    """Doors, bumpers and boot lid as parts of their own; in the game each part dents on its own."""
    parts = [extract(body, f'body_door_{pos}_{side}', is_door(s, pos == 'front'))
             for pos in ('front', 'rear') for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'body_bumper_front', lambda c, n, m: c[2] > BUMPER_FRONT[0] and c[1] < BUMPER_FRONT[1]))
    parts.append(extract(body, 'body_bumper_rear', lambda c, n, m: c[2] < BUMPER_REAR[0] and c[1] < BUMPER_REAR[1]))
    parts.append(extract(body, 'body_bootlid', lambda c, n, m: c[2] < DECK[0] and c[1] > DECK[1] and abs(c[0]) < DECK[2]
                         and m != 'glass'))
    return parts


# --- The rest --------------------------------------------------------------------------------------


def origin_to_centre(obj):
    """Origin in the middle of the part, so the game knows which side a lamp is on and where a loose part falls from."""
    vs = obj.data.vertices
    c = (Vector([min(v.co[i] for v in vs) for i in range(3)]) + Vector([max(v.co[i] for v in vs) for i in range(3)])) / 2
    obj.data.transform(Matrix.Translation(-c))
    obj.location = c


def finish(obj):
    """Smooth shading with sharp edges over 40°, which the export turns into creases. Imported custom normals are
    dropped, so Blender shades the mesh as the game does (from the faces)."""
    if obj.data.has_custom_normals:
        obj.data.attributes.remove(obj.data.attributes['custom_normal'])
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.set_sharp_from_angle(angle=0.7)


def reference(wheel):
    """Ground and the other three wheels to look at the car against (blender/render.py). Not exported."""
    coll = bpy.data.collections.new('Reference')
    bpy.context.scene.collection.children.link(coll)
    for (zw, yw), xw in zip(WHEELS, TRACK):
        for s in (1, -1):
            if (zw, s) == (WHEELS[0][0], 1):
                continue
            w = wheel.copy()
            w.name = 'wheel_ref'
            w.location = to_blender(s * xw, yw, zw)
            w.scale.x = s
            coll.objects.link(w)
    bpy.ops.mesh.primitive_plane_add(size=8, location=to_blender(0, GROUND, 0))
    g = bpy.context.active_object
    g.name = 'ground'
    for c in g.users_collection:
        c.objects.unlink(g)
    coll.objects.link(g)


def main():
    body, wheel = load(sys.argv[sys.argv.index('--') + 1])
    for o in list(bpy.data.objects):  # the other three wheels: the game copies the left front one
        if o not in (body, wheel):
            bpy.data.objects.remove(o)
    wheel.name = 'wheel'
    colour_wheel(wheel)
    weld(body)
    loose = lamps(body)  # measured on the mesh before it is cut up
    cut(body)
    colour_body(body)
    loose += loose_parts(body)
    shell = [body, *panels(body)]
    for o in shell + loose + [wheel]:
        finish(o)
    # Panels dent in car coordinates, so they keep the car's origin; loose parts get their own, the wheel its centre.
    for o in loose:
        origin_to_centre(o)
    origin_to_centre(wheel)
    objs = shell + loose + [wheel]
    # Nothing from the source's look is kept: no materials but the palette.
    for img in list(bpy.data.images):
        bpy.data.images.remove(img)
    for m in list(bpy.data.materials):
        if m.name not in M:
            bpy.data.materials.remove(m)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    export = bpy.data.collections.new('Export')
    bpy.context.scene.collection.children.link(export)
    for o in objs:
        for c in o.users_collection:
            c.objects.unlink(o)
        export.objects.link(o)
    reference(wheel)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'kvarn240.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')


main()
