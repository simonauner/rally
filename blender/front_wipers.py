"""Conventional framed blades, parked on the final glass. All dimensions in mm."""
import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from cast import rod, skinned


# Spindle (lateral, forward) on the cowl, then both blade ends (lateral, height).
# Arashi has no separate cowl. Its spindle uses height on the recessed glass.
# The two Mesa versions use the silver saloon, the Brenner the white rally car.
PARKED = {
    'kvarn240': (((-147, 677), (-242, 478), (-708, 463)), ((591, 623), (506, 465), (-16, 484))),
    'ljung1600': (((-555, 578), (-519, 454), (42, 484)), ((5, 641), (97, 480), (644, 447))),
    'corbeauGt': (((-532, 491), (-498, 402), (-12, 416)), ((-144, 620), (22, 414), (593, 398))),
    'bayern3': (((-45, 845), (-106, 505), (-664, 461)), ((540, 795), (473, 480), (-81, 504))),
    'henryTurbo4x4': (((40, 631), (-87, 402), (-623, 391)), ((581, 561), (486, 394), (-43, 406))),
    'hoshi4wd': (((-524, 628), (-462, 437), (47, 454)), ((46, 678), (99, 452), (610, 427))),
    'volpeTurbo': (((-12, 869), (-69, 415), (-610, 386)), ((560, 808), (497, 394), (-37, 418))),
    'brenner5t': (((-65, 639), (-181, 508), (-663, 478)), ((573, 592), (480, 481), (-73, 517))),
    'soraTurbo': (((-548, 716), (-458, 467), (109, 489)), ((104, 805), (151, 482), (637, 462))),
    'soraRally': (((459, 790), (392, 523), (-204, 559)), ((-270, 795), (-238, 529), (-635, 486))),
    'henryHatch': (((326, 962), (236, 531), (-285, 550)), ((-304, 963), (-308, 526), (-617, 529))),
    'corbeauRally': (((-346, 842), (-335, 506), (-644, 495)), ((391, 831), (317, 511), (-304, 531))),
    'arashiTurbo': (((-547, 354), (-451, 420), (89, 445)), ((-20, 380), (118, 443), (640, 412))),
}


def fit_front_wipers(model):
    screen = bpy.data.objects['body_screen']
    obj = screen if model == 'kvarn240' else bpy.data.objects['wipers']
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    if obj == screen:
        # The delivered 240 screen also contains the arms and blades. Keep
        # the glass and the two continuous rubber surrounds exactly as cast.
        keep = {v for v in bm.verts if v.co.z > .7}
        todo = list(keep)
        while todo:
            v = todo.pop()
            for edge in v.link_edges:
                other = edge.other_vert(v)
                if other not in keep:
                    todo.append(other)
                    keep.add(other)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS')
        bm.to_mesh(mesh)
        mesh.update()
    else:
        # Arashi carries its rear wiper in the same object.
        front = [v for v in bm.verts if (obj.matrix_world @ v.co).y < 0]
        bmesh.ops.delete(bm, geom=front, context='VERTS')

    glass = screen.data
    tree = BVHTree.FromPolygons([screen.matrix_world @ v.co * 1000 for v in glass.vertices],
                                [p.vertices[:] for p in glass.polygons])
    cowl = bpy.data.objects.get('body_cowl')
    local = obj.matrix_world.inverted()
    black = mesh.materials.find('black')
    assert black >= 0

    def add(vertices, faces):
        verts = [bm.verts.new(local @ (Vector(p)/1000)) for p in vertices]
        for face in faces:
            bm.faces.new([verts[j] for j in face]).material_index = black

    def surface(xy):
        x, z = xy
        hit, normal, _, _ = tree.ray_cast((x, -2000, z), (0, 1, 0))
        assert hit is not None and normal.y < 0, (model, x, z)
        return np.array(hit)

    for pivot, start, end in PARKED[model]:
        pivot, start, end = map(np.array, (pivot, start, end))
        centre = (start+end)/2
        # Local rake of the glass, independent of the bevel at the spindle.
        up = surface(centre+[0, 30])-surface(centre)
        up /= np.linalg.norm(up)
        out = np.cross([1, 0, 0], up)

        def strip(sections):
            rings = []
            for p, low, high, width in sections:
                rings.append([p+up*w+out*h for w, h in ((-width, low), (width, low),
                                                        (width, high), (-width, high))])
            points, bands, caps = skinned(rings)
            add(points, sum(bands, caps))

        # Wiping edge, sprung bridge with two feet and the clip at its crown.
        strip((surface(xy), -1, 8, 3) for xy in np.linspace(start, end, 17))
        bridge = [(0.08, 6), (.12, 10), (.24, 11), (.30, 7), (.36, 16), (.50, 20),
                  (.64, 16), (.70, 7), (.76, 11), (.88, 10), (.92, 6)]
        strip((surface(start+t*(end-start)), h, h+6, 4) for t, h in bridge)
        clip = surface(centre)
        if cowl:
            x, forward = pivot
            hit, base, _, _ = cowl.ray_cast((x/1000, -forward/1000, 2), (0, 0, -1))
            assert hit, (model, pivot)
            hub = np.array(base)*1000
        else:
            assert model == 'arashiTurbo'
            hub = surface(pivot)
        add(*rod(hub-7*out, hub+26*out, 12, 10)[:2])
        add(*rod(clip+18*out, clip+33*out, 9, 8)[:2])
        # Tapered heel and bent arm, clear of the glass along the whole span.
        strip((hub+t*(clip-hub), h-4, h+4, width)
              for t, h, width in ((0, 21, 9), (.18, 33, 9), (.26, 36, 6),
                                  (.48, 40, 5), (.75, 36, 5), (1, 29, 5)))
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
