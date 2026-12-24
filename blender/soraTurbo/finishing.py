"""22B trim and panel refinement. Dimensions in mm, in Blender world axes."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector
from math import cos, sin, pi


class Panel:
    def __init__(self, name):
        self.obj = bpy.data.objects[name]
        self.mesh = self.obj.data
        self.b = bmesh.new()
        self.b.from_mesh(self.mesh)
        self.inv = self.obj.matrix_world.inverted()

    def save(self):
        self.b.to_mesh(self.mesh)
        self.b.free()
        self.mesh.update()

    def point(self, v):
        return self.obj.matrix_world @ v.co * 1000

    def local(self, xyz):
        return self.inv @ (Vector(xyz)/1000)

    def loft(self, loops, material, smooth=False):
        # Closed sections. Orient the shell after mirroring or rotating its axis.
        rows = [[self.b.verts.new(self.local(p)) for p in loop] for loop in loops]
        faces = []
        for row in (rows[0], rows[-1]):
            if len(row) == 24:
                # The small domed nose of the mirror collapses at mm precision
                # if the perimeter is triangulated across neighbouring points.
                centre = self.b.verts.new(sum((v.co for v in row), Vector())/len(row))
                faces.extend(self.b.faces.new((row[i-1], v, centre)) for i,v in enumerate(row))
            else:
                faces.append(self.b.faces.new(row))
        for a, b in zip(rows, rows[1:]):
            for i in range(len(a)):
                f = self.b.faces.new([a[i-1], a[i], b[i], b[i-1]])
                f.smooth = smooth
                faces.append(f)
        bmesh.ops.recalc_face_normals(self.b, faces=faces)
        slot = self.mesh.materials.find(material)
        if slot < 0:
            self.mesh.materials.append(bpy.data.materials[material])
            slot = self.mesh.materials.find(material)
        for f in faces:
            f.material_index = slot

    def box(self, centre, size, material):
        self.loft([[tuple(a+b*c/2 for a,b,c in zip(centre,size,(i,j,k)))
                    for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]] for k in (-1,1)], material)


def bonnet():
    panel = Panel('body_bonnet')
    b = panel.b
    # Fit a local quadratic to the painted skin. Lock panel edges and the scoop seam.
    shade = b.verts.layers.float_vector['shade']
    skin = [v for v in b.verts if len(v.link_edges) >= 3 and not v.is_boundary
            and all(f.material_index == 0 for f in v.link_faces) and v.normal.z > .8]
    points = np.array([panel.point(v)[:] for v in skin])
    for v, (x,y,z) in zip(skin, points):
        if y > -1205 or abs(x) > 635 or z < 207:
            continue
        dx,dy,dz = (points-[x,y,z]).T
        w = np.exp(-(dx*dx+dy*dy)/12500)
        if sum(w > .12) < 9:
            continue
        fit = np.stack([np.ones_like(dx), dx,dy,dx*dx,dy*dy,dx*dy],axis=1)
        h,a,c,*_ = np.linalg.lstsq(fit*w[:,None],dz*w,rcond=None)[0]
        v.co.z += np.clip(h,-2,2)*.0006
        v[shade] = Vector((-a,-c,1)).normalized()
    # Ease the abrupt hump at each end of the scoop mouth into the bonnet.
    for v in b.verts:
        x,y,z = panel.point(v)
        if 315 < abs(x) < 389 and -1200 < y < -1162 and 390 < z < 411:
            v.co.z = np.interp(abs(x), [315,335,365,389], [402,396,393,392])/1000
    # Slim centre support recessed under the intake lip.
    panel.box((0,-1170,408),(7,12,53),'black')
    for s in (-1,1):
        for j in (-1.5,-.5,.5,1.5):
            panel.loft([[(s*(x+u),y+2*u,z+h) for u,h in [(-5,0),(5,0),(4,7),(-5,5)]]
                        for x,y,z in [(411+j*6,-1417-j*12,348-j*2),
                                      (562+j*6,-1345-j*12,342-j*2)]], 'paint')
    panel.save()


def intake():
    from soraTurbo.rear_bumper import rect, oval
    bumper = Panel('body_bumper_front')
    # The radiator sits behind the lip, in front of the tapered black back wall.
    for i in range(13):
        z = -60-i*12
        bumper.box((0,-1902,z),(682,5,4),'dark')
    for s in (-1,1):
        for x in (185,315):
            bumper.box((s*x,-1907,-131),(10,9,167),'black')
        bumper.box((s*116,-1922,-70),(21,48,70),'black')
    bumper.save()
    plate = Panel('plate_front')
    plate.b.clear()
    def pad(shape, start, end, mat):
        plate.loft([[(x,y,z) for x,z in shape] for y in (start,end)], mat)
    pad(rect(0,-62,168,64,10), -1944,-1954,'black')
    pad(rect(0,-62,160,56,7), -1954,-1958,'plate')
    for s in (-1,1):
        pad(oval(s*135,-62,5,5,8), -1958,-1961,'dark')
    plate.save()

def sills():
    # Cubic Hermite stations follow the arch returns. The section rolls
    # from the narrow top shelf into the convex face, then under the floor.
    from soraTurbo.rear_apron import rail
    stations = [(-718,862),(-697,868),(-625,865),(-300,870),(100,869),
                (460,867),(780,864),(983,853),(1060,847),(1098,846)]
    curve = rail(stations)
    section = [(782,-201),(811,-201),(823,-222),(830,-230),(-13,-235),(-4,-237),(0,-241),
               (2,-246),(1,-251),(-2,-255),(-1,-259),(5,-267),
               (6,-280),(4,-293),(-1,-303),(-9,-313),(-16,-318),(782,-318)]
    for tag, side in (('L',1),('R',-1)):
        panel = Panel('body_sill_'+tag)
        panel.b.clear()
        loops = []
        for i, ((a,x),(b,u)) in enumerate(zip(stations,stations[1:])):
            for t in np.linspace(0,1,4)[int(i>0):]:
                q = (a-x)*(1-t)+(b-u)*t
                y, width = (curve(q)+q)/2, (curve(q)-q)/2
                rise = 15*max(0,1-min(y+718,1098-y)/125)**2
                loops.append([(side*(dx if dx > 100 else width+dx),
                               y,z+rise*max(0,(z+310)/79)) for dx,z in section])
        panel.loft(loops,'paint',True)
        panel.save()

def mirrors():
    # Flatten the glass against the swept back edge, retaining the loose part pivot.
    for tag, side in (('L',1),('R',-1)):
        panel = Panel('mirror_'+tag)
        panel.b.clear()
        def ring(depth, w, h):
            loop = []
            for t in np.arange(24)*pi/12:
                a,b = cos(t),sin(t)
                u,v = np.sign(a)*abs(a)**.64, np.sign(b)*abs(b)**.64
                loop.append((side*(876+w*u), depth+w*u*.29,
                             468+h*v*(1-.09*u)+5*u))
            return loop
        panel.loft([ring(*section) for section in [
            (-431,22,14),(-426,42,30),(-414,63,45),(-396,77,54),
            (-373,84,59),(-347,87,61),(-319,87,61),(-312,85,59),
            (-309,82,56),(-310,78,52),(-316,76,50)]],'paint',True)
        panel.loft([ring(-315,77,51),ring(-312,77,51)],'black')
        panel.loft([ring(-311,72,46),ring(-309,72,46)],'glass')
        # Broad triangular foot transitions to a short neck below the shell.
        panel.loft([[(side*x, y+r*cos(t), z+h*sin(t)+.24*r*cos(t))
                     for t in np.arange(16)*pi/8]
                    for x,y,z,r,h in [(737,-434,449,62,32),(755,-431,448,60,30),
                                      (775,-417,440,48,21),(790,-398,441,36,19),
                                      (821,-383,445,34,23)]],'paint',True)
        panel.save()

def handles():
    from soraTurbo.rear_bumper import oval
    for tag, side in (('L',1),('R',-1)):
        door = Panel('body_door_'+tag)
        old = [v for v in door.b.verts if 450 < door.point(v).y < 605
               and 260 < door.point(v).z < 295 and all(f.material_index == 1 for f in v.link_faces)]
        assert len(old) == 16
        bmesh.ops.delete(door.b, geom=old, context='VERTS')

        def surface(y,z,d):
            # Follow the door tumblehome at the waist.
            return side*(863+.026*(y-528)-.30*(z-277)+d), y, z

        def pad(y,z,w,h,depths,mat):
            loops = []
            for d,scale in depths:
                loop = []
                for t in np.arange(20)*pi/10:
                    a,b = cos(t),sin(t)
                    u,v = np.sign(a)*abs(a)**.55, np.sign(b)*abs(b)**.55
                    loop.append(surface(y+w*u*scale*(1+.07*v), z+h*v*scale,d))
                loops.append(loop)
            door.loft(loops,mat,True)

        pad(528,278,79,32,[(-5,1),(4,1)],'black')
        pad(528,278,79,32,[(4,.96),(7,.89)],'paint')
        pad(518,275,58,18,[(7,1),(9,.93)],'black')
        pad(518,286,59,11,[(9,1),(15,.96),(17,.82)],'paint')
        for d,r,mat in [(7,10,'black'),(10,8,'chrome')]:
            door.loft([[surface(y,z,k) for y,z in oval(586,286,r,r,12)]
                       for k in (d,d+3)],mat)
        door.save()

def finish():
    bonnet()
    intake()
    sills()
    mirrors()
    handles()
