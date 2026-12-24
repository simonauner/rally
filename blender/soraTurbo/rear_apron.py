"""Fair the strip under the coupe lamps and the bumper shelf, in mm."""
import bpy
import numpy as np
from mathutils import Vector

# Use a diagonal projection so one spline can turn from rear to flank.
def rail(points):
    x, y = np.array(points, dtype=float).T
    u, depth = x-y, x+y
    slope = np.gradient(depth, u)

    def sample(q):
        i = max(0, min(len(u)-2, np.searchsorted(u, q)-1))
        span = u[i+1]-u[i]
        t = (q-u[i])/span
        a, b = depth[i:i+2]
        return a + (b-a)*t*t*(3-2*t) + span*t*(1-t)*((1-t)*slope[i]-t*slope[i+1])

    return sample


def fade(t):
    t = min(1., max(0., t))
    return t*t*(3-2*t)


def rebuild_apron():
    # Lower edge of the glass, then the roll on the bumper below it.
    sill = rail([(-190,2273), (0,2275), (190,2273), (280,2271), (390,2269), (500,2254), (574,2240), (635,2222),
                 (690,2196), (730,2168), (770,2121), (804,2053), (826,1990), (842,1900)])
    roll = rail([(-179,2340), (0,2344), (179,2340), (363,2329), (501,2311), (615,2286),
                 (692,2257), (759,2209), (807,2127), (840,2011), (864,1870)])

    def normal(curve, q, side, rise):
        d = (curve(q+1)-curve(q-1))/2
        n = Vector((side*(1-d), 1+d, 0)).normalized()
        n.z = rise
        return n.normalized()

    for side, tag in ((1,'L'), (-1,'R')):
        mesh = bpy.data.objects['body_quarter_' + tag].data
        lip = mesh.attributes['lip']
        shade = mesh.attributes['shade']
        fixed = {i for f in mesh.polygons if lip.data[f.index].value for i in f.vertices}
        skin = {i for f in mesh.polygons if not lip.data[f.index].value and f.material_index == 0
                for i in f.vertices}
        for i in skin:
            v = mesh.vertices[i]
            x,y,z = v.co*1000
            x *= side
            w = fade((y-1950)/70)*fade((184-z)/22)
            if not w:
                continue
            q = x-y
            t = min(1., max(0., (z-110)/54))
            if i not in fixed:
                depth = sill(q) - 5*(1-t)**2
                shift = .5*w*(depth-x-y)
                v.co += Vector((side*shift, shift, 0))*.001
            n = normal(sill, q, side, -.13*(1-t))
            shade.data[i].vector = Vector(shade.data[i].vector).lerp(n,w).normalized()
        # The folded return meets the bumper inside the panel gap.
        for f in mesh.polygons:
            if lip.data[f.index].value and all(.095 < mesh.vertices[i].co.z < .117
                                               and mesh.vertices[i].co.y > 1.68 for i in f.vertices):
                f.material_index = mesh.materials.find('black')
        mesh.update()

    mesh = bpy.data.objects['body_bumper_rear'].data
    shade = mesh.attributes['shade']
    skin = {i for f in mesh.polygons if not mesh.attributes['lip'].data[f.index].value
            and f.material_index == 0 for i in f.vertices}
    # Carry the shadow line across the narrow return under the trunk.
    for f in mesh.polygons:
        if mesh.attributes['lip'].data[f.index].value and all(
                mesh.vertices[i].co.y > 2.24 and mesh.vertices[i].co.z > .10 for i in f.vertices):
            f.material_index = mesh.materials.find('black')
    for i in skin:
        v = mesh.vertices[i]
        x,y,z = v.co*1000
        side = 1 if x > 0 else -1
        q = abs(x)-y
        w = fade((y-1920)/145)
        if not w or z < 50:
            continue
        if z > 95:
            n = normal(sill, q, side, 5.)
        elif z > 70:
            v.co.z += .007*w
            n = normal(roll, q, side, 1.54)
        else:
            n = normal(roll, q, side, .32)
        shade.data[i].vector = v.normal.lerp(n,w).normalized()
    mesh.update()
