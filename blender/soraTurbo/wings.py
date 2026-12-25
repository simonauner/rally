"""Fair the coupe's rounded front wings, retaining the rolled apertures."""
import bpy
import numpy as np
from patch import frame
from soraTurbo.quarters import basis


def ease(t):
    t = np.clip(t, 0, 1)
    return t*t*(3-2*t)


def rebuild_wings():
    for side, tag in ((1,'L'), (-1,'R')):
        mesh = bpy.data.objects['body_wing_'+tag].data
        lip = mesh.attributes['lip']
        seams = {i for f in mesh.polygons if lip.data[f.index].value for i in f.vertices}
        ids = sorted({i for f in mesh.polygons if not lip.data[f.index].value
                      and f.material_index == 0 for i in f.vertices})
        # The shoulder rolls right over to the bonnet. Unwrap it about a
        # longitudinal axis to avoid folding the surface near the horizontal.
        lift, flat, facing = frame(('wrap', .52, 0, .30), side)
        points = np.array([mesh.vertices[i].co[:] for i in ids])
        uv, depth = flat(points)
        fixed = np.array([i in seams for i in ids])
        spacing = np.array([.155,.076])
        origin = uv.min(axis=0)
        nu,nv = np.ceil((uv-origin).max(axis=0)/spacing).astype(int)+3

        def design(q):
            u,v = ((q-origin)/spacing).T
            return (basis(u,nu)[:,:,None]*basis(v,nv)[:,None,:]).reshape(len(u),-1)

        a = design(uv)
        net = np.eye(nu*nv).reshape(nu,nv,-1)
        bend = np.vstack([np.diff(net,n=2,axis=i).reshape(-1,nu*nv) for i in range(2)])
        weight = np.where(fixed, 3., 1.)
        controls = np.linalg.solve(a.T@(weight[:,None]*a)+.045*bend.T@bend,a.T@(weight*depth))

        def surface(q):
            s,h = q.T
            # A broad convex crown, rising gently ahead of the repeater,
            # with a tighter roll into the headlamp at the front.
            run = ease((s-.78)/.30)*ease((1.62-s)/.42)
            crest = .185 - .16*(s-1.08)
            bulge = .012*run*np.exp(-((h-crest)/.082)**2)
            return lift(q,design(q)@controls+bulge)

        rebuilt = surface(uv)
        du,dv = [surface(uv+d)-surface(uv-d) for d in np.eye(2)*.0001]
        normal = np.cross(du,dv)
        normal *= np.sign((normal*facing(uv)).sum(axis=1))[:,None]
        normal /= np.linalg.norm(normal,axis=1)[:,None]
        shade = mesh.attributes['shade']
        for k,i in enumerate(ids):
            x,y,z = points[k]
            s = -y
            w = ease((z+.205)/.12)*ease((1.68-s)/.115)
            # Keep the amber repeater seated and leave the folded lip intact.
            keep = ease((abs(s-.758)-.05)/.045)*.5 + ease((abs(z-.23)-.016)/.04)
            if not fixed[k]:
                delta = rebuilt[k]-points[k]
                mesh.vertices[i].co = points[k]+w*min(1.,keep)*delta
            old = np.array(shade.data[i].vector[:])
            n = old+w*(normal[k]-old)
            if w:
                shade.data[i].vector = n/np.linalg.norm(n)

        # Match the door tangent across the shut line. Preserve the narrow
        # horizontal pressed rib but remove the opposing lengthwise slopes.
        for panel in (mesh, bpy.data.objects['body_door_'+tag].data):
            guides = panel.attributes['shade']
            for v in panel.vertices:
                x,y,z = v.co
                if not (.53 < -y < .79 and -.18 < z < .345 and abs(x) > .76):
                    continue
                edge = .652-.26*(z-.054)**2
                t = ease(1-abs(-y-edge)/.105)*ease((z+.18)/.06)*ease((.345-z)/.05)
                old = np.array(guides.data[v.index].vector[:])
                if not t or old[0]*side < .6:
                    continue
                slope = np.interp(z,[-.17,-.10,0,.02,.036,.046,.075,.105,.17,.215,.245,.27,.30,.345],
                                  [-.54,-.33,-.1,-.18,.01,.07,-.04,0,.1,.20,.30,.42,.56,.81])
                n = (1-t)*old+t*np.array([side,.014,slope])
                guides.data[v.index].vector = n/np.linalg.norm(n)
            panel.update()

        # Round the small step behind the tyre. Parameterise by forward
        # distance plus height, carrying the 20 mm return with the opening.
        for v in mesh.vertices:
            x,y,z = v.co*1000
            s = -y
            if not (760 < s < 919 and -9 < z < 150 and abs(x) > 850):
                continue
            inset = abs(x) < 870
            t = (s+z-755)/306
            if not 0 < t < 1:
                continue
            height = -7 + 154*t + t*(1-t)*(72-14*t)
            shift = height-z-(3.4 if inset else 0)
            if abs(shift) < 19:
                v.co.y += shift*.001
                v.co.z += shift*.001
        mesh.update()


def fit_pillar_feet():
    """Close the returns behind the narrow wing/door seam on the 22B."""
    roof = bpy.data.objects['body_roof'].data.vertices
    scuttle_mesh = bpy.data.objects['body_cowl'].data
    cowl = scuttle_mesh.vertices
    screen = bpy.data.objects['body_screen'].data
    for tag, foot, glass, scuttle in (('L', 249, 19, 86), ('R', 504, 104, 184)):
        wing = bpy.data.objects['body_wing_'+tag].data
        door = bpy.data.objects['body_door_'+tag].data
        fold = wing.vertices
        trim = door.vertices

        # Keep the thirds above the door corner and quarters below on
        # the same millimetre grid after export. Only the returns move.
        side = 1 if tag == 'L' else -1
        trim[83].co = (side*.768, -.593, .379)
        trim[82].co = (side*.812, -.613, .327)
        fold[183].co = trim[82].co
        fold[180].co = roof[foot].co
        fold[181].co = trim[83].co
        fold[182].co = trim[83].co.lerp(trim[82].co, .25)
        trim[224].co = trim[83].co
        trim[236].co = roof[foot].co
        trim[232].co = fold[180].co.lerp(fold[181].co, 1/3)
        trim[228].co = fold[180].co.lerp(fold[181].co, 2/3)

        # The lower glass edge rests on the rolled lip under the wipers.
        cowl[scuttle+5].co = roof[foot+4].co
        cowl[scuttle+4].co = roof[foot+5].co
        fold[175].co = cowl[scuttle+7].co
        cowl[scuttle+6].co = fold[176].co.lerp(fold[175].co, .5)
        for i in range(5):
            screen.vertices[glass+i].co = cowl[scuttle+i].co
        wing.update()
        door.update()
    scuttle_mesh.update()
    screen.update()
