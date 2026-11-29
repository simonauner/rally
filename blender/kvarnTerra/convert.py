"""
Turns the Kvarn Terra 2.0T AWD's model (an AI-generated mesh from Meshy, a .blend or .glb with a textured 'body' and
four textured wheels) into the game's format, and saves kvarnTerra.blend next to this script.

    blender -b --factory-startup -P blender/kvarnTerra/convert.py -- <model.blend|model.glb>

The mesh is used as it is: it is not smoothed, thinned, mirrored or scaled. It is only moved (SHIFT) from its own
frame (ground at 0, origin midway between the bumpers) to the game's (origin at the centre of gravity, ground at
y = -0.678, Blender X = x, Y = -z, Z = y), and the physics in src/physics/params.ts follow its measurements. Only its
look changes: the game draws cars in flat palette colours, so the textures are dropped and the colour fields (glass,
lamps, plates, grille) are bounded by planes measured on the texture, which the mesh is cut along; everything else,
the badges and their trademarks included, is plain paint. The source is not in the repo, because its textures carry
real trademarks and real number plates.

Parts, as the game expects them (src/render/carMesh.ts): the shell split into body, doors, bumpers and tailgate,
which dent separately; the lamps copied out as units of their own; the mirrors and the front plate as loose parts;
and the left front wheel as 'wheel', which the game copies to the other corners. The model has no visible exhaust
pipe, so the game draws one under the car.

Then run blender/slivers.py and front.py (the front's grille, vents and intake recessed); after that the .blend file
is the source: edit it in Blender and run blender/export.py.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))

# From the model's frame to the car's: the centre of gravity 0.678 m up and 1.347 m behind the front axle.
SHIFT = Vector((0, -0.058, -0.68))
GROUND = -0.678
# The wheel centres (z, y) front and rear and the half tracks, as in the mesh and in params.ts.
WHEELS = [(1.347, -0.293), (-1.518, -0.293)]
TRACK = [0.832, 0.832]
RIM_R = 0.29

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.23, 0.29, 0.25)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('dark', (0.23, 0.23, 0.23)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
    ('tail', (0.63, 0.09, 0.09)),
    ('reverse', (0.85, 0.83, 0.8)),
    ('plate', (0.93, 0.93, 0.92)),
    ('rubber', (0.14, 0.14, 0.14)),
]
M = {name: i for i, (name, _) in enumerate(MATERIALS)}


def to_blender(x, y, z):
    return Vector((x, -z, y))


def to_car(v):
    return v.x, v.z, -v.y


# --- Colour fields on the mesh (car coordinates: x left, y up, z forward) -------------------------

# Front: slim headlamps that are tall at the outer corner and taper to a point inwards (|x| from HEAD_X, between a
# lower and an upper line in |x|: y + k |x| = d), wrapping round the corner (outside HEAD_SIDE_X, behind z HEAD_SIDE_Z,
# above HEAD_SIDE_Y and below y + k z = d). Between them the grille; in the bumper the plate and black vents at the corners (between
# VENT_X, below VENT_TOP and above a bottom edge that falls outwards: y + k |x| > d). Under the plate a black intake
# that widens downwards (|x| + k y < d), edged by chrome trim: an arm up each of its sides that turns out along the
# bumper under the vents (between ARM_Y, out to ARM_X), and the black lip under it all.
HEAD_X = (0.53, 0.93)
HEAD_LOW, HEAD_HIGH = (0.114, 0.2554), (-0.235, 0.0835)
HEAD_SIDE_X, HEAD_SIDE_Z, HEAD_SIDE_Y, HEAD_SIDE = 0.8, 1.7, 0.155, (0.19, 0.61)
GRILLE_X, GRILLE_Y = 0.52, (-0.01, 0.25)
FRONT_PLATE_Y, FRONT_PLATE_X = (-0.19, -0.07), 0.27
VENT_X, VENT_TOP, VENT_BOTTOM = (0.665, 0.865), 0.04, (0.61, 0.3297)
INTAKE_TOP, INTAKE, ARM = -0.135, (0.923, 0.27), 0.295
ARM_Y, ARM_X = (-0.29, -0.27), 0.85
LIP_Y = -0.33
# Rear: tail lamps as a thin strip up the pillar beside the rear screen (between TAIL_STRIP_X) that bends out
# (|x| + k y between d0 and d1) into a block at the corner, a smoked lens with a red edge, wrapping round the corner
# (behind TAIL_SIDE_Z), with a red foot running in under the tailgate's shoulder to TAIL_FOOT_X.
TAIL_STRIP_X, TAIL_STRIP_Y, TAIL_BEND = (0.635, 0.685), (0.6, 0.84), (1.357, 1.445, 1.505)
TAIL_STRIP_BACK, TAIL_BEND_Z = (-1.583, -3.1), -1.97
TAIL_BLOCK_X, TAIL_BLOCK_Y = (0.7, 0.87), (0.37, 0.47)
TAIL_LENS_X, TAIL_LENS_Y = (0.715, 0.855), (0.385, 0.455)
TAIL_FOOT_X, TAIL_FOOT_Y = 0.5, (0.37, 0.39)
TAIL_SIDE_Z = -2.1
PLATE_Y, PLATE_X = (0.23, 0.343), 0.267
# The plate between the lamps; on the bumper red reflectors, and lower down dark fields at the corners framed by
# chrome trim (along their bottom, up their slanted inner side, |x| + k y between d0 and d1, and across the top of the
# dark band between them), with the black lip under it all.
REFLECTOR_Y, REFLECTOR_X = (-0.035, -0.02), (0.52, 0.82)
FIELD_Y, FIELD_X = (-0.25, -0.115), 0.8
TRIM, TRIM_TOP, TRIM_BOTTOM = (0.74, 0.334, 0.357), (-0.145, -0.13), (-0.265, -0.25)
DIFFUSER_X = 0.84
# The cabin's side glass between the belt and the top edge, both curved, so polygons of (z, y) points (the glass is
# convex at both). Black B-pillar between its slanted front edge (z + k y = d) and BPILLAR_REAR, and a slanted black
# C-pillar band between the rear door's quarterlight and the quarter glass (d0 < z + k y < d1).
BELT_LINE = [(0.64, 0.505), (-1.25, 0.58), (-1.72, 0.65)]
TOP_LINE = [(0.64, 0.505), (0.5, 0.61), (0.25, 0.742), (0.0, 0.857), (-0.25, 0.912), (-0.5, 0.925), (-1.0, 0.92),
            (-1.45, 0.9), (-1.72, 0.65)]
BPILLAR, BPILLAR_REAR = (0.174, -0.213), -0.47
CPILLAR = (-0.624, -1.743, -1.6176)
# The windscreen and rear screen between their base and top, narrowing upwards (|x| + k y < d), the rear screen in a
# black surround.
SCREEN_Y, SCREEN_SIDE = (0.54, 0.925), (0.47, 0.99)
BACKLIGHT_Y, BACKLIGHT_SIDE = (0.6, 0.82), (0.3, 0.75)
SURROUND_Y, SURROUND_X = (0.575, 0.85), 0.63
# Roof rails over the roof's sides.
RAIL_Y, RAIL_X = 0.98, (0.45, 0.75)
# Mirrors: the black caps out at the side.
MIRROR_X, MIRROR_Y, MIRROR_Z = 0.9, (0.45, 0.75), (0.2, 0.65)
# Panels: door seams below the belt (z), the sill, the bumpers (z ahead of / behind which, y below which) and the
# tailgate (z behind which, y up to its top, half width above and below TAILGATE_STEP_Y).
DOOR_SEAMS = (0.75, -0.3125, -1.3)
SILL_Y = -0.3
BUMPER_FRONT = (1.75, 0.13)
BUMPER_REAR = (-2.1, 0.07)
TAILGATE = (-1.95, 0.93, 0.62, 0.78)
TAILGATE_STEP_Y = 0.26  # the tailgate is narrower above


def line_y(line, z):
    """The height of the line through two (z, y) points at z."""
    (z0, y0), (z1, y1) = line
    return y0 + (y1 - y0) * (z - z0) / (z1 - z0)


def segments(points):
    return list(zip(points, points[1:]))


def in_dlo(c):
    """Inside the side windows' opening: above every belt segment and below every top segment."""
    return all(c[1] > line_y(l, c[2]) for l in segments(BELT_LINE)) and all(c[1] < line_y(l, c[2]) for l in segments(TOP_LINE))


def belt(z):
    return max(line_y(l, z) for l in segments(BELT_LINE))


def headlamp(c, n):
    x, y, z = c
    ax = abs(x)
    if z < 1.6 or ax < HEAD_X[0]:
        return False
    if n.z > abs(n.x):
        return ax < HEAD_X[1] and y + HEAD_LOW[0] * ax > HEAD_LOW[1] and y + HEAD_HIGH[0] * ax < HEAD_HIGH[1]
    return ax > HEAD_SIDE_X and z > HEAD_SIDE_Z and y > HEAD_SIDE_Y and y + HEAD_SIDE[0] * z < HEAD_SIDE[1]


def tail_lamp(c):
    """The tail lamp's colour at c, or None: the strip up the pillar and its bend (on the pillar's back, not its side:
    behind z + k y = d and TAIL_BEND_Z), the block and the foot."""
    x, y, z = c
    ax = abs(x)
    if z + TAIL_STRIP_BACK[0] * y < TAIL_STRIP_BACK[1] and TAIL_STRIP_Y[0] < y < TAIL_STRIP_Y[1] and TAIL_STRIP_X[0] < ax < TAIL_STRIP_X[1]:
        return 'tail'
    if z < TAIL_BEND_Z and TAIL_BLOCK_Y[1] < y < TAIL_STRIP_Y[0] and TAIL_BEND[1] < ax + TAIL_BEND[0] * y < TAIL_BEND[2]:
        return 'tail'
    if TAIL_BLOCK_Y[0] < y < TAIL_BLOCK_Y[1] and ax > TAIL_BLOCK_X[0] and (ax < TAIL_BLOCK_X[1] or z < TAIL_SIDE_Z):
        lens = TAIL_LENS_Y[0] < y < TAIL_LENS_Y[1] and TAIL_LENS_X[0] < ax < TAIL_LENS_X[1]
        return 'dark' if lens else 'tail'
    if TAIL_FOOT_Y[0] < y < TAIL_FOOT_Y[1] and TAIL_FOOT_X < ax < TAIL_BLOCK_X[0] and z < -1.9:
        return 'tail'
    return None


def body_material(c, n):
    """The palette material of a body face from its centre and normal."""
    x, y, z = c
    ax = abs(x)
    if headlamp(c, n):
        return 'lamp'
    if z > 1.85 and n.z > 0.3:
        if FRONT_PLATE_Y[0] < y < FRONT_PLATE_Y[1] and ax < FRONT_PLATE_X:
            return 'plate'
        if GRILLE_Y[0] < y < GRILLE_Y[1] and ax < GRILLE_X:
            return 'black'
        if VENT_X[0] < ax < VENT_X[1] and y < VENT_TOP and y + VENT_BOTTOM[0] * ax > VENT_BOTTOM[1]:
            return 'black'
        side = ax + INTAKE[0] * y  # across the intake's slanted sides
        if ARM_Y[0] < y < INTAKE_TOP and side > INTAKE[1] and (side < ARM or (y < ARM_Y[1] and ax < ARM_X)):
            return 'chrome'
        if LIP_Y < y < INTAKE_TOP and side < INTAKE[1]:
            return 'black'
        if y < LIP_Y:
            return 'black'
    if ax > MIRROR_X and MIRROR_Y[0] < y < MIRROR_Y[1] and MIRROR_Z[0] < z < MIRROR_Z[1]:
        return 'black'
    if z < -1.9 and n.z < -0.3:
        if PLATE_Y[0] < y < PLATE_Y[1] and ax < PLATE_X:
            return 'plate'
        if BACKLIGHT_Y[0] < y < BACKLIGHT_Y[1] and ax + BACKLIGHT_SIDE[0] * y < BACKLIGHT_SIDE[1]:
            return 'glass'
        if SURROUND_Y[0] < y < SURROUND_Y[1] and ax < SURROUND_X:
            return 'black'
        if REFLECTOR_Y[0] < y < REFLECTOR_Y[1] and REFLECTOR_X[0] < ax < REFLECTOR_X[1]:
            return 'tail'
        if y < TRIM_BOTTOM[0] and ax < DIFFUSER_X:
            return 'black'
        if y < FIELD_Y[1] and ax < FIELD_X:
            side = ax + TRIM[0] * y
            if side < TRIM[1]:  # the band between the fields
                if y < TRIM_TOP[0]:
                    return 'dark'
                if y < TRIM_TOP[1]:
                    return 'chrome'
            elif side < TRIM[2] or y < TRIM_BOTTOM[1]:
                return 'chrome'
            else:
                return 'black'
    if z < -1.5 and n.z < 0.2:
        lamp = tail_lamp(c)
        if lamp:
            return lamp
    if abs(n.x) > 0.5 and in_dlo(c):
        if BPILLAR_REAR < z < BPILLAR[1] - BPILLAR[0] * y:
            return 'black'
        if CPILLAR[1] < z + CPILLAR[0] * y < CPILLAR[2]:
            return 'black'
        return 'glass'
    if n.z > 0.2 and abs(n.x) < 0.6 and -0.3 < z < 1.0 and SCREEN_Y[0] < y < SCREEN_Y[1] and ax + SCREEN_SIDE[0] * y < SCREEN_SIDE[1]:
        return 'glass'
    if y > RAIL_Y and RAIL_X[0] < ax < RAIL_X[1]:
        return 'dark'
    return 'paint'


def cuts():
    """The zones and the planes (normal, d in car coordinates) the faces in them are cut along."""
    Z = lambda z: ((0, 0, 1), z)  # noqa: E731
    Y = lambda y: ((0, 1, 0), y)  # noqa: E731
    X = lambda *xs: [p for x in xs for p in (((1, 0, 0), x), ((-1, 0, 0), x))]  # noqa: E731
    Xy = lambda k, d: [((1, k, 0), d), ((-1, k, 0), d)]  # noqa: E731  # |x| + k y = d
    Yx = lambda k, d: [((k, 1, 0), d), ((-k, 1, 0), d)]  # noqa: E731  # y + k |x| = d

    def line(l):
        (z0, y0), (z1, y1) = l
        n = Vector((0, z1 - z0, y0 - y1)).normalized()
        return n, n.dot(Vector((0, y0, z0)))

    return [
        (lambda c: c[2] > 1.6, [Y(v) for v in (*GRILLE_Y, *FRONT_PLATE_Y, VENT_TOP, INTAKE_TOP, *ARM_Y, LIP_Y, BUMPER_FRONT[1],
                                               HEAD_SIDE_Y)]
         + X(*HEAD_X, HEAD_SIDE_X, GRILLE_X, FRONT_PLATE_X, *VENT_X, ARM_X) + Yx(*HEAD_LOW) + Yx(*HEAD_HIGH) + Yx(*VENT_BOTTOM)
         + Xy(*INTAKE) + Xy(INTAKE[0], ARM)
         + [Z(HEAD_SIDE_Z), ((0, 1, HEAD_SIDE[0]), HEAD_SIDE[1])]),
        (lambda c: c[1] > 0.4 and -1.9 < c[2] < 0.8, [line(l) for l in segments(BELT_LINE) + segments(TOP_LINE)]
         + [((0, BPILLAR[0], 1), BPILLAR[1]), Z(BPILLAR_REAR), ((0, CPILLAR[0], 1), CPILLAR[1]), ((0, CPILLAR[0], 1), CPILLAR[2])]),
        (lambda c: c[1] > 0.45 and -0.4 < c[2] < 1.1, [Y(v) for v in SCREEN_Y] + Xy(*SCREEN_SIDE)),
        (lambda c: abs(c[0]) > 0.8 and 0.15 < c[2] < 0.7, X(MIRROR_X) + [Y(v) for v in MIRROR_Y]),
        (lambda c: c[2] < -1.85, [Y(v) for v in (*TAIL_BLOCK_Y, *TAIL_LENS_Y, *TAIL_FOOT_Y, *PLATE_Y, *BACKLIGHT_Y,
                                                  *SURROUND_Y, *REFLECTOR_Y, FIELD_Y[1], *TRIM_TOP, *TRIM_BOTTOM,
                                                  BUMPER_REAR[1], TAILGATE[1])]
         + X(*TAIL_BLOCK_X, *TAIL_LENS_X, TAIL_FOOT_X, PLATE_X, SURROUND_X, *REFLECTOR_X, FIELD_X, DIFFUSER_X, TAILGATE[2],
             TAILGATE[3]) + Xy(*BACKLIGHT_SIDE) + Xy(TRIM[0], TRIM[1]) + Xy(TRIM[0], TRIM[2]) + [Z(TAIL_SIDE_Z)]),
        (lambda c: c[2] < -1.5 and c[1] > 0.4 and abs(c[0]) > 0.55, [Y(v) for v in TAIL_STRIP_Y] + X(*TAIL_STRIP_X)
         + Xy(TAIL_BEND[0], TAIL_BEND[1]) + Xy(TAIL_BEND[0], TAIL_BEND[2]) + [((0, TAIL_STRIP_BACK[0], 1), TAIL_STRIP_BACK[1]),
                                                                               Z(TAIL_BEND_Z)]),
        (lambda c: c[1] > 0.9, X(*RAIL_X) + [Y(RAIL_Y)]),
        (lambda c: abs(c[0]) > 0.5, [Z(v) for v in (*DOOR_SEAMS, BUMPER_FRONT[0], BUMPER_REAR[0])] + [Y(SILL_Y)]),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.1, [Y(BUMPER_FRONT[1])]),
        (lambda c: c[2] < TAILGATE[0] + 0.1, [Z(TAILGATE[0])]),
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
    """The two-tone alloy rim (bright faces chrome, the rest dark) inside RIM_R on the outside, the tyre rubber.
    Sampling the texture is safe here, unlike on the body: the rim's two tones are clearly different."""
    img = base_colour(wheel.data.materials[0])
    h, w = img.shape[:2]
    uv = wheel.data.uv_layers.active.data
    zc, yc = WHEELS[0]
    mats = []
    for p in wheel.data.polygons:
        _, y, z = to_car(p.center)
        rim = np.hypot(z - zc, y - yc) < RIM_R
        if p.material_index != 0:
            mats.append('black')
        elif not rim:
            mats.append('rubber')
        else:
            u, v = sum((uv[i].uv for i in p.loop_indices), Vector((0, 0))) / p.loop_total
            mats.append('chrome' if img[int(v % 1 * (h - 1)), int(u % 1 * (w - 1))].max() > 0.35 else 'dark')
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
    """Headlamps, tail lamps (with their reverse lenses) and the front plate as units of their own."""
    groups = [
        ('headlight', lambda c, n, m: c[2] > 1.6 and m == 'lamp'),
        ('taillight', lambda c, n, m: c[2] < -1.5 and c[1] > 0.3 and m in ('tail', 'dark') and tail_lamp(c)),
    ]
    units = []
    for name, test in groups:
        for s, side in ((1, 'L'), (-1, 'R')):
            t = lambda c, n, m, s=s, test=test: test(c, n, m) and c[0] * s > 0  # noqa: E731
            units.append(lamp_unit(extract(body, f'{name}_{side}', t, keep=True)))
            recolor(body, t, 'black')
    plate = lambda c, n, m: c[2] > 1.85 and m == 'plate'  # noqa: E731
    units.append(lamp_unit(extract(body, 'plate_front', plate, keep=True), 'plate'))
    recolor(body, plate, 'black')
    return units


def loose_parts(body):
    """The mirrors."""
    return [extract(body, f'mirror_{side}', lambda c, n, m, s=s: c[0] * s > MIRROR_X and MIRROR_Y[0] < c[1] < MIRROR_Y[1]
                    and MIRROR_Z[0] < c[2] < MIRROR_Z[1]) for s, side in ((1, 'L'), (-1, 'R'))]


def is_door(s, front, rear):
    """The door on side s between seams front and rear: the panel below the belt and the glass and pillar above it."""

    def test(c, n, m):
        x, y, z = c
        if x * s < 0.55 or abs(n.x) < 0.35 or not (SILL_Y < y and rear < z < front):
            return False
        return y < belt(z) or in_dlo(c)

    return test


def panels(body):
    """Doors, bumpers and tailgate as parts of their own; in the game each part dents on its own."""
    f, m, r = DOOR_SEAMS
    parts = [extract(body, f'body_door_{side}', is_door(s, f, m)) for s, side in ((1, 'L'), (-1, 'R'))]
    parts += [extract(body, f'body_door_rear_{side}', is_door(s, m, r)) for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'body_bumper_front', lambda c, n, m: c[2] > BUMPER_FRONT[0] and c[1] < BUMPER_FRONT[1]))
    parts.append(extract(body, 'body_bumper_rear', lambda c, n, m: c[2] < BUMPER_REAR[0] and c[1] < BUMPER_REAR[1]))
    parts.append(extract(body, 'body_tailgate', lambda c, n, m: c[2] < TAILGATE[0] and BUMPER_REAR[1] < c[1] < TAILGATE[1]
                         and abs(n.x) < 0.6 and abs(c[0]) < (TAILGATE[2] if c[1] > TAILGATE_STEP_Y else TAILGATE[3])))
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'kvarnTerra.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')


if __name__ == '__main__':  # front.py imports the measurements
    main()
