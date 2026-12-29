"""The land beyond a stage's real ground (ground.py), as far as its skyline: a coarse grid of the ground's height and the
height of the forest on it, for looks only (src/render/farLand.ts).
Usage, from the repo root: python3 -I tools/stages/farland.py    (reads only the geodata folder, no network)
                           python3 -I tools/stages/farland.py --fetch    (with LM_USER and LM_PASS: fetches the 32 m copies that are missing)
-> src/render/farland/<file>.ts for the parts in FAR, or only those named, about a minute each.

The cells lie CELL m apart in the part's own frame (roadside.py's fit_parts, as in ground.py), out to REACH m from its road:
- the ground: Lantmäteriet's Markhöjdmodell, the 1 m grid's blocks lidar.py keeps in $RALLY_GEO/dtm, and where none is
  kept the model's own 32 m copy in $RALLY_GEO/dtm32: each 10 km GeoTIFF holds reduced copies of itself, and the one of
  313 x 313 pixels is kept as <northing>_<easting>.f32 (coarse_tile), little-endian float32 from the north-west;
- the forest: the height of the tallest trees (P95) where crowns cover COVER % of the ground, from the Skogliga grunddata
  tiles forest.py keeps in <stage>/sgd/. They only lie along the road: elsewhere TREES m where OpenStreetMap has forest.
  -1 on water (OpenStreetMap).
"""
import math, os, struct, sys, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lidar, osm
from forest import SGD, Raster
from ground import cell_height, heights_of, pack, road_base
from landmarks import inside, join_rings
from roadside import fit_parts, game_parts

# Part: its stage folder and the file it gets.
FAR = {'Stor-Jangen': ('colins', 'storJangen'), 'Grinsbol': ('varmskog', 'grinsbol'), 'Önskanäs': ('sarsjoliden', 'onskanas'),
       'Ämten': ('royalforest', 'amten'), 'Västerbäck': ('sarsjoliden', 'vasterback'),
       'Ytterkolksele': ('kolksele', 'ytterkolksele'),
       # The other parts of the long stages through Grinsbol, Stor-Jangen and Ämten, for those stages' whole horizon.
       'Tollesrud': ('varmskog', 'tollesrud'), 'Åsterud': ('varmskog', 'asterud'), 'Larssäter': ('colins', 'larssater'),
       'Södra Hulteby': ('royalforest', 'sodraHulteby'), 'Lindås': ('royalforest', 'lindas'), 'Lungsund': ('royalforest', 'lungsund')}
CELL = 40
# The skyline seen over Stor-Jangen (the lake) is a ridge 2.8 km from the camera, which hides everything beyond it. Grinsbol's
# is the far shore's own wooded slope, nearer still.
REACH = 3200
GROUND_UNIT = 0.5
COVER = 30
# The median over the wooded and felled ground that the forest maps on disk cover here.
TREES = 17
COARSE = 313
# Only what can be seen from the road is kept (seen), from this high over it: the chase camera, with some to spare for an embankment.
EYE = 8
# Lantmäteriet's login, only for the 32 m copies: with it in the environment lidar.py would fetch the 1 m grid for every cell.
LOGIN = {k: os.environ.pop(k) for k in ('LM_USER', 'LM_PASS') if k in os.environ}


def fetch(path, a, b):
    """Bytes a..b of one of the model's files."""
    os.environ.update(LOGIN)
    try: return lidar._get(path, a, b)
    finally:
        for k in LOGIN: del os.environ[k]


def coarse_tile(tn, te):
    """The 32 m copy of the model's 10 km tile, a tuple row by row from the north-west, or None where it is not kept."""
    f = os.path.join(lidar.GEO, 'dtm32', f'{tn}_{te}.f32')
    if not os.path.exists(f):
        if '--fetch' not in sys.argv: return None
        path = f'{tn // 10}_{te // 10}/m{tn}_{te}.tif'; h = fetch(path, 0, 65535)
        u = lambda fmt, o: struct.unpack_from(fmt, h, o)[0]; ifd = u('<I', 4)
        while True:  # the full image's directory, then each reduced copy's
            assert ifd, f'{path} has no {COARSE} px copy'
            tags = {}
            for i in range(u('<H', ifd)):
                tag, typ, n = struct.unpack_from('<HHI', h, ifd + 2 + 12 * i); tags[tag] = ('<H' if typ == 3 else '<I', ifd + 10 + 12 * i)
            v = lambda t: u(*tags[t])
            if v(256) == COARSE: break
            ifd = u('<I', ifd + 2 + 12 * len(tags))
        assert v(317) in (1, 3) and v(322) == 512 and v(257) == COARSE, 'one 512 px block, with the floating point predictor or none, as in lidar.py'
        raw = zlib.decompress(fetch(path, v(324), v(324) + v(325) - 1)); W = 512; out = b''
        for r in range(COARSE):
            row = bytearray(raw[r * W * 4:(r + 1) * W * 4]); acc = 0
            if v(317) == 1:
                out += row[:COARSE * 4]
                continue
            for i in range(len(row)): acc = (acc + row[i]) & 255; row[i] = acc
            out += bytes(x for i in range(COARSE) for x in (row[3 * W + i], row[2 * W + i], row[W + i], row[i]))
        os.makedirs(os.path.dirname(f), exist_ok=True); open(f, 'wb').write(out)
    return struct.unpack(f'<{COARSE * COARSE}f', open(f, 'rb').read())


_coarse = {}


def coarse(E, N):
    """The 32 m copy's height at (E, N) in SWEREF 99 TM, bilinear between its pixels' middles (nearest at a tile's edge), or None."""
    te, tn = int(E // 10000), int(N // 10000)
    if (tn, te) not in _coarse: _coarse[(tn, te)] = coarse_tile(tn, te)
    T = _coarse[(tn, te)]
    if not T: return None
    c, r = ((E - te * 10000) / 32 - 0.5, ((tn + 1) * 10000 - N) / 32 - 0.5)
    c, r = (max(0, min(COARSE - 1.001, v)) for v in (c, r)); i, j = int(c), int(r); u, v = c - i, r - j
    a, b, d, e = (T[(j + y) * COARSE + i + x] for y in (0, 1) for x in (0, 1))
    if lidar.NODATA in (a, b, d, e): return None
    return (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + e * u) * v


class Kept(Raster):
    """A forest map read only from the tiles on disk: None elsewhere."""
    def tile(self, ti, tj):
        return super().tile(ti, tj) if os.path.exists(os.path.join(self.cache, f'{tj}_{ti}.lzw')) else None


def land_cover(box):
    """(E, N) -> 'water', 'open' or 'forest', from OpenStreetMap's areas in the box (south, west, north, east)."""
    key = lambda g: lidar.sweref(g['lat'], g['lon'])
    areas = {'water': [], 'forest': []}
    for e in osm.elements(box, ['natural', 'landuse'], 'wr')['elements']:
        kind = {'water': 'water', 'forest': 'forest', 'wood': 'forest'}.get(e['tags'].get('natural') or e['tags'].get('landuse'))
        if not kind: continue
        rings = lambda role: join_rings([m['geometry'] for m in e['members'] if m.get('role') == role and m.get('geometry')])
        outer, inner = ([e['geometry']], []) if e['type'] == 'way' else (rings('outer'), rings('inner'))
        holes = [[key(g) for g in r] for r in inner]
        for r in outer:
            r = [key(g) for g in r]; xs, ys = zip(*r)
            areas[kind].append((min(xs), min(ys), max(xs), max(ys), r, holes))
    has = lambda kind, E, N: any(a <= E <= c and b <= N <= d and inside(E, N, r) and not any(inside(E, N, h) for h in holes) for a, b, c, d, r, holes in areas[kind])
    return lambda E, N: 'water' if has('water', E, N) else 'forest' if has('forest', E, N) else 'open'


def seen(ground, trees, line):
    """The cells seen from the points in `line` over the ground alone, and the cells round them, which their slopes are drawn
    to. The trees and houses by the road are not counted as hiding anything, and a far forest only as high as its surface is drawn
    (CROWNS in src/render/farLand.ts), while its tops are looked for higher up than they are drawn."""
    keep = set()
    for x, z in line:
        eye = ground[(round(x / CELL), round(z / CELL))] + EYE
        for a in range(720):
            dx, dz = math.sin(a * math.pi / 360), math.cos(a * math.pi / 360); top = -9
            for d in range(CELL, REACH + CELL, CELL // 2):
                k = (round((x + dx * d) / CELL), round((z + dz * d) / CELL)); y = ground.get(k)
                if y is None: break
                t = max(0, trees[k])
                if (y + 1.3 * t - eye) / d >= top: keep.add(k)
                top = max(top, (y + (0.45 * t if d > 340 else 0) - eye) / d)
    return {(i + u, j + v) for i, j in keep for u in (-1, 0, 1) for v in (-1, 0, 1)} & ground.keys()


def far_land(f, name):
    """The part's (ground, trees), both packed on the same cells."""
    base = road_base(f, heights_of(f['pn']))
    road = f['road']; line = road[::3]  # a point every 60 m
    xs, zs = zip(*road); back = lambda x, z: lidar.sweref(*f['back'](x, z))
    corners = [f['back'](x, z) for x in (min(xs) - REACH, max(xs) + REACH) for z in (min(zs) - REACH, max(zs) + REACH)]
    cover = land_cover((min(c[0] for c in corners), min(c[1] for c in corners), max(c[0] for c in corners), max(c[1] for c in corners)))
    crowns, tall = (Kept(SGD.format(k), os.path.join(lidar.GEO, name, 'sgd')) for k in ('Vegkvot', 'P95'))
    ground, trees = {}, {}; fine = mapped = 0
    for j in range(math.floor((min(zs) - REACH) / CELL), math.ceil((max(zs) + REACH) / CELL) + 1):
        if sum(b is not None for b in lidar._blocks.values()) > 40: lidar._blocks.clear()  # 8 MB each as Python floats
        for i in range(math.floor((min(xs) - REACH) / CELL), math.ceil((max(xs) + REACH) / CELL) + 1):
            x, z = i * CELL, j * CELL
            if all(math.hypot(x - a, z - b) > REACH for a, b in line): continue
            E, N = back(x, z); y = cell_height(f['back'], x, z, CELL)
            fine += y is not None
            if y is None: y = coarse(E, N)
            if y is None: sys.exit(f'farland.py: no height at E {E:.0f} N {N:.0f}: run with --fetch')
            ground[(i, j)] = y - base
            kind = cover(E, N)
            # 4 x 4 of the maps' 10 m pixels.
            px = [(c, h) for a in (-15, -5, 5, 15) for b in (-15, -5, 5, 15) if (c := crowns.at(E + a, N + b)) is not None and (h := tall.at(E + a, N + b)) is not None]
            mapped += bool(px)
            trees[(i, j)] = -1 if kind == 'water' else sum(h / 10 for c, h in px if c >= COVER) / len(px) if px else TREES if kind == 'forest' else 0
    f['report'](f'{len(ground)} cells, {fine / len(ground):.0%} from the 1 m grid, {mapped / len(ground):.0%} with mapped tree heights, height 0 = {base:.2f} m')
    keep = seen(ground, trees, line); f['report'](f'{len(keep) / len(ground):.0%} of them seen from the road')
    return tuple(pack({k: g[k] for k in keep}, unit) for g, unit in ((ground, GROUND_UNIT), (trees, 1)))


if __name__ == '__main__':
    parts = game_parts()
    for pn, (name, file) in FAR.items():
        if any(a in FAR for a in sys.argv) and pn not in sys.argv: continue
        f = next(f for f in fit_parts(name, parts) if f['pn'] == pn)
        ground, trees = far_land(f, name)
        js = lambda g: f"[{g[0]}, {g[1]}, '{g[2]}']"
        out = os.path.join(HERE, '../../src/render/farland'); os.makedirs(out, exist_ok=True)
        with open(os.path.join(out, f'{file}.ts'), 'w') as o:
            o.write(f"""/**
 * The land round {pn} out to {REACH} m from its road, for looks only (../farLand.ts): the ground's height and the forest's on
 * it (-1 = water), each packed as in src/physics/real/ground.ts. Generated by tools/stages/farland.py.
 *
 * Source: Lantmäteriet, Markhöjdmodell (laser-scanned ground), CC BY 4.0, processed. Forest: Skogliga grunddata,
 * Skogsstyrelsen and SLU, open data. Map data © OpenStreetMap contributors, ODbL 1.0
 * (https://www.openstreetmap.org/copyright).
 */
import type {{ FarLandData }} from '../farLand';

export const FAR_LAND: FarLandData = {{ cell: {CELL}, perMetre: {1 / GROUND_UNIT:g}, ground: {js(ground)}, trees: {js(trees)} }};
""")
