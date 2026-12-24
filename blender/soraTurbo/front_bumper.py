"""Fair the upper bumper roll and its return beneath the coupe wings."""
import bpy
from mathutils import Vector
from soraTurbo.rear_apron import rail, fade


def rebuild_front_bumper():
    # Diagonal station = width minus distance forward. This lets the
    # cubic rails turn continuously through the headlamp corner (mm).
    belt = rail([(-160,1993),(0,2001),(163,1993),(311,1975),(434,1954),
                 (546,1925),(635,1897),(708,1862),(750,1821),(781,1771),
                 (817,1678),(846,1570),(866,1470),(874,1370),(879,1290)])
    shoulder = rail([(-160,1984),(0,1993),(162,1985),(308,1967),(428,1945),
                     (542,1915),(632,1884),(703,1850),(752,1799),(793,1728),
                     (823,1625),(847,1518),(861,1413),(875,1290)])
    seat = rail([(280,1910),(383,1889),(515,1855),(618,1820),(694,1786),
                 (755,1740),(800,1651),(833,1528),(861,1406),(870,1326),(885,1230)])
    mesh = bpy.data.objects['body_bumper_front'].data
    lip = mesh.attributes['lip']
    shade = mesh.attributes['shade']
    black = mesh.materials.find('black')
    skin = set()
    for f in mesh.polygons:
        if f.material_index != 0:
            continue
        x,y,z = f.center*1000
        if z < -42 or z > 88 or -y < 1320:
            continue
        # The return is below the rolled wing edge, inside the shut line.
        if abs(x) > 784 and -y < 1662 and z > 66 and f.normal.z > .55:
            f.material_index = black
            continue
        if (abs(x) > 350 or z < 40) and f.normal.z > -.4 and (
                abs(f.normal.x) > .3 or f.normal.y < -.2 or f.normal.z > .6):
            skin.update(f.vertices)
            lip.data[f.index].value = False

    for i in skin:
        v = mesh.vertices[i]
        x,y,z = v.co*1000
        q = abs(x)+y
        side = 1 if x >= 0 else -1
        w = fade((-y-1326)/90)*fade((z+42)/39)
        if z > 37:
            w *= fade((abs(x)-360)/92)
        if w == 0:
            continue
        # Leave vents, the grille surround and the back of the lip alone.
        top = fade((z-35)/38)
        middle = fade((z-8)/28)
        def section(u):
            return (1-top)*((1-middle)*belt(u)+middle*shoulder(u))+top*seat(u)
        diff = section(q)-(abs(x)-y)
        if abs(diff) > 36:
            continue
        if 14 < z < 59:
            shift = .5*w*max(-5,min(5,diff))
            v.co += Vector((side*shift,-shift,0))*.001
        slope = (section(q+2)-section(q-2))/4
        n = Vector((side*(1-slope),-1-slope,0)).normalized()
        # Smoothly roll away from the headlamp shelf into the vertical face.
        # The top shelf narrows into a nearly vertical return at the arch.
        shoulder_rise = .56 + 1.48*fade((-q-795)/365)
        n.z = .02+.26*fade((z+6)/31)+shoulder_rise*fade((z-18)/35)
        shade.data[i].vector = v.normal.lerp(n.normalized(),w).normalized()
    mesh.update()
    fair_lower_lip(mesh)
    fair_fog_pockets()


def fair_lower_lip(mesh):
    # Keep the recessed groove sharp. Only the exposed apron below it
    # follows this sweep; the intake floor and the end returns stay put.
    edge = rail([(-178,1992),(0,1999),(178,1992),(349,1973),(483,1950),
                 (569,1931),(641,1897),(708,1845),(765,1770),(802,1676),
                 (826,1586),(844,1506),(858,1410)])
    shade = mesh.attributes['shade']
    lip = mesh.attributes['lip']
    skin = set()
    for f in mesh.polygons:
        x,y,z = f.center*1000
        if f.material_index or -y < 1460 or z > -265 or abs(f.normal.z) > .58:
            continue
        if f.normal.y > 0 or x*f.normal.x < -5:
            continue
        skin.update(f.vertices)
        lip.data[f.index].value = False
    for i in skin:
        v = mesh.vertices[i]
        x,y,z = v.co*1000
        q = abs(x)+y
        d = (edge(q+2)-edge(q-2))/4
        n = Vector(((1 if x >= 0 else -1)*(1-d),-1-d,0)).normalized()
        n.z = -.12-.13*fade((q+1480)/640)
        w = fade((-y-1460)/95)
        shade.data[i].vector = v.normal.lerp(n.normalized(),w).normalized()
    mesh.update()


def fair_fog_pockets():
    """Follow the painted blanking plates and the rolled duct mouths on the 22B."""
    mesh = bpy.data.objects['body_bumper_front'].data
    shade, lip = mesh.attributes['shade'], mesh.attributes['lip']
    neighbours = [set() for _ in mesh.vertices]
    materials = [set() for _ in mesh.vertices]
    for e in mesh.edges:
        i, j = e.vertices
        neighbours[i].add(j)
        neighbours[j].add(i)
    for f in mesh.polygons:
        for i in f.vertices:
            materials[i].add(f.material_index)

    # Walk out from each fan to the bevel, painted edge and black backing.
    plates = set()
    for hub, spokes in enumerate(neighbours):
        if len(spokes) != 63:
            continue
        rings = [{hub}, spokes]
        for _ in range(4):
            rings.append(set.union(*(neighbours[i] for i in rings[-1])) - rings[-1] - rings[-2])
        assert all(len(r) == 63 for r in rings[1:])
        for layer, ring in enumerate(rings):
            plates.update(ring)
            # Periodic cubic B-spline at each knot. Preserve the mounting ears.
            points = {i: mesh.vertices[i].co.copy() for i in ring}
            for i, p in points.items():
                if layer:
                    a, b = neighbours[i] & ring
                    p = (points[a]+4*p+points[b])/6
                x, y, z = p*1000
                sign = 1 if x > 0 else -1
                radial = Vector((x-sign*518, 0, z+143)).normalized()
                # Reduce the visible seal to about 3 mm and round the paint over it.
                p += radial * (0, .001, .0018, .0018, 0, 0)[layer]
                mesh.vertices[i].co = p
                n = Vector((sign*(.21+.0016*(abs(x)-518)), -1, .05+.0009*(z+143)))
                shade.data[i].vector = (n+radial*(0, .016, .88, 0, 0, 0)[layer]).normalized()
    assert len(plates) == 632

    # Identify the paint/black boundary on each side, then follow its painted
    # return out to the skin. Lift the brow to follow the indicator above it.
    throat = set()
    for v in mesh.vertices:
        x, y, z = v.co*1000
        if 618 < abs(x) < 770 and y < -1740 and -210 < z < -100 and len(materials[v.index]) > 1:
            throat.add(v.index)
    assert len(throat) == 32
    rim = {j for i in throat for j in neighbours[i] if materials[j] == {0}}
    assert len(rim) == 32
    for ring in (rim, throat):
        points = {i: mesh.vertices[i].co.copy() for i in ring}
        for i, p in points.items():
            a, b = neighbours[i] & ring
            x, y, z = p*1000
            # Ease the inner corners more than the pointed outer tip.
            w = .14 if abs(x) < 635 else .07
            p = p*(1-2*w)+w*(points[a]+points[b])
            p.z += .005*fade((z+154)/34)
            mesh.vertices[i].co = p
    mesh.update()
    for f in mesh.polygons:
        if f.material_index == 0 and any(i in plates for i in f.vertices):
            lip.data[f.index].value = False
        if any(i in throat or i in rim for i in f.vertices):
            lip.data[f.index].value = True
    mesh.update()


def rebuild_indicators():
    """Wrap a crowned amber lens and its recessed rubber seat around each corner."""
    sweep = rail([(583,1889),(610,1886),(642,1881),(675,1871),(705,1856),
                  (731,1835),(754,1809),(777,1775),(793,1745),(805,1711),(809,1690)])
    for tag, side in (('L', 1), ('R', -1)):
        obj = bpy.data.objects['blinker_' + tag]
        mesh = obj.data
        points, faces, colours = [], [], []
        # Rows run from the lower gasket up to the shadow under the bumper.
        rows = [(0,-9), (.045,-1), (.085,0), (.14,1.8), (.32,3),
                (.5,3.5), (.68,3), (.86,1.8), (.915,0), (.955,-1), (1,-9)]
        cols = [(0,-9),(.009,-1),(.018,0),(.035,1)] + [
            (i/20,1.5) for i in range(1,20)] + [(.965,1),(.982,0),(.991,-1),(1,-9)]
        for j, (v, rise) in enumerate(rows):
            for i, (u, end) in enumerate(cols):
                corner = max(0, 1-min(v,1-v)*7)**2
                q = (-1246-41*v+corner*8)*(1-u)+(-938+34*v-corner*8)*u
                d = sweep(q)+1.4*(min(0,rise,end)+max(0,rise)*max(0,end)/1.5)
                z = -90+59*v+2*(1-u)-2*u
                p = Vector((side*(d+q)/2, (q-d)/2, z))/1000
                points.append(p-obj.location)
                if i and j:
                    k = len(points)-1
                    n = len(cols)
                    face = (k-n-1,k-n,k,k-1)
                    faces.append(face if side == 1 else face[::-1])
                    colours.append('amber' if 2 <= i < n-1 and 2 <= j < len(rows)-1 else 'black')
        mesh.clear_geometry()
        mesh.from_pydata(points, [], faces)
        for f, colour in zip(mesh.polygons, colours):
            f.material_index = mesh.materials.find(colour)
            f.use_smooth = True
        mesh.update()
