"""Loft the front wings between the measured bonnet, wheel and lamp seams."""
import bpy
import bmesh
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt
from soraRally.front_bumper import spline

# Distance forward, inner and outer shoulder (half width, height), in mm.
# img-front-detail: the shelf dies away at the lamp and the A pillar.
SECTIONS = [
    (660, 828, 316, 838, 299),
    (750, 825, 328, 848, 315),
    (850, 811, 342, 884, 329),
    (980, 797, 349, 904, 335),
    (1100, 789, 345, 908, 331),
    (1220, 782, 332, 908, 318),
    (1340, 775, 312, 897, 295),
    (1450, 768, 285, 865, 263),
    (1550, 758, 247, 805, 224),
    (1630, 744, 213, 760, 197),
    (1660, 736, 202, 741, 191),
]


def section(d):
    x, z, w, h = [spline([(row[0], row[k]) for row in SECTIONS], d) for k in range(1, 5)]
    # Tight radii at the two tangent breaks. Keep the centre nearly planar.
    return [(x-11, z+9), (x, z+2), (x+9, z-1),
            ((x+w)/2, (z+h)/2+1), (w-8, h+2), (w, h), (w+5, h-6)]


def rebuild_wings():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_wing_'+suffix].data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.verts.ensure_lookup_table()
        shade = bm.verts.layers.float_vector['shade']
        # The cast's first loop contains every shared perimeter point.
        skin = {p.index for p in mesh.polygons if not mesh.attributes['lip'].data[p.index].value}
        boundary = [bm.verts[i] for i in range(96)]
        assert all(bm.edges.get((boundary[i-1], v)) for i, v in enumerate(boundary))
        old = [v for v in bm.verts if v.index >= len(boundary) and any(f.index in skin for f in v.link_faces)]

        def xyz(v):
            return Vector((side*v.co.x, -v.co.y, v.co.z))*1000

        # Keep the lower skirt, repeater seat and the small cap by the lamp.
        saved = [(v.co.copy(), v[shade].copy()) for v in old if (xyz(v).y < 800 and xyz(v).z < 260)
                or xyz(v).y > 1640 or (xyz(v).y < 700 and xyz(v).z > 365)]
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index in skin], context='FACES_ONLY')
        bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context='EDGES')
        coords = [xyz(v) for v in boundary]
        def limits(d):
            cuts = [a.lerp(b, (d-a.y)/(b.y-a.y)) for a,b in zip(coords, coords[1:]+coords[:1])
                    if min(a.y,b.y) <= d < max(a.y,b.y)]
            return sorted(cuts, key=lambda p:p.x-p.z)

        verts = list(boundary)
        for co, normal in saved:
            v = bm.verts.new(co)
            v[shade] = normal
            verts.append(v)
        crest = {}
        blend = {}
        edges = []
        prev = {}
        for d in (698, 741, 785, 825, 870, 920, 970, 1020, 1070, 1120, 1170, 1220,
                  1270, 1320, 1370, 1415, 1450, 1480, 1510, 1540, 1570, 1600, 1630):
            top, bottom = limits(d)
            row = section(d)
            if d < 785 or d >= 1630:
                row = [row[i] for i in (0, 1, 5, 6)]
            a, b = row[0], row[-1]
            row.insert(0, ((a[0]+top.x)/2, (a[1]+top.z)/2+6))
            if d >= 825:
                for t in (.22, .52, .8):
                    bulge = min(6, (b[1]-bottom.z)*.045)*4*t*(1-t)
                    row.append((b[0]+t*(bottom.x-b[0])+bulge, b[1]+t*(bottom.z-b[1])))
            current = {}
            for j,(x,z) in enumerate(row):
                idx = len(verts)
                if len(row) == 11 and 1 <= j <= 7:
                    current[j] = idx
                    if j in prev:
                        edges.append((prev[j], idx))
                v = bm.verts.new((side*x/1000, -d/1000, z/1000))
                verts.append(v)
                if len(row) == 11 and 1 <= j <= 7:
                    # Differentiate the rails so the shoulder reflects continuously.
                    dx, dz = (Vector(section(d+1)[j-1])-Vector(section(d-1)[j-1]))/2
                    slope = (row[2][1]-row[6][1])/(row[6][0]-row[2][0])
                    tilt = slope/(1+slope*slope)**.5
                    nx = (.68, .42, tilt+.04, tilt, tilt+.05, .58, .94)[j-1]
                    blend[v] = min(1, (d-785)/95, (1630-d)/135)
                    nz = (1-nx**2)**.5
                    crest[v] = Vector((side*nx, dx*nx+dz*nz, nz)).normalized()
            prev = current

        # Triangulate in the wing's oblique view, retaining the longitudinal breaks.
        uv = [Vector((p.y, p.x-p.z)) for p in map(xyz, verts)]
        out = delaunay_2d_cdt(uv, edges, [list(range(len(boundary)))], 1, 1e-5)
        assert len(out[0]) == len(verts)
        mapped = [verts[ids[0]] for ids in out[3]]
        faces = []
        for tri in out[2]:
            face = bm.faces.new([mapped[i] for i in (tri if side == 1 else tri[::-1])])
            face.material_index = mesh.materials.find('paint')
            faces.append(face)
        bm.normal_update()
        # Exclude folded returns from the smooth normals around the wheel.
        skin = set(faces)
        normals = {v: sum((f.normal*f.calc_area() for f in v.link_faces if f in skin),
                          Vector()).normalized() for v in verts}
        fixed = {v: v[shade].copy() for i,v in enumerate(boundary) if not 12 <= i <= 36}
        fixed.update({v: normals[v].lerp(n, blend[v]).normalized() for v,n in crest.items()})
        for _ in range(5):
            normals.update(fixed)
            normals = {v: (n*2 + sum((normals[e.other_vert(v)] for e in v.link_edges
                        if e.other_vert(v) in normals and e.other_vert(v) not in crest), Vector())).normalized()
                       for v,n in normals.items()}
        for v,n in normals.items():
            v[shade] = fixed.get(v, n)
        assert all(e.is_contiguous for f in faces for e in f.edges)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
