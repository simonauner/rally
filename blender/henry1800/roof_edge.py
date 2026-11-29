"""
Irons the Henry 1800's roof edge above the rear window in henry1800.blend and saves the file. The AI-generated mesh
left a visor there: a 3 cm step over the glass, lumps at its ends and glass teeth on its face. Run once, after
backlight.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/roof_edge.py

Two smooth surfaces are fitted, the roof's height (with the visor's top) and the window's; the edge is where they
meet, a few centimetres ahead of the visor's old face. The faces round it are cut along a plane square to the window
through that line, the vertices are moved in height onto the lower of the two surfaces (the edge is convex), and the
faces behind the plane are painted glass inside the window's sides, the rest paint. The move fades out towards the
pillars and along the car. The visor's open underside moves with it where it is near the surfaces (it faces down, so
the game culls it) and stays where it lies deeper under the roof.
"""

import bmesh
import bpy
import numpy as np

HALF, FADE_X = 0.5, 0.58  # full move inside HALF, none outside FADE_X
ZONE, FADE_Z = (-1.22, -1.02), 0.06  # the edge's band along the car, and the fade beyond it
NEAR = 0.04  # vertices further below the surfaces than this are the visor's underside
SIDE = (0.5, 0.835)  # the window's sides: |x| + k y < d (convert.BACKLIGHT_SIDE)

me = bpy.data.objects['body'].data
mats = [m.name for m in me.materials]
paint, glass = mats.index('paint'), mats.index('glass')
bm = bmesh.new()
bm.from_mesh(me)


def car(v):
    return np.array((v.co.x, v.co.z, -v.co.y))


def terms(x, z):
    x, z = np.atleast_1d(x), np.atleast_1d(z)
    return np.stack([np.ones_like(x), z, z * z, x * x, x * x * z, x ** 4], 1)


def fit(test):
    c = np.array([car(v) for v in bm.verts if test(v)])
    coef, *_ = np.linalg.lstsq(terms(c[:, 0], c[:, 2]), c[:, 1], rcond=None)
    print(f'roof edge: fitted on {len(c)} vertices')
    return lambda x, z: terms(x, z) @ coef


only = lambda v, m: all(f.material_index == m for f in v.link_faces)  # noqa: E731
roof = fit(lambda v: only(v, paint) and abs(v.co.x) < 0.5 and -1.15 < -v.co.y < -0.5 and v.co.z > 0.8
           and v.normal.z > 0.9)
window = fit(lambda v: only(v, glass) and abs(v.co.x) < 0.4 and -1.45 < -v.co.y < -1.25)

# The edge's line, and the plane square to the window through it.
xs, zs = np.linspace(-0.4, 0.4, 9), np.linspace(-1.3, -0.95, 701)
line = []
for x in xs:
    gap = roof(np.full_like(zs, x), zs) - window(np.full_like(zs, x), zs)
    z = zs[np.argmin(np.abs(gap))]
    line.append((float(roof(x, z)[0]), z))
line = np.array(line)
g = np.array([car(v) for v in bm.verts if only(v, glass) and abs(v.co.x) < 0.4 and -1.45 < -v.co.y < -1.25])
up = np.array((np.polyfit(g[:, 2], g[:, 1], 1)[0], 1.0))
up /= np.linalg.norm(up)  # up the window, as (y, z)
at = float(np.median(line @ up))
print(f'roof edge: line at z {line[:, 1].min():.3f}..{line[:, 1].max():.3f}, y {line[:, 0].mean():.3f}')


def weight(c):
    wx = np.clip((FADE_X - abs(c[0])) / (FADE_X - HALF), 0, 1)
    wz = np.clip(min(c[2] - (ZONE[0] - FADE_Z), (ZONE[1] + FADE_Z) - c[2]) / FADE_Z, 0, 1)
    w = wx * wz
    return w * w * (3 - 2 * w)


def zone(f):
    p = f.calc_center_median()
    c = np.array((p.x, p.z, -p.y))
    return weight(c) > 0 and c[1] > 0.7 and f.material_index in (paint, glass)


faces = [f for f in bm.faces if zone(f)]
bmesh.ops.bisect_plane(bm, geom=faces + list({e for f in faces for e in f.edges}) +
                       list({v for f in faces for v in f.verts}),
                       plane_co=(0, -up[1] * at, up[0] * at), plane_no=(0.0, -up[1], up[0]), dist=1e-5)
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])

moved = []
for v in bm.verts:
    c = car(v)
    w = weight(c)
    if w == 0 or c[1] < 0.7 or not all(f.material_index in (paint, glass) for f in v.link_faces):
        continue
    target = min(roof(c[0], c[2])[0], window(c[0], c[2])[0])
    if c[1] < target - NEAR:
        continue
    dy = w * (target - c[1])
    v.co.z += dy
    moved.append(abs(dy))
print(f'roof edge: moved {len(moved)} vertices, median {np.median(moved) * 1000:.1f} mm, '
      f'largest {max(moved) * 1000:.0f} mm')

recoloured = 0
for f in bm.faces:
    if not zone(f):
        continue
    p = f.calc_center_median()
    c = (p.x, p.z, -p.y)
    side = glass if up @ (c[1], c[2]) < at and abs(c[0]) + SIDE[0] * c[1] < SIDE[1] else paint
    recoloured += f.material_index != side
    f.material_index = side
print(f'roof edge: {recoloured} faces recoloured')
bm.to_mesh(me)
bm.free()
me.update()
me.set_sharp_from_angle(angle=0.7)
bpy.ops.wm.save_mainfile()
