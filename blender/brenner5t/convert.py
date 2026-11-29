"""
Turns the Brenner 5T Coupé's model (an AI-generated mesh from Meshy, a .blend or .glb with a textured 'body' and
four textured wheels) into the game's format, and saves brenner5t.blend next to this script.

    blender -b --factory-startup -P blender/brenner5t/convert.py -- <model.blend|model.glb>

The mesh is used as it is (but for the wipers, which are laid onto the bonnet): it is not smoothed, thinned, mirrored,
scaled or warped, only moved into the game's frame
(Blender X = x, Y = -z, Z = y): the source stands on Z = 0, the game's origin is the centre of gravity, 0.53 m up
and 42 % of the wheelbase behind the front axle (see SHIFT). The physics in src/physics/params.ts follow its
measurements. Only its look changes: the game draws cars in flat palette colours, so the textures are dropped and
the colour fields (glass, lamps, plate, grille, intakes) are bounded by planes measured on the texture, which the
mesh is cut along; everything else, the livery and its trademarks, the black cowl and the wipers included, is plain paint. The source is not in
the repo, because its textures carry real trademarks.

Parts, as the game expects them (src/render/carMesh.ts): the shell split into body, doors, bumpers and tailgate,
which dent separately; the lamps copied out as units of their own; mirrors, the front plate, the spoiler ('wing')
and the exhaust pipe as loose parts; and the left front wheel as 'wheel', which the game copies to the other
corners.

After that the .blend file is the source: edit it in Blender and run blender/export.py.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))

# The source in Blender coordinates: moved back 76 mm and down 0.53 m, so the origin is the centre of gravity.
SHIFT = (0, 0.076, -0.53)
GROUND = -0.53
# The wheel centres (z, y) front and rear and the half tracks, as in the mesh and in params.ts.
WHEELS = [(1.060, -0.225), (-1.464, -0.225)]
TRACK = [0.697, 0.697]

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.0, 0.35, 0.75)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
    ('amber', (0.91, 0.56, 0.16)),
    ('tail', (0.63, 0.09, 0.09)),
    ('reverse', (0.9, 0.9, 0.9)),
    ('plate', (0.93, 0.93, 0.92)),
    ('white', (0.95, 0.95, 0.93)),
    ('rubber', (0.14, 0.14, 0.14)),
]
M = {name: i for i, (name, _) in enumerate(MATERIALS)}


def to_blender(x, y, z):
    return Vector((x, -z, y))


def to_car(v):
    return v.x, v.z, -v.y


# --- Colour fields on the mesh (car coordinates: x left, y up, z forward) -------------------------

# Front (z > FRONT): rectangular headlamps in a black surround with the grille between them, the blinkers at the
# outer ends (wrapping round the corners); in the bumper rectangular fog lamps, the plate in the middle and a black
# intake below.
FRONT = 1.72
HEAD_Y, HEAD_X, BLINK_X = (0.05, 0.195), (0.415, 0.715), 0.64
SURROUND_Y, SURROUND_X = (0.04, 0.21), 0.73
FOG_Y, FOG_X = (-0.095, -0.035), (0.555, 0.75)
FRONT_PLATE_Y, FRONT_PLATE_X = (-0.1, -0.035), 0.21
INTAKE_Y, INTAKE_X = (-0.175, -0.105), 0.72
# Rear (z < REAR): a band of lamps across the tail, amber above and red below, an amber panel in the middle and
# square reversing lamps in the red.
REAR = -2.28
TAIL_Y, TAIL_SPLIT, TAIL_CENTRE = (0.135, 0.345), 0.235, 0.23
REVERSE_Y, REVERSE_X = (0.14, 0.21), (0.56, 0.645)
# The exhaust pipe hanging under the rear bumper: |x| below, y below, z between.
PIPE = (0.66, -0.235, (-2.1, -1.88))
# The cabin: door glass and rear quarter glass between the belt and the top edge, behind the line along the door
# glass's front edge and ahead of the one along the quarter glass's rear edge ((z, y) pairs), a black post between
# them and a black frame FRAME wide round them. The windscreen and rear screen between their base and top,
# narrowing upwards (|x| + k y < d), with the sides a little inside the texture's.
BELT, SIDE_TOP, FRAME = 0.385, 0.715, 0.03
FRONT_GLASS = ((0.42, 0.38), (0.0, 0.715))
REAR_GLASS = ((-1.62, 0.385), (-1.19, 0.715))
B_POST = (-0.69, -0.505)
SCREEN_Y, SCREEN_SIDE = (0.43, 0.8), (0.571, 0.94)
BACKLIGHT_Y, BACKLIGHT_SIDE = (0.455, 0.79), (0.327, 0.745)
# The black slot along each rear quarter below the screen.
SLOT_Y, SLOT_Z = (0.385, 0.43), (-2.22, -1.68)
# The wipers lie on the bonnet and on the windscreen's base: vertices in this box (|x| below, z between, y above)
# that stick out more than WIPERS_OVER above the bonnet (ahead of SCREEN_BASE) or the windscreen (behind it) are laid
# onto it.
WIPERS = (0.6, (0.53, 0.7), 0.3)
WIPERS_OVER = 0.003
SCREEN_BASE = 0.585
# The wheel arches: inside this radius round the axle and inside |x| the arch's insides are black.
ARCH_R, ARCH_X = 0.345, 0.86
# Panels: door seams below the belt (z), the sill, the bumpers (z ahead of / behind which, y below which), the
# tailgate (from the roof's end, above the lamps, its sides as the rear screen's moved out) and the spoiler on it.
DOOR_SEAMS = (0.61, -0.69)
SILL_Y = -0.26
BUMPER_FRONT = (1.45, 0.02)
BUMPER_REAR = (-1.86, 0.03)
TAILGATE = (-1.2, 0.35, 0.06)
WING = (-2.16, 0.445)


def ahead(c, line):
    """How far the point is ahead of the line through two (z, y) points, along its normal."""
    (z0, y0), (z1, y1) = line
    n = Vector((y0 - y1, z1 - z0)).normalized()
    if n.x < 0:
        n = -n
    return (c[2] - z0) * n.x + (c[1] - y0) * n.y


def side_window(c, margin=0.0):
    return BELT - margin < c[1] < SIDE_TOP + margin and ahead(c, FRONT_GLASS) < margin and ahead(c, REAR_GLASS) > -margin


def in_arch(c):
    return abs(c[0]) < ARCH_X and any(Vector((c[2] - zw, c[1] - yw)).length < ARCH_R for zw, yw in WHEELS)


def body_material(c, n):
    """The palette material of a body face from its centre and normal."""
    x, y, z = c
    ax = abs(x)
    if in_arch(c):
        return 'black'
    if z > FRONT and n.z > -0.1:
        if HEAD_Y[0] < y < HEAD_Y[1] and HEAD_X[0] < ax:
            return 'amber' if ax > BLINK_X else 'lamp'
        if SURROUND_Y[0] < y < SURROUND_Y[1] and ax < SURROUND_X:
            return 'black'
        if FOG_Y[0] < y < FOG_Y[1] and FOG_X[0] < ax < FOG_X[1]:
            return 'lamp'
        if FRONT_PLATE_Y[0] < y < FRONT_PLATE_Y[1] and ax < FRONT_PLATE_X:
            return 'plate'
        if INTAKE_Y[0] < y < INTAKE_Y[1] and ax < INTAKE_X:
            return 'black'
    if z < REAR and TAIL_Y[0] < y < TAIL_Y[1]:
        if REVERSE_Y[0] < y < REVERSE_Y[1] and REVERSE_X[0] < ax < REVERSE_X[1]:
            return 'reverse'
        return 'amber' if y > TAIL_SPLIT or ax < TAIL_CENTRE else 'tail'
    if ax < PIPE[0] and y < PIPE[1] and PIPE[2][0] < z < PIPE[2][1]:
        return 'chrome'
    if z < WING[0] and y > WING[1]:
        return 'black'
    if abs(n.x) > 0.4:
        if side_window(c):
            return 'black' if B_POST[0] < z < B_POST[1] else 'glass'
        if side_window(c, FRAME):
            return 'black'
        if SLOT_Y[0] < y < SLOT_Y[1] and SLOT_Z[0] < z < SLOT_Z[1]:
            return 'black'
    if n.z > 0.1 and -0.1 < z < 0.65 and SCREEN_Y[0] < y < SCREEN_Y[1] and ax + SCREEN_SIDE[0] * y < SCREEN_SIDE[1]:
        return 'glass'
    if n.z < 0.05 and WING[0] < z < -1.1 and BACKLIGHT_Y[0] < y < BACKLIGHT_Y[1] and ax + BACKLIGHT_SIDE[0] * y < BACKLIGHT_SIDE[1]:
        return 'glass'
    return 'paint'


def cuts():
    """The zones and the planes (normal, d in car coordinates) the faces in them are cut along."""
    Z = lambda z: ((0, 0, 1), z)  # noqa: E731
    Y = lambda y: ((0, 1, 0), y)  # noqa: E731
    X = lambda *xs: [p for x in xs for p in (((1, 0, 0), x), ((-1, 0, 0), x))]  # noqa: E731
    Xy = lambda k, d: [((1, k, 0), d), ((-1, k, 0), d)]  # noqa: E731  # |x| + k y = d

    def line(l, offset=0.0):
        (z0, y0), (z1, y1) = l
        n = Vector((0, z1 - z0, y0 - y1)).normalized()
        return n, n.dot(Vector((0, y0, z0))) + offset

    def arch(zw, yw):
        # A 24-gon round the axle, so the arch's black edge follows the circle.
        return [((0, np.sin(a), np.cos(a)), yw * np.sin(a) + zw * np.cos(a) + ARCH_R) for a in np.arange(24) * np.pi / 12]

    return [
        (lambda c: c[2] > FRONT - 0.05, [Y(v) for v in (*HEAD_Y, *SURROUND_Y, *FOG_Y, *FRONT_PLATE_Y, *INTAKE_Y)]
         + X(*HEAD_X, BLINK_X, SURROUND_X, *FOG_X, FRONT_PLATE_X, INTAKE_X)),
        (lambda c: c[2] < REAR + 0.05, [Y(v) for v in (*TAIL_Y, TAIL_SPLIT, *REVERSE_Y)] + X(TAIL_CENTRE, *REVERSE_X)
         + [((1, 0, 0), 0)]),  # the centre line, where the left and right lamp units meet
        (lambda c: c[2] < PIPE[2][1] + 0.05 and c[1] < PIPE[1] + 0.05, [Y(PIPE[1])] + X(PIPE[0]) + [Z(v) for v in PIPE[2]]),
        (lambda c: c[2] < WING[0] + 0.1 and c[1] > WING[1] - 0.1, [Y(WING[1]), Z(WING[0])]),
        (lambda c: c[1] > 0.3 and -2.2 < c[2] < 0.9, [Y(v) for v in (BELT, SIDE_TOP, BELT - FRAME, SIDE_TOP + FRAME, *SCREEN_Y, *BACKLIGHT_Y)]
         + [Z(v) for v in B_POST] + [line(FRONT_GLASS), line(REAR_GLASS)]
         + [line(FRONT_GLASS, s * FRAME) for s in (1, -1)] + [line(REAR_GLASS, s * FRAME) for s in (1, -1)]
         + Xy(*SCREEN_SIDE) + Xy(*BACKLIGHT_SIDE)),
        (lambda c: abs(c[0]) > 0.5 and SLOT_Z[0] - 0.1 < c[2] < SLOT_Z[1] + 0.1 and c[1] > 0.25, [Y(v) for v in SLOT_Y] + [Z(v) for v in SLOT_Z]),
        (lambda c: abs(c[0]) > 0.5, [Z(v) for v in (*DOOR_SEAMS, BUMPER_FRONT[0], BUMPER_REAR[0])] + [Y(SILL_Y)]),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.1, [Y(BUMPER_FRONT[1])]),
        (lambda c: c[2] < BUMPER_REAR[0] + 0.1, [Y(BUMPER_REAR[1])]),
        (lambda c: c[2] < TAILGATE[0] + 0.1 and c[1] > TAILGATE[1] - 0.1, [Y(TAILGATE[1]), Z(TAILGATE[0])]
         + Xy(BACKLIGHT_SIDE[0], BACKLIGHT_SIDE[1] + TAILGATE[2])),
        *[(lambda c, zw=zw: abs(c[2] - zw) < ARCH_R + 0.1 and c[1] < 0.2, arch(zw, yw)) for zw, yw in WHEELS],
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
            o.data.transform(Matrix.Translation(SHIFT) @ o.matrix_world)
            o.matrix_world = Matrix.Identity(4)
    return bpy.data.objects['body'], bpy.data.objects['wheel_fl']


def base_colour(mat):
    """The pixels (h, w, rgb) of the image that gives the material its base colour, or None."""
    if not (mat and mat.node_tree):
        return None
    for link in mat.node_tree.links:
        if link.to_socket.name == 'Base Color' and link.from_node.type == 'TEX_IMAGE':
            img = link.from_node.image
            w, h = img.size
            return np.array(img.pixels[:]).reshape(h, w, 4)[..., :3]
    return None


def fit_terms(x, z):
    """A surface y = F(x, z), symmetric across the car: even powers of x up to 4, powers of z up to 3."""
    return np.stack([x ** (2 * i) * z ** j for i in range(3) for j in range(4)], axis=-1)


def fit_surface(pts):
    """Least squares y = F(x, z) through the points, refitted without what sticks out above it, so it follows the
    panel under the wipers."""
    A, y = fit_terms(pts[:, 0], pts[:, 2]), pts[:, 1]
    keep = np.ones(len(y), bool)
    for _ in range(6):
        coef = np.linalg.lstsq(A[keep], y[keep], rcond=None)[0]
        keep = y - A @ coef < 0.002
    return coef


def flatten_wipers(obj):
    """Lays the wipers onto the bonnet and the windscreen: the vertices in WIPERS more than WIPERS_OVER above the
    surface fitted to the panel under them are moved down onto it."""
    hx, (z0, z1), y0 = WIPERS
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    pts = np.array([to_car(v.co) for v in bm.verts])
    near = (np.abs(pts[:, 0]) < hx + 0.1) & (pts[:, 1] > y0)
    bonnet = fit_surface(pts[near & (pts[:, 2] > SCREEN_BASE) & (pts[:, 2] < 1.3)])
    screen = fit_surface(pts[near & (pts[:, 2] > 0.1) & (pts[:, 2] < SCREEN_BASE)])
    moved = []
    for v in bm.verts:
        x, vy, z = to_car(v.co)
        if abs(x) < hx and z0 < z < z1 and vy > y0:
            r = vy - fit_terms(np.array([x]), np.array([z]))[0] @ (bonnet if z > SCREEN_BASE else screen)
            if r > WIPERS_OVER:
                v.co.z -= r
                moved.append(r)
    print(f'wipers: moved {len(moved)} vertices, up to {max(moved) * 1000:.0f} mm')
    bm.to_mesh(obj.data)
    bm.free()


def weld(obj):
    """Joins the vertices the import splits along the texture seams, so the surface shades as one piece. Moves
    nothing: the vertices it joins lie on top of each other."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    bm.to_mesh(obj.data)
    bm.free()


def set_materials(obj):
    """Gives the object every material in the palette, in the same order, so material index = M[name]."""
    obj.data.materials.clear()
    for name, rgb in MATERIALS:
        mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        mat.diffuse_color = (*rgb, 1)
        obj.data.materials.append(mat)


def face_info(f):
    """The face centre and normal in car coordinates (the objects have no transform until the end)."""
    return to_car(f.calc_center_median() if isinstance(f, bmesh.types.BMFace) else f.center), Vector(to_car(f.normal))


def cut(body):
    """Cuts the faces in each zone along its planes, so the colour fields and the parts get straight edges. The
    cuts add edges but leave the surface where it is."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    for zone, planes in cuts():
        for n, d in planes:
            n = Vector(n)
            n, d = n.normalized(), d / n.length
            faces = [f for f in bm.faces if zone(to_car(f.calc_center_median()))]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(n * d)), plane_no=to_blender(*n))
    bm.to_mesh(body.data)
    bm.free()


def colour_body(body):
    """Palette material per face; the untextured faces (the arch liners) are black."""
    liner = {i for i, m in enumerate(body.data.materials) if base_colour(m) is None}
    old = [p.material_index for p in body.data.polygons]
    set_materials(body)
    body.data.polygons.foreach_set('material_index', [M['black'] if old[p.index] in liner else M[body_material(*face_info(p))]
                                                      for p in body.data.polygons])


def colour_wheel(wheel):
    """White rim and black tyre from the texture's colour under each face (two clearly different colours, so
    sampling is safe here, unlike on the body); the untextured faces are tyre."""
    img = base_colour(wheel.data.materials[0])
    h, w = img.shape[:2]
    uv = wheel.data.uv_layers.active.data
    mats = []
    for p in wheel.data.polygons:
        u, v = sum((uv[i].uv for i in p.loop_indices), Vector((0, 0))) / p.loop_total
        mats.append('white' if p.material_index == 0 and min(img[int(v % 1 * (h - 1)), int(u % 1 * (w - 1))]) > 0.5 else 'rubber')
    set_materials(wheel)
    wheel.data.polygons.foreach_set('material_index', [M[m] for m in mats])


# --- Splitting into parts ------------------------------------------------------------------------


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
    """A lamp lifted 5 mm out of the body along its normal, so it shows over the black hole it leaves when it
    falls off."""
    normal = sum((p.normal * p.area for p in obj.data.polygons), Vector()).normalized()
    for v in obj.data.vertices:
        v.co += normal * 0.005
    if mat:
        for p in obj.data.polygons:
            p.material_index = M[mat]
    return obj


def lamps(body):
    """Headlamps, blinkers, fog lamps, tail lamps and the front plate as units of their own."""
    front = lambda c, n: c[2] > FRONT and n.z > -0.1  # noqa: E731
    groups = [
        ('headlight', lambda c, n, m: front(c, n) and m == 'lamp' and c[1] > HEAD_Y[0] - 0.01),
        ('blinker', lambda c, n, m: front(c, n) and m == 'amber'),
        ('foglight', lambda c, n, m: front(c, n) and m == 'lamp' and c[1] < FOG_Y[1] + 0.01),
        ('taillight', lambda c, n, m: c[2] < REAR and m in ('tail', 'amber', 'reverse')),
    ]
    units = []
    for name, test in groups:
        for s, side in ((1, 'L'), (-1, 'R')):
            t = lambda c, n, m, s=s, test=test: test(c, n, m) and c[0] * s > 0  # noqa: E731
            units.append(lamp_unit(extract(body, f'{name}_{side}', t, keep=True)))
            recolor(body, t, 'black')
    plate = lambda c, n, m: front(c, n) and m == 'plate'  # noqa: E731
    units.append(lamp_unit(extract(body, 'plate_front', plate, keep=True), 'plate'))
    recolor(body, plate, 'black')
    return units


def loose_parts(body):
    """Mirrors, the spoiler on the tailgate and the exhaust pipe under the rear bumper."""
    parts = []
    for s, side in ((1, 'L'), (-1, 'R')):
        mirror = extract(body, f'mirror_{side}', lambda c, n, m, s=s: c[0] * s > 0.8 and c[1] > 0.335 and 0.2 < c[2] < 0.45)
        recolor(mirror, lambda c, n, m: True, 'black')
        parts.append(mirror)
    parts.append(extract(body, 'wing', lambda c, n, m: c[2] < WING[0] and c[1] > WING[1]))
    parts.append(extract(body, 'exhaust', lambda c, n, m: m == 'chrome'))
    return parts


def is_door(s):
    """The door on side s: the panel between its seams, and its glass and frame up to the top edge."""

    def test(c, n, m):
        x, y, z = c
        if x * s < 0.55 or abs(n.x) < 0.35 or not (SILL_Y < y < SIDE_TOP + FRAME and DOOR_SEAMS[1] < z < DOOR_SEAMS[0]):
            return False
        return y < BELT or ahead(c, FRONT_GLASS) < FRAME

    return test


def panels(body):
    """Doors, bumpers and tailgate as parts of their own; in the game each part dents on its own."""
    parts = [extract(body, f'body_door_{side}', is_door(s)) for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'body_bumper_front', lambda c, n, m: c[2] > BUMPER_FRONT[0] and c[1] < BUMPER_FRONT[1]))
    parts.append(extract(body, 'body_bumper_rear', lambda c, n, m: c[2] < BUMPER_REAR[0] and c[1] < BUMPER_REAR[1]))
    parts.append(extract(body, 'body_bootlid', lambda c, n, m: c[2] < TAILGATE[0] and c[1] > TAILGATE[1]
                         and abs(c[0]) + BACKLIGHT_SIDE[0] * c[1] < BACKLIGHT_SIDE[1] + TAILGATE[2]))
    return parts


# --- The rest --------------------------------------------------------------------------------------


def origin_to_centre(obj):
    """Origin in the middle of the part, so the game knows which side a lamp is on and where a loose part falls from."""
    vs = obj.data.vertices
    c = (Vector([min(v.co[i] for v in vs) for i in range(3)]) + Vector([max(v.co[i] for v in vs) for i in range(3)])) / 2
    obj.data.transform(Matrix.Translation(-c))
    obj.location = c


def finish(obj):
    """Smooth shading with sharp edges over 40°, which the export turns into creases. The imported custom normals
    are dropped, so Blender shades the mesh as the game does (from the faces)."""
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
    flatten_wipers(body)
    cut(body)
    colour_body(body)
    loose = lamps(body) + loose_parts(body)
    shell = [body, *panels(body)]
    for o in shell + loose + [wheel]:
        finish(o)
    # Panels dent in car coordinates, so they keep the car's origin; loose parts get their own, the wheel its centre.
    for o in loose:
        origin_to_centre(o)
    origin_to_centre(wheel)
    objs = shell + loose + [wheel]
    # Nothing from the source's look is kept: no textures, no materials but the palette.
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'brenner5t.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')


main()
