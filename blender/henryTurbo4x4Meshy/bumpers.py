"""
Irons the lumps out of a bumper in henryTurbo4x4.blend, which convert.py left from the AI-generated mesh, and
saves the file. Run once per bumper; the .blend is the source after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/bumpers.py -- front|rear

A clean bumper surface is swept from a plan outline (the face from the middle round the corner and along the
side) and a profile (inset from the face against height), both measured on the old bumper. Every bumper
vertex is moved onto it and the vertices are spread out evenly over it; the seam vertices move with the
body's, so no gap opens, and the lamps and plate sitting on the bumper move with the face under them.

The front bumper then gets the details of the reference car and the high-resolution Meshy model: a groove
running round it above the fog lamps, a black lip stepping out along the bottom, a recessed intake with slats
below the plate, and the fog lamps sunk into pockets. The smooth bumper is cut along the edges of these (as
convert.py cuts the colour fields), so they come out straight, and the details are pushed in or out from there.
"""

import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# Front details in car coordinates (x left, y up, z forward).
GROOVE, GROOVE_DEPTH = (-0.115, -0.125, -0.135), 0.012  # y of its upper edge, bottom and lower edge
INTAKE_X, INTAKE_Y, INTAKE_DEPTH = 0.42, (-0.375, -0.305), 0.035
SLATS_X, SLAT_W = (-0.21, 0.0, 0.21), 0.014
LIP_Y, LIP_OUT = (-0.383, -0.39), 0.015  # the step out to the lip, which is black below it
FOG_POCKET = 0.02

BUMPERS = {
    # Gently bowed rear face, rounded corners, straight sides; rounded top, flat face, the lower edge curling under.
    'rear': {
        'part': 'body_bumper_rear',
        'plan': [(-0.3, -2.560), (0, -2.570), (0.3, -2.560), (0.55, -2.540), (0.70, -2.515), (0.78, -2.46),
                 (0.805, -2.38), (0.82, -2.25), (0.835, -2.05), (0.85, -1.80)],
        'profile': [(0.05, 0.0), (0.045, -0.035), (0.012, -0.065), (0.0, -0.10), (0.0, -0.20), (0.02, -0.245),
                    (0.06, -0.285), (0.13, -0.315), (0.24, -0.34), (0.40, -0.355), (0.55, -0.36)],
        'units': [],
    },
    # Flat front face with the corners wrapping round to the arches; upright above the fog lamps, leaning back
    # below them to the lower edge. The face stands 0.80 m ahead of the front axle, as on the blueprint; the
    # converted bumper's face was 6 cm short of that (only a lump on it reached the nose).
    'front': {
        'part': 'body_bumper_front',
        'plan': [(-0.3, 1.892), (0, 1.895), (0.3, 1.892), (0.5, 1.88), (0.62, 1.855), (0.70, 1.805), (0.76, 1.735),
                 (0.80, 1.65), (0.825, 1.558), (0.84, 1.45), (0.845, 1.35)],
        'profile': [(0.03, -0.02), (0.02, -0.055), (0.006, -0.09), (0.0, -0.14), (0.0, -0.21), (0.01, -0.27),
                    (0.03, -0.33), (0.055, -0.38), (0.085, -0.425), (0.13, -0.445), (0.25, -0.45)],
        'units': ['foglight_L', 'foglight_R', 'plate_front'],
    },
}


def to_car(v):
    return Vector((v.x, v.z, -v.y))


def to_blender(x, y, z):
    return Vector((x, -z, y))


def chaikin(p, n=4):
    p = np.array(p, float)
    for _ in range(n):
        q = [p[0]]
        for a, b in zip(p, p[1:]):
            q += [0.75 * a + 0.25 * b, 0.25 * a + 0.75 * b]
        p = np.array(q + [p[-1]])
    return p


def resample(p, n):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    t = np.linspace(0, d[-1], n)
    return np.stack([np.interp(t, d, p[:, i]) for i in range(p.shape[1])], 1)


def surface(plan, profile):
    plan = resample(chaikin(plan), 160)
    plan = plan[plan[:, 0] >= 0]
    plan = np.vstack([plan[::-1] * [-1, 1], plan])
    prof = resample(chaikin(profile), 60)
    t = np.gradient(plan, axis=0)
    t /= np.linalg.norm(t, axis=1)[:, None]
    n = np.stack([-t[:, 1], t[:, 0]], 1)
    mid = len(n) // 2
    if n[mid][1] * plan[mid][1] > 0:  # inward: towards the middle of the car
        n = -n
    verts = [to_blender(px + nx * s, y, pz + nz * s) for (px, pz), (nx, nz) in zip(plan, n) for s, y in prof]
    nv = len(prof)
    faces = [(i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j + 1, i * nv + j + 1)
             for i in range(len(plan) - 1) for j in range(nv - 1)]
    return BVHTree.FromPolygons(verts, faces)


def smooth(bm, bb, tree, cfg):
    """Moves the bumper onto the surface and spreads its vertices evenly over it; the seam's body vertices follow."""
    kd = KDTree(len(bb.verts))
    for i, v in enumerate(bb.verts):
        kd.insert(v.co, i)
    kd.balance()
    bb.verts.ensure_lookup_table()
    twin = {v: bb.verts[j] for v in bm.verts for _, j, d in [kd.find(v.co)] if d < 1e-4}
    # Seams and the edges of the black holes under the lamps and plate stay put on the surface; sliding them
    # would move the holes out from under their units.
    black = [m.name for m in bpy.data.objects[cfg['part']].data.materials].index('black')
    verts = list(bm.verts)
    pinned = [v.is_boundary or any(f.material_index == black for f in v.link_faces) for v in verts]
    nb = [[verts.index(e.other_vert(v)) for e in v.link_edges] for v in verts]
    p = [tree.find_nearest(v.co)[0] for v in verts]
    # Spread the decimated triangles evenly over the surface instead of crowding into slivers.
    for _ in range(15):
        p = [c if pinned[i] else tree.find_nearest(c.lerp(sum((p[j] for j in nb[i]), Vector()) / len(nb[i]), 0.5))[0]
             for i, c in enumerate(p)]
    for v, c in zip(verts, p):
        v.co = c
        if v in twin:
            twin[v].co = c
    # The units on the bumper go onto the new face, 5 mm out along their normal as convert.py's lamp_unit put them.
    for name in cfg['units']:
        o = bpy.data.objects[name]
        m = o.matrix_world
        out = (m.to_3x3() @ sum((f.normal * f.area for f in o.data.polygons), Vector())).normalized()
        for v in o.data.vertices:
            v.co = m.inverted() @ (tree.find_nearest(m @ v.co)[0] + out * 0.005)
        o.data.update()


# --- The front's details -----------------------------------------------------------------------------------


def cut(bm):
    """Cuts the bumper along the groove, the lip and round the intake."""
    band = lambda c: INTAKE_Y[0] - 0.03 < c.y < INTAKE_Y[1] + 0.03 and abs(c.x) < INTAKE_X + 0.1  # noqa: E731
    planes = [((0, 1, 0), y, None) for y in (*GROOVE, *INTAKE_Y, *LIP_Y)] + [((s, 0, 0), INTAKE_X, band) for s in (1, -1)]
    for n, d, zone in planes:
        n = Vector(n)
        faces = [f for f in bm.faces if zone is None or zone(to_car(f.calc_center_median()))]
        geom = faces + list({e for f in faces for e in f.edges}) + list({v for f in faces for v in f.verts})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=to_blender(*(n * d)), plane_no=to_blender(*n))


def stitch(bm, bb):
    """Splits the body's seam edges where the cuts put new vertices on the bumper's edge, so the seam stays closed.
    Returns the body's vertex for each bumper vertex on the seam."""
    for v in [v for v in bm.verts if v.is_boundary]:
        for e in [e for e in bb.edges if e.is_boundary]:
            a, b = (u.co for u in e.verts)
            t = (v.co - a).dot(b - a) / (b - a).length_squared
            if 1e-4 < t < 1 - 1e-4 and (a.lerp(b, t) - v.co).length < 1e-5:
                bmesh.utils.edge_split(e, e.verts[0], t)[1].co = v.co.copy()
                break
    kd = KDTree(len(bb.verts))
    for i, v in enumerate(bb.verts):
        kd.insert(v.co, i)
    kd.balance()
    bb.verts.ensure_lookup_table()
    return {v: bb.verts[j] for v in bm.verts if v.is_boundary for _, j, d in [kd.find(v.co)] if d < 1e-5}


def outward(tree, co):
    """The surface's outward direction at a point, level (car coordinates)."""
    n = to_car(tree.find_nearest(co)[1])
    n.y = 0
    c = to_car(co)
    return n.normalized() if n.dot(Vector((c.x, 0, c.z))) > 0 else -n.normalized()


def recess(bm, faces, depth, mat):
    """Pushes the faces straight back into the bumper, with walls round them, all in one material."""
    ret = bmesh.ops.extrude_face_region(bm, geom=faces)
    bmesh.ops.delete(bm, geom=faces, context='FACES')  # the extrusion leaves the originals, flipped, in front
    new = [g for g in ret['geom'] if isinstance(g, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=new, vec=to_blender(0, 0, -depth))
    for f in {f for v in new for f in v.link_faces}:
        f.material_index = mat


def details(bm, bb, tree, mats):
    cut(bm)
    twin = stitch(bm, bb)
    for v in bm.verts:
        y = to_car(v.co).y
        if abs(y - GROOVE[1]) < 1e-5:
            v.co -= to_blender(*outward(tree, v.co)) * GROOVE_DEPTH
        elif y < LIP_Y[1] + 1e-5:
            v.co += to_blender(*outward(tree, v.co)) * LIP_OUT
        if v in twin:
            twin[v].co = v.co
    black, paint = mats.index('black'), mats.index('paint')
    centre = lambda f: to_car(f.calc_center_median())  # noqa: E731
    for f in bm.faces:
        if centre(f).y < LIP_Y[1]:
            f.material_index = black
    recess(bm, [f for f in bm.faces if abs(centre(f).x) < INTAKE_X and INTAKE_Y[0] < centre(f).y < INTAKE_Y[1]],
           INTAKE_DEPTH, black)
    # Slats across the intake, from its floor to the face.
    y, h = sum(INTAKE_Y) / 2, INTAKE_Y[1] - INTAKE_Y[0]
    for x in SLATS_X:
        z = to_car(tree.find_nearest(to_blender(x, y, 3))[0]).z - INTAKE_DEPTH / 2
        ret = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(to_blender(x, y, z)) @ Matrix.Diagonal((SLAT_W, INTAKE_DEPTH, h, 1)))
        for f in {f for v in ret['verts'] for f in v.link_faces}:
            f.material_index = paint
    # The fog lamps sink into pockets: the black holes under them go back, and the lamps with them.
    recess(bm, [f for f in bm.faces if f.material_index == black and abs(centre(f).x) > 0.45 and -0.35 < centre(f).y < -0.15
                and centre(f).z > 1.6], FOG_POCKET, black)
    for name in ('foglight_L', 'foglight_R'):
        bpy.data.objects[name].location += to_blender(0, 0, -FOG_POCKET)


def main(name):
    cfg = BUMPERS[name]
    tree = surface(cfg['plan'], cfg['profile'])
    bump = bpy.data.objects[cfg['part']].data
    body = bpy.data.objects['body'].data
    bm, bb = bmesh.new(), bmesh.new()
    bm.from_mesh(bump)
    bb.from_mesh(body)
    smooth(bm, bb, tree, cfg)
    if name == 'front':
        details(bm, bb, tree, [m.name for m in bump.materials])
    bm.to_mesh(bump)
    bb.to_mesh(body)
    bm.free()
    bb.free()
    if bump.has_custom_normals:
        bump.attributes.remove(bump.attributes['custom_normal'])
    for me in (bump, body):
        me.update()
        me.set_sharp_from_angle(angle=0.7)
    bpy.ops.wm.save_mainfile()


main(sys.argv[sys.argv.index('--') + 1])
