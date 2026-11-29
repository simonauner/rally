"""
Turns the Henry 1800's model (a high-resolution AI-generated mesh from Meshy, 1.4 million faces, untextured, with
the wheels fused to the body) into the game's format, and saves henry1800.blend next to this script.

    blender -b --factory-startup -P blender/henry1800/convert.py -- <model.blend>

Unlike the other Meshy cars this mesh is far too dense for the game, so it is brought down to ~40k faces
(~1/35) in steps that keep its shape:

1. Scale (the source is 1.86 m long), turn into the game's frame (Blender X = x, Y = -z, Z = y) and put the front
   axle at the physics' z.
2. Glaze the open side windows (the game's glass is opaque) and delete what can't be seen from outside: the
   cabin, the insides of the panels and the underbody, which the game draws itself.
3. Lift the left front wheel out as 'wheel'; the game copies it to the other corners.
4. Denoise: bilateral normal filtering flattens Meshy's dents, whose normals stray a few degrees, but keeps the
   creases (pillars, window frames, seams, lamps, grille), whose normals differ far more.
5. Decimate in two passes with a second denoising in between, with symmetry, so both sides stay alike.
6. Colour fields (palette materials, the renderer has no textures) bounded by planes measured on orthographic
   renders, the mesh cut along them; then the split into the parts the game expects.

After that the .blend file is the source: edit it in Blender and run blender/export.py.
"""

import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import convex_hull_2d

HERE = os.path.dirname(os.path.abspath(__file__))

# --- Frame and size ------------------------------------------------------------------------------

LENGTH = 4.083  # bumper to bumper, as the car's first, low-resolution Meshy model
# Measured on the scaled source: wheel centres (z front, z rear, y), tyre radius, the cylinder that holds a wheel.
WHEEL_Z = (1.162, -1.236)
WHEEL_Y, WHEEL_R = -0.206, 0.306
WHEEL_CUT_R, WHEEL_X = 0.312, (0.49, 0.84)
RIM_R = 0.195
WHEEL_X0 = 0.665  # the middle of the tyre (0.52..0.81): the half track
GROUND = WHEEL_Y - WHEEL_R

# Target faces after the two decimation passes.
FIRST_PASS, TARGET = 0.3, 0.07

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.85, 0.85, 0.82)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
    ('amber', (0.91, 0.56, 0.16)),
    ('tail', (0.63, 0.09, 0.09)),
    ('plate', (0.93, 0.93, 0.92)),
    ('rubber', (0.14, 0.14, 0.14)),
    ('white', (0.95, 0.95, 0.93)),
]
M = {name: i for i, (name, _) in enumerate(MATERIALS)}


def to_blender(x, y, z):
    return Vector((x, -z, y))


def to_car(v):
    return v[0], v[2], -v[1]


def ramp(v, a, b):
    return np.clip((v - a) / (b - a), 0, 1)


# --- Colour fields (car coordinates: x left, y up, z forward) ----------------------------------------

# Front, measured on an orthographic render: four round headlamps (the inner pair in the grille), the grille
# between the outer lamps, the black bumper with its overrider, the plate under it, the corner blinkers on the wing
# sides and a round side repeater behind the front wheel.
FRONT_Z = 1.6
HEAD_OUTER = (0.55, 0.11, 0.088)  # |x|, y, radius
HEAD_INNER = (0.325, 0.12, 0.07)
GRILLE_X, GRILLE_Y = 0.44, (0.03, 0.235)
BUMPER_FRONT = (1.62, (-0.105, 0.035))  # z ahead of which, y range
FRONT_PLATE_X, FRONT_PLATE_Y = 0.12, (-0.235, -0.095)
BLINK_Z, BLINK_Y = (1.51, 1.64), (0.095, 0.155)
REPEATER = (0.71, 0.14, 0.025)  # z, y, radius
# Rear: lamps at the corners of the tail panel, the bumper, the ducktail lip on the boot lid and the pipes.
REAR_Z = -1.95
TAIL_X, TAIL_Y = (0.45, 0.685), (0.11, 0.225)
BUMPER_REAR = (-1.93, (-0.075, 0.045))
SPOILER = (-2.03, 0.34)  # z behind which, y above which
PIPES = ((0.25, 0.56), -0.15, -1.95)  # |x| range, y below which, z behind which
# Screens: between their base and top, narrowing upwards (|x| + k y < d), facing forward (back) and up.
SCREEN_Y, SCREEN_Z, SCREEN_SIDE = (0.46, 0.815), (0.12, 0.72), (0.31, 0.775)
BACKLIGHT_Y, BACKLIGHT_Z, BACKLIGHT_SIDE = (0.50, 0.84), (-1.6, -1.0), (0.5, 0.835)
# Panels: the door between its seams up to the roof, the sill, the boot lid's deck.
DOOR_SEAMS = (0.615, -0.54)
SILL_Y, ROOF_EDGE = -0.24, 0.835
DECK = (-1.62, 0.39, 0.62)  # z behind which, y above which, half width

POLYGON = [Vector((math.cos(a), math.sin(a), 0)) for a in np.arange(12) * math.pi / 6 + math.pi / 12]


def in_circle(a, b, circle):
    """(a, b) inside the 12-gon round (circle[0], circle[1]) with radius circle[2]."""
    return all((a - circle[0]) * d.x + (b - circle[1]) * d.y < circle[2] for d in POLYGON)


def body_material(c, n, glass_fill):
    x, y, z = c
    ax = abs(x)
    if glass_fill:
        return 'glass'
    if z > FRONT_Z and n.z > 0.3:
        if FRONT_PLATE_Y[0] < y < FRONT_PLATE_Y[1] and ax < FRONT_PLATE_X:
            return 'plate'
        if in_circle(ax, y, HEAD_OUTER) or in_circle(ax, y, HEAD_INNER):
            return 'lamp'
        if GRILLE_Y[0] < y < GRILLE_Y[1] and ax < GRILLE_X:
            return 'black'
    if z > BUMPER_FRONT[0] and BUMPER_FRONT[1][0] < y < BUMPER_FRONT[1][1]:
        return 'black'
    if abs(n.x) > 0.3 and ax > 0.6:
        if BLINK_Z[0] < z < BLINK_Z[1] and BLINK_Y[0] < y < BLINK_Y[1]:
            return 'amber'
        if in_circle(z, y, REPEATER):
            return 'amber'
    if z < REAR_Z and n.z < -0.3 and TAIL_X[0] < ax < TAIL_X[1] and TAIL_Y[0] < y < TAIL_Y[1]:
        return 'tail'
    if z < BUMPER_REAR[0] and BUMPER_REAR[1][0] < y < BUMPER_REAR[1][1]:
        return 'black'
    if PIPES[0][0] < ax < PIPES[0][1] and y < PIPES[1] and z < PIPES[2]:
        return 'chrome'
    if z < SPOILER[0] and y > SPOILER[1]:
        return 'black'
    if (SCREEN_Z[0] < z < SCREEN_Z[1] and SCREEN_Y[0] < y < SCREEN_Y[1] and n.y > 0.3 and n.z > 0.25
            and ax + SCREEN_SIDE[0] * y < SCREEN_SIDE[1]):
        return 'glass'
    if (BACKLIGHT_Z[0] < z < BACKLIGHT_Z[1] and BACKLIGHT_Y[0] < y < BACKLIGHT_Y[1] and n.y > 0.2 and n.z < -0.2
            and ax + BACKLIGHT_SIDE[0] * y < BACKLIGHT_SIDE[1]):
        return 'glass'
    return 'paint'


def cuts():
    """The zones and the planes (normal, d in car coordinates) the faces in them are cut along."""
    Z = lambda z: ((0, 0, 1), z)  # noqa: E731
    Y = lambda y: ((0, 1, 0), y)  # noqa: E731
    X = lambda *xs: [p for x in xs for p in (((1, 0, 0), x), ((-1, 0, 0), x))]  # noqa: E731
    Xy = lambda k, d: [((1, k, 0), d), ((-1, k, 0), d)]  # noqa: E731  # |x| + k y = d

    def circle_x(c):  # a 12-gon round (±|x|, y) on the front or rear face
        return [p for d in POLYGON for p in (((d.x, d.y, 0), c[0] * d.x + c[1] * d.y + c[2]),
                                             ((-d.x, d.y, 0), c[0] * d.x + c[1] * d.y + c[2]))]

    def circle_z(c):  # round (z, y) on both sides
        return [((0, d.y, d.x), c[0] * d.x + c[1] * d.y + c[2]) for d in POLYGON]

    near = lambda c, circle, a, b: Vector((a - circle[0], b - circle[1])).length < 1.2 * circle[2]  # noqa: E731
    return [
        (lambda c: c[2] > FRONT_Z, [Y(v) for v in (*GRILLE_Y, *FRONT_PLATE_Y)] + X(GRILLE_X, FRONT_PLATE_X)),
        (lambda c: c[2] > FRONT_Z and near(c, HEAD_OUTER, abs(c[0]), c[1]), circle_x(HEAD_OUTER)),
        (lambda c: c[2] > FRONT_Z and near(c, HEAD_INNER, abs(c[0]), c[1]), circle_x(HEAD_INNER)),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.05, [Y(v) for v in BUMPER_FRONT[1]]),
        (lambda c: abs(c[0]) > 0.6 and c[2] > 1.4, [Y(v) for v in BLINK_Y] + [Z(v) for v in BLINK_Z]),
        (lambda c: abs(c[0]) > 0.6 and near(c, REPEATER, c[2], c[1]), circle_z(REPEATER)),
        (lambda c: c[2] < REAR_Z + 0.05, [Y(v) for v in (*TAIL_Y, *BUMPER_REAR[1])] + X(*TAIL_X)),
        (lambda c: c[2] < SPOILER[0] + 0.1 and c[1] > SPOILER[1] - 0.1, [Y(SPOILER[1]), Z(SPOILER[0])]),
        (lambda c: c[1] > SCREEN_Y[0] - 0.03 and SCREEN_Z[0] < c[2] < SCREEN_Z[1] and abs(c[0]) < 0.72,
         [Y(v) for v in SCREEN_Y] + Xy(*SCREEN_SIDE)),
        (lambda c: c[1] > BACKLIGHT_Y[0] - 0.03 and BACKLIGHT_Z[0] < c[2] < BACKLIGHT_Z[1] and abs(c[0]) < 0.72,
         [Y(v) for v in BACKLIGHT_Y] + Xy(*BACKLIGHT_SIDE)),
        (lambda c: abs(c[0]) > 0.45, [Z(v) for v in DOOR_SEAMS] + [Y(SILL_Y)]),
        (lambda c: c[2] < DECK[0] + 0.05 and c[1] > DECK[1] - 0.05, X(DECK[2]) + [Y(DECK[1]), Z(DECK[0])]),
    ]


# --- Reading and preparing the model -----------------------------------------------------------------


def load(path):
    bpy.ops.wm.open_mainfile(filepath=path)
    for o in list(bpy.data.objects):
        if o.name != 'body':
            bpy.data.objects.remove(o)
    body = bpy.data.objects['body']
    body.data.transform(body.matrix_world)
    body.matrix_world = Matrix.Identity(4)
    if body.data.has_custom_normals:
        body.data.attributes.remove(body.data.attributes['custom_normal'])
    return body


def normalise(body):
    """Length to LENGTH, nose from -X to -Y (forward), the wheel centres at WHEEL_Z and WHEEL_Y (where the
    shift below puts them; the measurements in this script are in this frame)."""
    me = body.data
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    s = LENGTH / (co[:, 0].max() - co[:, 0].min())
    me.transform(Matrix.Translation(to_blender(0, 0.196, -0.108)) @ Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Scale(s, 4))
    me.update()


def bvh_of(obj):
    return BVHTree.FromObject(obj, bpy.context.evaluated_depsgraph_get())


def glaze(body):
    """Panes in the open side windows. Per side, rays inward on a 1 cm (z, y) grid; a cell is open when the ray
    passes the car or reaches past |x| = 0.47 (the cabin, the far side), in runs bounded by the frame on both
    ends. The open cells are split at the posts into the quarter, door and vent windows, each pane is the convex
    hull of its cells (the openings are convex) on the tumblehome plane, a little larger than the opening so its
    edges tuck in behind the frame. Returns the panes' material index."""
    step, grow, deep, posts = 0.01, 0.006, 0.47, (-0.53, 0.125)
    zs, ys = np.arange(-1.40, 0.30, step), np.arange(0.44, 0.84, step)
    plane_x = lambda y: 0.675 - 0.36 * (y - 0.45)  # noqa: E731
    bvh = bvh_of(body)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    body.data.materials.append(bpy.data.materials.new('glass_fill'))
    gi = len(body.data.materials) - 1
    panes = []
    for side in (1, -1):
        cells = []
        for y in ys:
            open_ = []
            for z in zs:
                hit = bvh.ray_cast(to_blender(1.5 * side, y, z), Vector((-side, 0, 0)))[0]
                open_.append(hit is None or hit.x * side < deep)
            j = 0
            while j < len(zs):
                k = j
                while k + 1 < len(zs) and open_[k + 1] == open_[j]:
                    k += 1
                if open_[j] and j > 0 and k < len(zs) - 1 and zs[k] - zs[j] > 0.03:
                    cells += [(z, y) for z in zs[j:k + 1]]
                j = k + 1
        cells = np.array(cells)
        bounds = [-9, *posts, 9]
        for lo, hi in zip(bounds, bounds[1:]):
            c = cells[(cells[:, 0] > lo) & (cells[:, 0] < hi)]
            h = step / 2 + grow
            pts = [Vector((z + dz, y + dy)) for z, y in c for dz in (-h, h) for dy in (-h, h)]
            hull = [pts[i] for i in convex_hull_2d(pts)]
            f = bm.faces.new([bm.verts.new(to_blender(side * plane_x(p.y), p.y, p.x)) for p in hull])
            if (f.normal.x > 0) != (side > 0):
                f.normal_flip()
            f.material_index = gi
            panes.append(f)
    bmesh.ops.triangulate(bm, faces=panes)
    bm.to_mesh(body.data)
    bm.free()
    if len(panes) != 6:
        raise RuntimeError(f'expected 6 window panes, got {len(panes)}')
    return gi


def cull(body):
    """Deletes what can't be seen from outside: orthographic ray grids (5 mm) from 100 directions all round but
    straight from below; a face survives when a ray hits it or it lies within two rings of one that was hit (the
    grid is coarser than the smallest faces)."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.faces.ensure_lookup_table()
    bvh = BVHTree.FromBMesh(bm)
    hit = np.zeros(len(bm.faces), bool)
    n_dir, spacing, centre, r = 100, 0.005, Vector((0, 0, 0.1)), 2.4
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(n_dir):
        dz = 1 - 2 * (i + 0.5) / n_dir
        d = Vector((math.cos(golden * i) * math.sqrt(1 - dz * dz), math.sin(golden * i) * math.sqrt(1 - dz * dz), dz))
        if d.z < -0.6:  # straight from below: only the floor, which the game draws itself
            continue
        u = d.orthogonal().normalized()
        v = d.cross(u)
        n = int(2 * r / spacing)
        for a in range(n):
            for b in range(n):
                f = bvh.ray_cast(centre + u * (a * spacing - r) + v * (b * spacing - r) + d * 4, -d)[2]
                if f is not None:
                    hit[f] = True
    keep = set(np.nonzero(hit)[0].tolist())
    for _ in range(2):
        keep |= {g.index for i in keep for v in bm.faces[i].verts for g in v.link_faces}
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
    bm.to_mesh(body.data)
    bm.free()


def split_wheels(body):
    """The left front wheel becomes 'wheel'; the other three and the underbody (the game draws its own floor,
    axles and exhaust pipe) are deleted."""
    bm = bmesh.new()
    bm.from_mesh(body.data)

    def in_wheel(c):
        x, y, z = c
        return WHEEL_X[0] < abs(x) < WHEEL_X[1] and any((z - a) ** 2 + (y - WHEEL_Y) ** 2 < WHEEL_CUT_R ** 2 for a in WHEEL_Z)

    wheel, dead = [], []
    for f in bm.faces:
        c = to_car(f.calc_center_median())
        if in_wheel(c):
            (wheel if c[0] > 0 and c[2] > 0 else dead).append(f)
        elif c[1] < -0.12 and abs(c[0]) < 0.64 and -1.78 < c[2] < 1.55:
            dead.append(f)
    part = bm.copy()
    keep = {f.index for f in wheel}
    bmesh.ops.delete(part, geom=[f for f in part.faces if f.index not in keep], context='FACES')
    bmesh.ops.delete(bm, geom=wheel + dead, context='FACES')
    bm.to_mesh(body.data)
    bm.free()
    mesh = bpy.data.meshes.new('wheel')
    part.to_mesh(mesh)
    part.free()
    obj = bpy.data.objects.new('wheel', mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# --- Denoising and decimation ------------------------------------------------------------------------


def arrays(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    tri = np.empty(len(me.polygons) * 3, int)
    me.polygons.foreach_get('vertices', tri)
    return co.reshape(-1, 3), tri.reshape(-1, 3)


def boundary(me):
    """1 for the vertices on open edges (window panes, cut edges), which must not move."""
    bm = bmesh.new()
    bm.from_mesh(me)
    on = np.zeros(len(bm.verts))
    for e in bm.edges:
        if not e.is_manifold:
            on[e.verts[0].index] = on[e.verts[1].index] = 1
    bm.free()
    return on


def denoise(me, mask, sigma=0.35, n_iter=30, v_iter=20):
    """Bilateral normal filtering on a triangle mesh: each face normal becomes the area-weighted mean of its edge
    neighbours', weighted down where they differ (a crease), n_iter times; then each vertex moves towards the
    planes of its faces with the filtered normals, scaled by mask."""
    co, tri = arrays(me)
    e = np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), axis=1)
    f = np.tile(np.arange(len(tri)), 3)
    key = e[:, 0].astype(np.int64) * len(co) + e[:, 1]
    order = np.argsort(key, kind='stable')
    key, f = key[order], f[order]
    same = key[1:] == key[:-1]
    pairs = np.c_[f[:-1][same], f[1:][same]]

    def faces(co):
        a, b, c = co[tri[:, 0]], co[tri[:, 1]], co[tri[:, 2]]
        cr = np.cross(b - a, c - a)
        area = np.linalg.norm(cr, axis=1) + 1e-12
        return cr / area[:, None], area / 2, (a + b + c) / 3

    n, area, _ = faces(co)
    for _ in range(n_iter):
        w = np.exp(-(np.linalg.norm(n[pairs[:, 0]] - n[pairs[:, 1]], axis=1) / sigma) ** 2)
        acc = n * area[:, None]
        np.add.at(acc, pairs[:, 0], (w * area[pairs[:, 1]])[:, None] * n[pairs[:, 1]])
        np.add.at(acc, pairs[:, 1], (w * area[pairs[:, 0]])[:, None] * n[pairs[:, 0]])
        n = acc / np.linalg.norm(acc, axis=1, keepdims=True)
    count = np.bincount(tri.ravel(), minlength=len(co)).astype(float)
    count[count == 0] = 1
    for _ in range(v_iter):
        _, _, centre = faces(co)
        acc = np.zeros_like(co)
        for k in range(3):
            np.add.at(acc, tri[:, k], n * np.einsum('ij,ij->i', n, centre - co[tri[:, k]])[:, None])
        co = co + mask[:, None] * acc / count[:, None]
    me.vertices.foreach_set('co', co.ravel())
    me.update()


def triangulate(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(obj.data)
    bm.free()


def decimate(obj, ratio, keep=None):
    """Collapse decimation, mirrored left to right. keep (per vertex, 0..1) makes collapses dearer there."""
    if keep is not None:
        group = obj.vertex_groups.new(name='keep')
        for value in np.unique(np.round(keep, 2)):
            group.add(np.nonzero(np.round(keep, 2) == value)[0].tolist(), float(value), 'REPLACE')
    mod = obj.modifiers.new('decimate', 'DECIMATE')
    mod.ratio = ratio
    mod.use_collapse_triangulate = True
    mod.use_symmetry = True
    mod.symmetry_axis = 'X'
    if keep is not None:
        mod.vertex_group = 'keep'
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=mod.name)
    if keep is not None:
        obj.vertex_groups.remove(obj.vertex_groups['keep'])


def front_and_rear(me, cabin=False):
    """1 on the front and rear faces (lamps, grille, bumpers) and, with cabin, on the window frames and pillars,
    the cowl with the wipers and the mirrors: left out of the first denoising and decimated more lightly."""
    co, _ = arrays(me)
    x, y, z = co[:, 0], co[:, 2], -co[:, 1]
    ax = np.abs(x)
    parts = [ramp(z, 1.40, 1.52), ramp(-z, 1.82, 1.92)]
    if cabin:
        parts += [ramp(y, 0.40, 0.45) * ramp(ax, 0.42, 0.50) * ramp(z, -1.55, -1.45) * ramp(-z, -0.55, -0.45),
                  ramp(y, 0.28, 0.33) * ramp(z, 0.30, 0.36) * ramp(-z, -0.80, -0.74),
                  ramp(ax, 0.70, 0.74) * ramp(y, 0.30, 0.33) * ramp(-y, -0.62, -0.58) * ramp(z, 0.22, 0.26) * ramp(-z, -0.52, -0.48)]
    return np.maximum.reduce(parts)


def reduce(body, wheel):
    triangulate(body)
    denoise(body.data, (1 - boundary(body.data)) * (front_and_rear(body.data, cabin=True) < 1), n_iter=60)
    decimate(body, FIRST_PASS)
    detail = front_and_rear(body.data)
    denoise(body.data, (1 - boundary(body.data)) * (1 - detail), sigma=0.3, n_iter=20)
    decimate(body, TARGET / FIRST_PASS)
    decimate(wheel, 0.06)


# --- Colours and parts -------------------------------------------------------------------------------


def set_materials(obj):
    """Gives the object every material in the palette, in the same order, so material index = M[name]."""
    obj.data.materials.clear()
    for name, rgb in MATERIALS:
        mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        mat.diffuse_color = (*rgb, 1)
        obj.data.materials.append(mat)


def face_info(f):
    return to_car(f.calc_center_median() if isinstance(f, bmesh.types.BMFace) else f.center), Vector(to_car(f.normal))


def cut(body):
    """Cuts the faces in each zone along its planes, so the colour fields and the parts get straight edges."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for zone, planes in cuts():
        for n, d in planes:
            n = Vector(n)
            n, d = n.normalized(), d / n.length
            faces = [f for f in bm.faces if zone(to_car(f.calc_center_median()))]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(n * d)), plane_no=to_blender(*n))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.to_mesh(body.data)
    bm.free()


def colour_body(body, glass_index):
    fill = [p.material_index == glass_index for p in body.data.polygons]
    set_materials(body)
    body.data.polygons.foreach_set('material_index', [M[body_material(*face_info(p), fill[p.index])]
                                                      for p in body.data.polygons])


def colour_wheel(wheel):
    """White rim inside RIM_R on the outer face, the rest rubber."""
    set_materials(wheel)
    for p in wheel.data.polygons:
        x, y, z = to_car(p.center)
        p.material_index = M['white' if math.hypot(z - WHEEL_Z[0], y - WHEEL_Y) < RIM_R and x > 0.6 else 'rubber']


def extract(obj, name, test, keep=False):
    """Moves (or copies, keep) the faces where test(centre, normal, material) holds to a new object."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    hits = {f.index for f in bm.faces if test(*face_info(f), MATERIALS[f.material_index][0])}
    if not hits:
        raise RuntimeError(f'{name}: no faces')
    new = bm.copy()
    bmesh.ops.delete(new, geom=[f for f in new.faces if f.index not in hits], context='FACES')
    if not keep:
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


def recolor(obj, test, mat):
    for p in obj.data.polygons:
        if test(*face_info(p), MATERIALS[p.material_index][0]):
            p.material_index = M[mat]


def lamp_unit(obj, mat=None):
    """A lamp lifted 5 mm out of the body along its normal, so it shows over the black hole it leaves."""
    normal = sum((p.normal * p.area for p in obj.data.polygons), Vector()).normalized()
    for v in obj.data.vertices:
        v.co += normal * 0.005
    if mat:
        for p in obj.data.polygons:
            p.material_index = M[mat]
    return obj


def lamps(body):
    """Headlamps (both of a side in one unit), corner blinkers, tail lamps and the front plate."""
    groups = [
        ('headlight', lambda c, n, m: c[2] > FRONT_Z and m == 'lamp'),
        ('blinker', lambda c, n, m: c[2] > 1.4 and m == 'amber'),
        ('taillight', lambda c, n, m: c[2] < REAR_Z and m == 'tail'),
    ]
    units = []
    for name, test in groups:
        for s, side in ((1, 'L'), (-1, 'R')):
            t = lambda c, n, m, s=s, test=test: test(c, n, m) and c[0] * s > 0  # noqa: E731
            units.append(lamp_unit(extract(body, f'{name}_{side}', t, keep=True)))
            recolor(body, t, 'black')
    plate = lambda c, n, m: c[2] > FRONT_Z and m == 'plate'  # noqa: E731
    units.append(lamp_unit(extract(body, 'plate_front', plate, keep=True)))
    recolor(body, plate, 'black')
    return units


def loose_parts(body):
    """Mirrors, mud flaps behind the rear wheels and the exhaust pipes (the left pair is 'exhaust', whose outlet
    the game uses)."""
    parts = [extract(body, f'mirror_{side}', lambda c, n, m, s=s: c[0] * s > 0.72 and 0.32 < c[1] < 0.6 and 0.24 < c[2] < 0.5)
             for s, side in ((1, 'L'), (-1, 'R'))]
    parts += [extract(body, f'flap_R{side}', lambda c, n, m, s=s: c[0] * s > 0.55 and c[1] < -0.12 and -1.72 < c[2] < -1.49)
              for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'exhaust', lambda c, n, m: m == 'chrome' and c[0] > 0 and c[2] < PIPES[2] and c[1] < PIPES[1]))
    parts.append(extract(body, 'exhaust_R', lambda c, n, m: m == 'chrome' and c[0] < 0 and c[2] < PIPES[2] and c[1] < PIPES[1]))
    for p in parts[-2:]:  # the twin pipes keep their round mouths with half the faces
        decimate(p, 0.5)
    return parts


def panels(body):
    """Doors (with their frame and glass up to the roof edge), bumpers and boot lid as parts of their own; in the
    game each part dents on its own."""
    door = lambda s: lambda c, n, m: (c[0] * s > 0.45 and abs(n.x) > 0.3 and SILL_Y < c[1] < ROOF_EDGE  # noqa: E731
                                      and DOOR_SEAMS[1] < c[2] < DOOR_SEAMS[0])
    parts = [extract(body, f'body_door_{side}', door(s)) for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'body_bumper_front', lambda c, n, m: c[2] > BUMPER_FRONT[0] and BUMPER_FRONT[1][0] < c[1] < BUMPER_FRONT[1][1]))
    parts.append(extract(body, 'body_bumper_rear', lambda c, n, m: c[2] < BUMPER_REAR[0] and BUMPER_REAR[1][0] < c[1] < BUMPER_REAR[1][1]))
    parts.append(extract(body, 'body_bootlid', lambda c, n, m: c[2] < DECK[0] and c[1] > DECK[1] and abs(c[0]) < DECK[2] and m != 'glass'))
    return parts


# --- The rest ----------------------------------------------------------------------------------------


def origin_to_centre(obj):
    vs = obj.data.vertices
    c = (Vector([min(v.co[i] for v in vs) for i in range(3)]) + Vector([max(v.co[i] for v in vs) for i in range(3)])) / 2
    obj.data.transform(Matrix.Translation(-c))
    obj.location = c


def finish(obj):
    """Smooth shading with sharp edges over 40°, which the export turns into creases."""
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.set_sharp_from_angle(angle=0.7)


def reference(wheel):
    """Ground and the other three wheels to look at the car against (blender/render.py). Not exported."""
    coll = bpy.data.collections.new('Reference')
    bpy.context.scene.collection.children.link(coll)
    for zw in WHEEL_Z:
        for s in (1, -1):
            if (zw, s) == (WHEEL_Z[0], 1):
                continue
            w = wheel.copy()
            w.name = 'wheel_ref'
            w.location = to_blender(s * wheel.location.x, WHEEL_Y, zw)
            w.scale.x = s
            coll.objects.link(w)
    bpy.ops.mesh.primitive_plane_add(size=8, location=to_blender(0, GROUND, 0))
    g = bpy.context.active_object
    g.name = 'ground'
    for c in g.users_collection:
        c.objects.unlink(g)
    coll.objects.link(g)


def main():
    body = load(sys.argv[sys.argv.index('--') + 1])
    normalise(body)
    glass_index = glaze(body)
    cull(body)
    wheel = split_wheels(body)
    reduce(body, wheel)
    colour_wheel(wheel)
    cut(body)
    colour_body(body, glass_index)
    loose = lamps(body) + loose_parts(body)
    shell = [body, *panels(body)]
    for o in shell + loose + [wheel]:
        finish(o)
    # Panels dent in car coordinates, so they keep the car's origin; loose parts get their own, the wheel its centre.
    for o in loose:
        origin_to_centre(o)
    # The wheel turns about its origin: the axle (measured), not the middle of its bounding box (the hub sticks in).
    c = to_blender(WHEEL_X0, WHEEL_Y, WHEEL_Z[0])
    wheel.data.transform(Matrix.Translation(-c))
    wheel.location = c
    objs = shell + loose + [wheel]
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'henry1800.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')
    print('total', sum(len(o.data.polygons) for o in objs))


main()
