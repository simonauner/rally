"""
Turns the Volpe 2.0 Turbo 16V's model (an AI-generated mesh from Meshy, a .blend or .glb with a textured 'body' and
four textured wheels) into the game's format, and saves volpeTurbo.blend next to this script.

    blender -b --factory-startup -P blender/volpeTurbo/convert.py -- <model.blend|model.glb>

The mesh is used as it is: it is not smoothed, thinned, mirrored, scaled or moved (it is already in the game's
frame: Blender X = x, Y = -z, Z = y, ground at y = -0.519), and the physics in src/physics/params.ts follow its
measurements. Only its look changes: the game draws cars in flat palette colours, so the textures are dropped and
the colour fields (glass, window frames, lamps, plates, grille) are bounded by planes measured on the texture, which
the mesh is cut along; everything else, the livery and its trademarks included, is plain paint. The roof aerial is
left off. The source is not in the repo, because its textures carry real trademarks and a real number plate.

The source's rear wheels are 7 % larger than its front ones; the game copies the front wheel to all four corners.

Parts, as the game expects them (src/render/carMesh.ts): the shell split into body, four doors, bumpers and
tailgate, which dent separately; the lamps and the front plate copied out as units of their own; the mirrors as
loose parts; and the left front wheel as 'wheel', which the game copies to the other corners. The roof spoiler is
moulded into the roof and stays on the body.

After that the .blend file is the source: edit it in Blender and run blender/export.py.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))

GROUND = -0.519
# The wheel centres (z, y) front and rear, as in the mesh, and the half tracks, as in params.ts: 5 cm narrower than
# the mesh's (0.741 and 0.752), so the tyres sit under the flares. The reference wheels are the front one, standing
# on the ground as the game puts it.
WHEELS = [(1.066, -0.219), (-1.414, -0.219)]
TRACK = [0.69, 0.70]

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.05, 0.36, 0.55)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('dark', (0.23, 0.23, 0.23)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
    ('amber', (0.91, 0.56, 0.16)),
    ('tail', (0.63, 0.09, 0.09)),
    ('reverse', (0.95, 0.95, 0.95)),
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

# Front: four round headlamps (|x| of the centres, y, radius of the octagons) in a black housing, the grille between
# them in a chrome frame (outer and inner half width and y range). In the bumper the plate, black vents with the
# blinkers outermost (they wrap around the corner), square fog lamps in black frames, and a black lip at the bottom.
HEADS, HEAD_Y, HEAD_R = (0.45, 0.588), 0.077, 0.062
HOUSING_X, HOUSING_Y = (0.37, 0.66), (0.0, 0.16)
GRILLE_X, GRILLE_Y = (0.345, 0.365), ((0.012, 0.142), (-0.005, 0.16))
VENT_Y, VENT_X, BLINK_X, BLINK_Z = (-0.135, -0.06), 0.37, (0.585, 0.705), 1.76
FRONT_PLATE_Y, FRONT_PLATE_X = (-0.17, -0.065), 0.30
FOG_X, FOG_Y, FOG_FRAME = (0.445, 0.54), (-0.27, -0.21), ((0.415, 0.55), (-0.28, -0.2))
LIP_Y = -0.33
# Rear: tail lamps at the corners (red, with an amber band) that wrap a little around the sides; two small lamps on the
# tailgate (reversing light over red); the plate in the bumper; black vents and a black valance under it.
TAIL_X, TAIL_Y, TAIL_AMBER, TAIL_Z = (0.635, 0.66), (0.105, 0.36), (0.233, 0.328), -1.93
SMALL_X, SMALL_Y = (0.40, 0.505), (0.235, 0.295, 0.335)
PLATE_Y, PLATE_X = (-0.035, 0.045), 0.23
REAR_VENT_X, REAR_VENT_Y, VALANCE_Y = (0.36, 0.66), (-0.21, -0.10), -0.27
# The cabin: the side glass between the belt and the top edge, behind the front door glass's front edge and below its
# top edge ((z, y) lines; the glass is convex at them), and ahead of the rear quarter light's rear edge. A black B-post,
# a black divider between the rear door glass and the quarter light, and black frames around the glass up to FRAME_TOP
# and FRAME ahead of / behind the glass's front and rear edges. The windscreen and rear screen between their base and
# top, narrowing upwards (|x| + k y < d).
BELT, SIDE_TOP, FRAME_TOP, FRAME = 0.37, 0.725, 0.752, (0.07, 0.06)
A_LINES = [((0.40, 0.37), (0.30, 0.51)), ((0.30, 0.51), (0.12, 0.665))]
TOP_LINE = ((-0.30, 0.725), (0.12, 0.665))
C_LINE = ((-1.285, 0.40), (-1.075, 0.665))
B_POST = (-0.50, -0.37)
DIVIDER = (-1.065, -1.02)
SCREEN_Y, SCREEN_SIDE = (0.415, 0.75), (0.5, 0.845)
BACKLIGHT_Y, BACKLIGHT_SIDE = (0.455, 0.745), (0.5, 0.83)
# Panels: door seams below the belt (z: front door's front edge, between the doors, rear door's rear edge), the sill,
# the bumpers (z ahead of / behind which, y below which) and the tailgate (z behind which, y above which, half width).
DOOR_SEAMS = (0.55, -0.44, -1.10)
SILL_Y = -0.27
BUMPER_FRONT = (1.45, -0.03)
BUMPER_REAR = (-1.80, 0.08)
DECK = (-1.5, 0.08, 0.625)
# The mirrors: |x| beyond, y range, z range.
MIRROR = (0.765, (0.29, 0.46), (0.36, 0.52))
# The roof aerial, left off: |x| within, z range, and its foot above the roof (y = a + k z).
AERIAL = (0.045, (-0.32, 0.12), (0.79, -0.1))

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
    return any(all((abs(c[0]) - hx) * d.x + (c[1] - HEAD_Y) * d.y < HEAD_R for d in OCTAGON) for hx in HEADS)


def side_glass(c):
    return (BELT < c[1] < SIDE_TOP and all(ahead(c, l) < 0 for l in A_LINES) and ahead(c, TOP_LINE) < 0
            and ahead(c, C_LINE) > 0)


def frame(c):
    """The black frames around the side glass, and the posts between the panes."""
    return (BELT < c[1] < FRAME_TOP and all(ahead(c, l) < FRAME[0] for l in A_LINES) and ahead(c, TOP_LINE) < 0.03
            and ahead(c, C_LINE) > -FRAME[1])


def front_material(c, n):
    x, y, z = c
    ax = abs(x)
    if in_head(c):
        return 'lamp'
    if HOUSING_X[0] < ax < HOUSING_X[1] and HOUSING_Y[0] < y < HOUSING_Y[1]:
        return 'black'
    if ax < GRILLE_X[1] and GRILLE_Y[1][0] < y < GRILLE_Y[1][1]:
        return 'black' if ax < GRILLE_X[0] and GRILLE_Y[0][0] < y < GRILLE_Y[0][1] else 'chrome'
    if VENT_Y[0] < y < VENT_Y[1] and z > BLINK_Z:
        if BLINK_X[0] < ax:
            return 'amber'
        if VENT_X < ax:
            return 'black'
    if ax < FRONT_PLATE_X and FRONT_PLATE_Y[0] < y < FRONT_PLATE_Y[1]:
        return 'plate'
    if FOG_FRAME[0][0] < ax < FOG_FRAME[0][1] and FOG_FRAME[1][0] < y < FOG_FRAME[1][1]:
        return 'lamp' if FOG_X[0] < ax < FOG_X[1] and FOG_Y[0] < y < FOG_Y[1] else 'black'
    if y < LIP_Y:
        return 'black'
    return None


def rear_material(c, n):
    x, y, z = c
    ax = abs(x)
    if TAIL_X[0] < ax and TAIL_Y[0] < y < TAIL_Y[1] and z < TAIL_Z:
        return 'amber' if TAIL_X[1] < ax and TAIL_AMBER[0] < y < TAIL_AMBER[1] else 'tail'
    if n.z > -0.3:
        return None
    if SMALL_X[0] < ax < SMALL_X[1] and SMALL_Y[0] < y < SMALL_Y[2]:
        return 'tail' if y < SMALL_Y[1] else 'reverse'
    if ax < PLATE_X and PLATE_Y[0] < y < PLATE_Y[1]:
        return 'plate'
    if REAR_VENT_X[0] < ax < REAR_VENT_X[1] and REAR_VENT_Y[0] < y < REAR_VENT_Y[1]:
        return 'black'
    if y < VALANCE_Y:
        return 'black'
    return None


def body_material(c, n):
    """The palette material of a body face from its centre and normal."""
    x, y, z = c
    ax = abs(x)
    m = front_material(c, n) if z > 1.55 else rear_material(c, n) if z < -1.85 else None
    if m:
        return m
    if abs(n.x) > 0.5 and frame(c) and -1.5 < z < 0.6:
        if side_glass(c) and not (B_POST[0] < z < B_POST[1] or DIVIDER[0] < z < DIVIDER[1]):
            return 'glass'
        return 'black'
    if n.z > 0.1 and 0.1 < z < 0.85 and SCREEN_Y[0] < y < SCREEN_Y[1] and ax + SCREEN_SIDE[0] * y < SCREEN_SIDE[1]:
        return 'glass'
    if n.z < 0.05 and -2.0 < z < -1.4 and BACKLIGHT_Y[0] < y < BACKLIGHT_Y[1] and ax + BACKLIGHT_SIDE[0] * y < BACKLIGHT_SIDE[1]:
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

    heads = [p for hx in HEADS for d in OCTAGON for p in (((d.x, d.y, 0), hx * d.x + HEAD_Y * d.y + HEAD_R),
                                                            ((-d.x, d.y, 0), hx * d.x + HEAD_Y * d.y + HEAD_R))]
    return [
        (lambda c: c[2] > 1.55, [Y(v) for v in (*HOUSING_Y, *GRILLE_Y[0], *GRILLE_Y[1], *VENT_Y, *FRONT_PLATE_Y, *FOG_Y,
                                                 *FOG_FRAME[1], LIP_Y, BUMPER_FRONT[1])]
         + X(*HOUSING_X, *GRILLE_X, VENT_X, *BLINK_X, FRONT_PLATE_X, *FOG_X, *FOG_FRAME[0]) + [Z(BLINK_Z)]),
        (lambda c: c[2] > 1.55 and HOUSING_Y[0] - 0.02 < c[1] < HOUSING_Y[1] + 0.02, heads),
        (lambda c: c[2] < -1.85, [Y(v) for v in (*TAIL_Y, *TAIL_AMBER, *SMALL_Y, *PLATE_Y, *REAR_VENT_Y, VALANCE_Y, BUMPER_REAR[1])]
         + X(*TAIL_X, *SMALL_X, PLATE_X, *REAR_VENT_X) + [Z(TAIL_Z)]),
        (lambda c: c[1] > 0.3 and -2.05 < c[2] < 0.9, [Y(v) for v in (BELT, SIDE_TOP, FRAME_TOP, *SCREEN_Y, *BACKLIGHT_Y)]
         + [Z(v) for v in (*B_POST, *DIVIDER)] + [line(l) for l in (*A_LINES, TOP_LINE, C_LINE)]
         + [line(l, FRAME[0]) for l in A_LINES] + [line(TOP_LINE, 0.03), line(C_LINE, -FRAME[1])]
         + Xy(*SCREEN_SIDE) + Xy(*BACKLIGHT_SIDE)),
        (lambda c: abs(c[0]) > 0.5, [Z(v) for v in (*DOOR_SEAMS, BUMPER_FRONT[0], BUMPER_REAR[0])] + [Y(SILL_Y)]),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.1, [Y(BUMPER_FRONT[1])]),
        (lambda c: c[2] < BUMPER_REAR[0] + 0.1, [Y(BUMPER_REAR[1])]),
        (lambda c: c[2] < DECK[0] + 0.05 and c[1] > DECK[1] - 0.05, X(DECK[2]) + [Y(DECK[1]), Z(DECK[0])]),
        (lambda c: abs(c[0]) > 0.7 and 0.2 < c[1] < 0.55 and 0.25 < c[2] < 0.65,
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


def remove_aerial(obj):
    """Deletes the roof aerial and closes the small hole at its foot."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    above = lambda c, m=0.0: c[1] > AERIAL[2][0] + AERIAL[2][1] * c[2] - m  # noqa: E731
    inside = lambda c: abs(c[0]) < AERIAL[0] and AERIAL[1][0] < c[2] < AERIAL[1][1] and above(c)  # noqa: E731
    gone = [f for f in bm.faces if inside(to_car(f.calc_center_median()))]
    if not gone:
        raise RuntimeError('no aerial')
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    near = lambda c: abs(c[0]) < AERIAL[0] + 0.03 and AERIAL[1][0] - 0.03 < c[2] < AERIAL[1][1] + 0.03 and above(c, 0.03)  # noqa: E731
    edges = [e for e in bm.edges if e.is_boundary and all(near(to_car(v.co)) for v in e.verts)]
    new = bmesh.ops.holes_fill(bm, edges=edges, sides=0)['faces']
    bmesh.ops.triangulate(bm, faces=new, quad_method='BEAUTY', ngon_method='BEAUTY')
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
    sampling is safe here, unlike on the body)."""
    img = base_colour(wheel.data.materials[0])
    h, w = img.shape[:2]
    uv = wheel.data.uv_layers.active.data
    mats = []
    for p in wheel.data.polygons:
        u, v = sum((uv[i].uv for i in p.loop_indices), Vector((0, 0))) / p.loop_total
        mats.append('white' if img[int(v % 1 * (h - 1)), int(u % 1 * (w - 1))].mean() > 0.5 else 'rubber')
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
    """Headlamps, blinkers, fog lamps, tail lamps, the small lamps on the tailgate and the front plate as units of
    their own."""
    front = lambda c: c[2] > 1.55  # noqa: E731
    rear = lambda c: c[2] < -1.85  # noqa: E731
    groups = [
        ('headlight', lambda c, n, m: front(c) and m == 'lamp' and c[1] > HOUSING_Y[0] - 0.01),
        ('blinker', lambda c, n, m: front(c) and m == 'amber'),
        ('foglight', lambda c, n, m: front(c) and m == 'lamp' and c[1] < FOG_Y[1] + 0.01),
        ('taillight', lambda c, n, m: rear(c) and m in ('tail', 'amber') and abs(c[0]) > TAIL_X[0] - 0.01),
        ('reverse', lambda c, n, m: rear(c) and m in ('tail', 'reverse') and abs(c[0]) < SMALL_X[1] + 0.01),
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


def is_door(s, front):
    """A door on side s: the panel between its seams, and its glass and frame up to the top edge."""
    z0, z1 = (DOOR_SEAMS[1], DOOR_SEAMS[0]) if front else (DOOR_SEAMS[2], DOOR_SEAMS[1])

    def test(c, n, m):
        x, y, z = c
        if x * s < 0.55 or abs(n.x) < 0.35 or not (SILL_Y < y < FRAME_TOP):
            return False
        if y < BELT:
            return z0 < z < z1
        return frame(c) and (z > DOOR_SEAMS[1] if front else z < DOOR_SEAMS[1])

    return test


def panels(body):
    """Doors, bumpers and tailgate as parts of their own; in the game each part dents on its own."""
    parts = [extract(body, f'body_door_{pos}_{side}', is_door(s, pos == 'front'))
             for pos in ('front', 'rear') for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'body_bumper_front', lambda c, n, m: c[2] > BUMPER_FRONT[0] and c[1] < BUMPER_FRONT[1]))
    parts.append(extract(body, 'body_bumper_rear', lambda c, n, m: c[2] < BUMPER_REAR[0] and c[1] < BUMPER_REAR[1]))
    parts.append(extract(body, 'body_bootlid', lambda c, n, m: c[2] < DECK[0] and c[1] > DECK[1] and abs(c[0]) < DECK[2]))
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
    remove_aerial(body)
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'volpeTurbo.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')


main()
