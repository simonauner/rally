"""Henry Lens body details, after scaling. Dimensions in car millimetres."""
from math import cos, pi, sin, tau

import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt


# Longitudinal position, inner and outer shoulder (half width, height).
# The rear shelf runs into the bumper corner, the front one into the headlamp.
FRONT = [
    (865, 820, 300, 831, 291), (950, 813, 329, 841, 319),
    (1050, 805, 347, 852, 337), (1150, 797, 352, 855, 342),
    (1257, 784, 347, 855, 335), (1350, 772, 332, 851, 318),
    (1450, 764, 302, 842, 287), (1530, 760, 269, 824, 254),
    (1600, 756, 232, 785, 220), (1640, 751, 209, 761, 201),
]
REAR = [
    (-1710, 782, 272, 794, 263), (-1650, 793, 307, 830, 296),
    (-1580, 800, 339, 857, 329), (-1480, 809, 363, 870, 353),
    (-1359, 815, 370, 874, 360), (-1240, 820, 364, 876, 353),
    (-1140, 825, 345, 873, 333), (-1060, 831, 303, 862, 292),
    (-990, 838, 258, 848, 248),
]


def section(rows, d):
    i = next((i for i in range(len(rows)-1) if rows[i+1][0] >= d), len(rows)-2)
    a, b, c, e = (Vector(rows[j][1:]) for j in (max(0, i-1), i, i+1, min(i+2, len(rows)-1)))
    span = rows[i+1][0]-rows[i][0]
    t = (d-rows[i][0])/span
    m = (c-a)*span/(rows[i+1][0]-rows[max(0, i-1)][0])
    n = (e-b)*span/(rows[min(i+2, len(rows)-1)][0]-rows[i][0])
    x, y, w, h = b.lerp(c, t*t*(3-2*t)) + t*(1-t)*((1-t)*m-t*n)
    return [(x-6, y+7), (x, y+1), (x+5, y-1), (w-5, h+1), (w, h-1), (w+4, h-7)]


def shoulders():
    for part, rows in [('wing', FRONT), ('quarter', REAR)]:
        for side, tag in [(1, 'L'), (-1, 'R')]:
            mesh = bpy.data.objects['body_'+part+'_'+tag].data
            bm = bmesh.new()
            bm.from_mesh(mesh)
            shade = bm.verts.layers.float_vector['shade']
            paint = mesh.materials.find('paint')
            skin = {f for f in bm.faces if f.material_index == paint and not mesh.attributes['lip'].data[f.index].value}

            def project(v):
                return Vector((-v.co.y, side*v.co.x-v.co.z))*1000

            def inside(v):
                d, t = project(v)
                if not rows[0][0] < d < rows[-1][0] or abs(v.co.x) < .68:
                    return False
                (x, y), *_, (w, h) = section(rows, d)
                return x-y-48 < t < w-h+65 and all(f in skin for f in v.link_faces)

            old = {f for v in bm.verts if inside(v) for f in v.link_faces}
            border = {e for f in old for e in f.edges if len(set(e.link_faces) & old) == 1}
            ring = [min((v for e in border for v in e.verts), key=lambda v: v.index)]
            while border:
                e = next(e for e in ring[-1].link_edges if e in border)
                border.remove(e)
                ring.append(e.other_vert(ring[-1]))
            assert ring.pop() == ring[0] and len(set(ring)) == len(ring)
            cast = BVHTree.FromBMesh(bm) if part == 'quarter' else None
            bmesh.ops.delete(bm, geom=list(old), context='FACES')
            uv = list(map(project, ring))
            verts = ring.copy()
            rails = []
            prev = {}
            runs = [[] for _ in range(6)]
            fixed = {}
            for d in range(rows[0][0]+24, rows[-1][0]-12, 32):
                cuts = sorted(a.lerp(b, (d-a.x)/(b.x-a.x)).y for a, b in zip(uv[:len(ring)], uv[1:len(ring)]+uv[:1])
                              if min(a.x,b.x) <= d < max(a.x,b.x))
                row = section(rows, d)
                fade = min(1, (d-rows[0][0])/110, (rows[-1][0]-d)/110)
                fade = fade*fade*(3-2*fade)
                if cast:
                    # Ease both position and shading back into the parent panel.
                    # Project along the diagonal so the triangulation stays monotone.
                    fade = weight(min(d-rows[0][0], rows[-1][0]-d)/155)
                current = {}
                for j, (x, y) in enumerate(row):
                    if len(cuts) != 2 or not cuts[0]+5 < x-y < cuts[1]-5:
                        continue
                    point = Vector((side*x/1000, -d/1000, y/1000))
                    if cast and fade < 1:
                        ray = Vector((side, 0, 1))
                        hit, base, _, _ = cast.ray_cast(point+.1*ray, -ray)
                        if hit:
                            point = hit.lerp(point, fade)
                    v = bm.verts.new(point)
                    current[j] = len(verts)
                    if j in prev:
                        rails.append((prev[j], len(verts)))
                    verts.append(v)
                    uv.append(project(v))
                    dx, dy = (Vector(section(rows,d+1)[j])-Vector(section(rows,d-1)[j]))/2
                    tilt = min(.55, (row[2][1]-row[3][1])/(row[3][0]-row[2][0]))
                    nx = (.68, .42, tilt+.04, tilt+.03, .59, .975)[j]
                    ny = (1-nx*nx)**.5
                    normal = Vector((side*nx, dx*nx+dy*ny, ny)).normalized()
                    if cast and fade < 1 and hit:
                        normal = base.lerp(normal, fade).normalized()
                    fixed[v] = (normal, 1 if cast else fade)
                    runs[j].append(v)
                prev = current
            if cast:
                # Average along each break without softening the edge across it.
                for run in runs:
                    for _ in range(3):
                        normals = [fixed[v][0] for v in run]
                        for i, v in enumerate(run[1:-1], 1):
                            fixed[v] = ((normals[i-1]+normals[i]*2+normals[i+1]).normalized(), 1)
            out = delaunay_2d_cdt(uv, rails, [list(range(len(ring)))], 1, 1e-5)
            assert len(out[0]) == len(verts)
            mapped = [verts[ids[0]] for ids in out[3]]
            faces = []
            for tri in out[2]:
                f = bm.faces.new([mapped[i] for i in (tri if side == 1 else tri[::-1])])
                f.material_index = paint
                faces.append(f)
            bm.normal_update()
            assert all(e.is_contiguous for f in faces for e in f.edges)
            for v, (n, fade) in fixed.items():
                # Soften the reflection as the shelf runs out into the upper panel.
                area = sum((f.normal*f.calc_area() for f in v.link_faces), Vector())
                v[shade] = area.normalized().lerp(n, fade).normalized()
            bm.to_mesh(mesh)
            bm.free()
            mesh.update()


def cut(bm, height):
    """Split the surface across a horizontal styling line, avoiding slivers at existing samples."""
    for v in bm.verts:
        if abs(v.co.z-height) < .001:
            v.co.z = height
    bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces],
                           plane_co=(0, 0, height), plane_no=(0, 0, 1), dist=1e-6)


def edit(name, shape):
    mesh = bpy.data.objects[name].data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    shape(bm)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()


def rear_fold(bm):
    # The cast bumper halves share coordinates along the centreline but have separate
    # vertices. Join them before cutting the fold so both sides share its new edges.
    centre = [v for v in bm.verts if abs(v.co.x) < 1e-6]
    bmesh.ops.remove_doubles(bm, verts=centre, dist=1e-6)
    # The return runs into the top of the lamp pockets and fades towards the wheel.
    for y in (-.039, -.052, -.059, -.071):
        cut(bm, y)
    shade = bm.verts.layers.float_vector['shade']
    for v in bm.verts:
        _, depth, y = v.co
        strength = min(1, max(0, (depth-1.72)/.18))
        if not -.115 < y < .08 or not strength:
            continue
        normal = v[shade].copy()
        if y >= -.05201:
            v.co.y += strength*.009*(.08-y)/.132
        elif y >= -.05901:
            v.co.y += strength*.009*(y+.059)/.007
        if -.05901 < y < -.03901:
            target = normal.y*(.25 if y > -.055 else -2.05)
            normal.z += strength*(target-normal.z)
            v[shade] = normal.normalized()

        # Lift the middle of the crease, easing back to the original lamp
        # pockets. Keep both edges of the bumper and the exhaust cutout fixed.
        lift = weight((.595-abs(v.co.x))/.235)
        v.co.z += .015*lift*weight((.08-y)/.11)*weight((y+.115)/.055)


def rear_lights(name):
    obj = bpy.data.objects[name]
    if name.endswith('_R'):
        clear = bpy.data.materials.get('reverse') or bpy.data.materials.new('reverse')
        clear.diffuse_color = (.85, .83, .8, 1)
        obj.data.materials.append(clear)

    def split(bm):
        # The top strip is red across both units. Only the right lower glass is clear.
        for h in (-.086, -.090):
            cut(bm, h-obj.location.z)
        # Keep the pocket outline. Set the smaller lens on a thin black surround.
        border = [e for e in bm.edges if e.is_boundary]
        rim = {v: bm.verts.new(v.co.copy()) for v in set(v for e in border for v in e.verts)}
        for v in set(bm.verts)-set(rim.values()):
            v.co.x *= .95
            v.co.z *= .91
            v.co.y = v.co.y*.94+.003
        for f in bm.faces:
            y = f.calc_center_median().z + obj.location.z
            if -.090 < y < -.086:
                f.material_index = 1
            elif y < -.090 and name.endswith('_R'):
                f.material_index = 2
        for e in border:
            loop = e.link_loops[0]
            a, b = loop.vert, loop.link_loop_next.vert
            bm.faces.new([b, a, rim[a], rim[b]]).material_index = 1
            e.smooth = False

    edit(name, split)


def round_silencer(bm):
    # Only the transverse silencer uses dark metal. Round its four longitudinal
    # edges while keeping both end faces flat and the pipe attachment fixed.
    dark = bpy.data.objects['exhaust'].data.materials.find('dark')
    edges = [e for e in bm.edges if all(f.material_index == dark for f in e.link_faces)]
    bm.normal_update()
    bmesh.ops.dissolve_edges(bm, edges=[e for e in edges if e.calc_face_angle(1) < .001])
    corners = [e for e in edges if e.is_valid and abs((e.verts[0].co-e.verts[1].co).normalized().y) > .999]
    assert len(corners) == 4
    bevel = bmesh.ops.bevel(bm, geom=corners, affect='EDGES', offset=.030, segments=5, profile=.5)
    for face in bevel['faces']:
        face.smooth = True


def tailpipe(bm):
    obj = bpy.data.objects['exhaust']
    # Keep the cast assembly origin used by damage and exhaust placement, but replace
    # its two closed cylinders with a thin rolled rim and a recessed bore.
    remove = {v for v in bm.verts if (v.co+obj.location).y > 1.910}
    # Follow the two connected shells to their front ends, keeping the angled feed pipe intact.
    remove.update(e.other_vert(v) for v in list(remove) for e in v.link_edges)
    assert len(remove) == 64
    bmesh.ops.delete(bm, geom=list(remove), context='VERTS')
    rings = []
    for radius, depth in [(31, 1862), (31, 1910), (28, 1910), (28, 1875)]:
        ring = []
        for i in range(24):
            a = tau*i/24
            y = radius*sin(a)
            p = Vector((-522+radius*cos(a), depth+(.50*y if depth == 1910 else 0), -166+y))
            ring.append(bm.verts.new(p/1000-obj.location))
        rings.append(ring)
    for k, (a, b) in enumerate(zip(rings, rings[1:])):
        for i in range(len(a)):
            f = bm.faces.new([a[i-1], b[i-1], b[i], a[i]])
            f.material_index = 1 if k < 2 else 2
            f.smooth = k != 1
    bm.faces.new(rings[0]).material_index = 1
    bm.faces.new(rings[-1][::-1]).material_index = 2
    for ring in rings:
        for i, v in enumerate(ring):
            bm.edges.get((v, ring[i-1])).smooth = False


def rear():
    edit('body_bumper_rear', rear_fold)
    for name in ('rearfog_L', 'rearfog_R'):
        rear_lights(name)
    edit('exhaust', tailpipe)
    edit('exhaust', round_silencer)


def weight(t):
    t = min(1, max(0, t))
    return t*t*(3-2*t)


def front_apron(bm):
    # Widen the two brake ducts with their inner walls. Blend back to the untouched
    # centre intake, wheel arch and mounting edge. Roll the bottom lip outwards.
    for y in (-.209, -.228):
        cut(bm, y)
    shade = bm.verts.layers.float_vector['shade']
    for v in bm.verts:
        x, depth, y = v.co
        w = abs(x)
        if depth > -1.68:
            continue
        duct = weight((.194-abs(w-.605))/.100)*weight((.091-abs(y+.132))/.044)
        v.co.x += duct*.18*(w-.605)*(1 if x > 0 else -1)
        v.co.z += duct*.22*(y+.132)
        # Keep the end of the flare tangent to the arch and the centre flat under the plate.
        lip = weight((w-.18)/.27)*weight((.845-w)/.12)
        v.co.y -= .024*lip*weight((-y-.184)/.046)
        if -.24 < y < -.184:
            n = v[shade].copy()
            n.z -= n.y*lip*(.32 if y > -.222 else .12)
            v[shade] = n.normalized()


def tube(bm, path, radius, material, up=(0, -1, 0)):
    """Sweep a circular tube along a bent cooler line or straight brace in car coordinates."""
    points = [Vector((x, -z, y))/1000 for x, y, z in path]
    rings = []
    for i, p in enumerate(points):
        axis = (points[min(i+1, len(points)-1)]-points[max(i-1, 0)]).normalized()
        u = Vector(up).cross(axis).normalized()
        v = axis.cross(u)
        ring = [bm.verts.new(p + radius/1000*(cos(j*tau/8)*u+sin(j*tau/8)*v)) for j in range(8)]
        if rings:
            prev = rings[-1]
            for j in range(8):
                f = bm.faces.new([prev[j-1], prev[j], ring[j], ring[j-1]])
                f.material_index = material
                f.smooth = True
        rings.append(ring)
    for end in (rings[0][::-1], rings[-1]):
        bm.faces.new(end).material_index = material
        for j in range(8):
            bm.edges.get((end[j-1], end[j])).smooth = False


def cooler(bm):
    chrome = bpy.data.objects['body_intake'].data.materials.find('chrome')
    # Supply and return behind the crossed stays. The bends alternate sides.
    line = [(-308, -27), (301, -27)]
    for i, (x, y) in enumerate(((301, -42), (-310, -72), (301, -102))):
        for j in range(1, 7):
            line.append((x+(-1)**i*15*sin(pi*j/6), y+15*cos(pi*j/6)))
        line.append(((-310, 301, -308)[i], y-15))
    tube(bm, [(x, y, 1976) for x, y in line], 5, chrome)
    # Both ends turn into the core behind the left edge of the opening as seen head on.
    for h in (-27, -117):
        elbow = [(-301, h, 1976)]
        elbow += [(-315-13*sin(j*pi/10), h, 1963+13*cos(j*pi/10)) for j in range(6)]
        elbow.append((-328, h, 1940))
        tube(bm, elbow, 7, chrome, (0, 0, 1))
    for side in (-1, 1):
        for h in (-27, -57, -87, -117):
            # The hose ferrules are on the car's left. The other end has
            # shorter swages before the return bends.
            x = 278 if side == 1 else -261
            width = 17 if side == 1 else 8
            tube(bm, [(x-width, h, 1976), (x+width, h, 1976)], 7, chrome)
            if side == 1:
                for edge in (x-width, x+width):
                    tube(bm, [(edge-2, h, 1976), (edge+2, h, 1976)], 9, chrome)
        tube(bm, [(side*379, 17, 1989), (0, -85, 2006+side*7),
                  (-side*246, -153, 1994)], 4, chrome)


def front():
    edit('body_bumper_front', front_apron)
    # Tuck the mesh under the bonnet edge. The old upper row showed through above the lip.
    for v in bpy.data.objects['body_grille'].data.vertices:
        if v.co.z > .220:
            v.co.z = .201-.12*v.co.x**2
            v.co.y += .019
    intake = bpy.data.objects['body_intake'].data
    intake.materials.append(bpy.data.materials['chrome'])
    edit('body_intake', cooler)
