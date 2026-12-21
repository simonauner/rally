/**
 * Paints the land around a stage (assets/map-<stage>.json, tools/stages/maps.py) as seen from an aeroplane, off the main
 * thread. The weather and the time of day are laid over it by the page (stageMenu.ts), so one picture does for them all.
 */

export type AerialSeason = 'summer' | 'autumn' | 'winter';
export interface AerialJob {
  url: string;
  season: AerialSeason;
  /** The picture's width in pixels. */
  width: number;
  /** Where the map lies on the earth (STAGE_MAPS). */
  place: readonly number[];
  /** Painted ahead: its file waits for what the page shown needs. */
  ahead: boolean;
}
interface Land {
  w: number;
  h: number;
  open: string;
  field: string;
  /** A number for each ring of `field`, which its crops go by. */
  crops: number[];
  bog: string;
  water: string;
  stream: string;
  rail: string;
  roads: [number, string][];
  house: string;
}
type RGB = [number, number, number];

/** Ground colours from dark to light, and the rest: crops, water and its shore, road and verge, crowns as [hue, saturation, lightness]. */
const LOOKS: Record<AerialSeason, { floor: [RGB, RGB]; bog: [RGB, RGB]; open: [RGB, RGB]; crops: string[]; water: string; shore: string; road: string; verge: string; crowns: RGB[]; light: number }> = {
  summer: {
    floor: [[80, 76, 40], [130, 112, 56]], bog: [[96, 80, 42], [156, 118, 58]], open: [[112, 112, 56], [156, 144, 74]],
    crops: ['#94854a', '#a3904f', '#827f45', '#6f7a3e', '#8a7243', '#a8965a', '#77603a'],
    water: '#1d323a', shore: 'rgba(128,112,66,.7)', road: '#c9b78c', verge: 'rgba(60,50,28,.5)', crowns: [[74, 28, 23], [88, 28, 25], [82, 27, 20], [66, 29, 28]], light: 11,
  },
  autumn: {
    floor: [[84, 66, 36], [134, 98, 50]], bog: [[104, 70, 38], [160, 104, 52]], open: [[118, 100, 52], [158, 132, 70]],
    crops: ['#8c7544', '#9c8449', '#6e5638', '#7b7440', '#80603a', '#a08a55'],
    water: '#1b2c34', shore: 'rgba(120,96,58,.7)', road: '#bfa980', verge: 'rgba(56,42,24,.5)', crowns: [[84, 26, 22], [90, 26, 23], [42, 60, 37], [28, 60, 35], [76, 27, 23]], light: 12,
  },
  winter: {
    floor: [[186, 194, 202], [232, 237, 242]], bog: [[196, 202, 206], [236, 240, 243]], open: [[222, 228, 234], [244, 247, 250]],
    crops: ['#e9eef2', '#f1f4f7', '#e2e8ed', '#eceff2'],
    water: '#2a4d5f', shore: 'rgba(236,241,245,.75)', road: '#8b969d', verge: 'rgba(250,252,255,.8)', crowns: [[120, 9, 27], [140, 8, 32], [100, 9, 24], [110, 7, 38]], light: 34,
  },
};
/** Trees smaller than this on the picture (px, radius) are painted a clump at a time: from so high up nobody can tell them apart. */
const CLUMP_BELOW = 1.9;

let seed = 7;
const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const canvas = (w: number, h: number) => new OffscreenCanvas(w, h).getContext('2d')!;
const smooth = (t: number) => t * t * (3 - 2 * t);
const step = (a: number, b: number, x: number) => smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));

/** Smooth noise, 0-1, in octaves, once into a tile that repeats every NOISE pixels; reading it is all a pixel costs. */
const NOISE = 512;
const tile = (() => {
  const table = Float32Array.from({ length: 4096 }, rnd);
  const out = new Float32Array(NOISE * NOISE);
  let [lo, hi] = [1, 0];
  for (let y = 0, i = 0; y < NOISE; y++)
    for (let x = 0; x < NOISE; x++, i++) {
      let v = 0;
      for (let k = 0, cells = 8, a = 0.5; k < 5; k++, cells *= 2, a /= 2) {
        const [fx, fy] = [(x / NOISE) * cells, (y / NOISE) * cells];
        const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
        const [u, w] = [smooth(fx - ix), smooth(fy - iy)];
        const at = (cx: number, cy: number) => table[(((cy % cells) * 67 + (cx % cells) * 13 + k * 977) * 31) & 4095]!;
        v += a * ((at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - w) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * w);
      }
      out[i] = v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  return out.map((v) => (v - lo) / (hi - lo));
})();
const noise = (x: number, y: number) => tile[((y & (NOISE - 1)) * NOISE) | (x & (NOISE - 1))]!;

const enum On { forest, open, bog, field, water, built }

/** A random number (0-1) that belongs to a place, whichever map shows it. */
function chance(x: number, y: number, k: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(k, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/**
 * The map's own units (x, y) as steps on the ground (X, Y), counted from the same point for every map nearby, and back.
 * Whatever is made up (trees, glades, crops) goes by them, so land that several stages' maps show is the same on them all.
 */
const STEP = 2; // m
function ground(land: Land, [left, top, w, , lat, lon, tx, ty]: readonly number[]) {
  const unit = w! / land.w;
  const cos = (deg: number) => Math.cos((deg * Math.PI) / 180);
  // One parallel's scale for a whole region, as a degree of longitude's length differs between the maps.
  const parallel = cos(Math.round(lat! / 4) * 4);
  const wide = parallel / cos(lat!);
  const [xx, xy, yx, yy] = [(wide * tx! * unit) / STEP, (-wide * ty! * unit) / STEP, (ty! * unit) / STEP, (tx! * unit) / STEP];
  const X0 = (lon! * 111320 * parallel + wide * (tx! * left! - ty! * top!)) / STEP;
  const Y0 = (-lat! * 110540 + ty! * left! + tx! * top!) / STEP;
  const det = xx * yy - xy * yx;
  return {
    /** Steps per map unit. */
    scale: unit / STEP,
    by: { X0, Y0, xx, xy, yx, yy },
    to: (x: number, y: number): [number, number] => [X0 + xx * x + xy * y, Y0 + yx * x + yy * y],
    back: (X: number, Y: number): [number, number] => [(yy * (X - X0) - xy * (Y - Y0)) / det, (xx * (Y - Y0) - yx * (X - X0)) / det],
  };
}

function paint(land: Land, season: AerialSeason, width: number, place: readonly number[]): OffscreenCanvas {
  const { scale, to, back, by } = ground(land, place);
  const { X0, Y0, xx, xy, yx, yy } = by;
  /** Calls `f` for each square of `size` steps on the map and `margin` squares around it, by its number each way. */
  const squares = (size: number, margin: number, f: (i: number, j: number) => void) => {
    const corners = [to(0, 0), to(land.w, 0), to(0, land.h), to(land.w, land.h)];
    const range = (k: 0 | 1) => [Math.floor(Math.min(...corners.map((c) => c[k])) / size) - margin, Math.ceil(Math.max(...corners.map((c) => c[k])) / size) + margin] as const;
    const [[i0, i1], [j0, j1]] = [range(0), range(1)];
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) f(i, j);
  };
  const look = LOOKS[season];
  const K = width / land.w;
  const [W, H] = [Math.round(land.w * K), Math.round(land.h * K)];
  const paths = Object.fromEntries((['open', 'field', 'bog', 'water', 'stream', 'rail', 'house'] as const).map((k) => [k, new Path2D(land[k])])) as Record<'open' | 'field' | 'bog' | 'water' | 'stream' | 'rail' | 'house', Path2D>;
  const roads = land.roads.map(([w, d]) => [w, new Path2D(d)] as const);

  // What lies where, a cell per 4 map units: enough for the ground's colour and where trees stand.
  const CELL = 4;
  const [mw, mh] = [Math.ceil(land.w / CELL), Math.ceil(land.h / CELL)];
  const m = canvas(mw, mh);
  m.scale(1 / CELL, 1 / CELL);
  m.lineCap = 'square';
  const mark = (kind: On) => (m.fillStyle = m.strokeStyle = `rgb(${kind * 40},0,0)`);
  mark(On.forest);
  m.fillRect(0, 0, land.w, land.h);
  for (const [k, kind] of [['open', On.open], ['field', On.field], ['bog', On.bog], ['water', On.water]] as const) {
    mark(kind);
    m.fill(paths[k], 'evenodd');
  }
  mark(On.built);
  for (const [w, p] of roads) { m.lineWidth = w + 9; m.stroke(p); }
  m.lineWidth = 8; m.stroke(paths.stream); m.stroke(paths.rail);
  m.lineWidth = 15; m.stroke(paths.house);
  const pixels = m.getImageData(0, 0, mw, mh);
  const on = Uint8Array.from({ length: mw * mh }, (_, i) => Math.round(pixels.data[i * 4]! / 40));

  // The bare ground, small and scaled up, with grain over it.
  for (let y = 0, i = 0; y < mh; y++)
    for (let x = 0; x < mw; x++, i++) {
      const [X, Y] = [X0 / CELL + xx * x + xy * y, Y0 / CELL + yx * x + yy * y];
      const [a, b] = on[i] === On.bog ? look.bog : on[i] === On.open || on[i] === On.field ? look.open : look.floor;
      const v = on[i] === On.bog ? step(0.35, 0.65, noise(X * 2, Y * 3)) : noise(X, Y);
      const f = 0.88 + 0.24 * noise(X * 7 + 91, Y * 7);
      for (let c = 0; c < 3; c++) pixels.data[i * 4 + c] = (a[c]! + (b[c]! - a[c]!) * v) * f;
      pixels.data[i * 4 + 3] = 255;
    }
  m.putImageData(pixels, 0, 0);
  const g = canvas(W, H);
  g.imageSmoothingQuality = 'high';
  g.drawImage(m.canvas, 0, 0, W, H);

  // Every field its own crops in strips, the furrows along its longest side.
  g.save();
  g.scale(K, K);
  g.lineCap = g.lineJoin = 'round';
  for (const [ring, sub] of land.field.split(/(?=M)/).entries()) {
    const n = sub.match(/-?\d+/g)?.map(Number);
    if (!n) continue;
    seed = chance(land.crops[ring]!, 0, 0) * 2 ** 32;
    let [px, py] = [n[0]!, n[1]!];
    let [x0, x1, y0, y1, best, angle] = [px, px, py, py, 0, 0];
    for (let k = 2; k + 1 < n.length; k += 2) {
      const [dx, dy] = [n[k]!, n[k + 1]!];
      if (Math.hypot(dx, dy) > best) { best = Math.hypot(dx, dy); angle = Math.atan2(dy, dx); }
      px += dx; py += dy;
      x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
    }
    const p = new Path2D(sub);
    const R = Math.hypot(x1 - x0, y1 - y0) / 2 + 10;
    g.save();
    g.clip(p);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2);
    g.rotate(angle);
    const strips: [number, string][] = [];
    for (let s = -R; s < R; s += strips.at(-1)![0]) strips.push([(90 + rnd() * 170) / scale, look.crops[Math.floor(rnd() * look.crops.length)]!]);
    // From high up the furrows are drawn fewer and wider than they are.
    const furrow = Math.max(4, 5 / scale);
    let s = -R;
    for (const [w, crop] of strips) {
      g.globalAlpha = 0.88;
      g.fillStyle = crop;
      g.fillRect(-R, s, 2 * R, w);
      g.globalAlpha = season === 'winter' ? 0.4 : 1;
      for (let l = s; l < s + w; l += furrow) {
        g.fillStyle = `rgba(${rnd() < 0.5 ? '40,28,8' : '255,235,170'},${(0.05 + rnd() * 0.11).toFixed(2)})`;
        g.fillRect(-R, l, 2 * R, furrow / 2);
      }
      g.fillStyle = 'rgba(45,48,18,.5)';
      g.fillRect(-R, s + w - 3, 2 * R, 3);
      s += w;
    }
    g.restore();
  }
  const line = (p: Path2D, colour: string, w: number) => { g.strokeStyle = colour; g.lineWidth = w; g.stroke(p); };
  line(paths.field, season === 'winter' ? 'rgba(90,100,104,.5)' : 'rgba(40,46,18,.65)', 4);
  line(paths.stream, look.shore, 8);
  line(paths.stream, look.water, 4);
  line(paths.water, look.shore, 9);
  g.fillStyle = look.water;
  g.fill(paths.water, 'evenodd');
  line(paths.rail, 'rgba(50,44,38,.8)', 4);
  for (const [w, p] of roads) line(p, look.verge, w + 4);
  for (const [w, p] of roads) line(p, look.road, Math.max(1.5, w - 1.5));
  g.restore();

  // The trees, lit from the northwest: stamps with a shadow to the southeast, a crown and its sunlit side.
  const clump = 6 * K < CLUMP_BELOW;
  // As large as the map's scale asks for, in doublings, so that maps of about the same scale have the same trees.
  const tree = 0.88 * 2 ** Math.round(Math.log2(scale / 0.88));
  const apart = (clump ? 20 : 10) * tree;
  const spacing = (apart * K) / scale;
  const R = (6 * tree * K) / scale;
  seed = 7;
  const cell = Math.ceil(clump ? spacing * 2.2 : R * 5);
  const KINDS = 24;
  const stamps = canvas(cell * KINDS, cell);
  for (let k = 0; k < KINDS; k++) {
    const trees = Array.from({ length: clump ? 7 : 1 }, () => ({
      x: cell * (k + 0.45) + (clump ? (rnd() - 0.5) * spacing * 1.2 : 0),
      y: cell * 0.45 + (clump ? (rnd() - 0.5) * spacing * 1.2 : 0),
      r: R * (0.75 + rnd() * 0.65),
      c: look.crowns[Math.floor(rnd() * look.crowns.length)]!,
      l: (rnd() - 0.5) * 8,
    }));
    const disc = (x: number, y: number, r: number, colour: string) => { stamps.fillStyle = colour; stamps.beginPath(); stamps.arc(x, y, r, 0, 7); stamps.fill(); };
    for (const { x, y, r } of trees) disc(x + r * 0.8, y + r * 0.8, r * 1.15, season === 'winter' ? 'rgba(60,76,100,.4)' : 'rgba(14,18,8,.42)');
    for (const { x, y, r, c: [h, s, l0], l } of trees) {
      disc(x, y, r, `hsl(${h} ${s}% ${l0 + l}%)`);
      disc(x - r * 0.3, y - r * 0.3, r * 0.5, `hsl(${h - 8} ${s}% ${l0 + l + look.light}% / .6)`);
    }
  }
  const few = clump ? 0.05 : 0.09;
  squares(apart, 1, (i, j) => {
    const [X, Y] = [(i + chance(i, j, 2)) * apart, (j + chance(i, j, 3)) * apart];
    const [x, y] = back(X, Y);
    const [cx, cy] = [Math.floor(x / CELL), Math.floor(y / CELL)];
    const kind = on[cy * mw + cx];
    if (kind === undefined || kind > On.bog || cx < 0 || cx >= mw) return;
    // The forest's glades and denser parts.
    const n = noise((X / CELL) * 1.6 + 40, (Y / CELL) * 1.6) * 0.7 + noise((X / CELL) * 6, (Y / CELL) * 6 + 70) * 0.3;
    if (chance(i, j, 4) < (kind === On.bog ? few : kind === On.open ? few / 2 : step(0.24, 0.42, n) * 0.96 + 0.04)) g.drawImage(stamps.canvas, Math.floor(chance(i, j, 5) * KINDS) * cell, 0, cell, cell, x * K - cell * 0.45, y * K - cell * 0.45, cell, cell);
  });

  // Houses: a roof with a light and a dark side, and its shadow.
  const size = Math.max(3, 11 * K);
  for (const [, x, y] of land.house.matchAll(/M(\d+) (\d+)/g)) {
    const spot = to(Number(x), Number(y)).map((v) => Math.floor(v / 24)) as [number, number];
    seed = chance(...spot, 6) * 2 ** 32;
    g.save();
    g.translate(Number(x) * K, Number(y) * K);
    g.rotate(rnd() * 3);
    const red = rnd() < 0.6;
    const roof = (colour: string, top: number, h: number, dx = 0) => { g.fillStyle = colour; g.fillRect(-size / 2 + dx, top * size, size, h * size); };
    roof('rgba(0,0,0,.45)', -0.2, 0.8, size * 0.2);
    roof(season === 'winter' ? '#f2f5f8' : red ? '#8d4030' : '#9a948a', -0.4, 0.4);
    roof(season === 'winter' ? (red ? '#a88a84' : '#b9bfc4') : red ? '#6f3226' : '#7b766e', 0, 0.4);
    g.restore();
  }

  // Light and shade in large patches, as under a broken sky.
  const s = canvas(128, 64);
  const shade = s.createImageData(128, 64);
  for (let y = 0, i = 0; y < 64; y++) for (let x = 0; x < 128; x++, i += 4) {
    const [X, Y] = to((x / 128) * land.w, (y / 64) * land.h);
    shade.data.set([0, 6, 14, 45 * step(0.3, 0.8, noise(X / 31 + 200, Y / 31 + 90))], i);
  }
  s.putImageData(shade, 0, 0);
  g.drawImage(s.canvas, 0, 0, W, H);
  return g.canvas;
}

onmessage = async ({ data }: MessageEvent<AerialJob>) => {
  const land = (await (await fetch(data.url, { priority: data.ahead ? 'low' : 'auto' })).json()) as Land;
  const t = performance.now();
  const picture = paint(land, data.season, data.width, data.place);
  const blob = await picture.convertToBlob({ type: 'image/jpeg', quality: 0.88 });
  postMessage({ blob, ms: performance.now() - t });
};
