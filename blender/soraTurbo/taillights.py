"""Sora coupe rear lights. Sections in mm along the two aperture rails."""
import bpy
import bmesh
from mathutils import Vector

# Lower and upper rails, following the quarter panel around to the flank.
RAILS = [
    ((389,2269,166),(389,2269,328)), ((458,2259,166),(458,2262,328)),
    ((500,2255,166),(500,2255,328)), ((543,2247,166),(545,2248,329)),
    ((574,2241,165),(591,2236,329)), ((634,2222,165),(635,2219,328)),
    ((663,2211,164),(677,2198,326)), ((691,2196,165),(703,2180,325)),
    ((717,2179,165),(726,2160,323)), ((729,2169,165),(746,2138,319)),
    ((751,2146,165),(764,2114,314)), ((770,2121,165),(778,2090,307)),
    ((786,2094,164),(785,2079,302)), ((793,2081,162),(798,2055,290)),
    ((804,2053,160),(808,2031,268)), ((813,2028,159),(816,2017,231)),
    ((820,2008,159),(821,2005,203)),
]
# Heights relative to the inner lower corner. The curved trunk cutout
# moves the inner boundary outwards at the top of the red lens.
ROWS = [(0,389), (4,390), (9,391), (32,396), (55,402), (58,403),
        (84,407), (113,416), (130,425), (138,432), (152,446),
        (157,454), (162,462)]


def rebuild_taillights():
    for side, tag in ((1,'L'), (-1,'R')):
        obj = bpy.data.objects['taillight_' + tag]
        mesh = obj.data
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.clear()
        shade = bm.verts.layers.float_vector.new('shade')
        grid = []
        for h, inner in ROWS:
            t = h/162
            row = []
            for j, (low, high) in enumerate(RAILS):
                p = Vector(low).lerp(Vector(high), t)
                if j < 2:
                    p.x = inner if j == 0 else (inner+500)/2
                    p.y = 2255 + (500-p.x)*.14 + 4*t
                if 11 <= j <= 15:
                    # Clear strip turns down and ends before the outer red cap.
                    p.z -= min(t/.35, (1-t)/.65) * (0, 6, 15, 20, 6)[j-11]
                if j == 16 and h == 58:
                    p.z += 1
                row.append(p)
            row.insert(1, row[0].lerp(row[1], 4/(row[1]-row[0]).length))
            row.insert(-1, row[-1].lerp(row[-2], 5/(row[-2].y-row[-1].y)))
            verts = []
            for j,p in enumerate(row):
                tangent = row[min(j+1,len(row)-1)] - row[max(j-1,0)]
                out = Vector((-tangent.y,tangent.x,0)).normalized()
                rim = j in (0,len(row)-1) or h in (0,162)
                co = p + out * (0 if rim else 1 + 8*t*(1-t))
                co.x *= side
                verts.append(bm.verts.new(co/1000 - obj.location))
            grid.append(verts)

        for i, row in enumerate(grid):
            for j,v in enumerate(row):
                if i and j:
                    seal = i in (1,len(grid)-1) or (i == 5 and j < 15) or j in (1,len(row)-1)
                    mat = 1 if seal else 0 if i >= 5 or j >= 15 else 2 if j <= 3 else 3
                    a,b,c,d = grid[i-1][j-1],row[j-1],v,grid[i-1][j]
                    for tri in ((a,b,c),(a,c,d)):
                        face = bm.faces.new(tri if side == 1 else tri[::-1])
                        face.material_index = mat
                        face.smooth = True
                u = max(2,min(len(row)-3,j))
                w = max(2,min(len(grid)-3,i))
                across = row[u+1].co-row[u-1].co
                up = grid[w+1][j].co-grid[w-1][j].co
                v[shade] = up.cross(across).normalized()*side
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()


def fair_corners():
    """Continue the boot shoulder over the lamps, keeping the aperture locked."""
    def fade(t):
        t = min(1., max(0., t))
        return t*t*(3-2*t)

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
            u = abs(x)-614
            h = z-330
            weight = fade((y-2010)/135)*fade((482-z)/75)*fade((z-290)/32)
            if not weight:
                continue
            # Quadratic plan sweep lofted up from the top of the lens.
            depth = 2229 - .35*u - .00245*u*u - .08*h - .0039*h*h
            if i not in fixed:
                v.co.y += weight*max(-6, min(6, depth-y))*.001
            n = Vector((side*(.20+.003*u+.000022*u*u), 1, .06+.008*h)).normalized()
            old = Vector(shade.data[i].vector)
            shade.data[i].vector = old.lerp(n,weight).normalized()
        mesh.update()
