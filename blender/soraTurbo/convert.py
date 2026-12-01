"""
Turns the Sora 2.0 Turbo's base model (base.py's: an untextured 'body' of 90,000 triangles and the left front wheel
'wheel_fl', at real size in the game's frame) into the game's format, and saves soraTurbo.blend next to this script.

    blender -b --factory-startup -P blender/soraTurbo/convert.py -- <base.blend>
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/tyre.py
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/rim.py -- <source.blend>
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/glass.py -- <source.blend>
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/panels.py -- <source.blend>
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/underbody.py
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/reduce.py -- 1
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/reduce.py -- 15 black
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/reduce.py -- 3 gold    (then 5 chrome, 2 lamp, 2 white, 2 amber, 2 tail)
    blender -b blender/soraTurbo/soraTurbo.blend -P blender/slivers.py

The mesh is used as base.py left it; the physics in src/physics/params.ts follow its measurements. The source has
no texture, so the colour fields (lamps, grille, intakes, vents, plates) are bounded by planes measured on maps of
the source (blender/seam_map.py, blender/seams.py), which the mesh is cut along; everything else is paint, the
cabin's glass too: glass.py lays the glass in as patches. The faces base.py closed the wheel arches with (the body's
second material) are black.

Parts, as the game expects them (src/render/carMesh.ts): the shell split into body, doors, bumpers and boot lid,
which dent separately; the lamps copied out as units of their own; mirrors, the wing and one exhaust pipe as loose
parts; and the left front wheel as 'wheel', which the game copies to the other corners.

The paint that panels.py has not replaced is thinned to within 1 mm only: at 1.5 mm and more it creases.

After that the .blend file is the source: edit it in Blender and run blender/export.py.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))

GROUND = -0.486
# The wheel centres (z, y) front and rear and the half tracks, as in the mesh and in params.ts.
WHEELS = [(1.0832, -0.1533), (-1.4416, -0.1533)]
TRACK = [0.76, 0.76]
# The rim's radius on the wheel's outer face, |x| beyond which a face is on that face.
RIM_R, RIM_X = 0.24, 0.8

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.12, 0.31, 0.71)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('dark', (0.23, 0.23, 0.23)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
    ('white', (0.95, 0.95, 0.93)),
    ('amber', (0.91, 0.56, 0.16)),
    ('tail', (0.63, 0.09, 0.09)),
    ('plate', (0.93, 0.93, 0.92)),
    ('gold', (0.79, 0.64, 0.26)),
    ('rubber', (0.14, 0.14, 0.14)),
]
M = {name: i for i, (name, _) in enumerate(MATERIALS)}


def to_blender(x, y, z):
    return Vector((x, -z, y))


def to_car(v):
    return v.x, v.z, -v.y


# --- Colour fields on the mesh (car coordinates: x left, y up, z forward) -------------------------

# Front (z > FRONT): a headlamp either side of an oval grille, its inner edge slanted (|x| - k y > d), and beyond
# HEAD_X its clear corner lamp, which wraps round to the side as far back as CORNER_Z. In the bumper a wide intake
# with a bar down the middle, narrowing downwards (|x| < d + k y). The blinkers in the bumper's corners are laid
# in with the bumper's patch (panels.py), which is unrolled round the corner they sit on; here they stay paint,
# like the round covers beside them. The grille and intake are black whichever way their faces point.
FRONT = 1.6
HEAD_Y, HEAD_X, HEAD_INNER, CORNER_Z = (0.078, 0.214), (0.64, 0.79), (0.423, 0.312), 1.64
GRILLE = (0.0, 0.142, 0.33, 0.06)
INTAKE_Y, INTAKE_SIDE, INTAKE_BAR, INTAKE_Z = (-0.226, -0.026), (0.39, 0.22), 0.016, 1.55
# On the bonnet: a slatted vent each side (|x|, z), and the scoop's mouth, the faces in it that face forward.
BONNET_VENT = ((0.415, 0.616), (1.305, 1.5))
SCOOP_X, SCOOP_Z, SCOOP_Y = 0.265, (1.27, 1.36), 0.38
# Rear (z < REAR): the lamps round the corners, red above TAIL_SPLIT and clear below (white: only the red glows),
# and the plate in its recess in the bumper (the panel between the lamps is paint). An exhaust pipe either side
# under the bumper: (|x|, y) ranges, z behind.
REAR = -2.03
TAIL_X, TAIL_Y, TAIL_SPLIT = (0.34, 0.815), (0.11, 0.32), 0.175
PLATE_X, PLATE_Y = 0.095, (-0.1, 0.05)
PIPE_X, PIPE_Y, PIPE_Z = (0.49, 0.61), (-0.27, -0.15), -2.2
# The door's upper half, seen from the side: its glass between the belt and the top edge, behind the line up the
# A-pillar ((z, y) pairs) and ahead of the B-post, with a frame FRAME wide round it.
BELT, SIDE_TOP, FRAME = 0.43, 0.86, 0.02
FRONT_GLASS = ((0.30, 0.575), (-0.1, 0.809))
B_POST = -0.672
# On the side: the repeater on the front wing (amber) and the slatted vent ahead of the rear wheel (black).
REPEATER = ((0.69, 0.77), (0.168, 0.216))
SIDE_VENT = ((-0.99, -0.78), (-0.012, 0.046))
# The wheel arches: inside this radius round the axle and inside |x| the arch's insides are black.
ARCH_R, ARCH_X = 0.345, 0.84
# Panels: the doors between the seam at their front (z) and the one at their rear (a line, (z, y) pairs) above the
# sill; the bumpers (z ahead of / behind which, y below which); the boot lid behind the rear screen's base, above
# the lamps and between the wing's end plates.
DOOR_FRONT, DOOR_REAR, SILL_Y = 0.587, ((-0.6155, -0.2), (-0.65, 0.4)), -0.256
BUMPER_FRONT = (1.43, 0.079)
BUMPER_REAR = (-1.78, 0.078)
BOOT = (-1.89, 0.33, 0.62)
# The wing on the boot lid, in the body colour: the blade and its feet behind WING_Z, the end plates from PLATE_Z
# beyond |x| = PLATE_SIDE, all above WING_Y.
WING_Z, WING_Y, WING_PLATE_Z, WING_PLATE_X = -1.98, 0.56, -1.83, 0.60
# The mirrors: |x| beyond, and their y and z ranges.
MIRROR = (0.775, (0.42, 0.60), (0.18, 0.46))
# What is never seen is black, so it can be thinned hard: everything below UNDER, what faces down below UNDERSIDE
# (the floor, the bumpers' and sills' undersides; underbody.py hangs the car's works under it), and what lies
# inside the body within ARCH_INSIDE of a wheel's middle and |x| under ARCH_INNER (the wheel houses).
UNDER, UNDERSIDE = -0.37, -0.2
ARCH_INSIDE, ARCH_INNER = 0.435, 0.80


def ahead(c, line):
    """How far the point is ahead of the line through two (z, y) points, along its normal."""
    (z0, y0), (z1, y1) = line
    n = Vector((y0 - y1, z1 - z0)).normalized()
    if n.x < 0:
        n = -n
    return (c[2] - z0) * n.x + (c[1] - y0) * n.y


def in_arch(c):
    return abs(c[0]) < ARCH_X and any(Vector((c[2] - zw, c[1] - yw)).length < ARCH_R for zw, yw in WHEELS)


def unseen(c, n):
    return (n.y < -0.5 and c[1] < UNDERSIDE) or (
        abs(c[0]) < ARCH_INNER and any(Vector((c[2] - zw, c[1] - yw)).length < ARCH_INSIDE for zw, yw in WHEELS))


def in_oval(a, b, oval):
    """(a, b) inside the oval round (oval[0], oval[1]) with half axes oval[2], oval[3]."""
    return ((a - oval[0]) / oval[2]) ** 2 + ((b - oval[1]) / oval[3]) ** 2 < 1


def body_material(c, n):
    """The palette material of a body face from its centre and normal."""
    x, y, z = c
    ax = abs(x)
    if z > FRONT:
        if HEAD_Y[0] < y < HEAD_Y[1] and n.z > 0.2 and ax - HEAD_INNER[0] * y > HEAD_INNER[1] and ax < HEAD_X[0]:
            return 'lamp'
        if in_oval(x, y, GRILLE):
            return 'black'
    if z > CORNER_Z and HEAD_Y[0] < y < HEAD_Y[1] and HEAD_X[0] <= ax and (ax < HEAD_X[1] or n.z < 0.5):
        return 'lamp'
    if z > INTAKE_Z:
        if INTAKE_Y[0] < y < INTAKE_Y[1] and INTAKE_BAR < ax < INTAKE_SIDE[0] + INTAKE_SIDE[1] * y:
            return 'black'
    if y > 0.3 and BONNET_VENT[0][0] < ax < BONNET_VENT[0][1] and BONNET_VENT[1][0] < z < BONNET_VENT[1][1]:
        return 'black'
    if y > SCOOP_Y and ax < SCOOP_X and SCOOP_Z[0] < z < SCOOP_Z[1] and n.z > 0.5:
        return 'black'
    if z < REAR:
        if n.z < -0.3 and PLATE_Y[0] < y < PLATE_Y[1] and ax < PLATE_X:
            return 'plate'
        if TAIL_Y[0] < y < TAIL_Y[1] and TAIL_X[0] < ax < TAIL_X[1]:
            return 'tail' if y > TAIL_SPLIT else 'white'
    if z < PIPE_Z and PIPE_Y[0] < y < PIPE_Y[1] and PIPE_X[0] < ax < PIPE_X[1]:
        return 'chrome'
    if y < UNDER or unseen(c, n):
        return 'black'
    if abs(n.x) > 0.4:
        if REPEATER[0][0] < z < REPEATER[0][1] and REPEATER[1][0] < y < REPEATER[1][1]:
            return 'amber'
        if SIDE_VENT[0][0] < z < SIDE_VENT[0][1] and SIDE_VENT[1][0] < y < SIDE_VENT[1][1]:
            return 'black'
    if in_arch(c):
        return 'black'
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

    def oval(o, mirror=True):
        # A 16-gon round (|x|, y) on a face across the car, its sides tangent to the oval.
        out = []
        for a in np.arange(16) * np.pi / 8:
            u, v = np.cos(a) / o[2], np.sin(a) / o[3]
            k = np.hypot(u, v)
            u, v = u / k, v / k
            d = u * o[0] + v * o[1] + 1 / k
            out += [((u, v, 0), d), ((-u, v, 0), d)] if mirror else [((u, v, 0), d)]
        return out

    def arch(zw, yw):
        # A 24-gon round the axle, so the arch's black edge follows the circle.
        return [((0, np.sin(a), np.cos(a)), yw * np.sin(a) + zw * np.cos(a) + ARCH_R) for a in np.arange(24) * np.pi / 12]

    front = lambda c: c[2] > INTAKE_Z - 0.05  # noqa: E731
    near = lambda c, o: in_oval(abs(c[0]), c[1], (o[0], o[1], 1.3 * o[2], 1.3 * o[3]))  # noqa: E731
    return [
        (lambda c: front(c) and c[1] > 0, [Y(v) for v in HEAD_Y] + X(*HEAD_X) + Xy(-HEAD_INNER[0], HEAD_INNER[1])),
        (lambda c: c[2] > CORNER_Z - 0.05 and abs(c[0]) > 0.6 and 0 < c[1] < 0.3, [Z(CORNER_Z)]),
        (lambda c: front(c) and near(c, GRILLE), oval(GRILLE, mirror=False)),
        (lambda c: front(c) and c[1] < 0, [Y(v) for v in INTAKE_Y] + X(INTAKE_BAR)
         + Xy(-INTAKE_SIDE[1], INTAKE_SIDE[0])),
        (lambda c: c[1] > 0.3 and 1.2 < c[2] < 1.6, X(*BONNET_VENT[0], SCOOP_X) + [Z(v) for v in (*BONNET_VENT[1], *SCOOP_Z)]),
        (lambda c: c[2] < REAR + 0.05 and c[1] > -0.15, [Y(v) for v in (*TAIL_Y, TAIL_SPLIT, *PLATE_Y)]
         + X(*TAIL_X, PLATE_X) + [Z(REAR)]),
        (lambda c: c[2] < PIPE_Z + 0.05 and c[1] < PIPE_Y[1] + 0.05, [Y(v) for v in PIPE_Y] + X(*PIPE_X) + [Z(PIPE_Z)]),
        (lambda c: abs(c[0]) > 0.6 and -0.1 < c[1] < 0.3, [Z(v) for v in (*REPEATER[0], *SIDE_VENT[0])]
         + [Y(v) for v in (*REPEATER[1], *SIDE_VENT[1])]),
        (lambda c: c[2] < WING_PLATE_Z + 0.1 and c[1] > WING_Y - 0.1, [Y(WING_Y), Z(WING_Z), Z(WING_PLATE_Z)]
         + X(WING_PLATE_X)),
        (lambda c: abs(c[0]) > 0.5 and c[1] < BELT + 0.05, [Z(DOOR_FRONT), Z(BUMPER_FRONT[0]), Z(BUMPER_REAR[0]),
                                                           Y(SILL_Y), line(DOOR_REAR)]),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.1, [Y(BUMPER_FRONT[1])]),
        (lambda c: c[2] < BUMPER_REAR[0] + 0.1, [Y(BUMPER_REAR[1])]),
        (lambda c: c[2] < BOOT[0] + 0.1 and c[1] > BOOT[1] - 0.1, [Y(BOOT[1]), Z(BOOT[0])] + X(BOOT[2])),
        *[(lambda c, zw=zw: abs(c[2] - zw) < ARCH_R + 0.1 and c[1] < 0.25, arch(zw, yw)) for zw, yw in WHEELS],
    ]


# --- Reading and preparing the model --------------------------------------------------------------


def load(path):
    bpy.ops.wm.open_mainfile(filepath=path)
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
    cuts add edges but leave the surface where it is. Only the faces on an edge are cut, those whose colour or part
    differs from a neighbour's: the mesh is dense, and a plane across a whole zone would split thousands of faces
    that no edge runs through."""
    bm = bmesh.new()
    bm.from_mesh(body.data)
    edge = bm.faces.layers.int.new('edge')  # a layer, since a cut face's halves must stay marked

    def key(f):
        c, n = face_info(f)
        m = 'black' if f.material_index == 1 else body_material(c, n)
        return m, next((name for name, test in PARTS if test(c, n, m)), 'body')

    keys = {f: key(f) for f in bm.faces}
    for f in bm.faces:
        f[edge] = any(keys[g] != keys[f] for e in f.edges for g in e.link_faces)
    for zone, planes in cuts():
        for n, d in planes:
            n = Vector(n)
            n, d = n.normalized(), d / n.length
            faces = [f for f in bm.faces if f[edge] and zone(to_car(f.calc_center_median()))]
            geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(n * d)), plane_no=to_blender(*n))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.faces.layers.int.remove(edge)
    bm.to_mesh(body.data)
    bm.free()


def colour_body(body):
    """Palette material per face; the faces base.py closed the arches with (the second material) are black."""
    old = [p.material_index for p in body.data.polygons]
    set_materials(body)
    body.data.polygons.foreach_set('material_index', [M['black'] if old[p.index] == 1 else M[body_material(*face_info(p))]
                                                      for p in body.data.polygons])


def colour_wheel(wheel):
    """Gold rim inside RIM_R on the outer face, the rest tyre."""
    zw, yw = WHEELS[0]
    set_materials(wheel)
    for p in wheel.data.polygons:
        x, y, z = to_car(p.center)
        p.material_index = M['gold' if Vector((z - zw, y - yw)).length < RIM_R and x > RIM_X - 0.12 else 'rubber']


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
    # No points without faces in either: a part's middle is taken from all its points (origin_to_centre).
    for mesh in (new, bm):
        bmesh.ops.delete(mesh, geom=[v for v in mesh.verts if not v.link_faces], context='VERTS')
    if not keep:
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


def lamp_unit(obj):
    """A lamp lifted 5 mm out of the body along its normal, so it shows over the black hole it leaves when it
    falls off."""
    normal = sum((p.normal * p.area for p in obj.data.polygons), Vector()).normalized()
    for v in obj.data.vertices:
        v.co += normal * 0.005
    return obj


def lamps(body):
    """The tail lamps as units of their own. The headlamps are laid in with the nose's patch (panels.py)."""
    groups = [
        ('taillight', lambda c, n, m: c[2] < REAR and m in ('tail', 'white')),
    ]
    units = []
    for name, test in groups:
        for s, side in ((1, 'L'), (-1, 'R')):
            t = lambda c, n, m, s=s, test=test: test(c, n, m) and c[0] * s > 0  # noqa: E731
            units.append(lamp_unit(extract(body, f'{name}_{side}', t, keep=True)))
            recolor(body, t, 'black')
    return units


def is_door(s):
    """The door on side s: the panel between its seams, and its glass and frame up to the top edge."""

    def test(c, n, m):
        x, y, z = c
        if x * s < 0.5 or abs(n.x) < 0.3 or not (SILL_Y < y < SIDE_TOP + FRAME and z < DOOR_FRONT):
            return False
        if y < BELT:
            return ahead(c, DOOR_REAR) > 0
        return z > B_POST and ahead(c, FRONT_GLASS) < FRAME

    return test


# The parts cut out of the body, in the order they are taken: the loose ones (mirrors, the wing on the boot lid and
# the right exhaust pipe; the left one stays on the bumper), then the panels, which dent on their own in the game
# (doors, bumpers, boot lid).
LOOSE = [
    *[(f'mirror_{side}', lambda c, n, m, s=s: c[0] * s > MIRROR[0] and MIRROR[1][0] < c[1] < MIRROR[1][1]
       and MIRROR[2][0] < c[2] < MIRROR[2][1]) for s, side in ((1, 'L'), (-1, 'R'))],
    ('wing', lambda c, n, m: c[1] > WING_Y and (c[2] < WING_Z or (c[2] < WING_PLATE_Z and abs(c[0]) > WING_PLATE_X))),
    ('exhaust', lambda c, n, m: m == 'chrome' and c[0] < 0),
]
PANELS = [
    *[(f'body_door_{side}', is_door(s)) for s, side in ((1, 'L'), (-1, 'R'))],
    ('body_bumper_front', lambda c, n, m: c[2] > BUMPER_FRONT[0] and c[1] < BUMPER_FRONT[1]),
    ('body_bumper_rear', lambda c, n, m: c[2] < BUMPER_REAR[0] and c[1] < BUMPER_REAR[1]),
    ('body_bootlid', lambda c, n, m: c[2] < BOOT[0] and c[1] > BOOT[1] and abs(c[0]) < BOOT[2]),
]
PARTS = LOOSE + PANELS


# --- The rest --------------------------------------------------------------------------------------


def origin_to_centre(obj):
    """Origin in the middle of the part, so the game knows which side a lamp is on and where a loose part falls from."""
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
    wheel.name = 'wheel'
    colour_wheel(wheel)
    cut(body)
    colour_body(body)
    loose = lamps(body) + [extract(body, name, test) for name, test in LOOSE]
    shell = [body, *[extract(body, name, test) for name, test in PANELS]]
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'soraTurbo.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')


main()
