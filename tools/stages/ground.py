"""The real ground beside the stages, from Lantmäteriet's terrain model (Markhöjdmodell: laser-scanned ground, 1 m grid,
CC BY 4.0).
Usage, from the repo root: python3 -I tools/stages/ground.py [--streams | --lakes] [stages...]  (all if none given)
--streams leaves the grids in the stages' files as they are (a stage's take minutes) and writes only the streams;
--lakes likewise only the lakes.
-> src/physics/real/ground/<stage>.ts, one per stage folder, src/physics/real/ground.ts, which says where each part is,
and src/physics/real/groundFiles.ts, which loads the files.

Each part gets the ground's height on three grids in its own frame (the map fitted onto the part's road as in
roadside.py): every CELL m out to BAND m from its road and the run-up and runout past its ends, where the cars drive,
every FAR_CELL m out to FAR_BAND m, as far as the fog lets one see (the houses stand there too), and every FINE_CELL m
out to FINE_BAND m, in FINE_UNIT m steps: the road and its ditches as the model has them.
It also gets the courses of the streams under its bridges (part_streams): the map's lines with the water's level from
the model, which the game digs into the ground instead of making up a channel, and the lakes within LAKE_NEAR m of its
road (part_lakes): the map's shoreline with its islands, cut off LAKE_CLIP m round the whole stage, and the water's level
from the model. The game draws their water and digs their bed from these instead of along the road.
Each value is the mean of the model's 1 m pixels over the cell. The heights are relative to the part's road: the game's road heights
are the model's road surface smoothed, so the median difference along the road is taken off.

The model is read from the blocks lidar.py keeps, in the geodata folder ($RALLY_GEO/dtm);
missing blocks are fetched with lidar.py's Geotorget login (LM_USER and LM_PASS) when it is set, else a
part with more than MISSING of its cells outside the cached blocks is left out (and the game makes up its ground).
"""
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lidar
from landmarks import STAGES, cross, inside, join_rings
from roadside import Near, densify, fit_parts, game_parts, simplify

CELL = 5
BAND = 50
FAR_CELL = 20
FAR_BAND = 260
FINE_CELL = 1
FINE_BAND = 13
FINE_UNIT = 0.02
# The run-up before a part's start and its runout (the game adds 160 m past the end, and as much before the start
# when it is driven backwards).
ENDS = 200
MISSING = 0.05
# A stream's course is followed this far from the road (m), as far as the far grid, and has a point every STREAM_STEP m
# before the straight stretches are thinned out.
STREAM_FAR = FAR_BAND
STREAM_STEP = 4
# A lake comes with the part when its shore is this near its road (m): within the far grid, whose ground the game digs
# for it. Its shoreline is cut off this far round the whole stage's route (m), where the outer ground ends, in the same
# place for every part so the game can keep one part's copy of a lake two parts share; and simplified to LAKE_TOL m.
LAKE_NEAR = FAR_BAND
LAKE_CLIP = 1600
LAKE_TOL = 1.0
# One character per value: the difference to the previous value along the run, in decimetres, -45..44.
ALPHABET = ''.join(chr(c) for c in range(35, 127) if c not in (39, 92))
ZERO = 45
assert len(ALPHABET) == 90


def cell_height(back, x, z, cell=CELL):
    """The mean of the model's pixels (5 x 5 of them, evenly spread) over the cell centred on (x, z) in the part's frame,
    or None."""
    E, N = lidar.sweref(*back(x, z))
    k = cell / 5
    vs = [lidar.ground(E + dx * k, N + dz * k) for dx in (-2, -1, 0, 1, 2) for dz in (-2, -1, 0, 1, 2)]
    vs = [v for v in vs if v is not None]
    return sum(vs) / len(vs) if len(vs) > 12 else None


N = len(ALPHABET)
two = lambda v: ALPHABET[v // N] + ALPHABET[v % N]


def pack(cells, unit=0.1):
    """The cells {(i, j): height m} as (i0, j0, string): per row from j0 up, the number of runs along i, and per run its
    start (i - i0) and length in two characters each, its first height in two (in `unit` m + N * N // 2), then one
    character per following cell: the difference in `unit` m + ZERO, clamped, so a cliff comes out a little soft."""
    i0 = min(i for i, _ in cells); j0 = min(j for _, j in cells)
    out = ''
    for j in range(j0, max(j for _, j in cells) + 1):
        row = sorted(i for i, jj in cells if jj == j)
        runs = []
        k = 0
        while k < len(row):
            e = k
            while e + 1 < len(row) and row[e + 1] == row[e] + 1: e += 1
            runs.append(row[k:e + 1]); k = e + 1
        out += ALPHABET[len(runs)]
        for run in runs:
            q = round(cells[(run[0], j)] / unit)
            out += two(run[0] - i0) + two(len(run)) + two(q + N * N // 2)
            for i in run[1:]:
                d = max(-ZERO, min(ZERO - 1, round(cells[(i, j)] / unit) - q))
                q += d; out += ALPHABET[d + ZERO]
    return i0, j0, out


def unpack(i0, j0, s):
    cells = {}; k = 0; j = j0
    at = lambda k: ALPHABET.index(s[k]) * N + ALPHABET.index(s[k + 1])
    while k < len(s):
        n = ALPHABET.index(s[k]); k += 1
        for _ in range(n):
            i, length, q = at(k) + i0, at(k + 2), at(k + 4) - N * N // 2; k += 6
            cells[(i, j)] = q / 10
            for m in range(1, length): q += ALPHABET.index(s[k]) - ZERO; k += 1; cells[(i + m, j)] = q / 10
        j += 1
    return cells


assert unpack(*pack({(3, 5): 1.0, (4, 5): 1.24, (5, 5): 0.5, (6, 5): 9.9, (9, 5): -2, (3, 7): 0})) == {(3, 5): 1.0, (4, 5): 1.2, (5, 5): 0.5, (6, 5): 4.9, (9, 5): -2.0, (3, 7): 0.0}, 'pack/unpack'


def grid(f, near, xs, zs, cell, band, base, unit=0.1):
    """The cells within `band` m of the line, packed, and the share of them the model has no height for; None for the
    cells when more than MISSING lack it."""
    cells = {}
    for j in range(math.floor((min(zs) - band) / cell), math.ceil((max(zs) + band) / cell) + 1):
        for i in range(math.floor((min(xs) - band) / cell), math.ceil((max(xs) + band) / cell) + 1):
            if near(i * cell, j * cell, band + cell)[0] <= band + cell: cells[(i, j)] = None
    missing = 0
    for k in cells:
        cells[k] = cell_height(f['back'], k[0] * cell, k[1] * cell, cell)
        missing += cells[k] is None
    if missing > MISSING * len(cells): return None, missing / len(cells)
    # Scattered gaps (water, a missing pixel): the mean of the neighbours, a few rounds.
    for _ in range(10):
        for (i, j), v in list(cells.items()):
            if v is None:
                around = [cells.get((i + a, j + b)) for a in (-1, 0, 1) for b in (-1, 0, 1)]
                around = [u for u in around if u is not None]
                if around: cells[(i, j)] = sum(around) / len(around)
    cells = {k: v - base for k, v in cells.items() if v is not None}
    # The first height of a run holds +-N * N / 2 steps: where the ground strays further from the road's start (fine
    # steps on a long climb), the heights are packed around their middle, which follows them as a fourth value.
    lo, hi = min(cells.values()), max(cells.values())
    shift = 0 if max(-lo, hi) < (N * N // 2 - 1) * unit else round((lo + hi) / 2)
    return pack({k: v - shift for k, v in cells.items()}, unit) + ((shift,) if shift else ()), missing / len(cells)


def road_base(f, ys):
    """The game's road heights are the model's road surface, smoothed, from the part's start: the difference to take off
    the model's heights, or None where the model has none of the road."""
    diffs = sorted(h - y for (x, z), y in zip(f['road'], ys) if (h := cell_height(f['back'], x, z)) is not None)
    return diffs[len(diffs) // 2] if diffs else None


def part_ground(f, base):
    """The part's near, far and fine grids, each None where the model lacks too much, and the near and
    far grids' shares of missing cells."""
    road = f['road']
    (x0, z0), (x1, z1) = road[0], road[1]
    (xa, za), (xb, zb) = road[-2], road[-1]
    la, lb = math.hypot(x1 - x0, z1 - z0) or 1, math.hypot(xb - xa, zb - za) or 1
    line = [(x0 - (x1 - x0) / la * ENDS, z0 - (z1 - z0) / la * ENDS)] + road + [(xb + (xb - xa) / lb * ENDS, zb + (zb - za) / lb * ENDS)]
    near = Near(densify(line, 2))
    xs = [p[0] for p in line]; zs = [p[1] for p in line]
    if base is None: return None, None, None, 1, 1
    (a, ma), (b, mb) = grid(f, near, xs, zs, CELL, BAND, base), grid(f, near, xs, zs, FAR_CELL, FAR_BAND, base)
    c = grid(f, near, xs, zs, FINE_CELL, FINE_BAND, base, FINE_UNIT)[0]
    return a, b, c, ma, mb


def stream_levels(f, run, base):
    """The run [(x, z)...] as [(x, z, y)...] downstream, y the water's level in the part's frame: the model's lowest pixel
    within 3 m of the map's line (which misses the channel by a metre or two), the median of five points, and never
    higher than upstream of it (over a culvert the model has the road's bank). None where the model has nothing."""
    raw = []
    for x, z in run:
        E, N = lidar.sweref(*f['back'](x, z))
        vs = [v for dx in range(-3, 4) for dz in range(-3, 4) if (v := lidar.ground(E + dx, N + dz)) is not None]
        raw.append(min(vs) if vs else None)
    med = []
    for i in range(len(raw)):
        vs = sorted(v for v in raw[max(0, i - 2):i + 3] if v is not None)
        med.append(vs[len(vs) // 2] if vs else None)
    known = [v for v in med if v is not None]
    if not known: return None
    # The map's ways need not run downstream: the levels at the run's ends say which way the water flows.
    q = max(1, len(known) // 4)
    if sum(known[:q]) < sum(known[-q:]): run, med, known = run[::-1], med[::-1], known[::-1]
    y = known[0]; out = []
    for (x, z), v in zip(run, med):
        if v is not None: y = min(y, v)
        out.append((x, z, y - base))
    # Thinned out along the straight stretches, between the points where the level has changed by 0.3 m.
    thin = []; a = 0
    for b in range(1, len(out)):
        if abs(out[b][2] - out[a][2]) >= 0.3 or b == len(out) - 1: thin += simplify(out[a:b + 1], 0.3)[:-1]; a = b
    return thin + out[-1:]


def part_streams(f, feat, base):
    """The courses of the rivers and named streams that cross the part's road, which landmarks.py makes bridges of: each
    the map's line on through the ways it is split into (at culverts, mostly), as the stretches within STREAM_FAR m of
    the road that cross it, [(x, z, y)...] in the part's frame."""
    key = lambda g: (g['lat'], g['lon'])
    ways = [e for e in feat if e['type'] == 'way' and len(e.get('geometry') or []) > 1 and e.get('tags', {}).get('waterway') in ('river', 'stream')]
    road = f['road']; G = f['G']
    crosses = lambda line: any(cross(a, b, c, d) is not None for c, d in zip(line, line[1:]) for a, b in zip(road, road[1:]))
    far = lambda p: f['roadN'](*p, STREAM_FAR)[0] > STREAM_FAR
    used = set(); out = []
    for e in ways:
        t = e['tags']
        if id(e) in used or not (t['waterway'] == 'river' or t.get('name')): continue
        line = [G(key(g)) for g in e['geometry']]
        if all(far(p) for p in line) or not crosses(line): continue
        used.add(id(e)); chain = list(e['geometry'])
        for end in (0, -1):  # on from both ends while the stream stays near the road
            while not far(G(key(chain[end]))):
                on = [w for w in ways if id(w) not in used and key(chain[end]) in (key(w['geometry'][0]), key(w['geometry'][-1]))]
                if not on: break
                w = max(on, key=lambda w: w['tags'].get('name') == t.get('name'))  # the same stream, where another joins it
                used.add(id(w))
                g = w['geometry'] if key(w['geometry'][-1 - end]) == key(chain[end]) else w['geometry'][::-1]  # joined end to end
                chain = chain + g[1:] if end else g[:-1] + chain
        line = densify([G(key(g)) for g in chain], STREAM_STEP)
        k = 0
        while k < len(line):
            j = k
            while j < len(line) and not far(line[j]): j += 1
            run = line[k:j]; k = j + 1
            if len(run) > 1 and crosses(run) and (course := stream_levels(f, run, base)): out.append(course)
    return out


def clip(ring, x0, z0, x1, z1):
    """A closed ring cut off by the box (Sutherland-Hodgman): closed again, or [] where nothing of it is inside."""
    pts = ring[:-1]
    for k, lim, keep in ((0, x0, 1), (0, x1, -1), (1, z0, 1), (1, z1, -1)):
        if not pts: break
        cut = lambda a, b: (lambda t: (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))((lim - a[k]) / (b[k] - a[k]))
        out = []
        for a, b in zip(pts, pts[1:] + pts[:1]):
            ia, ib = (a[k] - lim) * keep >= 0, (b[k] - lim) * keep >= 0
            if ia: out.append(a)
            if ia != ib: out.append(cut(a, b))
        pts = out
    return pts + pts[:1] if len(pts) >= 3 else []


assert clip([(0, 0), (4, 0), (4, 4), (0, 4), (0, 0)], 1, -1, 9, 2) == [(1, 0), (4, 0), (4, 2), (1, 2), (1, 0)]


def simplify_ring(ring, tol):
    """A closed ring simplified as two halves, split at the point farthest from its first (Douglas-Peucker's recursion
    goes as deep as a half's points in the worst case, so a long shore is taken in pieces)."""
    k = max(range(len(ring)), key=lambda i: math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]))
    halves = [ring[:k + 1], ring[k:]]
    out = []
    for h in halves:
        for a in range(0, len(h) - 1, 400): out += simplify(h[a:a + 401], tol)[:-1]
    return out + [ring[-1]]


def part_lakes(f, feat, base):
    """The lakes whose shore comes within LAKE_NEAR m of the part's road: (id, level, outer ring, holes...) each, the rings
    [(x, z)...] closed in the part's frame and cut off LAKE_CLIP m round the whole stage's route, the level the model's
    most common height inside (to 0.1 m, where the laser data is flat over the water) relative to the part's road. A
    lake the model has nothing of is left out."""
    key = lambda g: (g['lat'], g['lon'])
    road = f['road']; G = f['G']; roadN = f['roadN']
    xs = [p[0] for p in f['stageN'].pts]; zs = [p[1] for p in f['stageN'].pts]
    box = (min(xs) - LAKE_CLIP, min(zs) - LAKE_CLIP, max(xs) + LAKE_CLIP, max(zs) + LAKE_CLIP)
    out = []
    for e in feat:
        if e.get('tags', {}).get('natural') != 'water': continue
        if e['type'] == 'way':
            outers, inners = ([e['geometry']] if e.get('geometry') and key(e['geometry'][0]) == key(e['geometry'][-1]) else []), []
        else:
            outers = join_rings([m['geometry'] for m in e.get('members', []) if m.get('role') == 'outer' and m.get('geometry')])
            inners = join_rings([m['geometry'] for m in e.get('members', []) if m.get('role') == 'inner' and m.get('geometry')])
        inners = [[G(key(g)) for g in r] for r in inners]
        for n, r in enumerate(outers):
            ring = [G(key(g)) for g in r]
            if not any(roadN(x, z, LAKE_NEAR)[0] <= LAKE_NEAR for x, z in densify(ring, 10)): continue
            holes = [h for h in inners if inside(h[0][0], h[0][1], ring)]
            # The level from points out beside the road that lie on the water.
            vs = {}
            for i in range(0, len(road), 2):
                (x, z), (x2, z2) = road[i], road[i + 1 if i + 1 < len(road) else i - 1]
                L = math.hypot(x2 - x, z2 - z) or 1; nx, nz = -(z2 - z) / L, (x2 - x) / L
                for off in range(15, LAKE_NEAR + 1, 15):
                    for sd in (1, -1):
                        px, pz = x + nx * off * sd, z + nz * off * sd
                        if not inside(px, pz, ring) or any(inside(px, pz, h) for h in holes): continue
                        E, N_ = lidar.sweref(*f['back'](px, pz))
                        v = lidar.ground(E, N_)
                        if v is not None: vs[round(v * 10)] = vs.get(round(v * 10), 0) + 1
            if sum(vs.values()) < 5: continue
            level = max(vs, key=vs.get) / 10 - base
            rings = [simplify_ring(c, LAKE_TOL) for c in (clip(q, *box) for q in [ring] + holes) if c]
            if rings and len(rings[0]) >= 4: out.append((e['id'] * 100 + n, level, rings))
    return out


def drawn_lakes(name, pn, lakes):
    """The part's lakes with those drawn by hand in <stage>/lakes.json (part: [[id, level, [ring...]]...], as part_lakes
    gives them) in place of the map's with the same id, or beside them."""
    path = os.path.join(HERE, name, 'lakes.json')
    drawn = json.load(open(path)).get(pn, []) if os.path.exists(path) else []
    return [l for l in lakes if l[0] not in {d[0] for d in drawn}] + [tuple(d) for d in drawn]


def heights_of(pn):
    """The road's heights (y) of a part in src/physics/real/*.ts."""
    import re
    for fn in os.listdir(os.path.join(HERE, '../../src/physics/real')):
        if not fn.endswith('.ts'): continue
        src = open(os.path.join(HERE, '../../src/physics/real', fn)).read()
        m = re.search(r"name: '%s',\s*road: \[(.*?)\n    \]" % re.escape(pn), src, re.S)
        if m: return [float(y) for y in re.findall(r'\[-?[\d.]+, -?[\d.]+, (-?[\d.]+)', m.group(1))]


def stage(name, parts_by_name, only_streams=False, only_lakes=False):
    """Each part's (near, far, fine, streams, lakes), for the parts the model covers; with only_streams just its
    streams, with only_lakes just its lakes."""
    out = {}
    # The map data landmarks.py took the bridges from, so each bridge finds its stream here.
    F = os.path.join(lidar.GEO, name, 'features.json')
    feat = json.load(open(F))['elements'] if os.path.exists(F) else []
    for f in fit_parts(name, parts_by_name):
        base = road_base(f, heights_of(f['pn']))
        if only_lakes:
            out[f['pn']] = [] if base is None else drawn_lakes(name, f['pn'], part_lakes(f, feat, base))
            f['report'](f"{len(out[f['pn']])} lakes")
            lidar._blocks.clear()
            continue
        if only_streams:
            out[f['pn']] = [] if base is None else part_streams(f, feat, base)
            f['report'](f"{len(out[f['pn']])} streams")
            continue
        a, b, c, ma, mb = part_ground(f, base)
        streams = part_streams(f, feat, base) if a else []
        lakes = drawn_lakes(name, f['pn'], part_lakes(f, feat, base)) if a else []
        f['report'](f'missing {ma:.1%} near' + ('' if a else ' (left out)') + f', {mb:.1%} far' + ('' if b else ' (left out)') + f', {len(streams)} streams, {len(lakes)} lakes')
        if a: out[f['pn']] = (a, b, c, streams, lakes)
        lidar._blocks.clear()  # a block is 8 MB as Python floats: keep only one part's
    return out


OUT = os.path.join(HERE, '../../src/physics/real/ground')


def write_streams(name, parts):
    """The parts' streams into src/physics/real/ground/<stage>.ts as it is, in place of those it has."""
    import re
    path = os.path.join(OUT, f'{name}.ts')
    if not os.path.exists(path): return
    lines = open(path).read().split('\n')
    for k, line in enumerate(lines):
        m = re.match(r"  '([^']+)': \{", line)
        if not m: continue
        streams = parts.get(m.group(1))
        lines[k] = re.sub(r'(, streams: \[\[.*?\]\])?((?:, lakes: .*)?) \},$', lambda m: (f", streams: [{', '.join(map(course, streams))}]" if streams else '') + m.group(2) + ' },', line)
    open(path, 'w').write('\n'.join(lines))


course = lambda pts: '[' + ', '.join('%g' % round(v, 1) for p in pts for v in p) + ']'
lakes_js = lambda lakes: ', '.join(f"{{ id: {i}, y: {'%g' % round(y, 1)}, rings: [{', '.join(map(course, rings))}] }}" for i, y, rings in lakes)


def write_lakes(name, parts):
    """The parts' lakes into src/physics/real/ground/<stage>.ts as it is, in place of those it has."""
    import re
    path = os.path.join(OUT, f'{name}.ts')
    if not os.path.exists(path): return
    lines = open(path).read().split('\n')
    for k, line in enumerate(lines):
        m = re.match(r"  '([^']+)': \{", line)
        if not m: continue
        lakes = parts.get(m.group(1))
        lines[k] = re.sub(r'(, lakes: \[\{.*\}\])? \},$', lambda _: (f", lakes: [{lakes_js(lakes)}]" if lakes else '') + ' },', line)
    open(path, 'w').write('\n'.join(lines))


def write_stage(name, parts):
    """src/physics/real/ground/<stage>.ts with the stage's parts, or no file when none has ground."""
    path = os.path.join(OUT, f'{name}.ts')
    if not parts:
        if os.path.exists(path): os.remove(path)
        return
    js = lambda g: f"[{g[0]}, {g[1]}, '{g[2]}'" + ''.join(f', {v}' for v in g[3:]) + ']'
    with open(path, 'w') as f:
        f.write(f"""/** The real ground beside {name}'s parts (see ../ground.ts). Generated by tools/stages/ground.py. */
import type {{ GroundData }} from '../ground';

export const GROUND: Record<string, GroundData> = {{
""")
        for pn, (a, b, c, streams, lakes) in parts.items():
            f.write(f"  '{pn}': {{ near: {js(a)}" + (f', far: {js(b)}' if b else '') + (f', fine: {js(c)}' if c else '') + (f", streams: [{', '.join(map(course, streams))}]" if streams else '') + (f", lakes: [{lakes_js(lakes)}]" if lakes else '') + ' },\n')
        f.write('};\n')


def write_index():
    """src/physics/real/ground.ts: the grids' layout and which file holds each part; and groundFiles.ts, which loads the files."""
    import re
    files = {fn[:-3]: re.findall(r"^  '([^']+)': \{", open(os.path.join(OUT, fn)).read(), re.M) for fn in sorted(os.listdir(OUT)) if fn.endswith('.ts')}
    with open(os.path.join(OUT, '../ground.ts'), 'w') as f:
        f.write(f"""/**
 * The real ground beside the stages in each part's frame, relative to the part's road heights: `near` on a
 * GROUND_CELL m grid out to GROUND_BAND m from the road (and past its ends), `far` on a GROUND_FAR_CELL m grid out to
 * GROUND_FAR_BAND m, and `fine` (if the model covers it) on a GROUND_FINE_CELL m grid out to {FINE_BAND} m in GROUND_FINE_UNIT m
 * steps. Each is [the first cell's i and j, the cells packed as in tools/stages/ground.py (pack), and a height added to
 * them where they lie far from the road's start]; cell
 * (i, j) lies at x = i * cell, z = j * cell. `streams` are the courses of the streams under the part's bridges, from
 * OpenStreetMap, with the water's level from the model, and `lakes` the lakes near its road, their shorelines from
 * OpenStreetMap and their levels from the model. One file per stage in ground/, loaded when a stage with its parts is
 * built. Generated by tools/stages/ground.py.
 *
 * Source: Lantmäteriet, Markhöjdmodell (laser-scanned ground), CC BY 4.0.
 * Map data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
 */

export const GROUND_CELL = {CELL};
export const GROUND_BAND = {BAND};
export const GROUND_FAR_CELL = {FAR_CELL};
export const GROUND_FAR_BAND = {FAR_BAND};
export const GROUND_FINE_CELL = {FINE_CELL};
export const GROUND_FINE_UNIT = {FINE_UNIT};
export const GROUND_ALPHABET = {ALPHABET!r};

export type GroundPacked = [number, number, string, number?];
export interface GroundData {{
  near: GroundPacked;
  far?: GroundPacked;
  fine?: GroundPacked;
  /** Each stream's course downstream: x, z and the water's level, three numbers per point. */
  streams?: number[][];
  /**
   * The lakes near the part's road: an id two parts' copies of a lake share, the water's level, and the map's shoreline
   * and then its islands, each ring x, z two numbers per point.
   */
  lakes?: {{ id: number; y: number; rings: number[][] }}[];
}}

/** The file in ground/ with each part's ground, by the part's name (groundFiles.ts loads them). */
export const GROUND_FILES: Record<string, string> = {{
""")
        for stem, pns in files.items():
            for pn in pns: f.write(f"  '{pn}': '{stem}',\n")
        f.write('};\n')
    with open(os.path.join(OUT, '../groundFiles.ts'), 'w') as f:
        f.write("""/**
 * The ground files by name (real/ground.ts says which part is in which), each loaded when a stage with its parts is
 * built. Apart from real/ground.ts, which the sync server bundles with the stages, so that the server never bundles the
 * files themselves. Generated by tools/stages/ground.py.
 */

import type { GroundData } from './ground';

export const GROUND_STAGES: Record<string, () => Promise<{ GROUND: Record<string, GroundData> }>> = {
""")
        for stem in files: f.write(f"  {stem}: () => import('./ground/{stem}'),\n")
        f.write('};\n')


if __name__ == '__main__':
    parts = game_parts()
    os.makedirs(OUT, exist_ok=True)
    only_streams = '--streams' in sys.argv; only_lakes = '--lakes' in sys.argv
    names = [a for a in sys.argv[1:] if a not in ('--streams', '--lakes')] or STAGES
    for n in names:
        if only_lakes: write_lakes(n, stage(n, parts, only_lakes=True))
        elif only_streams: write_streams(n, stage(n, parts, True))
        else: write_stage(n, stage(n, parts))
    write_index()
