"""The land around each stage as seen from an aeroplane on its page, from OpenStreetMap -> src/assets/map-<stage>.json and
src/stageMaps.ts.
Usage, from the repo root: python3 -I tools/stages/maps.py [stage folders or names...]  (all if none given; needs node_modules)

Fields, bogs, water, roads, railways and buildings for as far around the stage as a wide screen shows; the rest is
forest. src/aerialWorker.ts paints it. The map data is cut out of the extract of Sweden (osm.py) each time. Each map is in its
stage's own frame (roadside.py's fit), in units of a MAP_UNITS-th of the stage's longer side, so a 20 km stage's file
is no larger than a 4 km one's.
"""
import json, math, os, re, subprocess, sys
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)  # -I leaves the script's folder out
from osm import elements
from landmarks import STAGES, join_rings
from ground import clip, simplify_ring
from roadside import fit_parts, game_parts, simplify

ROOT = os.path.join(HERE, '../..')
KEYS = ['natural', 'waterway', 'landuse', 'highway', 'building', 'railway']
MAP_UNITS = 2000
# How far the map reaches from the stage's middle to the west, the east and either way north and south, in the stage's
# longer side: it fills a 16:9 screen (past it there is mist), on which the stage lies left of the middle (index.html, .stagemap.real).
WEST, EAST, UP = 1.6, 2.4, 1.15

AREAS = ['open', 'field', 'bog', 'water']
def area(t):
    if t.get('natural') == 'water' or t.get('waterway') == 'riverbank': return 'water'
    if t.get('natural') == 'wetland': return 'bog'
    if t.get('landuse') in ('farmland', 'farmyard'): return 'field'
    if t.get('landuse') in ('meadow', 'grass', 'residential', 'clearcut', 'industrial', 'quarry') or t.get('natural') in ('grassland', 'scrub', 'heath'): return 'open'

# Line widths in map units. From high up (a stage longer than FAR m) the smallest roads are left out.
ROADS = {'motorway': 9, 'trunk': 9, 'primary': 9, 'secondary': 8, 'tertiary': 7, 'unclassified': 5, 'residential': 4, 'service': 3, 'track': 3}
FAR = 9000


def stage_defs():
    """Every stage of the game but the reversed ones (they share the map): name, season, parts and its line [[x, z]...]."""
    js = """import { STAGES, FULL_STAGES } from './src/physics/stages.ts';
      console.log(JSON.stringify([...STAGES, ...FULL_STAGES].filter((s) => s.credit && !s.name.endsWith(' baklänges')).map((s) =>
        ({ name: s.name, season: s.winter ? 'winter' : s.autumn ? 'autumn' : 'summer', parts: s.legs ?? [s.name], points: s.points.map((p) => [p.x, p.z]) }))));"""
    return json.loads(subprocess.run(['npx', 'tsx', '--input-type=module', '-e', js], cwd=ROOT, check=True, capture_output=True, text=True).stdout)


def reach(points):
    """The map's middle on the ground (x, z) and the length of its MAP_UNITS (m)."""
    xs, zs = zip(*points)
    return (min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2, max(max(xs) - min(xs), max(zs) - min(zs))


def plain(G):
    """G (lat, lon) -> (x, z) without its correction near the stage's road, a few metres the map does not show: it takes a
    search per point. Beyond 300 m G is linear, so three far points give it."""
    o, a, b = (G(ll) for ll in ((50, 10), (60, 10), (50, 20)))
    return lambda ll: tuple(o[i] + (a[i] - o[i]) * (ll[0] - 50) / 10 + (b[i] - o[i]) * (ll[1] - 10) / 10 for i in (0, 1))


def sea(ways, W, H):
    """The sea as rings within the map's box, from its coastlines (land on their left): each stretch of coast in the box,
    closed clockwise along the box's edge to the next one. Whole islands stay as rings of their own, holes in it."""
    ways = [list(w) for w in ways]; ends = {w[0]: w for w in ways}
    lines = []
    while ends:
        line = ends.pop(next((k for k in ends if not any(w[-1] == k for w in ends.values())), next(iter(ends))))
        while line[-1] != line[0] and line[-1] in ends: line = line + ends.pop(line[-1])[1:]
        lines.append(line)
    inside = lambda p: 0 < p[0] < W and 0 < p[1] < H
    def crossings(p, q):
        """Where the step from p to q crosses the edge, in order."""
        at = []
        for i, size in ((0, W), (1, H)):
            for v in (0, size):
                if (p[i] - v) * (q[i] - v) < 0:
                    t = (v - p[i]) / (q[i] - p[i]); c = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; c[i] = v
                    if -1e-6 <= c[1 - i] <= (H if i == 0 else W) + 1e-6: at.append((t, tuple(c)))
        return [c for _, c in sorted(at)]
    rings, runs = [], []
    for line in lines:
        if all(map(inside, line)):
            if line[0] == line[-1]: rings.append(line)
            continue
        if line[0] == line[-1]:  # start a ring outside, so that no stretch is cut in two
            k = next(i for i, p in enumerate(line) if not inside(p)); line = line[k:] + line[1:k + 1]
        run = None
        for p, q in zip(line, line[1:]):
            for c in crossings(p, q):
                if run is None: run = [c]
                else: runs.append(run + [c]); run = None
            if run is not None and inside(q): run.append(q)
    # A place on the edge as its way round clockwise from the top left corner.
    around = lambda p: p[0] if p[1] == 0 else W + p[1] if p[0] == W else 2 * W + H - p[0] if p[1] == H else 2 * W + 2 * H - p[1]
    corners = [(0, 0), (W, 0), (W, H), (0, H)]; whole = 2 * W + 2 * H
    while runs:
        ring = runs.pop()
        while True:
            here = around(ring[-1]); ahead = lambda p: (around(p) - here) % whole
            n = min(runs + [ring], key=lambda r: ahead(r[0]))
            ring += sorted((c for c in corners if ahead(c) < ahead(n[0])), key=ahead)
            if n is ring or n[0] == ring[0]: break
            ring += n; runs.remove(n)
        rings.append(ring + [ring[0]])
    return rings


# Self-check: a coast from north to south in two ways, the sea to its west, with an island; and one with the sea to its east.
_a = lambda r: round(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(r, r[1:])) / 2)
assert sorted(map(_a, sea([[(50, -10), (50, 60)], [(50, 60), (50, 110)], [(20, 20), (20, 30), (30, 30), (30, 20), (20, 20)]], 200, 100))) == [-100, 5000]
assert [_a(r) for r in sea([[(50, 110), (50, -10)]], 200, 100)] == [15000]


def draw(d, G, els):
    """The stage's map: its size in map units and an SVG path per kind of thing on it ({kind: path}, roads by width), and
    where it lies: [left, top, width, height] in m, x east and y south as the card has them."""
    cx, cz, size = reach(d['points']); k = MAP_UNITS / size
    W, H = round((WEST + EAST) * MAP_UNITS), round(2 * UP * MAP_UNITS)
    # The game's x is west and z north.
    to = lambda p: ((cx - p[0]) * k + WEST * MAP_UNITS, (cz - p[1]) * k + H / 2)
    P = lambda g: [to(G((q['lat'], q['lon']))) for q in g]
    inbox = lambda pts: max(p[0] for p in pts) > 0 and min(p[0] for p in pts) < W and max(p[1] for p in pts) > 0 and min(p[1] for p in pts) < H
    shoelace = lambda r: abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(r, r[1:]))) / 2

    def path(pts, close=False):
        r = [(round(x), round(y)) for x, y in pts]
        steps = [(b[0] - a[0], b[1] - a[1]) for a, b in zip(r, r[1:])]
        if close: steps = steps[:-1]
        return f'M{r[0][0]} {r[0][1]}l' + ' '.join(f'{x} {y}' for x, y in steps if x or y) + ('z' if close else '') if any(x or y for x, y in steps) else ''

    out = {a: [] for a in AREAS + ['stream', 'rail']}; roads = {}; houses = set(); crops = []
    coast = sea([P(e['geometry']) for e in els if e['type'] == 'way' and e['tags'].get('natural') == 'coastline'], W, H)
    if coast: out['water'].append(''.join(path(simplify_ring(r, 1.5), True) for r in coast if shoelace(r) > 60))
    for e in els:
        t = e['tags']
        if e['type'] == 'node': continue
        a = area(t)
        if a:
            role = lambda *names: [m['geometry'] for m in e.get('members', []) if m.get('role') in names and m.get('geometry')]
            outer = [e['geometry']] if e['type'] == 'way' else join_rings(role('outer', ''))
            rings = [clip(P(r), 0, 0, W, H) for r in outer if len(r) > 3 and r[0] == r[-1]]
            holes = [clip(P(r), 0, 0, W, H) for r in (join_rings(role('inner')) if e['type'] == 'relation' else [])]
            rings = [r for r in rings if r and shoelace(r) > 60]
            drawn = [p for p in (path(simplify_ring(r, 1.5), True) for r in rings + [h for h in holes if h and shoelace(h) > 60]) if p] if rings else []
            out[a] += drawn
            # What grows on a field goes by its number on the map, so it is the same on every stage's map.
            if a == 'field': crops += [e['id'] % 9973] * len(drawn)
            continue
        if e['type'] != 'way': continue
        if 'building' in t:
            x, y = to(G((e['geometry'][0]['lat'], e['geometry'][0]['lon'])))
            # One mark per 6 units: a village is a cluster, not every shed.
            if 0 < x < W and 0 < y < H: houses.add((round(x / 6) * 6, round(y / 6) * 6))
            continue
        h = t.get('highway', '').replace('_link', '')
        if h in ROADS: kind = None if ROADS[h] < 4 and size > FAR else roads.setdefault(ROADS[h], [])
        elif t.get('waterway') in ('river', 'stream') and t.get('tunnel') is None: kind = None if t['waterway'] == 'stream' and size > FAR else out['stream']
        else: kind = out['rail'] if t.get('railway') == 'rail' else None
        if kind is None or len(e['geometry']) < 2: continue
        pts = P(e['geometry'])
        if inbox(pts): kind.append(path(simplify(pts, 1.2)))
    land = {'w': W, 'h': H, 'length': round(size), **{a: ''.join(v) for a, v in out.items()},
            'crops': crops, 'roads': [[w, ''.join(v)] for w, v in sorted(roads.items())], 'house': ''.join(f'M{x} {y}h0' for x, y in sorted(houses))}
    return json.dumps(land, separators=(',', ':')), [round(-cx - WEST * size), round(-cz - H / 2 / k), round(W / k), round(H / k)]


# The file's name, as mapData in src/images.ts has it.
slug = lambda name: 'map-' + name.lower().replace('å', 'a').replace('ä', 'a').replace('ö', 'o').replace(' ', '-').replace('–', '-')


def place(back):
    """Where a stage's frame lies on the earth: its origin's latitude and longitude, and where a metre to the east in it
    really goes, in metres east and south (the fits turn and scale by up to a degree or two and two percent)."""
    (la, lo), (la2, lo2) = back(0, 0), back(-1000, 0)
    return [round(la, 5), round(lo, 5), round((lo2 - lo) * 111.32 * math.cos(math.radians(la)), 4), round((la - la2) * 110.54, 4)]


def folder(name, defs):
    """Writes the maps of the stages that start on one of this folder's parts -> {stage: where its map lies}."""
    fits = {f['pn']: f for f in fit_parts(name, game_parts())}
    mine = [d for d in defs if d['parts'][0] in fits]
    if not mine: return {}
    corners = []
    for d in mine:
        cx, cz, size = reach(d['points'])
        corners += [fits[d['parts'][0]]['back'](cx + dx * size, cz + dz * size) for dx in (WEST, -EAST) for dz in (-UP, UP)]
    lats, lons = zip(*corners)
    els = elements((min(lats), min(lons), max(lats), max(lons)), KEYS)['elements']
    out = {}
    for d in mine:
        land, out[d['name']] = draw(d, plain(fits[d['parts'][0]]['G']), els)
        out[d['name']] += place(fits[d['parts'][0]]['back'])
        open(os.path.join(ROOT, 'src/assets', slug(d['name']) + '.json'), 'w').write(land)
        print(name, d['name'], f'{len(land) / 1024:.0f} kB', file=sys.stderr)
    return out


if __name__ == '__main__':
    T = os.path.join(ROOT, 'src/stageMaps.ts')
    boxes = {n: json.loads(b) for n, b in re.findall(r"^  '([^']+)': (\[.*\]),$", open(T).read(), re.M)} if os.path.exists(T) else {}
    defs = stage_defs()
    folders = [a for a in sys.argv[1:] if a in STAGES]; names = [a for a in sys.argv[1:] if a not in STAGES]
    todo = [d for d in defs if d['name'] in names] if names else defs
    if names: folders = [f for f in STAGES if any(p[0] == d['parts'][0] for d in todo for p in json.load(open(os.path.join(HERE, f, 'config.json')))['parts'])]
    with ProcessPoolExecutor(4) as pool:
        for out in pool.map(folder, folders or STAGES, [todo] * len(folders or STAGES)): boxes.update(out)
    missing = [d['name'] for d in defs if d['name'] not in boxes]
    if missing: print('no map:', ', '.join(missing), file=sys.stderr)
    rows = ''.join(f"  '{n}': {json.dumps(b)},\n" for n, b in sorted(boxes.items()) if any(d['name'] == n for d in defs))
    open(T, 'w').write(f'''/**
 * Where each stage's map (assets/map-<stage>.json) lies in the stage's frame: left, top, width and height in m, x to the
 * east and y to the south; and the frame on the earth: its origin's latitude and longitude, and where a metre to the east
 * in it goes, in metres east and south. Generated by tools/stages/maps.py.
 *
 * Map data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
 */
export const STAGE_MAPS: Record<string, [number, number, number, number, number, number, number, number]> = {{
{rows}}};
''')
