"""Coupe rear bumper finishing pass. All sections are in world millimetres."""
from math import cos, sin, pi
import bpy
from mathutils import Vector
from soraTurbo.rear_apron import rail, fade


class Sections:
    """Join clockwise sections viewed from behind, keeping the original part pivot."""
    def __init__(self, name):
        self.obj = bpy.data.objects[name]
        self.points, self.faces, self.tags = [], [], []

    def ring(self, points, y):
        start = len(self.points)
        self.points.extend(Vector((x,y,z))*.001-self.obj.location for x,z in points)
        return list(range(start, len(self.points)))

    def face(self, indices, material, smooth=False):
        self.faces.append(indices)
        self.tags.append((material, smooth))

    def band(self, a, b, material, smooth=False):
        for j in range(len(a)):
            self.face((a[j-1],a[j],b[j],b[j-1]), material, smooth)

    def finish(self):
        mesh = self.obj.data
        mesh.clear_geometry()
        mesh.from_pydata(self.points, [], self.faces)
        for material in dict.fromkeys(m for m,_ in self.tags):
            if mesh.materials.find(material) < 0:
                mesh.materials.append(bpy.data.materials.get(material) or bpy.data.materials.new(material))
        for f,(material,smooth) in zip(mesh.polygons,self.tags):
            f.material_index = mesh.materials.find(material)
            f.use_smooth = smooth
        mesh.update()


def oval(cx, cz, rx, rz, n=32):
    return [(cx+rx*cos(i*2*pi/n), cz-rz*sin(i*2*pi/n)) for i in range(n)]


def rect(cx, cz, w, h, r):
    return [(cx+sx*(w-r)+r*cos((3*k+i)*pi/6), cz+sz*(h-r)-r*sin((3*k+i)*pi/6))
            for k,(sx,sz) in enumerate(((1,-1),(-1,-1),(-1,1),(1,1))) for i in range(4)]


def mount_plate():
    plate = Sections('plate_rear')
    # The bumper recess slopes forwards towards the lower edge.
    back = plate.ring(rect(0,-99,183,94,12), 2276)
    rim = plate.ring(rect(0,-99,183,94,12), 2282)
    edge = plate.ring(rect(0,-99,178,89,9), 2283)
    face = plate.ring(rect(0,-99,174,85,6), 2285)
    plate.face(back[::-1], 'black')
    plate.band(back,rim,'black')
    plate.band(rim,edge,'dark')
    plate.band(edge,face,'chrome')
    plate.face(face,'yellow_plate')
    for s in (-1,1):
        for shape, mat, y in [(oval(s*111,-34,6,6,10),'chrome',2290),
                              (rect(s*104,-181,12,8,6),'black',2293)]:
            root = plate.ring(shape,2268 if mat == 'chrome' else 2284)
            end = plate.ring(shape,y)
            plate.band(root,end,mat)
            plate.face(end,mat)
    plate.finish()


def outlet():
    pipe = Sections('exhaust')
    # Oval silencer, rolled end cap and a hollow bright rim. The game locates
    # its exhaust effects using the last 20 mm of the outlet.
    def ring(y,rx,rz):
        return pipe.ring(oval(385,-248,rx,rz),y)

    prev = ring(1860,101,63)
    pipe.face(prev[::-1],'dark')
    for y,rx,rz,mat in [(1870,111,71,'dark'), (2230,111,71,'dark'),
                        (2234,113,73,'chrome'), (2239,111,71,'chrome'),
                        (2243,103,63,'dark'), (2245,52,52,'dark'),
                        (2251,46,46,'chrome'), (2369,46,46,'chrome'),
                        (2374,45,45,'chrome'), (2375,41,41,'chrome'),
                        (2371,39,39,'dark'), (2280,39,39,'black')]:
        nxt = ring(y,rx,rz)
        pipe.band(prev,nxt,mat,True)
        prev = nxt
    pipe.face(prev,'black')
    pipe.finish()


def rebuild_bumper():
    mesh = bpy.data.objects['body_bumper_rear'].data
    shade = mesh.attributes['shade']
    # Unroll round both corners along a diagonal. Keep each side of the
    # moulding separate so its crease does not bleed into the painted face.
    belt = rail([(190,2362),(338,2352),(517,2336),(634,2309),(709,2274),
                 (775,2223),(820,2136),(851,2017),(869,1850),(887,1700)])
    lower = rail([(190,2340),(330,2333),(506,2322),(623,2296),(696,2261),
                  (756,2206),(799,2121),(833,2008),(858,1850),(877,1700)])
    # Displace the inner and outer folds together; the crease above the
    # outlet shares its lift but retains the original thickness.
    def lift(x):
        return 6*fade((x-320)/40)*fade((465-x)/44) - 7*fade((x-346)/36)*fade((436-x)/35)

    skin = {i for f in mesh.polygons if f.material_index == 0 and
            not mesh.attributes['lip'].data[f.index].value for i in f.vertices}
    for v in mesh.vertices:
        x,y,z = v.co*1000
        # The three rows folded into the opening follow the same arch.
        if 320 < x < 465 and -218 < z < -155 and y > 2280:
            v.co.z += lift(x)*.001
        if v.index not in skin or z > 90 or y < 1850 or abs(x) < 355:
            continue
        side = 1 if x > 0 else -1
        q = abs(x)-y
        w = fade((abs(x)-355)/145)*fade((y-1850)/160)*fade((z+180)/45)
        if not w:
            continue
        t = fade((-z-58)/74)
        def section(u):
            return belt(u)*(1-t) + lower(u)*t
        d = (section(q+2)-section(q-2))/4
        n = Vector((side*(1-d),1+d,0)).normalized()
        if z > 70:
            # Turn the lip tangent with the face below it.
            n.z = 1.65
        elif z > 45:
            n.z = .56
        elif z > 24:
            n.z = .19
        elif z > 8:
            n.z = .03
        elif z > -24:
            n.z = -.095 if z > -5 else .018
        else:
            shift = .5*w*(section(q)-abs(x)-y)
            v.co += Vector((side*shift,shift,0))*.001
            n.z = -.075-.26*t
        shade.data[v.index].vector = (Vector(shade.data[v.index].vector) if any(shade.data[v.index].vector) else v.normal).lerp(n.normalized(),w).normalized()
    mesh.update()
    mount_plate()
    outlet()
