"""
Turns the Hoshi 2.0 4WD's model (an AI-generated mesh from Meshy, ~20k faces, untextured, a .blend with a 'body'
and four wheels 'wheel_fl' … 'wheel_rr') into the game's format, and saves hoshi4wd.blend next to this script.

    blender -b --factory-startup -P blender/hoshi4wd/convert.py -- <model.blend>
    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/bonnet_panel.py -- hoshi4wd
    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/cowl.py
    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/bonnet.py

The mesh is used as it is: not smoothed, thinned, mirrored, scaled or warped, only moved into the game's frame
(Blender X = x, Y = -z, Z = y): the source stands on Z = 0 at real size, the game's origin is the centre of gravity,
0.48 m up and 42 % of the wheelbase behind the front axle (see SHIFT). The physics in src/physics/params.ts follow
its measurements. The source has no texture, so the colour fields (glass, lamps, grille, intakes, plates) are bounded
by planes measured on orthographic renders, which the mesh is cut along; everything else is paint. The faces the
source marks as wheel-arch liners (its second material) are black.

Parts, as the game expects them (src/render/carMesh.ts): the shell split into body, doors, bumpers and tailgate,
which dent separately; the lamps copied out as units of their own; mirrors, the spoiler ('wing')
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

# The source in Blender coordinates: moved back 76 mm and down 0.48 m, so the origin is the centre of gravity.
SHIFT = (0, 0.076, -0.48)
GROUND = -0.48
# The wheel centres (z, y) front and rear and the half tracks, as in the mesh and in params.ts.
WHEELS = [(1.065, -0.178), (-1.470, -0.178)]
TRACK = [0.765, 0.765]
# The rim's radius on the wheel's outer face, |x| beyond which a face is on that face.
RIM_R, RIM_X = 0.2, 0.8

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.93, 0.93, 0.91)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
    ('amber', (0.91, 0.56, 0.16)),
    ('tail', (0.63, 0.09, 0.09)),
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

# Front (z > FRONT, facing forward): four round lamps, the outer pair larger and oval as they wrap round the corners
# (|x|, y, half width, half height), a slot grille between the inner pair and a row of slots under it; in the bumper
# a wide black intake with round fog lamps at its ends, and at the outer corners a blinker over a small black vent.
# The grille, slots and intake are black whichever way their faces point (bars and fins, deep in the opening), the
# rest only where it faces forward.
FRONT = 1.55
HEAD_OUTER = (0.69, 0.15, 0.105, 0.08)
HEAD_INNER = (0.40, 0.145, 0.075, 0.075)
GRILLE_X, GRILLE_Y = 0.255, (0.07, 0.135)
SLOT_X, SLOT_Y = 0.34, (-0.015, 0.03)
INTAKE_X, INTAKE_Y = 0.57, (-0.21, -0.05)
FOG = (0.51, -0.125, 0.055, 0.055)
INTAKE_Z = 1.35  # the fins reach this far back into the intake
BLINK_X, BLINK_Y, VENT_Y = (0.62, 0.76), (-0.1, -0.05), (-0.195, -0.15)
# Rear (z < REAR, facing back): the lamps either side of the recessed plate, red inside and the blinker's amber
# from TAIL_AMBER out round the corner.
REAR = -2.05
TAIL_X, TAIL_Y, TAIL_AMBER = (0.33, 0.8), (0.2, 0.375), 0.656
REAR_PLATE_X, REAR_PLATE_Y = 0.15, (0.19, 0.35)
# The exhaust pipe under the rear bumper on the right: x below, y below, z behind.
PIPE = (-0.5, -0.12, -2.04)
# The cabin: door glass and rear quarter glass between the belt and the top edge, behind the line along the door
# glass's front edge and ahead of the one along the quarter glass's rear edge ((z, y) pairs), a black post between
# them and a black frame FRAME wide round them. The windscreen and rear screen between their base and top,
# narrowing upwards (|x| + k y < d).
BELT, SIDE_TOP, FRAME = 0.42, 0.745, 0.025
FRONT_GLASS = ((0.22, 0.415), (-0.02, 0.73))
REAR_GLASS = ((-1.27, 0.47), (-1.0, 0.72))
B_POST = (-0.62, -0.585)
# The cowl under the windscreen's base, where the wipers lie crumpled, is black. The windscreen's large triangles
# reach far over its top edge, so the cut zone reaches 20 cm up the screen.
COWL_Z, COWL_Y, COWL_X = (0.45, 0.6), 0.36, 0.72
# The air vent sunk into the bonnet on the right, black: an oval seen from above (x, z, half width, half length), the
# faces in it above SCOOP_Y.
SCOOP, SCOOP_Y = (-0.322, 1.165, 0.042, 0.135), 0.15
SCREEN_Y, SCREEN_Z, SCREEN_SIDE = (0.42, 0.78), (-0.1, 0.6), (0.5, 0.93)
BACKLIGHT_Y, BACKLIGHT_Z, BACKLIGHT_SIDE = (0.47, 0.785), (-2.0, -0.98), (0.23, 0.68)
# The wheel arches: inside this radius round the axle and inside |x| the arch's insides are black.
ARCH_R, ARCH_X = 0.33, 0.86
# Panels: door seams below the belt (z), the sill, the bumpers (z ahead of / behind which, y below which) and the
# tailgate (from the roof's end, above the lamps, its sides as the rear screen's moved out).
DOOR_SEAMS = (0.56, -0.6)
SILL_Y = -0.25
BUMPER_FRONT = (1.5, 0.01)
BUMPER_REAR = (-1.9, 0.16)
TAILGATE = (-0.98, 0.38, 0.06)
# The spoiler on the tailgate (z behind which, y above which), in the body colour.
WING = (-1.85, 0.545)
# Below the sills, the underbody is black; behind the rear axle from higher up, so the silencer under the rear bumper
# (inside |x|) is too.
UNDER, UNDER_REAR = -0.28, (-1.6, -0.15, 0.42)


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


def in_oval(a, b, oval):
    """(a, b) inside the oval round (oval[0], oval[1]) with half axes oval[2], oval[3]."""
    return ((a - oval[0]) / oval[2]) ** 2 + ((b - oval[1]) / oval[3]) ** 2 < 1


def body_material(c, n):
    """The palette material of a body face from its centre and normal."""
    x, y, z = c
    ax = abs(x)
    if z > FRONT and n.z > 0.3:
        if in_oval(ax, y, HEAD_OUTER) or in_oval(ax, y, HEAD_INNER) or in_oval(ax, y, FOG):
            return 'lamp'
        if BLINK_X[0] < ax < BLINK_X[1]:
            if BLINK_Y[0] < y < BLINK_Y[1]:
                return 'amber'
            if VENT_Y[0] < y < VENT_Y[1]:
                return 'black'
    if z > INTAKE_Z:
        if GRILLE_Y[0] < y < GRILLE_Y[1] and ax < GRILLE_X:
            return 'black'
        if SLOT_Y[0] < y < SLOT_Y[1] and ax < SLOT_X:
            return 'black'
        if INTAKE_Y[0] < y < INTAKE_Y[1] and ax < INTAKE_X:
            return 'black'
    if z < REAR and n.z < -0.3:
        if REAR_PLATE_Y[0] < y < REAR_PLATE_Y[1] and ax < REAR_PLATE_X:
            return 'plate'
        if TAIL_Y[0] < y < TAIL_Y[1] and TAIL_X[0] < ax < TAIL_X[1]:
            return 'amber' if ax > TAIL_AMBER else 'tail'
    if x < PIPE[0] and y < PIPE[1] and z < PIPE[2]:
        return 'chrome'
    if y < UNDER or (z < UNDER_REAR[0] and y < UNDER_REAR[1] and ax < UNDER_REAR[2]):
        return 'black'
    if abs(n.x) > 0.4:
        if side_window(c):
            return 'black' if B_POST[0] < z < B_POST[1] else 'glass'
        if side_window(c, FRAME):
            return 'black'
    if COWL_Z[0] < z < COWL_Z[1] and y > COWL_Y and ax < COWL_X:
        return 'black'
    if y > SCOOP_Y and in_oval(x, z, SCOOP):
        return 'black'
    if (n.y > 0.3 and n.z > 0.25 and SCREEN_Z[0] < z < SCREEN_Z[1] and SCREEN_Y[0] < y < SCREEN_Y[1]
            and ax + SCREEN_SIDE[0] * y < SCREEN_SIDE[1]):
        return 'glass'
    if (n.y > 0.2 and n.z < -0.1 and BACKLIGHT_Z[0] < z < BACKLIGHT_Z[1] and BACKLIGHT_Y[0] < y < BACKLIGHT_Y[1]
            and ax + BACKLIGHT_SIDE[0] * y < BACKLIGHT_SIDE[1]):
        return 'glass'
    if in_arch(c):
        return 'black'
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

    def oval(o):
        # A 16-gon round (±|x|, y) on the front face, its sides tangent to the oval.
        out = []
        for a in np.arange(16) * np.pi / 8:
            u, v = np.cos(a) / o[2], np.sin(a) / o[3]
            k = np.hypot(u, v)
            u, v = u / k, v / k
            d = u * o[0] + v * o[1] + 1 / k
            out += [((u, v, 0), d), ((-u, v, 0), d)]
        return out

    def oval_top(o):
        # A 16-gon round (x, z) seen from above.
        out = []
        for a in np.arange(16) * np.pi / 8:
            u, v = np.cos(a) / o[2], np.sin(a) / o[3]
            k = np.hypot(u, v)
            u, v = u / k, v / k
            out.append(((u, 0, v), u * o[0] + v * o[1] + 1 / k))
        return out

    def arch(zw, yw):
        # A 24-gon round the axle, so the arch's black edge follows the circle.
        return [((0, np.sin(a), np.cos(a)), yw * np.sin(a) + zw * np.cos(a) + ARCH_R) for a in np.arange(24) * np.pi / 12]

    near = lambda c, o: in_oval(abs(c[0]), c[1], (o[0], o[1], 1.3 * o[2], 1.3 * o[3]))  # noqa: E731
    front = lambda c: c[2] > INTAKE_Z - 0.05  # noqa: E731
    return [
        (front, [Y(v) for v in (*GRILLE_Y, *SLOT_Y, *INTAKE_Y, *BLINK_Y, *VENT_Y)] + X(GRILLE_X, SLOT_X, INTAKE_X, *BLINK_X)),
        *[(lambda c, o=o: front(c) and near(c, o), oval(o)) for o in (HEAD_OUTER, HEAD_INNER, FOG)],
        (lambda c: c[2] < REAR + 0.05, [Y(v) for v in (*TAIL_Y, *REAR_PLATE_Y)] + X(*TAIL_X, TAIL_AMBER, REAR_PLATE_X)
         + [((1, 0, 0), 0)]),  # the centre line, where the left and right lamp units meet
        (lambda c: c[2] < PIPE[2] + 0.05 and c[1] < PIPE[1] + 0.05, [Y(PIPE[1]), ((-1, 0, 0), -PIPE[0]), Z(PIPE[2])]),
        (lambda c: c[2] < WING[0] + 0.1 and c[1] > WING[1] - 0.1, [Y(WING[1]), Z(WING[0])]),
        (lambda c: c[1] > 0.3 and -2.1 < c[2] < 0.9, [Y(v) for v in (BELT, SIDE_TOP, BELT - FRAME, SIDE_TOP + FRAME,
                                                                     *SCREEN_Y, *BACKLIGHT_Y)]
         + [Z(v) for v in B_POST] + [line(FRONT_GLASS), line(REAR_GLASS)]
         + [line(FRONT_GLASS, s * FRAME) for s in (1, -1)] + [line(REAR_GLASS, s * FRAME) for s in (1, -1)]
         + Xy(*SCREEN_SIDE) + Xy(*BACKLIGHT_SIDE)),
        (lambda c: COWL_Z[0] - 0.2 < c[2] < COWL_Z[1] + 0.05 and c[1] > COWL_Y - 0.05, [Z(v) for v in COWL_Z]
         + [Y(COWL_Y)] + X(COWL_X)),
        (lambda c: c[1] > SCOOP_Y - 0.05 and in_oval(c[0], c[2], (*SCOOP[:2], 1.3 * SCOOP[2], 1.3 * SCOOP[3])), oval_top(SCOOP)),
        (lambda c: abs(c[0]) > 0.5, [Z(v) for v in (*DOOR_SEAMS, BUMPER_FRONT[0], BUMPER_REAR[0])] + [Y(SILL_Y)]),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.1, [Y(BUMPER_FRONT[1])]),
        (lambda c: c[2] < BUMPER_REAR[0] + 0.1, [Y(BUMPER_REAR[1])]),
        (lambda c: c[2] < TAILGATE[0] + 0.1 and c[1] > TAILGATE[1] - 0.1, [Y(TAILGATE[1]), Z(TAILGATE[0])]
         + Xy(BACKLIGHT_SIDE[0], BACKLIGHT_SIDE[1] + TAILGATE[2])),
        *[(lambda c, zw=zw: abs(c[2] - zw) < ARCH_R + 0.1 and c[1] < 0.2, arch(zw, yw)) for zw, yw in WHEELS],
    ]


# --- Reading and preparing the model --------------------------------------------------------------


def load(path):
    bpy.ops.wm.open_mainfile(filepath=path)
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.data.transform(Matrix.Translation(SHIFT) @ o.matrix_world)
            o.matrix_world = Matrix.Identity(4)
    return bpy.data.objects['body'], bpy.data.objects['wheel_fl']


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
    """Palette material per face; the source's arch liners (its second material) are black."""
    old = [p.material_index for p in body.data.polygons]
    set_materials(body)
    body.data.polygons.foreach_set('material_index', [M['black'] if old[p.index] == 1 else M[body_material(*face_info(p))]
                                                      for p in body.data.polygons])


def colour_wheel(wheel):
    """White rim inside RIM_R on the outer face, the rest tyre."""
    zw, yw = WHEELS[0]
    set_materials(wheel)
    for p in wheel.data.polygons:
        x, y, z = to_car(p.center)
        p.material_index = M['white' if Vector((z - zw, y - yw)).length < RIM_R and x > RIM_X else 'rubber']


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
    """Headlamps (both of a side in one unit), fog lamps, blinkers and tail lamps as units of their own."""
    front = lambda c, n: c[2] > FRONT and n.z > 0.3  # noqa: E731
    groups = [
        ('headlight', lambda c, n, m: front(c, n) and m == 'lamp' and c[1] > 0),
        ('foglight', lambda c, n, m: front(c, n) and m == 'lamp' and c[1] < 0),
        ('blinker', lambda c, n, m: front(c, n) and m == 'amber'),
        ('taillight', lambda c, n, m: c[2] < REAR and m in ('tail', 'amber')),
    ]
    units = []
    for name, test in groups:
        for s, side in ((1, 'L'), (-1, 'R')):
            t = lambda c, n, m, s=s, test=test: test(c, n, m) and c[0] * s > 0  # noqa: E731
            units.append(lamp_unit(extract(body, f'{name}_{side}', t, keep=True)))
            recolor(body, t, 'black')
    return units


def loose_parts(body):
    """Mirrors, the spoiler on the tailgate and the exhaust pipe under the rear bumper."""
    parts = []
    for s, side in ((1, 'L'), (-1, 'R')):
        parts.append(extract(body, f'mirror_{side}', lambda c, n, m, s=s: c[0] * s > 0.78 and 0.38 < c[1] < 0.58 and 0.15 < c[2] < 0.4))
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
    """Smooth shading with sharp edges over 40°, which the export turns into creases. The source's custom normals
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
    cut(body)
    colour_body(body)
    loose = lamps(body) + loose_parts(body)
    shell = [body, *panels(body)]
    for o in shell + loose + [wheel]:
        finish(o)
    # Panels dent in car coordinates, so they keep the car's origin; loose parts get their own, the wheel its axle.
    for o in loose:
        origin_to_centre(o)
    c = to_blender(TRACK[0], *WHEELS[0][::-1])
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'hoshi4wd.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')


main()
