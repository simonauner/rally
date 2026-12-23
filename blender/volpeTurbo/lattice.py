"""Volpe's cast lattice wheel. Dimensions in mm at the game's 300 mm tyre radius."""
from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt


def build_rim(spokes=18, bolts=5, *, backing=None):
    mesh = bpy.data.objects['wheel'].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    slots = mesh.materials
    for name in ('dark', 'black', 'chrome'):
        if slots.find(name) < 0:
            slots.append(bpy.data.materials.get(name) or bpy.data.materials.new(name))
    white, dark, black, steel = [slots.find(n) for n in ('white', 'dark', 'black', 'chrome')]
    # Preserve the tyre and its tread cuts. On a saved wheel also preserve
    # the rear closure and brake backing, both behind the removable rim.
    old = [f for f in bm.faces if f.material_index == white or
           (f.material_index in (black, dark, steel) and
            any(v.co.x > .06 and v.co.yz.length < .205 for v in f.verts))]
    bmesh.ops.delete(bm, geom=old, context='FACES_ONLY')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    made = []
    points = {}

    def point(x, r, a, centre=(0, 0)):
        pos = (x, centre[0]+r*cos(a), centre[1]+r*sin(a))
        key = tuple(round(v, 5) for v in pos)
        if key not in points:
            points[key] = bm.verts.new(tuple(v*.001 for v in pos))
        return points[key]

    def face(vs, material):
        f = bm.faces.new(vs)
        f.material_index = material
        f.smooth = True
        made.append(f)

    def band(outside, inside, material):
        for i in range(len(outside)):
            face([outside[i-1], outside[i], inside[i], inside[i-1]], material)

    def circle(x, r, count, centre=(0, 0)):
        return [point(x, r, tau*i/count, centre) for i in range(count)]

    def turn(profile, angles, material):
        rings = [[point(x, r, a) for a in angles] for x, r in profile]
        for outer, inner in zip(rings, rings[1:]):
            band(outer, inner, material)
        return rings[-1]

    # The cast recipe supplies the tyre dimensions. On an existing vehicle
    # the wheel already has its back and the plate behind the brake disc.
    if backing is not None:
        bead, back, depth, scale = backing
        face(circle(back*scale, bead*scale, 20)[::-1], black)
        band(circle(depth*scale, .1475*scale, 20), circle(depth*scale, .03*scale, 20), dark)

    # Each sector has one tapered inner window and one shorter outer
    # window. The common perimeter welds the spokes and the cross ring.
    pitch = tau/spokes
    angles = [i*pitch+t*pitch for i in range(spokes) for t in (-.5, -.25, .25)]

    def window(i, r0, r1, low, high, width):
        def polar(r, t, depth):
            return point(depth, r, pitch*(i+t))
        a, b = r0+(r1-r0)*.25, r1-(r1-r0)*.25
        perimeter = [polar(r, t, 98) for r, t in (
            (r0,-.25), (r0,-.5), (a,-.5), (b,-.5), (r1,-.5), (r1,-.25),
            (r1,.25), (r1,.5), (b,.5), (a,.5), (r0,.5), (r0,.25))]

        def opening(inset, depth):
            # Three samples per fillet, with a constant spoke width along the taper.
            loop = []
            for r, dr, sign in ((low+inset, 1, -1), (high-inset, -1, -1),
                                (high-inset, -1, 1), (low+inset, 1, 1)):
                corner = 3 if dr == 1 and low < 100 else 6
                offsets = [(0, corner), (.28*corner, .28*corner), (corner, 0)]
                if dr*sign > 0:
                    offsets.reverse()
                for radial, tangent in offsets:
                    radius = r+dr*radial
                    t = .5-(width/2+inset+tangent)/(pitch*radius)
                    loop.append(polar(radius, sign*t, depth))
            return loop

        bevel = opening(0, 98)
        edge = opening(2, 96)
        back = opening(3, 63)
        band(perimeter, bevel, white)
        band(bevel, edge, white)
        band(edge, back, dark)

    for i in range(spokes):
        window(i, 76, 144, 80, 140, 14)
        window(i, 144, 190, 148, 185, 10)

    # Rolled outer lip and inner barrel. The seat matches the existing rubber.
    turn([(96.8, 211), (96.8, 202), (100, 200), (100, 196), (98, 190)], angles, white)
    turn([(98, 190), (-17, 190)], angles, dark)
    # Cut bolt seats into the dish rather than painting circles on the hub.
    dish = turn([(98, 76), (97, 72), (89, 64)], angles, white)
    centre_ring = circle(81, 28, 24)
    loops = [dish, centre_ring]
    for i in range(bolts):
        angle = tau*i/bolts
        centre = (46*cos(angle), 46*sin(angle))
        surround = circle(83, 15, 12, centre)
        loops.append(surround)
        well = circle(79, 13, 12, centre)
        floor = circle(68, 12, 12, centre)
        band(surround, well, dark)
        band(well, floor, black)
        face(floor, black)
        shaft = circle(79, 9, 6, centre)
        head = circle(82, 7, 6, centre)
        band(circle(68, 9, 6, centre), shaft, dark)
        band(shaft, head, steel)
        face(head, steel)

    nodes, edges = [], []
    for loop in loops:
        start = len(nodes)
        nodes.extend(loop)
        edges.extend((start+i, start+(i+1)%len(loop)) for i in range(len(loop)))
    _, _, triangles, sources, _, _ = delaunay_2d_cdt([v.co.yz for v in nodes], edges, [], 0, 1e-7)
    holes = [set(loop) for loop in loops[1:]]
    for tri in triangles:
        vs = [nodes[sources[i][0]] for i in tri]
        if not any(hole.issuperset(vs) for hole in holes):
            face(vs, white)

    hub = turn([(81, 28), (87, 27), (92, 24)], [tau*i/24 for i in range(24)], dark)
    band(hub, circle(93, 21, 24), steel)
    face(circle(93, 21, 24), black)
    face(circle(94, 15, 16), steel)
    # A small recessed-looking V on the centre cap.
    crest = [point(95, 0, 0, yz) for yz in
             ((-11, 8), (-6, 8), (0, -4), (6, 8), (11, 8), (0, -12))]
    face(crest[::-1], black)
    # A short valve stem in one of the outer windows.
    a = -pitch*(spokes//4)
    valve = (182*cos(a), 182*sin(a))
    base = (188*cos(a), 188*sin(a))
    band(circle(80, 5, 8, base), circle(105, 4, 8, valve), black)
    face(circle(105, 4, 8, valve), dark)

    bm.normal_update()
    for f in made:
        for edge in f.edges:
            if len(edge.link_faces) == 2 and edge.calc_face_angle() > .48:
                edge.smooth = False
    bmesh.ops.triangulate(bm, faces=made)
    bm.to_mesh(mesh)
    bm.free()
    mesh.attributes['lip'].data.foreach_set('value', [True] * len(mesh.polygons))
    # Analytic normals keep the dish continuous across the irregular
    # triangles between the five bolt seats and the 18-spoke lattice.
    shade = mesh.attributes['shade'].data
    for f in mesh.polygons:
        if f.material_index == white and all(mesh.vertices[i].co.yz.length < .077 for i in f.vertices):
            mesh.attributes['lip'].data[f.index].value = False
            for i in f.vertices:
                _, y, z = mesh.vertices[i].co
                r = mesh.vertices[i].co.yz.length
                slope = max(0, 1-abs(r-.065)/.031)*.85
                shade[i].vector = Vector((1, -slope*y/r, -slope*z/r)).normalized()
    mesh.attributes['bridged'].data.foreach_set('value', [True] * len(mesh.vertices))
    mesh.update()
