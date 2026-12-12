"""The real ground beside the stages, from Lantmäteriet's terrain model (Markhöjdmodell: laser-scanned ground, 1 m grid,
CC BY 4.0).
Usage, from the repo root: python3 -I tools/stages/ground.py [stages...]  (all if none given)
-> src/physics/real/ground/<stage>.ts, one per stage folder, and src/physics/real/ground.ts, which says where each part is.

Each part gets the ground's height on two grids in its own frame (the map fitted onto the part's road as in
roadside.py): every CELL m out to BAND m from its road and the run-up and runout past its ends, where the cars drive,
and every FAR_CELL m out to FAR_BAND m, as far as the fog lets one see (the houses stand there too). The parts of every
stage but those in COARSE_ONLY also get every FINE_CELL m out to FINE_BAND m, in FINE_UNIT m steps: the road and its
ditches as the model has them.
Each value is the mean of the model's 1 m pixels over the cell. The heights are relative to the part's road: the game's road heights
are the model's road surface smoothed, so the median difference along the road is taken off.

The model is read from the blocks lidar.py keeps, in the geodata folder ($RALLY_GEO/dtm, ~/Documents/rally/geo/dtm by
default); missing blocks are fetched with lidar.py's Geotorget login (LM_USER and LM_PASS) when it is set, else a
part with more than MISSING of its cells outside the cached blocks is left out (and the game makes up its ground).
"""
import math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lidar
from landmarks import STAGES
from osm import GEO
from roadside import Near, densify, fit_parts, game_parts

lidar.CACHE = os.path.join(GEO, 'dtm')
CELL = 5
BAND = 50
FAR_CELL = 20
FAR_BAND = 260
# The winter stages: snowbanks where the others have a ditch, and the game doesn't put them on fine ground yet.
COARSE_ONLY = {'andersvattnet', 'back', 'bygdsiljum', 'kolksele_whole', 'sarsjoliden_whole', 'vannas_whole', 'vastervik'}
FINE_CELL = 1
FINE_BAND = 13
FINE_UNIT = 0.02
# The run-up before a part's start and its runout (the game adds 160 m past the end, and as much before the start
# when it is driven backwards).
ENDS = 200
MISSING = 0.05
# One character per value: the difference to the previous value along the run, in decimetres, -45..44.
ALPHABET = ''.join(chr(c) for c in range(35, 127) if c not in (39, 92))
ZERO = 45
assert len(ALPHABET) == 90


def ground(E, N):
    """The model's height at (E, N), or None: lidar.ground() when the login is set, else from cached blocks only."""
    if os.environ.get('LM_USER'): return lidar.ground(E, N)
    te, tn = int(E // 10000), int(N // 10000)
    col, row = int(E - te * 10000), int((tn + 1) * 10000 - N)
    key = (te, tn, col // 512, row // 512)
    if key not in lidar._blocks and not os.path.exists(os.path.join(lidar.CACHE, f'{tn}_{te}_{row // 512}_{col // 512}.f32')):
        lidar._blocks[key] = None
    # A full 10 x 10 km tile: its corner is at the tile's own corner, as for all the stages' tiles.
    B = lidar._block(te, tn, col // 512, row // 512)
    v = B and B[(row % 512) * 512 + col % 512]
    return None if v is None or v == lidar.NODATA else v


def cell_height(back, x, z, cell=CELL):
    """The mean of the model's pixels (5 x 5 of them, evenly spread) over the cell centred on (x, z) in the part's frame,
    or None."""
    E, N = lidar.sweref(*back(x, z))
    k = cell / 5
    vs = [ground(E + dx * k, N + dz * k) for dx in (-2, -1, 0, 1, 2) for dz in (-2, -1, 0, 1, 2)]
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


def part_ground(f, ys, fine):
    """The part's near, far and (if `fine`) fine grids, each None where the model lacks too much, and the near and
    far grids' shares of missing cells."""
    road = f['road']
    (x0, z0), (x1, z1) = road[0], road[1]
    (xa, za), (xb, zb) = road[-2], road[-1]
    la, lb = math.hypot(x1 - x0, z1 - z0) or 1, math.hypot(xb - xa, zb - za) or 1
    line = [(x0 - (x1 - x0) / la * ENDS, z0 - (z1 - z0) / la * ENDS)] + road + [(xb + (xb - xa) / lb * ENDS, zb + (zb - za) / lb * ENDS)]
    near = Near(densify(line, 2))
    xs = [p[0] for p in line]; zs = [p[1] for p in line]
    # The game's road heights are the model's road surface, smoothed, from the part's start: take off the difference.
    diffs = sorted(h - y for (x, z), y in zip(road, ys) if (h := cell_height(f['back'], x, z)) is not None)
    if not diffs: return None, None, None, 1, 1
    base = diffs[len(diffs) // 2]
    (a, ma), (b, mb) = grid(f, near, xs, zs, CELL, BAND, base), grid(f, near, xs, zs, FAR_CELL, FAR_BAND, base)
    c = grid(f, near, xs, zs, FINE_CELL, FINE_BAND, base, FINE_UNIT)[0] if fine else None
    return a, b, c, ma, mb


def heights_of(pn):
    """The road's heights (y) of a part in src/physics/real/*.ts."""
    import re
    for fn in os.listdir(os.path.join(HERE, '../../src/physics/real')):
        if not fn.endswith('.ts'): continue
        src = open(os.path.join(HERE, '../../src/physics/real', fn)).read()
        m = re.search(r"name: '%s',\s*road: \[(.*?)\n    \]" % re.escape(pn), src, re.S)
        if m: return [float(y) for y in re.findall(r'\[-?[\d.]+, -?[\d.]+, (-?[\d.]+)', m.group(1))]


def stage(name, parts_by_name):
    out = {}
    for f in fit_parts(name, parts_by_name):
        a, b, c, ma, mb = part_ground(f, heights_of(f['pn']), name not in COARSE_ONLY)
        f['report'](f'missing {ma:.1%} near' + ('' if a else ' (left out)') + f', {mb:.1%} far' + ('' if b else ' (left out)'))
        if a: out[f['pn']] = (a, b, c)
        lidar._blocks.clear()  # a block is 8 MB as Python floats: keep only one part's
    return out


OUT = os.path.join(HERE, '../../src/physics/real/ground')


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
        for pn, (a, b, c) in parts.items(): f.write(f"  '{pn}': {{ near: {js(a)}" + (f', far: {js(b)}' if b else '') + (f', fine: {js(c)}' if c else '') + ' },\n')
        f.write('};\n')


def write_index():
    """src/physics/real/ground.ts: the grids' layout and which file holds each part, loaded when a stage is built."""
    import re
    files = {fn[:-3]: re.findall(r"^  '([^']+)': \{", open(os.path.join(OUT, fn)).read(), re.M) for fn in sorted(os.listdir(OUT)) if fn.endswith('.ts')}
    with open(os.path.join(OUT, '../ground.ts'), 'w') as f:
        f.write(f"""/**
 * The real ground beside the stages in each part's frame, relative to the part's road heights: `near` on a
 * GROUND_CELL m grid out to GROUND_BAND m from the road (and past its ends), `far` on a GROUND_FAR_CELL m grid out to
 * GROUND_FAR_BAND m, and on some parts `fine` on a GROUND_FINE_CELL m grid out to GROUND_FINE_BAND m in GROUND_FINE_UNIT m
 * steps. Each is [the first cell's i and j, the cells packed as in tools/stages/ground.py (pack), and a height added to
 * them where they lie far from the road's start]; cell
 * (i, j) lies at x = i * cell, z = j * cell. One file per stage in ground/, loaded when a stage with its parts is
 * built. Generated by tools/stages/ground.py.
 *
 * Source: Lantmäteriet, Markhöjdmodell (laser-scanned ground), CC BY 4.0.
 */

export const GROUND_CELL = {CELL};
export const GROUND_BAND = {BAND};
export const GROUND_FAR_CELL = {FAR_CELL};
export const GROUND_FAR_BAND = {FAR_BAND};
export const GROUND_FINE_CELL = {FINE_CELL};
export const GROUND_FINE_BAND = {FINE_BAND};
export const GROUND_FINE_UNIT = {FINE_UNIT};
export const GROUND_ALPHABET = {ALPHABET!r};

export type GroundPacked = [number, number, string, number?];
export interface GroundData {{
  near: GroundPacked;
  far?: GroundPacked;
  fine?: GroundPacked;
}}

/** The file with each part's ground, by the part's name. */
export const GROUND_FILES: Record<string, () => Promise<{{ GROUND: Record<string, GroundData> }}>> = {{
""")
        for stem, pns in files.items():
            for pn in pns: f.write(f"  '{pn}': () => import('./ground/{stem}'),\n")
        f.write('};\n')


if __name__ == '__main__':
    parts = game_parts()
    os.makedirs(OUT, exist_ok=True)
    for n in sys.argv[1:] or STAGES: write_stage(n, stage(n, parts))
    write_index()
