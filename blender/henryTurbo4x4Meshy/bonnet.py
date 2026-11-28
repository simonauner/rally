"""
Brings the front of henryTurbo4x4.blend closer to the reference car and saves the file: the headlamps stand
more upright and the bonnet's front edge runs out over them and the grille, carrying the bonnet's slope down to
it, instead of the bonnet rounding down onto lamps that lean far back. Run once; the .blend is the source
after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/bonnet.py

Everything at the front is moved by a smooth field (car coordinates, x left, y up, z forward): from the
lamps' bottom edge up to their top the move grows to TILT, which tips the lamps forward; above their top edge
the bonnet moves on by REACH more and drops along its slope, so its edge overhangs them. Behind the lamps the
move fades out over the bonnet. The bumper below the lamps, and so the car's length, are untouched.
"""

import bpy
import numpy as np
from mathutils import Vector

LAMP_Y = (-0.03, 0.134)  # the headlamps' bottom and top edge
LIP = 0.016  # rise above the lamps over which the edge's overhang fades in
REACH = 0.03  # how far the bonnet's edge runs out over the lamps
SLOPE = 0.25  # the bonnet's fall per metre towards the nose, which the edge carries on
FADE = 0.32  # length of bonnet behind the lamps over which the move fades out
# Across the car (|x|): how far the lamps' top edge tips forward (about half their lean), the overhang's
# share, and the z of the lamps' top edge (the grille's in the middle, the blinkers' at the corners).
X = [0.0, 0.38, 0.42, 0.5, 0.6, 0.7, 0.78, 0.84]
TILT = [0.0, 0.0, 0.028, 0.04, 0.042, 0.045, 0.024, 0.0]
OVERHANG = [1, 1, 1, 1, 1, 1, 1, 0]
TOP_Z = [1.812, 1.79, 1.757, 1.71, 1.695, 1.64, 1.60, 1.50]
POD = 'pod_'
UNTOUCHED = ('wheel', 'flap_', 'exhaust', 'mirror_')  # running gear and parts well clear of the front


def smoothstep(a, b, t):
    t = min(1.0, max(0.0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)


def move(c):
    """The move of a point (car coordinates)."""
    ax = abs(c.x)
    top = np.interp(ax, X, TOP_Z)
    fade = smoothstep(top - FADE, top - 0.03, c.z)
    lip = smoothstep(LAMP_Y[1], LAMP_Y[1] + LIP, c.y)
    dz = (np.interp(ax, X, TILT) * smoothstep(*LAMP_Y, c.y) + REACH * np.interp(ax, X, OVERHANG) * lip) * fade
    return Vector((0, -SLOPE * dz * lip, dz))


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def to_blender(v):
    return Vector((v.x, -v.z, v.y))


def main():
    for o in bpy.data.collections['Export'].objects:
        if o.type != 'MESH' or o.name.startswith(UNTOUCHED):
            continue
        m = o.matrix_world
        if o.name.startswith(POD):  # the spot lamp pod moves whole, with the bonnet under it
            o.location += to_blender(move(to_car(m.translation)))
            continue
        inv = m.inverted()
        for v in o.data.vertices:
            w = m @ v.co
            v.co = inv @ (w + to_blender(move(to_car(w))))
        o.data.update()
        o.data.set_sharp_from_angle(angle=0.7)
    bpy.ops.wm.save_mainfile()


main()
