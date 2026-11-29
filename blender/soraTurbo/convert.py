"""
Turns the Sora 2.0 Turbo's model (an AI-generated mesh from Meshy, a .blend or .glb with a textured 'body' and four
textured wheels) into the game's format, and saves soraTurbo.blend next to this script.

    blender -b --factory-startup -P blender/soraTurbo/convert.py -- <model.blend|model.glb>

The mesh is used as it is: it is not smoothed, thinned, mirrored, scaled or moved (it is already in the game's
frame: Blender X = x, Y = -z, Z = y, ground at y = -0.486), and the physics in src/physics/params.ts follow its
measurements. Only its look changes: the game draws cars in flat palette colours, so the textures are dropped and
the colour fields (glass, lamps, plates, grille) are bounded by planes measured on the texture, which the mesh is
cut along; everything else, the livery and its trademarks included, is plain paint. The source is not in the repo,
because its textures carry real trademarks and a real number plate.

Parts, as the game expects them (src/render/carMesh.ts): the shell split into body, doors, bumpers and boot lid,
which dent separately; the lamps copied out as units of their own; mirrors, the front plate, the wing and the
exhaust pipe as loose parts; and the left front wheel as 'wheel', which the game copies to the other corners.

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
WHEELS = [(1.087, -0.175), (-1.447, -0.175)]
TRACK = [0.785, 0.785]

# The materials; the names are the colours in the game's palette (src/render/carMesh.ts).
MATERIALS = [
    ('paint', (0.12, 0.31, 0.71)),
    ('glass', (0.17, 0.23, 0.26)),
    ('black', (0.11, 0.11, 0.11)),
    ('dark', (0.23, 0.23, 0.23)),
    ('chrome', (0.73, 0.75, 0.76)),
    ('lamp', (0.95, 0.91, 0.63)),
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

# Front: headlamps with an oval grille between them; in the bumper round fog lamps, blinkers at the corners
# above black vents, and a black intake with the plate in it.
HEAD_Y, HEAD_X, GRILLE_X = (0.1, 0.21), (0.37, 0.79), 0.33
BLINK_Y, BLINK_X, VENT_Y = (-0.065, -0.02), (0.62, 0.8), -0.17
FOG = (0.525, -0.126, 0.1)  # |x|, y, radius of the octagon
INTAKE_Y, INTAKE_X = (-0.17, -0.035), 0.24
FRONT_PLATE_Y, FRONT_PLATE_X = (-0.15, -0.06), 0.17
# The bonnet scoop's black mouth faces forward between these z.
SCOOP_Z, SCOOP_X, SCOOP_Y = (1.25, 1.42), 0.25, 0.39
# Rear: lamps with the blinker outermost, the plate between them, the pipe under the bumper on the left.
TAIL_Y, TAIL_X, TAIL_BLINK = (0.195, 0.333), (0.385, 0.86), 0.78
PLATE_Y, PLATE_X = (0.268, 0.345), 0.15
PIPE = ((0.33, 0.58), -0.2, -2.05)  # |x| range, y below which, z behind which
# The cabin: the frameless door glass and the rear quarter glass between the belt and the top edge, behind the
# lines along the door glass's front edge and ahead of those along the quarter glass's rear edge ((z, y) pairs;
# the edges are curved, so they are polygons, and the glass is convex at both). A thin black post between the
# two, and the black mirror sail in front of the door glass. The windscreen and rear screen between their base
# and top, narrowing upwards (|x| + k y < d), with the sides a little inside the texture's, where the surface
# still faces the plane at a steep angle.
BELT, SIDE_TOP = 0.43, 0.833
SAIL_EDGE = ((0.314, 0.558), (0.064, 0.725))
FRONT_GLASS = [((0.31, 0.4), (0.31, 0.6)), SAIL_EDGE, ((0.064, 0.725), (-0.2, 0.825))]
REAR_GLASS = [((-1.369, 0.483), (-1.286, 0.6)), ((-1.286, 0.6), (-1.0, 0.85))]
B_POST = (-0.70, -0.665)
SCREEN_Y, SCREEN_SIDE = (0.462, 0.83), (0.523, 0.92)
BACKLIGHT_Y, BACKLIGHT_SIDE = (0.565, 0.845), (0.424, 0.895)
# Panels: door seams below the belt (z), the sill, the bumpers (z ahead of / behind which, y below which), the
# boot lid (z, y, half width of the deck and, below DECK_EDGE, of the tail face between the lamps) and the
# wing above the deck.
DOOR_SEAMS = (0.66, -0.70)
SILL_Y = -0.185
BUMPER_FRONT = (1.45, 0.03)
BUMPER_REAR = (-1.78, 0.15)
DECK = (-1.9, 0.15, 0.62, 0.38)
DECK_EDGE = 0.5
WING_Y = 0.575

OCTAGON = [Vector((np.cos(a), np.sin(a), 0)) for a in np.arange(8) * np.pi / 4 + np.pi / 8]


def ahead(c, line):
    """How far the point is ahead of the line through two (z, y) points, along its normal."""
    (z0, y0), (z1, y1) = line
    n = Vector((y0 - y1, z1 - z0)).normalized()
    if n.x < 0:
        n = -n
    return (c[2] - z0) * n.x + (c[1] - y0) * n.y


def in_fog(c):
    return all((abs(c[0]) - FOG[0]) * d.x + (c[1] - FOG[1]) * d.y < FOG[2] for d in OCTAGON)


def side_glass(c):
    return BELT < c[1] < SIDE_TOP and all(ahead(c, line) < 0 for line in FRONT_GLASS) and all(ahead(c, line) > 0 for line in REAR_GLASS)


def sail(c):
    return BELT < c[1] and c[2] > FRONT_GLASS[0][0][0] and ahead(c, SAIL_EDGE) < 0


def body_material(c, n):
    """The palette material of a body face from its centre and normal."""
    x, y, z = c
    ax = abs(x)
    if z > 1.5 and n.z > 0:
        if in_fog(c):
            return 'lamp'
        if HEAD_Y[0] < y < HEAD_Y[1]:
            if HEAD_X[0] < ax < HEAD_X[1]:
                return 'lamp'
            if ax < GRILLE_X:
                return 'black'
        if BLINK_X[0] < ax < BLINK_X[1]:
            if BLINK_Y[0] < y < BLINK_Y[1]:
                return 'amber'
            if VENT_Y < y < BLINK_Y[0]:
                return 'black'
        if INTAKE_Y[0] < y < INTAKE_Y[1] and ax < INTAKE_X:
            return 'black'
    if SCOOP_Z[0] < z < SCOOP_Z[1] and n.z > 0.5 and ax < SCOOP_X and y > SCOOP_Y:
        return 'black'
    if z < -2.05 and n.z < 0 and TAIL_Y[0] < y < TAIL_Y[1] and TAIL_BLINK < ax < TAIL_X[1]:
        return 'amber'  # the blinker wraps round the corner, so it faces more sideways than the rest
    if z < -2.05 and n.z < -0.3:
        if TAIL_Y[0] < y < TAIL_Y[1] and TAIL_X[0] < ax < TAIL_X[1]:
            return 'tail'
        if PLATE_Y[0] < y < PLATE_Y[1] and ax < PLATE_X:
            return 'plate'
    if PIPE[0][0] < x < PIPE[0][1] and y < PIPE[1] and z < PIPE[2]:
        return 'chrome'
    if abs(n.x) > 0.5:
        if side_glass(c):
            return 'black' if B_POST[0] < z < B_POST[1] else 'glass'
        if sail(c):
            return 'black'
    if n.z > 0.1 and -0.2 < z < 0.82 and SCREEN_Y[0] < y < SCREEN_Y[1] and ax + SCREEN_SIDE[0] * y < SCREEN_SIDE[1]:
        return 'glass'
    if n.z < 0.05 and -1.9 < z < -0.9 and BACKLIGHT_Y[0] < y < BACKLIGHT_Y[1] and ax + BACKLIGHT_SIDE[0] * y < BACKLIGHT_SIDE[1]:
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

    fog = [p for d in OCTAGON for p in (((d.x, d.y, 0), FOG[0] * d.x + FOG[1] * d.y + FOG[2]),
                                        ((-d.x, d.y, 0), FOG[0] * d.x + FOG[1] * d.y + FOG[2]))]
    return [
        (lambda c: c[2] > 1.5, [Y(v) for v in (*HEAD_Y, *BLINK_Y, VENT_Y, *INTAKE_Y, *FRONT_PLATE_Y, BUMPER_FRONT[1])]
         + X(*HEAD_X, GRILLE_X, *BLINK_X, INTAKE_X, FRONT_PLATE_X)),
        (lambda c: c[2] > 1.5 and Vector((abs(c[0]) - FOG[0], c[1] - FOG[1])).length < 2 * FOG[2], fog),
        (lambda c: SCOOP_Z[0] - 0.1 < c[2] < SCOOP_Z[1] + 0.1 and c[1] > 0.3, X(SCOOP_X)),
        (lambda c: c[2] < -2.05, [Y(v) for v in (*TAIL_Y, *PLATE_Y, BUMPER_REAR[1])] + X(*TAIL_X, TAIL_BLINK, PLATE_X)),
        (lambda c: c[1] > 0.35 and -2.0 < c[2] < 0.9, [Y(v) for v in (BELT, SIDE_TOP, *SCREEN_Y, *BACKLIGHT_Y)]
         + [Z(v) for v in B_POST] + [line(l) for l in FRONT_GLASS + REAR_GLASS] + Xy(*SCREEN_SIDE) + Xy(*BACKLIGHT_SIDE)),
        (lambda c: abs(c[0]) > 0.5, [Z(v) for v in (*DOOR_SEAMS, BUMPER_FRONT[0], BUMPER_REAR[0])] + [Y(SILL_Y)]),
        (lambda c: c[2] > BUMPER_FRONT[0] - 0.1, [Y(BUMPER_FRONT[1])]),
        (lambda c: c[2] < BUMPER_REAR[0] + 0.1, [Y(BUMPER_REAR[1])]),
        (lambda c: c[2] < DECK[0] + 0.05 and c[1] > DECK[1] - 0.05,
         X(DECK[2], DECK[3]) + [Y(v) for v in (DECK[1], DECK_EDGE, WING_Y)] + [Z(DECK[0])]),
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
    """Gold rim and black tyre from the texture's colour under each face (two clearly different colours, so
    sampling is safe here, unlike on the body)."""
    img = base_colour(wheel.data.materials[0])
    h, w = img.shape[:2]
    uv = wheel.data.uv_layers.active.data
    mats = []
    for p in wheel.data.polygons:
        u, v = sum((uv[i].uv for i in p.loop_indices), Vector((0, 0))) / p.loop_total
        r, g, b = img[int(v % 1 * (h - 1)), int(u % 1 * (w - 1))]
        # A few long triangles from the rim's lip out over the sidewall sample gold; the rim ends at 0.25 m.
        out = max(np.hypot(to_car(wheel.data.vertices[i].co)[2] - WHEELS[0][0], to_car(wheel.data.vertices[i].co)[1] - WHEELS[0][1])
                  for i in p.vertices) > 0.26
        mats.append('gold' if r > 0.35 and r > 1.4 * b and g > 0.6 * r and not out else 'rubber')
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
    front = lambda c, n: c[2] > 1.5 and n.z > 0  # noqa: E731
    groups = [
        ('headlight', lambda c, n, m: front(c, n) and m == 'lamp' and c[1] > HEAD_Y[0] - 0.01),
        ('blinker', lambda c, n, m: front(c, n) and m == 'amber'),
        ('foglight', lambda c, n, m: front(c, n) and m == 'lamp' and c[1] < BLINK_Y[1] + 0.01),
        ('taillight', lambda c, n, m: c[2] < -2.05 and m in ('tail', 'amber')),
    ]
    units = []
    for name, test in groups:
        for s, side in ((1, 'L'), (-1, 'R')):
            t = lambda c, n, m, s=s, test=test: test(c, n, m) and c[0] * s > 0  # noqa: E731
            units.append(lamp_unit(extract(body, f'{name}_{side}', t, keep=True)))
            recolor(body, t, 'black')
    plate = lambda c, n, m: front(c, n) and FRONT_PLATE_Y[0] < c[1] < FRONT_PLATE_Y[1] and abs(c[0]) < FRONT_PLATE_X  # noqa: E731
    units.append(lamp_unit(extract(body, 'plate_front', plate, keep=True), 'plate'))
    recolor(body, plate, 'black')
    return units


def loose_parts(body):
    """Mirrors, the wing moulded onto the boot lid and the exhaust pipe under the rear bumper."""
    parts = [extract(body, f'mirror_{side}', lambda c, n, m, s=s: c[0] * s > 0.8 and 0.43 < c[1] < 0.6 and 0.28 < c[2] < 0.5)
             for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'wing', lambda c, n, m: c[2] < DECK[0] and c[1] > WING_Y))
    parts.append(extract(body, 'exhaust', lambda c, n, m: m == 'chrome'))
    return parts


def is_door(s):
    """The door on side s: the panel between its seams, and its glass and the mirror sail up to the top edge."""

    def test(c, n, m):
        x, y, z = c
        if x * s < 0.55 or abs(n.x) < 0.35 or not (SILL_Y < y < SIDE_TOP and DOOR_SEAMS[1] < z < DOOR_SEAMS[0]):
            return False
        return y < BELT or (z > B_POST[1] and all(ahead(c, line) < 0 for line in FRONT_GLASS[1:]))

    return test


def panels(body):
    """Doors, bumpers and boot lid as parts of their own; in the game each part dents on its own."""
    parts = [extract(body, f'body_door_{side}', is_door(s)) for s, side in ((1, 'L'), (-1, 'R'))]
    parts.append(extract(body, 'body_bumper_front', lambda c, n, m: c[2] > BUMPER_FRONT[0] and c[1] < BUMPER_FRONT[1]))
    parts.append(extract(body, 'body_bumper_rear', lambda c, n, m: c[2] < BUMPER_REAR[0] and c[1] < BUMPER_REAR[1]))
    parts.append(extract(body, 'body_bootlid', lambda c, n, m: c[2] < DECK[0] and DECK[1] < c[1] < WING_Y and m != 'glass'
                         and abs(c[0]) < (DECK[2] if c[1] > DECK_EDGE else DECK[3])))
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
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'soraTurbo.blend'))
    for o in objs:
        print(f'{o.name}: {len(o.data.polygons)} faces')


main()
