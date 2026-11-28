"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's door windows in volpeTurbo.blend, which the AI-generated mesh left,
and saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/windows.py

The side glass is a gently curved sheet that leans in towards the roof, so a smooth surface |x| = F(y, z) is fitted
to the glass vertices of both doors of a side together and moved sideways onto it. Only vertices inside the glass
move: its edge, shared with the frames and the door's paint, stays put, or the paint under the glass steps. The
glass is also folded (vertices pushed past their neighbours), so the vertices are first relaxed along it.
"""

import bmesh
import bpy
import numpy as np

DOORS = ('body_door_front_{}', 'body_door_rear_{}')
RELAX = 15  # rounds of relaxing along the glass


def terms(y, z):
    # Cubic in height (the lean and its curve), quadratic in length.
    return np.stack([y ** i * z ** j for i in range(4) for j in range(3)], 1)


def smooth_side(side):
    meshes, glass = [], []  # the doors' bmeshes and the vertices inside their glass
    for name in DOORS:
        me = bpy.data.objects[name.format(side)].data
        g = [m.name for m in me.materials].index('glass')
        bm = bmesh.new()
        bm.from_mesh(me)
        meshes.append((me, bm))
        glass += [v for v in bm.verts if not v.is_boundary and all(f.material_index == g for f in v.link_faces)]
    # Car coordinates: x = Blender X, y = Blender Z, z = -Blender Y.
    ax = np.array([abs(v.co.x) for v in glass])
    y = np.array([v.co.z for v in glass])
    z = np.array([-v.co.y for v in glass])
    coef, *_ = np.linalg.lstsq(terms(y, z), ax, rcond=None)
    fit = terms(y, z) @ coef
    for _ in range(RELAX):
        mean = [sum((e.other_vert(v).co for e in v.link_edges), v.co * 0) / len(v.link_edges) for v in glass]
        for v, m in zip(glass, mean):
            v.co.y += 0.5 * (m.y - v.co.y)
            v.co.z += 0.5 * (m.z - v.co.z)
    sign = 1 if side == 'L' else -1
    for v, f in zip(glass, terms(np.array([v.co.z for v in glass]), np.array([-v.co.y for v in glass])) @ coef):
        v.co.x = f * sign
    print(f'side {side}: glass vertices {len(glass)}, residual rms {np.sqrt(np.mean((fit - ax) ** 2)) * 1000:.1f} mm, '
          f'largest move {np.abs(fit - ax).max() * 1000:.0f} mm')
    for me, bm in meshes:
        bm.to_mesh(me)
        bm.free()
        me.update()
        me.set_sharp_from_angle(angle=0.7)


def main():
    smooth_side('L')
    smooth_side('R')
    bpy.ops.wm.save_mainfile()


main()
