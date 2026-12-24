"""Final coupe surfacing. Millimetres in world space unless otherwise noted."""
import bpy
import bmesh
import numpy as np
from mathutils import Vector
from math import sin, cos, pi, exp
from soraTurbo.finishing import Panel
from soraTurbo.rear_apron import fade


def swelling(y,z):
    # Tuck in the door below the belt line. Both ends run out on the wings.
    waist = fade((y+975)/650)*fade((1220-y)/880)
    return (-14*waist*fade((z+205)/180)*fade((340-z)/160)
            + 8*exp(-((y-1300)/370)**2-((z-270)/65)**2)
            + 6*exp(-((y+1090)/210)**2-((z-235)/60)**2))


def sidework():
    for side,tag in [(1,'L'),(-1,'R')]:
        for part in ('wing','door','quarter'):
            panel = Panel('body_'+part+'_'+tag)
            shade = panel.b.verts.layers.float_vector['shade']
            if part == 'wing':
                old = [v for v in panel.b.verts if any(f.material_index == 2 for f in v.link_faces)]
                bmesh.ops.delete(panel.b,geom=old,context='VERTS')
            for v in panel.b.verts:
                x,y,z = panel.point(v)
                if abs(x)<690 or z>410:
                    continue
                v.co.x += side*swelling(y,z)/1000
                n = Vector(v[shade])
                if n.length > .5:
                    n.y -= side*n.x*(swelling(y+1,z)-swelling(y-1,z))/2
                    n.z -= side*n.x*(swelling(y,z+1)-swelling(y,z-1))/2
                    v[shade] = n.normalized()
            panel.save()
        bpy.context.view_layer.update()
        for part,start,end in [('wing',-763,-653),('door',-645,696),('quarter',707,992)]:
            panel = Panel('body_'+part+'_'+tag)

            def skin(y,z,d):
                hit = panel.obj.ray_cast((side*2,y/1000,z/1000),(-side,0,0))
                if not hit[0]:
                    raise ValueError((part,y,z))
                return (hit[1].x*1000+side*d,y,z)

            # A narrow, body-colour rubbing strip interrupted at the two door shuts.
            loops = []
            for y in np.linspace(start,end,round((end-start)/52)+1):
                z = 18 + .005*y
                w = .45+.55*fade(min(y+763,1015-y)/80)
                loops.append([skin(y,z+a*w,d*w) for a,d in
                              [(-8,-3),(-7,1),(-4,4),(3,5),(7,3),(8,-3)]])
            panel.loft(loops,'paint',True)
            if part == 'wing':
                for z,w,h,mat in [(230,43,18,'amber'),(-28,24,16,'chrome')]:
                    for finish,stages in [('black',[(-4,1),(3,1)]),(mat,[(3,.92),(8,.86),(11,.67)])]:
                        rings = []
                        for d,r in stages:
                            rings.append([skin((-755 if z>0 else -722)+w*r*np.sign(cos(t))*abs(cos(t))**.75,
                                               z+h*r*sin(t),d) for t in np.arange(16)*pi/8])
                        panel.loft(rings,finish,True)
            panel.save()


def fair_skin(name, accept, spans, limit):
    # Fit a symmetric tensor-product cubic B-spline, pinning rolled seams.
    from soraTurbo.quarters import basis
    m = bpy.data.objects[name].data
    lip = m.attributes['lip']
    shade = m.attributes['shade']
    fixed = {i for f in m.polygons if lip.data[f.index].value for i in f.vertices}
    indices = sorted({i for f in m.polygons if f.material_index == 0 and not lip.data[f.index].value
                      for i in f.vertices if accept(*m.vertices[i].co)})
    p = np.array([m.vertices[i].co[:] for i in indices])*1000
    low,high = p.min(axis=0)[:2],p.max(axis=0)[:2]
    def design(q):
        x,y = ((q-low)/(high-low)*(np.array(spans)-3)).T
        return (basis(x, spans[0])[:,:,None]*basis(y,spans[1])[:,None,:]).reshape(len(x),-1)
    a = design(p[:,:2])
    weights = np.array([5 if i in fixed else 1 for i in indices])
    grid = np.eye(a.shape[1]).reshape(*spans,-1)
    bends = np.vstack([np.diff(grid,2,axis=k).reshape(-1,a.shape[1]) for k in (0,1)])
    fit = np.linalg.solve(a.T@(weights[:,None]*a)+.04*bends.T@bends,a.T@(weights*p[:,2]))
    dx,dy = [(design(p[:,:2]+step)-design(p[:,:2]-step))@fit/2 for step in np.eye(2)]
    for i,(x,y,z),delta,u,v in zip(indices,p,a@fit-p[:,2],dx,dy):
        w = limit(x,y,z)
        if i not in fixed:
            m.vertices[i].co.z += w*np.clip(delta,-4,4)/1000
        old = shade.data[i].vector.copy()
        if old.z > .52:
            shade.data[i].vector = old.lerp(Vector((-u,-v,1)).normalized(),w).normalized()
    m.update()


def roof():
    fair_skin('body_roof', lambda x,y,z: z>.72 and abs(x)<.57, (11,10),
              lambda x,y,z: fade((563-abs(x))/105)*fade((y+45)/160)*fade((1250-y)/130))
    # Smooth the normals on the narrow A pillars, never across the rubber.
    m = bpy.data.objects['body_roof'].data
    shade = m.attributes['shade']
    old = [d.vector.copy() for d in shade.data]
    for v,n in zip(m.vertices,old):
        if v.co.y > .05 or abs(v.co.x)<.54 or n.z<.15:
            continue
        close = [old[j.index] for j in m.vertices if (j.co-v.co).length<.085 and old[j.index].dot(n)>.88]
        if close:
            shade.data[v.index].vector = n.lerp(sum(close,Vector()).normalized(),.65).normalized()
    m.update()

def hood():
    from soraTurbo.rear_bumper import rect
    p = Panel('body_bonnet')
    # Clear the separate old vent inserts before sampling the bare sheet.
    unseen = set(p.b.verts)
    while unseen:
        pending, island = [next(iter(unseen))], set()
        while pending:
            v = pending.pop()
            if v in unseen:
                unseen.remove(v)
                island.add(v)
                pending.extend(e.other_vert(v) for e in v.link_edges)
        if all(.35 < abs(v.co.x) < .63 and -1.53 < v.co.y < -1.23 for v in island):
            bmesh.ops.delete(p.b,geom=list(island),context='VERTS')
    p.save()
    fair_skin('body_bonnet',lambda x,y,z: y < -1.20 or abs(x) > .40,
              (13,13),lambda x,y,z: fade((-y-1198)/100)*fade((1890+y)/120)*fade((680-abs(x))/100))
    fair_skin('body_bonnet',lambda x,y,z: abs(x)<.332 and -.45>y> -1.19 and z>.405,
              (8,9),lambda x,y,z: fade((333-abs(x))/45)*fade((-y-850)/90)*fade((1182+y)/50))
    bpy.context.view_layer.update()
    p = Panel('body_bonnet')
    for s in (-1,1):
        # Both apertures follow the bonnet crown; use a tangent plane for each
        # thin insert so triangulation cannot fold its upper face.
        def insert(offset, w,h,r, levels, material):
            shape = rect(0,offset,w,h,r)
            def point(u,v,d):
                x = 483+u-.25*v
                y = -1371+.32*u+v
                z = 346-.092*(x-483)+.15*(y+1371)
                return (s*x,y,z+d)
            p.loft([[point(u*k,offset+(v-offset)*k,d) for u,v in shape]
                    for d,k in levels],material,True)
        insert(0,105,66,23,[(-12,1),(3,1)],'black')
        insert(0,104,65,22,[(3,1),(9,.95),(12,.89)],'paint')
        for v in (-24,24):
            insert(v,84,15,12,[(12,1),(14,.96)],'black')
        # Small washer jets either side of the scoop.
        hit = p.obj.ray_cast((s*.37,-.89,1),(0,0,-1))[1]
        p.box((370*s,-890,hit.z*1000+3),(12,17,9),'black')
    p.save()

def wheels():
    # Keep the tyre bead, wheel mounting face and five bolt seats fixed.
    wheel = Panel('wheel')
    for v in wheel.b.verts:
        x,y,z = v.co*1000
        r = np.hypot(y,z)
        if 57 < r < 201 and x>50:
            scale = np.interp(r,[57,81,97,122,183,201],[57,74,89,122,186,201])/r
            v.co.y *= scale
            v.co.z *= scale
            v.co.x += .005*fade((r-82)/40)*fade((200-r)/34)
    # Recessed cap with a thin machined ring.
    centre = wheel.obj.location*1000
    for mat, sections in [('gold',[(81,23),(84,23),(86,21)]),('black',[(86,19),(88,19)])]:
        wheel.loft([[centre+Vector((x,r*cos(t),r*sin(t))) for t in np.arange(20)*pi/10]
                    for x,r in sections],mat,True)
    wheel.save()
    floor = Panel('body_floor')
    for s in (-1,1):
        for start,end in ((-.23,.74),(2.44,3.39)):
            loops = []
            for t in np.linspace(start,end,10):
                loops.append([(x*s,-1083-r*cos(t),-180+r*sin(t))
                              for x,r in ((725,361),(839,361),(839,370),(725,370))])
            floor.loft(loops,'black')
    floor.save()

def wipers():
    p = Panel('wipers')
    p.b.clear()
    glass = bpy.data.objects['body_screen']
    for root,tip in [((91,-814,434),(618,-594,450)),((-571,-711,430),(-6,-704,503))]:
        root = Vector(root)
        tip = Vector(tip)
        p.box(root,(22,20,16),'black')
        def blade(t):
            x,y,z = root.lerp(tip,t)
            y += 16*(1-t)
            hit = glass.ray_cast((x/1000,y/1000,1),(0,0,-1))
            return Vector((x,y,hit[1].z*1000+6 if hit[0] else z))
        joint = blade(.62)+Vector((0,0,10))
        for path,w,h in [([blade(t) for t in np.linspace(.21,1,13)],5,5),
                         ([blade(t)+Vector((0,0,8)) for t in np.linspace(.35,.91,9)],4,4),
                         ([root, root.lerp(joint,.24)+Vector((0,0,10)),joint],6,4)]:
            p.loft([[q+Vector((0,j*w,k*h)) for j,k in [(-1,-1),(1,-1),(1,1),(-1,1)]]
                    for q in path],'black')
    p.save()

def bumper_roll():
    # Keep the bumper shelf out of the near-horizontal reflection at the
    # headlamp corner. Blend back to the original roll at the wheel opening.
    m = bpy.data.objects['body_bumper_front'].data
    shade = m.attributes['shade']
    for v in m.vertices:
        x,y,z = v.co*1000
        w = fade((abs(x)-370)/160)*fade((-y-1390)/230)*fade((z-2)/42)*fade((90-z)/20)
        n = shade.data[v.index].vector.copy()
        if w and n.z>0 and n.y<0:
            n.z *= 1-.46*w
            shade.data[v.index].vector = n.normalized()
    m.update()

def rear_trim():
    p = Panel('body_bootlid')
    loops = []
    for x in np.linspace(-393,393,25):
        w = .28+.72*fade((393-abs(x))/55)
        y = p.obj.ray_cast((x/1000,3,.322),(0,-1,0))[1].y*1000
        loops.append([(x,y+d*w,322+h*w) for d,h in
                      [(-4,-7),(1,-6),(4,-2),(4,2),(2,5),(-4,7)]])
    p.loft(loops,'paint',True)
    # Off-centre lock barrel on the right, just above the lower return.
    for r,start,end,mat in [(14,2274,2284,'black'),(11,2284,2288,'chrome')]:
        p.loft([[(-144+r*cos(t),y,215+r*sin(t)) for t in np.arange(16)*pi/8]
                for y in (start,end)],mat,True)
    p.box((-144,2289,215),(3,3,11),'black')
    p.save()
    rear = Panel('body_backlight')
    def at(x,h):
        z = 532+x*.025
        y = rear.obj.ray_cast((x/1000,3,z/1000),(0,-1,0))[1].y*1000
        return Vector((x,y+h,z))
    rear.box(at(-146,9),(31,28,21),'black')
    for start,end,offset,w in [(-146,241,20,6),(26,465,7,5),(85,387,14,4)]:
        rear.loft([[at(x,offset)+Vector((0,j*w,k*w)) for j,k in [(-1,-1),(1,-1),(1,1),(-1,1)]]
                   for x in np.linspace(start,end,10)],'black')
    rear.save()

def clean_export():
    # Only discard single triangles which collapse at the game's coordinate
    # precision, plus the mirrored internal end cap of the windscreen strip.
    for name in ('body_screen','body_floor','body_backlight','headlight_L','headlight_R'):
        p = Panel(name)
        seen = set()
        discard = []
        for f in p.b.faces:
            if len(f.verts) != 3:
                continue
            key = tuple(sorted(tuple(round(c*1000) for c in v.co) for v in f.verts))
            if len(set(key)) < 3 or (name == 'body_screen' and key in seen and all(x==0 for x,y,z in key)):
                discard.append(f)
            seen.add(key)
        bmesh.ops.delete(p.b,geom=discard,context='FACES')
        p.save()

def shoulders():
    # Smooth the low flank below the C-pillar spline. Angle the normals
    # from a weighted patch rather than the triangles around the arch.
    for tag in ('L','R'):
        m = bpy.data.objects['body_quarter_'+tag].data
        shade,lip = m.attributes['shade'],m.attributes['lip']
        ids = sorted({i for f in m.polygons if f.material_index==0 and not lip.data[f.index].value
                      for i in f.vertices if abs(m.vertices[i].co.x)>.79})
        points = np.array([m.vertices[i].co[:] for i in ids])*1000
        for i,(x,y,z) in zip(ids,points):
            w = fade((y-725)/260)*fade((2010-y)/290)*fade((z-100)/95)*fade((348-z)/67)
            if w<=0:
                continue
            dx,dy,dz = (points-[x,y,z]).T
            weights = np.exp(-(dy/220)**2-(dz/85)**2)
            a = np.stack([np.ones_like(dx),dy,dz,dy*dy,dy*dz,dz*dz],axis=1)
            _,u,v,*_ = np.linalg.lstsq(a*weights[:,None],dx*weights,rcond=None)[0]
            n = Vector((1,-u,-v)).normalized()*np.sign(x)
            old = shade.data[i].vector.copy()
            if old.dot(n)>.7:
                shade.data[i].vector = old.lerp(n,w*.9).normalized()
        m.update()

def polish():
    sidework()
    roof()
    hood()
    wheels()
    wipers()
    bumper_roll()
    rear_trim()
    clean_export()
    shoulders()
