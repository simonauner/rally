"""
Sweeps the high-resolution Meshy model's flare lip round the Volpe 2.0 Turbo 16V's wheel arches in volpeTurbo.blend,
and saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/flare_lips.py

On the high-resolution model each box flare ends in a lip: a band about 9 cm wide round the opening that stands
up to 2 cm proud of the wing, with a crisp step down at its outer edge, over the top of the arch (low down at the
sides it runs into the bumper and the sill). The converted mesh has only a soft ramp there, and laying it onto the
model's surface brings the model's dents and folds with it. So the lip is swept instead: the band's vertices
are moved out along x by the step's height round the arch (in ARCHES, read off the model's radial profiles fitted to
the car), fading out over STEP at the band's outer edge. The band is BAND wide from the car's own opening, which is
larger than the model's; the move fades in over RIM round the rim, so the wheel well's edge comes along. The band's
edges are split first, and cut along the step's top and foot, so the step shows as a clean line.

This runs on the shell's parts joined, so the seams between the body, the doors and the bumpers stay closed, and
splits them again.
"""

import bmesh
import bpy
import numpy as np

PARTS = ('body', 'body_door_front_L', 'body_door_front_R', 'body_door_rear_L', 'body_door_rear_R', 'body_bumper_front',
         'body_bumper_rear')
AXLE_Y = -0.219
# Each arch: the axle's z, the opening's radius, and the step's height every 15° round the axle from 0° (forward)
# to 180° (back; 90° is up).
ARCHES = (
    (1.066, 0.375, (0, 0, 0.015, 0.015, 0.02, 0.02, 0.02, 0.02, 0.01, 0.005, 0, 0, 0)),
    (-1.414, 0.362, (0, 0, 0.01, 0.015, 0.015, 0.02, 0.02, 0.02, 0.01, 0.005, 0, 0, 0)),
)
ANGLES = np.arange(0, 181, 15)
BAND, STEP = 0.09, 0.015
RIM = 0.03  # the lift fades in over this, round the rim into the wheel well
SEGMENTS = 24  # the step's edges are cut along circles drawn with this many straight pieces
X0 = 0.62  # |x| beyond which the band lies
MAX_EDGE = 0.015  # edges in the band longer than this are split


def to_car(v):
    return v.x, v.z, -v.y


def polar(c):
    """For each arch: the distance out from its opening, the angle round its axle (degrees) and the step's heights."""
    x, y, z = c
    for za, r, height in ARCHES:
        yield np.hypot(z - za, y - AXLE_Y) - r, np.degrees(np.arctan2(y - AXLE_Y, z - za)), height


def in_band(c):
    return abs(c[0]) > X0 and any(-RIM - 0.01 < d < BAND + STEP + 0.02 and 0 < t < 180 for d, t, _ in polar(c))


def smoothstep(e0, e1, v):
    k = np.clip((v - e0) / (e1 - e0), 0, 1)
    return k * k * (3 - 2 * k)


def lift(c):
    """How far out along x the vertex goes."""
    out = 0.0
    for d, t, height in polar(c):
        if -RIM < d < BAND + STEP and 0 < t < 180:
            out = max(out, np.interp(t, ANGLES, height) * smoothstep(-RIM, 0, d) * (1 - smoothstep(BAND, BAND + STEP, d)))
    return out


def cut(bm):
    """Cuts the band along circles at the step's top and foot, so the step gets clean edges."""
    for za, r, _ in ARCHES:
        for rad in (r + BAND, r + BAND + STEP):
            for i in range(SEGMENTS):
                a0, a1 = np.radians(180 * i / SEGMENTS), np.radians(180 * (i + 1) / SEGMENTS)
                p0, p1 = (np.array((za + rad * np.cos(a), AXLE_Y + rad * np.sin(a))) for a in (a0, a1))
                n = np.array((p1[1] - p0[1], -(p1[0] - p0[0])))  # in (z, y)

                def near(f):
                    z, y = -f.calc_center_median().y, f.calc_center_median().z
                    t = np.arctan2(y - AXLE_Y, z - za)
                    return (abs(f.calc_center_median().x) > X0 and a0 - 0.05 <= t <= a1 + 0.05
                            and abs(np.hypot(z - za, y - AXLE_Y) - rad) < 0.04)

                faces = [f for f in bm.faces if near(f)]
                if faces:
                    geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
                    # Blender (X, Y, Z) = car (x, -z, y).
                    bmesh.ops.bisect_plane(bm, geom=geom, dist=1e-5, plane_co=(0, -p0[0], p0[1]),
                                           plane_no=(0, -n[0], n[1]))


def sweep(bm):
    for _ in range(2):
        long = [e for e in bm.edges if e.calc_length() > MAX_EDGE and all(in_band(to_car(v.co)) for v in e.verts)]
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
    cut(bm)
    moved = []
    for v in bm.verts:
        c = to_car(v.co)
        if not v.is_boundary and in_band(c):
            step = lift(c)
            if step > 0:
                v.co.x += np.sign(c[0]) * step
                moved.append(step)
    print(f'moved {len(moved)} vertices, median {np.median(moved) * 1000:.1f} mm, largest {max(moved) * 1000:.0f} mm')


def main():
    objs = [bpy.data.objects[n] for n in PARTS]
    mats = [m.name for m in objs[0].data.materials]
    assert all([m.name for m in o.data.materials] == mats for o in objs), 'the parts must share the palette order'
    assert all(o.matrix_world.is_identity for o in objs), 'the shell parts keep the car origin'
    bm = bmesh.new()
    part = bm.faces.layers.int.new('part')
    for i, o in enumerate(objs):
        n = len(bm.faces)
        bm.from_mesh(o.data)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[n:]:
            f[part] = i
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # weld the seams, so both sides move alike
    sweep(bm)
    for i, o in enumerate(objs):
        copy = bm.copy()
        layer = copy.faces.layers.int['part']
        bmesh.ops.delete(copy, geom=[f for f in copy.faces if f[layer] != i], context='FACES')
        copy.faces.layers.int.remove(layer)
        copy.to_mesh(o.data)
        copy.free()
        o.data.update()
        o.data.set_sharp_from_angle(angle=0.7)
    bm.free()
    bpy.ops.wm.save_mainfile()


main()
