"""
Builds the Ljung 2000 16V's model from the Ljung 1600 S's: the kit car on the same body, and saves ljung2000.blend
next to this script. Run it again whenever the 1600's model changes, then export:

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung2000/kit.py
    blender -b blender/ljung2000/ljung2000.blend -P blender/export.py

The 1600 is a cast car (blender/ljung1600/cast_body.py); the kit car is that model with these differences (chosen
2026-12-03 from mock-ups of three ways to widen it):

- The wings are swollen round the wheels, so the arches' lips stand 0.91 m out instead of 0.876 m. Every point
  under the waist moves out by one smooth function of its place on the flank, so neighbouring panels move alike
  and their seams stay closed. Nothing is bolted on, and the 1600's black flares round the arches are painted:
  they are the wings' own edges here.
- The wheels have tyres a quarter wider and stand at the kit car's track, 2 cm higher in the arches.
- No rubbing strip along the flank.
- One lamp per side: the inner lamps are taken out, their holes in the grille filled, and the grille's bars run
  on across them, from the car's middle to the outer lamps.
- A roof scoop and mud flaps behind the wheels, as loose parts.
- Two tail pipes side by side, each twice as wide as the 1600's one.

ljung2000.blend is this script's output: built, not edited. The body sitting 2 cm lower is the centre of gravity
in src/physics/params.ts; the game places the wheels itself.
"""

import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))

# The 1600's wheel middles, car (z, y), and the kit car's half tracks as in params.ts.
WHEELS = ((0.941, -0.186), (-1.534, -0.201))
TRACK, RAISED, WIDER = (0.754, 0.744), 0.02, 1.25
# The swelling: all of it within NEAR of a wheel's middle in the side view, which holds the arch's lip and the
# flare round it, none of it beyond FAR, and none from 6 cm above the waist line (the 1600's pressed line).
LIP, OUT, NEAR, FAR = 0.876, 0.034, 0.37, 0.55
SWOLLEN = ('body_wing', 'body_door', 'body_quarter', 'body_sill', 'body_flare', 'body_bumper', 'body_valance',
           'body_spoiler', 'body_apron', 'body_floor', 'blinker', 'taillight')
# The inner lamp's hole in the grille, seen from the front: |x|, y and radius (cast_body.py's 'headlamp_inner'),
# and the grille's bars as cast_body.py lays them: their heights, how high each is, and how far short of the
# lamp's hole they stop.
INNER_LAMP = (0.3875, 0.134, 0.066)
BARS, BAR_HIGH, BAR_CLEAR = 0.032 + 0.04 * np.arange(5), 0.018, 0.006
# The roof scoop: half width, its foot from z0 (front, intake) to z1, height above the roof.
SCOOP = (0.17, -0.02, -0.42, 0.065)
# The tail pipes out of the 1600's rear silencer (cast_body.py's EXHAUST: one pipe 4 cm across at x = 0.47,
# y = -0.28): each one's x, their y (1 cm lower, so they come out under the apron's edge), radius and z from and
# to, and the black bore's radius and z.
PIPES = ((0.425, 0.515), -0.29, 0.04, (-1.97, -2.15), 0.028, (-2.11, -2.152))
# The mud flaps: |x| from and to, y from and to, and each one's z just behind its arch's rear edge.
FLAP = ((0.64, 0.87), (-0.36, -0.2), (0.555, -1.87), 0.015)

export = bpy.data.collections['Export']
parts = {o.name: o for o in export.objects}


def to_blender(x, y, z):
    return Vector((x, -z, y))


def car(o):
    """An object's points in the car's frame: x left, y up, z forward."""
    co = np.empty(len(o.data.vertices) * 3)
    o.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3) + np.array(o.location)
    return np.column_stack([co[:, 0], co[:, 2], -co[:, 1]])


def smooth(v, a, b):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def swell(o):
    """Moves an object's points out from the car's middle, most round the wheels."""
    p = car(o)
    x, y, z = p.T
    near = np.max([1 - smooth(np.hypot(z - zc, y - yc), NEAR, FAR) for zc, yc in WHEELS], axis=0)
    # The wheel houses are inside the wings at every height; the panels are left alone above the waist.
    under = 1 if o.name == 'body_floor' else smooth(0.2257 - 0.0121 * z - y, 0, 0.08)
    x += np.sign(x) * OUT * near * under * smooth(np.abs(x), 0.55, 0.70)
    co = np.column_stack([x, -z, y]) - np.array(o.location)
    o.data.vertices.foreach_set('co', co.ravel())
    o.data.update()


def without_strip(o):
    """Takes the rubbing strip off a panel: its black faces round the strip's line (cast_body.py)."""
    p = car(o)
    black = [m.name for m in o.data.materials].index('black')
    bm = bmesh.new()
    bm.from_mesh(o.data)
    strip = [f for f in bm.faces if f.material_index == black
             and all(abs(p[v.index][1] + 0.0652 + 0.0055 * p[v.index][2]) < 0.045 for v in f.verts)]
    assert strip, f'{o.name} has no rubbing strip to take off'
    bmesh.ops.delete(bm, geom=strip, context='FACES')
    bm.to_mesh(o.data)
    bm.free()


def one_lamp(side, s):
    """Takes a side's inner lamp out: the lens out of the lamp's part, its hole in the grille filled level with
    the grille's face, and each bar that stopped on either side of it made one."""
    lamp = parts[f'headlight_{side}']
    p = car(lamp)
    bm = bmesh.new()
    bm.from_mesh(lamp.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if abs(p[v.index][0]) < 0.47], context='VERTS')
    bm.to_mesh(lamp.data)
    bm.free()

    x, y, r = INNER_LAMP
    grille = parts['body_grille']
    p = car(grille)
    bm = bmesh.new()
    bm.from_mesh(grille.data)
    bm.verts.ensure_lookup_table()
    # The hole's rim: the points round it (the face ends up to 4 mm outside the lamp's circle) that the grille's
    # face, not only the hole's wall, is made of. The bars' ends are 6 mm outside the circle.
    lip = bm.faces.layers.bool.get('lip')
    off = np.hypot(p[:, 0] - s * x, p[:, 1] - y)
    rim = [v for v in bm.verts if abs(off[v.index] - r) < 0.004 and any(not f[lip] for f in v.link_faces)]
    round_it = sum(e.verts[0] in rim and e.verts[1] in rim for e in bm.edges)
    assert len(rim) == round_it > 8, f"the {len(rim)} points round the inner lamp's hole are not one closed rim"
    rim.sort(key=lambda v: np.arctan2(p[v.index][1] - y, p[v.index][0] - s * x))
    fill = bm.faces.new(rim)
    fill.normal_update()
    if fill.normal.y > 0:  # it faces forward, Blender's -Y
        fill.normal_flip()
    # A bar's piece outside the hole starts where its piece from the car's middle ends, instead of across the hole.
    joined = 0
    for bar in BARS:
        up = max(abs(bar - y) - BAR_HIGH / 2, 0)
        if up >= r + BAR_CLEAR:
            continue  # this bar passes under or over the hole and is one piece already
        half = np.sqrt((r + BAR_CLEAR) ** 2 - up ** 2)
        on_bar = np.abs(p[:, 1] - bar) < BAR_HIGH
        for i in np.nonzero(on_bar & (np.abs(p[:, 0] - s * (x + half)) < 1e-5))[0]:
            to = np.nonzero(on_bar & (np.abs(p[:, 0] - s * (x - half)) < 1e-5) & (np.abs(p[:, 1] - p[i, 1]) < 1e-5)
                            & (np.abs(p[:, 2] - p[i, 2]) < 0.03))[0]
            assert len(to) == 1, f'the bar at y = {bar:.3f} has no end to join at the inner lamp'
            bm.verts[i].co = bm.verts[to[0]].co
            joined += 1
    assert joined == 16, f'{joined} of the 16 points of four bars joined across the inner lamp'
    bm.to_mesh(grille.data)
    bm.free()


def new_part(name, bm, materials):
    """A loose part in the Export collection from a bmesh in Blender's frame, with its origin in its middle."""
    mesh = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for m in materials:
        mesh.materials.append(bpy.data.materials[m])
    co = np.array([v.co for v in mesh.vertices])
    middle = Vector((co.min(axis=0) + co.max(axis=0)) / 2)
    mesh.transform(Matrix.Translation(-middle))
    obj = bpy.data.objects.new(name, mesh)
    obj.location = middle
    export.objects.link(obj)
    for p in mesh.polygons:
        p.use_smooth = True
    mesh.set_sharp_from_angle(angle=0.7)
    return obj


def scoop(body):
    """A painted air scoop on the roof with a black intake facing forward; its foot follows the roof."""
    hx, z0, z1, h = SCOOP

    def roof(z):
        return body.ray_cast(to_blender(0, 3, z), Vector((0, 0, -1)))[0].z - 0.005

    # Side profile (z, y): the intake at the front, sloping down to the roof at the back.
    profile = [(z0, roof(z0)), (z1, roof(z1)), (z1 + 0.06, roof(z1 + 0.06) + 0.02), (z0 - 0.05, roof(z0) + h), (z0, roof(z0) + h)]
    bm = bmesh.new()
    left = [bm.verts.new(to_blender(hx, y, z)) for z, y in profile]
    right = [bm.verts.new(to_blender(-hx, y, z)) for z, y in profile]
    bm.faces.new(left)
    bm.faces.new(right[::-1])
    for i in range(len(profile)):
        j = (i + 1) % len(profile)
        bm.faces.new((left[i], left[j], right[j], right[i])).material_index = i == len(profile) - 1  # the intake
    return new_part('scoop', bm, ['paint', 'black'])


def flap(name, s, z):
    (x0, x1), (y0, y1), _, thick = FLAP
    bm = bmesh.new()
    cube = bmesh.ops.create_cube(bm, size=1)['verts']
    bmesh.ops.scale(bm, vec=Vector((x1 - x0, thick, y1 - y0)), verts=cube)
    bmesh.ops.translate(bm, vec=to_blender(s * (x0 + x1) / 2, (y0 + y1) / 2, z), verts=cube)
    return new_part(name, bm, ['black'])


def tail_pipes():
    """Takes the 1600's tail pipe off the exhaust's part and puts the kit car's two in its place."""
    o = parts['exhaust']
    names = [m.name for m in o.data.materials]
    bm = bmesh.new()
    bm.from_mesh(o.data)
    old = {v for f in bm.faces if names[f.material_index] != 'dark' for v in f.verts}
    assert old and len(old) < len(bm.verts), 'the exhaust is not a dark silencer with a pipe of other colours'
    bmesh.ops.delete(bm, geom=list(old), context='VERTS')
    xs, y, radius, pipe, bore, mouth = PIPES
    for x in xs:
        for colour, r, (start, end) in (('chrome', radius, pipe), ('black', bore, mouth)):
            made = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=r, radius2=r, depth=start - end)['verts']
            bmesh.ops.rotate(bm, cent=Vector(), matrix=Matrix.Rotation(np.pi / 2, 3, 'X'), verts=made)
            bmesh.ops.translate(bm, vec=to_blender(x, y, (start + end) / 2) - o.location, verts=made)
            for f in {f for v in made for f in v.link_faces}:
                f.material_index = names.index(colour)
                f.smooth = len(f.verts) == 4  # the pipe's side; its two ends are flat
                for e in f.edges if len(f.verts) > 4 else ():
                    e.smooth = False
    bm.to_mesh(o.data)
    bm.free()


def tree(objects):
    points, faces = [], []
    for o in objects:
        first = len(points)
        points += [v.co + o.location for v in o.data.vertices]
        faces += [tuple(first + i for i in f.vertices) for f in o.data.polygons]
    return BVHTree.FromPolygons(points, faces)


for name, o in parts.items():
    if name.startswith(('body_wing', 'body_door', 'body_quarter')):
        without_strip(o)
    if name.startswith(SWOLLEN):
        swell(o)
    if name.startswith('body_flare'):
        assert [m.name for m in o.data.materials] == ['black'], f'{name} is not one black part'
        o.data.materials[0] = bpy.data.materials['paint']
lips = max(np.abs(car(o)[:, 0]).max() for name, o in parts.items() if name.startswith('body_flare'))
assert abs(lips - LIP - OUT) < 0.002, f"the arches' lips stand {lips:.3f} m out, not {LIP + OUT:.3f}"

for side, s in (('L', 1), ('R', -1)):
    one_lamp(side, s)
    for end, z in zip('FR', FLAP[2]):
        flap(f'flap_{end}{side}', s, z)
scoop(tree([parts['body_roof']]))
tail_pipes()

# The wheel the game copies, and the three in 'Reference' for pictures of the whole car.
wheels = [o for o in bpy.data.objects if o.name.startswith('wheel')]
for mesh in {o.data for o in wheels}:
    mesh.transform(Matrix.Diagonal((WIDER, 1, 1, 1)))
for o in wheels:
    o.location.x = (1 if o.location.x > 0 else -1) * TRACK[o.location.y > 0]
    o.location.z += RAISED

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, 'ljung2000.blend'))
print(f"ljung2000: {sum(len(o.data.polygons) for o in export.objects)} faces in {len(export.objects)} parts, "
      f"the arches' lips {lips:.3f} m out")
