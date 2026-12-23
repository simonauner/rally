"""Fair the two front wing pressings after the separate parts are installed."""
import bpy
import numpy as np
from mathutils import Vector

from volpeTurbo.rear import basis


def rebuild_wings():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_wing_'+suffix].data
        shade = mesh.attributes['shade'].data
        lip = mesh.attributes['lip'].data
        paint = mesh.materials.find('paint')
        skin = {i for f in mesh.polygons if f.material_index == paint and not lip[f.index].value for i in f.vertices}
        folds = {i for f in mesh.polygons if lip[f.index].value for i in f.vertices}
        scale = np.array([side, -1, 1]) * 1000
        x, y, z = (np.array([v.co[:] for v in mesh.vertices])*scale).T
        nx, ny, nz = (np.array([s.vector[:] for s in shade])*scale/1000).T

        # Creases have duplicate paint vertices for the two different normals.
        # Move both copies together, including the ends against the door.
        _, group, counts = np.unique(np.rint(np.column_stack((x, y, z))), axis=0,
                                     return_inverse=True, return_counts=True)
        group = group.reshape(-1)
        shared = counts[group] > 1

        # Look diagonally down at the shelf. Even the almost horizontal
        # section above the tyre is single valued in this projection.
        ids = sorted(i for i in skin if nz[i] > .24 and nx[i] > .18 and z[i] > 125 and x[i] > 650)
        uv = np.column_stack((y, z-.7*x))[ids]
        offset, size = uv.min(0), np.ptp(uv, axis=0)

        def design(points):
            a, b = (basis(t, k) for t, k in zip(((points-offset)/size).T, (10, 5)))
            return (a[:, :, None]*b[:, None, :]).reshape(len(points), -1)

        mat = design(uv)
        net = np.eye(mat.shape[1]).reshape(13, 8, -1)
        bend = np.vstack([np.diff(net, 2, axis=i).reshape(-1, mat.shape[1]) for i in (0, 1)])
        values = np.column_stack((x, nx, ny, nz))[ids]
        fit = np.linalg.solve(mat.T @ mat + .012*bend.T @ bend, mat.T @ values)
        for i, (width, a, b, c) in zip(ids, mat @ fit):
            w = np.clip(min((y[i]-635)/90, (1660-y[i])/90, (350-z[i])/50), 0, 1)
            v = mesh.vertices[i]
            if i not in folds and not shared[i]:
                dx = w*np.clip(width-x[i], -4, 4)
                v.co.x += side*dx*.001
                v.co.z += .0007*dx
            n = shade[i].vector
            n[:] = n.lerp(Vector((side*a, -b, c)), w).normalized()

        # The arch lip shares vertices with the face but has its own normals
        # on export. Carry the outward normal down to the opening.
        # Chord length also handles the near-vertical section at the sill.
        arch = sorted((i for i in skin & folds if 718 < y[i] < 1305 and
                       x[i] > 775 and -240 < z[i] < 150 and not nx[i]), key=lambda i: y[i])
        rim = np.column_stack((x, y, z))[arch]
        distance = np.cumsum(np.linalg.norm(np.diff(rim, axis=0), axis=1))
        curve = basis(np.r_[0, distance/distance[-1]], 9)
        smooth = curve @ np.linalg.lstsq(curve, rim, rcond=None)[0]
        for i, delta in zip(arch[1:-1], (smooth-rim)[1:-1]):
            mesh.vertices[i].co += Vector(delta/scale)
            if y[i] <= 790:
                # Sweep the face in towards the sill without rounding the fold.
                u = np.clip((z[i]+240)/240, 0, 1)
                shade[i].vector = Vector((side, .31, .25*u-.22)).normalized()

        # Cubic width rail across the crown, controls every 100 mm.
        rail = np.array([791, 824, 864, 878, 884, 887, 884, 876, 855, 805, 760, 714])
        for i in sorted(skin):
            if not (745 < y[i] < 1530 and x[i] > 827 and z[i] > -10):
                continue
            if i not in arch and (nx[i] < .8 or nz[i] > .24):
                continue
            t = (y[i]-700)/900
            width, ahead, behind = basis(np.array([t, t+1/900, t-1/900]), 9) @ rail
            w = np.clip(min((y[i]-745)/80, (1530-y[i])/180, (z[i]+10)/65), 0, 1)
            target = width - .075*(z[i]-140)
            if not shared[i] and i not in arch:
                mesh.vertices[i].co.x += side*w*np.clip(target-x[i], -3, 3)*.001
            n = Vector((side, (ahead-behind)*.5, .075)).normalized()
            old = shade[i].vector
            old[:] = old.lerp(n, w).normalized() if old.length else n
        # Run the two edges of the crease on the same pair of splines.
        shelf = {group[i] for i in skin if nz[i] > .55}
        crease = sorted(i for i in skin if group[i] in shelf and 710 < y[i] < 1470
                        and 140 < z[i] < 185 and nx[i] > .8 and nz[i] < .24)
        curve = basis((y[crease]-710)/760, 5)
        coords = np.column_stack((x, z))[crease]
        bend = np.diff(np.eye(curve.shape[1]), 2, axis=0)
        control = np.linalg.solve(curve.T @ curve + .012*bend.T @ bend, curve.T @ coords)
        for i, delta in zip(crease, curve @ control - coords):
            if 750 < y[i] < 1440:
                for j in np.flatnonzero(group == group[i]):
                    mesh.vertices[j].co.x += side*delta[0]*.001
                    mesh.vertices[j].co.z += delta[1]*.001
        mesh.update()
        door_shoulder(side, suffix)
    wing_details()
    sill_join()


def door_shoulder(side, suffix):
    """Continue the door crown across the shut line, above the flared arch."""
    def ease(t):
        t = np.clip(t, 0, 1)
        return t*t*(3-2*t)

    def surface(y, z):
        # Door section in mm, controls every 40 mm from z=120. A slight
        # longitudinal taper carries it forward without a hollow at the seam.
        section = basis((z-160)/160, 4) @ [812, 811, 808, 802, 793, 777, 752]
        base = section - .035*(y-500) - .00034*np.maximum(y-745, 0)**2
        # The flare rolls out only in the narrow band above the sharp ridge.
        t = np.clip((y-640)/320, 0, 1)
        crest = basis(t, 4) @ [154, 158, 164, 170, 175, 178, 181]
        reach = basis(t, 4) @ [0, 0, 12, 49, 66, 83, 106]
        return base + reach*ease((y-640)/70)*ease(1-(z-crest)/38)

    for part in ('body_door_front_', 'body_wing_'):
        m = bpy.data.objects[part+suffix].data
        shade = m.attributes['shade'].data
        lip = m.attributes['lip'].data
        paint = m.materials.find('paint')
        skin = {i for f in m.polygons if f.material_index == paint and not lip[f.index].value for i in f.vertices}
        x, y, z = (np.array([v.co[:] for v in m.vertices])*[1000*side, -1000, 1000]).T
        w = ease((y-425)/125)*ease((960-y)/130)*ease((z-171)/26)*ease((320-z)/45)
        width = surface(y, z)
        # Soften the reflection at the start of the flare. Its physical
        # radius is narrower than the spacing of the original triangles.
        roll = ease((y-685)/230)*ease((219-z)/49)
        along = -.035 - .00052*np.maximum(y-785, 0) + .06*roll
        up = -.34 - .10*ease((z-210)/100) - .68*roll
        # Continue the door reflection to the root of the ridge. Keep
        # the two normals at its outer edge separate.
        reflection = ease((y-380)/140)*ease((1010-y)/165)*ease((330-z)/60)
        reflection *= ease((z-147-25*ease((y-640)/100))/20)
        for i in skin:
            if not reflection[i] or abs(width[i]-x[i]) > 30:
                continue
            m.vertices[i].co.x += .001*side*w[i]*(width[i]-x[i])
            normal = Vector((side, along[i], -up[i])).normalized()
            n = shade[i].vector
            n[:] = n.lerp(normal, reflection[i]).normalized() if n.length else normal
        m.update()


def wing_details():
    """Fit the inset louvres and amber repeaters to the finished wing skins."""
    import bmesh
    from math import atan2, cos, sin, pi

    for side, suffix in ((1, 'L'), (-1, 'R')):
        mesh = bpy.data.objects['body_wing_'+suffix].data
        if mesh.materials.find('dark') < 0:
            mesh.materials.append(bpy.data.materials['dark'])
        bm = bmesh.new()
        bm.from_mesh(mesh)
        paint, black, amber, dark = (mesh.materials.find(k) for k in ('paint', 'black', 'amber', 'dark'))
        # Keep the actual cutout in the sheet, replacing its insert and lens.
        rim = []
        inserts = []
        for v in bm.verts:
            mats = {f.material_index for f in v.link_faces}
            if mats == {paint, black}:
                rim.append(v)
            elif mats == {black} or mats == {amber}:
                inserts.append(v)
        bmesh.ops.delete(bm, geom=inserts, context="VERTS")
        assert len(rim) == 8

        def vertex(x, y, z):
            return bm.verts.new((side*x/1000, -y/1000, z/1000))

        def face(points, material):
            f = bm.faces.new(points if side == 1 else points[::-1])
            f.material_index = material
            f.smooth = False

        def band(a, b, material):
            for i in range(len(a)):
                face([a[i-1], a[i], b[i], b[i-1]], material)

        # Follow the tilt of the stamped opening, in millimetres.
        def vent(u, z, depth):
            return vertex(803.5 + .066*(z-40) + .13*u + depth, 683-.07*(z-40)+u, z)

        outline = [(5,43), (-5,43), (-7,46), (-7,149), (-5,152), (5,152), (7,149), (7,46)]
        # Start at the bottom left, looking from outside.
        outer = sorted(rim, key=lambda v: atan2(v.co.z-.0975, v.co.y+.679))
        start = min(range(len(outer)), key=lambda i: (round(outer[i].co.z, 3), outer[i].co.y))
        outer = outer[start:] + outer[:start]
        edge = [vent(u, z, 1) for u, z in outline]
        inner = [vent(u*.82, z, -5) for u, z in outline]
        band(outer, edge, dark)
        band(edge, inner, black)
        face(inner, black)
        for z in range(49, 149, 7):
            a, b = [vent(u, z, -1) for u in (6, -6)]
            face([a, b, vent(-6, z+2, -5), vent(6, z+2, -5)], black)
            face([b, a, vent(6, z-2, -5), vent(-6, z-2, -5)], black)

        # Rounded gasket, bevel and convex lens on the sloping flare.
        def ring(w, h, r, depth):
            points = []
            for j, (sx, sz) in enumerate(((1, 1), (-1, 1), (-1, -1), (1, -1))):
                for i in range(4):
                    angle = (j+i/3)*pi/2
                    u = sx*(w-r) + r*cos(angle)
                    z = sz*(h-r) + r*sin(angle)
                    points.append(vertex(842-.435*u+depth, 760-u, 103+z))
            return points

        base = ring(28, 18, 6, -4)
        seal = ring(28, 18, 6, 3)
        bezel = ring(26, 16, 5, 5)
        glass = ring(24, 14, 4, 8)
        band(base, seal, black)
        band(seal, bezel, dark)
        band(bezel, glass, amber)
        centre = vertex(852, 760, 103)
        for i in range(len(glass)):
            face([glass[i-1], glass[i], centre], amber)
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()


def sill_join():
    """Continue the lower arch into the sill, with a narrow joint under the flare."""
    def ease(t):
        t = np.clip(t, 0, 1)
        return t*t*(3-2*t)

    for side, suffix in ((1, 'L'), (-1, 'R')):
        wing = bpy.data.objects['body_wing_'+suffix].data
        sill = bpy.data.objects['body_sill_'+suffix].data
        for mesh in (wing, sill):
            shade = mesh.attributes['shade'].data
            lip = mesh.attributes['lip'].data
            skin = {i for f in mesh.polygons if not lip[f.index].value for i in f.vertices}
            for v in mesh.vertices:
                x, y, z = (v.co.x*side*1000, -v.co.y*1000, v.co.z*1000)
                if y < 470 or z > -145 or x < 710:
                    continue
                if mesh == wing:
                    # Carry the width of the flare down to the sill instead
                    # of turning it inwards just before the bottom corner.
                    w = ease((y-633)/46)*ease((-z-148)/90)
                    if v.index not in skin and z < -241 and x > 760 and y < 678 and x > 761 + .45*(y-626):
                        # Keep the underside of the door recess behind the sill.
                        v.co.x = side*(.747 + .00078*(y-626))
                        continue
                    if x > 754 and y > 653:
                        v.co.x += side*.014*w
                        if v.index in skin:
                            shade[v.index].vector = Vector((side, .22, -.20)).normalized()
                    continue
                # Tilt the leading edge to follow the tangent of the wheel opening.
                front = ease((y-670)/44)
                v.co.y -= front*(.004 - .002*ease((-z-242)/92))
                v.co.x += side*.016*front*ease((-z-242)/92)
                v.co.z -= .003*ease((y-580)/70)*ease((z+270)/28)
                if z > -250:
                    # Roll the top ledge into the wing instead of letting
                    # the inner edge of the step poke through the paint.
                    v.co.x -= side*.006*ease((y-610)/48)*(1-front)
                elif z > -270:
                    v.co.x += side*.003*ease((y-555)/122)
            mesh.update()
        sill_crease(sill, side)


def sill_crease(mesh, side):
    # The upper step catches the sky. Keep that reflection off the vertical
    # face, even where the step flattens out at the wheel opening.
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(mesh)
    lip = bm.faces.layers.bool['lip']
    shade = bm.verts.layers.float_vector['shade']
    top = {f for f in bm.faces if not f[lip] and all(v.co.z > -.27 for v in f.verts)}
    edges = [e for e in bm.edges if any(f in top for f in e.link_faces)
             and any(f not in top for f in e.link_faces)
             and all(v.co.y < -.46 for v in e.verts)]
    bmesh.ops.split_edges(bm, edges=edges)
    for v in bm.verts:
        x, y, z = v.co
        if y > -.54 or z < -.27:
            continue
        if any(f in top for f in v.link_faces):
            v[shade] = Vector((side*.62, .08, .78)).normalized()
        elif any(not f[lip] for f in v.link_faces):
            v[shade] = Vector((side, .16, -.19)).normalized()
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
