"""
A cast car's brakes as parts of their own, for its recipe (blender/<car>/cast_body.py): 'disc', which the game spins
with the wheel, and 'caliper', which steers with it but stands still (modelWheel in src/render/carMesh.ts). Parts
named '<part>+<id>' are for a car with the career part <id> (src/career/career.ts) and take the plain part's place
(src/render/variants.ts). The shapes are the Sora 2.0 Turbo's (blender/soraTurbo/cast_body.py, which has its own).

The rim tool (blender/rim.py) must be given the same `deep` and brake='dark': it then builds no caliper of its own,
and leaves a dark plate as the brake's shield, which the discs lie 4 mm in front of.

    names = build(put, blender, WHEEL, deep, stock, big, at, 'calipers')  # before the parts are built
    ...                                                                   # the rim, the wheel moved into place
    place(blender, names, WHEEL, bpy.data.objects['wheel'])               # after the other three wheels' copies
"""

import bpy
import numpy as np
from mathutils import Matrix, Vector

from cast import collection


def build(put, blender, wheel, deep, stock, big, at, kind, front=None, trim=''):
    """Lays the brake parts at the left front wheel and returns their names. `wheel` is its middle (car x, y, z),
    `deep` the rim tool's (the dark plate, m out from the middle), `stock` and `big` the disc's radius as the car
    comes and with the larger brakes, `at` the caliper's place round the axle in degrees from straight ahead upwards
    (180 is behind the axle; the game turns it round for the rear wheels). `kind` is which career parts the car's
    catalogue has: 'calipers' (Fyrkolvsok), 'drilled' (the amateur cars' drilled and larger discs) or 'works' (a
    rally car, which has the largest from the start). `front` is how far out the caliper may reach, for a rim whose
    spokes come near the disc; `trim` is the car's trim, for a wheel only one of a shared model's cars has."""
    face = deep + 0.004
    front = deep + 0.045 if front is None else front
    bell = stock - 0.045
    round_ = np.radians(np.arange(0, 361, 11.25))
    at = np.radians(at)

    def round_axle(r, turn, x):
        return (wheel[0] + x, wheel[1] + r * np.sin(turn), wheel[2] + r * np.cos(turn))

    def out_from(points, faces, core):
        core = blender(core)[0]
        return [f if np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]]) @ (points[list(f)].mean(axis=0) - core) > 0
                else f[::-1] for f in faces]

    def put_round(name, colour, section, turns, core, ends=False, creases=()):
        n = len(section)
        points = blender([round_axle(r, turn, x) for turn in turns for r, x in section])
        faces = [f for i in range(len(turns) - 1) for k in range(n - 1)
                 for f in ((i * n + k, i * n + k + 1, (i + 1) * n + k + 1), (i * n + k, (i + 1) * n + k + 1, (i + 1) * n + k))]
        if ends:
            faces += [(i * n, i * n + k, i * n + k + 1) for i in (0, len(turns) - 1) for k in range(1, n - 1)]
        put(name, colour, points, out_from(points, faces, core),
            sharp=[(i * n + k, (i + 1) * n + k) for k in creases for i in range(len(turns) - 1)])

    def disc(name, radius, slotted=False, drilled=False):
        axle = round_axle(0, 0, deep - 0.05)

        def mark(corners):  # a dark quad on the disc's face, 1 mm out of it, its corners as (radius, turn)
            points = blender([round_axle(r, turn, face + 0.001) for r, turn in corners])
            put(name, 'dark', points, out_from(points, [(0, 1, 3), (0, 3, 2)], axle))

        def hole(r, turn, half):
            mark([(r - half, turn - half / r), (r - half, turn + half / r), (r + half, turn - half / r), (r + half, turn + half / r)])

        put_round(name, 'chrome', [(bell, face), (radius, face), (radius, face - 0.024)], round_, axle, creases=(1,))
        proud = min(face + 0.028, front - 0.002)
        put_round(name, 'dark', [(bell, face + 0.001), (bell - 0.008, proud - 0.002), (0.03, proud)], round_, axle, creases=(1,))
        inner, outer = bell + 0.008, radius - 0.006
        if slotted:  # eight slots leaning 16 degrees, and three holes between each two
            for k in range(8):
                turn = np.radians(45 * k)
                mark([(r, turn + np.radians(lean) + across / r) for r, lean in ((inner, 0), (outer, 16)) for across in (-0.003, 0.003)])
                for j in range(3):
                    hole(inner + (outer - inner) * (0.2 + 0.3 * j), turn + np.radians(18 + 9 * j), 0.0045)
        elif drilled:  # holes alone, in twelve leaning rows of three, so that they show without slots
            for k in range(12):
                for j in range(3):
                    hole(inner + (outer - inner) * (0.2 + 0.3 * j), np.radians(30 * k + 9 * j), 0.0055)

    def caliper(name, colour, radius, half):
        inner, outer = max(radius - 0.063, bell + 0.003), radius + 0.012
        core = round_axle((inner + outer) / 2, at, deep)
        put_round(name, colour, [(inner, deep - 0.03), (inner, front - 0.006), (inner + 0.007, front), (outer - 0.007, front),
                                 (outer, front - 0.006), (outer, deep - 0.03)], at + np.radians(np.linspace(-half, half, 7)),
                  core, ends=True, creases=(1, 2, 3, 4))
        points = blender([round_axle(r, at + np.radians(turn), front + 0.001) for r in (inner + 0.012, outer - 0.012) for turn in (-5, 5)])
        put(name, 'dark', points, out_from(points, [(0, 1, 3), (0, 3, 2)], core))

    if kind == 'works':
        parts = {'disc': (disc, big, True, True), 'caliper': (caliper, 'red', big, 35)}
    else:
        parts = {'disc': (disc, stock), 'caliper': (caliper, 'chrome', stock, 22)}
        if kind == 'calipers':
            parts |= {'disc+calipers': (disc, big, True, True), 'caliper+calipers': (caliper, 'red', big, 35)}
        else:
            assert kind == 'drilled', kind
            parts |= {'disc+drilled': (disc, stock, False, True), 'disc+bigdiscs': (disc, big),
                      'disc+bigdiscs+drilled': (disc, big, False, True), 'caliper+bigdiscs': (caliper, 'chrome', big, 22)}
    names = []
    for part, (make, *args) in parts.items():
        names.append(part + ('@' + trim if trim else ''))
        make(names[-1], *args)
    return names


def place(blender, names, wheel, at, scale=1.0):
    """Gives the built brake parts their origin at the wheel's middle (`wheel`, where they were laid) and puts them
    where the wheel object `at` stands, `scale` times their size, as the recipe did with the wheel. A model that all
    its cars share also gets the plain ones on the other three wheels, to look at."""
    middle = Vector(blender(wheel)[0])
    for name in names:
        part = bpy.data.objects[name]
        part.data.transform(Matrix.Scale(scale, 4) @ Matrix.Translation(-middle))
        part.location = at.location
        part['lopsided'] = 1  # not the same on the car's two sides: the check asks no mirror image of it
        part.data.attributes['lip'].data.foreach_set('value', [True] * len(part.data.polygons))  # none of it is a cast surface
        part.data.attributes['bridged'].data.foreach_set('value', [True] * len(part.data.vertices))
    if 'disc' in names:
        for copy in [o for o in collection('Show').objects if o.name.startswith('wheel_ref')]:
            for name in ('disc', 'caliper'):
                new = bpy.data.objects.new(name + '_ref', bpy.data.objects[name].data)
                behind = name == 'caliper' and copy.location.y > 0  # Blender's Y is -z: a rear caliper is turned round
                new.location, new.scale = copy.location, (copy.scale.x, -1 if behind else 1, 1)
                collection('Show').objects.link(new)
