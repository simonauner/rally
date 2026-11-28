"""
Turns the Ljung 1600 S's model (an AI-generated mesh from Meshy, a .blend or .glb with an untextured 'body' and four
untextured wheels) into the game's format, and saves ljung1600.blend next to this script. The Ljung 2000 16V uses
the same model.

    blender -b --factory-startup -P blender/ljung1600/convert.py -- <model.blend|model.glb>

The mesh is used as it is: it is not smoothed, thinned, mirrored, scaled or moved (it is already in the game's
frame: Blender X = x, Y = -z, Z = y, ground at y = -0.5), and the physics in src/physics/params.ts follow its
measurements. Only its look changes (and the roof's stubs and the wipers are laid flat, see FLAT): the source has
no textures, so the colour fields (glass, window frames, lamps,
plates, grilles, the black bumpers) are bounded by planes measured on the mesh's shape, which the mesh is cut along;
everything else, the badges included, is plain paint.

Parts, as the game expects them (src/render/carMesh.ts): the shell split into body, two doors, bumpers and tailgate,
which dent separately; the lamps and the front plate copied out as units of their own; the mirrors as loose parts;
and the left front wheel as 'wheel', which the game copies to the other corners.

After that the .blend file is the source: edit it in Blender and run blender/export.py.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))

GROUND = -0.5
# The wheel centres (z, y) front and rear and the half tracks, as in the mesh and in params.ts.
WHEELS = [(0.939, -0.192), (-1.536, -0.206)]
TRACK = [0.739, 0.733]
# The wheel's rim reaches this far out from the axle; the tyre is outside it.
RIM_R = 0.195

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.62, 0.08, 0.1)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
    ('amber', (0.91, 0.56, 0.16)),
    ('tail', (0.63, 0.09, 0.09)),
    ('plate', (0.93, 0.93, 0.92)),
    ('rubber', (0.14, 0.14, 0.14)),
]
M = {name: i for i, (name, _) in enumerate(MATERIALS)}


def to_blender(x, y, z):
    return Vector((x, -z, y))


def to_car(v):
    return v.x, v.z, -v.y


# --- Colour fields on the mesh (car coordinates: x left, y up, z forward) -------------------------

FRONT_Z, REAR_Z = 1.45, -1.95
# Front: two round headlamps per side ((|x|, y) of the centre and radius of the octagons) in a black housing that
# also holds the grille and its badge. In the bumper amber blinkers, the plate and a black lower grille; the bumper,
# the air dam under it and the arch ends are black plastic.
HEADS = [(0.60, 0.12, 0.095), (0.39, 0.132, 0.08)]
HOUSING_X, HOUSING_Y = 0.70, (0.015, 0.215)
BLINK_X, BLINK_Y = (0.47, 0.556), (-0.088, 0.015)
FRONT_PLATE_X, FRONT_PLATE_Y = 0.285, (-0.2, -0.078)
# Rear: tail lamps at the corners beside the tailgate, the plate in the tailgate's recess.
TAIL_X, TAIL_Y, TAIL_Z = 0.5, (0.2, 0.45), -2.09
PLATE_X, PLATE_Y = 0.294, (0.244, 0.40)
# The cabin: the side glass between the belt and the top edge, behind the front door glass's front edge and ahead of
# the rear quarter light's rear edge ((z, y) lines), with a black B-post between the panes and black frames FRAME
# around the glass. The windscreen and rear screen between their base and top, narrowing upwards (|x| + k y < d).
BELT, FRAME = 0.385, 0.035
A_LINE = ((0.40, 0.37), (0.07, 0.79))
TOP_LINE = ((-1.32, 0.80), (0.07, 0.79))
C_LINE = ((-1.59, 0.40), (-1.32, 0.79))
B_POST = (-0.73, -0.61)
SCREEN_Y, SCREEN_SIDE = (0.46, 0.83), (0.286, 0.767)
BACKLIGHT_Y, BACKLIGHT_SIDE = (0.50, 0.79), (0.138, 0.599)
# Panels: door seams below the belt (z: front edge, rear edge), the sill, the bumpers (z ahead of / behind which,
# y below which) and the tailgate (z behind which; above LID_Y[1] out to LID_X[1], above LID_Y[0] between the lamps).
DOOR_SEAMS = (0.475, -0.70)
SILL_Y = -0.10
BUMPER_FRONT = (1.28, 0.015)
BUMPER_REAR = (-1.86, 0.045)
LID_Z, LID_Y, LID_X = -1.62, (0.2, 0.45), (0.48, 0.6)
# The mirrors: |x| beyond, y range, z range.
MIRROR = (0.77, (0.36, 0.51), (0.20, 0.34))

# Laid flat onto a smooth surface fitted to them: the roof (the two stubs on it and its own small dents go), and the
# wipers on the scuttle and the windscreen's foot. Each: |x| within, z range, y above; whether all vertices are laid
# on the fit or only those that stick out of it (by more than the threshold), and how far in from the box's edge
# the move fades in.
FLAT = {
    'roof': {'box': (0.56, (-1.58, 0.02), 0.80), 'all': True, 'fade': 0.08},
    'wipers': {'box': (0.74, (0.30, 0.80), 0.38), 'all': False, 'over': 0.003, 'fade': 0.0},
}

OCTAGON = [Vector((np.cos(a), np.sin(a), 0)) for a in np.arange(8) * np.pi / 4 + np.pi / 8]


def ahead(c, line):
    """How far the point is ahead of the line through two (z, y) points, along its normal (which points forward, or
    up for a level line)."""
    (z0, y0), (z1, y1) = line
    n = Vector((y0 - y1, z1 - z0)).normalized()
    if n.x < 0 or (n.x == 0 and n.y < 0):
        n = -n
    return (c[2] - z0) * n.x + (c[1] - y0) * n.y


def in_head(c):
    return any(all((abs(c[0]) - hx) * d.x + (c[1] - hy) * d.y < r for d in OCTAGON) for hx, hy, r in HEADS)


def side_glass(c):
    return BELT < c[1] and ahead(c, A_LINE) < 0 and ahead(c, TOP_LINE) < 0 and ahead(c, C_LINE) > 0


def frame(c):
    """The black frames around the side glass, and the post between the panes."""
    return (BELT < c[1] and ahead(c, A_LINE) < FRAME and ahead(c, TOP_LINE) < FRAME
            and ahead(c, C_LINE) > -FRAME)


def front_material(c, n):
    x, y, z = c
    ax = abs(x)
    if in_head(c) and n.z > 0.3:
        return 'lamp'
    if ax < HOUSING_X and HOUSING_Y[0] < y < HOUSING_Y[1] and z > 1.5:
        return 'black'
    if BLINK_X[0] < ax < BLINK_X[1] and BLINK_Y[0] < y < BLINK_Y[1] and z > 1.6:
        return 'amber'
    if ax < FRONT_PLATE_X and FRONT_PLATE_Y[0] < y < FRONT_PLATE_Y[1] and n.z > 0.5:
        return 'plate'
    if z > BUMPER_FRONT[0] and y < BUMPER_FRONT[1]:
        return 'black'
    return None


def rear_material(c, n):
    x, y, z = c
    ax = abs(x)
    if TAIL_X < ax and TAIL_Y[0] < y < TAIL_Y[1] and z < TAIL_Z:
        return 'tail'
    if ax < PLATE_X and PLATE_Y[0] < y < PLATE_Y[1] and z < REAR_Z and n.z < -0.5:
        return 'plate'
    if z < BUMPER_REAR[0] and y < BUMPER_REAR[1]:
        return 'black'
    return None


def body_material(c, n):
    """The palette material of a body face from its centre and normal."""
    x, y, z = c
    ax = abs(x)
    m = front_material(c, n) if z > FRONT_Z else rear_material(c, n) if z < BUMPER_REAR[0] else None
    if m:
        return m
    if z > BUMPER_FRONT[0] and y < BUMPER_FRONT[1]:
        return 'black'
    if abs(n.x) > 0.5 and frame(c) and -1.7 < z < 0.5:
        if side_glass(c) and not B_POST[0] < z < B_POST[1]:
            return 'glass'
        return 'black'
    if n.z > 0.1 and 0.0 < z < 0.7 and SCREEN_Y[0] < y < SCREEN_Y[1] and ax + SCREEN_SIDE[0] * y < SCREEN_SIDE[1]:
        return 'glass'
    if n.z < -0.05 and -2.1 < z < -1.55 and BACKLIGHT_Y[0] < y < BACKLIGHT_Y[1] and ax + BACKLIGHT_SIDE[0] * y < BACKLIGHT_SIDE[1]:
        return 'glass'
    return 'paint'


def line(l, off=0.0):
    """The plane (normal, d) through a (z, y) line, moved off along its normal."""
    (z0, y0), (z1, y1) = l
    n = Vector((0, z1 - z0, y0 - y1)).normalized()
    if n.z < 0 or (n.z == 0 and n.y < 0):
        n = -n
    return n, n.dot(Vector((0, y0, z0))) + off


def cuts():
    """The zones and the planes (normal, d in car coordinates) the faces in them are cut along."""
    Z = lambda z: ((0, 0, 1), z)  # noqa: E731
    Y = lambda y: ((0, 1, 0), y)  # noqa: E731
    X = lambda *xs: [p for x in xs for p in (((1, 0, 0), x), ((-1, 0, 0), x))]  # noqa: E731
    Xy = lambda k, d: [((1, k, 0), d), ((-1, k, 0), d)]  # noqa: E731  # |x| + k y = d

    heads = [p for hx, hy, r in HEADS for d in OCTAGON for p in (((d.x, d.y, 0), hx * d.x + hy * d.y + r),
                                                                  ((-d.x, d.y, 0), hx * d.x + hy * d.y + r))]
    return [
        (lambda c: c[2] > FRONT_Z, [Y(v) for v in (*HOUSING_Y, *BLINK_Y, *FRONT_PLATE_Y)]
         + X(HOUSING_X, *BLINK_X, FRONT_PLATE_X)),
        (lambda c: c[2] > FRONT_Z and HOUSING_Y[0] - 0.02 < c[1] < HOUSING_Y[1] + 0.02, heads),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.1, [Y(BUMPER_FRONT[1]), Z(BUMPER_FRONT[0])]),
        (lambda c: c[2] < REAR_Z + 0.1, [Y(v) for v in (*TAIL_Y, *PLATE_Y)] + X(TAIL_X, PLATE_X) + [Z(TAIL_Z)]),
        (lambda c: c[2] < BUMPER_REAR[0] + 0.1, [Y(BUMPER_REAR[1]), Z(BUMPER_REAR[0])]),
        (lambda c: c[1] > 0.3 and -2.3 < c[2] < 0.9, [Y(v) for v in (BELT, *SCREEN_Y, *BACKLIGHT_Y)]
         + [Z(v) for v in B_POST] + [line(l) for l in (A_LINE, TOP_LINE, C_LINE)]
         + [line(A_LINE, FRAME), line(TOP_LINE, FRAME), line(C_LINE, -FRAME)]
         + Xy(*SCREEN_SIDE) + Xy(*BACKLIGHT_SIDE)),
        (lambda c: abs(c[0]) > 0.5, [Z(v) for v in DOOR_SEAMS] + [Y(SILL_Y)]),
        (lambda c: c[2] < LID_Z + 0.05 and c[1] > LID_Y[0] - 0.05, X(*LID_X) + [Y(v) for v in LID_Y] + [Z(LID_Z)]),
        (lambda c: abs(c[0]) > 0.7 and 0.3 < c[1] < 0.55 and 0.15 < c[2] < 0.4,
         X(MIRROR[0]) + [Y(v) for v in MIRROR[1]] + [Z(v) for v in MIRROR[2]]),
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


def fit_terms(x, z):
    """A surface y = F(x, z), symmetric across the car: even powers of x up to 4, powers of z up to 3."""
    return np.stack([x ** (2 * i) * z ** j for i in range(3) for j in range(4)], axis=-1)


def flatten(obj):
    """Lays the zones in FLAT onto a surface fitted to them: least squares, refitted without what sticks out above it
    (stubs, wipers), so the fit follows the panel underneath."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for name, zone in FLAT.items():
        hx, (z0, z1), y0 = zone['box']
        vs = [v for v in bm.verts if abs(v.co.x) < hx and z0 < -v.co.y < z1 and v.co.z > y0]
        c = np.array([to_car(v.co) for v in vs])
        A, y = fit_terms(c[:, 0], c[:, 2]), c[:, 1]
        keep = np.ones(len(vs), bool)
        for _ in range(6):
            coef = np.linalg.lstsq(A[keep], y[keep], rcond=None)[0]
            r = y - A @ coef
            keep = r < 0.002
        edge = np.minimum.reduce([hx - np.abs(c[:, 0]), c[:, 2] - z0, z1 - c[:, 2]])
        k = np.clip(edge / zone['fade'], 0, 1) if zone['fade'] else np.ones(len(vs))
        k = k * k * (3 - 2 * k)
        move = np.ones(len(vs), bool) if zone['all'] else r > zone['over']
        for v, ri, ki, m in zip(vs, r, k, move):
            if m:
                v.co.z -= ri * ki
        print(f'{name}: fit residual (kept points) {np.percentile(np.abs(r[keep]), 90) * 1000:.1f} mm at the 90th '
              f'percentile; moved {move.sum()} vertices, up to {np.abs(r[move] * k[move]).max() * 1000:.0f} mm')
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
    """Palette material per face; the arch liners (the source's second material) are black."""
    old = [p.material_index for p in body.data.polygons]
    set_materials(body)
    body.data.polygons.foreach_set('material_index', [M['black'] if old[p.index] == 1 else M[body_material(*face_info(p))]
                                                      for p in body.data.polygons])


def colour_wheel(wheel):
    """Silver rim and black tyre, split by the distance from the axle (the source has no texture)."""
    vs = wheel.data.vertices
    c = (Vector([min(v.co[i] for v in vs) for i in range(3)]) + Vector([max(v.co[i] for v in vs) for i in range(3)])) / 2
    mats = [M['chrome'] if ((p.center - c).yz).length < RIM_R else M['rubber'] for p in wheel.data.polygons]
    set_materials(wheel)
    wheel.data.polygons.foreach_set('material_index', mats)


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
    """Headlamps, blinkers, tail lamps and the front plate as units of their own."""
    front = lambda c: c[2] > FRONT_Z  # noqa: E731
    rear = lambda c: c[2] < REAR_Z  # noqa: E731
    groups = [
        ('headlight', lambda c, n, m: front(c) and m == 'lamp'),
        ('blinker', lambda c, n, m: front(c) and m == 'amber'),
        ('taillight', lambda c, n, m: rear(c) and m == 'tail'),
    ]
    units = []
    for name, test in groups:
        for s, side in ((1, 'L'), (-1, 'R')):
            t = lambda c, n, m, s=s, test=test: test(c, n, m) and c[0] * s > 0  # noqa: E731
            units.append(lamp_unit(extract(body, f'{name}_{side}', t, keep=True)))
            recolor(body, t, 'black')
    plate = lambda c, n, m: front(c) and m == 'plate'  # noqa: E731
    units.append(lamp_unit(extract(body, 'plate_front', plate, keep=True)))
    recolor(body, plate, 'black')
    return units


def loose_parts(body):
    """The mirrors."""
    return [extract(body, f'mirror_{side}', lambda c, n, m, s=s: c[0] * s > MIRROR[0] and MIRROR[1][0] < c[1] < MIRROR[1][1]
                    and MIRROR[2][0] < c[2] < MIRROR[2][1]) for s, side in ((1, 'L'), (-1, 'R'))]


def is_door(s):
    """The door on side s: the panel between its seams, and its glass and frame up to the top edge."""

    def test(c, n, m):
        x, y, z = c
        if x * s < 0.55 or abs(n.x) < 0.35 or y < SILL_Y:
            return False
        if y < BELT:
            return DOOR_SEAMS[1] < z < DOOR_SEAMS[0]
        return frame(c) and z > DOOR_SEAMS[1]

    return test


def is_lid(c, n, m):
    x, y, z = c
    return z < LID_Z and (y > LID_Y[1] and abs(x) < LID_X[1] or y > LID_Y[0] and abs(x) < LID_X[0])


def panels(body):
    """Doors, bumpers and tailgate as parts of their own; in the game each part dents on its own."""
    parts = [extract(body, f'body_door_{side}', is_door(s)) for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'body_bumper_front', lambda c, n, m: c[2] > BUMPER_FRONT[0] and c[1] < BUMPER_FRONT[1]))
    parts.append(extract(body, 'body_bumper_rear', lambda c, n, m: c[2] < BUMPER_REAR[0] and c[1] < BUMPER_REAR[1]))
    parts.append(extract(body, 'body_bootlid', is_lid))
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
    flatten(body)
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'ljung1600.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')


main()
