"""Real special stage -> stage parts. Usage: python3 -I pipeline.py <config.json> <steps...>
Steps: red, osm, fit, route, parts, or gps, osm, route, parts. Config: map (png, relative), anchors [[px,py,lat,lon]...],
start [px,py], goal [px,py], parts [[name, from_m, to_m]...]; or gps [event id, line] and bbox in place of map, anchors,
start and goal. Working folder: the config's folder."""
import json, math, sys, struct, subprocess, heapq, os, urllib.request
import xml.etree.ElementTree as ET
# The working folder is the config's folder; 'map' is given relative to it.
cfg = json.load(open(sys.argv[1])); D = os.path.dirname(os.path.abspath(sys.argv[1]))
steps = sys.argv[2:]
HW = ('primary','secondary','tertiary','unclassified','residential','service','track','road')
def load(n): return json.load(open(f'{D}/{n}'))
def save(n, v): json.dump(v, open(f'{D}/{n}', 'w'))

if 'red' in steps:
    bmp = f'{D}/map.bmp'; subprocess.run(['sips', '-s', 'format', 'bmp', os.path.join(D, cfg['map']), '--out', bmp], check=True, capture_output=True)
    b = open(bmp, 'rb').read(); off = struct.unpack_from('<I', b, 10)[0]; w, h = struct.unpack_from('<ii', b, 18); bpp = struct.unpack_from('<H', b, 28)[0]
    row = ((w * bpp // 8) + 3) & ~3; flip = h > 0; h = abs(h); pts = []
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            i = off + ((h - 1 - y) if flip else y) * row + x * (bpp // 8); B, G, R = b[i], b[i+1], b[i+2]
            # Redness instead of fixed thresholds: the line is semi-transparent and takes on different hues over different backgrounds.
            # 'line': 'orange' for Royal Rally's overview maps, whose stages are drawn in orange.
            if cfg.get('line') == 'orange': hit = R > 190 and 80 < G < 160 and B < 80
            else: hit = R > 140 and R - G > 90 and R - B > 80 and G < 110
            if hit: pts.append((x, y))
    save('red.json', pts); print('red px', len(pts), file=sys.stderr)

if 'anchors' in cfg: lats = [a[2] for a in cfg['anchors']]; lons = [a[3] for a in cfg['anchors']]
else: lons, lats = cfg['bbox'][0::2], cfg['bbox'][1::2]
LAT0, LON0 = sum(lats) / len(lats), sum(lons) / len(lons)
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110540
def m(lat, lon): return ((lon - LON0) * KX, (lat - LAT0) * KY)

if 'gps' in steps:
    # 'gps': [event id, line] on tulospalvelu.fi's tracking map: the organiser's line of the special stage, in place of
    # a map. It becomes red.json with 1 px = 1 m and an identity affine.json, so 'route' and 'parts' work unchanged.
    gid, k = cfg['gps']
    req = urllib.request.Request(f'https://www.tulospalvelu.fi/gps/{gid}/extrafile1.txt', headers={'User-Agent': 'rally-sim-research/0.1'})
    lines, cur = [], None
    for row in urllib.request.urlopen(req, timeout=60).read().decode('utf-8', 'replace').splitlines():
        p = row.strip().split('|')
        if p[0] == 'LINESTART': cur = []
        elif p[0] == 'LINEPOINT' and cur is not None: cur.append(m(float(p[2]), float(p[1])))
        elif p[0] == 'LINEEND' and cur: lines.append(cur); cur = None
    line = lines[k]; pts = []
    for a, b in zip(line, line[1:]):
        n = max(1, int(math.hypot(b[0]-a[0], b[1]-a[1])))
        pts += [(round(a[0]+(b[0]-a[0])*i/n), round(a[1]+(b[1]-a[1])*i/n)) for i in range(n)]
    pts = list(dict.fromkeys(pts))
    save('red.json', pts); save('affine.json', {'AX': [1, 0, 0], 'AY': [0, 1, 0]})
    print('gps line', k, 'of', len(lines), 'km', round(sum(math.hypot(b[0]-a[0], b[1]-a[1]) for a, b in zip(line, line[1:])) / 1000, 2), file=sys.stderr)
if 'gps' in cfg and 'route' in steps:
    red = load('red.json'); cfg.setdefault('start', red[0]); cfg.setdefault('goal', red[-1])

if 'osm' in steps:
    pad = 0.04; bb = tuple(cfg['bbox']) if 'bbox' in cfg else (min(lons) - pad * 2, min(lats) - pad, max(lons) + pad * 2, max(lats) + pad)
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from osm import osm_xml
    osm_xml((bb[1], bb[0], bb[3], bb[2]), f'{D}/map.osm'); print('osm ok', bb, file=sys.stderr)

# The longest detour cut_detours removes (m).
DETOUR = 400

def cut_detours(pts):
    """The route with its detours cut: where it runs up a side road and back to the junction it left (a point of the
    GPS line beside the road pulls it there), it carries on from the junction. Returns the points and, per detour,
    where along the route it started and how long it was (m)."""
    out, cuts, s = [], [], [0.0]
    for p in pts:
        k = next((j for j in range(len(out) - 2, -1, -1) if s[-1] - s[j] <= DETOUR and math.hypot(out[j][0] - p[0], out[j][1] - p[1]) < 0.5), None)
        if k is not None and s[-1] - s[k] > 1:
            cuts.append((s[k], s[-1] + math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]) - s[k]))
            del out[k + 1:]; del s[k + 1:]
            continue
        if out: s.append(s[-1] + math.hypot(p[0] - out[-1][0], p[1] - out[-1][1]))
        out.append(p)
    return out, cuts

def roads():
    root = ET.parse(f'{D}/map.osm').getroot()
    nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for n in root.iter('node')}
    ways = []
    for w in root.iter('way'):
        tags = {t.get('k'): t.get('v') for t in w.iter('tag')}
        if tags.get('highway') in HW: ways.append((w.get('id'), tags, [r.get('ref') for r in w.iter('nd') if r.get('ref') in nodes]))
    return nodes, ways

def solve3(A, y):
    def det(M): return M[0][0]*(M[1][1]*M[2][2]-M[1][2]*M[2][1])-M[0][1]*(M[1][0]*M[2][2]-M[1][2]*M[2][0])+M[0][2]*(M[1][0]*M[2][1]-M[1][1]*M[2][0])
    Dt = det(A); out = []
    for c in range(3):
        M = [r[:] for r in A]
        for r in range(3): M[r][c] = y[r]
        out.append(det(M) / Dt)
    return out
def lstsq(P, Q):
    A = [[0]*3 for _ in range(3)]; bx = [0]*3; by = [0]*3
    for (x, y), (qx, qy) in zip(P, Q):
        v = (x, y, 1)
        for i in range(3):
            bx[i] += v[i]*qx; by[i] += v[i]*qy
            for j in range(3): A[i][j] += v[i]*v[j]
    return solve3(A, bx), solve3(A, by)

if 'fit' in steps:
    nodes, ways = roads(); segs = []
    for _, _, refs in ways:
        for a, b in zip(refs, refs[1:]): segs.append((m(*nodes[a]), m(*nodes[b])))
    G = 200.0; grid = {}
    for i, (a, b) in enumerate(segs):
        for gx in range(int(min(a[0], b[0]) // G), int(max(a[0], b[0]) // G) + 1):
            for gy in range(int(min(a[1], b[1]) // G), int(max(a[1], b[1]) // G) + 1): grid.setdefault((gx, gy), []).append(i)
    def nearest(p):
        best = (1e18, None); gx, gy = int(p[0] // G), int(p[1] // G)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for i in grid.get((gx+dx, gy+dy), []):
                    a, b = segs[i]; vx, vy = b[0]-a[0], b[1]-a[1]; L = vx*vx + vy*vy or 1e-9
                    t = max(0, min(1, ((p[0]-a[0])*vx + (p[1]-a[1])*vy) / L)); q = (a[0]+t*vx, a[1]+t*vy)
                    d = (q[0]-p[0])**2 + (q[1]-p[1])**2
                    if d < best[0]: best = (d, q)
        return best
    if 'scale' in cfg:
        a0 = cfg['anchors'][cfg.get('anchor', 0)]; k = cfg['scale']; e0, n0 = m(a0[2], a0[3])
        AX, AY = [k, 0, e0 - k * a0[0]], [0, -k, n0 + k * a0[1]]
    else:
        AX, AY = lstsq([(a[0], a[1]) for a in cfg['anchors']], [m(a[2], a[3]) for a in cfg['anchors']])
    res = [(math.hypot(AX[0]*a[0]+AX[1]*a[1]+AX[2]-m(a[2],a[3])[0], AY[0]*a[0]+AY[1]*a[1]+AY[2]-m(a[2],a[3])[1])) for a in cfg['anchors']]
    print('anchor residuals m', [round(r) for r in res], file=sys.stderr)
    red = load('red.json')
    for it in range(12):
        P, Q, ds = [], [], []
        for p in red:
            d, q = nearest((AX[0]*p[0]+AX[1]*p[1]+AX[2], AY[0]*p[0]+AY[1]*p[1]+AY[2]))
            if q is not None and d < 150**2: P.append(p); Q.append(q); ds.append(math.sqrt(d))
        ds.sort()
        if cfg.get('fit') == 'translate':
            # Translation only: scale and rotation stay fixed (a dense town road network otherwise pulls it askew).
            ex = sum(q[0] - (AX[0]*p[0]+AX[1]*p[1]+AX[2]) for p, q in zip(P, Q)) / len(P)
            ny = sum(q[1] - (AY[0]*p[0]+AY[1]*p[1]+AY[2]) for p, q in zip(P, Q)) / len(P)
            AX = [AX[0], AX[1], AX[2] + ex]; AY = [AY[0], AY[1], AY[2] + ny]
        else: AX, AY = lstsq(P, Q)
    print('fit median', round(ds[len(ds)//2], 1), 'p90', round(ds[int(len(ds)*.9)], 1), file=sys.stderr)
    save('affine.json', {'AX': AX, 'AY': AY})

if 'route' in steps:
    nodes, ways = roads(); aff = load('affine.json'); AX, AY = aff['AX'], aff['AY']
    tf = lambda p: (AX[0]*p[0]+AX[1]*p[1]+AX[2], AY[0]*p[0]+AY[1]*p[1]+AY[2])
    red = [tf(p) for p in load('red.json')]; RG = 50.0; rg = {}
    for p in red: rg.setdefault((int(p[0]//RG), int(p[1]//RG)), []).append(p)
    def rd(p):
        gx, gy = int(p[0]//RG), int(p[1]//RG); best = 1e9
        for dx in range(-3, 4):
            for dy in range(-3, 4):
                for q in rg.get((gx+dx, gy+dy), []): best = min(best, math.hypot(p[0]-q[0], p[1]-q[1]))
        return best
    adj = {}; wayof = {}
    for wid, tags, refs in ways:
        for a, b in zip(refs, refs[1:]):
            pa, pb = m(*nodes[a]), m(*nodes[b]); L = math.hypot(pb[0]-pa[0], pb[1]-pa[1])
            d = min(rd(pa), rd(pb), rd(((pa[0]+pb[0])/2, (pa[1]+pb[1])/2)))
            c = L * (1 + (min(d, 400) / 40) ** 2)
            adj.setdefault(a, []).append((b, c)); adj.setdefault(b, []).append((a, c)); wayof[(a, b)] = wayof[(b, a)] = wid
    # Gaps in OSM: where a road ends near the red line, the route follows the line on the map
    # (a pixel graph through the red pixels) to the nearest other road. Costs three times more than OSM.
    raw = load('red.json'); pix = {(p[0], p[1]) for p in raw}
    # 'pixel_gap': how far (px) the trace may jump where a marker drawn over the line breaks it.
    GAP = range(-cfg.get('pixel_gap', 2), cfg.get('pixel_gap', 2) + 1, 2)
    det = AX[0]*AY[1] - AX[1]*AY[0]
    def topx(e, n): e -= AX[2]; n -= AY[2]; return ((AY[1]*e - AX[1]*n)/det, (-AY[0]*e + AX[0]*n)/det)
    mpp = math.hypot(AX[0], AY[0])  # metres per pixel
    def nearpix(p, r=12):
        x, y = topx(*p); best = None
        for q in pix:
            d = (q[0]-x)**2 + (q[1]-y)**2
            if d < r*r and (best is None or d < best[0]): best = (d, q)
        return best[1] if best else None
    deg = {n: len(v) for n, v in adj.items()}
    near = [n for n in adj if rd(m(*nodes[n])) < 30]
    npix = {}
    for n in near:
        q = nearpix(m(*nodes[n]))
        if q: npix.setdefault(q, []).append(n)
    virtual = {}
    for A in [n for n in near if deg[n] == 1]:
        src = nearpix(m(*nodes[A]))
        if not src: continue
        dist2 = {src: 0}; prv = {}; pq2 = [(0, src)]; limit = 2500 / mpp
        while pq2:
            dd, u = heapq.heappop(pq2)
            if dd > dist2[u] or dd > limit: continue
            for dx in GAP:
                for dy in GAP:
                    v = (u[0]+dx, u[1]+dy)
                    if v == u or v not in pix: continue
                    nd = dd + math.hypot(dx, dy)
                    if nd < dist2.get(v, 1e18): dist2[v] = nd; prv[v] = u; heapq.heappush(pq2, (nd, v))
        for q, Bs in npix.items():
            if q not in dist2 or dist2[q] * mpp < 100: continue
            for B in Bs:
                if B == A: continue
                path = [q]
                while path[-1] != src: path.append(prv[path[-1]])
                geo = [tf(pp) for pp in reversed(path[::3])]
                c = 3 * dist2[q] * mpp
                adj[A].append((B, c)); adj[B].append((A, c)); virtual[(A, B)] = geo; virtual[(B, A)] = geo[::-1]
    print('bridges', len(virtual) // 2, file=sys.stderr)
    nn = lambda p: min(adj, key=lambda n: math.hypot(m(*nodes[n])[0]-p[0], m(*nodes[n])[1]-p[1]))
    # The route goes via the waypoints in order ('via', pixels), e.g. when start and finish are close together.
    stops = [nn(tf(p)) for p in [cfg['start'], *cfg.get('via', []), cfg['goal']]]
    path = [stops[0]]
    for start, goal in zip(stops, stops[1:]):
        dist = {start: 0}; prev = {}; pq = [(0, start)]
        while pq:
            dd, u = heapq.heappop(pq)
            if u == goal: break
            if dd > dist[u]: continue
            for v, c in adj[u]:
                if dd + c < dist.get(v, 1e18): dist[v] = dd + c; prev[v] = u; heapq.heappush(pq, (dd + c, v))
        leg = [goal]
        while leg[-1] != start: leg.append(prev[leg[-1]])
        path += leg[::-1][1:]
    pts = [m(*nodes[path[0]])]; traced = 0
    for a, b in zip(path, path[1:]):
        if (a, b) in virtual:
            g = virtual[(a, b)]; traced += sum(math.hypot(q[0]-p[0], q[1]-p[1]) for p, q in zip(g, g[1:])); pts += g
        pts.append(m(*nodes[b]))
    print('traced from map km', round(traced / 1000, 2), file=sys.stderr)
    pts, cuts = cut_detours(pts)
    for at, length in cuts: print('detour cut at m', round(at), 'length m', round(length), file=sys.stderr)
    L = sum(math.hypot(b[0]-a[0], b[1]-a[1]) for a, b in zip(pts, pts[1:])); off = sorted(rd(p) for p in pts)
    print('route km', round(L/1000, 2), 'max off red', round(off[-1]), 'p90', round(off[int(len(off)*.9)]), file=sys.stderr)
    save('route.json', [{'lat': LAT0 + n / KY, 'lon': LON0 + e / KX} for e, n in pts])

if 'parts' in steps:
    route = load('route.json'); nodes, ways = roads()
    P = [m(p['lat'], p['lon']) for p in route]; s = [0.0]
    for a, b in zip(P, P[1:]): s.append(s[-1] + math.hypot(b[0]-a[0], b[1]-a[1]))
    TOTAL = s[-1]
    def at(d):
        d = min(max(d, 0), TOTAL)
        for i in range(len(s)-1):
            if s[i+1] >= d:
                t = (d - s[i]) / ((s[i+1]-s[i]) or 1); return (P[i][0]+(P[i+1][0]-P[i][0])*t, P[i][1]+(P[i+1][1]-P[i][1])*t)
    STEP = 20
    # Where the route turns at a junction (a node with more than two roads), the stage keeps the map's corner, as a
    # junction looks: an arc of JUNCTION_R centre line radius through the junction's mouth, a point every ARC_STEP m, in
    # place of the STEP m points around it; elsewhere tight corners are eased below. As build.ts's centreLine.
    JUNCTION_R, JUNCTION_REACH, JUNCTION_TURN, ARC_STEP, ARC_CLEAR = 10.0, 30.0, 0.5, 5.0, 5.0
    near = {}
    for _, _, refs in ways:
        for k, ref in enumerate(refs):
            near.setdefault(ref, set()).update(refs[j] for j in (k - 1, k + 1) if 0 <= j < len(refs))
    at_ref = {(round(lat, 7), round(lon, 7)): ref for ref, (lat, lon) in nodes.items()}
    # (point, distance along the route, kept as it is)
    pts = [(at(d), d, False) for d in range(0, int(TOTAL) + 1, STEP)]; end = 0; corners = 0
    # A part never starts or ends on a corner, so the parts' frames stay where they were.
    bounds = [v for _, x, y in cfg['parts'] for v in (x, y)]
    for i, p in enumerate(route):
        if not 0 < i < len(route) - 1 or len(near.get(at_ref.get((round(p['lat'], 7), round(p['lon'], 7))), ())) < 3: continue
        node, pin, pout = P[i], at(s[i] - 15), at(s[i] + 15)
        u, v = (node[0] - pin[0], node[1] - pin[1]), (pout[0] - node[0], pout[1] - node[1])
        lu, lv = math.hypot(*u), math.hypot(*v)
        if lu < 1 or lv < 1: continue
        ux, uz, vx, vz = u[0] / lu, u[1] / lu, v[0] / lv, v[1] / lv
        cross = ux * vz - uz * vx; ang = math.atan2(abs(cross), ux * vx + uz * vz)
        if ang < JUNCTION_TURN: continue
        T = JUNCTION_R * math.tan(ang / 2)
        if T > JUNCTION_REACH or s[i] - T < end + STEP or s[i] + T > pts[-1][1] - STEP: continue
        if any(s[i] - T - ARC_CLEAR - STEP <= x <= s[i] + T + ARC_CLEAR + STEP for x in bounds):
            print('junction corner left out at a part boundary, m', round(s[i]), file=sys.stderr); continue
        R = JUNCTION_R; side = 1 if cross > 0 else -1
        A = (node[0] - ux * T, node[1] - uz * T); C = (A[0] - uz * R * side, A[1] + ux * R * side); dx, dz = A[0] - C[0], A[1] - C[1]
        n = max(2, math.ceil(R * ang / ARC_STEP))
        arc = [((C[0] + dx * math.cos(side * ang * k / n) - dz * math.sin(side * ang * k / n), C[1] + dx * math.sin(side * ang * k / n) + dz * math.cos(side * ang * k / n)), s[i] - T + 2 * T * k / n, True) for k in range(n + 1)]
        pts = sorted([q for q in pts if q[1] < s[i] - T - ARC_CLEAR or q[1] > s[i] + T + ARC_CLEAR] + arc, key=lambda q: q[1]); end = s[i] + T; corners += 1
    full = [q[0] for q in pts]; fixed = [q[2] for q in pts]; dist = [q[1] for q in pts]
    print('junction corners', corners, file=sys.stderr)
    sm = [full[0]] + [full[i] if fixed[i] else ((full[i-1][0]+2*full[i][0]+full[i+1][0])/4, (full[i-1][1]+2*full[i][1]+full[i+1][1])/4) for i in range(1, len(full)-1)] + [full[-1]]
    # The radius the line turns with at point i: its two segments' mean length over the turn.
    def turn(i):
        a, b, c = sm[i-1], sm[i], sm[i+1]
        h1, h2 = math.atan2(b[1]-a[1], b[0]-a[0]), math.atan2(c[1]-b[1], c[0]-b[0])
        return abs(math.atan2(math.sin(h2-h1), math.cos(h2-h1)))
    def radius(i):
        ang = turn(i)
        return (math.hypot(sm[i][0]-sm[i-1][0], sm[i][1]-sm[i-1][1]) + math.hypot(sm[i+1][0]-sm[i][0], sm[i+1][1]-sm[i][1])) / 2 / ang if ang > 1e-6 else 1e9
    # Other corners are smoothed to at least about 15 m radius, so a car gets round.
    MIN_R = 30.0; moved = 0
    for it in range(200):
        changed = False
        for i in range(1, len(sm)-1):
            # A point beside a junction corner keeps its place: its bend is the corner's, which stays as it is.
            # Points STEP m apart here, so the radius is measured on STEP: on the points' own spacing a hairpin's points
            # would draw closer as they are eased and never settle.
            if fixed[i-1] or fixed[i] or fixed[i+1] or STEP / max(turn(i), 1e-9) >= MIN_R: continue
            a, b, c = sm[i-1], sm[i], sm[i+1]
            nb = (0.5*b[0] + 0.25*(a[0]+c[0]), 0.5*b[1] + 0.25*(a[1]+c[1])); moved = max(moved, math.hypot(nb[0]-full[i][0], nb[1]-full[i][1])); sm[i] = nb; changed = True
        if not changed: break
    print('corner smoothing: max shift m', round(moved, 1), file=sys.stderr)
    if os.path.exists(f'{D}/elev.json') and len(load('elev.json')) == len(sm): ys = load('elev.json')
    else:
        # The road surface in Lantmäteriet's laser-scanned terrain model (lidar.py).
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        from lidar import heights
        ys = heights([(LAT0 + n / KY, LON0 + e / KX) for e, n in sm])
        assert None not in ys, 'the terrain model has no height for part of the route'
        save('elev.json', [round(y, 2) for y in ys])
    ys = [(ys[max(0,i-1)] + 2*ys[i] + ys[min(len(ys)-1,i+1)]) / 4 for i in range(len(ys))]
    # With 'max_grade' the profile is smoothed where it is steeper, but only there, so hills and crests otherwise stay.
    # It was needed for EU-DEM, whose 25 m pixels picked up shore banks and ditches; the laser heights seldom reach it.
    if 'max_grade' in cfg:
        g = cfg['max_grade']; seg = [math.hypot(sm[i+1][0]-sm[i][0], sm[i+1][1]-sm[i][1]) for i in range(len(sm)-1)]
        for _ in range(2000):
            changed = False
            for i in range(len(ys)-1):
                d = ys[i+1] - ys[i]; lim = g * seg[i]
                if abs(d) > lim + 1e-3:
                    adj = (abs(d) - lim) / 2 * (1 if d > 0 else -1); ys[i] += adj; ys[i+1] -= adj; changed = True
            if not changed: break
        print('max grade after', round(max(abs(ys[i+1]-ys[i]) / max(seg[i], 1e-6) for i in range(len(ys)-1)) * 100, 1), '%', file=sys.stderr)
    # The width from the road's type in OSM (widths.py), at least 8 m in tight corners, and the surface from its tags.
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from widths import widths_and_surfaces
    byType, surf = widths_and_surfaces([(LAT0 + n / KY, LON0 + e / KX) for e, n in sm], f'{D}/map.osm')
    ridx = {(round(p['lat'], 7), round(p['lon'], 7)): i for i, p in enumerate(route)}
    def segd(q, A, B):
        vx, vy = B[0]-A[0], B[1]-A[1]; L2 = vx*vx + vy*vy or 1e-9
        t = max(0, min(1, ((q[0]-A[0])*vx + (q[1]-A[1])*vy) / L2)); return math.hypot(A[0]+vx*t-q[0], A[1]+vy*t-q[1])
    out = []
    for name, a, b in cfg['parts']:
        b = min(b, int(TOTAL)); i0, i1 = (max(i for i in range(len(sm)) if dist[i] <= v + 1e-6) for v in (a, b)); ox, oz = sm[i0]
        loc = lambda e, n: (-(e - ox), n - oz)
        # Wider road in tight corners (under about 30 m radius), as at a junction where the car can use the mouth.
        def sharp(i): return 0 < i < len(sm) - 1 and radius(i) < 30
        # STEP m either side: past a junction corner's close points too, where the car comes out of it.
        wide = lambda i: any(sharp(j) for j in range(max(0, i - 5), min(len(sm), i + 6)) if abs(dist[j] - dist[i]) <= STEP + 1e-6)
        pts = [(*loc(*sm[i]), ys[i] - ys[i0], max(byType[i], 8 if wide(i) else 6)) for i in range(i0, i1 + 1)]
        road = sm[max(0, i0-2):i1+3]; droad = lambda q: min(segd(q, A, B) for A, B in zip(road, road[1:]))
        spurs = []
        for _, _, refs in ways:
            for k, ref in enumerate(refs):
                ri = ridx.get((round(nodes[ref][0], 7), round(nodes[ref][1], 7)))
                if ri is None or not (a + 40 < s[ri] < b - 60): continue
                for dirn in (1, -1):
                    seq = [m(*nodes[refs[j]]) for j in range(k, len(refs) if dirn > 0 else -1, dirn)]
                    if len(seq) < 2: continue
                    ps = [seq[0]]; L = 0
                    for pa, pb in zip(seq, seq[1:]):
                        d = math.hypot(pb[0]-pa[0], pb[1]-pa[1])
                        if L + d >= 80: t = (80-L)/d; ps.append((pa[0]+(pb[0]-pa[0])*t, pa[1]+(pb[1]-pa[1])*t)); L = 80; break
                        L += d; ps.append(pb)
                    if L < 40: continue
                    # The first point after the junction at least 20 m away, so the direction and the barrier come out right.
                    ps = [ps[0]] + [q for q in ps[1:-1] if math.hypot(q[0]-ps[0][0], q[1]-ps[0][1]) >= 20] + [ps[-1]]
                    dense = []; acc = 0
                    for pa, pb in zip(ps, ps[1:]):
                        d = math.hypot(pb[0]-pa[0], pb[1]-pa[1]); n = max(1, int(d // 5))
                        for kk in range(1, n+1): acc += d/n; dense.append((acc, (pa[0]+(pb[0]-pa[0])*kk/n, pa[1]+(pb[1]-pa[1])*kk/n)))
                    if any(dd >= 15 and droad(q) < 12 for dd, q in dense): continue
                    if any(math.hypot(ps[-1][0]-o[-1][0], ps[-1][1]-o[-1][1]) < 40 for o in spurs): continue
                    spurs.append(ps)
        sep = min([math.hypot(pts[i][0]-pts[j][0], pts[i][1]-pts[j][1]) for i in range(len(pts)) for j in range(i+8, len(pts))] or [1e9])
        print(name, f'{(b-a)/1000:.1f} km', 'elev', round(min(p[2] for p in pts)), round(max(p[2] for p in pts)), 'spurs', len(spurs), 'closest', round(sep), file=sys.stderr)
        out.append({'name': name, 'road': [[round(x, 1), round(z, 1), round(y, 1)] + ([w] if w != 6 else []) for x, z, y, w in pts], 'spurs': [[{'x': round(loc(*q)[0]), 'z': round(loc(*q)[1])} for q in sp] for sp in spurs]})
        if 'a' in surf[i0:i1 + 1]: out[-1]['surfaces'] = surf[i0:i1 + 1]
    print('total km', round(TOTAL/1000, 2), file=sys.stderr); save('parts.json', out)
