import { Surface, type Face, type P3 } from './houses';

/**
 * Ebba Brahe's pavilion at Bockhammar (way 1558205409): eight-sided, pink boards between pale blue-grey pilasters under a
 * bell-shaped roof of wooden shingles with a black spire, out in the pond with a footbridge to either shore. Its size is the
 * map's, the rest read off photos of it on Wikimedia Commons (category "Ebba Brahes lusthus"); none of them is used here.
 */
export const LUSTHUS = 1558205409;

const PINK = 0xdc9a8c;
const TRIM = 0xd5dedb;
const LEAF = 0xc3d0cd;
const RECESS = 0xaebdba;
const SILL = 0xd2c29c;
const SHINGLE = 0x99958f;
const PLANK = 0xa5a19b;
const RAIL = 0xeeeee8;
const IRON = 0x1f2327;
const GLASS = 0x2b343a;
const SNOW = 0xf1f4f6;

/** Half the way across, from side to side (m), and half a side per metre of that. */
const HALF = 2.25;
const SIDE = Math.tan(Math.PI / 8);
/** The walls' height, and the floor's above the water (m). */
const WALL = 2.35;
const ABOVE_WATER = 0.55;
/** The roof from the eaves up and the spire from the roof up: [half the way across, height] (m). */
const ROOF = [[2.55, 0], [2.06, 0.2], [1.7, 0.48], [1.45, 0.88], [1.24, 1.32], [0.98, 1.74], [0.64, 2.06], [0.28, 2.22]] as const;
const SPIRE = [[0.32, 2.18], [0.2, 2.32], [0.12, 2.56], [0.06, 2.9], [0.025, 3.3]] as const;
/** The footbridges' length from the wall to the north and to the south, and half their width (m). */
const BRIDGES = [[0, 6.1], [4, 5.2]] as const;
const DECK = 0.78;

/** The pavilion's faces in its own frame, its doors to local ±z: `water` is the pond's level and `ground` the ground's there. */
export function buildLusthus(face: Face, water: number, ground: (x: number, z: number) => number, winter: boolean) {
  const floor = water + ABOVE_WATER;
  const top = floor + WALL;
  /** The point `u` m to the right along side k as seen from outside, at height y, `o` m out from the middle. */
  const on = (k: number, u: number, y: number, o: number): P3 => {
    const [nx, nz] = [Math.sin((k * Math.PI) / 4), Math.cos((k * Math.PI) / 4)];
    return [nx * o + nz * u, y, nz * o - nx * u];
  };
  /** A band round all eight sides from half width o0 at height y0 to o1 at y1. */
  const band = (o0: number, y0: number, o1: number, y1: number, hex: number, surface: Surface = Surface.smooth) => {
    for (let k = 0; k < 8; k++) face([on(k, -o0 * SIDE, y0, o0), on(k, o0 * SIDE, y0, o0), on(k, o1 * SIDE, y1, o1), on(k, -o1 * SIDE, y1, o1)], hex, surface);
  };
  /** A box standing out from side k, without its back and bottom. */
  const block = (k: number, u0: number, u1: number, y0: number, y1: number, o0: number, o1: number, hex: number) => {
    face([on(k, u0, y0, o1), on(k, u1, y0, o1), on(k, u1, y1, o1), on(k, u0, y1, o1)], hex);
    face([on(k, u0, y0, o0), on(k, u0, y0, o1), on(k, u0, y1, o1), on(k, u0, y1, o0)], hex);
    face([on(k, u1, y0, o1), on(k, u1, y0, o0), on(k, u1, y1, o0), on(k, u1, y1, o1)], hex);
    face([on(k, u0, y1, o1), on(k, u1, y1, o1), on(k, u1, y1, o0), on(k, u0, y1, o0)], hex);
  };
  /** A flat panel on side k, its top a shallow arch rising `rise` m above its corners. */
  const arched = (k: number, w: number, y0: number, y1: number, rise: number, o: number, hex: number) => {
    const points: P3[] = [on(k, -w / 2, y0, o), on(k, w / 2, y0, o)];
    for (let i = 0; i <= 6; i++) {
      const t = 1 - i / 3;
      points.push(on(k, (t * w) / 2, y1 + rise * (1 - t * t), o));
    }
    face(points, hex);
  };

  // The sill down into the water, the walls, the cornice under the eaves.
  band(HALF + 0.08, water - 2, HALF + 0.08, floor - 0.12, SILL);
  band(HALF + 0.08, floor - 0.12, HALF, floor - 0.06, SILL);
  for (let k = 0; k < 8; k++) {
    const door = k % 4 === 0;
    const half = HALF * SIDE;
    face([on(k, -half, floor - 0.1, HALF), on(k, half, floor - 0.1, HALF), on(k, half, top, HALF), on(k, -half, top, HALF)], door ? TRIM : PINK, door ? Surface.smooth : Surface.boards);
    // A pilaster on either side of every corner, on a thicker base.
    for (const s of [-1, 1]) {
      const [a, b] = s < 0 ? [-half - 0.02, -half + 0.19] : [half - 0.19, half + 0.02];
      block(k, a, b, floor - 0.06, top, HALF, HALF + 0.05, TRIM);
      block(k, a, b + (s < 0 ? 0.02 : 0), floor - 0.06, floor + 0.85, HALF, HALF + 0.08, TRIM);
    }
    if (door) {
      block(k, -0.74, 0.74, floor, floor + 2.02, HALF, HALF + 0.05, TRIM);
      for (const s of [-1, 1]) {
        block(k, s * 0.34 - 0.325, s * 0.34 + 0.325, floor + 0.02, floor + 1.95, HALF + 0.05, HALF + 0.08, LEAF);
        for (const [y, h] of [[0.14, 0.42], [0.66, 0.72], [1.48, 0.36]] as const) {
          const [l, r, o] = [s * 0.34 - 0.22, s * 0.34 + 0.22, HALF + 0.085];
          face([on(k, l, floor + y, o), on(k, r, floor + y, o), on(k, r, floor + y + h, o), on(k, l, floor + y + h, o)], RECESS);
        }
      }
    } else {
      // Two casements of two by three panes in a white frame, arched at the top.
      const [y0, y1] = [floor + 0.82, floor + 1.88];
      arched(k, 1.24, y0, y1, 0.17, HALF + 0.03, TRIM);
      block(k, -0.66, 0.66, y0 - 0.07, y0, HALF, HALF + 0.09, TRIM);
      arched(k, 1.04, y0 + 0.09, y1 - 0.06, 0.14, HALF + 0.04, GLASS);
      block(k, -0.05, 0.05, y0 + 0.05, y1 + 0.08, HALF + 0.03, HALF + 0.07, TRIM);
      for (const u of [-0.29, 0.29]) block(k, u - 0.016, u + 0.016, y0 + 0.05, y1 + 0.02, HALF + 0.03, HALF + 0.055, TRIM);
      for (const y of [0.42, 0.75]) block(k, -0.52, 0.52, y0 + y - 0.016, y0 + y + 0.016, HALF + 0.03, HALF + 0.055, TRIM);
    }
  }
  band(HALF + 0.08, top - 0.24, HALF + 0.08, top - 0.09, TRIM);
  band(HALF + 0.08, top - 0.09, HALF + 0.17, top, TRIM);
  band(HALF, top - 0.24, HALF + 0.08, top - 0.24, TRIM);

  // The roof, its eaves lifted over each door by a low pediment, and the spire with its vane.
  const cover = winter ? SNOW : SHINGLE;
  const shingles = winter ? Surface.smooth : Surface.shingles;
  const eave = ROOF[0][0];
  band(HALF + 0.17, top, eave, top, 0x5b534a);
  band(eave, top, eave, top + 0.06, SHINGLE);
  for (let i = 0; i + 1 < ROOF.length; i++) band(ROOF[i]![0], top + 0.06 + ROOF[i]![1], ROOF[i + 1]![0], top + 0.06 + ROOF[i + 1]![1], cover, shingles);
  for (const k of [0, 4]) {
    const [w, y0, y1, out, back] = [0.95, top + 0.02, top + 0.33, eave + 0.02, 1.8];
    face([on(k, -w, y0, out), on(k, w, y0, out), on(k, 0, y1, out)], TRIM);
    face([on(k, 0, y1 + 0.05, out + 0.05), on(k, -w - 0.1, y0 + 0.02, out + 0.05), on(k, -w - 0.1, y0 + 0.05, out - 0.1), on(k, 0, y1 + 0.05, back)].reverse(), cover, shingles);
    face([on(k, w + 0.1, y0 + 0.02, out + 0.05), on(k, 0, y1 + 0.05, out + 0.05), on(k, 0, y1 + 0.05, back), on(k, w + 0.1, y0 + 0.05, out - 0.1)].reverse(), cover, shingles);
  }
  for (let i = 0; i + 1 < SPIRE.length; i++) band(SPIRE[i]![0], top + 0.06 + SPIRE[i]![1], SPIRE[i + 1]![0], top + 0.06 + SPIRE[i + 1]![1], IRON);
  const tip = top + 0.06 + SPIRE[SPIRE.length - 1]![1];
  band(0.025, tip, 0.02, tip + 0.42, IRON);
  for (const k of [2, 6]) {
    const [l, r] = k === 2 ? [0, 0.4] : [-0.4, 0];
    face([on(k, l, tip + 0.14, 0.01), on(k, r, tip + 0.14, 0.01), on(k, r, tip + 0.38, 0.01), on(k, l, tip + 0.38, 0.01)], IRON);
  }

  // A footbridge from each door, up or down to the shore, between white rails with a cross in every bay.
  for (const [k, length] of BRIDGES) {
    const [from, to] = [HALF, HALF + length];
    const [ex, , ez] = on(k, 0, 0, to);
    const end = Math.min(floor + 0.5, Math.max(floor - 0.4, ground(ex, ez) + 0.06));
    const deck = (o: number) => floor - 0.03 + ((end - floor + 0.03) * (o - from)) / length;
    face([on(k, -DECK, deck(from), from), on(k, -DECK, deck(to), to), on(k, DECK, deck(to), to), on(k, DECK, deck(from), from)], winter ? SNOW : PLANK, winter ? Surface.smooth : Surface.boards);
    /** A bar along the bridge on its side s (-1 or 1), t m thick, from height a at `o0` to b at `o1` above the deck. */
    const bar = (s: number, o0: number, a: number, o1: number, b: number, t: number, hex: number) => {
      const [y0, y1] = [deck(o0) + a, deck(o1) + b];
      const [l, r] = [s * (DECK - 0.05) - t / 2, s * (DECK - 0.05) + t / 2];
      face([on(k, r, y0, o1 > o0 ? o0 : o1), on(k, r, y0 + t, o0), on(k, r, y1 + t, o1), on(k, r, y1, o1)].reverse(), hex);
      face([on(k, l, y0, o0), on(k, l, y0 + t, o0), on(k, l, y1 + t, o1), on(k, l, y1, o1)], hex);
      face([on(k, l, y0 + t, o0), on(k, r, y0 + t, o0), on(k, r, y1 + t, o1), on(k, l, y1 + t, o1)].reverse(), hex);
    };
    const bays = Math.round(length / 1.8);
    for (const s of [-1, 1]) {
      bar(s, from, -0.17, to, -0.17, 0.16, PLANK);
      bar(s, from, 0.86, to, 0.86, 0.08, RAIL);
      bar(s, from, 0.1, to, 0.1, 0.06, RAIL);
      for (let i = 0; i <= bays; i++) {
        const o = from + 0.12 + ((length - 0.18) * i) / bays;
        const u = s * (DECK - 0.05);
        // The posts, white above the deck, on piles down into the pond.
        for (const [y0, y1, hex, t] of [[deck(o) - 0.05, deck(o) + 0.98, RAIL, 0.055], [water - 1.6, deck(o) - 0.05, 0x6d655b, 0.07]] as const) {
          block(k, u - t, u + t, y0, y1, o - t, o + t, hex);
          face([on(k, u + t, y0, o - t), on(k, u - t, y0, o - t), on(k, u - t, y1, o - t), on(k, u + t, y1, o - t)], hex);
        }
        if (i === bays) continue;
        const next = o + (length - 0.18) / bays;
        bar(s, o, 0.12, next, 0.84, 0.05, RAIL);
        bar(s, o, 0.84, next, 0.12, 0.05, RAIL);
      }
    }
  }
}
