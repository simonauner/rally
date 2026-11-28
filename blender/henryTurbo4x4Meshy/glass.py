"""
Straightens the side edges of the windscreen and rear screen in henryTurbo4x4.blend and saves the file. Run once;
the .blend is the source after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/glass.py

convert.py cut the screens' slanted sides (|x| + k y = d) about 8 cm outboard of the edge it coloured by, because it
normalised the planes' normals without scaling d, so whole triangles along the edge came out glass or paint by
their centre: sawteeth. This cuts the faces near each side along the right plane and colours them again by
convert.py's own rules. The rules are on the GLB, before convert.py's fit, so each face is mapped back through
the fit; the fit only scales x and y, so the planes are still planes in the model.
"""

import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'henryTurbo4x4'))

from common import GROUND, WHEELS  # noqa: E402

# As in convert.py.
HALF_X = (0.81, 0.8485)
ROOF = (0.766, 0.779)
Z_FIT = [(-2.575, -2.571), (-1.522, WHEELS[1][0]), (0.959, WHEELS[0][0]), (1.894, 1.897)]
SCREEN_Y, SCREEN_SIDE = (0.333, 0.69), (0.477, 0.785)
BACKLIGHT_Y, BACKLIGHT_SIDE = (0.417, 0.70), (0.44, 0.72)
BAND = 0.15  # how far either side of an edge (in |x| + k y) faces are cut and coloured again

SX = HALF_X[0] / HALF_X[1]  # model x -> GLB x
SY = (ROOF[0] - GROUND) / (ROOF[1] - GROUND)  # model y - ground -> GLB y - ground
_zs = np.linspace(-2.7, 2.0, 2000)
_zm = np.polyval(np.polyfit(*zip(*Z_FIT), 3), _zs)
assert (np.diff(_zm) > 0).all()


def to_glb(v):
    """A model point (Blender) in the GLB's car coordinates."""
    return v.x * SX, GROUND + (v.z - GROUND) * SY, float(np.interp(-v.y, _zm, _zs))


def screen(c, n):
    """convert.py's rule for the windscreen, without its side."""
    return n.z > 0.1 and c[2] > -0.4 and SCREEN_Y[0] < c[1] < SCREEN_Y[1]


def backlight(c, n):
    return n.z < 0.05 and c[2] < -0.9 and BACKLIGHT_Y[0] < c[1] < BACKLIGHT_Y[1]


SCREENS = [(screen, SCREEN_SIDE), (backlight, BACKLIGHT_SIDE)]


def side_planes(k, d):
    """The plane |x| + k y = d on the GLB as (normal, offset) planes in the model (Blender coordinates)."""
    planes = []
    for s in (1, -1):
        n = Vector((s * SX, 0, k * SY))  # Blender X = x, Z = y
        planes.append((n.normalized(), (d - k * GROUND * (1 - SY)) / n.length))
    return planes


def main():
    glass, paint = (bpy.data.materials[name] for name in ('glass', 'paint'))
    for o in bpy.data.collections['Export'].objects:
        if not o.name.startswith('body'):
            continue
        mats = list(o.data.materials)
        if glass not in mats:
            continue
        gi, pi = mats.index(glass), mats.index(paint)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        info = lambda f: (to_glb(f.calc_center_median()), Vector((f.normal.x, f.normal.z, -f.normal.y)))  # noqa: E731
        changed = 0
        for rule, (k, d) in SCREENS:
            # Faces that face sideways are the side windows' in convert.py, whose rule comes first.
            near = lambda f: (f.material_index in (gi, pi) and abs(info(f)[1].x) <= 0.5 and rule(*info(f))  # noqa: E731
                              and abs(abs(info(f)[0][0]) + k * info(f)[0][1] - d) < BAND)
            for n, off in side_planes(k, d):
                faces = [f for f in bm.faces if near(f)]
                geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
                bmesh.ops.bisect_plane(bm, geom=geom, plane_co=n * off, plane_no=n)
            for f in bm.faces:
                if near(f):
                    c = info(f)[0]
                    m = gi if abs(c[0]) + k * c[1] < d else pi
                    changed += m != f.material_index
                    f.material_index = m
        bm.to_mesh(o.data)
        bm.free()
        o.data.update()
        o.data.set_sharp_from_angle(angle=0.7)
        print(f'{o.name}: {changed} faces recoloured')
    bpy.ops.wm.save_mainfile()


if __name__ == '__main__':
    main()
